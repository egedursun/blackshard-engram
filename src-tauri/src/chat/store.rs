use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use serde_json::Value;

use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    pub id: String,
    pub title: String,
    pub created_at: i64,
    pub updated_at: i64,
    pub message_count: i64,
    pub preview: Option<String>,
    pub speaker: Option<String>,
    pub speaker_source: Option<String>,
    pub proactive: bool,
    pub connection: bool,
    pub unread: bool,
    pub thread: Option<String>,
    pub peer: Option<String>,
    pub room: Option<Value>,
}

macro_rules! landing_sql {
    () => {
        "NOT EXISTS (SELECT 1 FROM chat_messages m WHERE m.session_id = s.id AND m.role = 'assistant' AND json_extract(m.content, '$.origin.kind') IN ('remote_contact', 'remote_room'))"
    };
}

macro_rules! unread_sql {
    () => {
        "EXISTS (SELECT 1 FROM chat_messages m WHERE m.session_id = s.id AND m.role = 'assistant' AND m.created_at > COALESCE(s.read_at, 0))"
    };
}

const SESSION_COLUMNS: &str = concat!(
    "s.id, s.title, s.created_at, s.updated_at,
    (SELECT COUNT(*) FROM chat_messages m WHERE m.session_id = s.id),
    (SELECT m.content FROM chat_messages m WHERE m.session_id = s.id ORDER BY m.seq DESC LIMIT 1),
    s.speaker, s.speaker_source,
    COALESCE((SELECT CASE WHEN json_valid(m.content) THEN json_extract(m.content, '$.origin.kind') END FROM chat_messages m WHERE m.session_id = s.id ORDER BY m.seq LIMIT 1) = 'proactive', 0),
    EXISTS (SELECT 1 FROM settings w WHERE w.key LIKE 'serve.work.%' AND w.value = s.id),
    ",
    "(NOT EXISTS (SELECT 1 FROM collective_threads t WHERE t.session_id = s.id AND t.kind = 'in') AND ",
    unread_sql!(),
    "),
    (SELECT t.kind FROM collective_threads t WHERE t.session_id = s.id AND t.kind IN ('h2a', 'in') AND t.room IS NULL),
    (SELECT t.peer FROM collective_threads t WHERE t.session_id = s.id AND t.kind IN ('h2a', 'in') AND t.room IS NULL),
    COALESCE(
        (SELECT json_object('id', r.id, 'side', 'out', 'people', (SELECT json_group_array(p.peer) FROM collective_room_people p WHERE p.room = r.id AND p.removed_at IS NULL)) FROM collective_rooms r WHERE r.session_id = s.id AND r.kind = 'h2a' ORDER BY r.created_at LIMIT 1),
        (SELECT json_object('id', i.room, 'side', 'in', 'caller', i.caller, 'people', (SELECT json_group_array(json_extract(e.value, '$.id')) FROM json_each(i.people) e)) FROM collective_rooms_in i WHERE i.session_id = s.id))"
);

fn map_session(r: &rusqlite::Row<'_>) -> rusqlite::Result<Session> {
    let content: Option<String> = r.get(5)?;
    Ok(Session {
        id: r.get(0)?,
        title: r.get(1)?,
        created_at: r.get(2)?,
        updated_at: r.get(3)?,
        message_count: r.get(4)?,
        preview: parse(content).and_then(|v| preview_of(&v)),
        speaker: r.get(6)?,
        speaker_source: r.get(7)?,
        proactive: r.get(8)?,
        connection: r.get(9)?,
        unread: r.get(10)?,
        thread: r.get(11)?,
        peer: r.get(12)?,
        room: parse(r.get(13)?),
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Message {
    pub id: String,
    pub session_id: String,
    pub seq: i64,
    pub role: String,
    pub content: Value,
    pub status: String,
    pub error: Option<String>,
    #[serde(skip)]
    pub parent_session: Option<String>,
    pub model: Option<String>,
    pub provider: Option<String>,
    pub usage: Option<Value>,
    pub audio_file: Option<String>,
    pub specter: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
}

fn parse(text: Option<String>) -> Option<Value> {
    text.and_then(|t| serde_json::from_str(&t).ok())
}

const MESSAGE_COLUMNS: &str = "id, session_id, seq, role, content, status, error, parent_session, engine_session, model, usage, audio_file, created_at, updated_at, provider, specter";

fn map_message(r: &rusqlite::Row<'_>) -> rusqlite::Result<Message> {
    Ok(Message {
        id: r.get(0)?,
        session_id: r.get(1)?,
        seq: r.get(2)?,
        role: r.get(3)?,
        content: parse(Some(r.get::<_, String>(4)?)).unwrap_or(Value::Null),
        status: r.get(5)?,
        error: r.get(6)?,
        parent_session: r.get(7)?,
        model: r.get(9)?,
        usage: parse(r.get(10)?),
        audio_file: r.get(11)?,
        created_at: r.get(12)?,
        updated_at: r.get(13)?,
        provider: r.get(14)?,
        specter: r.get(15)?,
    })
}

pub fn is_id(value: &str) -> bool {
    value.len() == 32 && value.chars().all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
}

pub fn new_id() -> String {
    uuid::Uuid::new_v4().simple().to_string()
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionPage {
    pub items: Vec<Session>,
    pub total: usize,
    pub next_offset: Option<usize>,
}

fn folded(text: &str) -> String {
    text.chars().map(crate::agent::fold).collect()
}

#[cfg(test)]
pub fn sessions_page(conn: &Connection, query: Option<&str>, offset: usize, limit: usize) -> AppResult<SessionPage> {
    sessions_page_in(conn, None, query, offset, limit)
}

fn tab_clause(tab: Option<&str>) -> &'static str {
    match tab {
        Some("out") => "(EXISTS (SELECT 1 FROM collective_rooms r WHERE r.session_id = s.id AND r.kind = 'h2a') OR EXISTS (SELECT 1 FROM collective_threads t WHERE t.session_id = s.id AND t.kind = 'h2a' AND (EXISTS (SELECT 1 FROM chat_messages m WHERE m.session_id = s.id) OR EXISTS (SELECT 1 FROM collective_people p WHERE p.peer = t.peer AND p.saved = 1) OR EXISTS (SELECT 1 FROM collective_threads o WHERE o.peer = t.peer AND o.direction = 'out' AND o.kind = 'a2a'))))",
        Some("in") => "EXISTS (SELECT 1 FROM collective_threads t WHERE t.session_id = s.id AND t.kind = 'in')",
        Some(_) => concat!("NOT EXISTS (SELECT 1 FROM collective_threads t WHERE t.session_id = s.id AND t.kind IN ('h2a', 'in')) AND NOT EXISTS (SELECT 1 FROM collective_rooms r WHERE r.session_id = s.id AND r.kind = 'h2a') AND ", landing_sql!()),
        None => "1 = 1",
    }
}

pub fn sessions_page_in(conn: &Connection, tab: Option<&str>, query: Option<&str>, offset: usize, limit: usize) -> AppResult<SessionPage> {
    let limit = limit.max(1);
    let wanted = query.map(folded).map(|q| q.trim().to_string()).filter(|q| !q.is_empty());
    let clause = tab_clause(tab);
    let (items, total) = match wanted {
        None => {
            let total: i64 = conn.query_row(&format!("SELECT COUNT(*) FROM chat_sessions s WHERE {clause}"), [], |r| r.get(0))?;
            let mut stmt = conn.prepare(&format!("SELECT {SESSION_COLUMNS} FROM chat_sessions s WHERE {clause} ORDER BY s.updated_at DESC, s.id LIMIT ?1 OFFSET ?2"))?;
            let rows = stmt.query_map(params![limit as i64, i64::try_from(offset).unwrap_or(i64::MAX)], map_session)?.collect::<Result<Vec<_>, _>>()?;
            (rows, total as usize)
        }
        Some(q) => {
            let mut stmt = conn.prepare(&format!("SELECT {SESSION_COLUMNS} FROM chat_sessions s WHERE {clause} ORDER BY s.updated_at DESC"))?;
            let all = stmt.query_map([], map_session)?.collect::<Result<Vec<_>, _>>()?;
            let found: Vec<Session> = all
                .into_iter()
                .filter(|s| [Some(s.title.as_str()), s.preview.as_deref(), s.speaker.as_deref()].into_iter().flatten().any(|f| folded(f).contains(&q)))
                .collect();
            let total = found.len();
            (found.into_iter().skip(offset).take(limit).collect(), total)
        }
    };
    let shown = offset.saturating_add(items.len());
    Ok(SessionPage { items, total, next_offset: (shown < total).then_some(shown) })
}

/// The newest conversation that **New chat** made and nobody has used yet, so a
/// second press opens it instead of piling up blank chats. Only a plain own chat
/// qualifies: it still has New chat's default title in some language, no messages,
/// no speaker or bound person, and nothing else owns it. That rules out an API key's
/// connection workspace (`serve.work.*`) or chat (`serve.owner.*`), a Collective
/// thread or room on either side, and a reaching-out (proactive) conversation.
pub fn empty_session(conn: &Connection) -> AppResult<Option<Session>> {
    let titles: Vec<String> = crate::i18n::Lang::ALL.iter().map(|l| crate::i18n::t_in(*l, "core.chat.default_title")).collect();
    let marks = vec!["?"; titles.len()].join(", ");
    let sql = format!(
        "SELECT {SESSION_COLUMNS} FROM chat_sessions s WHERE s.title IN ({marks}) AND s.speaker IS NULL AND s.speaker_person IS NULL \
         AND NOT EXISTS (SELECT 1 FROM chat_messages m WHERE m.session_id = s.id) \
         AND NOT EXISTS (SELECT 1 FROM settings w WHERE (w.key LIKE 'serve.work.%' AND w.value = s.id) OR w.key = 'serve.owner.' || s.id) \
         AND NOT EXISTS (SELECT 1 FROM settings p WHERE p.key = 'proactive' AND json_valid(p.value) AND (json_extract(p.value, '$.sessionId') = s.id OR EXISTS (SELECT 1 FROM json_each(p.value, '$.people') e WHERE e.value = s.id))) \
         AND NOT EXISTS (SELECT 1 FROM collective_threads t WHERE t.session_id = s.id) \
         AND NOT EXISTS (SELECT 1 FROM collective_rooms r WHERE r.session_id = s.id) \
         AND NOT EXISTS (SELECT 1 FROM collective_rooms_in i WHERE i.session_id = s.id) \
         ORDER BY s.updated_at DESC LIMIT 1"
    );
    Ok(conn.query_row(&sql, rusqlite::params_from_iter(titles.iter()), map_session).optional()?)
}

pub fn mark_read(conn: &Connection, session_id: &str, now: i64) -> AppResult<()> {
    conn.execute("UPDATE chat_sessions SET read_at = MAX(COALESCE(read_at, 0), ?2) WHERE id = ?1", params![session_id, now])?;
    Ok(())
}

pub fn unread_count(conn: &Connection) -> AppResult<i64> {
    Ok(conn.query_row(concat!("SELECT COUNT(*) FROM chat_sessions s WHERE NOT EXISTS (SELECT 1 FROM collective_threads t WHERE t.session_id = s.id AND t.kind = 'in') AND ", landing_sql!(), " AND ", unread_sql!()), [], |r| r.get(0))?)
}

pub fn unread_outgoing(conn: &Connection) -> AppResult<i64> {
    Ok(conn.query_row(concat!("SELECT COUNT(*) FROM chat_sessions s WHERE EXISTS (SELECT 1 FROM collective_threads t WHERE t.session_id = s.id AND t.kind = 'h2a') AND ", unread_sql!()), [], |r| r.get(0))?)
}

pub fn list_sessions(conn: &Connection) -> AppResult<Vec<Session>> {
    let mut stmt = conn.prepare(&format!("SELECT {SESSION_COLUMNS} FROM chat_sessions s ORDER BY s.updated_at DESC"))?;
    let rows = stmt.query_map([], map_session)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn preview_of(content: &Value) -> Option<String> {
    if super::is_silent(content) {
        return Some(crate::t!("core.chat.silent_preview"));
    }
    let origin = content.get("origin");
    if origin.and_then(|o| o.get("pane")).and_then(Value::as_str).is_some() {
        return Some(crate::t!("core.chat.reply_notice_preview", name = origin.and_then(|o| o.get("name")).and_then(Value::as_str).unwrap_or("")));
    }
    let text = if let Some(t) = content.get("text").and_then(Value::as_str) {
        t.to_string()
    } else {
        content
            .get("blocks")
            .and_then(Value::as_array)
            .map(|blocks| blocks.iter().filter_map(|b| (b.get("type")? == "text").then(|| b.get("text")?.as_str()).flatten()).collect::<Vec<_>>().join(" "))
            .unwrap_or_default()
    };
    let flat: String = text.split_whitespace().collect::<Vec<_>>().join(" ");
    (!flat.is_empty()).then(|| flat.chars().take(140).collect())
}

pub fn get_session(conn: &Connection, id: &str) -> AppResult<Option<Session>> {
    Ok(conn.query_row(&format!("SELECT {SESSION_COLUMNS} FROM chat_sessions s WHERE s.id = ?1"), params![id], map_session).optional()?)
}

pub fn create_session(conn: &Connection, title: &str, now: i64) -> AppResult<Session> {
    let id = new_id();
    conn.execute("INSERT INTO chat_sessions (id, title, created_at, updated_at) VALUES (?1, ?2, ?3, ?3)", params![id, title, now])?;
    Ok(Session { id, title: title.into(), created_at: now, updated_at: now, message_count: 0, preview: None, speaker: None, speaker_source: None, proactive: false, connection: false, unread: false, thread: None, peer: None, room: None })
}

pub fn rename_session(conn: &Connection, id: &str, title: &str, now: i64) -> AppResult<()> {
    let n = conn.execute("UPDATE chat_sessions SET title = ?2, updated_at = ?3 WHERE id = ?1", params![id, title, now])?;
    if n == 0 {
        return Err(AppError::Validation(crate::t!("core.chat.not_found")));
    }
    Ok(())
}

pub fn rename_if(conn: &Connection, id: &str, expected: &str, title: &str, now: i64) -> AppResult<bool> {
    Ok(conn.execute("UPDATE chat_sessions SET title = ?3, updated_at = ?4 WHERE id = ?1 AND title = ?2", params![id, expected, title, now])? > 0)
}

pub fn touch_session(conn: &Connection, id: &str, now: i64) -> AppResult<()> {
    conn.execute("UPDATE chat_sessions SET updated_at = ?2 WHERE id = ?1", params![id, now])?;
    Ok(())
}

pub fn delete_session(conn: &Connection, id: &str) -> AppResult<Vec<String>> {
    let mut stmt = conn.prepare("SELECT audio_file FROM chat_messages WHERE session_id = ?1 AND audio_file IS NOT NULL")?;
    let audio: Vec<String> = stmt.query_map(params![id], |r| r.get(0))?.collect::<Result<_, _>>()?;
    conn.execute("DELETE FROM chat_sessions WHERE id = ?1", params![id])?;
    conn.execute("DELETE FROM collective_deliveries WHERE session_id = ?1", params![id])?;
    crate::specters::forget_session(conn, id)?;
    Ok(audio)
}

pub fn messages(conn: &Connection, session_id: &str) -> AppResult<Vec<Message>> {
    let sql = format!("SELECT {MESSAGE_COLUMNS} FROM chat_messages WHERE session_id = ?1 ORDER BY seq");
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params![session_id], map_message)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn messages_page(conn: &Connection, session_id: &str, after_seq: Option<i64>, before_seq: Option<i64>, limit: usize) -> AppResult<(Vec<Message>, bool)> {
    let limit = limit.max(1);
    let (sql, bound) = match before_seq {
        Some(before) => (format!("SELECT {MESSAGE_COLUMNS} FROM chat_messages WHERE session_id = ?1 AND seq < ?2 ORDER BY seq DESC LIMIT ?3"), before),
        None => (format!("SELECT {MESSAGE_COLUMNS} FROM chat_messages WHERE session_id = ?1 AND seq > ?2 ORDER BY seq LIMIT ?3"), after_seq.unwrap_or(i64::MIN)),
    };
    let mut stmt = conn.prepare(&sql)?;
    let mut rows: Vec<Message> = stmt.query_map(params![session_id, bound, (limit + 1) as i64], map_message)?.collect::<Result<_, _>>()?;
    let more = rows.len() > limit;
    rows.truncate(limit);
    Ok((rows, more))
}

pub fn get_message(conn: &Connection, id: &str) -> AppResult<Option<Message>> {
    let sql = format!("SELECT {MESSAGE_COLUMNS} FROM chat_messages WHERE id = ?1");
    Ok(conn.query_row(&sql, params![id], map_message).optional()?)
}

pub struct NewMessage<'a> {
    pub session_id: &'a str,
    pub role: &'a str,
    pub content: &'a Value,
    pub status: &'a str,
    pub parent_session: Option<&'a str>,
    pub model: Option<&'a str>,
    pub provider: Option<&'a str>,
    pub now: i64,
}

pub fn set_message_specter(conn: &Connection, id: &str, specter: Option<&str>) -> AppResult<()> {
    conn.execute("UPDATE chat_messages SET specter = ?2 WHERE id = ?1", params![id, specter])?;
    Ok(())
}

pub fn insert_message(conn: &Connection, m: NewMessage<'_>) -> AppResult<Message> {
    let id = new_id();
    let seq: i64 = conn.query_row("SELECT COALESCE(MAX(seq), 0) + 1 FROM chat_messages WHERE session_id = ?1", params![m.session_id], |r| r.get(0))?;
    conn.execute(
        "INSERT INTO chat_messages (id, session_id, seq, role, content, status, parent_session, model, provider, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)",
        params![id, m.session_id, seq, m.role, m.content.to_string(), m.status, m.parent_session, m.model, m.provider, m.now],
    )?;
    touch_session(conn, m.session_id, m.now)?;
    get_message(conn, &id)?.ok_or_else(|| AppError::Internal(crate::t!("core.chat.message_not_saved")))
}

pub struct Finish<'a> {
    pub content: &'a Value,
    pub status: &'a str,
    pub error: Option<&'a str>,
    pub engine_session: Option<&'a str>,
    pub usage: Option<&'a Value>,
    pub now: i64,
}

pub fn set_model(conn: &Connection, id: &str, model: &str) -> AppResult<()> {
    conn.execute("UPDATE chat_messages SET model = ?2 WHERE id = ?1", params![id, model])?;
    Ok(())
}

pub fn finish_message(conn: &Connection, id: &str, f: Finish<'_>) -> AppResult<bool> {
    let changed = conn.execute(
        "UPDATE chat_messages SET content = ?2, status = ?3, error = ?4, engine_session = COALESCE(?5, engine_session), usage = COALESCE(?6, usage), updated_at = ?7 WHERE id = ?1",
        params![id, f.content.to_string(), f.status, f.error, f.engine_session, f.usage.map(|u| u.to_string()), f.now],
    )?;
    Ok(changed > 0)
}

pub fn set_audio(conn: &Connection, id: &str, file: &str) -> AppResult<()> {
    conn.execute("UPDATE chat_messages SET audio_file = ?2 WHERE id = ?1", params![id, file])?;
    Ok(())
}

pub fn delete_from(conn: &Connection, session_id: &str, seq: i64) -> AppResult<Vec<String>> {
    let mut stmt = conn.prepare("SELECT audio_file FROM chat_messages WHERE session_id = ?1 AND seq >= ?2 AND audio_file IS NOT NULL")?;
    let audio: Vec<String> = stmt.query_map(params![session_id, seq], |r| r.get(0))?.collect::<Result<_, _>>()?;
    conn.execute("DELETE FROM chat_messages WHERE session_id = ?1 AND seq >= ?2", params![session_id, seq])?;
    Ok(audio)
}

pub fn resumable_session(conn: &Connection, session_id: &str, provider: &str, before_seq: Option<i64>) -> AppResult<Option<String>> {
    let row: Option<(Option<String>, Option<String>, String)> = conn
        .query_row(
            "SELECT engine_session, provider, content FROM chat_messages
             WHERE session_id = ?1 AND role = 'assistant' AND status IN ('done', 'stopped') AND seq < ?2
             ORDER BY seq DESC LIMIT 1",
            params![session_id, before_seq.unwrap_or(i64::MAX)],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?;
    Ok(match row {
        Some((_, _, content)) if serde_json::from_str::<Value>(&content).is_ok_and(|c| crate::chat::is_silent(&c)) => None,
        Some((Some(engine), Some(p), _)) if p == provider => Some(engine),
        _ => None,
    })
}

pub fn engine_sessions(conn: &Connection, session_id: &str, from_seq: i64) -> AppResult<Vec<(String, String)>> {
    let mut stmt = conn.prepare("SELECT provider, engine_session FROM chat_messages WHERE session_id = ?1 AND seq >= ?2 AND engine_session IS NOT NULL AND provider IS NOT NULL")?;
    let rows = stmt.query_map(params![session_id, from_seq], |r| Ok((r.get(0)?, r.get(1)?)))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn prune_sessions(conn: &Connection, session_id: &str) -> AppResult<Vec<(String, String)>> {
    let mut stmt = conn.prepare(
        "SELECT id, provider, engine_session FROM chat_messages
         WHERE session_id = ?1 AND role = 'assistant' AND engine_session IS NOT NULL AND provider IS NOT NULL
         ORDER BY seq DESC",
    )?;
    let rows: Vec<(String, String, String)> = stmt.query_map(params![session_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?.collect::<Result<_, _>>()?;
    let mut out = Vec::new();
    for (id, provider, engine) in rows.into_iter().skip(2) {
        conn.execute("UPDATE chat_messages SET engine_session = NULL WHERE id = ?1", params![id])?;
        out.push((provider, engine));
    }
    Ok(out)
}

pub fn all_engine_sessions(conn: &Connection) -> AppResult<Vec<(String, String)>> {
    let mut stmt = conn.prepare("SELECT provider, engine_session FROM chat_messages WHERE engine_session IS NOT NULL AND provider IS NOT NULL")?;
    let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn recover_streaming(conn: &Connection) -> AppResult<()> {
    conn.execute(
        "UPDATE chat_messages SET status = 'stopped', error = COALESCE(error, ?1) WHERE status = 'streaming'",
        [crate::t!("core.chat.interrupted_by_close")],
    )?;
    Ok(())
}

pub fn counts(conn: &Connection) -> AppResult<(i64, i64)> {
    Ok(conn.query_row("SELECT (SELECT COUNT(*) FROM chat_sessions), (SELECT COUNT(*) FROM chat_messages)", [], |r| Ok((r.get(0)?, r.get(1)?)))?)
}

#[cfg(test)]
mod tests {
    use super::*;

    mod integration {
        use super::*;

        #[test]
        fn a_session_is_unread_while_the_clone_wrote_after_it_was_last_read() {
            let root = crate::testing::TempDir::new("unread");
            let profile = "0123456789abcdef0123456789abcdef";
            let data = crate::user_data::UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap();
            let conn = data.conn().unwrap();
            let mine = create_session(&conn, "Benim", 10).unwrap();
            let theirs = create_session(&conn, "Onun", 10).unwrap();
            let say = |id: &str, role: &str, now: i64| insert_message(&conn, NewMessage { session_id: id, role, content: &serde_json::json!({ "blocks": [{ "type": "text", "text": "selam" }] }), status: "done", parent_session: None, model: None, provider: None, now }).unwrap();
            say(&mine.id, "user", 20);
            assert_eq!(unread_count(&conn).unwrap(), 0, "the person's own message is never unread");
            say(&mine.id, "assistant", 30);
            say(&theirs.id, "assistant", 31);
            assert_eq!(unread_count(&conn).unwrap(), 2);
            mark_read(&conn, &mine.id, 40).unwrap();
            let listed = list_sessions(&conn).unwrap();
            let unread = |id: &str| listed.iter().find(|s| s.id == id).unwrap().unread;
            assert!(!unread(&mine.id) && unread(&theirs.id));
            mark_read(&conn, &mine.id, 5).unwrap();
            assert_eq!(unread_count(&conn).unwrap(), 1, "reading never moves back in time");
            say(&mine.id, "assistant", 50);
            assert_eq!(unread_count(&conn).unwrap(), 2, "a later message makes it unread again");
            drop(conn);
            drop(data);
        }

        #[test]
        fn sessions_come_page_by_page_and_search_ignores_turkish_letters() {
            let root = crate::testing::TempDir::new("sessions");
            let profile = "0123456789abcdef0123456789abcdef";
            let data = crate::user_data::UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap();
            let conn = data.conn().unwrap();
            for i in 0..5 {
                let id = create_session(&conn, &format!("Sohbet {i}"), 10 + i).unwrap().id;
                insert_message(&conn, NewMessage { session_id: &id, role: "user", content: &serde_json::json!({ "blocks": [{ "type": "text", "text": "selam" }] }), status: "done", parent_session: None, model: None, provider: None, now: 10 + i }).unwrap();
            }
            let tea = create_session(&conn, "Çay sohbeti", 100).unwrap().id;
            let blank = create_session(&conn, &crate::chat::default_title(), 200).unwrap().id;
            let first = sessions_page(&conn, None, 0, 3).unwrap();
            let rest = sessions_page(&conn, None, 3, 10).unwrap();
            assert_eq!((first.items.len(), first.total, first.next_offset, rest.items.len(), rest.next_offset), (3, 7, Some(3), 4, None));
            assert_eq!(first.items[0].id, blank, "newest first");
            let found = sessions_page(&conn, Some("cay"), 0, 10).unwrap();
            assert_eq!((found.total, found.items[0].id.as_str()), (1, tea.as_str()), "the search ignores Turkish letters and case");
            assert_eq!(empty_session(&conn).unwrap().map(|s| s.id), Some(blank.clone()), "a new chat reuses the newest empty one");
            drop(conn);
        }

        #[test]
        fn new_chat_reuses_only_a_plain_own_chat_it_made() {
            let root = crate::testing::TempDir::new("empty-session");
            let profile = "0123456789abcdef0123456789abcdef";
            let data = crate::user_data::UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap();
            let conn = data.conn().unwrap();
            let fresh = create_session(&conn, &crate::chat::default_title(), 100).unwrap().id;
            assert_eq!(empty_session(&conn).unwrap().map(|s| s.id), Some(fresh.clone()), "a fresh New chat is reused");
            let english = create_session(&conn, &crate::i18n::t_in(crate::i18n::Lang::En, "core.chat.default_title"), 110).unwrap().id;
            assert_eq!(empty_session(&conn).unwrap().map(|s| s.id), Some(english.clone()), "New chat's title in another language still counts");
            assert_ne!(crate::i18n::t_in(crate::i18n::Lang::En, "core.chat.default_title"), crate::i18n::t_in(crate::i18n::Lang::Tr, "core.chat.default_title"));
            delete_session(&conn, &english).unwrap();
            let blank = || create_session(&conn, &crate::chat::default_title(), 0).unwrap().id;
            let mut at = 200;
            let mut never = |what: &str, id: String| {
                at += 10;
                conn.execute("UPDATE chat_sessions SET updated_at = ?2 WHERE id = ?1", params![id, at]).unwrap();
                assert_eq!(empty_session(&conn).unwrap().map(|s| s.id), Some(fresh.clone()), "{what} is never handed out as a new own chat");
            };
            let work = blank();
            crate::db::set_setting(&conn, "serve.work.k1", &work).unwrap();
            never("an API key's connection workspace", work);
            let keyed = blank();
            crate::db::set_setting(&conn, &format!("serve.owner.{keyed}"), "k1").unwrap();
            never("a chat an API key opened", keyed);
            let out = blank();
            crate::collective::threads::add_thread(&conn, &crate::collective::threads::Thread { direction: "out".into(), peer: "d".repeat(32), conversation: new_id(), kind: "h2a".into(), session_id: out.clone(), specters: Vec::new(), created_at: 1 }).unwrap();
            never("an Outgoing Collective conversation", out);
            let incoming = blank();
            crate::collective::threads::add_thread(&conn, &crate::collective::threads::Thread { direction: "in".into(), peer: "e".repeat(32), conversation: new_id(), kind: "in".into(), session_id: incoming.clone(), specters: Vec::new(), created_at: 1 }).unwrap();
            never("an Incoming Collective conversation", incoming);
            let room = blank();
            conn.execute("INSERT INTO collective_rooms (id, session_id, kind, created_at, updated_at) VALUES (?1, ?2, 'h2a', 1, 1)", params![new_id(), room]).unwrap();
            never("an Outgoing room", room);
            let room_in = blank();
            conn.execute("INSERT INTO collective_rooms_in (room, caller, session_id, people, updated_at) VALUES (?1, ?2, ?3, '[]', 1)", params![new_id(), "f".repeat(32), room_in]).unwrap();
            never("an Incoming room", room_in);
            let reaching = blank();
            crate::db::set_setting(&conn, "proactive", &serde_json::json!({ "sessionId": reaching }).to_string()).unwrap();
            never("the reaching-out conversation", reaching.clone());
            let reaching_person = blank();
            crate::db::set_setting(&conn, "proactive", &serde_json::json!({ "sessionId": reaching, "people": { "ayse": reaching_person } }).to_string()).unwrap();
            never("a reaching-out conversation with a person", reaching_person);
            let renamed = create_session(&conn, "Kahve", 0).unwrap().id;
            never("a renamed empty chat", renamed);
            let spoken = blank();
            conn.execute("UPDATE chat_sessions SET speaker = 'Ayşe' WHERE id = ?1", params![spoken]).unwrap();
            never("a chat with a speaker", spoken);
            let bound = blank();
            conn.execute("UPDATE chat_sessions SET speaker_person = ?2 WHERE id = ?1", params![bound, "a".repeat(32)]).unwrap();
            never("a chat bound to a person", bound);
            let used = blank();
            insert_message(&conn, NewMessage { session_id: &used, role: "user", content: &serde_json::json!({ "blocks": [{ "type": "text", "text": "selam" }] }), status: "done", parent_session: None, model: None, provider: None, now: 1 }).unwrap();
            never("a chat with messages", used);
            drop(conn);
        }
    }
}
