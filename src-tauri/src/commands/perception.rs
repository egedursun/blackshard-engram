use std::sync::atomic::Ordering;

use serde::Serialize;
use tauri::{AppHandle, State};

use super::common::Busy;
use crate::error::{AppError, AppResult};
use crate::perception::{self, PerceptionStatus};
use crate::state::AppState;

pub const CHANGED_EVENT: &str = "perception://changed";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub engine: PerceptionStatus,
    pub enabled: bool,
}

fn current<R: tauri::Runtime>(app: &AppHandle<R>, state: &AppState) -> Status {
    let engine = perception::status(app, &state.models_dir, state.perception_installing.load(Ordering::SeqCst));
    let enabled = state.active_data().ok().as_deref().is_some_and(perception::switched_on) && engine.ready;
    Status { engine, enabled }
}

fn announce<R: tauri::Runtime>(app: &AppHandle<R>, state: &AppState) {
    crate::alerts::emit_active(app, CHANGED_EVENT, current(app, state));
    state.search.media_changed();
}

#[crate::command]
pub async fn perception_status<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>) -> AppResult<Status> {
    Ok(current(&app, &state))
}

#[crate::command]
pub async fn perception_install<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>) -> AppResult<Status> {
    let inner = state.clone_inner();
    let data = state.active_data()?;
    {
        let _busy = Busy::acquire(&inner.perception_installing, super::common::already_downloading)?;
        inner.perception_transfer.begin();
        announce(&app, &state);
        let result = perception::install(app.clone(), inner.models_dir.clone(), std::sync::Arc::clone(&inner.perception_transfer)).await;
        let finished = super::speech::finish_transfer(result, &inner.perception_transfer, || perception::discard_partial(&inner.models_dir));
        if let Err(e) = finished {
            let _ = perception::set_switch(&data, false);
            drop(_busy);
            announce(&app, &state);
            return Err(e);
        }
    }
    if !perception::ready(&app, &inner.models_dir) {
        perception::set_switch(&data, false)?;
        announce(&app, &state);
        return Err(AppError::Model(crate::t!("core.perception.not_installed")));
    }
    perception::set_switch(&data, true)?;
    announce(&app, &state);
    Ok(current(&app, &state))
}

#[crate::command]
pub async fn perception_set<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, enabled: bool) -> AppResult<Status> {
    let data = state.active_data()?;
    if enabled && !perception::ready(&app, &state.models_dir) {
        return Err(AppError::Validation(crate::t!("core.perception.not_installed")));
    }
    perception::set_switch(&data, enabled)?;
    if !enabled {
        state.perception_engine.shutdown();
        state.perception_engine.arm();
    }
    announce(&app, &state);
    Ok(current(&app, &state))
}

#[crate::command]
pub async fn perception_remove<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>) -> AppResult<Status> {
    if state.perception_installing.load(Ordering::SeqCst) {
        return Err(AppError::Validation(crate::t!("core.perception.busy")));
    }
    let data = state.active_data()?;
    perception::set_switch(&data, false)?;
    let inner = state.clone_inner();
    super::common::blocking(move || {
        let removed = perception::remove(&inner.perception_engine, &inner.models_dir);
        inner.perception_engine.arm();
        removed
    })
    .await?;
    announce(&app, &state);
    Ok(current(&app, &state))
}

#[crate::command]
pub async fn perception_retry<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>) -> AppResult<Status> {
    let data = state.active_data()?;
    {
        let conn = data.conn()?;
        for scope in [perception::store::Scope::Engram, perception::store::Scope::Agent] {
            perception::store::retry_failed(&conn, scope)?;
        }
    }
    announce(&app, &state);
    Ok(current(&app, &state))
}
