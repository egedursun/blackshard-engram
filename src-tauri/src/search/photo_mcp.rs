use std::sync::Arc;

use base64::Engine as _;
use rmcp::handler::server::wrapper::Parameters;
use rmcp::handler::server::router::tool::ToolRouter;
use rmcp::model::{
    CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock as Content, Implementation, ListToolsResult, PaginatedRequestParams, ServerCapabilities,
    ServerConfig, Tool,
};
use rmcp::service::{RequestContext, RoleServer};
use rmcp::transport::streamable_http_server::session::local::LocalSessionManager;
use rmcp::transport::streamable_http_server::{StreamableHttpServerConfig, StreamableHttpService};
use rmcp::{schemars, tool, tool_router, ErrorData, ServerHandler};
use serde::Deserialize;
use axum::response::IntoResponse;
use serde_json::json;
use tokio_util::sync::CancellationToken;

use super::photos::{self, SemanticQuery};
use crate::db;

pub const PHOTO_TOOLS: [&str; 5] = ["search_photos", "list_photos", "view_photos", "see_own_face", "see_own_body"];
pub const PEOPLE_TOOLS: [&str; 2] = ["find_people", "read_person"];
const MAX_RESULTS: usize = 24;

#[derive(Debug, Deserialize, schemars::JsonSchema)]

pub struct SearchArgs {
    #[schemars(description = "What the photo should show, written in English as a short visual description, e.g. \"two people hugging on a beach at sunset\" or \"a birthday cake with candles\".")]
    pub query: String,
    #[schemars(description = "How many photos to return, 1 to 24. Default 8.")]
    pub limit: Option<usize>,
    #[schemars(description = "Skip this many to see the next ones: pass next_offset from the previous result. Default 0.")]
    pub offset: Option<usize>,
    #[schemars(description = "Only photos attached to these record kinds: answer, memory, writing, experience, standalone. Photos of people and of their anecdotes are found with find_people and read_person instead.")]
    pub owner_kinds: Option<Vec<String>>,
    #[schemars(description = "Only photos taken on or after this day (YYYY-MM-DD).")]
    pub taken_from: Option<String>,
    #[schemars(description = "Only photos taken on or before this day (YYYY-MM-DD).")]
    pub taken_to: Option<String>,
}

#[derive(Debug, Deserialize, schemars::JsonSchema)]
pub struct ListPhotosArgs {
    #[schemars(description = "Only photos attached to these record kinds: answer, memory, writing, experience, standalone. Photos of people and of their anecdotes are listed with find_people and read_person instead.")]
    pub owner_kinds: Option<Vec<String>>,
    #[schemars(description = "Only photos taken on or after this day (YYYY-MM-DD).")]
    pub taken_from: Option<String>,
    #[schemars(description = "Only photos taken on or before this day (YYYY-MM-DD).")]
    pub taken_to: Option<String>,
    #[schemars(description = "How many photos to return, 1 to 50. Default 24.")]
    pub limit: Option<usize>,
    #[schemars(description = "Skip this many to see the next ones: pass next_offset from the previous result. Default 0.")]
    pub offset: Option<usize>,
}

#[derive(Debug, Deserialize, schemars::JsonSchema)]
pub struct FindPeopleArgs {
    #[schemars(description = "Name, nickname, relationship, workplace, phone number or e-mail address of the person, written as the person you embody would, e.g. \"Ahmet\", \"annem\" or \"Acme\".")]
    pub query: String,
    #[schemars(description = "How many people to return, 1 to 25. Default 10.")]
    pub limit: Option<usize>,
    #[schemars(description = "Skip this many to see the next ones: pass next_offset from the previous result. Default 0.")]
    pub offset: Option<usize>,
}

#[derive(Debug, Deserialize, schemars::JsonSchema)]
pub struct ReadPersonArgs {
    #[schemars(description = "person_id from find_people.")]
    pub person_id: String,
}

#[derive(Debug, Deserialize, schemars::JsonSchema)]
pub struct ViewArgs {
    #[schemars(description = "photo_id values from search_photos or from the photo index.")]
    pub photo_ids: Vec<String>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum BodyView {
    #[default]
    Front,
    FrontRight,
    Right,
    BackRight,
    Back,
    BackLeft,
    Left,
    FrontLeft,
}

impl BodyView {
    fn slot(self) -> usize {
        self as usize
    }

    fn about(self) -> &'static str {
        match self {
            Self::Front => "from the front",
            Self::FrontRight => "from the front, turned 45° so your right side faces the camera",
            Self::Right => "from your right side",
            Self::BackRight => "from behind, turned 45° so your right side faces the camera",
            Self::Back => "from behind",
            Self::BackLeft => "from behind, turned 45° so your left side faces the camera",
            Self::Left => "from your left side",
            Self::FrontLeft => "from the front, turned 45° so your left side faces the camera",
        }
    }
}

#[derive(Debug, Default, Deserialize, schemars::JsonSchema)]
pub struct BodyArgs {
    #[schemars(description = "Which side of your body to look at: front, front_right, right, back_right, back, back_left, left or front_left. front_right means turned 45° so your right side faces the camera. Default front. Call again with another view to see a different side.")]
    pub view: Option<BodyView>,
}

pub trait PhotoBackend: Send + Sync + 'static {
    fn active_data(&self) -> Option<Arc<crate::user_data::UserData>>;
    fn client(&self) -> Option<super::indexer::Client>;
    fn ready_embedder(&self) -> std::pin::Pin<Box<dyn std::future::Future<Output = Result<Arc<crate::vision::Embedder>, String>> + Send + '_>>;
    fn bridge(&self) -> Option<Arc<super::bridge::Bridge>>;
    fn restricted(&self) -> bool {
        false
    }
}

struct Switches {
    photos: Option<crate::tools::registry::ServerEntry>,
    people: Option<crate::tools::registry::ServerEntry>,
}

pub const LIST_INDEX: &str = "ListIndexTool";
const OWN_ONLY: &str = "Outside the app this lists only the indices of this person's own memory (text, photos, media and, while people are on, people); naming any other index is refused.";

fn own_only(mut tool: Tool) -> Tool {
    if tool.name == LIST_INDEX {
        let said = tool.description.as_deref().unwrap_or("").trim().to_string();
        tool.description = Some(if said.is_empty() { OWN_ONLY.into() } else { format!("{said} {OWN_ONLY}").into() });
    }
    tool
}

#[derive(Clone)]
pub struct PhotoTools {
    service: Arc<dyn PhotoBackend>,
    router: Arc<ToolRouter<PhotoTools>>,
    caller: Option<crate::agent::Caller>,
}

fn turned_off(name: &str) -> String {
    if PEOPLE_TOOLS.contains(&name) {
        return format!("{name} is turned off in the settings, so the people in your life and the anecdotes they told can't be looked up.");
    }
    format!("{name} is turned off in the settings, so photos can't be looked at or searched by what they show. Know them from their captions instead: search user_caption and ai_caption in the photo alias with SearchIndexTool.")
}

fn fail(message: impl Into<String>) -> Result<CallToolResult, ErrorData> {
    Ok(CallToolResult::error(vec![Content::text(message.into())]))
}

fn people_off() -> String {
    "The people in your life and their anecdotes are turned off in the settings.".into()
}

fn person_json(p: &crate::people::PersonRow, photos: &[String]) -> serde_json::Value {
    let of = |kind: &str| p.contacts.iter().filter(|c| c.kind == kind).map(|c| json!({ "label": c.label, "value": c.value })).collect::<Vec<_>>();
    json!({
        "person_id": p.id,
        "name": p.name,
        "nickname": p.nickname,
        "relationship_to_you": p.relation,
        "job_title": p.title,
        "workplace": p.organization,
        "rol": p.rol,
        "yakinlik": p.yakinlik,
        "description": p.description,
        "important_dates": p.dates.iter().map(super::people_index::date_text).collect::<Vec<_>>(),
        "phones": of("phone"),
        "emails": of("email"),
        "addresses": of("address"),
        "recorded_conversations": p.experiences,
        "last_conversation_on": p.last_talked,
        "anecdotes_told": p.anecdotes,
        "photo_ids": photos,
        "voice_known": p.has_voice,
    })
}

fn apply_now(card: &mut serde_json::Value, now: &crate::post::Entry) {
    let mut before = serde_json::Map::new();
    for (field, value) in [("relationship_to_you", &now.relation), ("rol", &now.rol), ("yakinlik", &now.yakinlik), ("job_title", &now.job_title), ("workplace", &now.organization)] {
        if let Some(v) = value {
            before.insert(field.into(), card.get(field).cloned().unwrap_or(serde_json::Value::Null));
            card[field] = json!(v);
        }
    }
    card["kesit"] = json!(crate::search::schema::AFTER);
    card["changed_after_snapshot"] = json!({ "record_key": now.key, "note": (!now.body.is_empty()).then(|| now.body.clone()), "told_by": now.speaker, "before": before });
}

fn met_card(entry: &crate::post::Entry) -> serde_json::Value {
    json!({
        "person_id": entry.key,
        "name": entry.name,
        "relationship_to_you": entry.relation,
        "rol": entry.rol,
        "yakinlik": entry.yakinlik,
        "job_title": entry.job_title,
        "workplace": entry.organization,
        "description": (!entry.body.is_empty()).then(|| entry.body.clone()),
        "kesit": crate::search::schema::AFTER,
        "met_after_snapshot": true,
        "told_by": entry.speaker,
    })
}

fn hide_contacts(card: &mut serde_json::Value) {
    if let Some(map) = card.as_object_mut() {
        for field in ["phones", "emails", "addresses"] {
            map.remove(field);
        }
    }
}

fn people_photos(conn: &rusqlite::Connection) -> crate::error::AppResult<std::collections::HashMap<String, Vec<String>>> {
    let mut out: std::collections::HashMap<String, Vec<String>> = std::collections::HashMap::new();
    for photo in db::list_photos(conn)?.into_iter().filter(|p| photos::is_people_photo(&p.owner_kind)) {
        out.entry(format!("{}:{}", photo.owner_kind, photo.owner_key)).or_default().push(photo.id);
    }
    Ok(out)
}

fn valid_day(day: &str) -> bool {
    day.len() == 10 && day.as_bytes()[4] == b'-' && day.as_bytes()[7] == b'-' && day.chars().enumerate().all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit())
}

#[tool_router]
impl PhotoTools {
    pub fn new(service: Arc<dyn PhotoBackend>) -> Self {
        Self { service, router: Arc::new(Self::tool_router()), caller: None }
    }

    pub fn with_caller(mut self, caller: crate::agent::Caller) -> Self {
        self.caller = Some(caller);
        self
    }

    fn post_viewer(&self, data: &crate::user_data::UserData) -> Option<crate::agent::Viewer> {
        if !crate::tools::registry::agent_memory_enabled(data) {
            return None;
        }
        let caller = self.caller.as_ref()?;
        data.conn().ok().and_then(|c| caller.viewer(&c).ok())
    }

    pub fn sight(&self) -> serde_json::Value {
        let Some(data) = self.service.active_data() else { return super::sight::engram() };
        if !crate::tools::registry::agent_memory_enabled(&data) {
            return super::sight::engram();
        }
        let Some(caller) = &self.caller else { return super::sight::engram() };
        data.conn().and_then(|c| caller.viewer(&c)).map(|v| super::sight::of(&v)).unwrap_or_else(|_| super::sight::engram())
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
                skip: args.offset.unwrap_or(0),
                owner_kinds: &kinds,
                taken_from: args.taken_from.as_deref(),
                taken_to: args.taken_to.as_deref(),
            },
        )
        .await;
        match hits {
            Ok((hits, next)) => {
                let body = json!({ "query": query, "count": hits.len(), "photos": hits, "next_offset": next });
                Ok(CallToolResult::success(vec![Content::text(serde_json::to_string_pretty(&body).unwrap_or_default())]))
            }
            Err(e) => fail(e.to_string()),
        }
    }

    #[tool(
        name = "list_photos",
        description = "Lists the person's own photos in the order they were taken, newest first (photos without a date come last): photo_id, date, the person's own caption (in their own language), an objective AI caption and the text record each belongs to. Use it to go through the photos of a period, or all of them page by page; use search_photos to find photos by what they show. Call view_photos on the ones you want to look at before talking about them."
    )]
    async fn list_photos(&self, Parameters(args): Parameters<ListPhotosArgs>) -> Result<CallToolResult, ErrorData> {
        for day in [args.taken_from.as_deref(), args.taken_to.as_deref()].into_iter().flatten() {
            if !valid_day(day) {
                return fail(format!("{day} is not a YYYY-MM-DD day."));
            }
        }
        let Some(data) = self.service.active_data() else { return fail("No profile is signed in.") };
        let limit = args.limit.unwrap_or(24).clamp(1, 50);
        let skip = args.offset.unwrap_or(0);
        let kinds = args.owner_kinds.unwrap_or_default();
        let (from, to) = (args.taken_from, args.taken_to);
        let seen = match self.service.restricted() {
            true => Some(self.visible_photo_ids(&data.profile_id).await),
            false => None,
        };
        let listed = tauri::async_runtime::spawn_blocking(move || -> crate::error::AppResult<(Vec<serde_json::Value>, usize, serde_json::Value)> {
            let conn = data.conn()?;
            let mut rows: Vec<db::PhotoRow> = db::list_photos(&conn)?
                .into_iter()
                .filter(|r| seen.as_ref().is_none_or(|ids| ids.contains(&r.id)))
                .filter(|r| !photos::is_people_photo(&r.owner_kind))
                .filter(|r| kinds.is_empty() || kinds.iter().any(|k| k == &r.owner_kind))
                .filter(|r| match (r.taken_on.as_deref(), from.as_deref(), to.as_deref()) {
                    (_, None, None) => true,
                    (None, _, _) => false,
                    (Some(day), from, to) => from.is_none_or(|f| day >= f) && to.is_none_or(|t| &day[..day.len().min(t.len())] <= t),
                })
                .collect();
            rows.sort_by(|a, b| match (a.taken_on.as_deref(), b.taken_on.as_deref()) {
                (Some(x), Some(y)) => y.cmp(x).then(b.created_at.cmp(&a.created_at)),
                (Some(_), None) => std::cmp::Ordering::Less,
                (None, Some(_)) => std::cmp::Ordering::Greater,
                (None, None) => b.created_at.cmp(&a.created_at),
            });
            let total = rows.len();
            let (page, next) = crate::tools::pages::slice(rows, skip, limit);
            let items = page
                .into_iter()
                .map(|r| {
                    let ai_caption = db::get_photo_caption(&conn, db::AiTable::Photos, &r.id, crate::vision::CAPTION_MODEL).ok().flatten();
                    let record_key = (r.owner_kind != "standalone").then(|| format!("{}:{}", r.owner_kind, r.owner_key));
                    json!({ "photo_id": r.id, "taken_on": r.taken_on, "owner_kind": r.owner_kind, "record_key": record_key, "user_caption": r.caption, "ai_caption": ai_caption })
                })
                .collect();
            Ok((items, total, next))
        })
        .await;
        match listed {
            Ok(Ok((items, total, next))) => {
                let body = json!({ "total": total, "count": items.len(), "photos": items, "next_offset": next });
                Ok(CallToolResult::success(vec![Content::text(serde_json::to_string_pretty(&body).unwrap_or_default())]))
            }
            Ok(Err(e)) => fail(e.to_string()),
            Err(e) => fail(e.to_string()),
        }
    }

    #[tool(
        name = "view_photos",
        description = "Shows you the actual images for the photo_ids you give so you can see them yourself, together with each photo's date, the person's own caption and the record it belongs to. Use it before describing or reminiscing about a photo."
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
        let Some(data) = self.service.active_data() else { return fail("No profile is signed in.") };
        let mut content = Vec::new();
        let mut missing = Vec::new();
        for id in ids {
            if self.service.restricted() && !self.visible_photo(&data.profile_id, &id).await {
                missing.push(id);
                continue;
            }
            let row = match data.conn().and_then(|c| db::get_photo(&c, &id)) {
                Ok(Some(row)) if !photos::is_people_photo(&row.owner_kind) || self.people_on() => row,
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
        if content.is_empty() {
            return fail("None of the requested photos exist.");
        }
        if !missing.is_empty() {
            content.push(Content::text(format!("Not found: {}", missing.join(", "))));
        }
        Ok(CallToolResult::success(content))
    }

    #[tool(
        name = "find_people",
        description = "Finds people in the life of the person you embody by name, nickname, relationship, workplace, phone number or e-mail. Returns every match with what is known about each: their relationship to you (relationship_to_you, in your own words), nickname, job_title and workplace, description, important dates, contact details, how many recorded conversations you had with them and when the last one was, how many anecdotes they told about you and their photo_ids. Matching ignores case and Turkish letters and tolerates small spelling differences. Where they stand to you is in rol (partner, ust, esit or alt) and how close you are in yakinlik (yakin, uzak or hasim). What changed about someone after you were cloned is used instead of the old value and shown under changed_after_snapshot; someone you met after it has a person_id like person:<id>."
    )]
    async fn find_people(&self, Parameters(args): Parameters<FindPeopleArgs>) -> Result<CallToolResult, ErrorData> {
        let query = args.query.trim().to_string();
        if query.is_empty() {
            return fail("query must name the person, their nickname, relationship, workplace, phone number or e-mail.");
        }
        let limit = args.limit.unwrap_or(10).clamp(1, 25);
        let skip = args.offset.unwrap_or(0);
        let wanted = skip + limit + 1;
        let Some(data) = self.service.active_data() else { return fail("No profile is signed in.") };
        let source = Arc::clone(&data);
        let loaded = tauri::async_runtime::spawn_blocking(move || -> crate::error::AppResult<_> {
            let conn = source.conn()?;
            Ok((crate::people::list(&conn)?, people_photos(&conn)?))
        })
        .await;
        let (all, photos) = match loaded {
            Ok(Ok(found)) => found,
            Ok(Err(e)) => return fail(e.to_string()),
            Err(e) => return fail(e.to_string()),
        };
        let restricted = self.service.restricted();
        let mut ids: Vec<String> = Vec::new();
        if let Some(client) = self.service.client() {
            if let Ok(found) = super::people_index::find(&client, &data.profile_id, &query, wanted).await {
                ids.extend(found.into_iter().map(|m| m.id));
            }
        }
        if !restricted {
            for m in super::people_index::find_offline(&all, &query, wanted) {
                if !ids.contains(&m.id) {
                    ids.push(m.id);
                }
            }
        }
        let viewer = self.post_viewer(&data);
        let (now, met) = match (&viewer, data.conn()) {
            (Some(v), Ok(conn)) => (crate::post::overrides(&conn, v).unwrap_or_default(), crate::post::met_after(&conn, v).unwrap_or_default()),
            _ => Default::default(),
        };
        let wanted_name: String = query.chars().map(crate::agent::fold).collect();
        for entry in &met {
            let hay: String = [entry.name.as_deref(), entry.relation.as_deref(), entry.organization.as_deref()].into_iter().flatten().collect::<Vec<_>>().join(" ").chars().map(crate::agent::fold).collect();
            if wanted_name.split_whitespace().any(|w| hay.contains(w)) && !ids.contains(&entry.key) {
                ids.push(entry.key.clone());
            }
        }
        let (ids, next) = crate::tools::pages::slice(ids, skip, limit);
        let people: Vec<serde_json::Value> = ids
            .iter()
            .filter_map(|id| {
                if let Some(entry) = met.iter().find(|e| &e.key == id) {
                    return Some(met_card(entry));
                }
                let p = all.iter().find(|p| &p.id == id)?;
                let mut card = person_json(p, photos.get(&format!("person:{}", p.id)).map(Vec::as_slice).unwrap_or_default());
                if let Some(changed) = now.get(&p.id) {
                    apply_now(&mut card, changed);
                }
                if restricted {
                    hide_contacts(&mut card);
                }
                Some(card)
            })
            .collect();
        let body = json!({ "query": query, "count": people.len(), "people": people, "next_offset": next });
        Ok(CallToolResult::success(vec![Content::text(serde_json::to_string_pretty(&body).unwrap_or_default())]))
    }

    #[tool(
        name = "read_person",
        description = "Everything known about one person in the life of the person you embody: their card, the anecdotes they told about you (each with anecdote_id, when it happened and how it begins) and your recorded conversations with them (experience_id and day). Read an anecdote in full in the people alias with read_whole_record (record_key anecdote:<anecdote_id>); read a conversation in the text alias (record_key experience:<experience_id>). Anecdotes they told you after you were cloned are listed under anecdotes_after_snapshot."
    )]
    async fn read_person(&self, Parameters(args): Parameters<ReadPersonArgs>) -> Result<CallToolResult, ErrorData> {
        if args.person_id.trim().starts_with("person:") {
            let Some(data) = self.service.active_data() else { return fail("No profile is signed in.") };
            let viewer = self.post_viewer(&data);
            let found = match (viewer, data.conn()) {
                (Some(v), Ok(conn)) => crate::post::get(&conn, args.person_id.trim()).ok().flatten().filter(|e| e.visible_to(&v) && e.person_id.is_none()),
                _ => None,
            };
            return match found {
                Some(entry) => Ok(CallToolResult::success(vec![Content::text(serde_json::to_string_pretty(&json!({ "person": met_card(&entry) })).unwrap_or_default())])),
                None => fail("No person has this person_id."),
            };
        }
        let id = args.person_id.trim().to_ascii_lowercase();
        if id.len() != 32 || !id.chars().all(|c| c.is_ascii_hexdigit()) {
            return fail("person_id must be a 32-character id from find_people.");
        }
        let Some(data) = self.service.active_data() else { return fail("No profile is signed in.") };
        let profile = data.profile_id.clone();
        let person_key = format!("person:{id}");
        let loaded = tauri::async_runtime::spawn_blocking(move || -> crate::error::AppResult<Option<serde_json::Value>> {
            let conn = data.conn()?;
            let Some(person) = crate::people::get(&conn, &id)? else { return Ok(None) };
            let photos = people_photos(&conn)?;
            let mut stmt = conn.prepare(
                "SELECT a.id, a.date_spec, a.date_from, a.date_to, COALESCE(a.edited_text, a.raw_text, '') FROM anecdote_tellers t JOIN anecdotes a ON a.id = t.anecdote_id WHERE t.person_id = ?1 ORDER BY a.date_from, a.created_at",
            )?;
            let anecdotes: Vec<serde_json::Value> = stmt
                .query_map(rusqlite::params![id], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, String>(3)?, r.get::<_, String>(4)?)))?
                .collect::<Result<Vec<_>, _>>()?
                .into_iter()
                .map(|(aid, spec, from, to, text)| {
                    let begins: String = text.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(280).collect();
                    json!({ "anecdote_id": aid, "event_date": from, "event_end": to, "event_precision": crate::memory::precision_of(&spec).as_str(), "begins": begins, "photo_ids": photos.get(&format!("anecdote:{aid}")).cloned().unwrap_or_default() })
                })
                .collect();
            let mut stmt = conn.prepare(
                "SELECT DISTINCT e.id, e.occurred_on, e.start_time FROM experience_speakers s JOIN experiences e ON e.id = s.experience_id WHERE s.person_id = ?1 ORDER BY e.occurred_on DESC, e.start_time DESC",
            )?;
            let conversations: Vec<serde_json::Value> = stmt
                .query_map(rusqlite::params![id], |r| Ok(json!({ "experience_id": r.get::<_, String>(0)?, "day": r.get::<_, String>(1)?, "time": r.get::<_, Option<String>>(2)? })))?
                .collect::<Result<Vec<_>, _>>()?;
            let card = person_json(&person, photos.get(&format!("person:{id}")).map(Vec::as_slice).unwrap_or_default());
            Ok(Some(json!({ "person": card, "anecdotes": anecdotes, "conversations": conversations })))
        })
        .await;
        let loaded = match (loaded, self.service.active_data().and_then(|d| self.post_viewer(&d))) {
            (Ok(Ok(Some(mut body))), Some(viewer)) => {
                let held = self.service.active_data();
                if let Some(conn) = held.as_ref().and_then(|d| d.conn().ok()) {
                    let pid = person_key.trim_start_matches("person:");
                    if let Some(changed) = crate::post::overrides(&conn, &viewer).ok().and_then(|mut o| o.remove(pid)) {
                        apply_now(&mut body["person"], &changed);
                    }
                    let told: Vec<serde_json::Value> = crate::post::all(&conn, crate::post::Kind::Anecdote)
                        .unwrap_or_default()
                        .into_iter()
                        .filter(|a| a.teller_person_id.as_deref() == Some(pid) && a.visible_to(&viewer))
                        .map(|a| json!({ "record_key": a.key, "when": a.date_spec, "begins": a.body.chars().take(280).collect::<String>(), "kesit": crate::search::schema::AFTER }))
                        .collect();
                    if !told.is_empty() {
                        body["anecdotes_after_snapshot"] = json!(told);
                    }
                }
                Ok(Ok(Some(body)))
            }
            (other, _) => other,
        };
        let loaded = match (loaded, self.service.restricted()) {
            (Ok(Ok(Some(body))), true) => Ok(Ok(self.restrict_person(&profile, &person_key, body).await)),
            (other, _) => other,
        };
        match loaded {
            Ok(Ok(Some(body))) => Ok(CallToolResult::success(vec![Content::text(serde_json::to_string_pretty(&body).unwrap_or_default())])),
            Ok(Ok(None)) => fail("No person has this person_id."),
            Ok(Err(e)) => fail(e.to_string()),
            Err(e) => fail(e.to_string()),
        }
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

    #[tool(
        name = "see_own_body",
        description = "Shows the whole body of the person you embody in one of the eight photos their body clone was built from, each taken from a different side while standing in an A-pose. Pick the side you need with view (default front) and call again for another side. Use it when someone asks about their build, height, posture or how they look from head to toe; their face up close is in see_own_face, and how they see themselves is in their own words in memory."
    )]
    async fn see_own_body(&self, Parameters(args): Parameters<BodyArgs>) -> Result<CallToolResult, ErrorData> {
        let Some(data) = self.service.active_data() else { return fail("No profile is signed in.") };
        let view = args.view.unwrap_or_default();
        let (meta, path) = match own_body_photo(&data, view) {
            Ok(found) => found,
            Err(e) => return fail(e.to_string()),
        };
        let Some(path) = path else {
            let available = meta["available_views"].as_array().map(|a| a.iter().filter_map(|v| v.as_str()).collect::<Vec<_>>().join(", ")).unwrap_or_default();
            let text = if available.is_empty() {
                "There are no photos of your body yet. Describe your build and appearance from what you have told about yourself.".to_string()
            } else {
                format!("There is no photo of your body from this side. Photos exist for: {available}.")
            };
            return Ok(CallToolResult::success(vec![Content::text(text)]));
        };
        let prepared = tauri::async_runtime::spawn_blocking(move || crate::body::view_jpeg(&path)).await;
        let Ok(Ok(jpeg)) = prepared else { return fail("The photo of your body could not be read.") };
        Ok(CallToolResult::success(vec![
            Content::text(serde_json::to_string(&meta).unwrap_or_default()),
            Content::image(base64::engine::general_purpose::STANDARD.encode(&jpeg), "image/jpeg"),
        ]))
    }
}

pub fn own_body_photo(data: &crate::user_data::UserData, view: BodyView) -> crate::error::AppResult<(serde_json::Value, Option<std::path::PathBuf>)> {
    let photos = crate::body::photos(data);
    let available: Vec<&str> = photos.iter().enumerate().filter(|(_, p)| p.is_some()).map(|(i, _)| crate::body::VIEWS[i]).collect();
    let clone = crate::body::get_clone(&*data.conn()?)?;
    let built = clone.is_some() && data.body_dir.join("model").join("body.glb").is_file();
    let origin = if !built {
        "one of the eight photos for your body clone, which has not been built yet"
    } else if crate::commands::body::view_changed(data, view.slot()) {
        "a newer photo than the one your body clone was built from"
    } else {
        "one of the eight photos your body clone is built from"
    };
    let mut meta = json!({
        "photo": "body",
        "view": crate::body::VIEWS[view.slot()],
        "about": format!("Your whole body photographed {}, standing in an A-pose, {origin}.", view.about()),
        "available_views": available,
    });
    if let Some(row) = clone {
        meta["height_cm"] = json!(row.height_cm);
        if let Some(weight) = row.weight_kg {
            meta["weight_kg"] = json!(weight);
        }
        meta["body_clone_created_on"] = json!(crate::chat::iso_day(row.created_at));
    }
    Ok((meta, photos.into_iter().nth(view.slot()).flatten()))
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

fn foreign_index(name: &str, args: &serde_json::Value, profile: &str, people: bool) -> Option<String> {
    let text = super::schema::text_alias(profile);
    let photo = photos::alias(profile);
    let folk = super::people_index::alias(profile);
    let media = crate::perception::index::alias(crate::perception::store::Scope::Engram, profile);
    index_names(name, args).into_iter().find(|index| !index.starts_with(&text) && !index.starts_with(&photo) && !index.starts_with(&media) && !(people && index.starts_with(&folk)))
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
            let inner = args.get_mut("query_dsl").and_then(|q| q.as_object_mut()).and_then(|q| q.remove("size"));
            if let Some(size) = inner.filter(|_| !args.contains_key("size")) {
                args.insert("size".into(), size);
            }
        }
        "search_photos" | "list_photos" | "find_people" => {
            for key in ["limit", "offset"] {
                if let Some(n) = args.get(key).and_then(as_number) {
                    args.insert(key.into(), n);
                }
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
        let people = self.people_on();
        let index = foreign_index(name, arguments, &data.profile_id, people)?;
        if !people && index.starts_with(&super::people_index::alias(&data.profile_id)) {
            return Some(people_off());
        }
        Some(format!("{index} is not part of this person's memory. Search {} for text records, {} for photos and {} for what their videos and recordings show and sound like.", super::schema::text_alias(&data.profile_id), photos::alias(&data.profile_id), crate::perception::index::alias(crate::perception::store::Scope::Engram, &data.profile_id)))
    }

    fn own_indices(&self, name: &str, arguments: serde_json::Value) -> serde_json::Value {
        let (Some(data), LIST_INDEX) = (self.service.active_data(), name) else { return arguments };
        let mut arguments = match arguments {
            serde_json::Value::Object(map) => map,
            _ => serde_json::Map::new(),
        };
        if arguments.get("index").and_then(serde_json::Value::as_str).is_none_or(|i| i.trim().is_empty()) {
            let people = self.people_on();
            let own: Vec<String> = super::scopes::index_patterns(&data.profile_id).into_iter().filter(|p| people || !p.starts_with("bs-people-")).collect();
            arguments.insert("index".into(), json!(own.join(",")));
        }
        serde_json::Value::Object(arguments)
    }

    pub fn bridged(&self) -> bool {
        self.service.bridge().is_some_and(|b| !b.tools().is_empty())
    }

    fn read_only(tool: Tool) -> Tool {
        if !PHOTO_TOOLS.contains(&tool.name.as_ref()) && !PEOPLE_TOOLS.contains(&tool.name.as_ref()) {
            return tool;
        }
        let mut hints = tool.annotations.clone().unwrap_or_default();
        hints.read_only_hint = Some(true);
        tool.with_annotations(hints)
    }

    pub fn names() -> Vec<String> {
        Self::tool_router().list_all().into_iter().map(|t| t.name.to_string()).collect()
    }

    pub fn definitions() -> Vec<Tool> {
        Self::tool_router().list_all().into_iter().filter(|t| PHOTO_TOOLS.contains(&t.name.as_ref())).map(Self::read_only).collect()
    }

    pub fn people_definitions() -> Vec<Tool> {
        Self::tool_router().list_all().into_iter().filter(|t| PEOPLE_TOOLS.contains(&t.name.as_ref())).map(Self::read_only).collect()
    }

    fn switches(&self) -> Switches {
        let data = self.service.active_data();
        Switches {
            photos: data.as_ref().and_then(|d| crate::tools::registry::photos_entry(d)),
            people: data.as_ref().and_then(|d| crate::tools::registry::people_entry(d)),
        }
    }

    fn on(switches: &Switches, name: &str) -> bool {
        let group = if PHOTO_TOOLS.contains(&name) {
            &switches.photos
        } else if PEOPLE_TOOLS.contains(&name) {
            &switches.people
        } else {
            return true;
        };
        group.as_ref().is_none_or(|entry| entry.enabled && entry.tool_enabled(name))
    }

    fn allowed(&self, name: &str) -> bool {
        Self::on(&self.switches(), name)
    }

    async fn visible_keys(&self, index: &str, field: &str, values: Vec<String>) -> std::collections::HashSet<String> {
        let mut out = std::collections::HashSet::new();
        let Some(client) = self.service.client() else { return out };
        if values.is_empty() {
            return out;
        }
        let query = json!({ "size": values.len(), "_source": [field], "collapse": { "field": field }, "query": { "terms": { field: values } } });
        let Ok(found) = client.search_lenient(index, query).await else { return out };
        for hit in found.pointer("/hits/hits").and_then(serde_json::Value::as_array).into_iter().flatten() {
            if let Some(value) = hit.pointer(&format!("/_source/{field}")).and_then(serde_json::Value::as_str) {
                out.insert(value.to_string());
            }
        }
        out
    }

    async fn visible_photo_ids(&self, profile_id: &str) -> std::collections::HashSet<String> {
        let mut out = std::collections::HashSet::new();
        let Some(client) = self.service.client() else { return out };
        let _ = super::tags::scan(&client, &photos::alias(profile_id), json!({ "match_all": {} }), json!(["photo_id"]), json!([{ "photo_id": "asc" }]), |hit| {
            if let Some(id) = hit.source.get("photo_id").and_then(serde_json::Value::as_str) {
                out.insert(id.to_string());
            }
        })
        .await;
        out
    }

    async fn restrict_person(&self, profile_id: &str, person_key: &str, mut body: serde_json::Value) -> Option<serde_json::Value> {
        let folk = super::people_index::alias(profile_id);
        if !self.visible_keys(&folk, "record_key", vec![person_key.to_string()]).await.contains(person_key) {
            return None;
        }
        let ids = |list: &str, key: &str, kind: &str| -> Vec<String> { body.get(list).and_then(serde_json::Value::as_array).into_iter().flatten().filter_map(|a| a.get(key).and_then(serde_json::Value::as_str)).map(|id| format!("{kind}:{id}")).collect() };
        let told = self.visible_keys(&folk, "record_key", ids("anecdotes", "anecdote_id", "anecdote")).await;
        let talked = self.visible_keys(&super::schema::text_alias(profile_id), "record_key", ids("conversations", "experience_id", "experience")).await;
        for (list, key, kind, seen) in [("anecdotes", "anecdote_id", "anecdote", &told), ("conversations", "experience_id", "experience", &talked)] {
            if let Some(items) = body.get_mut(list).and_then(serde_json::Value::as_array_mut) {
                items.retain(|a| a.get(key).and_then(serde_json::Value::as_str).is_some_and(|id| seen.contains(&format!("{kind}:{id}"))));
            }
        }
        if let Some(card) = body.get_mut("person") {
            hide_contacts(card);
        }
        Some(body)
    }

    async fn visible_photo(&self, profile_id: &str, id: &str) -> bool {
        let Some(client) = self.service.client() else { return false };
        let indices = format!("{},{}", photos::alias(profile_id), super::people_index::alias(profile_id));
        let query = json!({ "size": 0, "track_total_hits": true, "query": { "bool": { "should": [{ "term": { "photo_id": id } }, { "term": { "photo_ids": id } }], "minimum_should_match": 1 } } });
        client.search_lenient(&indices, query).await.ok().and_then(|found| found.pointer("/hits/total/value").and_then(serde_json::Value::as_u64)).unwrap_or(0) > 0
    }

    fn people_on(&self) -> bool {
        self.switches().people.as_ref().is_none_or(|entry| entry.enabled)
    }

    fn instructions(&self) -> String {
        let switches = self.switches();
        let on = |name: &str| Self::on(&switches, name);
        let photos = [("search_photos", "search_photos for finding photos by what they show (English description)"), ("view_photos", "view_photos to actually see them"), ("see_own_face", "see_own_face to see your own face"), ("see_own_body", "see_own_body to see your whole body from one of eight sides")]
            .into_iter()
            .filter(|(name, _)| on(name))
            .map(|(_, text)| text)
            .collect::<Vec<_>>();
        let photos = if photos.is_empty() { String::new() } else { format!(" Use {}.", photos.join(", ")) };
        let people = if switches.people.as_ref().is_none_or(|entry| entry.enabled) {
            let tools = [("find_people", "find_people to look someone up"), ("read_person", "read_person to read everything about them")].into_iter().filter(|(name, _)| on(name)).map(|(_, text)| text).collect::<Vec<_>>();
            let tools = if tools.is_empty() { String::new() } else { format!(" Use {}.", tools.join(" and ")) };
            format!(" The people in your life and the anecdotes they told about you live in the people alias; an anecdote is someone else's memory of you, not your own.{tools}")
        } else {
            String::new()
        };
        format!("{INSTRUCTIONS_HEAD}{photos}{people} {INSTRUCTIONS_TAIL}")
    }

    pub fn outside(&self) -> bool {
        matches!(self.caller, Some(crate::agent::Caller::Api(_) | crate::agent::Caller::Mcp(_)))
    }

    pub fn tool_list(&self) -> Vec<Tool> {
        let switches = self.switches();
        let mut tools: Vec<Tool> = self.router.list_all().into_iter().filter(|t| Self::on(&switches, &t.name)).map(Self::read_only).collect();
        if let Some(bridge) = self.service.bridge() {
            let outside = self.outside();
            tools.extend(bridge.tools().iter().cloned().map(|t| if outside { own_only(t) } else { t }));
        }
        tools
    }

    pub fn outside_list(&self) -> Vec<Tool> {
        self.tool_list().into_iter().map(own_only).collect()
    }

    pub fn pages_dir(&self) -> Option<std::path::PathBuf> {
        self.service.active_data().map(|d| crate::tools::pages::dir(&d))
    }

    pub async fn invoke(&self, name: &str, arguments: serde_json::Value) -> CallToolResult {
        let dir = self.pages_dir();
        if name == crate::tools::pages::RESULT_PAGE {
            return crate::tools::pages::call(&arguments, dir.as_deref());
        }
        let hooked = match (self.service.active_data(), self.caller.as_ref()) {
            (Some(data), Some(caller)) => crate::tools::hook::hub_of(&data.profile_id).map(|hub| (hub, data, caller.clone())),
            _ => None,
        };
        let result = match hooked {
            Some((hub, data, caller)) => {
                let shown = arguments.clone();
                Box::pin(crate::tools::hook::around_any(&hub, &data, &caller, name, &shown, Box::pin(self.invoke_once(name, arguments)))).await
            }
            None => Box::pin(self.invoke_once(name, arguments)).await,
        };
        crate::tools::pages::page(result, dir.as_deref())
    }

    async fn invoke_once(&self, name: &str, arguments: serde_json::Value) -> CallToolResult {
        let unwrap = |r: Result<CallToolResult, ErrorData>| r.unwrap_or_else(|e| CallToolResult::error(vec![Content::text(e.message.to_string())]));
        let arguments = normalize_arguments(name, arguments);
        if !self.allowed(name) {
            return CallToolResult::error(vec![Content::text(turned_off(name))]);
        }
        match name {
            "search_photos" => match serde_json::from_value::<SearchArgs>(arguments) {
                Ok(args) => unwrap(self.search_photos(Parameters(args)).await),
                Err(e) => CallToolResult::error(vec![Content::text(format!("Invalid arguments: {e}"))]),
            },
            "list_photos" => match serde_json::from_value::<ListPhotosArgs>(arguments) {
                Ok(args) => unwrap(self.list_photos(Parameters(args)).await),
                Err(e) => CallToolResult::error(vec![Content::text(format!("Invalid arguments: {e}"))]),
            },
            "view_photos" => match serde_json::from_value::<ViewArgs>(arguments) {
                Ok(args) => unwrap(self.view_photos(Parameters(args)).await),
                Err(e) => CallToolResult::error(vec![Content::text(format!("Invalid arguments: {e}"))]),
            },
            "see_own_face" => unwrap(self.see_own_face().await),
            "find_people" => match serde_json::from_value::<FindPeopleArgs>(arguments) {
                Ok(args) => unwrap(self.find_people(Parameters(args)).await),
                Err(e) => CallToolResult::error(vec![Content::text(format!("Invalid arguments: {e}"))]),
            },
            "read_person" => match serde_json::from_value::<ReadPersonArgs>(arguments) {
                Ok(args) => unwrap(self.read_person(Parameters(args)).await),
                Err(e) => CallToolResult::error(vec![Content::text(format!("Invalid arguments: {e}"))]),
            },
            "see_own_body" => match serde_json::from_value::<BodyArgs>(arguments) {
                Ok(args) => unwrap(self.see_own_body(Parameters(args)).await),
                Err(e) => CallToolResult::error(vec![Content::text(format!("Invalid arguments: {e}"))]),
            },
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
                let arguments = match super::sight::enforce(name, self.own_indices(name, arguments), &self.sight()) {
                    Ok(arguments) => arguments,
                    Err(message) => return CallToolResult::error(vec![Content::text(message)]),
                };
                let params: CallToolRequestParams = match serde_json::from_value(json!({ "name": name, "arguments": arguments })) {
                    Ok(p) => p,
                    Err(e) => return CallToolResult::error(vec![Content::text(format!("Invalid arguments: {e}"))]),
                };
                let mut result = bridge.call(params).await.unwrap_or_else(|e| CallToolResult::error(vec![Content::text(e)]));
                let timeout = crate::t!("core.search.bridge_call_timeout");
                if result.is_error == Some(true) && result.content.iter().any(|c| c.as_text().is_some_and(|t| t.text.contains("Response size exceeded") || t.text == timeout)) {
                    result.content.push(Content::text("The answer was larger than one search may return (64 MB). Ask for fewer hits with size and read on with from (for example size 200, then from 200, from 400 and so on), or leave out fields you don't need with _source."));
                }
                result
            }
        }
    }
}

const INSTRUCTIONS_HEAD: &str = "Memory of the person you embody. Text records (interview answers, memories, writings, experiences) live in the OpenSearch index named by the text alias; photos live in the photo alias; English descriptions of what the person's own videos and recordings show and sound like live in the media alias (bs-media-<profile>) once video and sound perception is installed. \
Use IndexMappingTool on an alias first: its _meta.guide explains every field and gives ready query recipes. Use SearchIndexTool or MsearchTool for keyword search in the person's own language.";
const INSTRUCTIONS_TAIL: &str = "Searching takes two steps: the recipes.search pattern returns short matching passages and record keys instead of full text, then read_whole_record reads the records you need in full, 20 chunks at a time up to chunk_count.";

impl ServerHandler for PhotoTools {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(ServerCapabilities::builder().enable_tools().build())
            .with_server_info(Implementation::new("blackshard-memory", crate::VERSION))
            .with_instructions(self.instructions())
    }

    async fn list_tools(&self, _request: Option<PaginatedRequestParams>, _context: RequestContext<RoleServer>) -> Result<ListToolsResult, ErrorData> {
        let mut tools = self.tool_list();
        tools.push(crate::tools::pages::tool());
        Ok(ListToolsResult::with_all_items(tools))
    }

    async fn call_tool(&self, request: CallToolRequestParams, context: RequestContext<RoleServer>) -> Result<CallToolResponse, ErrorData> {
        let tools = match crate::tools::server::caller_of(&context) {
            Some(caller) => self.clone().with_caller(caller),
            None => self.clone(),
        };
        tools.call_once(request).await
    }

    fn get_tool(&self, name: &str) -> Option<Tool> {
        self.router.get(name).cloned().or_else(|| self.service.bridge().and_then(|b| b.tools().iter().find(|t| t.name == name).cloned()))
    }
}

impl PhotoTools {
    async fn call_once(&self, request: CallToolRequestParams) -> Result<CallToolResponse, ErrorData> {
        let name = request.name.to_string();
        if name != crate::tools::pages::RESULT_PAGE && !self.router.has_route(&name) && !self.service.bridge().is_some_and(|b| b.has(&name)) {
            if self.service.bridge().is_none() {
                return Ok(CallToolResult::error(vec![Content::text("Memory search is starting; try again in a few seconds.")]).into());
            }
            return Err(ErrorData::invalid_params(format!("Unknown tool: {name}"), None));
        }
        Ok(self.invoke(&name, serde_json::Value::Object(request.arguments.unwrap_or_default())).await.into())
    }
}

pub struct Running {
    pub port: u16,
    secret: String,
    master: Arc<[u8; 32]>,
    cancel: CancellationToken,
}

impl Running {
    pub fn url(&self) -> String {
        format!("http://127.0.0.1:{}/{}/mcp", self.port, self.secret)
    }

    pub fn url_for(&self, caller: &crate::agent::Caller) -> String {
        let Some(session) = caller.address() else { return self.url() };
        let base = format!("http://127.0.0.1:{}/{}/s/{session}", self.port, crate::tools::server::token(&self.master, &session));
        match caller.lane() {
            Some(lane) => format!("{base}/a/{lane}/mcp"),
            None => format!("{base}/mcp"),
        }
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
    let (secret, master) = {
        use chacha20poly1305::aead::{rand_core::RngCore, OsRng};
        let mut bytes = [0u8; 24];
        OsRng.fill_bytes(&mut bytes);
        let mut master = [0u8; 32];
        OsRng.fill_bytes(&mut master);
        (hex::encode(bytes), Arc::new(master))
    };
    let gate = Arc::clone(&master);
    let open = format!("/{secret}/mcp");
    let router = axum::Router::new()
        .nest_service(&open, http.clone())
        .route_service("/{token}/s/{session}/mcp", http.clone())
        .route_service("/{token}/s/{session}/a/{lane}/mcp", http)
        .layer(axum::middleware::from_fn(move |request: axum::extract::Request, next: axum::middleware::Next| {
            let path = request.uri().path();
            let allowed = path == open || path.starts_with(&format!("{open}/")) || crate::tools::server::admitted(&gate, path);
            async move {
                if allowed {
                    next.run(request).await
                } else {
                    axum::http::StatusCode::NOT_FOUND.into_response()
                }
            }
        }));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
    let port = listener.local_addr()?.port();
    let token = cancel.clone();
    tauri::async_runtime::spawn(async move {
        let _ = axum::serve(listener, router).with_graceful_shutdown(async move { token.cancelled().await }).await;
    });
    Ok(Running { port, secret, master, cancel })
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
        let sized = normalize_arguments("SearchIndexTool", json!({ "index": "a", "query_dsl": { "query": { "match_all": {} }, "size": 500, "from": 100 } }));
        assert_eq!((sized["size"].clone(), sized["query_dsl"].get("size").cloned(), sized["query_dsl"]["from"].clone()), (json!(500), None, json!(100)), "size goes where the search tool reads it; from stays in the query");
        assert_eq!(normalize_arguments("view_photos", json!({ "photo_ids": "a, b" }))["photo_ids"], json!(["a", "b"]));
        assert_eq!(normalize_arguments("view_photos", json!({ "photo_id": "a" }))["photo_ids"], json!(["a"]));
    }

    #[test]
    fn memory_tools_stay_inside_the_active_profile() {
        let me = "0123456789abcdef0123456789abcdef";
        let other = "fedcba9876543210fedcba9876543210";
        let own = json!({ "index": format!("bs-text-{me}"), "query_dsl": {} });
        assert_eq!(super::foreign_index("SearchIndexTool", &own, me, true), None);
        assert_eq!(super::foreign_index("SearchIndexTool", &json!({ "index": format!("bs-media-{me}") }), me, true), None, "the person's own videos are part of their memory");
        assert!(super::foreign_index("SearchIndexTool", &json!({ "index": format!("bs-agentmedia-{me}") }), me, true).is_some(), "what people sent the clone later is not the engram");
        assert!(super::foreign_index("SearchIndexTool", &json!({ "index": format!("bs-media-{other}") }), me, true).is_some());
        let mixed = json!({ "index": format!("bs-photos-{me},bs-text-{other}") });
        assert_eq!(super::foreign_index("SearchIndexTool", &mixed, me, true), Some(format!("bs-text-{other}")));
        assert!(super::foreign_index("SearchIndexTool", &json!({ "index": "bs-*" }), me, true).is_some());
        let msearch = normalize_arguments("MsearchTool", json!({ "body": [{ "index": format!("bs-text-{other}") }, { "query": {} }] }));
        assert!(super::foreign_index("MsearchTool", &msearch, me, true).is_some());
        let folk = json!({ "index": format!("bs-people-{me}") });
        assert_eq!(super::foreign_index("SearchIndexTool", &folk, me, true), None);
        assert!(super::foreign_index("SearchIndexTool", &folk, me, false).is_some(), "Kişiler kapalıyken kişiler dizinine erişilmemeli");
        let hidden = normalize_arguments("MsearchTool", json!({ "body": [{ "index": format!("bs-text-{me}") }, { "query": {} }, { "index": format!("bs-people-{me}") }, { "query": {} }] }));
        assert!(super::foreign_index("MsearchTool", &hidden, me, false).is_some());
        assert!(super::foreign_index("SearchIndexTool", &json!({ "index": format!("bs-people-{other}") }), me, true).is_some());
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

    struct Spectral(Arc<UserData>, Option<crate::search::indexer::Client>);

    impl PhotoBackend for Spectral {
        fn active_data(&self) -> Option<Arc<UserData>> {
            Some(Arc::clone(&self.0))
        }
        fn client(&self) -> Option<crate::search::indexer::Client> {
            self.1.clone()
        }
        fn ready_embedder(&self) -> std::pin::Pin<Box<dyn std::future::Future<Output = Result<Arc<crate::vision::Embedder>, String>> + Send + '_>> {
            Box::pin(async { Err("no image model in tests".to_string()) })
        }
        fn bridge(&self) -> Option<Arc<crate::search::bridge::Bridge>> {
            None
        }
        fn restricted(&self) -> bool {
            true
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

    fn meta(result: &rmcp::model::CallToolResult) -> serde_json::Value {
        let value = serde_json::to_value(result).unwrap();
        value["content"].as_array().into_iter().flatten().filter_map(|c| c["text"].as_str()).find_map(|t| serde_json::from_str::<serde_json::Value>(t).ok()).unwrap_or_default()
    }

    fn text(result: &rmcp::model::CallToolResult) -> String {
        serde_json::to_value(result).unwrap()["content"].as_array().into_iter().flatten().filter_map(|c| c["text"].as_str()).collect::<Vec<_>>().join("\n")
    }

    mod integration {
        use super::*;

        #[tokio::test(flavor = "multi_thread")]
        async fn the_clone_sees_the_real_photos_of_its_face_and_never_the_same_one_twice() {
            let root = crate::testing::TempDir::new("own-face");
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
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn the_clone_sees_its_body_from_the_side_it_asks_for() {
            let root = crate::testing::TempDir::new("own-body");
            let profile = "0123456789abcdef0123456789abcdef";
            let data = Arc::new(UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap());
            let tools = PhotoTools::new(Arc::new(Signed(Arc::clone(&data))));
            assert!(tools.router.has_route("see_own_body"), "reachable over MCP too");
            let listed = tools.tool_list().into_iter().find(|t| t.name == "see_own_body").expect("offered next to the photo tools");
            let schema = serde_json::to_value(&listed.input_schema).unwrap().to_string();
            for view in crate::body::VIEWS {
                assert!(schema.contains(&format!("\"{view}\"")), "{view} is offered in the schema");
            }

            let none = tools.invoke("see_own_body", serde_json::json!({})).await;
            assert_ne!(none.is_error, Some(true));
            assert_eq!(shown(&none).1, 0, "nothing to show yet");

            let photos = crate::body::photos_dir(&data);
            std::fs::create_dir_all(&photos).unwrap();
            std::fs::write(photos.join("0.png"), png(40)).unwrap();
            std::fs::write(photos.join("2.png"), png(90)).unwrap();

            let front = tools.invoke("see_own_body", serde_json::json!({})).await;
            assert_eq!(shown(&front).1, 1, "the front by default");
            assert_eq!(meta(&front)["view"], "front");
            assert_eq!(meta(&front)["available_views"], serde_json::json!(["front", "right"]));
            assert!(meta(&front).get("height_cm").is_none(), "no measurements before a clone exists");

            let right = tools.invoke("see_own_body", serde_json::json!({ "view": "right" })).await;
            assert_eq!((meta(&right)["view"].clone(), shown(&right).1), (serde_json::json!("right"), 1));

            let back = tools.invoke("see_own_body", serde_json::json!({ "view": "back" })).await;
            assert_eq!(shown(&back).1, 0);
            assert!(text(&back).contains("front, right"), "points to the sides that exist: {}", text(&back));

            let wrong = tools.invoke("see_own_body", serde_json::json!({ "view": "top" })).await;
            assert_eq!(wrong.is_error, Some(true));

            crate::body::set_clone(&data.conn().unwrap(), &crate::body::CloneRow { height_cm: 178.0, weight_kg: Some(74.5), coverage: 0.9, generation_ms: 40_000, created_at: 1_700_000_000_000 }).unwrap();
            let measured = meta(&tools.invoke("see_own_body", serde_json::json!({ "view": "front" })).await);
            assert_eq!((measured["height_cm"].as_f64(), measured["weight_kg"].as_f64()), (Some(178.0), Some(74.5)));
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn a_photo_tool_turned_off_in_the_settings_is_neither_offered_nor_run() {
            use crate::tools::registry::{set_enabled, set_tool, PHOTOS};
            let root = crate::testing::TempDir::new("photo-gate");
            let profile = "0123456789abcdef0123456789abcdef";
            let data = Arc::new(UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap());
            let tools = PhotoTools::new(Arc::new(Signed(Arc::clone(&data))));
            let names = || tools.tool_list().into_iter().map(|t| t.name.to_string()).collect::<Vec<_>>();
            for name in super::super::PHOTO_TOOLS {
                assert!(names().contains(&name.to_string()), "{name} is on by default");
            }
            assert_eq!(super::super::PhotoTools::definitions().len(), super::super::PHOTO_TOOLS.len(), "the settings list every photo tool");
            for tool in tools.tool_list().into_iter().filter(|t| super::super::PHOTO_TOOLS.contains(&t.name.as_ref())) {
                assert_eq!(tool.annotations.and_then(|a| a.read_only_hint), Some(true), "{} only reads, so MCP clients need not ask before each call", tool.name);
            }

            set_tool(&data, PHOTOS, "see_own_body", false).unwrap();
            assert!(!names().contains(&"see_own_body".to_string()));
            assert!(names().contains(&"see_own_face".to_string()), "only that tool is gone");
            let refused = tools.invoke("see_own_body", serde_json::json!({})).await;
            assert_eq!(refused.is_error, Some(true), "a hidden tool cannot be called by name either");
            assert!(text(&refused).contains("user_caption"), "the refusal points to what still works: {}", text(&refused));
            assert!(!tools.instructions().contains("see_own_body") && tools.instructions().contains("see_own_face"));

            set_enabled(&data, PHOTOS, false).unwrap();
            for name in super::super::PHOTO_TOOLS {
                assert!(!names().contains(&name.to_string()), "{name} is off with its group");
            }
            assert_eq!(tools.invoke("search_photos", serde_json::json!({ "query": "a beach" })).await.is_error, Some(true));
            assert!(!tools.instructions().contains("photos by what they show"));
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn photos_are_listed_newest_first_filtered_paged_and_shown_only_when_they_exist() {
            let root = crate::testdir::TempDir::new("photo-list");
            let profile = "0123456789abcdef0123456789abcdef";
            let data = Arc::new(UserData::open(root.path(), profile, crate::vault::Vault::for_tests(profile)).unwrap());
            let ids: Vec<String> = (1..=4).map(|i| format!("{i:032x}")).collect();
            {
                let conn = data.conn().unwrap();
                for (i, (day, caption)) in [(Some("2019-08-14"), "Bodrum"), (Some("2021-01-02"), "Kar"), (None, "Tarihsiz"), (Some("2019-12-31"), "Yılbaşı")].into_iter().enumerate() {
                    let name = format!("{}.jpg", ids[i]);
                    std::fs::write(data.photos_dir.join(&name), png(30 + i as u8 * 40)).unwrap();
                    crate::db::insert_standalone_photo(&conn, &crate::db::PhotoFile { id: &ids[i], file_name: &name, mime: "image/jpeg", byte_size: 1 }, Some(caption), day, i as i64).unwrap();
                }
            }
            let tools = PhotoTools::new(Arc::new(Signed(Arc::clone(&data))));
            let order = |args: serde_json::Value| {
                let tools = tools.clone();
                async move {
                    let body = meta(&tools.invoke("list_photos", args).await);
                    (body["photos"].as_array().unwrap().iter().map(|p| p["user_caption"].as_str().unwrap().to_string()).collect::<Vec<_>>(), body["total"].as_u64(), body["next_offset"].clone())
                }
            };
            assert_eq!(order(serde_json::json!({})).await.0, ["Kar", "Yılbaşı", "Bodrum", "Tarihsiz"], "newest first, undated last");
            assert_eq!(order(serde_json::json!({ "taken_from": "2019-01-01", "taken_to": "2019-12-31" })).await.0, ["Yılbaşı", "Bodrum"]);
            let (first, total, next) = order(serde_json::json!({ "limit": 2 })).await;
            assert_eq!((first.len(), total), (2, Some(4)));
            let (second, _, last) = order(serde_json::json!({ "limit": 2, "offset": next })).await;
            assert_eq!(second, ["Bodrum", "Tarihsiz"]);
            assert!(last.is_null(), "the last page says there is nothing more");
            assert_eq!(order(serde_json::json!({ "owner_kinds": ["memory"] })).await.0.len(), 0);
            assert_eq!(tools.invoke("list_photos", serde_json::json!({ "taken_from": "2019" })).await.is_error, Some(true));
            let shown_now = tools.invoke("view_photos", serde_json::json!({ "photo_ids": [ids[0].to_uppercase(), ids[0], "f".repeat(32), "bad"] })).await;
            assert_eq!(shown(&shown_now), (vec![], 1), "a photo asked twice is shown once");
            assert!(text(&shown_now).contains(&format!("Not found: {}", "f".repeat(32))));
            assert_eq!(tools.invoke("view_photos", serde_json::json!({ "photo_ids": ["nope"] })).await.is_error, Some(true));
            std::fs::remove_file(data.photos_dir.join(format!("{}.jpg", ids[1]))).unwrap();
            assert_eq!(tools.invoke("view_photos", serde_json::json!({ "photo_ids": [ids[1]] })).await.is_error, Some(true), "a photo whose file is gone cannot be shown");
            assert_eq!(tools.invoke("search_photos", serde_json::json!({ "query": "  " })).await.is_error, Some(true));
            assert_eq!(tools.invoke("search_photos", serde_json::json!({ "query": "deniz", "taken_to": "2019-13" })).await.is_error, Some(true));
            assert_eq!(tools.invoke("search_photos", serde_json::json!({ "query": "deniz" })).await.is_error, Some(true), "no index in this test");
            assert_eq!(tools.invoke("read_person", serde_json::json!({ "person_id": "x" })).await.is_error, Some(true));
            assert_eq!(tools.invoke("read_person", serde_json::json!({ "person_id": "f".repeat(32) })).await.is_error, Some(true));
            assert_eq!(tools.invoke("find_people", serde_json::json!({ "query": " " })).await.is_error, Some(true));
        }

        #[test]
        fn the_memory_tools_filter_by_who_is_asking_and_fall_back_to_the_engram_alone() {
            let data = crate::testing::TempData::unique("sight");
            let session = crate::chat::store::create_session(&data.conn().unwrap(), "Ayşe", 1).unwrap().id;
            crate::agent::set_session_speaker(&data.conn().unwrap(), &session, Some("Ayşe"), true, 2).unwrap();
            let tools = PhotoTools::new(Arc::new(Signed(data.arc())));
            assert_eq!(tools.sight(), crate::search::sight::engram(), "a caller nobody named (Engrave, a helper) reads only the engram");
            let hers = tools.clone().with_caller(crate::agent::Caller::Chat(session.clone()));
            assert_ne!(hers.sight(), crate::search::sight::engram(), "a chat in the app reads the clone's life after the snapshot too: {}", hers.sight());
            crate::tools::registry::set_enabled(&data, crate::tools::registry::MEMORY, false).unwrap();
            assert_eq!(hers.sight(), crate::search::sight::engram(), "with memory turned off only the engram is read");
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn a_specter_caller_finds_people_only_through_its_role_and_never_their_contact_details() {
            use crate::commands::people::{import_cards, Pick};
            let data = crate::testing::TempData::unique("people-specter");
            let _indices = crate::testing::Indices::of_profile(&data.profile_id);
            let card = |name: &str| format!("BEGIN:VCARD\r\nVERSION:3.0\r\nFN:{name}\r\nTEL:0555 111 22 33\r\nEMAIL:{}@example.com\r\nADR:;;Moda Cd.;İstanbul;;;\r\nEND:VCARD\r\n", name.to_lowercase());
            let cards = crate::vcard::parse(format!("{}{}", card("Selin"), card("Tarık")).as_bytes());
            import_cards(&data, &cards, &[Pick { index: 0, merge_into: None }, Pick { index: 1, merge_into: None }]).unwrap();
            let people = crate::people::list(&data.conn().unwrap()).unwrap();
            let selin = people.iter().find(|p| p.name == "Selin").unwrap().id.clone();
            let tarik = people.iter().find(|p| p.name == "Tarık").unwrap().id.clone();

            let offline = PhotoTools::new(Arc::new(Spectral(data.arc(), None)));
            let found: serde_json::Value = serde_json::from_str(&text(&offline.invoke("find_people", serde_json::json!({ "query": "Selin" })).await)).unwrap();
            assert_eq!(found["count"], 0, "without its role a Specter finds no one, not even from the contact list: {found}");
            assert_eq!(offline.invoke("read_person", serde_json::json!({ "person_id": selin })).await.is_error, Some(true));

            let Some(client) = crate::testing::search_client() else { return };
            crate::search::people_index::sync(&client, &data, None).await.unwrap();
            let index = crate::search::people_index::index(&data.profile_id, crate::i18n::current());
            client.bulk_checked(&format!("{}\n", serde_json::json!({ "delete": { "_index": index, "_id": format!("person:{tarik}#0") } }))).await.unwrap();
            client.refresh(&index).await.unwrap();
            let tools = PhotoTools::new(Arc::new(Spectral(data.arc(), Some(client.clone()))));
            let found: serde_json::Value = serde_json::from_str(&text(&tools.invoke("find_people", serde_json::json!({ "query": "Selin" })).await)).unwrap();
            assert_eq!(found["count"], 1, "{found}");
            let person = &found["people"][0];
            assert!(person.get("phones").is_none() && person.get("emails").is_none() && person.get("addresses").is_none(), "contact details never reach a Specter: {person}");
            let read: serde_json::Value = serde_json::from_str(&text(&tools.invoke("read_person", serde_json::json!({ "person_id": selin })).await)).unwrap();
            assert_eq!(read["person"]["name"], "Selin");
            assert!(read["person"].get("phones").is_none() && read["person"].get("emails").is_none() && read["person"].get("addresses").is_none(), "{read}");
            assert_eq!(tools.invoke("read_person", serde_json::json!({ "person_id": tarik })).await.is_error, Some(true), "someone the role doesn't show stays unknown even by id");
            let open = PhotoTools::new(Arc::new(Signed(data.arc())));
            let mine: serde_json::Value = serde_json::from_str(&text(&open.invoke("read_person", serde_json::json!({ "person_id": selin })).await)).unwrap();
            assert!(mine["person"]["phones"].as_array().is_some_and(|p| !p.is_empty()), "the person's own clone still knows how to reach them: {mine}");
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn people_tools_answer_on_every_route_and_go_silent_with_their_group() {
            use crate::commands::people::{import_cards, Pick};
            use crate::tools::registry::{set_enabled, set_tool, PEOPLE};
            let root = crate::testing::TempDir::new("people-gate");
            let profile = "0123456789abcdef0123456789abcdef";
            let data = Arc::new(UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap());
            let card = |name: &str, org: &str| format!("BEGIN:VCARD\r\nVERSION:3.0\r\nFN:{name}\r\nORG:{org}\r\nPHOTO;ENCODING=b;TYPE=PNG:iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==\r\nEND:VCARD\r\n");
            let cards = crate::vcard::parse(format!("{}{}", card("Ahmet Kaya", "Kadıköy Lisesi"), card("Ahmet Yılmaz", "Acme")).as_bytes());
            import_cards(&data, &cards, &[Pick { index: 0, merge_into: None }, Pick { index: 1, merge_into: None }]).unwrap();
            let photo_id = crate::db::list_photos(&data.conn().unwrap()).unwrap().into_iter().find(|p| p.owner_kind == "person").unwrap().id;

            let tools = PhotoTools::new(Arc::new(Signed(Arc::clone(&data))));
            let toolbox = crate::tools::Toolbox::memory_only(tools.clone());
            let names = |list: Vec<rmcp::model::Tool>| list.into_iter().map(|t| t.name.to_string()).collect::<Vec<_>>();
            for name in super::super::PEOPLE_TOOLS {
                assert!(names(tools.tool_list()).contains(&name.to_string()), "{name} is on by default");
                assert!(names(toolbox.tool_list()).contains(&name.to_string()), "{name} reaches the chat and the OpenAI-compatible API");
            }
            assert_eq!(super::super::PhotoTools::people_definitions().len(), super::super::PEOPLE_TOOLS.len(), "the settings list every people tool");
            for tool in tools.tool_list().into_iter().filter(|t| super::super::PEOPLE_TOOLS.contains(&t.name.as_ref())) {
                assert_eq!(tool.annotations.and_then(|a| a.read_only_hint), Some(true), "{} only reads", tool.name);
            }
            assert!(tools.instructions().contains("find_people") && tools.instructions().contains("people alias"));

            let found: serde_json::Value = serde_json::from_str(&text(&toolbox.invoke("find_people", serde_json::json!({ "query": "Ahmet" })).await)).unwrap();
            assert_eq!(found["count"], 2, "both people named Ahmet come back, so the clone has to tell them apart: {found}");
            let orgs: Vec<_> = found["people"].as_array().unwrap().iter().map(|p| p["workplace"].as_str().unwrap_or_default().to_string()).collect();
            assert!(orgs.contains(&"Kadıköy Lisesi".to_string()) && orgs.contains(&"Acme".to_string()), "what tells them apart is in the result: {found}");
            let id = found["people"][0]["person_id"].as_str().unwrap().to_string();
            let read: serde_json::Value = serde_json::from_str(&text(&toolbox.invoke("read_person", serde_json::json!({ "person_id": id })).await)).unwrap();
            assert!(read["person"]["name"].as_str().unwrap().starts_with("Ahmet"), "{read}");
            assert_ne!(tools.invoke("view_photos", serde_json::json!({ "photo_ids": [photo_id] })).await.is_error, Some(true), "a person's photo can be looked at while People is on");
            let folk = crate::search::people_index::alias(profile);
            assert_eq!(super::super::foreign_index("SearchIndexTool", &serde_json::json!({ "index": folk }), profile, true), None);

            set_tool(&data, PEOPLE, "read_person", false).unwrap();
            assert!(!names(toolbox.tool_list()).contains(&"read_person".to_string()) && names(toolbox.tool_list()).contains(&"find_people".to_string()));
            assert_eq!(toolbox.invoke("read_person", serde_json::json!({ "person_id": id })).await.is_error, Some(true), "a hidden tool cannot be called by name");
            set_tool(&data, PEOPLE, "read_person", true).unwrap();

            set_enabled(&data, PEOPLE, false).unwrap();
            for name in super::super::PEOPLE_TOOLS {
                assert!(!names(tools.tool_list()).contains(&name.to_string()) && !names(toolbox.tool_list()).contains(&name.to_string()), "{name} is off with its group");
                assert_eq!(toolbox.invoke(name, serde_json::json!({ "query": "Ahmet", "person_id": id })).await.is_error, Some(true));
            }
            assert!(!tools.instructions().contains("people alias"));
            assert_eq!(tools.invoke("view_photos", serde_json::json!({ "photo_ids": [photo_id] })).await.is_error, Some(true), "a person's photo stays out of reach");
            assert!(super::super::foreign_index("SearchIndexTool", &serde_json::json!({ "index": folk }), profile, false).is_some(), "the people alias is closed to the search tools");
            assert!(super::super::foreign_index("MsearchTool", &serde_json::json!({ "body": [{ "index": folk }, { "query": { "match_all": {} } }] }), profile, false).is_some());
            drop(tools);
            drop(toolbox);
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn an_outside_caller_lists_only_its_own_indices_whether_it_names_one_or_not() {
            let root = crate::testing::TempDir::new("own-indices");
            let profile = "0123456789abcdef0123456789abcdef";
            let other = "fedcba9876543210fedcba9876543210";
            let data = Arc::new(UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap());
            for caller in [crate::agent::Caller::Api(crate::agent::SpeakerCell::new(None, false)), crate::agent::Caller::Mcp(crate::agent::SpeakerCell::new(None, false))] {
                let tools = PhotoTools::new(Arc::new(Signed(Arc::clone(&data)))).with_caller(caller);
                assert!(tools.outside());
                for asked in [serde_json::json!({}), serde_json::json!({ "index": "" }), serde_json::json!({ "index": [] })] {
                    let filled = tools.own_indices(super::super::LIST_INDEX, asked.clone());
                    let index = filled["index"].as_str().unwrap().to_string();
                    assert!(!index.is_empty() && index.split(',').all(|p| p.contains(profile)) && !index.contains(other) && !index.contains("bs-*"), "with no index named the list is the profile's own patterns: {asked} -> {index}");
                    assert_eq!(tools.out_of_scope(super::super::LIST_INDEX, &filled), None);
                }
                for foreign in [format!("bs-text-{other}"), format!("bs-text-{other}*"), "*".to_string(), "bs-*".to_string(), "_all".to_string(), format!("bs-text-{profile}*,bs-photos-{other}*"), format!("bs-agentmem-{profile}")] {
                    let asked = serde_json::json!({ "index": foreign });
                    let refused = tools.out_of_scope(super::super::LIST_INDEX, &asked);
                    assert!(refused.as_deref().is_some_and(|m| m.contains("not part of this person's memory")), "{foreign} is refused: {refused:?}");
                    assert_eq!(tools.own_indices(super::super::LIST_INDEX, asked.clone()), asked, "an index the caller named is kept, so the refusal is what it gets");
                }
                for own in [format!("bs-text-{profile}"), format!("bs-photos-{profile}*"), format!("bs-media-{profile}*,bs-text-{profile}*")] {
                    assert_eq!(tools.out_of_scope(super::super::LIST_INDEX, &serde_json::json!({ "index": own })), None, "{own} is the profile's own");
                }
                let described = super::super::own_only(rmcp::model::Tool::new(super::super::LIST_INDEX, "Lists indices.", Arc::new(serde_json::Map::new())));
                assert!(described.description.as_deref().is_some_and(|d| d.starts_with("Lists indices.") && d.contains("own memory")), "outside callers are told the list is their own: {described:?}");
                let untouched = super::super::own_only(rmcp::model::Tool::new("SearchIndexTool", "Searches.", Arc::new(serde_json::Map::new())));
                assert_eq!(untouched.description.as_deref(), Some("Searches."));
            }
        }
    }
}
