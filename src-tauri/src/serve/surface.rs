use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use serde_json::{json, Value};
use tauri::{AppHandle, Manager, Runtime};

use super::feed::{self, Item};
use super::store;
use crate::agent::{Caller, SpeakerCell, Viewer};
use crate::chat::store as chats;
use crate::state::AppState;
use crate::user_data::UserData;

pub const MAX_LIST: usize = crate::rules::LOCAL.serve_page as usize;
pub const MAX_WAIT: u64 = crate::rules::LOCAL.serve_wait_seconds as u64;
pub const PAGE: u64 = crate::rules::LOCAL.resource_page as u64;
use super::store::OWNER_SETTING;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Refusal {
    pub status: u16,
    pub code: &'static str,
    pub message: String,
}

impl Refusal {
    pub(crate) fn new(status: u16, code: &'static str, message: impl Into<String>) -> Self {
        Self { status, code, message: message.into() }
    }
}

impl From<crate::error::AppError> for Refusal {
    fn from(e: crate::error::AppError) -> Self {
        match e {
            crate::error::AppError::Validation(m) => Refusal::new(400, "invalid_request", m),
            other => {
                crate::logs::line("serve_internal", &[("kind", other.code().into())]);
                Refusal::new(500, "internal", crate::t!("core.serve.internal_error"))
            }
        }
    }
}

pub type Done<T> = Result<T, Refusal>;

pub struct Access {
    pub data: Arc<UserData>,
    pub key: Option<String>,
    pub viewer: Viewer,
    pub work: Option<String>,
    pub owner: bool,
    pub speaker: Option<String>,
    pub person: Option<String>,
    pub api: bool,
}

fn not_found() -> Refusal {
    Refusal::new(404, "not_found", crate::t!("core.serve.surface.conversation_missing"))
}

impl Access {
    pub fn of(data: Arc<UserData>, key: Option<&str>, api: bool) -> Done<Access> {
        let conn = data.conn()?;
        if let Some(id) = key {
            if !store::key_live(&conn, id, crate::commands::now_ms())? {
                return Err(Refusal::new(401, "invalid_api_key", crate::t!("core.serve.invalid_key")));
            }
        }
        let (cell, owner, person) = match key {
            Some(id) => {
                let known = store::key_speaker(&conn, id)?;
                let person = store::key_person(&conn, id)?;
                let owner = known.is_none() && person.is_none();
                (SpeakerCell::bound(known, false, store::key_scope(&conn, id)?, id), owner, person)
            }
            None => (SpeakerCell::new(None, false), true, None),
        };
        let work = match key {
            Some(id) => crate::db::get_setting(&conn, &format!("serve.work.{id}"))?,
            None => None,
        };
        cell.set_work(work.clone());
        let speaker = cell.get();
        let caller = if api { Caller::Api(cell) } else { Caller::Mcp(cell) };
        let viewer = caller.viewer(&conn)?;
        drop(conn);
        Ok(Access { data, key: key.map(str::to_string), viewer, work, owner, speaker, person, api })
    }

    pub fn profile(&self) -> &str {
        &self.data.profile_id
    }

    fn owned_by_key(&self, conn: &rusqlite::Connection, session: &str) -> bool {
        let Some(key) = &self.key else { return false };
        store::chat_owner(conn, session).as_deref() == Some(key.as_str())
    }

    pub fn owns_work(&self, conn: &rusqlite::Connection, session: &str) -> bool {
        let root = session.split(':').next().unwrap_or(session);
        if root.is_empty() || self.key.is_none() || crate::collective::threads::thread_of_session(conn, root).ok().flatten().is_some() {
            return false;
        }
        self.work.as_deref() == Some(root) || self.owned_by_key(conn, root)
    }

    pub fn own_sessions(&self, conn: &rusqlite::Connection) -> Vec<String> {
        let Some(key) = &self.key else { return Vec::new() };
        let mut found: Vec<String> = self.work.iter().cloned().collect();
        if let Ok(mut stmt) = conn.prepare("SELECT substr(key, length(?1) + 1) FROM settings WHERE key LIKE ?1 || '%' AND value = ?2 ORDER BY key") {
            if let Ok(rows) = stmt.query_map(rusqlite::params![OWNER_SETTING, key], |r| r.get::<_, String>(0)) {
                found.extend(rows.flatten());
            }
        }
        found.sort();
        found.dedup();
        found.retain(|s| self.owns_work(conn, s));
        found
    }

    pub fn owns_task(&self, conn: &rusqlite::Connection, task: &crate::agent::tasks::Task) -> bool {
        let made = self.key.as_deref().is_some_and(|key| crate::agent::tasks::key_of(conn, &task.id).ok().flatten().as_deref() == Some(key));
        made || task.session_id.as_deref().is_some_and(|s| self.owns_work(conn, s))
    }

    pub fn owns_artifact(&self, conn: &rusqlite::Connection, artifact: &crate::agent::artifacts::Artifact) -> bool {
        let made = self.key.as_deref().is_some_and(|key| crate::agent::artifacts::key_of(conn, &artifact.id).ok().flatten().as_deref() == Some(key));
        made || artifact.session_id.as_deref().is_some_and(|s| self.owns_work(conn, s))
    }

    pub fn owns_engram_chat(&self, conn: &rusqlite::Connection, session: &str) -> bool {
        self.key.is_some() && !self.viewer.as_specter() && self.owned_by_key(conn, session) && engram_chat(conn, session)
    }

    pub fn sees_session(&self, conn: &rusqlite::Connection, session: &str) -> bool {
        if self.viewer.as_specter() {
            return self.viewer.session.as_deref() == Some(session);
        }
        let row: Option<(Option<String>, Option<String>)> = conn.query_row("SELECT speaker, speaker_person FROM chat_sessions WHERE id = ?1", [session], |r| Ok((r.get(0)?, r.get(1)?))).ok();
        let Some((speaker, person)) = row else { return false };
        if crate::collective::threads::thread_of_session(conn, session).ok().flatten().is_some() {
            return false;
        }
        if remote_engram_chat(conn, session) {
            return self.owned_by_key(conn, session);
        }
        if self.owner || self.work.as_deref() == Some(session) || self.owned_by_key(conn, session) {
            return true;
        }
        if let (Some(theirs), Some(mine)) = (&person, &self.person) {
            if theirs == mine || theirs.strip_prefix("person:") == Some(mine.as_str()) {
                return true;
            }
        }
        match (speaker, self.viewer.key()) {
            (Some(s), Some(key)) => crate::agent::speaker_key(&s) == key,
            _ => false,
        }
    }

    pub fn sees_conversation(&self, session: &str) -> bool {
        self.data.conn().map(|c| self.sees_session(&c, session)).unwrap_or(false)
    }

    pub fn sees_change(&self, item: &Item) -> bool {
        match item.kind.as_str() {
            "resource.changed" => {
                let resource = item.data.get("resource").and_then(Value::as_str).unwrap_or("");
                if resource == "collective" {
                    return false;
                }
                if matches!(resource, "approvals" | "questions") {
                    return self.owner;
                }
                let Some(id) = item.data.get("id").and_then(Value::as_str).filter(|i| !i.is_empty()) else { return true };
                let Ok(conn) = self.data.conn() else { return false };
                let found: Option<Option<String>> = match resource {
                    "artifacts" => crate::agent::artifacts::get(&conn, &self.viewer, id).ok().flatten().map(|a| a.session_id),
                    "drawings" => crate::agent::drawings::get(&conn, &self.viewer, id).ok().flatten().map(|d| d.session_id),
                    "songs" => crate::agent::songs::get(&conn, &self.viewer, id).ok().flatten().map(|s| s.session_id),
                    "archive" => crate::agent::get(&conn, &self.viewer, id).ok().flatten().map(|r| r.session_id),
                    _ => return self.owner,
                };
                match found {
                    Some(Some(session)) => self.sees_session(&conn, &session),
                    Some(None) => true,
                    None => false,
                }
            }
            "proactive.started" => true,
            _ => self.owner,
        }
    }

    pub fn filter(&self) -> impl Fn(&Item) -> bool + Send + Sync + '_ {
        let cache: std::sync::Mutex<HashMap<String, bool>> = std::sync::Mutex::new(HashMap::new());
        move |item: &Item| match &item.conversation {
            Some(session) => {
                if let Some(known) = crate::state::lock(&cache).get(session) {
                    return *known;
                }
                let seen = self.sees_conversation(session);
                crate::state::lock(&cache).insert(session.clone(), seen);
                seen
            }
            None => self.sees_change(item),
        }
    }
}

pub fn engram_chat(conn: &rusqlite::Connection, session: &str) -> bool {
    conn.query_row("SELECT EXISTS (SELECT 1 FROM collective_threads WHERE session_id = ?1 AND direction = 'out' AND kind = 'a2a') OR EXISTS (SELECT 1 FROM collective_rooms WHERE session_id = ?1 AND kind = 'a2a')", [session], |r| r.get::<_, bool>(0)).unwrap_or(false)
}

pub fn remote_engram_chat(conn: &rusqlite::Connection, session: &str) -> bool {
    engram_chat(conn, session)
        && (store::chat_owner(conn, session).is_some()
            || conn.query_row("SELECT EXISTS (SELECT 1 FROM chat_messages WHERE session_id = ?1 AND json_extract(content, '$.origin.kind') IN ('remote_contact', 'remote_room'))", [session], |r| r.get::<_, bool>(0)).unwrap_or(false))
}

pub async fn revoked(data: &UserData, key: Option<&str>) {
    let Some(key) = key else { return std::future::pending().await };
    let mut changes = store::watch_keys();
    loop {
        let live = data.conn().ok().and_then(|c| store::key_live(&c, key, crate::commands::now_ms()).ok()).unwrap_or(false);
        if !live {
            return;
        }
        tokio::select! {
            changed = changes.changed() => {
                if changed.is_err() {
                    return std::future::pending().await;
                }
            }
            _ = tokio::time::sleep(Duration::from_secs(crate::rules::LOCAL.mcp_list_check_seconds as u64)) => {}
        }
    }
}

fn number(args: &Value, key: &str) -> Option<u64> {
    args.get(key).and_then(|v| v.as_u64().or_else(|| v.as_str().and_then(|s| s.trim().parse().ok())))
}

pub(crate) fn offset(args: &Value) -> Done<usize> {
    if args.get("offset").is_none_or(Value::is_null) {
        return Ok(0);
    }
    match number(args, "offset").filter(|n| i64::try_from(*n).is_ok()) {
        Some(n) => Ok(n as usize),
        None => Err(Refusal::new(400, "invalid_request", crate::t!("core.serve.surface.offset_invalid"))),
    }
}

fn text<'a>(args: &'a Value, key: &str) -> Option<&'a str> {
    args.get(key).and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty())
}

pub fn list_of(args: &Value, key: &str) -> Vec<String> {
    match args.get(key) {
        Some(Value::Array(items)) => items.iter().filter_map(Value::as_str).map(str::to_string).collect(),
        Some(Value::String(s)) => s.split(',').map(str::trim).filter(|s| !s.is_empty()).map(str::to_string).collect(),
        _ => Vec::new(),
    }
}

pub fn item_json(item: &Item) -> Value {
    json!({ "cursor": item.cursor.to_string(), "at": item.at, "kind": item.kind, "conversation": item.conversation, "data": item.data })
}

pub fn cursor_of(args: &Value) -> u64 {
    number(args, "after").or_else(|| number(args, "cursor")).unwrap_or(0)
}

pub async fn events(access: &Access, args: &Value) -> Done<Value> {
    let after = cursor_of(args);
    let limit = number(args, "limit").unwrap_or(PAGE).clamp(1, feed::MAX_PAGE as u64) as usize;
    let kinds = list_of(args, "kinds");
    let conversation = text(args, "conversation").map(str::to_string);
    let wait = Duration::from_secs(number(args, "wait").unwrap_or(0).min(MAX_WAIT));
    let visible = access.filter();
    let wanted = move |item: &Item| item.wanted(&kinds, conversation.as_deref()) && visible(item);
    let feed = feed::of(access.profile());
    let page = tokio::select! {
        page = feed.wait(after, limit, &wanted, wait) => page,
        _ = revoked(&access.data, access.key.as_deref()) => return Err(Refusal::new(401, "invalid_api_key", crate::t!("core.serve.invalid_key"))),
    };
    Ok(page_json(&page))
}

pub fn page_json(page: &feed::Page) -> Value {
    json!({ "events": page.events.iter().map(|e| item_json(e)).collect::<Vec<_>>(), "next_cursor": page.next_cursor.to_string(), "more": page.more, "gap": page.gap })
}

fn message_text(m: &chats::Message) -> String {
    if m.role == "assistant" {
        return m.content.get("blocks").and_then(Value::as_array).map(|b| b.iter().filter(|x| x["type"] == "text").filter_map(|x| x["text"].as_str()).collect::<Vec<_>>().join("\n\n")).unwrap_or_default();
    }
    m.content.get("text").and_then(Value::as_str).unwrap_or("").to_string()
}

pub fn message_json(m: &chats::Message) -> Value {
    let mut v = serde_json::to_value(m).unwrap_or(Value::Null);
    v["text"] = json!(message_text(m));
    v
}

pub fn chats(access: &Access, args: &Value) -> Done<Value> {
    let tab = text(args, "tab").unwrap_or("own");
    let tab = match tab {
        "own" | "out" | "in" => Some(tab),
        "all" => None,
        _ => return Err(Refusal::new(400, "invalid_parameter", crate::t!("core.serve.surface.bad_tab"))),
    };
    let offset = offset(args)?;
    let limit = number(args, "limit").unwrap_or(PAGE).clamp(1, MAX_LIST as u64) as usize;
    let query = text(args, "query");
    let conn = access.data.conn()?;
    let fast = if access.owner && tab == Some("own") {
        let page = chats::sessions_page_in(&conn, tab, query, offset, limit)?;
        let hidden = conn.query_row("SELECT EXISTS (SELECT 1 FROM collective_threads WHERE direction = 'out' AND kind = 'a2a')", [], |r| r.get::<_, bool>(0)).unwrap_or(true);
        (!hidden).then_some(page)
    } else {
        None
    };
    let (items, total, next) = if let Some(page) = fast {
        (page.items, page.total, page.next_offset)
    } else {
        let all = chats::sessions_page_in(&conn, tab, query, 0, usize::MAX >> 2)?.items;
        let mine: Vec<chats::Session> = all.into_iter().filter(|s| access.sees_session(&conn, &s.id)).collect();
        let total = mine.len();
        let items: Vec<chats::Session> = mine.into_iter().skip(offset).take(limit).collect();
        let shown = offset.saturating_add(items.len());
        (items, total, (shown < total).then_some(shown))
    };
    Ok(json!({ "conversations": items, "total": total, "next_offset": next }))
}

pub fn conversation<R: Runtime>(app: &AppHandle<R>, access: &Access, id: &str) -> Done<Value> {
    let conn = access.data.conn()?;
    if !access.sees_session(&conn, id) {
        return Err(not_found());
    }
    let session = chats::get_session(&conn, id)?.ok_or_else(not_found)?;
    let running = app.try_state::<AppState>().is_some_and(|s| s.chat.is_running(id));
    let mut v = serde_json::to_value(&session).unwrap_or(Value::Null);
    v["running"] = json!(running);
    v["readOnly"] = json!(crate::collective::threads::thread_of_session(&conn, id)?.is_some_and(|t| t.direction == "in"));
    Ok(v)
}

pub fn messages<R: Runtime>(app: &AppHandle<R>, access: &Access, id: &str, args: &Value) -> Done<Value> {
    let conn = access.data.conn()?;
    if !access.sees_session(&conn, id) {
        return Err(not_found());
    }
    let limit = number(args, "limit").unwrap_or(PAGE).clamp(1, MAX_LIST as u64) as usize;
    let before = args.get("before_seq").and_then(|v| v.as_i64().or_else(|| v.as_str().and_then(|s| s.parse().ok())));
    let after = args.get("after_seq").and_then(|v| v.as_i64().or_else(|| v.as_str().and_then(|s| s.parse().ok())));
    let (mut list, more) = chats::messages_page(&conn, id, after, before, limit)?;
    drop(conn);
    if let Some(state) = app.try_state::<AppState>() {
        for m in list.iter_mut().filter(|m| m.status == "streaming") {
            if let Some(live) = state.chat.live(&m.id) {
                m.content = live;
            }
        }
    }
    let last = list.last().map(|m| m.seq);
    let mut out = json!({ "conversation": id, "messages": list.iter().map(message_json).collect::<Vec<_>>(), "more": more });
    if before.is_some() {
        out["next_before_seq"] = json!(if more { last } else { None });
    } else {
        out["next_after_seq"] = json!(last.or(after));
    }
    Ok(out)
}

pub struct Sent {
    pub conversation: String,
    pub user: chats::Message,
    pub assistant: chats::Message,
}

pub async fn send<R: Runtime>(app: &AppHandle<R>, access: &Access, conversation: Option<&str>, words: &str, slots: &Arc<super::slots::Slots>) -> Done<Sent> {
    let words = words.trim();
    if words.is_empty() {
        return Err(Refusal::new(400, "empty_message", crate::t!("core.commands.chat.empty_message")));
    }
    let state = app.try_state::<AppState>().ok_or_else(|| Refusal::new(503, "unavailable", crate::t!("core.serve.not_ready")))?;
    let now = crate::commands::now_ms();
    let session = match conversation {
        Some(id) => {
            let conn = access.data.conn()?;
            if !access.sees_session(&conn, id) {
                return Err(not_found());
            }
            if crate::collective::threads::thread_of_session(&conn, id)?.is_some_and(|t| t.direction == "in") {
                return Err(Refusal::new(409, "read_only", crate::t!("core.collective.talk.read_only")));
            }
            id.to_string()
        }
        None => {
            let conn = access.data.conn()?;
            let created = chats::create_session(&conn, &crate::chat::default_title(), now)?;
            if let Some(speaker) = &access.speaker {
                crate::agent::set_session_speaker(&conn, &created.id, Some(speaker), true, now)?;
            }
            if let Some(key) = &access.key {
                crate::db::set_setting(&conn, &format!("{OWNER_SETTING}{}", created.id), key)?;
            }
            drop(conn);
            crate::alerts::emit_for(app, access.profile(), crate::chat::SESSIONS_EVENT, ());
            created.id
        }
    };
    if state.chat.is_running(&session) {
        return Err(Refusal::new(409, "busy", crate::t!("core.serve.surface.busy")));
    }
    let line = access.key.clone().unwrap_or_default();
    let lease = super::slots::Lease::take(slots, &line).await.ok_or_else(|| Refusal::new(503, "unavailable", crate::t!("core.serve.stopped")))?;
    let via = match (access.api, &access.key) {
        (true, Some(key)) => crate::chat::Via::Api { key: key.clone(), lease: Some(lease) },
        _ => crate::chat::Via::Mcp { lease: Some(lease) },
    };
    let result = crate::commands::chat::send_via(app, &state, Arc::clone(&access.data), session.clone(), words.to_string(), Vec::new(), None, None, via).await.map_err(|e| match e {
        crate::error::AppError::Validation(m) => Refusal::new(409, "not_sent", m),
        other => Refusal::new(503, "unavailable", other.to_string()),
    })?;
    Ok(Sent { conversation: session, user: result.user, assistant: result.assistant })
}

pub fn stop<R: Runtime>(app: &AppHandle<R>, access: &Access, id: &str) -> Done<Value> {
    let conn = access.data.conn()?;
    if !access.sees_session(&conn, id) {
        return Err(not_found());
    }
    drop(conn);
    let state = app.try_state::<AppState>().ok_or_else(|| Refusal::new(503, "unavailable", crate::t!("core.serve.not_ready")))?;
    let running = state.chat.is_running(id);
    state.chat.stop(id);
    Ok(json!({ "conversation": id, "stopped": running }))
}

pub fn sent_json(sent: &Sent) -> Value {
    json!({ "conversation": sent.conversation, "user_message": message_json(&sent.user), "assistant_message_id": sent.assistant.id })
}

pub async fn finished(access: &Access, session: &str, assistant: &str, rx: &mut tokio::sync::broadcast::Receiver<Arc<Item>>, timeout: Duration, mut on: impl FnMut(&Item)) -> Option<chats::Message> {
    let done = || access.data.conn().ok().and_then(|c| chats::get_message(&c, assistant).ok().flatten()).filter(|m| m.status != "streaming");
    let deadline = tokio::time::Instant::now() + timeout;
    loop {
        let step = deadline.min(tokio::time::Instant::now() + Duration::from_millis(crate::rules::LOCAL.serve_poll_ms as u64));
        match tokio::time::timeout_at(step, rx.recv()).await {
            Ok(Ok(item)) => {
                if item.conversation.as_deref() == Some(session) {
                    on(&item);
                }
                if item.kind == "turn.finished" && item.data.get("messageId").and_then(Value::as_str) == Some(assistant) {
                    if let Some(m) = done() {
                        return Some(m);
                    }
                }
            }
            Ok(Err(tokio::sync::broadcast::error::RecvError::Lagged(_))) => {}
            Ok(Err(_)) | Err(_) => {
                if let Some(m) = done() {
                    tokio::time::sleep(Duration::from_millis(crate::rules::LOCAL.serve_settle_ms as u64)).await;
                    while let Ok(item) = rx.try_recv() {
                        if item.conversation.as_deref() == Some(session) {
                            on(&item);
                        }
                    }
                    return Some(m);
                }
                if tokio::time::Instant::now() >= deadline {
                    return None;
                }
            }
        }
    }
}

pub fn reply_json(m: &chats::Message) -> Value {
    let tools: Vec<Value> = m.content.get("blocks").and_then(Value::as_array).map(|b| b.iter().filter(|x| x["type"] == "tool").map(|x| json!({ "name": x["name"], "status": x["status"], "input": x["input"] })).collect()).unwrap_or_default();
    json!({ "message_id": m.id, "status": m.status, "error": m.error, "text": message_text(m), "silent": crate::chat::is_silent(&m.content), "tools": tools })
}

pub fn approvals<R: Runtime>(app: &AppHandle<R>, access: &Access, args: &Value) -> Done<Value> {
    let state = app.try_state::<AppState>().ok_or_else(|| Refusal::new(503, "unavailable", crate::t!("core.serve.not_ready")))?;
    let hub = state.tools_for(access.profile())?;
    let conn = access.data.conn()?;
    let pending: Vec<_> = hub.approvals().pending().into_iter().filter(|r| access.sees_session(&conn, &r.session_id)).collect();
    drop(conn);
    let (page, next) = page_of(pending, args)?;
    Ok(json!({ "approvals": page, "next_offset": next, "note": crate::t!("core.serve.surface.approvals_note") }))
}

fn page_of<T>(all: Vec<T>, args: &Value) -> Done<(Vec<T>, Option<usize>)> {
    let offset = offset(args)?;
    let limit = number(args, "limit").unwrap_or(PAGE).clamp(1, MAX_LIST as u64) as usize;
    let total = all.len();
    let page: Vec<T> = all.into_iter().skip(offset).take(limit).collect();
    let shown = offset.saturating_add(page.len());
    Ok((page, (shown < total).then_some(shown)))
}

pub fn questions<R: Runtime>(app: &AppHandle<R>, access: &Access, args: &Value) -> Done<Value> {
    let state = app.try_state::<AppState>().ok_or_else(|| Refusal::new(503, "unavailable", crate::t!("core.serve.not_ready")))?;
    let hub = state.tools_for(access.profile())?;
    let conn = access.data.conn()?;
    let pending: Vec<Value> = hub
        .questions()
        .pending()
        .into_iter()
        .filter(|q| access.sees_session(&conn, &q.session_id))
        .map(|q| {
            let mut item = json!(q);
            item["conversation"] = json!(q.session_id);
            item
        })
        .collect();
    drop(conn);
    let (page, next) = page_of(pending, args)?;
    Ok(json!({ "questions": page, "next_offset": next }))
}

pub fn answer<R: Runtime>(app: &AppHandle<R>, access: &Access, id: &str, args: &Value) -> Done<Value> {
    let state = app.try_state::<AppState>().ok_or_else(|| Refusal::new(503, "unavailable", crate::t!("core.serve.not_ready")))?;
    let hub = state.tools_for(access.profile())?;
    let gone = || Refusal::new(404, "not_found", crate::t!("core.serve.surface.question_missing"));
    let question = hub.questions().pending().into_iter().find(|q| q.id == id).ok_or_else(gone)?;
    if !access.sees_conversation(&question.session_id) {
        return Err(gone());
    }
    let answers: Vec<crate::tools::question::Reply> = match args.get("answers") {
        Some(raw) => serde_json::from_value(raw.clone()).map_err(|_| Refusal::new(400, "invalid_answer", crate::t!("core.serve.surface.bad_answer")))?,
        None => return Err(Refusal::new(400, "invalid_answer", crate::t!("core.serve.surface.bad_answer"))),
    };
    if !hub.questions().answer(id, crate::tools::question::Answer { answers }) {
        return Err(Refusal::new(400, "invalid_answer", crate::t!("core.serve.surface.bad_answer")));
    }
    Ok(json!({ "answered": true, "question": id, "conversation": question.session_id }))
}

pub fn proactive(access: &Access, args: &Value) -> Done<Value> {
    let offset = offset(args)?;
    let limit = number(args, "limit").unwrap_or(PAGE).clamp(1, PAGE) as usize;
    let view = crate::agent::proactive::view(&access.data)?;
    let mut page = crate::agent::proactive::runs(&access.data, offset, limit)?;
    if !access.owner {
        let conn = access.data.conn()?;
        for run in page.items.iter_mut() {
            run.checks.retain(|c| c.session_id.as_deref().is_some_and(|s| access.sees_session(&conn, s)));
        }
    }
    let settings = &view.stored.settings;
    Ok(json!({
        "settings": settings,
        "running": view.running,
        "next_at": view.stored.next_at,
        "last_at": view.stored.last_at,
        "last_outcome": view.stored.last_outcome,
        "checks": view.stored.checks,
        "reached": view.stored.reached,
        "wakeups": page.items,
        "total": page.total,
        "next_offset": page.next_offset,
    }))
}

pub fn shares(data: &UserData, record: &crate::agent::Record) -> bool {
    use crate::tools::registry;
    registry::enabled(data, registry::DOCUMENTS)
        && match record.kind {
            crate::agent::Kind::Document => registry::documents_enabled(data),
            crate::agent::Kind::Image => registry::images_enabled(data),
            _ => true,
        }
}

fn owned(mut item: Value, own: bool) -> Value {
    item["own"] = json!(own);
    item
}

pub const KINDS: [&str; 10] = ["chats", "tasks", "triggers", "artifacts", "drawings", "songs", "archive", "approvals", "questions", "proactive"];

pub fn collection<R: Runtime>(app: &AppHandle<R>, access: &Access, kind: &str, args: &Value) -> Done<Value> {
    let offset = offset(args)?;
    let limit = number(args, "limit").unwrap_or(PAGE).clamp(1, MAX_LIST as u64) as usize;
    let paged = |items: Vec<Value>| -> Value {
        let total = items.len();
        let page: Vec<Value> = items.into_iter().skip(offset).take(limit).collect();
        let shown = offset.saturating_add(page.len());
        json!({ "kind": kind, "items": page, "total": total, "next_offset": (shown < total).then_some(shown) })
    };
    let viewer = &access.viewer;
    let conn = || access.data.conn().map_err(Refusal::from);
    Ok(match kind {
        "chats" => chats(access, &json!({ "tab": args.get("tab").cloned().unwrap_or(json!("all")), "offset": offset, "limit": limit, "query": args.get("query") }))?,
        "tasks" => {
            let conn = conn()?;
            let made = match access.key.as_deref() {
                Some(key) => crate::agent::tasks::made_by(&conn, key)?,
                None => Default::default(),
            };
            paged(
                crate::agent::tasks::list(&conn, None, &crate::agent::tasks::Filter::default())?
                    .iter()
                    .filter_map(|t| {
                        let own = made.contains(&t.id) || t.session_id.as_deref().is_some_and(|s| access.owns_work(&conn, s));
                        (own || crate::agent::tasks::visible_to(viewer, t)).then(|| owned(json!(t), own))
                    })
                    .collect(),
            )
        }
        "triggers" => paged(crate::agent::triggers::list(&*conn()?, Some(viewer))?.iter().map(|t| { let mut v = json!(t); v.as_object_mut().map(|o| o.remove("token")); v }).collect()),
        "artifacts" => {
            if !crate::tools::registry::artifacts_enabled(&access.data) {
                paged(Vec::new())
            } else {
                let conn = conn()?;
                let (items, total) = crate::agent::artifacts::list(&conn, Some(viewer), &crate::agent::artifacts::Filter { query: None, from: None, to: None, limit: Some(limit), offset })?;
                let shown = offset.saturating_add(items.len());
                let made = match access.key.as_deref() {
                    Some(key) => crate::agent::artifacts::made_by(&conn, key)?,
                    None => Default::default(),
                };
                let items: Vec<Value> = items.iter().map(|a| owned(json!(a), made.contains(&a.id) || a.session_id.as_deref().is_some_and(|s| access.owns_work(&conn, s)))).collect();
                json!({ "kind": kind, "items": items, "total": total, "next_offset": (shown < total).then_some(shown) })
            }
        }
        "drawings" => paged(if crate::tools::registry::drawings_enabled(&access.data) { crate::agent::drawings::visible(&*conn()?, viewer)?.iter().map(|d| json!(d)).collect() } else { Vec::new() }),
        "songs" => paged(if crate::tools::registry::songs_enabled(&access.data) { crate::agent::songs::visible(&*conn()?, viewer)?.iter().map(|s| json!(s)).collect() } else { Vec::new() }),
        "archive" => paged(crate::agent::all(&*conn()?, &crate::agent::Kind::FILES)?.into_iter().filter(|r| viewer.sees(r) && shares(&access.data, r)).map(|r| json!({ "id": r.id, "kind": r.kind, "title": r.title, "mime": r.mime, "speaker": r.speaker, "created_at": r.created_at, "uri": format!("{}{}", super::mcp::ARCHIVE_URI, r.id) })).collect()),
        "approvals" => approvals(app, access, args)?,
        "questions" => questions(app, access, args)?,
        "proactive" => proactive(access, args)?,
        _ => return Err(Refusal::new(404, "not_found", crate::t!("core.serve.surface.unknown_kind", kind = kind))),
    })
}
