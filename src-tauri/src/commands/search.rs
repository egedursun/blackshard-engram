use tauri::State;

use super::common::blocking;
use crate::brain::{self, BrainStats};
use crate::error::{AppError, AppResult};
use crate::search::SearchStatus;
use crate::state::AppState;

#[tauri::command]
pub async fn search_status(state: State<'_, AppState>) -> AppResult<SearchStatus> {
    Ok({
    state.search.status()
})
}

#[tauri::command]
pub async fn search_retry(state: State<'_, AppState>) -> AppResult<SearchStatus> {
    Ok({
    state.search.retry();
    state.search.status()
})
}

#[tauri::command]
pub async fn brain_stats(state: State<'_, AppState>) -> AppResult<BrainStats> {
    let tenant = state.active_data()?;
    blocking(move || {
        let mut stats = brain::stats(&*tenant.conn()?)?;
        stats.body = stats.body && tenant.body_dir.join("model").join("body.glb").is_file();
        Ok(stats)
    })
    .await
}

fn vision_status_or_err(state: &AppState) -> AppResult<crate::vision::Status> {
    state.search.vision_status().ok_or_else(|| AppError::Internal(crate::t!("core.search.vision_paths_missing")))
}

#[tauri::command]
pub async fn vision_status(state: State<'_, AppState>) -> AppResult<crate::vision::Status> {
    vision_status_or_err(&state)
}

#[tauri::command]
pub async fn vision_install(state: State<'_, AppState>) -> AppResult<crate::vision::Status> {
    let search = state.search.clone();
    search.resume_vision();
    search.install_vision().await?;
    vision_status_or_err(&state)
}
