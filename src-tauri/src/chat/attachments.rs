use std::path::{Path, PathBuf};

use rusqlite::params;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::engine::TurnInput;
use super::{chat_dir, store};
use crate::agent::{self, Kind, Record};
use crate::error::{AppError, AppResult};
use crate::user_data::UserData;

const MAX_IMAGE_BYTES: usize = crate::rules::LOCAL.max_image_mb as usize * 1024 * 1024;
pub const MAX_MEDIA_BYTES: usize = crate::rules::LOCAL.max_media_mb as usize * 1024 * 1024;
const IMAGE_SIDE: u32 = crate::rules::LOCAL.image_edge_px as u32;
const LEGACY_SETTING: &str = "agent.legacy_attachments";
const MEDIA_SETTING: &str = "agent.chat_media_adopted";
const UNMOVED_SETTING: &str = "agent.attachments_unmoved";

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Unmoved {
    pub count: usize,
    pub folders: Vec<String>,
}

pub fn unmoved(data: &UserData) -> AppResult<Unmoved> {
    let raw = crate::db::get_setting(&*data.conn()?, UNMOVED_SETTING)?;
    let mut found: Unmoved = crate::lenient::settings(raw.as_deref(), |_: &Unmoved| true);
    found.folders.retain(|f| Path::new(f).is_dir());
    if found.folders.is_empty() {
        found.count = 0;
    }
    Ok(found)
}

fn note_unmoved(data: &UserData, root: &Path, count: usize) -> AppResult<()> {
    if count == 0 {
        return Ok(());
    }
    let conn = data.conn()?;
    let raw = crate::db::get_setting(&conn, UNMOVED_SETTING)?;
    let mut found: Unmoved = crate::lenient::settings(raw.as_deref(), |_: &Unmoved| true);
    found.count += count;
    let folder = root.to_string_lossy().into_owned();
    if !found.folders.contains(&folder) {
        found.folders.push(folder);
    }
    crate::db::set_setting(&conn, UNMOVED_SETTING, &serde_json::to_string(&found).map_err(|e| crate::error::AppError::Internal(e.to_string()))?)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Attachment {
    pub id: String,
    pub kind: String,
    pub name: String,
    pub mime: String,
    pub bytes: u64,
    pub chars: Option<u64>,
    pub truncated: bool,
    pub path: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub original: Option<String>,
    #[serde(skip)]
    pub inside: Option<Vec<String>>,
}

fn staging_root(data: &UserData) -> PathBuf {
    chat_dir(data).join("staging")
}

fn staging_dir(data: &UserData, session: &str) -> PathBuf {
    staging_root(data).join(session)
}

fn media_root(data: &UserData) -> PathBuf {
    chat_dir(data).join("media")
}

fn meta_path(dir: &Path, id: &str) -> PathBuf {
    dir.join(format!("{id}.json"))
}

fn from_record(data: &UserData, record: &Record) -> Option<Attachment> {
    if !record.kind.has_file() {
        return None;
    }
    let path = agent::file_path(data, record)?;
    Some(Attachment {
        id: record.id.clone(),
        kind: record.kind.as_str().into(),
        name: record.title.clone().unwrap_or_default(),
        mime: record.mime.clone().unwrap_or_default(),
        bytes: record.byte_size.max(0) as u64,
        chars: (record.kind == Kind::Document).then_some(record.chars.max(0) as u64),
        truncated: false,
        path: path.to_string_lossy().into_owned(),
        original: record.original_name.as_deref().map(|n| agent::dir(data).join(n).to_string_lossy().into_owned()),
        inside: (record.kind == Kind::Package).then(|| record.content.lines().skip(1).map(str::to_string).collect()),
    })
}

pub fn attach(data: &UserData, session: &str, name: &str, mime: &str, bytes: &[u8]) -> AppResult<Attachment> {
    if !store::is_id(session) {
        return Err(AppError::Validation(crate::t!("core.chat.not_found")));
    }
    stage(&staging_dir(data, session), name, mime, bytes)
}

pub fn ingest(data: &UserData, owner: &agent::Owner, name: &str, mime: &str, bytes: &[u8]) -> AppResult<Attachment> {
    let dir = chat_dir(data).join("incoming");
    let staged = stage(&dir, name, mime, bytes)?;
    let _ = std::fs::remove_file(meta_path(&dir, &staged.id));
    let kept = keep(data, owner, &staged, crate::commands::now_ms());
    if kept.is_err() {
        let _ = std::fs::remove_file(&staged.path);
        if let Some(original) = &staged.original {
            let _ = std::fs::remove_file(original);
        }
    }
    kept
}

fn original_name(id: &str, name: &str) -> String {
    let ext: String = super::files::extension(name).chars().filter(char::is_ascii_alphanumeric).take(12).collect();
    if ext.is_empty() {
        format!("{id}.orig")
    } else {
        format!("{id}.orig.{ext}")
    }
}

fn stage(dir: &Path, name: &str, mime: &str, bytes: &[u8]) -> AppResult<Attachment> {
    std::fs::create_dir_all(dir)?;
    let id = store::new_id();
    let clean_name: String = name.chars().filter(|c| !c.is_control()).take(200).collect();
    let mime = match mime.trim() {
        "" | "application/octet-stream" => super::files::mime_of(&clean_name),
        given => given,
    };
    if bytes.is_empty() {
        return Err(AppError::Validation(crate::t!("core.media.empty")));
    }
    if bytes.len() > MAX_MEDIA_BYTES {
        return Err(AppError::Validation(crate::t!("core.chat.media_too_large", mb = MAX_MEDIA_BYTES / (1024 * 1024))));
    }
    if let Some(kind) = super::files::kind_of(&clean_name) {
        let ext = super::files::extension(&clean_name);
        return keep_as_is(dir, &id, kind.as_str(), &format!("{id}.{ext}"), clean_name, mime, bytes);
    }
    let sniffed = image::guess_format(bytes).ok().filter(|f| matches!(f, image::ImageFormat::Jpeg | image::ImageFormat::Png | image::ImageFormat::WebP | image::ImageFormat::Gif));
    let is_image = (sniffed.is_some() || (mime.starts_with("image/") && ["image/jpeg", "image/png", "image/webp", "image/gif"].contains(&mime))) && bytes.len() <= MAX_IMAGE_BYTES;
    let original = dir.join(original_name(&id, &clean_name));
    let attachment = if is_image {
        let Ok(img) = image::load_from_memory(bytes) else {
            return keep_as_is(dir, &id, "file", &super::files::kept_name(&id, &clean_name), clean_name, mime, bytes);
        };
        let img = if img.width().max(img.height()) > IMAGE_SIDE { img.resize(IMAGE_SIDE, IMAGE_SIDE, image::imageops::FilterType::Triangle) } else { img };
        let path = dir.join(format!("{id}.jpg"));
        img.to_rgb8().save_with_format(&path, image::ImageFormat::Jpeg).map_err(|e| AppError::Internal(e.to_string()))?;
        std::fs::write(&original, bytes)?;
        let original_mime = if mime.starts_with("image/") { mime.to_string() } else { "image/jpeg".to_string() };
        Attachment { id: id.clone(), kind: "image".into(), name: clean_name, mime: original_mime, bytes: bytes.len() as u64, chars: None, truncated: false, path: path.to_string_lossy().into_owned(), original: Some(original.to_string_lossy().into_owned()), inside: None }
    } else {
        let extracted = (bytes.len() <= crate::extract::MAX_IMPORT_BYTES).then(|| crate::extract::extract(&clean_name, bytes).ok()).flatten();
        let Some(text) = extracted.map(|e| e.text.trim().to_string()).filter(|t| !t.is_empty()) else {
            let file_name = super::files::kept_name(&id, &clean_name);
            return keep_as_is(dir, &id, super::files::kept_kind(&clean_name).as_str(), &file_name, clean_name, mime, bytes);
        };
        let path = dir.join(format!("{id}.txt"));
        std::fs::write(&path, &text)?;
        std::fs::write(&original, bytes)?;
        Attachment {
            id: id.clone(),
            kind: "document".into(),
            name: clean_name,
            mime: mime.to_string(),
            bytes: bytes.len() as u64,
            chars: Some(text.chars().count() as u64),
            truncated: false,
            path: path.to_string_lossy().into_owned(),
            original: Some(original.to_string_lossy().into_owned()),
            inside: None,
        }
    };
    std::fs::write(meta_path(dir, &id), serde_json::to_vec(&attachment).map_err(|e| AppError::Internal(e.to_string()))?)?;
    Ok(attachment)
}

fn keep_as_is(dir: &Path, id: &str, kind: &str, file_name: &str, name: String, mime: &str, bytes: &[u8]) -> AppResult<Attachment> {
    let path = dir.join(file_name);
    std::fs::write(&path, bytes)?;
    let attachment = Attachment { id: id.to_string(), kind: kind.into(), name, mime: mime.to_string(), bytes: bytes.len() as u64, chars: None, truncated: false, path: path.to_string_lossy().into_owned(), original: None, inside: None };
    std::fs::write(meta_path(dir, id), serde_json::to_vec(&attachment).map_err(|e| AppError::Internal(e.to_string()))?)?;
    Ok(attachment)
}

fn staged(data: &UserData, session: &str, id: &str) -> Option<Attachment> {
    let raw = std::fs::read(meta_path(&staging_dir(data, session), id)).ok()?;
    serde_json::from_slice(&raw).ok()
}

fn load_attachment(data: &UserData, session: &str, id: &str) -> AppResult<Attachment> {
    if !store::is_id(id) || !store::is_id(session) {
        return Err(AppError::Validation(crate::t!("core.chat.attachment_missing")));
    }
    if let Some(record) = agent::get_any(&*data.conn()?, id)? {
        return from_record(data, &record).ok_or_else(|| AppError::Validation(crate::t!("core.chat.attachment_missing")));
    }
    staged(data, session, id).ok_or_else(|| AppError::Validation(crate::t!("core.chat.attachment_missing")))
}

pub fn source_of(data: &UserData, session: &str, id: &str) -> AppResult<(String, String, PathBuf)> {
    let a = load_attachment(data, session, id)?;
    let path = a.original.as_deref().map(PathBuf::from).filter(|p| p.is_file()).unwrap_or_else(|| PathBuf::from(&a.path));
    Ok((a.name, a.mime, path))
}

fn is_kept(a: &Attachment) -> bool {
    matches!(a.kind.as_str(), "video" | "audio" | "package" | "file")
}

pub fn discard(data: &UserData, session: &str, id: &str) -> AppResult<()> {
    if !store::is_id(id) || !store::is_id(session) {
        return Ok(());
    }
    let dir = staging_dir(data, session);
    if let Some(a) = staged(data, session, id) {
        let _ = std::fs::remove_file(&a.path);
        if let Some(original) = &a.original {
            let _ = std::fs::remove_file(original);
        }
    }
    let _ = std::fs::remove_file(meta_path(&dir, id));
    let _ = std::fs::remove_dir(&dir);
    Ok(())
}

pub fn clear_staging(data: &UserData, session: Option<&str>) {
    let target = match session {
        Some(s) if store::is_id(s) => staging_dir(data, s),
        Some(_) => return,
        None => {
            for leftover in ["incoming", "api-server"] {
                let _ = std::fs::remove_dir_all(chat_dir(data).join(leftover));
            }
            staging_root(data)
        }
    };
    let _ = std::fs::remove_dir_all(target);
}

fn keep(data: &UserData, owner: &agent::Owner, a: &Attachment, now: i64) -> AppResult<Attachment> {
    let kind = Kind::parse(&a.kind).filter(|k| k.has_file()).unwrap_or(Kind::File);
    let conn = data.conn()?;
    let record = agent::promote(
        data,
        &conn,
        owner,
        &agent::Staged { id: &a.id, kind, name: &a.name, mime: &a.mime, bytes: a.bytes as i64, chars: a.chars.unwrap_or(0) as i64, path: Path::new(&a.path), original: a.original.as_deref().map(Path::new) },
        now,
    )?;
    drop(conn);
    from_record(data, &record).ok_or_else(|| AppError::Internal(crate::t!("core.agent.not_saved")))
}

fn promote(data: &UserData, session: &str, a: &Attachment, now: i64) -> AppResult<Attachment> {
    let owner = agent::Owner::session(&*data.conn()?, session)?;
    let kept = keep(data, &owner, a, now)?;
    let _ = std::fs::remove_file(meta_path(&staging_dir(data, session), &a.id));
    Ok(kept)
}

fn document_block(a: &Attachment, content: &str, documents_tool: bool) -> String {
    let name = a.name.replace('"', "'");
    let total = content.chars().count();
    if total <= crate::tools::documents::EMBED_LIMIT {
        return format!("<document id=\"{}\" name=\"{name}\" chars=\"{total}\"{}>\n{content}\n</document>\n\n", a.id, if a.truncated { " truncated=\"true\"" } else { "" });
    }
    if documents_tool {
        let preview: String = content.chars().take(crate::rules::LOCAL.document_preview_chars as usize).collect();
        return format!(
            "<document id=\"{}\" name=\"{name}\" chars=\"{total}\" mode=\"tools\">\n{preview}\n[…]\n</document>\n{}\n\n",
            a.id,
            crate::t!("ai.chat.long_document", id = a.id)
        );
    }
    format!("<document id=\"{}\" name=\"{name}\" chars=\"{total}\"{}>\n{content}\n</document>\n\n", a.id, if a.truncated { " truncated=\"true\"" } else { "" })
}

pub(crate) fn compose(text: &str, attachments: &[Attachment], documents_tool: bool, paths: bool) -> AppResult<TurnInput> {
    let mut body = String::new();
    for a in attachments.iter().filter(|a| a.kind == "document") {
        let content = std::fs::read_to_string(&a.path)?;
        body.push_str(&document_block(a, &content, documents_tool));
    }
    let images: Vec<&Attachment> = attachments.iter().filter(|a| a.kind == "image").collect();
    if !images.is_empty() {
        let ids = images.iter().map(|a| format!("{} [image_id: {}]", a.name, a.id)).collect::<Vec<_>>().join(", ");
        body.push_str(&crate::t!("ai.chat.image_ids", images = ids));
        body.push_str("\n\n");
    }
    for a in attachments.iter().filter(|a| is_kept(a)) {
        let size = format!("{:.1} MB", a.bytes as f64 / (1024.0 * 1024.0));
        let name = a.name.replace('"', "'");
        let inside = match (&a.inside, a.kind.as_str()) {
            (Some(listed), _) => listed.clone(),
            (None, "package") => super::files::package_entries(Path::new(&a.path)),
            _ => Vec::new(),
        };
        let files = inside.iter().map(|f| format!("- {f}")).collect::<Vec<_>>().join("\n");
        body.push_str(&match (a.kind.as_str(), paths) {
            ("video", true) => crate::t!("ai.chat.video_file", name = name, size = size, path = a.path),
            ("video", false) => crate::t!("ai.chat.video_sent", name = name, size = size),
            ("audio", true) => crate::t!("ai.chat.audio_file", name = name, size = size, path = a.path),
            ("audio", false) => crate::t!("ai.chat.audio_sent", name = name, size = size),
            ("package", true) if !inside.is_empty() => crate::t!("ai.chat.package_file", name = name, size = size, path = a.path, files = files),
            ("package", false) if !inside.is_empty() => crate::t!("ai.chat.package_sent", name = name, size = size, files = files),
            (_, true) => crate::t!("ai.chat.other_file", name = name, size = size, path = a.path),
            (_, false) => crate::t!("ai.chat.other_sent", name = name, size = size),
        });
        body.push_str("\n\n");
    }
    body.push_str(text);
    Ok(TurnInput { text: body, images: images.iter().map(|a| PathBuf::from(&a.path)).collect(), history: None })
}

#[cfg(test)]
pub(crate) fn turn_input(text: &str, attachments: &[Attachment]) -> AppResult<TurnInput> {
    compose(text, attachments, false, true)
}

fn stored_ref(a: &Attachment) -> Value {
    json!({ "id": a.id, "kind": a.kind, "name": a.name, "chars": a.chars, "truncated": a.truncated, "path": a.path })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Focus {
    pub id: String,
    pub version: Option<i64>,
    #[serde(default)]
    pub selection: String,
}

fn focus_value(data: &UserData, focus: &Focus) -> AppResult<Value> {
    let artifact = crate::agent::artifacts::get_any(&*data.conn()?, &focus.id)?.ok_or_else(|| AppError::Validation(crate::t!("core.artifacts.not_found")))?;
    Ok(json!({ "id": artifact.id, "title": artifact.title, "version": focus.version.unwrap_or(artifact.version), "selection": focus.selection }))
}

fn focus_block(stored: &Value) -> Option<String> {
    let focus = stored.get("artifact")?;
    let id = focus.get("id")?.as_str()?;
    let title = focus.get("title").and_then(Value::as_str).unwrap_or("");
    let version = focus.get("version").and_then(Value::as_i64).unwrap_or(0);
    let selection = focus.get("selection").and_then(Value::as_str).unwrap_or("").trim();
    Some(if selection.is_empty() {
        crate::t!("ai.chat.artifact_focus", title = title, id = id, version = version)
    } else {
        crate::t!("ai.chat.artifact_selection", title = title, id = id, version = version, selection = selection)
    })
}

fn with_focus(data: &UserData, session: &str, mut input: TurnInput, stored: &Value) -> TurnInput {
    if let Some(block) = focus_block(stored) {
        input.text = format!("{block}\n\n{}", input.text);
    }
    let edited = data.conn().ok().and_then(|c| crate::agent::artifacts::edited_by_person(&c, session).ok()).unwrap_or_default();
    if !edited.is_empty() {
        let titles = edited.iter().map(|(id, title)| format!("«{title}» (artifact_id: {id})")).collect::<Vec<_>>().join(", ");
        input.text = format!("{}\n\n{}", crate::t!("ai.chat.artifact_edited", titles = titles), input.text);
    }
    input
}

pub fn prepare_turn(data: &UserData, session: &str, text: &str, attachment_ids: &[String], focus: Option<&Focus>) -> AppResult<(Value, TurnInput)> {
    let loaded: Vec<Attachment> = attachment_ids.iter().map(|id| load_attachment(data, session, id)).collect::<AppResult<_>>()?;
    let focused = focus.map(|f| focus_value(data, f)).transpose()?;
    let now = crate::commands::now_ms();
    let attachments: Vec<Attachment> = loaded.iter().map(|a| promote(data, session, a, now)).collect::<AppResult<_>>()?;
    let _ = std::fs::remove_dir(staging_dir(data, session));
    let mut stored = json!({ "text": text, "attachments": attachments.iter().map(stored_ref).collect::<Vec<_>>() });
    if let Some(f) = focused {
        stored["artifact"] = f;
    }
    let input = compose(text, &attachments, crate::tools::registry::documents_enabled(data), true)?;
    Ok((stored.clone(), with_focus(data, session, input, &stored)))
}

pub fn input_for(data: &UserData, session: &str, stored: &Value) -> AppResult<TurnInput> {
    let text = stored.get("text").and_then(Value::as_str).unwrap_or("");
    let ids: Vec<String> = stored
        .get("attachments")
        .and_then(Value::as_array)
        .map(|a| a.iter().filter_map(|x| x.get("id").and_then(Value::as_str).map(str::to_string)).collect())
        .unwrap_or_default();
    let attachments: Vec<Attachment> = ids.iter().filter_map(|id| load_attachment(data, session, id).ok()).collect();
    Ok(with_focus(data, session, compose(text, &attachments, crate::tools::registry::documents_enabled(data), true)?, stored))
}

pub fn resolve_paths(data: &UserData, content: &mut Value) {
    let Some(list) = content.get_mut("attachments").and_then(Value::as_array_mut) else { return };
    let Ok(conn) = data.conn() else { return };
    for item in list.iter_mut() {
        let Some(id) = item.get("id").and_then(Value::as_str).map(str::to_string) else { continue };
        let Some(record) = agent::get_any(&conn, &id).ok().flatten() else {
            item["missing"] = json!(true);
            continue;
        };
        if let Some(path) = agent::file_path(data, &record) {
            item["path"] = json!(path.to_string_lossy());
        }
        item["bytes"] = json!(record.byte_size.max(0));
        item["missing"] = json!(!agent::original_path(data, &record).is_some_and(|p| p.is_file()));
    }
}

fn moved_here(root: &Path, session: &str, recorded: &str) -> Option<PathBuf> {
    let name = Path::new(recorded).file_name()?;
    let path = root.join(session).join(name);
    path.is_file().then_some(path)
}

pub fn adopt_media(data: &UserData) -> AppResult<usize> {
    let root = media_root(data);
    if crate::db::get_setting(&*data.conn()?, MEDIA_SETTING)?.is_some() {
        return Ok(0);
    }
    let mut adopted = 0;
    let mut left = 0;
    if root.is_dir() {
        let rows: Vec<(String, String, i64)> = {
            let conn = data.conn()?;
            let mut stmt = conn.prepare("SELECT session_id, content, created_at FROM chat_messages WHERE role = 'user' AND content LIKE '%\"attachments\"%'")?;
            let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?;
            rows.collect::<Result<_, _>>()?
        };
        for (session, raw, created_at) in rows {
            let Ok(content) = serde_json::from_str::<Value>(&raw) else { continue };
            let ids: Vec<String> = content.get("attachments").and_then(Value::as_array).map(|l| l.iter().filter_map(|x| x.get("id").and_then(Value::as_str).map(str::to_string)).collect()).unwrap_or_default();
            for id in ids {
                if !store::is_id(&id) || agent::get_any(&*data.conn()?, &id)?.is_some() {
                    continue;
                }
                if !store::is_id(&session) {
                    continue;
                }
                let file = meta_path(&root.join(&session), &id);
                let meta = std::fs::read(&file).ok().and_then(|b| serde_json::from_slice::<Attachment>(&b).ok());
                let Some(m) = meta else {
                    if file.is_file() {
                        left += 1;
                    }
                    continue;
                };
                let Some(path) = moved_here(&root, &session, &m.path) else {
                    left += 1;
                    continue;
                };
                let kind = match Kind::parse(&m.kind).filter(|k| k.has_file()) {
                    Some(Kind::File) | None => super::files::kept_kind(&m.name),
                    Some(kind) => kind,
                };
                let conn = data.conn()?;
                let owner = agent::Owner::session(&conn, &session)?;
                let mime = if m.mime.trim().is_empty() { super::files::mime_of(&m.name).to_string() } else { m.mime.clone() };
                agent::promote(data, &conn, &owner, &agent::Staged { id: &m.id, kind, name: &m.name, mime: &mime, bytes: m.bytes as i64, chars: 0, path: &path, original: None }, created_at)?;
                adopted += 1;
            }
        }
        if left == 0 {
            let _ = std::fs::remove_dir_all(&root);
        }
        note_unmoved(data, &root, left)?;
    }
    crate::db::set_setting(&*data.conn()?, MEDIA_SETTING, "1")?;
    Ok(adopted)
}

pub fn adopt_legacy(data: &UserData) -> AppResult<()> {
    let root = chat_dir(data).join("sessions");
    if crate::db::get_setting(&*data.conn()?, LEGACY_SETTING)?.is_some() {
        return Ok(());
    }
    if root.is_dir() {
        let mut left = 0;
        let rows: Vec<(String, String, String, i64)> = {
            let conn = data.conn()?;
            let mut stmt = conn.prepare("SELECT id, session_id, content, created_at FROM chat_messages WHERE role = 'user' AND content LIKE '%\"attachments\"%'")?;
            let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?;
            rows.collect::<Result<_, _>>()?
        };
        for (message, session, raw, created_at) in rows {
            let Ok(mut content) = serde_json::from_str::<Value>(&raw) else { continue };
            let mut changed = false;
            if let Some(list) = content.get_mut("attachments").and_then(Value::as_array_mut) {
                for item in list.iter_mut() {
                    let Some(id) = item.get("id").and_then(Value::as_str).map(str::to_string) else { continue };
                    let existing = agent::get_any(&*data.conn()?, &id)?;
                    let adopted = match existing {
                        Some(record) => from_record(data, &record),
                        None => {
                            let file = root.join(&session).join(format!("{id}.json"));
                            let meta = std::fs::read(&file).ok().and_then(|b| serde_json::from_slice::<Attachment>(&b).ok());
                            let unreadable = meta.is_none() && file.is_file();
                            match meta.and_then(|m| moved_here(&root, &session, &m.path).map(|path| Attachment { path: path.to_string_lossy().into_owned(), ..m })) {
                                Some(m) => {
                                    let kind = if m.kind == "image" { Kind::Image } else { Kind::Document };
                                    let conn = data.conn()?;
                                    let owner = agent::Owner::session(&conn, &session)?;
                                    let record = agent::promote(
                                        data,
                                        &conn,
                                        &owner,
                                        &agent::Staged { id: &m.id, kind, name: &m.name, mime: &m.mime, bytes: m.bytes as i64, chars: m.chars.unwrap_or(0) as i64, path: Path::new(&m.path), original: None },
                                        created_at,
                                    )?;
                                    from_record(data, &record)
                                }
                                None => {
                                    if unreadable {
                                        left += 1;
                                    }
                                    None
                                }
                            }
                        }
                    };
                    if let Some(a) = adopted {
                        if item.get("path").and_then(Value::as_str) != Some(a.path.as_str()) {
                            item["path"] = json!(a.path);
                            changed = true;
                        }
                    }
                }
            }
            if changed {
                data.conn()?.execute("UPDATE chat_messages SET content = ?2 WHERE id = ?1", params![message, content.to_string()])?;
            }
        }
        if left == 0 {
            let _ = std::fs::remove_dir_all(&root);
        }
        note_unmoved(data, &root, left)?;
    }
    crate::db::set_setting(&*data.conn()?, LEGACY_SETTING, "1")?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    mod integration {
        use super::*;

        #[test]
        fn audio_video_and_any_other_file_is_kept_in_agent_memory_and_handed_to_the_model_by_path() {
            let root = std::env::temp_dir().join(format!("bs-chat-media-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&root);
            let profile = "0123456789abcdef0123456789abcdef";
            let data = UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap();
            let session = store::create_session(&data.conn().unwrap(), "Sohbet", 1).unwrap().id;
            let clip = attach(&data, &session, "doğum günü.mp4", "video/mp4", b"video-bytes").unwrap();
            let song = attach(&data, &session, "şarkı.mp3", "audio/mpeg", b"audio-bytes").unwrap();
            let archive = attach(&data, &session, "fotoğraflar.zip", "application/zip", b"PK\x03\x04zip-bytes").unwrap();
            let broken = attach(&data, &session, "taranmış.pdf", "application/pdf", b"not really a pdf").unwrap();
            let bare = attach(&data, &session, "Makefile.json", "", &[0u8, 159, 146, 150]).unwrap();
            assert_eq!(bare.mime, "application/json", "a missing media type comes from the name");
            let mut packed = std::io::Cursor::new(Vec::new());
            {
                let mut w = zip::ZipWriter::new(&mut packed);
                w.start_file("kapadokya/balon.jpg", zip::write::SimpleFileOptions::default()).unwrap();
                std::io::Write::write_all(&mut w, b"x").unwrap();
                w.finish().unwrap();
            }
            let trip = attach(&data, &session, "gezi.zip", "application/zip", packed.get_ref()).unwrap();
            assert_eq!((clip.kind.as_str(), song.kind.as_str(), archive.kind.as_str(), broken.kind.as_str(), bare.kind.as_str()), ("video", "audio", "package", "file", "file"), "what can't be read as text still comes along");
            assert!(bare.path.ends_with(".file.json"), "a kept file never takes the name of its own metadata");
            let (stored, input) = prepare_turn(&data, &session, "bak", &[clip.id.clone(), song.id.clone(), archive.id.clone(), broken.id.clone(), bare.id.clone(), trip.id.clone()], None).unwrap();
            assert!(input.text.contains("kapadokya/balon.jpg"), "the model sees what is inside a package");
            let conn = data.conn().unwrap();
            let recorded = agent::get_any(&conn, &clip.id).unwrap().expect("a video joins agent memory like documents and images");
            assert_eq!((recorded.kind, recorded.heard.as_deref(), recorded.session_id.as_deref()), (Kind::Video, Some("pending"), Some(session.as_str())), "and waits to be listened to");
            let kept = agent::file_path(&data, &recorded).unwrap();
            assert_eq!(std::fs::read(&kept).unwrap(), b"video-bytes", "the file moves out of staging and stays with the clone");
            let zip = agent::file_path(&data, &agent::get_any(&conn, &archive.id).unwrap().unwrap()).unwrap();
            assert!(zip.to_string_lossy().ends_with(".file.zip") && input.text.contains(&zip.to_string_lossy().into_owned()) && input.text.contains("fotoğraflar.zip"));
            assert!(input.text.contains(&kept.to_string_lossy().into_owned()), "the model gets the path to inspect it with its tools");
            assert!(input.images.is_empty());
            drop(conn);
            let again = input_for(&data, &session, &stored).unwrap();
            assert!(again.text.contains(&kept.to_string_lossy().into_owned()), "a later turn still finds it");
            let mut shown = stored.clone();
            resolve_paths(&data, &mut shown);
            assert_eq!((shown["attachments"][0]["bytes"].as_i64(), shown["attachments"][0]["missing"].as_bool()), (Some(11), Some(false)), "the chat shows each file's size and that it is there");
            std::fs::remove_file(&kept).unwrap();
            agent::remove_any(&data, &data.conn().unwrap(), &archive.id).unwrap();
            let mut shown = stored.clone();
            resolve_paths(&data, &mut shown);
            assert_eq!((shown["attachments"][0]["missing"].as_bool(), shown["attachments"][2]["missing"].as_bool()), (Some(true), Some(true)), "a file deleted from disk or forgotten in the Archive shows as missing");
            drop(data);
            let _ = std::fs::remove_dir_all(&root);
        }

        #[test]
        fn attachments_from_the_old_session_folders_become_agent_memory_and_unreadable_ones_are_counted() {
            let data = crate::testing::temp_data("attachments-legacy");
            let session = store::create_session(&data.conn().unwrap(), "Eski", 1).unwrap().id;
            let root = chat_dir(&data).join("sessions").join(&session);
            std::fs::create_dir_all(&root).unwrap();
            let (doc, picture, broken, gone) = (store::new_id(), store::new_id(), store::new_id(), store::new_id());
            std::fs::write(root.join(format!("{doc}.txt")), "Toplantı notları: salı 10:00").unwrap();
            std::fs::write(root.join(format!("{picture}.jpg")), b"jpeg").unwrap();
            let meta = |id: &str, kind: &str, name: &str, mime: &str, file: &str| json!({ "id": id, "kind": kind, "name": name, "mime": mime, "bytes": 4, "chars": 28, "truncated": false, "path": format!("/eski/yer/{file}") });
            std::fs::write(root.join(format!("{doc}.json")), meta(&doc, "document", "notlar.txt", "text/plain", &format!("{doc}.txt")).to_string()).unwrap();
            std::fs::write(root.join(format!("{picture}.json")), meta(&picture, "image", "foto.jpg", "image/jpeg", &format!("{picture}.jpg")).to_string()).unwrap();
            std::fs::write(root.join(format!("{broken}.json")), "bozuk").unwrap();
            let content = json!({ "text": "bak", "attachments": [{ "id": doc, "path": "/eski/yer" }, { "id": picture }, { "id": broken }, { "id": gone }, { "name": "kimliksiz" }] });
            let message = store::insert_message(&data.conn().unwrap(), store::NewMessage { session_id: &session, role: "user", content: &content, status: "done", parent_session: None, model: None, provider: None, now: 5 }).unwrap();
            adopt_legacy(&data).unwrap();
            let conn = data.conn().unwrap();
            let kept = agent::get_any(&conn, &doc).unwrap().expect("the document is now agent memory");
            assert_eq!((kept.kind, kept.title.as_deref(), kept.session_id.as_deref()), (Kind::Document, Some("notlar.txt"), Some(session.as_str())));
            assert_eq!(agent::get_any(&conn, &picture).unwrap().map(|r| r.kind), Some(Kind::Image));
            assert!(agent::get_any(&conn, &broken).unwrap().is_none() && agent::get_any(&conn, &gone).unwrap().is_none());
            let updated = store::get_message(&conn, &message.id).unwrap().unwrap();
            let path = updated.content["attachments"][0]["path"].as_str().unwrap().to_string();
            assert!(path != "/eski/yer" && std::path::Path::new(&path).is_file(), "the message points at the file's new place: {path}");
            let left = unmoved(&data).unwrap();
            assert_eq!(left.count, 1, "the unreadable one is counted for the person");
            assert!(chat_dir(&data).join("sessions").is_dir(), "a folder with something left in it is kept");
            drop(conn);
            adopt_legacy(&data).unwrap();
            assert_eq!(unmoved(&data).unwrap().count, 1, "adopting runs once");
        }

        #[test]
        fn old_chat_media_is_adopted_from_this_profiles_own_folder_only() {
            let root = std::env::temp_dir().join(format!("bs-chat-adopt-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&root);
            let profile = "0123456789abcdef0123456789abcdef";
            let data = UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap();
            let session = store::create_session(&data.conn().unwrap(), "Sohbet", 1).unwrap().id;
            let (kept, gone) = (store::new_id(), store::new_id());
            let folder = media_root(&data).join(&session);
            std::fs::create_dir_all(&folder).unwrap();
            std::fs::write(folder.join(format!("{kept}.mp4")), b"video").unwrap();
            for (id, kind, name, file) in [(&kept, "video", "tatil.mp4", format!("{kept}.mp4")), (&gone, "file", "eski.zip", format!("{gone}.file.zip"))] {
                let meta = Attachment { id: id.clone(), kind: kind.into(), name: name.into(), mime: String::new(), bytes: 5, chars: None, truncated: false, path: format!("/elsewhere/{file}"), original: None, inside: None };
                std::fs::write(meta_path(&folder, id), serde_json::to_vec(&meta).unwrap()).unwrap();
            }
            let message = json!({ "text": "bak", "attachments": [{ "id": kept }, { "id": gone }] });
            store::insert_message(&data.conn().unwrap(), store::NewMessage { session_id: &session, role: "user", content: &message, status: "done", parent_session: None, model: None, provider: None, now: 2 }).unwrap();
            assert_eq!(adopt_media(&data).unwrap(), 1, "a file is found by its name in this profile's folder, wherever an older build said it was");
            let record = agent::get_any(&data.conn().unwrap(), &kept).unwrap().unwrap();
            assert_eq!((record.kind, record.mime.as_deref()), (Kind::Video, Some("video/mp4")));
            assert!(media_root(&data).is_dir(), "the old folder stays while something it lists is still missing");
            drop(data);
            let _ = std::fs::remove_dir_all(&root);
        }
    }
}
