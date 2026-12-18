use std::sync::Arc;

use tauri::{AppHandle, State};

use super::common::{blocking, now_ms};
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::tools::{registry::ServerInput, Hub, ServerView, TestResult};
use crate::user_data::UserData;

async fn change_and_list(state: &AppState, change: impl FnOnce(&Hub, &Arc<UserData>) -> AppResult<()> + Send + 'static) -> AppResult<Vec<ServerView>> {
    let tenant = state.active_data()?;
    let hub = state.active_tools()?;
    blocking(move || {
        change(&hub, &tenant)?;
        hub.views(&tenant)
    })
    .await
}

#[crate::command]
pub async fn tools_list(state: State<'_, AppState>) -> AppResult<Vec<ServerView>> {
    change_and_list(&state, |_, _| Ok(())).await
}

#[crate::command]
pub async fn tools_save(state: State<'_, AppState>, input: ServerInput) -> AppResult<ServerView> {
    let tenant = state.active_data()?;
    let hub = state.active_tools()?;
    blocking(move || hub.save(&tenant, &input, now_ms())).await
}

#[crate::command]
pub async fn tools_test(state: State<'_, AppState>, input: ServerInput) -> AppResult<TestResult> {
    let tenant = state.active_data()?;
    state.tools_for(&tenant.profile_id)?.test(&tenant, &input).await
}

#[crate::command]
pub async fn tools_delete(state: State<'_, AppState>, id: String) -> AppResult<Vec<ServerView>> {
    change_and_list(&state, move |hub, tenant| hub.delete(tenant, &id)).await
}

#[crate::command]
pub async fn tools_set_enabled(state: State<'_, AppState>, id: String, enabled: bool) -> AppResult<Vec<ServerView>> {
    change_and_list(&state, move |hub, tenant| hub.set_enabled(tenant, &id, enabled)).await
}

#[crate::command]
pub async fn tools_set_in_specters(state: State<'_, AppState>, id: String, on: bool) -> AppResult<Vec<ServerView>> {
    change_and_list(&state, move |hub, tenant| hub.set_in_specters(tenant, &id, on)).await
}

#[crate::command]
pub async fn tools_set_tool(state: State<'_, AppState>, id: String, tool: String, enabled: bool) -> AppResult<Vec<ServerView>> {
    change_and_list(&state, move |hub, tenant| hub.set_tool(tenant, &id, &tool, enabled)).await
}

#[crate::command]
pub async fn tools_reconnect(state: State<'_, AppState>, id: String) -> AppResult<Vec<ServerView>> {
    change_and_list(&state, move |hub, tenant| hub.reconnect(tenant, &id)).await
}

#[crate::command]
pub async fn tools_login(app: AppHandle, state: State<'_, AppState>, id: String) -> AppResult<String> {
    use tauri_plugin_opener::OpenerExt;
    let tenant = state.active_data()?;
    let url = state.tools_for(&tenant.profile_id)?.login(&tenant, &id).await?;
    let _ = app.opener().open_url(url.clone(), None::<&str>);
    Ok(url)
}

#[crate::command]
pub async fn tools_login_cancel(state: State<'_, AppState>, id: String) -> AppResult<Vec<ServerView>> {
    state.active_tools()?.cancel(&id);
    change_and_list(&state, |_, _| Ok(())).await
}

#[crate::command]
pub async fn tools_logout(state: State<'_, AppState>, id: String) -> AppResult<Vec<ServerView>> {
    change_and_list(&state, move |hub, tenant| hub.logout(tenant, &id)).await
}

#[crate::command]
pub async fn tools_approvals(state: State<'_, AppState>) -> AppResult<Vec<crate::tools::approval::Request>> {
    Ok(state.active_tools()?.approvals().pending())
}

#[crate::command]
pub async fn tools_approval_decide(state: State<'_, AppState>, id: String, choice: crate::tools::approval::Choice, pattern: Option<String>) -> AppResult<bool> {
    use crate::tools::approval::{Choice, Scope};
    use crate::tools::computer::rules;
    if choice == Choice::Always {
        let request = state.active_tools()?.approvals().pending().into_iter().find(|r| r.id == id).ok_or_else(|| AppError::Validation(crate::t!("core.approvals.gone")))?;
        let kind = match request.scope {
            Scope::Shell => rules::Kind::Shell,
            Scope::Read => rules::Kind::Read,
            Scope::Write => rules::Kind::Write,
            Scope::App => rules::Kind::App,
            Scope::Pay => {
                let data = state.active_data()?;
                blocking(move || crate::collective::outgoing::set_paid_without_asking(&data, true)).await?;
                return Ok(state.active_tools()?.approvals().decide(&id, choice));
            }
            Scope::Screen | Scope::Open => return Err(AppError::Validation(crate::t!("core.approvals.gone"))),
        };
        let pattern = pattern.or(request.suggestion).ok_or_else(|| AppError::Validation(crate::t!("core.computer.rule_too_wide")))?;
        let data = state.active_data()?;
        blocking(move || rules::add(&data, kind, &pattern, now_ms()).map(|_| ())).await?;
    }
    Ok(state.active_tools()?.approvals().decide(&id, choice))
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Permissions {
    pub rules: Vec<crate::tools::computer::rules::Rule>,
    pub apps: crate::tools::computer::rules::Apps,
    pub blocked_default: Vec<String>,
}

fn permissions_of(data: &crate::user_data::UserData) -> AppResult<Permissions> {
    use crate::tools::computer::rules;
    Ok(Permissions { rules: rules::load(data)?, apps: rules::apps(data)?, blocked_default: rules::BLOCKED_DEFAULT.iter().map(|s| s.to_string()).collect() })
}

#[crate::command]
pub async fn permissions_get(state: State<'_, AppState>) -> AppResult<Permissions> {
    let data = state.active_data()?;
    blocking(move || permissions_of(&data)).await
}

#[crate::command]
pub async fn permission_rule_add(state: State<'_, AppState>, kind: crate::tools::computer::rules::Kind, pattern: String) -> AppResult<Permissions> {
    let data = state.active_data()?;
    blocking(move || {
        crate::tools::computer::rules::add(&data, kind, &pattern, now_ms())?;
        permissions_of(&data)
    })
    .await
}

#[crate::command]
pub async fn permission_rule_remove(state: State<'_, AppState>, id: String) -> AppResult<Permissions> {
    let data = state.active_data()?;
    blocking(move || {
        crate::tools::computer::rules::remove(&data, &id)?;
        permissions_of(&data)
    })
    .await
}

#[crate::command]
pub async fn blocked_apps_save(state: State<'_, AppState>, blocked: Vec<String>) -> AppResult<Permissions> {
    let data = state.active_data()?;
    blocking(move || {
        crate::tools::computer::rules::save_apps(&data, &crate::tools::computer::rules::Apps { blocked })?;
        permissions_of(&data)
    })
    .await
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JobOutput {
    pub job: crate::tools::computer::jobs::JobView,
    pub output: String,
    pub offset: u64,
    pub more: bool,
}

#[crate::command]
pub async fn helpers_list(state: State<'_, AppState>, session_id: String) -> AppResult<Vec<crate::agent::subagents::HelperView>> {
    let data = state.active_data()?;
    super::common::blocking(move || crate::agent::subagents::of_session(&*data.conn()?, &session_id)).await
}

#[crate::command]
pub async fn helpers_of_run(state: State<'_, AppState>, run_id: String) -> AppResult<Vec<crate::agent::subagents::HelperView>> {
    let data = state.active_data()?;
    super::common::blocking(move || crate::agent::subagents::of_run(&*data.conn()?, &run_id)).await
}

#[crate::command]
pub async fn helper_transcript(state: State<'_, AppState>, run_id: String, index: usize) -> AppResult<Option<crate::agent::subagents::Transcript>> {
    let data = state.active_data()?;
    super::common::blocking(move || crate::agent::subagents::transcript(&*data.conn()?, &run_id, index)).await
}

#[crate::command]
pub async fn helper_stop(run_id: String, index: Option<usize>) -> usize {
    crate::agent::subagents::stop(&run_id, index)
}

#[crate::command]
pub async fn helper_message(app: tauri::AppHandle, state: State<'_, AppState>, run_id: String, index: usize, text: String) -> AppResult<bool> {
    let data = state.active_data()?;
    crate::agent::subagents::message(&app, &data, &run_id, index, &text, false, true)?;
    Ok(true)
}

#[crate::command]
pub async fn shell_jobs(state: State<'_, AppState>, session_id: String) -> AppResult<Vec<crate::tools::computer::jobs::JobView>> {
    Ok(state.active_tools()?.jobs().list(&session_id))
}

#[crate::command]
pub async fn shell_job_output(state: State<'_, AppState>, id: String, since: Option<u64>) -> AppResult<Option<JobOutput>> {
    Ok(state.active_tools()?.jobs().read(&id, since.unwrap_or(0)).map(|(output, offset, more, job)| JobOutput { job, output, offset, more }))
}

#[crate::command]
pub async fn shell_job_stop(state: State<'_, AppState>, id: String) -> AppResult<bool> {
    Ok(state.active_tools()?.jobs().stop(&id))
}

#[crate::command]
pub async fn chat_questions(state: State<'_, AppState>) -> AppResult<Vec<crate::tools::question::Question>> {
    Ok(state.active_tools()?.questions().pending())
}

#[crate::command]
pub async fn chat_question_answer(state: State<'_, AppState>, id: String, answer: crate::tools::question::Answer) -> AppResult<bool> {
    Ok(state.active_tools()?.questions().answer(&id, answer))
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ComputerStatus {
    pub settings: crate::tools::computer::Settings,
    pub sandbox: bool,
    pub access: crate::tools::computer::screen::Access,
}

fn status_of(tenant: &UserData) -> AppResult<ComputerStatus> {
    Ok(ComputerStatus { settings: crate::tools::computer::load(tenant)?, sandbox: crate::tools::computer::sandbox_available(), access: crate::tools::computer::screen::access() })
}

#[crate::command]
pub async fn computer_status(state: State<'_, AppState>) -> AppResult<ComputerStatus> {
    let tenant = state.active_data()?;
    blocking(move || status_of(&tenant)).await
}

#[crate::command]
pub async fn computer_save(app: AppHandle, state: State<'_, AppState>, settings: crate::tools::computer::Settings) -> AppResult<ComputerStatus> {
    let tenant = state.active_data()?;
    let status = blocking(move || {
        crate::tools::computer::save(&tenant, &settings)?;
        status_of(&tenant)
    })
    .await?;
    crate::alerts::emit_all(&app, crate::tools::CHANGED_EVENT, ());
    Ok(status)
}

#[crate::command]
pub async fn computer_request_access(kind: String) -> AppResult<crate::tools::computer::screen::Access> {
    blocking(move || {
        crate::tools::computer::screen::request_access();
        #[cfg(target_os = "macos")]
        {
            let pane = if kind == "input" { "Privacy_Accessibility" } else { "Privacy_ScreenCapture" };
            let opened = std::process::Command::new("open").arg(format!("x-apple.systempreferences:com.apple.preference.security?{pane}")).status().is_ok_and(|s| s.success());
            if !opened {
                return Err(crate::error::AppError::Validation(crate::t!("core.computer.settings_unopened")));
            }
        }
        #[cfg(not(target_os = "macos"))]
        let _ = kind;
        Ok(crate::tools::computer::screen::access())
    })
    .await
}

#[crate::command]
pub async fn pick_folder(app: AppHandle, start: Option<String>) -> AppResult<Option<String>> {
    use tauri_plugin_dialog::DialogExt;
    let picked = tauri::async_runtime::spawn_blocking(move || {
        let mut dialog = app.dialog().file();
        if let Some(dir) = start.filter(|s| std::path::Path::new(s).is_dir()) {
            dialog = dialog.set_directory(dir);
        }
        dialog.blocking_pick_folder()
    })
    .await
    .map_err(|e| crate::error::AppError::Internal(e.to_string()))?;
    Ok(picked.and_then(|p| p.into_path().ok()).map(|p| p.to_string_lossy().into_owned()))
}

