use tauri::State;

use crate::error::{AppError, AppResult};
use crate::mobile::{self, Invitation, Mode, Overview};
use crate::state::AppState;

fn owner(state: &AppState) -> AppResult<(String, String)> {
    let data = state.active_data()?;
    let conn = state.registry_conn()?;
    let profile = crate::profiles::get(&conn, &data.profile_id)?.ok_or_else(|| AppError::Validation(crate::t!("core.profile.not_found")))?;
    Ok((profile.id, profile.display_name))
}

#[crate::command]
pub async fn mobile_overview(state: State<'_, AppState>) -> AppResult<Overview> {
    let (profile, _) = owner(&state)?;
    mobile::overview(&state, &profile)
}

#[crate::command]
pub async fn mobile_invite(state: State<'_, AppState>, mode: Mode) -> AppResult<Invitation> {
    let (profile, name) = owner(&state)?;
    mobile::invite(&state, &profile, &name, mode).await
}

#[crate::command]
pub async fn mobile_cancel_invite(state: State<'_, AppState>) -> AppResult<()> {
    let (profile, _) = owner(&state)?;
    mobile::cancel_invite(&profile);
    Ok(())
}

#[crate::command]
pub async fn mobile_set_mode(state: State<'_, AppState>, mode: Mode) -> AppResult<Overview> {
    let (profile, _) = owner(&state)?;
    mobile::set_mode(&state, &profile, mode)?;
    mobile::overview(&state, &profile)
}

#[crate::command]
pub async fn mobile_unpair(state: State<'_, AppState>, device: String) -> AppResult<Overview> {
    let (profile, _) = owner(&state)?;
    mobile::unpair(&state, &profile, &device)?;
    mobile::overview(&state, &profile)
}

fn port(state: &AppState) -> AppResult<u16> {
    let (profile, _) = owner(state)?;
    mobile::port_of(&profile).ok_or_else(|| AppError::Validation(crate::t!("core.mobile.not_running")))
}

#[crate::command]
pub async fn mobile_firewall(state: State<'_, AppState>) -> AppResult<mobile::firewall::Firewall> {
    let port = port(&state)?;
    tauri::async_runtime::spawn_blocking(move || mobile::firewall::check(port)).await.map_err(|e| AppError::Internal(e.to_string()))
}

#[crate::command]
pub async fn mobile_firewall_allow(state: State<'_, AppState>) -> AppResult<mobile::firewall::Firewall> {
    let port = port(&state)?;
    tauri::async_runtime::spawn_blocking(move || mobile::firewall::allow(port)).await.map_err(|e| AppError::Internal(e.to_string()))?
}

#[crate::command]
pub async fn mobile_firewall_settings() -> AppResult<()> {
    tauri::async_runtime::spawn_blocking(mobile::firewall::open_settings).await.map_err(|e| AppError::Internal(e.to_string()))?
}
