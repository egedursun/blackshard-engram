pub mod physics;
pub mod view;

use serde::{Deserialize, Serialize};

use super::skill::{Aim, Spread};
use super::Player;
use crate::rules::darts::{AIM_MM, BOARD_MM, BULL_MM, DARTS, DOUBLE_MM, ENGRAM_FEEL, ENGRAM_NOISE, OUTER_BULL_MM, OWNER_FEEL, TREMOR, TRIPLE_MM};
use crate::rules::minigames::{DART_START as START, DART_STARTS as STARTS};

pub const ORDER: [u32; 20] = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Ring {
    Bull,
    OuterBull,
    Single,
    Triple,
    Double,
    Miss,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Thrown {
    pub aim_x: f64,
    pub aim_y: f64,
    pub pitch: f64,
    pub yaw: f64,
    pub speed: f64,
    pub flight: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Hit {
    pub x: f64,
    pub y: f64,
    pub ring: Ring,
    pub number: u32,
    pub points: u32,
    #[serde(default)]
    pub at: i64,
    #[serde(default)]
    pub thrown: Thrown,
}

pub fn segment_at(x: f64, y: f64) -> u32 {
    let angle = x.atan2(y).to_degrees();
    let turned = (angle + 9.0).rem_euclid(360.0);
    ORDER[(turned / 18.0) as usize % 20]
}

pub fn score_at(x: f64, y: f64) -> Hit {
    let r = x.hypot(y);
    let number = segment_at(x, y);
    let (ring, points) = if r <= BULL_MM {
        (Ring::Bull, 50)
    } else if r <= OUTER_BULL_MM {
        (Ring::OuterBull, 25)
    } else if r > BOARD_MM {
        (Ring::Miss, 0)
    } else if (TRIPLE_MM.0..=TRIPLE_MM.1).contains(&r) {
        (Ring::Triple, number * 3)
    } else if (DOUBLE_MM.0..=DOUBLE_MM.1).contains(&r) {
        (Ring::Double, number * 2)
    } else {
        (Ring::Single, number)
    };
    Hit {
        x,
        y,
        ring,
        number: if matches!(ring, Ring::Bull | Ring::OuterBull | Ring::Miss) {
            0
        } else {
            number
        },
        points,
        at: 0,
        thrown: Thrown::default(),
    }
}

pub fn named(text: &str) -> Option<(f64, f64)> {
    let t = text.trim().to_ascii_uppercase();
    if t == "BULL" || t == "DB" || t == "50" || t == "D25" {
        return Some((0.0, 0.0));
    }
    if t == "25" || t == "SB" || t == "OUTER" {
        return Some((0.0, (BULL_MM + OUTER_BULL_MM) / 2.0));
    }
    let (ring, rest) = match t.chars().next()? {
        'T' => ((TRIPLE_MM.0 + TRIPLE_MM.1) / 2.0, &t[1..]),
        'D' => ((DOUBLE_MM.0 + DOUBLE_MM.1) / 2.0, &t[1..]),
        'S' => ((OUTER_BULL_MM + TRIPLE_MM.0) / 2.0, &t[1..]),
        _ => ((OUTER_BULL_MM + TRIPLE_MM.0) / 2.0, t.as_str()),
    };
    let n: u32 = rest.parse().ok()?;
    let i = ORDER.iter().position(|v| *v == n)?;
    let a = (i as f64 * 18.0).to_radians();
    Some((ring * a.sin(), ring * a.cos()))
}

pub fn clean(aim: Aim, target: Option<&str>) -> Option<Aim> {
    let (mut x, mut y) = (aim.x, aim.y);
    if let Some(t) = target.filter(|t| !t.trim().is_empty()) {
        (x, y) = named(t)?;
    }
    (x.is_finite() && y.is_finite() && x.abs() <= AIM_MM && y.abs() <= AIM_MM).then_some(Aim { x, y, ..aim })
}

pub fn finishes(hit: &Hit) -> bool {
    matches!(hit.ring, Ring::Double | Ring::Bull)
}

fn default_start() -> u32 {
    START
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Visit {
    pub by: usize,
    pub hits: Vec<Hit>,
    pub bust: bool,
}

impl Visit {
    pub fn scored(&self) -> u32 {
        if self.bust {
            0
        } else {
            self.hits.iter().map(|h| h.points).sum()
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Darts {
    #[serde(default = "default_start")]
    pub start: u32,
    pub left: [u32; 2],
    pub turn: usize,
    pub visit: Vec<Hit>,
    pub visits: Vec<Visit>,
    pub winner: Option<usize>,
}

impl Darts {
    pub fn new(first: usize) -> Darts {
        Darts::starting(first, START)
    }

    pub fn starting(first: usize, start: u32) -> Darts {
        let start = if STARTS.contains(&start) { start } else { START };
        Darts {
            start,
            left: [start, start],
            turn: first,
            visit: Vec::new(),
            visits: Vec::new(),
            winner: None,
        }
    }

    pub fn throw(&mut self, aim: Aim, by: Player, spread: &mut dyn Spread) -> Hit {
        let (noise, feel) = if by == Player::Engram {
            (&ENGRAM_NOISE, ENGRAM_FEEL)
        } else {
            (&TREMOR, OWNER_FEEL)
        };
        let (launch, flight) = physics::release(aim.x, aim.y, aim.power, feel, noise, spread);
        let mut hit = score_at(flight.x, flight.y);
        hit.thrown = Thrown {
            aim_x: aim.x,
            aim_y: aim.y,
            pitch: launch.pitch,
            yaw: launch.yaw,
            speed: launch.speed,
            flight: flight.t,
        };
        self.count(hit);
        hit
    }

    pub fn count(&mut self, hit: Hit) {
        let me = self.turn;
        let before: u32 = self.visit.iter().map(|h| h.points).sum();
        let total = before + hit.points;
        self.visit.push(hit);
        let left = self.left[me];
        if total > left || left - total == 1 || (total == left && !finishes(&hit)) {
            self.close(true);
        } else if total == left {
            self.left[me] = 0;
            self.winner = Some(me);
            self.close(false);
        } else if self.visit.len() >= DARTS {
            self.left[me] -= total;
            self.close(false);
        }
    }

    fn close(&mut self, bust: bool) {
        let hits = std::mem::take(&mut self.visit);
        self.visits.push(Visit { by: self.turn, hits, bust });
        if self.winner.is_none() {
            self.turn = 1 - self.turn;
        }
    }

    pub fn thrown(&self) -> usize {
        self.visit.len()
    }

    pub fn darts_of(&self, seat: usize) -> usize {
        self.visits.iter().filter(|v| v.by == seat).map(|v| v.hits.len()).sum::<usize>() + if self.turn == seat { self.visit.len() } else { 0 }
    }

    pub fn average(&self, seat: usize) -> f64 {
        let darts = self.darts_of(seat);
        if darts == 0 {
            return 0.0;
        }
        let pending: u32 = if self.turn == seat { self.visit.iter().map(|h| h.points).sum() } else { 0 };
        let scored = self.start - self.left[seat] + pending.min(self.left[seat]);
        3.0 * scored as f64 / darts as f64
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::minigames::skill::Spread;
    use crate::rules::darts::{CALIBRATION_AVERAGE, CALIBRATION_DOUBLE, CALIBRATION_NEIGHBOUR, CALIBRATION_S20, CALIBRATION_T20, OWNER_SWAY_MM, OWNER_TIMING};

    pub struct Seeded(u64);

    impl Spread for Seeded {
        fn normal(&mut self) -> f64 {
            let mut u = || {
                self.0 ^= self.0 << 13;
                self.0 ^= self.0 >> 7;
                self.0 ^= self.0 << 17;
                ((self.0 >> 11) as f64 + 0.5) / (1u64 << 53) as f64
            };
            let (a, b) = (u(), u());
            crate::minigames::skill::box_muller(a, b)
        }

        fn land(&mut self, aim: Aim) -> (f64, f64) {
            (aim.x, aim.y)
        }
    }

    fn hit(ring: Ring, number: u32) -> Hit {
        let points = match ring {
            Ring::Bull => 50,
            Ring::OuterBull => 25,
            Ring::Triple => number * 3,
            Ring::Double => number * 2,
            Ring::Single => number,
            Ring::Miss => 0,
        };
        Hit {
            x: 0.0,
            y: 0.0,
            ring,
            number,
            points,
            at: 0,
            thrown: Thrown::default(),
        }
    }

    #[test]
    fn the_board_scores_its_rings_and_segments() {
        assert_eq!(score_at(0.0, 0.0).points, 50);
        assert_eq!(score_at(0.0, 10.0).points, 25);
        assert_eq!(score_at(0.0, 103.0).points, 60);
        assert_eq!(score_at(0.0, 166.0).points, 40);
        assert_eq!(score_at(0.0, 180.0).ring, Ring::Miss);
        assert_eq!(segment_at(100.0, 0.0), 6);
        assert_eq!(segment_at(0.0, -100.0), 3);
        assert_eq!(segment_at(-100.0, 0.0), 11);
        for (name, want) in [("T20", 60), ("D16", 32), ("S5", 5), ("bull", 50), ("25", 25), ("T19", 57)] {
            let (x, y) = named(name).unwrap();
            assert_eq!(score_at(x, y).points, want, "{name}");
        }
    }

    #[test]
    fn double_out_busts_below_zero_on_one_and_on_a_finish_that_is_not_a_double() {
        let mut d = Darts::new(0);
        d.left = [40, 301];
        d.count(hit(Ring::Triple, 20));
        assert!(d.visits.last().unwrap().bust, "going below zero busts");
        assert_eq!((d.left[0], d.turn), (40, 1));
        d.turn = 0;
        d.count(hit(Ring::Single, 19));
        d.count(hit(Ring::Single, 20));
        assert!(d.visits.last().unwrap().bust, "leaving one busts");
        assert_eq!(d.left[0], 40);
        d.turn = 0;
        d.count(hit(Ring::Single, 20));
        d.count(hit(Ring::Single, 20));
        assert!(d.visits.last().unwrap().bust, "reaching zero on a single busts");
        assert_eq!(d.left[0], 40);
        d.turn = 0;
        d.count(hit(Ring::Single, 8));
        d.count(hit(Ring::Double, 16));
        assert_eq!((d.left[0], d.winner), (0, Some(0)));
        let mut b = Darts::new(1);
        b.left = [301, 50];
        b.count(hit(Ring::Bull, 0));
        assert_eq!(b.winner, Some(1), "the bull counts as a double");
    }

    #[test]
    fn a_visit_is_three_darts_and_501_is_a_start_option() {
        let mut d = Darts::starting(0, 501);
        assert_eq!(d.left, [501, 501]);
        for _ in 0..3 {
            d.count(hit(Ring::Triple, 20));
        }
        assert_eq!((d.left, d.turn), ([321, 501], 1));
        assert!((d.average(0) - 180.0).abs() < 1e-9);
        assert_eq!(Darts::starting(0, 777).start, 301);
    }

    struct Tally {
        darts: usize,
        points: u32,
        t20: usize,
        s20: usize,
        one: usize,
        five: usize,
    }

    impl Tally {
        fn new() -> Tally {
            Tally {
                darts: 0,
                points: 0,
                t20: 0,
                s20: 0,
                one: 0,
                five: 0,
            }
        }

        fn add(&mut self, h: &Hit) {
            self.darts += 1;
            self.points += h.points;
            self.t20 += usize::from(h.ring == Ring::Triple && h.number == 20);
            self.s20 += usize::from(h.ring == Ring::Single && h.number == 20);
            self.one += usize::from(h.number == 1);
            self.five += usize::from(h.number == 5);
        }

        fn rate(&self, n: usize) -> f64 {
            n as f64 / self.darts as f64
        }

        fn average(&self) -> f64 {
            3.0 * self.points as f64 / self.darts as f64
        }

        fn amateur(&self, who: &str) {
            let (avg, t20, s20) = (self.average(), self.rate(self.t20), self.rate(self.s20));
            assert!((CALIBRATION_AVERAGE.0..=CALIBRATION_AVERAGE.1).contains(&avg), "{who}: 3-dart average {avg}");
            assert!((CALIBRATION_T20.0..=CALIBRATION_T20.1).contains(&t20), "{who}: treble twenty rate {t20}");
            assert!((CALIBRATION_S20.0..=CALIBRATION_S20.1).contains(&s20), "{who}: single twenty rate {s20}");
            for (side, n) in [("1", self.one), ("5", self.five)] {
                assert!(
                    self.rate(n) >= CALIBRATION_NEIGHBOUR,
                    "{who}: a miss into the {side} is common: {}",
                    self.rate(n)
                );
            }
        }
    }

    fn visits(n: usize, by: Player, rng: &mut Seeded, mut aim: impl FnMut(&mut Seeded) -> Aim) -> Tally {
        let mut tally = Tally::new();
        for _ in 0..n {
            let mut d = Darts::starting(0, 501);
            for _ in 0..DARTS {
                let a = aim(rng);
                tally.add(&d.throw(a, by, rng));
            }
        }
        tally
    }

    #[test]
    fn the_engram_plays_like_an_amateur_over_many_visits_at_treble_twenty() {
        let (x, y) = named("T20").unwrap();
        let mut rng = Seeded(0x9e37_79b9_7f4a_7c15);
        let tally = visits(8000, Player::Engram, &mut rng, |_| Aim { x, y, power: 0.5, spin: 0.0 });
        tally.amateur("engram");
        assert!(tally.rate(tally.t20).powi(3) < 0.003, "three trebles in one visit stay rare");
        let (dx, dy) = named("D16").unwrap();
        let mut doubles = 0;
        let n = 20_000;
        for _ in 0..n {
            let h = Darts::new(0).throw(
                Aim {
                    x: dx,
                    y: dy,
                    power: 0.5,
                    spin: 0.0,
                },
                Player::Engram,
                &mut rng,
            );
            doubles += usize::from(h.ring == Ring::Double && h.number == 16);
        }
        let rate = doubles as f64 / n as f64;
        assert!((CALIBRATION_DOUBLE.0..=CALIBRATION_DOUBLE.1).contains(&rate), "double sixteen rate {rate}");
    }

    #[test]
    fn the_owner_at_natural_inputs_plays_like_an_amateur_and_skill_pays() {
        let (x, y) = named("T20").unwrap();
        let mut rng = Seeded(0x51ed_270b_1d3a_9f47);
        let natural = visits(8000, Player::Owner, &mut rng, |r| Aim {
            x: x + r.normal() * OWNER_SWAY_MM.0,
            y: y + r.normal() * OWNER_SWAY_MM.1,
            power: (0.5 + r.normal() * OWNER_TIMING).clamp(0.0, 1.0),
            spin: 0.0,
        });
        natural.amateur("owner");
        let steady = visits(4000, Player::Owner, &mut rng, |_| Aim { x, y, power: 0.5, spin: 0.0 });
        assert!(
            steady.average() > natural.average() + 8.0,
            "a steady, well-timed release scores clearly better: {} vs {}",
            steady.average(),
            natural.average()
        );
        assert!(steady.average() < 70.0, "but even a perfect release keeps a human hand: {}", steady.average());
        let late = visits(4000, Player::Owner, &mut rng, |r| Aim {
            x: x + r.normal() * OWNER_SWAY_MM.0,
            y: y + r.normal() * OWNER_SWAY_MM.1,
            power: (0.75 + r.normal() * OWNER_TIMING).clamp(0.0, 1.0),
            spin: 0.0,
        });
        assert!(
            late.rate(late.t20) < natural.rate(natural.t20) * 0.7,
            "a release well past the sweet band lifts the dart off the treble: {} vs {}",
            late.rate(late.t20),
            natural.rate(natural.t20)
        );
    }

    #[test]
    fn throwing_away_from_the_natural_speed_scores_worse_at_both_ends() {
        let (x, y) = named("T20").unwrap();
        let mut rng = Seeded(7);
        let mut mean = |power: f64| {
            let n = 8000;
            let mut s = 0;
            for _ in 0..n {
                s += Darts::new(0).throw(Aim { x, y, power, spin: 0.0 }, Player::Engram, &mut rng).points;
            }
            s as f64 / n as f64
        };
        let natural = mean(0.5);
        assert!(mean(0.2) < natural && mean(1.0) < natural);
    }

    #[test]
    fn the_owner_only_carries_the_hand_tremor_so_a_steady_release_is_tighter() {
        let (x, y) = named("T20").unwrap();
        let mut rng = Seeded(11);
        let spread = |by: Player, rng: &mut Seeded| {
            let n = 4000;
            let mut s = 0.0;
            for _ in 0..n {
                let h = Darts::new(0).throw(Aim { x, y, power: 0.5, spin: 0.0 }, by, rng);
                s += (h.x - x).powi(2) + (h.y - y).powi(2);
            }
            (s / n as f64).sqrt()
        };
        let owner = spread(Player::Owner, &mut rng);
        let engram = spread(Player::Engram, &mut rng);
        assert!(owner < engram * 0.8, "owner {owner}, engram {engram}");
        assert!(owner > 15.0, "even a perfect release keeps a tremor: {owner}");
    }
}
