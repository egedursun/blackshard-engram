use serde::{Deserialize, Serialize};

use super::skill::{Aim, Spread};
use crate::rules::minigames::{DART_BOARD_MM, DART_BULL_MM, DART_DARTS, DART_DOUBLE_MM, DART_OUTER_BULL_MM, DART_START, DART_TRIPLE_MM};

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

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Hit {
    pub x: f64,
    pub y: f64,
    pub ring: Ring,
    pub number: u32,
    pub points: u32,
    #[serde(default)]
    pub at: i64,
}

pub fn segment_at(x: f64, y: f64) -> u32 {
    let angle = x.atan2(y).to_degrees();
    let turned = (angle + 9.0).rem_euclid(360.0);
    ORDER[(turned / 18.0) as usize % 20]
}

pub fn score_at(x: f64, y: f64) -> Hit {
    let r = x.hypot(y);
    let number = segment_at(x, y);
    let (ring, points) = if r <= DART_BULL_MM {
        (Ring::Bull, 50)
    } else if r <= DART_OUTER_BULL_MM {
        (Ring::OuterBull, 25)
    } else if r > DART_BOARD_MM {
        (Ring::Miss, 0)
    } else if (DART_TRIPLE_MM.0..=DART_TRIPLE_MM.1).contains(&r) {
        (Ring::Triple, number * 3)
    } else if (DART_DOUBLE_MM.0..=DART_DOUBLE_MM.1).contains(&r) {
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
    }
}

pub fn named(text: &str) -> Option<(f64, f64)> {
    let t = text.trim().to_ascii_uppercase();
    if t == "BULL" || t == "DB" || t == "50" {
        return Some((0.0, 0.0));
    }
    if t == "25" || t == "SB" || t == "OUTER" {
        return Some((0.0, (DART_BULL_MM + DART_OUTER_BULL_MM) / 2.0));
    }
    let (ring, rest) = match t.chars().next()? {
        'T' => ((DART_TRIPLE_MM.0 + DART_TRIPLE_MM.1) / 2.0, &t[1..]),
        'D' => ((DART_DOUBLE_MM.0 + DART_DOUBLE_MM.1) / 2.0, &t[1..]),
        'S' => ((DART_OUTER_BULL_MM + DART_TRIPLE_MM.0) / 2.0, &t[1..]),
        _ => ((DART_OUTER_BULL_MM + DART_TRIPLE_MM.0) / 2.0, t.as_str()),
    };
    let n: u32 = rest.parse().ok()?;
    let i = ORDER.iter().position(|v| *v == n)?;
    let a = (i as f64 * 18.0).to_radians();
    Some((ring * a.sin(), ring * a.cos()))
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Visit {
    pub by: usize,
    pub hits: Vec<Hit>,
    pub bust: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Darts {
    pub left: [u32; 2],
    pub turn: usize,
    pub visit: Vec<Hit>,
    pub visits: Vec<Visit>,
    pub winner: Option<usize>,
}

impl Darts {
    pub fn new(first: usize) -> Darts {
        Darts {
            left: [DART_START, DART_START],
            turn: first,
            visit: Vec::new(),
            visits: Vec::new(),
            winner: None,
        }
    }

    pub fn throw(&mut self, aim: Aim, spread: &mut dyn Spread) -> Hit {
        let (x, y) = spread.land(aim);
        let hit = score_at(x, y);
        let me = self.turn;
        let before: u32 = self.visit.iter().map(|h| h.points).sum();
        let total = before + hit.points;
        self.visit.push(hit);
        if total > self.left[me] {
            self.close(true);
        } else if total == self.left[me] {
            self.left[me] = 0;
            self.winner = Some(me);
            self.close(false);
        } else if self.visit.len() >= DART_DARTS {
            self.left[me] -= total;
            self.close(false);
        }
        hit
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
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::minigames::skill::{Fixed, Pull};

    fn still() -> Fixed {
        Fixed {
            draws: vec![0.0; 64],
            at: 0,
            pull: Pull {
                sigma: 0.0,
                ideal: 0.65,
                drop: 140.0,
                wobble: 0.0,
            },
        }
    }

    fn at(name: &str) -> Aim {
        let (x, y) = named(name).unwrap();
        Aim { x, y, power: 0.65, spin: 0.0 }
    }

    #[test]
    fn the_board_scores_its_rings_and_segments() {
        assert_eq!(score_at(0.0, 0.0).points, 50);
        assert_eq!(score_at(0.0, 10.0).points, 25);
        assert_eq!(score_at(0.0, 103.0).points, 60, "treble twenty");
        assert_eq!(score_at(0.0, 166.0).points, 40, "double twenty");
        assert_eq!(score_at(0.0, 180.0).ring, Ring::Miss);
        assert_eq!(segment_at(100.0, 0.0), 6);
        assert_eq!(segment_at(0.0, -100.0), 3);
        assert_eq!(segment_at(-100.0, 0.0), 11);
        for name in ["T20", "D16", "S5", "bull", "25", "T19"] {
            let (x, y) = named(name).unwrap();
            let hit = score_at(x, y);
            let want = match name {
                "T20" => 60,
                "D16" => 32,
                "S5" => 5,
                "bull" => 50,
                "25" => 25,
                _ => 57,
            };
            assert_eq!(hit.points, want, "{name}");
        }
    }

    #[test]
    fn a_visit_is_three_darts_a_bust_resets_it_and_the_exact_finish_wins() {
        let mut d = Darts::new(0);
        let mut s = still();
        for _ in 0..3 {
            d.throw(at("T20"), &mut s);
        }
        assert_eq!((d.left, d.turn), ([121, 301], 1));
        d.left = [40, 30];
        d.turn = 1;
        d.throw(at("T20"), &mut s);
        assert!(d.visits.last().unwrap().bust);
        assert_eq!((d.left[1], d.turn), (30, 0));
        d.throw(at("D20"), &mut s);
        assert_eq!(d.winner, Some(0));
        assert_eq!(d.left[0], 0);
    }

    #[test]
    fn a_weak_throw_lands_low_and_a_strong_one_high() {
        let mut low = Fixed {
            draws: vec![0.0; 4],
            at: 0,
            pull: Pull {
                sigma: 0.0,
                ideal: 0.65,
                drop: 140.0,
                wobble: 0.0,
            },
        };
        let weak = low.land(Aim {
            x: 0.0,
            y: 103.0,
            power: 0.4,
            spin: 0.0,
        });
        assert!(weak.1 < 103.0 - 30.0);
        let strong = low.land(Aim {
            x: 0.0,
            y: 0.0,
            power: 0.9,
            spin: 0.0,
        });
        assert!(strong.1 > 30.0);
    }
}
