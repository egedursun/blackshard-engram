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

fn changed<R: tauri::Runtime>(app: &AppHandle<R>, event: &str) {
    crate::alerts::emit_active(app, event, ());
    crate::alerts::emit_active(app, crate::agent::CHANGED_EVENT, ());
}

pub(crate) async fn set_task_status<R: tauri::Runtime>(app: &AppHandle<R>, tenant: std::sync::Arc<crate::user_data::UserData>, id: String, status: String) -> AppResult<tasks::Task> {
    valid(&id)?;
    let profile = tenant.profile_id.clone();
    let task = blocking(move || tasks::update(&*tenant.conn()?, None, &id, &tasks::Change { status: Some(&status), ..Default::default() }, now_ms())).await?;
    crate::alerts::emit_for(app, &profile, tasks::CHANGED_EVENT, ());
    crate::alerts::emit_for(app, &profile, crate::agent::CHANGED_EVENT, ());
    Ok(task)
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
pub async fn task_set_status<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, id: String, status: String) -> AppResult<()> {
    set_task_status(&app, state.active_data()?, id, status).await.map(|_| ())
}

#[crate::command]
pub async fn task_delete<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, id: String) -> AppResult<()> {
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
pub async fn trigger_create<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, input: TriggerInput) -> AppResult<TriggerView> {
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
pub async fn trigger_update<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, id: String, input: TriggerInput) -> AppResult<TriggerView> {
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
pub async fn trigger_set_enabled<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, id: String, enabled: bool) -> AppResult<TriggerView> {
    valid(&id)?;
    let tenant = state.active_data()?;
    let updated = blocking(move || triggers::set_enabled(&*tenant.conn()?, &id, enabled, now_ms())).await?;
    state.triggers.wake();
    changed(&app, triggers::CHANGED_EVENT);
    Ok(view(&state, updated))
}

#[crate::command]
pub async fn trigger_delete<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, id: String) -> AppResult<()> {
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
pub async fn proactive_runs(state: State<'_, AppState>, offset: usize, limit: usize) -> AppResult<proactive::RunPage> {
    let tenant = state.active_data()?;
    blocking(move || proactive::runs(&tenant, offset, limit)).await
}

#[crate::command]
pub async fn proactive_run_cards(state: State<'_, AppState>, offset: usize, limit: usize) -> AppResult<proactive::RunPage> {
    let tenant = state.active_data()?;
    blocking(move || proactive::run_cards(&tenant, offset, limit)).await
}

#[crate::command]
pub async fn proactive_save<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, settings: proactive::Settings) -> AppResult<proactive::View> {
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
pub async fn proactive_inner_add<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, draft: inner::Draft) -> AppResult<proactive::View> {
    inner_change(app, state, move |tenant| inner::add(tenant, &draft, now_ms()).map(|_| ())).await
}

#[crate::command]
pub async fn proactive_inner_edit<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, id: String, draft: inner::Draft) -> AppResult<proactive::View> {
    inner_change(app, state, move |tenant| inner::edit(tenant, &id, &draft, now_ms()).map(|_| ())).await
}

#[crate::command]
pub async fn proactive_inner_delete<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, id: String) -> AppResult<proactive::View> {
    inner_change(app, state, move |tenant| inner::remove(tenant, &id).map(|_| ())).await
}

async fn inner_change<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, edit: impl FnOnce(&crate::user_data::UserData) -> AppResult<()> + Send + 'static) -> AppResult<proactive::View> {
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
pub async fn proactive_run<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>) -> AppResult<()> {
    let tenant = state.active_data()?;
    tauri::async_runtime::spawn(async move { proactive::run(&app, &tenant).await });
    Ok(())
}

#[cfg(test)]
mod tests {
    mod integration {
        use super::super::*;
        use crate::testing::{caller, TestApp};

        fn input(name: &str, kind: &str, at: Option<&str>, cron: Option<&str>, folder: Option<&str>) -> TriggerInput {
            TriggerInput { name: name.into(), kind: kind.into(), prompt: "Hatırlat".into(), at: at.map(str::to_string), cron: cron.map(str::to_string), folder: folder.map(str::to_string), command: None, url: None }
        }

        fn later() -> String {
            (chrono::Local::now() + chrono::Duration::days(2)).format("%Y-%m-%d %H:%M").to_string()
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn triggers_are_created_changed_paused_and_removed_through_the_commands() {
            let t = TestApp::new("cmd-triggers");
            let app = t.handle().clone();
            assert!(trigger_create(caller(), app.clone(), t.state(), input("Geçmiş", "at", Some("2001-01-01 09:00"), None, None)).await.is_err(), "a time that passed can't be set");
            assert!(trigger_create(caller(), app.clone(), t.state(), input("Bozuk", "cron", None, Some("her sabah"), None)).await.is_err());
            assert!(trigger_create(caller(), app.clone(), t.state(), input("Yok", "never", None, None, None)).await.is_err());
            assert!(trigger_create(caller(), app.clone(), t.state(), input("  ", "webhook", None, None, None)).await.is_err(), "a name is required");
            assert!(trigger_create(caller(), app.clone(), t.state(), input("Klasör", "folder", None, None, Some("/yok/böyle/bir/klasör"))).await.is_err());
            let at = trigger_create(caller(), app.clone(), t.state(), input("  Doktor   randevusu ", "at", Some(&later()), None, None)).await.unwrap();
            assert_eq!(at.trigger.name, "Doktor randevusu");
            assert!(at.trigger.next_run_at.is_some() && at.url.is_none());
            let hook = trigger_create(caller(), app.clone(), t.state(), input("Kanca", "webhook", None, None, None)).await.unwrap();
            assert_eq!(hook.trigger.token.len(), 64, "a webhook carries a long random token");
            let folder = t.root().join("izlenen");
            std::fs::create_dir_all(&folder).unwrap();
            trigger_create(caller(), app.clone(), t.state(), input("Klasör", "folder", None, None, Some(&folder.to_string_lossy()))).await.unwrap();
            let cron = trigger_create(caller(), app.clone(), t.state(), input("Sabah", "cron", None, Some("0 9 * * 1-5"), None)).await.unwrap();
            assert_eq!(triggers_list(caller(), t.state()).await.unwrap().len(), 4);
            let stats = automation_stats(caller(), t.state()).await.unwrap();
            assert_eq!(stats.active_triggers, 4);
            assert!(stats.next_run_at.is_some());
            let paused = trigger_set_enabled(caller(), app.clone(), t.state(), cron.trigger.id.clone(), false).await.unwrap();
            assert!(!paused.trigger.enabled && paused.trigger.next_run_at.is_none(), "a paused trigger has no next run");
            let resumed = trigger_set_enabled(caller(), app.clone(), t.state(), cron.trigger.id.clone(), true).await.unwrap();
            assert!(resumed.trigger.enabled && resumed.trigger.next_run_at.is_some());
            let changed = trigger_update(caller(), app.clone(), t.state(), cron.trigger.id.clone(), input("Akşam", "cron", None, Some("0 18 * * *"), None)).await.unwrap();
            assert_eq!((changed.trigger.name.as_str(), changed.trigger.spec["cron"].as_str()), ("Akşam", Some("0 18 * * *")));
            assert!(trigger_update(caller(), app.clone(), t.state(), "kisa".into(), input("x", "webhook", None, None, None)).await.is_err(), "an id that isn't an id is refused");
            assert!(trigger_update(caller(), app.clone(), t.state(), crate::chat::store::new_id(), input("x", "webhook", None, None, None)).await.is_err());
            let page = trigger_runs(caller(), t.state(), at.trigger.id.clone(), 0, 10).await.unwrap();
            assert!(page.items.is_empty() && page.next_offset.is_none());
            trigger_delete(caller(), app.clone(), t.state(), at.trigger.id.clone()).await.unwrap();
            assert_eq!(triggers_list(caller(), t.state()).await.unwrap().len(), 3);
            assert!(trigger_delete(caller(), app, t.state(), "../etc".into()).await.is_err());
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn cron_preview_shows_the_next_three_runs_or_the_reason_it_cant() {
            let good = cron_preview(caller(), "*/15 * * * *".into()).await;
            assert_eq!(good.next.len(), 3);
            assert!(good.next.windows(2).all(|w| w[1] - w[0] == 15 * 60_000) && good.error.is_none());
            let bad = cron_preview(caller(), "61 * * * *".into()).await;
            assert!(bad.next.is_empty() && bad.error.is_some());
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn tasks_notifications_and_the_inner_life_are_kept_per_profile() {
            let t = TestApp::new("cmd-tasks");
            let app = t.handle().clone();
            let task = {
                let data = t.data();
                let conn = data.conn().unwrap();
                let author = crate::agent::Author { source: crate::agent::Source::Chat, session: None, speaker: None };
                crate::agent::tasks::create(&conn, &author, &crate::agent::tasks::NewTask { title: "Fatura öde", details: "", due: None, status: None }, 1).unwrap()
            };
            assert_eq!(tasks_list(caller(), t.state()).await.unwrap().len(), 1);
            task_set_status(caller(), app.clone(), t.state(), task.id.clone(), "done".into()).await.unwrap();
            assert_eq!(tasks_list(caller(), t.state()).await.unwrap()[0].task.status, "done");
            assert!(task_set_status(caller(), app.clone(), t.state(), task.id.clone(), "belki".into()).await.is_err(), "only known statuses are accepted");
            assert!(task_set_status(caller(), app.clone(), t.state(), "x".into(), "done".into()).await.is_err());
            task_delete(caller(), app.clone(), t.state(), task.id).await.unwrap();
            assert!(tasks_list(caller(), t.state()).await.unwrap().is_empty());
            let quiet = crate::alerts::Settings { waiting: true, triggers: false, proactive: false, helpers: true };
            assert_eq!(notifications_save(caller(), t.state(), quiet.clone()).await.unwrap(), quiet);
            assert_eq!(notifications_get(caller(), t.state()).await.unwrap(), quiet);
            let draft = |text: &str| crate::agent::inner::Draft { kind: crate::agent::inner::Kind::Curiosity, text: text.into(), wakes: None };
            let view = proactive_inner_add(caller(), app.clone(), t.state(), draft("Denizi merak ediyorum")).await.unwrap();
            assert_eq!(view.inner.len(), 1);
            let id = view.inner[0].id.clone();
            let edited = proactive_inner_edit(caller(), app.clone(), t.state(), id.clone(), draft("Dağları merak ediyorum")).await.unwrap();
            assert_eq!(edited.inner[0].text, "Dağları merak ediyorum");
            assert!(proactive_inner_add(caller(), app.clone(), t.state(), draft("   ")).await.is_err(), "an empty thought is not kept");
            assert!(proactive_inner_delete(caller(), app.clone(), t.state(), id).await.unwrap().inner.is_empty());
            let settings = crate::agent::proactive::Settings { enabled: true, every: 2, unit: crate::agent::proactive::Unit::Hour, quiet_from: 23, quiet_to: 8 };
            let saved = proactive_save(caller(), app, t.state(), settings).await.unwrap();
            assert!(saved.stored.settings.enabled && saved.stored.next_at.is_some());
            assert!(automation_stats(caller(), t.state()).await.unwrap().proactive);
            assert!(proactive_get(caller(), t.state()).await.unwrap().stored.settings.enabled);
            assert!(proactive_conversations(caller(), t.state(), 0, 10).await.unwrap().items.is_empty());
        }
    }
}
