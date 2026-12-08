use std::collections::{BTreeMap, HashMap};
use std::path::PathBuf;

use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};

use super::common::blocking;
use crate::agent::{self, artifacts, Kind};
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::user_data::UserData;

const CATEGORIES: [&str; 7] = ["documents", "code", "images", "audio", "videos", "packages", "other"];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveItem {
    pub id: String,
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
    pub svg: Option<String>,
    pub thumb: Option<String>,
    pub text_only: bool,
    pub prompt: Option<String>,
    pub seed: Option<i64>,
    pub reason: Option<String>,
    pub width: Option<i64>,
    pub height: Option<i64>,
    pub created_at: i64,
    pub updated_at: i64,
    #[serde(skip)]
    search: String,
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
                svg: None,
                thumb: (r.kind == Kind::Image).then(|| agent::file_path(data, &r)).flatten().map(|p| p.to_string_lossy().into_owned()),
                text_only: r.kind == Kind::Document && r.original_name.is_none(),
                prompt: None,
                seed: None,
                reason: None,
                width: None,
                height: None,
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
                svg: None,
                thumb: Some(path),
                text_only: false,
                prompt: Some(d.prompt.clone()),
                seed: Some(d.seed),
                reason: Some(d.reason.clone()),
                width: Some(d.width),
                height: Some(d.height),
                created_at: d.created_at,
                updated_at: d.created_at,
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
                svg: (a.kind == "svg").then(|| body.clone()),
                thumb: None,
                text_only: false,
                prompt: None,
                seed: None,
                reason: None,
                width: None,
                height: None,
                created_at: a.created_at,
                updated_at: a.updated_at,
                search,
            })
        })
        .collect::<AppResult<_>>()?;
    written.append(&mut drawn);
    Ok(written)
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
    speakers.sort_by_key(|s| fold(s));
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
    let items = pool.into_iter().skip(offset).take(limit).collect();
    Ok(ArchivePage { items, total, offset, counts, speakers, sources, listening })
}

pub fn item(data: &UserData, id: &str) -> AppResult<Option<ArchiveItem>> {
    let conn = data.conn()?;
    let titles = session_titles(&conn)?;
    if agent::drawings::get_any(&conn, id)?.is_some() {
        return Ok(drawing_items(data, &conn, &titles)?.into_iter().find(|i| i.id == id));
    }
    if let Some(found) = sent_items(data, &conn, &titles)?.into_iter().find(|i| i.id == id) {
        return Ok(Some(found));
    }
    Ok(made_items(data, &conn, &titles, false)?.into_iter().find(|i| i.id == id))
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

#[tauri::command]
pub async fn archive_list(state: State<'_, AppState>, query: ArchiveQuery) -> AppResult<ArchivePage> {
    let tenant = state.active_data()?;
    blocking(move || page(&tenant, &query)).await
}

#[tauri::command]
pub async fn archive_item(state: State<'_, AppState>, id: String) -> AppResult<Option<ArchiveItem>> {
    valid(&id)?;
    let tenant = state.active_data()?;
    blocking(move || item(&tenant, &id)).await
}

#[tauri::command]
pub async fn archive_text(state: State<'_, AppState>, id: String) -> AppResult<String> {
    valid(&id)?;
    let tenant = state.active_data()?;
    blocking(move || {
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

#[tauri::command]
pub async fn archive_save_copy(app: AppHandle, state: State<'_, AppState>, id: String) -> AppResult<Option<String>> {
    use tauri_plugin_dialog::DialogExt;
    valid(&id)?;
    let tenant = state.active_data()?;
    let data = std::sync::Arc::clone(&tenant);
    let drawn_id = id.clone();
    let drawn = blocking(move || Ok(agent::drawings::get_any(&*data.conn()?, &drawn_id)?.map(|d| (d.title.clone(), agent::drawings::file_path(&data, &d))))).await?;
    if let Some((title, source)) = drawn {
        let name: String = format!("{}.png", title.chars().map(|c| if matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') || c.is_control() { ' ' } else { c }).collect::<String>().trim());
        let picked = tauri::async_runtime::spawn_blocking(move || app.dialog().file().set_file_name(&name).add_filter("PNG", &["png"]).blocking_save_file()).await.map_err(|e| AppError::Internal(e.to_string()))?;
        let Some(target) = picked.and_then(|p| p.into_path().ok()) else { return Ok(None) };
        let written = target.clone();
        blocking(move || Ok(std::fs::copy(&source, &written).map(|_| ())?)).await?;
        return Ok(Some(target.to_string_lossy().into_owned()));
    }
    let data = std::sync::Arc::clone(&tenant);
    let (record, source) = blocking(move || sent_record(&data, &id)).await?;
    let name = copy_name(&record, &source);
    let picked = tauri::async_runtime::spawn_blocking(move || app.dialog().file().set_file_name(&name).blocking_save_file()).await.map_err(|e| AppError::Internal(e.to_string()))?;
    let Some(target) = picked.and_then(|p| p.into_path().ok()) else { return Ok(None) };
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

#[tauri::command]
pub async fn archive_drawing_delete(app: AppHandle, state: State<'_, AppState>, id: String) -> AppResult<()> {
    use tauri::Emitter;
    valid(&id)?;
    let tenant = state.active_data()?;
    let removed = blocking(move || agent::drawings::remove(&tenant, &*tenant.conn()?, &id)).await?;
    if let Some(d) = removed {
        state.search.agent_changed();
        let _ = app.emit(agent::drawings::CHANGED_EVENT, serde_json::json!({ "id": d.id, "sessionId": d.session_id, "messageId": d.message_id }));
        let _ = app.emit(agent::CHANGED_EVENT, ());
    }
    Ok(())
}

#[tauri::command]
pub async fn archive_reveal(app: AppHandle, state: State<'_, AppState>, id: String) -> AppResult<()> {
    use tauri_plugin_opener::OpenerExt;
    valid(&id)?;
    let tenant = state.active_data()?;
    let path = blocking(move || match sent_record(&tenant, &id) {
        Ok((_, path)) => Ok(path),
        Err(sent) => {
            let conn = tenant.conn()?;
            if let Some(drawing) = agent::drawings::get_any(&conn, &id)? {
                return Ok(agent::drawings::file_path(&tenant, &drawing));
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
        assert_eq!((sent_category(Kind::Package, "a.zip"), sent_category(Kind::File, "plan.psd"), made_category("svg"), made_category("html")), ("packages", "other", "images", "code"));
        assert_eq!((sent_category(Kind::Document, "hesap.py"), sent_category(Kind::Document, "Kira.pdf"), made_category("code"), made_category("document"), made_category("drawing")), ("code", "documents", "code", "documents", "images"), "both sides share one set of categories");
        assert_eq!(tally(&[]).len(), CATEGORIES.len() + 1, "every category is counted on both sides");
        let record = |kind: Kind, title: &str| agent::Record { id: "a".repeat(32), kind, session_id: None, speaker: None, source: "chat".into(), title: Some(title.into()), content: String::new(), file_name: None, mime: None, byte_size: 0, chars: 0, message_count: 0, started_at: None, last_message_at: None, created_at: 0, updated_at: 0, heard: None, duration_ms: None, original_name: None };
        let kept = std::path::Path::new("/x/aa.file.zip");
        assert_eq!(copy_name(&record(Kind::Package, "foto/ğraflar.zip"), kept), "foto ğraflar.zip");
        assert_eq!(copy_name(&record(Kind::Document, "Kira sözleşmesi.pdf"), kept), "Kira sözleşmesi.txt", "a document sent before originals were kept comes back as its text");
        let original = agent::Record { original_name: Some("a.orig.pdf".into()), ..record(Kind::Document, "Kira sözleşmesi.pdf") };
        assert_eq!(copy_name(&original, kept), "Kira sözleşmesi.pdf", "otherwise the original file comes back");
        assert_eq!(copy_name(&record(Kind::Image, "deniz.png"), kept), "deniz.jpg", "an older image without its original is saved as the JPEG it is");
    }
}
