pub mod physics;
pub mod view;
pub mod wind;

use serde::{Deserialize, Serialize};

use super::skill::{Aim, Spread};
use super::Player;
use crate::rules::archery::{AIM_CM, ARROWS, ARROW_CM, ENGRAM_NOISE, FACE_CM, MATCH_POINTS, OWNER_NOISE, RINGS, SET_TIE, SET_WIN, SHOOT_OFF_AT, X_CM};
pub use wind::Wind;

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Loosed {
    pub aim_x: f64,
    pub aim_y: f64,
    pub draw: f64,
    pub speed: f64,
    pub wind: f64,
    pub flight: f64,
    #[serde(default)]
    pub head: f64,
    #[serde(default)]
    pub push_x: f64,
    #[serde(default)]
    pub push_y: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Arrow {
    pub x: f64,
    pub y: f64,
    pub points: u32,
    pub inner: bool,
    #[serde(default)]
    pub at: i64,
    #[serde(default)]
    pub loosed: Loosed,
}

impl Arrow {
    pub fn dist(&self) -> f64 {
        self.x.hypot(self.y)
    }
}

pub fn score_at(x: f64, y: f64) -> Arrow {
    let r = (x.hypot(y) - ARROW_CM / 2.0).max(0.0);
    let ring = FACE_CM / RINGS as f64;
    let points = if r >= FACE_CM {
        0
    } else {
        RINGS - ((r / ring).floor() as u32).min(RINGS - 1)
    };
    Arrow {
        x,
        y,
        points,
        inner: r <= X_CM,
        at: 0,
        loosed: Loosed::default(),
    }
}

pub fn clean(aim: Aim) -> Option<Aim> {
    (aim.x.is_finite() && aim.y.is_finite() && aim.x.abs() <= AIM_CM && aim.y.abs() <= AIM_CM).then_some(aim)
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Set {
    pub first: usize,
    pub arrows: [Vec<Arrow>; 2],
    pub wind: Wind,
    pub points: Option<[u32; 2]>,
}

impl Set {
    pub fn new(first: usize, wind: Wind) -> Set {
        Set {
            first,
            arrows: [Vec::new(), Vec::new()],
            wind,
            points: None,
        }
    }

    pub fn total(&self, seat: usize) -> u32 {
        self.arrows[seat].iter().map(|a| a.points).sum()
    }

    pub fn done(&self) -> bool {
        self.arrows.iter().all(|a| a.len() >= ARROWS)
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Archery {
    #[serde(default)]
    pub sets: Vec<Set>,
    #[serde(default)]
    pub points: [u32; 2],
    pub totals: [u32; 2],
    pub turn: usize,
    pub first: usize,
    #[serde(default)]
    pub shoot_off: Option<[Vec<Arrow>; 2]>,
    #[serde(default)]
    pub winner: Option<Option<usize>>,
}

impl Archery {
    pub fn new(first: usize) -> Archery {
        Archery::with_wind(first, Wind::fresh(crate::db::now_ms()))
    }

    pub fn with_wind(first: usize, wind: Wind) -> Archery {
        Archery {
            sets: vec![Set::new(first, wind)],
            points: [0, 0],
            totals: [0, 0],
            turn: first,
            first,
            shoot_off: None,
            winner: None,
        }
    }

    pub fn wind(&self) -> Wind {
        self.sets.last().map(|s| s.wind).unwrap_or_else(|| Wind::calm(0))
    }

    pub fn last_at(&self) -> Option<i64> {
        let ends = self.sets.iter().map(|s| &s.arrows).chain(self.shoot_off.iter());
        ends.flat_map(|e| e.iter().flatten()).map(|a| a.at).max()
    }

    pub fn arrows(&self) -> usize {
        self.sets.iter().map(|s| s.arrows[0].len() + s.arrows[1].len()).sum::<usize>() + self.shoot_off.as_ref().map(|o| o[0].len() + o[1].len()).unwrap_or(0)
    }

    pub fn shoot(&mut self, aim: Aim, by: Player, spread: &mut dyn Spread, now: i64) -> Arrow {
        let noise = if by == Player::Engram { &ENGRAM_NOISE } else { &OWNER_NOISE };
        let air = self.wind().air(now);
        let landing = physics::release(aim.x, aim.y, aim.power, air, noise, spread);
        let mut arrow = score_at(landing.x, landing.y);
        arrow.at = now;
        arrow.loosed = Loosed {
            aim_x: aim.x,
            aim_y: aim.y,
            draw: landing.draw,
            speed: landing.speed,
            wind: air.cross,
            flight: landing.t,
            head: air.head,
            push_x: landing.push.0,
            push_y: landing.push.1,
        };
        self.count(arrow, now);
        arrow
    }

    pub fn count(&mut self, arrow: Arrow, now: i64) {
        if self.winner.is_some() {
            return;
        }
        let me = self.turn;
        self.totals[me] += arrow.points;
        if let Some(off) = self.shoot_off.as_mut() {
            off[me].push(arrow);
            if off[0].len() == off[1].len() {
                let (a, b) = (off[0].last().unwrap().dist(), off[1].last().unwrap().dist());
                if (a - b).abs() > 1e-9 {
                    self.winner = Some(Some(if a < b { 0 } else { 1 }));
                    return;
                }
                self.turn = self.sets.first().map(|s| s.first).unwrap_or(self.first);
            } else {
                self.turn = 1 - me;
            }
            return;
        }
        let Some(set) = self.sets.last_mut() else { return };
        set.arrows[me].push(arrow);
        if !set.done() {
            let other = 1 - me;
            self.turn = if set.arrows[other].len() < ARROWS { other } else { me };
            return;
        }
        let (a, b) = (set.total(0), set.total(1));
        let gained = match a.cmp(&b) {
            std::cmp::Ordering::Greater => [SET_WIN, 0],
            std::cmp::Ordering::Less => [0, SET_WIN],
            std::cmp::Ordering::Equal => [SET_TIE, SET_TIE],
        };
        set.points = Some(gained);
        let last_first = set.first;
        self.points[0] += gained[0];
        self.points[1] += gained[1];
        if let Some(w) = (0..2).find(|i| self.points[*i] >= MATCH_POINTS) {
            self.winner = Some(Some(w));
            return;
        }
        if self.points == [SHOOT_OFF_AT, SHOOT_OFF_AT] {
            self.shoot_off = Some([Vec::new(), Vec::new()]);
            self.turn = self.sets.first().map(|s| s.first).unwrap_or(self.first);
            return;
        }
        let first = match self.points[0].cmp(&self.points[1]) {
            std::cmp::Ordering::Less => 0,
            std::cmp::Ordering::Greater => 1,
            std::cmp::Ordering::Equal => 1 - last_first,
        };
        let mut seed = (now as u64).wrapping_mul(0x9e37_79b9_7f4a_7c15) ^ (self.sets.len() as u64 + 1).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        seed ^= self.totals[0] as u64 * 31 + self.totals[1] as u64;
        self.sets.push(Set::new(first, Wind::seeded(seed, now)));
        self.turn = first;
    }

    pub fn over(&self) -> bool {
        self.winner.is_some()
    }

    pub fn winner(&self) -> Option<Option<usize>> {
        self.winner
    }

    pub fn shot_off(&self) -> bool {
        self.shoot_off.is_some()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::rules::archery::{CALIBRATION_ARROW, CALIBRATION_OWNER_ARROW, OWNER_SWAY_CM};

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
            crate::minigames::skill::box_muller(a, b)
        }

        fn land(&mut self, aim: Aim) -> (f64, f64) {
            (aim.x, aim.y)
        }
    }

    fn arrow(points: u32, x: f64) -> Arrow {
        Arrow {
            points,
            x,
            ..score_at(0.0, 0.0)
        }
    }

    #[test]
    fn rings_score_ten_to_one_with_line_cutters_and_the_x() {
        assert_eq!(score_at(0.0, 0.0).points, 10);
        assert!(score_at(0.0, 2.0).inner);
        assert_eq!(score_at(0.0, 6.3).points, 10, "an arrow touching the ten line scores ten");
        assert_eq!(score_at(0.0, 6.5).points, 9);
        assert_eq!(score_at(30.0, 40.0).points, 2);
        assert_eq!(score_at(0.0, 61.2).points, 1, "touching the outer line still scores one");
        assert_eq!(score_at(0.0, 62.0).points, 0);
    }

    #[test]
    fn arrows_alternate_inside_a_set_and_the_set_winner_takes_two_points() {
        let mut a = Archery::with_wind(0, Wind::calm(0));
        let order: Vec<usize> = (0..6)
            .map(|k| {
                let who = a.turn;
                a.count(arrow(if who == 0 { 9 } else { 8 }, k as f64), 0);
                who
            })
            .collect();
        assert_eq!(order, vec![0, 1, 0, 1, 0, 1]);
        assert_eq!(a.points, [2, 0]);
        assert_eq!((a.sets.len(), a.turn), (2, 1), "the trailing archer starts the next set");
    }

    #[test]
    fn a_tied_set_gives_one_each_and_six_points_win_the_match() {
        let mut a = Archery::with_wind(0, Wind::calm(0));
        for _ in 0..6 {
            a.count(arrow(7, 0.0), 0);
        }
        assert_eq!(a.points, [1, 1]);
        for _ in 0..3 {
            for _ in 0..6 {
                let who = a.turn;
                a.count(arrow(if who == 1 { 10 } else { 6 }, 0.0), 0);
            }
        }
        assert_eq!(a.points, [1, 7]);
        assert_eq!(a.winner(), Some(Some(1)));
    }

    #[test]
    fn five_all_goes_to_a_one_arrow_shoot_off_won_by_the_arrow_closer_to_the_centre() {
        let mut a = Archery::with_wind(0, Wind::calm(0));
        a.points = [4, 4];
        for _ in 0..6 {
            a.count(arrow(8, 0.0), 0);
        }
        assert!(a.shot_off());
        assert_eq!(a.turn, 0);
        a.count(
            Arrow {
                points: 10,
                ..score_at(3.0, 0.0)
            },
            0,
        );
        assert_eq!(a.winner(), None);
        a.count(
            Arrow {
                points: 10,
                ..score_at(2.0, 0.0)
            },
            0,
        );
        assert_eq!(a.winner(), Some(Some(1)));
    }

    #[test]
    fn the_engrams_arrows_score_like_a_club_archer_at_fifty_metres() {
        let mut rng = Seeded(0x1234_5678_9abc_def1);
        let n = 20_000;
        let mut points = 0;
        for _ in 0..n {
            let mut a = Archery::with_wind(0, Wind::calm(0));
            points += a
                .shoot(
                    Aim {
                        x: 0.0,
                        y: 0.0,
                        power: 1.0,
                        spin: 0.0,
                    },
                    Player::Engram,
                    &mut rng,
                    0,
                )
                .points;
        }
        let mean = points as f64 / n as f64;
        assert!((CALIBRATION_ARROW.0..=CALIBRATION_ARROW.1).contains(&mean), "mean arrow {mean}");
    }

    #[test]
    fn aiming_off_for_a_known_crosswind_scores_better_than_ignoring_it() {
        let wind = Wind {
            speed: 4.0,
            from: 90.0,
            phases: [0.0; 3],
            since: 0,
        };
        let drift = physics::drift_cm(physics::speed_of(1.0), wind.cross(0));
        let mut rng = Seeded(99);
        let mut mean = |aim_x: f64| {
            let n = 8000;
            let mut s = 0;
            for _ in 0..n {
                let mut a = Archery::with_wind(0, wind);
                s += a
                    .shoot(
                        Aim {
                            x: aim_x,
                            y: 0.0,
                            power: 1.0,
                            spin: 0.0,
                        },
                        Player::Engram,
                        &mut rng,
                        0,
                    )
                    .points;
            }
            s as f64 / n as f64
        };
        assert!(mean(-drift) > mean(0.0) + 0.3);
    }

    fn mean_arrow(n: usize, by: Player, rng: &mut Seeded, sway: (f64, f64)) -> f64 {
        let mut points = 0;
        for _ in 0..n {
            let mut a = Archery::with_wind(0, Wind::calm(0));
            let aim = Aim {
                x: rng.normal() * sway.0,
                y: rng.normal() * sway.1,
                power: 1.0,
                spin: 0.0,
            };
            points += a.shoot(aim, by, rng, 0).points;
        }
        points as f64 / n as f64
    }

    fn windy_mean(n: usize, by: Player, rng: &mut Seeded, sway: (f64, f64), aim_off: bool) -> f64 {
        let mut points = 0;
        for k in 0..n {
            let wind = Wind::seeded((k as u64 + 1).wrapping_mul(0x9e37_79b9_7f4a_7c15), 0);
            let now = (rng.normal().abs() * 20_000.0) as i64;
            let push = physics::push_cm(physics::speed_of(1.0), wind.mean_air());
            let (ox, oy) = if aim_off { (-push.0, -push.1) } else { (0.0, 0.0) };
            let mut a = Archery::with_wind(0, wind);
            let aim = Aim {
                x: ox + rng.normal() * sway.0,
                y: oy + rng.normal() * sway.1,
                power: 1.0,
                spin: 0.0,
            };
            points += a.shoot(aim, by, rng, now).points;
        }
        points as f64 / n as f64
    }

    #[test]
    fn in_the_real_wind_aiming_off_by_the_stated_mean_keeps_both_calibration_bands_and_ignoring_it_costs() {
        let mut rng = Seeded(0x00c0_ffee_1234_5678);
        let owner = windy_mean(20_000, Player::Owner, &mut rng, OWNER_SWAY_CM, true);
        assert!(
            (CALIBRATION_OWNER_ARROW.0..=CALIBRATION_OWNER_ARROW.1).contains(&owner),
            "owner in wind {owner}"
        );
        let engram = windy_mean(20_000, Player::Engram, &mut rng, (0.0, 0.0), true);
        assert!((CALIBRATION_ARROW.0..=CALIBRATION_ARROW.1).contains(&engram), "engram in wind {engram}");
        let careless = windy_mean(20_000, Player::Owner, &mut rng, OWNER_SWAY_CM, false);
        assert!(careless < owner - 0.35, "reading the wind pays: {careless} vs {owner}");
    }

    #[test]
    fn every_arrow_carries_its_wind_push_and_the_gust_moves_it_only_inside_the_stated_range() {
        let wind = Wind {
            speed: 5.0,
            from: 60.0,
            phases: [0.4, 2.2, 5.0],
            since: 0,
        };
        let (lo, hi) = wind.gusts();
        let full = physics::speed_of(1.0);
        let wobble = crate::rules::archery::WOBBLE_DEG.to_radians();
        let edge = |speed: f64, turn: f64| {
            let a = wind.from.to_radians() + turn;
            physics::push_cm(
                full,
                physics::Air {
                    cross: -speed * a.sin(),
                    head: speed * a.cos(),
                },
            )
        };
        let corners = [edge(lo, -wobble), edge(lo, wobble), edge(hi, -wobble), edge(hi, wobble)];
        let span_x = corners.iter().map(|c| c.0).fold(f64::INFINITY, f64::min)..=corners.iter().map(|c| c.0).fold(f64::NEG_INFINITY, f64::max);
        let span_y = corners.iter().map(|c| c.1).fold(f64::INFINITY, f64::min) - 0.3..=corners.iter().map(|c| c.1).fold(f64::NEG_INFINITY, f64::max) + 0.3;
        for k in 0..300 {
            let mut a = Archery::with_wind(0, wind);
            let arrow = a.shoot(
                Aim {
                    x: 0.0,
                    y: 0.0,
                    power: 1.0,
                    spin: 0.0,
                },
                Player::Owner,
                &mut Quiet,
                k * 97,
            );
            let l = arrow.loosed;
            assert!(
                (arrow.x - l.push_x).abs() < 1e-9 && (arrow.y - l.push_y).abs() < 1e-9,
                "with no human noise the arrow lands exactly at the wind's push"
            );
            assert!(
                span_x.contains(&l.push_x) && span_y.contains(&l.push_y),
                "push ({}, {}) outside the gust range {span_x:?} {span_y:?}",
                l.push_x,
                l.push_y
            );
            assert!((l.flight - physics::flight_in(l.speed, l.head)).abs() < 1e-12);
        }
    }

    struct Quiet;

    impl Spread for Quiet {
        fn normal(&mut self) -> f64 {
            0.0
        }

        fn land(&mut self, aim: Aim) -> (f64, f64) {
            (aim.x, aim.y)
        }
    }

    #[test]
    fn the_owner_at_natural_inputs_scores_like_a_club_archer_and_a_steady_release_pays() {
        let mut rng = Seeded(0x0bad_cafe_d00d_f00d);
        let natural = mean_arrow(20_000, Player::Owner, &mut rng, OWNER_SWAY_CM);
        assert!(
            (CALIBRATION_OWNER_ARROW.0..=CALIBRATION_OWNER_ARROW.1).contains(&natural),
            "owner mean arrow {natural}"
        );
        let steady = mean_arrow(20_000, Player::Owner, &mut rng, (0.0, 0.0));
        assert!(
            steady > natural + 0.6,
            "a release timed on a still sight scores clearly better: {steady} vs {natural}"
        );
        assert!(steady < 9.2, "but a human release still spreads: {steady}");
        let engram = mean_arrow(20_000, Player::Engram, &mut rng, (0.0, 0.0));
        assert!(
            (natural - engram).abs() < 0.8,
            "the owner and the engram are an even match: {natural} vs {engram}"
        );
    }
}
