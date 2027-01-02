//! The ball's flight: a lob from the thrower's hand to the rim plane of the far rack, gravity only (a 2.7 g ball over
//! 2.5 m loses little to the air). The aim is a point on the rim plane in the rack frame (x across toward the thrower's
//! right, y in from the far end, millimetres); the World works out the launch that reaches it at a speed, then the
//! hand's variation moves the launch, as in darts (minigames/darts/physics.rs).

use crate::minigames::skill::Spread;
use crate::rules::pong::{
    rim_h_m, Noise, GRAVITY, METER, NATURAL_PITCH, RELEASE_BACK_M, RELEASE_H_M, SPEED_MAX, SPEED_MIN, SPEED_NATURAL, SPEED_STRAIN, TABLE_M,
};

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Launch {
    pub pitch: f64,
    pub yaw: f64,
    pub speed: f64,
}

/// Where the ball comes down through the rim plane (rack frame, millimetres) and when (seconds from the release).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Flight {
    pub x: f64,
    pub y: f64,
    pub t: f64,
}

pub fn speed_of(power: f64) -> f64 {
    SPEED_MIN + power.clamp(0.0, 1.0) * (SPEED_MAX - SPEED_MIN)
}

/// The power that throws `speed`.
pub fn power_of(speed: f64) -> f64 {
    ((speed - SPEED_MIN) / (SPEED_MAX - SPEED_MIN)).clamp(0.0, 1.0)
}

/// How far along the table (metres, from the release) a point of the rack frame is.
fn along_of(y_mm: f64) -> f64 {
    TABLE_M + RELEASE_BACK_M - y_mm / 1000.0
}

/// The drop from the hand to the rim plane (metres, positive).
fn drop_m() -> f64 {
    RELEASE_H_M - rim_h_m()
}

/// The launch that reaches (x, y) on the rim plane at `speed`: the high solution, the lob a beer pong throw is. A speed
/// too low to get there is thrown at the angle that carries furthest, and falls short.
pub fn solve(x_mm: f64, y_mm: f64, speed: f64) -> Launch {
    let along = along_of(y_mm);
    let across = x_mm / 1000.0;
    let d = along.hypot(across);
    let yaw = across.atan2(along);
    let dy = -drop_m();
    let a = GRAVITY * d * d / (2.0 * speed * speed);
    let disc = d * d - 4.0 * a * (a + dy);
    let pitch = if disc < 0.0 {
        (std::f64::consts::FRAC_PI_2 + (dy / d).atan()) / 2.0
    } else {
        ((d + disc.sqrt()) / (2.0 * a)).atan()
    };
    Launch { pitch, yaw, speed }
}

/// Where a launch comes down through the rim plane.
pub fn fly(l: Launch) -> Flight {
    let vh = l.speed * l.pitch.cos();
    let vz = l.speed * l.pitch.sin();
    let t = (vz + (vz * vz + 2.0 * GRAVITY * drop_m()).sqrt()) / GRAVITY;
    let along = vh * l.yaw.cos() * t;
    let across = vh * l.yaw.sin() * t;
    Flight {
        x: across * 1000.0,
        y: (TABLE_M + RELEASE_BACK_M - along) * 1000.0,
        t,
    }
}

/// The speed whose lob at the natural launch angle (NATURAL_PITCH) comes down on (x, y): a far cup needs more of it.
pub fn natural_speed(x_mm: f64, y_mm: f64) -> f64 {
    let d = along_of(y_mm).hypot(x_mm / 1000.0);
    let (c, t) = (NATURAL_PITCH.cos(), NATURAL_PITCH.tan());
    (GRAVITY * d * d / (2.0 * c * c * (d * t + drop_m()))).sqrt()
}

/// The pane's sweet band for an aim at (x, y): the powers whose lob, worked out at the depth's natural speed and thrown
/// at the power's, comes down within METER.band_mm of the aimed depth (the hand still), and its middle.
pub fn sweet(x_mm: f64, y_mm: f64) -> (f64, f64, f64) {
    let nat = natural_speed(x_mm, y_mm);
    let aimed = solve(x_mm, y_mm, nat);
    let reach = |power: f64| {
        fly(Launch {
            speed: speed_of(power),
            ..aimed
        })
        .y
    };
    let mid = power_of(nat);
    let h = 1e-4;
    let per = ((reach(mid - h) - reach(mid + h)) / (2.0 * h)).abs().max(1e-6);
    let half = METER.band_mm / per;
    (mid - half, mid, mid + half)
}

/// The highest point of a launch above the hand (metres).
pub fn apex(l: Launch) -> f64 {
    let vz = l.speed * l.pitch.sin();
    vz * vz / (2.0 * GRAVITY)
}

pub fn strain(speed: f64) -> f64 {
    let off = (speed - SPEED_NATURAL) / SPEED_NATURAL;
    1.0 + SPEED_STRAIN * off * off
}

/// A throw at (x, y) with `power`: the launch worked out at the speed the hand means (the depth's natural speed moved
/// toward the thrown one by `feel`), thrown at the power's speed, with the hand's variation widened by the strain and by
/// `spread` (1 sober; more when drunk or unpractised).
pub fn release(x_mm: f64, y_mm: f64, power: f64, feel: f64, noise: &Noise, spread_by: f64, spread: &mut dyn Spread) -> (Launch, Flight) {
    let speed = speed_of(power);
    let nat = natural_speed(x_mm, y_mm);
    let meant = nat + (speed - nat) * feel.clamp(0.0, 1.0);
    let aimed = Launch {
        speed,
        ..solve(x_mm, y_mm, meant)
    };
    let k = strain(speed) * spread_by.max(0.0);
    let thrown = Launch {
        pitch: aimed.pitch + spread.normal() * noise.pitch * k,
        yaw: aimed.yaw + spread.normal() * noise.yaw * k,
        speed: speed * (1.0 + spread.normal() * noise.speed * k),
    };
    (thrown, fly(thrown))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::rules::pong::{triangle, CUPS, METER, NATURAL_PITCH};

    #[test]
    fn a_solved_launch_comes_down_on_its_aim_as_a_lob() {
        for (x, y, v) in [(0.0, 219.0, 4.9), (-138.0, 60.0, 4.9), (92.0, 140.0, 5.6), (0.0, 300.0, 4.6)] {
            let l = solve(x, y, v);
            let f = fly(l);
            assert!((f.x - x).abs() < 0.01 && (f.y - y).abs() < 0.01, "{x},{y} at {v}: {f:?}");
            assert!(l.pitch > 0.75, "a lob, not a line drive: {l:?}");
        }
        let natural = solve(0.0, 180.0, 4.9);
        let f = fly(natural);
        assert!((0.75..1.05).contains(&f.t), "the natural lob takes under a second: {f:?}");
        assert!((0.45..1.0).contains(&apex(natural)), "and peaks well over the hand: {}", apex(natural));
    }

    #[test]
    fn every_cup_of_the_rack_is_in_reach_of_the_natural_throw_and_a_throw_too_slow_falls_short() {
        for (_, x, y) in triangle(CUPS) {
            let f = fly(solve(x, y, SPEED_NATURAL));
            assert!((f.y - y).abs() < 0.01, "cup at {x},{y}");
        }
        let f = fly(solve(0.0, 180.0, 3.4));
        assert!(f.y > 180.0 + 300.0, "a 3.4 m/s throw drops well short: {f:?}");
    }

    #[test]
    fn the_owners_release_lands_on_the_aim_only_in_the_depths_sweet_band_and_the_far_cups_band_is_higher_and_narrower() {
        struct Still;
        impl Spread for Still {
            fn normal(&mut self) -> f64 {
                0.0
            }
            fn land(&mut self, aim: crate::minigames::skill::Aim) -> (f64, f64) {
                (aim.x, aim.y)
            }
        }
        let still = Noise {
            yaw: 0.0,
            pitch: 0.0,
            speed: 0.0,
        };
        let at = |y: f64, power: f64, feel: f64| release(0.0, y, power, feel, &still, 1.0, &mut Still).1.y;
        for (_, x, y) in triangle(CUPS) {
            let l = solve(x, y, natural_speed(x, y));
            assert!(
                (l.pitch - NATURAL_PITCH).abs() < 1e-6,
                "every depth's natural lob leaves at the natural angle: {l:?}"
            );
        }
        let (lo, mid, hi) = sweet(0.0, 180.0);
        assert!(
            (at(180.0, mid, 0.0) - 180.0).abs() < 0.01,
            "a release in the middle of the band lands on the aim"
        );
        for edge in [lo, hi] {
            assert!(
                ((at(180.0, edge, 0.0) - 180.0).abs() - METER.band_mm).abs() < 1.0,
                "the band's edges are band_mm off"
            );
        }
        assert!((at(180.0, 0.62, 1.0) - 180.0).abs() < 0.01, "the engram's throw is worked out at its own speed");
        let (weak, strong) = (at(180.0, mid - 0.03, 0.0), at(180.0, mid + 0.03, 0.0));
        assert!(
            weak > 180.0 + 46.0 && weak < 180.0 + 200.0,
            "a release a little early lands a cup or so short: {weak}"
        );
        assert!(strong < 180.0 - 46.0 && strong > 180.0 - 200.0, "and a little late a cup or so long: {strong}");
        let (flo, fmid, fhi) = sweet(0.0, 299.0);
        let (blo, bmid, bhi) = sweet(0.0, 60.0);
        assert!(bmid > mid && mid > fmid + 0.03, "the far cups need more power: {fmid} {mid} {bmid}");
        assert!(bhi - blo < fhi - flo, "and a tighter release: {} vs {}", bhi - blo, fhi - flo);
        assert!((0.3..0.7).contains(&fmid) && (0.3..0.7).contains(&bmid), "the rack's bands sit mid-meter");
        assert!(strain(6.4) > strain(4.9) && strain(3.6) > strain(4.9));
    }
}
