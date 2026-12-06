pub mod artifact_tools;
pub mod artifacts;
pub mod conversation;
pub mod proactive;
pub mod subagents;
pub mod tasks;
pub mod triggers;
pub mod images;
pub mod index;
pub mod summary;
pub mod tools;

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use rusqlite::{params, params_from_iter, types::Value as Sql, Connection, OptionalExtension};
use serde::Serialize;

use crate::error::{AppError, AppResult};
use crate::user_data::UserData;

pub const CHANGED_EVENT: &str = "agent://changed";
pub const MAX_SPEAKER: usize = 80;
pub const MAX_NOTE: usize = 4000;
pub const MAX_SUMMARY: usize = 20_000;
pub const DIGEST_LIMIT: usize = 5;
const DIGEST_CHARS: usize = 1500;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Summary,
    Note,
    Document,
    Image,
    Artifact,
}

impl Kind {
    pub const ALL: [Kind; 4] = [Kind::Summary, Kind::Note, Kind::Document, Kind::Image];

    pub fn as_str(self) -> &'static str {
        match self {
            Kind::Summary => "summary",
            Kind::Note => "note",
            Kind::Document => "document",
            Kind::Image => "image",
            Kind::Artifact => "artifact",
        }
    }

    pub fn parse(value: &str) -> Option<Kind> {
        Kind::ALL.into_iter().chain([Kind::Artifact]).find(|k| k.as_str() == value.trim().to_ascii_lowercase())
    }

    pub fn has_file(self) -> bool {
        matches!(self, Kind::Document | Kind::Image)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Source {
    Chat,
    Api,
    Mcp,
}

impl Source {
    pub fn as_str(self) -> &'static str {
        match self {
            Source::Chat => "chat",
            Source::Api => "api",
            Source::Mcp => "mcp",
        }
    }
}

#[derive(Default)]
pub struct SpeakerCell {
    value: Mutex<(Option<String>, bool)>,
}

impl SpeakerCell {
    pub fn new(speaker: Option<String>, locked: bool) -> Arc<Self> {
        let speaker = speaker.as_deref().and_then(clean_speaker);
        let locked = locked && speaker.is_some();
        Arc::new(Self { value: Mutex::new((speaker, locked)) })
    }

    pub fn get(&self) -> Option<String> {
        crate::state::lock(&self.value).0.clone()
    }

    fn set(&self, speaker: Option<String>) -> Result<bool, String> {
        let mut slot = crate::state::lock(&self.value);
        if slot.1 {
            return Err(locked_message());
        }
        let changed = slot.0 != speaker;
        slot.0 = speaker;
        Ok(changed)
    }
}

#[derive(Clone)]
pub enum Caller {
    Chat(String),
    Agent(String, String),
    Api(Arc<SpeakerCell>),
    Mcp(Arc<SpeakerCell>),
}

impl Caller {
    pub fn source(&self) -> Source {
        match self {
            Caller::Chat(_) | Caller::Agent(..) => Source::Chat,
            Caller::Api(_) => Source::Api,
            Caller::Mcp(_) => Source::Mcp,
        }
    }

    pub fn session(&self) -> Option<&str> {
        match self {
            Caller::Chat(session) | Caller::Agent(session, _) => Some(session),
            _ => None,
        }
    }

    pub fn lane(&self) -> Option<&str> {
        match self {
            Caller::Agent(_, lane) => Some(lane),
            _ => None,
        }
    }

    pub fn viewer(&self, conn: &Connection) -> AppResult<Viewer> {
        Ok(match self {
            Caller::Chat(session) => Viewer { session: Some(session.clone()), speaker: session_speaker(conn, session)?.map(|s| s.0), present: true, replies: true },
            Caller::Agent(session, _) => Viewer { session: Some(session.clone()), speaker: session_speaker(conn, session)?.map(|s| s.0), present: false, replies: true },
            Caller::Api(cell) => Viewer { session: None, speaker: cell.get(), present: false, replies: true },
            Caller::Mcp(cell) => Viewer { session: None, speaker: cell.get(), present: false, replies: false },
        })
    }
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Viewer {
    pub session: Option<String>,
    pub speaker: Option<String>,
    pub present: bool,
    pub replies: bool,
}

impl Viewer {
    pub fn anonymous() -> Self {
        Self::default()
    }

    pub fn key(&self) -> Option<String> {
        self.speaker.as_deref().map(speaker_key)
    }

    pub fn sees(&self, record: &Record) -> bool {
        match record.speaker.as_deref() {
            None => true,
            Some(owner) => self.key().as_deref() == Some(speaker_key(owner).as_str()),
        }
    }
}

pub fn fold(c: char) -> char {
    match c {
        'İ' | 'I' | 'ı' | 'î' | 'Î' => 'i',
        'Ç' | 'ç' => 'c',
        'Ğ' | 'ğ' => 'g',
        'Ö' | 'ö' => 'o',
        'Ş' | 'ş' => 's',
        'Ü' | 'ü' | 'û' | 'Û' => 'u',
        'â' | 'Â' => 'a',
        c => c.to_lowercase().next().unwrap_or(c),
    }
}

pub fn clean_speaker(raw: &str) -> Option<String> {
    let flat: String = raw.split_whitespace().collect::<Vec<_>>().join(" ").chars().filter(|c| !c.is_control()).take(MAX_SPEAKER).collect();
    let flat = flat.trim().to_string();
    (!flat.is_empty()).then_some(flat)
}

pub fn speaker_key(name: &str) -> String {
    name.split_whitespace().collect::<Vec<_>>().join(" ").chars().map(fold).take(MAX_SPEAKER).collect()
}

fn locked_message() -> String {
    "The person told you who they are themselves; keep that name. Only they can change it.".into()
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Record {
    pub id: String,
    pub kind: Kind,
    pub session_id: Option<String>,
    pub speaker: Option<String>,
    pub source: String,
    pub title: Option<String>,
    pub content: String,
    #[serde(skip)]
    pub file_name: Option<String>,
    pub mime: Option<String>,
    pub byte_size: i64,
    pub chars: i64,
    pub message_count: i64,
    #[serde(skip)]
    pub covered_seq: i64,
    pub started_at: Option<i64>,
    pub last_message_at: Option<i64>,
    pub created_at: i64,
    pub updated_at: i64,
}

impl Record {
    pub fn key(&self) -> String {
        format!("{}:{}", self.kind.as_str(), self.id)
    }

    pub fn when(&self) -> i64 {
        self.last_message_at.unwrap_or(self.created_at)
    }
}

const COLUMNS: &str = "id, kind, session_id, speaker, source, title, content, file_name, mime, byte_size, chars, message_count, covered_seq, started_at, last_message_at, created_at, updated_at";
const WHEN: &str = "COALESCE(last_message_at, created_at)";

fn map(r: &rusqlite::Row<'_>) -> rusqlite::Result<Record> {
    let kind: String = r.get(1)?;
    Ok(Record {
        id: r.get(0)?,
        kind: Kind::parse(&kind).unwrap_or(Kind::Note),
        session_id: r.get(2)?,
        speaker: r.get(3)?,
        source: r.get(4)?,
        title: r.get(5)?,
        content: r.get(6)?,
        file_name: r.get(7)?,
        mime: r.get(8)?,
        byte_size: r.get(9)?,
        chars: r.get(10)?,
        message_count: r.get(11)?,
        covered_seq: r.get(12)?,
        started_at: r.get(13)?,
        last_message_at: r.get(14)?,
        created_at: r.get(15)?,
        updated_at: r.get(16)?,
    })
}

pub fn dir(data: &UserData) -> PathBuf {
    crate::chat::chat_dir(data).join("memory")
}

pub fn file_path(data: &UserData, record: &Record) -> Option<PathBuf> {
    record.file_name.as_deref().map(|f| dir(data).join(f))
}

fn visible_clause(viewer: &Viewer, args: &mut Vec<Sql>) -> String {
    match viewer.key() {
        Some(key) => {
            args.push(Sql::Text(key));
            format!("(speaker_key IS NULL OR speaker_key = ?{})", args.len())
        }
        None => "speaker_key IS NULL".into(),
    }
}

pub fn get_any(conn: &Connection, id: &str) -> AppResult<Option<Record>> {
    Ok(conn.query_row(&format!("SELECT {COLUMNS} FROM agent_memory WHERE id = ?1"), params![id], map).optional()?)
}

pub fn get(conn: &Connection, viewer: &Viewer, id: &str) -> AppResult<Option<Record>> {
    Ok(get_any(conn, &id.trim().to_ascii_lowercase())?.filter(|r| viewer.sees(r)))
}

#[derive(Debug, Clone, Default)]
pub struct Filter {
    pub kinds: Vec<Kind>,
    pub from: Option<i64>,
    pub to: Option<i64>,
    pub session: Option<String>,
    pub limit: usize,
    pub offset: usize,
}

pub fn list(conn: &Connection, viewer: &Viewer, filter: &Filter) -> AppResult<(Vec<Record>, usize)> {
    let mut args: Vec<Sql> = Vec::new();
    let mut conditions = vec![visible_clause(viewer, &mut args)];
    if !filter.kinds.is_empty() {
        let marks: Vec<String> = filter
            .kinds
            .iter()
            .map(|k| {
                args.push(Sql::Text(k.as_str().into()));
                format!("?{}", args.len())
            })
            .collect();
        conditions.push(format!("kind IN ({})", marks.join(", ")));
    }
    if let Some(from) = filter.from {
        args.push(Sql::Integer(from));
        conditions.push(format!("{WHEN} >= ?{}", args.len()));
    }
    if let Some(to) = filter.to {
        args.push(Sql::Integer(to));
        conditions.push(format!("{WHEN} <= ?{}", args.len()));
    }
    if let Some(session) = &filter.session {
        args.push(Sql::Text(session.clone()));
        conditions.push(format!("session_id = ?{}", args.len()));
    }
    let clause = conditions.join(" AND ");
    let total: i64 = conn.query_row(&format!("SELECT COUNT(*) FROM agent_memory WHERE {clause}"), params_from_iter(args.iter()), |r| r.get(0))?;
    let limit = filter.limit.clamp(1, 200) as i64;
    let mut page = args.clone();
    page.push(Sql::Integer(limit));
    page.push(Sql::Integer(filter.offset as i64));
    let sql = format!("SELECT {COLUMNS} FROM agent_memory WHERE {clause} ORDER BY {WHEN} DESC, id LIMIT ?{} OFFSET ?{}", page.len() - 1, page.len());
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params_from_iter(page.iter()), map)?.collect::<Result<Vec<_>, _>>()?;
    Ok((rows, total as usize))
}

pub fn all(conn: &Connection, kinds: &[Kind]) -> AppResult<Vec<Record>> {
    let marks: Vec<String> = (1..=kinds.len()).map(|i| format!("?{i}")).collect();
    let sql = format!("SELECT {COLUMNS} FROM agent_memory WHERE kind IN ({}) ORDER BY created_at", marks.join(", "));
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params_from_iter(kinds.iter().map(|k| k.as_str())), map)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub struct Author {
    pub source: Source,
    pub session: Option<String>,
    pub speaker: Option<String>,
}

impl Author {
    pub fn of(caller: &Caller, viewer: &Viewer) -> Self {
        Self { source: caller.source(), session: caller.session().map(str::to_string), speaker: viewer.speaker.clone() }
    }
}

fn note_text(raw: &str) -> AppResult<String> {
    let text = raw.trim();
    if text.is_empty() {
        return Err(AppError::Validation("content is required: write what you want to remember.".into()));
    }
    if text.chars().count() > MAX_NOTE {
        return Err(AppError::Validation(format!("A memory can hold at most {MAX_NOTE} characters; keep only what matters.")));
    }
    Ok(text.to_string())
}

pub fn store_note(conn: &Connection, author: &Author, content: &str, now: i64) -> AppResult<Record> {
    let text = note_text(content)?;
    let id = crate::chat::store::new_id();
    let speaker = author.speaker.as_deref().and_then(clean_speaker);
    let key = speaker.as_deref().map(speaker_key);
    let session = match &author.session {
        Some(s) if crate::chat::store::get_session(conn, s)?.is_some() => Some(s.clone()),
        _ => None,
    };
    conn.execute(
        "INSERT INTO agent_memory (id, kind, session_id, speaker, speaker_key, source, content, chars, created_at, updated_at)
         VALUES (?1, 'note', ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)",
        params![id, session, speaker, key, author.source.as_str(), text, text.chars().count() as i64, now],
    )?;
    get_any(conn, &id)?.ok_or_else(|| AppError::Internal(crate::t!("core.agent.not_saved")))
}

fn editable_note(conn: &Connection, viewer: &Viewer, id: &str) -> AppResult<Record> {
    let record = get(conn, viewer, id)?.ok_or_else(|| AppError::Validation(format!("No memory with id {} exists for you.", id.trim())))?;
    if record.kind != Kind::Note {
        return Err(AppError::Validation(format!("{} is a {}, which is read-only. Only memories you saved yourself (kind note) can be changed or forgotten.", record.id, record.kind.as_str())));
    }
    Ok(record)
}

pub fn update_note(conn: &Connection, viewer: &Viewer, id: &str, content: &str, now: i64) -> AppResult<Record> {
    let record = editable_note(conn, viewer, id)?;
    let text = note_text(content)?;
    conn.execute("UPDATE agent_memory SET content = ?2, chars = ?3, updated_at = ?4 WHERE id = ?1", params![record.id, text, text.chars().count() as i64, now])?;
    get_any(conn, &record.id)?.ok_or_else(|| AppError::Internal(crate::t!("core.agent.not_saved")))
}

pub fn delete_note(conn: &Connection, viewer: &Viewer, id: &str) -> AppResult<Record> {
    let record = editable_note(conn, viewer, id)?;
    conn.execute("DELETE FROM agent_memory WHERE id = ?1", params![record.id])?;
    Ok(record)
}

pub struct SummaryInput<'a> {
    pub session: &'a str,
    pub content: &'a str,
    pub message_count: i64,
    pub covered_seq: i64,
    pub started_at: i64,
    pub last_message_at: i64,
}

pub fn summary_of(conn: &Connection, session: &str) -> AppResult<Option<Record>> {
    Ok(conn.query_row(&format!("SELECT {COLUMNS} FROM agent_memory WHERE kind = 'summary' AND session_id = ?1"), params![session], map).optional()?)
}

pub fn save_summary(conn: &Connection, input: &SummaryInput<'_>, now: i64) -> AppResult<Record> {
    let text: String = input.content.trim().chars().take(MAX_SUMMARY).collect();
    if text.is_empty() {
        return Err(AppError::Validation(crate::t!("core.agent.summary_empty")));
    }
    let speaker = session_speaker(conn, input.session)?.map(|s| s.0);
    let key = speaker.as_deref().map(speaker_key);
    let id = summary_of(conn, input.session)?.map(|r| r.id).unwrap_or_else(crate::chat::store::new_id);
    conn.execute(
        "INSERT INTO agent_memory (id, kind, session_id, speaker, speaker_key, source, content, chars, message_count, covered_seq, started_at, last_message_at, created_at, updated_at)
         VALUES (?1, 'summary', ?2, ?3, ?4, 'auto', ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?11)
         ON CONFLICT(id) DO UPDATE SET speaker = excluded.speaker, speaker_key = excluded.speaker_key, content = excluded.content, chars = excluded.chars,
           message_count = excluded.message_count, covered_seq = excluded.covered_seq, started_at = excluded.started_at,
           last_message_at = excluded.last_message_at, updated_at = excluded.updated_at",
        params![id, input.session, speaker, key, text, text.chars().count() as i64, input.message_count, input.covered_seq, input.started_at, input.last_message_at, now],
    )?;
    get_any(conn, &id)?.ok_or_else(|| AppError::Internal(crate::t!("core.agent.not_saved")))
}

pub fn invalidate_summary(conn: &Connection, session: &str) -> AppResult<()> {
    conn.execute("UPDATE agent_memory SET covered_seq = -1 WHERE kind = 'summary' AND session_id = ?1", params![session])?;
    Ok(())
}

pub fn session_speaker(conn: &Connection, session: &str) -> AppResult<Option<(String, String)>> {
    let row: Option<(Option<String>, Option<String>)> = conn.query_row("SELECT speaker, speaker_source FROM chat_sessions WHERE id = ?1", params![session], |r| Ok((r.get(0)?, r.get(1)?))).optional()?;
    Ok(row.and_then(|(speaker, source)| speaker.map(|s| (s, source.unwrap_or_else(|| "agent".into())))))
}

#[derive(Debug, PartialEq, Eq)]
pub enum SpeakerChange {
    Unchanged,
    Changed,
}

pub fn set_session_speaker(conn: &Connection, session: &str, raw: Option<&str>, by_user: bool, now: i64) -> AppResult<SpeakerChange> {
    let current: Option<(Option<String>, Option<String>)> = conn
        .query_row("SELECT speaker, speaker_source FROM chat_sessions WHERE id = ?1", params![session], |r| Ok((r.get(0)?, r.get(1)?)))
        .optional()?;
    let Some((speaker, source)) = current else {
        return Err(AppError::Validation(crate::t!("core.chat.not_found")));
    };
    if !by_user && source.as_deref() == Some("user") {
        return Err(AppError::Validation(locked_message()));
    }
    let wanted = raw.and_then(clean_speaker);
    let wanted_source = wanted.as_ref().map(|_| if by_user { "user" } else { "agent" });
    if speaker == wanted && source.as_deref() == wanted_source {
        return Ok(SpeakerChange::Unchanged);
    }
    conn.execute("UPDATE chat_sessions SET speaker = ?2, speaker_source = ?3 WHERE id = ?1", params![session, wanted, wanted_source])?;
    if speaker != wanted {
        let key = wanted.as_deref().map(speaker_key);
        conn.execute("UPDATE agent_memory SET speaker = ?2, speaker_key = ?3, updated_at = ?4 WHERE session_id = ?1", params![session, wanted, key, now])?;
        artifacts::retag(conn, session, wanted.as_deref())?;
        tasks::retag(conn, session, wanted.as_deref())?;
    }
    Ok(SpeakerChange::Changed)
}

pub fn set_caller_speaker(conn: &Connection, caller: &Caller, raw: Option<&str>, now: i64) -> AppResult<SpeakerChange> {
    match caller {
        Caller::Chat(session) | Caller::Agent(session, _) => set_session_speaker(conn, session, raw, false, now),
        Caller::Api(cell) | Caller::Mcp(cell) => match cell.set(raw.and_then(clean_speaker)) {
            Ok(true) => Ok(SpeakerChange::Changed),
            Ok(false) => Ok(SpeakerChange::Unchanged),
            Err(message) => Err(AppError::Validation(message)),
        },
    }
}

pub struct Staged<'a> {
    pub id: &'a str,
    pub kind: Kind,
    pub name: &'a str,
    pub mime: &'a str,
    pub bytes: i64,
    pub chars: i64,
    pub path: &'a Path,
}

pub fn promote(data: &UserData, conn: &Connection, session: &str, staged: &Staged<'_>, now: i64) -> AppResult<Record> {
    if let Some(existing) = get_any(conn, staged.id)? {
        return Ok(existing);
    }
    let target_dir = dir(data);
    std::fs::create_dir_all(&target_dir)?;
    let ext = if staged.kind == Kind::Image { "jpg" } else { "txt" };
    let file_name = format!("{}.{ext}", staged.id);
    let target = target_dir.join(&file_name);
    if std::fs::rename(staged.path, &target).is_err() {
        std::fs::copy(staged.path, &target)?;
        let _ = std::fs::remove_file(staged.path);
    }
    let speaker = session_speaker(conn, session)?.map(|s| s.0);
    let key = speaker.as_deref().map(speaker_key);
    let title: String = staged.name.chars().take(200).collect();
    let inserted = conn.execute(
        "INSERT INTO agent_memory (id, kind, session_id, speaker, speaker_key, source, title, content, file_name, mime, byte_size, chars, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, 'chat', ?6, '', ?7, ?8, ?9, ?10, ?11, ?11)",
        params![staged.id, staged.kind.as_str(), session, speaker, key, title, file_name, staged.mime, staged.bytes, staged.chars, now],
    );
    if let Err(e) = inserted {
        let _ = std::fs::rename(&target, staged.path);
        return Err(e.into());
    }
    get_any(conn, staged.id)?.ok_or_else(|| AppError::Internal(crate::t!("core.agent.not_saved")))
}

pub fn delete_for_session(data: &UserData, conn: &Connection, session: &str) -> AppResult<usize> {
    let files: Vec<String> = {
        let mut stmt = conn.prepare("SELECT file_name FROM agent_memory WHERE session_id = ?1 AND kind IN ('document', 'image') AND file_name IS NOT NULL")?;
        let rows = stmt.query_map(params![session], |r| r.get::<_, String>(0))?;
        rows.collect::<Result<_, _>>()?
    };
    let removed = conn.execute("DELETE FROM agent_memory WHERE session_id = ?1 AND kind IN ('summary', 'document', 'image')", params![session])?;
    let root = dir(data);
    for file in files {
        let _ = std::fs::remove_file(root.join(file));
    }
    Ok(removed)
}

pub fn sweep_orphan_files(data: &UserData, conn: &Connection) -> AppResult<()> {
    let root = dir(data);
    let Ok(entries) = std::fs::read_dir(&root) else { return Ok(()) };
    let known: std::collections::HashSet<String> = {
        let mut stmt = conn.prepare("SELECT file_name FROM agent_memory WHERE file_name IS NOT NULL")?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
        rows.collect::<Result<_, _>>()?
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if entry.path().is_file() && !known.contains(&name) {
            let _ = std::fs::remove_file(entry.path());
        }
    }
    Ok(())
}

pub fn image_files(data: &UserData, conn: &Connection) -> AppResult<Vec<(String, PathBuf)>> {
    let mut stmt = conn.prepare("SELECT id, file_name FROM agent_memory WHERE kind = 'image' AND file_name IS NOT NULL ORDER BY created_at")?;
    let root = dir(data);
    let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
    Ok(rows.filter_map(Result::ok).map(|(id, file)| (id, root.join(file))).collect())
}

pub fn document_text(data: &UserData, record: &Record) -> AppResult<String> {
    let path = file_path(data, record).ok_or_else(|| AppError::Validation("This record has no readable file.".into()))?;
    std::fs::read_to_string(&path).map_err(|_| AppError::Validation("The document file could not be read.".into()))
}

pub fn recent_summaries(conn: &Connection, viewer: &Viewer, limit: usize) -> AppResult<Vec<Record>> {
    let mut args: Vec<Sql> = Vec::new();
    let mut clause = format!("kind = 'summary' AND {}", visible_clause(viewer, &mut args));
    if let Some(session) = &viewer.session {
        args.push(Sql::Text(session.clone()));
        clause.push_str(&format!(" AND (session_id IS NULL OR session_id <> ?{})", args.len()));
    }
    args.push(Sql::Integer(limit as i64));
    let sql = format!("SELECT {COLUMNS} FROM agent_memory WHERE {clause} ORDER BY {WHEN} DESC LIMIT ?{}", args.len());
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params_from_iter(args.iter()), map)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn digest(conn: &Connection, viewer: &Viewer) -> AppResult<String> {
    let summaries = recent_summaries(conn, viewer, DIGEST_LIMIT)?;
    if summaries.is_empty() {
        return Ok(String::new());
    }
    let entries: Vec<String> = summaries
        .iter()
        .map(|s| {
            let when = crate::chat::day_label(s.when());
            let with = s.speaker.clone().unwrap_or_else(|| crate::t!("ai.agent.digest.unknown_person"));
            let mut text: String = s.content.chars().take(DIGEST_CHARS).collect();
            if s.content.chars().count() > DIGEST_CHARS {
                text.push('…');
            }
            crate::t!("ai.agent.digest.entry", when = when, with = with, id = s.id, text = text)
        })
        .collect();
    Ok(entries.join("\n"))
}

pub fn browse(conn: &Connection, kind: Option<Kind>, query: &str, limit: usize, offset: usize) -> AppResult<(Vec<Record>, usize)> {
    let kinds: Vec<Kind> = kind.map(|k| vec![k]).unwrap_or_else(|| Kind::ALL.to_vec());
    let mut rows = all(conn, &kinds)?;
    rows.sort_by(|a, b| b.when().cmp(&a.when()).then_with(|| a.id.cmp(&b.id)));
    let needle: String = query.trim().chars().map(fold).collect();
    if !needle.is_empty() {
        rows.retain(|r| {
            let hay: String = [r.title.as_deref().unwrap_or(""), r.content.as_str(), r.speaker.as_deref().unwrap_or("")].join(" ").chars().map(fold).collect();
            hay.contains(&needle)
        });
    }
    let total = rows.len();
    Ok((rows.into_iter().skip(offset).take(limit.clamp(1, 200)).collect(), total))
}

pub fn edit_any(conn: &Connection, id: &str, content: &str, now: i64) -> AppResult<Record> {
    let record = get_any(conn, id)?.ok_or_else(|| AppError::Validation(crate::t!("core.agent.not_found")))?;
    let text = content.trim();
    let limit = match record.kind {
        Kind::Note => MAX_NOTE,
        Kind::Summary => MAX_SUMMARY,
        _ => return Err(AppError::Validation(crate::t!("core.agent.read_only"))),
    };
    if text.is_empty() || text.chars().count() > limit {
        return Err(AppError::Validation(crate::t!("core.agent.edit_length", max = limit)));
    }
    conn.execute("UPDATE agent_memory SET content = ?2, chars = ?3, updated_at = ?4 WHERE id = ?1", params![record.id, text, text.chars().count() as i64, now])?;
    get_any(conn, &record.id)?.ok_or_else(|| AppError::Internal(crate::t!("core.agent.not_saved")))
}

pub fn remove_any(data: &UserData, conn: &Connection, id: &str) -> AppResult<()> {
    let record = get_any(conn, id)?.ok_or_else(|| AppError::Validation(crate::t!("core.agent.not_found")))?;
    conn.execute("DELETE FROM agent_memory WHERE id = ?1", params![record.id])?;
    if let Some(path) = file_path(data, &record) {
        let _ = std::fs::remove_file(path);
    }
    Ok(())
}

pub fn reset(data: &UserData, conn: &Connection) -> AppResult<usize> {
    let removed = conn.execute("DELETE FROM agent_memory", [])?;
    let root = dir(data);
    if let Ok(entries) = std::fs::read_dir(&root) {
        for entry in entries.flatten() {
            if entry.path().is_file() {
                let _ = std::fs::remove_file(entry.path());
            }
        }
    }
    Ok(removed)
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stats {
    pub summaries: i64,
    pub notes: i64,
    pub documents: i64,
    pub images: i64,
    pub artifacts: i64,
    pub people: i64,
    pub latest: Option<Record>,
}

pub fn stats(conn: &Connection) -> AppResult<Stats> {
    let count = |kind: &str| -> AppResult<i64> { Ok(conn.query_row("SELECT COUNT(*) FROM agent_memory WHERE kind = ?1", params![kind], |r| r.get(0))?) };
    let people: i64 = conn.query_row("SELECT COUNT(DISTINCT speaker_key) FROM agent_memory WHERE speaker_key IS NOT NULL", [], |r| r.get(0))?;
    let latest = conn
        .query_row(&format!("SELECT {COLUMNS} FROM agent_memory WHERE kind IN ('summary', 'note') ORDER BY updated_at DESC LIMIT 1"), [], map)
        .optional()?;
    Ok(Stats { summaries: count("summary")?, notes: count("note")?, documents: count("document")?, images: count("image")?, artifacts: artifacts::count(conn)?, people, latest })
}

#[cfg(test)]
mod tests;
