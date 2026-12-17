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
        crate::chat::engine::Provider::Api => crate::chat::api::list_connections(data).is_ok_and(|c| !c.is_empty()),
    }
}

fn live(state: &AppState, profile: &str) -> Option<std::sync::Arc<UserData>> {
    let runtime = state.runtime(profile)?;
    super::load(state, profile).started.then(|| std::sync::Arc::clone(&runtime.data))
}

async fn session(app: &tauri::AppHandle, state: &AppState, data: &std::sync::Arc<UserData>, stop: &tokio_util::sync::CancellationToken) -> Result<(), String> {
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
    for (name, value) in signed.headers() {
        let header = tokio_tungstenite::tungstenite::http::HeaderName::from_bytes(name.as_bytes()).map_err(|e| e.to_string())?;
        upgrade.headers_mut().insert(header, HeaderValue::from_str(value.as_str()).map_err(|e| e.to_string())?);
    }
    upgrade.headers_mut().insert(collective_protocol::headers::RULES, HeaderValue::from_static(collective_protocol::rules::fingerprint()));
    let (mut socket, _) = tokio_tungstenite::connect_async(upgrade).await.map_err(|e| e.to_string())?;
    super::discovery::refresh_languages(state, data).await;
    super::ratings::flush(state, data).await;
    let mut check = tokio::time::interval(CHECK_EVERY);
    let mut watch = tokio::time::interval(WATCH_EVERY);
    let mut reported: Option<bool> = None;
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
            }
            _ = check.tick() => {
                let ok = model_ok(data).await;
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

pub fn ensure(app: &tauri::AppHandle, profile: &str) {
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
            match session(&app, &state, &data, &stop).await {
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
}
