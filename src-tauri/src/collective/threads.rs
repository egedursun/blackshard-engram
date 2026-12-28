use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;

use crate::error::AppResult;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Thread {
    pub direction: String,
    pub peer: String,
    pub conversation: String,
    pub kind: String,
    pub session_id: String,
    pub specters: Vec<String>,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Person {
    pub peer: String,
    pub name: String,
    pub photo: Option<String>,
    pub saved: bool,
    pub blocked: bool,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Tracked {
    pub id: String,
    pub direction: String,
    pub peer: String,
    pub conversation: String,
    pub session_id: String,
    pub chat_message: Option<String>,
    pub specters: Vec<String>,
    pub price_micro: i64,
    pub held_micro: i64,
    pub charged_micro: Option<i64>,
    pub state: String,
    pub reason: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
    pub rating: Option<i64>,
    pub rating_state: Option<String>,
    pub rating_by: Option<String>,
    pub rating_until: Option<i64>,
}

fn list(raw: Option<String>) -> Vec<String> {
    raw.and_then(|r| serde_json::from_str(&r).ok()).unwrap_or_default()
}

fn thread_row(r: &rusqlite::Row) -> rusqlite::Result<Thread> {
    Ok(Thread { direction: r.get(0)?, peer: r.get(1)?, conversation: r.get(2)?, kind: r.get(3)?, session_id: r.get(4)?, specters: list(r.get(5)?), created_at: r.get(6)? })
}

const THREAD: &str = "SELECT direction, peer, conversation, kind, session_id, specters, created_at FROM collective_threads";

pub fn thread(conn: &Connection, direction: &str, peer: &str, conversation: &str) -> AppResult<Option<Thread>> {
    Ok(conn.query_row(&format!("{THREAD} WHERE direction = ?1 AND peer = ?2 AND conversation = ?3"), params![direction, peer, conversation], thread_row).optional()?)
}

pub fn thread_of_session(conn: &Connection, session: &str) -> AppResult<Option<Thread>> {
    Ok(conn.query_row(&format!("{THREAD} WHERE session_id = ?1 AND kind IN ('h2a', 'in') AND room IS NULL"), params![session], thread_row).optional()?)
}

pub fn agent_threads(conn: &Connection, session: &str) -> AppResult<Vec<Thread>> {
    let mut stmt = conn.prepare(&format!("{THREAD} WHERE session_id = ?1 AND kind = 'a2a' AND room IS NULL ORDER BY created_at"))?;
    let rows = stmt.query_map(params![session], thread_row)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn set_sent_by(conn: &Connection, session: &str, sent_by: collective_protocol::conversations::SentBy) -> AppResult<()> {
    let by = if sent_by == collective_protocol::conversations::SentBy::Agent { "agent" } else { "human" };
    conn.execute("UPDATE collective_threads SET sent_by = COALESCE(sent_by, ?2) WHERE session_id = ?1 AND direction = 'in' AND kind = 'in'", params![session, by])?;
    Ok(())
}

pub fn agent_sent_threads(conn: &Connection) -> AppResult<Vec<Thread>> {
    let mut stmt = conn.prepare(&format!("{THREAD} WHERE direction = 'in' AND kind = 'in' AND room IS NULL AND sent_by = 'agent' ORDER BY created_at DESC"))?;
    let rows = stmt.query_map([], thread_row)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn agent_sent_thread(conn: &Connection, session: &str) -> AppResult<Option<Thread>> {
    Ok(conn.query_row(&format!("{THREAD} WHERE session_id = ?1 AND direction = 'in' AND kind = 'in' AND room IS NULL AND sent_by = 'agent'"), params![session], thread_row).optional()?)
}

pub fn clone_threads_with(conn: &Connection, peer: &str) -> AppResult<Vec<Thread>> {
    let mut stmt = conn.prepare(&format!("{THREAD} WHERE direction = 'out' AND kind = 'a2a' AND room IS NULL AND peer = ?1 ORDER BY created_at DESC"))?;
    let rows = stmt.query_map(params![peer], thread_row)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn add_thread(conn: &Connection, thread: &Thread) -> AppResult<()> {
    conn.execute(
        "INSERT INTO collective_threads (direction, peer, conversation, kind, session_id, specters, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT (direction, peer, conversation) DO UPDATE SET specters = excluded.specters",
        params![thread.direction, thread.peer, thread.conversation, thread.kind, thread.session_id, serde_json::to_string(&thread.specters).ok(), thread.created_at],
    )?;
    Ok(())
}

pub fn keep_letter(conn: &Connection, letter_id: &str, message: &str, sender: &str, letter: &super::letters::Letter, now: i64) -> AppResult<bool> {
    let (text, files, signature) = match letter.proof(letter_id, sender) {
        Some(proof) => (proof.text, proof.files, Some(proof.signature)),
        None => (letter.head.text.clone(), letter.digests(), None),
    };
    let files = serde_json::to_string(&files).map_err(|e| crate::error::AppError::Internal(e.to_string()))?;
    let added = conn.execute(
        "INSERT OR IGNORE INTO collective_letters (id, message, sender, text, files, signature, received_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![letter_id, message, sender, text, files, signature, now],
    )?;
    Ok(added > 0)
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct KeptLetter {
    pub id: String,
    pub text: String,
    pub files: Vec<collective_protocol::letters::FileDigest>,
    pub signed: bool,
    pub received_at: i64,
}

pub fn letters_from(conn: &Connection, sender: &str) -> AppResult<Vec<KeptLetter>> {
    let mut stmt = conn.prepare("SELECT id, text, files, signature IS NOT NULL, received_at FROM collective_letters WHERE sender = ?1 ORDER BY received_at DESC")?;
    let rows = stmt.query_map(params![sender], |r| {
        let files: String = r.get(2)?;
        Ok(KeptLetter { id: r.get(0)?, text: r.get(1)?, files: serde_json::from_str(&files).unwrap_or_default(), signed: r.get(3)?, received_at: r.get(4)? })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn letters_in(conn: &Connection, sender: &str, session: &str) -> AppResult<Vec<KeptLetter>> {
    Ok(letters_from(conn, sender)?.into_iter().filter(|l| conn.query_row("SELECT EXISTS (SELECT 1 FROM collective_letters c JOIN collective_messages m ON m.id = c.message WHERE c.id = ?1 AND m.session_id = ?2)", params![l.id, session], |r| r.get::<_, bool>(0)).unwrap_or(false)).collect())
}

pub fn proofs(conn: &Connection, sender: &str, ids: &[String]) -> AppResult<Vec<collective_protocol::letters::LetterProof>> {
    let mut out = Vec::with_capacity(ids.len());
    for id in ids {
        let row: Option<(String, String, Option<String>)> = conn.query_row("SELECT text, files, signature FROM collective_letters WHERE id = ?1 AND sender = ?2", params![id, sender], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).optional()?;
        let Some((text, files, Some(signature))) = row else { return Err(crate::error::AppError::Validation(crate::i18n::t("core.collective.report.unsigned"))) };
        out.push(collective_protocol::letters::LetterProof { message: id.clone(), sender: sender.to_string(), text, files: serde_json::from_str(&files).unwrap_or_default(), signature });
    }
    Ok(out)
}

pub fn set_specters(conn: &Connection, session: &str, specters: &[String]) -> AppResult<()> {
    conn.execute("UPDATE collective_threads SET specters = ?2 WHERE session_id = ?1 AND kind IN ('h2a', 'in') AND room IS NULL", params![session, serde_json::to_string(specters).ok()])?;
    Ok(())
}

fn person_row(r: &rusqlite::Row) -> rusqlite::Result<Person> {
    Ok(Person { peer: r.get(0)?, name: r.get(1)?, photo: r.get(2)?, saved: r.get::<_, i64>(3)? != 0, blocked: r.get::<_, Option<i64>>(4)?.is_some(), updated_at: r.get(5)? })
}

const PERSON: &str = "SELECT peer, name, photo, saved, blocked_at, updated_at FROM collective_people";

pub fn person(conn: &Connection, peer: &str) -> AppResult<Option<Person>> {
    Ok(conn.query_row(&format!("{PERSON} WHERE peer = ?1"), params![peer], person_row).optional()?)
}

pub fn people(conn: &Connection) -> AppResult<Vec<Person>> {
    let mut stmt = conn.prepare(&format!("{PERSON} ORDER BY updated_at DESC"))?;
    let rows = stmt.query_map([], person_row)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn remember(conn: &Connection, peer: &str, name: &str, photo: Option<&str>, now: i64) -> AppResult<()> {
    conn.execute(
        "INSERT INTO collective_people (peer, name, photo, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4)
         ON CONFLICT (peer) DO UPDATE SET name = excluded.name, photo = COALESCE(excluded.photo, collective_people.photo), updated_at = excluded.updated_at",
        params![peer, name, photo, now],
    )?;
    Ok(())
}

pub fn set_saved(conn: &Connection, peer: &str, saved: bool, now: i64) -> AppResult<bool> {
    Ok(conn.execute("UPDATE collective_people SET saved = ?2, updated_at = ?3 WHERE peer = ?1", params![peer, saved as i64, now])? > 0)
}

pub fn set_blocked(conn: &Connection, peer: &str, blocked: bool, now: i64) -> AppResult<bool> {
    if blocked {
        super::work::forget_caller(conn, peer)?;
    }
    let at = blocked.then_some(now);
    Ok(conn.execute("UPDATE collective_people SET blocked_at = ?2, updated_at = ?3 WHERE peer = ?1", params![peer, at, now])? > 0)
}

pub fn blocked(conn: &Connection) -> AppResult<Vec<String>> {
    let mut stmt = conn.prepare("SELECT peer FROM collective_people WHERE blocked_at IS NOT NULL ORDER BY peer")?;
    let rows = stmt.query_map([], |r| r.get(0))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn name_of(conn: &Connection, peer: &str) -> Option<String> {
    conn.query_row("SELECT name FROM collective_people WHERE peer = ?1", params![peer], |r| r.get(0)).optional().ok().flatten()
}

fn tracked_row(r: &rusqlite::Row) -> rusqlite::Result<Tracked> {
    Ok(Tracked {
        id: r.get(0)?,
        direction: r.get(1)?,
        peer: r.get(2)?,
        conversation: r.get(3)?,
        session_id: r.get(4)?,
        chat_message: r.get(5)?,
        specters: list(r.get(6)?),
        price_micro: r.get(7)?,
        held_micro: r.get(8)?,
        charged_micro: r.get(9)?,
        state: r.get(10)?,
        reason: r.get(11)?,
        created_at: r.get(12)?,
        updated_at: r.get(13)?,
        rating: r.get(14)?,
        rating_state: r.get(15)?,
        rating_by: r.get(16)?,
        rating_until: r.get(17)?,
    })
}

const TRACKED: &str = "SELECT id, direction, peer, conversation, session_id, chat_message, specters, price_micro, held_micro, charged_micro, state, reason, created_at, updated_at, rating, rating_state, rating_by, rating_until FROM collective_messages";

pub struct NewTracked<'a> {
    pub id: &'a str,
    pub direction: &'a str,
    pub peer: &'a str,
    pub conversation: &'a str,
    pub session_id: &'a str,
    pub chat_message: Option<&'a str>,
    pub specters: &'a [String],
    pub price_micro: i64,
    pub state: &'a str,
}

pub fn track(conn: &Connection, new: NewTracked<'_>, now: i64) -> AppResult<()> {
    conn.execute(
        "INSERT INTO collective_messages (id, direction, peer, conversation, session_id, chat_message, specters, price_micro, state, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)
         ON CONFLICT (id) DO NOTHING",
        params![new.id, new.direction, new.peer, new.conversation, new.session_id, new.chat_message, serde_json::to_string(new.specters).ok(), new.price_micro, new.state, now],
    )?;
    Ok(())
}

pub struct OwnerTurn {
    pub id: String,
    pub peer: String,
    pub session_id: String,
    pub payload: serde_json::Value,
}

pub fn set_owner_turn(conn: &Connection, id: &str, origin: &str, payload: &serde_json::Value) -> AppResult<()> {
    conn.execute("UPDATE collective_messages SET origin = ?2, payload = ?3 WHERE id = ?1", params![id, origin, payload.to_string()])?;
    Ok(())
}

pub fn waiting_owner_turns(conn: &Connection) -> AppResult<Vec<OwnerTurn>> {
    let mut stmt = conn.prepare("SELECT id, peer, session_id, payload FROM collective_messages WHERE direction = 'in' AND origin IS NOT NULL AND state = 'queued' ORDER BY created_at")?;
    let rows = stmt.query_map([], |r| Ok(OwnerTurn { id: r.get(0)?, peer: r.get(1)?, session_id: r.get(2)?, payload: r.get::<_, Option<String>>(3)?.and_then(|p| serde_json::from_str(&p).ok()).unwrap_or_default() }))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn set_chain(conn: &Connection, id: &str, chain: &str) -> AppResult<()> {
    conn.execute("UPDATE collective_messages SET chain = ?2 WHERE id = ?1", params![id, chain])?;
    Ok(())
}

const CURRENT: &str = "SELECT id FROM collective_messages WHERE session_id = ?1 AND direction = 'in' AND chain IS NOT NULL ORDER BY (state = 'processing') DESC, created_at DESC LIMIT 1";

pub fn chain_of(conn: &Connection, id: &str) -> Option<String> {
    conn.query_row("SELECT chain FROM collective_messages WHERE id = ?1", params![id], |r| r.get(0)).optional().ok().flatten().flatten()
}

pub fn chain_of_session(conn: &Connection, session: &str) -> AppResult<Option<String>> {
    Ok(conn.query_row(&format!("SELECT chain FROM collective_messages WHERE id = ({CURRENT})"), params![session], |r| r.get(0)).optional()?.flatten())
}

pub fn add_chain_tokens(conn: &Connection, session: &str, tokens: i64) -> AppResult<()> {
    conn.execute(&format!("UPDATE collective_messages SET tokens = tokens + ?2 WHERE id = ({CURRENT})"), params![session, tokens])?;
    Ok(())
}

pub fn set_offer(conn: &Connection, id: &str, offer: &str) -> AppResult<()> {
    conn.execute("UPDATE collective_messages SET offer = ?2 WHERE id = ?1", params![id, offer])?;
    Ok(())
}

pub fn offer_of_chain(conn: &Connection, chain: &str) -> AppResult<Option<String>> {
    Ok(conn.query_row("SELECT offer FROM collective_messages WHERE id = ?1 AND direction = 'in'", params![chain], |r| r.get(0)).optional()?.flatten())
}

pub fn chain_ended(conn: &Connection, chain: &str) -> bool {
    conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM collective_messages m JOIN collective_offers o ON o.id = m.offer WHERE m.id = ?1 AND m.direction = 'in' AND o.state IN ('abandoned', 'refunded'))",
        params![chain],
        |r| r.get::<_, bool>(0),
    )
    .unwrap_or(false)
}

pub fn chain_capped(conn: &Connection, chain: &str) -> bool {
    offer_of_chain(conn, chain).ok().flatten().is_none()
}

pub fn chain_budget(conn: &Connection, chain: &str) -> AppResult<(i64, i64)> {
    let price: i64 = match offer_of_chain(conn, chain)? {
        Some(offer) => conn.query_row("SELECT price_micro FROM collective_offers WHERE id = ?1", params![offer], |r| r.get(0)).optional()?.unwrap_or(0),
        None => conn.query_row("SELECT price_micro FROM collective_messages WHERE id = ?1", params![chain], |r| r.get(0)).optional()?.unwrap_or(0),
    };
    let spent: i64 = conn.query_row(
        "SELECT COALESCE(SUM(
            CASE WHEN m.offer IS NULL THEN (CASE WHEN m.state IN ('dropped', 'cancelled') THEN 0 ELSE COALESCE(m.charged_micro, m.held_micro) END)
            ELSE (CASE WHEN o.state IN ('refunded', 'withdrawn', 'declined', 'expired') THEN 0 ELSE m.price_micro END)
               + (CASE WHEN m.state IN ('dropped', 'cancelled') THEN 0 ELSE COALESCE(m.charged_micro, MAX(m.held_micro - m.price_micro, 0)) END)
            END), 0)
         FROM collective_messages m LEFT JOIN collective_offers o ON o.id = m.offer WHERE m.direction = 'out' AND m.chain = ?1",
        params![chain],
        |r| r.get(0),
    )?;
    Ok((collective_protocol::conversations::owner_share(price), spent))
}

pub fn chain_tokens(conn: &Connection, chain: &str) -> AppResult<i64> {
    Ok(conn.query_row("SELECT COALESCE(SUM(tokens), 0) FROM collective_messages WHERE chain = ?1", params![chain], |r| r.get(0))?)
}

pub fn tracked(conn: &Connection, id: &str) -> AppResult<Option<Tracked>> {
    Ok(conn.query_row(&format!("{TRACKED} WHERE id = ?1"), params![id], tracked_row).optional()?)
}

pub fn tracked_by_chat(conn: &Connection, chat_message: &str) -> AppResult<Option<Tracked>> {
    Ok(conn.query_row(&format!("{TRACKED} WHERE chat_message = ?1"), params![chat_message], tracked_row).optional()?)
}

pub fn tracked_in(conn: &Connection, session: &str) -> AppResult<Vec<Tracked>> {
    let mut stmt = conn.prepare(&format!("{TRACKED} WHERE session_id = ?1 ORDER BY created_at"))?;
    let rows = stmt.query_map(params![session], tracked_row)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn tracked_conversation(conn: &Connection, peer: &str, conversation: &str) -> AppResult<Vec<Tracked>> {
    let mut stmt = conn.prepare(&format!("{TRACKED} WHERE peer = ?1 AND conversation = ?2 ORDER BY created_at"))?;
    let rows = stmt.query_map(params![peer, conversation], tracked_row)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn set_state(conn: &Connection, id: &str, state: &str, reason: Option<&str>, now: i64) -> AppResult<()> {
    conn.execute("UPDATE collective_messages SET state = ?2, reason = COALESCE(?3, NULLIF(reason, 'away')), updated_at = ?4 WHERE id = ?1", params![id, state, reason, now])?;
    Ok(())
}

pub struct WaitingOut {
    pub id: String,
    pub peer: String,
    pub session_id: String,
}

/// Messages this copy sent that still wait for an answer: those waiting since before `before`,
/// and those already marked as waiting on someone who can't answer right now.
pub fn waiting_out(conn: &Connection, before: i64) -> AppResult<Vec<WaitingOut>> {
    let mut stmt = conn.prepare("SELECT id, peer, session_id FROM collective_messages WHERE direction = 'out' AND state IN ('queued', 'processing') AND (updated_at <= ?1 OR reason = 'away') ORDER BY updated_at")?;
    let rows = stmt.query_map(params![before], |r| Ok(WaitingOut { id: r.get(0)?, peer: r.get(1)?, session_id: r.get(2)? }))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// Marks a waiting message as waiting on someone who can't answer right now, or clears that once
/// they can. Someone who can't answer isn't answering, so the message shows as waiting, not as
/// being answered. Returns whether anything changed.
pub fn set_away(conn: &Connection, id: &str, away: bool, now: i64) -> AppResult<bool> {
    let changed = if away {
        conn.execute("UPDATE collective_messages SET state = 'queued', reason = 'away', updated_at = ?2 WHERE id = ?1 AND direction = 'out' AND state IN ('queued', 'processing') AND (reason IS NULL OR reason <> 'away' OR state <> 'queued')", params![id, now])?
    } else {
        conn.execute("UPDATE collective_messages SET reason = NULL, updated_at = ?2 WHERE id = ?1 AND reason = 'away'", params![id, now])?
    };
    Ok(changed > 0)
}

pub fn set_chat_message(conn: &Connection, id: &str, chat_message: &str, now: i64) -> AppResult<()> {
    conn.execute("UPDATE collective_messages SET chat_message = ?2, updated_at = ?3 WHERE id = ?1", params![id, chat_message, now])?;
    Ok(())
}

pub fn set_money(conn: &Connection, id: &str, held: Option<i64>, charged: Option<i64>, now: i64) -> AppResult<()> {
    conn.execute("UPDATE collective_messages SET held_micro = COALESCE(?2, held_micro), charged_micro = COALESCE(?3, charged_micro), updated_at = ?4 WHERE id = ?1", params![id, held, charged, now])?;
    Ok(())
}

pub fn hour_of(now: i64) -> i64 {
    now / 3_600_000
}

pub fn add_tokens(conn: &Connection, peer: &str, tokens: i64, now: i64) -> AppResult<()> {
    conn.execute("INSERT INTO collective_tokens (peer, hour, tokens) VALUES (?1, ?2, ?3) ON CONFLICT (peer, hour) DO UPDATE SET tokens = tokens + excluded.tokens", params![peer, hour_of(now), tokens])?;
    conn.execute("DELETE FROM collective_tokens WHERE hour < ?1", params![hour_of(now) - 2])?;
    Ok(())
}

pub fn tokens_this_hour(conn: &Connection, peer: Option<&str>, now: i64) -> AppResult<i64> {
    Ok(match peer {
        Some(peer) => conn.query_row("SELECT COALESCE(SUM(tokens), 0) FROM collective_tokens WHERE peer = ?1 AND hour = ?2", params![peer, hour_of(now)], |r| r.get(0))?,
        None => conn.query_row("SELECT COALESCE(SUM(tokens), 0) FROM collective_tokens WHERE hour = ?1", params![hour_of(now)], |r| r.get(0))?,
    })
}

pub fn set_asked(conn: &Connection, id: &str, text: &str) -> AppResult<()> {
    conn.execute("UPDATE collective_messages SET asked = ?2 WHERE id = ?1", params![id, text])?;
    Ok(())
}

pub fn add_answered(conn: &Connection, id: &str, text: &str) -> AppResult<()> {
    conn.execute("UPDATE collective_messages SET answered = CASE WHEN answered IS NULL OR answered = '' THEN ?2 ELSE answered || char(10) || char(10) || ?2 END WHERE id = ?1", params![id, text])?;
    Ok(())
}

pub fn exchange(conn: &Connection, id: &str) -> AppResult<(String, String)> {
    Ok(conn.query_row("SELECT COALESCE(asked, ''), COALESCE(answered, '') FROM collective_messages WHERE id = ?1", params![id], |r| Ok((r.get(0)?, r.get(1)?))).optional()?.unwrap_or_default())
}

pub fn set_rating(conn: &Connection, id: &str, score: i64, by: &str) -> AppResult<()> {
    conn.execute("UPDATE collective_messages SET rating = ?2, rating_by = ?3, rating_state = 'pending' WHERE id = ?1", params![id, score, by])?;
    Ok(())
}

pub fn rating_settled(conn: &Connection, id: &str, state: &str, until: Option<i64>) -> AppResult<()> {
    conn.execute("UPDATE collective_messages SET rating_state = ?2, rating_until = COALESCE(?3, rating_until) WHERE id = ?1", params![id, state, until])?;
    Ok(())
}

pub fn pending_ratings(conn: &Connection) -> AppResult<Vec<(String, i64)>> {
    let mut stmt = conn.prepare("SELECT id, rating FROM collective_messages WHERE rating_state = 'pending' AND rating IS NOT NULL ORDER BY updated_at")?;
    let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

#[cfg(test)]
mod tests {
    mod integration {
        use super::super::*;
        use crate::collective::testkit;

        const C1: &str = "c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1";
        const C2: &str = "c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2";
        const M1: &str = "a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1";
        const O1: &str = "b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1";
        const O2: &str = "b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2";
        const O3: &str = "b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3";
        const NONE: &str = "f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0";
        const OTHER: &str = "d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0";

        fn message<'a>(id: &'a str, direction: &'a str, peer: &'a str, session: &'a str, specters: &'a [String], price: i64) -> NewTracked<'a> {
            NewTracked { id, direction, peer, conversation: C1, session_id: session, chat_message: None, specters, price_micro: price, state: "queued" }
        }

        #[test]
        fn threads_people_messages_and_tokens_are_kept_per_profile() {
            let p = testkit::profile("threads");
            let conn = p.data.conn().unwrap();
            let caller = "c".repeat(32);
            let human = crate::chat::store::create_session(&conn, "gelen", 1).unwrap().id;
            let agent = crate::chat::store::create_session(&conn, "ajan", 2).unwrap().id;
            let specters = vec!["bond".to_string()];
            add_thread(&conn, &Thread { direction: "in".into(), peer: caller.clone(), conversation: C1.into(), kind: "h2a".into(), session_id: human.clone(), specters: specters.clone(), created_at: 3 }).unwrap();
            add_thread(&conn, &Thread { direction: "out".into(), peer: caller.clone(), conversation: C2.into(), kind: "a2a".into(), session_id: agent.clone(), specters: vec![], created_at: 4 }).unwrap();
            assert_eq!(thread(&conn, "in", &caller, C1).unwrap().unwrap().specters, specters);
            assert!(thread(&conn, "out", &caller, C1).unwrap().is_none());
            assert_eq!(thread_of_session(&conn, &human).unwrap().unwrap().kind, "h2a");
            assert!(thread_of_session(&conn, &agent).unwrap().is_none(), "an agent's own thread isn't an incoming one");
            assert_eq!(agent_threads(&conn, &agent).unwrap().len(), 1);
            set_specters(&conn, &human, &["expert".to_string(), "probe".to_string()]).unwrap();
            assert_eq!(thread_of_session(&conn, &human).unwrap().unwrap().specters, ["expert", "probe"]);

            remember(&conn, &caller, "Ayşe", Some("cGhvdG8="), 5).unwrap();
            remember(&conn, &caller, "Ayşe Kaya", None, 6).unwrap();
            let known = person(&conn, &caller).unwrap().unwrap();
            assert_eq!((known.name.as_str(), known.photo.as_deref(), known.saved, known.blocked), ("Ayşe Kaya", Some("cGhvdG8="), false, false), "a missing photo keeps the old one");
            assert!(set_saved(&conn, &caller, true, 7).unwrap());
            assert!(!set_saved(&conn, "nobody", true, 7).unwrap());
            assert!(set_blocked(&conn, &caller, true, 8).unwrap());
            assert_eq!(blocked(&conn).unwrap(), std::slice::from_ref(&caller));
            assert!(set_blocked(&conn, &caller, false, 9).unwrap());
            assert!(blocked(&conn).unwrap().is_empty());
            assert_eq!(name_of(&conn, &caller).as_deref(), Some("Ayşe Kaya"));
            assert_eq!(people(&conn).unwrap().len(), 1);

            track(&conn, message(M1, "in", &caller, &human, &specters, 2_000_000), 10).unwrap();
            track(&conn, message(M1, "in", &caller, &human, &specters, 9), 11).unwrap();
            assert_eq!(tracked(&conn, M1).unwrap().unwrap().price_micro, 2_000_000, "a message is tracked once");
            set_owner_turn(&conn, M1, "trigger", &serde_json::json!({ "why": "saat" })).unwrap();
            let waiting = waiting_owner_turns(&conn).unwrap();
            assert_eq!((waiting.len(), waiting[0].payload["why"].as_str()), (1, Some("saat")));
            set_chain(&conn, M1, M1).unwrap();
            assert_eq!(chain_of_session(&conn, &human).unwrap().as_deref(), Some(M1));
            add_chain_tokens(&conn, &human, 120).unwrap();
            assert_eq!(chain_tokens(&conn, M1).unwrap(), 120);
            for (id, state) in [(O1, "answered"), (O2, "dropped")] {
                track(&conn, message(id, "out", &caller, &agent, &[], 0), 12).unwrap();
                set_chain(&conn, id, M1).unwrap();
                set_money(&conn, id, Some(300_000), None, 13).unwrap();
                set_state(&conn, id, state, None, 14).unwrap();
            }
            set_money(&conn, O1, None, Some(250_000), 15).unwrap();
            let (budget, spent) = chain_budget(&conn, M1).unwrap();
            assert_eq!(budget, collective_protocol::conversations::owner_share(2_000_000));
            assert_eq!(spent, 250_000, "what was charged counts, a dropped message doesn't");
            assert_eq!(chain_budget(&conn, NONE).unwrap().0, 0);
            set_state(&conn, O1, "answered", Some("done"), 16).unwrap();
            set_state(&conn, O1, "answered", None, 17).unwrap();
            assert_eq!(tracked(&conn, O1).unwrap().unwrap().reason.as_deref(), Some("done"), "a later state keeps the reason");
            set_chat_message(&conn, O1, "chat-1", 18).unwrap();
            assert_eq!(tracked_by_chat(&conn, "chat-1").unwrap().unwrap().id, O1);
            assert_eq!(tracked_in(&conn, &agent).unwrap().len(), 2);
            assert_eq!(tracked_conversation(&conn, &caller, C1).unwrap().len(), 3);

            set_asked(&conn, M1, "Nasılsın?").unwrap();
            add_answered(&conn, M1, "İyiyim.").unwrap();
            add_answered(&conn, M1, "Sen?").unwrap();
            assert_eq!(exchange(&conn, M1).unwrap(), ("Nasılsın?".to_string(), "İyiyim.\n\nSen?".to_string()));
            assert_eq!(exchange(&conn, NONE).unwrap(), (String::new(), String::new()));
            set_rating(&conn, O1, 4, "agent").unwrap();
            assert_eq!(pending_ratings(&conn).unwrap(), [(O1.to_string(), 4)]);
            rating_settled(&conn, O1, "sent", Some(99)).unwrap();
            let rated = tracked(&conn, O1).unwrap().unwrap();
            assert_eq!((rated.rating, rated.rating_state.as_deref(), rated.rating_by.as_deref(), rated.rating_until), (Some(4), Some("sent"), Some("agent"), Some(99)));
            assert!(pending_ratings(&conn).unwrap().is_empty());

            let hour = 3_600_000;
            add_tokens(&conn, &caller, 100, 5 * hour).unwrap();
            add_tokens(&conn, &caller, 50, 5 * hour + 10).unwrap();
            add_tokens(&conn, OTHER, 7, 5 * hour).unwrap();
            assert_eq!((tokens_this_hour(&conn, Some(&caller), 5 * hour).unwrap(), tokens_this_hour(&conn, None, 5 * hour).unwrap()), (150, 157));
            add_tokens(&conn, &caller, 1, 9 * hour).unwrap();
            assert_eq!(tokens_this_hour(&conn, Some(&caller), 5 * hour).unwrap(), 0, "hours older than two are dropped");
            assert_eq!(hour_of(2 * hour - 1), 1);

            track(&conn, message(O3, "out", &caller, &agent, &[], 0), 20).unwrap();
            set_state(&conn, O3, "processing", None, 21).unwrap();
            assert!(waiting_out(&conn, 20).unwrap().is_empty(), "a message is not looked at before it has waited");
            assert_eq!(waiting_out(&conn, 21).unwrap().iter().map(|w| w.id.as_str()).collect::<Vec<_>>(), vec![O3]);
            assert!(set_away(&conn, O3, true, 22).unwrap());
            assert!(!set_away(&conn, O3, true, 23).unwrap(), "marking twice changes nothing");
            let away = tracked(&conn, O3).unwrap().unwrap();
            assert_eq!((away.state.as_str(), away.reason.as_deref()), ("queued", Some("away")), "someone who can't answer isn't answering");
            assert_eq!(waiting_out(&conn, 0).unwrap().len(), 1, "a message marked away is looked at again whatever its age");
            assert!(set_away(&conn, O3, false, 24).unwrap());
            assert_eq!(tracked(&conn, O3).unwrap().unwrap().reason, None);
            set_away(&conn, O3, true, 25).unwrap();
            set_state(&conn, O3, "answered", None, 26).unwrap();
            assert_eq!(tracked(&conn, O3).unwrap().unwrap().reason, None, "a new state ends the away mark");
            assert!(!set_away(&conn, O3, true, 27).unwrap(), "an answered message is never marked");
        }
    }
}
