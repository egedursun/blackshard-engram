use tauri::State;

use super::common::{blocking, now_ms, Busy};
use crate::chat::{api, claude, codex};
use crate::error::{AppError, AppResult};
use crate::state::AppState;

#[tauri::command]
pub async fn claude_status() -> AppResult<claude::ClaudeStatus> {
    Ok(claude::status().await)
}

#[tauri::command]
pub async fn claude_install(state: State<'_, AppState>) -> AppResult<claude::ClaudeStatus> {
    let _busy = Busy::acquire(&state.chat.claude_installing, || AppError::Validation(crate::t!("core.commands.chat.claude_installing")))?;
    claude::install(&state.models_dir.join("claude-install.log")).await?;
    Ok(claude::status().await)
}

#[tauri::command]
pub async fn claude_login(state: State<'_, AppState>) -> AppResult<Option<String>> {
    let exe = claude::locate().await.ok_or_else(|| AppError::Validation(crate::t!("core.commands.chat.claude_install_first")))?;
    state.chat.claude_login.start("Claude", &exe, claude::LOGIN_ARGS).await
}

#[tauri::command]
pub async fn claude_login_cancel(state: State<'_, AppState>) -> AppResult<()> {
    state.chat.claude_login.cancel();
    Ok(())
}

#[tauri::command]
pub async fn claude_logout() -> AppResult<claude::ClaudeStatus> {
    let exe = claude::locate().await.ok_or_else(|| AppError::Validation(crate::t!("core.commands.chat.claude_missing")))?;
    claude::logout(&exe).await?;
    Ok(claude::status().await)
}

#[tauri::command]
pub async fn codex_status() -> AppResult<codex::CodexStatus> {
    Ok(codex::status().await)
}

#[tauri::command]
pub async fn codex_install(state: State<'_, AppState>) -> AppResult<codex::CodexStatus> {
    let _busy = Busy::acquire(&state.chat.codex_installing, || AppError::Validation(crate::t!("core.commands.chat.codex_installing")))?;
    codex::install(&state.models_dir.join("codex-install.log")).await?;
    Ok(codex::status().await)
}

#[tauri::command]
pub async fn codex_login(state: State<'_, AppState>) -> AppResult<Option<String>> {
    let exe = codex::locate().await.ok_or_else(|| AppError::Validation(crate::t!("core.commands.chat.codex_install_first")))?;
    state.chat.codex_login.start("Codex", &exe, codex::LOGIN_ARGS).await
}

#[tauri::command]
pub async fn codex_login_cancel(state: State<'_, AppState>) -> AppResult<()> {
    state.chat.codex_login.cancel();
    Ok(())
}

#[tauri::command]
pub async fn codex_logout() -> AppResult<codex::CodexStatus> {
    let exe = codex::locate().await.ok_or_else(|| AppError::Validation(crate::t!("core.commands.chat.codex_missing")))?;
    codex::logout(&exe).await?;
    Ok(codex::status().await)
}

#[tauri::command]
pub async fn codex_models() -> AppResult<Vec<codex::CodexModel>> {
    let exe = codex::locate().await.ok_or_else(|| AppError::Validation(crate::t!("core.commands.chat.codex_missing")))?;
    codex::models(&exe).await
}

#[tauri::command]
pub async fn api_providers() -> Vec<api::ProviderInfo> {
    api::providers()
}

#[tauri::command]
pub async fn api_connections(state: State<'_, AppState>) -> AppResult<Vec<api::Connection>> {
    let tenant = state.active_data()?;
    blocking(move || api::list_connections(&tenant)).await
}

#[tauri::command]
pub async fn api_connection_save(state: State<'_, AppState>, kind: String, key: Option<String>, base_url: Option<String>) -> AppResult<Vec<api::Connection>> {
    let key = key.map(zeroize::Zeroizing::new);
    let tenant = state.active_data()?;
    blocking(move || {
        api::save_connection(&tenant, &kind, key.as_deref().map(String::as_str), base_url.as_deref(), now_ms())?;
        api::list_connections(&tenant)
    })
    .await
}

#[tauri::command]
pub async fn api_connection_clear_key(state: State<'_, AppState>, kind: String) -> AppResult<Vec<api::Connection>> {
    let tenant = state.active_data()?;
    blocking(move || {
        api::clear_key(&tenant, &kind)?;
        api::list_connections(&tenant)
    })
    .await
}

#[tauri::command]
pub async fn api_connection_delete(state: State<'_, AppState>, kind: String) -> AppResult<Vec<api::Connection>> {
    let tenant = state.active_data()?;
    let list = blocking(move || {
        api::delete_connection(&tenant, &kind)?;
        api::list_connections(&tenant)
    })
    .await?;
    state.chat.gateway.stop().await;
    Ok(list)
}

#[tauri::command]
pub async fn api_models(state: State<'_, AppState>, refresh: bool) -> AppResult<Vec<api::ApiModel>> {
    let tenant = state.active_data()?;
    state.chat.gateway.models(&tenant, &state.models_dir, refresh).await
}

#[tauri::command]
pub async fn api_gateway_status(state: State<'_, AppState>) -> AppResult<api::GatewayStatus> {
    Ok({
    state.chat.gateway.status(&state.models_dir)
})
}
