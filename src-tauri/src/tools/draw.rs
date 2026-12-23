use std::sync::Arc;

use base64::Engine as _;
use rmcp::model::{CallToolResult, ContentBlock as Content, JsonObject, Tool, ToolAnnotations};
use serde_json::{json, Value};
use tauri::Manager;

use crate::agent::drawings::{self, DrawingQuery};
use crate::agent::tools::Ctx;
use crate::agent::Caller;
use crate::state::AppState;

pub const DRAW: &str = "draw";
pub const SEARCH: &str = "drawing_search";
pub const VIEW: &str = "drawing_view";
pub const LIST: &str = "drawing_list";
const NOTICE: &str = "A drawing you made by hand after you were cloned. It shows how you saw something, never a record that it happened.";

fn schema(value: Value) -> Arc<JsonObject> {
    Arc::new(value.as_object().cloned().unwrap_or_default())
}

fn annotations(read_only: bool) -> ToolAnnotations {
    let mut a = ToolAnnotations::new();
    a.read_only_hint = Some(read_only);
    a.destructive_hint = Some(false);
    a.open_world_hint = Some(false);
    a
}

pub fn draw_tool() -> Tool {
    Tool::new(
        DRAW,
        "Draws a picture by hand: a drawing or painting you make, never a photograph. Use it when someone asks you for a picture, or when a drawing says something better than words. Write the prompt in English as a description of a hand-made artwork: name the medium and the surface (for example charcoal on textured paper, graphite pencil, pen and ink with hatching, watercolor on cold-press paper, soft pastel on toned paper, oil on canvas, a realistic oil painting, realistic colored pencil, a hand-drafted technical perspective drawing; these are examples, choose any hand medium that suits the subject and the mood, or the one the person asks for), describe the visible marks of the hand and the texture of the paper or canvas, and let the artwork fill the whole frame. If someone asks for a photo, draw it in a realistic medium instead. Describe every person's age, skin tone, hair, clothing and setting explicitly, and name culture-specific objects precisely (for example small tulip-shaped Turkish tea glasses), because the drawing model knows nothing about the people in your life. The drawing model reads at most about 400 English words. Takes about half a minute to a few minutes.",
        schema(json!({ "type": "object", "properties": {
            "prompt": { "type": "string", "description": "The artwork described in English, as above." },
            "title": { "type": "string", "description": "A short title for the drawing in the language you are speaking, such as you would write under it." },
            "orientation": { "type": "string", "enum": ["landscape", "portrait", "square"], "description": "landscape (1280×720), portrait (720×1280) or square (1024×1024). Default landscape." },
            "depicts": { "type": "string", "description": "Who or what from your life the drawing shows, in your own words: people's names, a memory, a place. Optional." }
        }, "required": ["prompt", "title"] })),
    )
    .with_title(crate::t!("core.drawings.draw_title"))
    .with_annotations({
        let mut a = annotations(false);
        a.idempotent_hint = Some(false);
        a
    })
}

pub fn tools() -> Vec<Tool> {
    vec![
        Tool::new(
            SEARCH,
            "Finds drawings you made earlier, in any conversation, by what they show: give a short description, ideally in English. Returns their ids, titles, what they depict and when you drew them. These are your own drawings, never photographs of what happened.",
            schema(json!({ "type": "object", "properties": {
                "query": { "type": "string", "description": "What the drawing shows." },
                "limit": { "type": "integer", "description": "How many, 1 to 24. Default 8." },
                "offset": { "type": "integer", "description": crate::tools::pages::OFFSET }
            }, "required": ["query"] })),
        )
        .with_title(crate::t!("core.drawings.search_title"))
        .with_annotations(annotations(true)),
        Tool::new(
            LIST,
            "Lists the drawings you made, in any conversation, newest first, page by page: their ids, titles, what they depict, who you drew them for and when. Use it to see what you have drawn; use drawing_search to find one by what it shows. These are your own drawings, never photographs of what happened.",
            schema(json!({ "type": "object", "properties": {
                "limit": { "type": "integer", "description": "How many, 1 to 50. Default 24." },
                "offset": { "type": "integer", "description": crate::tools::pages::OFFSET }
            } })),
        )
        .with_title(crate::t!("core.drawings.list_title"))
        .with_annotations(annotations(true)),
        Tool::new(
            VIEW,
            "Shows you your own earlier drawings by drawing_id, with the prompt you drew them from, so you can look at them again or draw a variation.",
            schema(json!({ "type": "object", "properties": { "drawing_ids": { "type": "array", "items": { "type": "string" }, "description": "drawing_id values." } }, "required": ["drawing_ids"] })),
        )
        .with_title(crate::t!("core.drawings.view_title"))
        .with_annotations(annotations(true)),
    ]
}

fn fail(message: impl Into<String>) -> CallToolResult {
    CallToolResult::error(vec![Content::text(message.into())])
}

fn text<'a>(args: &'a Value, key: &str) -> Option<&'a str> {
    args.get(key).and_then(Value::as_str).map(str::trim).filter(|v| !v.is_empty())
}

fn size(orientation: &str) -> (u32, u32) {
    match orientation {
        "portrait" => (720, 1280),
        "square" => (1024, 1024),
        _ => (1280, 720),
    }
}

fn seed() -> u64 {
    let bytes = *uuid::Uuid::new_v4().as_bytes();
    u64::from(u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]))
}

fn shown(path: &std::path::Path) -> Option<Content> {
    let bytes = std::fs::read(path).ok()?;
    let jpeg = crate::vision::prepare_jpeg(&bytes).ok()?;
    Some(Content::image(base64::engine::general_purpose::STANDARD.encode(&jpeg), "image/jpeg"))
}

pub async fn call<R: tauri::Runtime>(ctx: &Ctx<'_, R>, name: &str, args: &Value) -> CallToolResult {
    match name {
        DRAW => draw(ctx, args).await,
        SEARCH => search(ctx, args).await,
        VIEW => view(ctx, args).await,
        LIST => list(ctx, args).await,
        _ => fail(format!("Unknown tool {name}.")),
    }
}

async fn draw<R: tauri::Runtime>(ctx: &Ctx<'_, R>, args: &Value) -> CallToolResult {
    let Some(app) = ctx.app else { return fail("Drawing is not available here.") };
    let Some(prompt) = text(args, "prompt") else { return fail("prompt is required: the artwork described in English.") };
    let Some(title) = text(args, "title") else { return fail("title is required: a short title in the language you are speaking.") };
    let orientation = text(args, "orientation").unwrap_or("landscape");
    if !["landscape", "portrait", "square"].contains(&orientation) {
        return fail("orientation must be landscape, portrait or square.");
    }
    let state = app.state::<AppState>();
    if !crate::commands::generation::image_on(app, &state, ctx.data) {
        return fail(crate::t!("core.image.disabled"));
    }
    let viewer = match ctx.data.conn().map_err(|e| e.to_string()).and_then(|c| ctx.caller.viewer(&c).map_err(|e| e.to_string())) {
        Ok(v) => v,
        Err(e) => return fail(e),
    };
    let id = crate::chat::store::new_id();
    let file_name = format!("{id}.png");
    let folder = drawings::dir(ctx.data);
    if let Err(e) = std::fs::create_dir_all(&folder) {
        return fail(e.to_string());
    }
    let output = folder.join(&file_name);
    let (width, height) = size(orientation);
    let seed = seed();
    let job = id.clone();
    let _track = crate::serve::feed::track(&job, &ctx.data.profile_id, ctx.caller.work_session().as_deref(), "draw");
    let handle = app.clone();
    let prompt_owned = prompt.to_string();
    let target = output.clone();
    let profile = ctx.data.profile_id.clone();
    let drawn = tauri::async_runtime::spawn_blocking(move || {
        let state = handle.state::<AppState>();
        crate::imagegen::draw(&handle, &profile, &state.image_engine, &state.models_dir, &job, &crate::imagegen::Request { prompt: &prompt_owned, width, height, seed, output: &target })
    })
    .await;
    let drawn = match drawn {
        Ok(Ok(d)) => d,
        Ok(Err(e)) => {
            let _ = std::fs::remove_file(&output);
            return fail(e.to_string());
        }
        Err(e) => return fail(e.to_string()),
    };
    let reason = if ctx.caller.lane() == Some("proactive") { "proactive" } else { "request" };
    let saved = ctx.data.conn().map_err(|e| e.to_string()).and_then(|conn| {
        let message = ctx.caller.session().and_then(|s| crate::agent::artifacts::streaming_message(&conn, s).ok().flatten());
        drawings::insert(
            &conn,
            &drawings::NewDrawing {
                id: &id,
                session: ctx.caller.session(),
                speaker: viewer.speaker.as_deref(),
                source: ctx.caller.source().as_str(),
                reason,
                title,
                prompt,
                depicts: text(args, "depicts"),
                seed: seed as i64,
                model: crate::imagegen::MODEL,
                revision: crate::imagegen::REVISION,
                width: drawn.width,
                height: drawn.height,
                steps: drawn.steps,
                file_name: &file_name,
                byte_size: drawn.bytes,
                message_id: message.as_deref(),
            },
            crate::commands::now_ms(),
        )
        .map_err(|e| e.to_string())
    });
    let drawing = match saved {
        Ok(d) => d,
        Err(e) => {
            let _ = std::fs::remove_file(&output);
            return fail(e);
        }
    };
    if let Caller::Api(cell) | Caller::Mcp(cell) = ctx.caller {
        cell.note_made(&drawing.id);
    }
    if let Some(search) = ctx.search {
        search.agent_changed_for(&ctx.data.profile_id);
    }
    crate::alerts::emit_shown(app, &ctx.data.profile_id, drawings::CHANGED_EVENT, json!({ "id": drawing.id, "sessionId": drawing.session_id, "messageId": drawing.message_id }));
    crate::alerts::emit_shown(app, &ctx.data.profile_id, crate::agent::CHANGED_EVENT, ());
    let shown_as = match ctx.caller {
        Caller::Api(_) => "A link to the drawing is added under your reply automatically; do not write a link or an image tag yourself.".to_string(),
        Caller::Mcp(_) => format!("The drawing is the image in this result; it is also kept as the resource blackshard://drawing/{}.", drawing.id),
        _ => "The person sees the drawing under your message; do not describe where it is.".to_string(),
    };
    let mut content = vec![Content::text(serde_json::to_string(&json!({ "drawing_id": drawing.id, "title": drawing.title, "width": drawing.width, "height": drawing.height, "seed": drawing.seed, "shown": shown_as })).unwrap_or_default())];
    if let Some(image) = tauri::async_runtime::spawn_blocking(move || shown(&output)).await.ok().flatten() {
        content.push(image);
    }
    CallToolResult::success(content)
}

async fn search<R: tauri::Runtime>(ctx: &Ctx<'_, R>, args: &Value) -> CallToolResult {
    let Some(query) = text(args, "query") else { return fail("query must describe what the drawing shows.") };
    let viewer = match ctx.data.conn().map_err(|e| e.to_string()).and_then(|c| ctx.caller.viewer(&c).map_err(|e| e.to_string())) {
        Ok(v) => v,
        Err(e) => return fail(e),
    };
    let Some(search) = ctx.search else { return fail("Drawing search is not available.") };
    let Some(client) = search.client() else { return fail("Drawing search is starting; try again in a few seconds.") };
    if let Err(e) = drawings::sync(&client, ctx.data).await {
        return fail(e.to_string());
    }
    let vector = match search.ready_embedder().await {
        Ok(embedder) => {
            let q = query.to_string();
            tauri::async_runtime::spawn_blocking(move || embedder.embed_text(&q)).await.ok().and_then(Result::ok)
        }
        Err(_) => None,
    };
    let limit = args.get("limit").and_then(Value::as_u64).map(|n| n as usize).unwrap_or(8).clamp(1, 24);
    let skip = crate::tools::pages::offset(args);
    match drawings::search(&client, &ctx.data.profile_id, &viewer, &DrawingQuery { vector, text: query, limit, skip }).await {
        Ok((hits, _)) if hits.is_empty() && ctx.data.conn().ok().and_then(|c| drawings::count(&c).ok()) == Some(0) => fail("You haven't drawn anything yet."),
        Ok((hits, next)) => CallToolResult::success(vec![Content::text(NOTICE), Content::text(serde_json::to_string(&json!({ "query": query, "count": hits.len(), "drawings": hits, "next_offset": next })).unwrap_or_default())]),
        Err(e) => fail(e.to_string()),
    }
}

async fn view<R: tauri::Runtime>(ctx: &Ctx<'_, R>, args: &Value) -> CallToolResult {
    let viewer = match ctx.data.conn().map_err(|e| e.to_string()).and_then(|c| ctx.caller.viewer(&c).map_err(|e| e.to_string())) {
        Ok(v) => v,
        Err(e) => return fail(e),
    };
    let mut ids: Vec<String> = Vec::new();
    for id in args.get("drawing_ids").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_str) {
        let id = id.trim().to_ascii_lowercase();
        if crate::chat::store::is_id(&id) && !ids.contains(&id) {
            ids.push(id);
        }
    }
    if ids.is_empty() {
        return fail("drawing_ids must contain 32-character drawing ids.");
    }
    let mut content = vec![Content::text(NOTICE)];
    let mut missing = Vec::new();
    for id in ids {
        let Some(drawing) = ctx.data.conn().ok().and_then(|c| drawings::get(&c, &viewer, &id).ok().flatten()) else {
            missing.push(id);
            continue;
        };
        let path = drawings::file_path(ctx.data, &drawing);
        let image = tauri::async_runtime::spawn_blocking(move || shown(&path)).await.ok().flatten();
        content.push(Content::text(serde_json::to_string(&json!({ "drawing_id": drawing.id, "title": drawing.title, "depicts": drawing.depicts, "prompt": drawing.prompt, "seed": drawing.seed, "drawn_on": crate::chat::iso_day(drawing.created_at), "for": drawing.speaker })).unwrap_or_default()));
        match image {
            Some(image) => content.push(image),
            None => missing.push(drawing.id),
        }
    }
    if !missing.is_empty() {
        content.push(Content::text(format!("Not found: {}", missing.join(", "))));
    }
    CallToolResult::success(content)
}

async fn list<R: tauri::Runtime>(ctx: &Ctx<'_, R>, args: &Value) -> CallToolResult {
    let listed = ctx.data.conn().map_err(|e| e.to_string()).and_then(|conn| {
        let viewer = ctx.caller.viewer(&conn).map_err(|e| e.to_string())?;
        drawings::visible(&conn, &viewer).map_err(|e| e.to_string())
    });
    let drawn = match listed {
        Ok(d) => d,
        Err(e) => return fail(e),
    };
    if drawn.is_empty() {
        return fail("You haven't drawn anything yet.");
    }
    let total = drawn.len();
    let limit = args.get("limit").and_then(Value::as_u64).map(|n| n as usize).unwrap_or(24).clamp(1, 50);
    let skip = crate::tools::pages::offset(args);
    let (drawn, next) = crate::tools::pages::slice(drawn, skip, limit);
    let items: Vec<Value> = drawn
        .iter()
        .map(|d| json!({ "drawing_id": d.id, "title": d.title, "depicts": d.depicts, "drawn_on": crate::chat::iso_day(d.created_at), "for": d.speaker, "reason": d.reason, "size": format!("{}x{}", d.width, d.height) }))
        .collect();
    CallToolResult::success(vec![Content::text(NOTICE), Content::text(serde_json::to_string(&json!({ "total": total, "count": items.len(), "drawings": items, "next_offset": next })).unwrap_or_default())])
}
