use std::path::{Path, PathBuf};

use rusqlite::params;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::engine::TurnInput;
use super::{chat_dir, store};
use crate::agent::{self, Kind, Record};
use crate::error::{AppError, AppResult};
use crate::user_data::UserData;

const MAX_IMAGE_BYTES: usize = 25 * 1024 * 1024;
pub const MAX_MEDIA_BYTES: usize = 500 * 1024 * 1024;
const IMAGE_SIDE: u32 = 1568;
const LEGACY_SETTING: &str = "agent.legacy_attachments";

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
}

fn staging_root(data: &UserData) -> PathBuf {
    chat_dir(data).join("staging")
}

fn staging_dir(data: &UserData, session: &str) -> PathBuf {
    staging_root(data).join(session)
}

fn media_dir(data: &UserData, session: &str) -> PathBuf {
    chat_dir(data).join("media").join(session)
}

pub fn remove_media(data: &UserData, session: &str) {
    if store::is_id(session) {
        let _ = std::fs::remove_dir_all(media_dir(data, session));
    }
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
    })
}

pub fn attach(data: &UserData, session: &str, name: &str, mime: &str, bytes: &[u8]) -> AppResult<Attachment> {
    if !store::is_id(session) {
        return Err(AppError::Validation(crate::t!("core.chat.not_found")));
    }
    let dir = staging_dir(data, session);
    std::fs::create_dir_all(&dir)?;
    let id = store::new_id();
    let clean_name: String = name.chars().filter(|c| !c.is_control()).take(200).collect();
    if bytes.is_empty() {
        return Err(AppError::Validation(crate::t!("core.media.empty")));
    }
    if bytes.len() > MAX_MEDIA_BYTES {
        return Err(AppError::Validation(crate::t!("core.chat.media_too_large", mb = MAX_MEDIA_BYTES / (1024 * 1024))));
    }
    if let Some(kind) = crate::media::kind_of(Path::new(&clean_name)) {
        let ext = crate::media::extension(Path::new(&clean_name));
        return keep_as_is(&dir, &id, kind, &format!("{id}.{ext}"), clean_name, mime, bytes);
    }
    let sniffed = image::guess_format(bytes).ok().filter(|f| matches!(f, image::ImageFormat::Jpeg | image::ImageFormat::Png | image::ImageFormat::WebP | image::ImageFormat::Gif));
    let is_image = sniffed.is_some() || (mime.starts_with("image/") && ["image/jpeg", "image/png", "image/webp", "image/gif"].contains(&mime));
    let attachment = if is_image {
        if bytes.len() > MAX_IMAGE_BYTES {
            return Err(AppError::Validation(crate::t!("core.chat.image_too_large")));
        }
        let img = image::load_from_memory(bytes).map_err(|_| AppError::Validation(crate::t!("core.chat.image_unreadable")))?;
        let img = if img.width().max(img.height()) > IMAGE_SIDE { img.resize(IMAGE_SIDE, IMAGE_SIDE, image::imageops::FilterType::Triangle) } else { img };
        let path = dir.join(format!("{id}.jpg"));
        img.to_rgb8().save_with_format(&path, image::ImageFormat::Jpeg).map_err(|e| AppError::Internal(e.to_string()))?;
        let size = std::fs::metadata(&path)?.len();
        Attachment { id: id.clone(), kind: "image".into(), name: clean_name, mime: "image/jpeg".into(), bytes: size, chars: None, truncated: false, path: path.to_string_lossy().into_owned() }
    } else {
        let extracted = (bytes.len() <= crate::extract::MAX_IMPORT_BYTES).then(|| crate::extract::extract(&clean_name, bytes).ok()).flatten();
        let Some(text) = extracted.map(|e| e.text.trim().to_string()).filter(|t| !t.is_empty()) else {
            let ext: String = crate::media::extension(Path::new(&clean_name)).chars().filter(char::is_ascii_alphanumeric).take(12).collect();
            let file_name = if ext.is_empty() { format!("{id}.file") } else { format!("{id}.file.{ext}") };
            return keep_as_is(&dir, &id, "file", &file_name, clean_name, mime, bytes);
        };
        let path = dir.join(format!("{id}.txt"));
        std::fs::write(&path, &text)?;
        Attachment {
            id: id.clone(),
            kind: "document".into(),
            name: clean_name,
            mime: mime.to_string(),
            bytes: bytes.len() as u64,
            chars: Some(text.chars().count() as u64),
            truncated: false,
            path: path.to_string_lossy().into_owned(),
        }
    };
    std::fs::write(meta_path(&dir, &id), serde_json::to_vec(&attachment).map_err(|e| AppError::Internal(e.to_string()))?)?;
    Ok(attachment)
}

fn keep_as_is(dir: &Path, id: &str, kind: &str, file_name: &str, name: String, mime: &str, bytes: &[u8]) -> AppResult<Attachment> {
    let path = dir.join(file_name);
    std::fs::write(&path, bytes)?;
    let attachment = Attachment { id: id.to_string(), kind: kind.into(), name, mime: mime.to_string(), bytes: bytes.len() as u64, chars: None, truncated: false, path: path.to_string_lossy().into_owned() };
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
    if let Some(found) = staged(data, session, id) {
        return Ok(found);
    }
    let raw = std::fs::read(meta_path(&media_dir(data, session), id)).map_err(|_| AppError::Validation(crate::t!("core.chat.attachment_missing")))?;
    serde_json::from_slice(&raw).map_err(|_| AppError::Validation(crate::t!("core.chat.attachment_missing")))
}

fn is_media(a: &Attachment) -> bool {
    a.kind == "video" || a.kind == "audio" || a.kind == "file"
}

fn keep_media(data: &UserData, session: &str, a: &Attachment) -> AppResult<Attachment> {
    let source = Path::new(&a.path);
    let dir = media_dir(data, session);
    if source.starts_with(&dir) {
        return Ok(a.clone());
    }
    std::fs::create_dir_all(&dir)?;
    let target = dir.join(source.file_name().ok_or_else(|| AppError::Validation(crate::t!("core.chat.attachment_missing")))?);
    if std::fs::rename(source, &target).is_err() {
        std::fs::copy(source, &target)?;
        let _ = std::fs::remove_file(source);
    }
    let kept = Attachment { path: target.to_string_lossy().into_owned(), ..a.clone() };
    std::fs::write(meta_path(&dir, &a.id), serde_json::to_vec(&kept).map_err(|e| AppError::Internal(e.to_string()))?)?;
    let _ = std::fs::remove_file(meta_path(&staging_dir(data, session), &a.id));
    Ok(kept)
}

pub fn discard(data: &UserData, session: &str, id: &str) -> AppResult<()> {
    if !store::is_id(id) || !store::is_id(session) {
        return Ok(());
    }
    let dir = staging_dir(data, session);
    if let Some(a) = staged(data, session, id) {
        let _ = std::fs::remove_file(&a.path);
    }
    let _ = std::fs::remove_file(meta_path(&dir, id));
    let _ = std::fs::remove_dir(&dir);
    Ok(())
}

pub fn clear_staging(data: &UserData, session: Option<&str>) {
    let target = match session {
        Some(s) if store::is_id(s) => staging_dir(data, s),
        Some(_) => return,
        None => staging_root(data),
    };
    let _ = std::fs::remove_dir_all(target);
}

fn promote(data: &UserData, session: &str, a: &Attachment, now: i64) -> AppResult<Attachment> {
    if is_media(a) {
        return keep_media(data, session, a);
    }
    let kind = if a.kind == "image" { Kind::Image } else { Kind::Document };
    let conn = data.conn()?;
    let record = agent::promote(
        data,
        &conn,
        session,
        &agent::Staged { id: &a.id, kind, name: &a.name, mime: &a.mime, bytes: a.bytes as i64, chars: a.chars.unwrap_or(0) as i64, path: Path::new(&a.path) },
        now,
    )?;
    drop(conn);
    let _ = std::fs::remove_file(meta_path(&staging_dir(data, session), &a.id));
    from_record(data, &record).ok_or_else(|| AppError::Internal(crate::t!("core.agent.not_saved")))
}

fn document_block(a: &Attachment, content: &str, documents_tool: bool) -> String {
    let name = a.name.replace('"', "'");
    let total = content.chars().count();
    if total <= crate::tools::documents::EMBED_LIMIT {
        return format!("<document id=\"{}\" name=\"{name}\" chars=\"{total}\"{}>\n{content}\n</document>\n\n", a.id, if a.truncated { " truncated=\"true\"" } else { "" });
    }
    if documents_tool {
        let preview: String = content.chars().take(2_000).collect();
        return format!(
            "<document id=\"{}\" name=\"{name}\" chars=\"{total}\" mode=\"tools\">\n{preview}\n[…]\n</document>\n{}\n\n",
            a.id,
            crate::t!("ai.chat.long_document", id = a.id)
        );
    }
    let cut = crate::tools::documents::CUT_LIMIT;
    let kept: String = content.chars().take(cut).collect();
    let truncated = total > cut || a.truncated;
    format!("<document id=\"{}\" name=\"{name}\" chars=\"{total}\"{}>\n{kept}\n</document>\n\n", a.id, if truncated { " truncated=\"true\"" } else { "" })
}

pub(crate) fn compose(text: &str, attachments: &[Attachment], documents_tool: bool) -> AppResult<TurnInput> {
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
    for a in attachments.iter().filter(|a| is_media(a)) {
        let size = format!("{:.1} MB", a.bytes as f64 / (1024.0 * 1024.0));
        let name = a.name.replace('"', "'");
        body.push_str(&match a.kind.as_str() {
            "video" => crate::t!("ai.chat.video_file", name = name, size = size, path = a.path),
            "audio" => crate::t!("ai.chat.audio_file", name = name, size = size, path = a.path),
            _ => crate::t!("ai.chat.other_file", name = name, size = size, path = a.path),
        });
        body.push_str("\n\n");
    }
    body.push_str(text);
    Ok(TurnInput { text: body, images: images.iter().map(|a| PathBuf::from(&a.path)).collect(), history: None })
}

#[cfg(test)]
pub(crate) fn turn_input(text: &str, attachments: &[Attachment]) -> AppResult<TurnInput> {
    compose(text, attachments, false)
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
    let input = compose(text, &attachments, crate::tools::registry::documents_enabled(data))?;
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
    Ok(with_focus(data, session, compose(text, &attachments, crate::tools::registry::documents_enabled(data))?, stored))
}

pub fn resolve_paths(data: &UserData, content: &mut Value) {
    let Some(list) = content.get_mut("attachments").and_then(Value::as_array_mut) else { return };
    let Ok(conn) = data.conn() else { return };
    for item in list.iter_mut() {
        let Some(id) = item.get("id").and_then(Value::as_str).map(str::to_string) else { continue };
        if let Some(path) = agent::get_any(&conn, &id).ok().flatten().and_then(|r| agent::file_path(data, &r)) {
            item["path"] = json!(path.to_string_lossy());
        }
    }
}

pub fn adopt_legacy(data: &UserData) -> AppResult<()> {
    let root = chat_dir(data).join("sessions");
    if crate::db::get_setting(&*data.conn()?, LEGACY_SETTING)?.is_some() {
        return Ok(());
    }
    if root.is_dir() {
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
                            let meta = std::fs::read(root.join(&session).join(format!("{id}.json"))).ok().and_then(|b| serde_json::from_slice::<Attachment>(&b).ok());
                            match meta.filter(|m| Path::new(&m.path).is_file()) {
                                Some(m) => {
                                    let kind = if m.kind == "image" { Kind::Image } else { Kind::Document };
                                    let conn = data.conn()?;
                                    let record = agent::promote(
                                        data,
                                        &conn,
                                        &session,
                                        &agent::Staged { id: &m.id, kind, name: &m.name, mime: &m.mime, bytes: m.bytes as i64, chars: m.chars.unwrap_or(0) as i64, path: Path::new(&m.path) },
                                        created_at,
                                    )?;
                                    from_record(data, &record)
                                }
                                None => None,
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
        let _ = std::fs::remove_dir_all(&root);
    }
    crate::db::set_setting(&*data.conn()?, LEGACY_SETTING, "1")?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn audio_video_and_any_other_file_is_kept_on_disk_and_handed_to_the_model_by_path() {
        let root = std::env::temp_dir().join(format!("bs-chat-media-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let profile = "0123456789abcdef0123456789abcdef";
        let data = UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap();
        let session = store::new_id();
        let clip = attach(&data, &session, "doğum günü.mp4", "video/mp4", b"video-bytes").unwrap();
        let song = attach(&data, &session, "şarkı.mp3", "audio/mpeg", b"audio-bytes").unwrap();
        let archive = attach(&data, &session, "fotoğraflar.zip", "application/zip", b"PK\x03\x04zip-bytes").unwrap();
        let broken = attach(&data, &session, "taranmış.pdf", "application/pdf", b"not really a pdf").unwrap();
        let bare = attach(&data, &session, "Makefile.json", "", &[0u8, 159, 146, 150]).unwrap();
        assert_eq!((clip.kind.as_str(), song.kind.as_str(), archive.kind.as_str(), broken.kind.as_str(), bare.kind.as_str()), ("video", "audio", "file", "file", "file"), "what can't be read as text still comes along");
        assert!(bare.path.ends_with(".file.json"), "a kept file never takes the name of its own metadata");
        let (stored, input) = prepare_turn(&data, &session, "bak", &[clip.id.clone(), song.id.clone(), archive.id.clone(), broken.id.clone(), bare.id.clone()], None).unwrap();
        let zip = media_dir(&data, &session).join(format!("{}.file.zip", archive.id));
        assert_eq!(std::fs::read(&zip).unwrap(), b"PK\x03\x04zip-bytes");
        assert!(input.text.contains(&zip.to_string_lossy().into_owned()) && input.text.contains("fotoğraflar.zip"));
        let kept = media_dir(&data, &session).join(format!("{}.mp4", clip.id));
        assert_eq!(std::fs::read(&kept).unwrap(), b"video-bytes", "the file moves out of staging and stays with the conversation");
        assert!(input.text.contains(&kept.to_string_lossy().into_owned()), "the model gets the path to inspect it with its tools");
        assert!(input.images.is_empty());
        let again = input_for(&data, &session, &stored).unwrap();
        assert!(again.text.contains(&kept.to_string_lossy().into_owned()), "a later turn still finds it");
        remove_media(&data, &session);
        assert!(!kept.exists());
        drop(data);
        let _ = std::fs::remove_dir_all(&root);
    }
}
