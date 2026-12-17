use serde::{Deserialize, Serialize};
use serde_json::json;
use tauri::{AppHandle, Manager, State};

use super::common::{blocking, now_ms};
use crate::agent::{inner, proactive, tasks, triggers};
use crate::error::{AppError, AppResult};
use crate::state::AppState;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskView {
    #[serde(flatten)]
    pub task: tasks::Task,
    pub notes: Vec<tasks::Note>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TriggerView {
    #[serde(flatten)]
    pub trigger: triggers::Trigger,
    pub url: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TriggerInput {
    pub name: String,
    pub kind: String,
    pub prompt: String,
    pub at: Option<String>,
    pub cron: Option<String>,
    pub folder: Option<String>,
    #[serde(default)]
    pub command: Option<String>,
    #[serde(default)]
    pub url: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AutomationStats {
    pub open_tasks: i64,
    pub active_triggers: i64,
    pub next_run_at: Option<i64>,
    pub proactive: bool,
    pub reached: u32,
}

fn valid(id: &str) -> AppResult<()> {
    if crate::chat::store::is_id(id) {
        Ok(())
    } else {
        Err(AppError::Validation(crate::t!("core.triggers.not_found")))
    }
}

fn view(state: &AppState, trigger: triggers::Trigger) -> TriggerView {
    let url = (trigger.kind == "webhook").then(|| state.active_profile_id().ok().flatten().and_then(|profile| state.serve.webhook_base(&profile)).map(|base| format!("{base}/hooks/{}", trigger.token))).flatten();
    TriggerView { trigger, url }
}

fn changed(app: &AppHandle, event: &str) {
    crate::alerts::emit_all(app, event, ());
    crate::alerts::emit_all(app, crate::agent::CHANGED_EVENT, ());
}

#[crate::command]
pub async fn tasks_list(state: State<'_, AppState>) -> AppResult<Vec<TaskView>> {
    let tenant = state.active_data()?;
    blocking(move || {
        let conn = tenant.conn()?;
        tasks::list(&conn, None, &tasks::Filter::default())?.into_iter().map(|task| Ok(TaskView { notes: tasks::notes(&conn, &task.id)?, task })).collect()
    })
    .await
}

#[crate::command]
pub async fn task_set_status(app: AppHandle, state: State<'_, AppState>, id: String, status: String) -> AppResult<()> {
    valid(&id)?;
    let tenant = state.active_data()?;
    blocking(move || tasks::update(&*tenant.conn()?, None, &id, &tasks::Change { status: Some(&status), ..Default::default() }, now_ms()).map(|_| ())).await?;
    changed(&app, tasks::CHANGED_EVENT);
    Ok(())
}

#[crate::command]
pub async fn task_delete(app: AppHandle, state: State<'_, AppState>, id: String) -> AppResult<()> {
    valid(&id)?;
    let tenant = state.active_data()?;
    blocking(move || tasks::delete(&*tenant.conn()?, &id).map(|_| ())).await?;
    changed(&app, tasks::CHANGED_EVENT);
    Ok(())
}

#[crate::command]
pub async fn triggers_list(state: State<'_, AppState>) -> AppResult<Vec<TriggerView>> {
    let tenant = state.active_data()?;
    let list = blocking(move || triggers::list(&*tenant.conn()?, None)).await?;
    Ok(list.into_iter().map(|t| view(&state, t)).collect())
}

#[crate::command]
pub async fn trigger_create(app: AppHandle, state: State<'_, AppState>, input: TriggerInput) -> AppResult<TriggerView> {
    let tenant = state.active_data()?;
    let created = blocking(move || {
        let kind = input.kind.trim().to_ascii_lowercase();
        let args = json!({ "at": input.at, "cron": input.cron, "folder": input.folder, "command": input.command, "url": input.url });
        let settings = crate::tools::computer::load(&tenant).ok();
        let spec = triggers::spec_of(&kind, &args, settings.as_ref()).map_err(AppError::Validation)?;
        triggers::create(&*tenant.conn()?, &triggers::NewTrigger { name: &input.name, kind: &kind, spec, prompt: &input.prompt, speaker: None }, now_ms())
    })
    .await?;
    state.triggers.wake();
    changed(&app, triggers::CHANGED_EVENT);
    Ok(view(&state, created))
}

#[crate::command]
pub async fn trigger_update(app: AppHandle, state: State<'_, AppState>, id: String, input: TriggerInput) -> AppResult<TriggerView> {
    valid(&id)?;
    let tenant = state.active_data()?;
    let updated = blocking(move || {
        let kind = input.kind.trim().to_ascii_lowercase();
        let args = json!({ "at": input.at, "cron": input.cron, "folder": input.folder, "command": input.command, "url": input.url });
        let settings = crate::tools::computer::load(&tenant).ok();
        let spec = triggers::spec_of(&kind, &args, settings.as_ref()).map_err(AppError::Validation)?;
        let watch = kind == "watch";
        let change = triggers::Change { name: Some(&input.name), prompt: Some(&input.prompt), spec: Some((kind, spec)) };
        let conn = tenant.conn()?;
        let updated = triggers::update(&conn, &id, &change, now_ms())?;
        if watch && !updated.enabled {
            return triggers::set_enabled(&conn, &updated.id, true, now_ms());
        }
        Ok(updated)
    })
    .await?;
    state.triggers.wake();
    changed(&app, triggers::CHANGED_EVENT);
    Ok(view(&state, updated))
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunPage {
    pub items: Vec<triggers::Run>,
    pub next_offset: Option<usize>,
}

#[crate::command]
pub async fn trigger_runs(state: State<'_, AppState>, id: String, offset: usize, limit: usize) -> AppResult<RunPage> {
    valid(&id)?;
    let tenant = state.active_data()?;
    blocking(move || triggers::runs_page(&*tenant.conn()?, &id, offset, limit).map(|(items, next_offset)| RunPage { items, next_offset })).await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CronPreview {
    next: Vec<i64>,
    error: Option<String>,
}

#[crate::command]
pub async fn cron_preview(expr: String) -> CronPreview {
    match triggers::cron_runs(&expr, now_ms(), 3) {
        Ok(next) => CronPreview { next, error: None },
        Err(e) => CronPreview { next: Vec::new(), error: Some(e) },
    }
}

#[crate::command]
pub async fn notifications_get(state: State<'_, AppState>) -> AppResult<crate::alerts::Settings> {
    let tenant = state.active_data()?;
    blocking(move || crate::alerts::load(&tenant)).await
}

#[crate::command]
pub async fn notifications_save(state: State<'_, AppState>, settings: crate::alerts::Settings) -> AppResult<crate::alerts::Settings> {
    let tenant = state.active_data()?;
    blocking(move || crate::alerts::save(&tenant, &settings)).await
}

#[crate::command]
pub async fn trigger_set_enabled(app: AppHandle, state: State<'_, AppState>, id: String, enabled: bool) -> AppResult<TriggerView> {
    valid(&id)?;
    let tenant = state.active_data()?;
    let updated = blocking(move || triggers::set_enabled(&*tenant.conn()?, &id, enabled, now_ms())).await?;
    state.triggers.wake();
    changed(&app, triggers::CHANGED_EVENT);
    Ok(view(&state, updated))
}

#[crate::command]
pub async fn trigger_delete(app: AppHandle, state: State<'_, AppState>, id: String) -> AppResult<()> {
    valid(&id)?;
    let tenant = state.active_data()?;
    blocking(move || triggers::delete(&*tenant.conn()?, &id).map(|_| ())).await?;
    state.triggers.wake();
    changed(&app, triggers::CHANGED_EVENT);
    Ok(())
}

#[crate::command]
pub async fn trigger_run(app: AppHandle, state: State<'_, AppState>, id: String) -> AppResult<()> {
    valid(&id)?;
    let tenant = state.active_data()?;
    let app2 = app.clone();
    tauri::async_runtime::spawn(async move {
        let state = app2.state::<AppState>();
        triggers::fire(&app2, &state, &tenant, &id, Some(crate::t!("ai.triggers.manual_event")), "manual", None).await;
    });
    Ok(())
}

#[crate::command]
pub async fn automation_stats(state: State<'_, AppState>) -> AppResult<AutomationStats> {
    let tenant = state.active_data()?;
    blocking(move || {
        let conn = tenant.conn()?;
        let (active_triggers, next_run_at) = triggers::count(&conn)?;
        let open_tasks = tasks::open_count(&conn)?;
        drop(conn);
        let proactive = proactive::load(&tenant)?;
        Ok(AutomationStats { open_tasks, active_triggers, next_run_at, proactive: proactive.settings.enabled, reached: proactive.reached })
    })
    .await
}

#[crate::command]
pub async fn proactive_get(state: State<'_, AppState>) -> AppResult<proactive::View> {
    let tenant = state.active_data()?;
    blocking(move || proactive::view(&tenant)).await
}

#[crate::command]
pub async fn proactive_conversations(state: State<'_, AppState>, offset: usize, limit: usize) -> AppResult<proactive::ReachPage> {
    let tenant = state.active_data()?;
    blocking(move || proactive::conversations(&tenant, offset, limit)).await
}

#[crate::command]
pub async fn proactive_save(app: AppHandle, state: State<'_, AppState>, settings: proactive::Settings) -> AppResult<proactive::View> {
    let tenant = state.active_data()?;
    let view = blocking(move || {
        proactive::save(&tenant, settings, now_ms())?;
        proactive::view(&tenant)
    })
    .await?;
    changed(&app, proactive::CHANGED_EVENT);
    Ok(view)
}

#[crate::command]
pub async fn proactive_inner_add(app: AppHandle, state: State<'_, AppState>, draft: inner::Draft) -> AppResult<proactive::View> {
    inner_change(app, state, move |tenant| inner::add(tenant, &draft, now_ms()).map(|_| ())).await
}

#[crate::command]
pub async fn proactive_inner_edit(app: AppHandle, state: State<'_, AppState>, id: String, draft: inner::Draft) -> AppResult<proactive::View> {
    inner_change(app, state, move |tenant| inner::edit(tenant, &id, &draft, now_ms()).map(|_| ())).await
}

#[crate::command]
pub async fn proactive_inner_delete(app: AppHandle, state: State<'_, AppState>, id: String) -> AppResult<proactive::View> {
    inner_change(app, state, move |tenant| inner::remove(tenant, &id).map(|_| ())).await
}

async fn inner_change(app: AppHandle, state: State<'_, AppState>, edit: impl FnOnce(&crate::user_data::UserData) -> AppResult<()> + Send + 'static) -> AppResult<proactive::View> {
    let tenant = state.active_data()?;
    let view = blocking(move || {
        edit(&tenant)?;
        proactive::view(&tenant)
    })
    .await?;
    changed(&app, proactive::CHANGED_EVENT);
    Ok(view)
}

#[crate::command]
pub async fn proactive_run(app: AppHandle, state: State<'_, AppState>) -> AppResult<()> {
    let tenant = state.active_data()?;
    tauri::async_runtime::spawn(async move { proactive::run(&app, &tenant).await });
    Ok(())
}
