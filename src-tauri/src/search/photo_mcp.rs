use std::sync::Arc;

use base64::Engine as _;
use rmcp::handler::server::wrapper::Parameters;
use rmcp::handler::server::router::tool::ToolRouter;
use rmcp::handler::server::tool::ToolCallContext;
use rmcp::model::{
    CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock as Content, Implementation, ListToolsResult, PaginatedRequestParams, ServerCapabilities,
    ServerConfig, Tool,
};
use rmcp::service::{RequestContext, RoleServer};
use rmcp::transport::streamable_http_server::session::local::LocalSessionManager;
use rmcp::transport::streamable_http_server::{StreamableHttpServerConfig, StreamableHttpService};
use rmcp::{schemars, tool, tool_router, ErrorData, ServerHandler};
use serde::Deserialize;
use serde_json::json;
use tokio_util::sync::CancellationToken;

use super::photos::{self, SemanticQuery};
use super::Service;
use crate::db;

const MAX_VIEW: usize = 6;
const MAX_RESULTS: usize = 24;

#[derive(Debug, Deserialize, schemars::JsonSchema)]

pub struct SearchArgs {
    #[schemars(description = "What the photo should show, written in English as a short visual description, e.g. \"two people hugging on a beach at sunset\" or \"a birthday cake with candles\".")]
    pub query: String,
    #[schemars(description = "How many photos to return, 1 to 24. Default 8.")]
    pub limit: Option<usize>,
    #[schemars(description = "Only photos attached to these record kinds: answer, memory, writing, experience, standalone.")]
    pub owner_kinds: Option<Vec<String>>,
    #[schemars(description = "Only photos taken on or after this day (YYYY-MM-DD).")]
    pub taken_from: Option<String>,
    #[schemars(description = "Only photos taken on or before this day (YYYY-MM-DD).")]
    pub taken_to: Option<String>,
}

#[derive(Debug, Deserialize, schemars::JsonSchema)]
pub struct ViewArgs {
    #[schemars(description = "photo_id values from search_photos or from the photo index, at most 6.")]
    pub photo_ids: Vec<String>,
}

pub trait PhotoBackend: Send + Sync + 'static {
    fn active_data(&self) -> Option<Arc<crate::user_data::UserData>>;
    fn client(&self) -> Option<super::indexer::Client>;
    fn ready_embedder(&self) -> std::pin::Pin<Box<dyn std::future::Future<Output = Result<Arc<crate::vision::Embedder>, String>> + Send + '_>>;
    fn bridge(&self) -> Option<Arc<super::bridge::Bridge>>;
}

impl PhotoBackend for Service {
    fn active_data(&self) -> Option<Arc<crate::user_data::UserData>> {
        Service::active_data(self)
    }
    fn client(&self) -> Option<super::indexer::Client> {
        Service::client(self)
    }
    fn ready_embedder(&self) -> std::pin::Pin<Box<dyn std::future::Future<Output = Result<Arc<crate::vision::Embedder>, String>> + Send + '_>> {
        Box::pin(Service::ready_embedder(self))
    }
    fn bridge(&self) -> Option<Arc<super::bridge::Bridge>> {
        Service::bridge(self)
    }
}

#[derive(Clone)]
pub struct PhotoTools {
    service: Arc<dyn PhotoBackend>,
    router: Arc<ToolRouter<PhotoTools>>,
}

fn fail(message: impl Into<String>) -> Result<CallToolResult, ErrorData> {
    Ok(CallToolResult::error(vec![Content::text(message.into())]))
}

fn valid_day(day: &str) -> bool {
    day.len() == 10 && day.as_bytes()[4] == b'-' && day.as_bytes()[7] == b'-' && day.chars().enumerate().all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit())
}

#[tool_router]
impl PhotoTools {
    pub fn new(service: Arc<dyn PhotoBackend>) -> Self {
        Self { service, router: Arc::new(Self::tool_router()) }
    }

    #[tool(
        name = "search_photos",
        description = "Semantic photo search over the person's own photos. Write the query in English as a visual description; it is matched against the images themselves, not only captions. Returns candidates with photo_id, similarity score, date, the person's own caption (in their own language), an objective AI caption and the text record the photo belongs to. Scores are relative: compare them within one result list. Call view_photos on the candidates you want to look at before talking about them."
    )]
    async fn search_photos(&self, Parameters(args): Parameters<SearchArgs>) -> Result<CallToolResult, ErrorData> {
        let query = args.query.trim();
        if query.is_empty() {
            return fail("query must describe what the photo should show.");
        }
        for day in [args.taken_from.as_deref(), args.taken_to.as_deref()].into_iter().flatten() {
            if !valid_day(day) {
                return fail(format!("{day} is not a YYYY-MM-DD day."));
            }
        }
        let Some(data) = self.service.active_data() else { return fail("No profile is signed in.") };
        let Some(client) = self.service.client() else { return fail("The photo index is not running yet.") };
        let embedder = match self.service.ready_embedder().await {
            Ok(embedder) => embedder,
            Err(reason) => return fail(reason),
        };
        let text = query.to_string();
        let vector = match tauri::async_runtime::spawn_blocking(move || embedder.embed_text(&text)).await {
            Ok(Ok(v)) => v,
            Ok(Err(e)) => return fail(e.to_string()),
            Err(e) => return fail(e.to_string()),
        };
        let kinds = args.owner_kinds.unwrap_or_default();
        let hits = photos::semantic(
            &client,
            &data.profile_id,
            SemanticQuery {
                vector,
                k: args.limit.unwrap_or(8).clamp(1, MAX_RESULTS),
                owner_kinds: &kinds,
                taken_from: args.taken_from.as_deref(),
                taken_to: args.taken_to.as_deref(),
            },
        )
        .await;
        match hits {
            Ok(hits) => {
                let body = json!({ "query": query, "count": hits.len(), "photos": hits });
                Ok(CallToolResult::success(vec![Content::text(serde_json::to_string_pretty(&body).unwrap_or_default())]))
            }
            Err(e) => fail(e.to_string()),
        }
    }

    #[tool(
        name = "view_photos",
        description = "Shows you the actual images for up to 6 photo_ids so you can see them yourself, together with each photo's date, the person's own caption and the record it belongs to. Use it before describing or reminiscing about a photo."
    )]
    async fn view_photos(&self, Parameters(args): Parameters<ViewArgs>) -> Result<CallToolResult, ErrorData> {
        let mut ids: Vec<String> = Vec::new();
        for id in args.photo_ids {
            let id = id.trim().to_ascii_lowercase();
            if id.len() == 32 && id.chars().all(|c| c.is_ascii_hexdigit()) && !ids.contains(&id) {
                ids.push(id);
            }
        }
        if ids.is_empty() {
            return fail("photo_ids must contain 32-character photo ids.");
        }
        ids.truncate(MAX_VIEW);
        let Some(data) = self.service.active_data() else { return fail("No profile is signed in.") };
        let mut content = Vec::new();
        let mut missing = Vec::new();
        for id in ids {
            let row = match data.conn().and_then(|c| db::get_photo(&c, &id)) {
                Ok(Some(row)) => row,
                _ => {
                    missing.push(id);
                    continue;
                }
            };
            let path = data.photos_dir.join(&row.file_name);
            let prepared = tauri::async_runtime::spawn_blocking(move || std::fs::read(&path).map_err(crate::error::AppError::from).and_then(|b| crate::vision::prepare_jpeg(&b))).await;
            let Ok(Ok(jpeg)) = prepared else {
                missing.push(id);
                continue;
            };
            let ai_caption = data.conn().ok().and_then(|c| db::get_photo_caption(&c, db::AiTable::Photos, &row.id, crate::vision::CAPTION_MODEL).ok().flatten());
            let record_key = (row.owner_kind != "standalone").then(|| format!("{}:{}", row.owner_kind, row.owner_key));
            let meta = json!({
                "photo_id": row.id,
                "taken_on": row.taken_on,
                "owner_kind": row.owner_kind,
                "record_key": record_key,
                "user_caption": row.caption,
                "ai_caption": ai_caption,
            });
            content.push(Content::text(serde_json::to_string(&meta).unwrap_or_default()));
            content.push(Content::image(base64::engine::general_purpose::STANDARD.encode(&jpeg), "image/jpeg"));
        }
        if !missing.is_empty() {
            content.push(Content::text(format!("Not found: {}", missing.join(", "))));
        }
        if content.is_empty() {
            return fail("None of the requested photos exist.");
        }
        Ok(CallToolResult::success(content))
    }

    #[tool(
        name = "see_own_face",
        description = "Shows the face of the person you embody: the real photo their face was made from and their profile photo. Use it when someone asks what they look like or when their appearance has to be described; how they see themselves is in their own words in memory."
    )]
    async fn see_own_face(&self) -> Result<CallToolResult, ErrorData> {
        let Some(data) = self.service.active_data() else { return fail("No profile is signed in.") };
        let found = match own_face_photos(&data) {
            Ok(found) => found,
            Err(e) => return fail(e.to_string()),
        };
        if found.is_empty() {
            return Ok(CallToolResult::success(vec![Content::text("There is no photo of your face yet: neither a face nor a profile photo has been added. Describe your appearance from what you have told about yourself.")]));
        }
        let mut content = Vec::new();
        let mut unreadable = Vec::new();
        for (meta, path) in found {
            let prepared = tauri::async_runtime::spawn_blocking(move || std::fs::read(&path).map_err(crate::error::AppError::from).and_then(|b| crate::vision::prepare_jpeg(&b))).await;
            match prepared {
                Ok(Ok(jpeg)) => {
                    content.push(Content::text(serde_json::to_string(&meta).unwrap_or_default()));
                    content.push(Content::image(base64::engine::general_purpose::STANDARD.encode(&jpeg), "image/jpeg"));
                }
                _ => unreadable.push(meta["photo"].as_str().unwrap_or_default().to_string()),
            }
        }
        if content.is_empty() {
            return fail("The photos of your face could not be read.");
        }
        if !unreadable.is_empty() {
            content.push(Content::text(format!("Could not be read: {}", unreadable.join(", "))));
        }
        Ok(CallToolResult::success(content))
    }
}

pub fn own_face_photos(data: &crate::user_data::UserData) -> crate::error::AppResult<Vec<(serde_json::Value, std::path::PathBuf)>> {
    let mut found = Vec::new();
    let clone = crate::face::get_clone(&*data.conn()?)?;
    let source = data.face_dir.join("source.png");
    if let Some(row) = clone.as_ref().filter(|_| source.is_file()) {
        let from = match row.source_kind.as_str() {
            "camera" => "a photo taken with the camera",
            "profile" => "your profile photo",
            _ => "an uploaded photo",
        };
        found.push((json!({ "photo": "face", "about": format!("The photo your face was made from ({from})."), "added_on": crate::chat::iso_day(row.created_at) }), source));
    }
    let same = clone.as_ref().map(|r| r.source_kind == "profile").unwrap_or(false) && !found.is_empty();
    if let Some(meta) = crate::profile_photo::get(data)?.filter(|_| !same) {
        found.push((json!({ "photo": "profile", "about": "Your profile photo.", "added_on": crate::chat::iso_day(meta.updated_at) }), crate::profile_photo::path(data)));
    }
    Ok(found)
}

const HEADER_KEYS: &[&str] = &["index", "preference", "routing", "search_type", "request_cache", "allow_no_indices", "expand_wildcards", "ignore_unavailable", "ignore_throttled", "max_concurrent_shard_requests"];

fn is_header(value: &serde_json::Value) -> bool {
    value.as_object().map(|o| o.keys().all(|k| HEADER_KEYS.contains(&k.as_str()))).unwrap_or(false)
}

fn unwrap_body(value: serde_json::Value) -> serde_json::Value {
    match value {
        serde_json::Value::Object(mut map) => {
            if let Some(inner) = map.remove("query_dsl").or_else(|| map.remove("body")) {
                if map.is_empty() || map.keys().all(|k| k == "index") {
                    return unwrap_body(inner);
                }
                if let serde_json::Value::Object(inner_map) = inner {
                    for (k, v) in inner_map {
                        map.entry(k).or_insert(v);
                    }
                }
            }
            serde_json::Value::Object(map)
        }
        other => other,
    }
}

const QUERY_TYPES: &[&str] = &["match", "match_phrase", "match_phrase_prefix", "match_bool_prefix", "term", "terms", "wildcard", "prefix", "fuzzy", "regexp"];
const FIELD_ALIASES: &[&str] = &["text", "body", "message", "description", "memory"];

fn fix_fields(value: &mut serde_json::Value) {
    match value {
        serde_json::Value::Object(map) => {
            if let Some(serde_json::Value::Object(mm)) = map.get_mut("multi_match") {
                let misplaced: Vec<String> = mm.keys().filter(|k| matches!(k.as_str(), "size" | "from" | "highlight" | "_source" | "sort")).cloned().collect();
                for k in misplaced {
                    mm.remove(&k);
                }
                if !mm.contains_key("fields") {
                    mm.insert("fields".into(), json!(["title^2", "title.exact^1.5", "content^3", "content.exact^2", "content.prefix"]));
                }
            }
            for (key, child) in map.iter_mut() {
                if QUERY_TYPES.contains(&key.as_str()) {
                    if let serde_json::Value::Object(inner) = child {
                        let renames: Vec<String> = inner.keys().filter(|k| FIELD_ALIASES.contains(&k.as_str())).cloned().collect();
                        for old in renames {
                            if let Some(v) = inner.remove(&old) {
                                inner.entry("content").or_insert(v);
                            }
                        }
                    }
                }
                if key == "fields" {
                    if let serde_json::Value::Array(list) = child {
                        for f in list.iter_mut() {
                            if let Some(name) = f.as_str() {
                                let (base, boost) = name.split_once('^').map(|(b, w)| (b, Some(w))).unwrap_or((name, None));
                                if FIELD_ALIASES.contains(&base) {
                                    *f = serde_json::Value::String(boost.map(|w| format!("content^{w}")).unwrap_or_else(|| "content".into()));
                                }
                            }
                        }
                    }
                }
                fix_fields(child);
            }
        }
        serde_json::Value::Array(list) => list.iter_mut().for_each(fix_fields),
        _ => {}
    }
}

fn parse_loose(value: serde_json::Value) -> serde_json::Value {
    match value {
        serde_json::Value::String(text) => {
            let trimmed = text.trim();
            if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(trimmed) {
                return parsed;
            }
            let lines: Vec<serde_json::Value> = trimmed.lines().filter(|l| !l.trim().is_empty()).filter_map(|l| serde_json::from_str(l.trim()).ok()).collect();
            if lines.is_empty() {
                serde_json::Value::String(text)
            } else {
                serde_json::Value::Array(lines)
            }
        }
        other => other,
    }
}

fn as_number(value: &serde_json::Value) -> Option<serde_json::Value> {
    value.as_str().and_then(|s| s.trim().parse::<u64>().ok()).map(|n| json!(n))
}

fn index_names(name: &str, args: &serde_json::Value) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut push = |value: Option<&serde_json::Value>| match value {
        Some(serde_json::Value::String(text)) => out.extend(text.split(',').map(str::trim).filter(|p| !p.is_empty()).map(str::to_string)),
        Some(serde_json::Value::Array(list)) => out.extend(list.iter().filter_map(serde_json::Value::as_str).map(|p| p.trim().to_string())),
        _ => {}
    };
    push(args.get("index"));
    if name == "MsearchTool" {
        for header in args.get("body").and_then(serde_json::Value::as_array).into_iter().flatten().filter(|item| is_header(item)) {
            push(header.get("index"));
        }
    }
    out
}

fn foreign_index(name: &str, args: &serde_json::Value, profile: &str) -> Option<String> {
    let text = super::schema::text_alias(profile);
    let photo = photos::alias(profile);
    index_names(name, args).into_iter().find(|index| !index.starts_with(&text) && !index.starts_with(&photo))
}

fn path_segment(raw: &str) -> String {
    let bytes = raw.as_bytes();
    let encoded = |i: usize| bytes.get(i) == Some(&b'%') && bytes.get(i + 1).is_some_and(u8::is_ascii_hexdigit) && bytes.get(i + 2).is_some_and(u8::is_ascii_hexdigit);
    if (0..bytes.len()).any(encoded) {
        return raw.to_string();
    }
    let mut out = String::with_capacity(raw.len());
    for b in bytes {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~' | b':' | b'@' | b'!' | b'$' | b'&' | b'\'' | b'(' | b')' | b'*' | b'+' | b',' | b';' | b'=') {
            out.push(*b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

pub fn normalize_arguments(name: &str, arguments: serde_json::Value) -> serde_json::Value {
    let serde_json::Value::Object(mut args) = parse_loose(arguments) else { return json!({}) };
    if name == "ExplainTool" {
        if let Some(id) = args.get("id").and_then(serde_json::Value::as_str).map(path_segment) {
            args.insert("id".into(), json!(id));
        }
    }
    match name {
        "MsearchTool" => {
            let raw = args.remove("body").or_else(|| args.remove("searches")).or_else(|| args.remove("queries")).or_else(|| args.remove("query_dsl")).map(parse_loose);
            let items: Vec<serde_json::Value> = match raw {
                Some(serde_json::Value::Array(list)) => list,
                Some(serde_json::Value::String(_)) | None => Vec::new(),
                Some(other) => vec![other],
            };
            let mut fixed = Vec::new();
            let mut expect_header = true;
            for item in items {
                let header = is_header(&item);
                match (expect_header, header) {
                    (true, true) => {
                        fixed.push(item);
                        expect_header = false;
                    }
                    (true, false) => {
                        fixed.push(json!({}));
                        fixed.push(unwrap_body(item));
                    }
                    (false, true) => {
                        if let Some(last) = fixed.last_mut() {
                            *last = item;
                        }
                    }
                    (false, false) => {
                        fixed.push(unwrap_body(item));
                        expect_header = true;
                    }
                }
            }
            if !expect_header {
                fixed.pop();
            }
            let mut body = serde_json::Value::Array(fixed);
            fix_fields(&mut body);
            args.insert("body".into(), body);
        }
        "SearchIndexTool" => {
            if !args.contains_key("query_dsl") {
                if let Some(body) = args.remove("body") {
                    args.insert("query_dsl".into(), unwrap_body(body));
                } else if let Some(query) = args.remove("query") {
                    let wrapped = if query.get("query").is_some() { query } else { json!({ "query": query }) };
                    args.insert("query_dsl".into(), wrapped);
                }
            } else if let Some(q) = args.remove("query_dsl") {
                args.insert("query_dsl".into(), unwrap_body(parse_loose(q)));
            }
            if let Some(q) = args.get_mut("query_dsl") {
                fix_fields(q);
            }
        }
        "search_photos" => {
            if let Some(n) = args.get("limit").and_then(as_number) {
                args.insert("limit".into(), n);
            }
            if let Some(serde_json::Value::String(kind)) = args.get("owner_kinds").cloned() {
                args.insert("owner_kinds".into(), json!(kind.split(',').map(|k| k.trim()).filter(|k| !k.is_empty()).collect::<Vec<_>>()));
            }
        }
        "view_photos" => {
            match args.get("photo_ids").cloned() {
                Some(serde_json::Value::String(ids)) => {
                    args.insert("photo_ids".into(), json!(ids.split(|c: char| c == ',' || c.is_whitespace()).filter(|i| !i.is_empty()).collect::<Vec<_>>()));
                }
                None => {
                    if let Some(id) = args.remove("photo_id").or_else(|| args.remove("id")) {
                        args.insert("photo_ids".into(), json!([id]));
                    }
                }
                _ => {}
            }
        }
        _ => {}
    }
    serde_json::Value::Object(args)
}

impl PhotoTools {
    fn out_of_scope(&self, name: &str, arguments: &serde_json::Value) -> Option<String> {
        let Some(data) = self.service.active_data() else { return Some("No profile is signed in.".into()) };
        let index = foreign_index(name, arguments, &data.profile_id)?;
        Some(format!("{index} is not part of this person's memory. Search {} for text records and {} for photos.", super::schema::text_alias(&data.profile_id), photos::alias(&data.profile_id)))
    }

    pub fn bridged(&self) -> bool {
        self.service.bridge().is_some_and(|b| !b.tools().is_empty())
    }

    pub fn tool_list(&self) -> Vec<Tool> {
        let mut tools = self.router.list_all();
        if let Some(bridge) = self.service.bridge() {
            tools.extend(bridge.tools().iter().cloned());
        }
        tools
    }

    pub async fn invoke(&self, name: &str, arguments: serde_json::Value) -> CallToolResult {
        let unwrap = |r: Result<CallToolResult, ErrorData>| r.unwrap_or_else(|e| CallToolResult::error(vec![Content::text(e.message.to_string())]));
        let arguments = normalize_arguments(name, arguments);
        match name {
            "search_photos" => match serde_json::from_value::<SearchArgs>(arguments) {
                Ok(args) => unwrap(self.search_photos(Parameters(args)).await),
                Err(e) => CallToolResult::error(vec![Content::text(format!("Invalid arguments: {e}"))]),
            },
            "view_photos" => match serde_json::from_value::<ViewArgs>(arguments) {
                Ok(args) => unwrap(self.view_photos(Parameters(args)).await),
                Err(e) => CallToolResult::error(vec![Content::text(format!("Invalid arguments: {e}"))]),
            },
            "see_own_face" => unwrap(self.see_own_face().await),
            _ => {
                let Some(bridge) = self.service.bridge() else {
                    return CallToolResult::error(vec![Content::text("Memory search is starting; try again in a few seconds.")]);
                };
                if !bridge.has(name) {
                    return CallToolResult::error(vec![Content::text(format!("Unknown tool: {name}"))]);
                }
                if let Some(message) = self.out_of_scope(name, &arguments) {
                    return CallToolResult::error(vec![Content::text(message)]);
                }
                let params: CallToolRequestParams = match serde_json::from_value(json!({ "name": name, "arguments": arguments })) {
                    Ok(p) => p,
                    Err(e) => return CallToolResult::error(vec![Content::text(format!("Invalid arguments: {e}"))]),
                };
                bridge.call(params).await.unwrap_or_else(|e| CallToolResult::error(vec![Content::text(e)]))
            }
        }
    }
}

const INSTRUCTIONS: &str = "Memory of the person you embody. Text records (interview answers, memories, writings, experiences) live in the OpenSearch index named by the text alias; photos live in the photo alias. \
Use IndexMappingTool on an alias first: its _meta.guide explains every field and gives ready query recipes. Use SearchIndexTool or MsearchTool for keyword search in the person's own language, \
search_photos for finding photos by what they show (English description), view_photos to actually see them and see_own_face to see your own face. \
Searching takes two steps: the recipes.search pattern returns short matching passages and record keys instead of full text, then read_whole_record reads the records you need in full, 20 chunks at a time up to chunk_count.";

impl ServerHandler for PhotoTools {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(ServerCapabilities::builder().enable_tools().build())
            .with_server_info(Implementation::new("blackshard-memory", crate::VERSION))
            .with_instructions(INSTRUCTIONS)
    }

    async fn list_tools(&self, _request: Option<PaginatedRequestParams>, _context: RequestContext<RoleServer>) -> Result<ListToolsResult, ErrorData> {
        let mut tools = self.router.list_all();
        if let Some(bridge) = self.service.bridge() {
            tools.extend(bridge.tools().iter().cloned());
        }
        Ok(ListToolsResult::with_all_items(tools))
    }

    async fn call_tool(&self, request: CallToolRequestParams, context: RequestContext<RoleServer>) -> Result<CallToolResponse, ErrorData> {
        let mut request = request;
        if let Some(arguments) = request.arguments.take() {
            if let serde_json::Value::Object(map) = normalize_arguments(&request.name, serde_json::Value::Object(arguments)) {
                request.arguments = Some(map);
            }
        }
        if self.router.has_route(&request.name) {
            return self.router.call(ToolCallContext::new(self, request, context)).await;
        }
        let Some(bridge) = self.service.bridge() else {
            return Ok(CallToolResult::error(vec![Content::text("Memory search is starting; try again in a few seconds.")]).into());
        };
        if !bridge.has(&request.name) {
            return Err(ErrorData::invalid_params(format!("Unknown tool: {}", request.name), None));
        }
        let arguments = serde_json::Value::Object(request.arguments.clone().unwrap_or_default());
        if let Some(message) = self.out_of_scope(&request.name, &arguments) {
            return Ok(CallToolResult::error(vec![Content::text(message)]).into());
        }
        match bridge.call(request).await {
            Ok(result) => Ok(result.into()),
            Err(e) => Ok(CallToolResult::error(vec![Content::text(e)]).into()),
        }
    }

    fn get_tool(&self, name: &str) -> Option<Tool> {
        self.router.get(name).cloned().or_else(|| self.service.bridge().and_then(|b| b.tools().iter().find(|t| t.name == name).cloned()))
    }
}

pub struct Running {
    pub port: u16,
    secret: String,
    cancel: CancellationToken,
}

impl Running {
    pub fn url(&self) -> String {
        format!("http://127.0.0.1:{}/{}/mcp", self.port, self.secret)
    }

    pub fn stop(&self) {
        self.cancel.cancel();
    }
}

pub async fn serve(service: Arc<dyn PhotoBackend>) -> std::io::Result<Running> {
    let cancel = CancellationToken::new();
    let config = StreamableHttpServerConfig::default().with_cancellation_token(cancel.child_token());
    let tools = PhotoTools::new(service);
    let http = StreamableHttpService::new(move || Ok(tools.clone()), Arc::new(LocalSessionManager::default()), config);
    let secret = {
        use chacha20poly1305::aead::{rand_core::RngCore, OsRng};
        let mut bytes = [0u8; 24];
        OsRng.fill_bytes(&mut bytes);
        hex::encode(bytes)
    };
    let router = axum::Router::new().nest_service(&format!("/{secret}/mcp"), http);
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
    let port = listener.local_addr()?.port();
    let token = cancel.clone();
    tauri::async_runtime::spawn(async move {
        let _ = axum::serve(listener, router).with_graceful_shutdown(async move { token.cancelled().await }).await;
    });
    Ok(Running { port, secret, cancel })
}

#[cfg(test)]
mod normalize_tests {
    use super::{normalize_arguments, path_segment};
    use serde_json::json;

    #[test]
    fn explain_reaches_records_whose_id_has_a_chunk_suffix() {
        let made = normalize_arguments("ExplainTool", json!({ "index": "bs-text-x", "id": "answer:C01-001#0", "body": { "query": { "match": { "content": "miso" } } } }));
        assert_eq!(made["id"], "answer:C01-001%230", "# would end the URL path and lose the chunk number");
        assert_eq!(made["index"], "bs-text-x");
        assert!(made["body"]["query"].is_object());
        let already = normalize_arguments("ExplainTool", json!({ "index": "a", "id": "memory:5%230" }));
        assert_eq!(already["id"], "memory:5%230", "an id the model already encoded is not encoded twice");
        let other = normalize_arguments("CountTool", json!({ "index": "a", "id": "x#1" }));
        assert_eq!(other["id"], "x#1");
        assert_eq!(path_segment("a b/c?d#1"), "a%20b%2Fc%3Fd%231");
    }

    #[test]
    fn msearch_bodies_get_headers() {
        let fixed = normalize_arguments("MsearchTool", json!({ "index": "a", "body": [{ "query": { "match_all": {} }, "size": 3 }, { "query_dsl": { "query": { "term": { "kind": "memory" } } } }] }));
        assert_eq!(fixed["body"], json!([{}, { "query": { "match_all": {} }, "size": 3 }, {}, { "query": { "term": { "kind": "memory" } } }]));
        let ok = normalize_arguments("MsearchTool", json!({ "index": "a", "body": [{}, { "query": {} }, {"index": "a"}, { "query": {} }] }));
        assert_eq!(ok["body"], json!([{}, { "query": {} }, {"index": "a"}, { "query": {} }]));
        let single = normalize_arguments("MsearchTool", json!({ "index": "a", "body": { "query": { "match": { "content": "x" } } } }));
        assert_eq!(single["body"], json!([{}, { "query": { "match": { "content": "x" } } }]));
        let dangling = normalize_arguments("MsearchTool", json!({ "index": "a", "body": [{}, {}, { "query": {} }, {}] }));
        assert_eq!(dangling["body"], json!([{}, { "query": {} }]));
    }

    #[test]
    fn loose_shapes_are_repaired() {
        let fixed = normalize_arguments("MsearchTool", json!({ "index": "a", "body": "[{\"query\": {\"match\": {\"text\": \"baba\"}}}, {}, {\"query\": {\"multi_match\": {\"query\": \"x\", \"fields\": [\"text^2\", \"title\"]}}}]" }));
        assert_eq!(fixed["body"], json!([{}, { "query": { "match": { "content": "baba" } } }, {}, { "query": { "multi_match": { "query": "x", "fields": ["content^2", "title"] } } }]));
        let ndjson = normalize_arguments("MsearchTool", json!({ "index": "a", "body": "{}\n{\"query\": {}}\n" }));
        assert_eq!(ndjson["body"], json!([{}, { "query": {} }]));
        assert_eq!(normalize_arguments("search_photos", json!({ "query": "x", "limit": "5" }))["limit"], json!(5));
        let mm = normalize_arguments("MsearchTool", json!({ "index": "a", "body": [{}, { "query": { "multi_match": { "query": "baba", "size": 10 } } }] }));
        assert_eq!(mm["body"][1]["query"]["multi_match"]["fields"][2], json!("content^3"));
        assert!(mm["body"][1]["query"]["multi_match"].get("size").is_none());
        assert_eq!(normalize_arguments("view_photos", json!({ "photo_ids": "a, b" }))["photo_ids"], json!(["a", "b"]));
        assert_eq!(normalize_arguments("view_photos", json!({ "photo_id": "a" }))["photo_ids"], json!(["a"]));
    }

    #[test]
    fn memory_tools_stay_inside_the_active_profile() {
        let me = "0123456789abcdef0123456789abcdef";
        let other = "fedcba9876543210fedcba9876543210";
        let own = json!({ "index": format!("bs-text-{me}"), "query_dsl": {} });
        assert_eq!(super::foreign_index("SearchIndexTool", &own, me), None);
        let mixed = json!({ "index": format!("bs-photos-{me},bs-text-{other}") });
        assert_eq!(super::foreign_index("SearchIndexTool", &mixed, me), Some(format!("bs-text-{other}")));
        assert!(super::foreign_index("SearchIndexTool", &json!({ "index": "bs-*" }), me).is_some());
        let msearch = normalize_arguments("MsearchTool", json!({ "body": [{ "index": format!("bs-text-{other}") }, { "query": {} }] }));
        assert!(super::foreign_index("MsearchTool", &msearch, me).is_some());
    }

    #[test]
    fn search_index_accepts_common_mistakes() {
        assert_eq!(normalize_arguments("SearchIndexTool", json!({ "index": "a", "body": { "query": { "match_all": {} } } }))["query_dsl"], json!({ "query": { "match_all": {} } }));
        assert_eq!(normalize_arguments("SearchIndexTool", json!({ "index": "a", "query": { "match_all": {} } }))["query_dsl"], json!({ "query": { "match_all": {} } }));
        assert_eq!(normalize_arguments("SearchIndexTool", json!({ "index": "a", "query_dsl": { "query_dsl": { "query": {} } } }))["query_dsl"], json!({ "query": {} }));
    }
}

#[cfg(test)]
mod own_face_tests {
    use std::sync::Arc;

    use super::{PhotoBackend, PhotoTools};
    use crate::user_data::UserData;

    struct Signed(Arc<UserData>);

    impl PhotoBackend for Signed {
        fn active_data(&self) -> Option<Arc<UserData>> {
            Some(Arc::clone(&self.0))
        }
        fn client(&self) -> Option<crate::search::indexer::Client> {
            None
        }
        fn ready_embedder(&self) -> std::pin::Pin<Box<dyn std::future::Future<Output = Result<Arc<crate::vision::Embedder>, String>> + Send + '_>> {
            Box::pin(async { Err("no image model in tests".to_string()) })
        }
        fn bridge(&self) -> Option<Arc<crate::search::bridge::Bridge>> {
            None
        }
    }

    fn png(shade: u8) -> Vec<u8> {
        let image = image::RgbImage::from_pixel(600, 600, image::Rgb([shade, 120, 90]));
        let mut out = std::io::Cursor::new(Vec::new());
        image.write_to(&mut out, image::ImageFormat::Png).unwrap();
        out.into_inner()
    }

    fn shown(result: &rmcp::model::CallToolResult) -> (Vec<String>, usize) {
        let value = serde_json::to_value(result).unwrap();
        let items = value["content"].as_array().cloned().unwrap_or_default();
        let photos = items.iter().filter_map(|c| c["text"].as_str()).filter_map(|t| serde_json::from_str::<serde_json::Value>(t).ok()).filter_map(|m| m["photo"].as_str().map(str::to_string)).collect();
        (photos, items.iter().filter(|c| c["type"] == "image").count())
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn the_clone_sees_the_real_photos_of_its_face_and_never_the_same_one_twice() {
        let root = std::env::temp_dir().join(format!("bs-own-face-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let profile = "0123456789abcdef0123456789abcdef";
        let data = Arc::new(UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap());
        let tools = PhotoTools::new(Arc::new(Signed(Arc::clone(&data))));
        let listed = tools.tool_list().into_iter().find(|t| t.name == "see_own_face").expect("offered next to the photo tools");
        assert_eq!(listed.input_schema.get("type").and_then(|v| v.as_str()), Some("object"));

        let none = tools.invoke("see_own_face", serde_json::json!({})).await;
        assert_ne!(none.is_error, Some(true));
        assert_eq!(shown(&none), (vec![], 0), "nothing to show yet");

        let full = crate::profile_photo::Crop { x: 0.0, y: 0.0, width: 1.0, height: 1.0 };
        crate::profile_photo::save(&data, &png(200), full, None, None, 1_700_000_000_000).unwrap();
        assert_eq!(shown(&tools.invoke("see_own_face", serde_json::json!({})).await), (vec!["profile".to_string()], 1));

        std::fs::write(data.face_dir.join("source.png"), png(60)).unwrap();
        let row = |kind: &str| crate::face::CloneRow { source_kind: kind.into(), generation_ms: 10, created_at: 1_700_000_100_000 };
        crate::face::set_clone(&data.conn().unwrap(), &row("upload")).unwrap();
        assert_eq!(shown(&tools.invoke("see_own_face", serde_json::json!({})).await), (vec!["face".to_string(), "profile".to_string()], 2));

        crate::face::set_clone(&data.conn().unwrap(), &row("profile")).unwrap();
        assert_eq!(shown(&tools.invoke("see_own_face", serde_json::json!({})).await), (vec!["face".to_string()], 1), "a face made from the profile photo is the same picture");

        crate::face::clear_clone(&data.conn().unwrap()).unwrap();
        crate::profile_photo::remove(&data).unwrap();
        assert_eq!(shown(&tools.invoke("see_own_face", serde_json::json!({})).await), (vec![], 0), "a removed face is no longer shown");
        let _ = std::fs::remove_dir_all(&root);
    }
}
