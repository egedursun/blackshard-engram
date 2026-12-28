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
    #[serde(default)]
    pub walks: Option<Walks>,
}

#[derive(Clone, Debug, Default, Deserialize)]
pub struct Walks {
    pub enter: Vec<(f64, f64)>,
    pub exit: Vec<(f64, f64)>,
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

pub fn paced(id: &str) -> bool {
    get(id).is_some_and(|a| a.walks.is_some())
}

pub fn timing_at(id: &str, speed_mms: u64) -> Timing {
    let t = timing(id);
    let Some(w) = get(id).and_then(|a| a.walks.as_ref()) else { return t };
    let base = crate::rules::RULES.walk_speed_mms as f64;
    let extra = |legs: &[(f64, f64)]| -> i64 {
        legs.iter()
            .map(|&(metres, slow)| {
                let at = |speed: f64| crate::rules::stride_ms(metres, (speed / slow).round() as u64);
                at(speed_mms as f64) - at(base)
            })
            .sum()
    };
    Timing {
        first_ms: t.first_ms + extra(&w.enter),
        exit_ms: t.exit_ms + extra(&w.exit),
    }
}

pub fn walks_out(id: &str) -> bool {
    get(id).is_some_and(|a| a.walk_out)
}

pub fn cut_ms(id: &str, max_ms: i64) -> i64 {
    let exit = timing(id).exit_ms;
    ((exit as f64 * CUT_SPEED).round() as i64).max(CUT_MIN_MS).min(max_ms)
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
