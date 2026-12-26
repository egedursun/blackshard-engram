use crate::minigames::skill::Spread;
use crate::rules::darts::{Noise, BULL_HEIGHT_M, FLOOR_MM, GRAVITY, RELEASE_HEIGHT_M, RELEASE_M, SPEED_MAX, SPEED_MIN, SPEED_NATURAL, SPEED_STRAIN};

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Launch {
    pub pitch: f64,
    pub yaw: f64,
    pub speed: f64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Flight {
    pub x: f64,
    pub y: f64,
    pub t: f64,
}

pub fn speed_of(power: f64) -> f64 {
    SPEED_MIN + power.clamp(0.0, 1.0) * (SPEED_MAX - SPEED_MIN)
}

pub fn solve(x_mm: f64, y_mm: f64, speed: f64) -> Launch {
    let dx = x_mm / 1000.0;
    let dy = BULL_HEIGHT_M + y_mm / 1000.0 - RELEASE_HEIGHT_M;
    let d = RELEASE_M.hypot(dx);
    let yaw = dx.atan2(RELEASE_M);
    let a = GRAVITY * d * d / (2.0 * speed * speed);
    let disc = d * d - 4.0 * a * (a + dy);
    let pitch = if disc < 0.0 {
        std::f64::consts::FRAC_PI_4
    } else {
        ((d - disc.sqrt()) / (2.0 * a)).atan()
    };
    Launch { pitch, yaw, speed }
}

pub fn fly(l: Launch) -> Flight {
    let vh = l.speed * l.pitch.cos();
    let vy = l.speed * l.pitch.sin();
    let vz = vh * l.yaw.cos();
    let vx = vh * l.yaw.sin();
    let t = RELEASE_M / vz.max(1e-6);
    let y = RELEASE_HEIGHT_M + vy * t - 0.5 * GRAVITY * t * t;
    if y >= 0.0 {
        return Flight {
            x: vx * t * 1000.0,
            y: (y - BULL_HEIGHT_M) * 1000.0,
            t,
        };
    }
    let floor = (vy + (vy * vy + 2.0 * GRAVITY * RELEASE_HEIGHT_M).sqrt()) / GRAVITY;
    Flight {
        x: vx * floor * 1000.0,
        y: FLOOR_MM,
        t: floor,
    }
}

pub fn strain(speed: f64) -> f64 {
    let off = (speed - SPEED_NATURAL) / SPEED_NATURAL;
    1.0 + SPEED_STRAIN * off * off
}

pub fn release(x_mm: f64, y_mm: f64, power: f64, noise: &Noise, spread: &mut dyn Spread) -> (Launch, Flight) {
    let speed = speed_of(power);
    let aimed = solve(x_mm, y_mm, speed);
    let k = strain(speed);
    let thrown = Launch {
        pitch: aimed.pitch + spread.normal() * noise.pitch * k,
        yaw: aimed.yaw + spread.normal() * noise.yaw * k,
        speed: speed * (1.0 + spread.normal() * noise.speed),
    };
    (thrown, fly(thrown))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_solved_launch_flies_back_onto_its_aim_point() {
        for (x, y, v) in [(0.0, 103.0, 6.0), (-80.0, -120.0, 5.0), (140.0, 30.0, 8.5), (0.0, 0.0, 4.8)] {
            let f = fly(solve(x, y, v));
            assert!((f.x - x).abs() < 0.01 && (f.y - y).abs() < 0.01, "{x},{y} at {v}: {f:?}");
        }
        let natural = fly(solve(0.0, 103.0, 6.0));
        assert!((0.3..0.38).contains(&natural.t), "a 6 m/s dart takes about a third of a second: {natural:?}");
    }

    #[test]
    fn a_dart_too_slow_to_reach_the_board_drops_to_the_floor() {
        let f = fly(solve(0.0, 0.0, 3.0));
        assert_eq!(f.y, FLOOR_MM);
    }

    #[test]
    fn slower_darts_turn_a_speed_error_into_more_vertical_drop() {
        let drop = |v: f64| {
            let l = solve(0.0, 0.0, v);
            fly(Launch { speed: v * 0.99, ..l }).y.abs()
        };
        assert!(drop(4.5) > drop(6.0) && drop(6.0) > drop(8.0));
        assert!(strain(9.0) > strain(6.0) && strain(3.5) > strain(6.0));
    }
}
