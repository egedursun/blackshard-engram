use std::sync::Arc;

use tauri::{AppHandle, State};

use super::common::{blocking, now_ms, persona};
use crate::engrave::{self, Launch, Status};
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::user_data::UserData;

async fn current(state: &AppState, tenant: &Arc<UserData>) -> AppResult<Status> {
    let data = Arc::clone(tenant);
    let mut status = blocking(move || engrave::status(&data)).await?;
    status.tagging_ready = crate::tagging::ready(&state.models_dir);
    Ok(status)
}

pub(crate) fn ensure_tagging(state: &AppState) -> AppResult<()> {
    if crate::tagging::ready(&state.models_dir) {
        Ok(())
    } else {
        Err(AppError::Validation(crate::t!("core.engrave.tagging_missing")))
    }
}

pub(crate) async fn ensure_model(state: &AppState, tenant: &Arc<UserData>) -> AppResult<()> {
    let data = Arc::clone(tenant);
    let settings = blocking(move || crate::chat::load_settings(&data)).await?;
    super::chat::memory_backend(state, tenant, &settings).await.map(|_| ())
}

fn launch(app: AppHandle, state: &AppState, tenant: Arc<UserData>) -> AppResult<()> {
    let persona = persona(state)?;
    state.engrave.spawn(Launch { app, state: state.clone(), data: tenant, persona });
    Ok(())
}

#[crate::command]
pub async fn engrave_status(state: State<'_, AppState>) -> AppResult<Status> {
    let tenant = state.active_data()?;
    current(&state, &tenant).await
}

#[crate::command]
pub async fn engrave_start(app: AppHandle, state: State<'_, AppState>) -> AppResult<Status> {
    let tenant = state.active_data()?;
    ensure_tagging(&state)?;
    ensure_model(&state, &tenant).await?;
    let data = Arc::clone(&tenant);
    blocking(move || engrave::begin(&data, now_ms())).await?;
    launch(app, &state, Arc::clone(&tenant))?;
    current(&state, &tenant).await
}

#[crate::command]
pub async fn engrave_resume(app: AppHandle, state: State<'_, AppState>) -> AppResult<Status> {
    let tenant = state.active_data()?;
    if state.engrave.running(&tenant.profile_id) {
        return Err(AppError::Validation(crate::t!("core.engrave.already_running")));
    }
    ensure_tagging(&state)?;
    ensure_model(&state, &tenant).await?;
    let data = Arc::clone(&tenant);
    blocking(move || engrave::reopen(&data)).await?;
    launch(app, &state, Arc::clone(&tenant))?;
    current(&state, &tenant).await
}

#[crate::command]
pub async fn engrave_cancel(app: AppHandle, state: State<'_, AppState>) -> AppResult<Status> {
    let tenant = state.active_data()?;
    let inner = state.inner().clone();
    let data = Arc::clone(&tenant);
    blocking(move || inner.engrave.cancel(&data)).await?;
    engrave::emit(&app, &tenant);
    current(&state, &tenant).await
}
