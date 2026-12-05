use std::sync::Arc;
use std::time::{Duration, Instant};

use rmcp::model::{
    CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock as Content, GetPromptRequestParams, GetPromptResponse, GetPromptResult, Implementation,
    ListPromptsResult, ListResourcesResult, ListToolsResult, PaginatedRequestParams, Prompt, PromptMessage, ReadResourceRequestParams, ReadResourceResponse,
    ReadResourceResult, Resource, ResourceContents, Role, ServerCapabilities, ServerConfig, Tool, ToolAnnotations,
};
use rmcp::service::{RequestContext, RoleServer};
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
pub const PROMPT: &str = "persona";
pub const PERSONA_URI: &str = "blackshard://persona";
pub const PROFILE_URI: &str = "blackshard://profile";
const HIDDEN: [&str; 1] = ["ListIndexTool"];
const MEMORY_WAIT: Duration = Duration::from_secs(20);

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
                if tools.tool_list().len() > 2 {
                    return Some(tools.clone());
                }
            }
            if Instant::now() >= deadline {
                return tools;
            }
            tokio::time::sleep(Duration::from_millis(500)).await;
        }
    }

    fn become_tool(name: &str) -> Tool {
        let schema = json!({ "type": "object", "properties": {}, "additionalProperties": false });
        let Value::Object(schema) = schema else { unreachable!() };
        Tool::new(BECOME, crate::t!("ai.mcp.tool_become", name = name), Arc::new(schema))
            .with_title(crate::t!("ai.mcp.prompt_title", name = name))
            .with_annotations(ToolAnnotations::new().read_only(true))
    }

    fn profile(&self, s: &Scope) -> Value {
        json!({
            "name": s.persona.name,
            "birthDate": s.persona.birth_date,
            "language": crate::i18n::current().code(),
            "textIndex": crate::search::schema::text_alias(&s.data.profile_id),
            "photoIndex": crate::search::photos::alias(&s.data.profile_id),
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
        if let Some(memory) = self.memory().await {
            tools.extend(memory.tool_list().into_iter().filter(visible));
        }
        Ok(ListToolsResult::with_all_items(tools))
    }

    async fn call_tool(&self, request: CallToolRequestParams, _context: RequestContext<RoleServer>) -> Result<CallToolResponse, ErrorData> {
        let name = request.name.to_string();
        let _activity = Activity::begin(&self.stats, &self.app);
        if name == BECOME {
            return Ok(CallToolResult::success(vec![Content::text(self.persona_text()?)]).into());
        }
        self.scope()?;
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
