use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};

use crate::db::{now_ms, unpack};
use crate::protocol::{AttachmentView, ConversationView, FileKind, FileView, MessageError, MessageStatus, MessageView, Sort};
use crate::rules::FILES_ROUTE;
use crate::search::{fold, match_query};
use crate::store::{conversation_of, message_of, Sql, CONVERSATION_COLUMNS, MESSAGE_COLUMNS};
use crate::text::{text, Code};

#[derive(Clone, Debug, PartialEq)]
pub struct Attachment {
    pub id: i64,
    pub message_id: Option<i64>,
    pub name: String,
    pub mime: String,
    pub size: i64,
    pub path: String,
}

#[derive(Clone, Debug, PartialEq)]
pub struct StoredFile {
    pub id: String,
    pub world_id: i64,
    pub message_id: Option<i64>,
    pub kind: FileKind,
    pub name: String,
    pub mime: String,
    pub size: i64,
    pub path: String,
}

pub fn index(conn: &Connection, id: i64, text: &str) -> Sql<()> {
    conn.execute("DELETE FROM messages_fts WHERE rowid = ?1", [id])?;
    let folded = fold(text);
    if !folded.trim().is_empty() {
        conn.execute("INSERT INTO messages_fts (rowid, text) VALUES (?1, ?2)", params![id, folded])?;
    }
    Ok(())
}

pub fn error_of(stored: &str) -> Option<MessageError> {
    let value: Value = serde_json::from_str(stored).ok()?;
    let code: Code = serde_json::from_value(value.get("code")?.clone()).ok()?;
    Some(MessageError {
        error: text(code),
        detail: value.get("detail").and_then(Value::as_str).map(str::to_string),
        retry: value.get("retry").and_then(Value::as_bool).unwrap_or(false),
        next_try_at: None,
    })
}

pub fn set_error(conn: &Connection, id: i64, error: Option<(Code, Option<&str>, bool)>) -> Sql<()> {
    let stored = error.map(|(code, detail, retry)| json!({ "code": code, "detail": detail, "retry": retry }).to_string());
    conn.execute("UPDATE messages SET error = ?2 WHERE id = ?1", params![id, stored]).map(|_| ())
}

pub fn set_status(conn: &Connection, id: i64, status: MessageStatus) -> Sql<()> {
    conn.execute("UPDATE messages SET status = ?2 WHERE id = ?1", params![id, status.as_str()])
        .map(|_| ())
}

pub fn set_job(conn: &Connection, id: i64, job: &str) -> Sql<()> {
    conn.execute("UPDATE messages SET job_id = ?2 WHERE id = ?1", params![id, job]).map(|_| ())
}

pub fn reset(conn: &Connection, id: i64, status: MessageStatus) -> Sql<()> {
    conn.execute(
        "UPDATE messages SET text = '', status = ?2, error = NULL, usage = NULL, ended_at = NULL, took_ms = NULL WHERE id = ?1",
        params![id, status.as_str()],
    )?;
    conn.execute("DELETE FROM files WHERE message_id = ?1", [id])?;
    index(conn, id, "")
}

pub fn newest_in(conn: &Connection, conversation: i64) -> Sql<Option<i64>> {
    conn.query_row(
        "SELECT id FROM messages WHERE conversation_id = ?1 ORDER BY seq DESC LIMIT 1",
        [conversation],
        |r| r.get(0),
    )
    .optional()
}

pub fn job_of(conn: &Connection, id: i64) -> Sql<Option<String>> {
    conn.query_row("SELECT job_id FROM messages WHERE id = ?1", [id], |r| r.get(0))
        .optional()
        .map(Option::flatten)
}

pub fn partner(conn: &Connection, id: i64, role: &str) -> Sql<Option<i64>> {
    conn.query_row(
        "SELECT b.id FROM messages a JOIN messages b ON b.job_id = a.job_id AND b.conversation_id = a.conversation_id AND b.id != a.id WHERE a.id = ?1 AND b.role = ?2 ORDER BY b.seq DESC LIMIT 1",
        params![id, role],
        |r| r.get(0),
    )
    .optional()
}

pub fn world_of_message(conn: &Connection, id: i64) -> Sql<Option<(i64, i64)>> {
    conn.query_row(
        "SELECT c.world_id, m.conversation_id FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE m.id = ?1",
        [id],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )
    .optional()
}

fn attachment_of(r: &rusqlite::Row) -> Sql<Attachment> {
    Ok(Attachment {
        id: r.get(0)?,
        message_id: r.get(1)?,
        name: r.get(2)?,
        mime: r.get(3)?,
        size: r.get(4)?,
        path: r.get(5)?,
    })
}

fn file_of(r: &rusqlite::Row) -> Sql<StoredFile> {
    let kind: String = r.get(3)?;
    Ok(StoredFile {
        id: r.get(0)?,
        world_id: r.get(1)?,
        message_id: r.get(2)?,
        kind: FileKind::parse(&kind),
        name: r.get(4)?,
        mime: r.get(5)?,
        size: r.get(6)?,
        path: r.get(7)?,
    })
}

pub const COUNTED_BYTES: i64 = 4 * 1024 * 1024;

pub fn textual(mime: &str, name: &str) -> bool {
    let base = mime.split(';').next().unwrap_or("").trim();
    let ext = name.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase()).unwrap_or_default();
    base.starts_with("text/")
        || matches!(base, "application/json" | "application/xml" | "application/x-yaml")
        || matches!(ext.as_str(), "md" | "txt" | "csv" | "tsv" | "json" | "yaml" | "yml" | "xml" | "log")
}

const COUNTED_KEPT: usize = 512;

fn counted() -> &'static std::sync::Mutex<std::collections::HashMap<(String, i64), i64>> {
    static COUNTED: std::sync::OnceLock<std::sync::Mutex<std::collections::HashMap<(String, i64), i64>>> = std::sync::OnceLock::new();
    COUNTED.get_or_init(Default::default)
}

pub fn chars_in(path: &str, mime: &str, name: &str, size: i64) -> Option<i64> {
    if size > COUNTED_BYTES || !textual(mime, name) {
        return None;
    }
    let key = (path.to_string(), size);
    if let Some(found) = counted().lock().ok().and_then(|m| m.get(&key).copied()) {
        return Some(found);
    }
    let bytes = std::fs::read(path).ok()?;
    let chars = String::from_utf8_lossy(&bytes).chars().count() as i64;
    if let Ok(mut m) = counted().lock() {
        if m.len() >= COUNTED_KEPT {
            m.clear();
        }
        m.insert(key, chars);
    }
    Some(chars)
}

pub fn attachment_view(a: &Attachment) -> AttachmentView {
    AttachmentView {
        attachment_id: a.id,
        name: a.name.clone(),
        mime: a.mime.clone(),
        size: a.size,
        chars: chars_in(&a.path, &a.mime, &a.name, a.size),
    }
}

pub fn file_view(f: &StoredFile) -> FileView {
    FileView {
        file_id: f.id.clone(),
        url: format!("{FILES_ROUTE}{}", f.id),
        kind: f.kind,
        name: f.name.clone(),
        mime: f.mime.clone(),
        size: f.size,
    }
}

pub fn attachment_file(conn: &Connection, world_id: i64, id: i64) -> Sql<Option<(String, String, String)>> {
    conn.query_row(
        "SELECT name, mime, path FROM attachments WHERE id = ?1 AND world_id = ?2",
        params![id, world_id],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
    )
    .optional()
}

pub fn attachments(conn: &Connection, message_id: i64) -> Sql<Vec<Attachment>> {
    let mut stmt = conn.prepare("SELECT id, message_id, name, mime, size, path FROM attachments WHERE message_id = ?1 ORDER BY id")?;
    let rows = stmt.query_map([message_id], attachment_of)?;
    rows.collect()
}

pub fn files_of(conn: &Connection, message_id: i64) -> Sql<Vec<StoredFile>> {
    let mut stmt = conn.prepare("SELECT id, world_id, message_id, kind, name, mime, size, path FROM files WHERE message_id = ?1 ORDER BY rowid")?;
    let rows = stmt.query_map([message_id], file_of)?;
    rows.collect()
}

pub fn fill(conn: &Connection, views: &mut [MessageView]) -> Sql<()> {
    for view in views.iter_mut() {
        view.attachments = attachments(conn, view.message_id)?.iter().map(attachment_view).collect();
        view.files = files_of(conn, view.message_id)?.iter().map(file_view).collect();
        view.collective = crate::mirror::collective_of(conn, view.message_id)?.map(Box::new);
        if view.origin.as_deref() == Some(crate::wake::ORIGIN_TRIGGER) {
            if let Some(job) = view.job_id.as_deref() {
                view.origin_title = conn
                    .query_row("SELECT title FROM jobs WHERE id = ?1", [job], |r| r.get(0))
                    .optional()?
                    .flatten();
            }
        }
    }
    Ok(())
}

pub fn world_bytes(conn: &Connection, world_id: i64) -> Sql<i64> {
    conn.query_row(
        "SELECT coalesce((SELECT sum(size) FROM attachments WHERE world_id = ?1), 0) + coalesce((SELECT sum(size) FROM files WHERE world_id = ?1), 0)",
        [world_id],
        |r| r.get(0),
    )
}

pub fn add_attachment(conn: &Connection, world_id: i64, name: &str, mime: &str, size: i64, path: &str) -> Sql<i64> {
    conn.execute(
        "INSERT INTO attachments (world_id, name, mime, size, path, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![world_id, name, mime, size, path, now_ms()],
    )?;
    Ok(conn.last_insert_rowid())
}

pub fn free_attachments(conn: &Connection, world_id: i64, ids: &[i64]) -> Sql<Vec<Attachment>> {
    let mut found = Vec::new();
    for id in ids {
        let row = conn
            .query_row(
                "SELECT id, message_id, name, mime, size, path FROM attachments WHERE id = ?1 AND world_id = ?2 AND message_id IS NULL",
                params![id, world_id],
                attachment_of,
            )
            .optional()?;
        match row {
            Some(row) if !found.iter().any(|f: &Attachment| f.id == row.id) => found.push(row),
            _ => return Ok(Vec::new()),
        }
    }
    Ok(found)
}

pub fn stale_uploads(conn: &Connection, before: i64) -> Sql<Vec<String>> {
    let mut stmt = conn.prepare("SELECT path FROM attachments WHERE message_id IS NULL AND created_at < ?1")?;
    let paths = stmt.query_map([before], |r| r.get::<_, String>(0))?.collect::<Sql<Vec<String>>>()?;
    conn.execute("DELETE FROM attachments WHERE message_id IS NULL AND created_at < ?1", [before])?;
    Ok(paths)
}

pub fn link_attachments(conn: &Connection, message_id: i64, ids: &[i64]) -> Sql<()> {
    for id in ids {
        conn.execute("UPDATE attachments SET message_id = ?2 WHERE id = ?1", params![id, message_id])?;
    }
    Ok(())
}

pub fn add_file(conn: &Connection, f: &StoredFile) -> Sql<()> {
    conn.execute(
        "INSERT INTO files (id, world_id, message_id, kind, name, mime, size, path, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![f.id, f.world_id, f.message_id, f.kind.as_str(), f.name, f.mime, f.size, f.path, now_ms()],
    )
    .map(|_| ())
}

pub fn file(conn: &Connection, world_id: i64, id: &str) -> Sql<Option<StoredFile>> {
    conn.query_row(
        "SELECT id, world_id, message_id, kind, name, mime, size, path FROM files WHERE id = ?1 AND world_id = ?2",
        params![id, world_id],
        file_of,
    )
    .optional()
}

pub fn list(conn: &Connection, world_id: i64, query: Option<&str>, sort: Sort, offset: usize, limit: usize) -> Sql<(Vec<ConversationView>, i64)> {
    let order = match sort {
        Sort::Newest => "updated_at DESC, id DESC",
        Sort::Oldest => "updated_at ASC, id ASC",
    };
    let words = query.map(fold).map(|q| q.trim().to_string()).filter(|q| !q.is_empty());
    let matching = query.and_then(match_query);
    let filter = "world_id = ?1 AND deleted_at IS NULL AND (?2 IS NULL OR instr(title_fold, ?2) > 0 OR (?3 IS NOT NULL AND id IN (SELECT m.conversation_id FROM messages m WHERE m.id IN (SELECT rowid FROM messages_fts WHERE messages_fts MATCH ?3))))";
    let total: i64 = conn.query_row(
        &format!("SELECT count(*) FROM conversations WHERE {filter}"),
        params![world_id, words, matching],
        |r| r.get(0),
    )?;
    let mut stmt = conn.prepare(&format!(
        "SELECT {CONVERSATION_COLUMNS} FROM conversations WHERE {filter} ORDER BY {order} LIMIT ?4 OFFSET ?5"
    ))?;
    let rows = stmt.query_map(params![world_id, words, matching, limit as i64, offset as i64], |r| {
        conversation_of(r).map(|(_, v)| v)
    })?;
    let mut all = rows.collect::<Sql<Vec<_>>>()?;
    for view in all.iter_mut() {
        crate::store::decorate(conn, view)?;
    }
    Ok((all, total))
}

pub fn page(conn: &Connection, conversation_id: i64, offset: usize, limit: usize) -> Sql<(Vec<MessageView>, i64)> {
    let total: i64 = conn.query_row("SELECT count(*) FROM messages WHERE conversation_id = ?1", [conversation_id], |r| r.get(0))?;
    let mut stmt = conn.prepare(&format!(
        "SELECT {MESSAGE_COLUMNS} FROM messages WHERE conversation_id = ?1 ORDER BY seq DESC LIMIT ?2 OFFSET ?3"
    ))?;
    let rows = stmt.query_map(params![conversation_id, limit as i64, offset as i64], message_of)?;
    let mut all = rows.collect::<Sql<Vec<_>>>()?;
    all.reverse();
    fill(conn, &mut all)?;
    Ok((all, total))
}

pub fn is_empty(conn: &Connection, conversation_id: i64) -> Sql<bool> {
    let n: i64 = conn.query_row("SELECT count(*) FROM messages WHERE conversation_id = ?1", [conversation_id], |r| r.get(0))?;
    Ok(n == 0)
}

pub fn rename(conn: &Connection, id: i64, title: &str) -> Sql<()> {
    conn.execute(
        "UPDATE conversations SET title = ?2, title_fold = ?3, updated_at = ?4 WHERE id = ?1",
        params![id, title, fold(title), now_ms()],
    )
    .map(|_| ())
}

pub fn delete_from(conn: &Connection, conversation: i64, seq: i64) -> Sql<Vec<String>> {
    let gone = "SELECT id FROM messages WHERE conversation_id = ?1 AND seq >= ?2";
    let mut paths = Vec::new();
    {
        let mut stmt = conn.prepare(&format!(
            "SELECT path FROM attachments WHERE message_id IN ({gone}) UNION ALL SELECT path FROM files WHERE message_id IN ({gone})"
        ))?;
        let rows = stmt.query_map(params![conversation, seq], |r| r.get::<_, String>(0))?;
        for row in rows {
            paths.push(row?);
        }
    }
    conn.execute(&format!("DELETE FROM messages_fts WHERE rowid IN ({gone})"), params![conversation, seq])?;
    conn.execute(&format!("DELETE FROM attachments WHERE message_id IN ({gone})"), params![conversation, seq])?;
    conn.execute(&format!("DELETE FROM files WHERE message_id IN ({gone})"), params![conversation, seq])?;
    conn.execute("DELETE FROM messages WHERE conversation_id = ?1 AND seq >= ?2", params![conversation, seq])?;
    conn.execute(
        "DELETE FROM summary_parts WHERE conversation_id = ?1 AND to_seq >= ?2",
        params![conversation, seq],
    )?;
    conn.execute(
        "UPDATE conversations SET read_seq = min(read_seq, ?2 - 1), updated_at = ?3 WHERE id = ?1",
        params![conversation, seq, now_ms()],
    )?;
    Ok(paths)
}

pub fn delete_conversation(conn: &Connection, id: i64) -> Sql<Vec<String>> {
    let mut paths = Vec::new();
    {
        let mut stmt = conn.prepare(
            "SELECT path FROM attachments WHERE message_id IN (SELECT id FROM messages WHERE conversation_id = ?1) UNION ALL SELECT path FROM files WHERE message_id IN (SELECT id FROM messages WHERE conversation_id = ?1)",
        )?;
        let rows = stmt.query_map([id], |r| r.get::<_, String>(0))?;
        for row in rows {
            paths.push(row?);
        }
    }
    conn.execute(
        "DELETE FROM messages_fts WHERE rowid IN (SELECT id FROM messages WHERE conversation_id = ?1)",
        [id],
    )?;
    conn.execute(
        "DELETE FROM attachments WHERE message_id IN (SELECT id FROM messages WHERE conversation_id = ?1)",
        [id],
    )?;
    conn.execute(
        "DELETE FROM files WHERE message_id IN (SELECT id FROM messages WHERE conversation_id = ?1)",
        [id],
    )?;
    conn.execute("DELETE FROM engram_messages WHERE conversation_id = ?1", [id])?;
    conn.execute("DELETE FROM engram_chats WHERE conversation_id = ?1", [id])?;
    conn.execute("DELETE FROM engram_rooms WHERE conversation_id = ?1", [id])?;
    conn.execute("DELETE FROM messages WHERE conversation_id = ?1", [id])?;
    conn.execute("DELETE FROM summary_parts WHERE conversation_id = ?1", [id])?;
    conn.execute("DELETE FROM conversations WHERE id = ?1", [id])?;
    Ok(paths)
}

pub fn compact(conn: &Connection, conversation_id: i64) -> Sql<Option<(i64, String)>> {
    let found: Option<(i64, Vec<u8>)> = conn
        .query_row(
            "SELECT to_seq, text FROM summary_parts WHERE conversation_id = ?1 AND kind = 'compact' ORDER BY to_seq DESC, id DESC LIMIT 1",
            [conversation_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    Ok(found.map(|(to, packed)| (to, unpack(&packed))))
}

pub fn other_summaries(conn: &Connection, world_id: i64, except: Option<i64>, limit: usize) -> Sql<Vec<(String, String)>> {
    let mut stmt = conn.prepare(
        "SELECT c.title, s.text FROM summary_parts s JOIN conversations c ON c.id = s.conversation_id WHERE c.world_id = ?1 AND c.deleted_at IS NULL AND s.kind = 'part' AND (?2 IS NULL OR c.id != ?2) ORDER BY s.created_at DESC, s.id DESC LIMIT ?3",
    )?;
    let rows = stmt.query_map(params![world_id, except, limit as i64], |r| {
        let packed: Vec<u8> = r.get(1)?;
        Ok((r.get::<_, String>(0)?, unpack(&packed)))
    })?;
    rows.collect()
}

pub fn world_key(conn: &Connection, world_id: i64) -> Sql<Option<i64>> {
    conn.query_row(
        "SELECT id FROM world_keys WHERE world_id = ?1 AND invalid_at IS NULL ORDER BY added_at DESC, id DESC LIMIT 1",
        [world_id],
        |r| r.get(0),
    )
    .optional()
}

pub fn recover(conn: &Connection) -> Sql<()> {
    let broken = json!({ "code": Code::StreamBroken, "detail": null, "retry": true }).to_string();
    let unsent = json!({ "code": Code::NotSent, "detail": null, "retry": true }).to_string();
    conn.execute(
        "UPDATE messages SET status = CASE WHEN text = '' THEN 'error' ELSE 'partial' END, error = ?1 WHERE status = 'streaming'",
        [broken],
    )?;
    conn.execute("UPDATE messages SET status = 'error', error = ?1 WHERE status = 'queued'", [unsent])
        .map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::chars_in;

    #[test]
    fn a_text_attachment_is_counted_once_and_then_read_from_memory() {
        let dir = std::env::temp_dir().join(format!("engram-world-chars-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("not.txt");
        std::fs::write(&path, "merhaba dünya").unwrap();
        let shown = path.to_string_lossy().to_string();
        assert_eq!(chars_in(&shown, "text/plain", "not.txt", 14), Some(13));
        std::fs::remove_file(&path).unwrap();
        assert_eq!(
            chars_in(&shown, "text/plain", "not.txt", 14),
            Some(13),
            "the second read never touches the disk"
        );
        assert_eq!(chars_in(&shown, "image/png", "x.png", 14), None);
        std::fs::remove_dir_all(&dir).ok();
    }
}
