use tauri::State;

use crate::error::AppResult;
use crate::state::AppState;

#[crate::command]
pub async fn terms_status(state: State<'_, AppState>) -> AppResult<crate::terms::Status> {
    Ok(crate::terms::status(&state))
}

#[crate::command]
pub async fn terms_accept(state: State<'_, AppState>) -> AppResult<crate::terms::Status> {
    crate::terms::accept(&state, super::now_ms())
}
