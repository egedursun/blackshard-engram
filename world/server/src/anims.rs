use std::sync::OnceLock;

use serde::Deserialize;

pub const SOURCE: &str = include_str!("../../assets/animations.json");

pub const IDLE: &str = "idle";
pub const THINK: &str = "think";
pub const STRETCH: &str = "stretch";
pub const YAWN: &str = "yawn";
pub const LOOK_AROUND: &str = "look_around";
pub const POCKETS: &str = "hands_in_pockets";
pub const TALK: &str = "talk";
pub const QUEUE: &str = "queue";
pub const APPROVAL: &str = "approval";
pub const ANSWER_WAIT: &str = "answer_wait";
pub const ERROR: &str = "error";
pub const DENIED: &str = "denied";
pub const STOPPED: &str = "stopped";
pub const ENGRAM_REPLY: &str = "engram_reply";
pub const DOCK_OUT: &str = "robot_dock_out";
pub const DOCK_IN: &str = "robot_dock_in";
pub const LIFT_UP: &str = "robot_lift_up";
pub const LIFT_DOWN: &str = "robot_lift_down";
pub const CUT_MIN_MS: i64 = 800;
pub const SHRUG_MS: i64 = 800;
pub const CUT_SPEED: f64 = 0.6;
pub const GENERAL: [&str; 18] = [
    "idle",
    "walk",
    STRETCH,
    THINK,
    TALK,
    QUEUE,
    APPROVAL,
    ANSWER_WAIT,
    ERROR,
    DENIED,
    STOPPED,
    ENGRAM_REPLY,
    YAWN,
    LOOK_AROUND,
    POCKETS,
    "sit_brief.bench",
    "sit_brief.sofa",
    "sit_brief.window_seat",
];

#[derive(Clone, Debug, Deserialize)]
pub struct Anim {
    pub id: String,
    pub group: String,
    #[serde(default)]
    pub item: Option<String>,
    #[serde(default)]
    pub turn: Option<f64>,
    #[serde(default)]
    pub enter: Option<f64>,
    #[serde(default, rename = "loop")]
    pub cycle: Option<f64>,
    #[serde(default)]
    pub exit: Option<f64>,
    #[serde(default)]
    pub beats: Vec<Beat>,
    #[serde(default, rename = "walkOut")]
    pub walk_out: bool,
    /// The prop the move holds (its kind), if any.
    #[serde(default)]
    pub held: Option<String>,
    #[serde(default)]
    pub seated: Option<f64>,
    #[serde(default)]
    pub marks: Vec<f64>,
    #[serde(default)]
    pub legs: Vec<Leg>,
    #[serde(default)]
    pub paced: Vec<PacedRow>,
    #[serde(default)]
    pub halts: Option<Halts>,
    #[serde(default)]
    pub edges: Option<Edges>,
    #[serde(default)]
    pub spans: std::collections::HashMap<String, f64>,
}

/// Where a swim held for the tablet climbs out (src/anim/kits/plaj/swim-out.ts edgeTable): for every `step` seconds
/// of the swim's enter and first loop, in each lane, the deck point at the lane's nearest edge, its heading and the
/// seconds the swim there takes ([x, y, heading, seconds]).
#[derive(Clone, Debug, Deserialize)]
pub struct Edges {
    pub step: f64,
    pub lanes: std::collections::HashMap<String, Vec<[f64; 4]>>,
}

/// A named span of a move (animations.json `spans`), in milliseconds.
pub fn span_ms(id: &str, span: &str) -> Option<i64> {
    get(id)?.spans.get(span).map(|s| (s * 1000.0).round() as i64)
}

/// Where a move that halts where it was stopped (the park's laps) leaves the body: one point per `step` seconds of its
/// enter and first loop, written by the screen's kit (src/anim/kits/park/exercise-lap.ts haltTable).
#[derive(Clone, Debug, Deserialize)]
pub struct Halts {
    pub step: f64,
    pub points: Vec<[f64; 2]>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Leg {
    pub phase: String,
    pub kind: String,
    pub station: String,
    pub dur: f64,
    #[serde(default)]
    pub ease_mm: Option<u64>,
    #[serde(default)]
    pub min_ms: Option<u64>,
    #[serde(default)]
    pub grain_ms: Option<u64>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct PacedRow {
    pub walk_mms: u64,
    pub enter: f64,
    pub exit: f64,
    pub legs: Vec<f64>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Paced {
    pub enter_ms: i64,
    pub exit_ms: i64,
    pub marks: Vec<i64>,
    pub legs: Vec<i64>,
}

pub fn leg_ms(l: &Leg, speed_mms: u64) -> i64 {
    match l.ease_mm {
        Some(ease) if l.kind == WALK_LEG => {
            let v = speed_mms.max(1);
            let grain = l.grain_ms.unwrap_or(100).max(1);
            ((ease * 1000).div_ceil(v * grain) * grain).max(l.min_ms.unwrap_or(0)) as i64
        }
        _ => (l.dur * 1000.0).round() as i64,
    }
}

pub const WALK_LEG: &str = "walk";

pub fn paced(id: &str, speed_mms: u64) -> Option<Paced> {
    let a = get(id)?;
    if a.legs.is_empty() {
        return None;
    }
    let legs: Vec<i64> = a.legs.iter().map(|l| leg_ms(l, speed_mms)).collect();
    let mut marks = vec![0];
    let mut enter_ms = 0;
    let mut exit_ms = 0;
    for (l, ms) in a.legs.iter().zip(&legs) {
        if l.phase == "enter" {
            enter_ms += ms;
            if l.kind == WALK_LEG {
                marks.push(enter_ms);
            }
        } else {
            exit_ms += ms;
        }
    }
    Some(Paced {
        enter_ms,
        exit_ms,
        marks,
        legs,
    })
}

#[derive(Clone, Debug, Deserialize)]
pub struct Beat {
    pub id: String,
    pub at: f64,
}

pub fn beat_ms(id: &str, beat: &str) -> Option<i64> {
    let a = get(id)?;
    let b = a.beats.iter().find(|b| b.id == beat)?;
    Some(ms(a.enter) + ms(Some(b.at)))
}

#[derive(Deserialize)]
struct List {
    animations: Vec<Anim>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Timing {
    pub first_ms: i64,
    pub exit_ms: i64,
}

pub fn parse(text: &str) -> Result<Vec<Anim>, String> {
    serde_json::from_str::<List>(text).map(|l| l.animations).map_err(|e| e.to_string())
}

pub fn all() -> &'static [Anim] {
    static ALL: OnceLock<Vec<Anim>> = OnceLock::new();
    ALL.get_or_init(|| parse(SOURCE).unwrap_or_else(|e| panic!("animations.json: {e}")))
}

pub fn get(id: &str) -> Option<&'static Anim> {
    all().iter().find(|a| a.id == id)
}

fn ms(seconds: Option<f64>) -> i64 {
    (seconds.unwrap_or(0.0) * 1000.0).round() as i64
}

pub fn timing(id: &str) -> Timing {
    match get(id) {
        Some(a) => Timing {
            first_ms: ms(a.enter) + ms(a.turn.or(a.cycle)),
            exit_ms: ms(a.exit),
        },
        None => Timing { first_ms: 0, exit_ms: 0 },
    }
}

pub fn whole_ms(id: &str) -> i64 {
    let t = timing(id);
    t.first_ms + t.exit_ms
}

pub fn general(id: &str) -> bool {
    get(id).is_some_and(|a| a.group == "general")
}

pub fn seat_of(id: &str) -> Option<&'static str> {
    get(id).filter(|a| a.group == "general").and_then(|a| a.item.as_deref())
}

/// Where the body of `id` rests after a stop `seconds` (unscaled) into the move, for a move with a halt table: the
/// screen's own reading of the stop (the enter, or a time in the loop) and a straight line between the two rows round it.
pub fn halt_at(id: &str, seconds: f64) -> Option<(f64, f64)> {
    let a = get(id)?;
    let h = a.halts.as_ref().filter(|h| h.step > 0.0 && !h.points.is_empty())?;
    let enter = a.enter.unwrap_or(0.0);
    let cycle = a.cycle.unwrap_or(0.0);
    let t = seconds.max(0.0);
    let t = if t < enter || cycle <= 0.0 { t } else { enter + (t - enter) % cycle };
    let k = t / h.step;
    let i = (k.floor() as usize).min(h.points.len() - 1);
    let j = (i + 1).min(h.points.len() - 1);
    let f = (k - i as f64).clamp(0.0, 1.0);
    let (p, q) = (h.points[i], h.points[j]);
    Some((p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f))
}

pub fn walks_out(id: &str) -> bool {
    get(id).is_some_and(|a| a.walk_out)
}

pub fn cut_ms(id: &str, max_ms: i64) -> i64 {
    cut_of(timing(id).exit_ms, max_ms)
}

pub fn cut_of(exit_ms: i64, max_ms: i64) -> i64 {
    ((exit_ms as f64 * CUT_SPEED).round() as i64).max(CUT_MIN_MS).min(max_ms)
}

pub fn problems(list: &[Anim], turn_min_ms: u64, turn_max_ms: u64) -> Vec<String> {
    let mut found = Vec::new();
    for (n, a) in list.iter().enumerate() {
        if list[..n].iter().any(|b| b.id == a.id) {
            found.push(format!("duplicate id {}", a.id));
        }
        if a.group == "tool" {
            if a.item.is_none() {
                found.push(format!("{}: tool animation needs an item", a.id));
            }
            match a.turn {
                Some(turn) if (turn_min_ms as f64..=turn_max_ms as f64).contains(&(turn * 1000.0)) => {}
                _ => found.push(format!("{}: tool turn outside the allowed range", a.id)),
            }
        } else if a.turn.is_none() && a.cycle.is_none() {
            found.push(format!("{}: needs loop or turn", a.id));
        }
    }
    found
}
