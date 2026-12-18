use std::path::{Path, PathBuf};

use tauri::{AppHandle, State};
use zeroize::Zeroizing;

use super::common::{blocking, now_ms, path_string};
use crate::engram::{self, Estimate, Preview, Progress, SwitchedOff, EXTENSION};
use crate::error::{AppError, AppResult};
use crate::profiles::Profile;
use crate::state::AppState;

const MAX_SUGGESTED_CHARS: usize = 120;

fn invalid_path() -> AppError {
    AppError::Validation(crate::t!("core.engram.invalid_path"))
}

fn export_target(path: &str) -> AppResult<PathBuf> {
    let path = PathBuf::from(path);
    let named = path.extension().and_then(|e| e.to_str()) == Some(EXTENSION) && path.file_stem().is_some_and(|s| !s.is_empty());
    let parent_ok = path.parent().is_some_and(Path::is_dir);
    if !path.is_absolute() || !named || !parent_ok || path.is_dir() {
        return Err(invalid_path());
    }
    Ok(path)
}

fn engram_file(path: &str) -> AppResult<PathBuf> {
    let path = PathBuf::from(path);
    if !path.is_absolute() || !path.is_file() {
        return Err(invalid_path());
    }
    Ok(path)
}

fn emitter(app: AppHandle) -> impl Fn(Progress) {
    move |p: Progress| {
        crate::alerts::emit_all(&app, engram::PROGRESS_EVENT, p);
    }
}

#[crate::command]
pub async fn engram_estimate(state: State<'_, AppState>) -> AppResult<Estimate> {
    let data = state.active_data()?;
    let root = state.users_root.join(&data.profile_id);
    blocking(move || engram::estimate(&data, &root)).await
}

#[crate::command]
pub async fn engram_pick_save(app: AppHandle, suggested: String) -> AppResult<Option<String>> {
    let stem: String = suggested.chars().filter(|c| !c.is_control() && !matches!(c, '/' | '\\' | ':')).take(MAX_SUGGESTED_CHARS).collect();
    let name = format!("{}.{EXTENSION}", stem.trim());
    let picked = crate::commands::save_target(&app, name, Some(("BlackShard engram".into(), vec![EXTENSION]))).await?;
    Ok(picked.map(|mut p| {
        if p.extension().and_then(|e| e.to_str()) != Some(EXTENSION) {
            p.set_extension(EXTENSION);
        }
        path_string(&p)
    }))
}

#[crate::command]
pub async fn engram_pick_open(app: AppHandle) -> AppResult<Option<String>> {
    use tauri_plugin_dialog::DialogExt;
    blocking(move || {
        let picked = app.dialog().file().add_filter("BlackShard engram", &[EXTENSION]).blocking_pick_file();
        Ok(picked.and_then(|p| p.into_path().ok()).map(|p| path_string(&p)))
    })
    .await
}

#[crate::command]
pub async fn engram_export(app: AppHandle, state: State<'_, AppState>, path: String, password: String, file_password: String) -> AppResult<()> {
    let (password, file_password) = (Zeroizing::new(password), Zeroizing::new(file_password));
    let target = export_target(&path)?;
    let state = state.inner().clone();
    blocking(move || engram::export(&state, &target, &password, &file_password, &emitter(app))).await
}

#[crate::command]
pub async fn engram_inspect(path: String, password: String) -> AppResult<Preview> {
    let password = Zeroizing::new(password);
    let source = engram_file(&path)?;
    blocking(move || engram::inspect(&source, &password)).await
}

#[crate::command]
pub async fn engram_import(app: AppHandle, state: State<'_, AppState>, path: String, password: String) -> AppResult<Profile> {
    let password = Zeroizing::new(password);
    let source = engram_file(&path)?;
    let state = state.inner().clone();
    blocking(move || engram::import(&state, &source, &password, &emitter(app))).await
}

#[crate::command]
pub async fn engram_verify(state: State<'_, AppState>, password: String, file_password: String) -> AppResult<()> {
    let (password, file_password) = (Zeroizing::new(password), Zeroizing::new(file_password));
    engram::validate_file_password(&file_password)?;
    let state = state.inner().clone();
    blocking(move || {
        let id = state.active_profile_id()?.ok_or_else(|| AppError::Validation(crate::t!("core.profile.select_user")))?;
        state.unlock(&id, &password, now_ms()).map(|_| ())
    })
    .await
}

#[crate::command]
pub async fn engram_cancel() {
    engram::cancel();
}

#[crate::command]
pub async fn engram_reveal(app: AppHandle, path: String) -> AppResult<()> {
    use tauri_plugin_opener::OpenerExt;
    let path = PathBuf::from(path);
    if !path.is_absolute() || !path.exists() {
        return Err(invalid_path());
    }
    app.opener().reveal_item_in_dir(&path).map_err(|e| AppError::Internal(e.to_string()))
}

#[crate::command]
pub async fn engram_switched_off(state: State<'_, AppState>) -> AppResult<Option<SwitchedOff>> {
    let data = state.active_data()?;
    let conn = data.conn()?;
    let raw = crate::db::get_setting(&conn, engram::SWITCHED_OFF)?;
    Ok(raw.and_then(|r| serde_json::from_str(&r).ok()))
}

#[crate::command]
pub async fn engram_switched_off_seen(state: State<'_, AppState>) -> AppResult<()> {
    let data = state.active_data()?;
    let conn = data.conn()?;
    crate::db::delete_setting(&conn, engram::SWITCHED_OFF)
}
