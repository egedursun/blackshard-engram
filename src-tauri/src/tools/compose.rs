use std::sync::Arc;

use rmcp::model::{CallToolResult, ContentBlock as Content, JsonObject, Tool, ToolAnnotations};
use serde_json::{json, Value};
use tauri::Manager;

use crate::agent::songs;
use crate::agent::tools::Ctx;
use crate::agent::Caller;
use crate::state::AppState;

pub const COMPOSE: &str = "compose";
pub const SEARCH: &str = "song_search";
pub const OPEN: &str = "song_open";
pub const LIST: &str = "song_list";
const NOTICE: &str = "A song you composed after you were cloned. It shows what you made of something, never a recording of what happened.";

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

pub fn compose_tool(own_voice: bool) -> Tool {
    let voice = if own_voice {
        "When you sing it yourself, set own_voice to true: your recorded voice then gives the singer its timbre, and the style should still describe your voice (gender, age, character) so the two agree."
    } else {
        "You have no voice recording, so when you sing it yourself set own_voice to true and describe your own voice in the style from your gender and age."
    };
    Tool::new(
        COMPOSE,
        format!(
            "Composes and records a song: music and, unless it is instrumental, sung lyrics. Use it when someone asks you for a song, or when a song says something better than words. Write the style in English as a short description of the music: genre, mood, instruments, tempo feel, production, and the singer's voice (gender, age, timbre); the model reads about 70 English words of it. Write the lyrics in the language they are sung in, with section tags on their own lines such as [Verse 1], [Pre-Chorus], [Chorus], [Bridge] and [Outro]; the length of the lyrics decides the length of the song unless you give a duration. {voice} Set own_voice to false when someone else sings it, for a choir, or when the song is written for another voice. Takes about two to five minutes."
        ),
        schema(json!({ "type": "object", "properties": {
            "title": { "type": "string", "description": "The song's title in the language you are speaking." },
            "style": { "type": "string", "description": "The music described in English, as above." },
            "lyrics": { "type": "string", "description": "The sung words with section tags. Leave out for an instrumental." },
            "instrumental": { "type": "boolean", "description": "true for music without singing. Default false." },
            "own_voice": { "type": "boolean", "description": "true when you sing it yourself. Default false." },
            "language": { "type": "string", "description": "ISO 639-1 code of the lyrics, such as tr or en." },
            "duration": { "type": "number", "description": "Length in seconds, 10 to 600. Optional." },
            "bpm": { "type": "integer", "description": "Tempo in beats per minute, 30 to 300. Optional." },
            "key": { "type": "string", "description": "Musical key such as A minor or F# major. Optional." },
            "time_signature": { "type": "string", "enum": ["2", "3", "4", "6"], "description": "Beats per bar: 2, 3, 4 or 6 (for 6/8). Optional." },
            "about": { "type": "string", "description": "Who or what from your life the song is about, in your own words: people's names, a memory, a place. Optional." }
        }, "required": ["title", "style"] })),
    )
    .with_title(crate::t!("core.songs.compose_title"))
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
            "Finds songs you composed earlier, in any conversation, by their title, what they are about, their words or their style. Returns their ids, titles, what they are about, their style, who sang them and when you made them. These are your own songs, never recordings of what happened.",
            schema(json!({ "type": "object", "properties": {
                "query": { "type": "string", "description": "Words from the song, its title, its subject or its style." },
                "limit": { "type": "integer", "description": "How many, 1 to 24. Default 8." },
                "offset": { "type": "integer", "description": crate::tools::pages::OFFSET }
            }, "required": ["query"] })),
        )
        .with_title(crate::t!("core.songs.search_title"))
        .with_annotations(annotations(true)),
        Tool::new(
            LIST,
            "Lists the songs you composed, in any conversation, newest first, page by page: their ids, titles, what they are about, who sang them, their length, who you made them for and when. Use it to see what you have composed; use song_search to find one by its words or style, and song_open to read its lyrics. These are your own songs, never recordings of what happened.",
            schema(json!({ "type": "object", "properties": {
                "limit": { "type": "integer", "description": "How many, 1 to 50. Default 24." },
                "offset": { "type": "integer", "description": crate::tools::pages::OFFSET }
            } })),
        )
        .with_title(crate::t!("core.songs.list_title"))
        .with_annotations(annotations(true)),
        Tool::new(
            OPEN,
            "Opens your own earlier songs by song_id: the full lyrics, the style you wrote, who sang them, tempo, key, time signature and length, so you can talk about them or write a new version.",
            schema(json!({ "type": "object", "properties": { "song_ids": { "type": "array", "items": { "type": "string" }, "description": "song_id values." } }, "required": ["song_ids"] })),
        )
        .with_title(crate::t!("core.songs.open_title"))
        .with_annotations(annotations(true)),
    ]
}

fn fail(message: impl Into<String>) -> CallToolResult {
    CallToolResult::error(vec![Content::text(message.into())])
}

fn text<'a>(args: &'a Value, key: &str) -> Option<&'a str> {
    args.get(key).and_then(Value::as_str).map(str::trim).filter(|v| !v.is_empty())
}

fn flag(args: &Value, key: &str) -> bool {
    match args.get(key) {
        Some(Value::Bool(b)) => *b,
        Some(Value::String(s)) => s.trim().eq_ignore_ascii_case("true"),
        _ => false,
    }
}

fn number(args: &Value, key: &str) -> Option<f64> {
    match args.get(key) {
        Some(Value::Number(n)) => n.as_f64(),
        Some(Value::String(s)) => s.trim().parse().ok(),
        _ => None,
    }
}

fn seed() -> u64 {
    let bytes = *uuid::Uuid::new_v4().as_bytes();
    u64::from(u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]))
}

fn minutes(ms: i64) -> String {
    let seconds = (ms + 500) / 1000;
    format!("{}:{:02}", seconds / 60, seconds % 60)
}

pub async fn call<R: tauri::Runtime>(ctx: &Ctx<'_, R>, name: &str, args: &Value) -> CallToolResult {
    match name {
        COMPOSE => compose(ctx, args).await,
        SEARCH => search(ctx, args).await,
        OPEN => open(ctx, args).await,
        LIST => list(ctx, args).await,
        _ => fail(format!("Unknown tool {name}.")),
    }
}

async fn compose<R: tauri::Runtime>(ctx: &Ctx<'_, R>, args: &Value) -> CallToolResult {
    let Some(app) = ctx.app else { return fail("Composing is not available here.") };
    let Some(title) = text(args, "title") else { return fail("title is required: the song's title in the language you are speaking.") };
    let Some(style) = text(args, "style") else { return fail("style is required: the music described in English.") };
    let instrumental = flag(args, "instrumental");
    let lyrics = if instrumental { None } else { text(args, "lyrics") };
    if !instrumental && lyrics.is_none() {
        return fail("lyrics are required unless instrumental is true.");
    }
    let duration = number(args, "duration");
    if duration.is_some_and(|d| !(10.0..=600.0).contains(&d)) {
        return fail("duration must be between 10 and 600 seconds.");
    }
    let bpm = number(args, "bpm").map(|b| b.round() as i64);
    if bpm.is_some_and(|b| !(30..=300).contains(&b)) {
        return fail("bpm must be between 30 and 300.");
    }
    let time_signature = text(args, "time_signature");
    if time_signature.is_some_and(|t| !["2", "3", "4", "6"].contains(&t)) {
        return fail("time_signature must be 2, 3, 4 or 6.");
    }
    let language = text(args, "language").map(|l| l.to_ascii_lowercase());
    let state = app.state::<AppState>();
    if !crate::commands::generation::music_on(app, &state, ctx.data) {
        return fail(crate::t!("core.music.disabled"));
    }
    let viewer = match ctx.data.conn().map_err(|e| e.to_string()).and_then(|c| ctx.caller.viewer(&c).map_err(|e| e.to_string())) {
        Ok(v) => v,
        Err(e) => return fail(e),
    };
    let own = !instrumental && flag(args, "own_voice");
    let reference = if own { crate::commands::voice::own_voice(ctx.data) } else { None };
    let recorded = reference.is_some();
    let voice = if instrumental { "none" } else if own { "own" } else { "other" };
    let id = crate::chat::store::new_id();
    let file_name = format!("{id}.mp3");
    let folder = songs::dir(ctx.data);
    if let Err(e) = std::fs::create_dir_all(&folder) {
        return fail(e.to_string());
    }
    let output = folder.join(&file_name);
    let seed = seed();
    let job = id.clone();
    let _track = crate::serve::feed::track(&job, &ctx.data.profile_id, ctx.caller.work_session().as_deref(), "compose");
    let handle = app.clone();
    let (style_owned, lyrics_owned, language_owned, key_owned, time_owned) = (style.to_string(), lyrics.map(str::to_string), language.clone(), text(args, "key").map(str::to_string), time_signature.map(str::to_string));
    let target = output.clone();
    let profile = ctx.data.profile_id.clone();
    let composed = tauri::async_runtime::spawn_blocking(move || {
        let state = handle.state::<AppState>();
        crate::musicgen::compose(
            &handle,
            &profile,
            &state.music_engine,
            &state.models_dir,
            &job,
            &crate::musicgen::Request {
                style: &style_owned,
                lyrics: lyrics_owned.as_deref(),
                language: language_owned.as_deref(),
                duration,
                bpm,
                keyscale: key_owned.as_deref(),
                timesignature: time_owned.as_deref(),
                reference: reference.as_deref(),
                seed,
                output: &target,
            },
        )
    })
    .await;
    let composed = match composed {
        Ok(Ok(c)) => c,
        Ok(Err(e)) => {
            let _ = std::fs::remove_file(&output);
            return fail(e.to_string());
        }
        Err(e) => return fail(e.to_string()),
    };
    let reason = if ctx.caller.lane() == Some("proactive") { "proactive" } else { "request" };
    let saved = ctx.data.conn().map_err(|e| e.to_string()).and_then(|conn| {
        let message = ctx.caller.session().and_then(|s| crate::agent::artifacts::streaming_message(&conn, s).ok().flatten());
        songs::insert(
            &conn,
            &songs::NewSong {
                id: &id,
                session: ctx.caller.session(),
                speaker: viewer.speaker.as_deref(),
                source: ctx.caller.source().as_str(),
                reason,
                title,
                style,
                lyrics,
                language: if instrumental { None } else { language.as_deref() },
                voice,
                about: text(args, "about"),
                bpm: composed.bpm.or(bpm),
                keyscale: composed.keyscale.as_deref().or(text(args, "key")),
                timesignature: composed.timesignature.as_deref().or(time_signature),
                duration_ms: composed.duration_ms,
                seed: seed as i64,
                model: crate::musicgen::MODEL,
                revision: crate::musicgen::REVISION,
                file_name: &file_name,
                byte_size: composed.bytes,
                message_id: message.as_deref(),
            },
            crate::commands::now_ms(),
        )
        .map_err(|e| e.to_string())
    });
    let song = match saved {
        Ok(s) => s,
        Err(e) => {
            let _ = std::fs::remove_file(&output);
            return fail(e);
        }
    };
    if let Caller::Api(cell) | Caller::Mcp(cell) = ctx.caller {
        cell.note_made(&song.id);
    }
    crate::alerts::emit_shown(app, &ctx.data.profile_id, songs::CHANGED_EVENT, json!({ "id": song.id, "sessionId": song.session_id, "messageId": song.message_id }));
    crate::alerts::emit_shown(app, &ctx.data.profile_id, crate::agent::CHANGED_EVENT, ());
    let shown_as = match ctx.caller {
        Caller::Api(_) => "A link to the song is added under your reply automatically; do not write a link yourself.".to_string(),
        Caller::Mcp(_) => format!("The song is kept as the resource blackshard://song/{}.", song.id),
        _ => "The person hears the song under your message; do not describe where it is.".to_string(),
    };
    let sung_with = match voice {
        "own" if recorded => "your recorded voice",
        "own" => "your voice as described in the style",
        "other" => "the voice described in the style",
        _ => "no singing",
    };
    CallToolResult::success(vec![Content::text(
        serde_json::to_string(&json!({
            "song_id": song.id,
            "title": song.title,
            "length": minutes(song.duration_ms),
            "bpm": song.bpm,
            "key": song.keyscale,
            "time_signature": song.timesignature,
            "sung_with": sung_with,
            "shown": shown_as
        }))
        .unwrap_or_default(),
    )])
}

async fn search<R: tauri::Runtime>(ctx: &Ctx<'_, R>, args: &Value) -> CallToolResult {
    let Some(query) = text(args, "query") else { return fail("query must describe the song.") };
    let viewer = match ctx.data.conn().map_err(|e| e.to_string()).and_then(|c| ctx.caller.viewer(&c).map_err(|e| e.to_string())) {
        Ok(v) => v,
        Err(e) => return fail(e),
    };
    let Some(search) = ctx.search else { return fail("Song search is not available.") };
    let Some(client) = search.client() else { return fail("Song search is starting; try again in a few seconds.") };
    if let Err(e) = songs::sync(&client, ctx.data).await {
        return fail(e.to_string());
    }
    let limit = args.get("limit").and_then(Value::as_u64).map(|n| n as usize).unwrap_or(8).clamp(1, 24);
    let skip = crate::tools::pages::offset(args);
    match songs::search(&client, &ctx.data.profile_id, &viewer, query, limit, skip).await {
        Ok((hits, _)) if hits.is_empty() && ctx.data.conn().ok().and_then(|c| songs::count(&c).ok()) == Some(0) => fail("You haven't composed anything yet."),
        Ok((hits, total)) => {
            let next = crate::tools::pages::next(skip, hits.len(), total);
            CallToolResult::success(vec![Content::text(NOTICE), Content::text(serde_json::to_string(&json!({ "query": query, "matches": total, "songs": hits, "next_offset": next })).unwrap_or_default())])
        }
        Err(e) => fail(e.to_string()),
    }
}

fn sung_by(voice: &str) -> &'static str {
    match voice {
        "own" => "you",
        "other" => "another voice",
        _ => "nobody: instrumental",
    }
}

async fn list<R: tauri::Runtime>(ctx: &Ctx<'_, R>, args: &Value) -> CallToolResult {
    let listed = ctx.data.conn().map_err(|e| e.to_string()).and_then(|conn| {
        let viewer = ctx.caller.viewer(&conn).map_err(|e| e.to_string())?;
        songs::visible(&conn, &viewer).map_err(|e| e.to_string())
    });
    let sung = match listed {
        Ok(s) => s,
        Err(e) => return fail(e),
    };
    if sung.is_empty() {
        return fail("You haven't composed anything yet.");
    }
    let total = sung.len();
    let limit = args.get("limit").and_then(Value::as_u64).map(|n| n as usize).unwrap_or(24).clamp(1, 50);
    let skip = crate::tools::pages::offset(args);
    let (sung, next) = crate::tools::pages::slice(sung, skip, limit);
    let items: Vec<Value> = sung
        .iter()
        .map(|s| json!({ "song_id": s.id, "title": s.title, "about": s.about, "sung_by": sung_by(&s.voice), "length": minutes(s.duration_ms), "made_on": crate::chat::iso_day(s.created_at), "for": s.speaker, "reason": s.reason }))
        .collect();
    CallToolResult::success(vec![Content::text(NOTICE), Content::text(serde_json::to_string(&json!({ "total": total, "count": items.len(), "songs": items, "next_offset": next })).unwrap_or_default())])
}

async fn open<R: tauri::Runtime>(ctx: &Ctx<'_, R>, args: &Value) -> CallToolResult {
    let viewer = match ctx.data.conn().map_err(|e| e.to_string()).and_then(|c| ctx.caller.viewer(&c).map_err(|e| e.to_string())) {
        Ok(v) => v,
        Err(e) => return fail(e),
    };
    let mut ids: Vec<String> = Vec::new();
    for id in args.get("song_ids").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_str) {
        let id = id.trim().to_ascii_lowercase();
        if crate::chat::store::is_id(&id) && !ids.contains(&id) {
            ids.push(id);
        }
    }
    if ids.is_empty() {
        return fail("song_ids must contain 32-character song ids.");
    }
    let mut content = vec![Content::text(NOTICE)];
    let mut missing = Vec::new();
    for id in ids {
        let Some(song) = ctx.data.conn().ok().and_then(|c| songs::get(&c, &viewer, &id).ok().flatten()) else {
            missing.push(id);
            continue;
        };
        if !songs::file_path(ctx.data, &song).is_file() {
            missing.push(song.id);
            continue;
        }
        content.push(Content::text(
            serde_json::to_string(&json!({
                "song_id": song.id,
                "title": song.title,
                "about": song.about,
                "style": song.style,
                "lyrics": song.lyrics,
                "language": song.language,
                "sung_by": sung_by(&song.voice),
                "length": minutes(song.duration_ms),
                "bpm": song.bpm,
                "key": song.keyscale,
                "time_signature": song.timesignature,
                "made_on": crate::chat::iso_day(song.created_at),
                "for": song.speaker,
                "file": viewer.works.then(|| songs::file_path(ctx.data, &song).to_string_lossy().into_owned())
            }))
            .unwrap_or_default(),
        ));
    }
    if !missing.is_empty() {
        content.push(Content::text(format!("Not found: {}", missing.join(", "))));
    }
    CallToolResult::success(content)
}
