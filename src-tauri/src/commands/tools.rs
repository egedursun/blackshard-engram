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
pub async fn tools_set_hook(state: State<'_, AppState>, id: String, on: bool) -> AppResult<Vec<ServerView>> {
    let tenant = state.active_data()?;
    let hub = state.active_tools()?;
    hub.set_hook(&tenant, &id, on).await?;
    blocking(move || hub.views(&tenant)).await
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
    decide_approval(&state.active_tools()?, state.active_data()?, &id, choice, pattern).await
}

pub(crate) async fn decide_approval(hub: &Hub, data: Arc<UserData>, id: &str, choice: crate::tools::approval::Choice, pattern: Option<String>) -> AppResult<bool> {
    use crate::tools::approval::{Choice, Scope};
    use crate::tools::computer::rules;
    if choice == Choice::Always {
        let request = hub.approvals().pending().into_iter().find(|r| r.id == id).ok_or_else(|| AppError::Validation(crate::t!("core.approvals.gone")))?;
        let kind = match request.scope {
            Scope::Shell => rules::Kind::Shell,
            Scope::Read => rules::Kind::Read,
            Scope::Write => rules::Kind::Write,
            Scope::App => rules::Kind::App,
            Scope::Pay => {
                let amount = request.suggestion.as_deref().and_then(|s| s.parse::<i64>().ok()).ok_or_else(|| AppError::Validation(crate::t!("core.approvals.gone")))?;
                blocking(move || crate::collective::offers::raise_pay_limit(&data, amount)).await?;
                return Ok(hub.approvals().decide(id, choice));
            }
            Scope::Screen | Scope::Open => return Err(AppError::Validation(crate::t!("core.approvals.gone"))),
        };
        let pattern = pattern.or(request.suggestion).ok_or_else(|| AppError::Validation(crate::t!("core.computer.rule_too_wide")))?;
        blocking(move || rules::add(&data, kind, &pattern, now_ms()).map(|_| ())).await?;
    }
    Ok(hub.approvals().decide(id, choice))
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Permissions {
    pub rules: Vec<crate::tools::computer::rules::Rule>,
    pub apps: crate::tools::computer::rules::Apps,
    pub blocked_default: Vec<String>,
}

pub(crate) fn permissions_of(data: &crate::user_data::UserData) -> AppResult<Permissions> {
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
pub async fn helper_message<R: tauri::Runtime>(app: tauri::AppHandle<R>, state: State<'_, AppState>, run_id: String, index: usize, text: String) -> AppResult<bool> {
    let data = state.active_data()?;
    crate::agent::subagents::message(&app, &data, &run_id, index, &text, false, true, &Default::default())?;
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
    crate::alerts::emit_active(&app, crate::tools::CHANGED_EVENT, ());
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


#[cfg(test)]
mod tests {
    mod integration {
        use crate::testing::{caller, TestApp};
        use crate::tools::approval::{Asking, Choice, Outcome, Scope};
        use crate::tools::computer::rules::Kind;
        use crate::tools::registry::{ServerInput, Transport};
        use super::super::*;

        fn http(name: &str, url: &str) -> ServerInput {
            ServerInput { id: None, name: name.into(), transport: Transport::Http { url: url.into() }, env: Vec::new(), headers: vec![crate::tools::registry::SecretField { key: "Authorization".into(), value: Some("Bearer gizli-anahtar".into()) }] }
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn servers_are_listed_saved_switched_and_deleted_through_the_commands() {
            let t = TestApp::new("cmd-tools");
            let listed = tools_list(caller(), t.state()).await.unwrap();
            assert!(listed.iter().any(|v| v.id == crate::tools::registry::SYSTEM && v.builtin && !v.enabled), "the computer tools start switched off");
            let on = tools_set_enabled(caller(), t.state(), crate::tools::registry::SYSTEM.into(), true).await.unwrap();
            assert!(on.iter().any(|v| v.id == crate::tools::registry::SYSTEM && v.enabled));
            assert!(tools_save(caller(), t.state(), http("Uzak", "http://example.com/mcp")).await.is_err(), "plain http is only for this computer");
            assert!(tools_save(caller(), t.state(), http("Uzak", "ftp://example.com/mcp")).await.is_err());
            assert!(tools_save(caller(), t.state(), http("Uzak", "https://user:pw@example.com/mcp")).await.is_err(), "credentials never go in the address");
            let saved = tools_save(caller(), t.state(), http("Yerel", "http://127.0.0.1:9/mcp")).await.unwrap();
            assert_eq!(saved.header_keys, vec!["Authorization".to_string()], "only the header name is shown, never its value");
            assert!(!serde_json::to_string(&saved).unwrap().contains("gizli-anahtar"));
            assert!(tools_save(caller(), t.state(), http("yerel", "http://localhost:9/mcp")).await.is_err(), "names are unique regardless of case");
            let off = tools_set_tool(caller(), t.state(), saved.id.clone(), "ara".into(), false).await.unwrap();
            assert!(off.iter().any(|v| v.id == saved.id));
            assert!(tools_set_in_specters(caller(), t.state(), saved.id.clone(), true).await.unwrap().iter().any(|v| v.id == saved.id && v.in_specters));
            assert!(tools_set_in_specters(caller(), t.state(), crate::tools::registry::MEMORY.into(), true).await.is_err(), "built-in tools have no Specter switch");
            assert!(tools_logout(caller(), t.state(), saved.id.clone()).await.is_ok());
            assert!(tools_login_cancel(caller(), t.state(), saved.id.clone()).await.is_ok());
            assert!(tools_reconnect(caller(), t.state(), saved.id.clone()).await.is_ok());
            assert!(tools_delete(caller(), t.state(), crate::tools::registry::MEMORY.into()).await.is_err(), "built-in tools can't be deleted");
            let left = tools_delete(caller(), t.state(), saved.id.clone()).await.unwrap();
            assert!(left.iter().all(|v| v.id != saved.id));
            assert!(crate::tools::registry::secrets(&t.data(), &saved.id).unwrap().headers.is_empty(), "deleting a server deletes its secrets");
            assert!(tools_delete(caller(), t.state(), saved.id).await.is_err());
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn permission_rules_and_blocked_apps_round_trip() {
            let t = TestApp::new("cmd-perms");
            let start = permissions_get(caller(), t.state()).await.unwrap();
            assert!(start.rules.is_empty() && start.apps.blocked.len() == start.blocked_default.len());
            for wide in ["*", "**", "/**", "   "] {
                assert!(permission_rule_add(caller(), t.state(), Kind::Write, wide.into()).await.is_err(), "{wide:?} would allow everything");
            }
            let added = permission_rule_add(caller(), t.state(), Kind::Shell, "  git   status *  ".into()).await.unwrap();
            assert_eq!(added.rules.len(), 1);
            assert_eq!(added.rules[0].pattern, "git status *", "spaces are normalised");
            let twice = permission_rule_add(caller(), t.state(), Kind::Shell, "git status *".into()).await.unwrap();
            assert_eq!(twice.rules.len(), 1, "the same rule is stored once");
            let removed = permission_rule_remove(caller(), t.state(), added.rules[0].id.clone()).await.unwrap();
            assert!(removed.rules.is_empty());
            let apps = blocked_apps_save(caller(), t.state(), vec!["Kasa".into(), " kasa ".into(), "".into(), "Banka".into()]).await.unwrap();
            assert_eq!(apps.apps.blocked, vec!["Kasa".to_string(), "Banka".to_string()]);
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn always_allow_saves_a_rule_and_answers_the_waiting_request() {
            use tauri::Listener;
            let t = TestApp::new("cmd-approve");
            let hub = t.state().active_tools().unwrap();
            hub.approvals().set_owner("");
            let asked = std::sync::Arc::new(tokio::sync::Notify::new());
            {
                let asked = std::sync::Arc::clone(&asked);
                t.app.listen_any(crate::tools::approval::EVENT, move |event| {
                    if event.payload().contains("\"pending\"") {
                        asked.notify_one();
                    }
                });
            }
            assert!(tools_approval_decide(caller(), t.state(), "yok".into(), Choice::Always, None).await.is_err(), "a request that is gone can't be answered");
            assert!(!tools_approval_decide(caller(), t.state(), "yok".into(), Choice::Once, None).await.unwrap());
            let session = "s".repeat(32);
            let waiting = {
                let hub = hub.clone();
                let handle = t.handle().clone();
                let session = session.clone();
                tokio::spawn(async move { hub.approvals().ask(Some(&handle), Asking { session: &session, scope: Scope::Shell, tool: "shell_run", detail: "git log --oneline", cwd: None, agent: None, suggestion: Some("git log *".into()), remote: false, job: None }, None).await })
            };
            asked.notified().await;
            let pending = tools_approvals(caller(), t.state()).await.unwrap();
            assert_eq!(pending.len(), 1);
            assert!(tools_approval_decide(caller(), t.state(), pending[0].id.clone(), Choice::Always, None).await.unwrap());
            assert_eq!(waiting.await.unwrap(), Outcome::Allowed);
            let rules = permissions_get(caller(), t.state()).await.unwrap().rules;
            assert_eq!((rules.len(), rules[0].kind, rules[0].pattern.as_str()), (1, Kind::Shell, "git log *"), "the suggested rule is kept");
            let screen = {
                let hub = hub.clone();
                let handle = t.handle().clone();
                let session = session.clone();
                tokio::spawn(async move { hub.approvals().ask(Some(&handle), Asking { session: &session, scope: Scope::Screen, tool: "computer", detail: "click", cwd: None, agent: None, suggestion: None, remote: false, job: None }, None).await })
            };
            asked.notified().await;
            let id = tools_approvals(caller(), t.state()).await.unwrap()[0].id.clone();
            assert!(tools_approval_decide(caller(), t.state(), id.clone(), Choice::Always, None).await.is_err(), "the screen is never allowed for good");
            assert!(tools_approval_decide(caller(), t.state(), id, Choice::Deny, None).await.unwrap());
            assert_eq!(screen.await.unwrap(), Outcome::Denied);
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn empty_queues_answer_plainly() {
            let t = TestApp::new("cmd-empty");
            let session = crate::chat::store::new_id();
            assert!(chat_questions(caller(), t.state()).await.unwrap().is_empty());
            assert!(!chat_question_answer(caller(), t.state(), "yok".into(), Default::default()).await.unwrap());
            assert!(shell_jobs(caller(), t.state(), session.clone()).await.unwrap().is_empty());
            assert!(shell_job_output(caller(), t.state(), "yok".into(), None).await.unwrap().is_none());
            assert!(!shell_job_stop(caller(), t.state(), "yok".into()).await.unwrap());
            assert!(helpers_list(caller(), t.state(), session.clone()).await.unwrap().is_empty());
            assert!(helpers_of_run(caller(), t.state(), "yok".into()).await.unwrap().is_empty());
            assert!(helper_transcript(caller(), t.state(), "yok".into(), 0).await.unwrap().is_none());
            assert_eq!(helper_stop(caller(), "yok".into(), None).await, 0);
            let status = computer_status(caller(), t.state()).await.unwrap();
            assert_eq!(status.settings.mode, crate::tools::computer::Mode::Workspace);
        }
    }
}
