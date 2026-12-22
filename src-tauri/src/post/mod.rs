pub mod capture;
pub mod index;
pub mod tools;

use std::collections::HashMap;

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::agent::{clean_speaker, speaker_key, Caller, Viewer};
use crate::error::{AppError, AppResult};

pub const CHANGED_EVENT: &str = "post://changed";
pub const MAX_TEXT: usize = 4000;
pub const ROLES: [&str; 4] = ["partner", "ust", "esit", "alt"];
pub const CLOSENESS: [&str; 3] = ["yakin", "uzak", "hasim"];
pub const PIECE_CATEGORIES: [&str; 7] = ["eser", "mesaj", "mektup", "sosyal", "belge", "gorus", "diger"];
pub const NOTE: &str = "not";
pub const WRITING_CATEGORIES: [&str; 8] = ["eser", "mesaj", "mektup", "sosyal", "belge", "gorus", "not", "diger"];

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Memory,
    Writing,
    Anecdote,
    Person,
    Experience,
}

impl Kind {
    pub const ALL: [Kind; 5] = [Kind::Memory, Kind::Writing, Kind::Anecdote, Kind::Person, Kind::Experience];

    pub fn as_str(self) -> &'static str {
        match self {
            Kind::Memory => "memory",
            Kind::Writing => "writing",
            Kind::Anecdote => "anecdote",
            Kind::Person => "person",
            Kind::Experience => "experience",
        }
    }

    pub fn parse(value: &str) -> Option<Kind> {
        Kind::ALL.into_iter().find(|k| k.as_str() == value.trim().to_ascii_lowercase())
    }

    fn table(self) -> &'static str {
        match self {
            Kind::Memory => "post_memories",
            Kind::Writing => "post_writings",
            Kind::Anecdote => "post_anecdotes",
            Kind::Person => "post_people",
            Kind::Experience => "post_experiences",
        }
    }
}

pub fn split_key(key: &str) -> Option<(Kind, String)> {
    let (kind, id) = key.trim().split_once(':')?;
    let id = id.trim().to_ascii_lowercase();
    (crate::chat::store::is_id(&id)).then_some(())?;
    Some((Kind::parse(kind)?, id))
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Origin {
    pub session: Option<String>,
    pub message_seq: Option<i64>,
    pub speaker: Option<String>,
    pub speaker_key: Option<String>,
    pub source: &'static str,
    pub actor: String,
}

impl Origin {
    pub fn of(conn: &Connection, caller: &Caller, viewer: &Viewer) -> AppResult<Self> {
        let session = caller.work_session().filter(|s| crate::chat::store::get_session(conn, s).ok().flatten().is_some());
        let incoming = match caller.session() {
            Some(s) => crate::collective::threads::thread_of_session(conn, s)?.is_some_and(|t| t.direction == "in"),
            None => false,
        };
        let source = match caller {
            Caller::Api(_) => "api",
            Caller::Mcp(_) => "mcp",
            _ if incoming => "collective",
            _ => "chat",
        };
        let actor = match caller.lane() {
            Some(lane) if lane == crate::agent::conversation::REACH_LANE => "proactive".to_string(),
            Some(lane) => format!("subagent:{lane}").chars().take(40).collect(),
            None => "clone".into(),
        };
        let message_seq = match &session {
            Some(s) => conn.query_row("SELECT MAX(seq) FROM chat_messages WHERE session_id = ?1 AND role = 'user'", params![s], |r| r.get::<_, Option<i64>>(0))?,
            None => None,
        };
        let raw = viewer.speaker.as_deref().and_then(clean_speaker);
        let speaker = raw.as_deref().map(|r| crate::agent::speaker_name(conn, r));
        Ok(Self { session, message_seq, speaker, speaker_key: raw.as_deref().map(speaker_key), source, actor })
    }

    pub fn raw(conn: &Connection, session: Option<String>, message_seq: Option<i64>, speaker: Option<String>, source: &'static str, actor: &str) -> Self {
        let speaker_key = speaker.as_deref().map(speaker_key);
        let speaker = speaker.as_deref().map(|s| crate::agent::speaker_name(conn, s));
        Self { session, message_seq, speaker, speaker_key, source, actor: actor.into() }
    }

    pub fn owner() -> Self {
        Self { session: None, message_seq: None, speaker: None, speaker_key: None, source: "owner", actor: "owner".into() }
    }

    fn key(&self) -> Option<String> {
        self.speaker_key.clone()
    }
}

#[derive(Clone, Debug, Default, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub kind: Option<Kind>,
    pub id: String,
    pub key: String,
    pub title: Option<String>,
    pub body: String,
    pub date_spec: Option<String>,
    pub date_from: Option<String>,
    pub date_to: Option<String>,
    pub category: Option<String>,
    pub artifact_id: Option<String>,
    pub person_id: Option<String>,
    pub name: Option<String>,
    pub relation: Option<String>,
    pub rol: Option<String>,
    pub yakinlik: Option<String>,
    pub job_title: Option<String>,
    pub organization: Option<String>,
    pub teller_person_id: Option<String>,
    pub teller_name: Option<String>,
    pub summary: Option<String>,
    pub occurred_on: Option<String>,
    pub start_time: Option<String>,
    pub message_count: i64,
    pub word_count: i64,
    pub session_id: Option<String>,
    pub message_seq: Option<i64>,
    pub speaker: Option<String>,
    #[serde(skip)]
    pub speaker_key: Option<String>,
    pub source: String,
    pub actor: String,
    pub owner_edited_at: Option<i64>,
    pub created_at: i64,
    pub updated_at: i64,
}

impl Entry {
    pub fn kind(&self) -> Kind {
        self.kind.unwrap_or(Kind::Memory)
    }

    pub fn visible_to(&self, viewer: &Viewer) -> bool {
        match self.speaker_key.as_deref() {
            None => !viewer.as_specter(),
            Some(key) => viewer.key().as_deref() == Some(key) || (!viewer.as_specter() && !crate::agent::is_engram_id(key)),
        }
    }

    fn owned_by(&self, viewer: &Viewer) -> bool {
        self.speaker_key == viewer.key()
    }
}

const PROVENANCE: &str = "session_id, message_seq, speaker, speaker_key, source, actor, owner_edited_at, created_at, updated_at";

fn provenance(row: &rusqlite::Row<'_>, at: usize, entry: &mut Entry) -> rusqlite::Result<()> {
    entry.session_id = row.get(at)?;
    entry.message_seq = row.get(at + 1)?;
    entry.speaker = row.get(at + 2)?;
    entry.speaker_key = row.get(at + 3)?;
    entry.source = row.get(at + 4)?;
    entry.actor = row.get(at + 5)?;
    entry.owner_edited_at = row.get(at + 6)?;
    entry.created_at = row.get(at + 7)?;
    entry.updated_at = row.get(at + 8)?;
    Ok(())
}

fn finish(kind: Kind, mut entry: Entry) -> Entry {
    entry.kind = Some(kind);
    entry.key = format!("{}:{}", kind.as_str(), entry.id);
    entry
}

fn select(kind: Kind) -> String {
    let fields = match kind {
        Kind::Memory => "id, date_spec, date_from, date_to, body, word_count",
        Kind::Writing => "w.id, w.category, COALESCE(w.title, a.title), COALESCE(w.body, ''), w.artifact_id, w.word_count",
        Kind::Anecdote => "id, date_spec, date_from, date_to, body, word_count, teller_person_id, teller_name",
        Kind::Person => "p.id, p.person_id, COALESCE(p.name, e.name), p.relation, p.rol, p.yakinlik, p.title, p.organization, COALESCE(p.note, '')",
        Kind::Experience => "id, occurred_on, start_time, title, COALESCE(summary, ''), message_count, word_count, summary",
    };
    match kind {
        Kind::Writing => format!("SELECT {fields}, {} FROM post_writings w LEFT JOIN artifacts a ON a.id = w.artifact_id", PROVENANCE.split(", ").map(|c| format!("w.{c}")).collect::<Vec<_>>().join(", ")),
        Kind::Person => format!("SELECT {fields}, {} FROM post_people p LEFT JOIN people e ON e.id = p.person_id", PROVENANCE.split(", ").map(|c| format!("p.{c}")).collect::<Vec<_>>().join(", ")),
        _ => format!("SELECT {fields}, {PROVENANCE} FROM {}", kind.table()),
    }
}

fn map(kind: Kind) -> impl Fn(&rusqlite::Row<'_>) -> rusqlite::Result<Entry> {
    move |r| {
        let mut e = Entry { id: r.get(0)?, ..Entry::default() };
        let at = match kind {
            Kind::Memory => {
                (e.date_spec, e.date_from, e.date_to, e.body, e.word_count) = (r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?);
                6
            }
            Kind::Writing => {
                (e.category, e.title, e.body, e.artifact_id, e.word_count) = (r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?);
                6
            }
            Kind::Anecdote => {
                (e.date_spec, e.date_from, e.date_to, e.body, e.word_count) = (r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?);
                (e.teller_person_id, e.teller_name) = (r.get(6)?, r.get(7)?);
                8
            }
            Kind::Person => {
                (e.person_id, e.name, e.relation, e.rol, e.yakinlik) = (r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?);
                (e.job_title, e.organization, e.body) = (r.get(6)?, r.get(7)?, r.get(8)?);
                9
            }
            Kind::Experience => {
                (e.occurred_on, e.start_time, e.title, e.body, e.message_count, e.word_count, e.summary) = (r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?, r.get(7)?);
                8
            }
        };
        provenance(r, at, &mut e)?;
        Ok(finish(kind, e))
    }
}

fn id_column(kind: Kind) -> &'static str {
    match kind {
        Kind::Writing => "w.id",
        Kind::Person => "p.id",
        _ => "id",
    }
}

pub fn get(conn: &Connection, key: &str) -> AppResult<Option<Entry>> {
    let Some((kind, id)) = split_key(key) else { return Ok(None) };
    Ok(conn.query_row(&format!("{} WHERE {} = ?1", select(kind), id_column(kind)), params![id], map(kind)).optional()?)
}

pub fn of_artifact(conn: &Connection, artifact_id: &str) -> AppResult<Option<Entry>> {
    let id: Option<String> = conn.query_row("SELECT id FROM post_writings WHERE artifact_id = ?1", params![artifact_id.trim()], |r| r.get(0)).optional()?;
    match id {
        Some(id) => get(conn, &format!("{}:{id}", Kind::Writing.as_str())),
        None => Ok(None),
    }
}

pub fn all(conn: &Connection, kind: Kind) -> AppResult<Vec<Entry>> {
    let mut stmt = conn.prepare(&select(kind))?;
    let rows = stmt.query_map([], map(kind))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

fn words(text: &str) -> i64 {
    text.split_whitespace().count() as i64
}

fn text(raw: &str, what: &str, max: usize) -> AppResult<String> {
    let t = raw.trim();
    if t.is_empty() {
        return Err(AppError::Validation(crate::t!("core.post.empty", what = what)));
    }
    if t.chars().count() > max {
        return Err(AppError::Validation(crate::t!("core.post.too_long", what = what, max = max)));
    }
    Ok(t.to_string())
}

fn optional(raw: Option<&str>, max: usize) -> Option<String> {
    raw.map(str::trim).filter(|s| !s.is_empty()).map(|s| s.chars().take(max).collect())
}

fn choice(raw: Option<&str>, allowed: &[&str], what: &str) -> AppResult<Option<String>> {
    match raw.map(|s| fold(s.trim())).filter(|s| !s.is_empty()) {
        None => Ok(None),
        Some(v) if allowed.contains(&v.as_str()) => Ok(Some(v)),
        Some(_) => Err(AppError::Validation(crate::t!("core.post.choice", what = what, allowed = allowed.join(", ")))),
    }
}

fn fold(value: &str) -> String {
    value.chars().map(crate::agent::fold).collect()
}

pub fn when(spec: Option<&str>, birth: Option<&str>, today: &str) -> AppResult<crate::memory::When> {
    match spec.map(str::trim).filter(|s| !s.is_empty()) {
        None => crate::memory::resolve(today, Some(birth.unwrap_or("1900-01-01"))),
        Some(spec) => crate::memory::resolve(spec, Some(birth.unwrap_or("1900-01-01"))),
    }
}

pub fn today() -> String {
    chrono::Local::now().format("%Y-%m-%d").to_string()
}

type Provenance = (Option<String>, Option<i64>, Option<String>, Option<String>, &'static str, String);

fn insert_provenance(origin: &Origin) -> Provenance {
    (origin.session.clone(), origin.message_seq, origin.speaker.clone(), origin.key(), origin.source, origin.actor.clone())
}

pub fn save_memory(conn: &Connection, origin: &Origin, body: &str, at: &crate::memory::When, now: i64) -> AppResult<Entry> {
    let body = text(body, &crate::t!("core.post.what.memory"), MAX_TEXT)?;
    let id = crate::chat::store::new_id();
    let (session, seq, speaker, key, source, actor) = insert_provenance(origin);
    conn.execute(
        "INSERT INTO post_memories (id, date_spec, date_from, date_to, body, word_count, session_id, message_seq, speaker, speaker_key, source, actor, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?13)",
        params![id, at.spec, at.from, at.to, body, words(&body), session, seq, speaker, key, source, actor, now],
    )?;
    saved(conn, Kind::Memory, &id)
}

pub fn save_note(conn: &Connection, origin: &Origin, title: Option<&str>, body: &str, now: i64) -> AppResult<Entry> {
    let body = text(body, &crate::t!("core.post.what.note"), MAX_TEXT)?;
    let id = crate::chat::store::new_id();
    let (session, seq, speaker, key, source, actor) = insert_provenance(origin);
    conn.execute(
        "INSERT INTO post_writings (id, category, title, body, word_count, session_id, message_seq, speaker, speaker_key, source, actor, created_at, updated_at)
         VALUES (?1, 'not', ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?11)",
        params![id, optional(title, 300), body, words(&body), session, seq, speaker, key, source, actor, now],
    )?;
    saved(conn, Kind::Writing, &id)
}

pub fn save_anecdote(conn: &Connection, origin: &Origin, body: &str, at: &crate::memory::When, now: i64) -> AppResult<Entry> {
    let Some(teller) = origin.speaker.clone() else { return Err(AppError::Validation(crate::t!("core.post.anecdote_needs_teller"))) };
    let body = text(body, &crate::t!("core.post.what.anecdote"), MAX_TEXT)?;
    let teller_person = person_named(conn, &teller)?;
    let id = crate::chat::store::new_id();
    let (session, seq, speaker, key, source, actor) = insert_provenance(origin);
    conn.execute(
        "INSERT INTO post_anecdotes (id, date_spec, date_from, date_to, body, word_count, teller_person_id, teller_name, session_id, message_seq, speaker, speaker_key, source, actor, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?15)",
        params![id, at.spec, at.from, at.to, body, words(&body), teller_person, teller.chars().take(120).collect::<String>(), session, seq, speaker, key, source, actor, now],
    )?;
    saved(conn, Kind::Anecdote, &id)
}

fn person_named(conn: &Connection, name: &str) -> AppResult<Option<String>> {
    let wanted = speaker_key(name);
    let people = crate::people::list(conn)?;
    let matches: Vec<&crate::people::PersonRow> = people.iter().filter(|p| speaker_key(&p.name) == wanted).collect();
    Ok((matches.len() == 1).then(|| matches[0].id.clone()))
}

#[derive(Clone, Debug, Default)]
pub struct PersonInput {
    pub person_id: Option<String>,
    pub name: Option<String>,
    pub relation: Option<String>,
    pub rol: Option<String>,
    pub yakinlik: Option<String>,
    pub title: Option<String>,
    pub organization: Option<String>,
    pub note: Option<String>,
}

pub fn save_person(conn: &Connection, origin: &Origin, input: &PersonInput, now: i64) -> AppResult<Entry> {
    let rol = choice(input.rol.as_deref(), &ROLES, "rol")?;
    let yakinlik = choice(input.yakinlik.as_deref(), &CLOSENESS, "yakinlik")?;
    let note = match input.note.as_deref() {
        Some(n) if !n.trim().is_empty() => Some(text(n, &crate::t!("core.post.what.person"), MAX_TEXT)?),
        _ => None,
    };
    let person_id = match input.person_id.as_deref().map(|p| p.trim().to_ascii_lowercase()).filter(|p| !p.is_empty()) {
        Some(id) => {
            crate::people::get(conn, &id)?.ok_or_else(|| AppError::Validation(crate::t!("core.post.no_person")))?;
            Some(id)
        }
        None => None,
    };
    let name = match &person_id {
        Some(id) => crate::people::name_of(conn, id)?,
        None => optional(input.name.as_deref(), 120),
    };
    if person_id.is_none() && name.is_none() {
        return Err(AppError::Validation(crate::t!("core.post.person_needs_name")));
    }
    let (session, seq, speaker, key, source, actor) = insert_provenance(origin);
    let existing: Option<(String, Option<i64>)> = match &person_id {
        Some(pid) => conn.query_row("SELECT id, owner_edited_at FROM post_people WHERE person_id = ?1 AND COALESCE(speaker_key, '') = COALESCE(?2, '')", params![pid, key], |r| Ok((r.get(0)?, r.get(1)?))).optional()?,
        None => None,
    };
    let (relation, title, organization) = (optional(input.relation.as_deref(), 80), optional(input.title.as_deref(), 120), optional(input.organization.as_deref(), 120));
    if let Some((id, edited)) = existing {
        if edited.is_some() && origin.source != "owner" {
            return Err(AppError::Validation(crate::t!("core.post.owner_edited")));
        }
        conn.execute(
            "UPDATE post_people SET name = COALESCE(?2, name), relation = COALESCE(?3, relation), rol = COALESCE(?4, rol), yakinlik = COALESCE(?5, yakinlik), title = COALESCE(?6, title), organization = COALESCE(?7, organization), note = COALESCE(?8, note), session_id = COALESCE(?9, session_id), message_seq = COALESCE(?10, message_seq), actor = ?11, updated_at = ?12 WHERE id = ?1",
            params![id, name, relation, rol, yakinlik, title, organization, note, session, seq, actor, now],
        )?;
        return saved(conn, Kind::Person, &id);
    }
    let id = crate::chat::store::new_id();
    conn.execute(
        "INSERT INTO post_people (id, person_id, name, relation, rol, yakinlik, title, organization, note, session_id, message_seq, speaker, speaker_key, source, actor, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?16)",
        params![id, person_id, name, relation, rol, yakinlik, title, organization, note, session, seq, speaker, key, source, actor, now],
    )?;
    saved(conn, Kind::Person, &id)
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OwnerInput {
    pub kind: String,
    pub body: Option<String>,
    pub title: Option<String>,
    pub when: Option<String>,
    pub category: Option<String>,
    pub person_id: Option<String>,
    pub name: Option<String>,
    pub relation: Option<String>,
    pub rol: Option<String>,
    pub yakinlik: Option<String>,
    pub job_title: Option<String>,
    pub organization: Option<String>,
    pub teller_person_id: Option<String>,
    pub teller_name: Option<String>,
    pub summary: Option<String>,
}

impl OwnerInput {
    pub fn person(&self) -> PersonInput {
        PersonInput {
            person_id: self.person_id.clone(),
            name: self.name.clone(),
            relation: self.relation.clone(),
            rol: self.rol.clone(),
            yakinlik: self.yakinlik.clone(),
            title: self.job_title.clone(),
            organization: self.organization.clone(),
            note: self.body.clone(),
        }
    }

    pub fn change(&self, at: Option<crate::memory::When>) -> Change {
        Change { body: self.body.clone(), title: self.title.clone(), when: at, person: Some(self.person()), summary: self.summary.clone(), category: self.category.clone() }
    }
}

pub fn owner_add(conn: &Connection, input: &OwnerInput, at: &crate::memory::When, now: i64) -> AppResult<Entry> {
    let origin = Origin::owner();
    let made = match Kind::parse(&input.kind).or_else(|| (input.kind == "note").then_some(Kind::Writing)) {
        Some(Kind::Memory) => save_memory(conn, &origin, input.body.as_deref().unwrap_or(""), at, now)?,
        Some(Kind::Writing) => {
            let category = choice(input.category.as_deref().or((input.kind == "note").then_some(NOTE)), &WRITING_CATEGORIES, "category")?.unwrap_or_else(|| NOTE.to_string());
            let body = text(input.body.as_deref().unwrap_or(""), &crate::t!("core.post.what.text"), 1_000_000)?;
            let id = crate::chat::store::new_id();
            conn.execute(
                "INSERT INTO post_writings (id, category, title, body, word_count, source, actor, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, 'owner', 'owner', ?6, ?6)",
                params![id, category, optional(input.title.as_deref(), 300), body, words(&body), now],
            )?;
            saved(conn, Kind::Writing, &id)?
        }
        Some(Kind::Anecdote) => {
            let teller_id = input.teller_person_id.as_deref().map(|t| t.trim().to_ascii_lowercase()).filter(|t| !t.is_empty());
            let teller_name = match &teller_id {
                Some(id) => crate::people::name_of(conn, id)?.ok_or_else(|| AppError::Validation(crate::t!("core.post.no_person")))?,
                None => optional(input.teller_name.as_deref(), 120).ok_or_else(|| AppError::Validation(crate::t!("core.post.teller_required")))?,
            };
            let body = text(input.body.as_deref().unwrap_or(""), &crate::t!("core.post.what.anecdote"), 20000)?;
            let id = crate::chat::store::new_id();
            conn.execute(
                "INSERT INTO post_anecdotes (id, date_spec, date_from, date_to, body, word_count, teller_person_id, teller_name, source, actor, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'owner', 'owner', ?9, ?9)",
                params![id, at.spec, at.from, at.to, body, words(&body), teller_id, teller_name, now],
            )?;
            saved(conn, Kind::Anecdote, &id)?
        }
        Some(Kind::Person) => save_person(conn, &origin, &input.person(), now)?,
        Some(Kind::Experience) => {
            let summary = text(input.summary.as_deref().or(input.body.as_deref()).unwrap_or(""), &crate::t!("core.post.what.text"), 200_000)?;
            let id = crate::chat::store::new_id();
            conn.execute(
                "INSERT INTO post_experiences (id, occurred_on, title, summary, source, actor, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, 'owner', 'owner', ?5, ?5)",
                params![id, at.from, optional(input.title.as_deref(), 200), summary, now],
            )?;
            saved(conn, Kind::Experience, &id)?
        }
        None => return Err(AppError::Validation(crate::t!("core.post.choice", what = "kind", allowed = "memory, writing, note, anecdote, person, experience"))),
    };
    conn.execute(&format!("UPDATE {} SET owner_edited_at = ?2 WHERE id = ?1", made.kind().table()), params![made.id, now])?;
    saved(conn, made.kind(), &made.id)
}

pub fn session_gone(conn: &Connection, entry: &Entry) -> AppResult<bool> {
    match &entry.session_id {
        Some(s) => Ok(crate::chat::store::get_session(conn, s)?.is_none()),
        None => Ok(false),
    }
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Forgotten {
    pub record_key: String,
    pub summary: String,
    pub session_id: Option<String>,
    pub speaker: Option<String>,
    pub actor: String,
    pub forgotten_at: i64,
}

pub fn forgotten(conn: &Connection, offset: usize, limit: usize) -> AppResult<(Vec<Forgotten>, usize)> {
    let total: i64 = conn.query_row("SELECT COUNT(*) FROM post_forgotten", [], |r| r.get(0))?;
    let mut stmt = conn.prepare("SELECT record_key, summary, session_id, speaker, actor, forgotten_at FROM post_forgotten ORDER BY forgotten_at DESC LIMIT ?1 OFFSET ?2")?;
    let rows = stmt.query_map(params![limit.max(1) as i64, offset as i64], |r| Ok(Forgotten { record_key: r.get(0)?, summary: r.get(1)?, session_id: r.get(2)?, speaker: r.get(3)?, actor: r.get(4)?, forgotten_at: r.get(5)? }))?;
    Ok((rows.collect::<Result<_, _>>()?, total as usize))
}

pub fn link_artifact(conn: &Connection, artifact_id: &str, category: Option<&str>, origin: &Origin, now: i64) -> AppResult<Entry> {
    let category = choice(category, &PIECE_CATEGORIES, "category")?;
    let existing: Option<String> = conn.query_row("SELECT id FROM post_writings WHERE artifact_id = ?1", params![artifact_id], |r| r.get(0)).optional()?;
    let chars: i64 = conn.query_row("SELECT chars FROM artifacts WHERE id = ?1", params![artifact_id], |r| r.get(0)).optional()?.ok_or_else(|| AppError::Validation(crate::t!("core.post.no_piece")))?;
    let count = crate::agent::artifacts::content(conn, artifact_id, None).map(|c| words(&c)).unwrap_or(chars / 6);
    if let Some(id) = existing {
        conn.execute("UPDATE post_writings SET category = COALESCE(?2, category), word_count = ?3, updated_at = ?4 WHERE id = ?1", params![id, category, count, now])?;
        return saved(conn, Kind::Writing, &id);
    }
    let (session, seq, speaker, key, source, actor) = insert_provenance(origin);
    let id = crate::chat::store::new_id();
    conn.execute(
        "INSERT INTO post_writings (id, category, artifact_id, word_count, session_id, message_seq, speaker, speaker_key, source, actor, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?11)",
        params![id, category, artifact_id, count, session, seq, speaker, key, source, actor, now],
    )?;
    saved(conn, Kind::Writing, &id)
}

pub fn set_category(conn: &Connection, writing_id: &str, category: &str, now: i64) -> AppResult<Entry> {
    let category = choice(Some(category), &PIECE_CATEGORIES, "category")?;
    conn.execute("UPDATE post_writings SET category = ?2, updated_at = ?3 WHERE id = ?1 AND artifact_id IS NOT NULL", params![writing_id, category, now])?;
    saved(conn, Kind::Writing, writing_id)
}

fn saved(conn: &Connection, kind: Kind, id: &str) -> AppResult<Entry> {
    get(conn, &format!("{}:{id}", kind.as_str()))?.ok_or_else(|| AppError::Internal(crate::t!("core.post.not_saved")))
}

#[derive(Clone, Debug, Default)]
pub struct Change {
    pub body: Option<String>,
    pub title: Option<String>,
    pub when: Option<crate::memory::When>,
    pub person: Option<PersonInput>,
    pub summary: Option<String>,
    pub category: Option<String>,
}

fn editable(conn: &Connection, viewer: &Viewer, key: &str) -> AppResult<Entry> {
    let entry = get(conn, key)?.filter(|e| e.visible_to(viewer)).ok_or_else(|| AppError::Validation(crate::t!("core.post.not_found", key = key.trim())))?;
    if !entry.owned_by(viewer) {
        return Err(AppError::Validation(crate::t!("core.post.not_yours")));
    }
    if entry.owner_edited_at.is_some() {
        return Err(AppError::Validation(crate::t!("core.post.owner_edited")));
    }
    Ok(entry)
}

pub fn clone_update(conn: &Connection, viewer: &Viewer, key: &str, change: &Change, now: i64) -> AppResult<Entry> {
    let entry = editable(conn, viewer, key)?;
    match entry.kind() {
        Kind::Experience => return Err(AppError::Validation(crate::t!("core.post.experience_fixed"))),
        Kind::Writing if entry.artifact_id.is_some() => return Err(AppError::Validation(crate::t!("core.post.piece_by_artifact"))),
        _ => {}
    }
    apply(conn, &entry, change, None, now)
}

pub fn owner_update(conn: &Connection, key: &str, change: &Change, now: i64) -> AppResult<Entry> {
    let entry = get(conn, key)?.ok_or_else(|| AppError::Validation(crate::t!("core.post.not_found", key = key.trim())))?;
    apply(conn, &entry, change, Some(now), now)
}

fn apply(conn: &Connection, entry: &Entry, change: &Change, owner: Option<i64>, now: i64) -> AppResult<Entry> {
    let id = entry.id.as_str();
    let body = change.body.as_deref().map(|b| text(b, &crate::t!("core.post.what.text"), if owner.is_some() { 20000 } else { MAX_TEXT })).transpose()?;
    match entry.kind() {
        Kind::Memory | Kind::Anecdote => {
            let table = entry.kind().table();
            if let Some(body) = &body {
                conn.execute(&format!("UPDATE {table} SET body = ?2, word_count = ?3 WHERE id = ?1"), params![id, body, words(body)])?;
            }
            if let Some(w) = &change.when {
                conn.execute(&format!("UPDATE {table} SET date_spec = ?2, date_from = ?3, date_to = ?4 WHERE id = ?1"), params![id, w.spec, w.from, w.to])?;
            }
        }
        Kind::Writing => {
            if let (Some(body), None) = (&body, &entry.artifact_id) {
                conn.execute("UPDATE post_writings SET body = ?2, word_count = ?3 WHERE id = ?1", params![id, body, words(body)])?;
            }
            if let Some(title) = &change.title {
                conn.execute("UPDATE post_writings SET title = ?2 WHERE id = ?1", params![id, optional(Some(title), 300)])?;
            }
            if let (Some(category), Some(_)) = (&change.category, owner) {
                let allowed: &[&str] = if entry.artifact_id.is_some() { &PIECE_CATEGORIES } else { &WRITING_CATEGORIES };
                conn.execute("UPDATE post_writings SET category = ?2 WHERE id = ?1", params![id, choice(Some(category), allowed, "category")?])?;
            }
        }
        Kind::Person => {
            let p = change.person.clone().unwrap_or_default();
            let rol = choice(p.rol.as_deref(), &ROLES, "rol")?;
            let yakinlik = choice(p.yakinlik.as_deref(), &CLOSENESS, "yakinlik")?;
            let replace = owner.is_some();
            let pick = |new: Option<String>, old: &Option<String>| if replace { new } else { new.or_else(|| old.clone()) };
            let name = if entry.person_id.is_some() { entry.name.clone() } else { pick(optional(p.name.as_deref(), 120), &entry.name).or_else(|| entry.name.clone()) };
            conn.execute(
                "UPDATE post_people SET name = ?2, relation = ?3, rol = ?4, yakinlik = ?5, title = ?6, organization = ?7, note = ?8 WHERE id = ?1",
                params![
                    id,
                    name,
                    pick(optional(p.relation.as_deref(), 80), &entry.relation),
                    pick(rol, &entry.rol),
                    pick(yakinlik, &entry.yakinlik),
                    pick(optional(p.title.as_deref(), 120), &entry.job_title),
                    pick(optional(p.organization.as_deref(), 120), &entry.organization),
                    body.clone().or_else(|| if replace { None } else { (!entry.body.is_empty()).then(|| entry.body.clone()) }),
                ],
            )?;
        }
        Kind::Experience => {
            if let Some(summary) = &change.summary {
                conn.execute("UPDATE post_experiences SET summary = ?2 WHERE id = ?1", params![id, optional(Some(summary), 200_000)])?;
            }
            if let Some(title) = &change.title {
                conn.execute("UPDATE post_experiences SET title = ?2 WHERE id = ?1", params![id, optional(Some(title), 200)])?;
            }
        }
    }
    let table = entry.kind().table();
    match owner {
        Some(at) => conn.execute(&format!("UPDATE {table} SET owner_edited_at = ?2, updated_at = ?3 WHERE id = ?1"), params![id, at, now])?,
        None => conn.execute(&format!("UPDATE {table} SET updated_at = ?2 WHERE id = ?1"), params![id, now])?,
    };
    saved(conn, entry.kind(), id)
}

fn tombstone(conn: &Connection, entry: &Entry, actor: &str, now: i64) -> AppResult<()> {
    let summary: String = [entry.title.as_deref(), entry.name.as_deref(), Some(entry.body.as_str())].into_iter().flatten().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(" — ").chars().take(400).collect();
    conn.execute(
        "INSERT INTO post_forgotten (record_key, summary, session_id, speaker, actor, forgotten_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![entry.key, summary, entry.session_id, entry.speaker, actor, now],
    )?;
    Ok(())
}

pub fn taken_back(conn: &Connection, session: &str, from_seq: i64, now: i64) -> AppResult<usize> {
    let mut gone = 0;
    for kind in [Kind::Memory, Kind::Writing, Kind::Anecdote, Kind::Person] {
        let ids: Vec<String> = {
            let mut stmt = conn.prepare(&format!(
                "SELECT id FROM {t} WHERE session_id = ?1 AND message_seq IS NOT NULL AND owner_edited_at IS NULL AND actor <> 'owner'
                   AND (message_seq >= ?2 OR NOT EXISTS (SELECT 1 FROM chat_messages m WHERE m.session_id = ?1 AND m.seq > {t}.message_seq))",
                t = kind.table()
            ))?;
            let rows = stmt.query_map(params![session, from_seq], |r| r.get::<_, String>(0))?;
            rows.collect::<Result<_, _>>()?
        };
        for id in ids {
            if let Some(entry) = get(conn, &format!("{}:{id}", kind.as_str()))? {
                if kind == Kind::Writing && entry.artifact_id.is_some() {
                    continue;
                }
                remove(conn, &entry, "rewind", now)?;
                gone += 1;
            }
        }
    }
    Ok(gone)
}

pub fn clone_forget(conn: &Connection, viewer: &Viewer, key: &str, actor: &str, now: i64) -> AppResult<Entry> {
    let entry = editable(conn, viewer, key)?;
    match entry.kind() {
        Kind::Experience => return Err(AppError::Validation(crate::t!("core.post.experience_fixed"))),
        Kind::Writing if entry.artifact_id.is_some() => return Err(AppError::Validation(crate::t!("core.post.piece_by_artifact"))),
        _ => {}
    }
    remove(conn, &entry, actor, now)?;
    Ok(entry)
}

pub fn owner_delete(conn: &Connection, key: &str, now: i64) -> AppResult<Entry> {
    let entry = get(conn, key)?.ok_or_else(|| AppError::Validation(crate::t!("core.post.not_found", key = key.trim())))?;
    remove(conn, &entry, "owner", now)?;
    Ok(entry)
}

fn remove(conn: &Connection, entry: &Entry, actor: &str, now: i64) -> AppResult<()> {
    tombstone(conn, entry, actor, now)?;
    if let Some(artifact) = &entry.artifact_id {
        crate::agent::artifacts::delete(conn, artifact)?;
    }
    conn.execute(&format!("DELETE FROM {} WHERE id = ?1", entry.kind().table()), params![entry.id])?;
    Ok(())
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Order {
    #[default]
    Newest,
    Oldest,
    Recent,
}

impl Order {
    pub fn parse(raw: &str) -> Option<Order> {
        match raw {
            "newest" => Some(Order::Newest),
            "oldest" => Some(Order::Oldest),
            "recent" => Some(Order::Recent),
            _ => None,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Source {
    Chat,
    Owner,
    Gone,
}

impl Source {
    pub fn parse(raw: &str) -> Option<Source> {
        match raw {
            "chat" => Some(Source::Chat),
            "owner" => Some(Source::Owner),
            "gone" => Some(Source::Gone),
            _ => None,
        }
    }
}

#[derive(Clone, Debug, Default)]
pub struct Filter {
    pub kind: Option<Kind>,
    pub query: String,
    pub offset: usize,
    pub limit: usize,
    pub order: Order,
    pub speaker: Option<String>,
    pub source: Option<Source>,
}

fn own_day(entry: &Entry) -> String {
    entry
        .date_from
        .clone()
        .or_else(|| entry.occurred_on.clone())
        .unwrap_or_else(|| chrono::DateTime::from_timestamp_millis(entry.created_at).map(|d| d.format("%Y-%m-%d").to_string()).unwrap_or_default())
}

pub fn speakers(conn: &Connection, kind: Option<Kind>) -> AppResult<Vec<String>> {
    let kinds: Vec<Kind> = kind.map(|k| vec![k]).unwrap_or_else(|| Kind::ALL.to_vec());
    let mut out: Vec<String> = Vec::new();
    for kind in kinds {
        for entry in all(conn, kind)? {
            if let Some(name) = entry.speaker.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) {
                if !out.contains(&name) {
                    out.push(name);
                }
            }
        }
    }
    out.sort_by_key(|a| fold(a));
    Ok(out)
}

pub fn list(conn: &Connection, filter: &Filter) -> AppResult<(Vec<Entry>, usize)> {
    let kinds: Vec<Kind> = filter.kind.map(|k| vec![k]).unwrap_or_else(|| Kind::ALL.to_vec());
    let mut rows: Vec<Entry> = Vec::new();
    for kind in kinds {
        rows.extend(all(conn, kind)?);
    }
    let needle = fold(filter.query.trim());
    if !needle.is_empty() {
        rows.retain(|e| {
            let hay: String = [e.title.as_deref(), e.name.as_deref(), Some(e.body.as_str()), e.speaker.as_deref(), e.teller_name.as_deref(), e.relation.as_deref()].into_iter().flatten().collect::<Vec<_>>().join(" ");
            fold(&hay).contains(&needle)
        });
    }
    if let Some(speaker) = filter.speaker.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        rows.retain(|e| e.speaker.as_deref().map(str::trim) == Some(speaker));
    }
    if let Some(source) = filter.source {
        let mut kept = Vec::with_capacity(rows.len());
        for e in rows {
            let gone = session_gone(conn, &e)?;
            let owner = e.source == "owner";
            let keep = match source {
                Source::Owner => owner,
                Source::Gone => gone,
                Source::Chat => !owner && !gone,
            };
            if keep {
                kept.push(e);
            }
        }
        rows = kept;
    }
    let mut keyed: Vec<(String, Entry)> = rows.into_iter().map(|e| (own_day(&e), e)).collect();
    keyed.sort_by(|(da, a), (db, b)| {
        let by_day = match filter.order {
            Order::Newest => db.cmp(da),
            Order::Oldest => da.cmp(db),
            Order::Recent => std::cmp::Ordering::Equal,
        };
        by_day.then_with(|| b.updated_at.cmp(&a.updated_at)).then_with(|| a.id.cmp(&b.id))
    });
    let rows: Vec<Entry> = keyed.into_iter().map(|(_, e)| e).collect();
    let total = rows.len();
    Ok((rows.into_iter().skip(filter.offset).take(filter.limit.max(1)).collect(), total))
}

#[derive(Clone, Debug, Default, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Counts {
    pub memories: i64,
    pub writings: i64,
    pub anecdotes: i64,
    pub people: i64,
    pub experiences: i64,
    pub last_at: Option<i64>,
}

pub fn counts(conn: &Connection) -> AppResult<Counts> {
    let count = |table: &str| -> AppResult<i64> { Ok(conn.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |r| r.get(0))?) };
    let last: Option<i64> = conn.query_row(
        "SELECT MAX(t) FROM (SELECT MAX(updated_at) AS t FROM post_memories UNION ALL SELECT MAX(updated_at) FROM post_writings UNION ALL SELECT MAX(updated_at) FROM post_anecdotes UNION ALL SELECT MAX(updated_at) FROM post_people UNION ALL SELECT MAX(updated_at) FROM post_experiences)",
        [],
        |r| r.get(0),
    )?;
    Ok(Counts { memories: count("post_memories")?, writings: count("post_writings")?, anecdotes: count("post_anecdotes")?, people: count("post_people")?, experiences: count("post_experiences")?, last_at: last })
}

pub fn overrides(conn: &Connection, viewer: &Viewer) -> AppResult<HashMap<String, Entry>> {
    let key = viewer.key();
    let rank = |e: &Entry| match e.speaker_key.as_deref() {
        Some(k) if Some(k) == key.as_deref() => 2,
        None => 1,
        Some(_) => 0,
    };
    let mut out: HashMap<String, Entry> = HashMap::new();
    for entry in all(conn, Kind::Person)?.into_iter().filter(|e| e.person_id.is_some() && e.visible_to(viewer)) {
        let pid = entry.person_id.clone().unwrap_or_default();
        if out.get(&pid).is_none_or(|held| rank(&entry) > rank(held)) {
            out.insert(pid, entry);
        }
    }
    Ok(out)
}

pub fn clear(conn: &Connection) -> AppResult<()> {
    for table in ["post_experience_segments", "post_experiences", "post_anecdotes", "post_people", "post_memories", "post_forgotten"] {
        conn.execute(&format!("DELETE FROM {table}"), [])?;
    }
    conn.execute("DELETE FROM post_writings WHERE artifact_id IS NULL", [])?;
    Ok(())
}

pub fn retag(conn: &Connection, session: &str, raw: Option<&str>, now: i64) -> AppResult<()> {
    let key = raw.map(speaker_key);
    let name = raw.map(|r| crate::agent::speaker_name(conn, r));
    let speaker = name.as_deref();
    for kind in Kind::ALL {
        conn.execute(&format!("UPDATE {} SET speaker = ?2, speaker_key = ?3, updated_at = ?4 WHERE session_id = ?1", kind.table()), params![session, speaker, key, now])?;
    }
    let label = speaker.map(str::to_string).unwrap_or_else(|| crate::t!("ai.agent.summary.unknown_speaker"));
    conn.execute(
        "UPDATE post_experience_segments SET label = ?2 WHERE is_self = 0 AND experience_id IN (SELECT id FROM post_experiences WHERE session_id = ?1)",
        params![session, label.chars().take(120).collect::<String>()],
    )?;
    Ok(())
}

pub fn sync_artifact(conn: &Connection, artifact_id: &str, now: i64) -> AppResult<()> {
    let row: Option<(Option<String>, Option<String>, String)> = conn.query_row("SELECT session_id, speaker, source FROM artifacts WHERE id = ?1", params![artifact_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).optional()?;
    let Some((session, speaker, source)) = row else { return Ok(()) };
    let source = match source.as_str() {
        "api" => "api",
        "mcp" => "mcp",
        _ => "chat",
    };
    let origin = Origin::raw(conn, session, None, speaker, source, "clone");
    link_artifact(conn, artifact_id, None, &origin, now)?;
    Ok(())
}

pub fn recent_experiences(conn: &Connection, viewer: &Viewer, limit: usize) -> AppResult<Vec<Entry>> {
    let mut args: Vec<rusqlite::types::Value> = Vec::new();
    let mut clause = format!("summary IS NOT NULL AND trim(summary) <> '' AND {}", viewer.sql_clause(&mut args));
    if let Some(session) = &viewer.session {
        args.push(rusqlite::types::Value::Text(session.clone()));
        clause.push_str(&format!(" AND (session_id IS NULL OR session_id <> ?{})", args.len()));
    }
    args.push(rusqlite::types::Value::Integer(limit as i64));
    let sql = format!("{} WHERE {clause} ORDER BY COALESCE(last_message_at, updated_at) DESC LIMIT ?{}", select(Kind::Experience), args.len());
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(args.iter()), map(Kind::Experience))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn met_after(conn: &Connection, viewer: &Viewer) -> AppResult<Vec<Entry>> {
    Ok(all(conn, Kind::Person)?.into_iter().filter(|e| e.person_id.is_none() && e.visible_to(viewer)).collect())
}

#[cfg(test)]
mod tests;
