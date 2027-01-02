use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock};

use collective_protocol::conversations::{owner_share, SentBy};
use collective_protocol::offers::{paths, Offer, OfferAccept, OfferAccepted, OfferCause, OfferDeliver, OfferLetter, OfferMake, OfferState, Offers, FILE_KIND, FILE_MIME, FILE_NAME};
use reqwest::Method;
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

use super::client::{Client, Fail, Signer};
use super::letters::{FileHead, Letter};
use super::talk::Me;
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::user_data::UserData;

pub const SINCE: &str = "collective.offers.since";
pub const PAY_LIMIT: &str = "collective.pay_limit";
pub const CREDIT_USD: &str = "collective.credit_usd";

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Kept {
    pub id: String,
    pub conversation: String,
    pub owner: String,
    pub caller: String,
    pub specters: Vec<String>,
    pub price_micro: i64,
    pub delivery_hours: u32,
    pub state: OfferState,
    pub created_at: i64,
    pub expires_at: i64,
    pub accepted_at: Option<i64>,
    pub deadline_at: Option<i64>,
    pub closed_at: Option<i64>,
    pub accept_message: Option<String>,
    pub delivered_message: Option<String>,
    pub delivered_reply: Option<String>,
    pub accepted_by: Option<String>,
    pub declined_by: Option<String>,
    pub spec: Option<String>,
    pub reply: Option<String>,
    pub session_id: Option<String>,
    pub told: Option<String>,
    pub cause: Option<String>,
    pub chain: Option<String>,
    pub updated_at: i64,
}

impl Kept {
    pub fn peer_of(&self, me: &str) -> &str {
        if self.owner == me {
            &self.caller
        } else {
            &self.owner
        }
    }

    pub fn letter(&self) -> Option<OfferLetter> {
        Some(OfferLetter { id: self.id.clone(), spec: self.spec.clone()?, price_micro: self.price_micro, delivery_hours: self.delivery_hours, expires_at: self.expires_at })
    }
}

pub fn state_name(state: OfferState) -> &'static str {
    match state {
        OfferState::Open => "open",
        OfferState::Accepted => "accepted",
        OfferState::Delivered => "delivered",
        OfferState::Declined => "declined",
        OfferState::Withdrawn => "withdrawn",
        OfferState::Expired => "expired",
        OfferState::Refunded => "refunded",
        OfferState::Abandoned => "abandoned",
        OfferState::Unknown => "unknown",
    }
}

fn state_of(name: &str) -> OfferState {
    serde_json::from_value(Value::String(name.to_string())).unwrap_or(OfferState::Unknown)
}

pub fn cause_name(cause: OfferCause) -> &'static str {
    match cause {
        OfferCause::Expired => "expired",
        OfferCause::Superseded => "superseded",
        OfferCause::Declined => "declined",
        OfferCause::Withdrawn => "withdrawn",
        OfferCause::Delivered => "delivered",
        OfferCause::Cancelled => "cancelled",
        OfferCause::OwnerDropped => "owner_dropped",
        OfferCause::Blocked => "blocked",
        OfferCause::Paused => "paused",
        OfferCause::BlockedOrPaused => "blocked_or_paused",
        OfferCause::SpecterUnavailable => "specter_unavailable",
        OfferCause::CopyDeleted => "copy_deleted",
        OfferCause::WorkspaceOff => "workspace_off",
        OfferCause::Unknown => "unknown",
    }
}

pub fn refund_reason(cause: Option<&str>) -> &'static str {
    match cause {
        Some("expired") => "expired",
        Some("owner_dropped") => "owner_dropped",
        Some("blocked") | Some("blocked_or_paused") => "blocked",
        Some("paused") => "paused",
        Some("specter_unavailable") => "specter_unavailable",
        Some("copy_deleted") => "copy_deleted",
        Some("workspace_off") => "workspace_off",
        _ => "other",
    }
}

fn by_name(by: Option<SentBy>) -> Option<&'static str> {
    match by? {
        SentBy::Human => Some("human"),
        SentBy::Agent => Some("agent"),
        SentBy::Unknown => None,
    }
}

const KEPT: &str = "SELECT id, conversation, owner, caller, specters, price_micro, delivery_hours, state, created_at, expires_at, accepted_at, deadline_at, closed_at, accept_message, delivered_message, delivered_reply, accepted_by, declined_by, spec, reply, session_id, told, updated_at, cause, chain FROM collective_offers";

fn kept_row(r: &rusqlite::Row) -> rusqlite::Result<Kept> {
    Ok(Kept {
        id: r.get(0)?,
        conversation: r.get(1)?,
        owner: r.get(2)?,
        caller: r.get(3)?,
        specters: r.get::<_, String>(4).ok().and_then(|raw| serde_json::from_str(&raw).ok()).unwrap_or_default(),
        price_micro: r.get(5)?,
        delivery_hours: r.get::<_, i64>(6)?.clamp(0, u32::MAX as i64) as u32,
        state: state_of(&r.get::<_, String>(7)?),
        created_at: r.get(8)?,
        expires_at: r.get(9)?,
        accepted_at: r.get(10)?,
        deadline_at: r.get(11)?,
        closed_at: r.get(12)?,
        accept_message: r.get(13)?,
        delivered_message: r.get(14)?,
        delivered_reply: r.get(15)?,
        accepted_by: r.get(16)?,
        declined_by: r.get(17)?,
        spec: r.get(18)?,
        reply: r.get(19)?,
        session_id: r.get(20)?,
        told: r.get(21)?,
        updated_at: r.get(22)?,
        cause: r.get(23)?,
        chain: r.get(24)?,
    })
}

pub fn get(conn: &Connection, id: &str) -> AppResult<Option<Kept>> {
    Ok(conn.query_row(&format!("{KEPT} WHERE id = ?1"), params![id], kept_row).optional()?)
}

pub fn in_conversation(conn: &Connection, conversation: &str) -> AppResult<Vec<Kept>> {
    let mut stmt = conn.prepare(&format!("{KEPT} WHERE conversation = ?1 ORDER BY created_at, id"))?;
    let rows = stmt.query_map(params![conversation], kept_row)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn live_in(conn: &Connection, conversation: &str) -> AppResult<Option<Kept>> {
    Ok(in_conversation(conn, conversation)?.into_iter().rev().find(|o| o.state.is_live()))
}

pub fn for_session(conn: &Connection, session: &str) -> AppResult<Vec<Kept>> {
    let mut stmt = conn.prepare(&format!("{KEPT} WHERE session_id = ?1 OR conversation IN (SELECT conversation FROM collective_threads WHERE session_id = ?1) ORDER BY created_at, id"))?;
    let rows = stmt.query_map(params![session], kept_row)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn any_live(conn: &Connection) -> bool {
    conn.query_row("SELECT EXISTS (SELECT 1 FROM collective_offers WHERE state IN ('open', 'accepted'))", [], |r| r.get::<_, bool>(0)).unwrap_or(false)
}

// A step this computer has just taken on the server (accept, decline, withdraw, deliver) is written to the mirror at
// once and moves the row one past the version it changed (`updated_at + 1`, never local time), so a sync page read
// before the step and stored after it (the background sync runs beside the step) is older and never puts the offer back.
pub fn upsert(conn: &Connection, offer: &Offer) -> AppResult<Option<OfferState>> {
    let before: Option<(String, i64)> = conn.query_row("SELECT state, updated_at FROM collective_offers WHERE id = ?1", params![offer.id], |r| Ok((r.get(0)?, r.get(1)?))).optional()?;
    if before.as_ref().is_some_and(|(_, at)| *at > offer.updated_at) {
        return Ok(None);
    }
    conn.execute(
        "INSERT INTO collective_offers (id, conversation, owner, caller, specters, price_micro, delivery_hours, state, created_at, expires_at, accepted_at, deadline_at, closed_at, accept_message, delivered_message, delivered_reply, accepted_by, updated_at, cause)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19)
         ON CONFLICT (id) DO UPDATE SET state = excluded.state, price_micro = excluded.price_micro, delivery_hours = excluded.delivery_hours, expires_at = excluded.expires_at, accepted_at = excluded.accepted_at, deadline_at = excluded.deadline_at, closed_at = excluded.closed_at, accept_message = excluded.accept_message, delivered_message = excluded.delivered_message, delivered_reply = excluded.delivered_reply, accepted_by = COALESCE(excluded.accepted_by, collective_offers.accepted_by), updated_at = excluded.updated_at, cause = excluded.cause",
        params![
            offer.id,
            offer.conversation,
            offer.owner,
            offer.caller,
            serde_json::to_string(&offer.specters).unwrap_or_else(|_| "[]".into()),
            offer.price_micro,
            offer.delivery_hours,
            state_name(offer.state),
            offer.created_at,
            offer.expires_at,
            offer.accepted_at,
            offer.deadline_at,
            offer.closed_at,
            offer.accept_message,
            offer.delivered_message,
            offer.delivered_reply,
            by_name(offer.accepted_by),
            offer.updated_at,
            offer.cause.map(cause_name)
        ],
    )?;
    let previous = before.map(|(state, _)| state_of(&state));
    Ok(match previous {
        Some(state) if state == offer.state => None,
        Some(state) => Some(state),
        None => Some(OfferState::Unknown),
    })
}

pub fn keep_spec(conn: &Connection, id: &str, spec: &str, reply: Option<&str>, session: Option<&str>) -> AppResult<()> {
    conn.execute("UPDATE collective_offers SET spec = ?2, reply = COALESCE(?3, reply), session_id = COALESCE(?4, session_id) WHERE id = ?1", params![id, spec, reply, session])?;
    Ok(())
}

pub fn set_session(conn: &Connection, id: &str, session: &str) -> AppResult<()> {
    conn.execute("UPDATE collective_offers SET session_id = ?2 WHERE id = ?1 AND session_id IS NULL", params![id, session])?;
    Ok(())
}

pub fn set_chain(conn: &Connection, id: &str, chain: &str) -> AppResult<()> {
    conn.execute("UPDATE collective_offers SET chain = ?2 WHERE id = ?1 AND chain IS NULL", params![id, chain])?;
    Ok(())
}

pub fn chain_for(conn: &Connection, kept: &Kept) -> Option<String> {
    kept.accept_message.as_deref().and_then(|m| super::threads::chain_of(conn, m)).or_else(|| kept.chain.clone())
}

pub fn set_declined_by(conn: &Connection, id: &str, by: &str) -> AppResult<()> {
    conn.execute("UPDATE collective_offers SET declined_by = ?2 WHERE id = ?1", params![id, by])?;
    Ok(())
}

pub fn set_told(conn: &Connection, id: &str, state: OfferState) -> AppResult<()> {
    conn.execute("UPDATE collective_offers SET told = ?2 WHERE id = ?1", params![id, state_name(state)])?;
    Ok(())
}

fn signer(me: &Me) -> Signer<'_> {
    Signer { id: &me.id, key: &me.key }
}

pub async fn make(me: &Me, ask: &OfferMake) -> Result<Offer, Fail> {
    Client::new()?.signed(&signer(me), Method::POST, paths::OFFERS, Some(ask)).await
}

pub async fn page(me: &Me, since: i64) -> Result<Offers, Fail> {
    Client::new()?.signed::<(), _>(&signer(me), Method::GET, &format!("{}?since={since}", paths::OFFERS), None).await
}

pub async fn accept_on_server(me: &Me, id: &str, ask: &OfferAccept) -> Result<OfferAccepted, Fail> {
    Client::new()?.signed(&signer(me), Method::POST, &paths::accept(id), Some(ask)).await
}

async fn post_empty(me: &Me, path: &str) -> Result<(), Fail> {
    Client::new()?.signed_raw(&signer(me), Method::POST, path, Vec::new(), false).await.map(|_| ())
}

pub async fn decline_on_server(me: &Me, id: &str) -> Result<(), Fail> {
    post_empty(me, &paths::decline(id)).await
}

pub async fn withdraw_on_server(me: &Me, id: &str) -> Result<(), Fail> {
    post_empty(me, &paths::withdraw(id)).await
}

pub async fn deliver_on_server(me: &Me, id: &str, ask: &OfferDeliver) -> Result<(), Fail> {
    let body = serde_json::to_vec(ask).map_err(|e| Fail::App(AppError::Internal(e.to_string())))?;
    Client::new()?.signed_raw(&signer(me), Method::POST, &paths::deliver(id), body, true).await.map(|_| ())
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Delivery {
    pub offer: String,
    pub message: String,
    pub reply: String,
    pub sent: bool,
}

fn delivery_row(r: &rusqlite::Row) -> rusqlite::Result<Delivery> {
    Ok(Delivery { offer: r.get(0)?, message: r.get(1)?, reply: r.get(2)?, sent: r.get::<_, i64>(3)? != 0 })
}

const DELIVERY: &str = "SELECT id, delivery_message, delivery_reply, delivery_sent FROM collective_offers WHERE delivery_message IS NOT NULL AND delivery_reply IS NOT NULL";

pub fn pending_delivery(conn: &Connection, id: &str) -> AppResult<Option<Delivery>> {
    Ok(conn.query_row(&format!("{DELIVERY} AND id = ?1"), params![id], delivery_row).optional()?)
}

pub fn pending_deliveries(conn: &Connection) -> AppResult<Vec<Delivery>> {
    let mut stmt = conn.prepare(&format!("{DELIVERY} ORDER BY id"))?;
    let rows = stmt.query_map([], delivery_row)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn begin_delivery(conn: &Connection, id: &str, message: &str, reply: &str) -> AppResult<()> {
    conn.execute("UPDATE collective_offers SET delivery_message = ?2, delivery_reply = ?3, delivery_sent = 0 WHERE id = ?1", params![id, message, reply])?;
    Ok(())
}

pub fn delivery_sent(conn: &Connection, id: &str) -> AppResult<()> {
    conn.execute("UPDATE collective_offers SET delivery_sent = 1 WHERE id = ?1 AND delivery_reply IS NOT NULL", params![id])?;
    Ok(())
}

fn end_delivery(conn: &Connection, id: &str) -> AppResult<()> {
    conn.execute("UPDATE collective_offers SET delivery_message = NULL, delivery_reply = NULL, delivery_sent = 0 WHERE id = ?1", params![id])?;
    Ok(())
}

#[derive(Debug)]
pub enum Recorded {
    Done,
    Waiting,
    Missing,
    Closed(AppError),
}

pub async fn record_delivery(me: &Me, data: &UserData, delivery: &Delivery) -> Recorded {
    if let Ok(conn) = data.conn() {
        if get(&conn, &delivery.offer).ok().flatten().is_some_and(|k| k.state == OfferState::Delivered && k.delivered_reply.as_deref() == Some(delivery.reply.as_str())) {
            let _ = end_delivery(&conn, &delivery.offer);
            return Recorded::Done;
        }
    }
    let told = deliver_on_server(me, &delivery.offer, &OfferDeliver { message: delivery.message.clone(), reply: delivery.reply.clone() }).await;
    let Ok(conn) = data.conn() else { return Recorded::Waiting };
    match told {
        Ok(()) => {
            crate::noted::kept(
                "collective_offer_delivered",
                conn.execute(
                    "UPDATE collective_offers SET state = 'delivered', delivered_message = ?2, delivered_reply = ?3, closed_at = COALESCE(closed_at, ?4), updated_at = updated_at + 1 WHERE id = ?1 AND state = 'accepted'",
                    params![delivery.offer, delivery.message, delivery.reply, crate::commands::now_ms()],
                ),
            );
            let _ = end_delivery(&conn, &delivery.offer);
            Recorded::Done
        }
        Err(fail) if super::outgoing::retried(&fail) => Recorded::Waiting,
        Err(fail) => {
            let _ = end_delivery(&conn, &delivery.offer);
            match super::talk::code_of(&fail) {
                Some(collective_protocol::ErrorCode::UnknownId | collective_protocol::ErrorCode::MissingChunks) if !delivery.sent => Recorded::Missing,
                _ => Recorded::Closed(failure(fail)),
            }
        }
    }
}

pub fn delivery_lock(offer: &str) -> Arc<tokio::sync::Mutex<()>> {
    static LOCKS: OnceLock<Mutex<HashMap<String, Arc<tokio::sync::Mutex<()>>>>> = OnceLock::new();
    let mut all = LOCKS.get_or_init(Default::default).lock().unwrap_or_else(|e| e.into_inner());
    Arc::clone(all.entry(offer.to_string()).or_default())
}

pub async fn flush_deliveries<R: tauri::Runtime>(app: &AppHandle<R>, state: &AppState, data: &Arc<UserData>) -> usize {
    let waiting = data.conn().ok().and_then(|c| pending_deliveries(&c).ok()).unwrap_or_default();
    if waiting.is_empty() {
        return 0;
    }
    let Ok(me) = Me::of(state, data) else { return waiting.len() };
    let mut left = 0;
    for delivery in &waiting {
        let lock = delivery_lock(&delivery.offer);
        let Ok(_guard) = lock.try_lock() else {
            left += 1;
            continue;
        };
        let current = data.conn().ok().and_then(|c| pending_delivery(&c, &delivery.offer).ok().flatten());
        let Some(current) = current else { continue };
        if matches!(record_delivery(&me, data, &current).await, Recorded::Waiting) {
            left += 1;
        }
    }
    if left < waiting.len() {
        kick(app, Arc::clone(data));
        crate::alerts::emit_for(app, &data.profile_id, super::incoming::CHANGED_EVENT, ());
    }
    left
}

pub fn failure(fail: Fail) -> AppError {
    if let Some(gift) = super::talk::gift_only(&fail) {
        return gift;
    }
    let key = match &fail {
        Fail::Api(body) => match body.code {
            collective_protocol::ErrorCode::InsufficientBalance | collective_protocol::ErrorCode::CreditKeyRotated => "core.collective.offers.errors.balance",
            collective_protocol::ErrorCode::PriceChanged => "core.collective.offers.errors.changed",
            collective_protocol::ErrorCode::AlreadyStarted => "core.collective.offers.errors.already",
            collective_protocol::ErrorCode::NotPermitted => "core.collective.offers.errors.not_permitted",
            collective_protocol::ErrorCode::OffersUnsupported => "core.collective.offers.errors.caller_old",
            collective_protocol::ErrorCode::OfferClosed => "core.collective.offers.errors.not_open",
            collective_protocol::ErrorCode::WorkspaceOff => "core.collective.offers.errors.workspace_off",
            collective_protocol::ErrorCode::UnknownId => "core.collective.offers.errors.unknown",
            collective_protocol::ErrorCode::Unreachable | collective_protocol::ErrorCode::CopyDeleted | collective_protocol::ErrorCode::CopyRemoved => "core.collective.talk.unreachable",
            _ => "",
        },
        Fail::App(_) => "",
    };
    if key.is_empty() {
        super::talk::failure(fail)
    } else {
        AppError::Validation(crate::i18n::t(key))
    }
}

pub fn take_letter(letter: &Letter) -> (Letter, Vec<OfferLetter>) {
    let mut rest = Letter { head: super::letters::Head { files: Vec::new(), ..letter.head.clone() }, files: Vec::new() };
    let mut offers = Vec::new();
    for (head, bytes) in letter.head.files.iter().zip(&letter.files) {
        if head.kind.as_deref() == Some(FILE_KIND) {
            if let Ok(found) = serde_json::from_slice::<OfferLetter>(bytes) {
                if found.is_sound() {
                    offers.push(found);
                }
            }
            continue;
        }
        rest.head.files.push(head.clone());
        rest.files.push(bytes.clone());
    }
    (rest, offers)
}

pub fn put_letter(letter: &mut Letter, offer: &OfferLetter) -> AppResult<()> {
    let bytes = serde_json::to_vec(offer).map_err(|e| AppError::Internal(e.to_string()))?;
    letter.head.files.push(FileHead { name: FILE_NAME.into(), mime: FILE_MIME.into(), size: bytes.len() as u64, kind: Some(FILE_KIND.into()) });
    letter.files.push(bytes);
    Ok(())
}

pub fn made_in(content: &Value) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for block in content.get("blocks").and_then(Value::as_array).into_iter().flatten() {
        if block.get("type").and_then(Value::as_str) != Some("tool") || block.get("status").and_then(Value::as_str) != Some("done") {
            continue;
        }
        if !block.get("name").and_then(Value::as_str).is_some_and(|n| n.ends_with(crate::tools::collective::OFFER_MAKE)) {
            continue;
        }
        let result = block.get("result").and_then(Value::as_str).and_then(|r| serde_json::from_str::<Value>(r).ok());
        if let Some(id) = result.as_ref().and_then(|r| r.get("offer_id")).and_then(Value::as_str) {
            if !out.iter().any(|known| known == id) {
                out.push(id.to_string());
            }
        }
    }
    out
}

fn syncing() -> &'static Mutex<HashMap<String, (bool, bool)>> {
    static SYNCING: OnceLock<Mutex<HashMap<String, (bool, bool)>>> = OnceLock::new();
    SYNCING.get_or_init(Default::default)
}

pub fn kick<R: tauri::Runtime>(app: &AppHandle<R>, data: Arc<UserData>) {
    let start = {
        let mut all = syncing().lock().unwrap_or_else(|e| e.into_inner());
        let entry = all.entry(data.profile_id.clone()).or_default();
        if entry.0 {
            entry.1 = true;
            false
        } else {
            *entry = (true, false);
            true
        }
    };
    if !start {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            let _ = crate::kept::run("collective_offers", &data.profile_id, sync(&app, &data)).await;
            let again = {
                let mut all = syncing().lock().unwrap_or_else(|e| e.into_inner());
                let entry = all.entry(data.profile_id.clone()).or_default();
                if entry.1 {
                    entry.1 = false;
                    true
                } else {
                    entry.0 = false;
                    false
                }
            };
            if !again {
                break;
            }
        }
    });
}

pub fn synced_once(profile: &str) -> bool {
    static ONCE: OnceLock<Mutex<std::collections::HashSet<String>>> = OnceLock::new();
    !ONCE.get_or_init(Default::default).lock().unwrap_or_else(|e| e.into_inner()).insert(profile.to_string())
}

pub async fn sync<R: tauri::Runtime>(app: &AppHandle<R>, data: &Arc<UserData>) -> AppResult<usize> {
    let Some(state) = app.try_state::<AppState>() else { return Ok(0) };
    let me = Me::of(&state, data)?;
    let mut since: i64 = crate::db::get_setting(&*data.conn()?, SINCE)?.and_then(|v| v.parse().ok()).unwrap_or(0);
    let mut changed: Vec<(Offer, OfferState)> = Vec::new();
    loop {
        let got = page(&me, since).await.map_err(failure)?;
        let newest = got.offers.iter().map(|o| o.updated_at).max();
        {
            let conn = data.conn()?;
            for offer in &got.offers {
                if let Some(before) = upsert(&conn, offer)? {
                    changed.push((offer.clone(), before));
                }
            }
        }
        match got.next {
            Some(next) if next > since => since = next,
            Some(_) => break,
            None => {
                if let Some(newest) = newest {
                    since = since.max(newest);
                }
                break;
            }
        }
    }
    crate::db::set_setting(&*data.conn()?, SINCE, &since.to_string())?;
    for (offer, before) in &changed {
        react(app, &state, data, offer, *before).await;
    }
    if !changed.is_empty() {
        crate::alerts::emit_for(app, &data.profile_id, super::incoming::CHANGED_EVENT, ());
        let sessions: Vec<String> = data.conn().map(|c| changed.iter().filter_map(|(o, _)| get(&c, &o.id).ok().flatten().and_then(|k| k.session_id)).collect()).unwrap_or_default();
        super::changed_in(data, &sessions.iter().map(String::as_str).collect::<Vec<_>>());
    }
    Ok(changed.len())
}

pub async fn refresh<R: tauri::Runtime>(app: &AppHandle<R>, data: &Arc<UserData>, id: &str) -> AppResult<Option<Kept>> {
    sync(app, data).await?;
    crate::alerts::emit_for(app, &data.profile_id, super::incoming::CHANGED_EVENT, ());
    get(&*data.conn()?, id)
}

fn newer_in(conn: &Connection, offer: &Offer) -> bool {
    in_conversation(conn, &offer.conversation).map(|all| all.iter().any(|o| o.id != offer.id && o.created_at > offer.created_at)).unwrap_or(false)
}

fn to_tell(data: &UserData, offer: &Offer) -> Option<(String, String, Option<String>)> {
    if offer.caller != data.profile_id || !matches!(offer.state, OfferState::Withdrawn | OfferState::Expired | OfferState::Refunded) {
        return None;
    }
    let conn = data.conn().ok()?;
    let kept = get(&conn, &offer.id).ok().flatten()?;
    if kept.told.as_deref() == Some(state_name(offer.state)) {
        return None;
    }
    if offer.state == OfferState::Withdrawn && newer_in(&conn, offer) {
        crate::noted::kept("collective_offer_told", set_told(&conn, &offer.id, offer.state));
        return None;
    }
    let thread = super::threads::thread(&conn, "out", &offer.owner, &offer.conversation).ok().flatten().filter(|t| t.kind == "a2a")?;
    let name = super::threads::name_of(&conn, &offer.owner).unwrap_or_default();
    set_told(&conn, &offer.id, offer.state).ok()?;
    Some((thread.session_id, name, chain_for(&conn, &kept)))
}

pub fn refund_why(cause: Option<&str>, owner: bool, name: &str, lang: crate::i18n::Lang) -> String {
    let key = match (refund_reason(cause), owner) {
        ("expired", false) => "ai.offers.refund_why.caller.expired",
        ("owner_dropped", false) => "ai.offers.refund_why.caller.owner_dropped",
        ("blocked", false) => "ai.offers.refund_why.caller.blocked",
        ("paused", false) => "ai.offers.refund_why.caller.paused",
        ("specter_unavailable", false) => "ai.offers.refund_why.caller.specter_unavailable",
        ("copy_deleted", false) => "ai.offers.refund_why.caller.copy_deleted",
        ("workspace_off", false) => "ai.offers.refund_why.caller.workspace_off",
        (_, false) => "ai.offers.refund_why.caller.other",
        ("expired", true) => "ai.offers.refund_why.owner.expired",
        ("owner_dropped", true) => "ai.offers.refund_why.owner.owner_dropped",
        ("blocked", true) => "ai.offers.refund_why.owner.blocked",
        ("paused", true) => "ai.offers.refund_why.owner.paused",
        ("specter_unavailable", true) => "ai.offers.refund_why.owner.specter_unavailable",
        ("copy_deleted", true) => "ai.offers.refund_why.owner.copy_deleted",
        ("workspace_off", true) => "ai.offers.refund_why.owner.workspace_off",
        (_, true) => "ai.offers.refund_why.owner.other",
    };
    crate::i18n::t_in(lang, key).replace("{name}", name)
}

pub fn refund_notice(name: &str, offer: &str, price: &str, cause: Option<&str>) -> String {
    crate::t!("ai.chat.collective_offer_refunded", name = name, offer = offer, price = price, why = refund_why(cause, false, name, crate::i18n::current()))
}

fn stop_work(state: &AppState, data: &UserData, offer: &Offer) {
    if offer.owner != data.profile_id || !matches!(offer.state, OfferState::Abandoned | OfferState::Refunded) {
        return;
    }
    let Ok(conn) = data.conn() else { return };
    let Ok(Some(thread)) = super::threads::thread(&conn, "in", &offer.caller, &offer.conversation) else { return };
    let working = super::threads::tracked_in(&conn, &thread.session_id).unwrap_or_default().into_iter().any(|t| t.direction == "in" && t.state == "processing" && super::threads::chain_ended(&conn, &super::threads::chain_of(&conn, &t.id).unwrap_or(t.id)));
    if working {
        state.chat.stop(&thread.session_id);
    }
}

async fn react<R: tauri::Runtime>(app: &AppHandle<R>, state: &AppState, data: &Arc<UserData>, offer: &Offer, _before: OfferState) {
    stop_work(state, data, offer);
    let Some((session, name, chain)) = to_tell(data, offer) else { return };
    let price = super::format_credits(offer.price_micro);
    let cause = offer.cause.map(cause_name);
    let text = match offer.state {
        OfferState::Withdrawn => crate::t!("ai.chat.collective_offer_withdrawn", name = name, offer = offer.id),
        OfferState::Expired => crate::t!("ai.chat.collective_offer_expired", name = name, offer = offer.id),
        _ => refund_notice(&name, &offer.id, &price, cause),
    };
    let mut origin = json!({ "kind": "collective_offer", "peer": offer.owner, "name": name, "conversation": offer.conversation, "offer": offer.id, "state": state_name(offer.state), "cause": cause });
    if let Some((room, _)) = data.conn().ok().and_then(|c| super::rooms::of_conversation(&c, &offer.conversation).ok().flatten()) {
        origin["room"] = json!(room.id);
    }
    if super::incoming::wake(app, data, &session, text.clone(), Vec::new(), origin.clone(), chain).await.is_none() {
        if let Err(e) = super::turns::deliver(app, state, Arc::clone(data), session.clone(), text, Vec::new(), Some(origin)).await {
            crate::logs::line("collective_offer_notice_failed", &[("kind", crate::noted::Kind::kind(&e).into())]);
        }
    }
}

pub fn pay_limit(data: &UserData) -> i64 {
    data.conn().ok().and_then(|c| crate::db::get_setting(&c, PAY_LIMIT).ok().flatten()).and_then(|v| v.parse::<i64>().ok()).filter(|v| *v >= 0).unwrap_or(0)
}

pub fn set_pay_limit(data: &UserData, micro: i64) -> AppResult<i64> {
    if micro < 0 || micro % crate::specters::PRICE_STEP_MICRO != 0 {
        return Err(AppError::Validation(crate::t!("core.collective.offers.bad_limit")));
    }
    crate::db::set_setting(&*data.conn()?, PAY_LIMIT, &micro.to_string())?;
    Ok(micro)
}

pub fn raise_pay_limit(data: &UserData, micro: i64) -> AppResult<i64> {
    let step = crate::specters::PRICE_STEP_MICRO;
    let wanted = (micro.max(0) + step - 1) / step * step;
    let current = pay_limit(data);
    if wanted <= current {
        return Ok(current);
    }
    set_pay_limit(data, wanted)
}

pub fn asks_first(data: &UserData, payment_micro: i64) -> bool {
    payment_micro > 0 && payment_micro > pay_limit(data)
}

#[derive(Serialize, serde::Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct CreditUsd {
    pub low_micro_usd: i64,
    pub high_micro_usd: i64,
}

pub fn credit_usd_of(packages: &[collective_protocol::api::Package]) -> Option<CreditUsd> {
    let usd: Vec<&collective_protocol::api::Package> = packages.iter().filter(|p| p.credits > 0 && p.price_cents > 0).collect();
    let dollars: Vec<&collective_protocol::api::Package> = usd.iter().copied().filter(|p| p.currency.eq_ignore_ascii_case("usd")).collect();
    let chosen = if dollars.is_empty() { usd } else { dollars };
    let biggest = chosen.iter().max_by_key(|p| p.credits)?;
    let smallest = chosen.iter().min_by_key(|p| p.credits)?;
    let per = |p: &collective_protocol::api::Package| ((p.price_cents as i128 * 10_000 + p.credits as i128 / 2) / p.credits as i128) as i64;
    let (a, b) = (per(biggest), per(smallest));
    Some(CreditUsd { low_micro_usd: a.min(b), high_micro_usd: a.max(b) })
}

fn dollars(micro: i64, lang: crate::i18n::Lang) -> String {
    let text = format!("{:.4}", micro as f64 / 1_000_000.0);
    let text = text.trim_end_matches('0').trim_end_matches('.').to_string();
    if lang == crate::i18n::Lang::Tr {
        text.replace('.', ",")
    } else {
        text
    }
}

pub fn credit_usd_text(value: Option<CreditUsd>, lang: crate::i18n::Lang) -> String {
    match value {
        Some(v) if v.low_micro_usd == v.high_micro_usd => dollars(v.low_micro_usd, lang),
        Some(v) => format!("{}–{}", dollars(v.low_micro_usd, lang), dollars(v.high_micro_usd, lang)),
        None => crate::i18n::t_in(lang, "ai.offers.credit_usd_unknown"),
    }
}

pub fn known_credit_usd(data: &UserData) -> Option<CreditUsd> {
    data.conn().ok().and_then(|c| crate::db::get_setting(&c, CREDIT_USD).ok().flatten()).and_then(|raw| serde_json::from_str(&raw).ok())
}

pub async fn refresh_credit_usd(data: &UserData) -> Option<CreditUsd> {
    let fresh = tokio::time::timeout(std::time::Duration::from_secs(10), super::setup::packages()).await.ok().and_then(Result::ok).and_then(|list| credit_usd_of(&list.packages));
    if let (Some(value), Ok(conn)) = (fresh, data.conn()) {
        let _ = crate::db::set_setting(&conn, CREDIT_USD, &serde_json::to_string(&value).unwrap_or_default());
    }
    fresh.or_else(|| known_credit_usd(data))
}

pub fn template(lang: crate::i18n::Lang) -> &'static str {
    match lang {
        crate::i18n::Lang::Tr => include_str!("../../prompts/pricing.tr.md"),
        _ => include_str!("../../prompts/pricing.en.md"),
    }
}

fn normalized(text: &str) -> String {
    text.replace("\r\n", "\n").replace('\r', "\n").trim().to_string()
}

pub fn untouched(text: &str) -> bool {
    let given = normalized(text);
    given.is_empty() || crate::i18n::Lang::ALL.iter().any(|lang| normalized(template(*lang)) == given)
}

pub fn guide_of(specter: &crate::specters::Specter, lang: crate::i18n::Lang) -> String {
    specter.pricing_guide.clone().filter(|g| !untouched(g)).unwrap_or_else(|| template(lang).to_string())
}

pub fn filled(guide: &str, credit_usd: &str) -> String {
    guide.replace("{credit_usd}", credit_usd)
}

pub fn incoming_offers_on(data: &UserData, viewer: &crate::agent::Viewer) -> Option<(crate::collective::threads::Thread, Vec<crate::specters::Specter>)> {
    let selection = viewer.specters.as_ref()?;
    let session = viewer.session.as_deref()?;
    let conn = data.conn().ok()?;
    let thread = super::threads::thread_of_session(&conn, session).ok().flatten().filter(|t| t.direction == "in")?;
    let gate = crate::tools::SpecterGate::for_session(&conn, Some(session), selection).ok()?;
    if !gate.incoming || !gate.workspace || super::discovery::unavailable_for(data).is_some() {
        return None;
    }
    let entry = crate::tools::registry::find(data, crate::tools::registry::COLLECTIVE).ok().filter(|e| e.enabled)?;
    if !entry.tool_enabled(crate::tools::collective::OFFER_MAKE) {
        return None;
    }
    let book = crate::specters::load(&conn).ok()?;
    let chosen: Vec<crate::specters::Specter> = book.specters.into_iter().filter(|s| selection.contains(&s.id) && s.workspace).collect();
    (!chosen.is_empty()).then_some((thread, chosen))
}

pub fn status_line(conn: &Connection, conversation: &str, lang: crate::i18n::Lang) -> String {
    let Some(last) = in_conversation(conn, conversation).ok().and_then(|all| all.into_iter().last()) else { return crate::i18n::t_in(lang, "ai.offers.status.none") };
    let price = super::format_credits(last.price_micro);
    let when = |at: Option<i64>| at.map(crate::chat::iso_time).unwrap_or_default();
    match last.state {
        OfferState::Open => crate::tf_in!(lang, "ai.offers.status.open", offer = last.id, price = price, hours = last.delivery_hours, until = when(Some(last.expires_at))),
        OfferState::Accepted => crate::tf_in!(lang, "ai.offers.status.accepted", offer = last.id, price = price, deadline = when(last.deadline_at)),
        OfferState::Delivered => crate::tf_in!(lang, "ai.offers.status.delivered", offer = last.id, price = price),
        OfferState::Declined => crate::tf_in!(lang, "ai.offers.status.declined", offer = last.id),
        OfferState::Withdrawn => crate::tf_in!(lang, "ai.offers.status.withdrawn", offer = last.id),
        OfferState::Expired => crate::tf_in!(lang, "ai.offers.status.expired", offer = last.id),
        OfferState::Refunded => crate::tf_in!(lang, "ai.offers.status.refunded", offer = last.id, price = price, why = refund_why(last.cause.as_deref(), true, &super::threads::name_of(conn, &last.caller).filter(|n| !n.trim().is_empty()).unwrap_or_else(|| last.caller.clone()), lang)),
        OfferState::Abandoned => crate::tf_in!(lang, "ai.offers.status.abandoned", offer = last.id, price = price),
        OfferState::Unknown => crate::i18n::t_in(lang, "ai.offers.status.none"),
    }
}

pub fn prompt_section(data: &UserData, viewer: Option<&crate::agent::Viewer>, lang: crate::i18n::Lang) -> String {
    let Some((_, chosen)) = viewer.and_then(|v| incoming_offers_on(data, v)) else { return String::new() };
    let usd = credit_usd_text(known_credit_usd(data), lang);
    let mut guides: Vec<String> = Vec::new();
    for specter in &chosen {
        let guide = filled(&guide_of(specter, lang), &usd);
        if !guides.contains(&guide) {
            guides.push(guide);
        }
    }
    crate::tf_in!(lang, "ai.offers.procedure", max_hours = collective_protocol::offers::MAX_DELIVERY_HOURS, valid_days = collective_protocol::rules::RULES.offer_valid_days, factor = collective_protocol::offers::DEADLINE_FACTOR, guide = guides.join("\n\n---\n\n"))
}

pub fn status_section(data: &UserData, viewer: Option<&crate::agent::Viewer>, lang: crate::i18n::Lang) -> String {
    let Some((thread, _)) = viewer.and_then(|v| incoming_offers_on(data, v)) else { return String::new() };
    let status = data.conn().ok().map(|c| status_line(&c, &thread.conversation, lang)).unwrap_or_default();
    crate::tf_in!(lang, "ai.offers.status_section", status = status)
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OfferView {
    pub id: String,
    pub conversation: String,
    pub direction: &'static str,
    pub peer: String,
    pub peer_name: Option<String>,
    pub specters: Vec<String>,
    pub price_micro: i64,
    pub delivery_hours: u32,
    pub state: OfferState,
    pub created_at: i64,
    pub expires_at: i64,
    pub accepted_at: Option<i64>,
    pub deadline_at: Option<i64>,
    pub closed_at: Option<i64>,
    pub accepted_by: Option<String>,
    pub declined_by: Option<String>,
    pub spec: Option<String>,
    pub session_id: Option<String>,
    pub delivery_chat: Option<String>,
    pub earned_micro: Option<i64>,
    pub refunded_micro: Option<i64>,
    pub cause: Option<String>,
    pub updated_at: i64,
}

fn delivery_chat(conn: &Connection, me: &str, kept: &Kept) -> Option<String> {
    if kept.owner == me {
        let session = kept.session_id.as_deref()?;
        let found: Option<String> = conn
            .query_row(
                "SELECT id FROM chat_messages WHERE session_id = ?1 AND instr(content, ?2) > 0 AND instr(content, ?3) > 0 ORDER BY seq LIMIT 1",
                params![session, crate::tools::collective::OFFER_DELIVER, kept.id],
                |r| r.get(0),
            )
            .optional()
            .ok()
            .flatten();
        return found.filter(|_| kept.state == OfferState::Delivered);
    }
    let reply = kept.delivered_reply.as_deref()?;
    conn.query_row("SELECT id FROM chat_messages WHERE json_extract(content, '$.origin.reply') = ?1 ORDER BY seq LIMIT 1", params![reply], |r| r.get(0)).optional().ok().flatten()
}

pub fn view(conn: &Connection, me: &str, kept: Kept) -> OfferView {
    let mine = kept.owner == me;
    let peer = kept.peer_of(me).to_string();
    OfferView {
        delivery_chat: delivery_chat(conn, me, &kept),
        peer_name: super::threads::name_of(conn, &peer).filter(|n| !n.trim().is_empty()),
        earned_micro: (mine && kept.state == OfferState::Delivered).then(|| owner_share(kept.price_micro)),
        refunded_micro: (kept.state == OfferState::Refunded).then_some(kept.price_micro),
        direction: if mine { "in" } else { "out" },
        peer,
        id: kept.id,
        conversation: kept.conversation,
        specters: kept.specters,
        price_micro: kept.price_micro,
        delivery_hours: kept.delivery_hours,
        state: kept.state,
        created_at: kept.created_at,
        expires_at: kept.expires_at,
        accepted_at: kept.accepted_at,
        deadline_at: kept.deadline_at,
        closed_at: kept.closed_at,
        accepted_by: kept.accepted_by,
        declined_by: kept.declined_by,
        spec: kept.spec,
        session_id: kept.session_id,
        cause: kept.cause,
        updated_at: kept.updated_at,
    }
}

pub fn views_for(conn: &Connection, me: &str, session: &str) -> AppResult<Vec<OfferView>> {
    Ok(for_session(conn, session)?.into_iter().map(|k| view(conn, me, k)).collect())
}

pub struct Accepting<'a> {
    pub id: &'a str,
    pub by: SentBy,
    pub chain: Option<&'a str>,
}

pub async fn accept<R: tauri::Runtime>(app: &AppHandle<R>, state: &AppState, data: &Arc<UserData>, ask: Accepting<'_>) -> AppResult<Kept> {
    let me = Me::of(state, data)?;
    let known = get(&*data.conn()?, ask.id)?;
    let kept = match known {
        Some(kept) => kept,
        None => refresh(app, data, ask.id).await?.ok_or_else(|| AppError::Validation(crate::t!("core.collective.offers.errors.unknown")))?,
    };
    if kept.caller != me.id {
        return Err(AppError::Validation(crate::t!("core.collective.offers.errors.not_yours")));
    }
    if kept.state != OfferState::Open {
        return Err(AppError::Validation(crate::t!("core.collective.offers.errors.not_open")));
    }
    let accepted = accept_on_server(&me, ask.id, &OfferAccept { price_micro: kept.price_micro, delivery_hours: kept.delivery_hours, by: ask.by }).await;
    let accepted = match accepted {
        Ok(accepted) => accepted,
        Err(fail) => {
            let _ = refresh(app, data, ask.id).await;
            return Err(failure(fail));
        }
    };
    let now = crate::commands::now_ms();
    {
        let conn = data.conn()?;
        let session = kept.session_id.clone().or_else(|| super::threads::thread(&conn, "out", &kept.owner, &kept.conversation).ok().flatten().map(|t| t.session_id)).unwrap_or_default();
        super::threads::track(&conn, super::threads::NewTracked { id: &accepted.message, direction: "out", peer: &kept.owner, conversation: &kept.conversation, session_id: &session, chat_message: None, specters: &kept.specters, price_micro: kept.price_micro, state: "queued" }, now)?;
        super::threads::set_money(&conn, &accepted.message, Some(accepted.held_micro), None, now)?;
        super::threads::set_offer(&conn, &accepted.message, ask.id)?;
        if let Some(chain) = ask.chain {
            super::threads::set_chain(&conn, &accepted.message, chain)?;
            set_chain(&conn, ask.id, chain)?;
        }
        conn.execute(
            "UPDATE collective_offers SET state = 'accepted', accepted_at = COALESCE(accepted_at, ?2), deadline_at = ?3, accept_message = ?4, accepted_by = ?5, updated_at = updated_at + 1 WHERE id = ?1 AND state = 'open'",
            params![ask.id, now, accepted.deadline_at, accepted.message, by_name(Some(ask.by))],
        )?;
    }
    let _ = refresh(app, data, ask.id).await;
    crate::alerts::emit_for(app, &data.profile_id, super::incoming::CHANGED_EVENT, ());
    super::changed_in(data, &[kept.session_id.as_deref().unwrap_or_default()]);
    get(&*data.conn()?, ask.id)?.ok_or_else(|| AppError::Validation(crate::t!("core.collective.offers.errors.unknown")))
}

pub async fn decline<R: tauri::Runtime>(app: &AppHandle<R>, state: &AppState, data: &Arc<UserData>, id: &str, by: SentBy) -> AppResult<Kept> {
    let me = Me::of(state, data)?;
    let kept = get(&*data.conn()?, id)?.ok_or_else(|| AppError::Validation(crate::t!("core.collective.offers.errors.unknown")))?;
    if kept.caller != me.id {
        return Err(AppError::Validation(crate::t!("core.collective.offers.errors.not_yours")));
    }
    if kept.state != OfferState::Open {
        return Err(AppError::Validation(crate::t!("core.collective.offers.errors.not_open")));
    }
    decline_on_server(&me, id).await.map_err(failure)?;
    {
        let conn = data.conn()?;
        set_declined_by(&conn, id, by_name(Some(by)).unwrap_or("human"))?;
        conn.execute("UPDATE collective_offers SET state = 'declined', closed_at = COALESCE(closed_at, ?2), updated_at = updated_at + 1 WHERE id = ?1 AND state = 'open'", params![id, crate::commands::now_ms()])?;
    }
    let _ = refresh(app, data, id).await;
    crate::alerts::emit_for(app, &data.profile_id, super::incoming::CHANGED_EVENT, ());
    super::changed_in(data, &[kept.session_id.as_deref().unwrap_or_default()]);
    get(&*data.conn()?, id)?.ok_or_else(|| AppError::Validation(crate::t!("core.collective.offers.errors.unknown")))
}

pub async fn withdraw<R: tauri::Runtime>(app: &AppHandle<R>, state: &AppState, data: &Arc<UserData>, id: &str) -> AppResult<Kept> {
    let me = Me::of(state, data)?;
    let kept = get(&*data.conn()?, id)?.ok_or_else(|| AppError::Validation(crate::t!("core.collective.offers.errors.unknown")))?;
    if kept.owner != me.id {
        return Err(AppError::Validation(crate::t!("core.collective.offers.errors.not_yours")));
    }
    if kept.state != OfferState::Open {
        return Err(AppError::Validation(crate::t!("core.collective.offers.errors.not_open")));
    }
    withdraw_on_server(&me, id).await.map_err(failure)?;
    data.conn()?.execute("UPDATE collective_offers SET state = 'withdrawn', closed_at = COALESCE(closed_at, ?2), updated_at = updated_at + 1 WHERE id = ?1 AND state = 'open'", params![id, crate::commands::now_ms()])?;
    let _ = refresh(app, data, id).await;
    crate::alerts::emit_for(app, &data.profile_id, super::incoming::CHANGED_EVENT, ());
    super::changed_in(data, &[kept.session_id.as_deref().unwrap_or_default()]);
    get(&*data.conn()?, id)?.ok_or_else(|| AppError::Validation(crate::t!("core.collective.offers.errors.unknown")))
}

pub struct Came<'a> {
    pub owner: &'a str,
    pub conversation: &'a str,
    pub reply: &'a str,
    pub session: &'a str,
    pub chain: Option<&'a str>,
}

pub async fn received<R: tauri::Runtime>(app: &AppHandle<R>, data: &Arc<UserData>, letter: &OfferLetter, came: Came<'_>) -> Option<Kept> {
    let _ = sync(app, data).await;
    let conn = data.conn().ok()?;
    let offer = get(&conn, &letter.id).ok().flatten()?;
    if offer.owner != came.owner || offer.conversation != came.conversation || offer.caller != data.profile_id {
        return None;
    }
    keep_spec(&conn, &offer.id, &letter.spec, Some(came.reply), Some(came.session)).ok()?;
    if let Some(chain) = came.chain {
        set_chain(&conn, &offer.id, chain).ok()?;
    }
    get(&conn, &offer.id).ok().flatten()
}

pub fn agent_view(kept: &Kept) -> Value {
    json!({
        "offer_id": kept.id,
        "state": state_name(kept.state),
        "spec": kept.spec,
        "price_credits": kept.price_micro as f64 / collective_protocol::api::MICRO_PER_CREDIT as f64,
        "delivery_hours": kept.delivery_hours,
        "deadline_hours_after_acceptance": i64::from(kept.delivery_hours) * collective_protocol::offers::DEADLINE_FACTOR,
        "valid_until": crate::chat::iso_time(kept.expires_at),
        "deadline": kept.deadline_at.map(crate::chat::iso_time),
    })
}
