//! The startup timeline of one launch, logged as one `startup` line when the page reports its own phases
//! (`POST /api/startup`, world/src/startup.ts). The process side keeps its marks here: when the process began, when
//! the server was listening, how long the database open and check took, and, in the desktop app, when the window
//! was built and shown. Every `*_ms` field of the line is milliseconds since the process began, except the spans
//! (`db_open_ms`, `db_check_ms`, `vault_ms` and the page's `*_build_ms`, `stage_ms`, `building_ms`, `items_ms`,
//! `first_draw_ms`), which are how long that one step took, and `longest_ms` / `blocked_ms`, the page's longest main
//! thread stall and the sum of its stalls before it was interactive. A phase that did not happen is `-1`.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::app::App;
use crate::log::Field;

pub const STARTUP_ROUTE: &str = "/api/startup";
/// A page phase past this many milliseconds is not a startup phase any more (a page left loading in a sleeping
/// laptop); it is logged as this.
pub const PHASE_MAX_MS: i64 = 3_600_000;

struct Clock {
    began: Instant,
    epoch_ms: i64,
}

static CLOCK: OnceLock<Clock> = OnceLock::new();
static MARKS: Mutex<Marks> = Mutex::new(Marks::new());
static TOLD: AtomicBool = AtomicBool::new(false);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mark {
    Bind,
    App,
    Window,
    Shown,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Span {
    Layout,
    Vault,
    DbOpen,
    DbCheck,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Marks {
    pub bind: Option<i64>,
    pub app: Option<i64>,
    pub window: Option<i64>,
    pub shown: Option<i64>,
    pub layout: Option<i64>,
    pub vault: Option<i64>,
    pub db_open: Option<i64>,
    pub db_check: Option<i64>,
}

impl Marks {
    const fn new() -> Marks {
        Marks {
            bind: None,
            app: None,
            window: None,
            shown: None,
            layout: None,
            vault: None,
            db_open: None,
            db_check: None,
        }
    }
}

fn epoch_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

fn clock() -> &'static Clock {
    CLOCK.get_or_init(|| Clock {
        began: Instant::now(),
        epoch_ms: epoch_ms(),
    })
}

/// The process began: the first line of `main`. Later calls keep the first time.
pub fn begin() {
    let _ = clock();
}

/// Milliseconds since the process began.
pub fn since() -> i64 {
    clock().began.elapsed().as_millis() as i64
}

/// The wall-clock time (Unix milliseconds) the process began.
pub fn began_epoch_ms() -> i64 {
    clock().epoch_ms
}

fn marks() -> std::sync::MutexGuard<'static, Marks> {
    MARKS.lock().unwrap_or_else(|e| e.into_inner())
}

/// Keeps the first time a process phase finished.
pub fn mark(m: Mark) {
    let at = since();
    let mut all = marks();
    let slot = match m {
        Mark::Bind => &mut all.bind,
        Mark::App => &mut all.app,
        Mark::Window => &mut all.window,
        Mark::Shown => &mut all.shown,
    };
    slot.get_or_insert(at);
}

/// Keeps how long the first run of a process step took.
pub fn span<T>(s: Span, step: impl FnOnce() -> T) -> T {
    let from = Instant::now();
    let out = step();
    let took = from.elapsed().as_millis() as i64;
    let mut all = marks();
    let slot = match s {
        Span::Layout => &mut all.layout,
        Span::Vault => &mut all.vault,
        Span::DbOpen => &mut all.db_open,
        Span::DbCheck => &mut all.db_check,
    };
    slot.get_or_insert(took);
    out
}

pub fn process_marks() -> Marks {
    *marks()
}

/// The page's own startup phases, in milliseconds since its navigation began (`-1`: did not happen).
/// A field the page did not send (a page older or newer than this server) reads as `-1`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(default)]
pub struct StartupReport {
    /// Unix milliseconds of the page's navigation start (performance.timeOrigin).
    pub origin_ms: f64,
    pub html_ms: f64,
    pub bundle_ms: f64,
    pub script_ms: f64,
    pub scene_ms: f64,
    pub first_frame_ms: f64,
    pub panel_ms: f64,
    pub key_ms: f64,
    pub signed_in_ms: f64,
    pub login_ms: f64,
    pub late_ms: f64,
    pub station_ms: f64,
    pub moves_ms: f64,
    pub interactive_ms: f64,
    pub prime_ms: f64,
    pub warm_ms: f64,
    pub stage_ms: f64,
    pub building_ms: f64,
    pub items_ms: f64,
    pub first_draw_ms: f64,
    pub late_build_ms: f64,
    pub station_build_ms: f64,
    pub station_wait_ms: f64,
    pub station_draw_ms: f64,
    pub longest_ms: f64,
    pub blocked_ms: f64,
    pub programs: f64,
    pub geometries: f64,
    pub draws: f64,
}

impl Default for StartupReport {
    fn default() -> StartupReport {
        StartupReport {
            origin_ms: -1.0,
            html_ms: -1.0,
            bundle_ms: -1.0,
            script_ms: -1.0,
            scene_ms: -1.0,
            first_frame_ms: -1.0,
            panel_ms: -1.0,
            key_ms: -1.0,
            signed_in_ms: -1.0,
            login_ms: -1.0,
            late_ms: -1.0,
            station_ms: -1.0,
            moves_ms: -1.0,
            interactive_ms: -1.0,
            prime_ms: -1.0,
            warm_ms: -1.0,
            stage_ms: -1.0,
            building_ms: -1.0,
            items_ms: -1.0,
            first_draw_ms: -1.0,
            late_build_ms: -1.0,
            station_build_ms: -1.0,
            station_wait_ms: -1.0,
            station_draw_ms: -1.0,
            longest_ms: -1.0,
            blocked_ms: -1.0,
            programs: -1.0,
            geometries: -1.0,
            draws: -1.0,
        }
    }
}

fn clamp(v: f64) -> i64 {
    if v.is_finite() && v >= 0.0 {
        (v.round() as i64).min(PHASE_MAX_MS)
    } else {
        -1
    }
}

fn opt(v: Option<i64>) -> i64 {
    v.unwrap_or(-1)
}

/// The fields of one `startup` line: process phases and the page's phases moved onto the process clock.
/// `page` is where the page's navigation began on that clock; a page opened long after the process (a browser
/// viewer, a reload) reports `first` 0 and its phases still read from the process start.
pub fn fields(r: &StartupReport, process: Marks, began_epoch: i64, first: bool) -> Vec<(&'static str, i64)> {
    let page = if r.origin_ms.is_finite() {
        (r.origin_ms.round() as i64 - began_epoch).max(0)
    } else {
        0
    };
    let at = |v: f64| {
        let v = clamp(v);
        if v < 0 {
            -1
        } else {
            (page + v).min(PHASE_MAX_MS)
        }
    };
    let span = |v: f64| clamp(v);
    vec![
        ("first", i64::from(first)),
        ("bind_ms", opt(process.bind)),
        ("app_ms", opt(process.app)),
        ("layout_ms", opt(process.layout)),
        ("vault_ms", opt(process.vault)),
        ("db_open_ms", opt(process.db_open)),
        ("db_check_ms", opt(process.db_check)),
        ("window_ms", opt(process.window)),
        ("shown_ms", opt(process.shown)),
        ("page_ms", page.min(PHASE_MAX_MS)),
        ("html_ms", at(r.html_ms)),
        ("bundle_ms", at(r.bundle_ms)),
        ("script_ms", at(r.script_ms)),
        ("scene_ms", at(r.scene_ms)),
        ("first_frame_ms", at(r.first_frame_ms)),
        ("panel_ms", at(r.panel_ms)),
        ("key_ms", at(r.key_ms)),
        ("signed_in_ms", at(r.signed_in_ms)),
        ("login_ms", at(r.login_ms)),
        ("late_ms", at(r.late_ms)),
        ("station_ms", at(r.station_ms)),
        ("moves_ms", at(r.moves_ms)),
        ("interactive_ms", at(r.interactive_ms)),
        ("prime_ms", at(r.prime_ms)),
        ("warm_ms", at(r.warm_ms)),
        ("stage_ms", span(r.stage_ms)),
        ("building_ms", span(r.building_ms)),
        ("items_ms", span(r.items_ms)),
        ("first_draw_ms", span(r.first_draw_ms)),
        ("late_build_ms", span(r.late_build_ms)),
        ("station_build_ms", span(r.station_build_ms)),
        ("station_wait_ms", span(r.station_wait_ms)),
        ("station_draw_ms", span(r.station_draw_ms)),
        ("longest_ms", span(r.longest_ms)),
        ("blocked_ms", span(r.blocked_ms)),
        ("programs", span(r.programs)),
        ("geometries", span(r.geometries)),
        ("draws", span(r.draws)),
    ]
}

pub fn note_startup(app: &App, r: &StartupReport) {
    let first = !TOLD.swap(true, Ordering::SeqCst);
    let all = fields(r, process_marks(), began_epoch_ms(), first);
    let fields: Vec<(&'static str, Field)> = all.into_iter().map(|(k, v)| (k, Field::Num(v))).collect();
    app.note("startup", &fields);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn report() -> StartupReport {
        StartupReport {
            origin_ms: 10_500.0,
            html_ms: 20.0,
            bundle_ms: 90.0,
            script_ms: 400.0,
            scene_ms: 700.0,
            first_frame_ms: 900.0,
            panel_ms: 1000.0,
            key_ms: 1100.0,
            signed_in_ms: 1300.0,
            login_ms: -1.0,
            late_ms: 1500.0,
            station_ms: 2500.0,
            moves_ms: 1800.0,
            interactive_ms: 3000.0,
            prime_ms: 6000.0,
            warm_ms: 9000.0,
            stage_ms: 30.0,
            building_ms: 60.0,
            items_ms: 120.0,
            first_draw_ms: 150.0,
            late_build_ms: 200.0,
            station_build_ms: 600.0,
            station_wait_ms: 300.0,
            station_draw_ms: 90.0,
            longest_ms: 640.0,
            blocked_ms: 1200.0,
            programs: 41.0,
            geometries: 900.0,
            draws: 300.0,
        }
    }

    fn get(all: &[(&'static str, i64)], k: &str) -> i64 {
        all.iter().find(|(n, _)| *n == k).map(|(_, v)| *v).unwrap()
    }

    #[test]
    fn page_phases_move_onto_the_process_clock_and_spans_stay_spans() {
        let process = Marks {
            bind: Some(40),
            app: Some(90),
            window: Some(120),
            shown: Some(1800),
            layout: Some(30),
            vault: Some(5),
            db_open: Some(8),
            db_check: Some(3),
        };
        let all = fields(&report(), process, 10_000, true);
        assert_eq!(get(&all, "first"), 1);
        assert_eq!(get(&all, "bind_ms"), 40);
        assert_eq!(get(&all, "shown_ms"), 1800);
        assert_eq!(get(&all, "page_ms"), 500);
        assert_eq!(get(&all, "first_frame_ms"), 1400);
        assert_eq!(get(&all, "interactive_ms"), 3500);
        assert_eq!(get(&all, "login_ms"), -1);
        assert_eq!(get(&all, "first_draw_ms"), 150);
        assert_eq!(get(&all, "station_build_ms"), 600);
    }

    #[test]
    fn a_report_missing_fields_still_reads() {
        let r: StartupReport = serde_json::from_str(r#"{ "origin_ms": 10500, "first_frame_ms": 900 }"#).unwrap();
        assert_eq!(r.first_frame_ms, 900.0);
        assert_eq!(r.interactive_ms, -1.0);
        assert_eq!(get(&fields(&r, Marks::default(), 10_000, true), "interactive_ms"), -1);
    }

    #[test]
    fn missing_and_absurd_values_stay_bounded() {
        let mut r = report();
        r.interactive_ms = f64::NAN;
        r.warm_ms = 1e12;
        r.first_draw_ms = -5.0;
        let all = fields(&r, Marks::default(), 10_000, false);
        assert_eq!(get(&all, "first"), 0);
        assert_eq!(get(&all, "bind_ms"), -1);
        assert_eq!(get(&all, "interactive_ms"), -1);
        assert_eq!(get(&all, "warm_ms"), PHASE_MAX_MS);
        assert_eq!(get(&all, "first_draw_ms"), -1);
    }
}
