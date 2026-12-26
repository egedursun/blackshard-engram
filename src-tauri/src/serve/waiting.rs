use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::time::Duration;

use axum::extract::State;
use axum::http::{header, HeaderMap};
use axum::response::Response;
use axum::Router;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use super::Config;
use crate::rules::{LOCAL, SERVE_WAITING_FILE, WORLD_AGENT};
use crate::state::AppState;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Spot {
    pub port: u16,
    pub lan: bool,
}

fn file(users_root: &Path, profile: &str) -> PathBuf {
    users_root.join(profile).join(SERVE_WAITING_FILE)
}

pub fn remember(users_root: &Path, profile: &str, config: Config) {
    let spot = Spot { port: config.port, lan: config.lan };
    if remembered(users_root, profile) == Some(spot) {
        return;
    }
    if let Ok(text) = serde_json::to_string(&spot) {
        let _ = std::fs::write(file(users_root, profile), text);
    }
}

pub fn forget(users_root: &Path, profile: &str) {
    let _ = std::fs::remove_file(file(users_root, profile));
}

pub fn remembered(users_root: &Path, profile: &str) -> Option<Spot> {
    let text = std::fs::read_to_string(file(users_root, profile)).ok()?;
    serde_json::from_str::<Spot>(&text).ok().filter(|s| Config { port: s.port, ..Config::default() }.validate().is_ok())
}

pub fn from_world(headers: &HeaderMap) -> bool {
    headers.get(header::USER_AGENT).and_then(|v| v.to_str().ok()).is_some_and(|agent| agent.starts_with(WORLD_AGENT))
}

pub async fn bind(addr: SocketAddr, retry: bool) -> std::io::Result<tokio::net::TcpListener> {
    let tries = if retry { LOCAL.serve_rebind_tries.max(1) } else { 1 };
    let mut left = tries;
    loop {
        match tokio::net::TcpListener::bind(addr).await {
            Err(e) if e.kind() == std::io::ErrorKind::AddrInUse && left > 1 => {
                left -= 1;
                tokio::time::sleep(Duration::from_millis(LOCAL.serve_rebind_ms as u64)).await;
            }
            done => return done,
        }
    }
}

struct Door<R: tauri::Runtime> {
    app: AppHandle<R>,
    owner: String,
}

impl<R: tauri::Runtime> Clone for Door<R> {
    fn clone(&self) -> Self {
        Self { app: self.app.clone(), owner: self.owner.clone() }
    }
}

async fn locked<R: tauri::Runtime>(State(door): State<Door<R>>, headers: HeaderMap) -> Response {
    door.app.state::<AppState>().serve.knock(&door.owner, &headers);
    super::error_response(&super::signed_out())
}

pub fn routes<R: tauri::Runtime>(app: AppHandle<R>, owner: String) -> Router {
    Router::new().fallback(locked::<R>).with_state(Door { app, owner })
}
