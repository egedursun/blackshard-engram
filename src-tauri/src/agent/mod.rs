pub mod artifact_tools;
pub mod artifacts;
pub mod conversation;
pub mod drawings;
pub mod songs;
pub mod inner;
pub mod person;
pub mod proactive;
pub mod subagents;
pub mod tasks;
pub mod triggers;
pub mod watch;
pub mod sheet;
pub mod deck;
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
pub const MAX_SPEAKER: usize = crate::rules::LOCAL.speaker_chars as usize;
pub const MAX_NOTE: usize = crate::rules::LOCAL.note_chars as usize;
pub const DIGEST_LIMIT: usize = crate::rules::LOCAL.digest_items as usize;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Summary,
    Note,
    Document,
    Image,
    Audio,
    Video,
    Package,
    File,
    Artifact,
    Contact,
}

impl Kind {
    pub const ALL: [Kind; 8] = [Kind::Summary, Kind::Note, Kind::Document, Kind::Image, Kind::Audio, Kind::Video, Kind::Package, Kind::File];
    pub const FILES: [Kind; 6] = [Kind::Document, Kind::Image, Kind::Audio, Kind::Video, Kind::Package, Kind::File];

    pub fn as_str(self) -> &'static str {
        match self {
            Kind::Summary => "summary",
            Kind::Note => "note",
            Kind::Document => "document",
            Kind::Image => "image",
            Kind::Audio => "audio",
            Kind::Video => "video",
            Kind::Package => "package",
            Kind::File => "file",
            Kind::Artifact => "artifact",
            Kind::Contact => "contact",
        }
    }

    pub fn parse(value: &str) -> Option<Kind> {
        Kind::ALL.into_iter().chain([Kind::Artifact, Kind::Contact]).find(|k| k.as_str() == value.trim().to_ascii_lowercase())
    }

    pub fn has_file(self) -> bool {
        Kind::FILES.contains(&self)
    }

    pub fn heard(self) -> bool {
        matches!(self, Kind::Audio | Kind::Video)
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
    made: Mutex<Vec<String>>,
    written: Mutex<Vec<String>>,
    work: Mutex<Option<String>>,
    stop: Mutex<Option<tokio_util::sync::CancellationToken>>,
    lease: Mutex<Option<Arc<crate::serve::slots::Lease>>>,
    job: Mutex<Option<String>>,
    route: Mutex<Option<String>>,
    functions: Mutex<Option<Arc<crate::serve::functions::Functions>>>,
    specters: Mutex<Option<Vec<String>>>,
    asks: std::sync::atomic::AtomicBool,
    own: std::sync::atomic::AtomicBool,
    scope: Option<String>,
    key: Option<String>,
}

impl SpeakerCell {
    pub fn new(speaker: Option<String>, locked: bool) -> Arc<Self> {
        Self::make(speaker, locked, None, None)
    }

    pub fn bound(speaker: Option<String>, locked: bool, scope: String, key: &str) -> Arc<Self> {
        Self::make(speaker, locked, Some(scope), Some(key.to_string()))
    }

    fn make(speaker: Option<String>, locked: bool, scope: Option<String>, key: Option<String>) -> Arc<Self> {
        let speaker = speaker.as_deref().and_then(clean_speaker);
        let locked = locked && speaker.is_some();
        Arc::new(Self { value: Mutex::new((speaker, locked)), made: Mutex::new(Vec::new()), written: Mutex::new(Vec::new()), work: Mutex::new(None), stop: Mutex::new(None), lease: Mutex::new(None), job: Mutex::new(None), route: Mutex::new(None), functions: Mutex::new(None), specters: Mutex::new(None), asks: std::sync::atomic::AtomicBool::new(false), own: std::sync::atomic::AtomicBool::new(false), scope, key })
    }

    pub fn key(&self) -> Option<&str> {
        self.key.as_deref()
    }

    pub fn plain(&self) -> Option<String> {
        crate::state::lock(&self.value).0.clone()
    }

    pub fn set_asks(&self, asks: bool) {
        self.asks.store(asks, std::sync::atomic::Ordering::SeqCst);
    }

    pub fn set_own_conversation(&self, own: bool) {
        self.own.store(own, std::sync::atomic::Ordering::SeqCst);
    }

    pub fn own_conversation(&self) -> bool {
        self.own.load(std::sync::atomic::Ordering::SeqCst)
    }

    pub fn asks(&self) -> bool {
        self.asks.load(std::sync::atomic::Ordering::SeqCst) && self.work().is_some()
    }

    pub fn set_work(&self, session: Option<String>) {
        *crate::state::lock(&self.work) = session;
    }

    pub fn work(&self) -> Option<String> {
        crate::state::lock(&self.work).clone()
    }

    pub fn set_stop(&self, token: Option<tokio_util::sync::CancellationToken>) {
        *crate::state::lock(&self.stop) = token;
    }

    pub fn set_lease(&self, lease: Option<Arc<crate::serve::slots::Lease>>) {
        *crate::state::lock(&self.lease) = lease;
    }

    pub fn set_job(&self, scope: Option<String>) {
        *crate::state::lock(&self.job) = scope;
    }

    pub fn job(&self) -> Option<String> {
        crate::state::lock(&self.job).clone()
    }

    pub fn set_route(&self, id: Option<String>) {
        *crate::state::lock(&self.route) = id;
    }

    pub fn route(&self) -> Option<String> {
        crate::state::lock(&self.route).clone()
    }

    pub fn set_functions(&self, functions: Option<Arc<crate::serve::functions::Functions>>) {
        *crate::state::lock(&self.functions) = functions;
    }

    pub fn functions(&self) -> Option<Arc<crate::serve::functions::Functions>> {
        crate::state::lock(&self.functions).clone()
    }

    pub fn set_specters(&self, selection: Option<Vec<String>>) {
        *crate::state::lock(&self.specters) = selection.filter(|s| !s.is_empty());
    }

    pub fn specters(&self) -> Option<Vec<String>> {
        crate::state::lock(&self.specters).clone()
    }

    pub fn note_written(&self, id: &str) {
        let mut written = crate::state::lock(&self.written);
        if !written.iter().any(|w| w == id) {
            written.push(id.to_string());
        }
    }

    pub fn written(&self) -> Vec<String> {
        crate::state::lock(&self.written).clone()
    }

    pub fn note_made(&self, id: &str) {
        crate::state::lock(&self.made).push(id.to_string());
    }

    pub fn made(&self) -> Vec<String> {
        crate::state::lock(&self.made).clone()
    }

    pub fn get(&self) -> Option<String> {
        self.plain().map(|name| scoped(&name, self.scope.as_deref()))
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

    pub fn address(&self) -> Option<String> {
        match self {
            Caller::Chat(session) | Caller::Agent(session, _) => Some(session.clone()),
            Caller::Api(cell) | Caller::Mcp(cell) => cell.route(),
        }
    }

    pub fn lane(&self) -> Option<&str> {
        match self {
            Caller::Agent(_, lane) => Some(lane),
            _ => None,
        }
    }

    pub fn stop_token(&self) -> Option<tokio_util::sync::CancellationToken> {
        match self {
            Caller::Api(cell) | Caller::Mcp(cell) => crate::state::lock(&cell.stop).clone(),
            _ => None,
        }
    }

    pub fn lease(&self) -> Option<Arc<crate::serve::slots::Lease>> {
        match self {
            Caller::Api(cell) | Caller::Mcp(cell) => crate::state::lock(&cell.lease).clone(),
            _ => None,
        }
    }

    pub fn work_session(&self) -> Option<String> {
        match self {
            Caller::Chat(session) | Caller::Agent(session, _) => Some(session.clone()),
            Caller::Api(cell) | Caller::Mcp(cell) => cell.work(),
        }
    }

    pub fn viewer(&self, conn: &Connection) -> AppResult<Viewer> {
        Ok(match self {
            Caller::Chat(session) => Viewer { session: Some(session.clone()), speaker: session_speaker(conn, session)?.map(|s| s.0), present: true, replies: true, works: true, own_conversation: false, specters: crate::specters::session_selection(conn, session)? },
            Caller::Agent(session, lane) => Viewer {
                session: Some(session.clone()),
                speaker: session_speaker(conn, session)?.map(|s| s.0),
                present: false,
                replies: true,
                works: true,
                own_conversation: false,
                specters: if lane == crate::agent::conversation::REACH_LANE { None } else { crate::specters::session_selection(conn, session)? },
            },
            Caller::Api(cell) => Viewer { session: None, speaker: cell.get(), present: cell.asks(), replies: true, works: cell.work().is_some(), own_conversation: cell.own_conversation(), specters: cell.specters() },
            Caller::Mcp(cell) => Viewer { session: None, speaker: cell.get(), present: false, replies: false, works: cell.work().is_some(), own_conversation: false, specters: None },
        })
    }
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Viewer {
    pub session: Option<String>,
    pub speaker: Option<String>,
    pub present: bool,
    pub replies: bool,
    pub works: bool,
    pub own_conversation: bool,
    pub specters: Option<Vec<String>>,
}

impl Viewer {
    pub fn anonymous() -> Self {
        Self::default()
    }

    pub fn key(&self) -> Option<String> {
        self.speaker.as_deref().map(speaker_key)
    }

    pub fn sees(&self, record: &Record) -> bool {
        self.sees_speaker(record.speaker.as_deref())
    }

    pub fn as_specter(&self) -> bool {
        self.specters.is_some()
    }

    pub fn sees_speaker(&self, speaker: Option<&str>) -> bool {
        match speaker {
            None => !self.as_specter(),
            Some(owner) => {
                let key = speaker_key(owner);
                !self.as_specter() || self.key().as_deref() == Some(key.as_str())
            }
        }
    }

    pub fn owns_speaker(&self, speaker: Option<&str>) -> bool {
        match speaker {
            None => !self.as_specter(),
            Some(owner) => self.key().as_deref() == Some(speaker_key(owner).as_str()),
        }
    }

    pub fn sql_clause(&self, args: &mut Vec<Sql>) -> String {
        if self.as_specter() {
            return self.owner_sql_clause(args);
        }
        "1 = 1".into()
    }

    pub fn owner_sql_clause(&self, args: &mut Vec<Sql>) -> String {
        match (self.key(), self.as_specter()) {
            (Some(key), false) => {
                args.push(Sql::Text(key));
                format!("(speaker_key IS NULL OR speaker_key = ?{})", args.len())
            }
            (Some(key), true) => {
                args.push(Sql::Text(key));
                format!("speaker_key = ?{}", args.len())
            }
            (None, false) => "speaker_key IS NULL".into(),
            (None, true) => "0 = 1".into(),
        }
    }

    pub fn index_filter(&self) -> serde_json::Value {
        match (self.key(), self.as_specter()) {
            (_, false) => serde_json::json!({ "match_all": {} }),
            (Some(key), true) => serde_json::json!({ "term": { "speaker": key } }),
            (None, true) => serde_json::json!({ "match_none": {} }),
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

pub fn scoped(name: &str, scope: Option<&str>) -> String {
    let Some(suffix) = scope.filter(|s| !s.is_empty()) else { return name.to_string() };
    let room = MAX_SPEAKER.saturating_sub(suffix.chars().count());
    let mut out: String = name.chars().take(room).collect::<String>().trim_end().to_string();
    out.push_str(suffix);
    out
}

pub fn is_engram_id(raw: &str) -> bool {
    raw.len() == 32 && raw.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

pub fn speaker_name(conn: &Connection, raw: &str) -> String {
    if !is_engram_id(raw) {
        return raw.to_string();
    }
    let told: Option<String> = conn
        .query_row(
            "SELECT trim(json_extract(content, '$.origin.name')) FROM chat_messages WHERE json_valid(content) AND json_extract(content, '$.origin.kind') = 'collective' AND json_extract(content, '$.origin.from') = ?1 ORDER BY created_at DESC LIMIT 1",
            params![raw],
            |r| r.get::<_, Option<String>>(0),
        )
        .optional()
        .ok()
        .flatten()
        .flatten();
    let known = || crate::collective::threads::person(conn, raw).ok().flatten().map(|p| p.name.trim().to_string());
    match told.filter(|n| !n.is_empty()).or_else(known).filter(|n| !n.is_empty()) {
        Some(name) => name.chars().take(MAX_SPEAKER).collect(),
        None => raw.to_string(),
    }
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
    pub started_at: Option<i64>,
    pub last_message_at: Option<i64>,
    pub created_at: i64,
    pub updated_at: i64,
    pub heard: Option<String>,
    pub duration_ms: Option<i64>,
    #[serde(skip)]
    pub original_name: Option<String>,
}

impl Record {
    pub fn key(&self) -> String {
        format!("{}:{}", self.kind.as_str(), self.id)
    }

    pub fn when(&self) -> i64 {
        self.last_message_at.unwrap_or(self.created_at)
    }
}

const COLUMNS: &str = "id, kind, session_id, speaker, source, title, content, file_name, mime, byte_size, chars, message_count, covered_seq, started_at, last_message_at, created_at, updated_at, heard, duration_ms, original_name";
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
        started_at: r.get(13)?,
        last_message_at: r.get(14)?,
        created_at: r.get(15)?,
        updated_at: r.get(16)?,
        heard: r.get(17)?,
        duration_ms: r.get(18)?,
        original_name: r.get(19)?,
    })
}

pub fn dir(data: &UserData) -> PathBuf {
    crate::chat::chat_dir(data).join("memory")
}

pub fn stored_file(root: &Path, name: &str) -> PathBuf {
    let plain = Path::new(name).components().next_back().and_then(|c| match c {
        std::path::Component::Normal(part) => Some(part),
        _ => None,
    });
    match plain {
        Some(part) if Path::new(name).components().count() == 1 => root.join(part),
        _ => root.join(".refused"),
    }
}

pub fn file_path(data: &UserData, record: &Record) -> Option<PathBuf> {
    record.file_name.as_deref().map(|f| stored_file(&dir(data), f))
}

pub fn original_path(data: &UserData, record: &Record) -> Option<PathBuf> {
    record.original_name.as_deref().map(|f| stored_file(&dir(data), f)).or_else(|| file_path(data, record))
}

fn remove_files(data: &UserData, names: impl IntoIterator<Item = String>) {
    let root = dir(data);
    for name in names {
        let _ = std::fs::remove_file(stored_file(&root, &name));
    }
}

fn visible_clause(viewer: &Viewer, args: &mut Vec<Sql>) -> String {
    viewer.sql_clause(args)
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
    pub person: Option<String>,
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
    if let Some(person) = &filter.person {
        args.push(Sql::Text(speaker_key(person)));
        conditions.push(format!("speaker_key = ?{}", args.len()));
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

#[cfg(test)]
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

#[cfg(test)]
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

#[cfg(test)]
fn editable_note(conn: &Connection, viewer: &Viewer, id: &str) -> AppResult<Record> {
    let record = get(conn, viewer, id)?.ok_or_else(|| AppError::Validation(format!("No memory with id {} exists for you.", id.trim())))?;
    if record.kind != Kind::Note {
        return Err(AppError::Validation(format!("{} is a {}, which is read-only. Only memories you saved yourself (kind note) can be changed or forgotten.", record.id, record.kind.as_str())));
    }
    Ok(record)
}

#[cfg(test)]
pub fn update_note(conn: &Connection, viewer: &Viewer, id: &str, content: &str, now: i64) -> AppResult<Record> {
    let record = editable_note(conn, viewer, id)?;
    let text = note_text(content)?;
    conn.execute("UPDATE agent_memory SET content = ?2, chars = ?3, updated_at = ?4 WHERE id = ?1", params![record.id, text, text.chars().count() as i64, now])?;
    get_any(conn, &record.id)?.ok_or_else(|| AppError::Internal(crate::t!("core.agent.not_saved")))
}

#[cfg(test)]
pub fn delete_note(conn: &Connection, viewer: &Viewer, id: &str) -> AppResult<Record> {
    let record = editable_note(conn, viewer, id)?;
    conn.execute("DELETE FROM agent_memory WHERE id = ?1", params![record.id])?;
    Ok(record)
}

pub fn invalidate_summary(conn: &Connection, session: &str, from_seq: i64) -> AppResult<()> {
    summary::drop_from(conn, session, from_seq)?;
    crate::post::capture::rewind(conn, session, from_seq)?;
    summary::sync_memory(conn, session, false, crate::commands::now_ms())?;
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
    if speaker.as_deref().map(speaker_key) != wanted.as_deref().map(speaker_key) {
        let bound = match wanted.as_deref() {
            Some(name) => person::resolve(conn, name)?,
            None => None,
        };
        person::bind_session(conn, session, bound.as_deref())?;
    }
    if speaker != wanted {
        let key = wanted.as_deref().map(speaker_key);
        conn.execute("UPDATE agent_memory SET speaker = ?2, speaker_key = ?3, updated_at = ?4 WHERE session_id = ?1", params![session, wanted, key, now])?;
        artifacts::retag(conn, session, wanted.as_deref())?;
        drawings::retag(conn, session, wanted.as_deref())?;
        songs::retag(conn, session, wanted.as_deref())?;
        tasks::retag(conn, session, wanted.as_deref())?;
        crate::post::retag(conn, session, wanted.as_deref(), now)?;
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
    pub original: Option<&'a Path>,
}

fn move_into(source: &Path, target: &Path) -> AppResult<()> {
    if std::fs::rename(source, target).is_err() {
        std::fs::copy(source, target)?;
        let _ = std::fs::remove_file(source);
    }
    Ok(())
}

pub struct Owner {
    pub source: Source,
    pub session: Option<String>,
    pub speaker: Option<String>,
}

impl Owner {
    pub fn session(conn: &Connection, session: &str) -> AppResult<Self> {
        Ok(Self { source: Source::Chat, session: Some(session.to_string()), speaker: session_speaker(conn, session)?.map(|s| s.0) })
    }
}

pub fn stored_name(kind: Kind, id: &str, path: &Path) -> String {
    match kind {
        Kind::Image => format!("{id}.jpg"),
        Kind::Document => format!("{id}.txt"),
        _ => path.file_name().map(|n| n.to_string_lossy().into_owned()).filter(|n| n.starts_with(id)).unwrap_or_else(|| format!("{id}.file")),
    }
}

pub fn promote(data: &UserData, conn: &Connection, owner: &Owner, staged: &Staged<'_>, now: i64) -> AppResult<Record> {
    if let Some(existing) = get_any(conn, staged.id)? {
        return Ok(existing);
    }
    let target_dir = dir(data);
    std::fs::create_dir_all(&target_dir)?;
    let file_name = stored_name(staged.kind, staged.id, staged.path);
    let target = target_dir.join(&file_name);
    move_into(staged.path, &target)?;
    let original_name = match staged.original.filter(|p| p.is_file()) {
        Some(source) => {
            let name = source.file_name().map(|n| n.to_string_lossy().into_owned()).filter(|n| n.starts_with(staged.id)).unwrap_or_else(|| format!("{}.orig", staged.id));
            move_into(source, &target_dir.join(&name))?;
            Some(name)
        }
        None => None,
    };
    let speaker = owner.speaker.as_deref().and_then(clean_speaker);
    let key = speaker.as_deref().map(speaker_key);
    let session = match &owner.session {
        Some(s) if crate::chat::store::get_session(conn, s)?.is_some() => Some(s.clone()),
        _ => None,
    };
    let title: String = staged.name.chars().take(200).collect();
    let content = match staged.kind {
        Kind::Package => std::iter::once(title.clone()).chain(crate::chat::files::package_entries(&target)).collect::<Vec<_>>().join("\n"),
        Kind::File => title.clone(),
        _ => String::new(),
    };
    let heard = staged.kind.heard().then_some("pending");
    let inserted = conn.execute(
        "INSERT INTO agent_memory (id, kind, session_id, speaker, speaker_key, source, title, content, file_name, mime, byte_size, chars, created_at, updated_at, heard, original_name)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?13, ?14, ?15)",
        params![staged.id, staged.kind.as_str(), session, speaker, key, owner.source.as_str(), title, content, file_name, staged.mime, staged.bytes, staged.chars, now, heard, original_name],
    );
    if let Err(e) = inserted {
        let _ = std::fs::rename(&target, staged.path);
        if let (Some(name), Some(source)) = (&original_name, staged.original) {
            let _ = std::fs::rename(target_dir.join(name), source);
        }
        return Err(e.into());
    }
    get_any(conn, staged.id)?.ok_or_else(|| AppError::Internal(crate::t!("core.agent.not_saved")))
}

pub fn delete_for_session(conn: &Connection, session: &str) -> AppResult<usize> {
    let legacy = conn.execute("DELETE FROM agent_memory WHERE session_id = ?1 AND kind = 'summary'", params![session])?;
    Ok(legacy + crate::post::capture::forget_session(conn, session)?)
}

pub fn pending_hearing(conn: &Connection) -> AppResult<Option<Record>> {
    Ok(conn.query_row(&format!("SELECT {COLUMNS} FROM agent_memory WHERE heard = 'pending' ORDER BY created_at LIMIT 1"), [], map).optional()?)
}

pub fn hearing_changed() -> &'static tokio::sync::Notify {
    static CHANGED: std::sync::OnceLock<tokio::sync::Notify> = std::sync::OnceLock::new();
    CHANGED.get_or_init(tokio::sync::Notify::new)
}

pub fn save_hearing(conn: &Connection, id: &str, heard: Option<(&str, i64)>, now: i64) -> AppResult<()> {
    match heard {
        Some((text, duration_ms)) => conn.execute(
            "UPDATE agent_memory SET content = ?2, chars = ?3, duration_ms = ?4, heard = 'ready', updated_at = ?5 WHERE id = ?1 AND heard IS NOT NULL",
            params![id, text, text.chars().count() as i64, duration_ms, now],
        )?,
        None => conn.execute("UPDATE agent_memory SET heard = 'failed', content = '', updated_at = ?2 WHERE id = ?1 AND heard IS NOT NULL", params![id, now])?,
    };
    hearing_changed().notify_waiters();
    Ok(())
}

pub const UNHEARD_MODELS: &str = "models";

pub fn hearing_waits_for_models(conn: &Connection, id: &str, now: i64) -> AppResult<()> {
    conn.execute("UPDATE agent_memory SET heard = 'failed', content = ?2, updated_at = ?3 WHERE id = ?1 AND heard IS NOT NULL", params![id, UNHEARD_MODELS, now])?;
    hearing_changed().notify_waiters();
    Ok(())
}

pub fn retry_failed_hearing(conn: &Connection) -> AppResult<usize> {
    Ok(conn.execute("UPDATE agent_memory SET heard = 'pending', content = '' WHERE heard = 'failed' AND content = ?1", params![UNHEARD_MODELS])?)
}

pub fn claim(conn: &Connection, ids: &[String], speaker: &str) -> AppResult<usize> {
    let Some(name) = clean_speaker(speaker) else { return Ok(0) };
    let key = speaker_key(&name);
    let mut changed = 0;
    for id in ids {
        changed += conn.execute("UPDATE agent_memory SET speaker = ?2, speaker_key = ?3 WHERE id = ?1 AND speaker IS NULL", params![id, name, key])?;
    }
    Ok(changed)
}

pub fn by_file(conn: &Connection, file_name: &str) -> AppResult<Option<Record>> {
    Ok(conn.query_row(&format!("SELECT {COLUMNS} FROM agent_memory WHERE file_name = ?1"), params![file_name], map).optional()?)
}

pub fn sweep_orphan_files(data: &UserData, conn: &Connection) -> AppResult<()> {
    let root = dir(data);
    let Ok(entries) = std::fs::read_dir(&root) else { return Ok(()) };
    let known: std::collections::HashSet<String> = {
        let mut stmt = conn.prepare("SELECT file_name FROM agent_memory WHERE file_name IS NOT NULL UNION SELECT original_name FROM agent_memory WHERE original_name IS NOT NULL")?;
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

pub fn digest(conn: &Connection, viewer: &Viewer) -> AppResult<String> {
    let lived = crate::post::recent_experiences(conn, viewer, DIGEST_LIMIT)?;
    if lived.is_empty() {
        return Ok(String::new());
    }
    let entries: Vec<String> = lived
        .iter()
        .map(|e| {
            let when = crate::chat::day_label(e.updated_at);
            let with = e.speaker.clone().unwrap_or_else(|| crate::t!("ai.agent.digest.unknown_person"));
            let text = e.summary.as_deref().unwrap_or("").trim();
            crate::t!("ai.agent.digest.entry", when = when, with = with, id = e.key, text = text)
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
    match record.kind {
        Kind::Note if text.is_empty() || text.chars().count() > MAX_NOTE => return Err(AppError::Validation(crate::t!("core.agent.edit_length", max = MAX_NOTE))),
        Kind::Summary if text.is_empty() => return Err(AppError::Validation(crate::t!("core.agent.summary_empty"))),
        Kind::Note | Kind::Summary => {}
        _ => return Err(AppError::Validation(crate::t!("core.agent.read_only"))),
    }
    if let (Kind::Summary, Some(session)) = (&record.kind, &record.session_id) {
        summary::override_memory(conn, session, text, now)?;
    }
    conn.execute("UPDATE agent_memory SET content = ?2, chars = ?3, updated_at = ?4 WHERE id = ?1", params![record.id, text, text.chars().count() as i64, now])?;
    get_any(conn, &record.id)?.ok_or_else(|| AppError::Internal(crate::t!("core.agent.not_saved")))
}

pub fn remove_any(data: &UserData, conn: &Connection, id: &str) -> AppResult<()> {
    let record = get_any(conn, id)?.ok_or_else(|| AppError::Validation(crate::t!("core.agent.not_found")))?;
    conn.execute("DELETE FROM agent_memory WHERE id = ?1", params![record.id])?;
    remove_files(data, [record.file_name, record.original_name].into_iter().flatten());
    Ok(())
}

pub fn remove_kinds(data: &UserData, conn: &Connection, kinds: &[Kind]) -> AppResult<usize> {
    let marks: Vec<String> = (1..=kinds.len()).map(|i| format!("?{i}")).collect();
    let names: Vec<String> = {
        let mut stmt = conn.prepare(&format!("SELECT file_name, original_name FROM agent_memory WHERE kind IN ({})", marks.join(", ")))?;
        let rows = stmt.query_map(params_from_iter(kinds.iter().map(|k| k.as_str())), |r| Ok([r.get::<_, Option<String>>(0)?, r.get::<_, Option<String>>(1)?]))?;
        rows.collect::<Result<Vec<_>, _>>()?.into_iter().flatten().flatten().collect()
    };
    let removed = conn.execute(&format!("DELETE FROM agent_memory WHERE kind IN ({})", marks.join(", ")), params_from_iter(kinds.iter().map(|k| k.as_str())))?;
    remove_files(data, names);
    Ok(removed)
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
