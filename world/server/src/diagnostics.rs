use std::sync::Arc;

use axum::extract::rejection::JsonRejection;
use axum::extract::State;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::post;
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::app::App;
use crate::log::Field;

pub const AUDIO_STATE_ROUTE: &str = "/api/audio-state";
pub const FRAME_STATS_ROUTE: &str = "/api/frame-stats";
pub const RENDER_ERROR_ROUTE: &str = "/api/render-error";
pub const SNAP_ROUTE: &str = "/api/snap";
pub const HITCH_ROUTE: &str = "/api/hitch";

pub const SNAP_KINDS: [&str; 2] = ["jump", "speed"];
pub const HITCH_KINDS: [&str; 9] = ["start", "stop", "speed", "corner", "spin", "pop", "slide", "freeze", "blend"];
/// What a hitch is measured on: the root, the facing, a bone of the rig, or the segment a hand-over froze in.
pub const HITCH_PARTS: [&str; 22] = [
    "root",
    "heading",
    "hips",
    "spine",
    "chest",
    "neck",
    "head",
    "upperArm.L",
    "forearm.L",
    "hand.L",
    "upperArm.R",
    "forearm.R",
    "hand.R",
    "thigh.L",
    "shin.L",
    "foot.L",
    "thigh.R",
    "shin.R",
    "foot.R",
    "walk",
    "play",
    "turn",
];
pub const SEGMENT_PHASES: [&str; 9] = ["enter", "loop", "exit", "cut", "done", "walk", "turn", "idle", "none"];

pub const CONTEXT_STATES: [&str; 5] = ["none", "running", "suspended", "interrupted", "closed"];
pub const VISIBILITIES: [&str; 3] = ["visible", "hidden", "prerender"];
pub const RESUMES: [&str; 9] = [
    "none",
    "pending",
    "ok",
    "NotAllowedError",
    "InvalidStateError",
    "AbortError",
    "NotSupportedError",
    "SecurityError",
    "error",
];
pub const CAUSES: [&str; 9] = ["start", "presence", "gesture", "state", "device", "resume", "rebuild", "check", "level"];
pub const REASONS: [&str; 10] = ["none", "device", "unlock", "wake", "shell", "return", "route", "stall", "stuck", "silent"];
pub const SINKS: [&str; 4] = ["unknown", "default", "custom", "silent"];
pub const OTHER: &str = "other";
pub const QUALITIES: [&str; 3] = ["low", "medium", "high"];
pub const PANELS: [&str; 11] = [
    "chat",
    "games",
    "chess",
    "dama",
    "tavla",
    "go",
    "darts",
    "pool",
    "bowling",
    "archery",
    "beer_pong",
];
pub const NO_PANEL: &str = "none";

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct AudioReport {
    pub cause: String,
    pub state: String,
    pub sample_rate: f64,
    pub base_latency_ms: f64,
    pub output_latency_ms: f64,
    pub current_ms: f64,
    pub shown: bool,
    pub focused: bool,
    pub visibility: String,
    pub has_focus: bool,
    pub fade: f64,
    pub keep: f64,
    pub master: f64,
    pub sources: i64,
    pub media: i64,
    pub playing: i64,
    pub resume: String,
    pub rebuilds: i64,
    pub fade_rms_db: f64,
    pub fade_peak: f64,
    pub keep_rms_db: f64,
    pub keep_peak: f64,
    pub loudest: f64,
    pub loudest_media: f64,
    pub sink: String,
    pub direct: bool,
    pub reason: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct FrameReport {
    pub window_ms: f64,
    pub frames: f64,
    pub paced: f64,
    pub p50_ms: f64,
    pub p95_ms: f64,
    pub p99_ms: f64,
    pub max_ms: f64,
    pub long: f64,
    pub work_p50_ms: f64,
    pub work_p95_ms: f64,
    pub work_p99_ms: f64,
    pub work_max_ms: f64,
    pub draws: f64,
    pub draws_max: f64,
    pub triangles: f64,
    pub triangles_max: f64,
    pub geometries: f64,
    pub textures: f64,
    pub programs: f64,
    pub heap_mb: f64,
    pub width: f64,
    pub height: f64,
    pub pixel_ratio: f64,
    pub quality: String,
    pub focused: bool,
    pub follow: bool,
    pub warming: bool,
    pub restores: f64,
    pub errors: f64,
    pub panels: Vec<String>,
}

/// A root that moved more than one frame's legal step, or faster than the fastest legal walk, on the screen while
/// teleport mode was off. The screen's snap detector (`src/live/snaps.ts`) sends it; the server logs a `snap` line.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct SnapReport {
    pub actor: String,
    pub kind: String,
    pub from_x: f64,
    pub from_y: f64,
    pub to_x: f64,
    pub to_y: f64,
    pub distance_m: f64,
    pub dt_ms: f64,
    pub r#move: String,
    pub phase: String,
    pub segment_ms: f64,
    pub prev_move: String,
    pub prev_phase: String,
    pub prev_segment_ms: f64,
    pub activity: String,
    pub reconnect_ms: f64,
    pub return_ms: f64,
    /// The average speed (mm/s) the current walk segment asks for, or -1 when it is not a walk.
    #[serde(default = "minus_one")]
    pub segment_speed_mms: f64,
    /// How many frames the episode had and how long it lasted: breaches of one actor less than half a second apart are
    /// one episode, logged once.
    #[serde(default = "one")]
    pub frames: f64,
    #[serde(default)]
    pub span_ms: f64,
}

/// Motion that is continuous in position but badly shaped, on the screen while teleport mode was off: a start or stop
/// with no ease, a speed spike or dip, a corner or turn sharper than a body turns, a bone popping, a planted sole
/// sliding, or a play and a walk handing over on a frozen frame or with no blend. The screen's hitch detector
/// (`src/live/hitch.ts`) groups one actor's breaches into episodes and sends each once; the server logs a `hitch` line.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct HitchReport {
    pub actor: String,
    /// The worst breach of the episode (by how far it is over its limit): its kind, what it was measured on, its
    /// value and the limit (m/s², rad/s, rad/s² or mm/s by kind).
    pub kind: String,
    pub part: String,
    pub value: f64,
    pub limit: f64,
    /// Every kind the episode had, joined by `-`.
    pub kinds: String,
    pub x: f64,
    pub y: f64,
    pub r#move: String,
    pub phase: String,
    pub segment_ms: f64,
    pub prev_move: String,
    pub prev_phase: String,
    pub prev_segment_ms: f64,
    pub activity: String,
    pub reconnect_ms: f64,
    pub return_ms: f64,
    pub frames: f64,
    pub span_ms: f64,
}

fn one() -> f64 {
    1.0
}

fn minus_one() -> f64 {
    -1.0
}

pub fn word(value: &str, known: &[&'static str]) -> &'static str {
    known.iter().copied().find(|k| *k == value).unwrap_or(OTHER)
}

fn milli(value: f64) -> i64 {
    if value.is_finite() {
        (value * 1000.0).round() as i64
    } else {
        -1
    }
}

fn whole(value: f64) -> i64 {
    if value.is_finite() {
        value.round() as i64
    } else {
        -1
    }
}

pub fn note_audio(app: &App, r: &AudioReport) {
    app.note(
        if r.cause == "rebuild" { "audio_rebuilt" } else { "audio_state" },
        &[
            ("cause", Field::Word(word(&r.cause, &CAUSES))),
            ("state", Field::Word(word(&r.state, &CONTEXT_STATES))),
            ("sample_rate", Field::Num(whole(r.sample_rate))),
            ("base_latency_ms", Field::Num(whole(r.base_latency_ms))),
            ("output_latency_ms", Field::Num(whole(r.output_latency_ms))),
            ("current_ms", Field::Num(whole(r.current_ms))),
            ("shown", Field::Num(i64::from(r.shown))),
            ("focused", Field::Num(i64::from(r.focused))),
            ("visibility", Field::Word(word(&r.visibility, &VISIBILITIES))),
            ("has_focus", Field::Num(i64::from(r.has_focus))),
            ("fade_milli", Field::Num(milli(r.fade))),
            ("keep_milli", Field::Num(milli(r.keep))),
            ("master_milli", Field::Num(milli(r.master))),
            ("sources", Field::Num(r.sources)),
            ("media", Field::Num(r.media)),
            ("playing", Field::Num(r.playing)),
            ("resume", Field::Word(word(&r.resume, &RESUMES))),
            ("rebuilds", Field::Num(r.rebuilds)),
            ("fade_rms_db", Field::Num(whole(r.fade_rms_db))),
            ("fade_peak_milli", Field::Num(milli(r.fade_peak))),
            ("keep_rms_db", Field::Num(whole(r.keep_rms_db))),
            ("keep_peak_milli", Field::Num(milli(r.keep_peak))),
            ("loudest_milli", Field::Num(milli(r.loudest))),
            ("loudest_media_milli", Field::Num(milli(r.loudest_media))),
            ("sink", Field::Word(word(&r.sink, &SINKS))),
            ("direct", Field::Num(i64::from(r.direct))),
            ("reason", Field::Word(word(&r.reason, &REASONS))),
        ],
    );
}

fn micro(value: f64) -> i64 {
    milli(value)
}

pub fn panels_of(asked: &[String]) -> String {
    let open: Vec<&str> = PANELS.iter().copied().filter(|p| asked.iter().any(|a| a == p)).collect();
    if open.is_empty() {
        NO_PANEL.to_string()
    } else {
        open.join("-")
    }
}

pub fn note_frames(app: &App, r: &FrameReport) {
    let panels = panels_of(&r.panels);
    app.note(
        "frame_stats",
        &[
            ("window_ms", Field::Num(whole(r.window_ms))),
            ("frames", Field::Num(whole(r.frames))),
            ("paced", Field::Num(whole(r.paced))),
            ("fps", Field::Num(if r.window_ms > 0.0 { whole(r.frames * 1000.0 / r.window_ms) } else { 0 })),
            ("p50_us", Field::Num(micro(r.p50_ms))),
            ("p95_us", Field::Num(micro(r.p95_ms))),
            ("p99_us", Field::Num(micro(r.p99_ms))),
            ("max_us", Field::Num(micro(r.max_ms))),
            ("long", Field::Num(whole(r.long))),
            ("work_p50_us", Field::Num(micro(r.work_p50_ms))),
            ("work_p95_us", Field::Num(micro(r.work_p95_ms))),
            ("work_p99_us", Field::Num(micro(r.work_p99_ms))),
            ("work_max_us", Field::Num(micro(r.work_max_ms))),
            ("draws", Field::Num(whole(r.draws))),
            ("draws_max", Field::Num(whole(r.draws_max))),
            ("triangles", Field::Num(whole(r.triangles))),
            ("triangles_max", Field::Num(whole(r.triangles_max))),
            ("geometries", Field::Num(whole(r.geometries))),
            ("textures", Field::Num(whole(r.textures))),
            ("programs", Field::Num(whole(r.programs))),
            ("heap_mb", Field::Num(whole(r.heap_mb))),
            ("canvas_w", Field::Num(whole(r.width))),
            ("canvas_h", Field::Num(whole(r.height))),
            ("dpr_pct", Field::Num(whole(r.pixel_ratio * 100.0))),
            ("quality", Field::Word(word(&r.quality, &QUALITIES))),
            ("focused", Field::Num(i64::from(r.focused))),
            ("follow", Field::Num(i64::from(r.follow))),
            ("warming", Field::Num(i64::from(r.warming))),
            ("restores", Field::Num(whole(r.restores))),
            ("errors", Field::Num(whole(r.errors))),
            ("panels", Field::Id(&panels)),
        ],
    );
}

/// Move ids, actor names and activities keep their separators (`kafe_eat.omelette`, `robot:job`) as `-`, since the
/// log keeps only letters, digits, `-` and `_` of an id.
fn ident(value: &str) -> String {
    value.replace(['.', ':', ' '], "-")
}

pub fn note_snap(app: &App, r: &SnapReport) {
    let mm = |v: f64| whole(v * 1000.0);
    let (actor, step, prev, activity) = (ident(&r.actor), ident(&r.r#move), ident(&r.prev_move), ident(&r.activity));
    app.note(
        "snap",
        &[
            ("actor", Field::Id(&actor)),
            ("kind", Field::Word(word(&r.kind, &SNAP_KINDS))),
            ("from_x_mm", Field::Num(mm(r.from_x))),
            ("from_y_mm", Field::Num(mm(r.from_y))),
            ("to_x_mm", Field::Num(mm(r.to_x))),
            ("to_y_mm", Field::Num(mm(r.to_y))),
            ("distance_mm", Field::Num(mm(r.distance_m))),
            ("dt_ms", Field::Num(whole(r.dt_ms))),
            ("move", Field::Id(&step)),
            ("phase", Field::Word(word(&r.phase, &SEGMENT_PHASES))),
            ("segment_ms", Field::Num(whole(r.segment_ms))),
            ("prev_move", Field::Id(&prev)),
            ("prev_phase", Field::Word(word(&r.prev_phase, &SEGMENT_PHASES))),
            ("prev_segment_ms", Field::Num(whole(r.prev_segment_ms))),
            ("activity", Field::Id(&activity)),
            ("reconnect_ms", Field::Num(whole(r.reconnect_ms))),
            ("return_ms", Field::Num(whole(r.return_ms))),
            ("segment_speed_mms", Field::Num(whole(r.segment_speed_mms))),
            ("frames", Field::Num(whole(r.frames))),
            ("span_ms", Field::Num(whole(r.span_ms))),
        ],
    );
}

/// Joins a hitch's kinds as the log keeps them: known kinds only, in their order.
fn kinds_of(joined: &str) -> String {
    let had: Vec<&str> = joined.split('-').collect();
    let known: Vec<&str> = HITCH_KINDS.iter().copied().filter(|k| had.contains(k)).collect();
    if known.is_empty() {
        OTHER.to_string()
    } else {
        known.join("-")
    }
}

pub fn note_hitch(app: &App, r: &HitchReport) {
    let mm = |v: f64| whole(v * 1000.0);
    let (actor, step, prev, activity, kinds) = (ident(&r.actor), ident(&r.r#move), ident(&r.prev_move), ident(&r.activity), kinds_of(&r.kinds));
    let part = ident(word(&r.part, &HITCH_PARTS));
    app.note(
        "hitch",
        &[
            ("actor", Field::Id(&actor)),
            ("kind", Field::Word(word(&r.kind, &HITCH_KINDS))),
            ("part", Field::Id(&part)),
            ("value_milli", Field::Num(milli(r.value))),
            ("limit_milli", Field::Num(milli(r.limit))),
            ("kinds", Field::Id(&kinds)),
            ("x_mm", Field::Num(mm(r.x))),
            ("y_mm", Field::Num(mm(r.y))),
            ("move", Field::Id(&step)),
            ("phase", Field::Word(word(&r.phase, &SEGMENT_PHASES))),
            ("segment_ms", Field::Num(whole(r.segment_ms))),
            ("prev_move", Field::Id(&prev)),
            ("prev_phase", Field::Word(word(&r.prev_phase, &SEGMENT_PHASES))),
            ("prev_segment_ms", Field::Num(whole(r.prev_segment_ms))),
            ("activity", Field::Id(&activity)),
            ("reconnect_ms", Field::Num(whole(r.reconnect_ms))),
            ("return_ms", Field::Num(whole(r.return_ms))),
            ("frames", Field::Num(whole(r.frames))),
            ("span_ms", Field::Num(whole(r.span_ms))),
        ],
    );
}

async fn hitch(State(app): State<Arc<App>>, body: Result<Json<HitchReport>, JsonRejection>) -> Response {
    let Ok(Json(report)) = body else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    note_hitch(&app, &report);
    StatusCode::NO_CONTENT.into_response()
}

async fn snap(State(app): State<Arc<App>>, body: Result<Json<SnapReport>, JsonRejection>) -> Response {
    let Ok(Json(report)) = body else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    note_snap(&app, &report);
    StatusCode::NO_CONTENT.into_response()
}

async fn frame_stats(State(app): State<Arc<App>>, body: Result<Json<FrameReport>, JsonRejection>) -> Response {
    let Ok(Json(report)) = body else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    note_frames(&app, &report);
    StatusCode::NO_CONTENT.into_response()
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct RenderError {
    pub message: String,
    pub stack: String,
    pub mesh: String,
    pub repeats: f64,
    pub quarantined: f64,
}

pub fn note_render_error(app: &App, r: &RenderError) {
    app.note(
        "render_error",
        &[
            ("message", Field::Text(&r.message)),
            ("stack", Field::Text(&r.stack)),
            ("mesh", Field::Text(&r.mesh)),
            ("repeats", Field::Num(whole(r.repeats))),
            ("quarantined", Field::Num(whole(r.quarantined))),
        ],
    );
}

async fn render_error(State(app): State<Arc<App>>, body: Result<Json<RenderError>, JsonRejection>) -> Response {
    let Ok(Json(report)) = body else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    note_render_error(&app, &report);
    StatusCode::NO_CONTENT.into_response()
}

async fn startup(State(app): State<Arc<App>>, body: Result<Json<crate::startup::StartupReport>, JsonRejection>) -> Response {
    let Ok(Json(report)) = body else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    crate::startup::note_startup(&app, &report);
    StatusCode::NO_CONTENT.into_response()
}

async fn audio_state(State(app): State<Arc<App>>, body: Result<Json<AudioReport>, JsonRejection>) -> Response {
    let Ok(Json(report)) = body else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    note_audio(&app, &report);
    StatusCode::NO_CONTENT.into_response()
}

pub fn router(app: Arc<App>) -> Router {
    Router::new()
        .route(AUDIO_STATE_ROUTE, post(audio_state))
        .route(FRAME_STATS_ROUTE, post(frame_stats))
        .route(RENDER_ERROR_ROUTE, post(render_error))
        .route(SNAP_ROUTE, post(snap))
        .route(crate::startup::STARTUP_ROUTE, post(startup))
        .route(HITCH_ROUTE, post(hitch))
        .with_state(app)
}

pub fn export(config: &ts_rs::Config) -> Result<(), String> {
    AudioReport::export_all(config).map_err(|e| e.to_string())?;
    FrameReport::export_all(config).map_err(|e| e.to_string())?;
    crate::startup::StartupReport::export_all(config).map_err(|e| e.to_string())?;
    RenderError::export_all(config).map_err(|e| e.to_string())?;
    SnapReport::export_all(config).map_err(|e| e.to_string())?;
    HitchReport::export_all(config).map_err(|e| e.to_string())
}
