use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::engine::TurnInput;
use super::{session_dir, store};
use crate::error::{AppError, AppResult};
use crate::user_data::UserData;

const MAX_IMAGE_BYTES: usize = 25 * 1024 * 1024;
const IMAGE_SIDE: u32 = 1568;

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

fn attachment_meta_path(dir: &Path, id: &str) -> PathBuf {
    dir.join(format!("{id}.json"))
}

pub fn attach(data: &UserData, session: &str, name: &str, mime: &str, bytes: &[u8]) -> AppResult<Attachment> {
    if !store::is_id(session) {
        return Err(AppError::Validation(crate::t!("core.chat.not_found")));
    }
    let dir = session_dir(data, session);
    std::fs::create_dir_all(&dir)?;
    let id = store::new_id();
    let clean_name: String = name.chars().filter(|c| !c.is_control()).take(200).collect();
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
        if bytes.len() > crate::extract::MAX_IMPORT_BYTES {
            return Err(AppError::Validation(crate::t!("core.chat.file_too_large")));
        }
        let extracted = crate::extract::extract(&clean_name, bytes)?;
        let text = extracted.text.trim().to_string();
        if text.is_empty() {
            return Err(AppError::Validation(crate::t!("core.chat.no_text")));
        }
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
    std::fs::write(attachment_meta_path(&dir, &id), serde_json::to_vec(&attachment).map_err(|e| AppError::Internal(e.to_string()))?)?;
    Ok(attachment)
}

fn load_attachment(data: &UserData, session: &str, id: &str) -> AppResult<Attachment> {
    if !store::is_id(id) || !store::is_id(session) {
        return Err(AppError::Validation(crate::t!("core.chat.attachment_missing")));
    }
    let raw = std::fs::read(attachment_meta_path(&session_dir(data, session), id)).map_err(|_| AppError::Validation(crate::t!("core.chat.attachment_missing")))?;
    serde_json::from_slice(&raw).map_err(|_| AppError::Validation(crate::t!("core.chat.attachment_unreadable")))
}

pub fn session_documents(data: &UserData, session: &str) -> Vec<Attachment> {
    if !store::is_id(session) {
        return Vec::new();
    }
    let mut docs: Vec<Attachment> = std::fs::read_dir(session_dir(data, session))
        .map(|entries| {
            entries
                .flatten()
                .filter(|e| e.path().extension().map(|x| x == "json").unwrap_or(false))
                .filter_map(|e| std::fs::read(e.path()).ok())
                .filter_map(|raw| serde_json::from_slice::<Attachment>(&raw).ok())
                .filter(|a| a.kind == "document")
                .collect()
        })
        .unwrap_or_default();
    docs.sort_by(|a, b| a.name.cmp(&b.name));
    docs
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
    body.push_str(text);
    Ok(TurnInput { text: body, images: attachments.iter().filter(|a| a.kind == "image").map(|a| PathBuf::from(&a.path)).collect(), history: None })
}

#[cfg(test)]
pub(crate) fn turn_input(text: &str, attachments: &[Attachment]) -> AppResult<TurnInput> {
    compose(text, attachments, false)
}

pub fn prepare_turn(data: &UserData, session: &str, text: &str, attachment_ids: &[String]) -> AppResult<(Value, TurnInput)> {
    let attachments: Vec<Attachment> = attachment_ids.iter().map(|id| load_attachment(data, session, id)).collect::<AppResult<_>>()?;
    let stored = json!({
        "text": text,
        "attachments": attachments.iter().map(|a| json!({ "id": a.id, "kind": a.kind, "name": a.name, "chars": a.chars, "truncated": a.truncated, "path": a.path })).collect::<Vec<_>>(),
    });
    Ok((stored, compose(text, &attachments, crate::tools::registry::documents_enabled(data))?))
}

pub fn input_for(data: &UserData, session: &str, stored: &Value) -> AppResult<TurnInput> {
    let text = stored.get("text").and_then(Value::as_str).unwrap_or("");
    let ids: Vec<String> = stored
        .get("attachments")
        .and_then(Value::as_array)
        .map(|a| a.iter().filter_map(|x| x.get("id").and_then(Value::as_str).map(str::to_string)).collect())
        .unwrap_or_default();
    let attachments: Vec<Attachment> = ids.iter().filter_map(|id| load_attachment(data, session, id).ok()).collect();
    compose(text, &attachments, crate::tools::registry::documents_enabled(data))
}
