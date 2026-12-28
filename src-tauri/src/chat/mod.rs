pub mod api;
pub mod association;
mod attachments;
pub mod claude;
pub mod codex;
pub mod engine;
pub mod files;
pub mod grok;
pub mod limits;
pub mod names;
pub mod sent;
mod prompt;
pub mod store;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Runtime};
use tokio_util::sync::CancellationToken;

pub use attachments::{adopt_legacy, adopt_media, attach, ingest, unmoved, Unmoved, MAX_MEDIA_BYTES, clear_staging, discard, input_for, prepare_turn, resolve_paths, source_of, Attachment, Focus};
#[cfg(test)]
pub(crate) use attachments::{compose, turn_input};
pub use engine::{Provider, TurnEvent, TurnInput, TurnOutcome};
#[cfg(test)]
pub(crate) use prompt::extra_tools;
#[cfg(test)]
pub use prompt::render_prompt;
pub use prompt::{day_bounds, day_label, iso_day, iso_time, render_engrave_prompt, render_mcp_instructions, render_mcp_persona, render_prompt_with, render_specter_prompt, render_spectral_prompt, archive_text, Archive, Persona, Projection};
use crate::error::{AppError, AppResult};
use crate::i18n::Lang;
use crate::user_data::UserData;

pub const MESSAGE_EVENT: &str = "chat://message";
pub const SESSION_EVENT: &str = "chat://session";
pub const TALK_PART_EVENT: &str = "chat://talk-part";
pub const TALK_STAGE_EVENT: &str = "chat://talk-stage";
pub const SESSIONS_EVENT: &str = "chat://sessions";
pub const SETTINGS_EVENT: &str = "chat://settings";
pub const SUMMARY_ROLE: &str = "summary";

pub fn turn_reminder() -> String {
    crate::t!("ai.chat.turn_reminder", now = prompt::now_line())
}

pub fn hidden_note(recalled: &str, tail: &str, style: &str) -> String {
    format!("{recalled}{}{tail}{style}", turn_reminder())
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct ChatSettings {
    pub provider: Provider,
    pub model: String,
    pub codex_model: String,
    pub grok_model: String,
    pub api_model: String,
    pub effort: String,
    pub context_tokens: u32,
    pub max_turns: u32,
    pub query_count: u32,
    pub retrieval_size: u32,
    pub association: bool,
    pub association_size: u32,
    pub auto_speak: bool,
    pub talking_face: Option<bool>,
    pub summary_every: u32,
    pub specter: String,
}

impl Default for ChatSettings {
    fn default() -> Self {
        Self {
            provider: Provider::Claude,
            model: "haiku".into(),
            codex_model: String::new(),
            grok_model: String::new(),
            api_model: String::new(),
            effort: "medium".into(),
            context_tokens: 250_000,
            max_turns: 24,
            query_count: 5,
            retrieval_size: 10,
            association: true,
            association_size: 5,
            auto_speak: false,
            talking_face: None,
            summary_every: 5,
            specter: String::new(),
        }
    }
}

pub const EFFORTS: [&str; 5] = ["low", "medium", "high", "xhigh", "max"];
const SETTINGS_KEY: &str = "chat.settings";

impl ChatSettings {
    pub fn validate(mut self) -> AppResult<Self> {
        let valid = |m: &str| m.len() <= 200 && !m.starts_with('-') && m.chars().all(|c| c.is_ascii_alphanumeric() || "._:-/[]@+".contains(c));
        self.model = self.model.trim().to_string();
        self.codex_model = self.codex_model.trim().to_string();
        self.grok_model = self.grok_model.trim().to_string();
        self.api_model = self.api_model.trim().to_string();
        if self.model.is_empty() || !valid(&self.model) || !valid(&self.codex_model) || !valid(&self.grok_model) || !valid(&self.api_model) {
            return Err(AppError::Validation(crate::t!("core.chat.settings.model_name")));
        }
        if self.provider == Provider::Api && !self.api_model.is_empty() && !self.api_model.contains('/') {
            return Err(AppError::Validation(crate::t!("core.chat.settings.api_model")));
        }
        if !EFFORTS.contains(&self.effort.as_str()) {
            return Err(AppError::Validation(crate::t!("core.chat.settings.effort")));
        }
        if !(CONTEXT_MIN..=CONTEXT_MAX).contains(&self.context_tokens) {
            return Err(AppError::Validation(crate::t!("core.chat.settings.context")));
        }
        if !(1..=100).contains(&self.max_turns) {
            return Err(AppError::Validation(crate::t!("core.chat.settings.max_turns")));
        }
        if !(1..=10).contains(&self.query_count) {
            return Err(AppError::Validation(crate::t!("core.chat.settings.query_count")));
        }
        if !(3..=50).contains(&self.retrieval_size) {
            return Err(AppError::Validation(crate::t!("core.chat.settings.retrieval_size")));
        }
        if !(1..=10).contains(&self.association_size) {
            return Err(AppError::Validation(crate::t!("core.chat.settings.association_size")));
        }
        if !(1..=50).contains(&self.summary_every) {
            return Err(AppError::Validation(crate::t!("core.chat.settings.summary_every")));
        }
        self.specter = self.specter.trim().to_string();
        if self.specter.len() > 64 || !self.specter.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
            return Err(AppError::Validation(crate::t!("core.chat.settings.specter")));
        }
        Ok(self)
    }
}

pub const CONTEXT_MIN: u32 = crate::rules::LOCAL.context_min_tokens as u32;
pub const CONTEXT_MAX: u32 = crate::rules::LOCAL.context_max_tokens as u32;

pub fn load_settings(data: &UserData) -> AppResult<ChatSettings> {
    load_settings_from(&*data.conn()?)
}

pub fn claude_alias(model: &str) -> &str {
    match model {
        "claude-haiku-5-5" => "haiku",
        "claude-sonnet-5-5" => "sonnet",
        "claude-opus-5-5" => "opus",
        other => other,
    }
}

pub fn load_settings_from(conn: &rusqlite::Connection) -> AppResult<ChatSettings> {
    let raw = crate::db::get_setting(conn, SETTINGS_KEY)?;
    let clamp = |s: ChatSettings| ChatSettings { context_tokens: s.context_tokens.clamp(CONTEXT_MIN, CONTEXT_MAX), model: claude_alias(&s.model).to_string(), ..s };
    let settings: ChatSettings = crate::lenient::settings(raw.as_deref(), |s: &ChatSettings| clamp(s.clone()).validate().is_ok());
    Ok(clamp(settings))
}

pub fn save_settings(data: &UserData, settings: ChatSettings) -> AppResult<ChatSettings> {
    store_settings(&*data.conn()?, settings)
}

pub fn store_settings(conn: &rusqlite::Connection, settings: ChatSettings) -> AppResult<ChatSettings> {
    let settings = settings.validate()?;
    crate::db::set_setting(conn, SETTINGS_KEY, &serde_json::to_string(&settings).map_err(|e| AppError::Internal(e.to_string()))?)?;
    Ok(settings)
}

#[derive(Default)]
pub struct Chat {
    running: Mutex<HashMap<String, (u64, CancellationToken, String)>>,
    live: Mutex<HashMap<String, Value>>,
    next_turn: AtomicU64,
    pub claude_login: engine::Login,
    pub codex_login: engine::Login,
    pub grok_login: engine::Login,
    pub claude_installing: AtomicBool,
    pub codex_installing: AtomicBool,
    pub grok_installing: AtomicBool,
    pub gateway: api::Gateway,
    codex_models: tokio::sync::Mutex<Option<(engine::Home, Instant, Vec<codex::CodexModel>)>>,
    grok_models: tokio::sync::Mutex<Option<(engine::Home, Instant, Vec<grok::GrokModel>)>>,
}

pub struct TurnGuard {
    chat: Arc<Chat>,
    session: String,
    id: u64,
    pub token: CancellationToken,
    _run: crate::tools::running::Run,
}

impl Drop for TurnGuard {
    fn drop(&mut self) {
        self.token.cancel();
        if let Ok(mut running) = self.chat.running.lock() {
            if running.get(&self.session).map(|(id, _, _)| *id == self.id).unwrap_or(false) {
                running.remove(&self.session);
            }
        }
    }
}

impl Chat {
    pub fn begin(self: &Arc<Self>, session: &str, profile: &str) -> AppResult<TurnGuard> {
        let mut running = self.running.lock().map_err(|_| AppError::Internal(crate::t!("core.chat.state_unreadable")))?;
        if running.contains_key(session) {
            return Err(AppError::Validation(crate::t!("core.chat.busy")));
        }
        let id = self.next_turn.fetch_add(1, Ordering::SeqCst);
        let token = CancellationToken::new();
        running.insert(session.to_string(), (id, token.clone(), profile.to_string()));
        let run = crate::tools::running::Run::new(profile, crate::tools::running::chat_scope(session), token.clone());
        Ok(TurnGuard { chat: Arc::clone(self), session: session.to_string(), id, token, _run: run })
    }

    pub async fn codex_catalog(&self, exe: &Path, home: &engine::Home) -> Vec<codex::CodexModel> {
        let mut slot = self.codex_models.lock().await;
        if let Some((owner, at, list)) = slot.as_ref() {
            if owner == home && at.elapsed() < Duration::from_secs(crate::rules::LOCAL.engine_catalog_seconds as u64) && !list.is_empty() {
                return list.clone();
            }
        }
        let list = codex::models(exe, home).await.unwrap_or_default();
        if !list.is_empty() {
            *slot = Some((home.clone(), Instant::now(), list.clone()));
        }
        list
    }

    pub async fn grok_catalog(&self, exe: &Path, home: &engine::Home) -> Vec<grok::GrokModel> {
        let mut slot = self.grok_models.lock().await;
        if let Some((owner, at, list)) = slot.as_ref() {
            if owner == home && at.elapsed() < Duration::from_secs(crate::rules::LOCAL.engine_catalog_seconds as u64) && !list.is_empty() {
                return list.clone();
            }
        }
        let list = grok::models(exe, home).await.unwrap_or_default();
        if !list.is_empty() {
            *slot = Some((home.clone(), Instant::now(), list.clone()));
        }
        list
    }

    pub async fn forget_grok_catalog(&self) {
        *self.grok_models.lock().await = None;
    }

    pub fn running_sessions(&self, profile: &str) -> Vec<String> {
        self.running.lock().map(|r| r.iter().filter(|(_, (_, _, owner))| owner == profile).map(|(session, _)| session.clone()).collect()).unwrap_or_default()
    }

    pub fn set_live(&self, message: &str, content: &Value) {
        if let Ok(mut live) = self.live.lock() {
            live.insert(message.to_string(), content.clone());
        }
    }

    pub fn live(&self, message: &str) -> Option<Value> {
        self.live.lock().ok()?.get(message).cloned()
    }

    pub fn end_live(&self, message: &str) {
        if let Ok(mut live) = self.live.lock() {
            live.remove(message);
        }
    }

    pub fn is_running(&self, session: &str) -> bool {
        self.running.lock().map(|r| r.contains_key(session)).unwrap_or(true)
    }

    pub fn stop(&self, session: &str) {
        match self.running.lock().ok().and_then(|r| r.get(session).cloned()) {
            Some((_, token, _)) => token.cancel(),
            None => {
                crate::tools::running::cancel(&crate::tools::running::wake_scope(session));
            }
        }
    }

    pub fn stop_all(&self) {
        if let Ok(r) = self.running.lock() {
            for (_, token, owner) in r.values() {
                token.cancel();
                crate::tools::running::cancel_profile(owner);
            }
        }
    }

    pub fn stop_profile(&self, profile: &str) {
        if let Ok(r) = self.running.lock() {
            for (_, token, owner) in r.values() {
                if owner == profile {
                    token.cancel();
                }
            }
        }
        crate::tools::running::cancel_profile(profile);
    }
}

pub fn turn_dir(data: &UserData) -> PathBuf {
    let internal = chat_dir(data).join("workspace");
    let _ = std::fs::create_dir_all(&internal);
    let shared = crate::tools::registry::enabled(data, crate::tools::registry::SYSTEM).then(|| crate::tools::computer::load(data).ok()).flatten().map(|s| s.workspace());
    shared.filter(|w| std::fs::create_dir_all(w).is_ok()).unwrap_or(internal)
}

pub fn transcript_dirs(data: &UserData) -> Vec<PathBuf> {
    let mut dirs = vec![chat_dir(data).join("workspace")];
    if let Ok(settings) = crate::tools::computer::load(data) {
        dirs.push(settings.workspace());
    }
    dirs
}

pub fn chat_dir(data: &UserData) -> PathBuf {
    data.recordings_dir.parent().map(|p| p.join("chat")).unwrap_or_else(|| PathBuf::from("chat"))
}


pub fn origin_note(origin: &Value) -> String {
    let name = origin.get("name").and_then(Value::as_str).unwrap_or("");
    match origin.get("kind").and_then(Value::as_str) {
        Some("collective") => {
            let standing = match origin.get("standing").and_then(|s| serde_json::from_value::<collective_protocol::discovery::Prestige>(s.clone()).ok()) {
                Some(p) => crate::t!("ai.chat.collective_standing", score = crate::collective::format_score(p.score), raters = p.raters, months = collective_protocol::ratings::WINDOW_MONTHS),
                None => crate::t!("ai.chat.collective_standing_new"),
            };
            let mut from = format!("{} {standing}", crate::t!("ai.chat.collective_from", name = name));
            if let Some(room) = origin.get("room").filter(|r| r.is_object()) {
                from = format!("{from}\n{}", room_facts(room, name));
                let said = room_said(room, name);
                if !said.is_empty() {
                    from = format!("{from}\n{said}");
                }
            }
            return match origin.get("offer").filter(|o| o.is_object()) {
                Some(offer) => {
                    let deadline = offer.get("deadline_at").and_then(Value::as_i64).map(iso_time).unwrap_or_default();
                    let price = crate::collective::format_credits(offer.get("price_micro").and_then(Value::as_i64).unwrap_or(0));
                    format!("{from}\n{}", crate::t!("ai.chat.collective_offer_accepted", name = name, offer = offer.get("id").and_then(Value::as_str).unwrap_or(""), price = price, deadline = deadline))
                }
                None => from,
            };
        }
        Some("collective_reply") => {
            let conversation = origin.get("conversation").and_then(Value::as_str).unwrap_or("");
            let mut note = match origin.get("room").and_then(Value::as_str) {
                Some(room) => crate::t!("ai.chat.collective_room_reply", name = name, room = room, conversation = conversation),
                None => crate::t!("ai.chat.collective_reply", name = name, conversation = conversation),
            };
            if let Some(offer) = origin.get("offer").filter(|o| o.is_object()) {
                note.push('\n');
                note.push_str(&crate::t!("ai.chat.collective_offer", name = name, offer = offer.to_string()));
            }
            if let Some(id) = origin.get("delivers").and_then(Value::as_str) {
                note.push('\n');
                note.push_str(&crate::t!("ai.chat.collective_offer_delivered", name = name, offer = id));
            }
            return note;
        }
        Some("collective_offer") => return format!("({})", crate::t!("ai.chat.collective_offer_note", name = name, offer = origin.get("offer").and_then(Value::as_str).unwrap_or(""), conversation = origin.get("conversation").and_then(Value::as_str).unwrap_or(""))),
        Some("collective_dropped") => {
            let conversation = origin.get("conversation").and_then(Value::as_str).unwrap_or("");
            return match origin.get("room").and_then(Value::as_str) {
                Some(room) => crate::t!("ai.chat.collective_room_dropped_note", name = name, room = room, conversation = conversation),
                None => crate::t!("ai.chat.collective_dropped_note", name = name, conversation = conversation),
            };
        }
        _ => {}
    }
    let event = origin.get("event").and_then(Value::as_str).map(str::trim).filter(|e| !e.is_empty());
    match event {
        Some(event) => crate::t!("ai.chat.trigger_event", name = name, event = event),
        None => crate::t!("ai.chat.trigger", name = name),
    }
}

fn strings(value: Option<&Value>) -> Vec<String> {
    value.and_then(Value::as_array).map(|l| l.iter().filter_map(Value::as_str).map(str::to_string).collect()).unwrap_or_default()
}

fn room_name(room: &Value, id: &str, caller: &str) -> String {
    if room.get("me").and_then(Value::as_str) == Some(id) {
        return crate::t!("ai.chat.collective_room_you");
    }
    room.get("people").and_then(Value::as_array).into_iter().flatten().find(|p| p.get("id").and_then(Value::as_str) == Some(id)).and_then(|p| p.get("name").and_then(Value::as_str)).map(str::to_string).unwrap_or_else(|| if id.is_empty() { caller.to_string() } else { id.chars().take(12).collect() })
}

pub fn room_facts(room: &Value, caller: &str) -> String {
    let me = room.get("me").and_then(Value::as_str).unwrap_or("");
    let others: Vec<String> = room
        .get("people")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter(|p| p.get("id").and_then(Value::as_str) != Some(me))
        .map(|p| {
            let name = p.get("name").and_then(Value::as_str).unwrap_or("").to_string();
            let specters = strings(p.get("specters"));
            if specters.is_empty() { name } else { crate::t!("ai.chat.collective_room_person", name = name, specters = specters.join(", ")) }
        })
        .collect();
    let people = if others.is_empty() { crate::t!("ai.chat.collective_room_alone", caller = caller) } else { crate::t!("ai.chat.collective_room", caller = caller, people = others.join("; ")) };
    let to: Vec<String> = strings(room.get("to")).iter().map(|id| room_name(room, id, caller)).collect();
    if to.is_empty() {
        return people;
    }
    format!("{people}\n{}", crate::t!("ai.chat.collective_room_to", caller = caller, to = to.join(", ")))
}

pub fn room_said(room: &Value, caller: &str) -> String {
    let lines: Vec<String> = room
        .get("said")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .map(|line| {
            let name = line.get("name").and_then(Value::as_str).filter(|n| !n.is_empty()).map(str::to_string).unwrap_or_else(|| room_name(room, line.get("from").and_then(Value::as_str).unwrap_or(""), caller));
            let text = line.get("text").and_then(Value::as_str).unwrap_or("").trim().to_string();
            let to: Vec<String> = strings(line.get("to")).iter().map(|id| room_name(room, id, caller)).collect();
            let mut said = if to.is_empty() { crate::t!("ai.chat.collective_room_line", name = name, text = text) } else { crate::t!("ai.chat.collective_room_line_to", name = name, to = to.join(", "), text = text) };
            let files: Vec<String> = line.get("files").and_then(Value::as_array).into_iter().flatten().filter_map(|f| Some(format!("{} [document_id: {}]", f.get("name")?.as_str()?, f.get("id")?.as_str()?))).collect();
            if !files.is_empty() {
                said = format!("{said} {}", crate::t!("ai.chat.collective_room_files", files = files.join(", ")));
            }
            said
        })
        .collect();
    if lines.is_empty() {
        return String::new();
    }
    format!("{}\n{}", crate::t!("ai.chat.collective_room_said"), lines.join("\n"))
}

pub fn artifact_refs(content: &Value) -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> = Vec::new();
    let blocks = content.get("blocks").and_then(Value::as_array).cloned().unwrap_or_default();
    for block in blocks {
        let name = block.get("name").and_then(Value::as_str).unwrap_or("");
        let writes = ["artifact_create", "artifact_str_replace", "artifact_insert"].iter().any(|t| name.ends_with(t));
        if block.get("type").and_then(Value::as_str) != Some("tool") || !writes || block.get("status").and_then(Value::as_str) != Some("done") {
            continue;
        }
        let Some(result) = block.get("result").and_then(Value::as_str) else { continue };
        let Some(start) = result.find('{') else { continue };
        let Ok(parsed) = serde_json::from_str::<Value>(&result[start..]) else { continue };
        let (Some(id), Some(title)) = (parsed.pointer("/artifact/id").and_then(Value::as_str), parsed.pointer("/artifact/title").and_then(Value::as_str)) else { continue };
        out.retain(|(known, _)| known != id);
        out.push((id.to_string(), title.to_string()));
    }
    out
}

pub fn is_silent(content: &Value) -> bool {
    content.get("silent").and_then(Value::as_bool).unwrap_or(false)
}

pub(crate) fn message_text(message: &store::Message) -> String {
    if message.role == "user" {
        let mut text = message.content.get("text").and_then(Value::as_str).unwrap_or("").to_string();
        if let Some(room) = message.content.pointer("/origin/room").filter(|r| r.is_object()) {
            let caller = message.content.pointer("/origin/name").and_then(Value::as_str).unwrap_or("");
            let said = room_said(room, caller);
            if !said.is_empty() {
                text = format!("{said}\n\n{text}");
            }
        }
        if let (Some(id), Some(title)) = (message.content.pointer("/artifact/id").and_then(Value::as_str), message.content.pointer("/artifact/title").and_then(Value::as_str)) {
            text = crate::t!("ai.chat.artifact_about", title = title, id = id, text = text);
        }
        let names: Vec<String> = message
            .content
            .get("attachments")
            .and_then(Value::as_array)
            .map(|a| {
                a.iter()
                    .filter_map(|x| {
                        let name = x.get("name").and_then(Value::as_str)?;
                        Some(match (x.get("kind").and_then(Value::as_str), x.get("id").and_then(Value::as_str)) {
                            (Some("document"), Some(id)) => format!("{name} [document_id: {id}]"),
                            (Some("image"), Some(id)) => format!("{name} [image_id: {id}]"),
                            _ => name.to_string(),
                        })
                    })
                    .collect()
            })
            .unwrap_or_default();
        if names.is_empty() {
            text
        } else {
            crate::t!("ai.chat.attachments", text = text, names = names.join(", "))
        }
    } else if is_silent(&message.content) {
        crate::t!("ai.chat.silent")
    } else if message.content.pointer("/origin/kind").and_then(Value::as_str) == Some("remote_contact") {
        let via = message.content.pointer("/origin/via").and_then(Value::as_str).unwrap_or("api").to_uppercase();
        message
            .content
            .get("blocks")
            .and_then(Value::as_array)
            .map(|b| {
                b.iter()
                    .filter_map(|x| x.get("input"))
                    .map(|input| {
                        let specters: Vec<&str> = input.get("specters").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_str).collect()).unwrap_or_default();
                        crate::t!("ai.collective.contact_remote_history", via = via, to = input.get("to").and_then(Value::as_str).unwrap_or(""), specters = specters.join(", "), message = input.get("message").and_then(Value::as_str).unwrap_or(""))
                    })
                    .collect::<Vec<_>>()
                    .join("\n\n")
            })
            .unwrap_or_default()
    } else {
        let text = message.content.get("blocks").and_then(Value::as_array).map(|b| b.iter().filter(|x| x.get("type") == Some(&json!("text"))).filter_map(|x| x.get("text").and_then(Value::as_str)).collect::<Vec<_>>().join("\n\n")).unwrap_or_default();
        let refs = artifact_refs(&message.content);
        if refs.is_empty() {
            text
        } else {
            let list = refs.iter().map(|(id, title)| format!("«{title}» [artifact_id: {id}]")).collect::<Vec<_>>().join(", ");
            crate::t!("ai.chat.artifact_refs", text = text, artifacts = list)
        }
    }
}

pub fn history(conn: &rusqlite::Connection, session: &str, before_seq: i64) -> AppResult<Vec<(String, String)>> {
    let compact = crate::agent::summary::compact_of(conn, session)?.filter(|c| c.to_seq < before_seq);
    let mut out: Vec<(String, String)> = Vec::new();
    for m in store::messages(conn, session)? {
        if m.seq >= before_seq || (m.role == "assistant" && m.status == "error") || m.content.pointer("/origin/kind").and_then(Value::as_str) == Some("collective_notice") {
            continue;
        }
        let text = message_text(&m);
        if text.trim().is_empty() {
            continue;
        }
        if out.is_empty() {
            out.push((m.role.clone(), text));
            if let Some(c) = &compact {
                out.push((SUMMARY_ROLE.to_string(), crate::t!("ai.chat.history.compacted", summary = c.content.trim())));
            }
            continue;
        }
        if compact.as_ref().is_some_and(|c| m.seq <= c.to_seq) {
            continue;
        }
        out.push((m.role.clone(), text));
    }
    Ok(out)
}

pub fn reply_history(conn: &rusqlite::Connection, session: &str, reply_seq: i64) -> AppResult<Vec<(String, String)>> {
    let asked: Option<i64> = conn.query_row("SELECT MAX(seq) FROM chat_messages WHERE session_id = ?1 AND role = 'user' AND seq < ?2", rusqlite::params![session, reply_seq], |r| r.get(0))?;
    history(conn, session, asked.unwrap_or(reply_seq))
}

#[derive(Default)]
struct Live {
    blocks: Vec<Value>,
    live_text: Option<usize>,
    partial: HashMap<String, (String, bool)>,
    silent: bool,
    retry: Option<Value>,
}

fn short_tool_name(name: &str) -> String {
    name.strip_prefix("mcp__memory__").or_else(|| name.strip_prefix("mcp__tools__")).unwrap_or(name).to_string()
}

impl Live {
    fn tool_index(&self, id: &str) -> Option<usize> {
        self.blocks.iter().position(|b| b.get("type") == Some(&json!("tool")) && b.get("id").and_then(Value::as_str) == Some(id))
    }

    fn refresh(&mut self) {
        let pending: Vec<(String, String)> = self.partial.iter_mut().filter(|(_, (_, dirty))| *dirty).map(|(id, (raw, dirty))| {
            *dirty = false;
            (id.clone(), raw.clone())
        }).collect();
        for (id, raw) in pending {
            if let (Some(i), Some(input)) = (self.tool_index(&id), engine::partial_json(&raw)) {
                self.blocks[i]["input"] = input;
            }
        }
    }

    fn apply(&mut self, event: TurnEvent) -> bool {
        let waited = self.retry.take().is_some();
        match event {
            TurnEvent::Retry { attempt, of, seconds } => {
                self.retry = Some(json!({ "attempt": attempt, "of": of, "seconds": seconds }));
                true
            }
            TurnEvent::TextDelta(delta) => {
                match self.live_text {
                    Some(i) => {
                        if let Some(Value::String(t)) = self.blocks[i].get_mut("text") {
                            t.push_str(&delta);
                        }
                    }
                    None => {
                        self.blocks.push(json!({ "type": "text", "text": delta }));
                        self.live_text = Some(self.blocks.len() - 1);
                    }
                }
                waited
            }
            TurnEvent::TextBlock(full) => {
                match self.live_text.take() {
                    Some(i) => self.blocks[i]["text"] = json!(full),
                    None => self.blocks.push(json!({ "type": "text", "text": full })),
                }
                true
            }
            TurnEvent::ToolStart { id, name } => {
                if self.tool_index(&id).is_none() {
                    self.blocks.push(json!({ "type": "tool", "id": id, "name": short_tool_name(&name), "input": {}, "status": "running", "inputPending": true }));
                    self.partial.insert(id, (String::new(), false));
                }
                true
            }
            TurnEvent::ToolInput { id, delta } => {
                if let Some((raw, dirty)) = self.partial.get_mut(&id) {
                    raw.push_str(&delta);
                    *dirty = true;
                }
                waited
            }
            TurnEvent::ToolUse { id, name, input } => {
                self.live_text = None;
                self.partial.remove(&id);
                let at = match self.tool_index(&id) {
                    Some(i) => {
                        self.blocks[i]["name"] = json!(short_tool_name(&name));
                        self.blocks[i]["input"] = input;
                        if let Some(block) = self.blocks[i].as_object_mut() {
                            block.remove("inputPending");
                        }
                        i
                    }
                    None => {
                        self.blocks.push(json!({ "type": "tool", "id": id, "name": short_tool_name(&name), "input": input, "status": "running" }));
                        self.blocks.len() - 1
                    }
                };
                for block in self.blocks[..at].iter_mut().rev() {
                    if block.get("type") == Some(&json!("text")) {
                        block["type"] = json!("note");
                    } else {
                        break;
                    }
                }
                true
            }
            TurnEvent::ToolResult { id, text, is_error } => {
                if let Some(block) = self.blocks.iter_mut().find(|b| b.get("id").and_then(Value::as_str) == Some(id.as_str())) {
                    if let Some(fields) = block.as_object_mut() {
                        fields.remove("inputPending");
                    }
                    block["status"] = json!(if is_error { "error" } else { "done" });
                    block["result"] = json!(text);
                    if !is_error && block.get("name").and_then(Value::as_str).is_some_and(crate::agent::conversation::is_silence) {
                        self.silent = true;
                    }
                    if !is_error && block.get("name").and_then(Value::as_str) == Some("artifact_create") {
                        if let Some(input) = block.get_mut("input").and_then(Value::as_object_mut) {
                            input.remove("content");
                        }
                    }
                }
                true
            }
        }
    }

    fn close_running(&mut self, reason: &str) {
        self.retry = None;
        for block in self.blocks.iter_mut() {
            if block.get("type") == Some(&json!("tool")) && block.get("status") == Some(&json!("running")) {
                block["status"] = json!("error");
                block["result"] = json!(reason);
            }
            if let Some(block) = block.as_object_mut() {
                block.remove("inputPending");
            }
        }
    }

    fn content(&self) -> Value {
        let words = |b: &&Value| matches!(b.get("type").and_then(Value::as_str), Some("text" | "note"));
        let blocks: Vec<Value> = self
            .blocks
            .iter()
            .filter(|b| !(self.silent && words(b)))
            .filter(|b| b.get("type") != Some(&json!("text")) || b.get("text").and_then(Value::as_str).map(|t| !t.is_empty()).unwrap_or(false))
            .cloned()
            .collect();
        let mut content = json!({ "blocks": blocks });
        if self.silent {
            content["silent"] = json!(true);
        }
        if let Some(retry) = &self.retry {
            content["retry"] = retry.clone();
        }
        content
    }
}

pub type Keep = Option<Arc<crate::search::specter_scope::SpecterScope>>;

pub enum Backend {
    Claude { exe: PathBuf, mcp_url: String, tools_url: Option<String>, home: engine::Home, names: names::ToolNames, _keep: Keep },
    Codex { exe: PathBuf, mcp_url: String, tools_url: Option<String>, model: String, effort: String, home: engine::Home, names: names::ToolNames, _keep: Keep },
    Grok { exe: PathBuf, mcp_url: String, tools_url: Option<String>, model: String, effort: String, home: engine::Home, names: names::ToolNames, _keep: Keep },
    Api { endpoint: api::Endpoint, model: String, info: Option<api::ApiModel>, tools: Arc<crate::tools::Toolbox>, _keep: Keep },
}

impl Backend {
    pub fn provider(&self) -> Provider {
        match self {
            Backend::Claude { .. } => Provider::Claude,
            Backend::Codex { .. } => Provider::Codex,
            Backend::Grok { .. } => Provider::Grok,
            Backend::Api { .. } => Provider::Api,
        }
    }

    pub fn model_label(&self, settings: &ChatSettings) -> String {
        match self {
            Backend::Claude { .. } => settings.model.clone(),
            Backend::Codex { model, .. } => model.clone(),
            Backend::Grok { model, .. } => model.clone(),
            Backend::Api { model, .. } => model.clone(),
        }
    }
}

#[derive(Clone, Default)]
pub enum Via {
    #[default]
    App,
    Mcp { lease: Option<Arc<crate::serve::slots::Lease>> },
    Api { key: String, lease: Option<Arc<crate::serve::slots::Lease>> },
}

impl Via {
    pub fn lease(&self) -> Option<Arc<crate::serve::slots::Lease>> {
        match self {
            Via::App => None,
            Via::Mcp { lease } | Via::Api { lease, .. } => lease.clone(),
        }
    }
}

pub struct TurnContext<R: Runtime = tauri::Wry> {
    pub app: AppHandle<R>,
    pub data: Arc<UserData>,
    pub backend: Backend,
    pub settings: ChatSettings,
    pub persona: Persona,
    pub guard: TurnGuard,
    pub query: String,
    pub via: Via,
}

fn now_ms() -> i64 {
    crate::commands::now_ms()
}

pub(crate) fn emit<R: Runtime>(app: &AppHandle<R>, profile: &str, message: &store::Message) {
    crate::alerts::emit_shown(app, profile, MESSAGE_EVENT, message);
}


pub fn title_from(text: &str) -> String {
    let flat: String = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut title: String = flat.chars().take(60).collect();
    if flat.chars().count() > 60 {
        title.push('…');
    }
    if title.is_empty() {
        default_title()
    } else {
        title
    }
}

pub fn default_title() -> String {
    crate::t!("core.chat.default_title")
}

pub fn is_default_title(title: &str) -> bool {
    Lang::ALL.iter().any(|l| crate::i18n::t_in(*l, "core.chat.default_title") == title)
}

fn missing_session(outcome: &TurnOutcome) -> bool {
    outcome.error.as_deref().map(|e| {
        let l = e.to_lowercase();
        l.contains("no conversation found") || l.contains("no session found") || (l.contains("not found") && (l.contains("session") || l.contains("thread") || l.contains("rollout") || l.contains("conversation")))
    }).unwrap_or(false)
}


pub(crate) struct RunContext<'a> {
    pub settings: &'a ChatSettings,
    pub prompt: &'a str,
    pub prompt_path: &'a Path,
    pub workdir: &'a Path,
    pub token: CancellationToken,
    pub max_turns: u32,
    pub reminder: String,
    pub observe: Option<(String, String)>,
    pub busy: Option<String>,
}

pub(crate) async fn codex_observed(spec: codex::TurnSpec, token: CancellationToken, observe: Option<(String, String)>, on_event: &mut (dyn FnMut(TurnEvent) + Send)) -> TurnOutcome {
    let mut seen: HashMap<String, String> = HashMap::new();
    let mut watched = |event: TurnEvent| {
        if let Some((profile, scope)) = &observe {
            match &event {
                TurnEvent::ToolUse { id, name, input } if codex::is_builtin(name) => {
                    let call = store::new_id();
                    crate::tools::hook::observed_start(profile, Some(scope), &call, &crate::tools::hook::Seen { tool: name.clone(), input: input.clone() });
                    seen.insert(id.clone(), call);
                }
                TurnEvent::ToolResult { id, text, is_error } => {
                    if let Some(call) = seen.remove(id) {
                        crate::tools::hook::observed_end(&call, if *is_error { "error" } else { "done" }, text);
                    }
                }
                _ => {}
            }
        }
        on_event(event);
    };
    let outcome = codex::run_turn(spec, token.clone(), &mut watched).await;
    let cut = if outcome.stopped || token.is_cancelled() { "cancelled" } else { "error" };
    for call in seen.into_values() {
        crate::tools::hook::observed_end(&call, cut, "");
    }
    outcome
}

pub(crate) async fn run_backend(backend: &Backend, rc: &RunContext<'_>, parent: Option<String>, input: TurnInput, history: Vec<(String, String)>, on_event: &mut (dyn FnMut(TurnEvent) + Send)) -> TurnOutcome {
    run_backend_with(backend, rc, api::TurnOptions::default(), parent, input, history, on_event).await
}

pub(crate) async fn run_backend_with(backend: &Backend, rc: &RunContext<'_>, options: api::TurnOptions, parent: Option<String>, input: TurnInput, history: Vec<(String, String)>, on_event: &mut (dyn FnMut(TurnEvent) + Send)) -> TurnOutcome {
    match backend {
        Backend::Claude { exe, mcp_url, tools_url, home, names, .. } => {
            let (input, reminder) = names.engine_input(input, &rc.reminder, names::Style::Mcp);
            if let Err(e) = std::fs::write(rc.prompt_path, names.qualify(rc.prompt, names::Style::Mcp)) {
                return TurnOutcome { error: Some(e.to_string()), ..Default::default() };
            }
            let spec = claude::TurnSpec {
                exe: exe.clone(),
                home: home.clone(),
                cwd: rc.workdir.to_path_buf(),
                system_prompt: rc.prompt_path.to_path_buf(),
                mcp_url: mcp_url.clone(),
                tools_url: tools_url.clone(),
                busy: rc.busy.clone(),
                idle: engine::idle_limit(),
                model: rc.settings.model.clone(),
                effort: rc.settings.effort.clone(),
                context_tokens: rc.settings.context_tokens,
                max_turns: rc.max_turns,
                parent,
                input,
                reminder,
            };
            claude::run_turn(spec, rc.token.clone(), on_event).await
        }
        Backend::Codex { exe, mcp_url, tools_url, model, effort, home, names, .. } => {
            let (input, reminder) = names.engine_input(input, &rc.reminder, names::Style::Mcp);
            if let Err(e) = std::fs::write(rc.prompt_path, names.qualify(rc.prompt, names::Style::Mcp)) {
                return TurnOutcome { error: Some(e.to_string()), ..Default::default() };
            }
            let spec = codex::TurnSpec {
                exe: exe.clone(),
                home: home.clone(),
                cwd: rc.workdir.to_path_buf(),
                system_prompt: rc.prompt_path.to_path_buf(),
                mcp_url: mcp_url.clone(),
                tools_url: tools_url.clone(),
                busy: rc.busy.clone(),
                idle: engine::idle_limit(),
                model: model.clone(),
                effort: effort.clone(),
                max_turns: rc.max_turns,
                parent,
                input,
                reminder,
            };
            codex_observed(spec, rc.token.clone(), rc.observe.clone(), on_event).await
        }
        Backend::Grok { exe, mcp_url, tools_url, model, effort, home, names, .. } => {
            let (input, reminder) = names.engine_input(input, &rc.reminder, names::Style::Grok);
            if let Err(e) = std::fs::write(rc.prompt_path, names.qualify(rc.prompt, names::Style::Grok)) {
                return TurnOutcome { error: Some(e.to_string()), ..Default::default() };
            }
            let mut input = input;
            if parent.is_some() && input.history.is_none() {
                input.history = engine::render_history(&history);
            }
            let spec = grok::TurnSpec {
                exe: exe.clone(),
                home: home.clone(),
                cwd: rc.workdir.to_path_buf(),
                system_prompt: rc.prompt_path.to_path_buf(),
                mcp_url: mcp_url.clone(),
                tools_url: tools_url.clone(),
                busy: rc.busy.clone(),
                idle: engine::idle_limit(),
                model: model.clone(),
                effort: effort.clone(),
                max_turns: rc.max_turns,
                input,
                reminder,
            };
            grok::run_turn(spec, rc.token.clone(), on_event).await
        }
        Backend::Api { endpoint, model, info, tools, .. } => {
            let spec = api::TurnSpec {
                endpoint: endpoint.clone(),
                model: model.clone(),
                model_info: info.clone(),
                effort: rc.settings.effort.clone(),
                system_prompt: rc.prompt.to_string(),
                history,
                input,
                reminder: rc.reminder.clone(),
                tools: Arc::clone(tools),
                max_turns: rc.max_turns,
                context_tokens: rc.settings.context_tokens,
                options,
            };
            api::run_turn(spec, rc.token.clone(), on_event).await
        }
    }
}

pub fn spawn_turn<R: Runtime>(ctx: TurnContext<R>, session: String, assistant: store::Message, mut input: TurnInput, mut history: Vec<(String, String)>) {
    let lang = crate::state::lang_of(&ctx.app, &ctx.data.profile_id);
    tauri::async_runtime::spawn(crate::i18n::scope(lang, async move {
        let token = ctx.guard.token.clone();
        let workdir = turn_dir(&ctx.data);
        let _ = std::fs::create_dir_all(&workdir);
        let prompt_path = chat_dir(&ctx.data).join(format!("system-{}.md", assistant.id));
        let viewer = ctx.data.conn().and_then(|c| crate::agent::Caller::Chat(session.clone()).viewer(&c)).unwrap_or_else(|_| crate::agent::Viewer { session: Some(session.clone()), speaker: None, present: true, replies: true , works: false, own_conversation: false, specters: None });
        let state = tauri::Manager::state::<crate::state::AppState>(&ctx.app);
        let writing = ctx.data.conn().ok().and_then(|c| crate::style::focus(&c, &session, assistant.seq).ok()).flatten();
        let caller = crate::agent::Caller::Chat(session.clone());
        let (rendered, recalled, style) = tokio::join!(
            crate::specters::render_prompt(&state, &ctx.data, &ctx.persona, &ctx.settings, true, &viewer),
            association::recall(&state.search, &ctx.data, &ctx.settings, &viewer, &ctx.query),
            crate::style::for_caller(&state.search, &ctx.data, &caller, writing.as_ref().map(|c| c.as_deref()))
        );
        let inner = crate::agent::inner::chat(&ctx.data);
        let rendered = rendered.map(|p| format!("{p}{}", inner.rules));
        let summaries = &state.summaries;
        if let Ok(prompt) = &rendered {
            summaries.note_prompt(&session, prompt);
        }
        if summaries.wait(&session).await {
            if let Ok(fresh) = ctx.data.conn().and_then(|c| reply_history(&c, &session, assistant.seq)) {
                history = fresh;
            }
        }
        let mut message = assistant.clone();
        let mut live = Live::default();
        let mut last_emit = Instant::now() - Duration::from_millis(crate::rules::LOCAL.live_emit_ms as u64);
        let app = ctx.app.clone();
        let profile = ctx.data.profile_id.clone();
        let chat = Arc::clone(&ctx.guard.chat);
        let mut on_event = |event: TurnEvent| {
            let structural = live.apply(event);
            if structural || last_emit.elapsed() >= Duration::from_millis(crate::rules::LOCAL.live_emit_ms as u64) {
                last_emit = Instant::now();
                live.refresh();
                message.content = live.content();
                chat.set_live(&message.id, &message.content);
                emit(&app, &profile, &message);
            }
        };
        let parent = assistant.parent_session.clone();
        let api_backend = matches!(ctx.backend, Backend::Api { .. });
        if parent.is_none() && !api_backend {
            input.history = engine::render_history(&history);
        }
        let mut forgotten: Vec<(String, String)> = Vec::new();
        let asked: Option<(Option<String>, Option<String>, Option<String>)> = ctx.data.conn().ok().and_then(|c| c.query_row("SELECT CASE WHEN json_valid(content) THEN json_extract(content, '$.origin.kind') END, CASE WHEN json_valid(content) THEN json_extract(content, '$.origin.id') END, CASE WHEN json_valid(content) THEN json_extract(content, '$.origin.name') END FROM chat_messages WHERE session_id = ?1 AND role = 'user' AND seq < ?2 ORDER BY seq DESC LIMIT 1", rusqlite::params![session, assistant.seq], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).ok());
        let (asked_origin, asked_id, asked_name) = asked.unwrap_or_default();
        let trigger = (asked_origin.as_deref() == Some("trigger")).then(|| json!({ "id": asked_id, "name": asked_name }));
        let made_by = match (asked_origin.as_deref(), asked_id.as_deref()) {
            (Some("trigger"), Some(id)) => ctx.data.conn().ok().and_then(|c| crate::agent::triggers::origin_of(&c, id)),
            _ => None,
        }
        .unwrap_or_default();
        let scope = crate::tools::running::chat_scope(&session);
        let lease = ctx.via.lease();
        crate::tools::running::set_lease(&scope, lease.clone());
        let source = match (&ctx.via, asked_origin.as_deref()) {
            (Via::Api { .. }, _) => "api",
            (_, Some("trigger")) => "trigger",
            _ => "chat",
        };
        let key = match &ctx.via {
            Via::Api { key, .. } => Some(key.as_str()),
            _ => made_by.key.as_deref(),
        };
        let begin = crate::tools::hook::Begin { scope: scope.clone(), source, key, conversation: Some(&session), metadata: made_by.metadata.clone(), trigger, helper: None, owner: None, run: None };
        let (hook_note, job) = match ctx.via {
            Via::Mcp { .. } => {
                crate::tools::running::set_quiet(&scope);
                (None, None)
            }
            _ => crate::tools::hook::begin(&ctx.data, begin).await,
        };
        let turn_scope = ctx.data.profile_id.clone();
        let outcome = crate::kept::step("chat_turn", &turn_scope, async {
            match rendered {
                Err(e) => TurnOutcome { error: Some(e.to_string()), ..Default::default() },
                Ok(prompt) => {
                    let mut reminder = hidden_note(&recalled, &inner.tail, &style);
                    if let Some(note) = &hook_note {
                        reminder = format!("{reminder}\n\n{note}");
                    }
                    let rc = RunContext { settings: &ctx.settings, prompt: &prompt, prompt_path: &prompt_path, workdir: &workdir, token: token.clone(), max_turns: ctx.settings.max_turns, reminder, observe: Some((ctx.data.profile_id.clone(), scope.clone())), busy: Some(session.clone()) };
                    let first = run_backend(&ctx.backend, &rc, parent.clone(), input.clone(), history.clone(), &mut on_event).await;
                    if !first.ok && !first.stopped && parent.is_some() && missing_session(&first) {
                        crate::collective::incoming::count_usage(&ctx.data, &session, first.usage.as_ref());
                        if let Some(s) = &first.session {
                            forgotten.push((ctx.backend.provider().as_str().to_string(), s.clone()));
                        }
                        let mut fresh = input.clone();
                        fresh.history = engine::render_history(&history);
                        run_backend(&ctx.backend, &rc, None, fresh, history.clone(), &mut on_event).await
                    } else {
                        first
                    }
                }
            }
        })
        .await
        .unwrap_or_else(|| TurnOutcome { error: Some(crate::kept::text()), ..Default::default() });
        let _ = std::fs::remove_file(&prompt_path);
        let status = if outcome.ok {
            "done"
        } else if outcome.stopped {
            "stopped"
        } else {
            "error"
        };
        let error = if outcome.stopped { None } else { outcome.error.clone() };
        live.close_running(&if outcome.stopped { crate::t!("core.chat.stopped") } else { crate::t!("core.chat.step_interrupted") });
        message.content = live.content();
        if let (Some(issue), "error") = (outcome.issue, status) {
            message.content["issue"] = json!(issue);
            if let Some(until) = error.as_deref().filter(|_| issue == engine::Issue::Limit).and_then(|e| limits::reset_at(e, chrono::Local::now())) {
                message.content["limitUntil"] = json!(until);
            }
        }
        message.status = status.into();
        message.error = error.clone();
        message.usage = outcome.usage.clone();
        let provider = ctx.backend.provider().as_str().to_string();
        let workspace = transcript_dirs(&ctx.data);
        if let Ok(conn) = ctx.data.conn() {
            let stored = store::finish_message(
                &conn,
                &message.id,
                store::Finish {
                    content: &message.content,
                    status,
                    error: error.as_deref(),
                    engine_session: outcome.session.as_deref(),
                    usage: outcome.usage.as_ref(),
                    now: now_ms(),
                },
            );
            let stored = crate::noted::kept("chat_finish", stored).unwrap_or(false);
            if let Some(model) = outcome.model.as_deref().filter(|_| stored) {
                crate::noted::kept("chat_model", store::set_model(&conn, &message.id, model));
            }
            if stored {
                crate::noted::kept("chat_touch", store::touch_session(&conn, &session, now_ms()));
                if let Ok(old) = store::prune_sessions(&conn, &session) {
                    forgotten.extend(old);
                }
            } else if let Some(s) = &outcome.session {
                forgotten.push((provider.clone(), s.clone()));
            }
        }
        ctx.guard.chat.end_live(&message.id);
        if !forgotten.is_empty() {
            tauri::async_runtime::spawn(engine::forget(forgotten, workspace, engine::Home::of(&ctx.data)));
        }
        drop(ctx.guard);
        emit(&ctx.app, &ctx.data.profile_id, &message);
        if status != "error" {
            crate::agent::summary::after_turn(&ctx.app, &ctx.data, &session);
        }
        let reply = message.content.get("blocks").and_then(Value::as_array).and_then(|b| b.iter().rev().find(|x| x.get("type") == Some(&json!("text")))).and_then(|x| x.get("text")).and_then(Value::as_str).unwrap_or("").to_string();
        token.cancel();
        if let Some(job) = job {
            job.finish(&reply, outcome.end, outcome.error.clone()).await;
        }
        crate::agent::triggers::after_turn(&ctx.app, &ctx.data, &session, status, &reply);
        crate::collective::outgoing::after_reply_turn(&ctx.app, &ctx.data, &session, status, &reply);
        crate::collective::incoming::count_usage(&ctx.data, &session, message.usage.as_ref());
        if let Some(app) = crate::alerts::wry(&ctx.app) {
            crate::collective::incoming::after_turn(app, &ctx.data, &message);
        }
        if ctx.data.conn().ok().and_then(|c| crate::collective::threads::agent_threads(&c, &session).ok()).is_some_and(|t| !t.is_empty()) {
            if let Some(app) = crate::alerts::wry(&ctx.app) {
                crate::collective::outgoing::kick(app, Arc::clone(&ctx.data));
            }
        }
    }));
}

pub enum TitleBackend {
    Claude { exe: PathBuf, model: String },
    Codex { exe: PathBuf, model: String },
    Grok { exe: PathBuf, model: String },
    Api { endpoint: api::Endpoint, model: String, info: Option<api::ApiModel> },
}

pub fn title_backend(backend: &Backend, settings: &ChatSettings) -> TitleBackend {
    match backend {
        Backend::Claude { exe, .. } => TitleBackend::Claude { exe: exe.clone(), model: settings.model.clone() },
        Backend::Codex { exe, model, .. } => TitleBackend::Codex { exe: exe.clone(), model: model.clone() },
        Backend::Grok { exe, model, .. } => TitleBackend::Grok { exe: exe.clone(), model: model.clone() },
        Backend::Api { endpoint, model, info, .. } => TitleBackend::Api { endpoint: endpoint.clone(), model: model.clone(), info: info.clone() },
    }
}

pub fn spawn_title<R: Runtime>(app: AppHandle<R>, data: Arc<UserData>, backend: TitleBackend, session: String, text: String, provisional: String) {
    let lang = crate::state::lang_of(&app, &data.profile_id);
    tauri::async_runtime::spawn(crate::i18n::scope(lang, async move {
        let workdir = chat_dir(&data).join("workspace");
        let _ = std::fs::create_dir_all(&workdir);
        let title = match backend {
            TitleBackend::Claude { exe, model } => claude::quick_title(&exe, &workdir, &engine::Home::of(&data), &model, &text).await,
            TitleBackend::Codex { exe, model } => {
                let prompt = workdir.join(format!("title-{session}.md"));
                if std::fs::write(&prompt, claude::title_prompt()).is_err() {
                    return;
                }
                let title = codex::quick_title(&exe, &workdir, &engine::Home::of(&data), &model, &prompt, &text).await;
                let _ = std::fs::remove_file(&prompt);
                title
            }
            TitleBackend::Grok { exe, model } => {
                let prompt = workdir.join(format!("title-{session}.md"));
                if std::fs::write(&prompt, claude::title_prompt()).is_err() {
                    return;
                }
                let title = grok::quick_title(&exe, &workdir, &engine::Home::of(&data), &model, &prompt, &text).await;
                let _ = std::fs::remove_file(&prompt);
                title
            }
            TitleBackend::Api { endpoint, model, info } => api::quick_title(&endpoint, &model, info.as_ref(), &text).await,
        };
        let Some(title) = title else { return };
        let Ok(conn) = data.conn() else { return };
        if !store::rename_if(&conn, &session, &provisional, &title, now_ms()).unwrap_or(false) {
            return;
        }
        if let Ok(Some(updated)) = store::get_session(&conn, &session) {
            crate::alerts::emit_shown(&app, &data.profile_id, SESSION_EVENT, updated);
        }
    }));
}

const COMPLETE_TIMEOUT: Duration = Duration::from_secs(crate::rules::LOCAL.complete_seconds as u64);

pub struct Completed {
    pub text: String,
    pub tokens: i64,
}

pub const CACHED_SHARE: i64 = crate::rules::LOCAL.cached_input_divisor;

pub fn counted(input: i64, cached: i64, output: i64) -> i64 {
    let cached = cached.clamp(0, input.max(0));
    input - cached + cached / CACHED_SHARE + output
}

pub async fn complete(data: &UserData, backend: &TitleBackend, system: &str, input: &str) -> Option<Completed> {
    let timeout = COMPLETE_TIMEOUT;
    let workdir = chat_dir(data).join("workspace");
    let _ = std::fs::create_dir_all(&workdir);
    match backend {
        TitleBackend::Claude { exe, model } => claude::quick_complete(exe, &workdir, &engine::Home::of(data), model, system, input, timeout).await,
        TitleBackend::Codex { exe, model } => {
            let prompt = workdir.join(format!("helper-{}.md", store::new_id()));
            std::fs::write(&prompt, system).ok()?;
            let text = codex::quick_complete(exe, &workdir, &engine::Home::of(data), model, &prompt, input, timeout).await;
            let _ = std::fs::remove_file(&prompt);
            text
        }
        TitleBackend::Grok { exe, model } => {
            let prompt = workdir.join(format!("helper-{}.md", store::new_id()));
            std::fs::write(&prompt, system).ok()?;
            let text = grok::quick_complete(exe, &workdir, &engine::Home::of(data), model, &prompt, input, timeout).await;
            let _ = std::fs::remove_file(&prompt);
            text
        }
        TitleBackend::Api { endpoint, model, info } => api::quick_complete(endpoint, model, info.as_ref(), system, input, None, timeout).await,
    }
}

pub fn speech_text(content: &Value) -> String {
    let raw = content
        .get("blocks")
        .and_then(Value::as_array)
        .map(|b| b.iter().filter(|x| x.get("type") == Some(&json!("text"))).filter_map(|x| x.get("text").and_then(Value::as_str)).collect::<Vec<_>>().join("\n\n"))
        .unwrap_or_default();
    spoken_text(&raw)
}

pub fn spoken_text(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for line in raw.lines() {
        let trimmed = line.trim_start_matches(['#', '>', ' ']).trim_start_matches("- ").trim_start_matches("* ");
        let cleaned: String = trimmed.replace("__", "").replace(['`', '*'], "");
        if !cleaned.trim().is_empty() {
            out.push_str(cleaned.trim());
            out.push('\n');
        }
    }
    out.trim().to_string()
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_streamed_tool_call_is_told_to_watchers_once_its_input_is_complete() {
        use super::{Live, TurnEvent, MESSAGE_EVENT};
        use serde_json::json;
        let mut live = Live::default();
        let feed = crate::serve::feed::Feed::default();
        let session = "s".repeat(32);
        let tell = |live: &mut Live, feed: &crate::serve::feed::Feed| {
            live.refresh();
            feed.derive(MESSAGE_EVENT, &json!({ "id": "m1", "sessionId": session, "role": "assistant", "status": "streaming", "content": live.content() }), None);
        };
        tell(&mut live, &feed);
        live.apply(TurnEvent::ToolStart { id: "t1".into(), name: "mcp__tools__task_create".into() });
        tell(&mut live, &feed);
        live.apply(TurnEvent::ToolInput { id: "t1".into(), delta: r#"{"title":"Hed"#.into() });
        tell(&mut live, &feed);
        let started = |feed: &crate::serve::feed::Feed| feed.page(0, 100, &|i| i.kind == "tool.started").events;
        assert!(started(&feed).is_empty(), "no tool.started while the input still streams in");
        live.apply(TurnEvent::ToolUse { id: "t1".into(), name: "mcp__tools__task_create".into(), input: json!({ "title": "Hediye al" }) });
        tell(&mut live, &feed);
        let told = started(&feed);
        assert_eq!(told.len(), 1);
        assert_eq!(told[0].data["input"], json!({ "title": "Hediye al" }), "watchers get the whole input");
        assert!(live.content()["blocks"][0].get("inputPending").is_none(), "the finished block carries no marker");
        live.apply(TurnEvent::ToolResult { id: "t1".into(), text: format!("{}\n\"tamam\"", crate::tools::EXTERNAL_NOTE), is_error: false });
        tell(&mut live, &feed);
        let finished = feed.page(0, 100, &|i| i.kind == "tool.finished").events;
        assert_eq!(finished[0].data["result"], "\"tamam\"", "the feed's result is the tool's own, without BlackShard's note for the model");
    }

    #[test]
    fn claude_is_chosen_by_alias_and_old_full_names_move_to_theirs() {
        assert_eq!(ChatSettings::default().model, "haiku", "an alias always means the newest model of that line");
        for (old, alias) in [("claude-haiku-5-5", "haiku"), ("claude-sonnet-5-5", "sonnet"), ("claude-opus-5-5", "opus"), ("claude-opus-4-1", "claude-opus-4-1"), ("fable", "fable")] {
            assert_eq!(claude_alias(old), alias);
        }
        let data = crate::testing::temp_data("claude-alias");
        let conn = data.conn().unwrap();
        crate::db::set_setting(&conn, SETTINGS_KEY, &serde_json::to_string(&ChatSettings { model: "claude-sonnet-5-5".into(), ..ChatSettings::default() }).unwrap()).unwrap();
        assert_eq!(load_settings_from(&conn).unwrap().model, "sonnet", "a saved list choice follows its line from now on");
        assert_eq!(store_settings(&conn, ChatSettings { model: "fable".into(), ..ChatSettings::default() }).unwrap().model, "fable");
    }

    use super::*;

    #[test]
    fn a_running_reply_can_be_read_back_until_it_is_stored() {
        let chat = Arc::new(Chat::default());
        let guard = chat.begin("s1", "a").unwrap();
        let other = chat.begin("s2", "b").unwrap();
        assert_eq!(chat.running_sessions("a"), vec!["s1".to_string()]);
        chat.stop_profile("b");
        assert!(other.token.is_cancelled() && !guard.token.is_cancelled(), "locking one profile stops only its own turns");
        drop(other);
        assert!(chat.live("m1").is_none());
        chat.set_live("m1", &json!({ "blocks": [{ "type": "text", "text": "Yarım" }] }));
        chat.set_live("m1", &json!({ "blocks": [{ "type": "text", "text": "Yarım kalan cevap" }] }));
        assert_eq!(chat.live("m1").unwrap()["blocks"][0]["text"], "Yarım kalan cevap");
        chat.end_live("m1");
        assert!(chat.live("m1").is_none());
        drop(guard);
        assert!(chat.running_sessions("a").is_empty() && chat.running_sessions("b").is_empty());
    }

    #[test]
    fn partial_tool_input_is_readable_while_it_streams() {
        let full = r#"{"title":"Deniz'e mektup","kind":"document","content":"Sevgili Deniz,\n\n\"Canım\" torunum çok"}"#;
        let mut seen_title = false;
        for end in (1..=full.len()).filter(|i| full.is_char_boundary(*i)) {
            let parsed = engine::partial_json(&full[..end]);
            if end > 12 {
                assert!(parsed.is_some(), "every prefix after the first key parses: {}", &full[..end]);
            }
            if let Some(title) = parsed.as_ref().and_then(|v| v.get("title")).and_then(Value::as_str) {
                seen_title |= title == "Deniz'e mektup";
            }
        }
        assert!(seen_title);
        assert_eq!(engine::partial_json(full).unwrap()["content"], json!("Sevgili Deniz,\n\n\"Canım\" torunum çok"));
    }

    #[test]
    fn a_streamed_tool_call_is_one_block_and_the_text_before_it_is_not_repeated() {
        let mut live = Live::default();
        live.apply(TurnEvent::TextDelta("Yazıyorum".into()));
        live.apply(TurnEvent::ToolStart { id: "t1".into(), name: "mcp__tools__artifact_create".into() });
        live.apply(TurnEvent::ToolInput { id: "t1".into(), delta: r#"{"title":"Mektup","kind":"document","content":"Sevgili"#.into() });
        live.refresh();
        assert_eq!(live.blocks[1]["input"]["content"], json!("Sevgili"));
        assert_eq!(live.blocks[1]["name"], json!("artifact_create"));
        live.apply(TurnEvent::TextBlock("Yazıyorum.".into()));
        live.apply(TurnEvent::ToolUse { id: "t1".into(), name: "mcp__tools__artifact_create".into(), input: json!({ "title": "Mektup", "kind": "document", "content": "Sevgili Deniz" }) });
        live.apply(TurnEvent::ToolResult { id: "t1".into(), text: "{}".into(), is_error: false });
        let blocks = live.content()["blocks"].as_array().cloned().unwrap();
        assert_eq!(blocks.len(), 2, "{blocks:?}");
        assert_eq!((blocks[0]["type"].clone(), blocks[0]["text"].clone()), (json!("note"), json!("Yazıyorum.")));
        assert_eq!((blocks[1]["status"].clone(), blocks[1]["input"]["title"].clone()), (json!("done"), json!("Mektup")));
        assert!(blocks[1]["input"].get("content").is_none(), "the written text lives in the artifact, not twice in the chat");
    }

    #[test]
    fn staying_silent_leaves_no_words_behind() {
        let mut live = Live::default();
        live.apply(TurnEvent::TextDelta("Buna ne".into()));
        live.apply(TurnEvent::TextBlock("Buna ne diyeyim.".into()));
        live.apply(TurnEvent::ToolUse { id: "s1".into(), name: "mcp__tools__stay_silent".into(), input: json!({}) });
        live.apply(TurnEvent::ToolResult { id: "s1".into(), text: "silent".into(), is_error: false });
        live.apply(TurnEvent::TextBlock("Cevap vermeyeceğim.".into()));
        let content = live.content();
        assert!(is_silent(&content));
        assert!(content["blocks"].as_array().unwrap().iter().all(|b| b["type"] != json!("text") && b["type"] != json!("note")), "{content}");
        assert_eq!(store::preview_of(&content).as_deref(), Some(crate::t!("core.chat.silent_preview").as_str()));
    }

    #[test]
    fn settings_refuse_model_names_that_could_pass_as_cli_flags() {
        let ok = ChatSettings::default();
        assert!(ok.clone().validate().is_ok());
        for model in ["--dangerously-skip-permissions", "-p", "a b", "x;rm", &"m".repeat(201)] {
            assert!(ChatSettings { model: model.to_string(), ..ok.clone() }.validate().is_err(), "{model}");
            assert!(ChatSettings { codex_model: model.to_string(), ..ok.clone() }.validate().is_err(), "{model}");
        }
        assert!(ChatSettings { provider: Provider::Api, api_model: "yalniz".into(), ..ok.clone() }.validate().is_err(), "an API model names its provider");
        assert!(ChatSettings { provider: Provider::Api, api_model: "openrouter/x-ai/grok".into(), ..ok.clone() }.validate().is_ok());
        assert!(ChatSettings { effort: "aşırı".into(), ..ok.clone() }.validate().is_err());
        assert!(ChatSettings { max_turns: 0, ..ok.clone() }.validate().is_err());
        assert!(ChatSettings { query_count: 11, ..ok.clone() }.validate().is_err());
        assert!(ChatSettings { retrieval_size: 2, ..ok.clone() }.validate().is_err());
        assert!(ChatSettings { association_size: 0, ..ok.clone() }.validate().is_err());
        assert!(ChatSettings { summary_every: 51, ..ok.clone() }.validate().is_err());
        assert!(ChatSettings { specter: "../x".into(), ..ok.clone() }.validate().is_err());
        assert_eq!(ChatSettings { model: "  claude-x  ".into(), ..ok }.validate().unwrap().model, "claude-x");
    }

    #[test]
    fn small_helpers_name_titles_origins_and_failures() {
        assert_eq!(title_from("  bir   iki\nüç "), "bir iki üç");
        assert_eq!(title_from(&"a".repeat(80)).chars().count(), 61);
        assert_eq!(title_from("   "), default_title());
        assert!(is_default_title(&default_title()) && is_default_title(&crate::i18n::t_in(Lang::En, "core.chat.default_title")) && !is_default_title("Kahve"));
        let failed = |e: &str| TurnOutcome { error: Some(e.into()), ..Default::default() };
        assert!(missing_session(&failed("No conversation found with session ID x")) && missing_session(&failed("thread not found")));
        assert!(!missing_session(&failed("model not found")) && !missing_session(&TurnOutcome::default()));
        assert_eq!(counted(100, 40, 10), 100 - 40 + 40 / CACHED_SHARE + 10);
        assert_eq!(counted(10, 50, 0), 10 / CACHED_SHARE, "cached tokens never exceed the input");
        assert_eq!(short_tool_name("mcp__memory__memory_search"), "memory_search");
        assert_eq!(short_tool_name("mcp__tools__shell_run"), "shell_run");
        assert_eq!(short_tool_name("diger"), "diger");
        assert!(origin_note(&json!({ "kind": "trigger", "name": "Sabah", "event": " dosya geldi " })).contains("dosya geldi"));
        assert!(origin_note(&json!({ "kind": "trigger", "name": "Sabah" })).contains("Sabah"));
        assert!(origin_note(&json!({ "kind": "collective", "name": "Deniz" })).contains("Deniz"));
        assert!(origin_note(&json!({ "kind": "collective_reply", "name": "Deniz", "conversation": "k1" })).contains("Deniz"));
        assert!(origin_note(&json!({ "kind": "collective_dropped", "name": "Deniz", "conversation": "k1" })).contains("Deniz"));
        let spoken = speech_text(&json!({ "blocks": [{ "type": "text", "text": "# Başlık\n- **kalın** madde\n> alıntı `kod`\n\n" }, { "type": "tool", "text": "x" }, { "type": "text", "text": "__son__" }] }));
        assert_eq!(spoken, "Başlık\nkalın madde\nalıntı kod\nson");
        let refs = artifact_refs(&json!({ "blocks": [
            { "type": "tool", "name": "artifact_create", "status": "done", "result": "ok {\"artifact\":{\"id\":\"a1\",\"title\":\"Mektup\"}}" },
            { "type": "tool", "name": "mcp__tools__artifact_str_replace", "status": "done", "result": "{\"artifact\":{\"id\":\"a1\",\"title\":\"Mektup 2\"}}" },
            { "type": "tool", "name": "artifact_insert", "status": "error", "result": "{\"artifact\":{\"id\":\"a2\",\"title\":\"x\"}}" },
            { "type": "tool", "name": "memory_store", "status": "done", "result": "{}" }
        ] }));
        assert_eq!(refs, vec![("a1".to_string(), "Mektup 2".to_string())], "each artifact once, with its latest title, only when the write worked");
    }

    #[test]
    fn a_retry_shows_until_the_next_event_and_unfinished_tools_close_with_a_reason() {
        let mut live = Live::default();
        assert!(live.apply(TurnEvent::Retry { attempt: 1, of: 3, seconds: 2 }));
        assert_eq!(live.content()["retry"]["seconds"], 2);
        assert!(live.apply(TurnEvent::TextDelta("a".into())), "the first word after a wait is shown at once");
        assert!(!live.apply(TurnEvent::TextDelta("b".into())));
        assert!(live.content().get("retry").is_none());
        live.apply(TurnEvent::ToolUse { id: "t".into(), name: "shell_run".into(), input: json!({ "command": "ls" }) });
        live.apply(TurnEvent::ToolResult { id: "yok".into(), text: "x".into(), is_error: false });
        live.apply(TurnEvent::ToolStart { id: "t".into(), name: "shell_run".into() });
        live.close_running("durduruldu");
        let blocks = live.content()["blocks"].as_array().cloned().unwrap();
        assert_eq!(blocks.len(), 2, "a repeated start doesn't add a second block: {blocks:?}");
        assert_eq!((blocks[1]["status"].clone(), blocks[1]["result"].clone()), (json!("error"), json!("durduruldu")));
        assert_eq!(blocks[0]["type"], "note", "words before a tool are a note");
    }

    mod integration {
        use super::*;

        fn say(conn: &rusqlite::Connection, session: &str, role: &str, content: Value, status: &str, at: i64) -> store::Message {
            let message = store::insert_message(conn, store::NewMessage { session_id: session, role, content: &content, status: if status == "streaming" { "streaming" } else { "done" }, parent_session: None, model: None, provider: None, now: at }).unwrap();
            if status == "error" {
                store::finish_message(conn, &message.id, store::Finish { content: &content, status: "error", error: Some("x"), engine_session: None, usage: None, now: at }).unwrap();
            }
            message
        }

        #[test]
        fn history_keeps_what_was_said_and_drops_errors_and_notices() {
            let data = crate::testing::temp_data("chat-history");
            let conn = data.conn().unwrap();
            let session = store::create_session(&conn, "Sohbet", 1).unwrap().id;
            say(&conn, &session, "user", json!({ "text": "Merhaba", "attachments": [{ "name": "rapor.pdf", "kind": "document", "id": "d1" }, { "name": "foto.jpg", "kind": "image", "id": "i1" }, { "name": "ses.m4a" }] }), "done", 1);
            say(&conn, &session, "assistant", json!({ "blocks": [{ "type": "text", "text": "Selam!" }] }), "done", 2);
            say(&conn, &session, "assistant", json!({ "blocks": [{ "type": "text", "text": "bozuk" }] }), "error", 3);
            say(&conn, &session, "assistant", json!({ "origin": { "kind": "collective_notice" }, "blocks": [{ "type": "text", "text": "duyuru" }] }), "done", 4);
            say(&conn, &session, "user", json!({ "text": "Buna bak", "artifact": { "id": "a1", "title": "Mektup" } }), "done", 5);
            say(&conn, &session, "assistant", json!({ "silent": true, "blocks": [] }), "done", 6);
            let ask = say(&conn, &session, "user", json!({ "text": "Son soru" }), "done", 7);
            let reply = say(&conn, &session, "assistant", json!({ "blocks": [] }), "streaming", 8);
            let past = history(&conn, &session, ask.seq).unwrap();
            let roles: Vec<&str> = past.iter().map(|(r, _)| r.as_str()).collect();
            assert_eq!(roles, ["user", "assistant", "user", "assistant"]);
            assert!(past[0].1.contains("rapor.pdf [document_id: d1]") && past[0].1.contains("foto.jpg [image_id: i1]") && past[0].1.contains("ses.m4a"));
            assert!(!past.iter().any(|(_, t)| t.contains("bozuk") || t.contains("duyuru")), "failed replies and notices are not history");
            assert!(past[2].1.contains("a1") && past[2].1.contains("Mektup"));
            assert_eq!(past[3].1, crate::t!("ai.chat.silent"));
            assert_eq!(reply_history(&conn, &session, reply.seq).unwrap(), past, "a reply's history ends before the question it answers");
        }

        #[test]
        fn a_saved_context_below_the_minimum_is_lifted_without_losing_other_settings() {
            let data = crate::testing::temp_data("chat-settings");
            let old = ChatSettings { context_tokens: 20_000, max_turns: 7, ..ChatSettings::default() };
            crate::db::set_setting(&data.conn().unwrap(), SETTINGS_KEY, &serde_json::to_string(&old).unwrap()).unwrap();
            let loaded = load_settings(&data).unwrap();
            assert_eq!((loaded.context_tokens, loaded.max_turns), (CONTEXT_MIN, 7));
            assert!(save_settings(&data, ChatSettings { context_tokens: 100_000, ..loaded }).is_err());
        }
    }
}
