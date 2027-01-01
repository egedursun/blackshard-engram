use std::collections::HashMap;
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, Mutex};

use axum::extract::{Path as UrlPath, Query, State};
use axum::http::header::{CACHE_CONTROL, CONTENT_TYPE};
use axum::http::{StatusCode, Uri};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use engram_world_server::app::App;
use engram_world_server::fake::{Fake, FakeApproval, FakeFile, FakePicture, FakeRobot, FakeRun, FakeTool, Turn};
use engram_world_server::log::Sink;
use engram_world_server::rules::{Rules, DB_FILE, MCP_PATH, RULES};
use engram_world_server::vault::{random_bytes, Vault};
use engram_world_server::{db, http, startup};
use serde::Deserialize;
use serde_json::{json, Value};
use tokio::sync::Notify;

const PIXEL: [u8; 67] = [
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06,
    0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00, 0x05, 0x00, 0x01, 0x0d,
    0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
];

struct FileVault(PathBuf);

impl Vault for FileVault {
    fn master(&self) -> Result<Vec<u8>, String> {
        if let Ok(stored) = std::fs::read_to_string(&self.0) {
            return hex::decode(stored.trim()).map_err(|e| e.to_string());
        }
        let fresh = random_bytes(RULES.master_key_bytes);
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        let mut file = options.open(&self.0).map_err(|e| e.to_string())?;
        file.write_all(hex::encode(&fresh).as_bytes()).map_err(|e| e.to_string())?;
        Ok(fresh)
    }
}

#[derive(Default)]
struct Lines {
    all: Mutex<Vec<String>>,
    file: Mutex<Option<std::fs::File>>,
}

impl Sink for Lines {
    fn line(&self, text: String) {
        if let Some(file) = self.file.lock().unwrap().as_mut() {
            let _ = writeln!(file, "{text}");
        }
        self.all.lock().unwrap().push(text);
    }
}

#[derive(Clone)]
struct Control {
    app: Arc<App>,
    fake: Fake,
    lines: Arc<Lines>,
    gates: Arc<Mutex<HashMap<String, Arc<Notify>>>>,
    info: Value,
}

impl Control {
    fn gate(&self, name: &str) -> Arc<Notify> {
        Arc::clone(self.gates.lock().unwrap().entry(name.to_string()).or_insert_with(|| Arc::new(Notify::new())))
    }
}

#[derive(Deserialize)]
struct ToolSpec {
    name: String,
    #[serde(default)]
    input: Value,
    #[serde(default)]
    result: String,
}

#[derive(Deserialize)]
struct ApprovalSpec {
    tool: usize,
    state: String,
    gate: Option<String>,
    suggestion: Option<String>,
}

#[derive(Deserialize)]
struct RobotSpec {
    title: String,
    #[serde(default)]
    tools: Vec<ToolSpec>,
    #[serde(default)]
    report: String,
    tell: Option<String>,
    hold: Option<String>,
}

#[derive(Deserialize)]
struct RunSpec {
    run_id: String,
    #[serde(default)]
    wait: bool,
    robots: Vec<RobotSpec>,
}

#[derive(Deserialize)]
struct TurnSpec {
    #[serde(default)]
    answer: String,
    #[serde(default)]
    tools: Vec<ToolSpec>,
    #[serde(default)]
    approvals: Vec<ApprovalSpec>,
    hold: Option<String>,
    pause: Option<String>,
    #[serde(default)]
    image: Option<String>,
    run: Option<RunSpec>,
    #[serde(default)]
    ignore_stop: bool,
    #[serde(default)]
    progress: Vec<ProgressSpec>,
    progress_hold: Option<String>,
    #[serde(default)]
    pictures: Vec<PicturesSpec>,
    #[serde(default)]
    holds: Vec<HoldSpec>,
    #[serde(default)]
    made: Vec<MadeSpec>,
    stream_chars: Option<usize>,
    #[serde(default)]
    stream_ms: u64,
    #[serde(default)]
    game: bool,
}

#[derive(Deserialize)]
struct HoldSpec {
    tool: usize,
    gate: String,
}

#[derive(Deserialize)]
struct MadeSpec {
    name: String,
    mime: String,
    path: PathBuf,
}

#[derive(Deserialize)]
struct PictureSpec {
    data: String,
    #[serde(default)]
    mime: Option<String>,
    width: Option<i64>,
    height: Option<i64>,
}

#[derive(Deserialize)]
struct PicturesSpec {
    tool: usize,
    images: Vec<PictureSpec>,
}

fn pictures_of(specs: Vec<PicturesSpec>) -> Vec<(usize, Vec<FakePicture>)> {
    use base64::Engine;
    specs
        .into_iter()
        .map(|s| {
            let images = s
                .images
                .into_iter()
                .map(|p| FakePicture {
                    mime: p.mime.unwrap_or_else(|| "image/png".into()),
                    bytes: base64::engine::general_purpose::STANDARD
                        .decode(p.data.trim())
                        .unwrap_or_else(|_| PIXEL.to_vec()),
                    width: p.width,
                    height: p.height,
                })
                .collect();
            (s.tool, images)
        })
        .collect()
}

#[derive(Deserialize)]
struct ProgressSpec {
    stage: String,
    progress: f64,
}

fn tools_of(specs: Vec<ToolSpec>) -> Vec<FakeTool> {
    specs
        .into_iter()
        .map(|t| FakeTool {
            name: t.name,
            input: if t.input.is_null() { json!({}) } else { t.input },
            result: t.result,
        })
        .collect()
}

fn state_word(state: &str) -> &'static str {
    match state {
        "allowed" => "allowed",
        "cancelled" => "cancelled",
        _ => "denied",
    }
}

async fn turn(State(c): State<Control>, Json(spec): Json<TurnSpec>) -> Response {
    let run = spec.run.map(|r| FakeRun {
        run_id: r.run_id,
        wait: r.wait,
        robots: r
            .robots
            .into_iter()
            .map(|b| FakeRobot {
                title: b.title,
                tools: tools_of(b.tools),
                tell: b.tell,
                report: b.report,
                hold: b.hold.map(|g| c.gate(&g)),
                ..FakeRobot::default()
            })
            .collect(),
    });
    let files = spec
        .image
        .map(|label| {
            vec![FakeFile {
                ext: "png".into(),
                mime: "image/png".into(),
                label,
                bytes: PIXEL.to_vec(),
            }]
        })
        .unwrap_or_default();
    for made in spec.made {
        if let Ok(bytes) = std::fs::read(&made.path) {
            c.fake.keep_file(&made.name, &made.mime, bytes);
        }
    }
    let made = Turn {
        answer: spec.answer,
        tools: tools_of(spec.tools),
        approvals: spec
            .approvals
            .into_iter()
            .map(|a| FakeApproval {
                tool: a.tool,
                state: state_word(&a.state),
                gate: a.gate.map(|g| c.gate(&g)),
                suggestion: a.suggestion,
            })
            .collect(),
        hold: spec.hold.map(|g| c.gate(&g)),
        pause: spec.pause.map(|g| c.gate(&g)),
        files,
        run,
        ignore_stop: spec.ignore_stop,
        progress: spec.progress.into_iter().map(|p| (p.stage, p.progress)).collect(),
        progress_hold: spec.progress_hold.map(|g| c.gate(&g)),
        pictures: pictures_of(spec.pictures),
        holds: spec.holds.into_iter().map(|h| (h.tool, c.gate(&h.gate))).collect(),
        stream: spec.stream_chars.map(|n| (n, spec.stream_ms)),
        ..Turn::default()
    };
    if spec.game {
        c.fake.game_turn(made);
    } else {
        c.fake.turn(made);
    }
    Json(json!({ "queued": true })).into_response()
}

async fn release(State(c): State<Control>, UrlPath(name): UrlPath<String>) -> Response {
    c.gate(&name).notify_one();
    Json(json!({ "released": name })).into_response()
}

fn cell(value: rusqlite::types::ValueRef<'_>) -> Value {
    use rusqlite::types::ValueRef;
    match value {
        ValueRef::Null => Value::Null,
        ValueRef::Integer(n) => json!(n),
        ValueRef::Real(f) => json!(f),
        ValueRef::Text(t) => json!(String::from_utf8_lossy(t)),
        ValueRef::Blob(b) if b.starts_with(&[0x28, 0xb5, 0x2f, 0xfd]) => json!(engram_world_server::db::unpack(b)),
        ValueRef::Blob(b) => json!({ "bytes": b.len() }),
    }
}

fn select(app: &App, sql: &str) -> Result<Vec<Value>, String> {
    let lowered = sql.trim_start().to_ascii_lowercase();
    if !(lowered.starts_with("select") || lowered.starts_with("with")) {
        return Err("only SELECT".into());
    }
    let db = app.db();
    let mut statement = db.prepare(sql).map_err(|e| e.to_string())?;
    if !statement.readonly() {
        return Err("only read-only statements".into());
    }
    let names: Vec<String> = statement.column_names().into_iter().map(str::to_string).collect();
    let mut rows = statement.query([]).map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    while let Some(row) = rows.next().map_err(|e| e.to_string())? {
        let mut object = serde_json::Map::new();
        for (i, name) in names.iter().enumerate() {
            object.insert(name.clone(), row.get_ref(i).map(cell).unwrap_or(Value::Null));
        }
        out.push(Value::Object(object));
    }
    Ok(out)
}

async fn sql(State(c): State<Control>, Query(q): Query<HashMap<String, String>>) -> Response {
    match select(&c.app, q.get("q").map(String::as_str).unwrap_or("")) {
        Ok(rows) => Json(json!(rows)).into_response(),
        Err(e) => (StatusCode::BAD_REQUEST, Json(json!({ "error": e }))).into_response(),
    }
}

async fn world(State(c): State<Control>, UrlPath(id): UrlPath<i64>) -> Response {
    let (screens, visible) = c.app.screens(id);
    let (needs, needs_open) = c.app.need_values(id);
    let kinds = ["orb_cabinet", "hacker_station", "robot_station", "synthesizer_food"];
    let owners: serde_json::Map<String, Value> = kinds.iter().map(|k| ((*k).to_string(), json!(c.app.owners(id, k)))).collect();
    Json(json!({
        "open": c.app.is_open(id),
        "state": c.app.world_state(id),
        "screens": screens,
        "visible": visible,
        "agent": c.app.actor_position(id, "agent"),
        "outside": c.app.actor_position(id, "agent").is_some_and(engram_world_server::here::outside),
        "needs": needs,
        "needs_open": needs_open,
        "owners": owners,
    }))
    .into_response()
}

// Keeps a world's engram at home for the scenario's home-item steps (the obsidian table, the orb cabinet, the hacker
// station): outside, every station tool is used on the tablet where the engram stands, so a step that wants the
// house's item cannot have it out. No outing starts while it is on; one under way ends at the next pick.
async fn indoors(State(c): State<Control>, UrlPath(id): UrlPath<i64>, Json(spec): Json<Value>) -> Response {
    let on = spec["on"].as_bool().unwrap_or(true);
    if c.app.keep_indoors(id, on) {
        Json(json!({ "indoors": on })).into_response()
    } else {
        (StatusCode::NOT_FOUND, Json(json!({ "error": "no such world on stage" }))).into_response()
    }
}

async fn calls(State(c): State<Control>) -> Response {
    let calls: Vec<Value> = c
        .fake
        .calls()
        .into_iter()
        .map(|(tool, payload, answer)| json!({ "tool": tool, "payload": payload, "answer": answer }))
        .collect();
    let answers: Vec<Value> = c
        .fake
        .answers()
        .into_iter()
        .map(|(call_id, answer, at)| json!({ "call_id": call_id, "answer": answer, "at": at }))
        .collect();
    let chats: Vec<Value> = c.fake.chats().into_iter().map(|(body, job)| json!({ "body": body, "job": job })).collect();
    let world: Vec<Value> = c
        .fake
        .world_results()
        .into_iter()
        .map(|(tool, input, result, at)| json!({ "tool": tool, "input": input, "result": result, "at": at }))
        .collect();
    let questions: Vec<Value> = c
        .fake
        .questions_answered()
        .into_iter()
        .map(|(id, answer)| json!({ "id": id, "answer": answer }))
        .collect();
    Json(json!({ "calls": calls, "answers": answers, "chats": chats, "world_tools": world, "gone": c.fake.gone(), "ran": c.fake.ran(), "waiting_questions": c.fake.questions_waiting(), "answered_questions": questions })).into_response()
}

async fn logs(State(c): State<Control>) -> Response {
    let lines: Vec<Value> = c.lines.all.lock().unwrap().iter().filter_map(|l| serde_json::from_str(l).ok()).collect();
    Json(json!(lines)).into_response()
}

async fn about(State(c): State<Control>) -> Response {
    Json(c.info.clone()).into_response()
}

async fn seed(State(c): State<Control>, Json(spec): Json<Value>) -> Response {
    let owner = spec["owner"].as_str().unwrap_or("e2e-key").to_string();
    for job in spec["jobs"].as_array().cloned().unwrap_or_default() {
        c.fake.add_job(job["job"].clone(), job["output"].as_str().unwrap_or(""), &owner);
    }
    for run in spec["helpers"].as_array().cloned().unwrap_or_default() {
        c.fake.add_run(run["helper"].clone(), run["blocks"].clone(), &owner);
    }
    for (kind, list) in spec["made"].as_object().cloned().unwrap_or_default() {
        for mut item in list.as_array().cloned().unwrap_or_default() {
            if item.get("ownerKey").is_none() {
                item["ownerKey"] = json!(owner);
            }
            c.fake.add_made(&kind, item);
        }
    }
    for (name, text) in spec["files"].as_object().cloned().unwrap_or_default() {
        c.fake.add_file(&name, text.as_str().unwrap_or(""));
    }
    for file in spec["changed"].as_array().cloned().unwrap_or_default() {
        c.fake.changed_file(file["at"].as_i64().unwrap_or(0), file["path"].as_str().unwrap_or(""));
    }
    if !spec["specters"].is_null() {
        c.fake.set_specters(spec["specters"].clone());
    }
    if !spec["rules"].is_null() {
        c.fake.set_rules(spec["rules"].clone());
    }
    Json(json!({ "seeded": true })).into_response()
}

async fn engram(State(c): State<Control>, Json(spec): Json<Value>) -> Response {
    for person in spec["people"].as_array().cloned().unwrap_or_default() {
        let photo = person["photo"].as_bool().unwrap_or(false).then(Fake::portrait);
        c.fake
            .collective_person(person["id"].as_str().unwrap_or(""), person["name"].as_str().unwrap_or(""), photo.as_deref());
    }
    let (Some(chat), Some(peer), Some(name)) = (spec["chat"].as_str(), spec["peer"].as_str(), spec["name"].as_str()) else {
        return Json(json!({ "seeded": true })).into_response();
    };
    c.fake.engram_chat("e2e-key", chat, peer, name);
    let Some(text) = spec["text"].as_str() else {
        return Json(json!({ "chat": chat })).into_response();
    };
    let files: Vec<Value> = spec["files"]
        .as_array()
        .cloned()
        .unwrap_or_default()
        .iter()
        .map(|f| {
            let bytes = if f["portrait"].as_bool().unwrap_or(false) {
                Fake::portrait()
            } else {
                f["text"].as_str().unwrap_or("").as_bytes().to_vec()
            };
            c.fake.engram_file(
                chat,
                f["id"].as_str().unwrap_or(""),
                f["name"].as_str().unwrap_or(""),
                f["mime"].as_str().unwrap_or("application/octet-stream"),
                bytes,
            )
        })
        .collect();
    let offer = spec.get("offer").filter(|o| o.is_object()).cloned();
    let id = c.fake.engram_reply(chat, text, offer, files);
    let job = Fake::engram_job(chat, "e2e-key", Some("person-e2e"));
    let reaction = spec["reaction"].as_str().unwrap_or("").to_string();
    if let Err(e) = c.fake.job_start(&job).await {
        return (StatusCode::BAD_GATEWAY, e).into_response();
    }
    if !reaction.is_empty() {
        c.fake.engram_react(chat, &reaction);
    }
    if let Err(e) = c.fake.job_end(&job, "done", &reaction).await {
        return (StatusCode::BAD_GATEWAY, e).into_response();
    }
    Json(json!({ "chat": chat, "message": id })).into_response()
}

async fn room(State(c): State<Control>, Json(spec): Json<Value>) -> Response {
    let Some(chat) = spec["chat"].as_str() else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    if let Some(people) = spec["people"].as_array() {
        for p in people {
            let photo = p["photo"].as_bool().unwrap_or(false).then(Fake::portrait);
            c.fake
                .collective_person(p["peer"].as_str().unwrap_or(""), p["name"].as_str().unwrap_or(""), photo.as_deref());
        }
        let first = &people[0];
        c.fake.engram_chat(
            spec["key"].as_str().unwrap_or("e2e-key"),
            chat,
            first["peer"].as_str().unwrap_or(""),
            first["name"].as_str().unwrap_or(""),
        );
        let listed: Vec<Value> = people
            .iter()
            .map(|p| json!({ "peer": p["peer"], "name": p["name"], "conversation": p["conversation"], "specters": ["expert"], "names": p["names"], "priceMicro": p["priceMicro"].as_i64().unwrap_or(1_000_000), "removed": p["removed"].as_bool().unwrap_or(false), "joinedAt": 1 }))
            .collect();
        c.fake.engram_room(chat, spec["room"].as_str().unwrap_or(""), listed);
    }
    let mut asked = Vec::new();
    if let Some(ask) = spec.get("ask").filter(|a| a.is_object()) {
        let to: Vec<String> = ask["to"]
            .as_array()
            .cloned()
            .unwrap_or_default()
            .iter()
            .filter_map(|v| v.as_str().map(str::to_string))
            .collect();
        let refs: Vec<&str> = to.iter().map(String::as_str).collect();
        asked = c.fake.room_ask(chat, &refs, ask["text"].as_str().unwrap_or(""));
    }
    if let Some(reply) = spec.get("reply").filter(|r| r.is_object()) {
        c.fake.room_reply(
            chat,
            reply["peer"].as_str().unwrap_or(""),
            reply["text"].as_str().unwrap_or(""),
            Vec::new(),
            None,
        );
    }
    if let Some(peer) = spec["dropped"].as_str() {
        c.fake.room_dropped(chat, peer);
    }
    if let Some(failing) = spec["fail"].as_bool() {
        c.fake.fail_rooms(failing);
    }
    if spec["changed"].as_bool().unwrap_or(false) {
        c.fake.feed("resource.changed", Some(chat), json!({ "resource": "collective", "id": null }));
    }
    Json(json!({ "asked": asked })).into_response()
}

async fn chores(State(c): State<Control>, Json(spec): Json<Value>) -> Response {
    let world = spec["world"].as_i64().unwrap_or(1);
    let now = c.app.chores_now();
    let view = {
        let db = c.app.db();
        let mut states = match engram_world_server::chores::load(&db, world) {
            Ok(s) => s,
            Err(e) => return (StatusCode::BAD_REQUEST, Json(json!({ "error": e.to_string() }))).into_response(),
        };
        let mut which = Vec::new();
        for row in spec["chores"].as_array().cloned().unwrap_or_default() {
            let Some(n) = row["chore"].as_str().and_then(engram_world_server::chores::index) else {
                continue;
            };
            states[n] = engram_world_server::chores::State {
                tally: row["tally"].as_u64().unwrap_or(0) as u32,
                since: row["since_ago_ms"].as_i64().map(|ago| now - ago),
                done_at: now - row["done_ago_ms"].as_i64().unwrap_or(0),
                worked_ms: row["worked_ms"].as_u64().unwrap_or(0),
                began: None,
                late_since: None,
                worst_since: None,
            };
            which.push(n);
        }
        if let Err(e) = engram_world_server::chores::save(&db, world, &states, &which) {
            return (StatusCode::BAD_REQUEST, Json(json!({ "error": e.to_string() }))).into_response();
        }
        engram_world_server::chores::view(&states)
    };
    c.app.emit(world, engram_world_server::protocol::ServerEvent::Chores(view.clone()));
    Json(json!(view)).into_response()
}

async fn silence(State(c): State<Control>, Query(q): Query<HashMap<String, String>>) -> Response {
    let on = q.get("on").is_some_and(|v| v == "1" || v == "true");
    c.fake.silence_models(on);
    Json(json!({ "silent": on })).into_response()
}

async fn blackshard(State(c): State<Control>, Query(q): Query<HashMap<String, String>>) -> Response {
    let connection = c.info["connection_id"].as_i64().unwrap_or_default();
    let state = q.get("state").map(String::as_str).unwrap_or("ready");
    c.fake.lock_profile(state == "locked");
    c.fake.silence_models(state == "silent");
    match state {
        "setup" => c.app.missed_hooks(connection),
        _ => c.app.hook_contact(connection, true),
    }
    Json(json!({ "state": state })).into_response()
}

async fn clock(State(c): State<Control>, Query(q): Query<HashMap<String, String>>) -> Response {
    if let Some(at) = q.get("at").and_then(|v| v.parse::<i64>().ok()) {
        c.app.advance_clock(at - c.app.calendar_now());
        c.app.emit_calendars();
    }
    Json(json!({ "now": c.app.calendar_now() })).into_response()
}

async fn calendar(Query(q): Query<HashMap<String, String>>) -> Response {
    let at = q.get("at").and_then(|v| v.parse::<i64>().ok()).unwrap_or_else(engram_world_server::db::now_ms);
    let zone = q.get("zone").and_then(|z| engram_world_server::continuity::parse_zone(z));
    Json(engram_world_server::calendar::calendar_at(at, zone)).into_response()
}

async fn approvals_old(State(c): State<Control>, Query(q): Query<HashMap<String, String>>) -> Response {
    let on = q.get("on").is_some_and(|v| v == "1" || v == "true");
    c.fake.set_approvals_old(on);
    Json(json!({ "approvals_old": on })).into_response()
}

fn mime_of(path: &Path) -> &'static str {
    match path.extension().and_then(|e| e.to_str()).unwrap_or("") {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" => "application/json",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "woff2" => "font/woff2",
        "glb" => "model/gltf-binary",
        "wasm" => "application/wasm",
        _ => "application/octet-stream",
    }
}

fn screen_router(root: PathBuf) -> Router {
    let root = Arc::new(root);
    Router::new().fallback(move |uri: Uri| {
        let root = Arc::clone(&root);
        async move {
            let wanted = uri.path().trim_start_matches('/');
            let relative = Path::new(if wanted.is_empty() { "index.html" } else { wanted });
            if relative.components().any(|c| !matches!(c, Component::Normal(_))) {
                return StatusCode::NOT_FOUND.into_response();
            }
            let path = root.join(relative);
            match tokio::fs::read(&path).await {
                Ok(bytes) => ([(CONTENT_TYPE, mime_of(&path)), (CACHE_CONTROL, "no-cache")], bytes).into_response(),
                Err(_) => StatusCode::NOT_FOUND.into_response(),
            }
        }
    })
}

fn arg(args: &[String], flag: &str) -> Option<String> {
    args.iter().position(|a| a == flag).and_then(|i| args.get(i + 1)).cloned()
}

fn rules() -> Rules {
    Rules {
        screen_grace_ms: 1_500,
        liveness_every_ms: 1_000,
        liveness_dead_ms: 6_000,
        liveness_retry_ms: 500,
        restart_grace_ms: 12_000,
        login_check_ms: 5_000,
        pace_permille: 500,
        ..RULES
    }
}

#[tokio::main]
async fn main() {
    engram_world_server::startup::begin();
    let args: Vec<String> = std::env::args().skip(1).collect();
    let data = PathBuf::from(arg(&args, "--data").expect("--data DIR"));
    let screen = PathBuf::from(arg(&args, "--screen").expect("--screen DIR"));
    std::fs::create_dir_all(&data).expect("data dir");
    let lines = Arc::new(Lines::default());
    *lines.file.lock().unwrap() = std::fs::File::create(data.join("server.log")).ok();
    let conn = startup::span(startup::Span::DbOpen, || db::open(&data.join(DB_FILE))).expect("database");
    let sink: Arc<dyn Sink> = lines.clone();
    let app = App::new(conn, &FileVault(data.join("vault.key")), rules(), sink).expect("app");
    startup::mark(startup::Mark::App);
    let fake = Fake::start().await;
    fake.set_photo(Some(Fake::portrait()), 1);
    let (connection_id, token) = app.add_connection("E2E", &fake.base_url).expect("connection");
    let key = fake.key("e2e-key", Some("person-e2e"));
    let free_keys: Vec<String> = ["e2e-free-tr", "e2e-free-en"].iter().map(|id| fake.key(id, None)).collect();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.expect("world port");
    startup::mark(startup::Mark::Bind);
    let (addr, _served) = http::serve_until(Arc::clone(&app), listener, screen_router(screen), std::future::pending())
        .await
        .expect("world server");
    let mcp = format!("http://{addr}{MCP_PATH}");
    fake.connect(&mcp, &token).await.expect("hooks");
    let control_listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.expect("control port");
    let control_addr = control_listener.local_addr().expect("control addr");
    let info = json!({
        "world": format!("http://{addr}"),
        "control": format!("http://{control_addr}"),
        "blackshard": fake.base_url,
        "connection_id": connection_id,
        "key": key,
        "free_keys": free_keys,
        "data": data,
    });
    let control = Control {
        app,
        fake,
        lines,
        gates: Arc::new(Mutex::new(HashMap::new())),
        info: info.clone(),
    };
    let router = Router::new()
        .route("/info", get(about))
        .route("/turn", post(turn))
        .route("/release/{name}", post(release))
        .route("/sql", get(sql))
        .route("/world/{id}", get(world))
        .route("/indoors/{id}", post(indoors))
        .route("/calls", get(calls))
        .route("/logs", get(logs))
        .route("/silence", post(silence))
        .route("/blackshard", post(blackshard))
        .route("/clock", post(clock))
        .route("/calendar", get(calendar))
        .route("/approvals-old", post(approvals_old))
        .route("/seed", post(seed))
        .route("/engram", post(engram))
        .route("/chores", post(chores))
        .route("/room", post(room))
        .with_state(control);
    tokio::spawn(async move {
        let _ = axum::serve(control_listener, router).await;
    });
    println!("{info}");
    let _ = std::io::stdout().flush();
    let _ = tokio::signal::ctrl_c().await;
}
