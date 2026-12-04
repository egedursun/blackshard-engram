use std::sync::Arc;

use tauri::{AppHandle, State};

use super::common::{blocking, now_ms};
use crate::error::AppResult;
use crate::state::AppState;
use crate::tools::{registry::ServerInput, Hub, ServerView, TestResult};
use crate::user_data::UserData;

async fn change_and_list(state: &AppState, change: impl FnOnce(&Hub, &Arc<UserData>) -> AppResult<()> + Send + 'static) -> AppResult<Vec<ServerView>> {
    let tenant = state.active_data()?;
    let hub = state.tools.clone();
    blocking(move || {
        change(&hub, &tenant)?;
        hub.views(&tenant)
    })
    .await
}

#[tauri::command]
pub async fn tools_list(state: State<'_, AppState>) -> AppResult<Vec<ServerView>> {
    change_and_list(&state, |_, _| Ok(())).await
}

#[tauri::command]
pub async fn tools_save(state: State<'_, AppState>, input: ServerInput) -> AppResult<ServerView> {
    let tenant = state.active_data()?;
    let hub = state.tools.clone();
    blocking(move || hub.save(&tenant, &input, now_ms())).await
}

#[tauri::command]
pub async fn tools_test(state: State<'_, AppState>, input: ServerInput) -> AppResult<TestResult> {
    let tenant = state.active_data()?;
    state.tools.test(&tenant, &input).await
}

#[tauri::command]
pub async fn tools_delete(state: State<'_, AppState>, id: String) -> AppResult<Vec<ServerView>> {
    change_and_list(&state, move |hub, tenant| hub.delete(tenant, &id)).await
}

#[tauri::command]
pub async fn tools_set_enabled(state: State<'_, AppState>, id: String, enabled: bool) -> AppResult<Vec<ServerView>> {
    change_and_list(&state, move |hub, tenant| hub.set_enabled(tenant, &id, enabled)).await
}

#[tauri::command]
pub async fn tools_set_tool(state: State<'_, AppState>, id: String, tool: String, enabled: bool) -> AppResult<Vec<ServerView>> {
    change_and_list(&state, move |hub, tenant| hub.set_tool(tenant, &id, &tool, enabled)).await
}

#[tauri::command]
pub async fn tools_reconnect(state: State<'_, AppState>, id: String) -> AppResult<Vec<ServerView>> {
    change_and_list(&state, move |hub, tenant| hub.reconnect(tenant, &id)).await
}

#[tauri::command]
pub async fn tools_login(app: AppHandle, state: State<'_, AppState>, id: String) -> AppResult<String> {
    use tauri_plugin_opener::OpenerExt;
    let tenant = state.active_data()?;
    let url = state.tools.login(&tenant, &id).await?;
    let _ = app.opener().open_url(url.clone(), None::<&str>);
    Ok(url)
}

#[tauri::command]
pub async fn tools_login_cancel(state: State<'_, AppState>, id: String) -> AppResult<Vec<ServerView>> {
    state.tools.cancel(&id);
    change_and_list(&state, |_, _| Ok(())).await
}

#[tauri::command]
pub async fn tools_logout(state: State<'_, AppState>, id: String) -> AppResult<Vec<ServerView>> {
    change_and_list(&state, move |hub, tenant| hub.logout(tenant, &id)).await
}
