use std::collections::{BTreeMap, HashMap};
use std::path::PathBuf;

use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};

use super::common::blocking;
use crate::agent::{self, artifacts, Kind};
use crate::tools::computer::made;
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::user_data::UserData;

const CATEGORIES: [&str; 7] = ["documents", "code", "images", "audio", "videos", "packages", "other"];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveItem {
    pub id: String,
    pub speaker_name: Option<String>,
    pub sent_by_you: bool,
    pub side: String,
    pub category: String,
    pub kind: String,
    pub title: String,
    pub mime: Option<String>,
    pub bytes: i64,
    pub chars: i64,
    pub duration_ms: Option<i64>,
    pub heard: Option<String>,
    pub speaker: Option<String>,
    pub source: String,
    pub session_id: Option<String>,
    pub session_title: Option<String>,
    pub path: Option<String>,
    pub language: Option<String>,
    pub version: Option<i64>,
    pub lines: Option<i64>,
    pub files: Option<i64>,
    pub excerpt: Option<String>,
    pub head: Option<String>,
    pub svg: Option<String>,
    pub thumb: Option<String>,
    pub text_only: bool,
    pub prompt: Option<String>,
    pub seed: Option<i64>,
    pub reason: Option<String>,
    pub width: Option<i64>,
    pub height: Option<i64>,
    pub written: bool,
    pub missing: bool,
    pub song: Option<SongDetails>,
    pub created_at: i64,
    pub updated_at: i64,
    #[serde(skip)]
    search: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SongDetails {
    pub style: String,
    pub lyrics: Option<String>,
    pub voice: String,
    pub about: Option<String>,
    pub bpm: Option<i64>,
    pub keyscale: Option<String>,
    pub timesignature: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveQuery {
    pub side: String,
    pub category: Option<String>,
    pub query: Option<String>,
    pub sort: Option<String>,
    pub speaker: Option<String>,
    pub unnamed: Option<bool>,
    pub source: Option<String>,
    pub offset: usize,
    pub limit: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchivePage {
    pub items: Vec<ArchiveItem>,
    pub total: usize,
    pub offset: usize,
    pub counts: BTreeMap<String, BTreeMap<String, usize>>,
    pub speakers: Vec<String>,
    pub names: BTreeMap<String, String>,
    pub sources: Vec<String>,
    pub listening: usize,
}

fn fold(text: &str) -> String {
    text.chars().map(agent::fold).collect()
}

fn excerpt(text: &str) -> Option<String> {
    let flat: String = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let cut: String = flat.chars().take(220).collect();
    (!cut.is_empty()).then(|| if flat.chars().count() > 220 { format!("{cut}…") } else { cut })
}

const HEAD_LINES: usize = 10;
const HEAD_LINE_CHARS: usize = 120;
const HEAD_BYTES: u64 = 4096;

fn head_of(text: &str) -> Option<String> {
    let lines: Vec<String> = text.trim_end_matches('\u{FFFD}').lines().map(str::trim_end).skip_while(|l| l.trim().is_empty()).take(HEAD_LINES).map(|l| l.chars().take(HEAD_LINE_CHARS).collect::<String>()).collect();
    let joined = lines.join("\n");
    let kept = joined.trim_end();
    (!kept.is_empty()).then(|| kept.to_string())
}

fn file_head(path: &std::path::Path) -> Option<String> {
    use std::io::Read;
    let mut buf = Vec::new();
    std::fs::File::open(path).ok()?.take(HEAD_BYTES).read_to_end(&mut buf).ok()?;
    if buf.contains(&0) {
        return None;
    }
    head_of(&String::from_utf8_lossy(&buf))
}

fn plain_text_name(name: &str) -> bool {
    !matches!(crate::extract::kind_of(name), Some(crate::extract::SourceKind::Document))
}

fn fill_head(data: &UserData, conn: Option<&Connection>, item: &mut ArchiveItem) {
    if item.head.is_some() || item.missing || !matches!(item.category.as_str(), "documents" | "code") || matches!(item.kind.as_str(), "folder" | "package" | "slides") {
        return;
    }
    let readable = plain_text_name(&item.title);
    let original = || if readable { item.path.as_deref().and_then(|p| file_head(std::path::Path::new(p))) } else { None };
    let head = if item.side == "sent" {
        file_head(&agent::dir(data).join(format!("{}.txt", item.id))).or_else(original)
    } else if item.version.is_some() {
        conn.and_then(|c| artifacts::content(c, &item.id, None).ok()).and_then(|text| head_of(&text.chars().take(HEAD_BYTES as usize).collect::<String>()))
    } else {
        original()
    };
    item.head = head;
}

fn sent_category(kind: Kind, name: &str) -> &'static str {
    match kind {
        Kind::Document | Kind::File if crate::extract::kind_of(name) == Some(crate::extract::SourceKind::Code) => "code",
        Kind::Document => "documents",
        Kind::Image => "images",
        Kind::Audio => "audio",
        Kind::Video => "videos",
        Kind::Package => "packages",
        _ => "other",
    }
}

fn made_category(kind: &str) -> &'static str {
    match kind {
        "document" | "slides" | "sheet" => "documents",
        "code" | "html" => "code",
        "svg" | "drawing" => "images",
        "song" => "audio",
        _ => "other",
    }
}

fn session_titles(conn: &Connection) -> AppResult<HashMap<String, String>> {
    let mut stmt = conn.prepare("SELECT id, title FROM chat_sessions")?;
    let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

fn transcript_text(content: &str) -> String {
    content.lines().filter_map(|l| l.split_once("]: ").map(|(_, said)| said).or_else(|| l.split_once(": ").filter(|(head, _)| head.starts_with('[')).map(|(_, said)| said))).collect::<Vec<_>>().join(" ")
}

fn received_from(conn: &Connection) -> HashMap<String, (String, bool)> {
    let sql = "SELECT json_extract(a.value, '$.id'), t.peer, m.role = 'user' FROM chat_messages m JOIN collective_threads t ON t.session_id = m.session_id AND t.kind = 'h2a' JOIN json_each(m.content, '$.attachments') a
               UNION SELECT json_extract(a.value, '$.id'), json_extract(m.content, '$.origin.peer'), 0 FROM chat_messages m JOIN json_each(m.content, '$.attachments') a WHERE m.role = 'user' AND json_extract(m.content, '$.origin.kind') = 'collective_reply'";
    let Ok(mut stmt) = conn.prepare(sql) else { return HashMap::new() };
    let Ok(rows) = stmt.query_map([], |r| Ok((r.get::<_, Option<String>>(0)?, r.get::<_, Option<String>>(1)?, r.get::<_, bool>(2)?))) else { return HashMap::new() };
    rows.flatten().filter_map(|(id, peer, mine)| Some((id?, (peer?, mine)))).collect()
}

fn sent_items(data: &UserData, conn: &Connection, titles: &HashMap<String, String>) -> AppResult<Vec<ArchiveItem>> {
    let records = agent::all(conn, &Kind::FILES)?;
    Ok(records
        .into_iter()
        .map(|r| {
            let path = agent::original_path(data, &r);
            let said = if r.kind.heard() && r.heard.as_deref() == Some("ready") { transcript_text(&r.content) } else { String::new() };
            let inside: Vec<&str> = if r.kind == Kind::Package { r.content.lines().skip(1).collect() } else { Vec::new() };
            let body = match r.kind {
                Kind::Audio | Kind::Video => said.clone(),
                Kind::Package => inside.join("\n"),
                _ => String::new(),
            };
            let session_title = r.session_id.as_ref().and_then(|s| titles.get(s)).cloned();
            let search = fold(&[r.title.as_deref().unwrap_or(""), r.speaker.as_deref().unwrap_or(""), session_title.as_deref().unwrap_or(""), r.mime.as_deref().unwrap_or(""), &body].join("\n"));
            ArchiveItem {
                speaker_name: None,
                sent_by_you: false,
                id: r.id.clone(),
                side: "sent".into(),
                category: sent_category(r.kind, r.original_name.as_deref().or(r.title.as_deref()).unwrap_or("")).into(),
                kind: r.kind.as_str().into(),
                title: r.title.clone().unwrap_or_default(),
                mime: r.mime.clone(),
                bytes: r.byte_size,
                chars: r.chars,
                duration_ms: r.duration_ms,
                heard: r.heard.clone(),
                speaker: r.speaker.clone(),
                source: r.source.clone(),
                session_id: r.session_id.clone(),
                session_title,
                path: path.map(|p| p.to_string_lossy().into_owned()),
                language: None,
                version: None,
                lines: None,
                files: (r.kind == Kind::Package).then_some(inside.len() as i64),
                excerpt: excerpt(&said),
                head: None,
                svg: None,
                thumb: (r.kind == Kind::Image).then(|| agent::file_path(data, &r)).flatten().map(|p| p.to_string_lossy().into_owned()),
                text_only: r.kind == Kind::Document && r.original_name.is_none(),
                prompt: None,
                seed: None,
                reason: None,
                width: None,
                height: None,
                written: false,
                missing: false,
                song: None,
                created_at: r.created_at,
                updated_at: r.updated_at,
                search,
            }
        })
        .collect())
}

fn drawing_items(data: &UserData, conn: &Connection, titles: &HashMap<String, String>) -> AppResult<Vec<ArchiveItem>> {
    Ok(agent::drawings::all(conn)?
        .into_iter()
        .map(|d| {
            let session_title = d.session_id.as_ref().and_then(|s| titles.get(s)).cloned();
            let path = agent::drawings::file_path(data, &d).to_string_lossy().into_owned();
            let search = fold(&[d.title.as_str(), d.depicts.as_deref().unwrap_or(""), &d.prompt, d.speaker.as_deref().unwrap_or(""), session_title.as_deref().unwrap_or("")].join("\n"));
            ArchiveItem {
                speaker_name: None,
                sent_by_you: false,
                id: d.id.clone(),
                side: "made".into(),
                category: made_category("drawing").into(),
                kind: "drawing".into(),
                title: d.title.clone(),
                mime: Some("image/png".into()),
                bytes: d.byte_size,
                chars: 0,
                duration_ms: None,
                heard: None,
                speaker: d.speaker.clone(),
                source: d.source.clone(),
                session_id: d.session_id.clone(),
                session_title,
                path: Some(path.clone()),
                language: None,
                version: None,
                lines: None,
                files: None,
                excerpt: d.depicts.clone(),
                head: None,
                svg: None,
                thumb: Some(path),
                text_only: false,
                prompt: Some(d.prompt.clone()),
                seed: Some(d.seed),
                reason: Some(d.reason.clone()),
                width: Some(d.width),
                height: Some(d.height),
                written: false,
                missing: false,
                song: None,
                created_at: d.created_at,
                updated_at: d.created_at,
                search,
            }
        })
        .collect())
}

fn song_items(data: &UserData, conn: &Connection, titles: &HashMap<String, String>) -> AppResult<Vec<ArchiveItem>> {
    Ok(agent::songs::all(conn)?
        .into_iter()
        .map(|s| {
            let session_title = s.session_id.as_ref().and_then(|id| titles.get(id)).cloned();
            let path = agent::songs::file_path(data, &s);
            let missing = !path.is_file();
            let search = fold(&[s.title.as_str(), s.about.as_deref().unwrap_or(""), s.lyrics.as_deref().unwrap_or(""), &s.style, s.speaker.as_deref().unwrap_or(""), session_title.as_deref().unwrap_or("")].join("\n"));
            ArchiveItem {
                speaker_name: None,
                sent_by_you: false,
                id: s.id.clone(),
                side: "made".into(),
                category: made_category("song").into(),
                kind: "song".into(),
                title: s.title.clone(),
                mime: Some("audio/mpeg".into()),
                bytes: s.byte_size,
                chars: s.lyrics.as_deref().map(|l| l.chars().count() as i64).unwrap_or(0),
                duration_ms: Some(s.duration_ms),
                heard: None,
                speaker: s.speaker.clone(),
                source: s.source.clone(),
                session_id: s.session_id.clone(),
                session_title,
                path: Some(path.to_string_lossy().into_owned()),
                language: s.language.clone(),
                version: None,
                lines: None,
                files: None,
                excerpt: s.about.clone().or_else(|| s.lyrics.as_deref().and_then(|l| excerpt(&l.lines().filter(|line| !line.trim_start().starts_with('[')).collect::<Vec<_>>().join(" ")))),
                head: None,
                svg: None,
                thumb: None,
                text_only: false,
                prompt: Some(s.style.clone()),
                seed: Some(s.seed),
                reason: Some(s.reason.clone()),
                width: None,
                height: None,
                written: false,
                missing,
                song: Some(SongDetails { style: s.style.clone(), lyrics: s.lyrics.clone(), voice: s.voice.clone(), about: s.about.clone(), bpm: s.bpm, keyscale: s.keyscale.clone(), timesignature: s.timesignature.clone() }),
                created_at: s.created_at,
                updated_at: s.created_at,
                search,
            }
        })
        .collect())
}

fn made_items(data: &UserData, conn: &Connection, titles: &HashMap<String, String>, deep: bool) -> AppResult<Vec<ArchiveItem>> {
    let (list, _) = artifacts::list(conn, None, &artifacts::Filter::default())?;
    let mut drawn = drawing_items(data, conn, titles)?;
    let mut written: Vec<ArchiveItem> = list.into_iter()
        .map(|a| {
            let body = if deep || a.kind == "svg" { artifacts::content(conn, &a.id, None)? } else { String::new() };
            let session_title = a.session_id.as_ref().and_then(|s| titles.get(s)).cloned();
            let search = fold(&[a.title.as_str(), a.speaker.as_deref().unwrap_or(""), session_title.as_deref().unwrap_or(""), a.language.as_deref().unwrap_or(""), &body].join("\n"));
            Ok(ArchiveItem {
                speaker_name: None,
                sent_by_you: false,
                id: a.id.clone(),
                side: "made".into(),
                category: made_category(&a.kind).into(),
                kind: a.kind.clone(),
                title: a.title.clone(),
                mime: None,
                bytes: a.chars,
                chars: a.chars,
                duration_ms: None,
                heard: None,
                speaker: a.speaker.clone(),
                source: a.source.clone(),
                session_id: a.session_id.clone(),
                session_title,
                path: Some(artifacts::file_of(data, &a).to_string_lossy().into_owned()),
                language: a.language.clone(),
                version: Some(a.version),
                lines: Some(a.lines),
                files: None,
                excerpt: None,
                head: None,
                svg: (a.kind == "svg").then(|| body.clone()),
                thumb: None,
                text_only: false,
                prompt: None,
                seed: None,
                reason: None,
                width: None,
                height: None,
                written: false,
                missing: false,
                song: None,
                created_at: a.created_at,
                updated_at: a.updated_at,
                search,
            })
        })
        .collect::<AppResult<_>>()?;
    written.append(&mut drawn);
    written.append(&mut song_items(data, conn, titles)?);
    written.append(&mut file_items(conn, titles, deep)?);
    Ok(written)
}

const IMAGE_EXTENSIONS: [&str; 12] = ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "heic", "heif", "tif", "tiff", "avif"];

fn file_kind(path: &std::path::Path) -> (&'static str, Kind) {
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    if path.is_dir() {
        return ("folder", Kind::File);
    }
    if IMAGE_EXTENSIONS.contains(&crate::chat::files::extension(&name).as_str()) {
        return ("image", Kind::Image);
    }
    if let Some(kind) = crate::chat::files::kind_of(&name) {
        return (kind.as_str(), kind);
    }
    match crate::chat::files::kept_kind(&name) {
        Kind::Package => ("package", Kind::Package),
        _ if crate::extract::kind_of(&name).is_some() => ("document", Kind::Document),
        _ => ("file", Kind::File),
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveEntry {
    pub path: String,
    pub bytes: Option<i64>,
}

fn folder_entries(root: &std::path::Path) -> Vec<ArchiveEntry> {
    let mut entries = Vec::new();
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        let Ok(read) = std::fs::read_dir(&dir) else { continue };
        for entry in read.flatten() {
            if entry.file_name().to_string_lossy().starts_with('.') {
                continue;
            }
            let p = entry.path();
            let Ok(kind) = entry.file_type() else { continue };
            if kind.is_dir() {
                stack.push(p);
            } else if let Ok(rel) = p.strip_prefix(root) {
                let bytes = entry.metadata().ok().map(|m| m.len() as i64);
                entries.push(ArchiveEntry { path: rel.to_string_lossy().replace('\\', "/"), bytes });
            }
        }
    }
    entries.sort_by(|a, b| a.path.cmp(&b.path));
    entries
}

fn file_text(path: &std::path::Path) -> AppResult<String> {
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let bytes = std::fs::read(path)?;
    if crate::extract::kind_of(&name).is_some() {
        return Ok(crate::extract::extract(&name, &bytes)?.text);
    }
    if bytes.iter().take(8000).any(|b| *b == 0) {
        return Err(AppError::Validation(crate::t!("core.archive.not_text")));
    }
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

fn written_text(path: &std::path::Path) -> AppResult<String> {
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    if path.is_dir() {
        return Ok(std::iter::once(name).chain(folder_entries(path).into_iter().map(|e| e.path)).collect::<Vec<_>>().join("\n"));
    }
    if file_kind(path).0 == "package" {
        return Ok(std::iter::once(name).chain(crate::chat::files::package_entries(path)).collect::<Vec<_>>().join("\n"));
    }
    file_text(path)
}

pub fn entries(data: &UserData, id: &str) -> AppResult<Vec<ArchiveEntry>> {
    let conn = data.conn()?;
    if let Some(file) = made::get(&conn, id)? {
        let path = PathBuf::from(&file.path);
        if path.is_dir() {
            return Ok(folder_entries(&path));
        }
        if !path.exists() {
            return Err(AppError::Validation(crate::t!("core.archive.file_missing")));
        }
        return Ok(crate::chat::files::package_entries(&path).into_iter().map(|path| ArchiveEntry { path, bytes: None }).collect());
    }
    let record = agent::get_any(&conn, id)?.filter(|r| r.kind == Kind::Package).ok_or_else(|| AppError::Validation(crate::t!("core.agent.not_found")))?;
    Ok(record.content.lines().skip(1).filter(|l| !l.is_empty()).map(|l| ArchiveEntry { path: l.to_string(), bytes: None }).collect())
}

fn entry_path(data: &UserData, id: &str, rel: &str) -> AppResult<PathBuf> {
    let file = made::get(&*data.conn()?, id)?.ok_or_else(|| AppError::Validation(crate::t!("core.agent.not_found")))?;
    join_inside(std::path::Path::new(&file.path), rel)
}

fn join_inside(root: &std::path::Path, rel: &str) -> AppResult<PathBuf> {
    let inner = std::path::Path::new(rel);
    if inner.is_absolute() || inner.components().any(|c| !matches!(c, std::path::Component::Normal(_))) {
        return Err(AppError::Validation(crate::t!("core.archive.outside")));
    }
    let real = std::fs::canonicalize(root.join(inner)).map_err(|_| AppError::Validation(crate::t!("core.archive.file_missing")))?;
    if !real.starts_with(std::fs::canonicalize(root)?) {
        return Err(AppError::Validation(crate::t!("core.archive.outside")));
    }
    Ok(real)
}

fn file_items(conn: &Connection, titles: &HashMap<String, String>, deep: bool) -> AppResult<Vec<ArchiveItem>> {
    Ok(made::all(conn)?
        .into_iter()
        .map(|f| {
            let path = PathBuf::from(&f.path);
            let meta = std::fs::metadata(&path).ok();
            let (kind, sort) = file_kind(&path);
            let title = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| f.path.clone());
            let session_title = f.session_id.as_ref().and_then(|s| titles.get(s)).cloned();
            let body = if deep && kind == "document" && meta.is_some() { written_text(&path).unwrap_or_default() } else { String::new() };
            let search = fold(&[title.as_str(), f.path.as_str(), f.speaker.as_deref().unwrap_or(""), session_title.as_deref().unwrap_or(""), &body].join("\n"));
            ArchiveItem {
                speaker_name: None,
                sent_by_you: false,
                id: f.id.clone(),
                side: "made".into(),
                category: if kind == "folder" { "other".into() } else { sent_category(sort, &title).into() },
                kind: kind.into(),
                mime: (kind != "folder").then(|| crate::chat::files::mime_of(&title).to_string()),
                bytes: meta.as_ref().filter(|m| m.is_file()).map(|m| m.len() as i64).unwrap_or(0),
                chars: 0,
                duration_ms: None,
                heard: None,
                speaker: f.speaker.clone(),
                source: f.source.clone(),
                session_id: f.session_id.clone(),
                session_title,
                thumb: (kind == "image" && meta.is_some()).then(|| f.path.clone()),
                path: Some(f.path.clone()),
                language: None,
                version: None,
                lines: None,
                files: None,
                excerpt: None,
                head: None,
                svg: None,
                text_only: false,
                prompt: None,
                seed: None,
                reason: Some(f.how.clone()),
                width: None,
                height: None,
                written: true,
                missing: meta.is_none(),
                song: None,
                title,
                created_at: f.created_at,
                updated_at: f.updated_at,
                search,
            }
        })
        .collect())
}

fn tally(items: &[ArchiveItem]) -> BTreeMap<String, usize> {
    let mut out: BTreeMap<String, usize> = CATEGORIES.iter().map(|c| (c.to_string(), 0)).collect();
    out.insert("all".into(), items.len());
    for item in items {
        *out.entry(item.category.clone()).or_default() += 1;
    }
    out
}

fn sort(items: &mut [ArchiveItem], how: &str) {
    match how {
        "oldest" => items.sort_by(|a, b| a.created_at.cmp(&b.created_at).then_with(|| a.id.cmp(&b.id))),
        "name" => items.sort_by(|a, b| fold(&a.title).cmp(&fold(&b.title)).then_with(|| b.created_at.cmp(&a.created_at))),
        "largest" => items.sort_by(|a, b| b.bytes.cmp(&a.bytes).then_with(|| b.created_at.cmp(&a.created_at))),
        "updated" => items.sort_by(|a, b| b.updated_at.cmp(&a.updated_at).then_with(|| a.id.cmp(&b.id))),
        _ => items.sort_by(|a, b| b.created_at.cmp(&a.created_at).then_with(|| a.id.cmp(&b.id))),
    }
}

pub fn page(data: &UserData, q: &ArchiveQuery) -> AppResult<ArchivePage> {
    let conn = data.conn()?;
    let titles = session_titles(&conn)?;
    let needle = fold(q.query.as_deref().unwrap_or("").trim());
    let deep = !needle.is_empty();
    let mut sent = sent_items(data, &conn, &titles)?;
    let senders = received_from(&conn);
    for item in sent.iter_mut().filter(|i| i.speaker.is_none()) {
        if let Some((peer, mine)) = senders.get(&item.id) {
            item.speaker = Some(peer.clone());
            item.sent_by_you = *mine;
        }
    }
    let made = made_items(data, &conn, &titles, deep)?;
    drop(conn);
    if deep && q.side != "made" {
        let dir = agent::dir(data);
        for item in sent.iter_mut().filter(|i| i.kind == "document") {
            if let Ok(text) = std::fs::read_to_string(dir.join(format!("{}.txt", item.id))) {
                item.search.push('\n');
                item.search.push_str(&fold(&text));
            }
        }
    }
    let listening = sent.iter().filter(|i| i.heard.as_deref() == Some("pending")).count();
    let side = if q.side == "made" { "made" } else { "sent" };
    let mut pool = if side == "made" { made.clone() } else { sent.clone() };
    let mut speakers: Vec<String> = pool.iter().filter_map(|i| i.speaker.clone()).collect::<std::collections::BTreeSet<_>>().into_iter().collect();
    let names: BTreeMap<String, String> = data.conn().map(|conn| speakers.iter().filter(|s| crate::agent::is_engram_id(s)).map(|s| (s.clone(), crate::agent::speaker_name(&conn, s))).filter(|(s, n)| n != s).collect()).unwrap_or_default();
    speakers.sort_by_key(|s| fold(names.get(s).unwrap_or(s)));
    let sources: Vec<String> = pool.iter().map(|i| i.source.clone()).collect::<std::collections::BTreeSet<_>>().into_iter().collect();
    if q.unnamed == Some(true) {
        pool.retain(|i| i.speaker.is_none());
    } else if let Some(speaker) = q.speaker.as_deref().filter(|s| !s.is_empty()) {
        let key = agent::speaker_key(speaker);
        pool.retain(|i| i.speaker.as_deref().map(agent::speaker_key).as_deref() == Some(key.as_str()));
    }
    if let Some(source) = q.source.as_deref().filter(|s| !s.is_empty()) {
        pool.retain(|i| i.source == source);
    }
    if deep {
        let words: Vec<&str> = needle.split_whitespace().collect();
        pool.retain(|i| words.iter().all(|w| i.search.contains(w)));
    }
    let mut counts = BTreeMap::new();
    counts.insert("sent".to_string(), tally(&sent));
    counts.insert("made".to_string(), tally(&made));
    counts.insert("shown".to_string(), tally(&pool));
    if let Some(category) = q.category.as_deref().filter(|c| *c != "all" && !c.is_empty()) {
        pool.retain(|i| i.category == category);
    }
    sort(&mut pool, q.sort.as_deref().unwrap_or("newest"));
    let total = pool.len();
    let limit = q.limit.clamp(1, 200);
    let offset = if total > 0 && q.offset >= total { (total - 1) / limit * limit } else { q.offset };
    let conn = data.conn().ok();
    let items = pool.into_iter().skip(offset).take(limit).map(|mut i: ArchiveItem| {
        i.speaker_name = i.speaker.as_ref().and_then(|s| names.get(s).cloned());
        fill_head(data, conn.as_deref(), &mut i);
        i
    }).collect();
    Ok(ArchivePage { items, total, offset, counts, speakers, names, sources, listening })
}

pub fn item(data: &UserData, id: &str) -> AppResult<Option<ArchiveItem>> {
    let conn = data.conn()?;
    Ok(found_item(data, &conn, id)?.map(|mut i| {
        if let Some(raw) = i.speaker.as_deref().filter(|s| crate::agent::is_engram_id(s)) {
            let name = crate::agent::speaker_name(&conn, raw);
            if name != raw {
                i.speaker_name = Some(name);
            }
        }
        i
    }))
}

fn found_item(data: &UserData, conn: &rusqlite::Connection, id: &str) -> AppResult<Option<ArchiveItem>> {
    let titles = session_titles(conn)?;
    if made::get(conn, id)?.is_some() {
        return Ok(file_items(conn, &titles, false)?.into_iter().find(|i| i.id == id));
    }
    if agent::drawings::get_any(conn, id)?.is_some() {
        return Ok(drawing_items(data, conn, &titles)?.into_iter().find(|i| i.id == id));
    }
    if agent::songs::get_any(conn, id)?.is_some() {
        return Ok(song_items(data, conn, &titles)?.into_iter().find(|i| i.id == id));
    }
    if let Some(found) = sent_items(data, conn, &titles)?.into_iter().find(|i| i.id == id) {
        return Ok(Some(found));
    }
    Ok(made_items(data, conn, &titles, false)?.into_iter().find(|i| i.id == id))
}

fn sent_record(data: &UserData, id: &str) -> AppResult<(agent::Record, PathBuf)> {
    let record = agent::get_any(&*data.conn()?, id)?.filter(|r| r.kind.has_file()).ok_or_else(|| AppError::Validation(crate::t!("core.agent.not_found")))?;
    let path = agent::original_path(data, &record).filter(|p| p.is_file()).ok_or_else(|| AppError::Validation(crate::t!("core.archive.file_missing")))?;
    Ok((record, path))
}

fn valid(id: &str) -> AppResult<()> {
    if crate::chat::store::is_id(id) {
        Ok(())
    } else {
        Err(AppError::Validation(crate::t!("core.agent.not_found")))
    }
}

fn expose<R: tauri::Runtime>(app: &AppHandle<R>, items: &[&ArchiveItem]) {
    use tauri::Manager;
    let scope = app.asset_protocol_scope();
    for item in items.iter().filter(|i| i.written && !i.missing) {
        let Some(path) = item.path.as_deref().map(std::path::Path::new) else { continue };
        let _ = if path.is_dir() { scope.allow_directory(path, true) } else { scope.allow_file(path) };
    }
}

#[crate::command]
pub async fn archive_unmoved(state: State<'_, AppState>) -> AppResult<crate::chat::Unmoved> {
    let tenant = state.active_data()?;
    blocking(move || crate::chat::unmoved(&tenant)).await
}

#[crate::command]
pub async fn archive_list<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, query: ArchiveQuery) -> AppResult<ArchivePage> {
    let tenant = state.active_data()?;
    let page = blocking(move || page(&tenant, &query)).await?;
    expose(&app, &page.items.iter().collect::<Vec<_>>());
    Ok(page)
}

#[crate::command]
pub async fn archive_item<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, id: String) -> AppResult<Option<ArchiveItem>> {
    valid(&id)?;
    let tenant = state.active_data()?;
    let found = blocking(move || item(&tenant, &id)).await?;
    if let Some(found) = &found {
        expose(&app, &[found]);
    }
    Ok(found)
}

#[crate::command]
pub async fn archive_text(state: State<'_, AppState>, id: String) -> AppResult<String> {
    valid(&id)?;
    let tenant = state.active_data()?;
    blocking(move || {
        if let Some(file) = made::get(&*tenant.conn()?, &id)? {
            let path = PathBuf::from(&file.path);
            if !path.exists() {
                return Err(AppError::Validation(crate::t!("core.archive.file_missing")));
            }
            return written_text(&path);
        }
        let (record, _) = sent_record(&tenant, &id)?;
        match record.kind {
            Kind::Document => agent::document_text(&tenant, &record),
            _ => Ok(record.content),
        }
    })
    .await
}

fn copy_name(record: &agent::Record, source: &std::path::Path) -> String {
    let name = record.title.clone().filter(|t| !t.trim().is_empty()).unwrap_or_else(|| source.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default());
    let clean: String = name.chars().map(|c| if matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') || c.is_control() { ' ' } else { c }).collect();
    let clean = clean.trim().to_string();
    let replaced = match record.kind {
        _ if record.original_name.is_some() => None,
        Kind::Document => Some("txt"),
        Kind::Image => Some("jpg"),
        _ => None,
    };
    let Some(ext) = replaced else { return clean };
    let stem = std::path::Path::new(&clean).file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or(clean);
    format!("{stem}.{ext}")
}

#[crate::command]
pub async fn archive_save_copy(app: AppHandle, state: State<'_, AppState>, id: String) -> AppResult<Option<String>> {
    valid(&id)?;
    let tenant = state.active_data()?;
    let data = std::sync::Arc::clone(&tenant);
    let drawn_id = id.clone();
    let drawn = blocking(move || Ok(agent::drawings::get_any(&*data.conn()?, &drawn_id)?.map(|d| (d.title.clone(), agent::drawings::file_path(&data, &d))))).await?;
    let data = std::sync::Arc::clone(&tenant);
    let sung_id = id.clone();
    let sung = blocking(move || Ok(agent::songs::get_any(&*data.conn()?, &sung_id)?.map(|s| (s.title.clone(), agent::songs::file_path(&data, &s))))).await?;
    let made = drawn.map(|(title, source)| (title, source, "png", "PNG")).or(sung.map(|(title, source)| (title, source, "mp3", "MP3")));
    if let Some((title, source, ext, label)) = made {
        let name: String = format!("{}.{ext}", title.chars().map(|c| if matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') || c.is_control() { ' ' } else { c }).collect::<String>().trim());
        let Some(target) = crate::commands::save_target(&app, name, Some((label.to_string(), vec![ext]))).await? else { return Ok(None) };
        let written = target.clone();
        blocking(move || Ok(std::fs::copy(&source, &written).map(|_| ())?)).await?;
        return Ok(Some(target.to_string_lossy().into_owned()));
    }
    let data = std::sync::Arc::clone(&tenant);
    let file_id = id.clone();
    let file = blocking(move || made::get(&*data.conn()?, &file_id)).await?;
    if let Some(file) = file {
        let source = PathBuf::from(&file.path);
        if !source.is_file() {
            return Err(AppError::Validation(crate::t!("core.archive.file_missing")));
        }
        let name = source.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let Some(target) = crate::commands::save_target(&app, name, None).await? else { return Ok(None) };
        let written = target.clone();
        blocking(move || Ok(std::fs::copy(&source, &written).map(|_| ())?)).await?;
        return Ok(Some(target.to_string_lossy().into_owned()));
    }
    let data = std::sync::Arc::clone(&tenant);
    let (record, source) = blocking(move || sent_record(&data, &id)).await?;
    let name = copy_name(&record, &source);
    let Some(target) = crate::commands::save_target(&app, name, None).await? else { return Ok(None) };
    let written = target.clone();
    blocking(move || {
        if record.kind == Kind::Document && record.original_name.is_none() {
            std::fs::write(&written, agent::document_text(&tenant, &record)?)?;
        } else {
            std::fs::copy(&source, &written)?;
        }
        Ok(())
    })
    .await?;
    Ok(Some(target.to_string_lossy().into_owned()))
}

#[crate::command]
pub async fn archive_drawing_delete<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, id: String) -> AppResult<()> {
    
    valid(&id)?;
    let tenant = state.active_data()?;
    let removed = blocking(move || agent::drawings::remove(&tenant, &*tenant.conn()?, &id)).await?;
    if let Some(d) = removed {
        state.search.agent_changed();
        crate::alerts::emit_active(&app, agent::drawings::CHANGED_EVENT, serde_json::json!({ "id": d.id, "sessionId": d.session_id, "messageId": d.message_id }));
        crate::alerts::emit_active(&app, agent::CHANGED_EVENT, ());
    }
    Ok(())
}

#[crate::command]
pub async fn archive_song_delete<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, id: String) -> AppResult<()> {
    
    valid(&id)?;
    let tenant = state.active_data()?;
    let removed = blocking(move || agent::songs::remove(&tenant, &*tenant.conn()?, &id)).await?;
    if let Some(s) = removed {
        crate::alerts::emit_active(&app, agent::songs::CHANGED_EVENT, serde_json::json!({ "id": s.id, "sessionId": s.session_id, "messageId": s.message_id }));
        crate::alerts::emit_active(&app, agent::CHANGED_EVENT, ());
    }
    Ok(())
}

#[crate::command]
pub async fn archive_entries(state: State<'_, AppState>, id: String) -> AppResult<Vec<ArchiveEntry>> {
    valid(&id)?;
    let tenant = state.active_data()?;
    blocking(move || entries(&tenant, &id)).await
}

#[crate::command]
pub async fn archive_entry_text(state: State<'_, AppState>, id: String, path: String) -> AppResult<String> {
    valid(&id)?;
    let tenant = state.active_data()?;
    blocking(move || file_text(&entry_path(&tenant, &id, &path)?)).await
}

#[crate::command]
pub async fn archive_entry_reveal(app: AppHandle, state: State<'_, AppState>, id: String, path: String) -> AppResult<()> {
    use tauri_plugin_opener::OpenerExt;
    valid(&id)?;
    let tenant = state.active_data()?;
    let target = blocking(move || entry_path(&tenant, &id, &path)).await?;
    app.opener().reveal_item_in_dir(&target).map_err(|e| AppError::Internal(e.to_string()))
}

pub(crate) async fn forget_file<R: tauri::Runtime>(app: &AppHandle<R>, tenant: std::sync::Arc<UserData>, id: String) -> AppResult<bool> {
    valid(&id)?;
    let profile = tenant.profile_id.clone();
    let forgot = blocking(move || made::forget(&*tenant.conn()?, &id)).await?;
    if forgot {
        crate::alerts::emit_for(app, &profile, made::CHANGED_EVENT, ());
    }
    Ok(forgot)
}

#[crate::command]
pub async fn archive_file_forget<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, id: String) -> AppResult<()> {
    forget_file(&app, state.active_data()?, id).await.map(|_| ())
}

#[crate::command]
pub async fn archive_reveal(app: AppHandle, state: State<'_, AppState>, id: String) -> AppResult<()> {
    use tauri_plugin_opener::OpenerExt;
    valid(&id)?;
    let tenant = state.active_data()?;
    let path = blocking(move || match sent_record(&tenant, &id) {
        Ok((_, path)) => Ok(path),
        Err(sent) => {
            let conn = tenant.conn()?;
            if let Some(file) = made::get(&conn, &id)? {
                let path = PathBuf::from(&file.path);
                return if path.exists() { Ok(path) } else { Err(AppError::Validation(crate::t!("core.archive.file_missing"))) };
            }
            if let Some(drawing) = agent::drawings::get_any(&conn, &id)? {
                return Ok(agent::drawings::file_path(&tenant, &drawing));
            }
            if let Some(song) = agent::songs::get_any(&conn, &id)? {
                return Ok(agent::songs::file_path(&tenant, &song));
            }
            let Some(artifact) = artifacts::get_any(&conn, &id)? else { return Err(sent) };
            artifacts::mirror(&tenant, &conn, &id)?;
            Ok(artifacts::file_of(&tenant, &artifact))
        }
    })
    .await?;
    app.opener().reveal_item_in_dir(&path).map_err(|e| AppError::Internal(e.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn transcripts_search_by_what_was_said() {
        let text = "Length: 0:20 · loudness: average -20 dBFS, peak -3 dBFS · language: tr · speakers: 2.\n\nSpeech:\n[0:00–0:04] Speaker 1: Merhaba.\n[0:05–0:09] Speaker 2: Kapadokya'ya gidiyoruz.\n\nNo speech: 0:09–0:20.";
        assert_eq!(transcript_text(text), "Merhaba. Kapadokya'ya gidiyoruz.");
        assert_eq!(excerpt(&"a ".repeat(200)).map(|e| e.ends_with('…')), Some(true));
        let long = format!("\n\n{}\n{}", "x".repeat(300), (1..=20).map(|n| n.to_string()).collect::<Vec<_>>().join("\n"));
        let head = head_of(&long).unwrap();
        assert_eq!(head.lines().count(), HEAD_LINES, "a preview keeps only the first lines");
        assert_eq!(head.lines().next().map(|l| l.chars().count()), Some(HEAD_LINE_CHARS), "leading blank lines are skipped and long lines are cut");
        assert_eq!(head_of("  \n \n"), None);
        assert_eq!(head_of("a\u{FFFD}"), Some("a".into()), "a character cut at the byte limit is dropped");
        assert_eq!((sent_category(Kind::Package, "a.zip"), sent_category(Kind::File, "plan.psd"), made_category("svg"), made_category("html")), ("packages", "other", "images", "code"));
        assert_eq!((sent_category(Kind::Document, "hesap.py"), sent_category(Kind::Document, "Kira.pdf"), made_category("code"), made_category("document"), made_category("drawing"), made_category("song")), ("code", "documents", "code", "documents", "images", "audio"), "both sides share one set of categories");
        assert_eq!(tally(&[]).len(), CATEGORIES.len() + 1, "every category is counted on both sides");
        let record = |kind: Kind, title: &str| agent::Record { id: "a".repeat(32), kind, session_id: None, speaker: None, source: "chat".into(), title: Some(title.into()), content: String::new(), file_name: None, mime: None, byte_size: 0, chars: 0, message_count: 0, started_at: None, last_message_at: None, created_at: 0, updated_at: 0, heard: None, duration_ms: None, original_name: None };
        let kept = std::path::Path::new("/x/aa.file.zip");
        assert_eq!(copy_name(&record(Kind::Package, "foto/ğraflar.zip"), kept), "foto ğraflar.zip");
        assert_eq!(copy_name(&record(Kind::Document, "Kira sözleşmesi.pdf"), kept), "Kira sözleşmesi.txt", "a document sent before originals were kept comes back as its text");
        let original = agent::Record { original_name: Some("a.orig.pdf".into()), ..record(Kind::Document, "Kira sözleşmesi.pdf") };
        assert_eq!(copy_name(&original, kept), "Kira sözleşmesi.pdf", "otherwise the original file comes back");
        assert_eq!(copy_name(&record(Kind::Image, "deniz.png"), kept), "deniz.jpg", "an older image without its original is saved as the JPEG it is");
    }

    mod integration {
        use super::*;

        #[allow(clippy::too_many_arguments)]
        fn sent(data: &UserData, conn: &Connection, kind: Kind, name: &str, body: &[u8], session: Option<&str>, speaker: Option<&str>, now: i64) -> agent::Record {
            let id = crate::chat::store::new_id();
            let staged = data.recordings_dir.parent().unwrap().join(format!("{id}-staged"));
            std::fs::write(&staged, body).unwrap();
            let owner = agent::Owner { source: agent::Source::Chat, session: session.map(str::to_string), speaker: speaker.map(str::to_string) };
            agent::promote(data, conn, &owner, &agent::Staged { id: &id, kind, name, mime: "application/octet-stream", bytes: body.len() as i64, chars: 0, path: &staged, original: None }, now).unwrap()
        }

        fn query(side: &str) -> ArchiveQuery {
            ArchiveQuery { side: side.into(), category: None, query: None, sort: None, speaker: None, unnamed: None, source: None, offset: 0, limit: 50 }
        }

        #[test]
        fn the_archive_lists_sends_and_makes_with_counts_filters_search_and_paging() {
            use crate::testdir::{Ipc, Signed};
            use serde_json::json;
            let signed = Signed::new("archive");
            let data = signed.data();
            let made_file = signed.dir.join("rapor.md");
            std::fs::write(&made_file, "# Rapor\nKapadokya gezisi").unwrap();
            let (image, doc) = {
                let conn = data.conn().unwrap();
                let session = crate::chat::store::create_session(&conn, "Tatil planı", 1).unwrap().id;
                let image = sent(&data, &conn, Kind::Image, "deniz.jpg", &crate::testdir::png(4, 4), Some(&session), Some("Ayşe"), 10);
                let doc = sent(&data, &conn, Kind::Document, "Kira sözleşmesi.pdf", b"kira bedeli", Some(&session), None, 20);
                std::fs::write(agent::dir(&data).join(format!("{}.txt", doc.id)), "Kira bedeli on bin lira").unwrap();
                sent(&data, &conn, Kind::File, "plan.psd", b"psd", None, Some("Mert"), 30);
                made::record(&conn, &made_file, "file", &made::Origin { session: Some(session), speaker: None, source: "chat".into() }, 40).unwrap();
                (image, doc)
            };
            let page = page(&data, &query("sent")).unwrap();
            assert_eq!(page.total, 3);
            assert_eq!(page.items.iter().map(|i| i.title.as_str()).collect::<Vec<_>>(), ["plan.psd", "Kira sözleşmesi.pdf", "deniz.jpg"], "newest first");
            assert_eq!(page.counts["sent"]["images"], 1);
            assert_eq!(page.counts["sent"]["documents"], 1);
            assert_eq!(page.speakers, ["Ayşe", "Mert"]);
            assert_eq!(page.items[2].session_title.as_deref(), Some("Tatil planı"));
            assert!(page.items[2].thumb.is_some(), "an image gets a thumbnail path");
            let deep = page_of(&data, ArchiveQuery { query: Some("on BİN".into()), ..query("sent") });
            assert_eq!(deep.items.iter().map(|i| i.id.as_str()).collect::<Vec<_>>(), [doc.id.as_str()], "a document is found by the words inside it, ignoring case and Turkish letters");
            let only = page_of(&data, ArchiveQuery { category: Some("images".into()), ..query("sent") });
            assert_eq!((only.total, only.counts["shown"]["documents"]), (1, 1), "the counts show what the other categories would hold");
            assert_eq!(page_of(&data, ArchiveQuery { speaker: Some("ayşe".into()), ..query("sent") }).total, 1);
            assert_eq!(page_of(&data, ArchiveQuery { unnamed: Some(true), ..query("sent") }).total, 1);
            assert_eq!(page_of(&data, ArchiveQuery { sort: Some("name".into()), ..query("sent") }).items[0].title, "deniz.jpg");
            assert_eq!(page_of(&data, ArchiveQuery { sort: Some("largest".into()), ..query("sent") }).items[0].id, image.id);
            assert_eq!(page_of(&data, ArchiveQuery { sort: Some("oldest".into()), ..query("sent") }).items[0].id, image.id);
            let paged = page_of(&data, ArchiveQuery { offset: 99, limit: 2, ..query("sent") });
            assert_eq!((paged.offset, paged.items.len()), (2, 1), "an offset past the end lands on the last page");
            assert_eq!(page_of(&data, ArchiveQuery { limit: 0, ..query("sent") }).items.len(), 1, "a zero limit still shows one item");
            let made_side = page_of(&data, query("made"));
            assert_eq!(made_side.items.iter().filter(|i| i.path.as_deref() == Some(made_file.to_str().unwrap())).count(), 1);
            assert_eq!(page.items[1].head.as_deref(), Some("Kira bedeli on bin lira"), "a sent document's tile previews its first lines");
            assert_eq!(page.items[2].head, None, "an image has no text preview");
            assert_eq!(made_side.items.iter().find(|i| i.path.as_deref() == Some(made_file.to_str().unwrap())).and_then(|i| i.head.as_deref()), Some("# Rapor\nKapadokya gezisi"), "a written text file previews its first lines");
            let ipc = Ipc::new(&signed.state, tauri::generate_handler![archive_list, archive_item, archive_text, archive_entries, archive_entry_text, archive_file_forget, archive_unmoved]);
            assert_eq!(ipc.call("archive_list", json!({ "query": query_json("sent") })).unwrap()["total"].as_u64(), Some(3));
            assert_eq!(ipc.call("archive_item", json!({ "id": image.id })).unwrap()["title"].as_str(), Some("deniz.jpg"));
            assert!(ipc.call("archive_item", json!({ "id": "../x" })).is_err());
            assert!(ipc.call("archive_item", json!({ "id": "f".repeat(32) })).unwrap().is_null());
            assert_eq!(ipc.call("archive_text", json!({ "id": doc.id })).unwrap().as_str(), Some("Kira bedeli on bin lira"));
            let made_id = made::all(&data.conn().unwrap()).unwrap()[0].id.clone();
            assert!(ipc.call("archive_text", json!({ "id": made_id })).unwrap().as_str().unwrap().contains("Kapadokya"));
            assert!(ipc.call("archive_text", json!({ "id": image.id })).is_ok());
            assert!(ipc.call("archive_entry_text", json!({ "id": made_id, "path": "../../etc/passwd" })).is_err());
            ipc.call("archive_unmoved", json!({})).unwrap();
            ipc.call("archive_file_forget", json!({ "id": made_id })).unwrap();
            assert!(made::all(&data.conn().unwrap()).unwrap().is_empty());
            assert!(made_file.exists(), "forgetting a made file never deletes it from the computer");
        }

        #[test]
        fn drawings_songs_and_documents_the_clone_made_are_listed_detailed_and_deleted_with_their_files() {
            use crate::testdir::{Ipc, Signed};
            use serde_json::json;
            let signed = Signed::new("archive-made");
            let data = signed.data();
            let (drawing, song, doc) = {
                let conn = data.conn().unwrap();
                let session = crate::chat::store::create_session(&conn, "Resim", 1).unwrap().id;
                let drawing_id = crate::chat::store::new_id();
                std::fs::create_dir_all(agent::drawings::dir(&data)).unwrap();
                let drawing_file = format!("{drawing_id}.png");
                std::fs::write(agent::drawings::dir(&data).join(&drawing_file), crate::testdir::png(8, 8)).unwrap();
                let drawing = agent::drawings::insert(&conn, &agent::drawings::NewDrawing { id: &drawing_id, session: Some(&session), speaker: Some("Ayşe"), source: "chat", reason: "request", title: "Deniz feneri", prompt: "a lighthouse at dusk", depicts: None, seed: 7, model: "z-image", revision: "r1", width: 8, height: 8, steps: 4, file_name: &drawing_file, byte_size: 10, message_id: None }, 10).unwrap();
                let song_id = crate::chat::store::new_id();
                std::fs::create_dir_all(agent::songs::dir(&data)).unwrap();
                let song_file = format!("{song_id}.mp3");
                std::fs::write(agent::songs::dir(&data).join(&song_file), b"ID3").unwrap();
                let song = agent::songs::insert(&conn, &agent::songs::NewSong { id: &song_id, session: Some(&session), speaker: None, source: "chat", reason: "request", title: "Ninni", style: "folk", lyrics: Some("Dandini dandini"), language: Some("tr"), voice: "own", about: None, bpm: Some(90), keyscale: Some("C major"), timesignature: Some("4"), duration_ms: 30_000, seed: 1, model: "ace-step", revision: "r1", file_name: &song_file, byte_size: 3, message_id: None, recorded: None, lines: &[] }, 20).unwrap();
                let author = agent::Author { source: agent::Source::Chat, session: Some(session.clone()), speaker: None };
                let doc = artifacts::create(&conn, &author, &artifacts::NewArtifact { kind: "document", language: Some("markdown"), title: "Gezi planı", content: "# Plan\nKapadokya balon turu" }, None, 30).unwrap();
                artifacts::create(&conn, &author, &artifacts::NewArtifact { kind: "svg", language: None, title: "Logo", content: "<svg xmlns=\"http://www.w3.org/2000/svg\"/>" }, None, 40).unwrap();
                (drawing, song, doc)
            };
            let made = page_of(&data, query("made"));
            assert_eq!(made.total, 4);
            assert_eq!((made.counts["made"]["images"], made.counts["made"]["audio"], made.counts["made"]["documents"]), (2, 1, 1));
            let sung = made.items.iter().find(|i| i.id == song.id).unwrap();
            assert_eq!(sung.song.as_ref().map(|s| (s.voice.as_str(), s.bpm)), Some(("own", Some(90))));
            let drawn = made.items.iter().find(|i| i.id == drawing.id).unwrap();
            assert_eq!((drawn.prompt.as_deref(), drawn.width, drawn.speaker.as_deref()), (Some("a lighthouse at dusk"), Some(8), Some("Ayşe")));
            assert!(made.items.iter().find(|i| i.kind == "svg").and_then(|i| i.svg.as_deref()).is_some_and(|s| s.starts_with("<svg")));
            assert_eq!(page_of(&data, ArchiveQuery { query: Some("balon".into()), ..query("made") }).items.iter().map(|i| i.id.as_str()).collect::<Vec<_>>(), [doc.id.as_str()], "a made document is found by its words");
            assert_eq!(item(&data, &drawing.id).unwrap().map(|i| i.title), Some("Deniz feneri".into()));
            assert_eq!(item(&data, &song.id).unwrap().map(|i| i.category), Some("audio".into()));
            assert_eq!(item(&data, &doc.id).unwrap().map(|i| i.side), Some("made".into()));
            let ipc = Ipc::new(&signed.state, tauri::generate_handler![archive_drawing_delete, archive_song_delete, archive_list]);
            let drawing_path = agent::drawings::file_path(&data, &drawing);
            ipc.call("archive_drawing_delete", json!({ "id": drawing.id })).unwrap();
            ipc.call("archive_song_delete", json!({ "id": song.id })).unwrap();
            ipc.call("archive_song_delete", json!({ "id": song.id })).unwrap();
            assert!(!drawing_path.exists() && !agent::songs::file_path(&data, &song).exists(), "deleting removes the files too");
            assert_eq!(ipc.call("archive_list", json!({ "query": query_json("made") })).unwrap()["total"].as_u64(), Some(2));
            assert!(ipc.call("archive_drawing_delete", json!({ "id": "nope" })).is_err());
        }

        #[test]
        fn a_made_folder_is_browsed_through_the_commands_and_its_text_read_only_from_inside() {
            use crate::testdir::{Ipc, Signed};
            use serde_json::json;
            let signed = Signed::new("archive-folder");
            let data = signed.data();
            let site = signed.dir.join("site");
            std::fs::create_dir_all(site.join("css")).unwrap();
            std::fs::write(site.join("index.html"), "<h1>Merhaba</h1>").unwrap();
            std::fs::write(site.join("css/a.css"), "h1{}").unwrap();
            std::fs::write(signed.dir.join("secret.txt"), "gizli").unwrap();
            made::record(&data.conn().unwrap(), &site, "file", &made::Origin { session: None, speaker: None, source: "chat".into() }, 1).unwrap();
            let id = made::all(&data.conn().unwrap()).unwrap()[0].id.clone();
            let ipc = Ipc::new(&signed.state, tauri::generate_handler![archive_entries, archive_entry_text, archive_text, archive_item]);
            let listed = ipc.call("archive_entries", json!({ "id": id })).unwrap();
            let paths: Vec<&str> = listed.as_array().unwrap().iter().filter_map(|e| e["path"].as_str()).collect();
            assert_eq!(paths, ["css/a.css", "index.html"]);
            assert_eq!(ipc.call("archive_entry_text", json!({ "id": id, "path": "index.html" })).unwrap().as_str(), Some("<h1>Merhaba</h1>"));
            assert!(ipc.call("archive_entry_text", json!({ "id": id, "path": "../secret.txt" })).is_err(), "nothing outside the folder is read");
            assert!(ipc.call("archive_entry_text", json!({ "id": id, "path": "missing.html" })).is_err());
            assert!(ipc.call("archive_entries", json!({ "id": "f".repeat(32) })).is_err());
            assert_eq!(ipc.call("archive_item", json!({ "id": id })).unwrap()["kind"].as_str().map(|k| !k.is_empty()), Some(true));
            std::fs::remove_dir_all(&site).unwrap();
            assert!(ipc.call("archive_text", json!({ "id": id })).is_err(), "a made file that is gone is reported");
        }

        fn page_of(data: &UserData, q: ArchiveQuery) -> ArchivePage {
            page(data, &q).unwrap()
        }

        fn query_json(side: &str) -> serde_json::Value {
            serde_json::json!({ "side": side, "offset": 0, "limit": 50 })
        }

        #[test]
        fn a_made_folder_lists_its_files_and_never_lets_a_path_out() {
            let root = std::env::temp_dir().join(format!("bs-folder-{}", crate::chat::store::new_id()));
            std::fs::create_dir_all(root.join("img")).unwrap();
            std::fs::write(root.join("index.html"), "<h1>x</h1>").unwrap();
            std::fs::write(root.join("img/a.jpg"), "abc").unwrap();
            std::fs::write(root.join(".DS_Store"), "x").unwrap();
            std::fs::write(root.with_extension("secret"), "x").unwrap();
            let listed: Vec<(String, Option<i64>)> = folder_entries(&root).into_iter().map(|e| (e.path, e.bytes)).collect();
            assert_eq!(listed, vec![("img/a.jpg".to_string(), Some(3)), ("index.html".to_string(), Some(10))], "hidden files are left out, sizes come along");
            assert!(join_inside(&root, "index.html").is_ok());
            for bad in ["../x", "/etc/passwd", "img/../../x"] {
                assert!(join_inside(&root, bad).is_err(), "{bad} must not leave the folder");
            }
            let _ = std::fs::remove_dir_all(&root);
            let _ = std::fs::remove_file(root.with_extension("secret"));
        }
    }
}
