use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use chrono::{Local, NaiveDateTime, TimeZone};
use rmcp::model::{CallToolResult, ContentBlock as Content, JsonObject, Tool, ToolAnnotations};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

use super::{clean_speaker, speaker_key, Viewer};
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::user_data::UserData;

pub const CHANGED_EVENT: &str = "triggers://changed";
pub const RUN_EVENT: &str = "triggers://run";
pub const CREATE: &str = "trigger_create";
pub const LIST: &str = "trigger_list";
pub const DELETE: &str = "trigger_delete";
pub const UPDATE: &str = "trigger_update";
pub const HISTORY: &str = "trigger_history";
const MISSED_DAYS: i64 = crate::rules::LOCAL.trigger_missed_days;
const MISSED_MAX: usize = crate::rules::LOCAL.trigger_missed_max as usize;
pub const KINDS: [&str; 5] = ["at", "cron", "webhook", "folder", "watch"];
const TICK: Duration = Duration::from_secs(crate::rules::LOCAL.trigger_tick_seconds as u64);
#[cfg(not(test))]
const SETTLE: Duration = Duration::from_secs(crate::rules::LOCAL.trigger_settle_seconds as u64);
#[cfg(test)]
const SETTLE: Duration = Duration::from_millis(20);
const BUSY_WAIT: Duration = Duration::from_secs(crate::rules::LOCAL.busy_wait_seconds as u64);
const BUSY_POLL: Duration = Duration::from_millis(crate::rules::LOCAL.busy_poll_ms as u64);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Trigger {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub spec: Value,
    pub prompt: String,
    pub enabled: bool,
    pub token: String,
    pub session_id: Option<String>,
    pub speaker: Option<String>,
    pub next_run_at: Option<i64>,
    pub last_run_at: Option<i64>,
    pub last_status: Option<String>,
    pub last_error: Option<String>,
    pub runs: i64,
    pub created_at: i64,
    pub updated_at: i64,
    pub specters: Option<Vec<String>>,
    pub price_micro: Option<i64>,
}

const COLUMNS: &str = "id, name, kind, spec, prompt, enabled, token, session_id, speaker, next_run_at, last_run_at, last_status, last_error, runs, created_at, updated_at, specters, price_micro";

fn map(r: &rusqlite::Row<'_>) -> rusqlite::Result<Trigger> {
    let spec: String = r.get(3)?;
    let parsed = serde_json::from_str::<Value>(&spec).ok();
    let broken = parsed.is_none();
    Ok(Trigger {
        id: r.get(0)?,
        name: r.get(1)?,
        kind: r.get(2)?,
        spec: parsed.unwrap_or(Value::Null),
        prompt: r.get(4)?,
        enabled: r.get::<_, i64>(5)? != 0,
        token: r.get(6)?,
        session_id: r.get(7)?,
        speaker: r.get(8)?,
        next_run_at: r.get(9)?,
        last_run_at: r.get(10)?,
        last_status: if broken { Some("error".into()) } else { r.get(11)? },
        last_error: if broken { Some(crate::t!("core.triggers.spec_unreadable")) } else { r.get(12)? },
        runs: r.get(13)?,
        created_at: r.get(14)?,
        updated_at: r.get(15)?,
        specters: r.get::<_, Option<String>>(16)?.and_then(|raw| serde_json::from_str(&raw).ok()),
        price_micro: r.get(17)?,
    })
}

pub fn bind_to_specters(conn: &Connection, id: &str, selection: &[String], session: &str) -> AppResult<()> {
    let list = serde_json::to_string(selection).map_err(|e| AppError::Internal(e.to_string()))?;
    let price = crate::collective::threads::thread_of_session(conn, session)?.filter(|t| t.direction == "in").map(|t| caller_price(conn, selection, &t.peer)).transpose()?;
    conn.execute("UPDATE agent_triggers SET specters = ?2, session_id = ?3, price_micro = ?4 WHERE id = ?1", params![id, list, session, price])?;
    Ok(())
}

pub fn caller_price(conn: &Connection, selection: &[String], caller: &str) -> AppResult<i64> {
    let book = crate::specters::load(conn)?;
    Ok(book.specters.iter().filter(|s| selection.contains(&s.id)).map(|s| s.people.iter().find(|p| p.id == caller).and_then(|p| p.price_micro).unwrap_or(s.price_micro)).max().unwrap_or(0))
}

pub fn forget_specter(conn: &Connection, specter_id: &str) -> AppResult<usize> {
    Ok(conn.execute("DELETE FROM agent_triggers WHERE specters LIKE ?1", params![format!("%\"{specter_id}\"%")])?)
}

pub fn workspace_open(conn: &Connection, trigger: &Trigger) -> bool {
    match trigger.specters.as_deref() {
        None => true,
        Some(selection) => crate::tools::SpecterGate::of(conn, selection).is_ok_and(|g| g.workspace),
    }
}

fn local_ms(naive: NaiveDateTime) -> Option<i64> {
    Local.from_local_datetime(&naive).earliest().map(|t| t.timestamp_millis())
}

fn parse_moment(raw: &str) -> Option<NaiveDateTime> {
    let raw = raw.trim().replace('T', " ");
    ["%Y-%m-%d %H:%M", "%Y-%m-%d %H:%M:%S"].iter().find_map(|f| NaiveDateTime::parse_from_str(&raw, f).ok())
}

pub fn next_run(kind: &str, spec: &Value, after_ms: i64) -> Result<Option<i64>, String> {
    match kind {
        "at" => {
            let moment = spec.get("at").and_then(Value::as_str).and_then(parse_moment).ok_or("at is a local time: YYYY-MM-DD HH:MM.")?;
            let ms = local_ms(moment).ok_or("That local time doesn't exist (a clock change skips it).")?;
            Ok((ms > after_ms).then_some(ms))
        }
        "cron" => {
            let expr = spec.get("cron").and_then(Value::as_str).ok_or("cron is required, for example \"0 9 * * 1-5\".")?;
            let cron: croner::Cron = expr.trim().parse().map_err(|e| format!("cron is not valid: {e}"))?;
            let start = Local.timestamp_millis_opt(after_ms).single().ok_or("Bad time.")?;
            cron.find_next_occurrence(&start, false).map(|t| Some(t.timestamp_millis())).map_err(|e| format!("cron never matches: {e}"))
        }
        _ => Ok(None),
    }
}

pub fn cron_runs(expr: &str, after_ms: i64, count: usize) -> Result<Vec<i64>, String> {
    let cron: croner::Cron = expr.trim().parse().map_err(|e| format!("{e}"))?;
    let mut at = Local.timestamp_millis_opt(after_ms).single().ok_or("Bad time.")?;
    let mut out = Vec::new();
    for _ in 0..count {
        let next = cron.find_next_occurrence(&at, false).map_err(|e| format!("{e}"))?;
        out.push(next.timestamp_millis());
        at = next;
    }
    Ok(out)
}

pub fn spec_of(kind: &str, args: &Value, settings: Option<&crate::tools::computer::Settings>) -> Result<Value, String> {
    Ok(match kind {
        "at" => json!({ "at": args.get("at").and_then(Value::as_str).map(str::trim).ok_or("at is required: YYYY-MM-DD HH:MM in local time.")? }),
        "cron" => json!({ "cron": args.get("cron").and_then(Value::as_str).map(str::trim).ok_or("cron is required, for example \"0 9 * * 1-5\".")? }),
        "webhook" => json!({}),
        "folder" => {
            let raw = args.get("folder").and_then(Value::as_str).filter(|p| !p.trim().is_empty()).ok_or("folder is required: the folder to watch.")?;
            let base = settings.map(|s| s.workspace()).or_else(dirs::home_dir).unwrap_or_default();
            let path = crate::tools::computer::expand(raw, &base);
            if let Some(room) = settings.and_then(|s| s.room.as_ref()) {
                if !crate::tools::computer::inside(&room.work, &path) {
                    return Err(crate::tf_in!(crate::i18n::current(), "ai.workspace.outside", folder = room.work.display()));
                }
            }
            if !path.is_dir() {
                return Err(format!("{} is not a folder.", path.display()));
            }
            json!({ "folder": path })
        }
        "watch" => super::watch::spec(args)?,
        _ => return Err(format!("kind is one of {}.", KINDS.join(", "))),
    })
}

pub fn get(conn: &Connection, id: &str) -> AppResult<Option<Trigger>> {
    Ok(conn.query_row(&format!("SELECT {COLUMNS} FROM agent_triggers WHERE id = ?1"), params![id.trim().to_ascii_lowercase()], map).optional()?)
}

pub fn by_token(conn: &Connection, token: &str) -> AppResult<Option<Trigger>> {
    Ok(conn.query_row(&format!("SELECT {COLUMNS} FROM agent_triggers WHERE token = ?1 AND kind = 'webhook'"), params![token], map).optional()?)
}

pub fn list(conn: &Connection, viewer: Option<&Viewer>) -> AppResult<Vec<Trigger>> {
    let mut stmt = conn.prepare(&format!("SELECT {COLUMNS} FROM agent_triggers ORDER BY enabled DESC, COALESCE(next_run_at, 9223372036854775807), created_at DESC"))?;
    let all: Vec<Trigger> = stmt.query_map([], map)?.collect::<Result<_, _>>()?;
    Ok(match viewer {
        None => all,
        Some(v) => all.into_iter().filter(|t| v.owns_speaker(t.speaker.as_deref())).collect(),
    })
}

pub struct NewTrigger<'a> {
    pub name: &'a str,
    pub kind: &'a str,
    pub spec: Value,
    pub prompt: &'a str,
    pub speaker: Option<&'a str>,
}

pub fn create(conn: &Connection, new: &NewTrigger<'_>, now: i64) -> AppResult<Trigger> {
    let name: String = new.name.split_whitespace().collect::<Vec<_>>().join(" ");
    if name.is_empty() {
        return Err(AppError::Validation("name is required: a short name for the trigger.".into()));
    }
    if new.prompt.trim().is_empty() {
        return Err(AppError::Validation("prompt is required: what to do when it fires.".into()));
    }
    if !KINDS.contains(&new.kind) {
        return Err(AppError::Validation(format!("kind is one of {}.", KINDS.join(", "))));
    }
    let next = next_run(new.kind, &new.spec, now).map_err(AppError::Validation)?;
    if new.kind == "at" && next.is_none() {
        return Err(AppError::Validation("That time has already passed.".into()));
    }
    let speaker = new.speaker.and_then(clean_speaker);
    let id = crate::chat::store::new_id();
    let token = format!("{}{}", crate::chat::store::new_id(), crate::chat::store::new_id());
    conn.execute(
        "INSERT INTO agent_triggers (id, name, kind, spec, prompt, enabled, token, session_id, speaker, speaker_key, next_run_at, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, 1, ?6, NULL, ?7, ?8, ?9, ?10, ?10)",
        params![id, name, new.kind, new.spec.to_string(), new.prompt.trim(), token, speaker, speaker.as_deref().map(speaker_key), next, now],
    )?;
    get(conn, &id)?.ok_or_else(|| AppError::Internal(crate::t!("core.agent.not_saved")))
}

#[derive(Default)]
pub struct Change<'a> {
    pub name: Option<&'a str>,
    pub prompt: Option<&'a str>,
    pub spec: Option<(String, Value)>,
}

pub fn update(conn: &Connection, id: &str, change: &Change<'_>, now: i64) -> AppResult<Trigger> {
    let current = get(conn, id)?.ok_or_else(|| AppError::Validation(crate::t!("core.triggers.not_found")))?;
    let name: String = change.name.map(|n| n.split_whitespace().collect::<Vec<_>>().join(" ")).unwrap_or_else(|| current.name.clone());
    if name.is_empty() {
        return Err(AppError::Validation("name can't be empty.".into()));
    }
    let prompt = change.prompt.map(str::trim).unwrap_or(&current.prompt).to_string();
    if prompt.is_empty() {
        return Err(AppError::Validation("prompt can't be empty.".into()));
    }
    let (kind, spec) = change.spec.clone().unwrap_or_else(|| (current.kind.clone(), current.spec.clone()));
    if !KINDS.contains(&kind.as_str()) {
        return Err(AppError::Validation(format!("kind is one of {}.", KINDS.join(", "))));
    }
    let next = if current.enabled { next_run(&kind, &spec, now).map_err(AppError::Validation)? } else { None };
    if current.enabled && kind == "at" && next.is_none() {
        return Err(AppError::Validation(crate::t!("core.triggers.passed")));
    }
    conn.execute(
        "UPDATE agent_triggers SET name = ?2, prompt = ?3, kind = ?4, spec = ?5, next_run_at = ?6, updated_at = ?7 WHERE id = ?1",
        params![current.id, name, prompt, kind, spec.to_string(), next, now],
    )?;
    get(conn, &current.id)?.ok_or_else(|| AppError::Internal(crate::t!("core.agent.not_saved")))
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Run {
    pub id: String,
    pub event: Option<String>,
    pub reason: String,
    pub status: String,
    pub error: Option<String>,
    pub session_id: Option<String>,
    pub due_at: Option<i64>,
    pub started_at: i64,
    pub finished_at: Option<i64>,
}

pub fn runs_page(conn: &Connection, trigger: &str, offset: usize, limit: usize) -> AppResult<(Vec<Run>, Option<usize>)> {
    let limit = limit.max(1);
    let mut stmt = conn.prepare("SELECT id, reason, status, error, session_id, due_at, started_at, finished_at, event FROM agent_trigger_runs WHERE trigger_id = ?1 ORDER BY started_at DESC, rowid DESC LIMIT ?2 OFFSET ?3")?;
    let mut rows: Vec<Run> = stmt
        .query_map(params![trigger, (limit + 1) as i64, offset as i64], |r| {
            Ok(Run { id: r.get(0)?, reason: r.get(1)?, status: r.get(2)?, error: r.get(3)?, session_id: r.get(4)?, due_at: r.get(5)?, started_at: r.get(6)?, finished_at: r.get(7)?, event: r.get(8)? })
        })?
        .collect::<Result<_, _>>()?;
    let more = rows.len() > limit;
    rows.truncate(limit);
    Ok((rows, more.then_some(offset + limit)))
}

pub fn runs(conn: &Connection, trigger: &str, limit: usize) -> AppResult<Vec<Run>> {
    let mut stmt = conn.prepare("SELECT id, reason, status, error, session_id, due_at, started_at, finished_at, event FROM agent_trigger_runs WHERE trigger_id = ?1 ORDER BY started_at DESC, rowid DESC LIMIT ?2")?;
    let rows = stmt.query_map(params![trigger, limit as i64], |r| {
        Ok(Run { id: r.get(0)?, reason: r.get(1)?, status: r.get(2)?, error: r.get(3)?, session_id: r.get(4)?, due_at: r.get(5)?, started_at: r.get(6)?, finished_at: r.get(7)?, event: r.get(8)? })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

struct NewRun<'a> {
    trigger: &'a str,
    event: Option<&'a str>,
    reason: &'a str,
    status: &'a str,
    error: Option<&'a str>,
    session: Option<&'a str>,
    due_at: Option<i64>,
}

fn record_run(conn: &Connection, run: NewRun<'_>, now: i64) -> AppResult<String> {
    let NewRun { trigger, event, reason, status, error, session, due_at } = run;
    let id = crate::chat::store::new_id();
    let finished = (status != "running").then_some(now);
    conn.execute(
        "INSERT INTO agent_trigger_runs (id, trigger_id, reason, status, error, session_id, due_at, started_at, finished_at, event) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![id, trigger, reason, status, error, session, due_at, now, finished, event],
    )?;
    Ok(id)
}

pub(super) fn finish_run(conn: &Connection, trigger: &str, status: &str, error: Option<&str>, now: i64) -> AppResult<()> {
    conn.execute(
        "UPDATE agent_trigger_runs SET status = ?2, error = ?3, finished_at = ?4 WHERE id = (SELECT id FROM agent_trigger_runs WHERE trigger_id = ?1 AND status = 'running' ORDER BY started_at, rowid LIMIT 1)",
        params![trigger, status, error, now],
    )?;
    Ok(())
}

fn missed_slots(trigger: &Trigger, now: i64) -> Vec<i64> {
    let Some(first) = trigger.next_run_at else { return Vec::new() };
    if trigger.kind != "cron" {
        return Vec::new();
    }
    let floor = now - MISSED_DAYS * 86_400_000;
    let mut slots = Vec::new();
    let mut at = first;
    while at <= now && slots.len() < 10_000 {
        if at >= floor {
            slots.push(at);
        }
        match next_run(&trigger.kind, &trigger.spec, at) {
            Ok(Some(next)) if next > at => at = next,
            _ => break,
        }
    }
    slots.pop();
    let keep = slots.len().saturating_sub(MISSED_MAX);
    slots.split_off(keep)
}

pub fn set_enabled(conn: &Connection, id: &str, enabled: bool, now: i64) -> AppResult<Trigger> {
    let current = get(conn, id)?.ok_or_else(|| AppError::Validation(crate::t!("core.triggers.not_found")))?;
    let next = if enabled { next_run(&current.kind, &current.spec, now).map_err(AppError::Validation)? } else { None };
    if enabled && current.kind == "at" && next.is_none() {
        return Err(AppError::Validation(crate::t!("core.triggers.passed")));
    }
    conn.execute("UPDATE agent_triggers SET enabled = ?2, next_run_at = ?3, updated_at = ?4 WHERE id = ?1", params![current.id, enabled as i64, next, now])?;
    get(conn, &current.id)?.ok_or_else(|| AppError::Internal(crate::t!("core.agent.not_saved")))
}

pub fn delete(conn: &Connection, id: &str) -> AppResult<bool> {
    Ok(conn.execute("DELETE FROM agent_triggers WHERE id = ?1", params![id.trim().to_ascii_lowercase()])? > 0)
}

pub fn digest(conn: &Connection, viewer: &Viewer) -> AppResult<String> {
    Ok(list(conn, Some(viewer))?
        .iter()
        .take(20)
        .map(|t| {
            let when = match t.kind.as_str() {
                "cron" => t.spec.get("cron").and_then(Value::as_str).map(|c| format!("cron {c}")),
                "at" => t.spec.get("at").and_then(Value::as_str).map(|a| format!("at {a}")),
                "folder" => t.spec.get("folder").and_then(Value::as_str).map(|f| format!("folder {f}")),
                "watch" => t.spec.get("command").or_else(|| t.spec.get("url")).and_then(Value::as_str).map(|w| format!("watch {}", w.chars().take(120).collect::<String>())),
                _ => Some("web address".into()),
            }
            .unwrap_or_default();
            let paused = if t.enabled { "" } else { " · paused" };
            format!("- {} [trigger_id: {}] · {when}{paused}", t.name, t.id)
        })
        .collect::<Vec<_>>()
        .join("\n"))
}

pub fn count(conn: &Connection) -> AppResult<(i64, Option<i64>)> {
    Ok(conn.query_row("SELECT COUNT(*), MIN(next_run_at) FROM agent_triggers WHERE enabled = 1", [], |r| Ok((r.get(0)?, r.get(1)?)))?)
}

fn due(conn: &Connection, now: i64) -> AppResult<Vec<Trigger>> {
    let mut stmt = conn.prepare(&format!("SELECT {COLUMNS} FROM agent_triggers WHERE enabled = 1 AND next_run_at IS NOT NULL AND next_run_at <= ?1"))?;
    let rows = stmt.query_map(params![now], map)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

fn watches(conn: &Connection) -> AppResult<Vec<Trigger>> {
    let mut stmt = conn.prepare(&format!("SELECT {COLUMNS} FROM agent_triggers WHERE enabled = 1 AND kind = 'watch'"))?;
    let rows = stmt.query_map([], map)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn end_watch(conn: &Connection, id: &str) -> AppResult<()> {
    conn.execute("UPDATE agent_triggers SET enabled = 0, last_status = 'ended' WHERE id = ?1 AND kind = 'watch'", params![id])?;
    Ok(())
}

fn folders(conn: &Connection) -> AppResult<Vec<Trigger>> {
    let mut stmt = conn.prepare(&format!("SELECT {COLUMNS} FROM agent_triggers WHERE enabled = 1 AND kind = 'folder'"))?;
    let rows = stmt.query_map([], map)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

fn mark(conn: &Connection, id: &str, status: &str, error: Option<&str>) -> AppResult<()> {
    conn.execute("UPDATE agent_triggers SET last_status = ?2, last_error = ?3 WHERE id = ?1", params![id, status, error])?;
    Ok(())
}

fn summary(t: &Trigger) -> Value {
    let when = |ms: Option<i64>| ms.and_then(|m| Local.timestamp_millis_opt(m).single()).map(|t| t.format("%Y-%m-%d %H:%M").to_string());
    json!({ "id": t.id, "name": t.name, "kind": t.kind, "spec": t.spec, "enabled": t.enabled, "next_run": when(t.next_run_at), "last_run": when(t.last_run_at), "last_status": t.last_status, "runs": t.runs })
}

fn schema(value: Value) -> Arc<JsonObject> {
    Arc::new(value.as_object().cloned().unwrap_or_default())
}

fn annotations(read_only: bool, destructive: bool) -> ToolAnnotations {
    let mut a = ToolAnnotations::new();
    a.read_only_hint = Some(read_only);
    a.destructive_hint = Some(destructive);
    a.open_world_hint = Some(false);
    a
}

pub fn tools() -> Vec<Tool> {
    vec![
        Tool::new(
            CREATE,
            "Sets something up to run by itself later: once at a time (kind at), on a schedule (kind cron), when another program calls a web address (kind webhook), when files appear or change in a folder (kind folder), or whenever something you watch happens (kind watch). A watch runs a shell command or script in the background, in your workspace and with the same permissions as shell_run, and every line it prints is an event; or it listens to a WebSocket (url) and every message is an event. Every printed line is an event, so a command that filters its own output, failures included, wakes you only for those lines: tail -f app.log | grep --line-buffered -E 'ERROR|Traceback'; a loop that checks a web page, an API or a price every few minutes and prints a line only when it changes or crosses a limit (one failed request ends a loop that does not handle it); a loop that waits for a build or a job and prints its outcome, then exits. Events wake you at most once a minute, gathered together; when the command exits or the socket closes, you get its last lines and exit code and the watch ends. When it fires you get the prompt in a conversation of its own, with the event details and all your tools; the person is notified when you finish. It runs while BlackShard is open and the person is signed in; watches start again when it opens, and a scheduled run missed while it was closed happens once when it opens again. trigger_update changes an existing trigger; a second trigger with the same name is refused.",
            schema(json!({ "type": "object", "properties": {
                "name": { "type": "string", "description": "A short name, such as Morning summary." },
                "kind": { "type": "string", "enum": KINDS },
                "prompt": { "type": "string", "description": "What to do each time, written to yourself in full; you won't see this conversation then." },
                "at": { "type": "string", "description": "For at: local time, YYYY-MM-DD HH:MM." },
                "cron": { "type": "string", "description": "For cron: five fields in local time, minute hour day month weekday, such as \"0 9 * * 1-5\" for 9:00 on weekdays." },
                "folder": { "type": "string", "description": "For folder: the folder to watch; relative paths start in your workspace folder." },
                "command": { "type": "string", "description": "For watch: a shell command or script (bash, or PowerShell on Windows) that keeps running and prints one line per event, or exits when the thing it waited for happened. Flush every line (grep --line-buffered, awk fflush())." },
                "url": { "type": "string", "description": "For watch, instead of command: a ws:// or wss:// address; every message it sends is an event." }
            }, "required": ["name", "kind", "prompt"] })),
        )
        .with_title(crate::t!("core.triggers.tools.create"))
        .with_annotations(annotations(false, false)),
        Tool::new(
            UPDATE,
            "Changes one of your triggers: its name, what to do (prompt), or when it runs (kind with at, cron, folder, or command or url for a watch). Changing a watch's command or url, or a watch that has ended, starts it again. Fields you leave out stay as they are. To stop it for a while, the person can pause it on the Tasks page; to stop it for good, use trigger_delete.",
            schema(json!({ "type": "object", "properties": {
                "id": { "type": "string", "description": "id of the trigger, from trigger_list." },
                "name": { "type": "string" },
                "prompt": { "type": "string", "description": "The new instructions, written to yourself in full." },
                "kind": { "type": "string", "enum": KINDS, "description": "Only when changing when it runs; give at, cron or folder with it." },
                "at": { "type": "string", "description": "For at: local time, YYYY-MM-DD HH:MM." },
                "cron": { "type": "string", "description": "For cron: minute hour day month weekday in local time." },
                "folder": { "type": "string", "description": "For folder: the folder to watch." },
                "command": { "type": "string", "description": "For watch: the new command." },
                "url": { "type": "string", "description": "For watch: the new WebSocket address." }
            }, "required": ["id"] })),
        )
        .with_title(crate::t!("core.triggers.tools.update"))
        .with_annotations(annotations(false, false)),
        Tool::new(LIST, "Lists the triggers you set up, with when each runs next and how its last run went.", schema(json!({ "type": "object", "properties": {} })))
            .with_title(crate::t!("core.triggers.tools.list"))
            .with_annotations(annotations(true, false)),
        Tool::new(
            HISTORY,
            "Shows how one of your triggers ran, newest first: when, why (schedule, missed, webhook, folder, watch), how it went and the event it carried, such as the lines a watch printed or the files that changed.",
            schema(json!({ "type": "object", "properties": {
                "id": { "type": "string", "description": "id of the trigger, from trigger_list." },
                "limit": { "type": "integer", "description": "How many runs, 1 to 50. Default 10." },
                "offset": { "type": "integer", "description": crate::tools::pages::OFFSET }
            }, "required": ["id"] })),
        )
        .with_title(crate::t!("core.triggers.tools.history"))
        .with_annotations(annotations(true, false)),
        Tool::new(DELETE, "Removes one of your triggers so it no longer runs.", schema(json!({ "type": "object", "properties": { "id": { "type": "string", "description": "id of the trigger." } }, "required": ["id"] })))
            .with_title(crate::t!("core.triggers.tools.delete"))
            .with_annotations(annotations(false, true)),
    ]
}

fn fail(message: impl Into<String>) -> CallToolResult {
    CallToolResult::error(vec![Content::text(message.into())])
}

fn ok(value: Value) -> CallToolResult {
    CallToolResult::success(vec![Content::text(serde_json::to_string(&value).unwrap_or_default())])
}

fn webhook_url<R: tauri::Runtime>(app: Option<&AppHandle<R>>, profile: &str, token: &str) -> Option<String> {
    let state = app?.try_state::<AppState>()?;
    state.serve.webhook_base(profile).map(|base| format!("{base}/hooks/{token}"))
}

pub async fn call<R: tauri::Runtime>(ctx: &super::tools::Ctx<'_, R>, name: &str, args: &Value) -> CallToolResult {
    let now = crate::commands::now_ms();
    let settings = crate::tools::computer::settings_for(ctx.data, ctx.caller).await.ok();
    let room = settings.as_ref().and_then(|s| s.room.clone());
    if room.is_some() && [CREATE, UPDATE].contains(&name) {
        let kind = args.get("kind").and_then(Value::as_str).unwrap_or("").trim().to_ascii_lowercase();
        if kind == "webhook" {
            return fail(crate::t!("ai.workspace.no_webhook"));
        }
        if let Some(url) = args.get("url").and_then(Value::as_str) {
            if let Err(why) = crate::agent::watch::reachable(url).await {
                return fail(why);
            }
        }
    }
    let made = if name == CREATE { crate::tools::hook::origin(ctx.data, ctx.caller) } else { crate::tools::hook::Origin::default() };
    let conn = match ctx.data.conn() {
        Ok(c) => c,
        Err(e) => return fail(e.to_string()),
    };
    let viewer = match ctx.caller.viewer(&conn) {
        Ok(v) => v,
        Err(e) => return fail(e.to_string()),
    };
    let owned = |t: &Trigger| viewer.owns_speaker(t.speaker.as_deref());
    let result: Result<Value, String> = match name {
        CREATE if list(&conn, Some(&viewer)).map(|all| all.iter().any(|t| t.name.eq_ignore_ascii_case(args.get("name").and_then(Value::as_str).unwrap_or("").trim()))).unwrap_or(false) => {
            let name = args.get("name").and_then(Value::as_str).unwrap_or("").trim().to_string();
            let existing = list(&conn, Some(&viewer)).ok().and_then(|all| all.into_iter().find(|t| t.name.eq_ignore_ascii_case(&name)));
            Err(format!("You already have a trigger named «{name}» (trigger_id: {}). To change when it runs or what it does, use trigger_update on it; to add a separate one, give it another name.", existing.map(|t| t.id).unwrap_or_default()))
        }
        CREATE => {
            let kind = args.get("kind").and_then(Value::as_str).unwrap_or("").trim().to_ascii_lowercase();
            spec_of(&kind, args, settings.as_ref()).and_then(|spec| {
                let new = NewTrigger {
                    name: args.get("name").and_then(Value::as_str).unwrap_or(""),
                    kind: &kind,
                    spec,
                    prompt: args.get("prompt").and_then(Value::as_str).unwrap_or(""),
                    speaker: viewer.speaker.as_deref(),
                };
                create(&conn, &new, now)
                    .and_then(|t| match (viewer.specters.as_deref(), ctx.caller.work_session()) {
                        (Some(selection), Some(session)) => bind_to_specters(&conn, &t.id, selection, &session).and_then(|_| get(&conn, &t.id)?.ok_or_else(|| AppError::Internal(crate::t!("core.agent.not_saved")))),
                        _ => Ok(t),
                    })
                    .and_then(|t| {
                        conn.execute("UPDATE agent_triggers SET key_id = ?2, origin_source = ?3, parent_job = ?4, origin_metadata = ?5 WHERE id = ?1", params![t.id, made.key, made.source, made.job, made.metadata_text()])?;
                        Ok(t)
                    })
                    .map_err(|e| e.to_string())
                    .map(|t| {
                    let mut out = json!({ "trigger": summary(&t) });
                    if t.kind == "webhook" {
                        out["url"] = json!(webhook_url(ctx.app, &ctx.data.profile_id, &t.token));
                        out["hint"] = json!("Programs call it with POST; the body becomes the event. The address works while BlackShard's API server is on (Chat settings → API & MCP).");
                    }
                    out
                })
            })
        }
        UPDATE => {
            let id = args.get("id").and_then(Value::as_str).unwrap_or("");
            match get(&conn, id) {
                Ok(Some(t)) if owned(&t) => {
                    let kind = args
                        .get("kind")
                        .and_then(Value::as_str)
                        .map(|k| k.trim().to_ascii_lowercase())
                        .or_else(|| ["at", "cron", "folder"].iter().find(|k| args.get(**k).is_some()).map(|k| k.to_string()))
                        .or_else(|| (args.get("command").is_some() || args.get("url").is_some()).then(|| "watch".to_string()));
                    let spec = match kind {
                        Some(kind) => spec_of(&kind, args, settings.as_ref()).map(|spec| Some((kind, spec))),
                        None => Ok(None),
                    };
                    spec.and_then(|spec| {
                        let change = Change { name: args.get("name").and_then(Value::as_str), prompt: args.get("prompt").and_then(Value::as_str), spec };
                        let restart = t.kind == "watch" && (change.spec.is_some() || !t.enabled);
                        update(&conn, &t.id, &change, now)
                            .and_then(|updated| if restart && updated.kind == "watch" { set_enabled(&conn, &updated.id, true, now) } else { Ok(updated) })
                            .map_err(|e| e.to_string())
                            .map(|t| json!({ "trigger": summary(&t) }))
                    })
                }
                Ok(_) => Err(format!("No trigger with id {} exists for you. trigger_list lists yours.", id.trim())),
                Err(e) => Err(e.to_string()),
            }
        }
        LIST => list(&conn, Some(&viewer)).map_err(|e| e.to_string()).map(|all| json!({ "triggers": all.iter().map(summary).collect::<Vec<_>>() })),
        HISTORY => {
            let id = args.get("id").and_then(Value::as_str).unwrap_or("");
            let limit = args.get("limit").and_then(Value::as_u64).unwrap_or(10).clamp(1, 50) as usize;
            let skip = crate::tools::pages::offset(args);
            match get(&conn, id) {
                Ok(Some(t)) if owned(&t) => runs(&conn, &t.id, skip + limit + 1).map_err(|e| e.to_string()).map(|all| {
                    let (all, next) = crate::tools::pages::slice(all, skip, limit);
                    let when = |ms: i64| Local.timestamp_millis_opt(ms).single().map(|t| t.format("%Y-%m-%d %H:%M").to_string());
                    let list: Vec<Value> = all
                        .into_iter()
                        .map(|r| json!({ "started": when(r.started_at), "finished": r.finished_at.and_then(when), "reason": r.reason, "status": r.status, "error": r.error.as_deref().map(crate::i18n::for_clone), "event": r.event }))
                        .collect();
                    json!({ "trigger": summary(&t), "runs": list, "next_offset": next })
                }),
                Ok(_) => Err(format!("No trigger with id {} exists for you. trigger_list lists yours.", id.trim())),
                Err(e) => Err(e.to_string()),
            }
        }
        DELETE => {
            let id = args.get("id").and_then(Value::as_str).unwrap_or("");
            match get(&conn, id) {
                Ok(Some(t)) if owned(&t) => delete(&conn, &t.id).map_err(|e| e.to_string()).map(|_| json!({ "deleted": t.name })),
                Ok(_) => Err(format!("No trigger with id {} exists for you. trigger_list lists yours.", id.trim())),
                Err(e) => Err(e.to_string()),
            }
        }
        _ => Err(format!("Unknown tool: {name}")),
    };
    drop(conn);
    match result {
        Ok(value) => {
            if name != LIST && name != HISTORY {
                if let Some(app) = ctx.app {
                    crate::alerts::emit_for(app, &ctx.data.profile_id, CHANGED_EVENT, ());
                    if let Some(state) = app.try_state::<AppState>() {
                        state.triggers.wake();
                    }
                }
            }
            ok(value)
        }
        Err(e) => fail(e),
    }
}

type FolderWatchers = HashMap<String, (PathBuf, notify::RecommendedWatcher)>;

#[derive(Default)]
pub struct Runner {
    pub watches: super::watch::Watches,
    started: AtomicBool,
    wake: tokio::sync::Notify,
    watchers: Mutex<HashMap<String, FolderWatchers>>,
    pending: Mutex<HashMap<String, Vec<String>>>,
}

impl Runner {
    pub fn wake(&self) {
        self.wake.notify_one();
    }

    pub fn reset(&self, profile: &str) {
        self.watches.reset(profile);
        crate::state::lock(&self.watchers).remove(profile);
        crate::state::lock(&self.pending).retain(|key, _| !key.starts_with(&format!("{profile}/")));
    }

    pub fn start<R: tauri::Runtime>(&self, app: AppHandle<R>) {
        if self.started.swap(true, Ordering::SeqCst) {
            return;
        }
        tauri::async_runtime::spawn(async move {
            loop {
                if let Some(state) = app.try_state::<AppState>() {
                    for runtime in state.open_runtimes() {
                        crate::kept::step("triggers_tick", &runtime.data.profile_id, crate::i18n::scope(runtime.lang(), tick(&app, &state, &runtime.data))).await;
                    }
                    let runner = &state.triggers;
                    tokio::select! {
                        _ = tokio::time::sleep(TICK) => {}
                        _ = runner.wake.notified() => {}
                    }
                } else {
                    tokio::time::sleep(TICK).await;
                }
            }
        });
    }

    fn sync_watchers<R: tauri::Runtime>(&self, app: &AppHandle<R>, data: &UserData) {
        let wanted: HashMap<String, PathBuf> = data
            .conn()
            .ok()
            .and_then(|c| folders(&c).ok())
            .unwrap_or_default()
            .into_iter()
            .filter_map(|t| t.spec.get("folder").and_then(Value::as_str).map(|p| (t.id, PathBuf::from(p))))
            .collect();
        let mut all = crate::state::lock(&self.watchers);
        let watchers = all.entry(data.profile_id.clone()).or_default();
        watchers.retain(|id, (path, _)| wanted.get(id) == Some(path));
        for (id, path) in wanted {
            if watchers.contains_key(&id) {
                continue;
            }
            let app = app.clone();
            let trigger = id.clone();
            let profile = data.profile_id.clone();
            let lang = crate::i18n::current();
            let roots = [path.clone(), crate::tools::computer::real_path(&path)];
            let handler = move |event: notify::Result<notify::Event>| {
                let Ok(event) = event else { return };
                let content = match event.kind {
                    notify::EventKind::Create(_) | notify::EventKind::Remove(_) => true,
                    notify::EventKind::Modify(kind) => !matches!(kind, notify::event::ModifyKind::Metadata(_)),
                    _ => false,
                };
                if !content {
                    return;
                }
                let paths: Vec<String> = event
                    .paths
                    .iter()
                    .filter(|p| !roots.iter().any(|r| r == *p) && !p.file_name().map(|n| n.to_string_lossy().starts_with('.')).unwrap_or(true))
                    .map(|p| p.to_string_lossy().into_owned())
                    .collect();
                if paths.is_empty() {
                    return;
                }
                let Some(state) = app.try_state::<AppState>() else { return };
                let key = format!("{profile}/{trigger}");
                let first = {
                    let mut pending = crate::state::lock(&state.triggers.pending);
                    let list = pending.entry(key.clone()).or_default();
                    let first = list.is_empty();
                    for p in paths {
                        if !list.contains(&p) {
                            list.push(p);
                        }
                    }
                    first
                };
                if first {
                    let app = app.clone();
                    let trigger = trigger.clone();
                    let profile = profile.clone();
                    tauri::async_runtime::spawn(crate::i18n::scope(lang, async move {
                        tokio::time::sleep(SETTLE).await;
                        let Some(state) = app.try_state::<AppState>() else { return };
                        let changed = crate::state::lock(&state.triggers.pending).remove(&key).unwrap_or_default();
                        let Some(runtime) = state.runtime(&profile) else { return };
                        let event = crate::t!("ai.triggers.folder_event", paths = changed.join("\n"));
                        fire_when_free(&app, &runtime.data, &trigger, event, "folder").await;
                    }));
                }
            };
            if let Ok(mut watcher) = notify::recommended_watcher(handler) {
                use notify::Watcher;
                if watcher.watch(&path, notify::RecursiveMode::Recursive).is_ok() {
                    watchers.insert(id, (path, watcher));
                }
            }
        }
    }
}

async fn tick<R: tauri::Runtime>(app: &AppHandle<R>, state: &AppState, data: &Arc<UserData>) {
    state.triggers.sync_watchers(app, data);
    let wanted: HashMap<String, Value> = data.conn().ok().and_then(|c| watches(&c).ok().map(|all| all.into_iter().filter(|t| workspace_open(&c, t)).collect::<Vec<_>>())).unwrap_or_default().into_iter().map(|t| (t.id, t.spec)).collect();
    state.triggers.watches.sync(app, data, wanted);
    let now = crate::commands::now_ms();
    super::proactive::tick(app, data, now, super::proactive::memory_ready(state, &data.profile_id));
    let ready = data.conn().ok().and_then(|c| due(&c, now).ok()).unwrap_or_default();
    for trigger in ready {
        let next = next_run(&trigger.kind, &trigger.spec, now).ok().flatten();
        let advanced = crate::noted::kept("trigger_next_run", data.conn().and_then(|conn| Ok(conn.execute("UPDATE agent_triggers SET next_run_at = ?2, enabled = CASE WHEN ?2 IS NULL THEN 0 ELSE enabled END WHERE id = ?1", params![trigger.id, next])?)));
        if advanced.is_none() {
            continue;
        }
        let missed = trigger.next_run_at.map(|at| now - at > TICK.as_millis() as i64 * 4).unwrap_or(false);
        if missed {
            if let Ok(conn) = data.conn() {
                let closed = crate::t!("core.triggers.closed");
                for slot in missed_slots(&trigger, now) {
                    crate::noted::kept("trigger_run_record", record_run(&conn, NewRun { trigger: &trigger.id, event: None, reason: "missed", status: "skipped", error: Some(&closed), session: None, due_at: Some(slot) }, slot));
                }
            }
        }
        let event = missed.then(|| crate::t!("ai.triggers.missed_event"));
        let reason = if missed { "missed" } else { "schedule" };
        fire(app, state, data, &trigger.id, event, reason, trigger.next_run_at).await;
    }
}

fn session_for(conn: &Connection, trigger: &Trigger, now: i64) -> AppResult<String> {
    if let Some(id) = trigger.session_id.as_deref().filter(|id| crate::chat::store::get_session(conn, id).ok().flatten().is_some()) {
        return Ok(id.to_string());
    }
    let session = crate::chat::store::create_session(conn, &trigger.name, now)?;
    if let Some(speaker) = trigger.speaker.as_deref() {
        super::set_session_speaker(conn, &session.id, Some(speaker), true, now)?;
    }
    conn.execute("UPDATE agent_triggers SET session_id = ?2 WHERE id = ?1", params![trigger.id, session.id])?;
    Ok(session.id)
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunNote {
    pub trigger_id: String,
    pub name: String,
    pub kind: String,
    pub status: String,
    pub reason: String,
    pub error: Option<String>,
    pub session_id: Option<String>,
    pub event: Option<String>,
    pub reply: Option<String>,
    pub tools: Vec<String>,
    pub at: i64,
}

#[allow(clippy::too_many_arguments)]
fn announce<R: tauri::Runtime>(app: &AppHandle<R>, data: &UserData, trigger: &Trigger, status: &str, reason: &str, error: Option<&str>, session: Option<&str>, event: Option<&str>, reply: Option<(String, Vec<String>)>) {
    let preview = event.map(|e| e.chars().take(crate::rules::LOCAL.feed_text_chars as usize).collect::<String>());
    let (reply, tools) = match reply {
        Some((r, t)) => (Some(r), t),
        None => (None, Vec::new()),
    };
    let note = RunNote { trigger_id: trigger.id.clone(), name: trigger.name.clone(), kind: trigger.kind.clone(), status: status.to_string(), reason: reason.to_string(), error: error.map(str::to_string), session_id: session.map(str::to_string), event: preview, reply, tools, at: crate::commands::now_ms() };
    crate::alerts::emit_for(app, &data.profile_id, RUN_EVENT, note);
}

pub fn origin_of(conn: &Connection, id: &str) -> Option<crate::tools::hook::Origin> {
    conn.query_row("SELECT key_id, origin_source, parent_job, origin_metadata FROM agent_triggers WHERE id = ?1", params![id], |r| Ok(crate::tools::hook::Origin::read(r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))).ok()
}

pub async fn fire<R: tauri::Runtime>(app: &AppHandle<R>, state: &AppState, data: &Arc<UserData>, id: &str, event: Option<String>, reason: &str, due_at: Option<i64>) {
    let now = crate::commands::now_ms();
    let prepared = data.conn().and_then(|conn| {
        let trigger = get(&conn, id)?.ok_or_else(|| AppError::Validation(crate::t!("core.triggers.not_found")))?;
        let session = session_for(&conn, &trigger, now)?;
        Ok((trigger, session))
    });
    let (trigger, session) = match prepared {
        Ok(v) => v,
        Err(_) => return,
    };
    if !data.conn().is_ok_and(|c| workspace_open(&c, &trigger)) {
        let closed = crate::t!("core.triggers.workspace_closed");
        if let Ok(conn) = data.conn() {
            let _ = record_run(&conn, NewRun { trigger: &trigger.id, event: event.as_deref(), reason, status: "skipped", error: Some(&closed), session: Some(&session), due_at }, now);
        }
        announce(app, data, &trigger, "skipped", reason, Some(&closed), Some(&session), event.as_deref(), None);
        crate::alerts::emit_for(app, &data.profile_id, CHANGED_EVENT, ());
        return;
    }
    let caller = data.conn().ok().and_then(|c| crate::collective::threads::thread_of_session(&c, &session).ok().flatten()).filter(|t| t.direction == "in");
    if let Some(thread) = caller {
        for_caller(app, data, &trigger, &session, thread, event, reason, due_at).await;
        return;
    }
    if state.chat.is_running(&session) {
        if trigger.last_status.as_deref() == Some("running") {
            return;
        }
        let busy = crate::t!("core.triggers.busy");
        if let Ok(conn) = data.conn() {
            let _ = mark(&conn, &trigger.id, "skipped", Some(&busy));
            let _ = record_run(&conn, NewRun { trigger: &trigger.id, event: event.as_deref(), reason, status: "skipped", error: Some(&busy), session: Some(&session), due_at }, now);
        }
        announce(app, data, &trigger, "skipped", reason, Some(&busy), Some(&session), event.as_deref(), None);
        notify(app, data, &trigger.name, &crate::t!("core.triggers.skipped_note", detail = busy));
        crate::alerts::emit_for(app, &data.profile_id, CHANGED_EVENT, ());
        return;
    }
    let shown = event.as_deref().map(|e| {
        let end = crate::tools::pages::prefix_within(e, crate::tools::pages::PAGE_TOKENS);
        if end == e.len() {
            e.to_string()
        } else {
            format!("{}\n\n{}", &e[..end], crate::t!("ai.triggers.event_continues", id = trigger.id))
        }
    });
    let origin = json!({ "kind": "trigger", "id": trigger.id, "name": trigger.name, "trigger": trigger.kind, "event": shown, "specters": trigger.specters });
    if let Ok(conn) = data.conn() {
        crate::noted::kept("trigger_mark", conn.execute("UPDATE agent_triggers SET last_run_at = ?2, last_status = CASE WHEN kind = 'watch' AND last_status = 'ended' THEN 'ended' ELSE 'running' END, last_error = NULL, runs = runs + 1 WHERE id = ?1", params![trigger.id, now]));
        crate::noted::kept("trigger_run_record", record_run(&conn, NewRun { trigger: &trigger.id, event: event.as_deref(), reason, status: "running", error: None, session: Some(&session), due_at }, now));
    }
    announce(app, data, &trigger, "running", reason, None, Some(&session), event.as_deref(), None);
    crate::alerts::emit_for(app, &data.profile_id, CHANGED_EVENT, ());
    let sent = crate::commands::chat::send_as(app, state, Arc::clone(data), session, trigger.prompt.clone(), Vec::new(), None, Some(origin)).await;
    if let Err(e) = sent {
        if let Ok(conn) = data.conn() {
            crate::noted::kept("trigger_mark", mark(&conn, &trigger.id, "error", Some(&e.to_string())));
            crate::noted::kept("trigger_run_finish", finish_run(&conn, &trigger.id, "error", Some(&e.to_string()), crate::commands::now_ms()));
        }
        announce(app, data, &trigger, "error", reason, Some(&e.to_string()), None, event.as_deref(), None);
        notify(app, data, &trigger.name, &crate::t!("core.triggers.failed", detail = e));
        crate::alerts::emit_for(app, &data.profile_id, CHANGED_EVENT, ());
    }
}

#[allow(clippy::too_many_arguments)]
async fn for_caller<R: tauri::Runtime>(app: &AppHandle<R>, data: &Arc<UserData>, trigger: &Trigger, session: &str, thread: crate::collective::threads::Thread, event: Option<String>, reason: &str, due_at: Option<i64>) {
    use collective_protocol::conversations::Origin;
    use collective_protocol::ErrorCode;
    let now = crate::commands::now_ms();
    let specters = trigger.specters.clone().unwrap_or_else(|| thread.specters.clone());
    let shown = event.as_deref().map(|e| {
        let end = crate::tools::pages::prefix_within(e, crate::tools::pages::PAGE_TOKENS);
        if end == e.len() {
            e.to_string()
        } else {
            format!("{}\n\n{}", &e[..end], crate::t!("ai.triggers.event_continues", id = trigger.id))
        }
    });
    let origin = json!({ "kind": "trigger", "id": trigger.id, "name": trigger.name, "trigger": trigger.kind, "event": shown, "specters": specters });
    let payload = json!({ "text": trigger.prompt, "origin": origin });
    let Some(wry) = crate::alerts::wry(app) else { return };
    let started = crate::collective::incoming::start_owner_turn(wry, data, session, specters, Origin::Trigger { price_micro: trigger.price_micro.unwrap_or(0) }, payload, None).await;
    let Ok(conn) = data.conn() else { return };
    match started {
        Ok(()) => {
            let _ = conn.execute("UPDATE agent_triggers SET last_run_at = ?2, last_status = CASE WHEN kind = 'watch' AND last_status = 'ended' THEN 'ended' ELSE 'running' END, last_error = NULL, runs = runs + 1 WHERE id = ?1", params![trigger.id, now]);
            let _ = record_run(&conn, NewRun { trigger: &trigger.id, event: event.as_deref(), reason, status: "running", error: None, session: Some(session), due_at }, now);
            announce(app, data, trigger, "running", reason, None, Some(session), event.as_deref(), None);
        }
        Err(fail) => {
            let detail = match crate::collective::talk::code_of(&fail) {
                Some(ErrorCode::PriceChanged) => crate::t!("core.triggers.caller_price_changed"),
                Some(ErrorCode::InsufficientBalance) => crate::t!("core.triggers.caller_balance"),
                Some(_) => crate::t!("core.triggers.caller_unreachable"),
                None => crate::collective::talk::failure(fail).to_string(),
            };
            let _ = mark(&conn, &trigger.id, "skipped", Some(&detail));
            let _ = record_run(&conn, NewRun { trigger: &trigger.id, event: event.as_deref(), reason, status: "skipped", error: Some(&detail), session: Some(session), due_at }, now);
            announce(app, data, trigger, "skipped", reason, Some(&detail), Some(session), event.as_deref(), None);
        }
    }
    crate::alerts::emit_for(app, &data.profile_id, CHANGED_EVENT, ());
}

pub async fn fire_when_free<R: tauri::Runtime>(app: &AppHandle<R>, data: &Arc<UserData>, id: &str, event: String, reason: &str) {
    let mut waited = Duration::ZERO;
    loop {
        let Some(state) = app.try_state::<AppState>() else { return };
        let session = data.conn().ok().and_then(|c| get(&c, id).ok().flatten()).and_then(|t| t.session_id);
        let busy = session.as_deref().is_some_and(|s| state.chat.is_running(s));
        if !busy || waited > BUSY_WAIT {
            break;
        }
        crate::clock::sleep(BUSY_POLL).await;
        waited += BUSY_POLL;
    }
    let Some(state) = app.try_state::<AppState>() else { return };
    fire(app, &state, data, id, Some(event), reason, None).await;
}

pub async fn fire_webhook<R: tauri::Runtime>(app: &AppHandle<R>, profile: &str, token: &str, body: String) -> AppResult<bool> {
    let Some(state) = app.try_state::<AppState>() else { return Ok(false) };
    let Some(runtime) = state.runtime(profile) else { return Ok(false) };
    let Some(trigger) = by_token(&*runtime.data.conn()?, token)? else { return Ok(false) };
    let data = Arc::clone(&runtime.data);
    let lang = runtime.lang();
    if !trigger.enabled {
        return Ok(false);
    }
    let event = crate::i18n::within(lang, || if body.trim().is_empty() {
        crate::t!("ai.triggers.webhook_empty")
    } else {
        crate::t!("ai.triggers.webhook_event", body = crate::tools::pages::first_page(&body, crate::tools::pages::PAGE_TOKENS, &crate::tools::pages::dir(&data)))
    });
    let app = app.clone();
    tauri::async_runtime::spawn(crate::i18n::scope(lang, async move {
        let Some(state) = app.try_state::<AppState>() else { return };
        fire(&app, &state, &data, &trigger.id, Some(event), "webhook", None).await;
    }));
    Ok(true)
}

fn notify<R: tauri::Runtime>(app: &AppHandle<R>, data: &UserData, title: &str, body: &str) {
    crate::alerts::send(app, &data.profile_id, crate::alerts::Kind::Triggers, title, body);
}

pub fn after_turn<R: tauri::Runtime>(app: &AppHandle<R>, data: &UserData, session: &str, status: &str, reply: &str) {
    let Ok(conn) = data.conn() else { return };
    let Ok(Some(trigger)) = conn
        .query_row(
            &format!("SELECT {COLUMNS} FROM agent_triggers t WHERE t.session_id = ?1 AND EXISTS (SELECT 1 FROM agent_trigger_runs r WHERE r.trigger_id = t.id AND r.status = 'running')"),
            params![session],
            map,
        )
        .optional()
    else {
        return;
    };
    let (outcome, error) = match status {
        "done" => ("done", None),
        "stopped" => ("error", Some(crate::t!("core.chat.stopped"))),
        _ => ("error", Some(crate::t!("core.triggers.run_failed"))),
    };
    let ended = trigger.kind == "watch" && !trigger.enabled && outcome == "done" && trigger.last_status.as_deref() == Some("ended");
    crate::noted::kept("trigger_mark", mark(&conn, &trigger.id, if ended { "ended" } else { outcome }, error.as_deref()));
    crate::noted::kept("trigger_run_finish", finish_run(&conn, &trigger.id, outcome, error.as_deref(), crate::commands::now_ms()));
    let run_reason: String = conn.query_row("SELECT reason FROM agent_trigger_runs WHERE trigger_id = ?1 ORDER BY started_at DESC, rowid DESC LIMIT 1", params![trigger.id], |r| r.get(0)).unwrap_or_default();
    let used: Vec<String> = crate::chat::store::messages(&conn, session)
        .ok()
        .and_then(|all| all.into_iter().rev().find(|m| m.role == "assistant"))
        .and_then(|m| m.content.get("blocks").and_then(Value::as_array).cloned())
        .unwrap_or_default()
        .iter()
        .filter(|b| b["type"] == "tool")
        .filter_map(|b| b["name"].as_str().map(str::to_string))
        .collect();
    drop(conn);
    announce(app, data, &trigger, outcome, &run_reason, error.as_deref(), Some(session), None, Some((reply.to_string(), used)));
    let preview: String = reply.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(180).collect();
    if outcome == "error" || !preview.is_empty() {
        notify(app, data, &trigger.name, if outcome == "done" { &preview } else { error.as_deref().unwrap_or("") });
    }
    crate::alerts::emit_for(app, &data.profile_id, CHANGED_EVENT, ());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn schedules_find_their_next_local_time() {
        let now = Local.with_ymd_and_hms(2026, 12, 7, 8, 30, 0).single().unwrap().timestamp_millis();
        let weekday = next_run("cron", &json!({ "cron": "0 9 * * 1-5" }), now).unwrap().unwrap();
        assert_eq!(Local.timestamp_millis_opt(weekday).single().unwrap().format("%Y-%m-%d %H:%M").to_string(), "2026-12-07 09:00");
        let saturday = Local.with_ymd_and_hms(2026, 12, 12, 10, 0, 0).single().unwrap().timestamp_millis();
        let monday = next_run("cron", &json!({ "cron": "0 9 * * 1-5" }), saturday).unwrap().unwrap();
        assert_eq!(Local.timestamp_millis_opt(monday).single().unwrap().format("%Y-%m-%d %H:%M").to_string(), "2026-12-14 09:00");
        let shown: Vec<String> = cron_runs("0 9 * * 1-5", saturday, 3).unwrap().into_iter().map(|ms| Local.timestamp_millis_opt(ms).single().unwrap().format("%a %H:%M").to_string()).collect();
        assert_eq!(shown, ["Mon 09:00", "Tue 09:00", "Wed 09:00"], "the preview lists the coming runs in order");
        assert!(cron_runs("0 9 * *", saturday, 3).is_err() && cron_runs("61 9 * * *", saturday, 3).is_err());
        assert_eq!(next_run("at", &json!({ "at": "2026-12-07 08:00" }), now).unwrap(), None);
        assert!(next_run("at", &json!({ "at": "2026-12-07 21:15" }), now).unwrap().is_some());
        assert!(next_run("cron", &json!({ "cron": "her sabah" }), now).is_err());
        assert!(next_run("at", &json!({ "at": "yarın" }), now).is_err());
        assert_eq!(next_run("webhook", &json!({}), now).unwrap(), None);
        assert!(parse_moment("2026-12-07T21:15").is_some() && parse_moment("2026-12-07 21:15:30").is_some() && parse_moment("07.12.2026").is_none());
    }

    #[test]
    fn missed_cron_runs_are_counted_back_a_week_at_most() {
        let now = Local.with_ymd_and_hms(2026, 12, 20, 12, 0, 0).single().unwrap().timestamp_millis();
        let trigger = |kind: &str, spec: Value, next: Option<i64>| Trigger { id: "t".into(), name: "x".into(), kind: kind.into(), spec, prompt: "p".into(), enabled: true, token: String::new(), session_id: None, speaker: None, next_run_at: next, last_run_at: None, last_status: None, last_error: None, runs: 0, created_at: 0, updated_at: 0, specters: None, price_micro: None };
        let three_days = now - 3 * 86_400_000;
        let daily = missed_slots(&trigger("cron", json!({ "cron": "0 9 * * *" }), Some(three_days)), now);
        assert_eq!(daily.len(), 3, "three missed mornings, the latest left for the normal run: {daily:?}");
        let hourly = missed_slots(&trigger("cron", json!({ "cron": "0 * * * *" }), Some(now - 30 * 86_400_000)), now);
        assert_eq!(hourly.len(), MISSED_MAX, "only the most recent missed runs are kept");
        assert!(hourly.iter().all(|t| *t >= now - MISSED_DAYS * 86_400_000));
        assert!(missed_slots(&trigger("at", json!({ "at": "2026-12-01 09:00" }), Some(three_days)), now).is_empty());
        assert!(missed_slots(&trigger("cron", json!({ "cron": "0 9 * * *" }), None), now).is_empty());
        let shown = summary(&trigger("cron", json!({ "cron": "0 9 * * *" }), Some(now)));
        assert_eq!(shown["next_run"], "2026-12-20 12:00");
    }

    mod integration {
        use super::*;

        fn new<'a>(name: &'a str, kind: &'a str, spec: Value, speaker: Option<&'a str>) -> NewTrigger<'a> {
            NewTrigger { name, kind, spec, prompt: "Bir şey yap", speaker }
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn a_fired_trigger_runs_a_turn_in_its_own_conversation_and_records_the_run() {
            let t = crate::testing::TestApp::new("triggers-fire");
            let _model = crate::testing::MockModel::start(&t.profile, vec![crate::testing::MockModel::text(&["Günaydın!"])], "Sabah").await;
            let data = t.data();
            let trigger = create(&data.conn().unwrap(), &new("Sabah", "cron", json!({ "cron": "0 9 * * *" }), None), crate::commands::now_ms()).unwrap();
            fire(t.handle(), &t.state(), &data, &trigger.id, Some("saat dokuz".into()), "manual", None).await;
            let fired = get(&data.conn().unwrap(), &trigger.id).unwrap().unwrap();
            let session = fired.session_id.clone().expect("the trigger has its own conversation");
            assert_eq!(fired.runs, 1);
            let ran = || runs(&data.conn().unwrap(), &trigger.id, 5).unwrap().first().is_some_and(|r| r.status == "done");
            crate::testing::wait_until(&t.app, CHANGED_EVENT, ran).await;
            let messages = crate::chat::store::messages(&data.conn().unwrap(), &session).unwrap();
            assert_eq!(messages[0].content["origin"]["kind"], "trigger");
            assert!(messages[0].content["origin"]["event"].as_str().is_some_and(|e| e.contains("saat dokuz")));
            assert_eq!(messages.last().unwrap().content["blocks"][0]["text"], "Günaydın!");
            assert_eq!(get(&data.conn().unwrap(), &trigger.id).unwrap().unwrap().last_status.as_deref(), Some("done"));
            fire(t.handle(), &t.state(), &data, "yok", None, "manual", None).await;
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn a_webhook_fires_its_trigger_with_the_posted_body_and_unknown_tokens_do_nothing() {
            let t = crate::testing::TestApp::new("triggers-webhook");
            let _model = crate::testing::MockModel::start(&t.profile, vec![], "Geldi.").await;
            let data = t.data();
            let hook = create(&data.conn().unwrap(), &new("Kanca", "webhook", json!({}), None), crate::commands::now_ms()).unwrap();
            assert!(!fire_webhook(t.handle(), &t.profile, "yok", "x".into()).await.unwrap());
            assert!(!fire_webhook(t.handle(), "baska", &hook.token, "x".into()).await.unwrap());
            assert!(fire_webhook(t.handle(), &t.profile, &hook.token, "{\"siparis\": 42}".into()).await.unwrap());
            let done = || runs(&data.conn().unwrap(), &hook.id, 5).unwrap().first().is_some_and(|r| r.status == "done");
            crate::testing::wait_until(&t.app, CHANGED_EVENT, done).await;
            let session = get(&data.conn().unwrap(), &hook.id).unwrap().unwrap().session_id.unwrap();
            let first = &crate::chat::store::messages(&data.conn().unwrap(), &session).unwrap()[0];
            assert!(first.content["origin"]["event"].as_str().is_some_and(|e| e.contains("siparis")), "the body reaches the turn");
            set_enabled(&data.conn().unwrap(), &hook.id, false, crate::commands::now_ms()).unwrap();
            assert!(!fire_webhook(t.handle(), &t.profile, &hook.token, "x".into()).await.unwrap(), "a paused webhook doesn't fire");
            fire_when_free(t.handle(), &data, &hook.id, "serbest".into(), "manual").await;
            let twice = || runs(&data.conn().unwrap(), &hook.id, 5).unwrap().iter().filter(|r| r.status == "done").count() >= 2;
            crate::testing::wait_until(&t.app, CHANGED_EVENT, twice).await;
        }

        fn due_now(data: &UserData, id: &str, at: i64) {
            data.conn().unwrap().execute("UPDATE agent_triggers SET next_run_at = ?2 WHERE id = ?1", params![id, at]).unwrap();
        }

        fn passed(data: &UserData, id: &str) {
            let minute_ago = (Local::now() - chrono::Duration::minutes(1)).format("%Y-%m-%d %H:%M").to_string();
            data.conn().unwrap().execute("UPDATE agent_triggers SET spec = ?2, next_run_at = ?3 WHERE id = ?1", params![id, json!({ "at": minute_ago }).to_string(), crate::commands::now_ms() - 1_000]).unwrap();
        }

        fn later() -> String {
            (Local::now() + chrono::Duration::days(3)).format("%Y-%m-%d %H:%M").to_string()
        }

        fn daily_slots(now: i64) -> (String, i64, usize) {
            use chrono::Timelike;
            for hours_ago in 2..24 {
                let when = Local.timestamp_millis_opt(now - hours_ago * 3_600_000).single().unwrap();
                let at = |days: i64| (when.date_naive() - chrono::Duration::days(days)).and_hms_opt(when.hour(), when.minute(), 0).and_then(|t| Local.from_local_datetime(&t).single()).map(|t| t.timestamp_millis());
                let Some(slots) = (0..=3).rev().map(at).collect::<Option<Vec<i64>>>() else { continue };
                return (format!("{} {} * * *", when.minute(), when.hour()), slots[0], slots.iter().filter(|t| **t <= now).count());
            }
            unreachable!("some hour of the last day exists on each of the last four days")
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn the_runner_lives_through_a_tick_that_panics_and_still_fires_what_is_due() {
            let t = crate::testing::TestApp::new("triggers-panic");
            let _model = crate::testing::MockModel::start(&t.profile, Vec::new(), "Tamam.").await;
            let data = t.data();
            let once = create(&data.conn().unwrap(), &new("Bir kez", "at", json!({ "at": later() }), None), crate::commands::now_ms()).unwrap();
            passed(&data, &once.id);
            crate::kept::arm("triggers_tick", &t.profile, 2);
            let before = crate::kept::panics();
            t.state().triggers.start(t.handle().clone());
            let fired = {
                let data = Arc::clone(&data);
                move || runs(&data.conn().unwrap(), &once.id, 10).unwrap().iter().any(|r| r.status == "done")
            };
            for _ in 0..2 {
                t.state().triggers.wake();
                crate::testing::wait_until(&t.app, CHANGED_EVENT, || crate::kept::armed("triggers_tick", &t.profile) == 0 || fired()).await;
            }
            crate::testing::wait_until(&t.app, CHANGED_EVENT, fired).await;
            assert_eq!(crate::kept::armed("triggers_tick", &t.profile), 0, "both armed ticks panicked");
            assert!(crate::kept::panics() >= before + 2, "each panic is counted");
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn a_due_trigger_whose_next_time_cannot_be_saved_is_not_fired_again_and_again() {
            let t = crate::testing::TestApp::new("triggers-stuck");
            let _model = crate::testing::MockModel::start(&t.profile, Vec::new(), "Tamam.").await;
            let data = t.data();
            let now = crate::commands::now_ms();
            let daily = create(&data.conn().unwrap(), &new("Her gün", "cron", json!({ "cron": "0 9 * * *" }), None), now).unwrap();
            due_now(&data, &daily.id, now - 1_000);
            data.conn().unwrap().execute_batch("CREATE TRIGGER stuck BEFORE UPDATE OF next_run_at ON agent_triggers BEGIN SELECT RAISE(ABORT, 'disk full'); END;").unwrap();
            let before = crate::noted::failures();
            for _ in 0..3 {
                tick(t.handle(), &t.state(), &data).await;
            }
            assert!(runs(&data.conn().unwrap(), &daily.id, 10).unwrap().is_empty(), "a trigger whose schedule did not move on is not fired");
            assert!(crate::noted::failures() >= before + 3, "each failed save is logged and counted");
            data.conn().unwrap().execute_batch("DROP TRIGGER stuck").unwrap();
            tick(t.handle(), &t.state(), &data).await;
            let fired = get(&data.conn().unwrap(), &daily.id).unwrap().unwrap();
            assert!(fired.next_run_at.is_some_and(|at| at > now), "once the save works the schedule moves on and it fires once");
            assert_eq!(runs(&data.conn().unwrap(), &daily.id, 10).unwrap().len(), 1);
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn the_runner_fires_due_and_missed_schedules_and_wakes_when_a_trigger_changes() {
            let t = crate::testing::TestApp::new("triggers-runner");
            let _model = crate::testing::MockModel::start(&t.profile, Vec::new(), "Tamam.").await;
            let data = t.data();
            let now = crate::commands::now_ms();
            let once = create(&data.conn().unwrap(), &new("Bir kez", "at", json!({ "at": later() }), None), now).unwrap();
            let (cron, due, mornings) = daily_slots(now);
            let daily = create(&data.conn().unwrap(), &new("Her sabah", "cron", json!({ "cron": cron }), None), now).unwrap();
            passed(&data, &once.id);
            due_now(&data, &daily.id, due);
            let done = |id: String, n: usize| {
                let data = Arc::clone(&data);
                move || runs(&data.conn().unwrap(), &id, 100).unwrap().iter().filter(|r| r.status == "done").count() >= n
            };
            t.state().triggers.start(t.handle().clone());
            t.state().triggers.start(t.handle().clone());
            crate::testing::wait_until(&t.app, CHANGED_EVENT, done(once.id.clone(), 1)).await;
            crate::testing::wait_until(&t.app, CHANGED_EVENT, done(daily.id.clone(), 1)).await;
            let fired = get(&data.conn().unwrap(), &once.id).unwrap().unwrap();
            assert!(!fired.enabled && fired.next_run_at.is_none(), "a one-time trigger is done after it fired");
            assert_eq!(runs(&data.conn().unwrap(), &once.id, 10).unwrap()[0].reason, "schedule");
            let history = runs(&data.conn().unwrap(), &daily.id, 100).unwrap();
            let skipped = history.iter().filter(|r| r.status == "skipped" && r.reason == "missed").count();
            assert_eq!((mornings, skipped), (4, 3), "the mornings missed while the app was closed are recorded, the latest one runs: {history:?}");
            let ran = history.iter().find(|r| r.status == "done").unwrap();
            assert_eq!(ran.reason, "missed");
            assert_eq!(ran.event.as_deref(), Some(crate::t!("ai.triggers.missed_event").as_str()));
            let again = get(&data.conn().unwrap(), &daily.id).unwrap().unwrap();
            assert!(again.enabled && again.next_run_at.is_some_and(|at| at > now), "a schedule keeps going");
            let woken = create(&data.conn().unwrap(), &new("Uyandır", "at", json!({ "at": later() }), None), now).unwrap();
            passed(&data, &woken.id);
            t.state().triggers.wake();
            crate::testing::wait_until(&t.app, CHANGED_EVENT, done(woken.id.clone(), 1)).await;
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn a_folder_trigger_fires_once_for_a_burst_of_changes_and_stops_watching_when_removed() {
            let t = crate::testing::TestApp::new("triggers-folder");
            let _model = crate::testing::MockModel::start(&t.profile, Vec::new(), "Gördüm.").await;
            let data = t.data();
            let folder = crate::testing::TempDir::new("triggers-folder-watched");
            let trigger = create(&data.conn().unwrap(), &new("Gelen kutusu", "folder", json!({ "folder": folder.to_string_lossy() }), None), crate::commands::now_ms()).unwrap();
            tick(t.handle(), &t.state(), &data).await;
            assert!(crate::state::lock(&t.state().triggers.watchers).get(&t.profile).is_some_and(|w| w.contains_key(&trigger.id)));
            std::fs::write(folder.join(".gizli"), "x").unwrap();
            std::fs::write(folder.join("fatura.pdf"), "pdf").unwrap();
            std::fs::write(folder.join("not.txt"), "not").unwrap();
            let fired = || runs(&data.conn().unwrap(), &trigger.id, 10).unwrap().iter().any(|r| r.status == "done");
            crate::testing::wait_until(&t.app, CHANGED_EVENT, fired).await;
            let history = runs(&data.conn().unwrap(), &trigger.id, 10).unwrap();
            let event = history.iter().find(|r| r.status == "done").and_then(|r| r.event.clone()).unwrap();
            assert!(event.contains("fatura.pdf") && !event.contains(".gizli"), "hidden files are not reported: {event}");
            assert_eq!(history.iter().find(|r| r.status == "done").unwrap().reason, "folder");
            delete(&data.conn().unwrap(), &trigger.id).unwrap();
            tick(t.handle(), &t.state(), &data).await;
            assert!(crate::state::lock(&t.state().triggers.watchers).get(&t.profile).is_some_and(|w| w.is_empty()), "a removed trigger's folder is no longer watched");
            t.state().triggers.reset(&t.profile);
            assert!(crate::state::lock(&t.state().triggers.watchers).get(&t.profile).is_none());
        }

        #[cfg(unix)]
        #[tokio::test(flavor = "multi_thread")]
        async fn a_command_watch_fires_with_its_lines_and_once_more_when_the_command_ends() {
            let t = crate::testing::TestApp::new("triggers-watch");
            let _model = crate::testing::MockModel::start(&t.profile, Vec::new(), "İzledim.").await;
            let data = t.data();
            let ws = crate::testing::TempDir::new("triggers-watch-ws");
            crate::tools::computer::save(&data, &crate::tools::computer::Settings { workspace: ws.to_string_lossy().into_owned(), ..Default::default() }).unwrap();
            let trigger = create(&data.conn().unwrap(), &new("Bekçi", "watch", json!({ "command": "echo bir; echo iki; echo bozuldu >&2; exit 4" }), None), crate::commands::now_ms()).unwrap();
            tick(t.handle(), &t.state(), &data).await;
            let ended = || {
                let conn = data.conn().unwrap();
                let all = runs(&conn, &trigger.id, 10).unwrap();
                all.iter().any(|r| r.status == "done" && r.event.as_deref().is_some_and(|e| e.contains("bozuldu"))) && all.iter().all(|r| r.status != "running")
            };
            crate::testing::wait_until(&t.app, CHANGED_EVENT, ended).await;
            let all = runs(&data.conn().unwrap(), &trigger.id, 10).unwrap();
            let events: String = all.iter().filter_map(|r| r.event.clone()).collect::<Vec<_>>().join("\n");
            assert!(events.contains("bir") && events.contains("iki") && events.contains('4'), "every line and the exit code reach the clone: {events}");
            assert!(all.iter().all(|r| r.reason == "watch"));
            let after = get(&data.conn().unwrap(), &trigger.id).unwrap().unwrap();
            assert!(!after.enabled && after.last_status.as_deref() == Some("ended"), "an ended watch stays ended after its last turn: {:?}", after.last_status);
        }

        #[test]
        fn triggers_keep_their_runs_their_tokens_and_their_owners() {
            let data = crate::testing::temp_data("triggers-db");
            let conn = data.conn().unwrap();
            let now = Local::now().timestamp_millis();
            let cron = create(&conn, &new("Sabah", "cron", json!({ "cron": "0 9 * * *" }), None), now).unwrap();
            let hook = create(&conn, &new("Kanca", "webhook", json!({}), Some("Ayşe")), now).unwrap();
            let watch = create(&conn, &new("İzle", "watch", json!({ "command": "tail -f log" }), None), now).unwrap();
            let folder = create(&conn, &new("Klasör", "folder", json!({ "folder": "/tmp" }), None), now).unwrap();
            assert!(create(&conn, &NewTrigger { prompt: " ", ..new("Boş", "cron", json!({ "cron": "0 9 * * *" }), None) }, now).is_err());
            assert_eq!(by_token(&conn, &hook.token).unwrap().map(|t| t.id), Some(hook.id.clone()));
            assert!(by_token(&conn, &cron.token).unwrap().is_none(), "only a webhook answers to its token");
            assert_eq!(get(&conn, &cron.id.to_uppercase()).unwrap().map(|t| t.id), Some(cron.id.clone()), "ids are matched without case");
            let (active, next) = count(&conn).unwrap();
            assert_eq!(active, 4);
            assert_eq!(next, cron.next_run_at);
            assert_eq!(due(&conn, cron.next_run_at.unwrap()).unwrap().len(), 1);
            assert_eq!(watches(&conn).unwrap().len(), 1);
            assert_eq!(folders(&conn).unwrap().len(), 1);
            let owner = Viewer::default();
            let ayse = Viewer { speaker: Some("Ayşe".into()), specters: Some(vec!["s".into()]), ..Viewer::default() };
            assert_eq!(list(&conn, Some(&ayse)).unwrap().iter().map(|t| t.id.clone()).collect::<Vec<_>>(), vec![hook.id.clone()], "a caller sees only their own triggers");
            assert!(!list(&conn, Some(&owner)).unwrap().iter().any(|t| t.id == hook.id));
            let shown = digest(&conn, &owner).unwrap();
            assert!(shown.contains("cron 0 9 * * *") && shown.contains("watch tail -f log") && shown.contains("folder /tmp"));
            for i in 0..3 {
                record_run(&conn, NewRun { trigger: &cron.id, event: Some("olay"), reason: "schedule", status: "running", error: None, session: None, due_at: Some(i) }, now + i).unwrap();
            }
            finish_run(&conn, &cron.id, "done", None, now + 10).unwrap();
            let (page, more) = runs_page(&conn, &cron.id, 0, 2).unwrap();
            assert_eq!((page.len(), more), (2, Some(2)));
            let all = runs(&conn, &cron.id, 10).unwrap();
            assert_eq!(all.iter().filter(|r| r.status == "done").count(), 1, "the oldest running run is the one finished");
            mark(&conn, &cron.id, "error", Some("olmadı")).unwrap();
            assert_eq!(get(&conn, &cron.id).unwrap().unwrap().last_error.as_deref(), Some("olmadı"));
            end_watch(&conn, &watch.id).unwrap();
            let ended = get(&conn, &watch.id).unwrap().unwrap();
            assert!(!ended.enabled && ended.last_status.as_deref() == Some("ended"));
            let paused = set_enabled(&conn, &folder.id, false, now).unwrap();
            assert!(!paused.enabled && paused.next_run_at.is_none());
            assert!(set_enabled(&conn, "yok", true, now).is_err());
            let session = session_for(&conn, &hook, now).unwrap();
            assert_eq!(crate::agent::session_speaker(&conn, &session).unwrap().map(|s| s.0).as_deref(), Some("Ayşe"), "a trigger's conversation keeps its owner");
            assert_eq!(session_for(&conn, &get(&conn, &hook.id).unwrap().unwrap(), now).unwrap(), session, "the same conversation is used again");
            conn.execute("UPDATE agent_triggers SET specters = ?2 WHERE id = ?1", params![hook.id, "[\"uzman\"]"]).unwrap();
            assert!(workspace_open(&conn, &cron) && !workspace_open(&conn, &get(&conn, &hook.id).unwrap().unwrap()));
            assert_eq!(forget_specter(&conn, "uzman").unwrap(), 1);
            conn.execute("UPDATE agent_triggers SET spec = 'bozuk' WHERE id = ?1", params![cron.id]).unwrap();
            assert_eq!(get(&conn, &cron.id).unwrap().unwrap().last_status.as_deref(), Some("error"), "an unreadable trigger shows as failed instead of vanishing");
            assert!(delete(&conn, &cron.id).unwrap() && !delete(&conn, &cron.id).unwrap());
        }
    }
}

