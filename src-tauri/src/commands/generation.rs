use std::sync::atomic::Ordering;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Runtime, State};

use super::common::Busy;
use crate::error::{AppError, AppResult};
use crate::imagegen::{self, ImageStatus};
use crate::state::AppState;
use crate::user_data::UserData;

pub const CHANGED_EVENT: &str = "generation://changed";
const IMAGE_SETTING: &str = "generation.image";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GenerationStatus {
    pub image: ImageStatus,
    pub image_enabled: bool,
}

pub fn image_switch(data: &UserData) -> bool {
    data.conn().ok().and_then(|c| crate::db::get_setting(&c, IMAGE_SETTING).ok().flatten()).as_deref() == Some("1")
}

pub fn image_on<R: Runtime>(app: &AppHandle<R>, state: &AppState, data: &UserData) -> bool {
    image_switch(data) && imagegen::ready(app, &state.models_dir)
}

static APP: std::sync::OnceLock<AppHandle> = std::sync::OnceLock::new();

pub fn bind(app: AppHandle) {
    let _ = APP.set(app);
}

pub fn drawing_available(data: &UserData) -> bool {
    use tauri::Manager;
    APP.get().is_some_and(|app| image_on(app, &app.state::<AppState>(), data))
}

fn set_switch(data: &UserData, on: bool) -> AppResult<()> {
    crate::db::set_setting(&*data.conn()?, IMAGE_SETTING, if on { "1" } else { "0" })
}

fn current(app: &AppHandle, state: &AppState) -> GenerationStatus {
    let image = imagegen::status(app, &state.models_dir, state.image_installing.load(Ordering::SeqCst));
    let enabled = state.active_data().map(|d| image_switch(&d)).unwrap_or(false) && image.ready;
    GenerationStatus { image, image_enabled: enabled }
}

fn announce(app: &AppHandle, state: &AppState) {
    let _ = app.emit(CHANGED_EVENT, current(app, state));
}

#[tauri::command]
pub async fn generation_status(app: AppHandle, state: State<'_, AppState>) -> AppResult<GenerationStatus> {
    Ok({
    current(&app, &state)
})
}

#[tauri::command]
pub async fn generation_image_install(app: AppHandle, state: State<'_, AppState>) -> AppResult<GenerationStatus> {
    let inner = state.clone_inner();
    let data = state.active_data()?;
    {
        let _busy = Busy::acquire(&inner.image_installing, super::common::already_downloading)?;
        inner.image_transfer.begin();
        announce(&app, &state);
        let result = imagegen::install(app.clone(), inner.models_dir.clone(), std::sync::Arc::clone(&inner.image_transfer)).await;
        let finished = super::speech::finish_transfer(result, &inner.image_transfer, || imagegen::discard_partial(&inner.models_dir));
        if let Err(e) = finished {
            let _ = set_switch(&data, false);
            drop(_busy);
            announce(&app, &state);
            return Err(e);
        }
    }
    if !imagegen::ready(&app, &inner.models_dir) {
        set_switch(&data, false)?;
        announce(&app, &state);
        return Err(AppError::Model(crate::t!("core.image.not_installed")));
    }
    set_switch(&data, true)?;
    announce(&app, &state);
    Ok(current(&app, &state))
}

#[tauri::command]
pub async fn generation_image_set(app: AppHandle, state: State<'_, AppState>, enabled: bool) -> AppResult<GenerationStatus> {
    let data = state.active_data()?;
    if enabled && !imagegen::ready(&app, &state.models_dir) {
        return Err(AppError::Validation(crate::t!("core.image.not_installed")));
    }
    set_switch(&data, enabled)?;
    if !enabled {
        state.image_engine.shutdown();
    }
    announce(&app, &state);
    Ok(current(&app, &state))
}

#[tauri::command]
pub async fn generation_image_remove(app: AppHandle, state: State<'_, AppState>) -> AppResult<GenerationStatus> {
    if state.image_installing.load(Ordering::SeqCst) {
        return Err(AppError::Validation(crate::t!("core.image.busy")));
    }
    let data = state.active_data()?;
    set_switch(&data, false)?;
    let inner = state.clone_inner();
    super::common::blocking(move || imagegen::remove(&inner.image_engine, &inner.models_dir)).await?;
    announce(&app, &state);
    Ok(current(&app, &state))
}
