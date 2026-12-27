pub mod noise;
pub mod physics;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::skill::{Aim, More, Spread};
use crate::rules::pool::*;
use crate::text::minigames::GameWords;
use crate::text::pool::{pool_text, PoolText};
use crate::text::{fill, Lang};
pub use physics::{Ball, Event, Shot, BALLS, CUE};

pub const EIGHT: usize = 8;

pub fn head_spot() -> (f64, f64) {
    (W_M / 4.0, H_M / 2.0)
}

pub fn foot_spot() -> (f64, f64) {
    (W_M * 0.75, H_M / 2.0)
}

pub fn rack() -> [Ball; BALLS] {
    let mut balls = [Ball { x: 0.0, y: 0.0, on: true }; BALLS];
    let (hx, hy) = head_spot();
    balls[CUE] = Ball { x: hx, y: hy, on: true };
    let order = [1usize, 9, 2, 10, 8, 3, 11, 4, 12, 5, 13, 6, 14, 7, 15];
    let d = BALL_M * 2.0 + RACK_GAP_M;
    let (ax, ay) = foot_spot();
    let mut k = 0;
    for row in 0..5 {
        for i in 0..=row {
            balls[order[k]] = Ball {
                x: ax + row as f64 * d * 3f64.sqrt() / 2.0,
                y: ay + (i as f64 - row as f64 / 2.0) * d,
                on: true,
            };
            k += 1;
        }
    }
    balls
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum Group {
    Solids,
    Stripes,
}

pub fn group_of(id: usize) -> Option<Group> {
    match id {
        1..=7 => Some(Group::Solids),
        9..=15 => Some(Group::Stripes),
        _ => None,
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum Foul {
    Scratch,
    NoContact,
    WrongBall,
    NoRail,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum Hand {
    Anywhere,
    Kitchen,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Played {
    pub by: usize,
    pub angle: f64,
    pub power: f64,
    pub side: f64,
    pub top: f64,
    pub off_deg: f64,
    pub speed: f64,
    pub placed: Option<(f64, f64)>,
    pub called: Option<u8>,
    pub shot: Shot,
    pub foul: Option<Foul>,
    pub broke: bool,
    pub at: i64,
    pub routine_ms: u32,
    #[serde(default)]
    pub engram: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Logged {
    pub by: usize,
    pub first: Option<usize>,
    pub potted: Vec<usize>,
    pub foul: Option<Foul>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Pool {
    pub balls: Vec<Ball>,
    pub turn: usize,
    pub groups: [Option<Group>; 2],
    pub last: Option<Played>,
    pub winner: Option<usize>,
    pub shots: u32,
    #[serde(default)]
    pub hand: Option<Hand>,
    #[serde(default)]
    pub log: Vec<Logged>,
    #[serde(default)]
    pub busy_until: i64,
}

pub fn clean(aim: Aim) -> Option<Aim> {
    let ok = |v: f64, lo: f64, hi: f64| v.is_finite() && (lo..=hi).contains(&v);
    if !ok(aim.power, 0.0, 1.0) || aim.power <= 0.0 || !ok(aim.spin, -1.0, 1.0) || !aim.x.is_finite() {
        return None;
    }
    Some(Aim {
        x: aim.x.rem_euclid(360.0),
        ..aim
    })
}

pub fn clean_more(m: More) -> Option<More> {
    let fine = m.top.is_finite()
        && (-1.0..=1.0).contains(&m.top)
        && m.cue.is_none_or(|(x, y)| x.is_finite() && y.is_finite())
        && m.pocket.is_none_or(|p| (1..=6).contains(&p));
    fine.then_some(m)
}

fn hash(n: u64) -> f64 {
    let mut x = n.wrapping_mul(0x9E3779B97F4A7C15);
    x ^= x >> 29;
    x = x.wrapping_mul(0xBF58476D1CE4E5B9);
    x ^= x >> 32;
    (x >> 11) as f64 / (1u64 << 53) as f64
}

pub fn routine_ms(shots: u32, power: f64, distance: f64) -> u32 {
    let (lo, hi) = ROUTINE_MS;
    let span = (hi - lo) as f64;
    let v = lo as f64 + span * (0.25 + 0.45 * hash(shots as u64 + 17) + 0.15 * power + 0.15 * (distance / 2.0).min(1.0));
    v.clamp(lo as f64, hi as f64) as u32
}

impl Pool {
    pub fn new(first: usize) -> Pool {
        Pool {
            balls: rack().to_vec(),
            turn: first,
            groups: [None, None],
            last: None,
            winner: None,
            shots: 0,
            hand: Some(Hand::Kitchen),
            log: Vec::new(),
            busy_until: 0,
        }
    }

    fn grid(&self) -> [Ball; BALLS] {
        let mut out = [Ball { x: 0.0, y: 0.0, on: false }; BALLS];
        for (i, b) in self.balls.iter().take(BALLS).enumerate() {
            out[i] = *b;
        }
        out
    }

    pub fn cleared(&self, p: usize) -> bool {
        match self.groups[p] {
            Some(g) => (1..BALLS).filter(|i| group_of(*i) == Some(g)).all(|i| !self.balls[i].on),
            None => false,
        }
    }

    pub fn on_eight(&self) -> bool {
        self.cleared(self.turn)
    }

    pub fn placeable(&self, x: f64, y: f64) -> bool {
        let r = BALL_M;
        let inside = x >= r && x <= W_M - r && y >= r && y <= H_M - r;
        let kitchen = self.hand != Some(Hand::Kitchen) || x <= HEAD_STRING_X;
        let free = self
            .balls
            .iter()
            .enumerate()
            .skip(1)
            .all(|(_, b)| !b.on || (b.x - x).hypot(b.y - y) >= 2.0 * r + 0.001);
        inside && kitchen && free
    }

    fn free_spot(&self, at: (f64, f64)) -> (f64, f64) {
        let mut x = at.0;
        while self.balls.iter().skip(1).any(|b| b.on && (b.x - x).hypot(b.y - at.1) < BALL_M * 2.05) {
            x -= BALL_M * 2.05;
        }
        (x, at.1)
    }

    pub fn shoot(&mut self, aim: Aim, more: More, spread: &mut dyn Spread, engram: bool) -> Result<Played, GameWords> {
        let me = self.turn;
        let more = clean_more(more).ok_or(GameWords::BadAim)?;
        let mut placed = None;
        if self.hand.is_some() {
            let (x, y) = more.cue.unwrap_or_else(|| (self.balls[CUE].x, self.balls[CUE].y));
            if !self.placeable(x, y) {
                return Err(GameWords::PoolPlace);
            }
            self.balls[CUE] = Ball { x, y, on: true };
            placed = Some((x, y));
        }
        let on_eight = self.on_eight();
        if on_eight && more.pocket.is_none() {
            return Err(GameWords::PoolCall);
        }
        let cut = noise::cut_of(&self.balls, aim.x);
        let exec = if engram {
            noise::engram(&aim, &more, cut, spread)
        } else {
            noise::owner(&aim, &more, spread)
        };
        let mut balls = self.grid();
        let from = balls[CUE];
        let broke = self.shots == 0;
        let strike = physics::Strike {
            angle: (aim.x + exec.off_deg).to_radians(),
            speed: physics::speed_of(exec.power),
            side: exec.side,
            top: exec.top,
        };
        let shot = physics::simulate(&mut balls, strike);
        let potted: Vec<usize> = shot.potted.iter().map(|(i, _)| *i).collect();
        let scratched = potted.contains(&CUE);
        let mine = self.groups[me];
        let foul = if scratched {
            Some(Foul::Scratch)
        } else if shot.first.is_none() {
            Some(Foul::NoContact)
        } else if !broke
            && match (mine, shot.first) {
                (Some(g), Some(f)) => {
                    if on_eight {
                        f != EIGHT
                    } else {
                        group_of(f) != Some(g)
                    }
                }
                (None, Some(f)) => f == EIGHT,
                _ => false,
            }
        {
            Some(Foul::WrongBall)
        } else if potted.is_empty() && !shot.rail_after_contact {
            Some(Foul::NoRail)
        } else {
            None
        };
        self.shots += 1;
        self.balls = balls.to_vec();
        let eight_in = shot.potted.iter().find(|(i, _)| *i == EIGHT).map(|(_, p)| *p);
        if let Some(pocket) = eight_in {
            if broke {
                let spot = self.free_spot(foot_spot());
                self.balls[EIGHT] = Ball {
                    x: spot.0,
                    y: spot.1,
                    on: true,
                };
            } else {
                let legal = on_eight && foul.is_none() && more.pocket == Some(pocket);
                self.winner = Some(if legal { me } else { 1 - me });
            }
        }
        if !broke && mine.is_none() && foul.is_none() {
            if let Some(g) = potted.iter().find_map(|i| group_of(*i)) {
                self.groups[me] = Some(g);
                self.groups[1 - me] = Some(if g == Group::Solids { Group::Stripes } else { Group::Solids });
            }
        }
        let kept = foul.is_none()
            && potted.iter().any(|i| match self.groups[me] {
                Some(g) if !broke => group_of(*i) == Some(g),
                _ => group_of(*i).is_some() || (*i == EIGHT && broke),
            });
        if scratched || !self.balls[CUE].on {
            let spot = self.free_spot(head_spot());
            self.balls[CUE] = Ball {
                x: spot.0,
                y: spot.1,
                on: true,
            };
        }
        self.hand = None;
        if self.winner.is_none() {
            if foul.is_some() {
                self.hand = Some(if broke && scratched { Hand::Kitchen } else { Hand::Anywhere });
                self.turn = 1 - me;
            } else if !kept {
                self.turn = 1 - me;
            }
        }
        let first_dist = self
            .balls
            .iter()
            .enumerate()
            .skip(1)
            .filter(|(_, b)| b.on)
            .map(|(_, b)| (b.x - from.x).hypot(b.y - from.y))
            .fold(f64::INFINITY, f64::min);
        let played = Played {
            by: me,
            angle: aim.x,
            power: aim.power,
            side: aim.spin,
            top: more.top,
            off_deg: exec.off_deg,
            speed: strike.speed,
            placed,
            called: more.pocket,
            shot,
            foul,
            broke,
            at: 0,
            routine_ms: if engram { routine_ms(self.shots, aim.power, first_dist.min(2.5)) } else { 0 },
            engram,
        };
        self.log.push(Logged {
            by: me,
            first: played.shot.first,
            potted: potted.clone(),
            foul,
        });
        if self.log.len() > LOG_KEEP {
            let cut = self.log.len() - LOG_KEEP;
            self.log.drain(..cut);
        }
        self.last = Some(played.clone());
        Ok(played)
    }

    pub fn stamp(&mut self, now: i64) {
        let busy = self.busy_until;
        if let Some(l) = self.last.as_mut() {
            l.at = now.max(busy) + l.routine_ms as i64;
            self.busy_until = l.at + (l.shot.seconds as f64 * 1000.0) as i64 + ROLL_BEAT_MS as i64;
        }
    }
}

fn w(lang: Lang, t: PoolText) -> &'static str {
    lang.pick(pool_text(t))
}

pub fn group_word(g: Option<Group>, lang: Lang) -> &'static str {
    match g {
        Some(Group::Solids) => w(lang, PoolText::Solids),
        Some(Group::Stripes) => w(lang, PoolText::Stripes),
        None => "-",
    }
}

pub fn foul_word(f: Foul, lang: Lang) -> &'static str {
    w(
        lang,
        match f {
            Foul::Scratch => PoolText::Scratch,
            Foul::NoContact => PoolText::NoContact,
            Foul::WrongBall => PoolText::WrongBall,
            Foul::NoRail => PoolText::NoRail,
        },
    )
}

pub fn shot_text(p: &Pool, lang: Lang) -> String {
    p.last
        .as_ref()
        .map(|l| {
            let potted: Vec<String> = l.shot.potted.iter().map(|(i, _)| i.to_string()).collect();
            let foul = l.foul.map(|f| format!(", {}", foul_word(f, lang))).unwrap_or_default();
            format!(
                "{} {}{}",
                if potted.is_empty() { "-".to_string() } else { potted.join(" ") },
                w(lang, PoolText::Potted),
                foul
            )
        })
        .unwrap_or_default()
}

pub struct Who<'a> {
    pub me: usize,
    pub person: &'a str,
    pub you: &'a str,
}

pub fn facts(p: &Pool, who: &Who, lang: Lang) -> Vec<String> {
    let them = 1 - who.me;
    let name = |i: usize| if i == who.me { who.you.to_string() } else { who.person.to_string() };
    let mut out = vec![
        w(lang, PoolText::Rules).to_string(),
        w(lang, PoolText::Fields).to_string(),
        w(lang, PoolText::Mechanics).to_string(),
    ];
    let pockets: Vec<String> = physics::drops().iter().map(|d| format!("{}: {:.3}, {:.3}", d.id, d.x, d.y)).collect();
    out.push(fill(w(lang, PoolText::Pockets), &[("pockets", &pockets.join("; "))]));
    let balls: Vec<String> = p
        .balls
        .iter()
        .enumerate()
        .filter(|(_, b)| b.on)
        .map(|(i, b)| format!("{}: {:.3}, {:.3}", if i == 0 { "0 (cue)".to_string() } else { i.to_string() }, b.x, b.y))
        .collect();
    out.push(fill(w(lang, PoolText::Balls), &[("balls", &balls.join("; "))]));
    if p.groups[who.me].is_some() {
        out.push(fill(
            w(lang, PoolText::Groups),
            &[
                ("mine", group_word(p.groups[who.me], lang)),
                ("theirs", group_word(p.groups[them], lang)),
                ("person", who.person),
            ],
        ));
    } else {
        out.push(w(lang, PoolText::Open).to_string());
    }
    if p.turn == who.me {
        match p.hand {
            Some(Hand::Anywhere) => out.push(w(lang, PoolText::HandAnywhere).to_string()),
            Some(Hand::Kitchen) => out.push(fill(w(lang, PoolText::HandKitchen), &[("x", &format!("{HEAD_STRING_X:.2}"))])),
            None => {}
        }
        if p.on_eight() {
            out.push(w(lang, PoolText::Call).to_string());
        }
    }
    match &p.last {
        Some(l) => {
            let first = l.shot.first.map(|f| f.to_string()).unwrap_or_else(|| "-".into());
            let potted: Vec<String> = l.shot.potted.iter().map(|(i, k)| format!("{i}→{k}")).collect();
            out.push(fill(
                w(lang, PoolText::Last),
                &[
                    ("who", &name(l.by)),
                    ("first", &first),
                    ("potted", &if potted.is_empty() { "-".into() } else { potted.join(", ") }),
                ],
            ));
            if let Some(f) = l.foul {
                out.push(fill(w(lang, PoolText::Foul), &[("foul", foul_word(f, lang))]));
            }
        }
        None => out.push(fill(w(lang, PoolText::LastNone), &[("who", &name(p.turn))])),
    }
    out
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct PoolBallView {
    pub id: u32,
    pub x: f64,
    pub y: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct PoolEventView {
    pub t: f32,
    pub hit: String,
    pub a: u32,
    pub b: u32,
    pub speed: f32,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct PoolShotView {
    pub by: super::Player,
    pub frames: Vec<Vec<f32>>,
    pub fps: u32,
    pub events: Vec<PoolEventView>,
    pub first: Option<u32>,
    pub potted: Vec<Vec<u32>>,
    pub foul: Option<Foul>,
    pub at: i64,
    pub routine_ms: u32,
    pub angle: f64,
    pub power: f64,
    pub side: f64,
    pub top: f64,
    pub off_deg: f64,
    pub called: Option<u32>,
    pub broke: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct PoolLogView {
    pub by: super::Player,
    pub first: Option<u32>,
    pub potted: Vec<u32>,
    pub foul: Option<Foul>,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct PoolView {
    pub shots: u32,
    pub balls: Vec<PoolBallView>,
    pub groups: Vec<Option<Group>>,
    pub hand: Option<Hand>,
    pub call: bool,
    pub last: Option<PoolShotView>,
    pub log: Vec<PoolLogView>,
    pub width: f64,
    pub height: f64,
    pub ball: f64,
    pub head_x: f64,
    pub guide: f64,
}

pub fn view(p: &Pool, player: impl Fn(usize) -> super::Player, owner: usize) -> PoolView {
    let engram = 1 - owner;
    PoolView {
        shots: p.shots,
        balls: p
            .balls
            .iter()
            .enumerate()
            .filter(|(_, b)| b.on)
            .map(|(i, b)| PoolBallView { id: i as u32, x: b.x, y: b.y })
            .collect(),
        groups: vec![p.groups[owner], p.groups[engram]],
        hand: p.hand,
        call: p.on_eight(),
        last: p.last.as_ref().map(|l| PoolShotView {
            by: player(l.by),
            frames: l
                .shot
                .frames
                .iter()
                .map(|f| f.iter().flat_map(|(i, x, y)| [*i as f32, *x, *y]).collect())
                .collect(),
            fps: (1.0 / FRAME_S).round() as u32,
            events: physics::audible(&l.shot.events)
                .into_iter()
                .map(|e| PoolEventView {
                    t: e.t,
                    hit: super::serde_plain(&e.hit),
                    a: e.a as u32,
                    b: e.b as u32,
                    speed: e.speed,
                })
                .collect(),
            first: l.shot.first.map(|f| f as u32),
            potted: l.shot.potted.iter().map(|(i, k)| vec![*i as u32, *k as u32]).collect(),
            foul: l.foul,
            at: l.at,
            routine_ms: l.routine_ms,
            angle: l.angle,
            power: l.power,
            side: l.side,
            top: l.top,
            off_deg: l.off_deg,
            called: l.called.map(u32::from),
            broke: l.broke,
        }),
        log: p
            .log
            .iter()
            .map(|g| PoolLogView {
                by: player(g.by),
                first: g.first.map(|f| f as u32),
                potted: g.potted.iter().map(|i| *i as u32).collect(),
                foul: g.foul,
            })
            .collect(),
        width: W_M,
        height: H_M,
        ball: BALL_M,
        head_x: HEAD_STRING_X,
        guide: GUIDE_M,
    }
}

fn mm(v: f64) -> i32 {
    (v * 1000.0).round() as i32
}

pub fn stage(p: &Pool, engram_index: usize) -> crate::protocol::PoolStage {
    use crate::protocol::{PoolHitStage, PoolShotStage, PoolStage};
    PoolStage {
        width_mm: mm(W_M),
        height_mm: mm(H_M),
        balls: p
            .balls
            .iter()
            .enumerate()
            .filter(|(_, b)| b.on)
            .map(|(i, b)| [i as i32, mm(b.x), mm(b.y)])
            .collect(),
        shot: p.last.as_ref().map(|l| PoolShotStage {
            engram: l.by == engram_index,
            at: l.at,
            angle_cdeg: ((l.angle + l.off_deg) * 100.0).round() as i32,
            fps: (1.0 / FRAME_S).round() as u32,
            frames: l
                .shot
                .frames
                .iter()
                .map(|f| f.iter().flat_map(|(i, x, y)| [*i as i32, mm(*x as f64), mm(*y as f64)]).collect())
                .collect(),
            hits: physics::audible(&l.shot.events)
                .into_iter()
                .map(|e| PoolHitStage {
                    t_ms: (e.t * 1000.0).round() as i32,
                    hit: super::serde_plain(&e.hit),
                    speed_mms: (e.speed * 1000.0).round() as i32,
                })
                .collect(),
        }),
    }
}

#[cfg(test)]
pub mod calibration {
    use super::*;

    pub struct Bin {
        pub name: &'static str,
        pub d: f64,
        pub l2: f64,
        pub cut: f64,
        pub band: (f64, f64),
        pub approach: f64,
    }

    pub const BINS: [Bin; 6] = [
        Bin {
            name: "A short straight",
            d: 0.5,
            l2: 0.5,
            cut: 5.0,
            band: (0.85, 0.95),
            approach: 135.0,
        },
        Bin {
            name: "B medium 30",
            d: 0.8,
            l2: 0.6,
            cut: 30.0,
            band: (0.55, 0.75),
            approach: 135.0,
        },
        Bin {
            name: "C medium 45",
            d: 0.8,
            l2: 0.6,
            cut: 45.0,
            band: (0.40, 0.60),
            approach: 135.0,
        },
        Bin {
            name: "D medium 60",
            d: 0.8,
            l2: 0.6,
            cut: 60.0,
            band: (0.25, 0.45),
            approach: 135.0,
        },
        Bin {
            name: "E long straight",
            d: 1.3,
            l2: 0.9,
            cut: 5.0,
            band: (0.35, 0.55),
            approach: 165.0,
        },
        Bin {
            name: "F thin 75",
            d: 0.8,
            l2: 0.6,
            cut: 75.0,
            band: (0.10, 0.25),
            approach: 120.0,
        },
    ];

    pub const POWER: f64 = 0.3;
    pub const POWERS: [f64; 5] = [0.3, 0.38, 0.46, 0.54, 0.62];

    fn setup(bin: &Bin, side: f64) -> Option<([Ball; BALLS], f64)> {
        let pocket = (W_M + 0.022, -0.022);
        let ua: f64 = bin.approach.to_radians();
        let ob = (pocket.0 + ua.cos() * bin.l2, pocket.1 + ua.sin() * bin.l2);
        let u = ((pocket.0 - ob.0) / bin.l2, (pocket.1 - ob.1) / bin.l2);
        let ghost = (ob.0 - u.0 * 2.0 * BALL_M, ob.1 - u.1 * 2.0 * BALL_M);
        let c = (side * bin.cut).to_radians();
        let dir = (u.0 * c.cos() - u.1 * c.sin(), u.0 * c.sin() + u.1 * c.cos());
        let cue = (ghost.0 - dir.0 * bin.d, ghost.1 - dir.1 * bin.d);
        let mut b = [Ball { x: 0.0, y: 0.0, on: false }; BALLS];
        b[CUE] = Ball { x: cue.0, y: cue.1, on: true };
        b[1] = Ball { x: ob.0, y: ob.1, on: true };
        let inside = |x: f64, y: f64| x > BALL_M * 2.0 && x < W_M - BALL_M * 2.0 && y > BALL_M * 2.0 && y < H_M - BALL_M * 2.0;
        (inside(cue.0, cue.1) && inside(ob.0, ob.1)).then_some((b, dir.1.atan2(dir.0).to_degrees()))
    }

    fn pots(balls: [Ball; BALLS], angle: f64, power: f64) -> bool {
        let mut b = balls;
        let s = physics::simulate(
            &mut b,
            physics::Strike {
                angle: angle.to_radians(),
                speed: physics::speed_of(power),
                side: 0.0,
                top: 0.0,
            },
        );
        s.potted.iter().any(|(i, p)| *i == 1 && *p == 3) && !s.potted.iter().any(|(i, _)| *i == CUE)
    }

    fn window(balls: [Ball; BALLS], ghost: f64, power: f64) -> Option<(f64, f64)> {
        let coarse: Vec<f64> = (-30..=30).map(|k| ghost + k as f64 * 0.1).collect();
        let hits: Vec<bool> = coarse.iter().map(|a| pots(balls, *a, power)).collect();
        let mut run: Option<(usize, usize)> = None;
        let mut start = None;
        for (i, h) in hits.iter().chain([false].iter()).enumerate() {
            match (*h, start) {
                (true, None) => start = Some(i),
                (false, Some(s0)) => {
                    if run.is_none_or(|(a, b)| i - s0 > b - a) {
                        run = Some((s0, i));
                    }
                    start = None;
                }
                _ => {}
            }
        }
        let (a, b) = run?;
        let edge = |inside: f64, outside: f64| {
            let (mut lo, mut hi) = (inside, outside);
            for _ in 0..5 {
                let mid = (lo + hi) / 2.0;
                if pots(balls, mid, power) {
                    lo = mid;
                } else {
                    hi = mid;
                }
            }
            lo
        };
        let left = edge(coarse[a], coarse[a] - 0.1);
        let right = edge(coarse[b - 1], coarse[b - 1] + 0.1);
        Some((left, right))
    }

    pub fn best_shot(balls: [Ball; BALLS], ghost: f64) -> (f64, f64) {
        let mut best = (ghost, POWER, 0.0);
        for power in POWERS {
            if let Some((l, r)) = window(balls, ghost, power) {
                if r - l > best.2 {
                    best = ((l + r) / 2.0, power, r - l);
                }
            }
        }
        (best.0, best.1)
    }

    pub fn best_aim(balls: [Ball; BALLS], ghost: f64) -> f64 {
        best_shot(balls, ghost).0
    }

    pub fn rate(bin: &Bin, n: usize) -> f64 {
        let mut fair = crate::minigames::pool::noise::Seeded::new(11);
        let mut made = 0;
        let mut total = 0;
        for side in [1.0, -1.0] {
            let Some((balls, ghost)) = setup(bin, side) else { continue };
            let (aim, power) = best_shot(balls, ghost);
            let cut = noise::cut_of(&balls, aim);
            for _ in 0..n / 2 {
                let a = Aim {
                    x: aim,
                    y: 0.0,
                    power,
                    spin: 0.0,
                };
                let ex = noise::engram(&a, &More::default(), cut, &mut fair);
                if pots(balls, aim + ex.off_deg, ex.power) {
                    made += 1;
                }
                total += 1;
            }
        }
        made as f64 / total as f64
    }

    pub fn pick(p: &Pool) -> (f64, Option<u8>) {
        let cue = p.balls[CUE];
        let me = p.turn;
        let wanted: Vec<usize> = (1..BALLS)
            .filter(|i| p.balls[*i].on)
            .filter(|i| match p.groups[me] {
                Some(g) if !p.cleared(me) => group_of(*i) == Some(g),
                Some(_) => *i == EIGHT,
                None => *i != EIGHT,
            })
            .collect();
        let mut best: Option<(f64, f64, u8)> = None;
        for i in &wanted {
            let ob = p.balls[*i];
            for d in physics::drops() {
                let (ux, uy) = (d.x - ob.x, d.y - ob.y);
                let l2 = ux.hypot(uy);
                let (gx, gy) = (ob.x - ux / l2 * 2.0 * BALL_M, ob.y - uy / l2 * 2.0 * BALL_M);
                let (cx, cy) = (gx - cue.x, gy - cue.y);
                let d1 = cx.hypot(cy);
                let cut = ((cx * ux + cy * uy) / (d1 * l2)).clamp(-1.0, 1.0).acos();
                if cut > 1.3 {
                    continue;
                }
                let cost = d1 * l2 / cut.cos().max(0.05);
                if best.is_none_or(|b| cost < b.0) {
                    best = Some((cost, cy.atan2(cx).to_degrees(), d.id));
                }
            }
        }
        match best {
            Some((_, a, pk)) => (a, Some(pk)),
            None => {
                let t = wanted.first().map(|i| p.balls[*i]).unwrap_or(Ball {
                    x: W_M * 0.75,
                    y: H_M / 2.0,
                    on: true,
                });
                ((t.y - cue.y).atan2(t.x - cue.x).to_degrees(), Some(1))
            }
        }
    }

    #[test]
    #[ignore]
    fn print_windows() {
        for bin in &BINS {
            for side in [1.0, -1.0] {
                let Some((balls, ghost)) = setup(bin, side) else { continue };
                for power in [0.2, 0.3, 0.45] {
                    let ok: Vec<f64> = (-200..=200).map(|k| ghost + k as f64 * 0.01).filter(|a| pots(balls, *a, power)).collect();
                    let w = if ok.is_empty() { 0.0 } else { ok[ok.len() - 1] - ok[0] };
                    let mid = if ok.is_empty() { 0.0 } else { (ok[0] + ok[ok.len() - 1]) / 2.0 - ghost };
                    eprintln!(
                        "{} side {side} power {power}: window {w:.2} deg, centre {mid:+.2} from ghost, n {}",
                        bin.name,
                        ok.len()
                    );
                }
            }
        }
    }

    #[test]
    #[ignore]
    fn write_shot_positions() {
        let mut fair = crate::minigames::pool::noise::Seeded::new(12);
        let mut out = Vec::new();
        for rack in 0..50 {
            let mut p = Pool::new(rack % 2);
            let mut shots = 0;
            while p.winner.is_none() && shots < 80 {
                let (angle, pocket) = if p.shots == 0 { (0.0, None) } else { pick(&p) };
                let cue = p.balls[CUE];
                if p.shots > 0 {
                    out.push(format!("[{:.4},{:.4},{:.2}]", cue.x, cue.y, angle));
                }
                let aim = Aim {
                    x: angle,
                    y: 0.0,
                    power: if p.shots == 0 { 0.95 } else { POWER + 0.1 },
                    spin: 0.0,
                };
                let more = More {
                    pocket: if p.on_eight() { pocket } else { None },
                    cue: p.hand.map(|_| (cue.x, cue.y)),
                    ..More::default()
                };
                let _ = p.shoot(aim, more, &mut fair, true);
                shots += 1;
            }
        }
        let path = std::env::var("POOL_SHOTS").unwrap_or_else(|_| "pool-shots.json".into());
        std::fs::write(path, format!("[{}]\n", out.join(","))).unwrap();
    }

    #[test]
    fn with_no_noise_every_bin_has_a_make_window() {
        std::thread::scope(|scope| {
            let runs: Vec<_> = BINS
                .iter()
                .map(|bin| {
                    scope.spawn(move || {
                        let mut any = false;
                        for side in [1.0, -1.0] {
                            let Some((balls, ghost)) = setup(bin, side) else { continue };
                            any = true;
                            let (aim, power) = best_shot(balls, ghost);
                            assert!(pots(balls, aim, power), "{} side {side}", bin.name);
                        }
                        assert!(any, "{}", bin.name);
                    })
                })
                .collect();
            for r in runs {
                r.join().unwrap();
            }
        });
    }

    #[test]
    fn engram_pot_rates_match_the_amateur_bands_by_cut_angle_and_distance() {
        let mut out = Vec::new();
        let rates: Vec<f64> = std::thread::scope(|scope| {
            let runs: Vec<_> = BINS.iter().map(|b| scope.spawn(move || rate(b, 400))).collect();
            runs.into_iter().map(|r| r.join().unwrap()).collect()
        });
        for (bin, r) in BINS.iter().zip(&rates) {
            out.push(format!("{} {:.2} in {:?}", bin.name, r, bin.band));
        }
        eprintln!("{}", out.join("; "));
        for (bin, r) in BINS.iter().zip(&rates) {
            assert!(*r >= bin.band.0 && *r <= bin.band.1, "{}", out.join("; "));
        }
    }
}
