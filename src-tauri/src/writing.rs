use std::collections::HashMap;

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};
use crate::memory;

pub const CATEGORIES: &[&str] = &["eser", "mesaj", "mektup", "sosyal", "belge", "gorus", "not", "diger"];
pub const MAX_TITLE_CHARS: usize = 300;
pub const MAX_PLATFORM_CHARS: usize = 100;
pub const MAX_BODY_CHARS: usize = 1_000_000;
pub const MAX_LINKS: usize = 10;
pub const MAX_LINK_CHARS: usize = 2000;
const SOURCE_KINDS: &[&str] = &["text", "code", "document"];

#[derive(Debug, Clone)]
pub struct WritingRow {
    pub id: String,
    pub category: String,
    pub title: Option<String>,
    pub platform: Option<String>,
    pub written_on: Option<String>,
    pub body: String,
    pub word_count: i64,
    pub source_name: Option<String>,
    pub source_kind: Option<String>,
    pub source_format: Option<String>,
    pub links: Vec<String>,
    pub created_at: i64,
    pub updated_at: i64,
    pub style_channel: Option<String>,
    pub style_target: Option<String>,
    pub style_by: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WritingInput {
    pub category: String,
    pub title: Option<String>,
    pub platform: Option<String>,
    pub written_on: Option<String>,
    pub body: String,
    #[serde(default)]
    pub source_name: Option<String>,
    #[serde(default)]
    pub source_kind: Option<String>,
    #[serde(default)]
    pub source_format: Option<String>,
    #[serde(default)]
    pub links: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WritingDto {
    pub id: String,
    pub category: String,
    pub title: Option<String>,
    pub platform: Option<String>,
    pub written_on: Option<String>,
    pub body: String,
    pub word_count: i64,
    pub source_name: Option<String>,
    pub source_kind: Option<String>,
    pub source_format: Option<String>,
    pub links: Vec<String>,
    pub created_at: i64,
    pub updated_at: i64,
    pub style_channel: Option<String>,
    pub style_target: Option<String>,
    pub style_by: Option<String>,
}

impl From<WritingRow> for WritingDto {
    fn from(row: WritingRow) -> Self {
        WritingDto {
            id: row.id,
            category: row.category,
            title: row.title,
            platform: row.platform,
            written_on: row.written_on,
            body: row.body,
            word_count: row.word_count,
            source_name: row.source_name,
            source_kind: row.source_kind,
            source_format: row.source_format,
            links: row.links,
            created_at: row.created_at,
            updated_at: row.updated_at,
            style_channel: row.style_channel,
            style_target: row.style_target,
            style_by: row.style_by,
        }
    }
}

pub struct Clean {
    pub category: String,
    pub title: Option<String>,
    pub platform: Option<String>,
    pub written_on: Option<String>,
    pub body: String,
    pub word_count: i64,
    pub source_name: Option<String>,
    pub source_kind: Option<String>,
    pub source_format: Option<String>,
    pub links: Vec<String>,
}

fn validate_links(raw: Vec<String>) -> AppResult<Vec<String>> {
    let mut out: Vec<String> = Vec::new();
    for item in raw {
        let url = item.trim().to_string();
        if url.is_empty() {
            continue;
        }
        let lower = url.to_lowercase();
        let rest = lower.strip_prefix("https://").or_else(|| lower.strip_prefix("http://"));
        let host = rest.map(|r| r.split(['/', '?', '#']).next().unwrap_or(""));
        let valid = url.chars().count() <= MAX_LINK_CHARS
            && !url.chars().any(char::is_whitespace)
            && host.is_some_and(|h| h.len() >= 3 && (h.contains('.') || h.starts_with("localhost")));
        if !valid {
            return Err(AppError::Validation(crate::t!("core.writing.invalid_link", url = url)));
        }
        if !out.contains(&url) {
            out.push(url);
        }
    }
    if out.len() > MAX_LINKS {
        return Err(AppError::Validation(crate::t!("core.writing.too_many_links", max = MAX_LINKS)));
    }
    Ok(out)
}

fn optional_text(value: Option<String>, max: usize, label: &str) -> AppResult<Option<String>> {
    let Some(text) = value else { return Ok(None) };
    let collapsed = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if collapsed.is_empty() {
        return Ok(None);
    }
    if collapsed.chars().count() > max {
        return Err(AppError::Validation(crate::t!("core.writing.field_too_long", label = label, max = max)));
    }
    Ok(Some(collapsed))
}

fn validate_written_on(value: Option<String>, birth: Option<&str>) -> AppResult<Option<String>> {
    let Some(raw) = value else { return Ok(None) };
    let raw = raw.trim().to_string();
    if raw.is_empty() {
        return Ok(None);
    }
    let today = memory::latest_allowed_day();
    if raw.len() == 4 && raw.bytes().all(|b| b.is_ascii_digit()) {
        let year: i32 = raw.parse().unwrap_or(0);
        let max_year: i32 = today.get(0..4).and_then(|y| y.parse().ok()).unwrap_or(9999);
        let min_year: i32 = birth.and_then(|b| b.get(0..4)).and_then(|y| y.parse().ok()).unwrap_or(1900).max(1900);
        if year < min_year || year > max_year {
            return Err(AppError::Validation(crate::t!("core.writing.year_range", min = min_year, max = max_year)));
        }
        return Ok(Some(raw));
    }
    if !memory::is_valid_date(&raw) {
        return Err(AppError::Validation(crate::t!("core.writing.date_invalid")));
    }
    if raw.as_str() > today.as_str() {
        return Err(AppError::Validation(crate::t!("core.writing.date_future")));
    }
    if let Some(b) = birth {
        if raw.as_str() < b {
            return Err(AppError::Validation(crate::t!("core.writing.date_before_birth")));
        }
    } else if raw.as_str() < "1900-01-01" {
        return Err(AppError::Validation(crate::t!("core.writing.date_before_1900")));
    }
    Ok(Some(raw))
}

pub fn clean(input: WritingInput, birth: Option<&str>) -> AppResult<Clean> {
    if !CATEGORIES.contains(&input.category.as_str()) {
        return Err(AppError::Validation(crate::t!("core.writing.invalid_category")));
    }
    let body = input.body.trim().to_string();
    if body.is_empty() {
        return Err(AppError::Validation(crate::t!("core.writing.empty_text")));
    }
    let count = body.chars().count();
    if count > MAX_BODY_CHARS {
        return Err(AppError::Validation(crate::t!("core.writing.text_too_long", count = count, max = MAX_BODY_CHARS)));
    }
    let source_kind = match input.source_kind {
        Some(kind) if SOURCE_KINDS.contains(&kind.as_str()) => Some(kind),
        Some(_) => return Err(AppError::Validation(crate::t!("core.writing.invalid_source"))),
        None => None,
    };
    let body = if matches!(source_kind.as_deref(), Some("code") | Some("text")) {
        let trimmed = input.body.trim_end();
        let leading = trimmed.len() - trimmed.trim_start_matches(['\n', '\r']).len();
        trimmed[leading..].to_string()
    } else {
        body
    };
    Ok(Clean {
        source_name: optional_text(input.source_name, 255, &crate::t!("core.writing.label_file_name"))?,
        source_format: optional_text(input.source_format, 60, &crate::t!("core.writing.label_file_format"))?,
        source_kind,
        links: validate_links(input.links)?,
        category: input.category,
        title: optional_text(input.title, MAX_TITLE_CHARS, &crate::t!("core.writing.label_title"))?,
        platform: optional_text(input.platform, MAX_PLATFORM_CHARS, &crate::t!("core.writing.label_platform"))?,
        written_on: validate_written_on(input.written_on, birth)?,
        word_count: body.split_whitespace().count() as i64,
        body,
    })
}

const COLUMNS: &str =
    "id, category, title, platform, written_on, body, word_count, created_at, updated_at, source_name, source_kind, source_format, style_channel, style_target, style_by";

fn map_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<WritingRow> {
    Ok(WritingRow {
        id: row.get(0)?,
        category: row.get(1)?,
        title: row.get(2)?,
        platform: row.get(3)?,
        written_on: row.get(4)?,
        body: row.get(5)?,
        word_count: row.get(6)?,
        created_at: row.get(7)?,
        updated_at: row.get(8)?,
        source_name: row.get(9)?,
        source_kind: row.get(10)?,
        source_format: row.get(11)?,
        links: Vec::new(),
        style_channel: row.get(12)?,
        style_target: row.get(13)?,
        style_by: row.get(14)?,
    })
}

fn links_for(conn: &Connection, id: &str) -> AppResult<Vec<String>> {
    let mut stmt = conn.prepare("SELECT url FROM writing_links WHERE writing_id = ?1 ORDER BY position")?;
    let rows = stmt.query_map(params![id], |row| row.get::<_, String>(0))?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

fn replace_links(conn: &Connection, id: &str, links: &[String]) -> AppResult<()> {
    conn.execute("DELETE FROM writing_links WHERE writing_id = ?1", params![id])?;
    for (position, url) in links.iter().enumerate() {
        conn.execute(
            "INSERT INTO writing_links (writing_id, position, url) VALUES (?1, ?2, ?3)",
            params![id, position as i64, url],
        )?;
    }
    Ok(())
}

pub fn get(conn: &Connection, id: &str) -> AppResult<Option<WritingRow>> {
    let sql = format!("SELECT {COLUMNS} FROM writings WHERE id = ?1");
    let Some(mut row) = conn.query_row(&sql, params![id], map_row).optional()? else {
        return Ok(None);
    };
    row.links = links_for(conn, id)?;
    Ok(Some(row))
}

pub fn list(conn: &Connection) -> AppResult<Vec<WritingRow>> {
    let sql = format!("SELECT {COLUMNS} FROM writings ORDER BY created_at DESC");
    let mut stmt = conn.prepare(&sql)?;
    let mut rows = stmt.query_map([], map_row)?.collect::<Result<Vec<_>, _>>()?;
    let mut links: HashMap<String, Vec<String>> = HashMap::new();
    let mut link_stmt = conn.prepare("SELECT writing_id, url FROM writing_links ORDER BY writing_id, position")?;
    for pair in link_stmt.query_map([], |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)))? {
        let (id, url) = pair?;
        links.entry(id).or_default().push(url);
    }
    for row in &mut rows {
        row.links = links.remove(&row.id).unwrap_or_default();
    }
    Ok(rows)
}

pub fn insert(conn: &Connection, id: &str, data: &Clean, now_ms: i64) -> AppResult<WritingRow> {
    let tx = conn.unchecked_transaction()?;
    tx.execute(
        "INSERT INTO writings (id, category, title, platform, written_on, body, word_count, created_at, updated_at,
           source_name, source_kind, source_format)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8, ?9, ?10, ?11)",
        params![
            id,
            data.category,
            data.title,
            data.platform,
            data.written_on,
            data.body,
            data.word_count,
            now_ms,
            data.source_name,
            data.source_kind,
            data.source_format
        ],
    )?;
    replace_links(&tx, id, &data.links)?;
    tx.commit()?;
    get(conn, id)?.ok_or_else(|| AppError::Internal(crate::t!("core.writing.saved_unreadable")))
}

pub fn update(conn: &Connection, id: &str, data: &Clean, now_ms: i64) -> AppResult<WritingRow> {
    let tx = conn.unchecked_transaction()?;
    let changed = tx.execute(
        "UPDATE writings SET category = ?2, title = ?3, platform = ?4, written_on = ?5, body = ?6,
           word_count = ?7, updated_at = ?8, source_name = ?9, source_kind = ?10, source_format = ?11
         WHERE id = ?1",
        params![
            id,
            data.category,
            data.title,
            data.platform,
            data.written_on,
            data.body,
            data.word_count,
            now_ms,
            data.source_name,
            data.source_kind,
            data.source_format
        ],
    )?;
    if changed == 0 {
        return Err(AppError::Validation(crate::t!("core.writing.not_found")));
    }
    replace_links(&tx, id, &data.links)?;
    tx.commit()?;
    get(conn, id)?.ok_or_else(|| AppError::Internal(crate::t!("core.writing.updated_unreadable")))
}

pub fn delete(conn: &Connection, id: &str) -> AppResult<()> {
    conn.execute("DELETE FROM writings WHERE id = ?1", params![id])?;
    Ok(())
}

pub const STYLE_CHANNELS: &[&str] = &["chat", "long"];
pub const STYLE_TARGETS: &[&str] = &["self", "public", "recipient"];

pub fn recipients(conn: &Connection, id: &str) -> AppResult<Vec<crate::people::PersonRow>> {
    let mut out = Vec::new();
    for person in crate::style::units::recipients_of(conn, id)? {
        if let Some(row) = crate::people::get(conn, &person)? {
            out.push(row);
        }
    }
    Ok(out)
}

pub fn set_recipients(conn: &Connection, id: &str, people: &[String]) -> AppResult<Vec<crate::people::PersonRow>> {
    if get(conn, id)?.is_none() {
        return Err(AppError::Validation(crate::t!("core.writing.not_found")));
    }
    crate::db::atomically(conn, || {
        conn.execute("DELETE FROM writing_recipients WHERE writing_id = ?1", params![id])?;
        let mut position = 0i64;
        for person in people {
            let person = person.trim();
            if crate::people::exists(conn, person)? {
                position += conn.execute("INSERT OR IGNORE INTO writing_recipients (writing_id, person_id, position) VALUES (?1, ?2, ?3)", params![id, person, position])? as i64;
            }
        }
        Ok(())
    })?;
    recipients(conn, id)
}

pub fn set_style(conn: &Connection, id: &str, channel: Option<&str>, target: Option<&str>, by: &str) -> AppResult<Option<WritingRow>> {
    if channel.is_some_and(|c| !STYLE_CHANNELS.contains(&c)) || target.is_some_and(|t| !STYLE_TARGETS.contains(&t)) {
        return Err(AppError::Validation(crate::t!("core.writing.invalid_style")));
    }
    let channel = match target {
        Some("self") | Some("public") => Some("long"),
        _ => channel,
    };
    let by = (channel.is_some() || target.is_some()).then_some(by);
    let changed = conn.execute("UPDATE writings SET style_channel = ?2, style_target = ?3, style_by = ?4 WHERE id = ?1", params![id, channel, target, by])?;
    if changed == 0 {
        return Err(AppError::Validation(crate::t!("core.writing.not_found")));
    }
    get(conn, id)
}
