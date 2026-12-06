pub mod api;
mod attachments;
pub mod claude;
pub mod codex;
pub mod engine;
mod prompt;
pub mod store;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter};
use tokio_util::sync::CancellationToken;

pub use attachments::{adopt_legacy, attach, clear_staging, discard, input_for, prepare_turn, resolve_paths, Attachment};
#[cfg(test)]
pub(crate) use attachments::{compose, turn_input};
pub use engine::{Provider, TurnEvent, TurnInput, TurnOutcome};
#[cfg(test)]
pub(crate) use prompt::extra_tools;
pub use prompt::{day_bounds, day_label, iso_day, render_engrave_prompt, render_mcp_instructions, render_mcp_persona, render_prompt, render_prompt_with, Persona};
use crate::error::{AppError, AppResult};
use crate::i18n::Lang;
use crate::user_data::UserData;

pub const MESSAGE_EVENT: &str = "chat://message";
pub const SESSION_EVENT: &str = "chat://session";
const MAX_RESULT_CHARS: usize = 60_000;

pub fn turn_reminder() -> String {
    crate::t!("ai.chat.turn_reminder", now = prompt::now_line())
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct ChatSettings {
    pub provider: Provider,
    pub model: String,
    pub codex_model: String,
    pub api_model: String,
    pub effort: String,
    pub context_tokens: u32,
    pub max_turns: u32,
    pub query_count: u32,
    pub retrieval_size: u32,
    pub auto_speak: bool,
    pub summary_every: u32,
}

impl Default for ChatSettings {
    fn default() -> Self {
        Self {
            provider: Provider::Claude,
            model: "claude-haiku-5-5".into(),
            codex_model: String::new(),
            api_model: String::new(),
            effort: "medium".into(),
            context_tokens: 250_000,
            max_turns: 24,
            query_count: 5,
            retrieval_size: 10,
            auto_speak: false,
            summary_every: 5,
        }
    }
}

pub const EFFORTS: [&str; 5] = ["low", "medium", "high", "xhigh", "max"];
const SETTINGS_KEY: &str = "chat.settings";

impl ChatSettings {
    pub fn validate(mut self) -> AppResult<Self> {
        let valid = |m: &str| m.len() <= 200 && m.chars().all(|c| c.is_ascii_alphanumeric() || "._:-/[]@+".contains(c));
        self.model = self.model.trim().to_string();
        self.codex_model = self.codex_model.trim().to_string();
        self.api_model = self.api_model.trim().to_string();
        if self.model.is_empty() || !valid(&self.model) || !valid(&self.codex_model) || !valid(&self.api_model) {
            return Err(AppError::Validation(crate::t!("core.chat.settings.model_name")));
        }
        if self.provider == Provider::Api && !self.api_model.is_empty() && !self.api_model.contains('/') {
            return Err(AppError::Validation(crate::t!("core.chat.settings.api_model")));
        }
        if !EFFORTS.contains(&self.effort.as_str()) {
            return Err(AppError::Validation(crate::t!("core.chat.settings.effort")));
        }
        if !(20_000..=1_000_000).contains(&self.context_tokens) {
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
        if !(1..=50).contains(&self.summary_every) {
            return Err(AppError::Validation(crate::t!("core.chat.settings.summary_every")));
        }
        Ok(self)
    }
}

pub fn load_settings(data: &UserData) -> AppResult<ChatSettings> {
    let raw = crate::db::get_setting(&*data.conn()?, SETTINGS_KEY)?;
    Ok(raw.and_then(|r| serde_json::from_str::<ChatSettings>(&r).ok()).and_then(|s| s.validate().ok()).unwrap_or_default())
}

pub fn save_settings(data: &UserData, settings: ChatSettings) -> AppResult<ChatSettings> {
    let settings = settings.validate()?;
    crate::db::set_setting(&*data.conn()?, SETTINGS_KEY, &serde_json::to_string(&settings).map_err(|e| AppError::Internal(e.to_string()))?)?;
    Ok(settings)
}

#[derive(Default)]
pub struct Chat {
    running: Mutex<HashMap<String, (u64, CancellationToken)>>,
    next_turn: AtomicU64,
    pub claude_login: engine::Login,
    pub codex_login: engine::Login,
    pub claude_installing: AtomicBool,
    pub codex_installing: AtomicBool,
    pub gateway: api::Gateway,
    codex_models: tokio::sync::Mutex<Option<(Instant, Vec<codex::CodexModel>)>>,
}

pub struct TurnGuard {
    chat: Arc<Chat>,
    session: String,
    id: u64,
    pub token: CancellationToken,
}

impl Drop for TurnGuard {
    fn drop(&mut self) {
        if let Ok(mut running) = self.chat.running.lock() {
            if running.get(&self.session).map(|(id, _)| *id == self.id).unwrap_or(false) {
                running.remove(&self.session);
            }
        }
    }
}

impl Chat {
    pub fn begin(self: &Arc<Self>, session: &str) -> AppResult<TurnGuard> {
        let mut running = self.running.lock().map_err(|_| AppError::Internal(crate::t!("core.chat.state_unreadable")))?;
        if running.contains_key(session) {
            return Err(AppError::Validation(crate::t!("core.chat.busy")));
        }
        let id = self.next_turn.fetch_add(1, Ordering::SeqCst);
        let token = CancellationToken::new();
        running.insert(session.to_string(), (id, token.clone()));
        Ok(TurnGuard { chat: Arc::clone(self), session: session.to_string(), id, token })
    }

    pub async fn codex_catalog(&self, exe: &Path) -> Vec<codex::CodexModel> {
        let mut slot = self.codex_models.lock().await;
        if let Some((at, list)) = slot.as_ref() {
            if at.elapsed() < Duration::from_secs(600) && !list.is_empty() {
                return list.clone();
            }
        }
        let list = codex::models(exe).await.unwrap_or_default();
        if !list.is_empty() {
            *slot = Some((Instant::now(), list.clone()));
        }
        list
    }

    pub fn is_running(&self, session: &str) -> bool {
        self.running.lock().map(|r| r.contains_key(session)).unwrap_or(true)
    }

    pub fn stop(&self, session: &str) {
        if let Some((_, token)) = self.running.lock().ok().and_then(|r| r.get(session).cloned()) {
            token.cancel();
        }
    }

    pub fn stop_all(&self) {
        if let Ok(r) = self.running.lock() {
            for (_, token) in r.values() {
                token.cancel();
            }
        }
    }
}

pub fn chat_dir(data: &UserData) -> PathBuf {
    data.recordings_dir.parent().map(|p| p.join("chat")).unwrap_or_else(|| PathBuf::from("chat"))
}


fn message_text(message: &store::Message) -> String {
    if message.role == "user" {
        let text = message.content.get("text").and_then(Value::as_str).unwrap_or("").to_string();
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
    } else {
        message.content.get("blocks").and_then(Value::as_array).map(|b| b.iter().filter(|x| x.get("type") == Some(&json!("text"))).filter_map(|x| x.get("text").and_then(Value::as_str)).collect::<Vec<_>>().join("\n\n")).unwrap_or_default()
    }
}

pub fn history(conn: &rusqlite::Connection, session: &str, before_seq: i64) -> AppResult<Vec<(String, String)>> {
    let mut out: Vec<(String, String)> = Vec::new();
    for m in store::messages(conn, session)? {
        if m.seq >= before_seq || (m.role == "assistant" && m.status == "error") {
            continue;
        }
        let text = message_text(&m);
        if text.trim().is_empty() {
            continue;
        }
        out.push((m.role.clone(), text));
    }
    let mut total = 0usize;
    let mut keep = out.len();
    for (i, (_, t)) in out.iter().enumerate().rev() {
        total += t.len();
        if total > 400_000 {
            break;
        }
        keep = i;
    }
    Ok(out.split_off(keep))
}

struct Live {
    blocks: Vec<Value>,
    live_text: Option<usize>,
}

impl Live {
    fn apply(&mut self, event: TurnEvent) -> bool {
        match event {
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
                false
            }
            TurnEvent::TextBlock(full) => {
                match self.live_text.take() {
                    Some(i) => self.blocks[i]["text"] = json!(full),
                    None => self.blocks.push(json!({ "type": "text", "text": full })),
                }
                true
            }
            TurnEvent::ToolUse { id, name, input } => {
                self.live_text = None;
                for block in self.blocks.iter_mut().rev() {
                    if block.get("type") == Some(&json!("text")) {
                        block["type"] = json!("note");
                    } else {
                        break;
                    }
                }
                let short = name.strip_prefix("mcp__memory__").or_else(|| name.strip_prefix("mcp__tools__")).unwrap_or(&name).to_string();
                self.blocks.push(json!({ "type": "tool", "id": id, "name": short, "input": input, "status": "running" }));
                true
            }
            TurnEvent::ToolResult { id, text, is_error } => {
                let clipped: String = text.chars().take(MAX_RESULT_CHARS).collect();
                if let Some(block) = self.blocks.iter_mut().find(|b| b.get("id").and_then(Value::as_str) == Some(id.as_str())) {
                    block["status"] = json!(if is_error { "error" } else { "done" });
                    block["result"] = json!(clipped);
                }
                true
            }
        }
    }

    fn close_running(&mut self, reason: &str) {
        for block in self.blocks.iter_mut() {
            if block.get("type") == Some(&json!("tool")) && block.get("status") == Some(&json!("running")) {
                block["status"] = json!("error");
                block["result"] = json!(reason);
            }
        }
    }

    fn content(&self) -> Value {
        let blocks: Vec<Value> = self.blocks.iter().filter(|b| b.get("type") != Some(&json!("text")) || b.get("text").and_then(Value::as_str).map(|t| !t.is_empty()).unwrap_or(false)).cloned().collect();
        json!({ "blocks": blocks })
    }
}

pub enum Backend {
    Claude { exe: PathBuf, mcp_url: String, tools_url: Option<String> },
    Codex { exe: PathBuf, mcp_url: String, tools_url: Option<String>, model: String, effort: String },
    Api { endpoint: api::Endpoint, model: String, info: Option<api::ApiModel>, tools: Arc<crate::tools::Toolbox> },
}

impl Backend {
    pub fn provider(&self) -> Provider {
        match self {
            Backend::Claude { .. } => Provider::Claude,
            Backend::Codex { .. } => Provider::Codex,
            Backend::Api { .. } => Provider::Api,
        }
    }

    pub fn model_label(&self, settings: &ChatSettings) -> String {
        match self {
            Backend::Claude { .. } => settings.model.clone(),
            Backend::Codex { model, .. } => model.clone(),
            Backend::Api { model, .. } => model.clone(),
        }
    }
}

pub struct TurnContext {
    pub app: AppHandle,
    pub data: Arc<UserData>,
    pub backend: Backend,
    pub settings: ChatSettings,
    pub persona: Persona,
    pub guard: TurnGuard,
}

fn now_ms() -> i64 {
    crate::commands::now_ms()
}

fn emit(app: &AppHandle, message: &store::Message) {
    let _ = app.emit(MESSAGE_EVENT, message);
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
        l.contains("no conversation found") || (l.contains("not found") && (l.contains("session") || l.contains("thread") || l.contains("rollout") || l.contains("conversation")))
    }).unwrap_or(false)
}

pub(crate) fn tool_output_tokens(context_tokens: u32) -> u32 {
    (context_tokens / 2).max(25_000)
}

pub(crate) struct RunContext<'a> {
    pub settings: &'a ChatSettings,
    pub prompt: &'a str,
    pub prompt_path: &'a Path,
    pub workdir: &'a Path,
    pub token: CancellationToken,
    pub max_turns: u32,
    pub reminder: String,
}

pub(crate) async fn run_backend(backend: &Backend, rc: &RunContext<'_>, parent: Option<String>, input: TurnInput, history: Vec<(String, String)>, on_event: &mut (dyn FnMut(TurnEvent) + Send)) -> TurnOutcome {
    match backend {
        Backend::Claude { exe, mcp_url, tools_url } => {
            if let Err(e) = std::fs::write(rc.prompt_path, rc.prompt) {
                return TurnOutcome { error: Some(e.to_string()), ..Default::default() };
            }
            let spec = claude::TurnSpec {
                exe: exe.clone(),
                cwd: rc.workdir.to_path_buf(),
                system_prompt: rc.prompt_path.to_path_buf(),
                mcp_url: mcp_url.clone(),
                tools_url: tools_url.clone(),
                model: rc.settings.model.clone(),
                effort: rc.settings.effort.clone(),
                context_tokens: rc.settings.context_tokens,
                max_turns: rc.max_turns,
                parent,
                input,
                reminder: rc.reminder.clone(),
            };
            claude::run_turn(spec, rc.token.clone(), on_event).await
        }
        Backend::Codex { exe, mcp_url, tools_url, model, effort } => {
            if let Err(e) = std::fs::write(rc.prompt_path, rc.prompt) {
                return TurnOutcome { error: Some(e.to_string()), ..Default::default() };
            }
            let spec = codex::TurnSpec {
                exe: exe.clone(),
                cwd: rc.workdir.to_path_buf(),
                system_prompt: rc.prompt_path.to_path_buf(),
                mcp_url: mcp_url.clone(),
                tools_url: tools_url.clone(),
                model: model.clone(),
                effort: effort.clone(),
                max_turns: rc.max_turns,
                context_tokens: rc.settings.context_tokens,
                parent,
                input,
                reminder: rc.reminder.clone(),
            };
            codex::run_turn(spec, rc.token.clone(), on_event).await
        }
        Backend::Api { endpoint, model, info, tools } => {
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
                options: Default::default(),
            };
            api::run_turn(spec, rc.token.clone(), on_event).await
        }
    }
}

pub fn spawn_turn(ctx: TurnContext, session: String, assistant: store::Message, mut input: TurnInput, history: Vec<(String, String)>) {
    tauri::async_runtime::spawn(async move {
        let token = ctx.guard.token.clone();
        let workdir = chat_dir(&ctx.data).join("workspace");
        let _ = std::fs::create_dir_all(&workdir);
        let prompt_path = chat_dir(&ctx.data).join(format!("system-{}.md", assistant.id));
        let viewer = ctx.data.conn().and_then(|c| crate::agent::Caller::Chat(session.clone()).viewer(&c)).unwrap_or_else(|_| crate::agent::Viewer { session: Some(session.clone()), speaker: None });
        let rendered = render_prompt(&ctx.data, &ctx.persona, &ctx.settings, &viewer);
        let mut message = assistant.clone();
        let mut live = Live { blocks: Vec::new(), live_text: None };
        let mut last_emit = Instant::now() - Duration::from_secs(1);
        let app = ctx.app.clone();
        let mut on_event = |event: TurnEvent| {
            let structural = live.apply(event);
            if structural || last_emit.elapsed() >= Duration::from_millis(80) {
                last_emit = Instant::now();
                message.content = live.content();
                emit(&app, &message);
            }
        };
        let parent = assistant.parent_session.clone();
        let api_backend = matches!(ctx.backend, Backend::Api { .. });
        if parent.is_none() && !api_backend {
            input.history = engine::render_history(&history);
        }
        let mut forgotten: Vec<(String, String)> = Vec::new();
        let outcome = match rendered {
            Err(e) => TurnOutcome { error: Some(e.to_string()), ..Default::default() },
            Ok(prompt) => {
                let rc = RunContext { settings: &ctx.settings, prompt: &prompt, prompt_path: &prompt_path, workdir: &workdir, token: token.clone(), max_turns: ctx.settings.max_turns, reminder: turn_reminder() };
                let first = run_backend(&ctx.backend, &rc, parent.clone(), input.clone(), history.clone(), &mut on_event).await;
                if !first.ok && !first.stopped && parent.is_some() && missing_session(&first) {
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
        };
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
        message.status = status.into();
        message.error = error.clone();
        message.usage = outcome.usage.clone();
        let provider = ctx.backend.provider().as_str().to_string();
        let workspace = chat_dir(&ctx.data).join("workspace");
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
            )
            .unwrap_or(false);
            if stored {
                let _ = store::touch_session(&conn, &session, now_ms());
                if let Ok(old) = store::prune_sessions(&conn, &session) {
                    forgotten.extend(old);
                }
            } else if let Some(s) = &outcome.session {
                forgotten.push((provider.clone(), s.clone()));
            }
        }
        if !forgotten.is_empty() {
            tauri::async_runtime::spawn(engine::forget(forgotten, workspace));
        }
        drop(ctx.guard);
        emit(&ctx.app, &message);
        if status != "error" {
            crate::agent::summary::after_turn(&ctx.app, &ctx.data, &session);
        }
    });
}

pub enum TitleBackend {
    Claude { exe: PathBuf, model: String },
    Codex { exe: PathBuf, model: String },
    Api { endpoint: api::Endpoint, model: String, info: Option<api::ApiModel> },
}

pub fn title_backend(backend: &Backend, settings: &ChatSettings) -> TitleBackend {
    match backend {
        Backend::Claude { exe, .. } => TitleBackend::Claude { exe: exe.clone(), model: settings.model.clone() },
        Backend::Codex { exe, model, .. } => TitleBackend::Codex { exe: exe.clone(), model: model.clone() },
        Backend::Api { endpoint, model, info, .. } => TitleBackend::Api { endpoint: endpoint.clone(), model: model.clone(), info: info.clone() },
    }
}

pub fn spawn_title(app: AppHandle, data: Arc<UserData>, backend: TitleBackend, session: String, text: String, provisional: String) {
    tauri::async_runtime::spawn(async move {
        let workdir = chat_dir(&data).join("workspace");
        let _ = std::fs::create_dir_all(&workdir);
        let title = match backend {
            TitleBackend::Claude { exe, model } => claude::quick_title(&exe, &workdir, &model, &text).await,
            TitleBackend::Codex { exe, model } => {
                let prompt = workdir.join(format!("title-{session}.md"));
                if std::fs::write(&prompt, claude::title_prompt()).is_err() {
                    return;
                }
                let title = codex::quick_title(&exe, &workdir, &model, &prompt, &text).await;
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
            let _ = app.emit(SESSION_EVENT, updated);
        }
    });
}

const COMPLETE_TIMEOUT: Duration = Duration::from_secs(600);
const COMPLETE_TOKENS: u32 = 8_000;

pub async fn complete(data: &UserData, backend: &TitleBackend, system: &str, input: &str) -> Option<String> {
    let (timeout, max_tokens) = (COMPLETE_TIMEOUT, COMPLETE_TOKENS);
    let workdir = chat_dir(data).join("workspace");
    let _ = std::fs::create_dir_all(&workdir);
    match backend {
        TitleBackend::Claude { exe, model } => claude::quick_complete(exe, &workdir, model, system, input, timeout).await,
        TitleBackend::Codex { exe, model } => {
            let prompt = workdir.join(format!("helper-{}.md", store::new_id()));
            std::fs::write(&prompt, system).ok()?;
            let text = codex::quick_complete(exe, &workdir, model, &prompt, input, timeout).await;
            let _ = std::fs::remove_file(&prompt);
            text
        }
        TitleBackend::Api { endpoint, model, info } => api::quick_complete(endpoint, model, info.as_ref(), system, input, max_tokens, timeout).await,
    }
}

pub fn speech_text(content: &Value) -> String {
    let raw = content
        .get("blocks")
        .and_then(Value::as_array)
        .map(|b| b.iter().filter(|x| x.get("type") == Some(&json!("text"))).filter_map(|x| x.get("text").and_then(Value::as_str)).collect::<Vec<_>>().join("\n\n"))
        .unwrap_or_default();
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
