use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Aim {
    pub x: f64,
    pub y: f64,
    pub power: f64,
    #[serde(default)]
    pub spin: f64,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct More {
    #[serde(default)]
    pub top: f64,
    #[serde(default)]
    pub cue: Option<(f64, f64)>,
    #[serde(default)]
    pub pocket: Option<u8>,
    #[serde(default)]
    pub stroke: Option<Stroke>,
    #[serde(default)]
    pub left: Option<bool>,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Stroke {
    #[serde(default)]
    pub steer: f64,
    #[serde(default)]
    pub jerk: f64,
    #[serde(default)]
    pub over: f64,
    #[serde(default)]
    pub timing: f64,
    #[serde(default)]
    pub keys: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub enum Landed {
    Dart(super::darts::Hit),
    Arrow(super::archery::Arrow),
    Ball(Box<super::bowling::Roll>),
    Shot(Box<super::pool::Played>),
}

pub fn pull_of(kind: super::GameKind) -> Pull {
    use crate::rules::minigames::*;
    match kind {
        super::GameKind::Darts => Pull {
            sigma: DART_SIGMA_MM,
            ideal: DART_IDEAL_POWER,
            drop: DART_DROP_MM,
            wobble: DART_WOBBLE,
        },
        super::GameKind::Archery => Pull {
            sigma: ARCHERY_SIGMA_CM,
            ideal: ARCHERY_IDEAL_POWER,
            drop: ARCHERY_DROP_CM,
            wobble: ARCHERY_WOBBLE,
        },
        _ => Pull {
            sigma: 0.0,
            ideal: 0.5,
            drop: 0.0,
            wobble: 0.0,
        },
    }
}

fn finite(v: f64) -> Option<f64> {
    v.is_finite().then_some(v)
}

pub fn clean(kind: super::GameKind, aim: Aim, target: Option<&str>) -> Option<Aim> {
    use crate::rules::minigames::*;
    let power = finite(aim.power).filter(|p| (0.0..=1.0).contains(p))?;
    let spin = finite(aim.spin).filter(|s| (-1.0..=1.0).contains(s))?;
    let (mut x, mut y) = (finite(aim.x)?, finite(aim.y)?);
    match kind {
        super::GameKind::Darts => {
            if let Some(t) = target.filter(|t| !t.trim().is_empty()) {
                (x, y) = super::darts::named(t)?;
            }
            (x.abs() <= DART_AIM_MM && y.abs() <= DART_AIM_MM).then_some(())?;
        }
        super::GameKind::Archery => (x.abs() <= ARCHERY_AIM_CM && y.abs() <= ARCHERY_AIM_CM).then_some(())?,
        super::GameKind::Bowling => return super::bowling::clean(Aim { x, y, power, spin }),
        super::GameKind::Pool => return super::pool::clean(Aim { x, y, power, spin }),
        _ => return None,
    }
    Some(Aim { x, y, power, spin })
}

pub struct Pull {
    pub sigma: f64,
    pub ideal: f64,
    pub drop: f64,
    pub wobble: f64,
}

pub trait Spread {
    fn normal(&mut self) -> f64;

    fn land_with(&mut self, aim: Aim, pull: &Pull) -> (f64, f64) {
        let off = aim.power.clamp(0.0, 1.0) - pull.ideal;
        let sigma = pull.sigma * (1.0 + off.abs() * pull.wobble);
        (aim.x + self.normal() * sigma, aim.y + off * pull.drop + self.normal() * sigma)
    }

    fn land(&mut self, aim: Aim) -> (f64, f64);
}

pub fn uniform(bytes: &[u8; 8]) -> f64 {
    let n = u64::from_le_bytes(*bytes) >> 12;
    (n as f64 + 0.5) / (1u64 << 52) as f64
}

pub fn box_muller(u1: f64, u2: f64) -> f64 {
    (-2.0 * u1.ln()).sqrt() * (std::f64::consts::TAU * u2).cos()
}

pub struct Fair<'a> {
    pub pull: &'a Pull,
}

fn random_u64() -> [u8; 8] {
    let b = *uuid::Uuid::new_v4().as_bytes();
    [b[0], b[1], b[2], b[3], b[4], b[5], b[9], b[10]]
}

impl Spread for Fair<'_> {
    fn normal(&mut self) -> f64 {
        box_muller(uniform(&random_u64()), uniform(&random_u64()))
    }

    fn land(&mut self, aim: Aim) -> (f64, f64) {
        let pull = self.pull;
        self.land_with(aim, pull)
    }
}

pub struct Fixed {
    pub draws: Vec<f64>,
    pub at: usize,
    pub pull: Pull,
}

impl Spread for Fixed {
    fn normal(&mut self) -> f64 {
        let v = self.draws.get(self.at).copied().unwrap_or(0.0);
        self.at += 1;
        v
    }

    fn land(&mut self, aim: Aim) -> (f64, f64) {
        let pull = Pull { ..self.pull };
        self.land_with(aim, &pull)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_fair_spread_is_centred_and_scales_with_how_far_the_power_is_from_ideal() {
        let pull = Pull {
            sigma: 1.0,
            ideal: 0.5,
            drop: 10.0,
            wobble: 2.0,
        };
        let mut fair = Fair { pull: &pull };
        let n = 4000;
        let mut sx = 0.0;
        let mut sxx = 0.0;
        for _ in 0..n {
            let (x, _) = fair.land(Aim {
                x: 0.0,
                y: 0.0,
                power: 0.5,
                spin: 0.0,
            });
            sx += x;
            sxx += x * x;
        }
        let mean = sx / n as f64;
        let var = sxx / n as f64 - mean * mean;
        assert!(mean.abs() < 0.1, "{mean}");
        assert!((var.sqrt() - 1.0).abs() < 0.1, "{var}");
        let mut weak = Fixed {
            draws: vec![0.0, 0.0],
            at: 0,
            pull: Pull {
                sigma: 1.0,
                ideal: 0.5,
                drop: 10.0,
                wobble: 2.0,
            },
        };
        assert_eq!(
            weak.land(Aim {
                x: 0.0,
                y: 0.0,
                power: 0.3,
                spin: 0.0
            }),
            (0.0, -2.0),
            "a weak throw drops below the aim"
        );
        assert!(uniform(&[0; 8]) > 0.0 && uniform(&[255; 8]) < 1.0);
    }
}
