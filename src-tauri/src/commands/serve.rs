use tauri::State;

use super::common::now_ms;
use crate::error::AppResult;
use crate::serve::{store, Config, CreatedKey, KeyLimits, KeyView, Status};
use crate::state::AppState;

#[crate::command]
pub async fn serve_status(state: State<'_, AppState>) -> AppResult<Status> {
    state.serve.status(&state)
}

#[crate::command]
pub async fn serve_configure(state: State<'_, AppState>, config: Config) -> AppResult<Status> {
    let data = state.active_data()?;
    if let Some(other) = state.serve.port_owner(config.port, &data.profile_id).filter(|_| config.enabled) {
        return Err(crate::error::AppError::Validation(state.serve.taken_message(&state, config.port, &other)));
    }
    {
        let conn = data.conn()?;
        store::save_config(&conn, config)?;
    }
    let _ = state.serve.sync(&state).await;
    state.serve.status(&state)
}

#[crate::command]
pub async fn serve_key_create(state: State<'_, AppState>, name: String, limits: Option<KeyLimits>) -> AppResult<CreatedKey> {
    let data = state.active_data()?;
    let conn = data.conn()?;
    store::create_key(&conn, &name, limits.unwrap_or_default(), now_ms())
}

#[crate::command]
pub async fn serve_key_update(state: State<'_, AppState>, id: String, limits: KeyLimits) -> AppResult<KeyView> {
    let data = state.active_data()?;
    let conn = data.conn()?;
    store::update_key(&conn, &id, limits, now_ms())
}

#[crate::command]
pub async fn serve_key_forget_speaker(app: tauri::AppHandle, state: State<'_, AppState>, id: String) -> AppResult<Vec<KeyView>> {
    let data = state.active_data()?;
    let keys = {
        let conn = data.conn()?;
        store::set_key_speaker(&conn, &id, None)?
    };
    crate::alerts::emit_active(&app, crate::serve::STATUS_EVENT, ());
    Ok(keys)
}

#[crate::command]
pub async fn serve_key_set_person(app: tauri::AppHandle, state: State<'_, AppState>, id: String, person_id: Option<String>) -> AppResult<KeyView> {
    let data = state.active_data()?;
    let key = {
        let conn = data.conn()?;
        store::set_key_person(&conn, &id, person_id.as_deref())?
    };
    crate::alerts::emit_active(&app, crate::serve::STATUS_EVENT, ());
    Ok(key)
}

#[crate::command]
pub async fn serve_key_set_keep(app: tauri::AppHandle, state: State<'_, AppState>, id: String, keep: bool) -> AppResult<KeyView> {
    let data = state.active_data()?;
    let key = {
        let conn = data.conn()?;
        store::set_key_keep(&conn, &id, keep)?
    };
    crate::alerts::emit_active(&app, crate::serve::STATUS_EVENT, ());
    Ok(key)
}

#[crate::command]
pub async fn serve_key_revoke(state: State<'_, AppState>, id: String) -> AppResult<Vec<KeyView>> {
    let data = state.active_data()?;
    let conn = data.conn()?;
    store::revoke_key(&conn, &id)
}
