use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};

use super::common::{blocking, now_ms};
use crate::agent::{self, Kind, Record};
use crate::chat::{self, store};
use crate::error::{AppError, AppResult};
use crate::state::AppState;

pub const RESET_EVENT: &str = "data://reset";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DataStats {
    pub summaries: i64,
    pub notes: i64,
    pub documents: i64,
    pub images: i64,
    pub audio: i64,
    pub videos: i64,
    pub packages: i64,
    pub files: i64,
    pub sessions: i64,
    pub messages: i64,
    pub artifacts: i64,
    pub drawings: i64,
    pub songs: i64,
    pub tasks: i64,
    pub triggers: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryPage {
    pub items: Vec<Record>,
    pub total: usize,
}

#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Scope {
    Memory,
    Sent,
    Chats,
    Artifacts,
    Tasks,
    Triggers,
    All,
}

fn count(conn: &rusqlite::Connection, sql: &str) -> AppResult<i64> {
    Ok(conn.query_row(sql, [], |r| r.get(0))?)
}

#[crate::command]
pub async fn data_stats(state: State<'_, AppState>) -> AppResult<DataStats> {
    let tenant = state.active_data()?;
    blocking(move || {
        let conn = tenant.conn()?;
        let kind = |k: &str| count(&conn, &format!("SELECT COUNT(*) FROM agent_memory WHERE kind = '{k}'"));
        let (sessions, messages) = store::counts(&conn)?;
        Ok(DataStats {
            summaries: kind("summary")?,
            notes: kind("note")?,
            documents: kind("document")?,
            images: kind("image")?,
            audio: kind("audio")?,
            videos: kind("video")?,
            packages: kind("package")?,
            files: kind("file")?,
            sessions,
            messages,
            artifacts: count(&conn, "SELECT COUNT(*) FROM artifacts")?,
            drawings: count(&conn, "SELECT COUNT(*) FROM drawings")?,
            songs: count(&conn, "SELECT COUNT(*) FROM songs")?,
            tasks: count(&conn, "SELECT COUNT(*) FROM agent_tasks")?,
            triggers: count(&conn, "SELECT COUNT(*) FROM agent_triggers")?,
        })
    })
    .await
}

#[crate::command]
pub async fn agent_memory_page(state: State<'_, AppState>, kind: Option<String>, query: Option<String>, offset: Option<usize>, limit: Option<usize>) -> AppResult<MemoryPage> {
    let tenant = state.active_data()?;
    let kind = match kind.as_deref().filter(|k| !k.is_empty()) {
        Some(k) => Some(Kind::parse(k).filter(|k| *k != Kind::Artifact).ok_or_else(|| AppError::Validation(crate::t!("core.agent.not_found")))?),
        None => None,
    };
    blocking(move || {
        let (items, total) = agent::browse(&*tenant.conn()?, kind, query.as_deref().unwrap_or(""), limit.unwrap_or(30), offset.unwrap_or(0))?;
        Ok(MemoryPage { items, total })
    })
    .await
}

fn memory_changed<R: tauri::Runtime>(app: &AppHandle<R>, state: &AppState) {
    state.search.agent_changed();
    crate::alerts::emit_all(app, agent::CHANGED_EVENT, ());
}

#[crate::command]
pub async fn agent_memory_edit<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, id: String, content: String) -> AppResult<Record> {
    let tenant = state.active_data()?;
    let record = blocking(move || agent::edit_any(&*tenant.conn()?, &id, &content, now_ms())).await?;
    memory_changed(&app, &state);
    Ok(record)
}

#[crate::command]
pub async fn agent_memory_remove<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, id: String) -> AppResult<()> {
    let tenant = state.active_data()?;
    blocking(move || agent::remove_any(&tenant, &*tenant.conn()?, &id)).await?;
    memory_changed(&app, &state);
    Ok(())
}

fn clear_chats(state: &AppState, tenant: &crate::user_data::UserData) -> AppResult<()> {
    state.chat.stop_profile(&tenant.profile_id);
    let conn = tenant.conn()?;
    let sessions: Vec<String> = store::list_sessions(&conn)?.into_iter().map(|s| s.id).collect();
    let engines = store::all_engine_sessions(&conn)?;
    let hub = state.tools_for(&tenant.profile_id)?;
    for session in &sessions {
        hub.end_session(session);
        agent::delete_for_session(&conn, session)?;
        store::delete_session(&conn, session)?;
    }
    drop(conn);
    let dir = chat::chat_dir(tenant);
    tauri::async_runtime::spawn(chat::engine::forget(engines, chat::transcript_dirs(tenant), chat::engine::Home::of(tenant)));
    chat::clear_staging(tenant, None);
    let _ = std::fs::remove_dir_all(dir.join("audio"));
    let mut stored = agent::proactive::load(tenant)?;
    stored.session_id = None;
    stored.people.clear();
    agent::proactive::store(tenant, &stored)?;
    Ok(())
}

#[crate::command]
pub async fn data_clear<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, scope: Scope) -> AppResult<DataStats> {
    let tenant = state.active_data()?;
    let shared = state.inner().clone();
    let all = scope == Scope::All;
    blocking(move || {
        if all || scope == Scope::Chats {
            clear_chats(&shared, &tenant)?;
        }
        let conn = tenant.conn()?;
        if all {
            agent::reset(&tenant, &conn)?;
        } else if scope == Scope::Memory {
            agent::remove_kinds(&tenant, &conn, &[agent::Kind::Summary, agent::Kind::Note])?;
        } else if scope == Scope::Sent {
            agent::remove_kinds(&tenant, &conn, &agent::Kind::FILES)?;
        }
        if all || scope == Scope::Artifacts {
            conn.execute("DELETE FROM artifacts", [])?;
            agent::artifacts::mirror_all(&tenant, &conn)?;
            agent::drawings::remove_all(&tenant, &conn)?;
            agent::songs::remove_all(&tenant, &conn)?;
        }
        if all || scope == Scope::Tasks {
            conn.execute("DELETE FROM agent_tasks", [])?;
        }
        if all || scope == Scope::Triggers {
            conn.execute("DELETE FROM agent_triggers", [])?;
        }
        drop(conn);
        if all {
            let mut stored = agent::proactive::load(&tenant)?;
            let settings = stored.settings.clone();
            stored = agent::proactive::Stored { settings, ..Default::default() };
            agent::proactive::store(&tenant, &stored)?;
        }
        Ok(())
    })
    .await?;
    state.triggers.wake();
    memory_changed(&app, &state);
    for event in [agent::artifacts::CHANGED_EVENT, agent::tasks::CHANGED_EVENT, agent::triggers::CHANGED_EVENT, agent::proactive::CHANGED_EVENT, RESET_EVENT] {
        crate::alerts::emit_all(&app, event, ());
    }
    data_stats(crate::caller::Caller::current(), state).await
}
