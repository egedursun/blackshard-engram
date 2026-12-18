use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock};

use collective_protocol::conversations::{Begin, Incoming, InboxLimits, Origin};
use collective_protocol::ErrorCode;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

use super::letters::Letter;
use super::talk::{self, Me};
use super::threads::{self, NewTracked, Thread};
use crate::error::AppResult;
use crate::state::AppState;
use crate::user_data::UserData;

pub const CONCURRENT: usize = crate::rules::LOCAL.concurrent_turns as usize;
pub const CHANGED_EVENT: &str = "collective://threads";
const LIMITS: &str = "collective.incoming";

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Limits {
    pub engram_tokens: i64,
    pub total_tokens: i64,
    pub per_engram: u32,
    pub total: u32,
    pub ttl_hours: u32,
}

impl Default for Limits {
    fn default() -> Self {
        let queue = InboxLimits::default();
        Self { engram_tokens: crate::rules::LOCAL.engram_tokens_per_hour, total_tokens: crate::rules::LOCAL.total_tokens_per_hour, per_engram: queue.per_engram, total: queue.total, ttl_hours: queue.ttl_hours }
    }
}

impl Limits {
    pub fn queue(&self) -> InboxLimits {
        InboxLimits { per_engram: self.per_engram, total: self.total, ttl_hours: self.ttl_hours }
    }

    pub fn is_sound(&self) -> bool {
        self.engram_tokens > 0 && self.total_tokens >= self.engram_tokens && self.queue().is_sound()
    }
}

pub fn limits(data: &UserData) -> Limits {
    let raw = data.conn().ok().and_then(|c| crate::db::get_setting(&c, LIMITS).ok().flatten());
    crate::lenient::over(Limits::default(), raw.as_deref(), Limits::is_sound)
}

pub fn save_limits(data: &UserData, limits: &Limits) -> AppResult<()> {
    crate::db::set_setting(&*data.conn()?, LIMITS, &serde_json::to_string(limits).unwrap_or_default())
}

#[derive(Default)]
struct Desk {
    running: HashMap<String, Incoming>,
    asked: HashMap<String, (bool, bool)>,
    pulling: bool,
    again: bool,
    recovered: bool,
    wake_at: i64,
}

fn desks() -> &'static Mutex<HashMap<String, Desk>> {
    static DESKS: OnceLock<Mutex<HashMap<String, Desk>>> = OnceLock::new();
    DESKS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn with_desk<R>(profile: &str, f: impl FnOnce(&mut Desk) -> R) -> R {
    let mut desks = desks().lock().unwrap_or_else(|e| e.into_inner());
    f(desks.entry(profile.to_string()).or_default())
}

pub fn busy(profile: &str) -> usize {
    with_desk(profile, |d| d.running.len())
}

pub fn forget(profile: &str) {
    if let Ok(mut desks) = desks().lock() {
        desks.remove(profile);
    }
}

pub fn kick(app: &AppHandle, data: Arc<UserData>) {
    let start = with_desk(&data.profile_id, |d| {
        if d.pulling {
            d.again = true;
            false
        } else {
            d.pulling = true;
            true
        }
    });
    if !start {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            if pull(&app, &data).await {
                wake_next_hour(&app, &data);
            }
            let again = with_desk(&data.profile_id, |d| {
                if d.again {
                    d.again = false;
                    true
                } else {
                    d.pulling = false;
                    false
                }
            });
            if !again {
                break;
            }
        }
    });
}

fn wake_next_hour(app: &AppHandle, data: &Arc<UserData>) {
    let next = (threads::hour_of(crate::commands::now_ms()) + 1) * 3_600_000;
    if !with_desk(&data.profile_id, |d| std::mem::replace(&mut d.wake_at, next) != next) {
        return;
    }
    let (app, data) = (app.clone(), Arc::clone(data));
    tauri::async_runtime::spawn(async move {
        let wait = (next - crate::commands::now_ms()).max(0) as u64 + 1_000;
        tokio::time::sleep(std::time::Duration::from_millis(wait)).await;
        if with_desk(&data.profile_id, |d| d.wake_at == next) {
            kick(&app, data);
        }
    });
}

fn emit(app: &AppHandle) {
    crate::alerts::emit_all(app, CHANGED_EVENT, ());
}

async fn recover(me: &Me, data: &UserData) {
    let stale: Vec<String> = data
        .conn()
        .ok()
        .and_then(|c| {
            let mut stmt = c.prepare("SELECT id FROM collective_messages WHERE direction = 'in' AND state = 'processing'").ok()?;
            let rows = stmt.query_map([], |r| r.get::<_, String>(0)).ok()?;
            Some(rows.filter_map(Result::ok).collect())
        })
        .unwrap_or_default();
    for id in stale {
        let _ = talk::requeue(me, &id).await;
        if let Ok(conn) = data.conn() {
            let _ = threads::set_state(&conn, &id, "queued", None, crate::commands::now_ms());
        }
    }
}

async fn pull(app: &AppHandle, data: &Arc<UserData>) -> bool {
    let Some(state) = app.try_state::<AppState>() else { return false };
    let Ok(me) = Me::of(&state, data) else { return false };
    if !with_desk(&data.profile_id, |d| std::mem::replace(&mut d.recovered, true)) {
        recover(&me, data).await;
    }
    super::ratings::flush(&state, data).await;
    let local = super::load(&state, &data.profile_id);
    if local.specters_pending || local.blocks_pending || local.limits_pending {
        if let Ok(client) = super::client::Client::new() {
            let _ = super::presence::send_pending(&client, &super::client::Signer { id: &me.id, key: &me.key }, &state, data).await;
        }
    }
    let waiting = talk::inbox(&me).await.unwrap_or_default();
    let limits = limits(data);
    let now = crate::commands::now_ms();
    let held = std::sync::atomic::AtomicBool::new(false);
    let allowed = |peer: &str, session: Option<&str>| -> Option<bool> {
        let conn = data.conn().ok()?;
        if threads::tokens_this_hour(&conn, None, now).unwrap_or(0) >= limits.total_tokens {
            held.store(true, std::sync::atomic::Ordering::Relaxed);
            Some(true)
        } else if threads::tokens_this_hour(&conn, Some(peer), now).unwrap_or(0) >= limits.engram_tokens {
            held.store(true, std::sync::atomic::Ordering::Relaxed);
            Some(false)
        } else if session.is_some_and(|s| state.chat.is_running(s)) {
            Some(false)
        } else {
            None
        }
    };
    let owned = data.conn().ok().and_then(|c| threads::waiting_owner_turns(&c).ok()).unwrap_or_default();
    for turn in owned {
        if busy(&data.profile_id) >= CONCURRENT {
            break;
        }
        if with_desk(&data.profile_id, |d| d.running.contains_key(&turn.id)) {
            continue;
        }
        match allowed(&turn.peer, Some(&turn.session_id)) {
            Some(true) => break,
            Some(false) => continue,
            None => {}
        }
        let key = talk::profile(&me, &turn.peer).await.map(|p| p.public_key).unwrap_or_default();
        let stand_in = Incoming { id: turn.id.clone(), conversation: String::new(), from: turn.peer.clone(), from_key: key, name: String::new(), photo: None, specters: Vec::new(), price_micro: 0, bytes: 0, parts: 0, queued_at: now, started: true };
        with_desk(&data.profile_id, |d| d.running.insert(turn.id.clone(), stand_in));
        let app = app.clone();
        let data = Arc::clone(data);
        tauri::async_runtime::spawn(async move {
            if run_owner(&app, &data, &turn).await.is_err() {
                if let Ok(conn) = data.conn() {
                    let _ = threads::set_state(&conn, &turn.id, "queued", None, crate::commands::now_ms());
                }
                with_desk(&data.profile_id, |d| d.running.remove(&turn.id));
            }
        });
    }
    for incoming in waiting {
        if busy(&data.profile_id) >= CONCURRENT {
            break;
        }
        if with_desk(&data.profile_id, |d| d.running.contains_key(&incoming.id)) {
            continue;
        }
        if !serves(data, &incoming.from, &incoming.specters) {
            continue;
        }
        let session = data.conn().ok().and_then(|c| threads::thread(&c, "in", &incoming.from, &incoming.conversation).ok().flatten()).map(|t| t.session_id);
        let verdict = allowed(&incoming.from, session.as_deref());
        match verdict {
            Some(true) => break,
            Some(false) => continue,
            None => {}
        }
        match talk::claim(&me, &incoming.id).await {
            Ok(()) => {}
            Err(_) => continue,
        }
        with_desk(&data.profile_id, |d| d.running.insert(incoming.id.clone(), incoming.clone()));
        let app = app.clone();
        let data = Arc::clone(data);
        tauri::async_runtime::spawn(async move {
            if let Err(e) = begin(&app, &data, &incoming).await {
                eprintln!("collective incoming {}: {e}", incoming.id);
                if let Some(state) = app.try_state::<AppState>() {
                    if let Ok(me) = Me::of(&state, &data) {
                        let _ = talk::requeue(&me, &incoming.id).await;
                    }
                }
                with_desk(&data.profile_id, |d| {
                    d.asked.remove(&incoming.id);
                    d.running.remove(&incoming.id)
                });
            }
        });
    }
    held.load(std::sync::atomic::Ordering::Relaxed)
}

pub(crate) fn serves(data: &UserData, from: &str, selection: &[String]) -> bool {
    let Ok(conn) = data.conn() else { return false };
    let Ok(book) = crate::specters::load(&conn) else { return false };
    if book.paused || threads::blocked(&conn).map_or(true, |list| list.iter().any(|id| id == from)) {
        return false;
    }
    !selection.is_empty() && selection.iter().all(|id| book.get(id).is_some_and(|s| s.on && (s.everyone || s.people.iter().any(|p| p.id == from))))
}

async fn run_owner(app: &AppHandle, data: &Arc<UserData>, turn: &threads::OwnerTurn) -> AppResult<()> {
    let state = app.state::<AppState>();
    threads::set_state(&*data.conn()?, &turn.id, "processing", None, crate::commands::now_ms())?;
    emit(app);
    let text = turn.payload.get("text").and_then(Value::as_str).unwrap_or("…").to_string();
    let files: Vec<String> = turn.payload.get("files").and_then(Value::as_array).map(|l| l.iter().filter_map(Value::as_str).map(str::to_string).collect()).unwrap_or_default();
    let origin = turn.payload.get("origin").cloned();
    threads::set_asked(&*data.conn()?, &turn.id, &text)?;
    let sent = crate::commands::chat::send_as(app, &state, Arc::clone(data), turn.session_id.clone(), text, files, None, origin).await?;
    threads::set_chat_message(&*data.conn()?, &turn.id, &sent.assistant.id, crate::commands::now_ms())
}

pub async fn start_owner_turn(app: &AppHandle, data: &Arc<UserData>, session: &str, specters: Vec<String>, origin: Origin, payload: Value) -> Result<(), super::client::Fail> {
    let state = app.state::<AppState>();
    let me = Me::of(&state, data)?;
    let thread = threads::thread_of_session(&*data.conn()?, session)?.filter(|t| t.direction == "in").ok_or_else(|| super::client::Fail::App(crate::error::AppError::Validation(crate::t!("core.collective.talk.unreachable"))))?;
    let id = talk::new_id();
    let kind = match origin {
        Origin::Trigger { .. } => "trigger",
        Origin::Work => "work",
    };
    let chain = match origin {
        Origin::Trigger { .. } => id.clone(),
        Origin::Work => threads::chain_of_session(&*data.conn()?, session)?.unwrap_or_else(|| id.clone()),
    };
    let begun = talk::begin(&me, &Begin { id: id.clone(), conversation: thread.conversation.clone(), caller: thread.peer.clone(), specters: specters.clone(), origin }).await?;
    {
        let conn = data.conn()?;
        let now = crate::commands::now_ms();
        threads::track(&conn, NewTracked { id: &id, direction: "in", peer: &thread.peer, conversation: &thread.conversation, session_id: session, chat_message: None, specters: &specters, price_micro: begun.price_micro, state: "queued" }, now)?;
        threads::set_owner_turn(&conn, &id, kind, &payload)?;
        threads::set_chain(&conn, &id, &chain)?;
    }
    emit(app);
    kick(app, Arc::clone(data));
    Ok(())
}

pub async fn extra(app: &AppHandle, data: &Arc<UserData>, session: &str, text: &str) -> Option<AppResult<()>> {
    let thread = data.conn().ok().and_then(|c| threads::thread_of_session(&c, session).ok().flatten()).filter(|t| t.direction == "in")?;
    let current = data.conn().ok().and_then(|c| threads::tracked_in(&c, session).ok()).and_then(|all| all.into_iter().rev().find(|t| t.direction == "in" && t.state == "processing"));
    let Some(current) = current else { return Some(Err(crate::error::AppError::Validation(crate::t!("core.collective.talk.extra_outside")))) };
    let state = app.state::<AppState>();
    let sent = async {
        let me = Me::of(&state, data)?;
        let key = match with_desk(&data.profile_id, |d| d.running.get(&current.id).map(|i| i.from_key.clone())).filter(|k| !k.is_empty()) {
            Some(key) => key,
            None => talk::profile(&me, &thread.peer).await.map_err(talk::failure)?.public_key,
        };
        talk::reply(&me, &current.id, &key, &Letter::text(text.to_string())).await.map_err(|fail| match talk::code_of(&fail) {
            Some(collective_protocol::ErrorCode::InsufficientBalance) => crate::error::AppError::Validation(crate::t!("core.collective.talk.extra_balance")),
            _ => talk::failure(fail),
        })
    }
    .await;
    Some(sent)
}

pub async fn wake(app: &AppHandle, data: &Arc<UserData>, session: &str, text: String, files: Vec<String>, origin: Value) -> Option<AppResult<()>> {
    let thread = data.conn().ok().and_then(|c| threads::thread_of_session(&c, session).ok().flatten()).filter(|t| t.direction == "in")?;
    let state = app.state::<AppState>();
    let spent = data.conn().ok().and_then(|c| threads::chain_of_session(&c, session).ok().flatten().map(|chain| threads::chain_tokens(&c, &chain).unwrap_or(0))).unwrap_or(0);
    if spent >= limits(data).engram_tokens {
        return Some(keep_for_later(app, &state, data, &thread, &text, &files, &origin).await);
    }
    let payload = json!({ "text": text, "files": files, "origin": origin });
    Some(start_owner_turn(app, data, session, thread.specters.clone(), Origin::Work, payload).await.map_err(talk::failure))
}

async fn keep_for_later(app: &AppHandle, state: &AppState, data: &Arc<UserData>, thread: &Thread, text: &str, files: &[String], origin: &Value) -> AppResult<()> {
    {
        let (mut stored, _) = crate::chat::prepare_turn(data, &thread.session_id, text, files, None)?;
        stored["origin"] = origin.clone();
        let conn = data.conn()?;
        let now = crate::commands::now_ms();
        let kept = crate::chat::store::insert_message(&conn, crate::chat::store::NewMessage { session_id: &thread.session_id, role: "user", content: &stored, status: "done", parent_session: None, model: None, provider: None, now })?;
        crate::chat::store::touch_session(&conn, &thread.session_id, now)?;
        crate::chat::emit(app, &data.profile_id, &kept);
    }
    let me = Me::of(state, data)?;
    let id = talk::new_id();
    talk::begin(&me, &Begin { id: id.clone(), conversation: thread.conversation.clone(), caller: thread.peer.clone(), specters: thread.specters.clone(), origin: Origin::Work }).await.map_err(talk::failure)?;
    let key = talk::profile(&me, &thread.peer).await.map_err(talk::failure)?.public_key;
    let sent = talk::reply(&me, &id, &key, &Letter::text(crate::t!("core.collective.talk.chain_full"))).await.is_ok();
    talk::finish(&me, &id, sent).await.map_err(talk::failure)?;
    Ok(())
}

fn session_for(data: &UserData, incoming: &Incoming, now: i64) -> AppResult<Thread> {
    let conn = data.conn()?;
    threads::remember(&conn, &incoming.from, &incoming.name, incoming.photo.as_deref(), now)?;
    if let Some(thread) = threads::thread(&conn, "in", &incoming.from, &incoming.conversation)? {
        threads::set_specters(&conn, &thread.session_id, &incoming.specters)?;
        return Ok(Thread { specters: incoming.specters.clone(), ..thread });
    }
    let title: String = if incoming.name.trim().is_empty() { incoming.from.chars().take(12).collect() } else { incoming.name.chars().take(200).collect() };
    let session = crate::chat::store::create_session(&conn, &title, now)?;
    crate::agent::set_session_speaker(&conn, &session.id, Some(&incoming.from), true, now)?;
    let thread = Thread { direction: "in".into(), peer: incoming.from.clone(), conversation: incoming.conversation.clone(), kind: "in".into(), session_id: session.id, specters: incoming.specters.clone(), created_at: now };
    threads::add_thread(&conn, &thread)?;
    Ok(thread)
}

async fn begin(app: &AppHandle, data: &Arc<UserData>, incoming: &Incoming) -> AppResult<()> {
    let state = app.state::<AppState>();
    let me = Me::of(&state, data)?;
    let letter = match talk::read(&me, incoming).await {
        Ok(letter) => letter,
        Err(_) => {
            let _ = talk::finish(&me, &incoming.id, false).await;
            with_desk(&data.profile_id, |d| {
                    d.asked.remove(&incoming.id);
                    d.running.remove(&incoming.id)
                });
            return Ok(());
        }
    };
    let now = crate::commands::now_ms();
    if letter.seal(&incoming.id, &incoming.from_key) == super::letters::Seal::Invalid {
        let _ = talk::finish(&me, &incoming.id, false).await;
        with_desk(&data.profile_id, |d| {
            d.asked.remove(&incoming.id);
            d.running.remove(&incoming.id)
        });
        let thread = session_for(data, incoming, now)?;
        let name = if incoming.name.trim().is_empty() { incoming.from.chars().take(12).collect() } else { incoming.name.clone() };
        super::outgoing::notice_in(app, data, &thread.session_id, &incoming.from, &incoming.id, &crate::t!("core.collective.talk.invalid_message", name = name))?;
        emit(app);
        return Ok(());
    }
    threads::keep_letter(&*data.conn()?, &incoming.id, &incoming.id, &incoming.from, &letter, now)?;
    let thread = session_for(data, incoming, now)?;
    {
        let conn = data.conn()?;
        threads::track(&conn, NewTracked { id: &incoming.id, direction: "in", peer: &incoming.from, conversation: &incoming.conversation, session_id: &thread.session_id, chat_message: None, specters: &incoming.specters, price_micro: incoming.price_micro, state: "processing" }, now)?;
        threads::set_chain(&conn, &incoming.id, &incoming.id)?;
        threads::set_state(&conn, &incoming.id, "processing", None, now)?;
        threads::set_asked(&conn, &incoming.id, &letter.head.text)?;
    }
    emit(app);
    let files = super::cards::stage(data, &thread.session_id, &letter).await;
    with_desk(&data.profile_id, |d| d.asked.insert(incoming.id.clone(), (letter.head.voice, letter.head.face)));
    let mut text = letter.head.text.clone();
    if text.trim().is_empty() && files.is_empty() {
        text = "…".into();
    }
    let standing = super::ratings::caller(&state, data, &incoming.from).await.flatten();
    let origin = json!({ "kind": "collective", "from": incoming.from, "name": incoming.name, "message": incoming.id, "specters": incoming.specters, "price_micro": incoming.price_micro, "standing": standing });
    let sent = crate::commands::chat::send_as(app, &state, Arc::clone(data), thread.session_id.clone(), text, files, None, Some(origin)).await?;
    threads::set_chat_message(&*data.conn()?, &incoming.id, &sent.assistant.id, crate::commands::now_ms())?;
    Ok(())
}

fn reply_letter(content: &Value) -> Letter {
    let text = content
        .get("blocks")
        .and_then(Value::as_array)
        .map(|blocks| blocks.iter().filter(|b| b.get("type") == Some(&json!("text"))).filter_map(|b| b.get("text").and_then(Value::as_str)).map(str::trim).filter(|t| !t.is_empty()).collect::<Vec<_>>().join("\n\n"))
        .unwrap_or_default();
    Letter::text(text)
}

pub(crate) fn tokens_of(usage: Option<&Value>) -> i64 {
    let Some(usage) = usage else { return 0 };
    let n = |keys: &[&str]| keys.iter().filter_map(|k| usage.get(*k).and_then(Value::as_i64)).sum::<i64>();
    crate::chat::counted(n(&["inputTokens", "input_tokens"]), n(&["cachedTokens"]), n(&["outputTokens", "output_tokens"]))
}

pub fn count(data: &UserData, session: &str, tokens: i64) {
    if tokens <= 0 {
        return;
    }
    let Ok(conn) = data.conn() else { return };
    if let Ok(Some(thread)) = threads::thread_of_session(&conn, session) {
        if thread.direction == "in" {
            let _ = threads::add_tokens(&conn, &thread.peer, tokens, crate::commands::now_ms());
            let _ = threads::add_chain_tokens(&conn, session, tokens);
        }
    }
}

pub fn count_usage(data: &UserData, session: &str, usage: Option<&Value>) {
    count(data, session, tokens_of(usage));
}

pub fn after_turn(app: &AppHandle, data: &Arc<UserData>, message: &crate::chat::store::Message) {
    let Ok(conn) = data.conn() else { return };
    let Ok(Some(tracked)) = threads::tracked_by_chat(&conn, &message.id) else { return };
    if tracked.direction != "in" || tracked.state != "processing" {
        return;
    }
    drop(conn);
    let app = app.clone();
    let data = Arc::clone(data);
    let message = message.clone();
    tauri::async_runtime::spawn(async move {
        deliver(&app, &data, &tracked, &message).await;
        with_desk(&data.profile_id, |d| d.running.remove(&tracked.id));
        emit(&app);
        kick(&app, data);
    });
}

async fn deliver(app: &AppHandle, data: &Arc<UserData>, tracked: &threads::Tracked, message: &crate::chat::store::Message) {
    let Some(state) = app.try_state::<AppState>() else { return };
    let Ok(me) = Me::of(&state, data) else { return };
    let now = crate::commands::now_ms();
    if message.status == "error" {
        let _ = talk::requeue(&me, &tracked.id).await;
        if let Ok(conn) = data.conn() {
            let _ = conn.execute("DELETE FROM chat_messages WHERE session_id = ?1 AND seq IN (?2, ?2 - 1)", params![message.session_id, message.seq]);
            let _ = threads::set_state(&conn, &tracked.id, "queued", None, now);
        }
        return;
    }
    let caller_key = with_desk(&data.profile_id, |d| d.running.get(&tracked.id).map(|i| i.from_key.clone()));
    let mut letter = reply_letter(&message.content);
    letter.head.usage = message.usage.clone();
    let left_out = super::cards::pack(data, &message.session_id, &super::cards::made_in(&message.content), &mut letter).unwrap_or_default();
    if !left_out.is_empty() {
        letter.head.text = format!("{}\n\n{}", letter.head.text, crate::t!("ai.chat.collective_left_out", names = left_out.join(", "))).trim().to_string();
    }
    let silent = crate::chat::is_silent(&message.content) || (letter.head.text.trim().is_empty() && letter.files.is_empty());
    let (voice, face) = with_desk(&data.profile_id, |d| d.asked.remove(&tracked.id)).unwrap_or((false, false));
    if !silent && !letter.head.text.trim().is_empty() && (voice || face) {
        let owner = crate::commands::common::persona_of(&state, &data.profile_id).map(|p| p.name).unwrap_or_default();
        let name = super::cards::clip_name(&owner, &letter.head.text, crate::commands::now_ms());
        let (shared, id) = (Arc::clone(data), message.id.clone());
        let app = app.clone();
        let made = tauri::async_runtime::spawn_blocking(move || super::cards::clip(&app, &shared, &id, &name, voice, face)).await.ok().flatten();
        if let Some(clip) = made {
            let _ = super::cards::pack_clip(&mut letter, &clip);
        }
    }
    let sent = if silent {
        false
    } else {
        match caller_key {
            Some(key) => talk::reply(&me, &tracked.id, &key, &letter).await.is_ok(),
            None => false,
        }
    };
    let finished = talk::finish(&me, &tracked.id, sent).await;
    if let Ok(conn) = data.conn() {
        let state = if finished.as_ref().is_err_and(|e| talk::code_of(e) != Some(ErrorCode::NotPermitted)) { "processing" } else { "answered" };
        let _ = threads::set_state(&conn, &tracked.id, state, (!sent).then_some("silent"), now);
        if sent && finished.is_ok() && threads::add_answered(&conn, &tracked.id, &letter.head.text).is_ok() {
            super::ratings::spawn_judged(app, data, &tracked.id, collective_protocol::ratings::Side::Provider, super::ratings::BY_CLONE);
        }
    }
}

