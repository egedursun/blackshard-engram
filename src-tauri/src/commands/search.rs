use tauri::State;

use super::common::blocking;
use crate::brain::{self, BrainStats};
use crate::error::AppResult;
use crate::search::SearchStatus;
use crate::state::AppState;

#[tauri::command]
pub fn search_status(state: State<'_, AppState>) -> SearchStatus {
    state.search.status()
}

#[tauri::command]
pub fn search_retry(state: State<'_, AppState>) -> SearchStatus {
    state.search.retry();
    state.search.status()
}

#[tauri::command]
pub async fn brain_stats(state: State<'_, AppState>) -> AppResult<BrainStats> {
    let tenant = state.active_data()?;
    blocking(move || brain::stats(&*tenant.conn()?)).await
}
