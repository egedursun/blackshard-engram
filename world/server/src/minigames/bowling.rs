use serde::{Deserialize, Serialize};

use super::skill::{Aim, Spread};
use crate::rules::minigames::{BOWL_BALL_M, BOWL_FRAMES, BOWL_HOOK_M, BOWL_LANE_M, BOWL_PIN_M, BOWL_PIN_REACH_M, BOWL_PIN_SPACING_M, BOWL_WIDTH_M};

pub const PINS: usize = 10;

pub fn pin_spots() -> [(f64, f64); PINS] {
    let s = BOWL_PIN_SPACING_M;
    let row = s * (std::f64::consts::PI / 3.0).sin();
    let at = |r: f64, k: f64| (k * s / 2.0, BOWL_LANE_M + r * row);
    [
        at(0.0, 0.0),
        at(1.0, -1.0),
        at(1.0, 1.0),
        at(2.0, -2.0),
        at(2.0, 0.0),
        at(2.0, 2.0),
        at(3.0, -3.0),
        at(3.0, -1.0),
        at(3.0, 1.0),
        at(3.0, 3.0),
    ]
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Roll {
    #[serde(default)]
    pub by: Option<usize>,
    pub path: Vec<(f64, f64)>,
    pub gutter: bool,
    pub down: Vec<usize>,
    pub standing: [bool; PINS],
}

fn hooked(aim: Aim, y: f64) -> f64 {
    let k = ((y / BOWL_LANE_M - 0.55) / 0.45).clamp(0.0, 1.0);
    aim.x + (aim.y - aim.x) * (y / BOWL_LANE_M) + aim.spin.clamp(-1.0, 1.0) * BOWL_HOOK_M * k * k
}

pub fn roll(aim: Aim, standing: [bool; PINS]) -> Roll {
    let half = BOWL_WIDTH_M / 2.0 - BOWL_BALL_M;
    let steps = 60;
    let mut path = Vec::new();
    for i in 0..=steps {
        let y = BOWL_LANE_M * i as f64 / steps as f64;
        let x = hooked(aim, y);
        path.push((x, y));
        if x.abs() > half {
            return Roll {
                by: None,
                path,
                gutter: true,
                down: Vec::new(),
                standing,
            };
        }
    }
    let end = path[steps];
    let before = path[steps - 1];
    let (dx, dy) = (end.0 - before.0, end.1 - before.1);
    let len = dx.hypot(dy).max(1e-9);
    let dir = (dx / len, dy / len);
    let spots = pin_spots();
    let speed = 0.6 + 0.4 * aim.power.clamp(0.0, 1.0);
    let mut fallen = [false; PINS];
    let mut queue: Vec<(usize, (f64, f64))> = Vec::new();
    for (i, (px, py)) in spots.iter().enumerate() {
        if !standing[i] {
            continue;
        }
        let rx = px - end.0;
        let ry = py - end.1;
        let along = rx * dir.0 + ry * dir.1;
        let across = (rx * dir.1 - ry * dir.0).abs();
        if along > -BOWL_PIN_M && across <= BOWL_BALL_M + BOWL_PIN_M {
            fallen[i] = true;
            let side = if rx * dir.1 - ry * dir.0 >= 0.0 { 1.0 } else { -1.0 };
            let push = (across / (BOWL_BALL_M + BOWL_PIN_M)).clamp(0.0, 1.0);
            let fx = dir.0 + side * dir.1 * push * 1.4;
            let fy = dir.1 - side * dir.0 * push * 1.4;
            let n = fx.hypot(fy).max(1e-9);
            queue.push((i, (fx / n, fy / n)));
        }
    }
    path.push((end.0 + dir.0 * 1.0, end.1 + dir.1 * 1.0));
    while let Some((i, d)) = queue.pop() {
        let (ax, ay) = spots[i];
        let reach = BOWL_PIN_REACH_M * speed;
        for (j, (bx, by)) in spots.iter().enumerate() {
            if fallen[j] || !standing[j] {
                continue;
            }
            let rx = bx - ax;
            let ry = by - ay;
            let along = rx * d.0 + ry * d.1;
            let across = (rx * d.1 - ry * d.0).abs();
            if along > 0.0 && along <= reach && across <= BOWL_PIN_M * 2.0 {
                fallen[j] = true;
                let n = rx.hypot(ry).max(1e-9);
                let nd = ((d.0 + rx / n) / 2.0, (d.1 + ry / n) / 2.0);
                let m = nd.0.hypot(nd.1).max(1e-9);
                queue.push((j, (nd.0 / m, nd.1 / m)));
            }
        }
    }
    let down: Vec<usize> = (0..PINS).filter(|i| fallen[*i]).collect();
    let mut left = standing;
    for i in &down {
        left[*i] = false;
    }
    Roll {
        by: None,
        path,
        gutter: false,
        down,
        standing: left,
    }
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Card {
    pub frames: Vec<Vec<u32>>,
}

impl Card {
    pub fn done(&self) -> bool {
        if self.frames.len() < BOWL_FRAMES {
            return false;
        }
        let last = &self.frames[BOWL_FRAMES - 1];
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
        for (f, frame) in self.frames.iter().enumerate().take(BOWL_FRAMES) {
            let value = if f == BOWL_FRAMES - 1 {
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
        for (f, frame) in self.frames.iter().enumerate().take(BOWL_FRAMES) {
            if f == BOWL_FRAMES - 1 {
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
pub struct Bowling {
    pub cards: [Card; 2],
    pub turn: usize,
    pub standing: [bool; PINS],
    pub last: Option<Roll>,
}

impl Bowling {
    pub fn new(first: usize) -> Bowling {
        Bowling {
            cards: [Card::default(), Card::default()],
            turn: first,
            standing: [true; PINS],
            last: None,
        }
    }

    pub fn bowl(&mut self, aim: Aim, spread: &mut dyn Spread) -> Roll {
        let (target, _) = spread.land(Aim { x: aim.y, y: 0.0, ..aim });
        let mut r = roll(Aim { y: target, ..aim }, self.standing);
        r.by = Some(self.turn);
        let knocked = r.down.len() as u32;
        let me = self.turn;
        let card = &mut self.cards[me];
        let fresh = card.frames.last().is_none_or(|f| frame_closed(f, card.frames.len()));
        if fresh {
            card.frames.push(vec![knocked]);
        } else if let Some(f) = card.frames.last_mut() {
            f.push(knocked);
        }
        let n = card.frames.len();
        let f = card.frames[n - 1].clone();
        self.standing = r.standing;
        let closed = frame_closed(&f, n);
        let tenth = n == BOWL_FRAMES;
        if tenth && !closed && r.standing.iter().all(|s| !s) {
            self.standing = [true; PINS];
        }
        if closed {
            self.standing = [true; PINS];
            self.turn = 1 - me;
        }
        self.last = Some(r.clone());
        r
    }

    pub fn over(&self) -> bool {
        self.cards.iter().all(Card::done)
    }
}

fn frame_closed(f: &[u32], index: usize) -> bool {
    if index < BOWL_FRAMES {
        return f.first() == Some(&10) || f.len() >= 2;
    }
    match f {
        [_, _, _] => true,
        [a, b] => a + b < 10,
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::minigames::skill::{Fixed, Pull};

    fn exact() -> Fixed {
        Fixed {
            draws: vec![0.0; 256],
            at: 0,
            pull: Pull {
                sigma: 0.0,
                ideal: 0.7,
                drop: 0.0,
                wobble: 0.0,
            },
        }
    }

    #[test]
    fn a_pocket_ball_with_hook_strikes_a_gutter_ball_scores_nothing_and_a_thin_hit_leaves_pins() {
        let pocket = roll(
            Aim {
                x: 0.15,
                y: 0.04,
                power: 0.85,
                spin: 0.3,
            },
            [true; PINS],
        );
        assert!(!pocket.gutter);
        assert!(pocket.down.len() >= 8, "{:?}", pocket.down);
        let gutter = roll(
            Aim {
                x: 0.4,
                y: 0.7,
                power: 0.8,
                spin: 0.0,
            },
            [true; PINS],
        );
        assert!(gutter.gutter);
        assert!(gutter.down.is_empty());
        let thin = roll(
            Aim {
                x: 0.3,
                y: 0.38,
                power: 0.5,
                spin: 0.0,
            },
            [true; PINS],
        );
        assert!(!thin.gutter);
        assert!(!thin.down.is_empty() && thin.down.len() < 5, "{:?}", thin.down);
        assert!(thin.down.iter().all(|p| pin_spots()[*p].0 > 0.0), "only the right side falls");
    }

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
    fn frames_alternate_and_the_pins_reset_after_each_frame() {
        let mut b = Bowling::new(0);
        let mut s = exact();
        b.bowl(
            Aim {
                x: 0.3,
                y: 0.38,
                power: 0.5,
                spin: 0.0,
            },
            &mut s,
        );
        assert_eq!(b.turn, 0, "a second ball for the same frame");
        assert!(b.standing.iter().any(|p| !p));
        b.bowl(
            Aim {
                x: 0.4,
                y: 0.7,
                power: 0.8,
                spin: 0.0,
            },
            &mut s,
        );
        assert_eq!(b.turn, 1);
        assert!(b.standing.iter().all(|p| *p));
    }
}
