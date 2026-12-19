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

#[derive(Default)]
struct Pull {
    pulling: bool,
    again: bool,
}

fn pulls() -> &'static Mutex<HashMap<String, Pull>> {
    static PULLS: OnceLock<Mutex<HashMap<String, Pull>>> = OnceLock::new();
    PULLS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn with_pull<R>(profile: &str, f: impl FnOnce(&mut Pull) -> R) -> R {
    let mut pulls = pulls().lock().unwrap_or_else(|e| e.into_inner());
    f(pulls.entry(profile.to_string()).or_default())
}

pub fn kick(app: &AppHandle, data: Arc<UserData>) {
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
            pull(&app, &data).await;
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

fn emit(app: &AppHandle) {
    crate::alerts::emit_all(app, super::incoming::CHANGED_EVENT, ());
}

async fn pull(app: &AppHandle, data: &Arc<UserData>) {
    let Some(state) = app.try_state::<AppState>() else { return };
    let Ok(me) = Me::of(&state, data) else { return };
    let Ok(outbox) = talk::outbox(&me).await else { return };
    for event in outbox.events {
        if handle(app, &state, data, &me, &event).await.is_ok() {
            let _ = talk::ack(&me, event.id).await;
        }
    }
    super::ratings::flush(&state, data).await;
    emit(app);
}

async fn handle(app: &AppHandle, state: &AppState, data: &Arc<UserData>, me: &Me, event: &Event) -> AppResult<()> {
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
            threads::keep_letter(&*data.conn()?, reply, &tracked.id, &tracked.peer, &letter, now)?;
            threads::add_answered(&*data.conn()?, &tracked.id, &letter.head.text)?;
            if let Some(thread) = thread.filter(|t| t.session_id == tracked.session_id) {
                arrive(app, state, data, &thread, &tracked, &letter).await?;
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
                let origin = json!({ "kind": "collective_dropped", "peer": tracked.peer, "name": name, "conversation": thread.conversation, "message": tracked.id, "reason": reason_name(*reason) });
                let text = match reason {
                    DropReason::PriceChanged => crate::t!("ai.chat.collective_price_changed", name = name, price = price_micro.map(super::format_credits).unwrap_or_default()),
                    DropReason::Balance => crate::t!("ai.chat.collective_no_balance", name = name),
                    _ => crate::t!("ai.chat.collective_dropped", name = name),
                };
                if super::incoming::wake(app, data, &thread.session_id, text.clone(), Vec::new(), origin.clone()).await.is_none() {
                    let _ = crate::commands::chat::send_as(app, state, Arc::clone(data), thread.session_id.clone(), text, Vec::new(), None, Some(origin)).await;
                }
            }
            let refused = match reason {
                DropReason::PriceChanged => Some(crate::t!("core.collective.talk.job_price_changed", price = price_micro.map(super::format_credits).unwrap_or_default())),
                DropReason::Balance => Some(crate::t!("core.collective.talk.job_no_balance")),
                _ => None,
            };
            if let (Some(thread), Some(text)) = (thread.filter(|t| t.kind == "h2a"), refused.filter(|_| tracked.chat_message.is_none())) {
                notice(app, data, &thread, &tracked, &text)?;
            }
        }
    }
    Ok(())
}

async fn arrive(app: &AppHandle, state: &AppState, data: &Arc<UserData>, thread: &Thread, tracked: &threads::Tracked, letter: &Letter) -> AppResult<()> {
    let name = threads::name_of(&*data.conn()?, &tracked.peer).unwrap_or_default();
    let text = letter.head.text.clone();
    let files = super::cards::stage(data, &thread.session_id, letter).await;
    if thread.kind == "a2a" {
        let origin = json!({ "kind": "collective_reply", "peer": tracked.peer, "name": name, "conversation": thread.conversation, "message": tracked.id, "specters": tracked.specters });
        let text = if text.trim().is_empty() && files.is_empty() { "…".to_string() } else { text };
        if let Some(done) = super::incoming::wake(app, data, &thread.session_id, text.clone(), files.clone(), origin.clone()).await {
            return done;
        }
        crate::commands::chat::send_as(app, state, Arc::clone(data), thread.session_id.clone(), if text.trim().is_empty() && files.is_empty() { "…".into() } else { text }, files, None, Some(origin)).await?;
        return Ok(());
    }
    let attachments = if files.is_empty() { json!([]) } else { crate::chat::prepare_turn(data, &thread.session_id, "", &files, None)?.0["attachments"].take() };
    let conn = data.conn()?;
    let content = json!({ "blocks": [{ "type": "text", "text": text }], "attachments": attachments, "origin": { "kind": "collective_reply", "peer": tracked.peer, "message": tracked.id } });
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

fn notice(app: &AppHandle, data: &Arc<UserData>, thread: &Thread, tracked: &threads::Tracked, text: &str) -> AppResult<()> {
    notice_in(app, data, &thread.session_id, &tracked.peer, &tracked.id, text)
}

pub(super) fn notice_in(app: &AppHandle, data: &Arc<UserData>, session: &str, peer: &str, message: &str, text: &str) -> AppResult<()> {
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
    threads::set_state(&*data.conn()?, id, "cancelled", Some("cancelled"), crate::commands::now_ms())
}

pub async fn forget_session(state: &AppState, data: &UserData, session: &str) -> AppResult<()> {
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

const PAID_WITHOUT_ASKING: &str = "collective.paid_contact";

pub fn paid_without_asking(data: &UserData) -> bool {
    data.conn().ok().and_then(|c| crate::db::get_setting(&c, PAID_WITHOUT_ASKING).ok().flatten()).as_deref() == Some("1")
}

pub fn set_paid_without_asking(data: &UserData, on: bool) -> AppResult<()> {
    crate::db::set_setting(&*data.conn()?, PAID_WITHOUT_ASKING, if on { "1" } else { "0" })
}

#[cfg(test)]
mod tests {
    mod integration {
        use super::super::*;
        use crate::collective::testkit::{self, Fake};

        fn thread(direction: &str, kind: &str, peer: &str, conversation: &str, session: &str) -> Thread {
            Thread { direction: direction.into(), peer: peer.into(), conversation: conversation.into(), kind: kind.into(), session_id: session.into(), specters: vec!["legacy".into()], created_at: 1 }
        }

        #[tokio::test]
        async fn deleting_a_conversation_never_touches_the_callers_queue_and_cancels_only_what_this_profile_sent() {
            let fake = Fake::current().await;
            let p = testkit::profile("forget-session");
            crate::collective::save(&p.state, &p.id, &crate::collective::Local { started: true, ..Default::default() }).unwrap();
            let caller = "c".repeat(32);
            for (kind, conversation) in [("a2a", "11"), ("in", "12"), ("h2a", "13")] {
                let session = crate::chat::store::create_session(&p.data.conn().unwrap(), "gelen", 1).unwrap().id;
                threads::add_thread(&*p.data.conn().unwrap(), &thread("in", kind, &caller, &conversation.repeat(16), &session)).unwrap();
                forget_session(&p.state, &p.data, &session).await.unwrap();
            }
            assert!(fake.all().is_empty(), "an incoming conversation is deleted only here: {:?}", fake.all().iter().map(|s| format!("{} {}", s.method, s.path)).collect::<Vec<_>>());

            let out = crate::chat::store::create_session(&p.data.conn().unwrap(), "giden", 2).unwrap().id;
            let conversation = "ab".repeat(16);
            threads::add_thread(&*p.data.conn().unwrap(), &thread("out", "a2a", &caller, &conversation, &out)).unwrap();
            fake.json("DELETE", "/v1/conversations/{id}", serde_json::Value::Null);
            forget_session(&p.state, &p.data, &out).await.unwrap();
            let sent: Vec<String> = fake.all().iter().map(|s| format!("{} {}", s.method, s.path)).collect();
            assert_eq!(sent, [format!("DELETE /v1/conversations/{conversation}")]);
            assert!(fake.all().iter().all(|s| !s.path.starts_with(collective_protocol::conversations::paths::INBOX)));
        }
    }
}
