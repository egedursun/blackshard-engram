//! Beer pong, the owner and their engram one on one at the terrace's table. Ten cups a side in a triangle; a turn is
//! two throws and a ball that comes down in a cup takes it off the table (the side that defends it drinks it). Both
//! balls in a turn: balls back, the same side throws two more. A side down to three cups has them re-racked once into
//! a small triangle. Hitting the last cup gives the other side a rebuttal: it throws until it misses, and clearing the
//! other side's cups in it sends the game to overtime with three cups each. A ball that bounces on the table never
//! counts.

pub mod physics;
pub mod view;

use serde::{Deserialize, Serialize};

use super::skill::{Aim, Spread};
use super::Player;
use crate::rules::pong::{
    triangle, AIM_X_MM, AIM_Y_MM, BALL_MM, CLEAN_MM, CUPS, CUP_RIM_MM, DRUNK_SPREAD, ENGRAM_FEEL, ENGRAM_NOISE, HOP_DRIFT_MM, HOP_MM, HOP_TURN, OVERTIME_CUPS,
    OWNER_FEEL, RERACK_AT, RIM_CURVE, RIM_IN, TABLE_W_M, THROWS, TREMOR,
};

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Cup {
    pub n: u8,
    pub x: f64,
    pub y: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Rack {
    pub cups: Vec<Cup>,
    /// The side's one re-rack is used.
    pub reracked: bool,
}

impl Rack {
    pub fn full() -> Rack {
        Rack::set(CUPS, false)
    }

    fn set(n: usize, reracked: bool) -> Rack {
        Rack {
            cups: triangle(n).into_iter().map(|(n, x, y)| Cup { n, x, y }).collect(),
            reracked,
        }
    }

    pub fn cup(&self, n: u8) -> Option<&Cup> {
        self.cups.iter().find(|c| c.n == n)
    }

    /// The cups left set again as the small triangle, nearest the far end, relabelled 1 to 3.
    fn rerack(&mut self) {
        *self = Rack::set(self.cups.len(), true);
    }
}

/// How a throw came down.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Landing {
    /// Clean into a cup.
    Cup,
    /// On a cup's rim, and in.
    Rim,
    /// Off one cup's rim and into another.
    Next,
    /// Off a cup's rim and out.
    Out,
    /// Down on the table, short of the cups or between them: a bounce never counts.
    Table,
    /// Past the far end of the table.
    Long,
    /// Off a side of the table.
    Wide,
}

impl Landing {
    pub fn hit(self) -> bool {
        matches!(self, Landing::Cup | Landing::Rim | Landing::Next)
    }
}

/// What came after a throw.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Then {
    /// The same turn goes on: the second throw.
    Again,
    /// The turn passes to the other side.
    Next,
    /// Both balls in: the same side throws two more.
    Back,
    /// The last cup went: the other side's rebuttal starts.
    Rebuttal,
    /// A rebuttal cleared the last cups: overtime starts, three cups a side.
    Overtime,
    /// The game is over.
    Over,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Throw {
    pub by: usize,
    pub aim_x: f64,
    pub aim_y: f64,
    pub power: f64,
    pub pitch: f64,
    pub yaw: f64,
    pub speed: f64,
    /// Seconds from the release to the rim plane.
    pub flight: f64,
    /// Where it came down through the rim plane (rack frame, millimetres).
    pub x: f64,
    pub y: f64,
    pub landing: Landing,
    /// The cup it went into.
    pub cup: Option<Cup>,
    /// The cup whose rim it touched.
    pub rim: Option<Cup>,
    /// Where it came down again off that rim.
    pub hop: Option<(f64, f64)>,
    pub at: i64,
    /// The thrower's drunk level at the throw (the engram's; the owner has none).
    #[serde(default)]
    pub drunk: u64,
    pub rebuttal: bool,
    pub overtime: u32,
    /// The defender's cups were set in the small triangle after it.
    pub rerack: bool,
    pub then: Then,
    /// The defending side's cups after it (after a re-rack; at the start of overtime, its fresh three).
    pub left: Vec<Cup>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Pong {
    /// `racks[seat]`: the cups that seat defends.
    pub racks: [Rack; 2],
    pub turn: usize,
    pub first: usize,
    /// Throws made in the turn so far, and how many went in.
    pub thrown: u8,
    pub hits: u8,
    /// The turn is a rebuttal: the side throwing lost its last cup, and throws until it misses.
    pub rebuttal: bool,
    pub overtime: u32,
    pub throws: Vec<Throw>,
    pub winner: Option<usize>,
}

/// The aim: finite and within reach of the table, or the named cup's centre when `target` names one that is left.
pub fn clean(aim: Aim, target: Option<&str>, rack: &Rack) -> Option<Aim> {
    let (mut x, mut y) = (aim.x, aim.y);
    if let Some(t) = target.filter(|t| !t.trim().is_empty()) {
        let c = rack.cup(cup_named(t)?)?;
        (x, y) = (c.x, c.y);
    }
    let fits = x.is_finite() && y.is_finite() && x.abs() <= AIM_X_MM && (AIM_Y_MM.0..=AIM_Y_MM.1).contains(&y);
    fits.then_some(Aim { x, y, ..aim })
}

/// A cup's label from a target: "4", "cup 4", "bardak 4", "#4".
pub fn cup_named(text: &str) -> Option<u8> {
    let digits: String = text.chars().filter(|c| c.is_ascii_digit()).collect();
    let rest: String = text.chars().filter(|c| !c.is_ascii_digit()).collect::<String>().to_lowercase();
    let words_ok = rest
        .split_whitespace()
        .all(|w| matches!(w.trim_matches(|c: char| !c.is_alphanumeric()), "" | "cup" | "bardak" | "no" | "n"));
    let n: u8 = digits.parse().ok()?;
    ((1..=CUPS as u8).contains(&n) && words_ok).then_some(n)
}

fn rotate((x, y): (f64, f64), a: f64) -> (f64, f64) {
    (x * a.cos() - y * a.sin(), x * a.sin() + y * a.cos())
}

/// How a ball came down: where it ended, the cup it went into, the rim it touched and where a hop off that rim came down
/// (millimetres).
pub type CameDown = (Landing, Option<Cup>, Option<Cup>, Option<(f64, f64)>);

/// Where a ball coming down at (x, y) ends: in a cup clean, on a rim (and in, or off it into another cup, or out), on the
/// table, long or wide. `spread` draws the rim's chance and the hop.
pub fn land(x: f64, y: f64, rack: &Rack, spread: &mut dyn Spread) -> CameDown {
    if x.abs() > TABLE_W_M * 500.0 + BALL_MM {
        return (Landing::Wide, None, None, None);
    }
    if y < -BALL_MM {
        return (Landing::Long, None, None, None);
    }
    let nearest = rack.cups.iter().map(|c| (*c, (x - c.x).hypot(y - c.y))).min_by(|a, b| a.1.total_cmp(&b.1));
    let Some((cup, r)) = nearest else {
        return (Landing::Table, None, None, None);
    };
    if r <= CLEAN_MM {
        return (Landing::Cup, Some(cup), None, None);
    }
    let outer = CUP_RIM_MM + BALL_MM;
    if r > outer {
        return (Landing::Table, None, None, None);
    }
    let edge = ((outer - r) / (outer - CLEAN_MM)).clamp(0.0, 1.0);
    if spread.unit() < RIM_IN * edge.powf(RIM_CURVE) {
        return (Landing::Rim, Some(cup), Some(cup), None);
    }
    let out = ((x - cup.x) / r, (y - cup.y) / r);
    let (dx, dy) = rotate(out, (spread.normal() * HOP_TURN * 0.6).clamp(-HOP_TURN, HOP_TURN));
    let far = HOP_MM.0 + spread.unit() * (HOP_MM.1 - HOP_MM.0);
    let hop = (x + dx * far, y + dy * far - HOP_DRIFT_MM);
    let next = rack.cups.iter().filter(|c| c.n != cup.n).find(|c| (hop.0 - c.x).hypot(hop.1 - c.y) <= CLEAN_MM);
    match next {
        Some(into) => (Landing::Next, Some(*into), Some(cup), Some(hop)),
        None => (Landing::Out, None, Some(cup), Some(hop)),
    }
}

/// The spread a drunk level puts on the engram's hand.
pub fn drunk_spread(level: u64) -> f64 {
    1.0 + DRUNK_SPREAD * level.min(crate::rules::DRUNK_TOP) as f64
}

impl Pong {
    pub fn new(first: usize) -> Pong {
        Pong {
            racks: [Rack::full(), Rack::full()],
            turn: first,
            first,
            thrown: 0,
            hits: 0,
            rebuttal: false,
            overtime: 0,
            throws: Vec::new(),
            winner: None,
        }
    }

    /// The rack the side to throw throws at.
    pub fn target(&self) -> &Rack {
        &self.racks[1 - self.turn]
    }

    pub fn last_at(&self) -> Option<i64> {
        self.throws.last().map(|t| t.at)
    }

    pub fn over(&self) -> bool {
        self.winner.is_some()
    }

    /// The cups a seat has hit (its opponent drank), over the whole game.
    pub fn hits_by(&self, seat: usize) -> usize {
        self.throws.iter().filter(|t| t.by == seat && t.landing.hit()).count()
    }

    pub fn throws_by(&self, seat: usize) -> usize {
        self.throws.iter().filter(|t| t.by == seat).count()
    }

    /// A throw by the side to throw: the launch from the aim and the hand (the engram's widened by `drunk`), where it
    /// came down, then the turn moves on.
    pub fn throw(&mut self, aim: Aim, by: Player, drunk: u64, spread: &mut dyn Spread, now: i64) -> Throw {
        let (noise, feel, wide) = if by == Player::Engram {
            (&ENGRAM_NOISE, ENGRAM_FEEL, drunk_spread(drunk))
        } else {
            (&TREMOR, OWNER_FEEL, 1.0)
        };
        let (launch, flight) = physics::release(aim.x, aim.y, aim.power, feel, noise, wide, spread);
        let (landing, cup, rim, hop) = land(flight.x, flight.y, self.target(), spread);
        let throw = Throw {
            by: self.turn,
            aim_x: aim.x,
            aim_y: aim.y,
            power: aim.power,
            pitch: launch.pitch,
            yaw: launch.yaw,
            speed: launch.speed,
            flight: flight.t,
            x: flight.x,
            y: flight.y,
            landing,
            cup,
            rim,
            hop,
            at: now,
            drunk: if by == Player::Engram { drunk } else { 0 },
            rebuttal: false,
            overtime: 0,
            rerack: false,
            then: Then::Again,
            left: Vec::new(),
        };
        self.count(throw)
    }

    /// Takes a thrown ball: the cup it went into comes off, then the turn, the re-rack, the rebuttal and overtime follow.
    pub fn count(&mut self, mut throw: Throw) -> Throw {
        if self.winner.is_some() {
            return throw;
        }
        let me = self.turn;
        let them = 1 - me;
        throw.by = me;
        throw.rebuttal = self.rebuttal;
        throw.overtime = self.overtime;
        let hit = throw.landing.hit() && throw.cup.is_some_and(|c| self.racks[them].cup(c.n).is_some());
        if !hit && throw.landing.hit() {
            throw.landing = Landing::Table;
            throw.cup = None;
        }
        if hit {
            let n = throw.cup.map(|c| c.n).unwrap_or(0);
            self.racks[them].cups.retain(|c| c.n != n);
            self.hits += 1;
        }
        self.thrown += 1;
        throw.then = if hit && self.racks[them].cups.is_empty() {
            if self.rebuttal {
                self.overtime += 1;
                self.racks = [Rack::set(OVERTIME_CUPS, true), Rack::set(OVERTIME_CUPS, true)];
                self.pass(them, false);
                Then::Overtime
            } else {
                self.pass(them, true);
                Then::Rebuttal
            }
        } else {
            if hit && self.racks[them].cups.len() == RERACK_AT && !self.racks[them].reracked {
                self.racks[them].rerack();
                throw.rerack = true;
            }
            if self.rebuttal {
                if hit {
                    Then::Again
                } else {
                    self.winner = Some(them);
                    Then::Over
                }
            } else if self.thrown < THROWS {
                Then::Again
            } else if self.hits >= THROWS {
                self.pass(me, false);
                Then::Back
            } else {
                self.pass(them, false);
                Then::Next
            }
        };
        throw.left = self.racks[them].cups.clone();
        self.throws.push(throw.clone());
        throw
    }

    fn pass(&mut self, to: usize, rebuttal: bool) {
        self.turn = to;
        self.thrown = 0;
        self.hits = 0;
        self.rebuttal = rebuttal;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::minigames::skill::box_muller;
    use crate::rules::pong::{CALIBRATION_FULL, CALIBRATION_GAME, CALIBRATION_LONE, OWNER_SWAY_MM, OWNER_TIMING};

    pub struct Seeded(pub u64);

    impl Spread for Seeded {
        fn normal(&mut self) -> f64 {
            let mut u = || {
                self.0 ^= self.0 << 13;
                self.0 ^= self.0 >> 7;
                self.0 ^= self.0 << 17;
                ((self.0 >> 11) as f64 + 0.5) / (1u64 << 53) as f64
            };
            let (a, b) = (u(), u());
            box_muller(a, b)
        }

        fn land(&mut self, aim: Aim) -> (f64, f64) {
            (aim.x, aim.y)
        }
    }

    /// A thrown ball that lands as asked: into cup `n` of the rack thrown at, or a miss on the table.
    fn ball(p: &Pong, cup: Option<u8>) -> Throw {
        let c = cup.and_then(|n| p.target().cup(n).copied());
        Throw {
            by: p.turn,
            aim_x: 0.0,
            aim_y: 0.0,
            power: 0.5,
            pitch: 1.0,
            yaw: 0.0,
            speed: 4.9,
            flight: 0.9,
            x: c.map(|c| c.x).unwrap_or(0.0),
            y: c.map(|c| c.y).unwrap_or(900.0),
            landing: if c.is_some() { Landing::Cup } else { Landing::Table },
            cup: c,
            rim: None,
            hop: None,
            at: 0,
            drunk: 0,
            rebuttal: false,
            overtime: 0,
            rerack: false,
            then: Then::Again,
            left: Vec::new(),
        }
    }

    fn hit(p: &mut Pong) -> Throw {
        let n = p.target().cups[0].n;
        let b = ball(p, Some(n));
        p.count(b)
    }

    fn miss(p: &mut Pong) -> Throw {
        let b = ball(p, None);
        p.count(b)
    }

    #[test]
    fn a_turn_is_two_throws_a_hit_takes_the_cup_off_and_both_in_is_balls_back() {
        let mut p = Pong::new(0);
        assert_eq!(p.turn, 0);
        let t = hit(&mut p);
        assert_eq!((t.then, t.left.len(), p.turn, p.racks[1].cups.len()), (Then::Again, 9, 0, 9));
        let t = miss(&mut p);
        assert_eq!((t.then, p.turn), (Then::Next, 1), "one in, one out: the turn passes");
        miss(&mut p);
        let t = miss(&mut p);
        assert_eq!((t.then, p.turn), (Then::Next, 0));
        hit(&mut p);
        let t = hit(&mut p);
        assert_eq!(
            (t.then, p.turn, p.thrown),
            (Then::Back, 0, 0),
            "both in: balls back, the same side throws again"
        );
        assert_eq!(p.racks[1].cups.len(), 7);
        let t = miss(&mut p);
        assert_eq!(t.then, Then::Again, "balls back is two more throws");
        assert_eq!(miss(&mut p).then, Then::Next);
        assert_eq!(p.hits_by(0), 3);
        assert_eq!(p.throws_by(0), 6);
    }

    #[test]
    fn three_cups_left_are_reracked_once_into_the_small_triangle() {
        let mut p = Pong::new(0);
        p.racks[1].cups.retain(|c| c.n <= 4);
        let t = hit(&mut p);
        assert!(t.rerack, "4 to 3: the re-rack");
        let want: Vec<(u8, f64, f64)> = triangle(RERACK_AT);
        let got: Vec<(u8, f64, f64)> = p.racks[1].cups.iter().map(|c| (c.n, c.x, c.y)).collect();
        assert_eq!(got, want);
        assert_eq!(t.left.iter().map(|c| c.n).collect::<Vec<_>>(), vec![1, 2, 3]);
        assert!(p.racks[1].reracked);
        let mut q = Pong::new(0);
        q.racks[1] = Rack {
            cups: q.racks[1].cups.iter().copied().filter(|c| c.n <= 4).collect(),
            reracked: true,
        };
        assert!(!hit(&mut q).rerack, "only once a side");
    }

    #[test]
    fn the_last_cup_gives_a_rebuttal_that_throws_until_it_misses_and_a_miss_ends_the_game() {
        let mut p = Pong::new(0);
        p.racks[1].cups.truncate(1);
        let t = hit(&mut p);
        assert_eq!((t.then, p.turn, p.rebuttal, p.winner), (Then::Rebuttal, 1, true, None));
        for _ in 0..3 {
            let t = hit(&mut p);
            assert_eq!((t.then, p.turn), (Then::Again, 1), "a hit in the rebuttal keeps it going, past two throws");
            assert!(t.rebuttal);
        }
        let t = miss(&mut p);
        assert_eq!(
            (t.then, p.winner),
            (Then::Over, Some(0)),
            "the rebuttal misses: the side that hit the last cup wins"
        );
        assert!(p.over());
        let before = p.throws.len();
        miss(&mut p);
        assert_eq!(p.throws.len(), before, "a finished game takes nothing");
    }

    #[test]
    fn a_rebuttal_that_clears_the_cups_sends_the_game_to_overtime_with_three_cups_each() {
        let mut p = Pong::new(0);
        p.racks[1].cups.truncate(1);
        p.racks[0].cups.truncate(2);
        hit(&mut p);
        hit(&mut p);
        let t = hit(&mut p);
        assert_eq!((t.then, p.overtime, p.turn, p.rebuttal), (Then::Overtime, 1, 0, false));
        assert_eq!(t.left.len(), OVERTIME_CUPS, "the defender's fresh three");
        assert!(
            p.racks.iter().all(|r| r.cups.len() == OVERTIME_CUPS && r.reracked),
            "three each, no re-rack in overtime"
        );
        assert_eq!(miss(&mut p).overtime, 1, "overtime: the side that hit the last regulation cup throws first");
        assert_eq!(miss(&mut p).then, Then::Next);
        assert_eq!(p.turn, 1);
        hit(&mut p);
        hit(&mut p);
        let t = hit(&mut p);
        assert_eq!((t.then, p.turn, p.rebuttal), (Then::Rebuttal, 0, true), "a rebuttal again in overtime");
    }

    #[test]
    fn a_ball_is_scored_where_it_comes_down_clean_on_the_rim_on_the_table_long_or_wide() {
        let rack = Rack::full();
        let c5 = *rack.cup(5).unwrap();
        let mut rng = Seeded(3);
        assert_eq!(land(c5.x + 10.0, c5.y - 20.0, &rack, &mut rng).0, Landing::Cup);
        assert_eq!(land(0.0, -60.0, &rack, &mut rng).0, Landing::Long);
        assert_eq!(land(400.0, 200.0, &rack, &mut rng).0, Landing::Wide);
        assert_eq!(land(0.0, 700.0, &rack, &mut rng).0, Landing::Table, "short of the rack");
        let lone = Rack {
            cups: vec![c5],
            reracked: true,
        };
        let mut ins = 0;
        let mut outs = 0;
        for _ in 0..4000 {
            let (l, cup, rim, hop) = land(c5.x + 50.0, c5.y, &lone, &mut rng);
            match l {
                Landing::Rim => {
                    ins += 1;
                    assert_eq!((cup, rim), (Some(c5), Some(c5)));
                }
                Landing::Out => {
                    outs += 1;
                    let (hx, _) = hop.unwrap();
                    assert!(hx > c5.x + 50.0, "a rim sends the ball outward: {hop:?}");
                }
                other => panic!("{other:?}"),
            }
        }
        let rate = ins as f64 / (ins + outs) as f64;
        assert!((0.08..0.3).contains(&rate), "a ball two-thirds out on the rim goes in now and then: {rate}");
        assert_eq!(land(c5.x + CUP_RIM_MM + BALL_MM + 2.0, c5.y, &lone, &mut rng).0, Landing::Table);
        let mut next = 0;
        for _ in 0..4000 {
            if land(c5.x, c5.y + 60.0, &rack, &mut rng).0 == Landing::Next {
                next += 1;
            }
        }
        assert!(next > 0, "in a full rack a ball off one rim sometimes drops into a neighbour");
        assert_eq!(cup_named("cup 4"), Some(4));
        assert_eq!(cup_named("Bardak 10"), Some(10));
        assert_eq!(cup_named("11"), None);
        assert_eq!(cup_named("T20"), None);
        let gone = Rack {
            cups: vec![c5],
            reracked: false,
        };
        assert!(
            clean(
                Aim {
                    x: 0.0,
                    y: 0.0,
                    power: 0.5,
                    spin: 0.0
                },
                Some("4"),
                &gone
            )
            .is_none(),
            "a cup no longer on the table"
        );
        assert_eq!(
            clean(
                Aim {
                    x: 0.0,
                    y: 0.0,
                    power: 0.5,
                    spin: 0.0
                },
                Some("5"),
                &gone
            )
            .map(|a| (a.x, a.y)),
            Some((c5.x, c5.y))
        );
        assert!(clean(
            Aim {
                x: 900.0,
                y: 0.0,
                power: 0.5,
                spin: 0.0
            },
            None,
            &gone
        )
        .is_none());
    }

    fn rate_at(rack: &Rack, n: u8, by: Player, drunk: u64, rng: &mut Seeded, runs: usize) -> f64 {
        let c = *rack.cup(n).unwrap();
        let mut hits = 0;
        for _ in 0..runs {
            let mut p = Pong::new(0);
            p.racks[1] = rack.clone();
            let a = Aim {
                x: c.x,
                y: c.y,
                power: 0.5,
                spin: 0.0,
            };
            if p.throw(a, by, drunk, rng, 0).landing.hit() {
                hits += 1;
            }
        }
        hits as f64 / runs as f64
    }

    #[test]
    fn the_engram_plays_like_an_amateur_at_a_full_rack_and_a_lone_cup_and_drinking_costs_it_a_little() {
        let mut rng = Seeded(0x9e37_79b9_7f4a_7c15);
        let full = rate_at(&Rack::full(), 5, Player::Engram, 0, &mut rng, 20_000);
        assert!(
            (CALIBRATION_FULL.0..=CALIBRATION_FULL.1).contains(&full),
            "full rack, aimed at its middle: {full}"
        );
        let c1 = *Rack::full().cup(1).unwrap();
        let lone = Rack {
            cups: vec![c1],
            reracked: true,
        };
        let one = rate_at(&lone, 1, Player::Engram, 0, &mut rng, 20_000);
        assert!((CALIBRATION_LONE.0..=CALIBRATION_LONE.1).contains(&one), "a lone cup: {one}");
        let drunk = rate_at(&lone, 1, Player::Engram, 3, &mut rng, 20_000);
        assert!(
            drunk < one * 0.9 && drunk > one * 0.6,
            "three drinks down, a little worse, still in the game: {drunk} vs {one}"
        );
    }

    fn owner_aim(rng: &mut Seeded, c: &Cup) -> Aim {
        Aim {
            x: c.x + rng.normal() * OWNER_SWAY_MM.0,
            y: c.y + rng.normal() * OWNER_SWAY_MM.1,
            power: (0.5 + rng.normal() * OWNER_TIMING).clamp(0.0, 1.0),
            spin: 0.0,
        }
    }

    #[test]
    fn the_owner_at_natural_inputs_plays_like_the_engram_and_a_late_release_costs_cups() {
        let mut rng = Seeded(0x51ed_270b_1d3a_9f47);
        let c1 = *Rack::full().cup(1).unwrap();
        let lone = Rack {
            cups: vec![c1],
            reracked: true,
        };
        let shoot = |rng: &mut Seeded, power: Option<f64>| {
            let mut hits = 0;
            let n = 20_000;
            for _ in 0..n {
                let mut p = Pong::new(0);
                p.racks[1] = lone.clone();
                let mut a = owner_aim(rng, &c1);
                if let Some(pw) = power {
                    a.power = pw;
                }
                if p.throw(a, Player::Owner, 0, rng, 0).landing.hit() {
                    hits += 1;
                }
            }
            hits as f64 / n as f64
        };
        let natural = shoot(&mut rng, None);
        assert!(
            (CALIBRATION_LONE.0..=CALIBRATION_LONE.1 + 0.04).contains(&natural),
            "the owner at a lone cup: {natural}"
        );
        let late = shoot(&mut rng, Some(0.6));
        assert!(late < natural * 0.6, "a release well past the sweet band sails long: {late} vs {natural}");
    }

    /// One whole game, both sides aiming at a cup left on the other side (the middle of what is left), from `seed`.
    fn game(seed: u64, first: usize) -> Pong {
        let mut rng = Seeded(seed);
        let mut p = Pong::new(first);
        let mut n = 0;
        while !p.over() {
            let rack = p.target();
            let cx = rack.cups.iter().map(|c| c.x).sum::<f64>() / rack.cups.len() as f64;
            let cy = rack.cups.iter().map(|c| c.y).sum::<f64>() / rack.cups.len() as f64;
            let c = *rack
                .cups
                .iter()
                .min_by(|a, b| (a.x - cx).hypot(a.y - cy).total_cmp(&(b.x - cx).hypot(b.y - cy)))
                .unwrap();
            let by = if p.turn == 0 { Player::Owner } else { Player::Engram };
            let a = if by == Player::Owner {
                owner_aim(&mut rng, &c)
            } else {
                Aim {
                    x: c.x,
                    y: c.y,
                    power: 0.5,
                    spin: 0.0,
                }
            };
            p.throw(a, by, (p.hits_by(0) as u64).min(3), &mut rng, n);
            n += 1;
            assert!(n < 2000, "a game always ends");
        }
        p
    }

    #[test]
    fn many_whole_games_end_by_every_rule_path_with_the_cups_and_turns_consistent() {
        let (mut backs, mut reracks, mut rebuttals, mut overtimes, mut wins) = (0, 0, 0, 0, [0, 0]);
        let mut throws = 0;
        let mut hits = 0;
        for k in 0..3000u64 {
            let p = game(0x2545_f491_4f6c_dd1d ^ k.wrapping_mul(0x9e37_79b9), (k % 2) as usize);
            let w = p.winner.unwrap();
            wins[w] += 1;
            throws += p.throws.len();
            hits += p.throws.iter().filter(|t| t.landing.hit()).count();
            let last = p.throws.last().unwrap();
            assert_eq!(last.then, Then::Over);
            assert!(last.rebuttal && last.by != w && !last.landing.hit(), "every game ends on a missed rebuttal");
            assert!(p.racks[1 - w].cups.is_empty(), "the loser has no cups left");
            let mut racks = [Rack::full(), Rack::full()];
            let mut turn = p.first;
            let mut in_turn = 0;
            for t in &p.throws {
                assert_eq!(t.by, turn, "the thrower is the side whose turn it is");
                let them = 1 - t.by;
                if let Some(c) = t.cup.filter(|_| t.landing.hit()) {
                    assert!(racks[them].cups.iter().any(|x| x.n == c.n), "a hit cup was on the table");
                }
                in_turn += 1;
                match t.then {
                    Then::Again => assert!(t.rebuttal || in_turn < 2),
                    Then::Next => {
                        assert!(!t.rebuttal && in_turn == 2);
                        turn = them;
                        in_turn = 0;
                    }
                    Then::Back => {
                        backs += 1;
                        in_turn = 0;
                    }
                    Then::Rebuttal => {
                        rebuttals += 1;
                        turn = them;
                        in_turn = 0;
                    }
                    Then::Overtime => {
                        overtimes += 1;
                        turn = them;
                        in_turn = 0;
                        racks = [Rack::set(OVERTIME_CUPS, true), Rack::set(OVERTIME_CUPS, true)];
                    }
                    Then::Over => {}
                }
                if t.then != Then::Overtime {
                    racks[them].cups = t.left.clone();
                }
                reracks += usize::from(t.rerack);
                assert!(t.left.len() <= CUPS);
            }
        }
        assert!(
            backs > 100 && reracks >= 3000 && rebuttals >= 3000 && overtimes > 30,
            "{backs} {reracks} {rebuttals} {overtimes}"
        );
        // The engram drinks each cup it loses and its hand widens (level 3 at most), so the owner, who has no body, wins a
        // little more often at equal hands.
        assert!(
            wins[0] > 1500 && wins[1] > 900,
            "both sides win their share, the sober owner somewhat more: {wins:?}"
        );
        let rate = hits as f64 / throws as f64;
        assert!(
            (CALIBRATION_GAME.0..=CALIBRATION_GAME.1).contains(&rate),
            "the share of throws that hit over whole games: {rate}"
        );
        let per = throws as f64 / 3000.0;
        assert!((45.0..110.0).contains(&per), "a game is some forty to a hundred throws: {per}");
    }
}
