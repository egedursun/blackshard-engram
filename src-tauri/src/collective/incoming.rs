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
const ENGINE_LIMIT: &str = "collective.engine_limit";
const RETRY_FIRST_MS: i64 = 5_000;
const LIMIT_FIRST_MS: i64 = 60_000;
const RETRY_MAX_MS: i64 = 30 * 60_000;
const RESET_GRACE_MS: i64 = 60_000;

/// The model this copy answers with reached its usage limit. Until `until`, no message is claimed
/// and no engine is started for the Collective; the messages wait in the inbox on the server.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct EngineLimit {
    pub until: i64,
    pub reset_known: bool,
    pub engine: String,
    pub since: i64,
}

pub fn engine_limit(data: &UserData) -> Option<EngineLimit> {
    let raw = data.conn().ok().and_then(|c| crate::db::get_setting(&c, ENGINE_LIMIT).ok().flatten())?;
    serde_json::from_str(&raw).ok()
}

/// Whether incoming messages are held because the model reached its usage limit.
pub fn limited(data: &UserData, now: i64) -> bool {
    engine_limit(data).is_some_and(|l| l.until > now)
}

fn keep_engine_limit(data: &UserData, limit: Option<&EngineLimit>) {
    let Ok(conn) = data.conn() else { return };
    let kept = match limit {
        Some(limit) => crate::db::set_setting(&conn, ENGINE_LIMIT, &serde_json::to_string(limit).unwrap_or_default()),
        None => crate::db::delete_setting(&conn, ENGINE_LIMIT),
    };
    crate::noted::kept("collective_engine_limit", kept);
}

/// The wait before trying again after `tries` failures in a row: doubling from `first`, never past half an hour.
pub fn backoff(first: i64, tries: u32) -> i64 {
    first.saturating_mul(1_i64 << tries.saturating_sub(1).min(20)).min(RETRY_MAX_MS)
}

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
    retry_at: i64,
    failures: HashMap<String, (u32, i64)>,
    limit_streak: u32,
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

pub fn kick<R: tauri::Runtime>(app: &AppHandle<R>, data: Arc<UserData>) {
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
            if crate::kept::step("collective_incoming", &data.profile_id, pull(&app, &data)).await.unwrap_or(false) {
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

fn wake_next_hour<R: tauri::Runtime>(app: &AppHandle<R>, data: &Arc<UserData>) {
    let next = (threads::hour_of(crate::commands::now_ms()) + 1) * 3_600_000;
    if !with_desk(&data.profile_id, |d| std::mem::replace(&mut d.wake_at, next) != next) {
        return;
    }
    let (app, profile, data) = (app.clone(), data.profile_id.clone(), Arc::downgrade(data));
    tauri::async_runtime::spawn(async move {
        let wait = (next - crate::commands::now_ms()).max(0) as u64 + 1_000;
        tokio::time::sleep(std::time::Duration::from_millis(wait)).await;
        let Some(data) = data.upgrade() else { return };
        if with_desk(&profile, |d| d.wake_at == next) {
            kick(&app, data);
        }
    });
}

/// Pulls again at `at`; one timer per profile, the earliest wins.
fn retry_at<R: tauri::Runtime>(app: &AppHandle<R>, data: &Arc<UserData>, at: i64) {
    let now = crate::commands::now_ms();
    let schedule = with_desk(&data.profile_id, |d| {
        if d.retry_at > now && d.retry_at <= at {
            return false;
        }
        d.retry_at = at;
        true
    });
    if !schedule {
        return;
    }
    let (app, profile, data) = (app.clone(), data.profile_id.clone(), Arc::downgrade(data));
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis((at - now).max(0) as u64 + 50)).await;
        let Some(data) = data.upgrade() else { return };
        let due = with_desk(&profile, |d| {
            let due = d.retry_at == at;
            if due {
                d.retry_at = 0;
            }
            due
        });
        if due {
            kick(&app, data);
        }
    });
}

/// A message or owner turn that failed waits before it is tried again, longer each time.
fn failed<R: tauri::Runtime>(app: &AppHandle<R>, data: &Arc<UserData>, id: &str) {
    let now = crate::commands::now_ms();
    let at = with_desk(&data.profile_id, |d| {
        let entry = d.failures.entry(id.to_string()).or_insert((0, 0));
        entry.0 = entry.0.saturating_add(1);
        entry.1 = now + backoff(RETRY_FIRST_MS, entry.0);
        entry.1
    });
    retry_at(app, data, at);
}

fn waiting_after_failure(profile: &str, id: &str, now: i64) -> Option<i64> {
    with_desk(profile, |d| d.failures.get(id).map(|f| f.1)).filter(|at| *at > now)
}

/// The model reached its usage limit: hold every incoming message until the engine says the limit
/// lifts (a minute after, to be safe), or, when it doesn't say, for a wait that doubles each time
/// the limit is still there. The copy reports itself offline meanwhile, so callers see it can't answer.
fn hold_for_limit<R: tauri::Runtime>(app: &AppHandle<R>, data: &Arc<UserData>, message: &crate::chat::store::Message, now: i64) {
    let streak = with_desk(&data.profile_id, |d| {
        d.limit_streak = d.limit_streak.saturating_add(1);
        d.limit_streak
    });
    let reset = message.content.get("limitUntil").and_then(Value::as_i64).filter(|at| *at > now);
    let until = reset.map(|at| at + RESET_GRACE_MS).unwrap_or_else(|| now + backoff(LIMIT_FIRST_MS, streak));
    let engine = message.provider.clone().unwrap_or_default();
    keep_engine_limit(data, Some(&EngineLimit { until, reset_known: reset.is_some(), engine, since: now }));
    crate::logs::line("collective_engine_limit", &[("wait_s", json!((until - now) / 1000)), ("reset_known", json!(reset.is_some()))]);
    super::online::recheck(&data.profile_id);
    retry_at(app, data, until);
}

fn emit<R: tauri::Runtime>(app: &AppHandle<R>, profile: &str) {
    crate::alerts::emit_for(app, profile, CHANGED_EVENT, ());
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

async fn pull<R: tauri::Runtime>(app: &AppHandle<R>, data: &Arc<UserData>) -> bool {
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
    if !local.dropped_pending.is_empty() {
        super::outgoing::flush_dropped(&state, data).await;
        super::offers::kick(app, Arc::clone(data));
    }
    super::offers::flush_deliveries(app, &state, data).await;
    let waiting = talk::inbox(&me).await.unwrap_or_default();
    if waiting.iter().any(|m| m.offer.is_some()) || data.conn().is_ok_and(|c| super::offers::any_live(&c)) {
        super::offers::kick(app, Arc::clone(data));
    }
    let limits = limits(data);
    let now = crate::commands::now_ms();
    if let Some(limit) = engine_limit(data) {
        if limit.until > now {
            retry_at(app, data, limit.until);
            return false;
        }
        keep_engine_limit(data, None);
        super::online::recheck(&data.profile_id);
        emit(app, &data.profile_id);
    }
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
        if let Some(at) = waiting_after_failure(&data.profile_id, &turn.id, now) {
            retry_at(app, data, at);
            continue;
        }
        match allowed(&turn.peer, Some(&turn.session_id)) {
            Some(true) => break,
            Some(false) => continue,
            None => {}
        }
        let key = talk::profile(&me, &turn.peer).await.map(|p| p.public_key).unwrap_or_default();
        let stand_in = Incoming { id: turn.id.clone(), conversation: String::new(), from: turn.peer.clone(), from_key: key, name: String::new(), photo: None, specters: Vec::new(), price_micro: 0, bytes: 0, parts: 0, queued_at: now, started: true, offer: None, follows: None, sent_by: Default::default() };
        with_desk(&data.profile_id, |d| d.running.insert(turn.id.clone(), stand_in));
        let app = app.clone();
        let data = Arc::clone(data);
        tauri::async_runtime::spawn(async move {
            if crate::kept::run("collective_owner_turn", &data.profile_id, run_owner(&app, &data, &turn)).await.is_err() {
                if let Ok(conn) = data.conn() {
                    let _ = threads::set_state(&conn, &turn.id, "queued", None, crate::commands::now_ms());
                }
                with_desk(&data.profile_id, |d| d.running.remove(&turn.id));
                failed(&app, &data, &turn.id);
            }
        });
    }
    for incoming in waiting {
        if incoming.follows.is_some() {
            continue;
        }
        if busy(&data.profile_id) >= CONCURRENT {
            break;
        }
        if with_desk(&data.profile_id, |d| d.running.contains_key(&incoming.id)) {
            continue;
        }
        if !serves(data, &incoming.from, &incoming.specters) {
            continue;
        }
        if let Some(at) = waiting_after_failure(&data.profile_id, &incoming.id, now) {
            retry_at(app, data, at);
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
            if let Err(e) = crate::kept::run("collective_incoming_turn", &data.profile_id, begin(&app, &data, &incoming)).await {
                crate::logs::line("collective_incoming_failed", &[("kind", crate::noted::Kind::kind(&e).into())]);
                if let Some(state) = app.try_state::<AppState>() {
                    if let Ok(me) = Me::of(&state, &data) {
                        let _ = talk::requeue(&me, &incoming.id).await;
                    }
                }
                with_desk(&data.profile_id, |d| {
                    d.asked.remove(&incoming.id);
                    d.running.remove(&incoming.id)
                });
                failed(&app, &data, &incoming.id);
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

async fn run_owner<R: tauri::Runtime>(app: &AppHandle<R>, data: &Arc<UserData>, turn: &threads::OwnerTurn) -> AppResult<()> {
    let state = app.state::<AppState>();
    threads::set_state(&*data.conn()?, &turn.id, "processing", None, crate::commands::now_ms())?;
    emit(app, &data.profile_id);
    let text = turn.payload.get("text").and_then(Value::as_str).unwrap_or("…").to_string();
    let files: Vec<String> = turn.payload.get("files").and_then(Value::as_array).map(|l| l.iter().filter_map(Value::as_str).map(str::to_string).collect()).unwrap_or_default();
    let origin = turn.payload.get("origin").cloned();
    threads::set_asked(&*data.conn()?, &turn.id, &text)?;
    let sent = super::turns::send(app, &state, Arc::clone(data), turn.session_id.clone(), text, files, origin).await?;
    threads::set_chat_message(&*data.conn()?, &turn.id, &sent, crate::commands::now_ms())
}

pub async fn start_owner_turn<R: tauri::Runtime>(app: &AppHandle<R>, data: &Arc<UserData>, session: &str, specters: Vec<String>, origin: Origin, payload: Value, chain: Option<String>) -> Result<(), super::client::Fail> {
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
        Origin::Work => match chain {
            Some(chain) => chain,
            None => threads::chain_of_session(&*data.conn()?, session)?.unwrap_or_else(|| id.clone()),
        },
    };
    let begun = talk::begin(&me, &Begin { id: id.clone(), conversation: thread.conversation.clone(), caller: thread.peer.clone(), specters: specters.clone(), origin }).await?;
    {
        let conn = data.conn()?;
        let now = crate::commands::now_ms();
        threads::track(&conn, NewTracked { id: &id, direction: "in", peer: &thread.peer, conversation: &thread.conversation, session_id: session, chat_message: None, specters: &specters, price_micro: begun.price_micro, state: "queued" }, now)?;
        threads::set_owner_turn(&conn, &id, kind, &payload)?;
        threads::set_chain(&conn, &id, &chain)?;
    }
    emit(app, &data.profile_id);
    kick(app, Arc::clone(data));
    Ok(())
}

pub async fn extra<R: tauri::Runtime>(app: &AppHandle<R>, data: &Arc<UserData>, session: &str, text: &str) -> Option<AppResult<()>> {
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
        talk::reply(&me, &current.id, &key, &Letter::text(text.to_string())).await.map(|_| ()).map_err(|fail| match talk::code_of(&fail) {
            Some(collective_protocol::ErrorCode::InsufficientBalance) => crate::error::AppError::Validation(crate::t!("core.collective.talk.extra_balance")),
            _ => talk::failure(fail),
        })
    }
    .await;
    Some(sent)
}

pub async fn wake<R: tauri::Runtime>(app: &AppHandle<R>, data: &Arc<UserData>, session: &str, text: String, files: Vec<String>, origin: Value, chain: Option<String>) -> Option<AppResult<()>> {
    let thread = data.conn().ok().and_then(|c| threads::thread_of_session(&c, session).ok().flatten()).filter(|t| t.direction == "in")?;
    let state = app.state::<AppState>();
    let chain = chain.filter(|c| !c.is_empty()).or_else(|| data.conn().ok().and_then(|c| threads::chain_of_session(&c, session).ok().flatten()));
    if let Some(chain) = chain.as_deref() {
        let (ended, spent) = data.conn().ok().map(|c| (threads::chain_ended(&c, chain), if threads::chain_capped(&c, chain) { threads::chain_tokens(&c, chain).unwrap_or(0) } else { 0 })).unwrap_or((false, 0));
        if ended {
            return Some(keep_quietly(app, data, &thread, &text, &files, &origin));
        }
        if spent >= limits(data).engram_tokens {
            return Some(keep_for_later(app, &state, data, &thread, &text, &files, &origin).await);
        }
    }
    let payload = json!({ "text": text, "files": files, "origin": origin });
    Some(start_owner_turn(app, data, session, thread.specters.clone(), Origin::Work, payload, chain).await.map_err(talk::failure))
}

fn keep_quietly<R: tauri::Runtime>(app: &AppHandle<R>, data: &Arc<UserData>, thread: &Thread, text: &str, files: &[String], origin: &Value) -> AppResult<()> {
    let (mut stored, _) = crate::chat::prepare_turn(data, &thread.session_id, text, files, None)?;
    stored["origin"] = origin.clone();
    let conn = data.conn()?;
    let now = crate::commands::now_ms();
    let kept = crate::chat::store::insert_message(&conn, crate::chat::store::NewMessage { session_id: &thread.session_id, role: "user", content: &stored, status: "done", parent_session: None, model: None, provider: None, now })?;
    crate::chat::store::touch_session(&conn, &thread.session_id, now)?;
    crate::chat::emit(app, &data.profile_id, &kept);
    Ok(())
}

async fn keep_for_later<R: tauri::Runtime>(app: &AppHandle<R>, state: &AppState, data: &Arc<UserData>, thread: &Thread, text: &str, files: &[String], origin: &Value) -> AppResult<()> {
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
        threads::set_sent_by(&conn, &thread.session_id, incoming.sent_by)?;
        return Ok(Thread { specters: incoming.specters.clone(), ..thread });
    }
    let title: String = if incoming.name.trim().is_empty() { incoming.from.chars().take(12).collect() } else { incoming.name.chars().take(200).collect() };
    let session = crate::chat::store::create_session(&conn, &title, now)?;
    crate::agent::set_session_speaker(&conn, &session.id, Some(&incoming.from), true, now)?;
    let thread = Thread { direction: "in".into(), peer: incoming.from.clone(), conversation: incoming.conversation.clone(), kind: "in".into(), session_id: session.id, specters: incoming.specters.clone(), created_at: now };
    threads::add_thread(&conn, &thread)?;
    threads::set_sent_by(&conn, &thread.session_id, incoming.sent_by)?;
    Ok(thread)
}

async fn begin_offer<R: tauri::Runtime>(app: &AppHandle<R>, data: &Arc<UserData>, incoming: &Incoming, offer: &str) -> AppResult<()> {
    let state = app.state::<AppState>();
    let kept = match super::offers::refresh(app, data, offer).await {
        Ok(Some(kept)) => Some(kept),
        _ => super::offers::get(&*data.conn()?, offer)?,
    };
    let now = crate::commands::now_ms();
    let thread = session_for(data, incoming, now)?;
    let spec = kept.as_ref().and_then(|k| k.spec.clone()).filter(|s| !s.trim().is_empty()).unwrap_or_else(|| crate::t!("ai.chat.collective_offer_spec_missing"));
    {
        let conn = data.conn()?;
        threads::track(&conn, NewTracked { id: &incoming.id, direction: "in", peer: &incoming.from, conversation: &incoming.conversation, session_id: &thread.session_id, chat_message: None, specters: &incoming.specters, price_micro: incoming.price_micro, state: "processing" }, now)?;
        threads::set_chain(&conn, &incoming.id, &incoming.id)?;
        threads::set_offer(&conn, &incoming.id, offer)?;
        threads::set_state(&conn, &incoming.id, "processing", None, now)?;
        threads::set_asked(&conn, &incoming.id, &spec)?;
        super::offers::set_session(&conn, offer, &thread.session_id)?;
    }
    emit(app, &data.profile_id);
    with_desk(&data.profile_id, |d| d.asked.insert(incoming.id.clone(), (false, false)));
    super::offers::refresh_credit_usd(data).await;
    let standing = super::ratings::caller(&state, data, &incoming.from).await.flatten();
    let price = kept.as_ref().map(|k| k.price_micro).unwrap_or(0);
    let deadline = kept.as_ref().and_then(|k| k.deadline_at);
    let origin = json!({ "kind": "collective", "from": incoming.from, "name": incoming.name, "message": incoming.id, "specters": incoming.specters, "price_micro": incoming.price_micro, "standing": standing, "offer": { "id": offer, "price_micro": price, "deadline_at": deadline, "delivery_hours": kept.as_ref().map(|k| k.delivery_hours) } });
    let sent = super::turns::send(app, &state, Arc::clone(data), thread.session_id.clone(), spec, Vec::new(), Some(origin)).await?;
    threads::set_chat_message(&*data.conn()?, &incoming.id, &sent, crate::commands::now_ms())?;
    Ok(())
}

async fn begin<R: tauri::Runtime>(app: &AppHandle<R>, data: &Arc<UserData>, incoming: &Incoming) -> AppResult<()> {
    if let Some(offer) = incoming.offer.as_deref().filter(|o| collective_protocol::conversations::is_hex_id(o)) {
        return begin_offer(app, data, incoming, offer).await;
    }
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
        emit(app, &data.profile_id);
        return Ok(());
    }
    let pieces = match letter.head.room.as_ref() {
        Some(room) => match super::rooms::pieces_of(&me, room, &incoming.from_key).await {
            Ok(pieces) if room.pieces.iter().zip(&pieces).all(|(id, piece)| piece.seal(id, &incoming.from_key) != super::letters::Seal::Invalid && piece.head.piece_of.as_deref() == Some(incoming.id.as_str())) => pieces,
            _ => {
                let _ = talk::finish(&me, &incoming.id, false).await;
                with_desk(&data.profile_id, |d| {
                    d.asked.remove(&incoming.id);
                    d.running.remove(&incoming.id)
                });
                return Ok(());
            }
        },
        None => Vec::new(),
    };
    threads::keep_letter(&*data.conn()?, &incoming.id, &incoming.id, &incoming.from, &letter, now)?;
    let thread = session_for(data, incoming, now)?;
    let (letter, transcript) = super::rooms::own_and_heard(letter, pieces);
    {
        let conn = data.conn()?;
        threads::track(&conn, NewTracked { id: &incoming.id, direction: "in", peer: &incoming.from, conversation: &incoming.conversation, session_id: &thread.session_id, chat_message: None, specters: &incoming.specters, price_micro: incoming.price_micro, state: "processing" }, now)?;
        threads::set_chain(&conn, &incoming.id, &incoming.id)?;
        threads::set_state(&conn, &incoming.id, "processing", None, now)?;
        threads::set_asked(&conn, &incoming.id, &letter.head.text)?;
    }
    emit(app, &data.profile_id);
    let mut files = super::cards::stage(data, &thread.session_id, &letter).await;
    with_desk(&data.profile_id, |d| d.asked.insert(incoming.id.clone(), (letter.head.voice, letter.head.face)));
    let mut text = letter.head.text.clone();
    if text.trim().is_empty() && files.is_empty() {
        text = "…".into();
    }
    let standing = super::ratings::caller(&state, data, &incoming.from).await.flatten();
    if super::offers::incoming_offers_on(data, &crate::agent::Viewer { session: Some(thread.session_id.clone()), specters: Some(incoming.specters.clone()), ..Default::default() }).is_some() {
        super::offers::refresh_credit_usd(data).await;
    }
    let mut origin = json!({ "kind": "collective", "from": incoming.from, "name": incoming.name, "message": incoming.id, "specters": incoming.specters, "price_micro": incoming.price_micro, "standing": standing });
    if let Some(room) = letter.head.room.as_ref() {
        let heard = super::rooms::stage_all(data, &thread.session_id, transcript).await;
        origin["room"] = super::rooms::origin_of(room, &data.profile_id, &incoming.from, &incoming.name, &heard);
        files.extend(heard.into_iter().flatten().map(|(id, _)| id));
        super::rooms::seen_in(&*data.conn()?, &room.id, &incoming.from, &thread.session_id, &room.people, crate::commands::now_ms())?;
    }
    let sent = super::turns::send(app, &state, Arc::clone(data), thread.session_id.clone(), text, files, Some(origin)).await?;
    threads::set_chat_message(&*data.conn()?, &incoming.id, &sent, crate::commands::now_ms())?;
    Ok(())
}

fn offer_letters(data: &UserData, content: &Value) -> Vec<collective_protocol::offers::OfferLetter> {
    let Ok(conn) = data.conn() else { return Vec::new() };
    super::offers::made_in(content).iter().filter_map(|id| super::offers::get(&conn, id).ok().flatten()).filter(|k| k.state == collective_protocol::offers::OfferState::Open).filter_map(|k| k.letter()).collect()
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
            crate::noted::kept("collective_tokens", threads::add_tokens(&conn, &thread.peer, tokens, crate::commands::now_ms()));
            crate::noted::kept("collective_chain_tokens", threads::add_chain_tokens(&conn, session, tokens));
        }
    }
}

pub fn count_usage(data: &UserData, session: &str, usage: Option<&Value>) {
    count(data, session, tokens_of(usage));
}

pub fn after_turn<R: tauri::Runtime>(app: &AppHandle<R>, data: &Arc<UserData>, message: &crate::chat::store::Message) {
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
        emit(&app, &data.profile_id);
        kick(&app, data);
    });
}

async fn deliver<R: tauri::Runtime>(app: &AppHandle<R>, data: &Arc<UserData>, tracked: &threads::Tracked, message: &crate::chat::store::Message) {
    let Some(state) = app.try_state::<AppState>() else { return };
    let Ok(me) = Me::of(&state, data) else { return };
    let now = crate::commands::now_ms();
    if message.status == "error" {
        let _ = talk::requeue(&me, &tracked.id).await;
        if let Ok(conn) = data.conn() {
            crate::noted::kept("collective_failed_turn_rows", conn.execute("DELETE FROM chat_messages WHERE session_id = ?1 AND seq IN (?2, ?2 - 1)", params![message.session_id, message.seq]));
            crate::noted::kept("collective_thread_state", threads::set_state(&conn, &tracked.id, "queued", None, now));
        }
        if message.content.get("issue").and_then(Value::as_str) == Some("limit") {
            hold_for_limit(app, data, message, now);
        } else {
            failed(app, data, &tracked.id);
        }
        return;
    }
    with_desk(&data.profile_id, |d| {
        d.failures.remove(&tracked.id);
        d.limit_streak = 0;
    });
    let caller_key = with_desk(&data.profile_id, |d| d.running.get(&tracked.id).map(|i| i.from_key.clone()));
    let mut letter = reply_letter(&message.content);
    letter.head.usage = message.usage.clone();
    let left_out = super::cards::pack(data, &message.session_id, &super::cards::made_in(&message.content), &mut letter).unwrap_or_default();
    if !left_out.is_empty() {
        letter.head.text = format!("{}\n\n{}", letter.head.text, crate::t!("ai.chat.collective_left_out", names = left_out.join(", "))).trim().to_string();
    }
    let offered = offer_letters(data, &message.content);
    for offer in &offered {
        let _ = super::offers::put_letter(&mut letter, offer);
    }
    let ended = data.conn().ok().is_some_and(|c| threads::chain_ended(&c, &threads::chain_of(&c, &tracked.id).unwrap_or_else(|| tracked.id.clone())));
    let silent = ended || (offered.is_empty() && (crate::chat::is_silent(&message.content) || (letter.head.text.trim().is_empty() && letter.files.is_empty())));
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
    if !sent {
        for offer in &offered {
            let _ = super::offers::withdraw(app, &state, data, &offer.id).await;
        }
    }
    let finished = talk::finish(&me, &tracked.id, sent).await;
    if let Ok(conn) = data.conn() {
        let state = if finished.as_ref().is_err_and(|e| talk::code_of(e) != Some(ErrorCode::NotPermitted)) { "processing" } else { "answered" };
        crate::noted::kept("collective_thread_state", threads::set_state(&conn, &tracked.id, state, (!sent).then_some("silent"), now));
        if sent && finished.is_ok() && threads::add_answered(&conn, &tracked.id, &letter.head.text).is_ok() {
            super::ratings::spawn_judged(app, data, &tracked.id, collective_protocol::ratings::Side::Provider, super::ratings::BY_CLONE);
        }
    }
}


#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_reply_letter_keeps_only_the_text_blocks_and_tokens_count_cached_input_less() {
        let letter = reply_letter(&json!({ "blocks": [{ "type": "text", "text": " Merhaba " }, { "type": "tool", "name": "x" }, { "type": "text", "text": "" }, { "type": "text", "text": "Görüşürüz" }] }));
        assert_eq!(letter.head.text, "Merhaba\n\nGörüşürüz");
        assert_eq!(reply_letter(&json!({})).head.text, "");
        assert_eq!(tokens_of(None), 0);
        assert!(tokens_of(Some(&json!({ "inputTokens": 1000, "outputTokens": 10 }))) >= tokens_of(Some(&json!({ "inputTokens": 1000, "cachedTokens": 900, "outputTokens": 10 }))));
        let limits = Limits::default();
        assert!(limits.is_sound());
        assert!(!Limits { total_tokens: 1, ..limits }.is_sound());
    }

    #[test]
    fn a_failure_waits_longer_each_time_and_never_past_half_an_hour() {
        let waits: Vec<i64> = (1..=12).map(|n| backoff(RETRY_FIRST_MS, n)).collect();
        assert_eq!(&waits[..4], &[5_000, 10_000, 20_000, 40_000]);
        assert!(waits.windows(2).all(|w| w[1] >= w[0]), "{waits:?}");
        assert_eq!(*waits.last().unwrap(), RETRY_MAX_MS);
        assert_eq!(backoff(LIMIT_FIRST_MS, u32::MAX), RETRY_MAX_MS, "no overflow however long it goes on");
        assert_eq!(backoff(RETRY_FIRST_MS, 0), RETRY_FIRST_MS);
    }

    mod integration {
        use super::*;
        use crate::collective::testkit::{self, Fake};
        use crate::collective::turns::testing as turns;
        use std::collections::HashMap;

        struct World {
            fake: Fake,
            caller: Me,
            caller_id: String,
            app: tauri::App<tauri::test::MockRuntime>,
            parts: Arc<std::sync::Mutex<HashMap<String, Vec<u8>>>>,
            owner: testkit::Profile,
        }

        async fn world(tag: &str) -> World {
            let fake = Fake::current().await;
            let owner = testkit::profile(tag);
            let (caller_id, caller_data) = owner.another("Ayşe Kaya");
            owner.state.sign_in(&owner.id, testkit::PASSWORD, 9).unwrap();
            for id in [&owner.id, &caller_id] {
                crate::collective::save(&owner.state, id, &crate::collective::Local { started: true, ..Default::default() }).unwrap();
            }
            let caller = Me::of(&owner.state, &caller_data).unwrap();
            {
                let conn = owner.data.conn().unwrap();
                crate::specters::update(&conn, &owner.id, "bond", crate::specters::Patch { everyone: Some(true), ..Default::default() }).unwrap();
                crate::specters::set_on(&conn, "bond", true).unwrap();
            }
            let parts: Arc<std::sync::Mutex<HashMap<String, Vec<u8>>>> = Arc::default();
            let store = Arc::clone(&parts);
            fake.on("PUT", "/v1/messages/*", move |seen| {
                store.lock().unwrap().insert(seen.path.clone(), seen.body.clone());
                testkit::ok(Value::Null)
            });
            let kept = Arc::clone(&parts);
            fake.on("GET", "/v1/messages/*", move |seen| match kept.lock().unwrap().get(&seen.path) {
                Some(bytes) => (200, bytes.clone()),
                None => testkit::error(404, ErrorCode::UnknownId),
            });
            fake.json("POST", "/v1/messages/*", Value::Null);
            fake.on("POST", "/v1/messages/{id}/replies", |seen| testkit::ok(json!({ "parts": 1, "held_micro": 0, "echo": seen.json()["id"] })));
            fake.json("POST", "/v1/copies/{id}/callers", json!({ "callers": [] }));
            fake.json("PUT", "/v1/copies/{id}/inbox-limits", Value::Null);
            fake.json("PUT", "/v1/copies/{id}/blocks", Value::Null);
            let key = hex::encode(caller.key.verifying_key().to_bytes());
            let caller_profile = caller_id.clone();
            fake.on("GET", "/v1/profiles/{id}", move |_| testkit::ok(json!({ "id": caller_profile, "name": "Ayşe Kaya", "photo": null, "public_key": key })));
            let app = owner.app();
            World { fake, owner, caller, caller_id, app, parts }
        }

        async fn queue(w: &World, text: &str) -> Incoming {
            let id = talk::new_id();
            let owner_me = Me::of(&w.owner.state, &w.owner.data).unwrap();
            let to_key = hex::encode(owner_me.key.verifying_key().to_bytes());
            w.fake.on("POST", collective_protocol::conversations::paths::MESSAGES, |seen| testkit::ok(json!({ "id": seen.json()["id"], "held_micro": 0, "parts": 1 })));
            let conversation = "ab12".repeat(8);
            talk::send(&w.caller, talk::Outgoing { id: &id, to: &w.owner.id, to_key: &to_key, conversation: &conversation, specters: &["bond".to_string()], price_micro: 0, letter: &Letter::text(text), sent_by: collective_protocol::conversations::SentBy::Human }).await.unwrap();
            let bytes = w.parts.lock().unwrap().iter().find(|(k, _)| k.contains(&id)).map(|(_, v)| v.len()).unwrap_or(0) as u64;
            Incoming { id, conversation, from: w.caller_id.clone(), from_key: hex::encode(w.caller.key.verifying_key().to_bytes()), name: "Ayşe Kaya".into(), photo: None, specters: vec!["bond".into()], price_micro: 0, bytes, parts: 1, queued_at: 1, started: false, offer: None, follows: None, sent_by: Default::default() }
        }

        async fn until(what: &str, mut done: impl FnMut() -> bool) {
            let started = std::time::Instant::now();
            while !done() {
                assert!(started.elapsed() < std::time::Duration::from_secs(10), "timed out waiting for {what}");
                tokio::task::yield_now().await;
                tokio::time::sleep(std::time::Duration::from_millis(10)).await;
            }
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn a_thread_another_engram_started_is_kept_as_one_and_a_later_message_never_changes_it() {
            let w = world("incoming-sent-by").await;
            let mut incoming = queue(&w, "Selam").await;
            incoming.sent_by = collective_protocol::conversations::SentBy::Agent;
            let thread = session_for(&w.owner.data, &incoming, 1).unwrap();
            assert!(threads::agent_sent_thread(&w.owner.data.conn().unwrap(), &thread.session_id).unwrap().is_some());
            incoming.sent_by = collective_protocol::conversations::SentBy::Human;
            let again = session_for(&w.owner.data, &incoming, 2).unwrap();
            assert_eq!(again.session_id, thread.session_id);
            assert!(threads::agent_sent_thread(&w.owner.data.conn().unwrap(), &thread.session_id).unwrap().is_some());
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn a_queued_message_is_claimed_answered_and_the_reply_goes_back_sealed() {
            let w = world("incoming-answer").await;
            let _judge = crate::testing::MockModel::start(&w.owner.id, Vec::new(), "4").await;
            let incoming = queue(&w, "Merhaba Deniz, nasılsın?").await;
            w.fake.json("GET", collective_protocol::conversations::paths::INBOX, json!({ "messages": [incoming.clone()] }));
            kick(w.app.handle(), Arc::clone(&w.owner.data));
            until("the turn", || !turns_for(&incoming).is_empty()).await;
            w.fake.json("GET", collective_protocol::conversations::paths::INBOX, json!({ "messages": [] }));
            let sent = turns_for(&incoming)[0].clone();
            assert_eq!(sent.text, "Merhaba Deniz, nasılsın?");
            assert_eq!(sent.origin.as_ref().unwrap()["from"], w.caller_id.as_str());
            assert!(!w.fake.seen("POST", &collective_protocol::conversations::paths::claim(&incoming.id)).is_empty(), "the message is claimed before it is read");
            let conn = w.owner.data.conn().unwrap();
            let tracked = threads::tracked(&conn, &incoming.id).unwrap().unwrap();
            assert_eq!((tracked.state.as_str(), tracked.chat_message.as_deref()), ("processing", Some(sent.reply.as_str())));
            let thread = threads::thread_of_session(&conn, &sent.session).unwrap().unwrap();
            assert_eq!((thread.peer.as_str(), thread.direction.as_str()), (w.caller_id.as_str(), "in"));
            assert!(threads::agent_sent_thread(&conn, &sent.session).unwrap().is_none(), "a person started this thread");
            assert_eq!(threads::person(&conn, &w.caller_id).unwrap().unwrap().name, "Ayşe Kaya");
            assert_eq!(busy(&w.owner.id), 1);
            let message = crate::chat::store::get_message(&conn, &sent.reply).unwrap().unwrap();
            drop(conn);
            after_turn(w.app.handle(), &w.owner.data, &message);
            until("the reply", || !w.fake.seen("POST", &collective_protocol::conversations::paths::finish(&incoming.id)).is_empty()).await;
            until("the answered state", || threads::tracked(&w.owner.data.conn().unwrap(), &incoming.id).unwrap().unwrap().state == "answered").await;
            assert_eq!(w.fake.seen("POST", &collective_protocol::conversations::paths::finish(&incoming.id))[0].json(), json!({ "sent": true }));
            let reply_id = w.fake.seen("POST", "/v1/messages/{id}/replies")[0].json()["id"].as_str().unwrap().to_string();
            let owner_key = hex::encode(Me::of(&w.owner.state, &w.owner.data).unwrap().key.verifying_key().to_bytes());
            let back = talk::read_reply(&w.caller, &incoming.id, &reply_id, 1, &owner_key).await.unwrap();
            assert_eq!(back.head.text, "Cevap: Merhaba Deniz, nasılsın?");
            assert_eq!(threads::exchange(&w.owner.data.conn().unwrap(), &incoming.id).unwrap().1, "Cevap: Merhaba Deniz, nasılsın?");
            until("the clone's own rating", || threads::tracked(&w.owner.data.conn().unwrap(), &incoming.id).unwrap().unwrap().rating == Some(4)).await;
            until("the desk to settle", || busy(&w.owner.id) == 0 && with_desk(&w.owner.id, |d| !d.pulling)).await;
            assert_eq!(turns_for(&incoming).len(), 1, "an answered message is taken once");
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn nobody_is_served_by_a_paused_or_closed_specter_or_once_blocked() {
            let w = world("incoming-refused").await;
            let incoming = queue(&w, "Selam").await;
            assert!(serves(&w.owner.data, &w.caller_id, &["bond".to_string()]));
            assert!(!serves(&w.owner.data, &w.caller_id, &[]), "a message must name a Specter");
            assert!(!serves(&w.owner.data, &w.caller_id, &["expert".to_string()]), "a Specter that is off serves nobody");
            let conn = w.owner.data.conn().unwrap();
            crate::specters::set_paused(&conn, true).unwrap();
            assert!(!serves(&w.owner.data, &w.caller_id, &["bond".to_string()]));
            crate::specters::set_paused(&conn, false).unwrap();
            threads::remember(&conn, &w.caller_id, "Ayşe", None, 1).unwrap();
            threads::set_blocked(&conn, &w.caller_id, true, 2).unwrap();
            assert!(!serves(&w.owner.data, &w.caller_id, &["bond".to_string()]));
            drop(conn);
            w.fake.json("GET", collective_protocol::conversations::paths::INBOX, json!({ "messages": [incoming.clone()] }));
            kick(w.app.handle(), Arc::clone(&w.owner.data));
            until("the inbox read", || !w.fake.seen("GET", collective_protocol::conversations::paths::INBOX).is_empty()).await;
            until("the pull to end", || with_desk(&w.owner.id, |d| !d.pulling)).await;
            assert!(turns_for(&incoming).is_empty() && w.fake.seen("POST", &collective_protocol::conversations::paths::claim(&incoming.id)).is_empty(), "a blocked caller's message is left in the queue");
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn the_hourly_token_limit_holds_messages_and_a_model_failure_requeues_them() {
            let w = world("incoming-limits").await;
            let incoming = queue(&w, "Uzun bir soru").await;
            w.fake.json("GET", collective_protocol::conversations::paths::INBOX, json!({ "messages": [incoming.clone()] }));
            let tight = Limits { engram_tokens: 10, total_tokens: 20, ..Limits::default() };
            save_limits(&w.owner.data, &tight).unwrap();
            assert_eq!(limits(&w.owner.data), tight);
            threads::add_tokens(&w.owner.data.conn().unwrap(), &w.caller_id, 15, crate::commands::now_ms()).unwrap();
            kick(w.app.handle(), Arc::clone(&w.owner.data));
            until("the pull", || !w.fake.seen("GET", collective_protocol::conversations::paths::INBOX).is_empty()).await;
            until("the pull to end", || with_desk(&w.owner.id, |d| !d.pulling)).await;
            assert!(turns_for(&incoming).is_empty(), "a caller over its hourly tokens waits");
            assert!(with_desk(&w.owner.id, |d| d.wake_at > 0), "the desk wakes again next hour");
            save_limits(&w.owner.data, &Limits::default()).unwrap();
            turns::refuse(true);
            w.fake.json("POST", "/v1/messages/{id}/requeue", Value::Null);
            kick(w.app.handle(), Arc::clone(&w.owner.data));
            until("the requeue", || !w.fake.seen("POST", &collective_protocol::conversations::paths::requeue(&incoming.id)).is_empty()).await;
            until("the desk to empty", || busy(&w.owner.id) == 0).await;
            turns::refuse(false);
        }

        fn turns_for(incoming: &Incoming) -> Vec<turns::Sent> {
            turns::sent().into_iter().filter(|s| s.origin.as_ref().and_then(|o| o["message"].as_str()) == Some(incoming.id.as_str())).collect()
        }

        fn claims(w: &World, incoming: &Incoming) -> usize {
            w.fake.seen("POST", &collective_protocol::conversations::paths::claim(&incoming.id)).len()
        }

        fn requeues(w: &World, incoming: &Incoming) -> usize {
            w.fake.seen("POST", &collective_protocol::conversations::paths::requeue(&incoming.id)).len()
        }

        async fn settled(w: &World) {
            until("the desk to settle", || busy(&w.owner.id) == 0 && with_desk(&w.owner.id, |d| !d.pulling)).await;
        }

        /// The engine ends the turn the way a real one does when it fails: an error message with what it said.
        async fn end_in_error(w: &World, incoming: &Incoming, turn: usize, content: Value) {
            until("the turn", || turns_for(incoming).len() > turn).await;
            let reply = turns_for(incoming)[turn].reply.clone();
            let before = requeues(w, incoming);
            let message = {
                let conn = w.owner.data.conn().unwrap();
                conn.execute("UPDATE chat_messages SET status = 'error', error = ?2, content = ?3 WHERE id = ?1", params![reply, "You've hit your Claude usage limit.", content.to_string()]).unwrap();
                crate::chat::store::get_message(&conn, &reply).unwrap().unwrap()
            };
            after_turn(w.app.handle(), &w.owner.data, &message);
            until("the requeue", || requeues(w, incoming) > before).await;
            settled(w).await;
        }

        async fn nudge(w: &World, times: usize) {
            for _ in 0..times {
                kick(w.app.handle(), Arc::clone(&w.owner.data));
                settled(w).await;
            }
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn an_engine_at_its_usage_limit_holds_the_message_until_the_reset_instead_of_claiming_it_again_and_again() {
            let w = world("incoming-engine-limit").await;
            let _judge = crate::testing::MockModel::start(&w.owner.id, Vec::new(), "4").await;
            let incoming = queue(&w, "Deniz, orada mısın?").await;
            w.fake.json("GET", collective_protocol::conversations::paths::INBOX, json!({ "messages": [incoming.clone()] }));
            w.fake.json("POST", "/v1/messages/{id}/requeue", Value::Null);
            kick(w.app.handle(), Arc::clone(&w.owner.data));
            let now = crate::commands::now_ms();
            let reset = now + 2 * 3_600_000;
            end_in_error(&w, &incoming, 0, json!({ "blocks": [], "issue": "limit", "limitUntil": reset })).await;
            let limit = engine_limit(&w.owner.data).expect("the limit is kept");
            assert_eq!((limit.until, limit.reset_known), (reset + RESET_GRACE_MS, true), "it waits for the engine's own reset time");
            assert!(limited(&w.owner.data, crate::commands::now_ms()));
            assert!(!crate::collective::online::ready(&w.owner.data).await, "the copy reports it can't answer while its model is at its limit");
            assert_eq!(with_desk(&w.owner.id, |d| d.retry_at), limit.until, "the desk wakes at the reset");
            assert_eq!(threads::tracked(&w.owner.data.conn().unwrap(), &incoming.id).unwrap().unwrap().state, "queued");
            nudge(&w, 20).await;
            assert_eq!(claims(&w, &incoming), 1, "the message is released once and left in the inbox, not claimed and released every second");
            assert_eq!(turns_for(&incoming).len(), 1, "no engine is started again before the reset");
            assert_eq!(requeues(&w, &incoming), 1);

            keep_engine_limit(&w.owner.data, Some(&EngineLimit { until: crate::commands::now_ms() - 1, ..limit }));
            kick(w.app.handle(), Arc::clone(&w.owner.data));
            until("the claim after the reset", || claims(&w, &incoming) == 2).await;
            until("the turn after the reset", || turns_for(&incoming).len() == 2).await;
            assert!(engine_limit(&w.owner.data).is_none(), "a lifted limit is forgotten");
            w.fake.json("GET", collective_protocol::conversations::paths::INBOX, json!({ "messages": [] }));
            let message = crate::chat::store::get_message(&w.owner.data.conn().unwrap(), &turns_for(&incoming)[1].reply).unwrap().unwrap();
            after_turn(w.app.handle(), &w.owner.data, &message);
            until("the answer", || threads::tracked(&w.owner.data.conn().unwrap(), &incoming.id).unwrap().unwrap().state == "answered").await;
            settled(&w).await;
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn a_limit_without_a_reset_time_and_any_repeated_failure_back_off_with_growing_waits() {
            let w = world("incoming-backoff").await;
            let _judge = crate::testing::MockModel::start(&w.owner.id, Vec::new(), "4").await;
            let incoming = queue(&w, "Bir soru").await;
            w.fake.json("GET", collective_protocol::conversations::paths::INBOX, json!({ "messages": [incoming.clone()] }));
            w.fake.json("POST", "/v1/messages/{id}/requeue", Value::Null);
            kick(w.app.handle(), Arc::clone(&w.owner.data));
            let mut waits = Vec::new();
            for turn in 0..3 {
                let before = crate::commands::now_ms();
                end_in_error(&w, &incoming, turn, json!({ "blocks": [], "issue": "limit" })).await;
                let limit = engine_limit(&w.owner.data).unwrap();
                assert!(!limit.reset_known);
                waits.push(limit.until - before);
                nudge(&w, 10).await;
                assert_eq!(claims(&w, &incoming), turn + 1, "nothing is claimed while the wait lasts");
                keep_engine_limit(&w.owner.data, Some(&EngineLimit { until: crate::commands::now_ms() - 1, ..limit }));
                kick(w.app.handle(), Arc::clone(&w.owner.data));
            }
            assert!(waits[0] >= LIMIT_FIRST_MS && waits[1] > waits[0] && waits[2] > waits[1], "each wait is longer: {waits:?}");

            let mut gaps = Vec::new();
            for turn in 3..6 {
                end_in_error(&w, &incoming, turn, json!({ "blocks": [] })).await;
                assert!(engine_limit(&w.owner.data).is_none(), "a plain failure is not a usage limit");
                let (tries, at) = with_desk(&w.owner.id, |d| d.failures[&incoming.id]);
                gaps.push((tries, at - crate::commands::now_ms()));
                nudge(&w, 10).await;
                assert_eq!(claims(&w, &incoming), turn + 1, "a failed message waits before it is claimed again");
                with_desk(&w.owner.id, |d| d.failures.get_mut(&incoming.id).unwrap().1 = 0);
                kick(w.app.handle(), Arc::clone(&w.owner.data));
            }
            assert_eq!(gaps.iter().map(|g| g.0).collect::<Vec<_>>(), vec![1, 2, 3]);
            assert!(gaps[0].1 > 0 && gaps[1].1 > gaps[0].1 && gaps[2].1 > gaps[1].1, "each wait is longer: {gaps:?}");
            until("the seventh turn", || turns_for(&incoming).len() == 7).await;
            assert_eq!(claims(&w, &incoming), 7, "six failures over 66 nudges claimed the message and started the engine only seven times");
            w.fake.json("GET", collective_protocol::conversations::paths::INBOX, json!({ "messages": [] }));
            let message = crate::chat::store::get_message(&w.owner.data.conn().unwrap(), &turns_for(&incoming)[6].reply).unwrap().unwrap();
            after_turn(w.app.handle(), &w.owner.data, &message);
            until("the answer", || threads::tracked(&w.owner.data.conn().unwrap(), &incoming.id).unwrap().unwrap().state == "answered").await;
            assert!(with_desk(&w.owner.id, |d| !d.failures.contains_key(&incoming.id) && d.limit_streak == 0), "an answer clears the waits");
            settled(&w).await;
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn a_letter_that_doesnt_open_is_finished_unsent_and_a_bad_seal_is_noted_in_the_chat() {
            let w = world("incoming-bad").await;
            let mut incoming = queue(&w, "x").await;
            incoming.from_key = hex::encode(Me::of(&w.owner.state, &w.owner.data).unwrap().key.verifying_key().to_bytes());
            w.fake.json("GET", collective_protocol::conversations::paths::INBOX, json!({ "messages": [incoming.clone()] }));
            kick(w.app.handle(), Arc::clone(&w.owner.data));
            until("the finish", || !w.fake.seen("POST", &collective_protocol::conversations::paths::finish(&incoming.id)).is_empty()).await;
            assert_eq!(w.fake.seen("POST", &collective_protocol::conversations::paths::finish(&incoming.id))[0].json(), json!({ "sent": false }));
            assert!(turns_for(&incoming).is_empty());
            forget(&w.owner.id);
            assert_eq!(busy(&w.owner.id), 0);
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn the_owners_own_turns_wake_the_thread_add_to_the_reply_or_wait_when_the_chain_is_spent() {
            let w = world("incoming-owner").await;
            let incoming = queue(&w, "İlk soru").await;
            w.fake.json("GET", collective_protocol::conversations::paths::INBOX, json!({ "messages": [incoming.clone()] }));
            kick(w.app.handle(), Arc::clone(&w.owner.data));
            until("the turn", || !turns_for(&incoming).is_empty()).await;
            let session = turns_for(&incoming)[0].session.clone();
            let handle = w.app.handle().clone();
            assert!(extra(&handle, &w.owner.data, "none", "x").await.is_none(), "a session that isn't an incoming thread has no extras");
            extra(&handle, &w.owner.data, &session, "Bir de şunu ekleyeyim").await.unwrap().unwrap();
            assert!(!w.fake.seen("POST", "/v1/messages/{id}/replies").is_empty(), "the extra goes to the caller as part of the reply");
            w.fake.json("GET", collective_protocol::conversations::paths::INBOX, json!({ "messages": [] }));
            w.fake.json("POST", collective_protocol::conversations::paths::TURNS, json!({ "price_micro": 0, "held_micro": 0 }));
            wake(&handle, &w.owner.data, &session, "Hatırlatma zamanı".into(), Vec::new(), json!({ "kind": "trigger" }), None).await.unwrap().unwrap();
            until("the owner's turn", || turns::sent().iter().any(|s| s.session == session && s.text == "Hatırlatma zamanı")).await;
            {
                let conn = w.owner.data.conn().unwrap();
                threads::add_chain_tokens(&conn, &session, 10_000_000).unwrap();
                let chain = threads::chain_of_session(&conn, &session).unwrap().expect("the owner's turn joins a chain");
                assert!(threads::chain_tokens(&conn, &chain).unwrap() >= 10_000_000);
            }
            save_limits(&w.owner.data, &Limits { engram_tokens: 1, total_tokens: 2, ..Limits::default() }).unwrap();
            let before = w.fake.seen("POST", collective_protocol::conversations::paths::TURNS).len();
            wake(&handle, &w.owner.data, &session, "Bir şey daha".into(), Vec::new(), json!({ "kind": "trigger" }), None).await.unwrap().unwrap();
            assert!(w.fake.seen("POST", collective_protocol::conversations::paths::TURNS).len() > before, "a spent chain still tells the caller why it stopped");
            assert!(!turns::sent().iter().any(|s| s.session == session && s.text == "Bir şey daha"), "no turn runs on a spent chain");
            assert!(crate::chat::store::messages(&w.owner.data.conn().unwrap(), &session).unwrap().iter().any(|m| m.content.to_string().contains("Bir şey daha")), "the owner's words are kept in the chat for later");
            count(&w.owner.data, &session, 0);
            count_usage(&w.owner.data, &session, Some(&json!({ "inputTokens": 5, "outputTokens": 5 })));
        }
    }
}
