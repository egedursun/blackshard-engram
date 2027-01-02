use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::Duration;

use rmcp::model::{CallToolResult, ContentBlock as Content, Tool};
use rusqlite::Connection;
use serde_json::{json, Map, Value};

use crate::activity::{self, LifeDone};
use crate::app::App;
use crate::body::life::{After, Ask, LifeWrite, Outcome, Request, Tick};
use crate::db::now_ms;
use crate::hooks::caller_job;
use crate::life::{self, iso, LifeSettings, NoteFacts, NoteLines, Told};
use crate::log::Field;
use crate::needs::{self, Needs, COUNT, KEYS};
use crate::protocol::{ActivityPage, ActivityQuery, ActivityRecord, Body, JobKind, LifeLimits, NeedMinutes, NeedSetting, SettingsPatch};
use crate::rules::music::{GENRE_KEY, TRACK_KEY};
use crate::rules::{Rules, PLACE_KEY};
use crate::store::{self, JobRow};
use crate::text::{music_catalogue, place_hint, say, Code, Lang, KARAOKE_SONG_HINT, MUSIC_GENRE_HINT};

pub const LIVE: &str = "live";
pub const ACTIVITY: &str = "activity";
pub const CHAT_HISTORY: &str = "chat_history";
pub const WAKE_SETTINGS: &str = "wake_settings";
pub const WORLD_TOOLS: [&str; 5] = [LIVE, ACTIVITY, CHAT_HISTORY, WAKE_SETTINGS, crate::minigames::TOOL];
pub const UNLOGGED_TOOLS: [&str; 1] = [ACTIVITY];

fn schema(value: Value) -> Arc<Map<String, Value>> {
    Arc::new(value.as_object().cloned().unwrap_or_default())
}

fn described(code: Code, lang: Lang) -> String {
    say(code, lang)
}

pub fn tools(rules: &Rules, lang: Lang) -> Vec<Tool> {
    let types: Vec<&str> = life::kinds().map(|k| k.name).filter(|n| !life::is_staged(n)).collect();
    let genres: Vec<&str> = crate::music::genres().collect();
    let mut live = json!({
        "type": "object",
        "properties": {
            "activities": {
                "type": "array",
                "minItems": 1,
                "maxItems": rules.live_max,
                "items": {
                    "type": "object",
                    "properties": {
                        "type": { "type": "string", "enum": types },
                        "robot": { "type": "boolean" },
                        "minutes": { "type": "integer", "minimum": rules.minutes_min, "maximum": rules.sleep_minutes_max },
                        "channel": { "type": "string", "enum": crate::tv::ids() },
                        "wear": crate::wardrobe::wear_schema(),
                        "book": {
                            "type": "object",
                            "properties": {
                                "title": { "type": "string", "maxLength": crate::rules::books::TITLE_CHARS },
                                "author": { "type": "string", "maxLength": crate::rules::books::AUTHOR_CHARS },
                                "genre": { "type": "string", "enum": crate::books::genre_ids() }
                            }
                        },
                        "game": {
                            "type": "object",
                            "properties": {
                                "title": { "type": "string", "maxLength": crate::rules::games::TITLE_CHARS },
                                "genre": { "type": "string", "enum": crate::games::genre_ids() },
                                "size": { "type": "integer", "enum": crate::rules::games::GO_SIZES.map(|(s, _)| s) }
                            }
                        },
                        "watch": {
                            "type": "object",
                            "properties": {
                                "title": { "type": "string", "maxLength": crate::rules::cinema::TITLE_CHARS },
                                "genre": { "type": "string", "enum": crate::cinema::all_genres() }
                            }
                        },
                        GENRE_KEY: { "type": "string", "enum": genres, "description": lang.pick(MUSIC_GENRE_HINT) },
                        crate::rules::hobby::WORK_KEY: { "type": "string", "enum": crate::hobby::all_works(), "description": crate::hobby::works_hint(lang) },
                        crate::rules::greenhouse::PLANT_KEY: { "type": "string", "enum": crate::greenhouse::plant_ids(), "description": crate::greenhouse::plants_hint(lang) },
                        TRACK_KEY: { "type": "string", "description": music_catalogue(lang) },
                        crate::rules::karaoke::SONG_KEY: { "type": "string", "maxLength": crate::rules::karaoke::TITLE_CHARS, "description": lang.pick(KARAOKE_SONG_HINT) },
                        PLACE_KEY: { "type": "string", "description": place_hint(lang) }
                    },
                    "required": ["type"]
                }
            },
            "now": { "type": "boolean", "default": false },
            "stop": { "type": "boolean", "default": false }
        }
    });
    if let Some(props) = live["properties"]["activities"]["items"]["properties"].as_object_mut() {
        props.extend(crate::choices::schema());
    }
    let list = |kinds: &[&str]| json!({ "type": "array", "items": { "type": "string" } , "description": kinds.join(", ") });
    let activity = json!({
        "type": "object",
        "properties": {
            "id": { "type": "integer" },
            "query": { "type": "string" },
            "from": { "type": "string", "format": "date-time" },
            "to": { "type": "string", "format": "date-time" },
            "kind": { "type": "string", "enum": activity::KINDS },
            "names": list(&[]),
            "items": list(&[]),
            "actor": { "type": "string", "enum": activity::ACTORS },
            "source": { "type": "string", "enum": activity::SOURCES },
            "status": { "type": "string", "enum": activity::STATUSES },
            "forced": { "type": "boolean" },
            "sort": { "type": "string", "enum": activity::SORTS },
            "offset": { "type": "integer", "minimum": 0, "default": 0 },
            "limit": { "type": "integer", "minimum": 1, "maximum": rules.list_limit_max, "default": rules.list_limit }
        }
    });
    let history = json!({
        "type": "object",
        "properties": {
            "view": { "type": "string", "enum": crate::history::VIEWS, "default": "messages" },
            "conversation_id": { "type": "integer" },
            "query": { "type": "string" },
            "from": { "type": "string", "format": "date-time" },
            "to": { "type": "string", "format": "date-time" },
            "role": { "type": "string", "enum": crate::history::ROLES },
            "self_started": { "type": "boolean" },
            "around": { "type": "integer" },
            "sort": { "type": "string", "enum": crate::history::SORTS },
            "offset": { "type": "integer", "minimum": 0, "default": 0 },
            "limit": { "type": "integer", "minimum": 1, "maximum": rules.list_limit_max, "default": rules.list_limit }
        }
    });
    let units: Vec<&str> = crate::protocol::WakeUnit::ALL.iter().map(|u| u.as_str()).collect();
    let wake = json!({
        "type": "object",
        "properties": {
            "enabled": { "type": "boolean" },
            "every": { "type": "integer", "minimum": 1, "maximum": rules.wake_every_max },
            "unit": { "type": "string", "enum": units },
            "quiet_from": { "type": "integer", "minimum": 0, "maximum": rules.hours_in_day - 1 },
            "quiet_to": { "type": "integer", "minimum": 0, "maximum": rules.hours_in_day - 1 }
        }
    });
    vec![
        Tool::new(LIVE, described(Code::LiveDescription, lang), schema(live)),
        Tool::new(ACTIVITY, described(Code::ActivityDescription, lang), schema(activity)),
        Tool::new(CHAT_HISTORY, described(Code::ChatHistoryDescription, lang), schema(history)),
        Tool::new(WAKE_SETTINGS, described(Code::WakeSettingsDescription, lang), schema(wake)),
    ]
}

fn refused(code: Code, lang: Lang) -> CallToolResult {
    CallToolResult::error(vec![Content::text(say(code, lang))])
}

fn refused_with(text: String) -> CallToolResult {
    CallToolResult::error(vec![Content::text(text)])
}

pub fn clock(app: Arc<App>) {
    crate::app::spawn_off(async move {
        let _looping = app.looping();
        let every = Duration::from_millis(app.rules.life_tick_ms);
        tokio::task::spawn_blocking(crate::body::life::warm);
        while app.rest_for(every).await {
            app.steady(crate::rules::TASK_LIFE, || app.life_tick_all());
        }
    });
}

// A place is given by its value or by a word naming it (places.rs `resolve`): a word that fits more than one place
// goes to the one the engram is in, and otherwise the call is refused with the places it fits.
fn place_of(name: &str, item: &Value, at: Option<&'static crate::places::Place>) -> Result<Option<&'static str>, Code> {
    match item.get(PLACE_KEY) {
        None | Some(Value::Null) => Ok(None),
        Some(v) => match crate::places::resolve(name, v.as_str().ok_or(Code::LiveBadInput)?, at) {
            crate::places::Resolved::One(p) => Ok(Some(p)),
            crate::places::Resolved::Many(_) => Err(Code::PlaceAmbiguous),
            crate::places::Resolved::None => Err(Code::LiveBadInput),
        },
    }
}

fn music_variant(item: &Value) -> Result<Option<&'static str>, Code> {
    if let Some(v) = item.get(TRACK_KEY).filter(|v| !v.is_null()) {
        return v.as_str().and_then(crate::music::named).map(|t| Some(t.id.as_str())).ok_or(Code::LiveBadInput);
    }
    match item.get(GENRE_KEY) {
        None | Some(Value::Null) => Ok(None),
        Some(v) => v.as_str().and_then(crate::music::genre).map(Some).ok_or(Code::LiveBadInput),
    }
}

pub fn parse_requests(args: &Value, rules: &Rules) -> Result<(Vec<Request>, bool), Code> {
    parse_requests_at(args, rules, None)
}

/// The requests of a live call, with the place the engram is in for a place word that fits more than one place.
pub fn parse_requests_at(args: &Value, rules: &Rules, at: Option<&'static crate::places::Place>) -> Result<(Vec<Request>, bool), Code> {
    let stop = match args.get("stop") {
        None | Some(Value::Null) => false,
        Some(Value::Bool(b)) => *b,
        Some(_) => return Err(Code::LiveBadInput),
    };
    let list = match args.get("activities") {
        None | Some(Value::Null) => Vec::new(),
        Some(Value::Array(list)) => list.clone(),
        Some(_) => return Err(Code::LiveBadInput),
    };
    if list.len() > rules.live_max || (list.is_empty() && !stop) {
        return Err(Code::LiveBadInput);
    }
    let mut asked = Vec::new();
    for item in &list {
        let name = item.get("type").and_then(Value::as_str).ok_or(Code::LiveBadInput)?;
        let name = life::renamed(name).unwrap_or(name);
        let mut kind = life::kind(name).filter(|k| !life::is_staged(k.name)).ok_or(Code::LiveBadInput)?;
        if robot_of(item)? {
            if !life::is_chore(name) {
                return Err(Code::LiveBadInput);
            }
            continue;
        }
        let minutes = match (item.get("minutes"), life::minutes_range(name, rules)) {
            (None | Some(Value::Null), _) => None,
            (Some(m), Some((lo, hi))) => {
                let m = m.as_u64().filter(|m| (lo..=hi).contains(m)).ok_or(Code::LiveBadInput)?;
                Some(m)
            }
            (Some(_), None) => None,
        };
        let variant = if life::plays_music(name) {
            music_variant(item)?
        } else if crate::hobby::makes(name) {
            match item.get(crate::rules::hobby::WORK_KEY) {
                None | Some(Value::Null) => None,
                Some(v) => Some(v.as_str().and_then(|w| crate::hobby::work_id(name, w)).ok_or(Code::LiveBadInput)?),
            }
        } else if crate::greenhouse::is_kind(name) {
            match item.get(crate::rules::greenhouse::PLANT_KEY) {
                None | Some(Value::Null) => None,
                Some(v) => Some(
                    v.as_str()
                        .and_then(crate::greenhouse::named)
                        .filter(|p| crate::greenhouse::accepts(name, p))
                        .ok_or(Code::LiveBadInput)?,
                ),
            }
        } else {
            match item.get("channel") {
                Some(v) if name == life::TV && !v.is_null() => Some(v.as_str().and_then(crate::tv::channel_id).ok_or(Code::LiveBadInput)?),
                _ => match crate::choices::routed_ask(name, item)? {
                    Some((to, variant)) => {
                        kind = to;
                        variant
                    }
                    None => None,
                },
            }
        };
        let book = match item.get("book") {
            Some(v) if name == life::READ && !v.is_null() => Some(asked_book(v)?),
            _ => None,
        };
        let game = match item.get("game") {
            Some(v) if (name == crate::rules::games::VIDEO_GAME || name == crate::rules::games::GO) && !v.is_null() => Some(asked_game(name, v)?),
            _ => None,
        };
        let watch = match item.get("watch") {
            Some(v) if crate::cinema::is_watch(name) && !v.is_null() => Some(asked_watch(name, v)?),
            _ => None,
        };
        if name == crate::rules::karaoke::KARAOKE {
            song_asked(item)?;
        }
        let place = place_of(kind.name, item, at)?;
        if crate::cooking::is_meal(kind.name) && place.is_some_and(crate::cooking::studio_place) && variant.is_some_and(|v| !crate::rules::cooking::on_menu(v))
        {
            return Err(Code::CookNotOnMenu);
        }
        asked.push(Request {
            kind,
            variant,
            minutes,
            book,
            game,
            wear: None,
            watch,
            place,
        });
    }
    Ok((asked, stop))
}

pub fn song_asked(item: &Value) -> Result<Option<String>, Code> {
    match item.get(crate::rules::karaoke::SONG_KEY) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(t)) if !t.trim().is_empty() && t.chars().count() <= crate::rules::karaoke::TITLE_CHARS => Ok(Some(t.trim().to_string())),
        Some(_) => Err(Code::LiveBadInput),
    }
}

pub fn songs_asked(args: &Value) -> Result<Vec<Option<String>>, Code> {
    let list = args.get("activities").and_then(Value::as_array).cloned().unwrap_or_default();
    list.iter()
        .filter(|item| robot_of(item) != Ok(true))
        .filter(|item| item.get("type").and_then(Value::as_str) == Some(crate::rules::karaoke::KARAOKE))
        .map(song_asked)
        .collect()
}

pub fn sing_requests(asked: &mut [Request], titles: &[Option<String>], book: &crate::karaoke::Book) -> Result<(), Code> {
    let mut titles = titles.iter();
    for r in asked.iter_mut().filter(|r| r.kind.name == crate::rules::karaoke::KARAOKE) {
        if book.songs.is_empty() {
            return Err(Code::KaraokeNoSong);
        }
        if let Some(title) = titles.next().and_then(|t| t.as_deref()) {
            r.variant = Some(crate::karaoke::named(book, title).ok_or(Code::KaraokeUnknownSong)?.id);
        }
    }
    Ok(())
}

fn robot_of(item: &Value) -> Result<bool, Code> {
    match item.get("robot") {
        None | Some(Value::Null) => Ok(false),
        Some(Value::Bool(b)) => Ok(*b),
        Some(_) => Err(Code::LiveBadInput),
    }
}

pub fn parse_now(args: &Value) -> Result<bool, Code> {
    match args.get("now") {
        None | Some(Value::Null) => Ok(false),
        Some(Value::Bool(b)) => Ok(*b),
        Some(_) => Err(Code::LiveBadInput),
    }
}

pub fn robot_chores(args: &Value) -> Vec<life::Kind> {
    args.get("activities")
        .and_then(Value::as_array)
        .map(|list| {
            list.iter()
                .filter(|item| robot_of(item) == Ok(true))
                .filter_map(|item| item.get("type").and_then(Value::as_str).and_then(life::kind))
                .filter(|k| life::is_chore(k.name))
                .fold(Vec::new(), |mut all: Vec<life::Kind>, k| {
                    if !all.iter().any(|a| a.name == k.name) {
                        all.push(k);
                    }
                    all
                })
        })
        .unwrap_or_default()
}

pub fn allowed(asked: &[Request], bearded: bool) -> Result<(), Code> {
    if asked.iter().all(|r| life::offered(r.kind.name, bearded)) {
        Ok(())
    } else {
        Err(Code::LiveBadInput)
    }
}

pub fn parse_wear(args: &Value) -> Result<Vec<Option<crate::wardrobe::Wear>>, Code> {
    let list = args.get("activities").and_then(Value::as_array).cloned().unwrap_or_default();
    list.iter()
        .filter(|item| robot_of(item) != Ok(true))
        .map(|item| match item.get("wear") {
            Some(v) if item.get("type").and_then(Value::as_str) == Some(life::WARDROBE) && !v.is_null() => {
                crate::wardrobe::asked_wear(v).map(Some).ok_or(Code::LiveBadInput)
            }
            _ => Ok(None),
        })
        .collect()
}

fn asked_book(v: &Value) -> Result<crate::books::Asked, Code> {
    let o = v.as_object().ok_or(Code::LiveBadInput)?;
    let text = |key: &str, most: usize| -> Result<Option<String>, Code> {
        match o.get(key) {
            None | Some(Value::Null) => Ok(None),
            Some(Value::String(t)) => crate::books::clean(t, most).map(Some).ok_or(Code::LiveBadInput),
            Some(_) => Err(Code::LiveBadInput),
        }
    };
    let title = text("title", crate::rules::books::TITLE_CHARS)?;
    let author = text("author", crate::rules::books::AUTHOR_CHARS)?;
    let genre = match o.get("genre") {
        None | Some(Value::Null) => None,
        Some(g) => Some(g.as_str().and_then(crate::books::genre_id).ok_or(Code::LiveBadInput)?),
    };
    Ok(crate::books::Asked { title, author, genre })
}

fn asked_game(name: &str, v: &Value) -> Result<crate::games::Asked, Code> {
    let o = v.as_object().ok_or(Code::LiveBadInput)?;
    if name == crate::rules::games::GO {
        if o.keys().any(|k| k != "size") {
            return Err(Code::LiveBadInput);
        }
        let size = match o.get("size") {
            None | Some(Value::Null) => None,
            Some(n) => Some(
                n.as_u64()
                    .and_then(|n| u8::try_from(n).ok())
                    .and_then(crate::games::go_size)
                    .ok_or(Code::LiveBadInput)?,
            ),
        };
        return Ok(crate::games::Asked {
            title: None,
            genre: None,
            size,
        });
    }
    if o.get("size").is_some_and(|v| !v.is_null()) {
        return Err(Code::LiveBadInput);
    }
    let title = match o.get("title") {
        None | Some(Value::Null) => None,
        Some(Value::String(t)) => Some(crate::games::clean_title(t).ok_or(Code::LiveBadInput)?),
        Some(_) => return Err(Code::LiveBadInput),
    };
    let genre = match o.get("genre") {
        None | Some(Value::Null) => None,
        Some(g) => Some(g.as_str().and_then(crate::games::genre_id).ok_or(Code::LiveBadInput)?),
    };
    Ok(crate::games::Asked { title, genre, size: None })
}

fn asked_watch(kind: &str, v: &Value) -> Result<crate::cinema::Asked, Code> {
    let o = v.as_object().ok_or(Code::LiveBadInput)?;
    let title = match o.get("title") {
        None | Some(Value::Null) => None,
        Some(Value::String(t)) => Some(crate::cinema::clean_title(t).ok_or(Code::LiveBadInput)?),
        Some(_) => return Err(Code::LiveBadInput),
    };
    let genre = match o.get("genre") {
        None | Some(Value::Null) => None,
        Some(g) => Some(g.as_str().and_then(|g| crate::cinema::genre_id(kind, g)).ok_or(Code::LiveBadInput)?),
    };
    Ok(crate::cinema::Asked { title, genre })
}

fn settings_json(conn: &Connection, world: i64) -> rusqlite::Result<Value> {
    let text: String = conn.query_row("SELECT settings FROM worlds WHERE id = ?1", [world], |r| r.get(0))?;
    let stored: Value = serde_json::from_str(&text).unwrap_or_else(|_| json!({}));
    Ok(if stored.is_object() { stored } else { json!({}) })
}

pub fn life_settings(conn: &Connection, world: i64, rules: &Rules) -> rusqlite::Result<LifeSettings> {
    let stored = settings_json(conn, world)?;
    let mut s = LifeSettings::defaults(rules);
    let minute = 60_000u64;
    if let Some(map) = stored.get("need_minutes").and_then(Value::as_object) {
        for (n, key) in KEYS.iter().enumerate() {
            if let Some(m) = map.get(*key).and_then(Value::as_u64) {
                let ms = m * minute;
                if (rules.decay_min_ms..=rules.decay_max_ms).contains(&ms) {
                    s.decay_ms[n] = ms;
                }
            }
        }
    }
    if let Some(b) = stored.get("forced_below").and_then(Value::as_u64).filter(|b| *b <= rules.forced_below_max) {
        s.forced_below = b;
    }
    if let Some(on) = stored.get("leisure").and_then(Value::as_bool) {
        s.leisure = on;
    }
    let gap = |key: &str| {
        stored
            .get(key)
            .and_then(Value::as_u64)
            .map(|m| m * minute)
            .filter(|ms| (rules.leisure_gap_floor_ms..=rules.leisure_gap_ceiling_ms).contains(ms))
    };
    if let (Some(lo), Some(hi)) = (gap("leisure_gap_min"), gap("leisure_gap_max")) {
        if lo <= hi {
            s.gap_min_ms = lo;
            s.gap_max_ms = hi;
        }
    }
    Ok(s)
}

pub fn save_life_settings(conn: &Connection, world: i64, s: &LifeSettings) -> rusqlite::Result<()> {
    let mut stored = settings_json(conn, world)?;
    let minute = 60_000u64;
    let minutes: Map<String, Value> = KEYS.iter().enumerate().map(|(n, k)| (k.to_string(), json!(s.decay_ms[n] / minute))).collect();
    stored["need_minutes"] = Value::Object(minutes);
    stored["forced_below"] = json!(s.forced_below);
    stored["leisure"] = json!(s.leisure);
    stored["leisure_gap_min"] = json!(s.gap_min_ms / minute);
    stored["leisure_gap_max"] = json!(s.gap_max_ms / minute);
    conn.execute("UPDATE worlds SET settings = ?2 WHERE id = ?1", rusqlite::params![world, stored.to_string()])
        .map(|_| ())
}

pub fn patch_life(mut s: LifeSettings, patch: &SettingsPatch, rules: &Rules) -> Result<LifeSettings, Code> {
    let minute = 60_000u64;
    for NeedMinutes { need, minutes } in patch.need_minutes.iter().flatten() {
        let n = needs::index(need).ok_or(Code::BadRequest)?;
        let ms = minutes.saturating_mul(minute);
        if !(rules.decay_min_ms..=rules.decay_max_ms).contains(&ms) {
            return Err(Code::BadRequest);
        }
        s.decay_ms[n] = ms;
    }
    if let Some(b) = patch.forced_below {
        if b > rules.forced_below_max {
            return Err(Code::BadRequest);
        }
        s.forced_below = b;
    }
    if let Some(on) = patch.leisure {
        s.leisure = on;
    }
    let lo = patch.leisure_gap_min.map(|m| m.saturating_mul(minute)).unwrap_or(s.gap_min_ms);
    let hi = patch.leisure_gap_max.map(|m| m.saturating_mul(minute)).unwrap_or(s.gap_max_ms);
    let range = rules.leisure_gap_floor_ms..=rules.leisure_gap_ceiling_ms;
    if !range.contains(&lo) || !range.contains(&hi) || lo > hi {
        return Err(Code::BadRequest);
    }
    s.gap_min_ms = lo;
    s.gap_max_ms = hi;
    Ok(s)
}

fn told_of(d: &LifeDone) -> Told {
    Told {
        kind: d.activity.clone(),
        status: d.status.clone(),
        forced: d.forced,
        engine: d.engine,
        ran_ms: d.ran_ms,
        reason: d.reason.clone(),
        variant: d.variant.clone(),
        shown: d.shown.clone(),
        book: d.book.clone(),
        copy: d.copy.clone(),
    }
}

pub fn book_json(b: &crate::books::Book, point: Option<u8>) -> Value {
    let mut out = json!({ "title": b.title });
    if let Some(en) = &b.title_en {
        out["title_en"] = json!(en);
    }
    if let Some(a) = &b.author {
        out["author"] = json!(a);
    }
    if let Some(g) = &b.genre {
        out["genre"] = json!(g);
    }
    if let Some(p) = point {
        out["point"] = json!(p);
    }
    out
}

fn work_json(row: &mut Value, w: &crate::chores::Work, kind: &str, lang: Lang) {
    row["work"] = json!({ "done_ms": w.done_ms, "left_ms": w.left_ms });
    if let Some(line) = crate::chores::work_line(kind, w, lang) {
        row["progress"] = json!(line);
    }
}

fn record_json(r: &ActivityRecord) -> Value {
    json!({
        "id": r.id,
        "kind": r.kind,
        "name": r.name,
        "item": r.item,
        "actor": r.actor,
        "source": r.source,
        "status": r.status,
        "forced": r.forced,
        "job_id": r.job_id,
        "started_at": iso(r.started_at),
        "ended_at": r.ended_at.map(iso),
        "input": r.input,
        "result": r.result.as_deref().map(told_result),
    })
}

fn told_result(result: &str) -> String {
    match serde_json::from_str::<Value>(result) {
        Ok(Value::Object(mut fields)) if crate::rules::UNTOLD_RESULT_KEYS.iter().any(|k| fields.contains_key(*k)) => {
            for k in crate::rules::UNTOLD_RESULT_KEYS {
                fields.remove(k);
            }
            Value::Object(fields).to_string()
        }
        _ => result.to_string(),
    }
}

pub(crate) fn store_life(tx: &Connection, world: i64, writes: &[LifeWrite], now: i64) -> rusqlite::Result<Option<crate::chores::States>> {
    let chores: Vec<_> = writes
        .iter()
        .filter_map(|w| match w {
            LifeWrite::Row(row) => crate::chores::event_of(row),
            LifeWrite::Chore(kind) => Some(crate::chores::Event {
                activity: kind,
                happened: true,
                done: true,
                worked: None,
                began: false,
            }),
            LifeWrite::Began(chore) => Some(crate::chores::Event {
                activity: chore,
                happened: false,
                done: false,
                worked: None,
                began: true,
            }),
            LifeWrite::Worked { chore, ms } => Some(crate::chores::Event {
                activity: chore,
                happened: false,
                done: false,
                worked: Some(*ms),
                began: false,
            }),
            _ => None,
        })
        .collect();
    let mut frozen = false;
    for write in writes {
        match write {
            LifeWrite::Row(row) => activity::save_life(tx, row),
            LifeWrite::Needs { values, at, frozen: ms } => activity::save_needs(tx, world, &KEYS, values, *at)
                .and_then(|()| crate::timers::freeze(tx, world, *ms))
                .map(|moved| frozen |= moved),
            LifeWrite::Leftover { id, reason } => activity::add_leftover(tx, world, *id, reason),
            LifeWrite::Book(shelved) => crate::books::save(tx, world, shelved),
            LifeWrite::Screening(w) => crate::cinema::save(tx, world, w),
            LifeWrite::Look(look) => crate::wardrobe::choose(tx, world, look, now_ms()).map_err(|_| rusqlite::Error::InvalidQuery),
            LifeWrite::Dry(dry) => crate::swimwear::keep_dry(tx, world, dry.as_deref(), now_ms()),
            LifeWrite::Errand(row) => activity::save_errand(tx, world, row),
            LifeWrite::Resume(r) => crate::chores::set_resume(tx, world, r),
            LifeWrite::Work(work) => crate::hobby::save(tx, world, work),
            LifeWrite::Garden(garden) => crate::greenhouse::save(tx, world, garden, now),
            LifeWrite::Drunk(drunk) => drunk.save(tx, world),
            LifeWrite::Chore(_) | LifeWrite::Worked { .. } | LifeWrite::Began(_) => Ok(()),
        }?;
    }
    Ok(match crate::chores::apply_kept(tx, world, &chores, now)? {
        None if frozen => Some(crate::chores::load(tx, world)?),
        kept => kept,
    })
}

impl App {
    pub fn life_apply(&self, world: i64, writes: Vec<LifeWrite>) {
        let offset_ms = self.body.guard().get(&world).map_or(0, |st| st.life.offset_ms);
        for event in self.life_events(world, writes, offset_ms) {
            self.emit(world, event);
        }
    }

    pub(crate) fn life_events(&self, world: i64, writes: Vec<LifeWrite>, offset_ms: i64) -> Vec<crate::protocol::ServerEvent> {
        let now = self.chores_now();
        let db = self.db();
        let saved = db.unchecked_transaction().and_then(|tx| {
            let kept = store_life(&tx, world, &writes, now)?;
            tx.commit()?;
            Ok(kept)
        });
        drop(db);
        match saved {
            Ok(Some(states)) => vec![
                crate::protocol::ServerEvent::Chores(crate::chores::view(&states)),
                crate::protocol::ServerEvent::Station(crate::station::kept_at(&states, now, offset_ms)),
            ],
            Ok(None) => Vec::new(),
            Err(_) => {
                self.metrics.store_failed("life_write");
                self.note(
                    "life_write_failed",
                    &[("world", Field::Num(world)), ("writes", Field::Num(writes.len() as i64))],
                );
                Vec::new()
            }
        }
    }

    pub fn chores_now(&self) -> i64 {
        now_ms() + self.clock_skew.load(Ordering::SeqCst)
    }

    pub fn chores_of(&self, world: i64) -> crate::protocol::ChoresView {
        crate::chores::load(&self.db(), world).map(|s| crate::chores::view(&s)).unwrap_or_default()
    }

    pub fn life_settings_of(&self, world: i64) -> LifeSettings {
        life_settings(&self.db(), world, &self.rules).unwrap_or_else(|_| LifeSettings::defaults(&self.rules))
    }

    pub(crate) fn life_ensure(self: &Arc<Self>, world: i64) {
        let loaded = self.body.guard().get(&world).is_some_and(|st| st.life.loaded);
        if loaded {
            return;
        }
        let (settings, stored, drinks, drunk, shelf, worked, watched, works, garden, go_level) = {
            let lock = self.db();
            let tx = lock.unchecked_transaction().ok();
            let db: &Connection = tx.as_deref().unwrap_or(&lock);
            let garden = crate::greenhouse::load(db, world, self.chores_now()).unwrap_or_default();
            let shelf = crate::books::load(db, world).unwrap_or_default();
            let watched = crate::cinema::load(db, world).unwrap_or_default();
            let works = crate::hobby::load(db, world).unwrap_or_default();
            let worked = crate::chores::load(db, world).map(|s| crate::chores::worked_of(&s)).unwrap_or_default();
            let since = now_ms() - crate::rules::DRUNK_RECALL_MS as i64;
            let drinks = activity::drinks(db, world, &crate::rules::ALCOHOL_KINDS, since).unwrap_or_default();
            let drunk = crate::drunk::Drunk::stored(db, world).ok().flatten();
            let settings = life_settings(db, world, &self.rules).unwrap_or_else(|_| LifeSettings::defaults(&self.rules));
            let go_level = crate::minigames::level::earlier(db, world, crate::minigames::GameKind::Go, i64::MAX)
                .ok()
                .flatten();
            let rows = activity::load_needs(db, world).unwrap_or_default();
            let stored = (rows.len() == COUNT).then(|| {
                let mut values = [0.0; COUNT];
                let mut at = 0;
                for (key, value, when) in rows {
                    if let Some(n) = needs::index(&key) {
                        values[n] = value;
                        at = at.max(when);
                    }
                }
                Needs { values, at }
            });
            if let Some(tx) = tx {
                self.kept("life_load", tx.commit());
            }
            (settings, stored, drinks, drunk, shelf, worked, watched, works, garden, go_level)
        };
        let ids = Arc::clone(&self.life_ids);
        let look = self.look_of(world);
        let dry = crate::swimwear::dry_of(&self.db(), world).ok().flatten();
        let castle = crate::plaj::stored_castle(&self.db(), world).ok().flatten();
        let bearded = crate::wardrobe::has_facial_hair(&look);
        let held = self.held_life_clock();
        self.with_stage(world, |st, _| {
            st.life.bearded = bearded;
            st.life.look = Some(look);
            st.life.dry = dry;
            st.life.held = held;
            if !st.life.loaded {
                st.life_load(world, ids, settings, stored, now_ms());
                match drunk {
                    Some(d) => st.life_drunk(d),
                    None => st.life_drinks(&drinks),
                }
                st.life_books(shelf);
                st.life_works(works);
                st.life_garden(garden);
                st.life_screenings(watched);
                st.life_chores(worked);
                st.life_go_level(go_level);
                let built = crate::plaj::castle_from(castle.as_ref(), st.castle_enter_ms());
                st.life_castle(built);
            }
        });
    }

    pub fn life_go_level_refresh(self: &Arc<Self>, world: i64) {
        let level = crate::minigames::level::earlier(&self.db(), world, crate::minigames::GameKind::Go, i64::MAX)
            .ok()
            .flatten();
        self.with_stage(world, |st, _| st.life_go_level(level));
    }

    pub fn bearded(&self, world: i64) -> bool {
        crate::wardrobe::has_facial_hair(&self.look_of(world))
    }

    pub(crate) fn holder_of(&self, world: i64) -> (Option<String>, Vec<String>) {
        let running = store::running_jobs(&self.db(), world).unwrap_or_default();
        let holder = running.iter().find(|j| j.embodied == Body::Agent).map(|j| j.id.clone());
        (holder, running.into_iter().map(|j| j.id).collect())
    }

    /// Sends idle robots to chores by themselves, through the hand-off the engram makes (`Stage::hand_on_its_own`):
    /// first back to every chore a robot was doing when the server stopped, for the same asker; then to every chore
    /// that has stood at build-up 3 for `AUTO_ROBOT_MS` with nobody on it. With no robot idle it waits for the next
    /// look; a chore the engram is on or has queued is left to it. Runs only while the world is open, day and night.
    pub fn chores_auto(self: &Arc<Self>, world: i64) {
        if !self.is_open(world) {
            return;
        }
        self.life_ensure(world);
        let now = self.chores_now();
        let read = || {
            let db = self.db();
            match (crate::chores::load(&db, world), crate::chores::resumes(&db, world)) {
                (Ok(states), Ok(resumes)) => Some((states, resumes)),
                _ => None,
            }
        };
        let Some((states, resumes)) = read() else { return };
        if resumes.is_empty() && crate::chores::takeovers(&states, now).is_empty() {
            return;
        }
        let hold = self.holding(world);
        let (cleared, resumed, taken) = self.with_stage(world, |st, out| {
            use crate::body::chores::OnItsOwn;
            // The chores are read again under the stage: a robot that finished one since the read above cleared it in
            // the same lock, and the stale read would send a second robot to a chore already done.
            let Some((states, resumes)) = read() else {
                return (Vec::new(), Vec::new(), Vec::new());
            };
            let due = crate::chores::due(&states, now);
            let takeovers = crate::chores::takeovers(&states, now);
            let at = now_ms();
            let (mut cleared, mut resumed, mut taken) = (Vec::new(), Vec::new(), Vec::new());
            for r in &resumes {
                if !due.iter().any(|d| d.chore.id == r.chore) {
                    cleared.push(r.chore);
                    continue;
                }
                match st.hand_on_its_own(r.chore, r.job.as_deref(), &r.source, at, hold, out) {
                    OnItsOwn::Sent => {
                        cleared.push(r.chore);
                        resumed.push(r.clone());
                    }
                    OnItsOwn::Taken => cleared.push(r.chore),
                    OnItsOwn::NoRobot => {}
                }
            }
            for t in &takeovers {
                if st.hand_on_its_own(t.chore.id, None, crate::rules::chores::AUTO_SOURCE, at, hold, out) == OnItsOwn::Sent {
                    taken.push(*t);
                }
            }
            (cleared, resumed, taken)
        });
        {
            let db = self.db();
            for chore in &cleared {
                self.kept("chore_resume", crate::chores::clear_resume(&db, world, chore));
            }
        }
        for r in &resumed {
            self.note(
                "chore_resumed",
                &[("world", Field::Num(world)), ("chore", Field::Word(r.chore)), ("source", Field::Id(&r.source))],
            );
        }
        for t in &taken {
            self.note(
                "chore_auto_robot",
                &[
                    ("world", Field::Num(world)),
                    ("chore", Field::Word(t.chore.id)),
                    ("waited_ms", Field::Num(t.worst_ms)),
                ],
            );
        }
    }

    pub fn life_tick_all(self: &Arc<Self>) {
        for world in self.life_worlds() {
            self.life_tick_world(world);
        }
    }

    pub fn life_stopped(self: &Arc<Self>, world: i64) {
        if !self.has_stage(world) {
            return;
        }
        self.with_stage(world, |st, out| {
            st.life_stop(now_ms(), out);
        });
    }

    async fn song_book(self: &Arc<Self>, world: i64, titles: &[Option<String>]) -> crate::karaoke::Book {
        let book = self.body.guard().get(&world).map(|st| st.life.songs.clone()).unwrap_or_default();
        let missing = book.songs.is_empty() || titles.iter().flatten().any(|t| crate::karaoke::named(&book, t).is_none());
        if !missing {
            return book;
        }
        let Some((base, key)) = self.reach_world(world) else { return book };
        let songs = crate::karaoke::fetch(&self.http, &base, &key, self.rules.upstream_json_bytes).await;
        let now = now_ms();
        let mut guard = self.body.guard();
        match guard.get_mut(&world) {
            Some(st) => {
                st.set_songs(songs, now);
                st.life.songs.clone()
            }
            None => book,
        }
    }

    fn songs_due(self: &Arc<Self>, world: i64, now: i64) {
        let due = self.body.guard().get_mut(&world).is_some_and(|st| {
            let due = st.life.loaded && st.life.songs.stale(now);
            if due {
                st.life.songs.asking = true;
            }
            due
        });
        if !due {
            return;
        }
        let reach = self.reach_world(world).filter(|_| tokio::runtime::Handle::try_current().is_ok());
        let Some((base, key)) = reach else {
            if let Some(st) = self.body.guard().get_mut(&world) {
                st.set_songs(None, now);
            }
            return;
        };
        let app = Arc::clone(self);
        crate::app::spawn_off(async move {
            let songs = crate::karaoke::fetch(&app.http, &base, &key, app.rules.upstream_json_bytes).await;
            if let Some(st) = app.body.guard().get_mut(&world) {
                st.set_songs(songs, now_ms());
            }
        });
    }

    /// Reads the engram's drawings from BlackShard (read-only) when the last read is a few minutes old, for the
    /// gallery's drawings wall (galeri.rs). BlackShard out of reach hangs nothing, as the screen shows its card then.
    fn drawings_due(self: &Arc<Self>, world: i64, now: i64) {
        let due = self.body.guard().get_mut(&world).is_some_and(|st| {
            let due = st.life.loaded && st.life.hung.stale(now);
            if due {
                st.life.hung.asking = true;
            }
            due
        });
        if !due {
            return;
        }
        let reach = self.reach_world(world).filter(|_| tokio::runtime::Handle::try_current().is_ok());
        let Some((base, key)) = reach else {
            if let Some(st) = self.body.guard().get_mut(&world) {
                st.set_hung(None, now);
            }
            return;
        };
        let app = Arc::clone(self);
        crate::app::spawn_off(async move {
            let ids = crate::galeri::fetch(&app.http, &base, &key, app.rules.upstream_json_bytes).await;
            if let Some(st) = app.body.guard().get_mut(&world) {
                st.set_hung(ids, now_ms());
            }
        });
    }

    pub fn life_tick_world(self: &Arc<Self>, world: i64) {
        self.forget_keyed(world);
        let Some(row) = store::world(&self.db(), world).ok().flatten() else { return };
        self.life_ensure(world);
        let open = self.is_open(world);
        if open {
            self.songs_due(world, now_ms());
            self.drawings_due(world, now_ms());
        }
        let visible = self.screens(world).1 > 0;
        let alive = self.link(row.connection_id).is_some_and(|l| l.alive);
        let (holder, running) = self.holder_of(world);
        let skew = self.clock_skew.load(Ordering::SeqCst);
        let offset_ms = crate::continuity::offset_ms(crate::continuity::time_zone(&self.db(), world).ok().flatten(), chrono::Utc::now());
        let now = now_ms();
        let stale = self.body.guard().get(&world).is_none_or(|st| st.tv_news_stale(now));
        if stale {
            let news = crate::tv::headlines(&self.db(), world, now);
            if let Ok(news) = news {
                if let Some(st) = self.body.guard().get_mut(&world) {
                    st.set_tv_news(news, now);
                }
            }
        }
        let look = self.look_of(world);
        let bearded = crate::wardrobe::has_facial_hair(&look);
        let held = self.held_life_clock();
        crate::mops::warm();
        let due = self.body.guard().get(&world).is_none_or(|st| st.mops.quiet_due(open, now));
        let quiet = due.then(|| open && self.is_quiet_now(world));
        self.with_stage(world, |st, out| {
            if let Some(q) = quiet {
                st.mops.set_quiet(q, open, now);
            }
            st.life.bearded = bearded;
            st.life.look = Some(look);
            st.life.held = held;
            st.life_tick(
                &Tick {
                    now: now_ms(),
                    skew,
                    open,
                    hold: open && visible,
                    visible,
                    alive,
                    holder: holder.as_deref(),
                    running_jobs: &running,
                    offset_ms,
                },
                out,
            )
        });
        let every = i64::try_from(self.rules.chore_auto_every_ms).unwrap_or(i64::MAX);
        let auto = open
            && self.body.guard().get_mut(&world).is_some_and(|st| {
                let due = st.life.auto_at.is_none_or(|at| now >= at);
                if due {
                    st.life.auto_at = Some(now.saturating_add(every));
                }
                due
            });
        if auto {
            self.chores_auto(world);
        }
        let rounds = self.body.guard().get_mut(&world).map(|st| st.mops.take_rounds()).unwrap_or_default();
        for r in rounds {
            self.note(
                "mop_round",
                &[
                    ("world", Field::Num(world)),
                    ("robot", Field::Num(r.robot as i64 + 1)),
                    ("tasks", Field::Num(r.tasks as i64)),
                    ("quiet", Field::Num(i64::from(r.quiet))),
                    ("rooms", Field::Word(r.rooms.first().copied().unwrap_or(""))),
                ],
            );
        }
    }

    pub fn set_life_settings(self: &Arc<Self>, world: i64, settings: LifeSettings) -> Result<(), Code> {
        save_life_settings(&self.db(), world, &settings).map_err(|_| Code::Storage)?;
        self.life_ensure(world);
        self.with_stage(world, |st, out| st.life_settings(settings, now_ms(), out));
        Ok(())
    }

    pub fn need_values(self: &Arc<Self>, world: i64) -> ([f64; COUNT], bool) {
        self.life_ensure(world);
        let stages = self.body.guard();
        match stages.get(&world) {
            Some(st) => (st.life_values(now_ms()), st.life.open),
            None => ([self.rules.need_full as f64; COUNT], false),
        }
    }

    pub fn person_life(self: &Arc<Self>, world: i64) -> (Vec<NeedSetting>, bool, LifeSettings, LifeLimits) {
        let s = self.life_settings_of(world);
        let (values, open) = self.need_values(world);
        let minute = 60_000u64;
        let needs = KEYS
            .iter()
            .enumerate()
            .map(|(n, k)| NeedSetting {
                need: k.to_string(),
                minutes: s.decay_ms[n] / minute,
                value: (values[n] * 10.0).round() / 10.0,
            })
            .collect();
        let limits = LifeLimits {
            minutes_min: self.rules.decay_min_ms / minute,
            minutes_max: self.rules.decay_max_ms / minute,
            forced_below_max: self.rules.forced_below_max,
            gap_min: self.rules.leisure_gap_floor_ms / minute,
            gap_max: self.rules.leisure_gap_ceiling_ms / minute,
        };
        (needs, open, s, limits)
    }

    pub fn life_wake_allowed(&self, world: i64) -> bool {
        !self.body.guard().get(&world).is_some_and(|st| st.life_busy())
    }

    pub fn life_told(&self, world: i64, told: &crate::note::Told) {
        let db = self.db();
        self.kept("life_told", activity::mark_noted(&db, &told.activities));
        self.kept("life_told", activity::tell_leftovers(&db, world, &told.leftovers));
    }

    pub fn here_note(&self, world: i64) -> NoteLines {
        let now = now_ms();
        let (mut seen, loaded, engram_tv) = {
            let stages = self.body.guard();
            let loaded = stages.get(&world).is_some_and(|st| st.life.loaded);
            let tv = stages.get(&world).and_then(|st| st.agent_tv());
            (crate::body::here::seen_in(&stages, world, now), loaded, tv)
        };
        if !loaded {
            seen.drunk = self.stored_drunk(world, self.held_life_clock().unwrap_or(now) + self.clock_skew.load(Ordering::SeqCst));
            seen.books = crate::books::load(&self.db(), world).unwrap_or_default();
            seen.screenings = crate::cinema::load(&self.db(), world).unwrap_or_default();
            seen.garden_at = self.chores_now();
            seen.garden = crate::greenhouse::load(&self.db(), world, seen.garden_at).unwrap_or_default();
        }
        let chores = crate::chores::load(&self.db(), world).unwrap_or_else(|_| crate::chores::fresh(0));
        seen.chores = crate::chores::due(&chores, self.chores_now());
        let told_from = now - crate::rules::chores::AUTO_TOLD_MS as i64;
        seen.taken = crate::chores::taken(&self.db(), world, told_from).unwrap_or_default();
        let mut lines = crate::here::lines(&seen, &self.look_of(world), &self.calendar_from(world, &chores), &self.rules);
        // The person's own body in the world: one fact line after where the engram is (presence.rs).
        if let Some(owner) = self.presence_of(world) {
            for (all, lang) in [(&mut lines.tr, Lang::Tr), (&mut lines.en, Lang::En)] {
                let name = self.person_label(world, lang).0;
                let line = crate::here::owner_line(&owner, &name, Some(seen.at), engram_tv, now, lang, &self.rules);
                all.insert(all.len().min(2), line);
            }
        }
        lines
    }

    fn stored_drunk(&self, world: i64, now: i64) -> u64 {
        if let Ok(Some(d)) = crate::drunk::Drunk::stored(&self.db(), world) {
            return d.level_at(now, &self.rules);
        }
        let since = now - crate::rules::DRUNK_RECALL_MS as i64;
        let drinks = activity::drinks(&self.db(), world, &crate::rules::ALCOHOL_KINDS, since).unwrap_or_default();
        crate::drunk::Drunk::of_drinks(&drinks, &self.rules).level_at(now, &self.rules)
    }

    pub fn life_note(&self, world: i64, job_id: &str, kind: JobKind) -> (NoteLines, crate::note::Told) {
        if !crate::note::wants_note(kind) {
            return (NoteLines::default(), crate::note::Told::default());
        }
        let (values, awaited) = {
            let stages = self.body.guard();
            match stages.get(&world) {
                Some(st) => (
                    st.life.open.then(|| st.life_values(now_ms())),
                    st.life_awaited(job_id).map(|a| Told {
                        kind: a.kind.name.to_string(),
                        status: "running".to_string(),
                        forced: a.forced,
                        engine: a.engine,
                        ran_ms: 0,
                        reason: None,
                        variant: a.variant.map(str::to_string),
                        shown: None,
                        book: a.book.as_ref().map(crate::books::Reading::stored),
                        copy: a.copy.map(|c| c.id.clone()),
                    }),
                ),
                None => (None, None),
            }
        };
        let db = self.db();
        let untold = activity::untold(&db, world).unwrap_or_default();
        let interrupted = untold.iter().rev().find(|d| d.cut_by.as_deref() == Some(job_id)).map(told_of).or(awaited);
        let since: Vec<Told> = untold.iter().filter(|d| d.cut_by.as_deref() != Some(job_id)).map(told_of).collect();
        let ids: Vec<i64> = untold.iter().map(|d| d.id).collect();
        let found = activity::leftovers(&db, world).unwrap_or_default();
        let leftovers: Vec<Told> = found.iter().map(told_of).collect();
        let left_ids: Vec<i64> = found.iter().map(|d| d.id).collect();
        drop(db);
        let lines = life::note_lines(
            &NoteFacts {
                needs: values,
                since,
                interrupted,
                leftovers,
            },
            &self.rules,
        );
        (
            lines,
            crate::note::Told {
                activities: ids,
                leftovers: left_ids,
            },
        )
    }

    #[cfg(test)]
    pub fn set_need(self: &Arc<Self>, world: i64, need: &str, value: f64) {
        self.life_ensure(world);
        let Some(n) = needs::index(need) else { return };
        self.with_stage(world, |st, out| st.life_set_need(n, value, now_ms(), out));
    }

    pub fn advance_clock(&self, ms: i64) {
        self.clock_skew.fetch_add(ms, Ordering::SeqCst);
    }

    pub fn hold_life_clock(&self) {
        let at = now_ms();
        *crate::app::lock(&self.life_clock_held) = Some(at);
        for st in self.body.guard().values_mut() {
            st.life.held = Some(at);
        }
    }

    fn held_life_clock(&self) -> Option<i64> {
        *crate::app::lock(&self.life_clock_held)
    }

    pub(crate) async fn caller(self: &Arc<Self>, connection_id: i64, meta: Option<&Value>) -> Result<JobRow, Code> {
        let wire = caller_job(meta).ok_or(Code::WorldNotOpen)?;
        self.robot_revive(connection_id, &wire).map_err(|_| Code::Storage)?;
        let job = self.ensure_job(connection_id, &wire).map_err(|_| Code::Storage)?.ok_or(Code::WorldNotOpen)?;
        Ok(job)
    }

    fn world_tool_row(&self, job: &JobRow, call_id: &str, tool: &str, args: &Value, status: &'static str) -> bool {
        if UNLOGGED_TOOLS.contains(&tool) {
            return false;
        }
        let started = store::start_activity(
            &self.db(),
            &store::NewActivity {
                world_id: job.world_id,
                job_id: &job.id,
                call_id,
                name: tool,
                item: None,
                actor: if job.kind == JobKind::Helper { "robot" } else { crate::rules::AGENT },
                source: job.kind.as_str(),
                input: &args.to_string(),
                status,
            },
        );
        let started = self.kept("world_tool_row", started).unwrap_or(false);
        self.emit_step(&job.id, call_id);
        started
    }

    pub async fn world_tool(self: &Arc<Self>, connection_id: i64, tool: &str, args: &Value, meta: Option<&Value>) -> Option<CallToolResult> {
        if !WORLD_TOOLS.contains(&tool) {
            return None;
        }
        let lang = self.lang(connection_id);
        let job = match self.caller(connection_id, meta).await {
            Ok(job) => job,
            Err(code) => return Some(refused(code, lang)),
        };
        self.note("world_tool", &[("job", Field::Id(&job.id)), ("connection", Field::Num(connection_id))]);
        let call_id = format!("{tool}-{}", uuid::Uuid::new_v4().simple());
        if self.late_call(&job) {
            self.world_tool_row(&job, &call_id, tool, args, crate::rules::STOPPED_STEP);
            return Some(refused(Code::PersonStopped, lang));
        }
        let logged = self.world_tool_row(&job, &call_id, tool, args, "running");
        let found = match tool {
            LIVE => self.live(connection_id, args, meta).await,
            ACTIVITY => self.activity_call(connection_id, args, meta).await,
            CHAT_HISTORY => self.chat_history_call(connection_id, args, meta).await,
            WAKE_SETTINGS => self.wake_settings_call(connection_id, args, meta).await,
            _ => self.game_call(connection_id, args, meta).await,
        };
        let found = found.unwrap_or_else(|code| {
            self.body_shrug(job.world_id, &job.id);
            refused(code, lang)
        });
        if logged {
            let status = if found.is_error == Some(true) { "error" } else { "done" };
            let result = found
                .content
                .iter()
                .filter_map(|c| c.as_text().map(|t| t.text.as_str()))
                .collect::<Vec<_>>()
                .join("\n");
            self.kept("world_tool_row", store::end_activity(&self.db(), &job.id, &call_id, status, &result));
            self.emit_step(&job.id, &call_id);
        }
        Some(found)
    }

    async fn order_at_station(self: &Arc<Self>, job: &JobRow, robots: &[life::Kind]) -> Result<String, Code> {
        let world = job.world_id;
        let ready = self.with_stage(world, |st, _| {
            let fresh = robots.iter().filter(|k| !st.chore_taken(k.name)).count();
            st.idle_robots(now_ms()) >= fresh
        });
        if !ready {
            return Err(Code::LiveNoRobot);
        }
        let kind = crate::tools::item_of(crate::robots::AGENT_RUN).ok_or(Code::LiveStation)?;
        let rule = crate::tools::Rule::Item {
            kind,
            anim: crate::robots::AGENT_RUN.to_string(),
        };
        let call = format!("{LIVE}-order-{}", uuid::Uuid::new_v4());
        let waiting = self
            .body_tool(world, crate::rules::AGENT, &job.id, job.title.as_deref(), &call, &rule, true)
            .ok_or(Code::LiveStation)?;
        match waiting.await {
            Ok(crate::body::Reply::Run) => Ok(call),
            Ok(crate::body::Reply::Deny(code)) => Err(code),
            Err(_) => Err(Code::LiveStation),
        }
    }

    async fn live(self: &Arc<Self>, connection_id: i64, args: &Value, meta: Option<&Value>) -> Result<CallToolResult, Code> {
        let job = self.caller(connection_id, meta).await?;
        if job.kind == JobKind::Helper {
            return Err(Code::LiveRobot);
        }
        if !self.is_open(job.world_id) {
            return Err(Code::WorldNotOpen);
        }
        let world = job.world_id;
        let at = self.actor_position(world, crate::rules::AGENT).and_then(crate::places::of_point);
        let (mut asked, stop) = match parse_requests_at(args, &self.rules, at) {
            Err(Code::PlaceAmbiguous) => return Ok(refused_with(crate::places::ambiguity(args, at, self.lang(connection_id)))),
            other => other?,
        };
        let robots = robot_chores(args);
        let first = parse_now(args)?;
        allowed(&asked, self.bearded(world))?;
        if asked.iter().any(|r| r.kind.name == crate::rules::karaoke::KARAOKE) {
            let titles = songs_asked(args)?;
            self.life_ensure(world);
            let book = self.song_book(world, &titles).await;
            sing_requests(&mut asked, &titles, &book)?;
        }
        // One of the engram's own drawings is looked at only where one hangs (galeri.rs): with none on the wall, say so.
        if asked.iter().any(|r| r.kind.name == crate::galeri::DRAWING) {
            self.life_ensure(world);
            if !self.with_stage(world, |st, _| st.life.hung.any()) {
                return Err(Code::GaleriNoDrawings);
            }
        }
        self.dress_requests(world, &mut asked, &parse_wear(args)?)?;
        self.life_ensure(world);
        if asked.iter().any(|r| r.kind.name == crate::rules::games::GO) {
            self.life_go_level_refresh(world);
        }
        // A wake turn takes the body here, with its first `live` call (App::claim_body).
        let job = self.claim_body(&job).map_err(|_| Code::Storage)?;
        let hold = self.holding(world);
        let (holder, _) = self.holder_of(world);
        let embodied = job.embodied == Body::Agent;
        let source = job.kind.as_str();
        let order = if robots.is_empty() {
            None
        } else {
            Some(self.order_at_station(&job, &robots).await?)
        };
        let handed = self.with_stage(world, |st, out| {
            let now = now_ms();
            let ask = Ask {
                job: &job.id,
                source,
                embodied,
                asked: &asked,
                stop,
                now: first,
                holder: holder.as_deref(),
                hold,
            };
            if asked.iter().any(|r| r.variant.is_some_and(|v| !st.life.garden.in_basket(v))) {
                return Err(Code::LiveNotInBasket);
            }
            let mine: Vec<&str> = asked.iter().map(|r| r.kind.name).collect();
            let sent = st.hand_chores(&robots, &mine, &job.id, source, now, hold, out)?;
            let seat_left = (stop || first) && st.life.running.as_ref().is_some_and(|a| life::is_staged(a.kind.name));
            let (o, s, c) = st.life_request(&ask, now, out);
            Ok((o, s, c, st.life_values(now), sent, seat_left))
        });
        if handed.as_ref().is_ok_and(|h| h.5) {
            let _ = self.game_pause(world, crate::minigames::PauseBy::Engram, None);
        }
        if let Some(call) = &order {
            self.body_tool_end(world, &job.id, call, LIVE, if handed.is_ok() { "done" } else { "error" }, "");
        }
        let (outcomes, stopped, cut, values, sent, _) = handed?;
        let lang = self.lang(connection_id);
        let mut rows: Vec<Value> = outcomes.iter().zip(&asked).map(|(o, r)| self.outcome_json(o, r, lang)).collect();
        rows.extend(sent.iter().map(|h| {
            let mut row = json!({ "type": h.chore, "affects": life::affects(h.chore), "robot": true, "started": h.started });
            if !h.started {
                row["already"] = json!(true);
            }
            if let Some(w) = &h.work {
                work_json(&mut row, w, h.chore, lang);
            }
            row
        }));
        let (tr, en) = needs::sentences(&values, &self.rules);
        let told = match lang {
            Lang::Tr => tr,
            Lang::En => en,
        };
        let sentences: Vec<Value> = KEYS.iter().zip(told.iter()).map(|(k, t)| json!({ "need": k, "text": t })).collect();
        Ok(CallToolResult::structured(json!({
            "activities": rows,
            "stopped": stopped,
            "cut": cut,
            "needs": sentences,
        })))
    }

    fn dress_requests(&self, world: i64, asked: &mut [Request], wears: &[Option<crate::wardrobe::Wear>]) -> Result<(), Code> {
        if !asked.iter().any(|r| r.kind.name == life::WARDROBE) {
            return Ok(());
        }
        let mut look = self.look_of(world);
        let mut rng = life::Seeded::slot(self.rules.life_seed, world, now_ms());
        let mut roll = |n: usize| rng.below(n);
        for (r, w) in asked.iter_mut().zip(wears.iter().chain(std::iter::repeat(&None))) {
            if r.kind.name != life::WARDROBE {
                continue;
            }
            let next = match w {
                Some(w) => crate::wardrobe::wear(&look, w, &mut roll).map_err(|_| Code::LiveWear)?,
                None => crate::wardrobe::choose_for(&look, &mut roll),
            };
            r.wear = Some(Box::new(crate::wardrobe::dressing(&look, &next)));
            look = next;
        }
        Ok(())
    }

    fn outcome_json(&self, o: &Outcome, asked: &Request, lang: Lang) -> Value {
        let mut row = json!({
            "id": o.id,
            "type": o.kind.name,
            "affects": life::affects(o.kind.name),
            "started": o.started,
            "queued": !o.started,
            "expected_end": o.expected_end.map(iso),
            "starts_after_this_job": o.after == After::JobEnds,
            "queued_behind": o.behind.as_ref().map(|b| json!({
                "type": b.kind.name,
                "item": b.item,
                "expected_end": b.expected_end.map(iso),
            })),
        });
        if let Some(b) = &o.book {
            row["book"] = book_json(&b.book, b.point());
        }
        if let Some(w) = &o.watch {
            row["watch"] = serde_json::to_value(w).unwrap_or_default();
        }
        if let Some(w) = &o.work {
            work_json(&mut row, w, o.kind.name, lang);
        }
        if let Some(opponent) = o.opponent {
            row["opponent"] = json!(opponent.map(|bay| crate::here::bay_name(bay, Lang::En)));
        }
        if let Some(d) = &asked.wear {
            let told = crate::wardrobe::describe(&d.look, lang);
            row["wear"] = json!(told.worn);
            row["hair"] = json!(told.hair);
            row["body"] = json!(told.body);
            row["skin"] = json!(told.skin);
            row["eyes"] = json!(told.eyes);
            row["beard"] = json!(told.beard);
        }
        row
    }

    pub fn activity_page(&self, world: i64, q: &ActivityQuery) -> Result<ActivityPage, Code> {
        let filter = activity::filter_of(q, &self.rules)?;
        activity::page(&self.db(), world, &filter, self.rules.preview_chars).map_err(|_| Code::Storage)
    }

    pub fn activity_record(&self, world: i64, id: i64) -> Result<ActivityRecord, Code> {
        activity::record(&self.db(), world, id)
            .map_err(|_| Code::Storage)?
            .ok_or(Code::ActivityNotFound)
    }

    pub fn activity_delete(&self, world: i64) -> Result<i64, Code> {
        activity::delete_all(&self.db(), world).map_err(|_| Code::Storage)
    }

    async fn activity_call(self: &Arc<Self>, connection_id: i64, args: &Value, meta: Option<&Value>) -> Result<CallToolResult, Code> {
        let job = self.caller(connection_id, meta).await?;
        if !self.is_open(job.world_id) {
            return Err(Code::WorldNotOpen);
        }
        let q: ActivityQuery = serde_json::from_value(args.clone()).map_err(|_| Code::ActivityBadInput)?;
        if let Some(id) = q.id {
            let r = self.activity_record(job.world_id, id)?;
            return Ok(CallToolResult::structured(record_json(&r)));
        }
        let page = self.activity_page(job.world_id, &q)?;
        Ok(CallToolResult::structured(json!({
            "total": page.total,
            "offset": page.offset,
            "next_offset": page.next_offset,
            "hidden_idle": page.hidden_idle,
            "activities": page.records.iter().map(record_json).collect::<Vec<_>>(),
        })))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::rules::RULES;

    #[test]
    fn read_takes_an_optional_book_with_a_title_an_author_and_a_listed_genre_and_the_book_means_nothing_elsewhere() {
        let ok = parse_requests(
            &json!({ "activities": [
                { "type": "read", "book": { "title": " «Suç ve Ceza» ", "author": "Fyodor Dostoyevski", "genre": "klasikler" } },
                { "type": "read" },
                { "type": "read", "book": { "genre": "manga" } },
                { "type": "coffee", "book": { "title": "x" } }
            ] }),
            &RULES,
        )
        .unwrap();
        assert_eq!(
            ok.0[0].book,
            Some(crate::books::Asked {
                title: Some("Suç ve Ceza".into()),
                author: Some("Fyodor Dostoyevski".into()),
                genre: Some("klasikler"),
            })
        );
        assert_eq!(ok.0[1].book, None);
        assert_eq!(ok.0[2].book.as_ref().and_then(|b| b.genre), Some("manga"));
        assert_eq!(ok.0[3].book, None);
        for bad in [
            json!({ "title": "x", "genre": "opera" }),
            json!({ "title": 4 }),
            json!({ "title": "   " }),
            json!({ "title": "a".repeat(crate::rules::books::TITLE_CHARS + 1) }),
            json!({ "author": "b".repeat(crate::rules::books::AUTHOR_CHARS + 1) }),
            json!("Suç ve Ceza"),
        ] {
            assert_eq!(
                parse_requests(&json!({ "activities": [{ "type": "read", "book": bad }] }), &RULES).err(),
                Some(Code::LiveBadInput),
                "{bad}"
            );
        }
        let live = &tools(&RULES, Lang::Tr)[0];
        let genres = live.input_schema["properties"]["activities"]["items"]["properties"]["book"]["properties"]["genre"]["enum"]
            .as_array()
            .unwrap()
            .len();
        assert_eq!(genres, 23);
        for lang in [Lang::Tr, Lang::En] {
            let said = say(Code::LiveDescription, lang);
            for g in crate::books::genre_ids() {
                assert!(said.contains(g), "{g}");
            }
        }
    }

    #[test]
    fn thirst_and_coffee_take_a_beverage_by_name_and_the_name_decides_where_it_is_made() {
        let (asked, _) = parse_requests(
            &json!({ "activities": [
                { "type": "drink", "beverage": "ayran" },
                { "type": "drink" },
                { "type": "coffee", "brew": "latte" },
                { "type": "drink", "beverage": "latte" },
                { "type": "coffee", "brew": "water" },
                { "type": "wine", "wine": "white_wine" },
                { "type": "eat", "beverage": "ayran" }
            ] }),
            &RULES,
        )
        .unwrap();
        let got: Vec<(&str, Option<&str>)> = asked.iter().map(|r| (r.kind.name, r.variant)).collect();
        assert_eq!(
            got,
            [
                ("drink", Some("ayran")),
                ("drink", None),
                ("coffee", Some("latte")),
                ("coffee", Some("latte")),
                ("drink", Some("water")),
                ("wine", Some("white_wine")),
                ("eat", None)
            ]
        );
        for bad in [
            json!({ "activities": [{ "type": "drink", "beverage": "ayrann" }] }),
            json!({ "activities": [{ "type": "drink", "beverage": 3 }] }),
            json!({ "activities": [{ "type": "coffee", "brew": "" }] }),
            json!({ "activities": [{ "type": "wine", "wine": "ayran" }] }),
        ] {
            assert_eq!(parse_requests(&bad, &RULES).err(), Some(Code::LiveBadInput), "{bad}");
        }
        let live = tools(&RULES, Lang::En).into_iter().find(|t| t.name == "live").unwrap();
        let props = &live.input_schema["properties"]["activities"]["items"]["properties"];
        let names = |key: &str| -> Vec<String> { props[key]["enum"].as_array().unwrap().iter().map(|v| v.as_str().unwrap().to_string()).collect() };
        let sorted = |mut v: Vec<String>| {
            v.sort();
            v
        };
        assert_eq!(sorted(names("beverage")), sorted(names("brew")));
        for b in crate::rules::beverages::COLD.iter().chain(crate::rules::beverages::HOT.iter()) {
            assert!(names("beverage").contains(&b.id.to_string()), "{}", b.id);
        }
        if crate::life::kind("bar").is_none() {
            assert_eq!(names("wine"), crate::rules::beverages::CORNER_WINES);
        }
        for lang in [Lang::Tr, Lang::En] {
            let said = say(Code::LiveDescription, lang);
            for id in names("beverage").iter().chain(names("wine").iter()) {
                assert!(said.contains(id.as_str()), "{lang:?} {id}");
            }
        }
    }

    #[test]
    fn tv_takes_a_known_channel_and_the_channel_means_nothing_elsewhere() {
        let ok = parse_requests(
            &json!({ "activities": [{ "type": "tv", "channel": "belgesel" }, { "type": "tv" }, { "type": "coffee", "channel": "spor" }] }),
            &RULES,
        )
        .unwrap();
        assert_eq!(ok.0[0].variant, Some("belgesel"));
        assert_eq!(ok.0[1].variant, None);
        assert_eq!(ok.0[2].variant, None);
        assert_eq!(
            parse_requests(&json!({ "activities": [{ "type": "tv", "channel": "kanal_yok" }] }), &RULES).err(),
            Some(Code::LiveBadInput)
        );
        assert_eq!(
            parse_requests(&json!({ "activities": [{ "type": "tv", "channel": 4 }] }), &RULES).err(),
            Some(Code::LiveBadInput)
        );
        let live = &tools(&RULES, Lang::Tr)[0];
        let channels = live.input_schema["properties"]["activities"]["items"]["properties"]["channel"]["enum"]
            .as_array()
            .unwrap()
            .len();
        assert_eq!(channels, crate::tv::ids().len());
    }

    #[test]
    fn a_nap_takes_five_to_thirty_minutes_and_none_given_means_the_default() {
        let ok = parse_requests(
            &json!({ "activities": [{ "type": "nap" }, { "type": "nap", "minutes": 5 }, { "type": "nap", "minutes": 30 }] }),
            &RULES,
        )
        .unwrap();
        assert_eq!(ok.0.iter().map(|r| r.minutes).collect::<Vec<_>>(), [None, Some(5), Some(30)]);
        assert!(ok.0.iter().all(|r| r.kind.name == crate::life::NAP));
        for minutes in [0, 4, 31, 60] {
            let bad = json!({ "activities": [{ "type": "nap", "minutes": minutes }] });
            assert_eq!(parse_requests(&bad, &RULES).err(), Some(Code::LiveBadInput), "{bad}");
        }
        assert_eq!(crate::life::planned_ms(crate::life::NAP, None, &RULES), 15 * 60_000);
        let (tr, en) = (say(Code::LiveDescription, Lang::Tr), say(Code::LiveDescription, Lang::En));
        let (lo, hi, def) = (RULES.nap_minutes_min, RULES.nap_minutes_max, RULES.nap_minutes);
        assert!(
            tr.contains(&format!("kestirmede ({lo}-{hi}, verilmezse {def})")) && tr.contains("Kestirme hiçbir ihtiyacı değiştirmez, uyku ihtiyacını da."),
            "{tr}"
        );
        assert!(
            en.contains(&format!("nap ({lo}-{hi}, {def} when not given)")) && en.contains("A nap changes no need, the sleep need included."),
            "{en}"
        );
        let tools = tools(&RULES, Lang::En);
        let live = tools.iter().find(|t| t.name == LIVE).unwrap();
        let types = live.input_schema["properties"]["activities"]["items"]["properties"]["type"]["enum"]
            .as_array()
            .unwrap();
        assert!(types.iter().any(|t| t == "nap"));
    }

    #[test]
    fn shave_and_beard_trim_are_refused_without_facial_hair_with_a_factual_line() {
        for kind in crate::rules::FACIAL_HAIR_KINDS {
            let (asked, _) = parse_requests(&json!({ "activities": [{ "type": "coffee" }, { "type": kind }] }), &RULES).unwrap();
            assert_eq!(allowed(&asked, false), Err(Code::LiveBadInput), "{kind}");
            assert_eq!(allowed(&asked, true), Ok(()), "{kind}");
        }
        let (plain, _) = parse_requests(&json!({ "activities": [{ "type": "face_wash" }, { "type": "makeup" }] }), &RULES).unwrap();
        assert_eq!(allowed(&plain, false), Ok(()));
        assert!(say(Code::LiveBadInput, Lang::Tr).contains("shave ve beard_trim yalnızca görünüşünde sakal, bıyık ya da kirli sakal varken geçerlidir."));
        assert!(say(Code::LiveBadInput, Lang::En).contains("shave and beard_trim only apply when your look has a beard, moustache or stubble."));
    }

    #[test]
    fn music_takes_a_genre_or_a_catalogue_track_by_name_and_leaves_the_pick_to_the_world_otherwise() {
        let t = crate::music::of_genre("jazz")[0];
        let ok = parse_requests(
            &json!({ "activities": [
                { "type": "music", "genre": "jazz" },
                { "type": "music", "track": t.title.to_lowercase() },
                { "type": "music", "track": t.id, "genre": "rock" },
                { "type": "music" },
                { "type": "music", "genre": null, "track": null }
            ] }),
            &RULES,
        )
        .unwrap();
        assert_eq!(
            ok.0.iter().map(|r| r.variant).collect::<Vec<_>>(),
            [Some("jazz"), Some(t.id.as_str()), Some(t.id.as_str()), None, None]
        );
        for bad in [
            json!({ "activities": [{ "type": "music", "genre": "polka" }] }),
            json!({ "activities": [{ "type": "music", "track": "a song nobody has" }] }),
            json!({ "activities": [{ "type": "music", "track": 7 }] }),
        ] {
            assert_eq!(parse_requests(&bad, &RULES).err(), Some(Code::LiveBadInput), "{bad}");
        }
        assert_eq!(
            parse_requests(&json!({ "activities": [{ "type": "coffee", "genre": "jazz" }] }), &RULES)
                .unwrap()
                .0[0]
                .variant,
            None
        );
    }

    #[test]
    fn the_live_tool_offers_the_music_catalogue_as_facts_in_both_languages() {
        for lang in [Lang::Tr, Lang::En] {
            let tools = tools(&RULES, lang);
            let live = tools.iter().find(|t| t.name == LIVE).unwrap();
            let props = &live.input_schema["properties"]["activities"]["items"]["properties"];
            let genres: Vec<&str> = props["genre"]["enum"].as_array().unwrap().iter().map(|g| g.as_str().unwrap()).collect();
            assert_eq!(genres, crate::music::genres().collect::<Vec<_>>());
            assert_eq!(props["genre"]["description"], lang.pick(MUSIC_GENRE_HINT));
            // The place is a word the registry resolves (places.rs), with every value named in its description.
            assert!(props["place"].get("enum").is_none());
            assert_eq!(props["place"]["description"], place_hint(lang));
            let catalogue = props["track"]["description"].as_str().unwrap();
            assert_eq!(catalogue, music_catalogue(lang));
            assert!(catalogue.starts_with(lang.pick(crate::text::MUSIC_HEAD)));
            for t in crate::music::player() {
                assert!(catalogue.contains(&format!("{} — {}", t.title, t.artist)), "{}", t.id);
            }
            for g in crate::music::genres() {
                assert!(catalogue.contains(&format!("{}: ", lang.pick(crate::text::music_genre(g)))), "{g}");
            }
            for t in crate::music::catalogue().tracks.iter().filter(|t| t.genre.is_none()) {
                assert!(!catalogue.contains(&format!("{} — {}", t.title, t.artist)), "{}", t.id);
            }
        }
    }

    #[test]
    fn live_takes_one_to_seven_known_activities_with_minutes_only_for_sleep_and_exercise() {
        let ok = parse_requests(&json!({ "activities": [{ "type": "sleep", "minutes": 20 }, { "type": "exercise", "minutes": 5, "exercise": "treadmill" }, { "type": "coffee", "minutes": 9 }] }), &RULES).unwrap();
        assert_eq!(ok.0.len(), 3);
        assert_eq!(ok.0[0].minutes, Some(20));
        assert_eq!(ok.0[1].variant, Some("treadmill"));
        assert_eq!(ok.0[2].minutes, None, "minutes mean nothing for a coffee");
        assert!(!ok.1);
        for bad in [
            json!({}),
            json!({ "activities": [] }),
            json!({ "activities": [{ "type": "siesta" }] }),
            json!({ "activities": [{ "type": "sleep", "minutes": 61 }] }),
            json!({ "activities": [{ "type": "sleep", "minutes": 0 }] }),
            json!({ "activities": [{ "type": "exercise", "minutes": 6 }] }),
            json!({ "activities": [{ "type": "exercise", "exercise": "yoga" }] }),
            json!({ "activities": vec![json!({ "type": "coffee" }); 8] }),
            json!({ "stop": "yes" }),
        ] {
            assert_eq!(parse_requests(&bad, &RULES).err(), Some(Code::LiveBadInput), "{bad}");
        }
        assert_eq!(parse_requests(&json!({ "stop": true }), &RULES).unwrap(), (Vec::new(), true));
        assert_eq!(
            parse_requests(&json!({ "activities": vec![json!({ "type": "coffee" }); 7] }), &RULES)
                .unwrap()
                .0
                .len(),
            7
        );
    }

    #[test]
    fn snack_and_fruit_take_an_optional_item_by_name_from_their_own_list_and_refuse_any_other() {
        let (asked, _) = parse_requests(
            &json!({ "activities": [
                { "type": "snack", "snack": "turkish_delight" },
                { "type": "fruit", "fruit": "banana" },
                { "type": "snack" },
                { "type": "coffee", "snack": "turkish_delight" }
            ] }),
            &RULES,
        )
        .unwrap();
        let variants: Vec<Option<&str>> = asked.iter().map(|r| r.variant).collect();
        assert_eq!(variants, [Some("turkish_delight"), Some("banana"), None, None]);
        for bad in [
            json!({ "activities": [{ "type": "snack", "snack": "banana" }] }),
            json!({ "activities": [{ "type": "fruit", "fruit": "potato_chips" }] }),
            json!({ "activities": [{ "type": "snack", "snack": "cake" }] }),
            json!({ "activities": [{ "type": "fruit", "fruit": 7 }] }),
        ] {
            assert_eq!(parse_requests(&bad, &RULES).err(), Some(Code::LiveBadInput), "{bad}");
        }
        for lang in Lang::ALL {
            let live = tools(&RULES, lang).into_iter().find(|t| t.name == LIVE).unwrap();
            let props = &live.input_schema["properties"]["activities"]["items"]["properties"];
            let names = |key: &str| {
                props[key]["enum"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|v| v.as_str().unwrap().to_string())
                    .collect::<Vec<_>>()
            };
            assert_eq!(names("snack"), crate::rules::snacks::ids(crate::rules::snacks::Menu::Snack));
            assert_eq!(names("fruit"), crate::rules::snacks::ids(crate::rules::snacks::Menu::Fruit));
            assert_eq!(names("exercise"), life::EXERCISES.iter().map(|(v, _)| v.to_string()).collect::<Vec<_>>());
            assert!(props["snack"].get("description").is_none() && props["fruit"].get("description").is_none());
        }
    }

    #[test]
    fn an_empty_song_book_refuses_only_karaoke_and_every_other_kind_goes_through() {
        let empty = crate::karaoke::Book::default();
        for kind in life::kinds() {
            let mut asked = [Request {
                kind,
                variant: None,
                minutes: None,
                book: None,
                wear: None,
                game: None,
                watch: None,
                place: None,
            }];
            let sung = sing_requests(&mut asked, &[None], &empty);
            if kind.name == crate::rules::karaoke::KARAOKE {
                assert_eq!(sung, Err(Code::KaraokeNoSong));
            } else {
                assert_eq!(sung, Ok(()), "{} is never stopped by the song book", kind.name);
            }
        }
        let (mut mixed, _) = parse_requests(&json!({ "activities": [{ "type": "coffee" }, { "type": "read" }] }), &RULES).unwrap();
        assert_eq!(sing_requests(&mut mixed, &[], &empty), Ok(()), "a request without karaoke never meets the gate");
    }

    #[test]
    fn the_bar_takes_an_optional_drink_by_name_and_refuses_one_it_does_not_pour() {
        let (asked, _) = parse_requests(&json!({ "activities": [{ "type": "bar", "drink": "negroni" }, { "type": "bar" }] }), &RULES).unwrap();
        assert_eq!(asked[0].variant, Some("negroni"));
        assert_eq!(asked[1].variant, None);
        assert_eq!(crate::life::affects("bar"), crate::rules::NONE_AFFECTED);
        for bad in [
            json!({ "activities": [{ "type": "bar", "drink": "water" }] }),
            json!({ "activities": [{ "type": "bar", "drink": 3 }] }),
        ] {
            assert_eq!(parse_requests(&bad, &RULES).err(), Some(Code::LiveBadInput), "{bad}");
        }
        let (other, _) = parse_requests(&json!({ "activities": [{ "type": "coffee", "drink": "negroni" }] }), &RULES).unwrap();
        assert_eq!(other[0].variant, None);
        let live = tools(&RULES, Lang::En).into_iter().find(|t| t.name == "live").unwrap();
        let drinks = live.input_schema["properties"]["activities"]["items"]["properties"]["drink"]["enum"]
            .as_array()
            .unwrap()
            .len();
        assert_eq!(drinks, crate::rules::bar::DRINKS.len());
    }

    #[test]
    fn the_live_tool_is_described_in_both_groups_and_carries_its_schema() {
        let all = tools(&RULES, Lang::Tr);
        let live = all.iter().find(|t| t.name == LIVE).unwrap();
        let description = live.description.as_deref().unwrap();
        assert_eq!(description, crate::text::text(Code::LiveDescription).tr);
        let english = tools(&RULES, Lang::En);
        assert_eq!(
            english.iter().find(|t| t.name == LIVE).unwrap().description.as_deref().unwrap(),
            crate::text::text(Code::LiveDescription).en
        );
        assert_eq!(english.len(), 4);
        assert_eq!(live.input_schema["properties"]["activities"]["maxItems"], 7);
        assert_eq!(
            live.input_schema["properties"]["activities"]["items"]["properties"]["type"]["enum"]
                .as_array()
                .unwrap()
                .len(),
            life::kinds().filter(|k| !life::is_staged(k.name)).count()
        );
        let activity = all.iter().find(|t| t.name == ACTIVITY).unwrap();
        assert_eq!(activity.input_schema["properties"]["limit"]["maximum"], 100);
    }

    #[test]
    fn need_fall_times_forced_line_and_pastime_gaps_are_checked_against_their_limits() {
        let base = LifeSettings::defaults(&RULES);
        let patch = |p: SettingsPatch| patch_life(base, &p, &RULES);
        let set = patch(SettingsPatch {
            need_minutes: Some(vec![NeedMinutes {
                need: "thirst".into(),
                minutes: 10,
            }]),
            forced_below: Some(24),
            leisure: Some(false),
            leisure_gap_min: Some(5),
            leisure_gap_max: Some(60),
            ..SettingsPatch::default()
        })
        .unwrap();
        assert_eq!(set.decay_ms[1], 600_000);
        assert_eq!((set.forced_below, set.leisure, set.gap_min_ms, set.gap_max_ms), (24, false, 300_000, 3_600_000));
        for bad in [
            SettingsPatch {
                need_minutes: Some(vec![NeedMinutes {
                    need: "thirst".into(),
                    minutes: 9,
                }]),
                ..SettingsPatch::default()
            },
            SettingsPatch {
                need_minutes: Some(vec![NeedMinutes {
                    need: "thirst".into(),
                    minutes: 7 * 24 * 60 + 1,
                }]),
                ..SettingsPatch::default()
            },
            SettingsPatch {
                need_minutes: Some(vec![NeedMinutes {
                    need: "joy".into(),
                    minutes: 60,
                }]),
                ..SettingsPatch::default()
            },
            SettingsPatch {
                forced_below: Some(25),
                ..SettingsPatch::default()
            },
            SettingsPatch {
                leisure_gap_min: Some(0),
                ..SettingsPatch::default()
            },
            SettingsPatch {
                leisure_gap_max: Some(61),
                ..SettingsPatch::default()
            },
            SettingsPatch {
                leisure_gap_min: Some(10),
                leisure_gap_max: Some(5),
                ..SettingsPatch::default()
            },
        ] {
            assert_eq!(patch(bad.clone()).err(), Some(Code::BadRequest), "{bad:?}");
        }
        assert_eq!(
            patch(SettingsPatch {
                forced_below: Some(0),
                ..SettingsPatch::default()
            })
            .unwrap()
            .forced_below,
            0,
            "zero turns it off"
        );
        let week = patch(SettingsPatch {
            need_minutes: Some(vec![NeedMinutes {
                need: "sleep".into(),
                minutes: 7 * 24 * 60,
            }]),
            ..SettingsPatch::default()
        });
        assert!(week.is_ok());
    }
}
