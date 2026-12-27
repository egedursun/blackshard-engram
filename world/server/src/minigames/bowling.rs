pub mod noise;
pub mod physics;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::skill::{Aim, More, Spread};
use crate::rules::bowling::*;
use crate::text::bowling::{bowl_text, BowlText};
use crate::text::{fill, Lang};
pub use physics::{is_split, pin_spots, Release, Travel, PINS};

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Card {
    pub frames: Vec<Vec<u32>>,
}

impl Card {
    pub fn done(&self) -> bool {
        if self.frames.len() < FRAMES {
            return false;
        }
        let last = &self.frames[FRAMES - 1];
        match last.as_slice() {
            [10, _, _] => true,
            [a, b, _] if a + b == 10 => true,
            [a, b] => a + b < 10,
            _ => false,
        }
    }

    pub fn running(&self) -> Vec<Option<u32>> {
        let flat: Vec<u32> = self.frames.iter().flatten().copied().collect();
        let mut out = Vec::new();
        let mut i = 0;
        let mut sum = 0;
        let mut known = true;
        for (f, frame) in self.frames.iter().enumerate().take(FRAMES) {
            let value = if f == FRAMES - 1 {
                self.done().then(|| frame.iter().sum::<u32>())
            } else if frame.first() == Some(&10) {
                let bonus = flat.get(i + 1).zip(flat.get(i + 2)).map(|(a, b)| 10 + a + b);
                i += 1;
                bonus
            } else {
                let value = match frame.as_slice() {
                    [a, b] if a + b == 10 => flat.get(i + 2).map(|c| 10 + c),
                    [a, b] => Some(a + b),
                    _ => None,
                };
                i += frame.len();
                value
            };
            match value {
                Some(v) if known => {
                    sum += v;
                    out.push(Some(sum));
                }
                _ => {
                    known = false;
                    out.push(None);
                }
            }
        }
        out
    }

    pub fn scored(&self) -> u32 {
        self.running().into_iter().flatten().last().unwrap_or(0)
    }

    pub fn total(&self) -> u32 {
        let flat: Vec<u32> = self.frames.iter().flatten().copied().collect();
        let mut i = 0;
        let mut total = 0;
        for (f, frame) in self.frames.iter().enumerate().take(FRAMES) {
            if f == FRAMES - 1 {
                total += frame.iter().sum::<u32>();
                break;
            }
            let first = flat.get(i).copied().unwrap_or(0);
            if first == 10 {
                total += 10 + flat.get(i + 1).copied().unwrap_or(0) + flat.get(i + 2).copied().unwrap_or(0);
                i += 1;
            } else {
                let second = flat.get(i + 1).copied().unwrap_or(0);
                total += first + second;
                if first + second == 10 {
                    total += flat.get(i + 2).copied().unwrap_or(0);
                }
                i += 2;
            }
        }
        total
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Roll {
    pub by: usize,
    pub stand: f64,
    pub target: f64,
    pub power: f64,
    pub hook: f64,
    pub left: bool,
    pub release: Release,
    pub timing_ms: f64,
    pub travel: Travel,
    pub down: Vec<usize>,
    pub standing: [bool; PINS],
    pub split: bool,
    pub frame: usize,
    pub ball: usize,
    pub at: i64,
    pub routine_ms: u32,
    pub engram: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Bowling {
    pub cards: [Card; 2],
    pub turn: usize,
    pub standing: [bool; PINS],
    #[serde(default)]
    pub placed: Vec<(f64, f64)>,
    pub last: Option<Roll>,
    #[serde(default)]
    pub splits: [Vec<(usize, usize)>; 2],
    #[serde(default)]
    pub busy_until: i64,
    #[serde(default)]
    pub prev: Option<Box<Mark>>,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Mark {
    pub by: usize,
    pub at: i64,
    pub routine_ms: u32,
    pub pins_from: f32,
    pub ball_frames: u32,
    pub pin_frames: u32,
    pub x: f32,
}

pub fn clean(aim: Aim) -> Option<Aim> {
    let (lo, hi) = STAND_BOARDS;
    let ok = |v: f64, a: f64, b: f64| v.is_finite() && (a..=b).contains(&v);
    (ok(aim.x, lo, hi) && ok(aim.y, lo, hi) && ok(aim.power, 0.0, 1.0) && ok(aim.spin, -1.0, 1.0)).then_some(aim)
}

fn hash(n: u64) -> f64 {
    let mut x = n.wrapping_mul(0x9E3779B97F4A7C15);
    x ^= x >> 31;
    x = x.wrapping_mul(0x94D049BB133111EB);
    x ^= x >> 29;
    (x >> 11) as f64 / (1u64 << 53) as f64
}

pub fn routine_ms(n: u64, power: f64) -> u32 {
    let (lo, hi) = ROUTINE_MS;
    let v = lo as f64 + (hi - lo) as f64 * (0.7 * hash(n + 3) + 0.3 * (1.0 - power));
    v.clamp(lo as f64, hi as f64) as u32
}

fn position(card: &Card) -> (usize, usize) {
    let n = card.frames.len();
    match card.frames.last() {
        None => (1, 1),
        Some(f) if frame_closed(f, n) => (n + 1, 1),
        Some(f) => (n, f.len() + 1),
    }
}

impl Bowling {
    pub fn new(first: usize) -> Bowling {
        Bowling {
            cards: [Card::default(), Card::default()],
            turn: first,
            standing: [true; PINS],
            placed: Vec::new(),
            last: None,
            splits: [Vec::new(), Vec::new()],
            busy_until: 0,
            prev: None,
        }
    }

    pub fn next_ball(&self) -> (usize, usize) {
        position(&self.cards[self.turn])
    }

    pub fn bowl(&mut self, aim: Aim, more: More, spread: &mut dyn Spread, engram: bool) -> Roll {
        let me = self.turn;
        let left = !engram && more.left.unwrap_or(false);
        let (frame, ball) = position(&self.cards[me]);
        let exec = if engram {
            noise::engram(&aim, spread)
        } else {
            noise::owner(&aim, &more, spread)
        };
        let mirror = |x: f64| if left { -x } else { x };
        let placed: Vec<(f64, f64)> = self.placed.iter().map(|(x, y)| (mirror(*x), *y)).collect();
        let mut standing = self.standing;
        if left {
            standing = mirror_pins(standing);
        }
        let placed = if left { mirror_positions(&placed) } else { placed };
        let mut travel = physics::roll(exec.release, standing, &placed, spread);
        if left {
            travel = mirror_travel(travel);
        }
        let knocked = travel.down.len() as u32;
        let mut after = self.standing;
        for i in &travel.down {
            after[*i] = false;
        }
        let card = &mut self.cards[me];
        let fresh = card.frames.last().is_none_or(|f| frame_closed(f, card.frames.len()));
        if fresh {
            card.frames.push(vec![knocked]);
        } else if let Some(f) = card.frames.last_mut() {
            f.push(knocked);
        }
        let n = card.frames.len();
        let f = card.frames[n - 1].clone();
        let first_of_rack = f.len() == 1 || (n == FRAMES && self.standing.iter().all(|s| *s));
        let split = first_of_rack && physics::is_split(&after);
        if split {
            self.splits[me].push((n - 1, f.len() - 1));
        }
        self.standing = after;
        self.placed = travel.positions.clone();
        let closed = frame_closed(&f, n);
        if n == FRAMES && !closed && after.iter().all(|s| !s) {
            self.standing = [true; PINS];
            self.placed.clear();
        }
        if closed {
            self.standing = [true; PINS];
            self.placed.clear();
            self.turn = 1 - me;
        }
        let roll = Roll {
            by: me,
            stand: aim.x,
            target: aim.y,
            power: aim.power,
            hook: aim.spin,
            left,
            release: exec.release,
            timing_ms: exec.timing_ms,
            down: travel.down.clone(),
            travel,
            standing: after,
            split,
            frame,
            ball,
            at: 0,
            routine_ms: if engram {
                routine_ms((self.cards[0].frames.len() * 7 + self.cards[1].frames.len() * 13 + ball) as u64, aim.power)
            } else {
                0
            },
            engram,
        };
        self.prev = self.last.as_ref().map(|r| {
            Box::new(Mark {
                by: r.by,
                at: r.at,
                routine_ms: r.routine_ms,
                pins_from: r.travel.pins_from,
                ball_frames: r.travel.ball.len() as u32,
                pin_frames: r.travel.pins.len() as u32,
                x: r.travel.ball.first().map(|b| b.0).unwrap_or(0.0),
            })
        });
        self.last = Some(roll.clone());
        roll
    }

    pub fn stamp(&mut self, now: i64) {
        let busy = self.busy_until;
        if let Some(r) = self.last.as_mut() {
            r.at = now.max(busy) + r.routine_ms as i64;
            self.busy_until = r.at + (r.travel.seconds as f64 * 1000.0) as i64 + PIN_BEAT_MS as i64;
        }
    }

    pub fn over(&self) -> bool {
        self.cards.iter().all(Card::done)
    }
}

fn mirror_pins(s: [bool; PINS]) -> [bool; PINS] {
    const M: [usize; PINS] = [0, 2, 1, 5, 4, 3, 9, 8, 7, 6];
    let mut out = [false; PINS];
    for i in 0..PINS {
        out[M[i]] = s[i];
    }
    out
}

fn mirror_positions(p: &[(f64, f64)]) -> Vec<(f64, f64)> {
    const M: [usize; PINS] = [0, 2, 1, 5, 4, 3, 9, 8, 7, 6];
    if p.len() != PINS {
        return Vec::new();
    }
    let mut out = vec![(0.0, 0.0); PINS];
    for i in 0..PINS {
        out[M[i]] = p[i];
    }
    out
}

fn mirror_travel(mut t: Travel) -> Travel {
    const M: [usize; PINS] = [0, 2, 1, 5, 4, 3, 9, 8, 7, 6];
    for b in t.ball.iter_mut() {
        b.0 = -b.0;
    }
    for f in t.pins.iter_mut() {
        let old = f.clone();
        for i in 0..PINS.min(old.len()) {
            let (x, y, tilt, dir) = old[i];
            f[M[i]] = (-x, y, tilt, std::f32::consts::PI - dir);
        }
    }
    t.down = t.down.iter().map(|i| M[*i]).collect();
    t.down.sort_unstable();
    t.positions = mirror_positions(&t.positions.iter().map(|(x, y)| (-x, *y)).collect::<Vec<_>>());
    t.entry_board = BOARDS + 1.0 - t.entry_board;
    t.entry_deg = -t.entry_deg;
    t
}

fn frame_closed(f: &[u32], index: usize) -> bool {
    if index < FRAMES {
        return f.first() == Some(&10) || f.len() >= 2;
    }
    match f {
        [_, _, _] => true,
        [a, b] => a + b < 10,
        _ => false,
    }
}

fn w(lang: Lang, t: BowlText) -> &'static str {
    lang.pick(bowl_text(t))
}

fn frames_text(card: &Card) -> String {
    if card.frames.is_empty() {
        return "-".into();
    }
    card.frames
        .iter()
        .map(|f| f.iter().map(u32::to_string).collect::<Vec<_>>().join("/"))
        .collect::<Vec<_>>()
        .join(" ")
}

pub fn shot_text(b: &Bowling, lang: Lang) -> String {
    b.last
        .as_ref()
        .map(|r| {
            if r.travel.gutter {
                w(lang, BowlText::Gutter).trim_start_matches(", ").to_string()
            } else {
                r.down.len().to_string()
            }
        })
        .unwrap_or_default()
}

pub struct Who<'a> {
    pub me: usize,
    pub person: &'a str,
    pub you: &'a str,
}

pub fn facts(b: &Bowling, who: &Who, lang: Lang) -> Vec<String> {
    let them = 1 - who.me;
    let name = |i: usize| if i == who.me { who.you.to_string() } else { who.person.to_string() };
    let mut out = vec![
        w(lang, BowlText::Rules).to_string(),
        w(lang, BowlText::Lane).to_string(),
        w(lang, BowlText::Fields).to_string(),
        w(lang, BowlText::Mechanics).to_string(),
    ];
    out.push(fill(
        w(lang, BowlText::Card),
        &[
            ("mine", &b.cards[who.me].scored().to_string()),
            ("frames", &frames_text(&b.cards[who.me])),
            ("theirs", &b.cards[them].scored().to_string()),
            ("their_frames", &frames_text(&b.cards[them])),
            ("person", who.person),
        ],
    ));
    let standing: Vec<String> = (0..PINS).filter(|i| b.standing[*i]).map(|i| (i + 1).to_string()).collect();
    out.push(fill(w(lang, BowlText::Standing), &[("pins", &standing.join(", "))]));
    if b.turn == who.me {
        let (frame, ball) = b.next_ball();
        out.push(fill(w(lang, BowlText::Frame), &[("frame", &frame.to_string()), ("ball", &ball.to_string())]));
    }
    if let Some(r) = &b.last {
        let mut extra = String::new();
        if r.travel.gutter {
            extra.push_str(w(lang, BowlText::Gutter));
        }
        if r.split {
            extra.push_str(w(lang, BowlText::Split));
        }
        out.push(fill(
            w(lang, BowlText::Last),
            &[
                ("who", &name(r.by)),
                ("down", &r.down.len().to_string()),
                ("board", &format!("{:.1}", r.travel.entry_board)),
                ("angle", &format!("{:.1}", r.travel.entry_deg.abs())),
                ("extra", &extra),
            ],
        ));
    }
    out
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct CardView {
    pub frames: Vec<Vec<u32>>,
    pub total: u32,
    pub running: Vec<Option<u32>>,
    pub splits: Vec<Vec<u32>>,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct BowlEventView {
    pub t: f32,
    pub cue: String,
    pub n: u32,
    pub speed: f32,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct RollView {
    pub by: super::Player,
    pub ball: Vec<f32>,
    pub pins: Vec<Vec<f32>>,
    pub pins_from: f32,
    pub fps: u32,
    pub events: Vec<BowlEventView>,
    pub down: Vec<u32>,
    pub gutter: bool,
    pub split: bool,
    pub entry_board: f64,
    pub entry_deg: f64,
    pub stand: f64,
    pub target: f64,
    pub speed: f64,
    pub rpm: f64,
    pub left: bool,
    pub timing_ms: f64,
    pub frame: u32,
    pub ball_no: u32,
    pub at: i64,
    pub routine_ms: u32,
    pub before: Vec<bool>,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct BowlingView {
    pub owner: CardView,
    pub engram: CardView,
    pub standing: Vec<bool>,
    pub pins: Vec<Vec<f64>>,
    pub last: Option<RollView>,
    pub frame: u32,
    pub ball: u32,
    pub lane: f64,
    pub width: f64,
    pub arrows: f64,
    pub oil: f64,
}

fn card_view(c: &Card, splits: &[(usize, usize)]) -> CardView {
    CardView {
        frames: c.frames.clone(),
        total: c.scored(),
        running: c.running(),
        splits: splits.iter().map(|(f, b)| vec![*f as u32, *b as u32]).collect(),
    }
}

pub fn view(b: &Bowling, player: impl Fn(usize) -> super::Player, owner: usize) -> BowlingView {
    let engram = 1 - owner;
    let (frame, ball) = b.next_ball();
    let spots = pin_spots();
    BowlingView {
        owner: card_view(&b.cards[owner], &b.splits[owner]),
        engram: card_view(&b.cards[engram], &b.splits[engram]),
        standing: b.standing.to_vec(),
        pins: (0..PINS)
            .map(|i| b.placed.get(i).copied().unwrap_or(spots[i]))
            .map(|(x, y)| vec![x, y])
            .collect(),
        last: b.last.as_ref().map(|r| {
            let mut before = r.standing;
            for d in &r.down {
                before[*d] = true;
            }
            RollView {
                by: player(r.by),
                ball: r.travel.ball.iter().flat_map(|(x, y)| [*x, *y]).collect(),
                pins: r
                    .travel
                    .pins
                    .iter()
                    .map(|f| f.iter().flat_map(|(x, y, t, d)| [*x, *y, *t, *d]).collect())
                    .collect(),
                pins_from: r.travel.pins_from,
                fps: (1.0 / FRAME_S).round() as u32,
                events: r
                    .travel
                    .events
                    .iter()
                    .map(|e| BowlEventView {
                        t: e.t,
                        cue: super::serde_plain(&e.cue),
                        n: e.n as u32,
                        speed: e.speed,
                    })
                    .collect(),
                down: r.down.iter().map(|d| *d as u32).collect(),
                gutter: r.travel.gutter,
                split: r.split,
                entry_board: r.travel.entry_board,
                entry_deg: r.travel.entry_deg,
                stand: r.stand,
                target: r.target,
                speed: r.release.speed,
                rpm: r.release.rpm,
                left: r.left,
                timing_ms: r.timing_ms,
                frame: r.frame as u32,
                ball_no: r.ball as u32,
                at: r.at,
                routine_ms: r.routine_ms,
                before: before.to_vec(),
            }
        }),
        frame: frame as u32,
        ball: ball as u32,
        lane: LANE_M,
        width: WIDTH_M,
        arrows: ARROWS_M,
        oil: OIL_M,
    }
}

fn card_stage(c: &Card) -> crate::protocol::BowlCardStage {
    crate::protocol::BowlCardStage {
        frames: c.frames.clone(),
        total: c.scored(),
    }
}

fn score_stage(cards: &[Card; 2], engram: usize) -> crate::protocol::BowlScore {
    crate::protocol::BowlScore {
        owner: card_stage(&cards[1 - engram]),
        engram: card_stage(&cards[engram]),
    }
}

fn unrolled(cards: &[Card; 2], by: usize) -> [Card; 2] {
    let mut out = cards.clone();
    let card = &mut out[by];
    if let Some(f) = card.frames.last_mut() {
        f.pop();
        if f.is_empty() {
            card.frames.pop();
        }
    }
    out
}

fn ms(s: f64) -> u32 {
    (s * 1000.0).round().max(0.0) as u32
}

fn mm(v: f32) -> i32 {
    if v.is_finite() {
        (v as f64 * 1000.0).round() as i32
    } else {
        GONE
    }
}

pub const GONE: i32 = i32::MIN;

pub fn stage(b: &Bowling, engram: usize, from: i64, next_engram: bool, over: bool) -> crate::protocol::BowlStage {
    use crate::protocol::{BowlMark, BowlRollStage, BowlStage};
    let (frame, ball) = b.next_ball();
    let last = b.last.as_ref().map(|r| {
        let mut before = r.standing;
        for d in &r.down {
            before[*d] = true;
        }
        let first_pin = r
            .travel
            .events
            .iter()
            .filter(|e| matches!(e.cue, physics::Cue::Pin | physics::Cue::Crash))
            .map(|e| e.t)
            .fold(f32::INFINITY, f32::min);
        BowlRollStage {
            engram: r.by == engram,
            at: r.at,
            routine_ms: r.routine_ms,
            seconds_ms: ms(r.travel.seconds as f64),
            fps: (1.0 / FRAME_S).round() as u32,
            pins_from_ms: ms(r.travel.pins_from as f64),
            hit_ms: first_pin.is_finite().then(|| ms(first_pin as f64)),
            gutter: r.travel.gutter,
            before: before.to_vec(),
            left: r.standing.to_vec(),
            ball: r.travel.ball.iter().flat_map(|(x, y)| [mm(*x), mm(*y)]).collect(),
            pins: r
                .travel
                .pins
                .iter()
                .map(|f| f.iter().flat_map(|(x, y, t, d)| [mm(*x), mm(*y), mm(*t), mm(*d)]).collect())
                .collect(),
        }
    });
    BowlStage {
        from,
        over,
        next_engram,
        frame: frame as u32,
        ball: ball as u32,
        standing: b.standing.to_vec(),
        score: score_stage(&b.cards, engram),
        before: b.last.as_ref().map(|r| score_stage(&unrolled(&b.cards, r.by), engram)),
        last,
        prev: b.prev.as_deref().map(|m| BowlMark {
            engram: m.by == engram,
            at: m.at,
            routine_ms: m.routine_ms,
            pins_from_ms: ms(m.pins_from as f64),
            ball_frames: m.ball_frames,
            pin_frames: m.pin_frames,
            x_mm: mm(m.x),
        }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_card_counts_strikes_spares_and_the_tenth_frame_bonus() {
        let card = Card {
            frames: vec![vec![10]; 9].into_iter().chain([vec![10, 10, 10]]).collect(),
        };
        assert!(card.done());
        assert_eq!(card.total(), 300);
        let spares = Card {
            frames: vec![vec![5, 5]; 9].into_iter().chain([vec![5, 5, 5]]).collect(),
        };
        assert_eq!(spares.total(), 150);
        let open = Card { frames: vec![vec![3, 4]; 10] };
        assert!(open.done());
        assert_eq!(open.total(), 70);
        assert_eq!(card.running().last(), Some(&Some(300)));
        assert_eq!(open.running()[..3], [Some(7), Some(14), Some(21)]);
    }

    #[test]
    fn a_frame_total_waits_for_its_bonus_rolls_and_every_frame_after_it_waits_too() {
        let card = |frames: Vec<Vec<u32>>| Card { frames };
        assert_eq!(card(vec![vec![10]]).running(), vec![None]);
        assert_eq!(card(vec![vec![10]]).scored(), 0);
        assert_eq!(card(vec![vec![8, 2]]).running(), vec![None]);
        assert_eq!(card(vec![vec![3, 4], vec![10], vec![7, 3]]).running(), vec![Some(7), Some(27), None]);
        assert_eq!(card(vec![vec![3, 4], vec![10], vec![7, 3]]).scored(), 27);
        assert_eq!(card(vec![vec![10], vec![10]]).running(), vec![None, None]);
        assert_eq!(card(vec![vec![10], vec![10], vec![4]]).running(), vec![Some(24), None, None]);
        assert_eq!(card(vec![vec![8, 2], vec![5]]).running(), vec![Some(15), None]);
        assert_eq!(card(vec![vec![4]]).running(), vec![None]);
        let mut nine = vec![vec![3, 4]; 9];
        nine.push(vec![10, 10]);
        assert_eq!(card(nine.clone()).running()[9], None);
        nine[9].push(10);
        assert_eq!(card(nine).running()[9], Some(63 + 30));
    }

    #[test]
    fn a_game_with_pins_cleared_from_the_deck_is_saved_and_read_back() {
        let mut spread = crate::minigames::skill::Fixed {
            draws: vec![0.0; 400000],
            at: 0,
            pull: crate::minigames::skill::Pull {
                sigma: 0.0,
                ideal: 0.0,
                drop: 0.0,
                wobble: 0.0,
            },
        };
        let mut b = Bowling::new(0);
        let aim = Aim {
            x: 25.0,
            y: 12.0,
            power: 0.5,
            spin: 0.45,
        };
        for _ in 0..2 {
            b.bowl(aim, More::default(), &mut spread, false);
        }
        let last = b.last.as_ref().expect("a roll");
        assert!(
            last.travel.pins.iter().flatten().any(|p| !p.0.is_finite()),
            "the second ball starts with pins already gone"
        );
        let text = serde_json::to_string(&b).expect("saved");
        let back: Bowling = serde_json::from_str(&text).expect("read back");
        assert_eq!(back.cards, b.cards);
        let gone = |t: &physics::Travel| t.pins.iter().flatten().filter(|p| !p.0.is_finite()).count();
        assert_eq!(gone(&back.last.as_ref().expect("a roll").travel), gone(&last.travel));
    }
}

#[cfg(test)]
pub mod calibration {
    use super::physics::{board_x, roll, x_board, Release};
    use super::*;
    use crate::minigames::skill::{Fixed, Pull};

    fn exact() -> Fixed {
        Fixed {
            draws: vec![0.0; 400000],
            at: 0,
            pull: Pull {
                sigma: 0.0,
                ideal: 0.0,
                drop: 0.0,
                wobble: 0.0,
            },
        }
    }

    fn release(lay: f64, target: f64, power: f64, spin: f64) -> Release {
        let (rpm, axis) = noise::hook_of(spin);
        let x = board_x(lay);
        Release {
            x,
            angle: (board_x(target) - x).atan2(ARROWS_M),
            speed: noise::speed_of(power),
            rpm,
            axis_deg: axis,
            loft: LOFT_M,
        }
    }

    pub const STRIKE: (f64, f64) = (0.55, 0.6);
    pub const SPARE: (f64, f64) = (0.62, 0.0);

    fn plan_strike() -> (f64, f64) {
        let target = 10.0;
        let mut best = (99.0, 20.0);
        for k in 0..80 {
            let lay = 8.0 + k as f64 * 0.25;
            let t = roll(release(lay, target, STRIKE.0, STRIKE.1), [false; PINS], &[], &mut exact());
            let e = (t.entry_board - 17.5).abs();
            if !t.gutter && e < best.0 {
                best = (e, lay);
            }
        }
        (best.1 + BALL_OFFSET_BOARDS, target)
    }

    fn plan_spare(pin_x: f64, pin_y: f64) -> (f64, f64) {
        let b = x_board(pin_x);
        let lay = if b < 15.0 {
            30.0
        } else if b > 25.0 {
            10.0
        } else {
            20.0
        };
        let mut best = (99.0, 20.0);
        for k in 0..120 {
            let target = 1.0 + k as f64 * 0.33;
            let t = roll(release(lay, target, SPARE.0, SPARE.1), [false; PINS], &[], &mut exact());
            if t.gutter {
                continue;
            }
            let at = t
                .ball
                .iter()
                .min_by(|a, b2| ((a.1 as f64) - pin_y).abs().partial_cmp(&((b2.1 as f64) - pin_y).abs()).unwrap())
                .copied()
                .unwrap();
            let e = (at.0 as f64 - pin_x).abs();
            if e < best.0 {
                best = (e, target);
            }
        }
        (lay + BALL_OFFSET_BOARDS, best.1)
    }

    pub struct Stats {
        pub average: f64,
        pub strikes: f64,
        pub single: f64,
        pub multi: f64,
        pub opens: f64,
        pub high: f64,
        pub best: u32,
    }

    pub fn play(games: usize) -> Stats {
        let mut fair = crate::minigames::pool::noise::Seeded::new(21);
        let strike = plan_strike();
        let mut spares = std::collections::HashMap::new();
        let spots = pin_spots();
        let (mut total, mut firsts, mut strikes, mut singles, mut single_made, mut multis, mut multi_made, mut opens, mut high, mut best) =
            (0u64, 0u64, 0u64, 0u64, 0u64, 0u64, 0u64, 0u64, 0u64, 0u32);
        for _ in 0..games {
            let mut g = Bowling::new(0);
            while !g.cards[0].done() {
                let full = g.standing.iter().all(|s| *s);
                let (aim, before) = if full {
                    (
                        Aim {
                            x: strike.0,
                            y: strike.1,
                            power: STRIKE.0,
                            spin: STRIKE.1,
                        },
                        10,
                    )
                } else {
                    let key = (0..PINS).find(|i| g.standing[*i]).unwrap_or(0);
                    let (x, y) = g.placed.get(key).copied().unwrap_or(spots[key]);
                    let plan = *spares.entry(key).or_insert_with(|| plan_spare(x, y));
                    (
                        Aim {
                            x: plan.0,
                            y: plan.1,
                            power: SPARE.0,
                            spin: SPARE.1,
                        },
                        g.standing.iter().filter(|s| **s).count(),
                    )
                };
                let r = g.bowl(aim, More::default(), &mut fair, true);
                g.turn = 0;
                let left = r.standing.iter().filter(|s| **s).count();
                if full {
                    firsts += 1;
                    if left == 0 {
                        strikes += 1;
                    }
                } else if before == 1 {
                    singles += 1;
                    if left == 0 {
                        single_made += 1;
                    }
                } else {
                    multis += 1;
                    if left == 0 {
                        multi_made += 1;
                    }
                }
            }
            let c = &g.cards[0];
            let score = c.total();
            total += score as u64;
            best = best.max(score);
            if score >= 200 {
                high += 1;
            }
            opens += c
                .frames
                .iter()
                .take(FRAMES)
                .filter(|f| f.first() != Some(&10) && f.iter().take(2).sum::<u32>() < 10)
                .count() as u64;
        }
        let n = games as f64;
        Stats {
            average: total as f64 / n,
            strikes: strikes as f64 / firsts.max(1) as f64,
            single: single_made as f64 / singles.max(1) as f64,
            multi: multi_made as f64 / multis.max(1) as f64,
            opens: opens as f64 / n,
            high: high as f64 / n,
            best,
        }
    }

    #[test]
    fn the_engram_bowls_like_an_amateur_averaging_120_to_160() {
        let s = play(100);
        let line = format!(
            "average {:.1} strikes {:.2} single-pin {:.2} multi-pin {:.2} opens {:.1} 200+ {:.3} best {}",
            s.average, s.strikes, s.single, s.multi, s.opens, s.high, s.best
        );
        eprintln!("{line}");
        assert!(s.average >= 120.0 && s.average <= 160.0, "{line}");
        assert!(s.opens >= 3.0 && s.opens <= 6.0, "{line}");
        assert!(s.high <= 0.05, "{line}");
        assert!(s.best < 300, "{line}");
    }

    #[test]
    fn first_balls_strike_twelve_to_twenty_five_percent_and_single_pins_are_made_more_often_than_multi_pin_leaves() {
        let mut fair = crate::minigames::pool::noise::Seeded::new(22);
        let strike = plan_strike();
        let spots = pin_spots();
        let (mut firsts, mut strikes) = (0, 0);
        let mut singles = (0, 0);
        let mut multis = (0, 0);
        let mut plans = std::collections::HashMap::new();
        for _ in 0..800 {
            let mut g = Bowling::new(0);
            let r = g.bowl(
                Aim {
                    x: strike.0,
                    y: strike.1,
                    power: STRIKE.0,
                    spin: STRIKE.1,
                },
                More::default(),
                &mut fair,
                true,
            );
            firsts += 1;
            let left: Vec<usize> = (0..PINS).filter(|i| r.standing[*i]).collect();
            if left.is_empty() {
                strikes += 1;
                continue;
            }
            let key = left[0];
            let (x, y) = g.placed.get(key).copied().unwrap_or(spots[key]);
            let plan = *plans.entry(key).or_insert_with(|| plan_spare(x, y));
            g.turn = 0;
            let r2 = g.bowl(
                Aim {
                    x: plan.0,
                    y: plan.1,
                    power: SPARE.0,
                    spin: SPARE.1,
                },
                More::default(),
                &mut fair,
                true,
            );
            let made = r2.standing.iter().all(|s| !s);
            let slot = if left.len() == 1 { &mut singles } else { &mut multis };
            slot.0 += 1;
            if made {
                slot.1 += 1;
            }
        }
        let sr = strikes as f64 / firsts as f64;
        let single = singles.1 as f64 / singles.0.max(1) as f64;
        let multi = multis.1 as f64 / multis.0.max(1) as f64;
        let line = format!("strikes {sr:.2} single-pin {single:.2} ({}) multi-pin {multi:.2} ({})", singles.0, multis.0);
        eprintln!("{line}");
        assert!((0.12..=0.25).contains(&sr), "{line}");
        assert!((0.55..=0.85).contains(&single), "{line}");
        assert!((0.25..=0.50).contains(&multi), "{line}");
    }
}
