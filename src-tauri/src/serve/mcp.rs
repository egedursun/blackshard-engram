#![allow(deprecated)]

use std::sync::Arc;
use std::time::{Duration, Instant};

use rmcp::model::{
    CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock as Content, GetPromptRequestParams, GetPromptResponse, GetPromptResult, Implementation,
    ListPromptsResult, ListResourcesResult, ListToolsResult, PaginatedRequestParams, Prompt, PromptMessage, ReadResourceRequestParams, ReadResourceResponse,
    MetaObject, ReadResourceResult, Resource, ResourceContents, Role, ServerCapabilities, ServerConfig, Tool, ToolAnnotations,
};
use rmcp::model::{LoggingLevel, LoggingMessageNotificationParam, ProgressNotificationParam, ResourceUpdatedNotificationParam, SetLevelRequestParams, SubscribeRequestParams, SubscriptionFilter, UnsubscribeRequestParams};
use rmcp::service::{NotificationContext, Peer, RequestContext, RoleServer, SubscriptionContext, SubscriptionSink};
use rmcp::{ErrorData, ServerHandler};
use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

use super::store::{self, McpMode};
use super::{Activity, Stats};
use crate::chat::{ChatSettings, Persona};
use crate::search::photo_mcp::PhotoTools;
use crate::state::AppState;
use crate::user_data::UserData;

pub const BECOME: &str = "become_persona";
pub const INSTRUCTIONS: &str = "read_instructions";
const RESULT_CHARS: u32 = crate::rules::LOCAL.mcp_result_chars as u32;
pub const PROMPT: &str = "persona";
pub const PERSONA_URI: &str = "blackshard://persona";
pub const PROFILE_URI: &str = "blackshard://profile";
pub const PROFILE_PHOTO_URI: &str = "blackshard://profile/photo";
pub const PROFILE_PHOTO_FULL_URI: &str = "blackshard://profile/photo/full";
#[cfg(not(test))]
const MEMORY_WAIT: Duration = Duration::from_secs(crate::rules::LOCAL.mcp_memory_wait_seconds as u64);
#[cfg(test)]
const MEMORY_WAIT: Duration = Duration::from_millis(50);
const LIST_CHECK: Duration = Duration::from_secs(crate::rules::LOCAL.mcp_list_check_seconds as u64);
const RESOURCE_PAGE: usize = crate::rules::LOCAL.resource_page as usize;

#[derive(Clone)]
pub struct ClientKey(pub String);

#[derive(Clone, Copy)]
pub struct Local(pub bool);

pub const ARCHIVE_URI: &str = "blackshard://archive/";
pub const ARTIFACT_URI: &str = "blackshard://artifact/";
pub const DRAWING_URI: &str = "blackshard://drawing/";
pub const SONG_URI: &str = "blackshard://song/";

#[derive(Clone)]
struct Watcher {
    peer: Peer<RoleServer>,
    key: Option<String>,
}

type Shared<T> = Arc<std::sync::Mutex<T>>;
type Known = (Instant, u64, Option<Arc<super::surface::Access>>);

pub struct PersonaServer<R: tauri::Runtime = tauri::Wry> {
    app: AppHandle<R>,
    owner: String,
    stats: Arc<Stats>,
    unclaimed: Shared<std::collections::HashMap<String, Vec<String>>>,
    peers: Shared<Vec<Watcher>>,
    listed: Shared<Option<String>>,
    sinks: Shared<Vec<(Arc<SubscriptionSink>, Option<String>)>>,
    subscribed: Shared<Vec<(Watcher, String)>>,
    levels: Shared<std::collections::HashMap<String, LoggingLevel>>,
    slots: Arc<super::slots::Slots>,
}

struct Scope {
    data: Arc<UserData>,
    persona: Persona,
    settings: ChatSettings,
    mode: McpMode,
}

fn internal(e: impl std::fmt::Display) -> ErrorData {
    ErrorData::internal_error(e.to_string(), None)
}

impl<R: tauri::Runtime> Clone for PersonaServer<R> {
    fn clone(&self) -> Self {
        Self {
            app: self.app.clone(),
            owner: self.owner.clone(),
            stats: Arc::clone(&self.stats),
            unclaimed: Arc::clone(&self.unclaimed),
            peers: Arc::clone(&self.peers),
            listed: Arc::clone(&self.listed),
            sinks: Arc::clone(&self.sinks),
            subscribed: Arc::clone(&self.subscribed),
            levels: Arc::clone(&self.levels),
            slots: Arc::clone(&self.slots),
        }
    }
}

impl<R: tauri::Runtime> PersonaServer<R> {
    pub(super) fn new(app: AppHandle<R>, owner: String, stats: Arc<Stats>, cancel: tokio_util::sync::CancellationToken, slots: Arc<super::slots::Slots>) -> Self {
        let server = Self { app, owner, stats, unclaimed: Arc::default(), peers: Arc::default(), listed: Arc::default(), sinks: Arc::default(), subscribed: Arc::default(), levels: Arc::default(), slots };
        let watcher = server.clone();
        let pushed = cancel.clone();
        tauri::async_runtime::spawn(async move { watcher.announce_changes(cancel).await });
        let pusher = server.clone();
        tauri::async_runtime::spawn(async move { pusher.push_events(pushed).await });
        server
    }

    fn tools_for(&self, s: &Scope, memory: Option<PhotoTools>) -> Vec<Tool> {
        let mut tools = vec![Self::become_tool(&s.persona.name)];
        if s.mode == McpMode::Narrator {
            tools.push(Self::instructions_tool(&s.persona.name));
        }
        if let Some(memory) = memory {
            tools.extend(memory.outside_list().into_iter().map(Self::roomy));
        }
        tools.extend(self.data_tools(&s.data).into_iter().map(Self::roomy));
        tools.extend(super::live::tools().into_iter().map(Self::roomy));
        tools
    }

    fn signature(tools: &[Tool]) -> String {
        let mut parts: Vec<String> = tools.iter().map(|t| format!("{}\u{1f}{}\u{1f}{}", t.name, t.description.as_deref().unwrap_or(""), serde_json::to_string(&t.input_schema).unwrap_or_default())).collect();
        parts.sort();
        parts.join("\u{1e}")
    }

    async fn announce_changes(&self, cancel: tokio_util::sync::CancellationToken) {
        loop {
            tokio::select! {
                _ = cancel.cancelled() => return,
                _ = tokio::time::sleep(LIST_CHECK) => {}
            }
            let peers: Vec<Peer<RoleServer>> = {
                let mut all = crate::state::lock(&self.peers);
                all.retain(|p| !p.peer.is_transport_closed());
                all.iter().map(|w| w.peer.clone()).collect()
            };
            let sinks: Vec<Arc<SubscriptionSink>> = crate::state::lock(&self.sinks).iter().map(|(s, _)| Arc::clone(s)).collect();
            if peers.is_empty() && sinks.is_empty() {
                continue;
            }
            let Ok(scope) = self.scope() else { continue };
            let memory = self.app.state::<AppState>().search.memory_tools_for(&self.owner);
            let now = Self::signature(&self.tools_for(&scope, memory));
            let changed = {
                let mut listed = crate::state::lock(&self.listed);
                let changed = listed.as_ref().is_some_and(|before| *before != now);
                if changed {
                    *listed = Some(now);
                }
                changed
            };
            if changed {
                for peer in peers {
                    let _ = peer.notify_tool_list_changed().await;
                }
                for sink in sinks {
                    if sink.notify_tool_list_changed().await.is_err() {
                        crate::state::lock(&self.sinks).retain(|(s, _)| !Arc::ptr_eq(s, &sink));
                    }
                }
            }
        }
    }

    fn access_for(&self, key: Option<&str>) -> Option<super::surface::Access> {
        let data = self.app.state::<AppState>().runtime(&self.owner).map(|r| Arc::clone(&r.data))?;
        super::surface::Access::of(data, key, false).ok()
    }

    fn sees(access: &super::surface::Access, item: &super::feed::Item) -> bool {
        match &item.conversation {
            Some(session) => access.sees_conversation(session),
            None => access.sees_change(item),
        }
    }

    fn forget_key(&self, key: &str) {
        let key = Some(key.to_string());
        crate::state::lock(&self.peers).retain(|w| w.key != key);
        crate::state::lock(&self.subscribed).retain(|(w, _)| w.key != key);
        crate::state::lock(&self.sinks).retain(|(_, k)| *k != key);
    }

    async fn push_events(&self, cancel: tokio_util::sync::CancellationToken) {
        let mut rx = super::feed::of(&self.owner).subscribe();
        let mut known: std::collections::HashMap<Option<String>, Known> = std::collections::HashMap::new();
        loop {
            let item = tokio::select! {
                _ = cancel.cancelled() => return,
                got = rx.recv() => match got {
                    Ok(item) => item,
                    Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(_) => return,
                },
            };
            let peers: Vec<Watcher> = {
                let mut all = crate::state::lock(&self.peers);
                all.retain(|p| !p.peer.is_transport_closed());
                all.clone()
            };
            let subscribed: Vec<(Watcher, String)> = {
                let mut all = crate::state::lock(&self.subscribed);
                all.retain(|(w, _)| !w.peer.is_transport_closed());
                all.clone()
            };
            let sinks: Vec<(Arc<SubscriptionSink>, Option<String>)> = crate::state::lock(&self.sinks).clone();
            if peers.is_empty() && subscribed.is_empty() && sinks.is_empty() {
                continue;
            }
            let version = store::keys_version();
            let mut allowed = |key: &Option<String>| -> bool {
                let fresh = known.get(key).is_some_and(|(at, seen, _)| at.elapsed() < LIST_CHECK && *seen == version);
                if !fresh {
                    let access = self.access_for(key.as_deref()).map(Arc::new);
                    if access.is_none() {
                        if let Some(gone) = key.as_deref() {
                            self.forget_key(gone);
                        }
                    }
                    known.insert(key.clone(), (Instant::now(), version, access));
                }
                known.get(key).and_then(|(_, _, a)| a.as_ref()).is_some_and(|a| Self::sees(a, &item))
            };
            let level = super::live::level_of(&item);
            let wire = super::surface::item_json(&item);
            let uris = super::live::uris_of(&item);
            let list = super::live::changes_list(&item);
            for watcher in &peers {
                if !allowed(&watcher.key) {
                    continue;
                }
                let floor = watcher.key.as_ref().and_then(|k| crate::state::lock(&self.levels).get(k).copied()).unwrap_or(LoggingLevel::Debug);
                if super::live::rank(level) >= super::live::rank(floor) {
                    let _ = watcher.peer.notify_logging_message(LoggingMessageNotificationParam::new(level, wire.clone()).with_logger("blackshard")).await;
                }
                if list {
                    let _ = watcher.peer.notify_resource_list_changed().await;
                }
            }
            for (watcher, uri) in &subscribed {
                if uris.contains(uri) && allowed(&watcher.key) {
                    let _ = watcher.peer.notify_resource_updated(ResourceUpdatedNotificationParam::new(uri.clone())).await;
                }
            }
            for (sink, key) in &sinks {
                if !allowed(key) {
                    continue;
                }
                let accepted = sink.accepted().resource_subscriptions.clone().unwrap_or_default();
                let mut gone = false;
                for uri in uris.iter().filter(|u| accepted.contains(u)) {
                    gone |= matches!(sink.notify_resource_updated(uri.clone()).await, Err(rmcp::service::SubscriptionSendError::SubscriptionClosed));
                }
                if list && sink.accepted().resources_list_changed == Some(true) {
                    gone |= matches!(sink.notify_resource_list_changed().await, Err(rmcp::service::SubscriptionSendError::SubscriptionClosed));
                }
                if gone {
                    crate::state::lock(&self.sinks).retain(|(s, _)| !Arc::ptr_eq(s, sink));
                }
            }
        }
    }

    fn mcp_job(data: &Arc<UserData>, cell: &Arc<crate::agent::SpeakerCell>, stop: &tokio_util::sync::CancellationToken) -> crate::tools::running::Run {
        let scope = format!("mcp:{}", crate::chat::store::new_id());
        cell.set_job(Some(scope.clone()));
        crate::tools::running::Run::new(&data.profile_id, scope, stop.child_token())
    }

    fn client_key(context: &RequestContext<RoleServer>) -> Option<String> {
        context.extensions.get::<http::request::Parts>().and_then(|p| p.extensions.get::<ClientKey>()).map(|k| k.0.clone())
    }

    fn local(context: &RequestContext<RoleServer>) -> bool {
        context.extensions.get::<http::request::Parts>().and_then(|p| p.extensions.get::<Local>()).is_some_and(|l| l.0)
    }

    fn known_speaker(s: &Scope, key: Option<&str>) -> Result<Option<String>, ErrorData> {
        match key {
            Some(id) => store::bound_speaker(&*s.data.conn().map_err(internal)?, id).map_err(internal),
            None => Ok(None),
        }
    }

    fn speaker_cell(&self, s: &Scope, context: &RequestContext<RoleServer>) -> Result<Arc<crate::agent::SpeakerCell>, ErrorData> {
        let Some(id) = Self::client_key(context) else { return Ok(crate::agent::SpeakerCell::new(None, false)) };
        let conn = s.data.conn().map_err(internal)?;
        let known = store::key_speaker(&conn, &id).map_err(internal)?;
        Ok(crate::agent::SpeakerCell::bound(known, false, store::key_scope(&conn, &id).map_err(internal)?, &id))
    }

    fn viewer(s: &Scope, context: &RequestContext<RoleServer>) -> Result<crate::agent::Viewer, ErrorData> {
        let speaker = Self::known_speaker(s, Self::client_key(context).as_deref())?;
        Ok(crate::agent::Viewer { session: None, speaker, present: false, replies: false, works: false, own_conversation: false, specters: None })
    }

    async fn send_file(&self, s: &Scope, context: &RequestContext<RoleServer>, args: &Value) -> CallToolResult {
        use base64::Engine as _;
        let fail = |m: String| CallToolResult::error(vec![Content::text(m)]);
        let text = |k: &str| args.get(k).and_then(Value::as_str).map(str::trim).filter(|v| !v.is_empty()).map(str::to_string);
        let (name, bytes) = match (text("path"), text("data")) {
            (Some(_), Some(_)) => return fail("Give either path or data, not both.".into()),
            (Some(raw), None) => {
                if !Self::local(context) {
                    return fail("A path works only when you are connected from this computer; send the file's bytes as base64 in data, with name.".into());
                }
                let base = crate::tools::computer::load(&s.data).map(|c| c.workspace()).ok().filter(|w| w.is_dir()).or_else(dirs::home_dir).unwrap_or_default();
                let path = crate::tools::computer::expand(&raw, &base);
                if !path.is_file() {
                    return fail(format!("There is no file at {}.", path.display()));
                }
                if std::fs::metadata(&path).map(|m| m.len() as usize > crate::chat::MAX_MEDIA_BYTES).unwrap_or(false) {
                    return fail(crate::t!("core.chat.media_too_large", mb = crate::chat::MAX_MEDIA_BYTES / (1024 * 1024)));
                }
                match tokio::fs::read(&path).await {
                    Ok(bytes) => (text("name").unwrap_or_else(|| path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()), bytes),
                    Err(e) => return fail(format!("{} couldn't be read: {e}", path.display())),
                }
            }
            (None, Some(data)) => {
                let Some(name) = text("name") else { return fail("name is required with data: the file name with its extension.".into()) };
                let payload = data.split_once("base64,").map(|(_, p)| p).unwrap_or(&data);
                match base64::engine::general_purpose::STANDARD.decode(payload.trim()) {
                    Ok(bytes) => (name, bytes),
                    Err(_) => return fail("data is not valid base64; it carries the file's bytes as base64.".into()),
                }
            }
            (None, None) => return fail("Give path (a file on this computer) or data (base64) with name.".into()),
        };
        let speaker = match Self::known_speaker(s, Self::client_key(context).as_deref()) {
            Ok(v) => v,
            Err(e) => return fail(e.message.to_string()),
        };
        let speaker_now = speaker.clone();
        let owner = crate::agent::Owner { source: crate::agent::Source::Mcp, session: None, speaker };
        let item = crate::chat::sent::Incoming { name, mime: text("mime").unwrap_or_default(), bytes };
        match crate::chat::sent::receive(&self.app, &s.data, owner, vec![item], String::new()).await {
            Ok(received) => {
                if let (Some(key), None) = (Self::client_key(context), &speaker_now) {
                    crate::state::lock(&self.unclaimed).entry(key).or_default().extend(received.kept.iter().map(|a| a.id.clone()));
                }
                let kept: Vec<String> = received.kept.iter().map(|a| format!("{} {} ({})", a.kind, a.id, a.name)).collect();
                let mut blocks = vec![Content::text(format!("Kept in their archive and memory: {}.\n\n{}", kept.join(", "), received.text.trim()))];
                for path in &received.images {
                    if let Ok(jpeg) = std::fs::read(path) {
                        blocks.push(Content::image(base64::engine::general_purpose::STANDARD.encode(&jpeg), "image/jpeg"));
                    }
                }
                CallToolResult::success(blocks)
            }
            Err(e) => fail(e.to_string()),
        }
    }

    fn shares(data: &UserData, record: &crate::agent::Record) -> bool {
        super::surface::shares(data, record)
    }

    fn archive_resources(s: &Scope, viewer: &crate::agent::Viewer) -> Result<Vec<Resource>, ErrorData> {
        let records: Vec<crate::agent::Record> = crate::agent::all(&*s.data.conn().map_err(internal)?, &crate::agent::Kind::FILES).map_err(internal)?;
        let mut out = Vec::new();
        for r in records.into_iter().filter(|r| viewer.sees(r) && Self::shares(&s.data, r)) {
            let size = crate::agent::original_path(&s.data, &r).and_then(|p| std::fs::metadata(p).ok()).map(|m| m.len());
            let mut resource = Resource::new(format!("{ARCHIVE_URI}{}", r.id), r.title.clone().unwrap_or_else(|| r.id.clone())).with_mime_type(sent_mime(&r)).with_description(format!("{} sent {}", r.kind.as_str(), crate::chat::iso_day(r.created_at)));
            if let Some(size) = size {
                resource = resource.with_size(size);
            }
            out.push(resource);
        }
        let made = if crate::tools::registry::artifacts_enabled(&s.data) { crate::agent::artifacts::list(&*s.data.conn().map_err(internal)?, Some(viewer), &crate::agent::artifacts::Filter::default()).map_err(internal)?.0 } else { Vec::new() };
        for a in made {
            out.push(Resource::new(format!("{ARTIFACT_URI}{}", a.id), a.title.clone()).with_mime_type(artifact_mime(&a)).with_description(format!("{} written {}", a.kind, crate::chat::iso_day(a.updated_at))));
        }
        let drawn = if crate::tools::registry::drawings_enabled(&s.data) { crate::agent::drawings::all(&*s.data.conn().map_err(internal)?).map_err(internal)? } else { Vec::new() };
        for d in drawn.into_iter().filter(|d| crate::agent::drawings::sees(viewer, d)) {
            out.push(Resource::new(format!("{DRAWING_URI}{}", d.id), d.title.clone()).with_mime_type("image/png").with_size(d.byte_size as u64).with_description(format!("drawing made {}", crate::chat::iso_day(d.created_at))));
        }
        let sung = if crate::tools::registry::songs_enabled(&s.data) { crate::agent::songs::all(&*s.data.conn().map_err(internal)?).map_err(internal)? } else { Vec::new() };
        for song in sung.into_iter().filter(|song| crate::agent::songs::sees(viewer, song)) {
            out.push(Resource::new(format!("{SONG_URI}{}", song.id), song.title.clone()).with_mime_type("audio/mpeg").with_size(song.byte_size as u64).with_description(format!("song composed {}", crate::chat::iso_day(song.created_at))));
        }
        Ok(out)
    }

    async fn read_archive(s: &Scope, viewer: &crate::agent::Viewer, uri: &str) -> Result<Option<ResourceContents>, ErrorData> {
        use base64::Engine as _;
        if let Some(id) = uri.strip_prefix(ARCHIVE_URI) {
            let record = crate::agent::get(&*s.data.conn().map_err(internal)?, viewer, id).map_err(internal)?;
            let Some(record) = record.filter(|r| r.kind.has_file() && Self::shares(&s.data, r)) else { return Ok(None) };
            let path = crate::agent::original_path(&s.data, &record).ok_or_else(|| internal("missing file"))?;
            let mime = sent_mime(&record);
            let uri = uri.to_string();
            let contents = tauri::async_runtime::spawn_blocking(move || -> std::io::Result<ResourceContents> {
                let bytes = std::fs::read(&path)?;
                Ok(match String::from_utf8(bytes) {
                    Ok(text) if is_text(&mime) => ResourceContents::text(text, &uri).with_mime_type(mime),
                    Ok(text) => ResourceContents::blob(base64::engine::general_purpose::STANDARD.encode(text.as_bytes()), &uri).with_mime_type(mime),
                    Err(e) => ResourceContents::blob(base64::engine::general_purpose::STANDARD.encode(e.as_bytes()), &uri).with_mime_type(mime),
                })
            })
            .await
            .map_err(internal)?
            .map_err(internal)?;
            return Ok(Some(contents));
        }
        if let Some(id) = uri.strip_prefix(ARTIFACT_URI) {
            if !crate::tools::registry::artifacts_enabled(&s.data) {
                return Ok(None);
            }
            let conn = s.data.conn().map_err(internal)?;
            let Some(artifact) = crate::agent::artifacts::get(&conn, viewer, id).map_err(internal)? else { return Ok(None) };
            let content = crate::agent::artifacts::content(&conn, &artifact.id, None).map_err(internal)?;
            return Ok(Some(ResourceContents::text(content, uri).with_mime_type(artifact_mime(&artifact))));
        }
        if let Some(id) = uri.strip_prefix(DRAWING_URI) {
            if !crate::tools::registry::drawings_enabled(&s.data) {
                return Ok(None);
            }
            let Some(drawing) = crate::agent::drawings::get(&*s.data.conn().map_err(internal)?, viewer, id).map_err(internal)? else { return Ok(None) };
            let path = crate::agent::drawings::file_path(&s.data, &drawing);
            let bytes = tauri::async_runtime::spawn_blocking(move || std::fs::read(path)).await.map_err(internal)?.map_err(internal)?;
            return Ok(Some(ResourceContents::blob(base64::engine::general_purpose::STANDARD.encode(bytes), uri).with_mime_type("image/png")));
        }
        if let Some(id) = uri.strip_prefix(SONG_URI) {
            if !crate::tools::registry::songs_enabled(&s.data) {
                return Ok(None);
            }
            let Some(song) = crate::agent::songs::get(&*s.data.conn().map_err(internal)?, viewer, id).map_err(internal)? else { return Ok(None) };
            let path = crate::agent::songs::file_path(&s.data, &song);
            let bytes = tauri::async_runtime::spawn_blocking(move || std::fs::read(path)).await.map_err(internal)?.map_err(internal)?;
            return Ok(Some(ResourceContents::blob(base64::engine::general_purpose::STANDARD.encode(bytes), uri).with_mime_type("audio/mpeg")));
        }
        Ok(None)
    }

    fn live_resource(uri: &str) -> bool {
        let (path, _) = super::live::split_uri(uri);
        let rest = path.trim_start_matches(super::live::BASE);
        path == super::live::EVENTS_URI || path.starts_with(super::live::CHAT_URI) || super::surface::KINDS.contains(&rest)
    }

    fn data_tools(&self, data: &Arc<UserData>) -> Vec<Tool> {
        self.app.state::<AppState>().tools_for(&data.profile_id).map(|hub| hub.data_catalog(data)).unwrap_or_default()
    }

    fn scope(&self) -> Result<Scope, ErrorData> {
        let state = self.app.state::<AppState>();
        let data = state.runtime(&self.owner).map(|r| Arc::clone(&r.data)).ok_or_else(|| internal(crate::t!("core.serve.mcp_signed_out")))?;
        let persona = crate::commands::common::persona_of(&state, &data.profile_id).map_err(internal)?;
        let settings = crate::chat::load_settings(&data).map_err(internal)?;
        let mode = {
            let conn = data.conn().map_err(internal)?;
            store::load_config(&conn).map_err(internal)?.mcp_mode
        };
        Ok(Scope { data, persona, settings, mode })
    }

    async fn style(&self, s: &Scope, context: &RequestContext<RoleServer>) -> Result<String, ErrorData> {
        let caller = crate::agent::Caller::Mcp(self.speaker_cell(s, context)?);
        Ok(crate::style::for_caller(&self.app.state::<AppState>().search, &s.data, &caller, None).await)
    }

    fn persona_text(&self) -> Result<String, ErrorData> {
        let s = self.scope()?;
        crate::chat::render_mcp_persona(&s.data, &s.persona, &s.settings).map_err(internal)
    }

    async fn memory(&self) -> Option<PhotoTools> {
        let deadline = Instant::now() + MEMORY_WAIT;
        loop {
            let tools = self.app.state::<AppState>().search.memory_tools_for(&self.owner);
            if let Some(tools) = &tools {
                if tools.bridged() {
                    return Some(tools.clone());
                }
            }
            if Instant::now() >= deadline {
                return tools;
            }
            tokio::time::sleep(Duration::from_millis(crate::rules::LOCAL.serve_poll_ms as u64)).await;
        }
    }

    fn roomy(mut tool: Tool) -> Tool {
        let mut meta = tool.meta.take().map(|m| m.0).unwrap_or_default();
        meta.insert("anthropic/maxResultSizeChars".into(), json!(RESULT_CHARS));
        tool.with_meta(MetaObject(meta))
    }

    fn text_tool(id: &'static str, description: String) -> Tool {
        let schema = json!({ "type": "object", "properties": {}, "additionalProperties": false });
        let Value::Object(schema) = schema else { unreachable!() };
        Self::roomy(Tool::new(id, description, Arc::new(schema)).with_annotations(ToolAnnotations::new().read_only(true)))
    }

    fn become_tool(name: &str) -> Tool {
        Self::text_tool(BECOME, crate::t!("ai.mcp.tool_become", name = name)).with_title(crate::t!("ai.mcp.prompt_title", name = name))
    }

    fn instructions_tool(name: &str) -> Tool {
        Self::text_tool(INSTRUCTIONS, crate::t!("ai.mcp.tool_instructions", name = name)).with_title(crate::t!("ai.mcp.instructions_title", name = name))
    }

    fn profile(&self, s: &Scope) -> Value {
        json!({
            "name": s.persona.name,
            "birthDate": s.persona.birth_date,
            "gender": s.persona.gender.code(),
            "language": crate::i18n::current().code(),
            "textIndex": crate::search::schema::text_alias(&s.data.profile_id),
            "photoIndex": crate::search::photos::alias(&s.data.profile_id),
            "peopleIndex": crate::tools::registry::people_entry(&s.data).is_none_or(|e| e.enabled).then(|| crate::search::people_index::alias(&s.data.profile_id)),
            "mediaIndex": crate::tools::perceive::available(&s.data).then(|| crate::perception::index::alias(crate::perception::store::Scope::Engram, &s.data.profile_id)),
            "perceives": crate::tools::perceive::available(&s.data),
            "dna": crate::tools::dna::available(&s.data),
            "draws": crate::commands::generation::drawing_available(&s.data),
            "composes": crate::commands::generation::composing_available(&s.data),
            "photo": crate::profile_photo::get(&s.data).ok().flatten().map(|m| json!({ "uri": PROFILE_PHOTO_URI, "updatedAt": m.updated_at })),
        })
    }
}

impl<R: tauri::Runtime> ServerHandler for PersonaServer<R> {
    fn get_info(&self) -> ServerConfig {
        let capabilities = ServerCapabilities::builder().enable_logging().enable_prompts().enable_resources().enable_resources_list_changed().enable_resources_subscribe().enable_tools().enable_tool_list_changed().build();
        let mut info = ServerConfig::new(capabilities).with_server_info(Implementation::new("blackshard", crate::VERSION));
        if let Ok(s) = self.scope() {
            info = info.with_server_info(Implementation::new("blackshard", crate::VERSION).with_title(s.persona.name.clone()));
            if let Ok(text) = crate::chat::render_mcp_instructions(&s.data, &s.persona, &s.settings, s.mode == McpMode::Narrator) {
                info = info.with_instructions(text);
            }
        }
        info
    }

    async fn on_initialized(&self, context: NotificationContext<RoleServer>) {
        let key = context.extensions.get::<http::request::Parts>().and_then(|p| p.extensions.get::<ClientKey>()).map(|k| k.0.clone());
        crate::state::lock(&self.peers).push(Watcher { peer: context.peer, key });
    }

    fn accepted_subscription_filter(&self, requested: &SubscriptionFilter) -> Option<SubscriptionFilter> {
        let uris: Vec<String> = requested.resource_subscriptions.clone().unwrap_or_default().into_iter().filter(|u| u.starts_with(super::live::BASE)).collect();
        Some(SubscriptionFilter::builder().tools_list_changed().resources_list_changed().resource_subscriptions(uris).build())
    }

    async fn listen(&self, context: SubscriptionContext) -> Result<(), ErrorData> {
        let sink = Arc::new(context.sink().clone());
        let key = Self::client_key(context.request_context());
        crate::state::lock(&self.sinks).push((Arc::clone(&sink), key.clone()));
        let data = self.app.state::<AppState>().runtime(&self.owner).map(|r| Arc::clone(&r.data));
        let gone = async {
            match &data {
                Some(data) => super::surface::revoked(data, key.as_deref()).await,
                None => std::future::pending().await,
            }
        };
        tokio::select! {
            _ = context.cancelled() => {}
            _ = gone => {}
        }
        crate::state::lock(&self.sinks).retain(|(s, _)| !Arc::ptr_eq(s, &sink));
        Ok(())
    }

    async fn set_level(&self, request: SetLevelRequestParams, context: RequestContext<RoleServer>) -> Result<(), ErrorData> {
        if let Some(key) = Self::client_key(&context) {
            crate::state::lock(&self.levels).insert(key, request.level);
        }
        Ok(())
    }

    #[allow(deprecated)]
    async fn subscribe(&self, request: SubscribeRequestParams, context: RequestContext<RoleServer>) -> Result<(), ErrorData> {
        if !request.uri.starts_with(super::live::BASE) {
            return Err(ErrorData::resource_not_found(crate::t!("core.serve.unknown_resource", uri = request.uri), None));
        }
        let watcher = Watcher { peer: context.peer.clone(), key: Self::client_key(&context) };
        crate::state::lock(&self.subscribed).push((watcher, request.uri));
        Ok(())
    }

    #[allow(deprecated)]
    async fn unsubscribe(&self, request: UnsubscribeRequestParams, context: RequestContext<RoleServer>) -> Result<(), ErrorData> {
        let key = Self::client_key(&context);
        crate::state::lock(&self.subscribed).retain(|(w, uri)| !(uri == &request.uri && w.key == key));
        Ok(())
    }

    async fn list_tools(&self, _request: Option<PaginatedRequestParams>, _context: RequestContext<RoleServer>) -> Result<ListToolsResult, ErrorData> {
        let s = self.scope()?;
        let memory = self.memory().await;
        let tools = self.tools_for(&s, memory);
        *crate::state::lock(&self.listed) = Some(Self::signature(&tools));
        Ok(ListToolsResult::with_all_items(tools))
    }

    async fn call_tool(&self, request: CallToolRequestParams, context: RequestContext<RoleServer>) -> Result<CallToolResponse, ErrorData> {
        let name = request.name.to_string();
        let _activity = Activity::begin(&self.stats, &self.app, &self.owner);
        let s = self.scope()?;
        let dir = crate::tools::pages::dir(&s.data);
        if name == BECOME {
            let text = format!("{}{}", self.persona_text()?, self.style(&s, &context).await?);
            return Ok(crate::tools::pages::page(CallToolResult::success(vec![Content::text(text)]), Some(&dir)).into());
        }
        if name == INSTRUCTIONS {
            let text = crate::chat::render_mcp_instructions(&s.data, &s.persona, &s.settings, s.mode == McpMode::Narrator).map_err(internal)?;
            return Ok(crate::tools::pages::page(CallToolResult::success(vec![Content::text(text)]), Some(&dir)).into());
        }
        let token = request.meta.as_ref().and_then(|m| m.get_progress_token()).or_else(|| context.meta.get_progress_token());
        if super::live::NAMES.contains(&name.as_str()) {
            let arguments = Value::Object(request.arguments.unwrap_or_default());
            let access = super::surface::Access::of(Arc::clone(&s.data), Self::client_key(&context).as_deref(), false).map_err(|e| internal(e.message))?;
            let peer = context.peer.clone();
            let stateless = peer.peer_info().is_none_or(|i| i.protocol_version >= rmcp::model::ProtocolVersion::V_2026_07_28);
            let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<(Value, String, f64, LoggingLevel)>();
            let pump = tokio::spawn(async move {
                while let Some((wire, message, step, level)) = rx.recv().await {
                    if let Some(token) = &token {
                        let _ = peer.notify_progress(ProgressNotificationParam::new(token.clone(), step).with_message(message)).await;
                    }
                    if stateless {
                        let _ = peer.notify_logging_message(LoggingMessageNotificationParam::new(level, wire).with_logger("blackshard")).await;
                    }
                }
            });
            let send = move |item: &super::feed::Item, step: f64| {
                let _ = tx.send((super::surface::item_json(item), super::live::summary(item), step, super::live::level_of(item)));
            };
            let forward = super::live::Forward { send: &send };
            let result = tokio::select! {
                result = super::live::call(&self.app, &access, &name, &arguments, &forward, &self.slots) => result,
                _ = super::surface::revoked(&s.data, access.key.as_deref()) => CallToolResult::error(vec![Content::text(crate::t!("core.serve.invalid_key"))]),
            };
            drop(send);
            let _ = pump.await;
            return Ok(crate::tools::pages::page(result, Some(&dir)).into());
        }
        if name == crate::tools::documents::FILE_SEND && self.data_tools(&s.data).iter().any(|t| t.name == name) {
            let arguments = Value::Object(request.arguments.unwrap_or_default());
            let cell = self.speaker_cell(&s, &context)?;
            let job = Self::mcp_job(&s.data, &cell, &context.ct);
            let caller = crate::agent::Caller::Mcp(cell);
            let result = match crate::tools::hook::hub_of(&s.data.profile_id) {
                Some(hub) => Box::pin(crate::tools::hook::around_any(&hub, &s.data, &caller, &name, &arguments, self.send_file(&s, &context, &arguments))).await,
                None => self.send_file(&s, &context, &arguments).await,
            };
            drop(job);
            return Ok(crate::tools::pages::page(result, Some(&dir)).into());
        }
        if self.data_tools(&s.data).iter().any(|t| t.name == name) {
            let arguments = Value::Object(request.arguments.unwrap_or_default());
            let hub = self.app.state::<AppState>().tools_for(&s.data.profile_id).map_err(internal)?;
            let key = Self::client_key(&context);
            let known = match &key {
                Some(id) => store::key_speaker(&*s.data.conn().map_err(internal)?, id).map_err(internal)?,
                None => None,
            };
            let cell = match &key {
                Some(id) => crate::agent::SpeakerCell::bound(known.clone(), false, store::key_scope(&*s.data.conn().map_err(internal)?, id).map_err(internal)?, id),
                None => crate::agent::SpeakerCell::new(known.clone(), false),
            };
            cell.set_stop(Some(context.ct.clone()));
            if let Some(id) = &key {
                let work = store::work_session(&*s.data.conn().map_err(internal)?, id, cell.get().as_deref(), crate::commands::now_ms()).map_err(internal)?;
                cell.set_work(Some(work));
                crate::alerts::emit_for(&self.app, &s.data.profile_id, crate::chat::SESSIONS_EVENT, ());
            }
            let forwarding = token.clone().map(|token| {
                let peer = context.peer.clone();
                let work = cell.work();
                let mut rx = super::feed::of(&self.owner).subscribe();
                tokio::spawn(async move {
                    let mut step = 0.0;
                    while let Ok(item) = rx.recv().await {
                        if work.is_some() && item.conversation == work {
                            step += 1.0;
                            let progress = item.data.get("progress").and_then(Value::as_f64).filter(|_| item.kind == "tool.progress");
                            let mut note = ProgressNotificationParam::new(token.clone(), progress.unwrap_or(step)).with_message(super::live::summary(&item));
                            if progress.is_some() {
                                note = note.with_total(1.0);
                            }
                            if peer.notify_progress(note).await.is_err() {
                                return;
                            }
                        }
                    }
                })
            });
            let job = Self::mcp_job(&s.data, &cell, &context.ct);
            let result = hub.call(&s.data, &crate::agent::Caller::Mcp(Arc::clone(&cell)), &name, arguments).await;
            drop(job);
            if let Some(task) = forwarding {
                task.abort();
            }
            if let (Some(id), None) = (&key, &known) {
                let made = cell.made();
                if !made.is_empty() {
                    crate::state::lock(&self.unclaimed).entry(id.clone()).or_default().extend(made);
                }
            }
            if let (Some(id), true) = (&key, cell.plain() != known) {
                store::set_key_speaker(&*s.data.conn().map_err(internal)?, id, cell.plain().as_deref()).map_err(internal)?;
                crate::alerts::emit_for(&self.app, &s.data.profile_id, super::STATUS_EVENT, ());
                let waiting = crate::state::lock(&self.unclaimed).remove(id).unwrap_or_default();
                if let Some(name) = cell.get() {
                    let conn = s.data.conn().map_err(internal)?;
                    let drawn = crate::agent::drawings::claim(&conn, &waiting, &name).map_err(internal)? + crate::agent::songs::claim(&conn, &waiting, &name).map_err(internal)?;
                    let sent = crate::agent::claim(&conn, &waiting, &name).map_err(internal)?;
                    drop(conn);
                    if drawn + sent > 0 {
                        self.app.state::<AppState>().search.agent_changed_for(&s.data.profile_id);
                        crate::alerts::emit_for(&self.app, &s.data.profile_id, crate::agent::CHANGED_EVENT, ());
                    }
                }
            }
            return Ok(result.into());
        }
        let Some(memory) = self.memory().await else {
            return Ok(CallToolResult::error(vec![Content::text(crate::t!("core.serve.memory_starting"))]).into());
        };
        if !memory.outside_list().iter().any(|t| t.name == name) {
            return Err(ErrorData::invalid_params(crate::t!("core.serve.unknown_tool", name = name), None));
        }
        let cell = self.speaker_cell(&s, &context)?;
        let job = Self::mcp_job(&s.data, &cell, &context.ct);
        let memory = memory.with_caller(crate::agent::Caller::Mcp(cell));
        let arguments = Value::Object(request.arguments.unwrap_or_default());
        let stop = job.token();
        let result = tokio::select! {
            result = memory.invoke(&name, arguments) => result,
            _ = stop.cancelled() => CallToolResult::error(vec![Content::text(crate::t!("core.chat.stopped"))]),
        };
        drop(job);
        Ok(result.into())
    }


    async fn list_prompts(&self, _request: Option<PaginatedRequestParams>, _context: RequestContext<RoleServer>) -> Result<ListPromptsResult, ErrorData> {
        let s = self.scope()?;
        let name = &s.persona.name;
        let prompt = Prompt::new(PROMPT, Some(crate::t!("ai.mcp.prompt_description", name = name)), None).with_title(crate::t!("ai.mcp.prompt_title", name = name));
        Ok(ListPromptsResult::with_all_items(vec![prompt]))
    }

    async fn get_prompt(&self, request: GetPromptRequestParams, context: RequestContext<RoleServer>) -> Result<GetPromptResponse, ErrorData> {
        if request.name != PROMPT {
            return Err(ErrorData::invalid_params(crate::t!("core.serve.unknown_prompt", name = request.name), None));
        }
        let _activity = Activity::begin(&self.stats, &self.app, &self.owner);
        let s = self.scope()?;
        let text = format!("{}{}", self.persona_text()?, self.style(&s, &context).await?);
        let result = GetPromptResult::new(vec![PromptMessage::new_text(Role::User, text)]).with_description(crate::t!("ai.mcp.prompt_description", name = s.persona.name));
        Ok(result.into())
    }

    async fn list_resources(&self, request: Option<PaginatedRequestParams>, context: RequestContext<RoleServer>) -> Result<ListResourcesResult, ErrorData> {
        let s = self.scope()?;
        let name = &s.persona.name;
        let mut resources = vec![
            Resource::new(PERSONA_URI, PROMPT).with_title(crate::t!("ai.mcp.resource_persona", name = name)).with_mime_type("text/markdown"),
            Resource::new(PROFILE_URI, "profile").with_title(crate::t!("ai.mcp.resource_profile", name = name)).with_mime_type("application/json"),
        ];
        if matches!(crate::profile_photo::get(&s.data), Ok(Some(_))) {
            resources.push(Resource::new(PROFILE_PHOTO_URI, "photo").with_title(crate::t!("ai.mcp.resource_photo", name = name)).with_mime_type("image/jpeg"));
            resources.push(Resource::new(PROFILE_PHOTO_FULL_URI, "photo_full").with_title(crate::t!("ai.mcp.resource_photo_full", name = name)).with_mime_type("image/jpeg"));
        }
        for kind in super::surface::KINDS.iter().chain(std::iter::once(&"events")) {
            resources.push(Resource::new(format!("{}{kind}", super::live::BASE), *kind).with_title(crate::t!("ai.mcp.collection", kind = kind)).with_mime_type("application/json"));
        }
        resources.extend(Self::archive_resources(&s, &Self::viewer(&s, &context)?)?);
        let access = super::surface::Access::of(Arc::clone(&s.data), Self::client_key(&context).as_deref(), false).map_err(|e| internal(e.message))?;
        if let Ok(page) = super::surface::chats(&access, &json!({ "tab": "all", "limit": super::surface::MAX_LIST, "offset": 0 })) {
            let mut offset = 0usize;
            let mut page = page;
            loop {
                for c in page["conversations"].as_array().cloned().unwrap_or_default() {
                    let id = c["id"].as_str().unwrap_or("").to_string();
                    resources.push(Resource::new(format!("{}{id}", super::live::CHAT_URI), c["title"].as_str().unwrap_or(&id).to_string()).with_mime_type("application/json").with_description(crate::t!("ai.mcp.chat_resource")));
                }
                let Some(next) = page["next_offset"].as_u64() else { break };
                offset = next as usize;
                match super::surface::chats(&access, &json!({ "tab": "all", "limit": super::surface::MAX_LIST, "offset": offset })) {
                    Ok(p) => page = p,
                    Err(_) => break,
                }
            }
            let _ = offset;
        }
        let start: usize = request.as_ref().and_then(|r| r.cursor.as_deref()).and_then(|c| c.parse().ok()).unwrap_or(0);
        let total = resources.len();
        let page: Vec<Resource> = resources.into_iter().skip(start).take(RESOURCE_PAGE).collect();
        let shown = start + page.len();
        let mut result = ListResourcesResult::with_all_items(page);
        result.next_cursor = (shown < total).then(|| shown.to_string());
        Ok(result)
    }

    async fn read_resource(&self, request: ReadResourceRequestParams, context: RequestContext<RoleServer>) -> Result<ReadResourceResponse, ErrorData> {
        let uri = request.uri.to_string();
        let contents = match uri.as_str() {
            PERSONA_URI => {
                let _activity = Activity::begin(&self.stats, &self.app, &self.owner);
                ResourceContents::text(self.persona_text()?, PERSONA_URI).with_mime_type("text/markdown")
            }
            PROFILE_URI => {
                let s = self.scope()?;
                ResourceContents::text(serde_json::to_string_pretty(&self.profile(&s)).unwrap_or_default(), PROFILE_URI).with_mime_type("application/json")
            }
            PROFILE_PHOTO_URI | PROFILE_PHOTO_FULL_URI => {
                use base64::Engine as _;
                let s = self.scope()?;
                let made = if uri == PROFILE_PHOTO_URI { crate::profile_photo::avatar_jpeg(&s.data) } else { crate::profile_photo::full_jpeg(&s.data) };
                match made {
                    Ok(Some(bytes)) => ResourceContents::blob(base64::engine::general_purpose::STANDARD.encode(bytes), &uri).with_mime_type("image/jpeg"),
                    Ok(None) => return Err(ErrorData::resource_not_found(crate::t!("core.serve.unknown_resource", uri = uri), None)),
                    Err(e) => return Err(internal(e)),
                }
            }
            _ if uri.starts_with(super::live::BASE) && Self::live_resource(&uri) => {
                let s = self.scope()?;
                let access = super::surface::Access::of(Arc::clone(&s.data), Self::client_key(&context).as_deref(), false).map_err(|e| internal(e.message))?;
                let (path, args) = super::live::split_uri(&uri);
                let body = if path == super::live::EVENTS_URI {
                    super::surface::events(&access, &args).await
                } else if let Some(id) = path.strip_prefix(super::live::CHAT_URI) {
                    let mut args = args;
                    if args.get("after_seq").is_none() && args.get("before_seq").is_none() {
                        args["before_seq"] = json!(i64::MAX);
                    }
                    super::surface::messages(&self.app, &access, id, &args)
                } else {
                    super::surface::collection(&self.app, &access, path.trim_start_matches(super::live::BASE), &args)
                };
                match body {
                    Ok(v) => ResourceContents::text(serde_json::to_string_pretty(&v).unwrap_or_default(), &uri).with_mime_type("application/json"),
                    Err(_) => return Err(ErrorData::resource_not_found(crate::t!("core.serve.unknown_resource", uri = uri), None)),
                }
            }
            _ => {
                let s = self.scope()?;
                let _activity = Activity::begin(&self.stats, &self.app, &self.owner);
                match Self::read_archive(&s, &Self::viewer(&s, &context)?, &uri).await? {
                    Some(contents) => contents,
                    None => return Err(ErrorData::resource_not_found(crate::t!("core.serve.unknown_resource", uri = uri), None)),
                }
            }
        };
        Ok(ReadResourceResult::new(vec![contents]).into())
    }
}

fn is_text(mime: &str) -> bool {
    mime.starts_with("text/") || ["application/json", "application/xml", "image/svg+xml", "application/javascript", "application/x-sh"].contains(&mime)
}

fn sent_mime(r: &crate::agent::Record) -> String {
    if r.kind == crate::agent::Kind::Document && r.original_name.is_none() {
        return "text/plain".into();
    }
    match r.mime.as_deref().map(str::trim).filter(|m| !m.is_empty()) {
        Some(m) => m.to_string(),
        None => crate::chat::files::mime_of(r.title.as_deref().unwrap_or("")).into(),
    }
}

fn artifact_mime(a: &crate::agent::artifacts::Artifact) -> &'static str {
    match crate::agent::artifacts::extension(a) {
        "md" => "text/markdown",
        "html" => "text/html",
        "svg" => "image/svg+xml",
        "json" => "application/json",
        _ => "text/plain",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_tool_that_can_return_a_large_result_asks_clients_for_room_for_all_of_it() {
        for tool in [PersonaServer::<tauri::Wry>::become_tool("Deniz"), PersonaServer::<tauri::Wry>::instructions_tool("Deniz")] {
            let wire = serde_json::to_value(&tool).unwrap();
            assert_eq!(wire["_meta"]["anthropic/maxResultSizeChars"], json!(RESULT_CHARS), "{}", tool.name);
            assert_eq!(wire["annotations"]["readOnlyHint"], json!(true), "{}", tool.name);
        }
        let Value::Object(meta) = json!({ "kept": 1 }) else { unreachable!() };
        let search = PersonaServer::<tauri::Wry>::roomy(Tool::new("SearchIndexTool", "search", Arc::new(serde_json::Map::new())).with_meta(MetaObject(meta)));
        let wire = serde_json::to_value(&search).unwrap();
        assert_eq!((wire["_meta"]["anthropic/maxResultSizeChars"].clone(), wire["_meta"]["kept"].clone()), (json!(RESULT_CHARS), json!(1)), "memory tools get room too and keep their own metadata");
    }
}
