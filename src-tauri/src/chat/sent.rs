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
        let changed = agent::hearing_changed().notified();
        tokio::pin!(changed);
        changed.as_mut().enable();
        let record = data.conn().map_err(|e| e.to_string()).and_then(|c| agent::get_any(&c, id).map_err(|e| e.to_string()))?;
        match record.as_ref().and_then(|r| r.heard.as_deref()) {
            Some("ready") => return Ok(record.map(|r| r.content).unwrap_or_default()),
            Some("failed") => return Err(crate::t!("core.listen.failed")),
            None => return Err(crate::t!("core.archive.file_missing")),
            _ => {
                crate::tools::listen::kick(app);
                changed.await;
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
        app.state::<AppState>().search.agent_changed_for(&data.profile_id);
        crate::alerts::emit_for(app, &data.profile_id, agent::CHANGED_EVENT, ());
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

#[cfg(test)]
mod tests {
    mod integration {
        use super::super::*;

        #[tokio::test(flavor = "multi_thread")]
        async fn a_recording_is_waited_for_until_it_is_heard_without_polling() {
            let t = crate::testing::TestApp::new("sent-hearing");
            let held = crate::testing::temp_data("sent-hearing-data");
            let data = held.arc();
            let id = crate::chat::store::new_id();
            data.conn().unwrap().execute("INSERT INTO agent_memory (id, kind, source, content, file_name, created_at, updated_at, heard) VALUES (?1, 'audio', 'chat', '', 'ses.m4a', 1, 1, 'pending')", rusqlite::params![id]).unwrap();
            let waiting = {
                let (app, data, id) = (t.handle().clone(), Arc::clone(&data), id.clone());
                tokio::spawn(async move { wait_for_hearing(&app, &data, &id).await })
            };
            tokio::task::yield_now().await;
            crate::agent::save_hearing(&data.conn().unwrap(), &id, Some(("Merhaba dedi", 1_000)), 2).unwrap();
            assert_eq!(waiting.await.unwrap().unwrap(), "Merhaba dedi");
            data.conn().unwrap().execute("UPDATE agent_memory SET heard = 'pending' WHERE id = ?1", rusqlite::params![id]).unwrap();
            let failing = {
                let (app, data, id) = (t.handle().clone(), Arc::clone(&data), id.clone());
                tokio::spawn(async move { wait_for_hearing(&app, &data, &id).await })
            };
            tokio::task::yield_now().await;
            crate::agent::save_hearing(&data.conn().unwrap(), &id, None, 3).unwrap();
            assert!(failing.await.unwrap().is_err());
            assert!(wait_for_hearing(t.handle(), &data, &crate::chat::store::new_id()).await.is_err(), "a missing record ends the wait");
        }
    }
}
