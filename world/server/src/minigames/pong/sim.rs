//! Beer pong's difficulty, measured: a Monte Carlo of the owner's throws through the pane's controls (the pointer on a
//! cup, the power meter's timing, the hand's sway; panel/games/aim/pong-pane.tsx and sway.ts, mirrored here) and of the
//! engram's at each level, then whole games of one against the other. The tables print with
//! `cargo test --release --lib pong::sim::print_report -- --ignored --nocapture`; the calibration tests below hold the
//! design's targets.

use super::tests::Seeded;
use super::*;
use crate::minigames::skill::Spread;
use crate::rules::pong::{METER, OWNER_SWAY_MM};

/// How a person plays the pane: the pointer's spread on the cup they pick (millimetres at the rack, each axis) and the
/// spread of their release's timing against the moment they mean (seconds).
#[derive(Clone, Copy, Debug)]
pub struct Person {
    pub name: &'static str,
    pub point_mm: f64,
    pub timing_s: f64,
}

/// A careful player: the pointer held on the cup's centre, the release timed to some 25 ms (a practised
/// coincidence-timing spread on a regular meter).
pub const CAREFUL: Person = Person {
    name: "careful",
    point_mm: 5.0,
    timing_s: 0.025,
};
pub const AVERAGE: Person = Person {
    name: "average",
    point_mm: 10.0,
    timing_s: 0.045,
};
/// A sloppy one: the pointer roughly on the cup, the release some 80 ms either way.
pub const SLOPPY: Person = Person {
    name: "sloppy",
    point_mm: 22.0,
    timing_s: 0.08,
};

fn unit(rng: &mut Seeded) -> f64 {
    crate::minigames::skill::phi(rng.normal())
}

// ---- the pane, mirrored ------------------------------------------------------------------------------------------

// aim/rules.ts SWAY and PONG_SWAY.
const SWAY_FREQ: [f64; 4] = [0.23, 0.41, 0.67, 1.1];
const SWAY_WEIGHT: [f64; 4] = [0.55, 0.28, 0.12, 0.05];
const SWAY_BREATH_HZ: f64 = 0.25;
const SWAY_TREMOR_HZ: f64 = 9.0;
const SWAY_TREMOR: f64 = 0.04;
const PONG_SWAY_SETTLE: (f64, f64) = (0.3, 0.8);
const PONG_SWAY_STEADY: f64 = 0.9;
const PONG_SWAY_GROW: f64 = 0.8;
const PONG_SWAY_BREATH: f64 = 0.15;
const PONG_SWAY_SHAKE: f64 = 0.35;
const PONG_SWAY_CAP: f64 = 100.0;

/// aim/sway.ts `amplitude`.
fn amplitude(hold: f64) -> f64 {
    let (peak, low) = PONG_SWAY_SETTLE;
    if hold < low {
        return 1.0 + (1.0 - (hold / low).min(1.0)) * (peak / low) * 1.6;
    }
    if hold < PONG_SWAY_STEADY {
        return 1.0;
    }
    let over = (hold - PONG_SWAY_STEADY) / PONG_SWAY_GROW;
    1.0 + over * over
}

/// aim/sway.ts `makeSway` at a moment of its own (fresh phases each throw) and `hold` seconds into the charge.
fn sway(rng: &mut Seeded, base_mm: f64, hold: f64) -> (f64, f64) {
    let t = unit(rng) * 600.0;
    let tau = std::f64::consts::TAU;
    let (mut x, mut y) = (0.0, 0.0);
    for (f, w) in SWAY_FREQ.iter().zip(SWAY_WEIGHT) {
        x += w * (tau * f * t + unit(rng) * tau).sin();
        y += w * (tau * f * 1.07 * t + unit(rng) * tau).sin();
    }
    y += PONG_SWAY_BREATH * (tau * SWAY_BREATH_HZ * t + unit(rng) * tau).sin();
    let shake = SWAY_TREMOR + PONG_SWAY_SHAKE * (hold - PONG_SWAY_STEADY).max(0.0);
    x += shake * (tau * SWAY_TREMOR_HZ * t).sin();
    y += shake * (tau * SWAY_TREMOR_HZ * 1.13 * t + 1.0).sin();
    let a = PONG_SWAY_CAP.min(base_mm * amplitude(hold));
    (x * a, y * a)
}

/// The pane's power meter (aim/pong-pane.tsx `meterAt`, rules/pong.rs METER): eased from 0 up to 1 over the cycle and
/// back, and when it first reaches `power` (the moment a player means to let go at).
pub struct Pane;

impl Pane {
    pub fn at(&self, held: f64) -> f64 {
        (1.0 - (std::f64::consts::PI * held / METER.cycle).cos()) / 2.0
    }
    pub fn first(&self, power: f64) -> f64 {
        METER.cycle * (1.0 - 2.0 * power.clamp(0.0, 1.0)).acos() / std::f64::consts::PI
    }
}

/// The owner's throw at `cup` as a person plays the pane with `meter`.
pub fn owner_aim(rng: &mut Seeded, who: Person, meter: &Pane, cup: &Cup) -> Aim {
    let px = cup.x + rng.normal() * who.point_mm;
    let py = cup.y + rng.normal() * who.point_mm;
    let meant = meter.first(physics::sweet(px, py).1);
    let held = (meant + rng.normal() * who.timing_s).max(0.05);
    let power = meter.at(held);
    let (sx, sy) = sway(rng, OWNER_SWAY_MM, held);
    Aim {
        x: (px + sx).round(),
        y: (py + sy).round(),
        power: (power * 1000.0).round() / 1000.0,
        spin: 0.0,
    }
}

/// The cup both sides aim at: the one nearest the middle of what is left (the most neighbours to catch a miss).
pub fn pick(rack: &Rack) -> Cup {
    let n = rack.cups.len() as f64;
    let cx = rack.cups.iter().map(|c| c.x).sum::<f64>() / n;
    let cy = rack.cups.iter().map(|c| c.y).sum::<f64>() / n;
    *rack
        .cups
        .iter()
        .min_by(|a, b| (a.x - cx).hypot(a.y - cy).total_cmp(&(b.x - cx).hypot(b.y - cy)))
        .unwrap()
}

/// Who throws for a seat in a simulated game.
#[derive(Clone, Copy)]
pub enum Side<'a> {
    Owner(Person, &'a Pane),
    Engram(Hand),
}

/// The engram's hand for the simulation: its practice (earlier games) and whether what it drinks counts.
#[derive(Clone, Copy)]
pub struct Hand {
    pub practice: u32,
    pub drinks: bool,
}

fn engram_aim(cup: &Cup) -> Aim {
    Aim {
        x: cup.x,
        y: cup.y,
        power: 0.5,
        spin: 0.0,
    }
}

/// One throw by `side` at the rack left, the engram `drunk` levels down.
fn throw_one(p: &mut Pong, side: Side, drunk: u64, rng: &mut Seeded, at: i64) -> Throw {
    let c = pick(p.target());
    match side {
        Side::Owner(who, meter) => {
            let a = owner_aim(rng, who, meter, &c);
            p.throw(a, Player::Owner, 0, 0, rng, at)
        }
        Side::Engram(h) => p.throw(engram_aim(&c), Player::Engram, drunk, h.practice, rng, at),
    }
}

/// The share of throws that find a cup from a side at a rack, aimed as the side aims.
pub fn rate(rack: &Rack, side: Side, drunk: u64, rng: &mut Seeded, runs: usize) -> (f64, f64) {
    let (mut hits, mut rims) = (0, 0);
    for k in 0..runs {
        let mut p = Pong::new(0);
        p.racks[1] = rack.clone();
        let t = throw_one(&mut p, side, drunk, rng, k as i64);
        hits += usize::from(t.landing.hit());
        rims += usize::from(t.rim.is_some());
    }
    (hits as f64 / runs as f64, rims as f64 / runs as f64)
}

#[derive(Default, Debug)]
pub struct Games {
    pub n: usize,
    pub wins: [usize; 2],
    pub throws: [usize; 2],
    pub hits: [usize; 2],
    pub turns: [usize; 2],
    pub rims: [usize; 2],
    pub rim_outs: [usize; 2],
    pub rebuttals: usize,
    pub rebuttal_saves: usize,
    pub overtimes: usize,
    pub backs: usize,
}

impl Games {
    pub fn rate(&self, s: usize) -> f64 {
        self.hits[s] as f64 / self.throws[s].max(1) as f64
    }
    pub fn turns_per(&self, s: usize) -> f64 {
        self.turns[s] as f64 / self.n as f64
    }
    pub fn win(&self, s: usize) -> f64 {
        self.wins[s] as f64 / self.n as f64
    }
}

/// `n` whole games, seat 0 against seat 1, each side starting every other game.
pub fn games(a: Side, b: Side, n: usize, seed: u64) -> Games {
    let mut out = Games { n, ..Games::default() };
    for k in 0..n {
        let mut rng = Seeded(seed ^ (k as u64 + 1).wrapping_mul(0x9e37_79b9_7f4a_7c15));
        let mut p = Pong::new(k % 2);
        let mut at = 0;
        while !p.over() {
            let seat = p.turn;
            let side = if seat == 0 { a } else { b };
            // The engram drinks each cup the other side sinks (up to the top level); the owner has no body.
            let drunk = match side {
                Side::Engram(h) if h.drinks => (p.hits_by(1 - seat) as u64).min(crate::rules::DRUNK_TOP),
                _ => 0,
            };
            // A turn starts when the throw passes (a rebuttal is one turn; balls back goes on with the same one).
            if p.throws.last().is_none_or(|t| matches!(t.then, Then::Next | Then::Rebuttal | Then::Overtime)) {
                out.turns[seat] += 1;
            }
            let t = throw_one(&mut p, side, drunk, &mut rng, at);
            at += 1;
            out.throws[seat] += 1;
            out.hits[seat] += usize::from(t.landing.hit());
            out.rims[seat] += usize::from(t.rim.is_some());
            out.rim_outs[seat] += usize::from(t.landing == Landing::Out);
            match t.then {
                Then::Rebuttal => out.rebuttals += 1,
                Then::Overtime => {
                    out.overtimes += 1;
                    out.rebuttal_saves += 1;
                }
                Then::Back => out.backs += 1,
                _ => {}
            }
            assert!(at < 5000, "a game always ends");
        }
        out.wins[p.winner.unwrap()] += 1;
    }
    out
}

fn line(label: &str, g: &Games) -> String {
    format!(
        "{label:<34} owner {:>5.1}% engram {:>5.1}% | turns/side {:>5.1} {:>5.1} | wins {:>4.1}% {:>4.1}% | rim-outs/throw {:>4.1}% | overtime {:>4.1}% of games",
        g.rate(0) * 100.0,
        g.rate(1) * 100.0,
        g.turns_per(0),
        g.turns_per(1),
        g.win(0) * 100.0,
        g.win(1) * 100.0,
        (g.rim_outs[0] + g.rim_outs[1]) as f64 / (g.throws[0] + g.throws[1]) as f64 * 100.0,
        g.overtimes as f64 / g.n as f64 * 100.0,
    )
}

pub fn report(meter: &Pane) -> String {
    let mut out = Vec::new();
    let mut rng = Seeded(0x5eed_0f9a);
    let full = Rack::full();
    let lone = Rack {
        cups: vec![*full.cup(1).unwrap()],
        reracked: true,
    };
    let small = Rack::set(RERACK_AT, true);
    out.push("per throw (hit%, rim-touch%): full rack | small triangle | lone cup".to_string());
    for who in [CAREFUL, AVERAGE, SLOPPY] {
        let s = Side::Owner(who, meter);
        let (a, ar) = rate(&full, s, 0, &mut rng, 40_000);
        let (b, br) = rate(&small, s, 0, &mut rng, 40_000);
        let (c, cr) = rate(&lone, s, 0, &mut rng, 40_000);
        out.push(format!(
            "  owner {:<8} {:>5.1}% ({:>4.1}%) | {:>5.1}% ({:>4.1}%) | {:>5.1}% ({:>4.1}%)",
            who.name,
            a * 100.0,
            ar * 100.0,
            b * 100.0,
            br * 100.0,
            c * 100.0,
            cr * 100.0
        ));
    }
    for practice in practice_steps() {
        for drunk in [0, 3] {
            let s = Side::Engram(Hand { practice, drinks: true });
            let (a, ar) = rate(&full, s, drunk, &mut rng, 40_000);
            let (b, br) = rate(&small, s, drunk, &mut rng, 40_000);
            let (c, cr) = rate(&lone, s, drunk, &mut rng, 40_000);
            out.push(format!(
                "  engram {:<22} {:>5.1}% ({:>4.1}%) | {:>5.1}% ({:>4.1}%) | {:>5.1}% ({:>4.1}%)",
                format!("{} drunk {drunk}", hand_name(practice)),
                a * 100.0,
                ar * 100.0,
                b * 100.0,
                br * 100.0,
                c * 100.0,
                cr * 100.0
            ));
        }
    }
    out.push("whole games, the owner (seat 0) against the engram (seat 1), 4000 each:".to_string());
    for who in [CAREFUL, AVERAGE, SLOPPY] {
        for practice in practice_steps() {
            let g = games(Side::Owner(who, meter), Side::Engram(Hand { practice, drinks: true }), 4000, 0xa11ce);
            out.push(line(&format!("{} vs {}", who.name, hand_name(practice)), &g));
        }
    }
    out.push("the engram sober (drinks not counted), against a careful owner:".to_string());
    for practice in practice_steps() {
        let g = games(Side::Owner(CAREFUL, meter), Side::Engram(Hand { practice, drinks: false }), 4000, 0xa11ce);
        out.push(line(&format!("careful vs {} sober", hand_name(practice)), &g));
    }
    out.join("\n")
}

fn practice_steps() -> Vec<u32> {
    PRACTICE.to_vec()
}

fn hand_name(practice: u32) -> String {
    format!("{} ({practice} games)", hand_of(practice).as_str())
}

#[test]
#[ignore]
fn print_report() {
    println!("{}", report(&Pane));
}

const BEGINNER: Hand = Hand { practice: 0, drinks: true };
const MASTER: Hand = Hand {
    practice: PRACTICE[4],
    drinks: true,
};

#[test]
fn a_careful_owner_sinks_about_three_throws_in_ten_a_sloppy_one_about_one_in_eight() {
    let careful = games(Side::Owner(CAREFUL, &Pane), Side::Engram(BEGINNER), 1200, 11);
    let average = games(Side::Owner(AVERAGE, &Pane), Side::Engram(BEGINNER), 1200, 12);
    let sloppy = games(Side::Owner(SLOPPY, &Pane), Side::Engram(BEGINNER), 1200, 13);
    let (c, a, s) = (careful.rate(0), average.rate(0), sloppy.rate(0));
    assert!((0.25..=0.35).contains(&c), "careful {c}");
    assert!((0.10..=0.16).contains(&s), "sloppy {s}");
    assert!(s < a && a < c, "skill shows: {s} < {a} < {c}");
    // Timing matters on its own: the careful pointer with a sloppy release loses a good part of the cups.
    let late_hand = Person {
        name: "late",
        point_mm: CAREFUL.point_mm,
        timing_s: SLOPPY.timing_s,
    };
    let late = games(Side::Owner(late_hand, &Pane), Side::Engram(BEGINNER), 1200, 14).rate(0);
    assert!(late < c * 0.8, "a careless release costs cups: {late} vs {c}");
}

#[test]
fn the_engram_starts_at_about_a_quarter_steadies_to_about_four_in_ten_and_drinking_costs_it() {
    let mut rates = Vec::new();
    for practice in PRACTICE {
        let g = games(Side::Owner(AVERAGE, &Pane), Side::Engram(Hand { practice, drinks: false }), 1200, 21);
        rates.push(g.rate(1));
    }
    assert!((0.20..=0.30).contains(&rates[0]), "a beginner, sober: {rates:?}");
    assert!((0.36..=0.44).contains(&rates[4]), "a master, sober: {rates:?}");
    assert!(rates.windows(2).all(|w| w[0] < w[1]), "each level a little steadier: {rates:?}");
    let mut rng = Seeded(22);
    let small = Rack::set(RERACK_AT, true);
    for practice in [0, PRACTICE[4]] {
        let hand = Side::Engram(Hand { practice, drinks: true });
        let (sober, _) = rate(&small, hand, 0, &mut rng, 20_000);
        let (drunk, _) = rate(&small, hand, crate::rules::DRUNK_TOP, &mut rng, 20_000);
        assert!(
            drunk < sober * 0.85 && drunk > sober * 0.6,
            "three drinks down, noticeably worse, still in the game: {drunk} vs {sober}"
        );
        let sober_games = games(Side::Owner(AVERAGE, &Pane), Side::Engram(Hand { practice, drinks: false }), 1200, 23).rate(1);
        let drinking = games(Side::Owner(AVERAGE, &Pane), hand, 1200, 23).rate(1);
        assert!(drinking < sober_games * 0.92, "over a game its drinks cost it: {drinking} vs {sober_games}");
    }
    assert_eq!(hand_of(0), Level::Beginner);
    assert_eq!(hand_of(PRACTICE[1] - 1), Level::Beginner);
    assert_eq!(hand_of(PRACTICE[1]), Level::Casual);
    assert_eq!(hand_of(1000), Level::Master);
}

#[test]
fn whole_games_last_a_sensible_while_both_sides_win_and_rims_and_overtime_happen() {
    for (owner, hand, lo) in [
        (CAREFUL, BEGINNER, 0.08),
        (AVERAGE, BEGINNER, 0.25),
        (AVERAGE, MASTER, 0.08),
        (CAREFUL, MASTER, 0.25),
    ] {
        let g = games(Side::Owner(owner, &Pane), Side::Engram(hand), 1200, 31);
        for s in 0..2 {
            assert!((12.0..=25.0).contains(&g.turns_per(s)), "{}: {} turns a side", owner.name, g.turns_per(s));
            assert!(g.win(s) >= lo, "{} against practice {}: {:?}", owner.name, hand.practice, g.wins);
        }
        let rim_outs = (g.rim_outs[0] + g.rim_outs[1]) as f64 / (g.throws[0] + g.throws[1]) as f64;
        assert!((0.15..=0.4).contains(&rim_outs), "rim-outs are common: {rim_outs}");
        assert!(
            g.overtimes > 0 && (g.overtimes as f64) < 0.15 * g.n as f64,
            "overtime now and then: {}",
            g.overtimes
        );
        assert!(g.backs > 0, "balls back happens");
    }
}
