use serde::{Deserialize, Serialize};

use super::physics::Air;
use crate::rules::archery::{GUST, GUST_PERIODS_S, GUST_WEIGHTS, WIND_MPS, WIND_SHAPE, WOBBLE_DEG};

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Wind {
    pub speed: f64,
    pub from: f64,
    pub phases: [f64; 3],
    pub since: i64,
}

fn unit(seed: &mut u64) -> f64 {
    *seed ^= *seed << 13;
    *seed ^= *seed >> 7;
    *seed ^= *seed << 17;
    ((*seed >> 11) as f64 + 0.5) / (1u64 << 53) as f64
}

impl Wind {
    pub fn seeded(mut seed: u64, since: i64) -> Wind {
        if seed == 0 {
            seed = 0x2545_f491_4f6c_dd1d;
        }
        let speed = WIND_MPS.0 + (WIND_MPS.1 - WIND_MPS.0) * unit(&mut seed).powf(WIND_SHAPE);
        let from = unit(&mut seed) * 360.0;
        let phases = [unit(&mut seed), unit(&mut seed), unit(&mut seed)].map(|u| u * std::f64::consts::TAU);
        Wind { speed, from, phases, since }
    }

    pub fn fresh(since: i64) -> Wind {
        let b = *uuid::Uuid::new_v4().as_bytes();
        Wind::seeded(u64::from_le_bytes([b[0], b[1], b[2], b[3], b[4], b[5], b[9], b[10]]), since)
    }

    pub fn calm(since: i64) -> Wind {
        Wind {
            speed: 0.0,
            from: 0.0,
            phases: [0.0; 3],
            since,
        }
    }

    pub fn at(&self, now: i64) -> (f64, f64) {
        let t = (now - self.since).max(0) as f64 / 1000.0;
        let swell: f64 = (0..3)
            .map(|i| GUST_WEIGHTS[i] * (std::f64::consts::TAU * t / GUST_PERIODS_S[i] + self.phases[i]).sin())
            .sum();
        let wobble = WOBBLE_DEG * (std::f64::consts::TAU * t / (GUST_PERIODS_S[1] * 1.7) + self.phases[2]).sin();
        (self.speed * (1.0 + GUST * swell), (self.from + wobble).rem_euclid(360.0))
    }

    pub fn cross(&self, now: i64) -> f64 {
        self.air(now).cross
    }

    pub fn air(&self, now: i64) -> Air {
        let (speed, from) = self.at(now);
        let a = from.to_radians();
        Air {
            cross: -speed * a.sin(),
            head: speed * a.cos(),
        }
    }

    pub fn mean_air(&self) -> Air {
        let a = self.from.to_radians();
        Air {
            cross: -self.speed * a.sin(),
            head: self.speed * a.cos(),
        }
    }

    pub fn gusts(&self) -> (f64, f64) {
        (self.speed * (1.0 - GUST), self.speed * (1.0 + GUST))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_wind_gusts_around_its_mean_and_a_wind_from_the_right_pushes_left() {
        let w = Wind {
            speed: 4.0,
            from: 90.0,
            phases: [0.3, 1.1, 2.0],
            since: 0,
        };
        let samples: Vec<f64> = (0..400).map(|k| w.at(k * 50).0).collect();
        let mean = samples.iter().sum::<f64>() / samples.len() as f64;
        assert!((mean - 4.0).abs() < 0.4, "{mean}");
        assert!(samples.iter().cloned().fold(0.0, f64::max) > 4.4 && samples.iter().cloned().fold(9.0, f64::min) < 3.6);
        assert!(w.cross(0) < 0.0);
        let (lo, hi) = w.gusts();
        assert!(
            samples.iter().all(|s| (lo - 1e-9..=hi + 1e-9).contains(s)),
            "every gust stays inside the stated range"
        );
        let front = Wind { from: 0.0, ..w };
        assert!(
            (front.mean_air().head - 4.0).abs() < 1e-9 && front.mean_air().cross.abs() < 1e-9,
            "a wind from the target is a pure headwind"
        );
        let back = Wind { from: 180.0, ..w };
        assert!(back.air(0).head < 0.0);
        let s = Wind::seeded(42, 0);
        assert!((WIND_MPS.0..=WIND_MPS.1).contains(&s.speed) && (0.0..360.0).contains(&s.from));
        assert_eq!(s, Wind::seeded(42, 0));
    }
}
