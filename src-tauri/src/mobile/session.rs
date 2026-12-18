use std::path::{Path, PathBuf};

use futures_util::{AsyncReadExt, AsyncWriteExt};
use libp2p::PeerId;
use serde::{Deserialize, Serialize};
use tauri::Manager;

use super::dispatch::{self, Answer, Body};
use super::{wire, Pipe};
use crate::state::AppState;

const UPLOAD_LIMIT: usize = 1 << 30;
const ZIP_FROM: usize = 16 * 1024;

const STAGED_PATHS: &[(&str, &str)] = &[
    ("dna_add", "paths"),
    ("experience_import_file", "path"),
    ("experience_inspect_files", "paths"),
    ("media_pick_paths", "paths"),
    ("engram_inspect", "path"),
    ("engram_import", "path"),
    ("engram_export", "path"),
];

#[derive(Deserialize)]
#[serde(tag = "t", rename_all = "snake_case")]
enum Request {
    Hello,
    Pair {
        token: String,
        name: String,
    },
    Unlock {
        password: String,
    },
    Call {
        cmd: String,
        #[serde(default)]
        args: serde_json::Value,
        #[serde(default)]
        headers: serde_json::Map<String, serde_json::Value>,
        #[serde(default)]
        z: bool,
    },
    Upload {
        cmd: String,
        #[serde(default)]
        headers: serde_json::Map<String, serde_json::Value>,
        #[serde(default)]
        z: bool,
    },
    Stage {
        name: String,
    },
    File {
        path: String,
        #[serde(default)]
        start: u64,
        #[serde(default)]
        end: Option<u64>,
    },
    Events,
    Push {
        endpoint: String,
        p256dh: String,
        auth: String,
    },
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Hello {
    desktop: &'static str,
    profile: String,
    name: String,
    language: String,
    locked: bool,
    keychain: bool,
    mode: super::Mode,
    port: u16,
    ips: Vec<String>,
    vapid: Option<String>,
    relay: Vec<String>,
    stun: Vec<String>,
    collective: Option<String>,
    tunnel: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "snake_case")]
enum Reply<T: Serialize> {
    Ok(T),
    Bytes(usize),
    Zipped(usize),
    Err(serde_json::Value),
}

fn error(code: &str, message: String) -> serde_json::Value {
    serde_json::json!({ "code": code, "message": message })
}

fn hello(state: &AppState, profile: &str) -> Result<Hello, serde_json::Value> {
    let conn = state.registry_conn().map_err(|e| error("internal", e.to_string()))?;
    let found = crate::profiles::get(&conn, profile).map_err(|e| error("internal", e.to_string()))?.ok_or_else(|| error("not_found", crate::t!("core.profile.not_found")))?;
    let route = super::route_of(profile);
    Ok(Hello {
        desktop: crate::VERSION,
        profile: found.id,
        name: found.display_name,
        language: found.language,
        locked: state.runtime(profile).is_none(),
        keychain: super::store_of(profile) == Some(super::Store::Keychain),
        mode: super::mode_of(profile),
        port: super::port_of(profile).unwrap_or_default(),
        ips: super::addrs::all().iter().map(ToString::to_string).collect(),
        vapid: super::vapid_of(profile),
        relay: route.as_ref().map(|r| r.relay.clone()).unwrap_or_default(),
        stun: route.as_ref().map(|r| r.stun.clone()).unwrap_or_default(),
        collective: route.map(|r| r.collective),
        tunnel: super::port_of(profile).and_then(super::dev_tunnel),
    })
}

async fn reply<T: Serialize>(stream: &mut Pipe, value: Reply<T>) -> std::io::Result<()> {
    wire::write_json(stream, &value).await
}

pub async fn serve(state: AppState, profile: String, remote: PeerId, mut stream: Pipe) {
    let _ = handle(&state, &profile, remote, &mut stream).await;
    let _ = stream.close().await;
}

async fn handle(state: &AppState, profile: &str, remote: PeerId, stream: &mut Pipe) -> std::io::Result<()> {
    let request: Request = wire::read_json(stream).await?;
    let paired = super::device_of(profile, &remote).is_some();
    if let Request::Pair { token, name } = &request {
        if !super::take_pairing(profile, token) {
            return reply::<()>(stream, Reply::Err(error("pairing", crate::t!("core.mobile.qr_used")))).await;
        }
        let now = crate::commands::now_ms();
        let device = super::Device { id: remote.to_string(), name: clean_name(name), paired_at: now, last_seen: Some(now), push: None };
        if let Err(e) = super::add_device(state, profile, device) {
            return reply::<()>(stream, Reply::Err(error("internal", e.to_string()))).await;
        }
        return reply(stream, hello(state, profile).map_or_else(Reply::Err, Reply::Ok)).await;
    }
    if !paired {
        return reply::<()>(stream, Reply::Err(error("unpaired", crate::t!("core.mobile.unpaired")))).await;
    }
    match request {
        Request::Pair { .. } => Ok(()),
        Request::Hello => reply(stream, hello(state, profile).map_or_else(Reply::Err, Reply::Ok)).await,
        Request::Unlock { password } => {
            let password = zeroize::Zeroizing::new(password);
            let opened = unlock(state, profile, &password).await;
            match opened {
                Ok(()) => reply(stream, hello(state, profile).map_or_else(Reply::Err, Reply::Ok)).await,
                Err(e) => reply::<()>(stream, Reply::Err(error("validation", e.to_string()))).await,
            }
        }
        Request::Push { endpoint, p256dh, auth } => {
            let id = remote.to_string();
            let saved = super::update_device(state, profile, &id, |device| device.push = Some(super::secrets::Push { endpoint, p256dh, auth }));
            reply(stream, saved.map(|_| ()).map_err(|e| error("internal", e.to_string())).map_or_else(Reply::Err, Reply::Ok)).await
        }
        _ if state.runtime(profile).is_none() => reply::<()>(stream, Reply::Err(error("locked", crate::t!("core.mobile.locked")))).await,
        Request::Call { cmd, args, headers, z } => {
            if let Err(e) = staged_only(state, profile, &cmd, &args) {
                return reply::<()>(stream, Reply::Err(e)).await;
            }
            let Some(app) = super::app() else { return Ok(()) };
            let answer = dispatch::invoke(app, profile, &cmd, Body::Json(args), &headers).await;
            answer_back(stream, answer, z).await
        }
        Request::Upload { cmd, headers, z } => {
            let body = wire::read_body(stream, UPLOAD_LIMIT).await?;
            let Some(app) = super::app() else { return Ok(()) };
            let answer = dispatch::invoke(app, profile, &cmd, Body::Raw(body), &headers).await;
            answer_back(stream, answer, z).await
        }
        Request::Stage { name } => {
            let staged = stage(state, profile, &remote, &name, stream).await;
            match staged {
                Ok(path) => reply(stream, Reply::Ok(serde_json::json!({ "path": path.to_string_lossy() }))).await,
                Err(e) => reply::<()>(stream, Reply::Err(error("internal", e.to_string()))).await,
            }
        }
        Request::File { path, start, end } => send_file(state, profile, &path, start, end, stream).await,
        Request::Events => events(profile, stream).await,
    }
}

fn clean_name(raw: &str) -> String {
    let name: String = raw.chars().filter(|c| !c.is_control()).take(60).collect();
    let name = name.trim();
    if name.is_empty() {
        crate::t!("core.mobile.unnamed_device")
    } else {
        name.to_string()
    }
}

async fn unlock(state: &AppState, profile: &str, password: &str) -> crate::error::AppResult<()> {
    if state.runtime(profile).is_some() {
        return Ok(());
    }
    let owned = state.clone();
    let id = profile.to_string();
    let secret = zeroize::Zeroizing::new(password.to_string());
    crate::commands::blocking(move || owned.open_in_background(&id, &secret, crate::commands::now_ms())).await?;
    let Some(app) = super::app() else { return Ok(()) };
    crate::caller::on_behalf_of(Some(profile.to_string()), crate::commands::account::after_sign_in(app, state)).await;
    Ok(())
}

fn staging_of(state: &AppState, profile: &str, remote: &PeerId) -> PathBuf {
    super::staging_dir(state, profile).join(remote.to_string())
}

fn staged_only(state: &AppState, profile: &str, cmd: &str, args: &serde_json::Value) -> Result<(), serde_json::Value> {
    let Some((_, key)) = STAGED_PATHS.iter().find(|(name, _)| *name == cmd) else { return Ok(()) };
    let root = super::staging_dir(state, profile);
    let values: Vec<&str> = match args.get(*key) {
        Some(serde_json::Value::String(one)) => vec![one.as_str()],
        Some(serde_json::Value::Array(many)) => many.iter().filter_map(serde_json::Value::as_str).collect(),
        _ => Vec::new(),
    };
    let inside = |raw: &str| {
        let path = Path::new(raw);
        path.is_absolute() && path.starts_with(&root) && !path.components().any(|c| matches!(c, std::path::Component::ParentDir))
    };
    if values.iter().all(|v| inside(v)) {
        Ok(())
    } else {
        Err(error("validation", crate::t!("core.mobile.desktop_only")))
    }
}

async fn stage(state: &AppState, profile: &str, remote: &PeerId, name: &str, stream: &mut Pipe) -> std::io::Result<PathBuf> {
    let safe: String = Path::new(name).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default().chars().filter(|c| !c.is_control() && *c != '/' && *c != '\\').collect();
    let safe = if safe.is_empty() || safe == "." || safe == ".." { "file".to_string() } else { safe };
    let dir = staging_of(state, profile, remote).join(uuid::Uuid::new_v4().simple().to_string());
    tokio::fs::create_dir_all(&dir).await?;
    let path = dir.join(safe);
    let mut file = tokio::fs::File::create(&path).await?;
    loop {
        let chunk = wire::read_frame(stream, wire::CHUNK).await?;
        if chunk.is_empty() {
            break;
        }
        tokio::io::AsyncWriteExt::write_all(&mut file, &chunk).await?;
    }
    tokio::io::AsyncWriteExt::flush(&mut file).await?;
    Ok(path)
}

fn gzip(text: &str) -> std::io::Result<Vec<u8>> {
    let mut encoder = flate2::write::GzEncoder::new(Vec::with_capacity(text.len() / 4), flate2::Compression::default());
    std::io::Write::write_all(&mut encoder, text.as_bytes())?;
    encoder.finish()
}

async fn answer_back(stream: &mut Pipe, answer: Answer, zipped: bool) -> std::io::Result<()> {
    match answer {
        Answer::Json(text) if zipped && text.len() >= ZIP_FROM => {
            let packed = tokio::task::spawn_blocking(move || gzip(&text)).await.map_err(std::io::Error::other)??;
            reply::<()>(stream, Reply::Zipped(packed.len())).await?;
            wire::write_body(stream, &packed).await
        }
        Answer::Json(text) => {
            let value: serde_json::Value = serde_json::from_str(&text).unwrap_or(serde_json::Value::Null);
            reply(stream, Reply::Ok(value)).await
        }
        Answer::Raw(bytes) => {
            reply::<()>(stream, Reply::Bytes(bytes.len())).await?;
            wire::write_body(stream, &bytes).await
        }
        Answer::Error(value) => reply::<()>(stream, Reply::Err(value)).await,
    }
}

fn readable(state: &AppState, profile: &str, path: &Path) -> bool {
    let Some(app) = super::app() else { return false };
    let root = state.users_root.join(profile);
    path.is_absolute() && path.starts_with(&root) && !path.components().any(|c| matches!(c, std::path::Component::ParentDir)) && app.asset_protocol_scope().is_allowed(path)
}

async fn send_file(state: &AppState, profile: &str, raw: &str, start: u64, end: Option<u64>, stream: &mut Pipe) -> std::io::Result<()> {
    let path = PathBuf::from(raw);
    if !readable(state, profile, &path) {
        return reply::<()>(stream, Reply::Err(error("forbidden", crate::t!("core.mobile.file_forbidden")))).await;
    }
    let Ok(mut file) = tokio::fs::File::open(&path).await else {
        return reply::<()>(stream, Reply::Err(error("not_found", crate::t!("core.mobile.file_missing")))).await;
    };
    let size = file.metadata().await?.len();
    let start = start.min(size);
    let end = end.map(|e| e.saturating_add(1)).unwrap_or(size).clamp(start, size);
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    reply(stream, Reply::Ok(serde_json::json!({ "size": size, "start": start, "end": end, "type": crate::chat::files::mime_of(&name) }))).await?;
    tokio::io::AsyncSeekExt::seek(&mut file, std::io::SeekFrom::Start(start)).await?;
    let mut left = end - start;
    let mut buf = vec![0u8; wire::CHUNK];
    while left > 0 {
        let want = usize::try_from(left).unwrap_or(usize::MAX).min(buf.len());
        let read = tokio::io::AsyncReadExt::read(&mut file, &mut buf[..want]).await?;
        if read == 0 {
            break;
        }
        wire::write_frame(stream, &buf[..read]).await?;
        left -= read as u64;
    }
    wire::write_frame(stream, &[]).await
}

#[derive(Deserialize)]
struct Interest {
    #[serde(default)]
    on: Option<String>,
    #[serde(default)]
    off: Option<String>,
}

async fn events(profile: &str, stream: &mut Pipe) -> std::io::Result<()> {
    let mut deliveries = super::deliveries();
    let mut wanted: std::collections::HashSet<String> = std::collections::HashSet::new();
    let (mut reader, mut writer) = AsyncReadExt::split(stream);
    loop {
        tokio::select! {
            frame = wire::read_frame(&mut reader, wire::CHUNK) => {
                let Ok(frame) = frame else { break };
                let Ok(interest) = serde_json::from_slice::<Interest>(&frame) else { continue };
                if let Some(name) = interest.on {
                    wanted.insert(name);
                }
                if let Some(name) = interest.off {
                    wanted.remove(&name);
                }
            }
            delivery = deliveries.recv() => match delivery {
                Ok(delivery) => {
                    let ours = delivery.profile.as_deref().is_none_or(|owner| owner == profile);
                    if !ours || !wanted.contains(&delivery.event) {
                        continue;
                    }
                    let message = format!("{{\"e\":{},\"p\":{}}}", serde_json::Value::String(delivery.event.clone()), delivery.json);
                    if wire::write_frame(&mut writer, message.as_bytes()).await.is_err() {
                        break;
                    }
                }
                Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                Err(tokio::sync::broadcast::error::RecvError::Closed) => break,
            },
        }
    }
    let _ = writer.close().await;
    Ok(())
}
