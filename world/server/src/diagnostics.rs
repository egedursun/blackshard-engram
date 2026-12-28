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

async fn audio_state(State(app): State<Arc<App>>, body: Result<Json<AudioReport>, JsonRejection>) -> Response {
    let Ok(Json(report)) = body else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    note_audio(&app, &report);
    StatusCode::NO_CONTENT.into_response()
}

pub fn router(app: Arc<App>) -> Router {
    Router::new().route(AUDIO_STATE_ROUTE, post(audio_state)).with_state(app)
}

pub fn export(config: &ts_rs::Config) -> Result<(), String> {
    AudioReport::export_all(config).map_err(|e| e.to_string())
}
