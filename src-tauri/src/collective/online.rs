use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use collective_protocol::discovery::{paths, PresenceReport};
use collective_protocol::{content_digest, Request, PROTOCOL};
use futures_util::{SinkExt, StreamExt};
use tauri::Manager;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::HeaderValue;
use tokio_tungstenite::tungstenite::Message;

use crate::state::AppState;
use crate::user_data::UserData;

const CHECK_EVERY: Duration = Duration::from_secs(300);
const WATCH_EVERY: Duration = Duration::from_secs(30);
const RETRY_MIN: Duration = Duration::from_secs(5);
const RETRY_MAX: Duration = Duration::from_secs(120);

fn pokes() -> &'static Mutex<HashMap<String, std::sync::Arc<tokio::sync::Notify>>> {
    static POKES: OnceLock<Mutex<HashMap<String, std::sync::Arc<tokio::sync::Notify>>>> = OnceLock::new();
    POKES.get_or_init(|| Mutex::new(HashMap::new()))
}

fn poke_of(profile: &str) -> std::sync::Arc<tokio::sync::Notify> {
    let mut pokes = pokes().lock().unwrap_or_else(|e| e.into_inner());
    std::sync::Arc::clone(pokes.entry(profile.to_string()).or_default())
}

/// Reports, right away, whether this copy can answer: after its model reaches a usage limit, and after the limit lifts.
pub fn recheck(profile: &str) {
    poke_of(profile).notify_one();
}

/// Whether this copy can answer now: its model is connected and hasn't reached a usage limit.
pub async fn ready(data: &UserData) -> bool {
    !super::incoming::limited(data, crate::commands::now_ms()) && model_ok(data).await
}

fn held() -> &'static Mutex<HashMap<String, tokio_util::sync::CancellationToken>> {
    static HELD: OnceLock<Mutex<HashMap<String, tokio_util::sync::CancellationToken>>> = OnceLock::new();
    HELD.get_or_init(|| Mutex::new(HashMap::new()))
}

pub fn stop(profile: &str) {
    super::incoming::forget(profile);
    if let Some(token) = held().lock().ok().and_then(|mut h| h.remove(profile)) {
        token.cancel();
    }
}

pub fn socket_url(base: &str) -> String {
    let ws = if let Some(rest) = base.strip_prefix("https://") { format!("wss://{rest}") } else if let Some(rest) = base.strip_prefix("http://") { format!("ws://{rest}") } else { base.to_string() };
    format!("{}{}", ws.trim_end_matches('/'), paths::PRESENCE)
}

pub async fn model_ok(data: &UserData) -> bool {
    let Ok(settings) = crate::chat::load_settings(data) else { return false };
    let home = crate::chat::engine::Home::of(data);
    match settings.provider {
        crate::chat::engine::Provider::Claude => {
            let status = crate::chat::claude::status(&home).await;
            status.installed && status.logged_in
        }
        crate::chat::engine::Provider::Codex => {
            let status = crate::chat::codex::status(&home).await;
            status.installed && status.logged_in
        }
        crate::chat::engine::Provider::Grok => {
            let status = crate::chat::grok::status(&home).await;
            status.installed && status.logged_in
        }
        crate::chat::engine::Provider::Api => crate::chat::api::list_connections(data).is_ok_and(|c| !c.is_empty()),
    }
}

fn live(state: &AppState, profile: &str) -> Option<std::sync::Arc<UserData>> {
    let runtime = state.runtime(profile)?;
    super::load(state, profile).started.then(|| std::sync::Arc::clone(&runtime.data))
}

async fn session<R: tauri::Runtime>(app: &tauri::AppHandle<R>, state: &AppState, data: &std::sync::Arc<UserData>, stop: &tokio_util::sync::CancellationToken) -> Result<(), String> {
    let key = super::sync::signing_key(state, &data.vault).map_err(|e| e.to_string())?;
    let base = super::client::server_url().map_err(|e| e.to_string())?;
    let request = Request {
        method: "GET".into(),
        path: paths::PRESENCE.into(),
        id: data.profile_id.clone(),
        protocol: PROTOCOL,
        app_version: crate::VERSION.into(),
        unix_seconds: chrono::Utc::now().timestamp(),
        nonce: hex::encode(super::random::<16>()),
        content_sha256: content_digest(b""),
    };
    let signed = request.sign(&key).map_err(|e| format!("{e:?}"))?;
    let mut upgrade = socket_url(&base).into_client_request().map_err(|e| e.to_string())?;
    for (name, value) in signed.sent_headers() {
        let header = tokio_tungstenite::tungstenite::http::HeaderName::from_bytes(name.as_bytes()).map_err(|e| e.to_string())?;
        upgrade.headers_mut().insert(header, HeaderValue::from_str(value.as_str()).map_err(|e| e.to_string())?);
    }
    let (mut socket, _) = tokio::select! {
        _ = stop.cancelled() => return Ok(()),
        connected = tokio_tungstenite::connect_async(upgrade) => connected.map_err(|e| e.to_string())?,
    };
    if stop.is_cancelled() {
        let _ = socket.close(None).await;
        return Ok(());
    }
    super::discovery::refresh_languages(state, data).await;
    super::ratings::flush(state, data).await;
    let mut check = tokio::time::interval(CHECK_EVERY);
    let mut watch = tokio::time::interval(WATCH_EVERY);
    let mut reported: Option<bool> = None;
    let poke = poke_of(&data.profile_id);
    loop {
        tokio::select! {
            _ = stop.cancelled() => {
                let _ = socket.close(None).await;
                return Ok(());
            }
            _ = watch.tick() => {
                if !super::load(state, &data.profile_id).started || state.runtime(&data.profile_id).is_none() {
                    let _ = socket.close(None).await;
                    return Ok(());
                }
                super::ratings::flush(state, data).await;
                super::outgoing::check_away(app, state, data).await;
            }
            _ = async { tokio::select! { _ = check.tick() => {}, _ = poke.notified() => {} } } => {
                let ok = ready(data).await;
                if reported != Some(ok) {
                    let report = serde_json::to_string(&PresenceReport { model_ok: ok }).map_err(|e| e.to_string())?;
                    socket.send(Message::text(report)).await.map_err(|e| e.to_string())?;
                    reported = Some(ok);
                }
            }
            message = socket.next() => match message {
                Some(Ok(Message::Close(_))) | None => return Err("closed".into()),
                Some(Err(e)) => return Err(e.to_string()),
                Some(Ok(Message::Text(text))) => {
                    if let Ok(waiting) = serde_json::from_str::<collective_protocol::conversations::Waiting>(&text) {
                        if waiting.inbox > 0 {
                            super::incoming::kick(app, std::sync::Arc::clone(data));
                        }
                        if waiting.outbox > 0 {
                            super::outgoing::kick(app, std::sync::Arc::clone(data));
                        }
                    }
                }
                Some(Ok(_)) => {}
            }
        }
    }
}

pub fn ensure<R: tauri::Runtime>(app: &tauri::AppHandle<R>, profile: &str) {
    if super::client::server_url().is_err() {
        return;
    }
    let stop = tokio_util::sync::CancellationToken::new();
    {
        let Ok(mut held) = held().lock() else { return };
        if held.contains_key(profile) {
            return;
        }
        held.insert(profile.to_string(), stop.clone());
    }
    let app = app.clone();
    let profile = profile.to_string();
    tauri::async_runtime::spawn(async move {
        let mut wait = RETRY_MIN;
        while let Some(state) = app.try_state::<AppState>() {
            let Some(data) = live(&state, &profile).filter(|_| !stop.is_cancelled()) else { break };
            let began = std::time::Instant::now();
            match crate::kept::step("collective_online", &profile, session(&app, &state, &data, &stop)).await.unwrap_or_else(|| Err(crate::kept::text())) {
                Ok(()) => break,
                Err(_) => {
                    if began.elapsed() > RETRY_MAX {
                        wait = RETRY_MIN;
                    }
                    tokio::select! {
                        _ = stop.cancelled() => break,
                        _ = tokio::time::sleep(wait) => {}
                    }
                    wait = (wait * 2).min(RETRY_MAX);
                }
            }
        }
        if !stop.is_cancelled() {
            if let Ok(mut held) = held().lock() {
                held.remove(&profile);
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_presence_socket_follows_the_server_address_and_its_security() {
        assert_eq!(socket_url("https://collective.example"), "wss://collective.example/v1/presence");
        assert_eq!(socket_url("http://127.0.0.1:7900/"), "ws://127.0.0.1:7900/v1/presence");
    }

    mod integration {
        use super::*;
        use crate::collective::testkit;
        use std::sync::Arc;

        #[tokio::test(flavor = "multi_thread")]
        async fn a_live_profile_holds_a_signed_presence_socket_reports_its_model_and_lets_go_on_stop() {
            let _turn = testkit::turn().await;
            let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            let base = format!("http://{}", listener.local_addr().unwrap());
            std::env::set_var(crate::collective::client::ENV, &base);
            let p = testkit::profile("online");
            let mut settings = crate::chat::load_settings(&p.data).unwrap();
            settings.provider = crate::chat::engine::Provider::Api;
            crate::chat::save_settings(&p.data, settings).unwrap();
            let app = p.app();
            ensure(app.handle(), &p.id);
            crate::collective::save(&p.state, &p.id, &crate::collective::Local { started: true, ..Default::default() }).unwrap();
            stop(&p.id);
            let token = tokio_util::sync::CancellationToken::new();
            let running = {
                let (handle, state, data, token) = (app.handle().clone(), p.state.clone(), Arc::clone(&p.data), token.clone());
                tokio::spawn(async move { session(&handle, &state, &data, &token).await })
            };
            let mut running = running;
            let (tx, mut incoming) = tokio::sync::mpsc::unbounded_channel::<tokio::net::TcpStream>();
            tokio::spawn(async move {
                while let Ok((tcp, _)) = listener.accept().await {
                    let mut head = [0u8; 64];
                    let seen = tcp.peek(&mut head).await.unwrap_or(0);
                    if !String::from_utf8_lossy(&head[..seen]).starts_with(&format!("GET {}", paths::PRESENCE)) {
                        continue;
                    }
                    if tx.send(tcp).is_err() {
                        return;
                    }
                }
            });
            let headers = std::sync::Arc::new(std::sync::Mutex::new(Vec::<(String, String)>::new()));
            let (mut socket, report) = loop {
                let tcp = tokio::select! {
                    accepted = incoming.recv() => accepted.unwrap(),
                    ended = &mut running => panic!("the session ended before connecting: {ended:?}"),
                    _ = tokio::time::sleep(Duration::from_secs(10)) => panic!("no connection"),
                };
                headers.lock().unwrap().clear();
                let kept = std::sync::Arc::clone(&headers);
                let handshake = tokio_tungstenite::accept_hdr_async(tcp, move |request: &tokio_tungstenite::tungstenite::handshake::server::Request, response| {
                    for (name, value) in request.headers() {
                        kept.lock().unwrap().push((name.to_string(), value.to_str().unwrap_or("").to_string()));
                    }
                    kept.lock().unwrap().push((":path".into(), request.uri().path().to_string()));
                    Ok(response)
                })
                .await;
                let Ok(mut socket) = handshake else { continue };
                assert!(headers.lock().unwrap().iter().any(|(n, v)| n == ":path" && v == paths::PRESENCE), "only the presence socket upgrades");
                match tokio::time::timeout(Duration::from_secs(10), socket.next()).await.unwrap() {
                    Some(Ok(Message::Text(text))) => break (socket, text.to_string()),
                    _ => continue,
                }
            };
            tokio::spawn(async move { while incoming.recv().await.is_some() {} });
            let names: Vec<String> = headers.lock().unwrap().iter().map(|(n, _)| n.clone()).collect();
            assert!(names.iter().any(|n| n == collective_protocol::headers::SIGNATURE) && names.iter().any(|n| n == collective_protocol::headers::ID), "{names:?}");
            assert!(headers.lock().unwrap().iter().any(|(n, v)| n == collective_protocol::headers::ID && *v == p.id));
            let report: PresenceReport = serde_json::from_str(&report).unwrap();
            assert!(!report.model_ok, "a profile with no model connected is not ready to answer");
            socket.send(Message::text(serde_json::to_string(&collective_protocol::conversations::Waiting { inbox: 0, outbox: 0 }).unwrap())).await.unwrap();
            socket.send(Message::text("not json")).await.unwrap();
            token.cancel();
            let closed = tokio::time::timeout(Duration::from_secs(10), async {
                loop {
                    match socket.next().await {
                        Some(Ok(Message::Close(_))) | None | Some(Err(_)) => return true,
                        Some(Ok(_)) => {}
                    }
                }
            })
            .await
            .unwrap();
            assert!(closed, "stopping closes the socket");
            assert_eq!(running.await.unwrap(), Ok(()));
            assert!(!model_ok(&p.data).await);
        }
    }
}
