use tauri::State;

use super::common::{blocking, now_ms, Busy};
use crate::chat::{api, claude, codex, grok};
use crate::error::{AppError, AppResult};
use crate::state::AppState;

fn home(state: &AppState) -> AppResult<crate::chat::engine::Home> {
    Ok(crate::chat::engine::Home::of(state.active_data()?.as_ref()))
}

#[crate::command]
pub async fn claude_status(state: State<'_, AppState>) -> AppResult<claude::ClaudeStatus> {
    Ok(claude::status(&home(&state)?).await)
}

#[crate::command]
pub async fn claude_install(state: State<'_, AppState>) -> AppResult<claude::ClaudeStatus> {
    let _busy = Busy::acquire(&state.chat.claude_installing, || AppError::Validation(crate::t!("core.commands.chat.claude_installing")))?;
    claude::install(&state.models_dir.join("claude-install.log")).await?;
    Ok(claude::status(&home(&state)?).await)
}

#[crate::command]
pub async fn claude_login(state: State<'_, AppState>) -> AppResult<Option<String>> {
    let exe = claude::locate().await.ok_or_else(|| AppError::Validation(crate::t!("core.commands.chat.claude_install_first")))?;
    state.chat.claude_login.start("Claude", &exe, claude::LOGIN_ARGS, &home(&state)?).await
}

#[crate::command]
pub async fn claude_login_cancel(state: State<'_, AppState>) -> AppResult<()> {
    state.chat.claude_login.cancel();
    Ok(())
}

#[crate::command]
pub async fn claude_logout(state: State<'_, AppState>) -> AppResult<claude::ClaudeStatus> {
    let exe = claude::locate().await.ok_or_else(|| AppError::Validation(crate::t!("core.commands.chat.claude_missing")))?;
    let home = home(&state)?;
    claude::logout(&exe, &home).await?;
    Ok(claude::status(&home).await)
}

#[crate::command]
pub async fn codex_status(state: State<'_, AppState>) -> AppResult<codex::CodexStatus> {
    Ok(codex::status(&home(&state)?).await)
}

#[crate::command]
pub async fn codex_install(state: State<'_, AppState>) -> AppResult<codex::CodexStatus> {
    let _busy = Busy::acquire(&state.chat.codex_installing, || AppError::Validation(crate::t!("core.commands.chat.codex_installing")))?;
    codex::install(&state.models_dir.join("codex-install.log")).await?;
    Ok(codex::status(&home(&state)?).await)
}

#[crate::command]
pub async fn codex_login(state: State<'_, AppState>) -> AppResult<Option<String>> {
    let exe = codex::locate().await.ok_or_else(|| AppError::Validation(crate::t!("core.commands.chat.codex_install_first")))?;
    state.chat.codex_login.start("Codex", &exe, codex::LOGIN_ARGS, &home(&state)?).await
}

#[crate::command]
pub async fn codex_login_cancel(state: State<'_, AppState>) -> AppResult<()> {
    state.chat.codex_login.cancel();
    Ok(())
}

#[crate::command]
pub async fn codex_logout(state: State<'_, AppState>) -> AppResult<codex::CodexStatus> {
    let exe = codex::locate().await.ok_or_else(|| AppError::Validation(crate::t!("core.commands.chat.codex_missing")))?;
    let home = home(&state)?;
    codex::logout(&exe, &home).await?;
    Ok(codex::status(&home).await)
}

#[crate::command]
pub async fn codex_models(state: State<'_, AppState>) -> AppResult<Vec<codex::CodexModel>> {
    let exe = codex::locate().await.ok_or_else(|| AppError::Validation(crate::t!("core.commands.chat.codex_missing")))?;
    codex::models(&exe, &home(&state)?).await
}

#[crate::command]
pub async fn grok_status(state: State<'_, AppState>) -> AppResult<grok::GrokStatus> {
    Ok(grok::status(&home(&state)?).await)
}

#[crate::command]
pub async fn grok_install(state: State<'_, AppState>) -> AppResult<grok::GrokStatus> {
    let _busy = Busy::acquire(&state.chat.grok_installing, || AppError::Validation(crate::t!("core.commands.chat.grok_installing")))?;
    grok::install(&state.models_dir.join("grok-install.log")).await?;
    state.chat.forget_grok_catalog().await;
    Ok(grok::status(&home(&state)?).await)
}

#[crate::command]
pub async fn grok_login(state: State<'_, AppState>) -> AppResult<Option<String>> {
    let exe = grok::locate().await.ok_or_else(|| AppError::Validation(crate::t!("core.commands.chat.grok_install_first")))?;
    state.chat.forget_grok_catalog().await;
    state.chat.grok_login.start("Grok Build", &exe, grok::LOGIN_ARGS, &home(&state)?).await
}

#[crate::command]
pub async fn grok_login_cancel(state: State<'_, AppState>) -> AppResult<()> {
    state.chat.grok_login.cancel();
    Ok(())
}

#[crate::command]
pub async fn grok_logout(state: State<'_, AppState>) -> AppResult<grok::GrokStatus> {
    let exe = grok::locate().await.ok_or_else(|| AppError::Validation(crate::t!("core.commands.chat.grok_missing")))?;
    let home = home(&state)?;
    grok::logout(&exe, &home).await?;
    state.chat.forget_grok_catalog().await;
    Ok(grok::status(&home).await)
}

#[crate::command]
pub async fn grok_models(state: State<'_, AppState>) -> AppResult<Vec<grok::GrokModel>> {
    let exe = grok::locate().await.ok_or_else(|| AppError::Validation(crate::t!("core.commands.chat.grok_missing")))?;
    grok::models(&exe, &home(&state)?).await
}

#[crate::command]
pub async fn api_providers() -> Vec<api::ProviderInfo> {
    api::providers()
}

#[crate::command]
pub async fn api_connections(state: State<'_, AppState>) -> AppResult<Vec<api::Connection>> {
    let tenant = state.active_data()?;
    blocking(move || api::list_connections(&tenant)).await
}

#[crate::command]
pub async fn api_connection_save(state: State<'_, AppState>, kind: String, key: Option<String>, base_url: Option<String>) -> AppResult<Vec<api::Connection>> {
    let key = key.map(zeroize::Zeroizing::new);
    let tenant = state.active_data()?;
    blocking(move || {
        api::save_connection(&tenant, &kind, key.as_deref().map(String::as_str), base_url.as_deref(), now_ms())?;
        api::list_connections(&tenant)
    })
    .await
}

#[crate::command]
pub async fn api_connection_clear_key(state: State<'_, AppState>, kind: String) -> AppResult<Vec<api::Connection>> {
    let tenant = state.active_data()?;
    blocking(move || {
        api::clear_key(&tenant, &kind)?;
        api::list_connections(&tenant)
    })
    .await
}

#[crate::command]
pub async fn api_connection_delete(state: State<'_, AppState>, kind: String) -> AppResult<Vec<api::Connection>> {
    let tenant = state.active_data()?;
    let profile = tenant.profile_id.clone();
    let list = blocking(move || {
        api::delete_connection(&tenant, &kind)?;
        api::list_connections(&tenant)
    })
    .await?;
    state.chat.gateway.stop_profile(&profile).await;
    Ok(list)
}

#[crate::command]
pub async fn api_models(state: State<'_, AppState>, refresh: bool) -> AppResult<Vec<api::ApiModel>> {
    let tenant = state.active_data()?;
    state.chat.gateway.models(&tenant, &state.models_dir, refresh).await
}

#[crate::command]
pub async fn api_gateway_status(state: State<'_, AppState>) -> AppResult<api::GatewayStatus> {
    Ok({
    state.chat.gateway.status(&state.models_dir)
})
}

#[cfg(test)]
mod tests {
    mod integration {
        use super::super::*;
        use crate::testing::{caller, TestApp};

        #[tokio::test(flavor = "multi_thread")]
        async fn api_keys_are_kept_in_the_vault_and_only_a_hint_comes_back() {
            let t = TestApp::new("cmd-api");
            assert!(api_providers(caller()).await.iter().any(|p| p.kind == "openrouter"));
            let key = "sk-or-v1-0123456789abcdefSECRET";
            assert!(api_connection_save(caller(), t.state(), "openrouter".into(), None, None).await.is_err(), "a cloud provider needs a key");
            assert!(api_connection_save(caller(), t.state(), "openrouter".into(), Some("kısa".into()), None).await.is_err());
            assert!(api_connection_save(caller(), t.state(), "openrouter".into(), Some("sk or v1 with spaces".into()), None).await.is_err());
            assert!(api_connection_save(caller(), t.state(), "bilinmeyen".into(), Some(key.into()), None).await.is_err());
            let saved = api_connection_save(caller(), t.state(), "openrouter".into(), Some(format!("  {key}  ")), None).await.unwrap();
            assert_eq!(saved.len(), 1);
            assert!(saved[0].has_key && saved[0].key_hint.as_deref() == Some("sk-o••••CRET"));
            assert!(!serde_json::to_string(&saved).unwrap().contains(key), "the key itself never leaves the vault");
            let db = t.data().profile_dir.join("blackshard.db");
            let raw = std::fs::read(&db).unwrap_or_default();
            assert!(!raw.windows(key.len()).any(|w| w == key.as_bytes()), "the key is not stored in plain text");
            assert!(api_connection_clear_key(caller(), t.state(), "openrouter".into()).await.is_err(), "a cloud key can only be replaced, not removed");
            assert!(api_connection_save(caller(), t.state(), "ollama".into(), Some(key.into()), None).await.is_err(), "Ollama takes no key");
            assert!(api_connection_save(caller(), t.state(), "ollama".into(), None, Some("file:///etc/passwd".into())).await.is_err());
            assert!(api_connection_save(caller(), t.state(), "ollama".into(), None, Some("http://u:p@localhost:11434".into())).await.is_err(), "credentials never go in the address");
            let local = api_connection_save(caller(), t.state(), "ollama".into(), None, Some("http://localhost:11434/".into())).await.unwrap();
            assert_eq!(local.iter().find(|c| c.kind == "ollama").unwrap().base_url.as_deref(), Some("http://localhost:11434"));
            let vllm = api_connection_save(caller(), t.state(), "vllm".into(), Some(key.into()), None).await.unwrap();
            assert!(vllm.iter().find(|c| c.kind == "vllm").unwrap().has_key);
            let cleared = api_connection_clear_key(caller(), t.state(), "vllm".into()).await.unwrap();
            assert!(!cleared.iter().find(|c| c.kind == "vllm").unwrap().has_key);
            let left = api_connection_delete(caller(), t.state(), "openrouter".into()).await.unwrap();
            assert!(left.iter().all(|c| c.kind != "openrouter"));
            assert_eq!(api_connections(caller(), t.state()).await.unwrap().len(), 2);
            assert!(crate::chat::api::save_connection(&t.data(), "openrouter", None, None, 9).is_err(), "deleting a connection deletes its key too");
        }
    }
}
