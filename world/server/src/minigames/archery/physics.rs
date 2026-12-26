use crate::minigames::skill::Spread;
use crate::rules::archery::{Noise, BRACE, DISTANCE_M, DRAG_PER_M, DRAW_MIN, GRAVITY, SPEED_MPS};

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Landing {
    pub x: f64,
    pub y: f64,
    pub t: f64,
    pub speed: f64,
    pub draw: f64,
}

pub fn speed_of(draw: f64) -> f64 {
    let d = draw.clamp(0.0, 1.0).max(DRAW_MIN);
    SPEED_MPS * (d - BRACE) / (1.0 - BRACE)
}

pub fn flight(speed: f64) -> f64 {
    ((DRAG_PER_M * DISTANCE_M).exp() - 1.0) / (DRAG_PER_M * speed)
}

fn drop_m(speed: f64) -> f64 {
    let t = flight(speed);
    0.5 * GRAVITY * t * t
}

pub fn low_cm(speed: f64) -> f64 {
    (drop_m(speed) - drop_m(SPEED_MPS)) * 100.0
}

pub fn drift_cm(speed: f64, cross: f64) -> f64 {
    cross * (flight(speed) - DISTANCE_M / speed) * 100.0
}

fn cm(mrad: f64) -> f64 {
    mrad * DISTANCE_M / 10.0
}

pub fn release(aim_x: f64, aim_y: f64, draw: f64, cross: f64, noise: &Noise, spread: &mut dyn Spread) -> Landing {
    let draw = (draw + spread.normal() * noise.creep).clamp(0.0, 1.0);
    let speed = speed_of(draw);
    let x = aim_x
        + spread.normal() * cm(noise.sway_mrad)
        + spread.normal() * cm(noise.pluck_mrad)
        + spread.normal() * cm(noise.tremor_mrad)
        + drift_cm(speed, cross);
    let y = aim_y + spread.normal() * cm(noise.sway_mrad) + spread.normal() * cm(noise.tremor_mrad) - low_cm(speed);
    Landing {
        x,
        y,
        t: flight(speed),
        speed,
        draw,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_full_draw_takes_under_a_second_to_fifty_metres_and_a_shorter_draw_lands_lower() {
        let t = flight(speed_of(1.0));
        assert!((0.9..0.97).contains(&t), "{t}");
        assert!(low_cm(speed_of(0.99)) > 10.0 && low_cm(speed_of(0.99)) < 15.0);
        assert!(low_cm(speed_of(0.5)) > 300.0, "a half draw drops far below the face");
    }

    #[test]
    fn a_crosswind_carries_the_arrow_about_four_centimetres_per_metre_per_second() {
        let per = drift_cm(speed_of(1.0), 1.0);
        assert!((3.5..4.2).contains(&per), "{per}");
        assert!(drift_cm(speed_of(1.0), -4.0) < -14.0);
    }
}
