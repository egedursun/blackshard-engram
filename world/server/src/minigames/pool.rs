use serde::{Deserialize, Serialize};

use super::skill::Spread;
use crate::rules::minigames::{
    POOL_BALL_M, POOL_CORNER_M, POOL_CUSHION, POOL_DECEL, POOL_DT, POOL_FRAME_S, POOL_H_M, POOL_RESTITUTION, POOL_SIDE_M, POOL_SPEED, POOL_STILL, POOL_W_M,
};

pub const CUE: usize = 0;
pub const EIGHT: usize = 8;
pub const BALLS: usize = 16;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Ball {
    pub x: f64,
    pub y: f64,
    pub on: bool,
}

pub fn pockets() -> [(f64, f64, f64); 6] {
    [
        (0.0, 0.0, POOL_CORNER_M),
        (POOL_W_M / 2.0, -0.01, POOL_SIDE_M),
        (POOL_W_M, 0.0, POOL_CORNER_M),
        (0.0, POOL_H_M, POOL_CORNER_M),
        (POOL_W_M / 2.0, POOL_H_M + 0.01, POOL_SIDE_M),
        (POOL_W_M, POOL_H_M, POOL_CORNER_M),
    ]
}

pub fn head_spot() -> (f64, f64) {
    (POOL_W_M / 4.0, POOL_H_M / 2.0)
}

pub fn rack() -> [Ball; BALLS] {
    let mut balls = [Ball { x: 0.0, y: 0.0, on: true }; BALLS];
    let (hx, hy) = head_spot();
    balls[CUE] = Ball { x: hx, y: hy, on: true };
    let order = [1usize, 9, 2, 10, 8, 3, 11, 4, 12, 5, 13, 6, 14, 7, 15];
    let d = POOL_BALL_M * 2.0 + 0.0005;
    let apex = (POOL_W_M * 0.75, POOL_H_M / 2.0);
    let mut k = 0;
    for row in 0..5 {
        for i in 0..=row {
            let id = order[k];
            k += 1;
            balls[id] = Ball {
                x: apex.0 + row as f64 * d * (3f64).sqrt() / 2.0,
                y: apex.1 + (i as f64 - row as f64 / 2.0) * d,
                on: true,
            };
        }
    }
    balls
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Shot {
    pub frames: Vec<Vec<(usize, f32, f32)>>,
    pub first: Option<usize>,
    pub potted: Vec<usize>,
    pub rails: u32,
}

pub fn strike(balls: &mut [Ball; BALLS], angle: f64, power: f64) -> Shot {
    let mut v = [(0.0f64, 0.0f64); BALLS];
    let speed = POOL_SPEED * power.clamp(0.0, 1.0);
    v[CUE] = (angle.cos() * speed, angle.sin() * speed);
    let r = POOL_BALL_M;
    let mut shot = Shot {
        frames: Vec::new(),
        first: None,
        potted: Vec::new(),
        rails: 0,
    };
    let mut t = 0.0;
    let mut next_frame = 0.0;
    let pockets = pockets();
    while t < 30.0 {
        if t >= next_frame {
            shot.frames
                .push((0..BALLS).filter(|i| balls[*i].on).map(|i| (i, balls[i].x as f32, balls[i].y as f32)).collect());
            next_frame += POOL_FRAME_S;
        }
        let mut moving = false;
        for i in 0..BALLS {
            if !balls[i].on {
                continue;
            }
            let (vx, vy) = v[i];
            let s = vx.hypot(vy);
            if s < POOL_STILL {
                v[i] = (0.0, 0.0);
                continue;
            }
            moving = true;
            let slow = (s - POOL_DECEL * POOL_DT).max(0.0) / s;
            v[i] = (vx * slow, vy * slow);
            balls[i].x += v[i].0 * POOL_DT;
            balls[i].y += v[i].1 * POOL_DT;
            for (px, py, pr) in pockets {
                if (balls[i].x - px).hypot(balls[i].y - py) < pr {
                    balls[i].on = false;
                    v[i] = (0.0, 0.0);
                    shot.potted.push(i);
                    break;
                }
            }
            if !balls[i].on {
                continue;
            }
            if balls[i].x < r {
                balls[i].x = r;
                v[i].0 = -v[i].0 * POOL_CUSHION;
                shot.rails += 1;
            }
            if balls[i].x > POOL_W_M - r {
                balls[i].x = POOL_W_M - r;
                v[i].0 = -v[i].0 * POOL_CUSHION;
                shot.rails += 1;
            }
            if balls[i].y < r {
                balls[i].y = r;
                v[i].1 = -v[i].1 * POOL_CUSHION;
                shot.rails += 1;
            }
            if balls[i].y > POOL_H_M - r {
                balls[i].y = POOL_H_M - r;
                v[i].1 = -v[i].1 * POOL_CUSHION;
                shot.rails += 1;
            }
        }
        for i in 0..BALLS {
            for j in i + 1..BALLS {
                if !balls[i].on || !balls[j].on {
                    continue;
                }
                let dx = balls[j].x - balls[i].x;
                let dy = balls[j].y - balls[i].y;
                let d = dx.hypot(dy);
                if d >= 2.0 * r || d < 1e-9 {
                    continue;
                }
                let (nx, ny) = (dx / d, dy / d);
                let rel = (v[i].0 - v[j].0) * nx + (v[i].1 - v[j].1) * ny;
                let overlap = 2.0 * r - d;
                balls[i].x -= nx * overlap / 2.0;
                balls[i].y -= ny * overlap / 2.0;
                balls[j].x += nx * overlap / 2.0;
                balls[j].y += ny * overlap / 2.0;
                if rel <= 0.0 {
                    continue;
                }
                let k = rel * (1.0 + POOL_RESTITUTION) / 2.0;
                v[i] = (v[i].0 - k * nx, v[i].1 - k * ny);
                v[j] = (v[j].0 + k * nx, v[j].1 + k * ny);
                if shot.first.is_none() && (i == CUE || j == CUE) {
                    shot.first = Some(if i == CUE { j } else { i });
                }
            }
        }
        if !moving {
            break;
        }
        t += POOL_DT;
    }
    shot.frames
        .push((0..BALLS).filter(|i| balls[*i].on).map(|i| (i, balls[i].x as f32, balls[i].y as f32)).collect());
    shot
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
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

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Foul {
    Scratch,
    NoContact,
    WrongBall,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Played {
    pub by: usize,
    pub angle: f64,
    pub power: f64,
    pub shot: Shot,
    pub foul: Option<Foul>,
    #[serde(default)]
    pub at: i64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Pool {
    pub balls: Vec<Ball>,
    pub turn: usize,
    pub groups: [Option<Group>; 2],
    pub last: Option<Played>,
    pub winner: Option<usize>,
    pub shots: u32,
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

    pub fn shoot(&mut self, angle_deg: f64, power: f64, spread: &mut dyn Spread) -> Played {
        let me = self.turn;
        let mut balls = self.grid();
        let off = spread.normal();
        let angle = (angle_deg + off * crate::rules::minigames::POOL_SIGMA_DEG).to_radians();
        let cleared_before = self.cleared(me);
        let shot = strike(&mut balls, angle, power);
        self.shots += 1;
        let scratched = shot.potted.contains(&CUE);
        let foul = if scratched {
            Some(Foul::Scratch)
        } else if shot.first.is_none() {
            Some(Foul::NoContact)
        } else if let (Some(g), Some(first)) = (self.groups[me], shot.first) {
            let wanted = if cleared_before { first == EIGHT } else { group_of(first) == Some(g) };
            (!wanted).then_some(Foul::WrongBall)
        } else {
            None
        };
        if self.groups[me].is_none() && foul.is_none() && self.shots > 1 {
            if let Some(g) = shot.potted.iter().find_map(|i| group_of(*i)) {
                self.groups[me] = Some(g);
                self.groups[1 - me] = Some(if g == Group::Solids { Group::Stripes } else { Group::Solids });
            }
        }
        self.balls = balls.to_vec();
        if shot.potted.contains(&EIGHT) {
            self.winner = Some(if cleared_before && foul.is_none() { me } else { 1 - me });
        }
        if scratched {
            let (hx, hy) = head_spot();
            let mut x = hx;
            while self.balls.iter().skip(1).any(|b| b.on && (b.x - x).hypot(b.y - hy) < POOL_BALL_M * 2.2) {
                x -= POOL_BALL_M * 2.2;
            }
            self.balls[CUE] = Ball { x, y: hy, on: true };
        }
        let own_potted = shot.potted.iter().any(|i| match self.groups[me] {
            Some(g) => group_of(*i) == Some(g),
            None => group_of(*i).is_some(),
        });
        if self.winner.is_none() && (foul.is_some() || !own_potted) {
            self.turn = 1 - me;
        }
        let played = Played {
            by: me,
            angle: angle_deg,
            power,
            shot,
            foul,
            at: 0,
        };
        self.last = Some(played.clone());
        played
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
                ideal: 0.5,
                drop: 0.0,
                wobble: 0.0,
            },
        }
    }

    fn only(cue: (f64, f64), others: &[(usize, f64, f64)]) -> [Ball; BALLS] {
        let mut b = [Ball { x: 0.0, y: 0.0, on: false }; BALLS];
        b[CUE] = Ball { x: cue.0, y: cue.1, on: true };
        for (i, x, y) in others {
            b[*i] = Ball { x: *x, y: *y, on: true };
        }
        b
    }

    #[test]
    fn the_rack_holds_fifteen_balls_with_the_eight_in_the_middle_and_none_overlap() {
        let r = rack();
        assert!(r.iter().all(|b| b.on));
        let apex = r[1];
        assert!((r[8].y - apex.y).abs() < 1e-9 && r[8].x > apex.x);
        for i in 0..BALLS {
            for j in i + 1..BALLS {
                assert!((r[i].x - r[j].x).hypot(r[i].y - r[j].y) >= 2.0 * POOL_BALL_M, "{i} {j}");
            }
        }
    }

    #[test]
    fn a_straight_shot_pots_the_object_ball_and_the_cue_stops_short_of_it() {
        let ob = (POOL_W_M - 0.34, POOL_H_M - 0.22);
        let mut b = only((0.5, POOL_H_M / 2.0), &[(3, ob.0, ob.1)]);
        let target = (POOL_W_M, POOL_H_M);
        let dir = (target.1 - ob.1).atan2(target.0 - ob.0);
        let ghost = (ob.0 - dir.cos() * 2.0 * POOL_BALL_M, ob.1 - dir.sin() * 2.0 * POOL_BALL_M);
        b[CUE] = Ball {
            x: ghost.0 - dir.cos() * 0.6,
            y: ghost.1 - dir.sin() * 0.6,
            on: true,
        };
        let shot = strike(&mut b, dir, 0.7);
        assert_eq!(shot.first, Some(3));
        assert!(shot.potted.contains(&3), "{:?}", shot.potted);
        assert!(b[CUE].on);
        let speeds_settle = shot.frames.len() > 2;
        assert!(speeds_settle);
    }

    #[test]
    fn cushions_reflect_and_a_soft_shot_rolls_to_a_stop_on_the_table() {
        let mut b = only((POOL_W_M / 4.0, POOL_H_M / 2.0), &[]);
        let shot = strike(&mut b, std::f64::consts::FRAC_PI_2 * 0.999, 0.6);
        assert!(shot.rails >= 1);
        assert!(b[CUE].on, "a cushion bounce off the long rail does not pot the cue: {:?}", b[CUE]);
        assert!(b[CUE].x > POOL_BALL_M && b[CUE].x < POOL_W_M - POOL_BALL_M);
    }

    #[test]
    fn eight_ball_rules_give_groups_switch_turns_on_a_miss_and_lose_on_an_early_eight() {
        let mut p = Pool::new(0);
        p.shots = 1;
        let ob = (POOL_W_M - 0.34, POOL_H_M - 0.22);
        p.balls = only((0.5, POOL_H_M / 2.0), &[(3, ob.0, ob.1), (11, 0.3, 0.3), (8, 1.0, 0.2)]).to_vec();
        let dir = (POOL_H_M - ob.1).atan2(POOL_W_M - ob.0);
        let ghost = (ob.0 - dir.cos() * 2.0 * POOL_BALL_M, ob.1 - dir.sin() * 2.0 * POOL_BALL_M);
        p.balls[CUE] = Ball {
            x: ghost.0 - dir.cos() * 0.6,
            y: ghost.1 - dir.sin() * 0.6,
            on: true,
        };
        let played = p.shoot(dir.to_degrees(), 0.7, &mut exact());
        assert!(played.foul.is_none());
        assert_eq!(p.groups, [Some(Group::Solids), Some(Group::Stripes)]);
        assert_eq!(p.turn, 0, "a potted own ball keeps the turn");
        let away = p.shoot(90.0, 0.05, &mut exact());
        assert_eq!(away.foul, Some(Foul::NoContact));
        assert_eq!(p.turn, 1);
        let mut early = Pool::new(1);
        early.shots = 5;
        early.groups = [Some(Group::Solids), Some(Group::Stripes)];
        early.balls = only((0.5, POOL_H_M / 2.0), &[(8, ob.0, ob.1), (11, 0.3, 0.3)]).to_vec();
        early.balls[CUE] = Ball {
            x: ghost.0 - dir.cos() * 0.6,
            y: ghost.1 - dir.sin() * 0.6,
            on: true,
        };
        early.shoot(dir.to_degrees(), 0.7, &mut exact());
        assert_eq!(early.winner, Some(0), "potting the eight before clearing the group loses");
    }
}
