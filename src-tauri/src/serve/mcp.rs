use std::sync::Arc;
use std::time::{Duration, Instant};

use rmcp::model::{
    CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock as Content, GetPromptRequestParams, GetPromptResponse, GetPromptResult, Implementation,
    ListPromptsResult, ListResourcesResult, ListToolsResult, PaginatedRequestParams, Prompt, PromptMessage, ReadResourceRequestParams, ReadResourceResponse,
    MetaObject, ReadResourceResult, Resource, ResourceContents, Role, ServerCapabilities, ServerConfig, Tool, ToolAnnotations,
};
use rmcp::service::{RequestContext, RoleServer};
use rmcp::{ErrorData, ServerHandler};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};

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
const HIDDEN: [&str; 1] = ["ListIndexTool"];
const MEMORY_WAIT: Duration = Duration::from_secs(20);

#[derive(Clone)]
pub struct ClientKey(pub String);

#[derive(Clone)]
pub struct PersonaServer {
    app: AppHandle,
    owner: String,
    stats: Arc<Stats>,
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

pub fn visible(tool: &Tool) -> bool {
    !HIDDEN.contains(&tool.name.as_ref())
}

impl PersonaServer {
    pub(super) fn new(app: AppHandle, owner: String, stats: Arc<Stats>) -> Self {
        Self { app, owner, stats }
    }

    fn client_key(context: &RequestContext<RoleServer>) -> Option<String> {
        context.extensions.get::<http::request::Parts>().and_then(|p| p.extensions.get::<ClientKey>()).map(|k| k.0.clone())
    }

    fn data_tools(&self, data: &Arc<UserData>) -> Vec<Tool> {
        self.app.state::<AppState>().tools.data_catalog(data)
    }

    fn scope(&self) -> Result<Scope, ErrorData> {
        let state = self.app.state::<AppState>();
        let data = state.active_data().map_err(|_| internal(crate::t!("core.serve.mcp_signed_out")))?;
        if data.profile_id != self.owner {
            return Err(internal(crate::t!("core.serve.mcp_signed_out")));
        }
        let persona = crate::commands::common::persona(&state).map_err(internal)?;
        let settings = crate::chat::load_settings(&data).map_err(internal)?;
        let mode = {
            let conn = data.conn().map_err(internal)?;
            store::load_config(&conn).map_err(internal)?.mcp_mode
        };
        Ok(Scope { data, persona, settings, mode })
    }

    fn persona_text(&self) -> Result<String, ErrorData> {
        let s = self.scope()?;
        crate::chat::render_mcp_persona(&s.data, &s.persona, &s.settings).map_err(internal)
    }

    async fn memory(&self) -> Option<PhotoTools> {
        let deadline = Instant::now() + MEMORY_WAIT;
        loop {
            let tools = self.app.state::<AppState>().search.memory_tools();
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
            "language": crate::i18n::current().code(),
            "textIndex": crate::search::schema::text_alias(&s.data.profile_id),
            "photoIndex": crate::search::photos::alias(&s.data.profile_id),
            "peopleIndex": crate::tools::registry::people_entry(&s.data).is_none_or(|e| e.enabled).then(|| crate::search::people_index::alias(&s.data.profile_id)),
        })
    }
}

impl ServerHandler for PersonaServer {
    fn get_info(&self) -> ServerConfig {
        let capabilities = ServerCapabilities::builder().enable_tools().enable_prompts().enable_resources().build();
        let mut info = ServerConfig::new(capabilities).with_server_info(Implementation::new("blackshard", crate::VERSION));
        if let Ok(s) = self.scope() {
            info = info.with_server_info(Implementation::new("blackshard", crate::VERSION).with_title(s.persona.name.clone()));
            if let Ok(text) = crate::chat::render_mcp_instructions(&s.data, &s.persona, &s.settings, s.mode == McpMode::Narrator) {
                info = info.with_instructions(text);
            }
        }
        info
    }

    async fn list_tools(&self, _request: Option<PaginatedRequestParams>, _context: RequestContext<RoleServer>) -> Result<ListToolsResult, ErrorData> {
        let s = self.scope()?;
        let mut tools = vec![Self::become_tool(&s.persona.name)];
        if s.mode == McpMode::Narrator {
            tools.push(Self::instructions_tool(&s.persona.name));
        }
        if let Some(memory) = self.memory().await {
            tools.extend(memory.tool_list().into_iter().filter(visible).map(Self::roomy));
        }
        tools.extend(self.data_tools(&s.data).into_iter().map(Self::roomy));
        Ok(ListToolsResult::with_all_items(tools))
    }

    async fn call_tool(&self, request: CallToolRequestParams, context: RequestContext<RoleServer>) -> Result<CallToolResponse, ErrorData> {
        let name = request.name.to_string();
        let _activity = Activity::begin(&self.stats, &self.app);
        if name == BECOME {
            return Ok(CallToolResult::success(vec![Content::text(self.persona_text()?)]).into());
        }
        if name == INSTRUCTIONS {
            let s = self.scope()?;
            let text = crate::chat::render_mcp_instructions(&s.data, &s.persona, &s.settings, s.mode == McpMode::Narrator).map_err(internal)?;
            return Ok(CallToolResult::success(vec![Content::text(text)]).into());
        }
        let s = self.scope()?;
        if self.data_tools(&s.data).iter().any(|t| t.name == name) {
            let arguments = Value::Object(request.arguments.unwrap_or_default());
            let hub = self.app.state::<AppState>().tools.clone();
            let key = Self::client_key(&context);
            let known = match &key {
                Some(id) => store::key_speaker(&*s.data.conn().map_err(internal)?, id).map_err(internal)?,
                None => None,
            };
            let cell = crate::agent::SpeakerCell::new(known.clone(), false);
            let result = hub.call(&s.data, &crate::agent::Caller::Mcp(Arc::clone(&cell)), &name, arguments).await;
            if let (Some(id), true) = (&key, cell.get() != known) {
                store::set_key_speaker(&*s.data.conn().map_err(internal)?, id, cell.get().as_deref()).map_err(internal)?;
                let _ = self.app.emit(super::STATUS_EVENT, ());
            }
            return Ok(result.into());
        }
        if HIDDEN.contains(&name.as_str()) {
            return Err(ErrorData::invalid_params(crate::t!("core.serve.unknown_tool", name = name), None));
        }
        let Some(memory) = self.memory().await else {
            return Ok(CallToolResult::error(vec![Content::text(crate::t!("core.serve.memory_starting"))]).into());
        };
        if !memory.tool_list().iter().any(|t| t.name == name) {
            return Err(ErrorData::invalid_params(crate::t!("core.serve.unknown_tool", name = name), None));
        }
        let arguments = Value::Object(request.arguments.unwrap_or_default());
        Ok(memory.invoke(&name, arguments).await.into())
    }

    async fn list_prompts(&self, _request: Option<PaginatedRequestParams>, _context: RequestContext<RoleServer>) -> Result<ListPromptsResult, ErrorData> {
        let s = self.scope()?;
        let name = &s.persona.name;
        let prompt = Prompt::new(PROMPT, Some(crate::t!("ai.mcp.prompt_description", name = name)), None).with_title(crate::t!("ai.mcp.prompt_title", name = name));
        Ok(ListPromptsResult::with_all_items(vec![prompt]))
    }

    async fn get_prompt(&self, request: GetPromptRequestParams, _context: RequestContext<RoleServer>) -> Result<GetPromptResponse, ErrorData> {
        if request.name != PROMPT {
            return Err(ErrorData::invalid_params(crate::t!("core.serve.unknown_prompt", name = request.name), None));
        }
        let _activity = Activity::begin(&self.stats, &self.app);
        let text = self.persona_text()?;
        let s = self.scope()?;
        let result = GetPromptResult::new(vec![PromptMessage::new_text(Role::User, text)]).with_description(crate::t!("ai.mcp.prompt_description", name = s.persona.name));
        Ok(result.into())
    }

    async fn list_resources(&self, _request: Option<PaginatedRequestParams>, _context: RequestContext<RoleServer>) -> Result<ListResourcesResult, ErrorData> {
        let s = self.scope()?;
        let name = &s.persona.name;
        Ok(ListResourcesResult::with_all_items(vec![
            Resource::new(PERSONA_URI, PROMPT).with_title(crate::t!("ai.mcp.resource_persona", name = name)).with_mime_type("text/markdown"),
            Resource::new(PROFILE_URI, "profile").with_title(crate::t!("ai.mcp.resource_profile", name = name)).with_mime_type("application/json"),
        ]))
    }

    async fn read_resource(&self, request: ReadResourceRequestParams, _context: RequestContext<RoleServer>) -> Result<ReadResourceResponse, ErrorData> {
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
            _ => return Err(ErrorData::resource_not_found(crate::t!("core.serve.unknown_resource", uri = uri), None)),
        };
        Ok(ReadResourceResult::new(vec![contents]).into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_tool_that_can_return_a_large_result_asks_clients_for_room_for_all_of_it() {
        for tool in [PersonaServer::become_tool("Deniz"), PersonaServer::instructions_tool("Deniz")] {
            let wire = serde_json::to_value(&tool).unwrap();
            assert_eq!(wire["_meta"]["anthropic/maxResultSizeChars"], json!(RESULT_CHARS), "{}", tool.name);
            assert_eq!(wire["annotations"]["readOnlyHint"], json!(true), "{}", tool.name);
        }
        let Value::Object(meta) = json!({ "kept": 1 }) else { unreachable!() };
        let search = PersonaServer::roomy(Tool::new("SearchIndexTool", "search", Arc::new(serde_json::Map::new())).with_meta(MetaObject(meta)));
        let wire = serde_json::to_value(&search).unwrap();
        assert_eq!((wire["_meta"]["anthropic/maxResultSizeChars"].clone(), wire["_meta"]["kept"].clone()), (json!(RESULT_CHARS), json!(1)), "memory tools get room too and keep their own metadata");
    }
}
