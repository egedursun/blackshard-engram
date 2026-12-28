use std::sync::Arc;
use std::time::Duration;

use axum::extract::rejection::{JsonRejection, QueryRejection};
use axum::extract::{Path, Query, State};
use axum::http::HeaderMap;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use reqwest::Method;
use serde::Deserialize;
use serde_json::{json, Value};

use crate::app::{App, Session};
use crate::http::{failure, signed_in};
use crate::made::{valid_id, Reach};
use crate::protocol::{Role, ServerEvent};
use crate::rules::{
    APPROVAL_CHOICES, BACKGROUND_KINDS, BLACKSHARD_APPROVALS, BLACKSHARD_ARTIFACTS, BLACKSHARD_EVENTS, BLACKSHARD_HELPERS, BLACKSHARD_MADE,
    BLACKSHARD_PERMISSIONS, BLACKSHARD_REWIND, BLACKSHARD_SHELLS, BLACKSHARD_SPECTERS, BLACKSHARD_TASKS, TASKS_RESOURCE,
};
use crate::store;
use crate::text::Code;

const SUMMARY_KEYS: [&str; 8] = ["query", "command", "path", "url", "title", "name", "id", "action"];

fn reach_of(app: &App, headers: &HeaderMap) -> Result<(Session, Reach), Response> {
    let session = match signed_in(app, headers) {
        Ok((_, s)) => s,
        Err(refused) => return Err(refused),
    };
    let reach = app.reach(&session).ok_or_else(|| failure(Code::WorldClosedNoKey))?;
    Ok((session, reach))
}

pub fn refused_by(status: u16) -> Code {
    match status {
        400 | 422 => Code::BadRequest,
        401 | 403 => Code::KeyInvalidated,
        404 => Code::NotThisWorlds,
        429 => Code::KeyRateLimited,
        _ => Code::ControlRefused,
    }
}

pub fn refused(status: u16, body: &Value) -> Code {
    if crate::blackshard::signed_out(status, body) {
        Code::BlackshardLocked
    } else {
        refused_by(status)
    }
}

async fn call(app: &App, reach: &Reach, method: Method, path: &str, body: Option<Value>, wait: Duration) -> Result<Value, Code> {
    let url = format!("{}{path}", reach.base_url.trim_end_matches('/'));
    let mut request = app.http.request(method, url).bearer_auth(&reach.key).timeout(wait);
    if let Some(body) = body {
        request = request.json(&body);
    }
    let response = request.send().await.map_err(|_| Code::Unreachable)?;
    let status = response.status().as_u16();
    if !(200..300).contains(&status) {
        let body = crate::blackshard::json_of(response, app.rules.upstream_json_bytes).await;
        return Err(refused(status, &body.unwrap_or(Value::Null)));
    }
    crate::blackshard::json_answer(response, app.rules.upstream_json_bytes).await
}

async fn ask(app: &App, reach: &Reach, method: Method, path: &str, body: Option<Value>) -> Result<Value, Code> {
    call(app, reach, method, path, body, Duration::from_millis(app.rules.control_fetch_ms)).await
}

fn text(v: &Value, k: &str) -> Option<String> {
    v.get(k).and_then(Value::as_str).map(str::to_string)
}

fn whole(v: &Value, k: &str) -> Option<i64> {
    v.get(k).and_then(Value::as_i64)
}

pub fn helper_of(v: &Value) -> Value {
    json!({
        "run_id": text(v, "runId").unwrap_or_default(),
        "index": whole(v, "index").unwrap_or(0),
        "title": text(v, "title").unwrap_or_default(),
        "prompt": text(v, "prompt").unwrap_or_default(),
        "status": text(v, "status").unwrap_or_else(|| "running".into()),
        "steps": whole(v, "steps").unwrap_or(0),
        "tool": text(v, "tool"),
        "report": text(v, "report").filter(|r| !r.trim().is_empty()),
        "started_at": whole(v, "startedAt").unwrap_or(0),
        "finished_at": whole(v, "finishedAt"),
    })
}

pub fn job_of(v: &Value) -> Value {
    json!({
        "id": text(v, "id").unwrap_or_default(),
        "command": text(v, "command").unwrap_or_default(),
        "cwd": text(v, "cwd").unwrap_or_default(),
        "status": text(v, "status").unwrap_or_else(|| "running".into()),
        "exit_code": whole(v, "exitCode"),
        "started_at": whole(v, "startedAt").unwrap_or(0),
        "finished_at": whole(v, "finishedAt"),
        "bytes": whole(v, "bytes").unwrap_or(0),
    })
}

pub fn summary_of(input: &Value) -> Option<String> {
    SUMMARY_KEYS.iter().find_map(|k| {
        input
            .get(*k)
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .and_then(|s| s.lines().next())
            .map(str::to_string)
    })
}

pub fn block_of(v: &Value) -> Value {
    let kind = text(v, "type").unwrap_or_default();
    let kind = match kind.as_str() {
        "text" | "tool" | "steer" => kind,
        _ => "text".to_string(),
    };
    json!({
        "kind": kind,
        "text": text(v, "text"),
        "name": text(v, "name"),
        "status": text(v, "status"),
        "summary": v.get("input").and_then(summary_of),
        "from": text(v, "from"),
    })
}

fn list(v: &Value, key: &str, map: fn(&Value) -> Value) -> Vec<Value> {
    v.get(key).and_then(Value::as_array).map(|a| a.iter().map(map).collect()).unwrap_or_default()
}

impl App {
    pub fn person_did<T: serde::Serialize>(&self, world: i64, name: &str, input: &Value, done: Result<T, Code>) -> Result<T, Code> {
        let (status, result) = match &done {
            Ok(v) => ("done", serde_json::to_string(v).unwrap_or_default()),
            Err(code) => ("error", crate::text::say(*code, self.lang_of_world(world))),
        };
        let logged = crate::store::person_activity(&self.db(), world, name, &input.to_string(), &result, status);
        self.kept("person_row", logged);
        done
    }
}

fn answer(result: Result<Value, Code>) -> Response {
    match result {
        Ok(v) => Json(v).into_response(),
        Err(code) => failure(code),
    }
}

pub(crate) fn plain(part: &str) -> bool {
    !part.is_empty() && part.len() <= 80 && part.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

#[derive(Debug, Default, Deserialize)]
pub struct WaitQuery {
    #[serde(default)]
    pub after: Option<String>,
}

pub fn changes(page: &Value) -> (bool, bool) {
    let events = page.get("events").and_then(Value::as_array).cloned().unwrap_or_default();
    let changed = events.iter().any(|e| {
        e.get("kind")
            .and_then(Value::as_str)
            .is_some_and(|k| k.starts_with("shell.") || k.starts_with("helper."))
    });
    let tasks = events.iter().any(|e| {
        e.get("kind").and_then(Value::as_str) == Some("resource.changed") && e.pointer("/data/resource").and_then(Value::as_str) == Some(TASKS_RESOURCE)
    });
    (changed, tasks)
}

fn feed_path(after: Option<&str>, wait: u64, limit: usize) -> String {
    let mut path = format!("{BLACKSHARD_EVENTS}?kinds={BACKGROUND_KINDS}&limit={limit}&wait={wait}");
    if let Some(after) = after {
        path.push_str(&format!("&after={after}"));
    }
    path
}

async fn background_wait(State(app): State<Arc<App>>, headers: HeaderMap, query: Result<Query<WaitQuery>, QueryRejection>) -> Response {
    let (_, reach) = match reach_of(&app, &headers) {
        Ok(r) => r,
        Err(r) => return r,
    };
    let Ok(Query(asked)) = query else { return failure(Code::BadRequest) };
    let after = asked.after.filter(|a| !a.is_empty() && a.len() <= 24 && a.chars().all(|c| c.is_ascii_digit()));
    let page = app.rules.background_feed_page;
    let Some(after) = after else {
        let mut cursor: Option<String> = None;
        for _ in 0..crate::progress::DRAIN_PAGES {
            let got = match ask(&app, &reach, Method::GET, &feed_path(cursor.as_deref(), 0, page), None).await {
                Ok(v) => v,
                Err(code) => return failure(code),
            };
            let next = got.get("next_cursor").and_then(Value::as_str).map(str::to_string);
            let moved = next.is_some() && next != cursor;
            cursor = next.or(cursor);
            if !(got.get("more").and_then(Value::as_bool).unwrap_or(false) && moved) {
                break;
            }
        }
        return Json(json!({ "cursor": cursor.unwrap_or_else(|| "0".into()), "changed": false, "tasks": false })).into_response();
    };
    let wait = app.rules.background_wait_s;
    match call(
        &app,
        &reach,
        Method::GET,
        &feed_path(Some(&after), wait, page),
        None,
        Duration::from_secs(wait + 10),
    )
    .await
    {
        Ok(got) => {
            let (changed, tasks) = changes(&got);
            let cursor = got.get("next_cursor").and_then(Value::as_str).map(str::to_string).unwrap_or(after);
            Json(json!({ "cursor": cursor, "changed": changed, "tasks": tasks })).into_response()
        }
        Err(code) => failure(code),
    }
}

#[derive(Debug, Default, Deserialize)]
pub struct SinceQuery {
    #[serde(default)]
    pub since: Option<u64>,
}

async fn shell_output(State(app): State<Arc<App>>, headers: HeaderMap, Path(id): Path<String>, query: Result<Query<SinceQuery>, QueryRejection>) -> Response {
    let (_, reach) = match reach_of(&app, &headers) {
        Ok(r) => r,
        Err(r) => return r,
    };
    let Ok(Query(asked)) = query else { return failure(Code::BadRequest) };
    if !plain(&id) {
        return failure(Code::BadRequest);
    }
    let since = asked.since.unwrap_or(0);
    answer(ask(&app, &reach, Method::GET, &format!("{BLACKSHARD_SHELLS}{id}/output?since={since}"), None).await.map(|v| {
        json!({ "job": job_of(&v["job"]), "output": text(&v, "output").unwrap_or_default(), "offset": whole(&v, "offset").unwrap_or(since as i64), "more": v.get("more").and_then(Value::as_bool).unwrap_or(false) })
    }))
}

async fn shell_stop(State(app): State<Arc<App>>, headers: HeaderMap, Path(id): Path<String>) -> Response {
    let (session, reach) = match reach_of(&app, &headers) {
        Ok(r) => r,
        Err(r) => return r,
    };
    if !plain(&id) {
        return failure(Code::BadRequest);
    }
    let done = ask(&app, &reach, Method::POST, &format!("{BLACKSHARD_SHELLS}{id}/stop"), Some(json!({})))
        .await
        .map(|v| json!({ "stopped": v.get("stopped").and_then(Value::as_bool).unwrap_or(false) }));
    answer(app.person_did(session.world_id, "shell_stop", &json!({ "id": id }), done))
}

fn helper_path(run: &str, index: &str) -> Option<String> {
    (plain(run) && index.parse::<u32>().is_ok()).then(|| format!("{BLACKSHARD_HELPERS}{run}/{index}"))
}

async fn helper_transcript(State(app): State<Arc<App>>, headers: HeaderMap, Path((run, index)): Path<(String, String)>) -> Response {
    let (_, reach) = match reach_of(&app, &headers) {
        Ok(r) => r,
        Err(r) => return r,
    };
    let Some(path) = helper_path(&run, &index) else {
        return failure(Code::BadRequest);
    };
    answer(
        ask(&app, &reach, Method::GET, &path, None)
            .await
            .map(|v| json!({ "helper": helper_of(&v["helper"]), "blocks": list(&v, "blocks", block_of) })),
    )
}

#[derive(Debug, Deserialize)]
pub struct Note {
    pub text: String,
}

async fn helper_message(
    State(app): State<Arc<App>>,
    headers: HeaderMap,
    Path((run, index)): Path<(String, String)>,
    body: Result<Json<Note>, JsonRejection>,
) -> Response {
    let (session, reach) = match reach_of(&app, &headers) {
        Ok(r) => r,
        Err(r) => return r,
    };
    let Some(path) = helper_path(&run, &index) else {
        return failure(Code::BadRequest);
    };
    let Ok(Json(note)) = body else { return failure(Code::BadRequest) };
    let note = note.text.trim().to_string();
    if note.is_empty() || note.chars().count() > app.rules.helper_note_chars {
        return failure(Code::BadRequest);
    }
    let done = ask(&app, &reach, Method::POST, &format!("{path}/message"), Some(json!({ "text": note })))
        .await
        .map(|v| json!({ "state": text(&v, "state").unwrap_or_else(|| "running".into()) }));
    let input = json!({ "run_id": run, "index": index, "message": note });
    answer(app.person_did(session.world_id, crate::robots::AGENT_MESSAGE, &input, done))
}

async fn helper_stop(State(app): State<Arc<App>>, headers: HeaderMap, Path((run, index)): Path<(String, String)>) -> Response {
    let (session, reach) = match reach_of(&app, &headers) {
        Ok(r) => r,
        Err(r) => return r,
    };
    let Some(path) = helper_path(&run, &index) else {
        return failure(Code::BadRequest);
    };
    let done = ask(&app, &reach, Method::POST, &format!("{path}/stop"), Some(json!({})))
        .await
        .map(|v| json!({ "stopped": whole(&v, "stopped").unwrap_or(0) }));
    answer(app.person_did(session.world_id, "agent_stop", &json!({ "run_id": run, "index": index }), done))
}

#[derive(Debug, Deserialize)]
pub struct StatusChange {
    pub status: String,
}

pub const TASK_STATUSES: [&str; 4] = ["open", "in_progress", "done", "cancelled"];

async fn task_status(State(app): State<Arc<App>>, headers: HeaderMap, Path(id): Path<String>, body: Result<Json<StatusChange>, JsonRejection>) -> Response {
    let (session, reach) = match reach_of(&app, &headers) {
        Ok(r) => r,
        Err(r) => return r,
    };
    let Ok(Json(change)) = body else { return failure(Code::BadRequest) };
    if !valid_id(&id) || !TASK_STATUSES.contains(&change.status.as_str()) {
        return failure(Code::BadRequest);
    }
    let done = ask(
        &app,
        &reach,
        Method::POST,
        &format!("{BLACKSHARD_TASKS}{id}/status"),
        Some(json!({ "status": change.status })),
    )
    .await
    .map(|v| json!({ "task": crate::made::task_view(&v["task"], true) }));
    let title = done.as_ref().ok().and_then(|v| v["task"]["title"].as_str().map(str::to_string));
    answer(app.person_did(
        session.world_id,
        "task_update",
        &json!({ "id": id, "status": change.status, "title": title }),
        done,
    ))
}

#[derive(Debug, Deserialize)]
pub struct Decision {
    pub id: Option<String>,
    pub choice: String,
}

pub fn decide_refusal(status: u16, body: &Value) -> Code {
    match (status, body["error"]["code"].as_str()) {
        (404, Some(code)) if code == crate::rules::APPROVAL_GONE => Code::NotThisWorlds,
        (404 | 405, _) => Code::ApprovalsUnsupported,
        (status, _) => refused(status, body),
    }
}

async fn approval_decide(State(app): State<Arc<App>>, headers: HeaderMap, body: Result<Json<Decision>, JsonRejection>) -> Response {
    let (_, reach) = match reach_of(&app, &headers) {
        Ok(r) => r,
        Err(r) => return r,
    };
    let Ok(Json(asked)) = body else { return failure(Code::BadRequest) };
    if !APPROVAL_CHOICES.contains(&asked.choice.as_str()) || asked.id.as_deref().is_some_and(|id| !plain(id)) {
        return failure(Code::BadRequest);
    }
    let Some(id) = asked.id else { return failure(Code::ApprovalsUnsupported) };
    let url = format!("{}{BLACKSHARD_APPROVALS}{id}/decide", reach.base_url.trim_end_matches('/'));
    let sent = app
        .http
        .post(url)
        .bearer_auth(&reach.key)
        .timeout(Duration::from_millis(app.rules.control_fetch_ms))
        .json(&json!({ "choice": asked.choice }))
        .send()
        .await;
    let Ok(response) = sent else { return failure(Code::Unreachable) };
    let status = response.status().as_u16();
    let got = response.json::<Value>().await.unwrap_or(Value::Null);
    if !(200..300).contains(&status) {
        return failure(decide_refusal(status, &got));
    }
    Json(json!({ "decided": got.get("decided").and_then(Value::as_bool).unwrap_or(false) })).into_response()
}

#[derive(Debug, Default, Deserialize)]
pub struct RewindQuery {
    #[serde(default)]
    pub message: Option<i64>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RewindMode {
    Both,
    Chat,
    Files,
}

#[derive(Debug, Deserialize)]
pub struct RewindAsk {
    pub message: i64,
    pub mode: RewindMode,
}

pub struct Target {
    pub conversation: i64,
    pub seq: i64,
    pub text: String,
    pub created_at: i64,
}

impl App {
    pub fn rewind_target(&self, world: i64, message: i64) -> Result<Target, Code> {
        let db = self.db();
        let (owner, conversation) = crate::messages::world_of_message(&db, message)
            .map_err(|_| Code::Storage)?
            .ok_or(Code::UnknownMessage)?;
        if owner != world || store::conversation(&db, conversation).map_err(|_| Code::Storage)?.is_none() {
            return Err(Code::UnknownMessage);
        }
        let view = store::message(&db, message).map_err(|_| Code::Storage)?.ok_or(Code::UnknownMessage)?;
        if view.role != Role::Person {
            return Err(Code::BadRequest);
        }
        Ok(Target {
            conversation,
            seq: view.seq,
            text: view.text,
            created_at: view.created_at,
        })
    }

    pub fn messages_from(&self, conversation: i64, seq: i64) -> Result<i64, Code> {
        self.db()
            .query_row(
                "SELECT count(*) FROM messages WHERE conversation_id = ?1 AND seq >= ?2",
                rusqlite::params![conversation, seq],
                |r| r.get(0),
            )
            .map_err(|_| Code::Storage)
    }

    pub fn rewind_chat(&self, world: i64, target: &Target) -> Result<(), Code> {
        let paths = {
            let db = self.db();
            db.execute_batch("BEGIN").map_err(|_| Code::Storage)?;
            match crate::messages::delete_from(&db, target.conversation, target.seq) {
                Ok(paths) => {
                    db.execute_batch("COMMIT").map_err(|_| Code::Storage)?;
                    paths
                }
                Err(_) => {
                    let _ = db.execute_batch("ROLLBACK");
                    return Err(Code::Storage);
                }
            }
        };
        for path in paths {
            let _ = std::fs::remove_file(path);
        }
        crate::speech::prune(self, target.conversation);
        self.emit(
            world,
            ServerEvent::MessagesRemoved(crate::protocol::MessagesRemoved {
                conversation_id: target.conversation,
                from_seq: target.seq,
            }),
        );
        let view = store::conversation(&self.db(), target.conversation).ok().flatten().map(|(_, v)| v);
        if let Some(view) = view {
            self.emit(world, ServerEvent::Conversation(view));
        }
        self.emit_chat(world);
        Ok(())
    }
}

async fn rewind_preview(State(app): State<Arc<App>>, headers: HeaderMap, query: Result<Query<RewindQuery>, QueryRejection>) -> Response {
    let (session, reach) = match reach_of(&app, &headers) {
        Ok(r) => r,
        Err(r) => return r,
    };
    let Ok(Query(RewindQuery { message: Some(message) })) = query else {
        return failure(Code::BadRequest);
    };
    let target = match app.rewind_target(session.world_id, message) {
        Ok(t) => t,
        Err(code) => return failure(code),
    };
    let messages = match app.messages_from(target.conversation, target.seq) {
        Ok(n) => n,
        Err(code) => return failure(code),
    };
    answer(
        ask(&app, &reach, Method::GET, &format!("{BLACKSHARD_REWIND}?since={}", target.created_at), None)
            .await
            .map(|v| json!({ "files": v.get("files").cloned().unwrap_or_else(|| json!([])), "messages": messages })),
    )
}

async fn rewind(State(app): State<Arc<App>>, headers: HeaderMap, body: Result<Json<RewindAsk>, JsonRejection>) -> Response {
    let (session, reach) = match reach_of(&app, &headers) {
        Ok(r) => r,
        Err(r) => return r,
    };
    let Ok(Json(asked)) = body else { return failure(Code::BadRequest) };
    let world = session.world_id;
    let mode = match asked.mode {
        RewindMode::Both => "both",
        RewindMode::Chat => "chat",
        RewindMode::Files => "files",
    };
    let done = rewound(&app, &reach, world, &asked).await;
    answer(app.person_did(world, "rewind", &json!({ "message": asked.message, "mode": mode }), done))
}

async fn rewound(app: &Arc<App>, reach: &Reach, world: i64, asked: &RewindAsk) -> Result<Value, Code> {
    let target = app.rewind_target(world, asked.message)?;
    if app.busy_in(world, target.conversation) {
        return Err(Code::RewindAnswering);
    }
    let mut restored = json!([]);
    if asked.mode != RewindMode::Chat {
        let v = ask(
            app,
            reach,
            Method::POST,
            BLACKSHARD_REWIND,
            Some(json!({ "since": target.created_at, "mode": "files" })),
        )
        .await?;
        restored = v.get("restored").cloned().unwrap_or_else(|| json!([]));
    }
    if asked.mode != RewindMode::Files {
        app.rewind_chat(world, &target)?;
    }
    Ok(json!({ "text": target.text, "restored": restored }))
}

pub fn specter_of(v: &Value) -> Value {
    json!({
        "id": text(v, "id").unwrap_or_default(),
        "kind": text(v, "kind").unwrap_or_else(|| "custom".into()),
        "name": text(v, "name").filter(|n| !n.trim().is_empty()),
        "description": text(v, "description").filter(|n| !n.trim().is_empty()),
        "on": v.get("on").and_then(Value::as_bool).unwrap_or(false),
        "ready": v.get("ready").and_then(Value::as_bool).unwrap_or(false),
        "workspace": v.get("workspace").and_then(Value::as_bool).unwrap_or(false),
    })
}

async fn specters(State(app): State<Arc<App>>, headers: HeaderMap) -> Response {
    let (_, reach) = match reach_of(&app, &headers) {
        Ok(r) => r,
        Err(r) => return r,
    };
    answer(ask(&app, &reach, Method::GET, BLACKSHARD_SPECTERS, None).await.map(|v| {
        json!({
            "engraved": v.get("engraved").and_then(Value::as_bool).unwrap_or(false),
            "workspace_supported": v.get("workspace_supported").and_then(Value::as_bool).unwrap_or(false),
            "specters": list(&v, "specters", specter_of),
        })
    }))
}

fn rule_of(v: &Value) -> Value {
    json!({ "id": text(v, "id").unwrap_or_default(), "kind": text(v, "kind").unwrap_or_else(|| "shell".into()), "pattern": text(v, "pattern").unwrap_or_default(), "created_at": whole(v, "createdAt").unwrap_or(0) })
}

async fn permissions(State(app): State<Arc<App>>, headers: HeaderMap) -> Response {
    let (_, reach) = match reach_of(&app, &headers) {
        Ok(r) => r,
        Err(r) => return r,
    };
    answer(ask(&app, &reach, Method::GET, BLACKSHARD_PERMISSIONS, None).await.map(|v| {
        let apps: Vec<Value> = v
            .get("blocked_apps")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default()
            .into_iter()
            .filter(Value::is_string)
            .collect();
        json!({ "rules": list(&v, "rules", rule_of), "blocked_apps": apps })
    }))
}

#[derive(Debug, Deserialize)]
pub struct Edit {
    pub content: String,
}

#[derive(Debug, Deserialize)]
pub struct Cell {
    pub row: u32,
    pub col: u32,
    pub value: String,
}

fn saved(v: &Value) -> Value {
    json!({ "version": whole(v, "version").unwrap_or(0), "content": text(v, "content").unwrap_or_default() })
}

pub async fn artifact_save(State(app): State<Arc<App>>, headers: HeaderMap, Path(id): Path<String>, body: Result<Json<Edit>, JsonRejection>) -> Response {
    let (session, reach) = match reach_of(&app, &headers) {
        Ok(r) => r,
        Err(r) => return r,
    };
    let Ok(Json(edit)) = body else { return failure(Code::BadRequest) };
    if !valid_id(&id) {
        return failure(Code::BadRequest);
    }
    let done = ask(
        &app,
        &reach,
        Method::POST,
        &format!("{BLACKSHARD_ARTIFACTS}{id}"),
        Some(json!({ "content": edit.content })),
    )
    .await
    .map(|v| saved(&v));
    let version = done.as_ref().ok().map(|v| v["version"].clone());
    answer(app.person_did(session.world_id, "artifact_save", &json!({ "id": id, "version": version }), done))
}

async fn artifact_cell(State(app): State<Arc<App>>, headers: HeaderMap, Path(id): Path<String>, body: Result<Json<Cell>, JsonRejection>) -> Response {
    let (session, reach) = match reach_of(&app, &headers) {
        Ok(r) => r,
        Err(r) => return r,
    };
    let Ok(Json(cell)) = body else { return failure(Code::BadRequest) };
    if !valid_id(&id) {
        return failure(Code::BadRequest);
    }
    let done = ask(
        &app,
        &reach,
        Method::POST,
        &format!("{BLACKSHARD_ARTIFACTS}{id}/cell"),
        Some(json!({ "row": cell.row, "col": cell.col, "value": cell.value })),
    )
    .await
    .map(|v| saved(&v));
    let input = json!({ "id": id, "row": cell.row, "col": cell.col, "value": cell.value });
    answer(app.person_did(session.world_id, "artifact_cell", &input, done))
}

fn versioned(v: &Value) -> Value {
    let versions: Vec<Value> = v
        .get("versions")
        .and_then(Value::as_array)
        .map(|list| list.iter().map(|x| json!({ "version": whole(x, "version").unwrap_or(0), "op": text(x, "op").unwrap_or_default(), "created_at": whole(x, "createdAt").unwrap_or(0) })).collect())
        .unwrap_or_default();
    json!({
        "version": whole(v, "version").unwrap_or(0),
        "latest": v.pointer("/artifact/version").and_then(Value::as_i64).unwrap_or(0),
        "content": text(v, "content").unwrap_or_default(),
        "versions": versions,
    })
}

#[derive(serde::Deserialize)]
pub struct VersionQuery {
    version: Option<i64>,
}

async fn artifact_versions(
    State(app): State<Arc<App>>,
    headers: HeaderMap,
    Path(id): Path<String>,
    query: Result<axum::extract::Query<VersionQuery>, axum::extract::rejection::QueryRejection>,
) -> Response {
    let (_, reach) = match reach_of(&app, &headers) {
        Ok(r) => r,
        Err(r) => return r,
    };
    let Ok(axum::extract::Query(asked)) = query else {
        return failure(Code::BadRequest);
    };
    if !valid_id(&id) || asked.version.is_some_and(|v| v < 1) {
        return failure(Code::BadRequest);
    }
    let path = match asked.version {
        Some(v) => format!("{BLACKSHARD_ARTIFACTS}{id}?version={v}"),
        None => format!("{BLACKSHARD_ARTIFACTS}{id}"),
    };
    answer(ask(&app, &reach, Method::GET, &path, None).await.map(|v| versioned(&v)))
}

#[derive(serde::Deserialize)]
pub struct Restore {
    pub version: i64,
}

async fn artifact_restore(State(app): State<Arc<App>>, headers: HeaderMap, Path(id): Path<String>, body: Result<Json<Restore>, JsonRejection>) -> Response {
    let (session, reach) = match reach_of(&app, &headers) {
        Ok(r) => r,
        Err(r) => return r,
    };
    let Ok(Json(restore)) = body else { return failure(Code::BadRequest) };
    if !valid_id(&id) || restore.version < 1 {
        return failure(Code::BadRequest);
    }
    let done = ask(
        &app,
        &reach,
        Method::POST,
        &format!("{BLACKSHARD_ARTIFACTS}{id}/restore"),
        Some(json!({ "version": restore.version })),
    )
    .await
    .map(|v| versioned(&v));
    let input = json!({ "id": id, "version": restore.version });
    answer(app.person_did(session.world_id, "artifact_restore", &input, done))
}

pub async fn artifact_delete(State(app): State<Arc<App>>, headers: HeaderMap, Path(id): Path<String>) -> Response {
    let (session, reach) = match reach_of(&app, &headers) {
        Ok(r) => r,
        Err(r) => return r,
    };
    if !valid_id(&id) {
        return failure(Code::BadRequest);
    }
    let done = ask(&app, &reach, Method::DELETE, &format!("{BLACKSHARD_ARTIFACTS}{id}"), None)
        .await
        .map(|v| json!({ "deleted": v.get("deleted").and_then(Value::as_bool).unwrap_or(false) }));
    answer(app.person_did(session.world_id, "artifact_delete", &json!({ "id": id }), done))
}

async fn forget(State(app): State<Arc<App>>, headers: HeaderMap, Path(id): Path<String>) -> Response {
    let (session, reach) = match reach_of(&app, &headers) {
        Ok(r) => r,
        Err(r) => return r,
    };
    if !valid_id(&id) {
        return failure(Code::BadRequest);
    }
    let done = ask(&app, &reach, Method::POST, &format!("{BLACKSHARD_MADE}/{id}/forget"), Some(json!({})))
        .await
        .map(|v| json!({ "forgotten": v.get("forgotten").and_then(Value::as_bool).unwrap_or(false) }));
    answer(app.person_did(session.world_id, "made_forget", &json!({ "id": id }), done))
}

pub fn router(app: Arc<App>) -> Router {
    Router::new()
        .route("/api/background/wait", get(background_wait))
        .route("/api/shells/{id}/output", get(shell_output))
        .route("/api/shells/{id}/stop", post(shell_stop))
        .route("/api/helpers/{run}/{index}", get(helper_transcript))
        .route("/api/helpers/{run}/{index}/message", post(helper_message))
        .route("/api/helpers/{run}/{index}/stop", post(helper_stop))
        .route("/api/tasks/{id}/status", post(task_status))
        .route("/api/approvals/decide", post(approval_decide))
        .route("/api/rewind", get(rewind_preview).post(rewind))
        .route("/api/specters", get(specters))
        .route("/api/permissions", get(permissions))
        .route("/api/artifacts/{id}/cell", post(artifact_cell))
        .route("/api/artifacts/{id}/versions", get(artifact_versions))
        .route("/api/artifacts/{id}/restore", post(artifact_restore))
        .route("/api/made/{id}/forget", post(forget))
        .with_state(app)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blackshard_views_become_worlds_own_shapes() {
        let h = helper_of(
            &json!({ "runId": "r1", "index": 2, "title": "Araştır", "prompt": "Bul", "status": "done", "steps": 4, "tool": null, "report": "  ", "startedAt": 10, "finishedAt": 20, "sessionId": "gizli" }),
        );
        assert_eq!(
            h,
            json!({ "run_id": "r1", "index": 2, "title": "Araştır", "prompt": "Bul", "status": "done", "steps": 4, "tool": null, "report": null, "started_at": 10, "finished_at": 20 })
        );
        let j = job_of(
            &json!({ "id": "j1", "command": "ls", "cwd": "/tmp", "status": "exited", "exitCode": 0, "startedAt": 1, "finishedAt": 2, "bytes": 9, "sessionId": "gizli" }),
        );
        assert_eq!(j["exit_code"], 0);
        assert!(
            j.get("sessionId").is_none() && h.get("sessionId").is_none(),
            "BlackShard's own conversation ids never reach the screen"
        );
        assert_eq!(
            block_of(&json!({ "type": "tool", "name": "web_search", "status": "done", "input": { "query": "fener\nikinci" } }))["summary"],
            "fener"
        );
        assert_eq!(block_of(&json!({ "type": "garip" }))["kind"], "text");
        assert_eq!(refused_by(404), Code::NotThisWorlds);
        assert_eq!(refused_by(409), Code::ControlRefused);
        assert_eq!(refused_by(500), Code::ControlRefused, "an answer is never unreachable");
        assert_eq!(refused(503, &json!({ "error": { "code": "signed_out" } })), Code::BlackshardLocked);
        assert_eq!(refused(503, &json!({ "error": { "code": "unavailable" } })), Code::ControlRefused);
        assert!(plain("a1-B_2") && !plain("../x") && !plain(""));
    }

    #[test]
    fn only_shell_helper_and_task_changes_wake_the_background_list() {
        let page = json!({ "events": [{ "kind": "shell.output" }, { "kind": "resource.changed", "data": { "resource": "artifacts" } }] });
        assert_eq!(changes(&page), (true, false));
        let page = json!({ "events": [{ "kind": "resource.changed", "data": { "resource": "tasks" } }] });
        assert_eq!(changes(&page), (false, true));
        assert_eq!(changes(&json!({ "events": [] })), (false, false));
    }
}
