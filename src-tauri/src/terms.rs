use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};
use crate::state::AppState;

const FILE: &str = "terms.json";

#[derive(Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct Stored {
    accepted_version: Option<String>,
    accepted_at: Option<i64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub accepted_version: Option<String>,
    pub current_version: String,
}

fn path(state: &AppState) -> std::path::PathBuf {
    state.users_root.parent().unwrap_or(&state.users_root).join(FILE)
}

fn read(state: &AppState) -> Stored {
    std::fs::read(path(state)).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

pub fn status(state: &AppState) -> Status {
    Status { accepted_version: read(state).accepted_version, current_version: crate::VERSION.into() }
}

pub fn accept(state: &AppState, now: i64) -> AppResult<Status> {
    let stored = Stored { accepted_version: Some(crate::VERSION.into()), accepted_at: Some(now) };
    let target = path(state);
    let partial = target.with_extension("partial");
    std::fs::write(&partial, serde_json::to_vec(&stored).map_err(|e| AppError::Internal(e.to_string()))?)?;
    std::fs::rename(&partial, &target)?;
    Ok(status(state))
}

#[tauri::command]
pub async fn terms_status(state: tauri::State<'_, AppState>) -> AppResult<Status> {
    Ok(status(&state))
}

#[tauri::command]
pub async fn terms_accept(state: tauri::State<'_, AppState>) -> AppResult<Status> {
    accept(&state, crate::commands::now_ms())
}

#[cfg(test)]
mod tests {
    #[test]
    fn acceptance_is_remembered_for_the_app_version_that_showed_the_terms() {
        let dir = std::env::temp_dir().join(format!("bs-terms-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let state = crate::state::AppState::open(dir.join("app")).unwrap();
        assert_eq!(super::status(&state).accepted_version, None);
        super::accept(&state, 1).unwrap();
        assert_eq!(super::status(&state).accepted_version.as_deref(), Some(crate::VERSION));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
