use std::sync::Arc;

use rmcp::model::{
    CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock as Content, Implementation, ListToolsResult, PaginatedRequestParams, ServerCapabilities, ServerConfig,
};
use rmcp::service::{RequestContext, RoleServer};
use rmcp::transport::streamable_http_server::session::local::LocalSessionManager;
use rmcp::transport::streamable_http_server::{StreamableHttpServerConfig, StreamableHttpService};
use rmcp::{ErrorData, ServerHandler};

use super::Hub;

pub struct Running {
    port: u16,
    secret: String,
}

impl Running {
    pub fn url(&self, session: &str) -> String {
        format!("http://127.0.0.1:{}/{}/s/{}/mcp", self.port, self.secret, session)
    }
}

#[derive(Clone)]
struct Handler {
    hub: Hub,
}

fn caller_of(context: &RequestContext<RoleServer>) -> Option<crate::agent::Caller> {
    let parts = context.extensions.get::<http::request::Parts>()?;
    let segments: Vec<&str> = parts.uri.path().split('/').filter(|s| !s.is_empty()).collect();
    let pos = segments.iter().position(|s| *s == "s")?;
    let id = segments.get(pos + 1)?;
    if !crate::chat::store::is_id(id) {
        return None;
    }
    match (segments.get(pos + 2), segments.get(pos + 3)) {
        (Some(&"a"), Some(lane)) if lane.len() <= 24 && lane.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') => Some(crate::agent::Caller::Agent(id.to_string(), lane.to_string())),
        _ => Some(crate::agent::Caller::Chat(id.to_string())),
    }
}

const INSTRUCTIONS: &str = "Extra tools for this conversation: your memory of earlier conversations, the documents and images people showed you, the public web, and any services the person connected.";

impl ServerHandler for Handler {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(ServerCapabilities::builder().enable_tools().build())
            .with_server_info(Implementation::new("blackshard-tools", crate::VERSION))
            .with_instructions(INSTRUCTIONS)
    }

    async fn list_tools(&self, _request: Option<PaginatedRequestParams>, context: RequestContext<RoleServer>) -> Result<ListToolsResult, ErrorData> {
        let tools = match (self.hub.bound(), caller_of(&context)) {
            (Some(data), Some(caller)) => self.hub.catalog_for(&data, &caller).into_iter().map(|e| e.tool).collect(),
            _ => Vec::new(),
        };
        Ok(ListToolsResult::with_all_items(tools))
    }

    async fn call_tool(&self, request: CallToolRequestParams, context: RequestContext<RoleServer>) -> Result<CallToolResponse, ErrorData> {
        let Some(caller) = caller_of(&context) else {
            return Ok(CallToolResult::error(vec![Content::text("Unknown conversation.")]).into());
        };
        let Some(data) = self.hub.bound() else {
            return Ok(CallToolResult::error(vec![Content::text("No profile is signed in.")]).into());
        };
        let arguments = request.arguments.map(serde_json::Value::Object).unwrap_or_else(|| serde_json::json!({}));
        Ok(self.hub.call(&data, &caller, &request.name, arguments).await.into())
    }
}

pub async fn serve(hub: Hub) -> std::io::Result<Running> {
    let config = StreamableHttpServerConfig::default();
    let handler = Handler { hub };
    let http = StreamableHttpService::new(move || Ok(handler.clone()), Arc::new(LocalSessionManager::default()), config);
    let secret = {
        use chacha20poly1305::aead::{rand_core::RngCore, OsRng};
        let mut bytes = [0u8; 24];
        OsRng.fill_bytes(&mut bytes);
        hex::encode(bytes)
    };
    let router = axum::Router::new().route_service(&format!("/{secret}/s/{{session}}/mcp"), http.clone()).route_service(&format!("/{secret}/s/{{session}}/a/{{lane}}/mcp"), http);
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
    let port = listener.local_addr()?.port();
    tauri::async_runtime::spawn(async move {
        let _ = axum::serve(listener, router).await;
    });
    Ok(Running { port, secret })
}
