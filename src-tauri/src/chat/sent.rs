use std::path::PathBuf;
use std::sync::Arc;

use tauri::{AppHandle, Manager, Runtime};

use super::attachments::{compose, ingest, Attachment};
use crate::agent::{self, Owner};
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::user_data::UserData;

pub struct Incoming {
    pub name: String,
    pub mime: String,
    pub bytes: Vec<u8>,
}

pub struct Received {
    pub text: String,
    pub images: Vec<PathBuf>,
    pub kept: Vec<Attachment>,
}

async fn wait_for_hearing<R: Runtime>(app: &AppHandle<R>, data: &Arc<UserData>, id: &str) -> Result<String, String> {
    loop {
        let record = data.conn().map_err(|e| e.to_string()).and_then(|c| agent::get_any(&c, id).map_err(|e| e.to_string()))?;
        match record.as_ref().and_then(|r| r.heard.as_deref()) {
            Some("ready") => return Ok(record.map(|r| r.content).unwrap_or_default()),
            Some("failed") => return Err(crate::t!("core.listen.failed")),
            None => return Err(crate::t!("core.archive.file_missing")),
            _ => {
                crate::tools::listen::kick(app);
                tokio::time::sleep(std::time::Duration::from_millis(400)).await;
            }
        }
    }
}

fn heard_kind(a: &Attachment) -> bool {
    a.kind == "audio" || a.kind == "video"
}

pub async fn receive<R: Runtime>(app: &AppHandle<R>, data: &Arc<UserData>, owner: Owner, items: Vec<Incoming>, text: String) -> AppResult<Received> {
    let mut kept = Vec::new();
    for item in items {
        let shared = Arc::clone(data);
        let source = Owner { source: owner.source, session: owner.session.clone(), speaker: owner.speaker.clone() };
        let attachment = tauri::async_runtime::spawn_blocking(move || ingest(&shared, &source, &item.name, &item.mime, &item.bytes)).await.map_err(|e| AppError::Internal(e.to_string()))??;
        kept.push(attachment);
    }
    if !kept.is_empty() {
        app.state::<AppState>().search.agent_changed();
        crate::alerts::emit_all(app, agent::CHANGED_EVENT, ());
    }
    if kept.iter().any(heard_kind) {
        crate::tools::listen::kick(app);
    }
    let mut heard = Vec::new();
    for a in kept.iter().filter(|a| heard_kind(a)) {
        heard.push(match wait_for_hearing(app, data, &a.id).await {
            Ok(said) => crate::t!("ai.chat.api.audio_heard", report = crate::tools::listen::with_notice(&said)),
            Err(e) => crate::t!("ai.chat.api.audio_unheard", name = a.name.replace('"', "'"), error = e),
        });
    }
    let rest: Vec<Attachment> = kept.iter().filter(|a| !heard_kind(a)).cloned().collect();
    let body = heard.into_iter().chain(std::iter::once(text)).filter(|p| !p.trim().is_empty()).collect::<Vec<_>>().join("\n\n");
    let input = compose(&body, &rest, crate::tools::registry::documents_enabled(data), false)?;
    Ok(Received { text: input.text, images: input.images, kept })
}
