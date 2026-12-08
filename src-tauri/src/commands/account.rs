use tauri::{AppHandle, State};
use zeroize::Zeroizing;

use super::common::{blocking, now_ms, validate_id};
use crate::error::{AppError, AppResult};
use crate::i18n;
use crate::memory;
use crate::profiles::{self, Profile};
use crate::state::AppState;

fn validate_profile_id(id: &str) -> AppResult<()> {
    validate_id(id, || crate::t!("core.commands.profile.invalid_id"))
}

#[tauri::command]
pub fn list_profiles(state: State<'_, AppState>) -> AppResult<Vec<Profile>> {
    state.list_profiles()
}

#[tauri::command]
pub async fn create_profile(state: State<'_, AppState>, name: String, birth_date: String, password: String, language: String) -> AppResult<Profile> {
    let password = Zeroizing::new(password);
    let language = i18n::parse_or_default(&language);
    let state = state.inner().clone();
    blocking(move || state.create_profile(&name, &birth_date, &password, language, now_ms())).await
}

#[tauri::command]
pub fn set_ui_language(state: State<'_, AppState>, language: String) -> AppResult<()> {
    if state.active_profile_id()?.is_none() {
        i18n::set(i18n::parse_or_default(&language));
    }
    Ok(())
}

#[tauri::command]
pub async fn set_profile_language(state: State<'_, AppState>, language: String) -> AppResult<Profile> {
    let language = i18n::Lang::parse(&language).ok_or_else(|| AppError::Validation(crate::t!("core.profile.unknown_language")))?;
    let state = state.inner().clone();
    blocking(move || state.set_profile_language(language)).await
}

#[tauri::command]
pub async fn sign_in(app: AppHandle, state: State<'_, AppState>, profile_id: String, password: String) -> AppResult<Profile> {
    let password = Zeroizing::new(password);
    validate_profile_id(&profile_id)?;
    let state = state.inner().clone();
    let shared = state.clone();
    let profile = blocking(move || state.sign_in(&profile_id, &password, now_ms())).await?;
    let _ = shared.serve.sync(&shared).await;
    crate::engrave::resume_pending(&app, &shared);
    if let Ok(data) = shared.active_data() {
        if let Ok(conn) = data.conn() {
            let _ = crate::agent::retry_failed_hearing(&conn);
        }
    }
    crate::tools::listen::kick(&app);
    Ok(profile)
}

#[tauri::command]
pub async fn change_password(app: AppHandle, state: State<'_, AppState>, current: String, next: String) -> AppResult<Profile> {
    let (current, next) = (Zeroizing::new(current), Zeroizing::new(next));
    let state = state.inner().clone();
    let shared = state.clone();
    let profile = blocking(move || state.change_password(&current, &next, now_ms())).await?;
    let _ = shared.serve.sync(&shared).await;
    crate::engrave::resume_pending(&app, &shared);
    Ok(profile)
}

#[tauri::command]
pub async fn sign_out(state: State<'_, AppState>) -> AppResult<()> {
    let state = state.inner().clone();
    blocking(move || state.sign_out()).await
}

#[tauri::command]
pub async fn delete_profile(state: State<'_, AppState>, profile_id: String, password: String) -> AppResult<()> {
    let password = Zeroizing::new(password);
    validate_profile_id(&profile_id)?;
    let state = state.inner().clone();
    blocking(move || state.delete_profile(&profile_id, &password, now_ms())).await
}

#[tauri::command]
pub fn active_profile(state: State<'_, AppState>) -> AppResult<Option<Profile>> {
    match state.active_profile_id()? {
        None => Ok(None),
        Some(id) => {
            let conn = state.registry_conn()?;
            profiles::get(&conn, &id)
        }
    }
}

#[tauri::command]
pub async fn update_birth_date(state: State<'_, AppState>, date: String) -> AppResult<Profile> {
    memory::validate_birth_date(&date)?;
    let profile_id = state.active_profile_id()?.ok_or_else(|| AppError::Validation(crate::t!("core.profile.select_user")))?;
    let tenant = state.active_data()?;
    let state = state.inner().clone();
    let search = state.search.clone();
    let profile = blocking(move || {
        let memories = tenant.conn()?;
        memory::check_birth(&memories, &date)?;
        let registry = state.registry_conn()?;
        profiles::set_birth_date(&registry, &profile_id, &date)?;
        memory::refresh_ranges(&memories, &date)?;
        profiles::get(&registry, &profile_id)?.ok_or_else(|| AppError::Internal(crate::t!("core.commands.profile.unreadable")))
    })
    .await;
    search.poke();
    profile
}
