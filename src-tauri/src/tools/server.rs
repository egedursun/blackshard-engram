use std::sync::Arc;

use rmcp::model::{
    CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock as Content, Implementation, ListToolsResult, PaginatedRequestParams, ServerCapabilities, ServerConfig,
};
use rmcp::service::{RequestContext, RoleServer};
use rmcp::transport::streamable_http_server::session::local::LocalSessionManager;
use rmcp::transport::streamable_http_server::{StreamableHttpServerConfig, StreamableHttpService};
use rmcp::{ErrorData, ServerHandler};

use axum::response::IntoResponse;

use super::Hub;

pub struct Running {
    port: u16,
    master: Arc<[u8; 32]>,
}

impl Running {
    pub fn url(&self, session: &str) -> String {
        format!("http://127.0.0.1:{}/{}/s/{}/mcp", self.port, token(&self.master, session), session)
    }
}

pub(crate) fn token(master: &[u8; 32], session: &str) -> String {
    use hmac::Mac;
    let mut mac = hmac::Hmac::<sha2::Sha256>::new_from_slice(master).expect("any key length works");
    mac.update(session.as_bytes());
    hex::encode(mac.finalize().into_bytes())
}

pub(crate) fn admitted(master: &[u8; 32], path: &str) -> bool {
    let segments: Vec<&str> = path.split('/').filter(|s| !s.is_empty()).collect();
    match (segments.first(), segments.get(1), segments.get(2)) {
        (Some(given), Some(&"s"), Some(session)) => {
            let expected = token(master, session);
            given.len() == expected.len() && given.bytes().zip(expected.bytes()).fold(0u8, |acc, (a, b)| acc | (a ^ b)) == 0
        }
        _ => false,
    }
}

#[derive(Clone)]
struct Handler {
    hub: Hub,
}

fn routes() -> &'static std::sync::Mutex<std::collections::HashMap<String, crate::agent::Caller>> {
    static ROUTES: std::sync::OnceLock<std::sync::Mutex<std::collections::HashMap<String, crate::agent::Caller>>> = std::sync::OnceLock::new();
    ROUTES.get_or_init(Default::default)
}

pub struct Route(String);

impl Route {
    pub fn id(&self) -> &str {
        &self.0
    }
}

impl Drop for Route {
    fn drop(&mut self) {
        crate::state::lock(routes()).remove(&self.0);
    }
}

pub fn route(caller: crate::agent::Caller) -> Route {
    let id = crate::chat::store::new_id();
    crate::state::lock(routes()).insert(id.clone(), caller);
    Route(id)
}

pub(crate) fn caller_of(context: &RequestContext<RoleServer>) -> Option<crate::agent::Caller> {
    let parts = context.extensions.get::<http::request::Parts>()?;
    let segments: Vec<&str> = parts.uri.path().split('/').filter(|s| !s.is_empty()).collect();
    let pos = segments.iter().position(|s| *s == "s")?;
    let id = segments.get(pos + 1)?;
    if !crate::chat::store::is_id(id) {
        return None;
    }
    if let Some(routed) = crate::state::lock(routes()).get(*id).cloned() {
        return (segments.get(pos + 2) == Some(&"mcp")).then_some(routed);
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
        let job = crate::tools::running::token_for(&caller);
        let result = tokio::select! {
            result = self.hub.call(&data, &caller, &request.name, arguments) => result,
            _ = job.cancelled() => CallToolResult::error(vec![Content::text(crate::t!("core.chat.stopped"))]),
            _ = context.ct.cancelled() => CallToolResult::error(vec![Content::text(crate::t!("core.chat.stopped"))]),
        };
        Ok(result.into())
    }
}

pub(crate) fn http_config() -> StreamableHttpServerConfig {
    StreamableHttpServerConfig::default().with_json_response(false).with_sse_keep_alive(Some(std::time::Duration::from_secs(crate::rules::LOCAL.serve_keep_alive_seconds as u64)))
}

pub async fn serve(hub: Hub) -> std::io::Result<Running> {
    let config = http_config();
    let handler = Handler { hub };
    let http = StreamableHttpService::new(move || Ok(handler.clone()), Arc::new(LocalSessionManager::default()), config);
    let master: Arc<[u8; 32]> = {
        use chacha20poly1305::aead::{rand_core::RngCore, OsRng};
        let mut bytes = [0u8; 32];
        OsRng.fill_bytes(&mut bytes);
        Arc::new(bytes)
    };
    let gate = Arc::clone(&master);
    let router = axum::Router::new()
        .route_service("/{token}/s/{session}/mcp", http.clone())
        .route_service("/{token}/s/{session}/a/{lane}/mcp", http)
        .layer(axum::middleware::from_fn(move |request: axum::extract::Request, next: axum::middleware::Next| {
            let open = admitted(&gate, request.uri().path());
            async move {
                if open {
                    next.run(request).await
                } else {
                    axum::http::StatusCode::NOT_FOUND.into_response()
                }
            }
        }));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
    let port = listener.local_addr()?.port();
    tauri::async_runtime::spawn(async move {
        let _ = axum::serve(listener, router).await;
    });
    Ok(Running { port, master })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_request_route_names_its_caller_only_while_it_lives() {
        let cell = crate::agent::SpeakerCell::new(Some("Ayşe".into()), true);
        let route = route(crate::agent::Caller::Api(std::sync::Arc::clone(&cell)));
        assert!(crate::chat::store::is_id(route.id()));
        let found = crate::state::lock(routes()).get(route.id()).cloned();
        assert!(matches!(found, Some(crate::agent::Caller::Api(c)) if std::sync::Arc::ptr_eq(&c, &cell)));
        cell.set_route(Some(route.id().to_string()));
        assert_eq!(crate::agent::Caller::Api(std::sync::Arc::clone(&cell)).address().as_deref(), Some(route.id()));
        assert_eq!(crate::agent::Caller::Api(crate::agent::SpeakerCell::new(None, false)).address(), None, "a caller without a route has no address");
        let id = route.id().to_string();
        drop(route);
        assert!(crate::state::lock(routes()).get(&id).is_none(), "the address dies with the request");
    }

    #[test]
    fn each_conversation_has_its_own_address_and_no_other_conversation_can_use_it() {
        let running = Running { port: 1, master: Arc::new([7u8; 32]) };
        let (a, b) = ("a".repeat(32), "b".repeat(32));
        let mine = running.url(&a);
        let path = mine.trim_start_matches("http://127.0.0.1:1");
        assert!(admitted(&running.master, path) && admitted(&running.master, &path.replace("/mcp", "/a/r1-0/mcp")));
        assert!(!admitted(&running.master, &path.replace(&a, &b)), "another conversation's address can't be made from this one");
        assert!(!admitted(&running.master, &running.url(&b).trim_start_matches("http://127.0.0.1:1").replace(&b, &a)));
        assert!(!admitted(&Arc::new([8u8; 32]), path), "a restarted server hands out new addresses");
    }
}
