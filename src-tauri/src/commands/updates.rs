use std::sync::Arc;

use tauri::{AppHandle, State};

use crate::error::AppResult;
use crate::updater::{Status, Updates};

#[crate::command]
pub async fn updates_status(app: AppHandle, updates: State<'_, Arc<Updates>>) -> AppResult<Status> {
    Ok(crate::updater::refresh(&app, &updates))
}

#[crate::command]
pub async fn updates_check(app: AppHandle, updates: State<'_, Arc<Updates>>) -> AppResult<Status> {
    Ok(crate::updater::check_in_background(&app, &updates, true))
}

#[crate::command]
pub async fn updates_install(app: AppHandle, updates: State<'_, Arc<Updates>>) -> AppResult<Status> {
    Ok(crate::updater::install_soon(&app, &updates))
}

#[crate::command]
pub async fn updates_later(app: AppHandle, updates: State<'_, Arc<Updates>>) -> AppResult<Status> {
    Ok(crate::updater::install_later(&app, &updates))
}
