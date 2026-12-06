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
use tauri::{AppHandle, Emitter, Manager};

use super::{clean_speaker, speaker_key, Viewer};
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::user_data::UserData;

pub const CHANGED_EVENT: &str = "triggers://changed";
pub const CREATE: &str = "trigger_create";
pub const LIST: &str = "trigger_list";
pub const DELETE: &str = "trigger_delete";
pub const UPDATE: &str = "trigger_update";
const MISSED_DAYS: i64 = 7;
const MISSED_MAX: usize = 50;
pub const KINDS: [&str; 4] = ["at", "cron", "webhook", "folder"];
const TICK: Duration = Duration::from_secs(15);
const SETTLE: Duration = Duration::from_secs(3);
const EVENT_CHARS: usize = 20_000;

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
}

const COLUMNS: &str = "id, name, kind, spec, prompt, enabled, token, session_id, speaker, next_run_at, last_run_at, last_status, last_error, runs, created_at, updated_at";

fn map(r: &rusqlite::Row<'_>) -> rusqlite::Result<Trigger> {
    let spec: String = r.get(3)?;
    Ok(Trigger {
        id: r.get(0)?,
        name: r.get(1)?,
        kind: r.get(2)?,
        spec: serde_json::from_str(&spec).unwrap_or(Value::Null),
        prompt: r.get(4)?,
        enabled: r.get::<_, i64>(5)? != 0,
        token: r.get(6)?,
        session_id: r.get(7)?,
        speaker: r.get(8)?,
        next_run_at: r.get(9)?,
        last_run_at: r.get(10)?,
        last_status: r.get(11)?,
        last_error: r.get(12)?,
        runs: r.get(13)?,
        created_at: r.get(14)?,
        updated_at: r.get(15)?,
    })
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
            let moment = spec.get("at").and_then(Value::as_str).and_then(parse_moment).ok_or("at must be a local time: YYYY-MM-DD HH:MM.")?;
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

pub fn spec_of(kind: &str, args: &Value, settings: Option<&crate::tools::computer::Settings>) -> Result<Value, String> {
    Ok(match kind {
        "at" => json!({ "at": args.get("at").and_then(Value::as_str).map(str::trim).ok_or("at is required: YYYY-MM-DD HH:MM in local time.")? }),
        "cron" => json!({ "cron": args.get("cron").and_then(Value::as_str).map(str::trim).ok_or("cron is required, for example \"0 9 * * 1-5\".")? }),
        "webhook" => json!({}),
        "folder" => {
            let raw = args.get("folder").and_then(Value::as_str).filter(|p| !p.trim().is_empty()).ok_or("folder is required: the folder to watch.")?;
            let base = settings.map(|s| s.workspace()).or_else(dirs::home_dir).unwrap_or_default();
            let path = crate::tools::computer::expand(raw, &base);
            if !path.is_dir() {
                return Err(format!("{} is not a folder.", path.display()));
            }
            json!({ "folder": path })
        }
        _ => return Err(format!("kind must be one of {}.", KINDS.join(", "))),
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
        Some(v) => all.into_iter().filter(|t| t.speaker.as_deref().is_none_or(|owner| v.key().as_deref() == Some(speaker_key(owner).as_str()))).collect(),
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
    let name: String = new.name.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(120).collect();
    if name.is_empty() {
        return Err(AppError::Validation("name is required: a short name for the trigger.".into()));
    }
    if new.prompt.trim().is_empty() {
        return Err(AppError::Validation("prompt is required: what to do when it fires.".into()));
    }
    if !KINDS.contains(&new.kind) {
        return Err(AppError::Validation(format!("kind must be one of {}.", KINDS.join(", "))));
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
    let name: String = change.name.map(|n| n.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(120).collect()).unwrap_or_else(|| current.name.clone());
    if name.is_empty() {
        return Err(AppError::Validation("name can't be empty.".into()));
    }
    let prompt = change.prompt.map(str::trim).unwrap_or(&current.prompt).to_string();
    if prompt.is_empty() {
        return Err(AppError::Validation("prompt can't be empty.".into()));
    }
    let (kind, spec) = change.spec.clone().unwrap_or_else(|| (current.kind.clone(), current.spec.clone()));
    if !KINDS.contains(&kind.as_str()) {
        return Err(AppError::Validation(format!("kind must be one of {}.", KINDS.join(", "))));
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
    pub reason: String,
    pub status: String,
    pub error: Option<String>,
    pub session_id: Option<String>,
    pub due_at: Option<i64>,
    pub started_at: i64,
    pub finished_at: Option<i64>,
}

pub fn runs(conn: &Connection, trigger: &str, limit: usize) -> AppResult<Vec<Run>> {
    let mut stmt = conn.prepare("SELECT id, reason, status, error, session_id, due_at, started_at, finished_at FROM agent_trigger_runs WHERE trigger_id = ?1 ORDER BY started_at DESC, rowid DESC LIMIT ?2")?;
    let rows = stmt.query_map(params![trigger, limit as i64], |r| {
        Ok(Run { id: r.get(0)?, reason: r.get(1)?, status: r.get(2)?, error: r.get(3)?, session_id: r.get(4)?, due_at: r.get(5)?, started_at: r.get(6)?, finished_at: r.get(7)? })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

struct NewRun<'a> {
    trigger: &'a str,
    reason: &'a str,
    status: &'a str,
    error: Option<&'a str>,
    session: Option<&'a str>,
    due_at: Option<i64>,
}

fn record_run(conn: &Connection, run: NewRun<'_>, now: i64) -> AppResult<String> {
    let NewRun { trigger, reason, status, error, session, due_at } = run;
    let id = crate::chat::store::new_id();
    let finished = (status != "running").then_some(now);
    conn.execute(
        "INSERT INTO agent_trigger_runs (id, trigger_id, reason, status, error, session_id, due_at, started_at, finished_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![id, trigger, reason, status, error, session, due_at, now, finished],
    )?;
    conn.execute("DELETE FROM agent_trigger_runs WHERE trigger_id = ?1 AND id NOT IN (SELECT id FROM agent_trigger_runs WHERE trigger_id = ?1 ORDER BY started_at DESC LIMIT 200)", params![trigger])?;
    Ok(id)
}

fn finish_run(conn: &Connection, trigger: &str, status: &str, error: Option<&str>, now: i64) -> AppResult<()> {
    conn.execute(
        "UPDATE agent_trigger_runs SET status = ?2, error = ?3, finished_at = ?4 WHERE id = (SELECT id FROM agent_trigger_runs WHERE trigger_id = ?1 AND status = 'running' ORDER BY started_at DESC LIMIT 1)",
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
            "Sets something up to run by itself later, when the person asks for it: once at a time (kind at), on a schedule (kind cron), when another program calls a web address (kind webhook), or when files appear or change in a folder (kind folder). When it fires you get the prompt in a conversation of its own, with the event details, and can use all your tools; the person is notified when you finish. It runs while BlackShard is open and the person is signed in; a run missed while it was closed happens once when it opens again. If you already set up a trigger for the same thing, change it with trigger_update instead of making another one.",
            schema(json!({ "type": "object", "properties": {
                "name": { "type": "string", "description": "A short name, such as Morning summary." },
                "kind": { "type": "string", "enum": KINDS },
                "prompt": { "type": "string", "description": "What to do each time, written to yourself in full; you won't see this conversation then." },
                "at": { "type": "string", "description": "For at: local time, YYYY-MM-DD HH:MM." },
                "cron": { "type": "string", "description": "For cron: five fields in local time, minute hour day month weekday, such as \"0 9 * * 1-5\" for 9:00 on weekdays." },
                "folder": { "type": "string", "description": "For folder: the folder to watch; relative paths start in your workspace folder." }
            }, "required": ["name", "kind", "prompt"] })),
        )
        .with_title(crate::t!("core.triggers.tools.create"))
        .with_annotations(annotations(false, false)),
        Tool::new(
            UPDATE,
            "Changes one of your triggers when the person asks: its name, what to do (prompt), or when it runs (kind with at, cron or folder). Fields you leave out stay as they are. To stop it for a while, the person can pause it on the Tasks page; to stop it for good, use trigger_delete.",
            schema(json!({ "type": "object", "properties": {
                "id": { "type": "string", "description": "id of the trigger, from trigger_list." },
                "name": { "type": "string" },
                "prompt": { "type": "string", "description": "The new instructions, written to yourself in full." },
                "kind": { "type": "string", "enum": KINDS, "description": "Only when changing when it runs; give at, cron or folder with it." },
                "at": { "type": "string", "description": "For at: local time, YYYY-MM-DD HH:MM." },
                "cron": { "type": "string", "description": "For cron: minute hour day month weekday in local time." },
                "folder": { "type": "string", "description": "For folder: the folder to watch." }
            }, "required": ["id"] })),
        )
        .with_title(crate::t!("core.triggers.tools.update"))
        .with_annotations(annotations(false, false)),
        Tool::new(LIST, "Lists the triggers you set up, with when each runs next and how its last run went.", schema(json!({ "type": "object", "properties": {} })))
            .with_title(crate::t!("core.triggers.tools.list"))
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

fn webhook_url(app: Option<&AppHandle>, token: &str) -> Option<String> {
    let state = app?.try_state::<AppState>()?;
    state.serve.webhook_base(&state).map(|base| format!("{base}/hooks/{token}"))
}

pub async fn call(ctx: &super::tools::Ctx<'_>, name: &str, args: &Value) -> CallToolResult {
    let now = crate::commands::now_ms();
    let settings = crate::tools::computer::load(ctx.data).ok();
    let conn = match ctx.data.conn() {
        Ok(c) => c,
        Err(e) => return fail(e.to_string()),
    };
    let viewer = match ctx.caller.viewer(&conn) {
        Ok(v) => v,
        Err(e) => return fail(e.to_string()),
    };
    let owned = |t: &Trigger| t.speaker.as_deref().is_none_or(|owner| viewer.key().as_deref() == Some(speaker_key(owner).as_str()));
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
                create(&conn, &new, now).map_err(|e| e.to_string()).map(|t| {
                    let mut out = json!({ "trigger": summary(&t) });
                    if t.kind == "webhook" {
                        out["url"] = json!(webhook_url(ctx.app, &t.token));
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
                    let kind = args.get("kind").and_then(Value::as_str).map(|k| k.trim().to_ascii_lowercase()).or_else(|| ["at", "cron", "folder"].iter().find(|k| args.get(**k).is_some()).map(|k| k.to_string()));
                    let spec = match kind {
                        Some(kind) => spec_of(&kind, args, settings.as_ref()).map(|spec| Some((kind, spec))),
                        None => Ok(None),
                    };
                    spec.and_then(|spec| {
                        let change = Change { name: args.get("name").and_then(Value::as_str), prompt: args.get("prompt").and_then(Value::as_str), spec };
                        update(&conn, &t.id, &change, now).map_err(|e| e.to_string()).map(|t| json!({ "trigger": summary(&t) }))
                    })
                }
                Ok(_) => Err(format!("No trigger with id {} exists for you. Find yours with trigger_list.", id.trim())),
                Err(e) => Err(e.to_string()),
            }
        }
        LIST => list(&conn, Some(&viewer)).map_err(|e| e.to_string()).map(|all| json!({ "triggers": all.iter().map(summary).collect::<Vec<_>>() })),
        DELETE => {
            let id = args.get("id").and_then(Value::as_str).unwrap_or("");
            match get(&conn, id) {
                Ok(Some(t)) if owned(&t) => delete(&conn, &t.id).map_err(|e| e.to_string()).map(|_| json!({ "deleted": t.name })),
                Ok(_) => Err(format!("No trigger with id {} exists for you. Find yours with trigger_list.", id.trim())),
                Err(e) => Err(e.to_string()),
            }
        }
        _ => Err(format!("Unknown tool: {name}")),
    };
    drop(conn);
    match result {
        Ok(value) => {
            if name != LIST {
                if let Some(app) = ctx.app {
                    let _ = app.emit(CHANGED_EVENT, ());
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

#[derive(Default)]
pub struct Runner {
    started: AtomicBool,
    wake: tokio::sync::Notify,
    watchers: Mutex<HashMap<String, (PathBuf, notify::RecommendedWatcher)>>,
    pending: Mutex<HashMap<String, Vec<String>>>,
}

impl Runner {
    pub fn wake(&self) {
        self.wake.notify_one();
    }

    pub fn reset(&self) {
        crate::state::lock(&self.watchers).clear();
        crate::state::lock(&self.pending).clear();
    }

    pub fn start(&self, app: AppHandle) {
        if self.started.swap(true, Ordering::SeqCst) {
            return;
        }
        tauri::async_runtime::spawn(async move {
            loop {
                if let Some(state) = app.try_state::<AppState>() {
                    if let Ok(data) = state.active_data() {
                        tick(&app, &state, &data).await;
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

    fn sync_watchers(&self, app: &AppHandle, data: &UserData) {
        let wanted: HashMap<String, PathBuf> = data
            .conn()
            .ok()
            .and_then(|c| folders(&c).ok())
            .unwrap_or_default()
            .into_iter()
            .filter_map(|t| t.spec.get("folder").and_then(Value::as_str).map(|p| (t.id, PathBuf::from(p))))
            .collect();
        let mut watchers = crate::state::lock(&self.watchers);
        watchers.retain(|id, (path, _)| wanted.get(id) == Some(path));
        for (id, path) in wanted {
            if watchers.contains_key(&id) {
                continue;
            }
            let app = app.clone();
            let trigger = id.clone();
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
                let first = {
                    let mut pending = crate::state::lock(&state.triggers.pending);
                    let list = pending.entry(trigger.clone()).or_default();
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
                    tauri::async_runtime::spawn(async move {
                        tokio::time::sleep(SETTLE).await;
                        let Some(state) = app.try_state::<AppState>() else { return };
                        let changed = crate::state::lock(&state.triggers.pending).remove(&trigger).unwrap_or_default();
                        let Ok(data) = state.active_data() else { return };
                        let event = crate::t!("ai.triggers.folder_event", paths = changed.join("\n"));
                        fire(&app, &state, &data, &trigger, Some(event), "folder", None).await;
                    });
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

async fn tick(app: &AppHandle, state: &AppState, data: &Arc<UserData>) {
    state.triggers.sync_watchers(app, data);
    let now = crate::commands::now_ms();
    super::proactive::tick(app, data, now);
    let ready = data.conn().ok().and_then(|c| due(&c, now).ok()).unwrap_or_default();
    for trigger in ready {
        let next = next_run(&trigger.kind, &trigger.spec, now).ok().flatten();
        if let Ok(conn) = data.conn() {
            let _ = conn.execute("UPDATE agent_triggers SET next_run_at = ?2, enabled = CASE WHEN ?2 IS NULL THEN 0 ELSE enabled END WHERE id = ?1", params![trigger.id, next]);
        }
        let missed = trigger.next_run_at.map(|at| now - at > TICK.as_millis() as i64 * 4).unwrap_or(false);
        if missed {
            if let Ok(conn) = data.conn() {
                let closed = crate::t!("core.triggers.closed");
                for slot in missed_slots(&trigger, now) {
                    let _ = record_run(&conn, NewRun { trigger: &trigger.id, reason: "missed", status: "skipped", error: Some(&closed), session: None, due_at: Some(slot) }, slot);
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

pub async fn fire(app: &AppHandle, state: &AppState, data: &Arc<UserData>, id: &str, event: Option<String>, reason: &str, due_at: Option<i64>) {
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
    if state.chat.is_running(&session) {
        if trigger.last_status.as_deref() == Some("running") {
            return;
        }
        let busy = crate::t!("core.triggers.busy");
        if let Ok(conn) = data.conn() {
            let _ = mark(&conn, &trigger.id, "skipped", Some(&busy));
            let _ = record_run(&conn, NewRun { trigger: &trigger.id, reason, status: "skipped", error: Some(&busy), session: Some(&session), due_at }, now);
        }
        notify(app, &trigger.name, &crate::t!("core.triggers.skipped_note", detail = busy));
        let _ = app.emit(CHANGED_EVENT, ());
        return;
    }
    let clipped = event.map(|e| e.chars().take(EVENT_CHARS).collect::<String>());
    let origin = json!({ "kind": "trigger", "id": trigger.id, "name": trigger.name, "trigger": trigger.kind, "event": clipped });
    if let Ok(conn) = data.conn() {
        let _ = conn.execute("UPDATE agent_triggers SET last_run_at = ?2, last_status = 'running', last_error = NULL, runs = runs + 1 WHERE id = ?1", params![trigger.id, now]);
        let _ = record_run(&conn, NewRun { trigger: &trigger.id, reason, status: "running", error: None, session: Some(&session), due_at }, now);
    }
    let _ = app.emit(CHANGED_EVENT, ());
    let sent = crate::commands::chat::send(app, state, session, trigger.prompt.clone(), Vec::new(), None, Some(origin)).await;
    if let Err(e) = sent {
        if let Ok(conn) = data.conn() {
            let _ = mark(&conn, &trigger.id, "error", Some(&e.to_string()));
            let _ = finish_run(&conn, &trigger.id, "error", Some(&e.to_string()), crate::commands::now_ms());
        }
        notify(app, &trigger.name, &crate::t!("core.triggers.failed", detail = e));
        let _ = app.emit(CHANGED_EVENT, ());
    }
}

pub async fn fire_webhook(app: &AppHandle, token: &str, body: String) -> AppResult<bool> {
    let Some(state) = app.try_state::<AppState>() else { return Ok(false) };
    let data = state.active_data()?;
    let Some(trigger) = by_token(&*data.conn()?, token)? else { return Ok(false) };
    if !trigger.enabled {
        return Ok(false);
    }
    let event = if body.trim().is_empty() { crate::t!("ai.triggers.webhook_empty") } else { crate::t!("ai.triggers.webhook_event", body = body) };
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let Some(state) = app.try_state::<AppState>() else { return };
        fire(&app, &state, &data, &trigger.id, Some(event), "webhook", None).await;
    });
    Ok(true)
}

fn notify(app: &AppHandle, title: &str, body: &str) {
    crate::alerts::send(app, crate::alerts::Kind::Triggers, title, body);
}

pub fn after_turn(app: &AppHandle, data: &UserData, session: &str, status: &str, reply: &str) {
    let Ok(conn) = data.conn() else { return };
    let Ok(Some(trigger)) = conn.query_row(&format!("SELECT {COLUMNS} FROM agent_triggers WHERE session_id = ?1 AND last_status = 'running'"), params![session], map).optional() else { return };
    let (outcome, error) = match status {
        "done" => ("done", None),
        "stopped" => ("error", Some(crate::t!("core.chat.stopped"))),
        _ => ("error", Some(crate::t!("core.triggers.run_failed"))),
    };
    let _ = mark(&conn, &trigger.id, outcome, error.as_deref());
    let _ = finish_run(&conn, &trigger.id, outcome, error.as_deref(), crate::commands::now_ms());
    drop(conn);
    let preview: String = reply.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(180).collect();
    if outcome == "error" || !preview.is_empty() {
        notify(app, &trigger.name, if outcome == "done" { &preview } else { error.as_deref().unwrap_or("") });
    }
    let _ = app.emit(CHANGED_EVENT, ());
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
        assert_eq!(next_run("at", &json!({ "at": "2026-12-07 08:00" }), now).unwrap(), None);
        assert!(next_run("at", &json!({ "at": "2026-12-07 21:15" }), now).unwrap().is_some());
        assert!(next_run("cron", &json!({ "cron": "her sabah" }), now).is_err());
    }
}

