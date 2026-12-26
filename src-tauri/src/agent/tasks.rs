use std::sync::Arc;

use rmcp::model::{CallToolResult, ContentBlock as Content, JsonObject, Tool, ToolAnnotations};
use rusqlite::{params, params_from_iter, types::Value as Sql, Connection, OptionalExtension};
use serde::Serialize;
use serde_json::{json, Value};

use super::{clean_speaker, speaker_key, Author, Viewer};
use crate::error::{AppError, AppResult};

pub const CHANGED_EVENT: &str = "tasks://changed";
pub const CREATE: &str = "task_create";
pub const UPDATE: &str = "task_update";
pub const LIST: &str = "task_list";
pub const STATUSES: [&str; 4] = ["open", "in_progress", "done", "cancelled"];
const ACTIVE: [&str; 2] = ["open", "in_progress"];
const LIST_PAGE: usize = crate::rules::LOCAL.task_page as usize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Task {
    pub id: String,
    pub title: String,
    pub details: String,
    pub status: String,
    pub due: Option<String>,
    pub session_id: Option<String>,
    pub speaker: Option<String>,
    pub source: String,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Note {
    pub seq: i64,
    pub text: String,
    pub created_at: i64,
}

const COLUMNS: &str = "id, title, details, status, due, session_id, speaker, source, created_at, updated_at";

fn map(r: &rusqlite::Row<'_>) -> rusqlite::Result<Task> {
    Ok(Task { id: r.get(0)?, title: r.get(1)?, details: r.get(2)?, status: r.get(3)?, due: r.get(4)?, session_id: r.get(5)?, speaker: r.get(6)?, source: r.get(7)?, created_at: r.get(8)?, updated_at: r.get(9)? })
}

fn title_of(raw: &str) -> AppResult<String> {
    let title: String = raw.split_whitespace().collect::<Vec<_>>().join(" ").chars().filter(|c| !c.is_control()).take(200).collect();
    if title.is_empty() {
        return Err(AppError::Validation("title is required: a short name for the task.".into()));
    }
    Ok(title)
}

fn status_of(raw: &str) -> AppResult<String> {
    let status = raw.trim().to_ascii_lowercase();
    if STATUSES.contains(&status.as_str()) {
        Ok(status)
    } else {
        Err(AppError::Validation(format!("status is one of {}.", STATUSES.join(", "))))
    }
}

fn due_of(raw: &str) -> AppResult<Option<String>> {
    let due = raw.trim();
    if due.is_empty() {
        return Ok(None);
    }
    let day = chrono::NaiveDate::parse_from_str(due, "%Y-%m-%d").is_ok();
    let moment = chrono::NaiveDateTime::parse_from_str(due, "%Y-%m-%d %H:%M").is_ok() || chrono::NaiveDateTime::parse_from_str(due, "%Y-%m-%dT%H:%M").is_ok();
    if day || moment {
        Ok(Some(due.replace('T', " ")))
    } else {
        Err(AppError::Validation("due is a day (YYYY-MM-DD) or a time (YYYY-MM-DD HH:MM).".into()))
    }
}

pub fn visible_to(viewer: &Viewer, task: &Task) -> bool {
    viewer.owns_speaker(task.speaker.as_deref())
}

pub fn key_of(conn: &Connection, id: &str) -> AppResult<Option<String>> {
    Ok(conn.query_row("SELECT key_id FROM agent_tasks WHERE id = ?1", params![id.trim().to_ascii_lowercase()], |r| r.get::<_, Option<String>>(0)).optional()?.flatten())
}

pub fn made_by(conn: &Connection, key: &str) -> AppResult<std::collections::HashSet<String>> {
    let mut stmt = conn.prepare("SELECT id FROM agent_tasks WHERE key_id = ?1")?;
    let rows = stmt.query_map(params![key], |r| r.get::<_, String>(0))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn get_any(conn: &Connection, id: &str) -> AppResult<Option<Task>> {
    Ok(conn.query_row(&format!("SELECT {COLUMNS} FROM agent_tasks WHERE id = ?1"), params![id.trim().to_ascii_lowercase()], map).optional()?)
}

fn visible(conn: &Connection, viewer: &Viewer, id: &str) -> AppResult<Task> {
    get_any(conn, id)?.filter(|t| visible_to(viewer, t)).ok_or_else(|| AppError::Validation(format!("No task with id {} exists for you. task_list lists yours.", id.trim())))
}

pub fn notes(conn: &Connection, id: &str) -> AppResult<Vec<Note>> {
    let mut stmt = conn.prepare("SELECT seq, text, created_at FROM agent_task_notes WHERE task_id = ?1 ORDER BY seq")?;
    let rows = stmt.query_map(params![id], |r| Ok(Note { seq: r.get(0)?, text: r.get(1)?, created_at: r.get(2)? }))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

fn add_note(conn: &Connection, id: &str, text: &str, now: i64) -> AppResult<()> {
    let text = text.trim();
    if text.is_empty() {
        return Ok(());
    }
    conn.execute("INSERT INTO agent_task_notes (task_id, seq, text, created_at) VALUES (?1, (SELECT COALESCE(MAX(seq), 0) + 1 FROM agent_task_notes WHERE task_id = ?1), ?2, ?3)", params![id, text, now])?;
    Ok(())
}

pub struct NewTask<'a> {
    pub title: &'a str,
    pub details: &'a str,
    pub due: Option<&'a str>,
    pub status: Option<&'a str>,
}

pub fn create(conn: &Connection, author: &Author, new: &NewTask<'_>, now: i64) -> AppResult<Task> {
    let title = title_of(new.title)?;
    let status = new.status.map(status_of).transpose()?.unwrap_or_else(|| "open".into());
    let due = new.due.map(due_of).transpose()?.flatten();
    let speaker = author.speaker.as_deref().and_then(clean_speaker);
    let key = speaker.as_deref().map(speaker_key);
    let session = match &author.session {
        Some(s) if crate::chat::store::get_session(conn, s)?.is_some() => Some(s.clone()),
        _ => None,
    };
    let id = crate::chat::store::new_id();
    conn.execute(
        "INSERT INTO agent_tasks (id, title, details, status, due, session_id, speaker, speaker_key, source, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)",
        params![id, title, new.details.trim(), status, due, session, speaker, key, author.source.as_str(), now],
    )?;
    get_any(conn, &id)?.ok_or_else(|| AppError::Internal(crate::t!("core.agent.not_saved")))
}

#[derive(Default)]
pub struct Change<'a> {
    pub title: Option<&'a str>,
    pub details: Option<&'a str>,
    pub status: Option<&'a str>,
    pub due: Option<&'a str>,
    pub note: Option<&'a str>,
}

pub fn update(conn: &Connection, viewer: Option<&Viewer>, id: &str, change: &Change<'_>, now: i64) -> AppResult<Task> {
    let tx = conn.unchecked_transaction()?;
    let current = match viewer {
        Some(v) => visible(conn, v, id)?,
        None => get_any(conn, id)?.ok_or_else(|| AppError::Validation(crate::t!("core.tasks.not_found")))?,
    };
    let title = change.title.map(title_of).transpose()?.unwrap_or(current.title);
    let status = change.status.map(status_of).transpose()?.unwrap_or(current.status);
    let due = match change.due {
        Some(raw) => due_of(raw)?,
        None => current.due,
    };
    let details = change.details.map(|d| d.trim().to_string()).unwrap_or(current.details);
    conn.execute("UPDATE agent_tasks SET title = ?2, details = ?3, status = ?4, due = ?5, updated_at = ?6 WHERE id = ?1", params![current.id, title, details, status, due, now])?;
    if let Some(note) = change.note {
        add_note(conn, &current.id, note, now)?;
    }
    tx.commit()?;
    get_any(conn, &current.id)?.ok_or_else(|| AppError::Internal(crate::t!("core.agent.not_saved")))
}

pub fn delete(conn: &Connection, id: &str) -> AppResult<bool> {
    Ok(conn.execute("DELETE FROM agent_tasks WHERE id = ?1", params![id])? > 0)
}

#[derive(Default)]
pub struct Filter {
    pub statuses: Vec<String>,
    pub query: Option<String>,
    pub limit: Option<usize>,
}

pub fn list(conn: &Connection, viewer: Option<&Viewer>, filter: &Filter) -> AppResult<Vec<Task>> {
    let mut args: Vec<Sql> = Vec::new();
    let mut conditions: Vec<String> = Vec::new();
    if let Some(viewer) = viewer {
        conditions.push(viewer.owner_sql_clause(&mut args));
    }
    if !filter.statuses.is_empty() {
        let marks: Vec<String> = filter
            .statuses
            .iter()
            .map(|s| {
                args.push(Sql::Text(s.clone()));
                format!("?{}", args.len())
            })
            .collect();
        conditions.push(format!("status IN ({})", marks.join(", ")));
    }
    let clause = if conditions.is_empty() { "1".to_string() } else { conditions.join(" AND ") };
    let sql = format!("SELECT {COLUMNS} FROM agent_tasks WHERE {clause} ORDER BY CASE status WHEN 'in_progress' THEN 0 WHEN 'open' THEN 1 ELSE 2 END, COALESCE(due, '9999') , updated_at DESC");
    let mut stmt = conn.prepare(&sql)?;
    let mut rows: Vec<Task> = stmt.query_map(params_from_iter(args.iter()), map)?.collect::<Result<_, _>>()?;
    if let Some(query) = filter.query.as_deref().map(|q| q.chars().map(super::fold).collect::<String>()).filter(|q| !q.trim().is_empty()) {
        let words: Vec<String> = query.split_whitespace().map(str::to_string).collect();
        rows.retain(|t| {
            let text: String = format!("{} {}", t.title, t.details).chars().map(super::fold).collect();
            words.iter().all(|w| text.contains(w.as_str()))
        });
    }
    if let Some(limit) = filter.limit {
        rows.truncate(limit);
    }
    Ok(rows)
}

pub fn retag(conn: &Connection, session: &str, speaker: Option<&str>) -> AppResult<()> {
    conn.execute("UPDATE agent_tasks SET speaker = ?2, speaker_key = ?3 WHERE session_id = ?1", params![session, speaker, speaker.map(speaker_key)])?;
    Ok(())
}

pub fn open_count(conn: &Connection) -> AppResult<i64> {
    Ok(conn.query_row("SELECT COUNT(*) FROM agent_tasks WHERE status IN ('open', 'in_progress')", [], |r| r.get(0))?)
}

pub fn digest(conn: &Connection, viewer: &Viewer) -> AppResult<String> {
    let open = list(conn, Some(viewer), &Filter { statuses: ACTIVE.iter().map(|s| s.to_string()).collect(), ..Default::default() })?;
    Ok(open
        .iter()
        .map(|t| {
            let due = t.due.as_deref().map(|d| format!(" · {d}")).unwrap_or_default();
            let state = if t.status == "in_progress" { " · in progress" } else { "" };
            format!("- {} [task_id: {}]{due}{state}", t.title, t.id)
        })
        .collect::<Vec<_>>()
        .join("\n"))
}

fn schema(value: Value) -> Arc<JsonObject> {
    Arc::new(value.as_object().cloned().unwrap_or_default())
}

fn annotations(read_only: bool) -> ToolAnnotations {
    let mut a = ToolAnnotations::new();
    a.read_only_hint = Some(read_only);
    a.destructive_hint = Some(false);
    a.open_world_hint = Some(false);
    a
}

pub fn tools() -> Vec<Tool> {
    vec![
        Tool::new(
            CREATE,
            "Keeps track of something you will do over time, across conversations: a promise you made, a goal you work toward, a step of a longer plan. Open tasks are listed in your instructions in every conversation until you finish them.",
            schema(json!({ "type": "object", "properties": {
                "title": { "type": "string", "description": "A short name for the task." },
                "details": { "type": "string", "description": "What it involves and what done looks like." },
                "due": { "type": "string", "description": "Optional: YYYY-MM-DD or YYYY-MM-DD HH:MM." },
                "status": { "type": "string", "enum": ["open", "in_progress"], "description": "Default open." }
            }, "required": ["title"] })),
        )
        .with_title(crate::t!("core.tasks.tools.create"))
        .with_annotations(annotations(false)),
        Tool::new(
            UPDATE,
            "Updates one of your tasks: marks it in_progress, done or cancelled, changes its title, details or due date, or adds a note about progress to the task's history.",
            schema(json!({ "type": "object", "properties": {
                "id": { "type": "string", "description": "id of the task." },
                "status": { "type": "string", "enum": STATUSES },
                "note": { "type": "string", "description": "What happened or what is next; kept in the task's history." },
                "title": { "type": "string" },
                "details": { "type": "string" },
                "due": { "type": "string", "description": "YYYY-MM-DD or YYYY-MM-DD HH:MM; empty removes it." }
            }, "required": ["id"] })),
        )
        .with_title(crate::t!("core.tasks.tools.update"))
        .with_annotations(annotations(false)),
        Tool::new(
            LIST,
            "Lists your tasks, open and in progress by default. Pass id to read one task with its notes, status to see others, or query to search by words.",
            schema(json!({ "type": "object", "properties": {
                "id": { "type": "string", "description": "Read this task in full, with its notes." },
                "status": { "type": "array", "items": { "type": "string", "enum": STATUSES }, "description": "Which statuses to list. Default open and in_progress." },
                "query": { "type": "string", "description": "Words to look for in titles and details." },
                "offset": { "type": "integer", "description": crate::tools::pages::OFFSET }
            } })),
        )
        .with_title(crate::t!("core.tasks.tools.list"))
        .with_annotations(annotations(true)),
    ]
}

fn fail(message: impl Into<String>) -> CallToolResult {
    CallToolResult::error(vec![Content::text(message.into())])
}

fn ok(value: Value) -> CallToolResult {
    CallToolResult::success(vec![Content::text(serde_json::to_string(&value).unwrap_or_default())])
}

fn summary(t: &Task) -> Value {
    json!({ "id": t.id, "title": t.title, "status": t.status, "due": t.due, "with": t.speaker, "updated": crate::chat::iso_day(t.updated_at) })
}

fn text<'a>(args: &'a Value, key: &str) -> Option<&'a str> {
    args.get(key).and_then(Value::as_str)
}

pub fn set_origin(conn: &Connection, id: &str, made: &crate::tools::hook::Origin) -> AppResult<()> {
    conn.execute("UPDATE agent_tasks SET key_id = ?2, origin_source = ?3, parent_job = ?4, origin_metadata = ?5 WHERE id = ?1", params![id, made.key, made.source, made.job, made.metadata_text()])?;
    Ok(())
}

#[cfg(test)]
pub fn origin_of(conn: &Connection, id: &str) -> Option<crate::tools::hook::Origin> {
    conn.query_row("SELECT key_id, origin_source, parent_job, origin_metadata FROM agent_tasks WHERE id = ?1", params![id], |r| Ok(crate::tools::hook::Origin::read(r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))).ok()
}

pub async fn call<R: tauri::Runtime>(ctx: &super::tools::Ctx<'_, R>, name: &str, args: &Value) -> CallToolResult {
    let made = if name == CREATE { crate::tools::hook::origin(ctx.data, ctx.caller) } else { crate::tools::hook::Origin::default() };
    let conn = match ctx.data.conn() {
        Ok(c) => c,
        Err(e) => return fail(e.to_string()),
    };
    let viewer = match ctx.caller.viewer(&conn) {
        Ok(v) => v,
        Err(e) => return fail(e.to_string()),
    };
    let now = crate::commands::now_ms();
    let result = match name {
        CREATE => {
            let Some(title) = text(args, "title") else { return fail("title is required.") };
            let new = NewTask { title, details: text(args, "details").unwrap_or(""), due: text(args, "due"), status: text(args, "status") };
            create(&conn, &Author::of(ctx.caller, &viewer), &new, now).and_then(|t| set_origin(&conn, &t.id, &made).map(|_| t)).map(|t| json!({ "task": summary(&t), "hint": "It stays on your list in every conversation until you mark it done or cancelled with task_update." }))
        }
        UPDATE => {
            let Some(id) = text(args, "id") else { return fail("id is required.") };
            let change = Change { title: text(args, "title"), details: text(args, "details"), status: text(args, "status"), due: text(args, "due"), note: text(args, "note") };
            update(&conn, Some(&viewer), id, &change, now).map(|t| json!({ "task": summary(&t) }))
        }
        LIST => match text(args, "id") {
            Some(id) => visible(&conn, &viewer, id).and_then(|t| {
                let history: Vec<Value> = notes(&conn, &t.id)?.into_iter().map(|n| json!({ "day": crate::chat::iso_day(n.created_at), "text": n.text })).collect();
                Ok(json!({ "task": summary(&t), "details": t.details, "notes": history }))
            }),
            None => {
                let statuses: Vec<String> = args.get("status").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_str).map(str::to_string).collect()).filter(|v: &Vec<String>| !v.is_empty()).unwrap_or_else(|| ACTIVE.iter().map(|s| s.to_string()).collect());
                if let Some(bad) = statuses.iter().find(|s| !STATUSES.contains(&s.as_str())) {
                    return fail(format!("Unknown status {bad}; use {}.", STATUSES.join(", ")));
                }
                let skip = crate::tools::pages::offset(args);
                list(&conn, Some(&viewer), &Filter { statuses, query: text(args, "query").map(str::to_string), limit: None }).map(|tasks| {
                    let (page, next) = crate::tools::pages::slice(tasks, skip, LIST_PAGE);
                    json!({ "tasks": page.iter().map(summary).collect::<Vec<_>>(), "next_offset": next })
                })
            }
        },
        _ => return fail(format!("Unknown tool: {name}")),
    };
    drop(conn);
    match result {
        Ok(value) => {
            if name != LIST {
                if let Some(app) = ctx.app {
                    crate::alerts::emit_for(app, &ctx.data.profile_id, CHANGED_EVENT, ());
                }
            }
            ok(value)
        }
        Err(e) => fail(e.to_string()),
    }
}
