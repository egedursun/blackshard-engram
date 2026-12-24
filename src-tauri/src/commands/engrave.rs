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
    status.styling = state.engrave.styling(&tenant.profile_id);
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

fn launch<R: tauri::Runtime>(app: AppHandle<R>, state: &AppState, tenant: Arc<UserData>) -> AppResult<()> {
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
pub async fn engrave_start<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>) -> AppResult<Status> {
    let tenant = state.active_data()?;
    ensure_tagging(&state)?;
    ensure_model(&state, &tenant).await?;
    let data = Arc::clone(&tenant);
    blocking(move || engrave::begin(&data, now_ms())).await?;
    launch(app, &state, Arc::clone(&tenant))?;
    current(&state, &tenant).await
}

#[crate::command]
pub async fn engrave_resume<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>) -> AppResult<Status> {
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
pub async fn engrave_cancel<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>) -> AppResult<Status> {
    let tenant = state.active_data()?;
    let inner = state.inner().clone();
    let data = Arc::clone(&tenant);
    blocking(move || inner.engrave.cancel(&data)).await?;
    engrave::emit(&app, &tenant);
    current(&state, &tenant).await
}

#[cfg(test)]
mod tests {
    mod integration {
        use crate::testdir::{Ipc, Signed};
        use serde_json::json;

        #[test]
        fn the_engrave_commands_report_status_refuse_without_a_tagging_model_and_cancel_cleanly() {
            let signed = Signed::new("engrave-commands");
            let ipc = Ipc::new(&signed.state, tauri::generate_handler![super::super::engrave_status, super::super::engrave_start, super::super::engrave_resume, super::super::engrave_cancel]);
            let status = ipc.call("engrave_status", json!({})).unwrap();
            assert_eq!((status["phase"].as_str(), status["taggingReady"].as_bool()), (Some("idle"), Some(false)));
            let refused = crate::i18n::within(crate::i18n::Lang::En, || ipc.call("engrave_start", json!({})));
            assert!(refused.is_err(), "an engrave needs the tagging model first");
            assert!(ipc.call("engrave_resume", json!({})).is_err());
            crate::engrave::begin(&signed.data(), 1).unwrap();
            assert_eq!(ipc.call("engrave_status", json!({})).unwrap()["phase"].as_str(), Some("running"));
            let cancelled = ipc.call("engrave_cancel", json!({})).unwrap();
            assert_eq!(cancelled["phase"].as_str(), Some("idle"), "cancelling clears the running job");
            signed.state.sign_out().unwrap();
            assert!(ipc.call("engrave_status", json!({})).is_err(), "nothing without a profile on screen");
        }
    }
}
