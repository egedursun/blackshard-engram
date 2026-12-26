use rusqlite::{params, params_from_iter, types::Value as Sql, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use super::{clean_speaker, speaker_key, Author, Viewer};
use crate::error::{AppError, AppResult};
use crate::tools::text::{self, EditError};

pub const CHANGED_EVENT: &str = "artifact://changed";
pub const KINDS: [&str; 6] = ["document", "code", "html", "svg", "slides", "sheet"];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Artifact {
    pub id: String,
    pub session_id: Option<String>,
    pub speaker: Option<String>,
    pub source: String,
    pub kind: String,
    pub language: Option<String>,
    pub title: String,
    pub version: i64,
    pub chars: i64,
    pub lines: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VersionInfo {
    pub version: i64,
    pub op: String,
    pub by_assistant: bool,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Change {
    pub id: String,
    pub version: i64,
    pub session_id: Option<String>,
}

const COLUMNS: &str = "id, session_id, speaker, source, kind, language, title, version, chars, lines, created_at, updated_at";

fn map(r: &rusqlite::Row<'_>) -> rusqlite::Result<Artifact> {
    Ok(Artifact {
        id: r.get(0)?,
        session_id: r.get(1)?,
        speaker: r.get(2)?,
        source: r.get(3)?,
        kind: r.get(4)?,
        language: r.get(5)?,
        title: r.get(6)?,
        version: r.get(7)?,
        chars: r.get(8)?,
        lines: r.get(9)?,
        created_at: r.get(10)?,
        updated_at: r.get(11)?,
    })
}

impl Artifact {
    pub fn key(&self) -> String {
        format!("artifact:{}", self.id)
    }

    pub fn change(&self) -> Change {
        Change { id: self.id.clone(), version: self.version, session_id: self.session_id.clone() }
    }
}

pub fn line_count(text: &str) -> i64 {
    text::line_count(text) as i64
}

fn atomic<T>(conn: &Connection, work: impl FnOnce() -> AppResult<T>) -> AppResult<T> {
    let tx = conn.unchecked_transaction()?;
    let out = work()?;
    tx.commit()?;
    Ok(out)
}

fn pack(text: &str) -> AppResult<Vec<u8>> {
    zstd::encode_all(text.as_bytes(), 3).map_err(|e| AppError::Internal(e.to_string()))
}

fn unpack(blob: &[u8]) -> AppResult<String> {
    let bytes = zstd::decode_all(blob).map_err(|e| AppError::Internal(e.to_string()))?;
    String::from_utf8(bytes).map_err(|e| AppError::Internal(e.to_string()))
}

pub fn kind_of(raw: &str) -> AppResult<String> {
    let kind = raw.trim().to_ascii_lowercase();
    if KINDS.contains(&kind.as_str()) {
        Ok(kind)
    } else {
        Err(AppError::Validation(format!("kind is one of {}.", KINDS.join(", "))))
    }
}

fn title_of(raw: &str) -> AppResult<String> {
    let title: String = raw.split_whitespace().collect::<Vec<_>>().join(" ").chars().filter(|c| !c.is_control()).take(200).collect();
    if title.trim().is_empty() {
        return Err(AppError::Validation("title is required: a short name for what you are writing.".into()));
    }
    Ok(title)
}

fn language_of(raw: Option<&str>) -> Option<String> {
    raw.map(|l| l.trim().to_ascii_lowercase()).filter(|l| !l.is_empty() && l.len() <= 40 && l.chars().all(|c| c.is_ascii_alphanumeric() || "+#-_.".contains(c)))
}

pub fn formats(artifact: &Artifact) -> Vec<&'static str> {
    match artifact.kind.as_str() {
        "slides" => vec!["pptx", "md"],
        "sheet" => vec!["xlsx", "csv"],
        _ => vec![extension(artifact)],
    }
}

pub fn base_name(artifact: &Artifact) -> String {
    let title = without_extension(&artifact.title, &formats(artifact));
    let base: String = title.chars().map(|c| if c.is_alphanumeric() || c == ' ' || c == '-' || c == '_' { c } else { ' ' }).collect();
    let base = base.split_whitespace().collect::<Vec<_>>().join(" ");
    if base.is_empty() { "artifact".to_string() } else { base.chars().take(80).collect() }
}

pub fn without_extension<'a>(title: &'a str, extensions: &[&str]) -> &'a str {
    let lower = title.to_lowercase();
    extensions.iter().find_map(|ext| lower.strip_suffix(&format!(".{}", ext.to_lowercase())).map(|kept| &title[..kept.len()])).filter(|t| !t.trim().is_empty()).unwrap_or(title)
}

pub fn export_bytes(artifact: &Artifact, content: &str, format: &str) -> AppResult<Vec<u8>> {
    let lang = if crate::i18n::current().code() == "tr" { "tr-TR" } else { "en-US" };
    let made = match (artifact.kind.as_str(), format) {
        ("slides", "pptx") => super::deck::pptx(content, &artifact.title, lang),
        ("sheet", "xlsx") => super::sheet::xlsx(content, &artifact.title),
        ("sheet", "csv") => Ok(super::sheet::values_csv(content).into_bytes()),
        (_, f) if formats(artifact).contains(&f) => Ok(content.as_bytes().to_vec()),
        _ => return Err(AppError::Validation(format!("format is one of {}.", formats(artifact).join(", ")))),
    };
    made.map_err(|e| AppError::Internal(e.to_string()))
}

pub fn extension(artifact: &Artifact) -> &'static str {
    match artifact.kind.as_str() {
        "document" | "slides" => "md",
        "sheet" => "csv",
        "html" => "html",
        "svg" => "svg",
        _ => match artifact.language.as_deref().unwrap_or("") {
            "python" | "py" => "py",
            "javascript" | "js" => "js",
            "typescript" | "ts" => "ts",
            "tsx" => "tsx",
            "jsx" => "jsx",
            "rust" | "rs" => "rs",
            "go" | "golang" => "go",
            "java" => "java",
            "kotlin" | "kt" => "kt",
            "swift" => "swift",
            "c" => "c",
            "cpp" | "c++" => "cpp",
            "csharp" | "c#" | "cs" => "cs",
            "ruby" | "rb" => "rb",
            "php" => "php",
            "sql" => "sql",
            "bash" | "sh" | "shell" | "zsh" => "sh",
            "json" => "json",
            "yaml" | "yml" => "yaml",
            "css" => "css",
            "html" => "html",
            "xml" => "xml",
            "toml" => "toml",
            "ini" => "ini",
            "markdown" | "md" => "md",
            "lua" => "lua",
            "dart" => "dart",
            "scala" => "scala",
            "r" => "r",
            "perl" | "pl" => "pl",
            "haskell" | "hs" => "hs",
            "elixir" | "ex" => "ex",
            "erlang" | "erl" => "erl",
            "clojure" | "clj" => "clj",
            "julia" | "jl" => "jl",
            "zig" => "zig",
            "ocaml" | "ml" => "ml",
            "fsharp" | "f#" | "fs" => "fs",
            "groovy" => "groovy",
            "powershell" | "ps1" => "ps1",
            "vue" => "vue",
            "svelte" => "svelte",
            "latex" | "tex" => "tex",
            "objective-c" | "objc" => "m",
            "graphql" | "gql" => "graphql",
            _ => "txt",
        },
    }
}

pub fn files_dir(data: &crate::user_data::UserData) -> std::path::PathBuf {
    crate::chat::chat_dir(data).join("artifacts")
}

pub fn file_of(data: &crate::user_data::UserData, artifact: &Artifact) -> std::path::PathBuf {
    super::stored_file(&files_dir(data), &format!("{}.{}", artifact.id, extension(artifact)))
}

fn owned_by(name: &str, id: &str) -> bool {
    name.strip_prefix(id).is_some_and(|rest| rest.starts_with('.'))
}

pub fn mirror(data: &crate::user_data::UserData, conn: &Connection, id: &str) -> AppResult<()> {
    let dir = files_dir(data);
    let current = get_any(conn, id)?;
    let target = current.as_ref().map(|a| file_of(data, a));
    if let Ok(entries) = std::fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if owned_by(&name, id) && Some(entry.path()) != target {
                let _ = std::fs::remove_file(entry.path());
            }
        }
    }
    if let (Some(artifact), Some(target)) = (current, target) {
        let text = content(conn, &artifact.id, None)?;
        if std::fs::read(&target).ok().as_deref() != Some(text.as_bytes()) {
            std::fs::create_dir_all(&dir)?;
            let partial = target.with_extension("partial");
            std::fs::write(&partial, text.as_bytes())?;
            std::fs::rename(&partial, &target)?;
        }
    }
    Ok(())
}

pub fn mirror_id(data: &crate::user_data::UserData, id: &str) -> AppResult<()> {
    mirror(data, &*data.conn()?, id)
}

pub fn mirror_all(data: &crate::user_data::UserData, conn: &Connection) -> AppResult<()> {
    let ids: Vec<String> = {
        let mut stmt = conn.prepare("SELECT id FROM artifacts")?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
        rows.collect::<Result<_, _>>()?
    };
    if let Ok(entries) = std::fs::read_dir(files_dir(data)) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if !ids.iter().any(|id| owned_by(&name, id)) {
                let _ = std::fs::remove_file(entry.path());
            }
        }
    }
    for id in ids {
        mirror(data, conn, &id)?;
    }
    Ok(())
}

pub fn set_key(conn: &Connection, id: &str, key: Option<&str>) -> AppResult<()> {
    conn.execute("UPDATE artifacts SET key_id = ?2 WHERE id = ?1", params![id, key])?;
    Ok(())
}

pub fn key_of(conn: &Connection, id: &str) -> AppResult<Option<String>> {
    Ok(conn.query_row("SELECT key_id FROM artifacts WHERE id = ?1", params![id.trim().to_ascii_lowercase()], |r| r.get::<_, Option<String>>(0)).optional()?.flatten())
}

pub fn made_by(conn: &Connection, key: &str) -> AppResult<std::collections::HashSet<String>> {
    let mut stmt = conn.prepare("SELECT id FROM artifacts WHERE key_id = ?1")?;
    let rows = stmt.query_map(params![key], |r| r.get::<_, String>(0))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn get_any(conn: &Connection, id: &str) -> AppResult<Option<Artifact>> {
    Ok(conn.query_row(&format!("SELECT {COLUMNS} FROM artifacts WHERE id = ?1"), params![id.trim().to_ascii_lowercase()], map).optional()?)
}

pub fn get(conn: &Connection, viewer: &Viewer, id: &str) -> AppResult<Option<Artifact>> {
    Ok(get_any(conn, id)?.filter(|a| viewer.sees_speaker(a.speaker.as_deref())))
}

fn visible(conn: &Connection, viewer: &Viewer, id: &str) -> AppResult<Artifact> {
    get(conn, viewer, id)?.ok_or_else(|| AppError::Validation(format!("No artifact with id {} exists for you. artifact_list lists yours.", id.trim())))
}

pub fn content(conn: &Connection, id: &str, version: Option<i64>) -> AppResult<String> {
    let blob: Option<Vec<u8>> = match version {
        Some(v) => conn.query_row("SELECT content FROM artifact_versions WHERE artifact_id = ?1 AND version = ?2", params![id, v], |r| r.get(0)).optional()?,
        None => conn
            .query_row("SELECT v.content FROM artifact_versions v JOIN artifacts a ON a.id = v.artifact_id AND a.version = v.version WHERE a.id = ?1", params![id], |r| r.get(0))
            .optional()?,
    };
    unpack(&blob.ok_or_else(|| AppError::Validation("This version doesn't exist.".into()))?)
}

pub fn versions(conn: &Connection, id: &str) -> AppResult<Vec<VersionInfo>> {
    let mut stmt = conn.prepare("SELECT version, op, message_id IS NOT NULL, created_at FROM artifact_versions WHERE artifact_id = ?1 ORDER BY version")?;
    let rows = stmt.query_map(params![id], |r| Ok(VersionInfo { version: r.get(0)?, op: r.get(1)?, by_assistant: r.get(2)?, created_at: r.get(3)? }))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

fn push_version(conn: &Connection, id: &str, text: &str, op: &str, message: Option<&str>, now: i64) -> AppResult<Artifact> {
    let next: i64 = conn.query_row("SELECT COALESCE(MAX(version), 0) + 1 FROM artifact_versions WHERE artifact_id = ?1", params![id], |r| r.get(0))?;
    conn.execute(
        "INSERT INTO artifact_versions (artifact_id, version, content, op, message_id, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![id, next, pack(text)?, op, message, now],
    )?;
    conn.execute(
        "UPDATE artifacts SET version = ?2, chars = ?3, lines = ?4, updated_at = ?5 WHERE id = ?1",
        params![id, next, text.chars().count() as i64, line_count(text), now],
    )?;
    crate::post::sync_artifact(conn, id, now)?;
    get_any(conn, id)?.ok_or_else(|| AppError::Internal(crate::t!("core.agent.not_saved")))
}

pub struct NewArtifact<'a> {
    pub kind: &'a str,
    pub language: Option<&'a str>,
    pub title: &'a str,
    pub content: &'a str,
}

pub fn create(conn: &Connection, author: &Author, new: &NewArtifact<'_>, message: Option<&str>, now: i64) -> AppResult<Artifact> {
    atomic(conn, || create_in(conn, author, new, message, now))
}

fn create_in(conn: &Connection, author: &Author, new: &NewArtifact<'_>, message: Option<&str>, now: i64) -> AppResult<Artifact> {
    let kind = kind_of(new.kind)?;
    let title = title_of(new.title)?;
    let id = crate::chat::store::new_id();
    let speaker = author.speaker.as_deref().and_then(clean_speaker);
    let key = speaker.as_deref().map(speaker_key);
    let session = match &author.session {
        Some(s) if crate::chat::store::get_session(conn, s)?.is_some() => Some(s.clone()),
        _ => None,
    };
    let language = if kind == "code" { language_of(new.language) } else { None };
    conn.execute(
        "INSERT INTO artifacts (id, session_id, speaker, speaker_key, source, kind, language, title, version, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 1, ?9, ?9)",
        params![id, session, speaker, key, author.source.as_str(), kind, language, title, now],
    )?;
    push_version(conn, &id, new.content, "create", message, now)
}

pub fn rewrite(conn: &Connection, viewer: &Viewer, id: &str, new: &NewArtifact<'_>, message: Option<&str>, now: i64) -> AppResult<Artifact> {
    atomic(conn, || {
        let current = visible(conn, viewer, id)?;
        let kind = kind_of(new.kind)?;
        let title = title_of(new.title)?;
        let language = if kind == "code" { language_of(new.language) } else { None };
        conn.execute("UPDATE artifacts SET kind = ?2, language = ?3, title = ?4 WHERE id = ?1", params![current.id, kind, language, title])?;
        push_version(conn, &current.id, new.content, "rewrite", message, now)
    })
}

#[derive(Debug)]
pub struct Replaced {
    pub artifact: Artifact,
    pub first_line: usize,
    pub last_line: usize,
}

fn edit_error(e: EditError, current: &Artifact) -> AppError {
    AppError::Validation(match e {
        EditError::Empty => "old_str is empty; artifact_insert adds text.".into(),
        EditError::NotFound => format!(
            "old_str was not found in \"{}\" (version {}). It matches only text that is exactly the same, including spaces and line breaks; artifact_view shows the lines as they are.",
            current.title, current.version
        ),
        EditError::Ambiguous { count, lines } => format!("old_str appears {count} times (starting on lines {}). Include more surrounding text so it matches only one place.", lines.iter().map(usize::to_string).collect::<Vec<_>>().join(", ")),
        EditError::PastEnd { total } | EditError::OutOfRange { total } => format!("insert_line is past the end; \"{}\" has {total} lines (0 inserts at the beginning).", current.title),
    })
}

pub fn str_replace(conn: &Connection, viewer: &Viewer, id: &str, old: &str, new: &str, message: Option<&str>, now: i64) -> AppResult<Replaced> {
    atomic(conn, || {
        let current = visible(conn, viewer, id)?;
        let done = text::replace(&content(conn, &current.id, None)?, old, new).map_err(|e| edit_error(e, &current))?;
        let artifact = push_version(conn, &current.id, &done.text, "replace", message, now)?;
        Ok(Replaced { artifact, first_line: done.first_line, last_line: done.last_line })
    })
}

pub fn insert(conn: &Connection, viewer: &Viewer, id: &str, after_line: usize, addition: &str, message: Option<&str>, now: i64) -> AppResult<Replaced> {
    atomic(conn, || {
        let current = visible(conn, viewer, id)?;
        let done = text::insert(&content(conn, &current.id, None)?, after_line, addition).map_err(|e| edit_error(e, &current))?;
        let artifact = push_version(conn, &current.id, &done.text, "insert", message, now)?;
        Ok(Replaced { artifact, first_line: done.first_line, last_line: done.last_line })
    })
}

pub fn edit(conn: &Connection, id: &str, text: &str, now: i64) -> AppResult<Artifact> {
    atomic(conn, || {
        let current = get_any(conn, id)?.ok_or_else(|| AppError::Validation(crate::t!("core.artifacts.not_found")))?;
        if content(conn, &current.id, None)? == text {
            return Ok(current);
        }
        push_version(conn, &current.id, text, "edit", None, now)
    })
}

pub fn restore(conn: &Connection, id: &str, version: i64, now: i64) -> AppResult<Artifact> {
    atomic(conn, || {
        let current = get_any(conn, id)?.ok_or_else(|| AppError::Validation(crate::t!("core.artifacts.not_found")))?;
        if version == current.version {
            return Ok(current);
        }
        let text = content(conn, &current.id, Some(version)).map_err(|_| AppError::Validation(crate::t!("core.artifacts.version_missing")))?;
        push_version(conn, &current.id, &text, "restore", None, now)
    })
}

pub fn delete(conn: &Connection, id: &str) -> AppResult<Option<Artifact>> {
    let found = get_any(conn, id)?;
    if let Some(a) = &found {
        conn.execute("DELETE FROM artifacts WHERE id = ?1", params![a.id])?;
    }
    Ok(found)
}

pub fn rollback_messages(conn: &Connection, messages: &[String], now: i64) -> AppResult<Vec<Change>> {
    if messages.is_empty() {
        return Ok(Vec::new());
    }
    atomic(conn, || rollback_in(conn, messages, now))
}

fn rollback_in(conn: &Connection, messages: &[String], now: i64) -> AppResult<Vec<Change>> {
    let mut changes = Vec::new();
    let marks: Vec<String> = (1..=messages.len()).map(|i| format!("?{i}")).collect();
    let touched: Vec<String> = {
        let mut stmt = conn.prepare(&format!("SELECT DISTINCT artifact_id FROM artifact_versions WHERE message_id IN ({})", marks.join(", ")))?;
        let rows = stmt.query_map(params_from_iter(messages.iter()), |r| r.get::<_, String>(0))?;
        rows.collect::<Result<_, _>>()?
    };
    conn.execute(&format!("DELETE FROM artifact_versions WHERE message_id IN ({})", marks.join(", ")), params_from_iter(messages.iter()))?;
    for id in touched {
        let latest: Option<i64> = conn.query_row("SELECT MAX(version) FROM artifact_versions WHERE artifact_id = ?1", params![id], |r| r.get(0))?;
        match latest {
            None => {
                let session: Option<String> = conn.query_row("SELECT session_id FROM artifacts WHERE id = ?1", params![id], |r| r.get(0)).optional()?.flatten();
                conn.execute("DELETE FROM artifacts WHERE id = ?1", params![id])?;
                changes.push(Change { id, version: 0, session_id: session });
            }
            Some(version) => {
                let text = content(conn, &id, Some(version))?;
                conn.execute(
                    "UPDATE artifacts SET version = ?2, chars = ?3, lines = ?4, updated_at = ?5 WHERE id = ?1",
                    params![id, version, text.chars().count() as i64, line_count(&text), now],
                )?;
                if let Some(a) = get_any(conn, &id)? {
                    changes.push(a.change());
                }
            }
        }
    }
    Ok(changes)
}

pub fn retag(conn: &Connection, session: &str, speaker: Option<&str>) -> AppResult<()> {
    let key = speaker.map(speaker_key);
    conn.execute("UPDATE artifacts SET speaker = ?2, speaker_key = ?3 WHERE session_id = ?1", params![session, speaker, key])?;
    conn.execute("UPDATE post_writings SET speaker = ?2, speaker_key = ?3 WHERE artifact_id IN (SELECT id FROM artifacts WHERE session_id = ?1)", params![session, speaker, key])?;
    Ok(())
}

fn folded(text: &str) -> String {
    text.chars().map(super::fold).collect::<String>().to_lowercase()
}

#[derive(Debug, Clone, Default)]
pub struct Filter {
    pub query: Option<String>,
    pub from: Option<i64>,
    pub to: Option<i64>,
    pub limit: Option<usize>,
    pub offset: usize,
}

pub fn list(conn: &Connection, viewer: Option<&Viewer>, filter: &Filter) -> AppResult<(Vec<Artifact>, usize)> {
    let mut args: Vec<Sql> = Vec::new();
    let mut conditions: Vec<String> = Vec::new();
    if let Some(viewer) = viewer {
        conditions.push(viewer.sql_clause(&mut args));
    }
    if let Some(from) = filter.from {
        args.push(Sql::Integer(from));
        conditions.push(format!("updated_at >= ?{}", args.len()));
    }
    if let Some(to) = filter.to {
        args.push(Sql::Integer(to));
        conditions.push(format!("updated_at <= ?{}", args.len()));
    }
    let clause = if conditions.is_empty() { "1".to_string() } else { conditions.join(" AND ") };
    let limit = filter.limit.unwrap_or(usize::MAX).max(1);
    if let Some(query) = filter.query.as_deref().map(folded).filter(|q| !q.trim().is_empty()) {
        let sql = format!("SELECT {COLUMNS} FROM artifacts WHERE {clause} ORDER BY updated_at DESC, id");
        let mut stmt = conn.prepare(&sql)?;
        let all = stmt.query_map(params_from_iter(args.iter()), map)?.collect::<Result<Vec<_>, _>>()?;
        let words: Vec<&str> = query.split_whitespace().collect();
        let mut found = Vec::new();
        for artifact in all {
            let text = format!("{}\n{}", folded(&artifact.title), folded(&content(conn, &artifact.id, None)?));
            if words.iter().all(|w| text.contains(w)) {
                found.push(artifact);
            }
        }
        let total = found.len();
        return Ok((found.into_iter().skip(filter.offset).take(limit).collect(), total));
    }
    let total: i64 = conn.query_row(&format!("SELECT COUNT(*) FROM artifacts WHERE {clause}"), params_from_iter(args.iter()), |r| r.get(0))?;
    let mut page = args.clone();
    page.push(Sql::Integer(i64::try_from(limit).unwrap_or(-1)));
    page.push(Sql::Integer(i64::try_from(filter.offset).unwrap_or(i64::MAX)));
    let sql = format!("SELECT {COLUMNS} FROM artifacts WHERE {clause} ORDER BY updated_at DESC, id LIMIT ?{} OFFSET ?{}", page.len() - 1, page.len());
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params_from_iter(page.iter()), map)?.collect::<Result<Vec<_>, _>>()?;
    Ok((rows, total as usize))
}

pub fn count(conn: &Connection) -> AppResult<i64> {
    Ok(conn.query_row("SELECT COUNT(*) FROM artifacts", [], |r| r.get(0))?)
}

pub fn edited_by_person(conn: &Connection, session: &str) -> AppResult<Vec<(String, String)>> {
    let mut stmt = conn.prepare(
        "SELECT a.id, a.title FROM artifacts a JOIN artifact_versions v ON v.artifact_id = a.id AND v.version = a.version
         WHERE a.session_id = ?1 AND v.op IN ('edit', 'restore')
           AND v.created_at > COALESCE((SELECT MAX(updated_at) FROM chat_messages WHERE session_id = ?1 AND role = 'assistant'), 0)
         ORDER BY a.updated_at",
    )?;
    let rows = stmt.query_map(params![session], |r| Ok((r.get(0)?, r.get(1)?)))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn streaming_message(conn: &Connection, session: &str) -> AppResult<Option<String>> {
    Ok(conn
        .query_row("SELECT id FROM chat_messages WHERE session_id = ?1 AND role = 'assistant' AND status = 'streaming' ORDER BY seq DESC LIMIT 1", params![session], |r| r.get(0))
        .optional()?)
}
