use serde::{Deserialize, Serialize};

use super::skill::{Aim, Spread};
use crate::rules::minigames::{ARCHERY_ARROWS, ARCHERY_ENDS, ARCHERY_FACE_CM, ARCHERY_RINGS, ARCHERY_X_CM};

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Arrow {
    pub x: f64,
    pub y: f64,
    pub points: u32,
    pub inner: bool,
}

pub fn score_at(x: f64, y: f64) -> Arrow {
    let r = x.hypot(y);
    let ring = ARCHERY_FACE_CM / ARCHERY_RINGS as f64;
    let points = if r > ARCHERY_FACE_CM {
        0
    } else {
        (ARCHERY_RINGS as f64 - (r / ring).floor()).clamp(1.0, ARCHERY_RINGS as f64) as u32
    };
    Arrow {
        x,
        y,
        points,
        inner: r <= ARCHERY_X_CM,
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct End {
    pub by: usize,
    pub arrows: Vec<Arrow>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Archery {
    pub totals: [u32; 2],
    pub turn: usize,
    pub first: usize,
    pub end: Vec<Arrow>,
    pub ends: Vec<End>,
}

impl Archery {
    pub fn new(first: usize) -> Archery {
        Archery {
            totals: [0, 0],
            turn: first,
            first,
            end: Vec::new(),
            ends: Vec::new(),
        }
    }

    pub fn shoot(&mut self, aim: Aim, spread: &mut dyn Spread) -> Arrow {
        let (x, y) = spread.land(aim);
        let arrow = score_at(x, y);
        self.end.push(arrow);
        self.totals[self.turn] += arrow.points;
        if self.end.len() >= ARCHERY_ARROWS {
            let arrows = std::mem::take(&mut self.end);
            self.ends.push(End { by: self.turn, arrows });
            self.turn = 1 - self.turn;
        }
        arrow
    }

    pub fn over(&self) -> bool {
        self.ends.len() >= ARCHERY_ENDS * 2
    }

    pub fn winner(&self) -> Option<Option<usize>> {
        if !self.over() {
            return None;
        }
        Some(match self.totals[0].cmp(&self.totals[1]) {
            std::cmp::Ordering::Greater => Some(0),
            std::cmp::Ordering::Less => Some(1),
            std::cmp::Ordering::Equal => {
                let x = |p: usize| self.ends.iter().filter(|e| e.by == p).flat_map(|e| e.arrows.iter()).filter(|a| a.inner).count();
                match x(0).cmp(&x(1)) {
                    std::cmp::Ordering::Greater => Some(0),
                    std::cmp::Ordering::Less => Some(1),
                    std::cmp::Ordering::Equal => None,
                }
            }
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::minigames::skill::{Fixed, Pull};

    fn exact() -> Fixed {
        Fixed {
            draws: vec![0.0; 64],
            at: 0,
            pull: Pull {
                sigma: 0.0,
                ideal: 0.8,
                drop: 70.0,
                wobble: 0.0,
            },
        }
    }

    #[test]
    fn rings_score_ten_to_one_and_the_inner_ten_breaks_ties() {
        assert_eq!(score_at(0.0, 0.0).points, 10);
        assert!(score_at(0.0, 1.0).inner);
        assert_eq!(score_at(0.0, 6.2).points, 9);
        assert_eq!(score_at(30.0, 40.0).points, 2);
        assert_eq!(score_at(0.0, 61.5).points, 0);
    }

    #[test]
    fn ends_alternate_after_three_arrows_and_the_higher_total_wins() {
        let mut a = Archery::new(0);
        let mut s = exact();
        for _ in 0..ARCHERY_ENDS {
            for _ in 0..ARCHERY_ARROWS {
                a.shoot(
                    Aim {
                        x: 0.0,
                        y: 0.0,
                        power: 0.8,
                        spin: 0.0,
                    },
                    &mut s,
                );
            }
            for _ in 0..ARCHERY_ARROWS {
                a.shoot(
                    Aim {
                        x: 0.0,
                        y: 20.0,
                        power: 0.8,
                        spin: 0.0,
                    },
                    &mut s,
                );
            }
        }
        assert!(a.over());
        assert_eq!(a.totals[0], (ARCHERY_ENDS * ARCHERY_ARROWS) as u32 * 10);
        assert_eq!(a.winner(), Some(Some(0)));
        let mut low = exact();
        let short = low.land(Aim {
            x: 0.0,
            y: 0.0,
            power: 0.5,
            spin: 0.0,
        });
        assert!(short.1 < -15.0, "an under-drawn arrow drops: {short:?}");
    }
}
