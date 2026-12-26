use crate::minigames::skill::{Aim, More, Spread};
use crate::rules::pool::*;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Execution {
    pub off_deg: f64,
    pub power: f64,
    pub side: f64,
    pub top: f64,
}

pub fn stroke_sigma(power: f64, side: f64, top: f64) -> f64 {
    let push = ((power - STROKE_POWER_FROM) / (1.0 - STROKE_POWER_FROM)).max(0.0);
    let tip = side.hypot(top).min(1.0);
    STROKE_DEG + STROKE_POWER_DEG * push + STROKE_SPIN_DEG * tip
}

pub fn sight_sigma(cut: f64) -> f64 {
    SIGHT_DEG + SIGHT_CUT_DEG * cut.sin().abs().powi(SIGHT_CUT_POW)
}

pub fn engram_sigma(power: f64, side: f64, top: f64, cut: f64) -> f64 {
    sight_sigma(cut).hypot(stroke_sigma(power, side, top))
}

pub fn cut_of(balls: &[crate::minigames::pool::Ball], angle_deg: f64) -> f64 {
    let r = BALL_M;
    let Some(cue) = balls.first().copied().filter(|b| b.on) else { return 0.0 };
    let a = angle_deg.to_radians();
    let (dx, dy) = (a.cos(), a.sin());
    let mut best: Option<(f64, f64)> = None;
    for b in balls.iter().skip(1).filter(|b| b.on) {
        let (ox, oy) = (cue.x - b.x, cue.y - b.y);
        let bq = ox * dx + oy * dy;
        let disc = bq * bq - (ox * ox + oy * oy - 4.0 * r * r);
        if disc < 0.0 {
            continue;
        }
        let t = -bq - disc.sqrt();
        if t <= 0.0 || best.is_some_and(|(bt, _)| bt <= t) {
            continue;
        }
        let (gx, gy) = (cue.x + dx * t, cue.y + dy * t);
        let (nx, ny) = ((b.x - gx) / (2.0 * r), (b.y - gy) / (2.0 * r));
        best = Some((t, (nx * dx + ny * dy).clamp(-1.0, 1.0).acos()));
    }
    best.map(|(_, c)| c).unwrap_or(0.0)
}

fn clamp1(v: f64) -> f64 {
    v.clamp(-1.0, 1.0)
}

fn flub(spread: &mut dyn Spread) -> f64 {
    if spread.normal() > FLUB_Z {
        FLUB_GAIN
    } else {
        1.0
    }
}

pub fn engram(aim: &Aim, more: &More, cut: f64, spread: &mut dyn Spread) -> Execution {
    let sigma = engram_sigma(aim.power, aim.spin, more.top, cut) * flub(spread);
    Execution {
        off_deg: spread.normal() * sigma,
        power: (aim.power * (1.0 + spread.normal() * ENGRAM_POWER_SIGMA)).clamp(0.01, 1.0),
        side: clamp1(aim.spin + spread.normal() * ENGRAM_TIP_SIGMA),
        top: clamp1(more.top + spread.normal() * ENGRAM_TIP_SIGMA),
    }
}

pub fn owner(aim: &Aim, more: &More, spread: &mut dyn Spread) -> Execution {
    let (off, sigma) = match more.stroke {
        Some(s) if !s.keys => {
            let steer = s.steer.clamp(-OWNER_STEER_MAX_DEG, OWNER_STEER_MAX_DEG);
            let tip = aim.spin.hypot(more.top).min(1.0);
            (
                steer,
                FLOOR_DEG + OWNER_JERK_DEG * s.jerk.clamp(0.0, 1.0) + OWNER_OVER_DEG * s.over.clamp(0.0, 1.0) + STROKE_SPIN_DEG * tip,
            )
        }
        _ => (0.0, stroke_sigma(aim.power, aim.spin, more.top) * flub(spread)),
    };
    Execution {
        off_deg: off + spread.normal() * sigma,
        power: (aim.power * (1.0 + spread.normal() * OWNER_POWER_SIGMA)).clamp(0.01, 1.0),
        side: clamp1(aim.spin),
        top: clamp1(more.top),
    }
}

#[cfg(test)]
pub struct Seeded {
    state: u64,
}

#[cfg(test)]
impl Seeded {
    pub fn new(seed: u64) -> Self {
        Seeded { state: seed }
    }

    fn next(&mut self) -> f64 {
        self.state = self.state.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.state;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^= z >> 31;
        crate::minigames::skill::uniform(&z.to_le_bytes())
    }
}

#[cfg(test)]
impl crate::minigames::skill::Spread for Seeded {
    fn normal(&mut self) -> f64 {
        let (a, b) = (self.next(), self.next());
        crate::minigames::skill::box_muller(a, b)
    }

    fn land(&mut self, aim: crate::minigames::skill::Aim) -> (f64, f64) {
        (aim.x, aim.y)
    }
}
