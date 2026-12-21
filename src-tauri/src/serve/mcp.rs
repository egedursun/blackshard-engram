use std::sync::Arc;
use std::time::{Duration, Instant};

use rmcp::model::{
    CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock as Content, GetPromptRequestParams, GetPromptResponse, GetPromptResult, Implementation,
    ListPromptsResult, ListResourcesResult, ListToolsResult, PaginatedRequestParams, Prompt, PromptMessage, ReadResourceRequestParams, ReadResourceResponse,
    MetaObject, ReadResourceResult, Resource, ResourceContents, Role, ServerCapabilities, ServerConfig, Tool, ToolAnnotations,
};
use rmcp::model::SubscriptionFilter;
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
const RESULT_CHARS: u32 = 500_000;
pub const PROMPT: &str = "persona";
pub const PERSONA_URI: &str = "blackshard://persona";
pub const PROFILE_URI: &str = "blackshard://profile";
#[cfg(not(test))]
const MEMORY_WAIT: Duration = Duration::from_secs(20);
#[cfg(test)]
const MEMORY_WAIT: Duration = Duration::from_millis(50);
const LIST_CHECK: Duration = Duration::from_secs(2);

#[derive(Clone)]
pub struct ClientKey(pub String);

#[derive(Clone, Copy)]
pub struct Local(pub bool);

pub const ARCHIVE_URI: &str = "blackshard://archive/";
pub const ARTIFACT_URI: &str = "blackshard://artifact/";
pub const DRAWING_URI: &str = "blackshard://drawing/";
pub const SONG_URI: &str = "blackshard://song/";

pub struct PersonaServer<R: tauri::Runtime = tauri::Wry> {
    app: AppHandle<R>,
    owner: String,
    stats: Arc<Stats>,
    unclaimed: Arc<std::sync::Mutex<std::collections::HashMap<String, Vec<String>>>>,
    peers: Arc<std::sync::Mutex<Vec<Peer<RoleServer>>>>,
    listed: Arc<std::sync::Mutex<Option<String>>>,
    sinks: Arc<std::sync::Mutex<Vec<Arc<SubscriptionSink>>>>,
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
        Self { app: self.app.clone(), owner: self.owner.clone(), stats: Arc::clone(&self.stats), unclaimed: Arc::clone(&self.unclaimed), peers: Arc::clone(&self.peers), listed: Arc::clone(&self.listed), sinks: Arc::clone(&self.sinks) }
    }
}

impl<R: tauri::Runtime> PersonaServer<R> {
    pub(super) fn new(app: AppHandle<R>, owner: String, stats: Arc<Stats>, cancel: tokio_util::sync::CancellationToken) -> Self {
        let server = Self { app, owner, stats, unclaimed: Arc::default(), peers: Arc::default(), listed: Arc::default(), sinks: Arc::default() };
        let watcher = server.clone();
        tauri::async_runtime::spawn(async move { watcher.announce_changes(cancel).await });
        server
    }

    fn tools_for(&self, s: &Scope, memory: Option<PhotoTools>) -> Vec<Tool> {
        let mut tools = vec![Self::become_tool(&s.persona.name)];
        if s.mode == McpMode::Narrator {
            tools.push(Self::instructions_tool(&s.persona.name));
        }
        if let Some(memory) = memory {
            tools.extend(memory.tool_list().into_iter().map(Self::roomy));
        }
        tools.extend(self.data_tools(&s.data).into_iter().map(Self::roomy));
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
                all.retain(|p| !p.is_transport_closed());
                all.clone()
            };
            let sinks: Vec<Arc<SubscriptionSink>> = crate::state::lock(&self.sinks).clone();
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
                        crate::state::lock(&self.sinks).retain(|s| !Arc::ptr_eq(s, &sink));
                    }
                }
            }
        }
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
        Ok(crate::agent::Viewer { session: None, speaker, present: false, replies: false, works: false, specters: None })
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
                    Err(_) => return fail("data must be the file's bytes as base64.".into()),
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
        use crate::tools::registry;
        registry::enabled(data, registry::DOCUMENTS)
            && match record.kind {
                crate::agent::Kind::Document => registry::documents_enabled(data),
                crate::agent::Kind::Image => registry::images_enabled(data),
                _ => true,
            }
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
            tokio::time::sleep(Duration::from_millis(500)).await;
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
        })
    }
}

impl<R: tauri::Runtime> ServerHandler for PersonaServer<R> {
    fn get_info(&self) -> ServerConfig {
        let capabilities = ServerCapabilities::builder().enable_tools().enable_tool_list_changed().enable_prompts().enable_resources().build();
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
        crate::state::lock(&self.peers).push(context.peer);
    }

    fn accepted_subscription_filter(&self, _requested: &SubscriptionFilter) -> Option<SubscriptionFilter> {
        Some(SubscriptionFilter::builder().tools_list_changed().build())
    }

    async fn listen(&self, context: SubscriptionContext) -> Result<(), ErrorData> {
        let sink = Arc::new(context.sink().clone());
        crate::state::lock(&self.sinks).push(Arc::clone(&sink));
        context.cancelled().await;
        crate::state::lock(&self.sinks).retain(|s| !Arc::ptr_eq(s, &sink));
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
        let _activity = Activity::begin(&self.stats, &self.app);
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
        if name == crate::tools::documents::FILE_SEND && self.data_tools(&s.data).iter().any(|t| t.name == name) {
            let arguments = Value::Object(request.arguments.unwrap_or_default());
            return Ok(crate::tools::pages::page(self.send_file(&s, &context, &arguments).await, Some(&dir)).into());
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
                crate::alerts::emit_all(&self.app, crate::chat::SESSIONS_EVENT, ());
            }
            let result = hub.call(&s.data, &crate::agent::Caller::Mcp(Arc::clone(&cell)), &name, arguments).await;
            if let (Some(id), None) = (&key, &known) {
                let made = cell.made();
                if !made.is_empty() {
                    crate::state::lock(&self.unclaimed).entry(id.clone()).or_default().extend(made);
                }
            }
            if let (Some(id), true) = (&key, cell.plain() != known) {
                store::set_key_speaker(&*s.data.conn().map_err(internal)?, id, cell.plain().as_deref()).map_err(internal)?;
                crate::alerts::emit_all(&self.app, super::STATUS_EVENT, ());
                let waiting = crate::state::lock(&self.unclaimed).remove(id).unwrap_or_default();
                if let Some(name) = cell.get() {
                    let conn = s.data.conn().map_err(internal)?;
                    let drawn = crate::agent::drawings::claim(&conn, &waiting, &name).map_err(internal)? + crate::agent::songs::claim(&conn, &waiting, &name).map_err(internal)?;
                    let sent = crate::agent::claim(&conn, &waiting, &name).map_err(internal)?;
                    drop(conn);
                    if drawn + sent > 0 {
                        self.app.state::<AppState>().search.agent_changed();
                        crate::alerts::emit_all(&self.app, crate::agent::CHANGED_EVENT, ());
                    }
                }
            }
            return Ok(result.into());
        }
        let Some(memory) = self.memory().await else {
            return Ok(CallToolResult::error(vec![Content::text(crate::t!("core.serve.memory_starting"))]).into());
        };
        if !memory.tool_list().iter().any(|t| t.name == name) {
            return Err(ErrorData::invalid_params(crate::t!("core.serve.unknown_tool", name = name), None));
        }
        let memory = memory.with_caller(crate::agent::Caller::Mcp(self.speaker_cell(&s, &context)?));
        let arguments = Value::Object(request.arguments.unwrap_or_default());
        Ok(memory.invoke(&name, arguments).await.into())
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
        let _activity = Activity::begin(&self.stats, &self.app);
        let s = self.scope()?;
        let text = format!("{}{}", self.persona_text()?, self.style(&s, &context).await?);
        let result = GetPromptResult::new(vec![PromptMessage::new_text(Role::User, text)]).with_description(crate::t!("ai.mcp.prompt_description", name = s.persona.name));
        Ok(result.into())
    }

    async fn list_resources(&self, _request: Option<PaginatedRequestParams>, context: RequestContext<RoleServer>) -> Result<ListResourcesResult, ErrorData> {
        let s = self.scope()?;
        let name = &s.persona.name;
        let mut resources = vec![
            Resource::new(PERSONA_URI, PROMPT).with_title(crate::t!("ai.mcp.resource_persona", name = name)).with_mime_type("text/markdown"),
            Resource::new(PROFILE_URI, "profile").with_title(crate::t!("ai.mcp.resource_profile", name = name)).with_mime_type("application/json"),
        ];
        resources.extend(Self::archive_resources(&s, &Self::viewer(&s, &context)?)?);
        Ok(ListResourcesResult::with_all_items(resources))
    }

    async fn read_resource(&self, request: ReadResourceRequestParams, context: RequestContext<RoleServer>) -> Result<ReadResourceResponse, ErrorData> {
        let uri = request.uri.to_string();
        let contents = match uri.as_str() {
            PERSONA_URI => {
                let _activity = Activity::begin(&self.stats, &self.app);
                ResourceContents::text(self.persona_text()?, PERSONA_URI).with_mime_type("text/markdown")
            }
            PROFILE_URI => {
                let s = self.scope()?;
                ResourceContents::text(serde_json::to_string_pretty(&self.profile(&s)).unwrap_or_default(), PROFILE_URI).with_mime_type("application/json")
            }
            _ => {
                let s = self.scope()?;
                let _activity = Activity::begin(&self.stats, &self.app);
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
