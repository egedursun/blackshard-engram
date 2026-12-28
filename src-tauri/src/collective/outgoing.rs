use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock};

use collective_protocol::conversations::{DropReason, Event, Happened, Origin};
use collective_protocol::ErrorCode;
use serde_json::json;
use tauri::{AppHandle, Manager};

use super::letters::Letter;
use super::talk::{self, Me, Outgoing};
use super::threads::{self, NewTracked, Thread};
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::user_data::UserData;

const AWAY_AFTER_MS: i64 = 60_000;
const AWAY_EVERY_MS: i64 = 60_000;

#[derive(Default)]
struct Pull {
    pulling: bool,
    again: bool,
    away_at: i64,
}

fn pulls() -> &'static Mutex<HashMap<String, Pull>> {
    static PULLS: OnceLock<Mutex<HashMap<String, Pull>>> = OnceLock::new();
    PULLS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn with_pull<R>(profile: &str, f: impl FnOnce(&mut Pull) -> R) -> R {
    let mut pulls = pulls().lock().unwrap_or_else(|e| e.into_inner());
    f(pulls.entry(profile.to_string()).or_default())
}

pub fn kick<R: tauri::Runtime>(app: &AppHandle<R>, data: Arc<UserData>) {
    let start = with_pull(&data.profile_id, |p| {
        if p.pulling {
            p.again = true;
            false
        } else {
            p.pulling = true;
            true
        }
    });
    if !start {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            crate::kept::step("collective_outgoing", &data.profile_id, pull(&app, &data)).await;
            let again = with_pull(&data.profile_id, |p| {
                if p.again {
                    p.again = false;
                    true
                } else {
                    p.pulling = false;
                    false
                }
            });
            if !again {
                break;
            }
        }
    });
}

/// Tells the sender, for each message still waiting for an answer, whether the person it went to
/// can answer right now. A copy is online for the Collective only while its BlackShard is open and
/// its model works; one whose model reached its usage limit reports itself offline until the limit
/// lifts. Messages to someone offline show as waiting on them, not as being answered, and the mark
/// clears once they are back. One Collective inspection a minute at most, and only while something
/// has waited a minute.
pub async fn check_away<R: tauri::Runtime>(app: &AppHandle<R>, state: &AppState, data: &Arc<UserData>) {
    let now = crate::commands::now_ms();
    let due = with_pull(&data.profile_id, |p| {
        if p.away_at != 0 && now - p.away_at < AWAY_EVERY_MS {
            return false;
        }
        p.away_at = now;
        true
    });
    if !due {
        return;
    }
    let pending = match data.conn() {
        Ok(conn) => threads::waiting_out(&conn, now - AWAY_AFTER_MS).unwrap_or_default(),
        Err(_) => return,
    };
    let mut peers: Vec<String> = Vec::new();
    for waiting in &pending {
        if !peers.contains(&waiting.peer) && peers.len() < collective_protocol::discovery::MAX_INSPECT {
            peers.push(waiting.peer.clone());
        }
    }
    if peers.is_empty() {
        return;
    }
    let Ok(seen) = super::discovery::inspect(state, data, peers).await else { return };
    let online: HashMap<String, bool> = seen.people.into_iter().filter(|p| p.found && !p.specters.is_empty()).map(|p| (p.id, p.specters.iter().any(|s| s.online))).collect();
    let Ok(conn) = data.conn() else { return };
    let mut sessions: Vec<&str> = Vec::new();
    for waiting in &pending {
        let Some(&up) = online.get(&waiting.peer) else { continue };
        if threads::set_away(&conn, &waiting.id, !up, now).unwrap_or(false) {
            sessions.push(&waiting.session_id);
        }
    }
    drop(conn);
    if !sessions.is_empty() {
        super::changed_in(data, &sessions);
        emit(app, &data.profile_id);
    }
}

pub fn reason_name(reason: DropReason) -> &'static str {
    match reason {
        DropReason::Expired => "expired",
        DropReason::QueueFull => "queue_full",
        DropReason::Unreachable => "unreachable",
        DropReason::PriceChanged => "price_changed",
        DropReason::Cancelled => "cancelled",
        DropReason::Silent => "silent",
        DropReason::Balance => "balance",
        DropReason::Unknown => "unknown",
    }
}

fn emit<R: tauri::Runtime>(app: &AppHandle<R>, profile: &str) {
    crate::alerts::emit_for(app, profile, super::incoming::CHANGED_EVENT, ());
}

async fn pull<R: tauri::Runtime>(app: &AppHandle<R>, data: &Arc<UserData>) {
    super::turns::resume(app, data);
    let Some(state) = app.try_state::<AppState>() else { return };
    let Ok(me) = Me::of(&state, data) else { return };
    let Ok(outbox) = talk::outbox(&me).await else { return };
    for event in outbox.events {
        if handle(app, &state, data, &me, &event).await.is_ok() {
            let _ = talk::ack(&me, event.id).await;
        }
    }
    super::ratings::flush(&state, data).await;
    if data.conn().is_ok_and(|c| super::offers::any_live(&c)) {
        super::offers::kick(app, Arc::clone(data));
    }
    emit(app, &data.profile_id);
}

async fn handle<R: tauri::Runtime>(app: &AppHandle<R>, state: &AppState, data: &Arc<UserData>, me: &Me, event: &Event) -> AppResult<()> {
    let now = crate::commands::now_ms();
    if event.happened == Happened::Closed {
        let conn = data.conn()?;
        if let Some(thread) = threads::thread(&conn, "in", &event.with, &event.conversation)? {
            super::work::forget_conversation(&conn, &thread.session_id)?;
        }
        return Ok(());
    }
    let mut tracked = threads::tracked(&*data.conn()?, &event.message)?;
    if tracked.is_none() {
        let conn = data.conn()?;
        if let Some(thread) = threads::thread(&conn, "out", &event.with, &event.conversation)? {
            let (specters, price) = match &event.happened {
                Happened::Began { origin: Origin::Trigger { price_micro }, specters } => (specters.clone(), *price_micro),
                Happened::Began { origin: Origin::Work, specters } => (specters.clone(), 0),
                _ => (thread.specters.clone(), 0),
            };
            threads::track(&conn, NewTracked { id: &event.message, direction: "out", peer: &event.with, conversation: &event.conversation, session_id: &thread.session_id, chat_message: None, specters: &specters, price_micro: price, state: "processing" }, now)?;
            tracked = threads::tracked(&conn, &event.message)?;
        }
    }
    let Some(tracked) = tracked else { return Ok(()) };
    let done = happen(app, state, data, me, event, &tracked, now).await;
    super::changed_in(data, &[&tracked.session_id]);
    done
}

async fn happen<R: tauri::Runtime>(app: &AppHandle<R>, state: &AppState, data: &Arc<UserData>, me: &Me, event: &Event, tracked: &threads::Tracked, now: i64) -> AppResult<()> {
    let thread = threads::thread(&*data.conn()?, "out", &tracked.peer, &tracked.conversation)?;
    match &event.happened {
        Happened::Started | Happened::Began { .. } => threads::set_state(&*data.conn()?, &tracked.id, "processing", None, now)?,
        Happened::Closed => {}
        Happened::Reply { reply, parts, from_key, .. } => {
            let letter = talk::read_reply(me, &tracked.id, reply, *parts, from_key).await.map_err(talk::failure)?;
            if letter.seal(reply, from_key) == super::letters::Seal::Invalid {
                if let Some(thread) = thread.filter(|t| t.session_id == tracked.session_id) {
                    let name = threads::name_of(&*data.conn()?, &tracked.peer).filter(|n| !n.trim().is_empty()).unwrap_or_else(|| tracked.peer.chars().take(12).collect());
                    notice_in(app, data, &thread.session_id, &tracked.peer, &tracked.id, &crate::t!("core.collective.talk.invalid_reply", name = name))?;
                }
                return Ok(());
            }
            let first = threads::keep_letter(&*data.conn()?, reply, &tracked.id, &tracked.peer, &letter, now)?;
            let (letter, offered) = super::offers::take_letter(&letter);
            if first {
                threads::add_answered(&*data.conn()?, &tracked.id, &letter.head.text)?;
            }
            let mut offer = None;
            let chain = threads::chain_of(&*data.conn()?, &tracked.id);
            for found in &offered {
                if let Some(kept) = super::offers::received(app, data, found, super::offers::Came { owner: &tracked.peer, conversation: &tracked.conversation, reply, session: &tracked.session_id, chain: chain.as_deref() }).await {
                    offer = Some(kept);
                }
            }
            let accepted = data.conn().ok().and_then(|c| super::offers::in_conversation(&c, &tracked.conversation).ok()).is_some_and(|all| all.iter().any(|o| o.state == collective_protocol::offers::OfferState::Accepted));
            if accepted {
                let _ = super::offers::sync(app, data).await;
            }
            if let Some(thread) = thread.filter(|t| t.session_id == tracked.session_id) {
                arrive(app, state, data, &thread, tracked, &letter, Arrival { reply, offer: offer.as_ref() }).await?;
            }
        }
        Happened::Finished { charged_micro, .. } => {
            let conn = data.conn()?;
            threads::set_money(&conn, &tracked.id, None, Some(*charged_micro), now)?;
            threads::set_state(&conn, &tracked.id, "answered", (*charged_micro == 0).then_some("silent"), now)?;
            if thread.as_ref().is_some_and(|t| t.kind == "a2a") && *charged_micro > 0 {
                super::ratings::spawn_judged(app, data, &tracked.id, collective_protocol::ratings::Side::Caller, super::ratings::BY_AGENT);
            }
        }
        Happened::Dropped { reason, price_micro, .. } => {
            let state_name = if *reason == DropReason::Cancelled { "cancelled" } else { "dropped" };
            threads::set_state(&*data.conn()?, &tracked.id, state_name, Some(reason_name(*reason)), now)?;
            if let Some(thread) = thread.clone().filter(|t| t.kind == "a2a" && *reason != DropReason::Cancelled) {
                let name = threads::name_of(&*data.conn()?, &tracked.peer).unwrap_or_default();
                let mut origin = json!({ "kind": "collective_dropped", "peer": tracked.peer, "name": name, "conversation": thread.conversation, "message": tracked.id, "reason": reason_name(*reason) });
                if let Some(room) = room_id_of_opt(&*data.conn()?, &thread.conversation) {
                    origin["room"] = json!(room);
                }
                let text = match reason {
                    DropReason::PriceChanged => crate::t!("ai.chat.collective_price_changed", name = name, price = price_micro.map(super::format_credits).unwrap_or_default()),
                    DropReason::Balance => crate::t!("ai.chat.collective_no_balance", name = name),
                    _ => crate::t!("ai.chat.collective_dropped", name = name),
                };
                let chain = threads::chain_of(&*data.conn()?, &tracked.id);
                if super::incoming::wake(app, data, &thread.session_id, text.clone(), Vec::new(), origin.clone(), chain).await.is_none() {
                    if let Err(e) = super::turns::deliver(app, state, Arc::clone(data), thread.session_id.clone(), text, Vec::new(), Some(origin)).await {
                        crate::logs::line("collective_dropped_notice_failed", &[("kind", crate::noted::Kind::kind(&e).into())]);
                    }
                }
            }
            let refused = match reason {
                DropReason::PriceChanged => Some(crate::t!("core.collective.talk.job_price_changed", price = price_micro.map(super::format_credits).unwrap_or_default())),
                DropReason::Balance => Some(crate::t!("core.collective.talk.job_no_balance")),
                _ => None,
            };
            if let (Some(thread), Some(text)) = (thread.filter(|t| t.kind == "h2a"), refused.filter(|_| tracked.chat_message.is_none())) {
                notice(app, data, &thread, tracked, &text)?;
            }
        }
    }
    Ok(())
}

struct Arrival<'a> {
    reply: &'a str,
    offer: Option<&'a super::offers::Kept>,
}

async fn arrive<R: tauri::Runtime>(app: &AppHandle<R>, state: &AppState, data: &Arc<UserData>, thread: &Thread, tracked: &threads::Tracked, letter: &Letter, arrival: Arrival<'_>) -> AppResult<()> {
    if arrived(&*data.conn()?, &thread.session_id, arrival.reply) {
        return Ok(());
    }
    let name = threads::name_of(&*data.conn()?, &tracked.peer).unwrap_or_default();
    let text = letter.head.text.clone();
    let files = super::cards::stage(data, &thread.session_id, letter).await;
    let offer = arrival.offer.map(super::offers::agent_view);
    let delivers = super::offers::in_conversation(&*data.conn()?, &thread.conversation)?.into_iter().find(|o| o.delivered_reply.as_deref() == Some(arrival.reply)).map(|o| o.id);
    let room = {
        let conn = data.conn()?;
        let heard = super::rooms::Heard { peer: &tracked.peer, conversation: &thread.conversation, text: &text, files: &files, reply: arrival.reply, delivered: delivers.is_some() };
        super::rooms::heard(&conn, &heard, crate::commands::now_ms())?
    };
    if thread.kind == "a2a" {
        let mut origin = json!({ "kind": "collective_reply", "peer": tracked.peer, "name": name, "conversation": thread.conversation, "message": tracked.id, "reply": arrival.reply, "specters": tracked.specters });
        if let Some((id, outside)) = &room {
            origin["room"] = json!(id);
            if *outside {
                origin["outside"] = json!(true);
            }
        }
        if let Some(offer) = &offer {
            origin["offer"] = offer.clone();
        }
        if let Some(id) = &delivers {
            origin["delivers"] = json!(id);
        }
        if let Some(pane) = super::pane::pane_of(&*data.conn()?, &thread.session_id, room.as_ref().map(|(id, _)| id.as_str())) {
            origin["pane"] = json!(pane);
        }
        let text = if text.trim().is_empty() && files.is_empty() { "…".to_string() } else { text };
        let chain = threads::chain_of(&*data.conn()?, &tracked.id);
        if let Some(done) = super::incoming::wake(app, data, &thread.session_id, text.clone(), files.clone(), origin.clone(), chain).await {
            return done;
        }
        super::turns::deliver(app, state, Arc::clone(data), thread.session_id.clone(), text, files, Some(origin)).await?;
        return Ok(());
    }
    let attachments = if files.is_empty() { json!([]) } else { crate::chat::prepare_turn(data, &thread.session_id, "", &files, None)?.0["attachments"].take() };
    let conn = data.conn()?;
    let mut content = json!({ "blocks": [{ "type": "text", "text": text }], "attachments": attachments, "origin": { "kind": "collective_reply", "peer": tracked.peer, "message": tracked.id, "reply": arrival.reply } });
    if let Some((id, outside)) = &room {
        content["origin"]["room"] = json!(id);
        content["origin"]["name"] = json!(name);
        if *outside {
            content["origin"]["outside"] = json!(true);
        }
    }
    if let Some(kept) = arrival.offer {
        content["offer"] = json!(kept.id);
    }
    if let Some(id) = &delivers {
        content["delivers"] = json!(id);
    }
    let now = crate::commands::now_ms();
    let mut stored = crate::chat::store::insert_message(&conn, crate::chat::store::NewMessage { session_id: &thread.session_id, role: "assistant", content: &content, status: "done", parent_session: None, model: None, provider: None, now })?;
    if let Some(usage) = letter.head.usage.as_ref().filter(|u| u.is_object()) {
        conn.execute("UPDATE chat_messages SET usage = ?2 WHERE id = ?1", rusqlite::params![stored.id, usage.to_string()])?;
        stored.usage = Some(usage.clone());
    }
    crate::chat::store::set_message_specter(&conn, &stored.id, tracked.specters.first().map(String::as_str))?;
    crate::chat::store::touch_session(&conn, &thread.session_id, now)?;
    conn.execute("UPDATE chat_sessions SET read_at = NULL WHERE id = ?1 AND read_at IS NOT NULL AND read_at < ?2", rusqlite::params![thread.session_id, now])?;
    crate::chat::emit(app, &data.profile_id, &stored);
    Ok(())
}

fn arrived(conn: &rusqlite::Connection, session: &str, reply: &str) -> bool {
    conn.query_row("SELECT EXISTS (SELECT 1 FROM chat_messages WHERE session_id = ?1 AND json_extract(content, '$.origin.reply') = ?2)", rusqlite::params![session, reply], |r| r.get::<_, bool>(0)).unwrap_or(false)
}

fn room_id_of_opt(conn: &rusqlite::Connection, conversation: &str) -> Option<String> {
    super::rooms::of_conversation(conn, conversation).ok().flatten().map(|(room, _)| room.id)
}

pub fn reply_turn_notice(conn: &rusqlite::Connection, session: &str, status: &str, reply: &str) -> Option<String> {
    if status == "error" || reply.trim().is_empty() {
        return None;
    }
    let kind: Option<String> = conn
        .query_row("SELECT json_extract(content, '$.origin.kind') FROM chat_messages WHERE session_id = ?1 AND role = 'user' ORDER BY seq DESC LIMIT 1", rusqlite::params![session], |r| r.get(0))
        .ok()
        .flatten();
    (kind.as_deref() == Some("collective_reply")).then(|| reply.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(180).collect())
}

pub fn after_reply_turn<R: tauri::Runtime>(app: &AppHandle<R>, data: &UserData, session: &str, status: &str, reply: &str) {
    let Some(preview) = data.conn().ok().and_then(|c| reply_turn_notice(&c, session, status, reply)) else { return };
    let name = app.try_state::<AppState>().and_then(|s| crate::commands::common::persona_of(&s, &data.profile_id).ok()).map(|p| p.name).unwrap_or_default();
    crate::alerts::send(app, &data.profile_id, crate::alerts::Kind::Proactive, &name, &preview);
}

fn notice<R: tauri::Runtime>(app: &AppHandle<R>, data: &Arc<UserData>, thread: &Thread, tracked: &threads::Tracked, text: &str) -> AppResult<()> {
    notice_in(app, data, &thread.session_id, &tracked.peer, &tracked.id, text)
}

pub(super) fn notice_in<R: tauri::Runtime>(app: &AppHandle<R>, data: &Arc<UserData>, session: &str, peer: &str, message: &str, text: &str) -> AppResult<()> {
    let conn = data.conn()?;
    let content = json!({ "blocks": [{ "type": "text", "text": text }], "origin": { "kind": "collective_notice", "peer": peer, "message": message } });
    let now = crate::commands::now_ms();
    let stored = crate::chat::store::insert_message(&conn, crate::chat::store::NewMessage { session_id: session, role: "assistant", content: &content, status: "done", parent_session: None, model: None, provider: None, now })?;
    crate::chat::store::touch_session(&conn, session, now)?;
    crate::chat::emit(app, &data.profile_id, &stored);
    Ok(())
}

pub struct Message<'a> {
    pub peer: &'a str,
    pub conversation: &'a str,
    pub session: &'a str,
    pub kind: &'a str,
    pub specters: &'a [String],
    pub price_micro: i64,
    pub letter: &'a Letter,
    pub chat_message: Option<&'a str>,
}

pub struct Delivered {
    pub id: String,
    pub held_micro: i64,
}

pub async fn send(state: &AppState, data: &UserData, message: Message<'_>) -> AppResult<Delivered> {
    let me = Me::of(state, data)?;
    let profile = talk::profile(&me, message.peer).await.map_err(talk::failure)?;
    let now = crate::commands::now_ms();
    let id = talk::new_id();
    {
        let conn = data.conn()?;
        threads::remember(&conn, message.peer, &profile.name, profile.photo.as_deref(), now)?;
        if message.kind == "a2a" {
            crate::commands::talk::ensure_thread(&conn, message.peer, &profile.name, profile.photo.as_deref(), now)?;
        }
        if threads::thread(&conn, "out", message.peer, message.conversation)?.is_none() {
            threads::add_thread(&conn, &Thread { direction: "out".into(), peer: message.peer.into(), conversation: message.conversation.into(), kind: message.kind.into(), session_id: message.session.into(), specters: message.specters.to_vec(), created_at: now })?;
        }
        threads::track(&conn, NewTracked { id: &id, direction: "out", peer: message.peer, conversation: message.conversation, session_id: message.session, chat_message: message.chat_message, specters: message.specters, price_micro: message.price_micro, state: "sending" }, now)?;
        threads::set_asked(&conn, &id, &message.letter.head.text)?;
    }
    let out = Outgoing { id: &id, to: message.peer, to_key: &profile.public_key, conversation: message.conversation, specters: message.specters, price_micro: message.price_micro, letter: message.letter, sent_by: if message.kind == "a2a" { collective_protocol::conversations::SentBy::Agent } else { collective_protocol::conversations::SentBy::Human } };
    match talk::send(&me, out).await {
        Ok(sent) => {
            let conn = data.conn()?;
            threads::set_money(&conn, &id, Some(sent.held_micro), None, now)?;
            threads::set_state(&conn, &id, "queued", None, now)?;
            Ok(Delivered { id, held_micro: sent.held_micro })
        }
        Err(fail) => {
            let code = talk::code_of(&fail);
            let (state_name, reason) = match code {
                Some(ErrorCode::PriceChanged) => ("dropped", "price_changed"),
                Some(ErrorCode::QueueFull) => ("dropped", "queue_full"),
                Some(ErrorCode::InsufficientBalance) => ("dropped", "balance"),
                _ => ("dropped", "unreachable"),
            };
            if let Ok(conn) = data.conn() {
                let _ = threads::set_state(&conn, &id, state_name, Some(reason), now);
            }
            let _ = talk::cancel(&me, &id).await;
            Err(talk::failure(fail))
        }
    }
}

pub async fn cancel(state: &AppState, data: &UserData, id: &str) -> AppResult<()> {
    let me = Me::of(state, data)?;
    talk::cancel(&me, id).await.map_err(talk::failure)?;
    threads::set_state(&*data.conn()?, id, "cancelled", Some("cancelled"), crate::commands::now_ms())?;
    if let Some(tracked) = threads::tracked(&*data.conn()?, id)? {
        super::changed_in(data, &[&tracked.session_id]);
    }
    Ok(())
}

pub(super) fn retried(fail: &super::client::Fail) -> bool {
    match fail {
        super::client::Fail::App(_) => true,
        super::client::Fail::Api(body) => matches!(body.code, ErrorCode::Maintenance | ErrorCode::RateLimited | ErrorCode::InsufficientBalance | ErrorCode::CreditKeyRotated | ErrorCode::Unknown),
    }
}

async fn drop_on_server(state: &AppState, data: &UserData, dropped: &super::DroppedConversation) -> bool {
    let me = match Me::of(state, data) {
        Ok(me) => me,
        Err(_) => return !super::load(state, &data.profile_id).started,
    };
    match talk::drop_incoming(&me, &dropped.peer, &dropped.conversation).await {
        Ok(()) => true,
        Err(fail) => !retried(&fail),
    }
}

async fn drop_incoming(state: &AppState, data: &UserData, session: &str) {
    let thread = data.conn().ok().and_then(|c| threads::thread_of_session(&c, session).ok().flatten()).filter(|t| t.direction == "in" && t.kind == "in");
    let Some(thread) = thread else { return };
    let dropped = super::DroppedConversation { peer: thread.peer, conversation: thread.conversation };
    if drop_on_server(state, data, &dropped).await {
        return;
    }
    let mut local = super::load(state, &data.profile_id);
    if !local.dropped_pending.contains(&dropped) {
        local.dropped_pending.push(dropped);
    }
    let _ = super::save(state, &data.profile_id, &local);
}

pub async fn flush_dropped(state: &AppState, data: &UserData) {
    let waiting = super::load(state, &data.profile_id).dropped_pending;
    let mut kept = Vec::new();
    for dropped in waiting {
        if !drop_on_server(state, data, &dropped).await {
            kept.push(dropped);
        }
    }
    let mut local = super::load(state, &data.profile_id);
    local.dropped_pending.retain(|d| kept.contains(d));
    let _ = super::save(state, &data.profile_id, &local);
}

pub async fn forget_session(state: &AppState, data: &UserData, session: &str) -> AppResult<()> {
    drop_incoming(state, data, session).await;
    let conversations: Vec<(String, String)> = {
        let conn = data.conn()?;
        let mut stmt = conn.prepare("SELECT DISTINCT peer, conversation FROM collective_threads WHERE session_id = ?1 AND direction = 'out'")?;
        let rows = stmt.query_map([session], |r| Ok((r.get(0)?, r.get(1)?)))?;
        rows.collect::<Result<_, _>>()?
    };
    if conversations.is_empty() {
        return Ok(());
    }
    let me = Me::of(state, data)?;
    for (_, conversation) in conversations {
        talk::cancel_conversation(&me, &conversation).await.map_err(talk::failure)?;
    }
    Ok(())
}

pub fn not_found() -> AppError {
    AppError::Validation(crate::i18n::t("core.collective.talk.unreachable"))
}


#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_specter_reply_turn_tells_the_owner_and_nothing_else_does() {
        let data = crate::testing::TempData::unique("reply-notice");
        let conn = data.conn().unwrap();
        let session = crate::chat::store::create_session(&conn, "Deniz", 1).unwrap().id;
        let says = |origin: serde_json::Value, at: i64| crate::chat::store::insert_message(&conn, crate::chat::store::NewMessage { session_id: &session, role: "user", content: &json!({ "text": "x", "origin": origin }), status: "done", parent_session: None, model: None, provider: None, now: at }).unwrap();
        assert_eq!(reply_turn_notice(&conn, &session, "done", "hi"), None, "no user turn yet");
        says(json!({ "kind": "collective_reply", "name": "Deniz" }), 2);
        assert_eq!(reply_turn_notice(&conn, &session, "done", "Deniz'den   teklif\ngeldi.").as_deref(), Some("Deniz'den teklif geldi."));
        assert_eq!(reply_turn_notice(&conn, &session, "error", "x"), None, "a failed turn has nothing to tell");
        assert_eq!(reply_turn_notice(&conn, &session, "done", "  "), None);
        assert_eq!(reply_turn_notice(&conn, &session, "done", &"a".repeat(400)).map(|p| p.chars().count()), Some(180));
        says(serde_json::Value::Null, 3);
        assert_eq!(reply_turn_notice(&conn, &session, "done", "hi"), None, "the owner's own message is not a reply from a Specter");
    }

    mod integration {
        use super::super::*;
        use crate::collective::testkit::{self, Fake};

        fn thread(direction: &str, kind: &str, peer: &str, conversation: &str, session: &str) -> Thread {
            Thread { direction: direction.into(), peer: peer.into(), conversation: conversation.into(), kind: kind.into(), session_id: session.into(), specters: vec!["legacy".into()], created_at: 1 }
        }

        #[tokio::test]
        async fn deleting_a_conversation_tells_the_server_only_for_a_gelen_thread_and_cancels_only_what_this_profile_sent() {
            let fake = Fake::current().await;
            fake.json("DELETE", "/v1/inbox/{sender}/{conversation}", serde_json::Value::Null);
            let p = testkit::profile("forget-session");
            crate::collective::save(&p.state, &p.id, &crate::collective::Local { started: true, ..Default::default() }).unwrap();
            let caller = "c".repeat(32);
            for (kind, conversation) in [("a2a", "11"), ("in", "12"), ("h2a", "13")] {
                let session = crate::chat::store::create_session(&p.data.conn().unwrap(), "gelen", 1).unwrap().id;
                threads::add_thread(&p.data.conn().unwrap(), &thread("in", kind, &caller, &conversation.repeat(16), &session)).unwrap();
                forget_session(&p.state, &p.data, &session).await.unwrap();
            }
            let told: Vec<String> = fake.all().iter().map(|s| format!("{} {}", s.method, s.path)).collect();
            assert_eq!(told, [format!("DELETE {}", collective_protocol::conversations::paths::inbox_conversation(&caller, &"12".repeat(16)))], "only a Gelen conversation is dropped on the server, so its offers close; the caller's queue is never cancelled from here");
            assert!(crate::collective::load(&p.state, &p.id).dropped_pending.is_empty());
            let before = fake.all().len();

            let out = crate::chat::store::create_session(&p.data.conn().unwrap(), "giden", 2).unwrap().id;
            let conversation = "ab".repeat(16);
            threads::add_thread(&p.data.conn().unwrap(), &thread("out", "a2a", &caller, &conversation, &out)).unwrap();
            fake.json("DELETE", "/v1/conversations/{id}", serde_json::Value::Null);
            forget_session(&p.state, &p.data, &out).await.unwrap();
            let sent: Vec<String> = fake.all().iter().skip(before).map(|s| format!("{} {}", s.method, s.path)).collect();
            assert_eq!(sent, [format!("DELETE /v1/conversations/{conversation}")]);
            assert!(fake.all().iter().skip(before).all(|s| !s.path.starts_with(collective_protocol::conversations::paths::INBOX)), "deleting an outgoing conversation never drops anything from an inbox");
        }
    
        #[tokio::test(flavor = "multi_thread")]
        async fn a_message_to_someone_who_cant_answer_shows_as_waiting_on_them_until_they_are_back() {
            let fake = Fake::current().await;
            let p = testkit::profile("away-check");
            p.state.sign_in(&p.id, testkit::PASSWORD, 9).unwrap();
            crate::collective::save(&p.state, &p.id, &crate::collective::Local { started: true, ..Default::default() }).unwrap();
            let app = p.app();
            let peer = "d".repeat(32);
            let session = crate::chat::store::create_session(&p.data.conn().unwrap(), "Deniz", 1).unwrap().id;
            let (old, fresh) = ("e1".repeat(16), "e2".repeat(16));
            let now = crate::commands::now_ms();
            for (id, at) in [(&old, now - 5 * AWAY_AFTER_MS), (&fresh, now)] {
                let conn = p.data.conn().unwrap();
                threads::track(&conn, NewTracked { id, direction: "out", peer: &peer, conversation: &"ab".repeat(16), session_id: &session, chat_message: None, specters: &["expert".to_string()], price_micro: 0, state: "processing" }, at).unwrap();
            }
            let online = |on: bool| serde_json::json!({ "people": [{ "id": peer, "found": true, "name": "Deniz", "photo": null, "specters": [{ "id": "expert", "kind": "expert", "name": null, "description": null, "card": "", "price_micro": 0, "model": null, "workspace": false, "prestige": null, "online": on }] }] });
            fake.json("POST", collective_protocol::discovery::paths::INSPECT, online(false));
            check_away(app.handle(), &p.state, &p.data).await;
            let state_of = |id: &str| {
                let t = threads::tracked(&p.data.conn().unwrap(), id).unwrap().unwrap();
                (t.state, t.reason)
            };
            assert_eq!(state_of(&old), ("queued".to_string(), Some("away".to_string())), "an offline person isn't answering: the message waits on them");
            assert_eq!(state_of(&fresh), ("processing".to_string(), None), "a message that has only just gone out isn't looked at yet");
            assert_eq!(fake.seen("POST", collective_protocol::discovery::paths::INSPECT)[0].json()["ids"], serde_json::json!([peer]));
            check_away(app.handle(), &p.state, &p.data).await;
            assert_eq!(fake.seen("POST", collective_protocol::discovery::paths::INSPECT).len(), 1, "at most one inspection a minute");
            with_pull(&p.id, |pull| pull.away_at = 0);
            fake.json("POST", collective_protocol::discovery::paths::INSPECT, online(true));
            check_away(app.handle(), &p.state, &p.data).await;
            assert_eq!(state_of(&old).1, None, "once they are back the mark goes");
            threads::set_away(&p.data.conn().unwrap(), &old, true, now).unwrap();
            threads::set_state(&p.data.conn().unwrap(), &old, "answered", None, now).unwrap();
            with_pull(&p.id, |pull| pull.away_at = 0);
            let before = fake.seen("POST", collective_protocol::discovery::paths::INSPECT).len();
            threads::set_state(&p.data.conn().unwrap(), &fresh, "answered", None, now).unwrap();
            check_away(app.handle(), &p.state, &p.data).await;
            assert_eq!(fake.seen("POST", collective_protocol::discovery::paths::INSPECT).len(), before, "nothing waiting, nothing asked");
            assert_eq!(state_of(&old), ("answered".to_string(), None));
        }

        fn event(id: i64, message: &str, conversation: &str, with: &str, happened: Happened) -> serde_json::Value {
            serde_json::to_value(Event { id, message: message.into(), conversation: conversation.into(), with: with.into(), at: id, happened }).unwrap()
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn a_sent_message_follows_its_events_and_the_reply_lands_in_the_chat() {
            let fake = Fake::current().await;
            let p = testkit::profile("outgoing-events");
            let (peer, peer_data) = p.another("Ayşe Kaya");
            p.state.sign_in(&p.id, testkit::PASSWORD, 9).unwrap();
            for id in [&p.id, &peer] {
                crate::collective::save(&p.state, id, &crate::collective::Local { started: true, ..Default::default() }).unwrap();
            }
            let me = Me::of(&p.state, &p.data).unwrap();
            let them = Me::of(&p.state, &peer_data).unwrap();
            let their_key = hex::encode(them.key.verifying_key().to_bytes());
            let parts: Arc<Mutex<HashMap<String, Vec<u8>>>> = Arc::default();
            let store = Arc::clone(&parts);
            fake.on("PUT", "/v1/messages/*", move |seen| {
                store.lock().unwrap().insert(seen.path.clone(), seen.body.clone());
                testkit::ok(serde_json::Value::Null)
            });
            let kept = Arc::clone(&parts);
            fake.on("GET", "/v1/messages/*", move |seen| match kept.lock().unwrap().get(&seen.path) {
                Some(bytes) => (200, bytes.clone()),
                None => testkit::error(404, ErrorCode::UnknownId),
            });
            fake.json("POST", "/v1/messages/*", serde_json::Value::Null);
            fake.on("POST", collective_protocol::conversations::paths::MESSAGES, |seen| testkit::ok(json!({ "id": seen.json()["id"], "held_micro": 2_000_000, "parts": 1 })));
            fake.on("POST", "/v1/messages/{id}/replies", |seen| testkit::ok(json!({ "parts": 1, "held_micro": 0, "echo": seen.json()["id"] })));
            fake.json("GET", "/v1/profiles/{id}", json!({ "id": peer, "name": "Ayşe Kaya", "photo": null, "public_key": their_key }));
            fake.json("POST", "/v1/outbox/*", serde_json::Value::Null);
            fake.json("DELETE", "/v1/messages/{id}", serde_json::Value::Null);
            let session = crate::chat::store::create_session(&p.data.conn().unwrap(), "Ayşe", 1).unwrap().id;
            let conversation = "cd34".repeat(8);
            let letter = Letter::text("Kitabı bitirdin mi?");
            let delivered = send(&p.state, &p.data, Message { peer: &peer, conversation: &conversation, session: &session, kind: "h2a", specters: &["bond".to_string()], price_micro: 2_000_000, letter: &letter, chat_message: None }).await.unwrap();
            assert_eq!(delivered.held_micro, 2_000_000);
            let tracked = threads::tracked(&p.data.conn().unwrap(), &delivered.id).unwrap().unwrap();
            assert_eq!((tracked.state.as_str(), tracked.held_micro), ("queued", 2_000_000));

            talk::reply(&them, &delivered.id, &hex::encode(me.key.verifying_key().to_bytes()), &Letter::text("Bitirdim, çok sevdim.")).await.unwrap();
            let reply = fake.seen("POST", "/v1/messages/{id}/replies")[0].json()["id"].as_str().unwrap().to_string();
            let events = vec![
                event(1, &delivered.id, &conversation, &peer, Happened::Started),
                event(2, &delivered.id, &conversation, &peer, Happened::Reply { reply, bytes: 0, parts: 1, from_key: their_key.clone() }),
                event(3, &delivered.id, &conversation, &peer, Happened::Finished { charged_micro: 1_800_000, refunded_micro: 200_000 }),
                event(4, &talk::new_id(), &conversation, &peer, Happened::Started),
            ];
            fake.json("GET", collective_protocol::conversations::paths::OUTBOX, json!({ "events": events }));
            let app = p.app();
            kick(app.handle(), Arc::clone(&p.data));
            let started = std::time::Instant::now();
            while fake.seen("POST", "/v1/outbox/*").len() < 4 {
                assert!(started.elapsed() < std::time::Duration::from_secs(10), "events were not acknowledged: {:?}", fake.seen("POST", "/v1/outbox/*").len());
                tokio::time::sleep(std::time::Duration::from_millis(10)).await;
            }
            let conn = p.data.conn().unwrap();
            let done = threads::tracked(&conn, &delivered.id).unwrap().unwrap();
            assert_eq!((done.state.as_str(), done.charged_micro, done.reason.as_deref()), ("answered", Some(1_800_000), None));
            assert_eq!(threads::exchange(&conn, &delivered.id).unwrap(), ("Kitabı bitirdin mi?".to_string(), "Bitirdim, çok sevdim.".to_string()));
            let messages = crate::chat::store::messages(&conn, &session).unwrap();
            assert!(messages.iter().any(|m| m.role == "assistant" && m.content.to_string().contains("Bitirdim, çok sevdim.")), "the reply is in the chat");
            assert_eq!(threads::letters_from(&conn, &peer).unwrap().len(), 1, "the signed reply is kept as evidence");
            drop(conn);

            let second = send(&p.state, &p.data, Message { peer: &peer, conversation: &conversation, session: &session, kind: "h2a", specters: &["bond".to_string()], price_micro: 2_000_000, letter: &letter, chat_message: None }).await.unwrap();
            fake.json("GET", collective_protocol::conversations::paths::OUTBOX, json!({ "events": [event(5, &second.id, &conversation, &peer, Happened::Dropped { reason: DropReason::PriceChanged, refunded_micro: 2_000_000, price_micro: Some(3_000_000) })] }));
            kick(app.handle(), Arc::clone(&p.data));
            while threads::tracked(&p.data.conn().unwrap(), &second.id).unwrap().unwrap().state != "dropped" {
                assert!(started.elapsed() < std::time::Duration::from_secs(20));
                tokio::time::sleep(std::time::Duration::from_millis(10)).await;
            }
            assert_eq!(threads::tracked(&p.data.conn().unwrap(), &second.id).unwrap().unwrap().reason.as_deref(), Some("price_changed"));
            cancel(&p.state, &p.data, &second.id).await.unwrap();
            assert_eq!(threads::tracked(&p.data.conn().unwrap(), &second.id).unwrap().unwrap().state, "cancelled");
        }

        #[tokio::test]
        async fn a_message_the_server_refuses_is_dropped_with_its_reason() {
            let fake = Fake::current().await;
            let p = testkit::profile("outgoing-refused");
            crate::collective::save(&p.state, &p.id, &crate::collective::Local { started: true, ..Default::default() }).unwrap();
            let peer = "ef".repeat(16);
            let key = hex::encode(collective_protocol::SigningKey::from_bytes(&[5u8; 32]).verifying_key().to_bytes());
            fake.json("GET", "/v1/profiles/{id}", json!({ "id": peer, "name": "Can", "photo": null, "public_key": key }));
            fake.json("DELETE", "/v1/messages/{id}", serde_json::Value::Null);
            let session = crate::chat::store::create_session(&p.data.conn().unwrap(), "Can", 1).unwrap().id;
            let letter = Letter::text("Merhaba");
            for (code, reason) in [(ErrorCode::QueueFull, "queue_full"), (ErrorCode::PriceChanged, "price_changed"), (ErrorCode::InsufficientBalance, "balance"), (ErrorCode::Unreachable, "unreachable")] {
                fake.fail("POST", collective_protocol::conversations::paths::MESSAGES, 409, code);
                let conversation = talk::new_id();
                assert!(send(&p.state, &p.data, Message { peer: &peer, conversation: &conversation, session: &session, kind: "a2a", specters: &["expert".to_string()], price_micro: 0, letter: &letter, chat_message: None }).await.is_err());
                let all = threads::tracked_conversation(&p.data.conn().unwrap(), &peer, &conversation).unwrap();
                assert_eq!((all[0].state.as_str(), all[0].reason.as_deref()), ("dropped", Some(reason)));
            }
        }
    }
}
