pub mod chunks;
pub mod client;
pub mod keys;
pub mod open;
pub mod setup;
pub mod sync;
#[cfg(test)]
mod tests;

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use crate::error::AppResult;
use crate::state::AppState;

pub const LOCAL_DIR: &str = "sync";
pub const SYNC_EVENT: &str = "collective://sync";
pub const SYNC_EVERY_MS: i64 = 60 * 60_000;
pub const MANIFEST_FORMAT: u16 = 1;

pub fn random<const N: usize>() -> [u8; N] {
    use chacha20poly1305::aead::{rand_core::RngCore, OsRng};
    let mut out = [0u8; N];
    OsRng.fill_bytes(&mut out);
    out
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Note {
    RemoteDeleted,
    Removed,
    BalanceOut,
    ReservationShort,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct Local {
    pub started: bool,
    pub last_sync_at: Option<i64>,
    pub generation: u64,
    pub bytes: u64,
    pub note: Option<Note>,
    pub last_error: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct Piece {
    pub id: String,
    pub size: u64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct ManifestEntry {
    pub name: String,
    #[serde(default)]
    pub dir: bool,
    #[serde(default)]
    pub pieces: Vec<Piece>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Manifest {
    pub format: u16,
    pub app_version: String,
    pub db_version: i64,
    pub synced_at: i64,
    pub profile_id: String,
    pub name: String,
    pub birth_date: Option<String>,
    pub created_at: i64,
    pub language: String,
    pub gender: String,
    pub ancestors: Vec<String>,
    pub bytes: u64,
    pub entries: Vec<ManifestEntry>,
}

pub fn local_dir(state: &AppState, profile: &str) -> PathBuf {
    state.users_root.join(profile).join(LOCAL_DIR)
}

pub fn load(state: &AppState, profile: &str) -> Local {
    std::fs::read(local_dir(state, profile).join("state.json")).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

pub fn save(state: &AppState, profile: &str, local: &Local) -> AppResult<()> {
    write_json(&local_dir(state, profile).join("state.json"), local)
}

pub fn write_json<T: Serialize>(path: &std::path::Path, value: &T) -> AppResult<()> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let partial = path.with_extension("partial");
    std::fs::write(&partial, serde_json::to_vec(value).map_err(|e| crate::error::AppError::Internal(e.to_string()))?)?;
    std::fs::rename(&partial, path)?;
    Ok(())
}

#[derive(Default)]
struct Runs {
    active: HashMap<String, bool>,
    cancelled: std::collections::HashSet<String>,
}

static RUNS: std::sync::LazyLock<Mutex<Runs>> = std::sync::LazyLock::new(|| Mutex::new(Runs::default()));

fn runs() -> std::sync::MutexGuard<'static, Runs> {
    RUNS.lock().unwrap_or_else(|e| e.into_inner())
}

pub fn running(profile: &str) -> bool {
    runs().active.contains_key(profile)
}

pub fn cancelled(profile: &str) -> bool {
    runs().cancelled.contains(profile)
}

pub fn cancel(profile: &str) {
    let mut runs = runs();
    if runs.active.contains_key(profile) {
        runs.cancelled.insert(profile.to_string());
    }
}

pub fn request(app: &tauri::AppHandle, profile: &str) {
    {
        let mut runs = runs();
        if let Some(again) = runs.active.get_mut(profile) {
            *again = true;
            return;
        }
        runs.active.insert(profile.to_string(), false);
        runs.cancelled.remove(profile);
    }
    let app = app.clone();
    let profile = profile.to_string();
    tauri::async_runtime::spawn(async move {
        loop {
            sync::run_logged(&app, &profile).await;
            let mut runs = runs();
            let again = runs.active.get(&profile).copied().unwrap_or(false) && !runs.cancelled.contains(&profile);
            if again {
                runs.active.insert(profile.clone(), false);
                continue;
            }
            runs.active.remove(&profile);
            runs.cancelled.remove(&profile);
            break;
        }
    });
}

pub async fn settle(profile: &str) {
    while running(profile) {
        tokio::time::sleep(std::time::Duration::from_millis(300)).await;
    }
}

pub fn spawn_scheduler(app: tauri::AppHandle) {
    use tauri::Manager;
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(std::time::Duration::from_secs(60)).await;
            let Some(state) = app.try_state::<AppState>() else { continue };
            let now = crate::commands::now_ms();
            for runtime in state.open_runtimes() {
                let profile = runtime.data.profile_id.clone();
                let local = load(&state, &profile);
                let due = local.started && local.last_sync_at.is_none_or(|at| now - at >= SYNC_EVERY_MS);
                if (due || sync::password_waiting(&state, &profile)) && !running(&profile) {
                    request(&app, &profile);
                }
            }
        }
    });
}
