use std::sync::atomic::Ordering;

use serde::Serialize;
use tauri::{AppHandle, Runtime, State};

use super::common::Busy;
use crate::error::{AppError, AppResult};
use crate::imagegen::{self, ImageStatus};
use crate::musicgen::{self, MusicStatus};
use crate::state::AppState;
use crate::user_data::UserData;

pub const CHANGED_EVENT: &str = "generation://changed";
const IMAGE_SETTING: &str = "generation.image";
const MUSIC_SETTING: &str = "generation.music";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GenerationStatus {
    pub image: ImageStatus,
    pub image_enabled: bool,
    pub music: MusicStatus,
    pub music_enabled: bool,
}

fn switch(data: &UserData, key: &str) -> bool {
    data.conn().ok().and_then(|c| crate::db::get_setting(&c, key).ok().flatten()).as_deref() == Some("1")
}

pub fn image_switch(data: &UserData) -> bool {
    switch(data, IMAGE_SETTING)
}

pub fn music_switch(data: &UserData) -> bool {
    switch(data, MUSIC_SETTING)
}

pub fn music_on<R: Runtime>(app: &AppHandle<R>, state: &AppState, data: &UserData) -> bool {
    music_switch(data) && musicgen::ready(app, &state.models_dir)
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

pub fn composing_available(data: &UserData) -> bool {
    use tauri::Manager;
    APP.get().is_some_and(|app| music_on(app, &app.state::<AppState>(), data))
}

fn set_switch(data: &UserData, on: bool) -> AppResult<()> {
    crate::db::set_setting(&*data.conn()?, IMAGE_SETTING, if on { "1" } else { "0" })
}

fn set_music(data: &UserData, on: bool) -> AppResult<()> {
    crate::db::set_setting(&*data.conn()?, MUSIC_SETTING, if on { "1" } else { "0" })
}

fn current<R: Runtime>(app: &AppHandle<R>, state: &AppState) -> GenerationStatus {
    let image = imagegen::status(app, &state.models_dir, state.image_installing.load(Ordering::SeqCst));
    let music = musicgen::status(app, &state.models_dir, state.music_installing.load(Ordering::SeqCst));
    let data = state.active_data().ok();
    let image_enabled = data.as_deref().is_some_and(image_switch) && image.ready;
    let music_enabled = data.as_deref().is_some_and(music_switch) && music.ready;
    GenerationStatus { image, image_enabled, music, music_enabled }
}

fn announce<R: Runtime>(app: &AppHandle<R>, state: &AppState) {
    crate::alerts::emit_active(app, CHANGED_EVENT, current(app, state));
}

#[crate::command]
pub async fn generation_status<R: Runtime>(app: AppHandle<R>, state: State<'_, AppState>) -> AppResult<GenerationStatus> {
    Ok(current(&app, &state))
}

#[crate::command]
pub async fn generation_image_install<R: Runtime>(app: AppHandle<R>, state: State<'_, AppState>) -> AppResult<GenerationStatus> {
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

#[crate::command]
pub async fn generation_image_set<R: Runtime>(app: AppHandle<R>, state: State<'_, AppState>, enabled: bool) -> AppResult<GenerationStatus> {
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

#[crate::command]
pub async fn generation_image_remove<R: Runtime>(app: AppHandle<R>, state: State<'_, AppState>) -> AppResult<GenerationStatus> {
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

#[crate::command]
pub async fn generation_music_install<R: Runtime>(app: AppHandle<R>, state: State<'_, AppState>) -> AppResult<GenerationStatus> {
    let inner = state.clone_inner();
    let data = state.active_data()?;
    {
        let _busy = Busy::acquire(&inner.music_installing, super::common::already_downloading)?;
        inner.music_transfer.begin();
        announce(&app, &state);
        let result = musicgen::install(app.clone(), inner.models_dir.clone(), std::sync::Arc::clone(&inner.music_transfer)).await;
        let finished = super::speech::finish_transfer(result, &inner.music_transfer, || musicgen::discard_partial(&inner.models_dir));
        if let Err(e) = finished {
            let _ = set_music(&data, false);
            drop(_busy);
            announce(&app, &state);
            return Err(e);
        }
    }
    if !musicgen::ready(&app, &inner.models_dir) {
        set_music(&data, false)?;
        announce(&app, &state);
        return Err(AppError::Model(crate::t!("core.music.not_installed")));
    }
    set_music(&data, true)?;
    announce(&app, &state);
    Ok(current(&app, &state))
}

#[crate::command]
pub async fn generation_music_set<R: Runtime>(app: AppHandle<R>, state: State<'_, AppState>, enabled: bool) -> AppResult<GenerationStatus> {
    let data = state.active_data()?;
    if enabled && !musicgen::ready(&app, &state.models_dir) {
        return Err(AppError::Validation(crate::t!("core.music.not_installed")));
    }
    set_music(&data, enabled)?;
    if !enabled {
        state.music_engine.shutdown();
    }
    announce(&app, &state);
    Ok(current(&app, &state))
}

#[crate::command]
pub async fn generation_music_remove<R: Runtime>(app: AppHandle<R>, state: State<'_, AppState>) -> AppResult<GenerationStatus> {
    if state.music_installing.load(Ordering::SeqCst) {
        return Err(AppError::Validation(crate::t!("core.music.busy")));
    }
    let data = state.active_data()?;
    set_music(&data, false)?;
    let inner = state.clone_inner();
    super::common::blocking(move || musicgen::remove(&inner.music_engine, &inner.models_dir)).await?;
    announce(&app, &state);
    Ok(current(&app, &state))
}
