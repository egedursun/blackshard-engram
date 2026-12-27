use crate::minigames::skill::Spread;
use crate::rules::archery::{Noise, BRACE, DISTANCE_M, DRAG_PER_M, DRAW_MIN, GRAVITY, SPEED_MPS};

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Landing {
    pub x: f64,
    pub y: f64,
    pub t: f64,
    pub speed: f64,
    pub draw: f64,
    pub push: (f64, f64),
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Air {
    pub cross: f64,
    pub head: f64,
}

pub fn speed_of(draw: f64) -> f64 {
    let d = draw.clamp(0.0, 1.0).max(DRAW_MIN);
    SPEED_MPS * (d - BRACE) / (1.0 - BRACE)
}

fn drag(speed: f64, head: f64) -> f64 {
    let k = 1.0 + head / speed;
    DRAG_PER_M * k * k
}

pub fn flight_in(speed: f64, head: f64) -> f64 {
    let k = drag(speed, head);
    ((k * DISTANCE_M).exp() - 1.0) / (k * speed)
}

pub fn flight(speed: f64) -> f64 {
    flight_in(speed, 0.0)
}

fn drop_m(speed: f64, head: f64) -> f64 {
    let t = flight_in(speed, head);
    0.5 * GRAVITY * t * t
}

pub fn low_cm(speed: f64) -> f64 {
    (drop_m(speed, 0.0) - drop_m(SPEED_MPS, 0.0)) * 100.0
}

pub fn drift_cm(speed: f64, cross: f64) -> f64 {
    push_cm(speed, Air { cross, head: 0.0 }).0
}

pub fn push_cm(speed: f64, air: Air) -> (f64, f64) {
    let t = flight_in(speed, air.head);
    let x = air.cross * (t - DISTANCE_M / speed) * 100.0;
    let y = -(drop_m(speed, air.head) - drop_m(speed, 0.0)) * 100.0;
    (x, y)
}

fn cm(mrad: f64) -> f64 {
    mrad * DISTANCE_M / 10.0
}

pub fn release(aim_x: f64, aim_y: f64, draw: f64, air: Air, noise: &Noise, spread: &mut dyn Spread) -> Landing {
    let draw = (draw + spread.normal() * noise.creep).clamp(0.0, 1.0);
    let speed = speed_of(draw);
    let push = push_cm(speed, air);
    let x = aim_x + spread.normal() * cm(noise.sway_mrad) + spread.normal() * cm(noise.pluck_mrad) + spread.normal() * cm(noise.tremor_mrad) + push.0;
    let y = aim_y + spread.normal() * cm(noise.sway_mrad) + spread.normal() * cm(noise.tremor_mrad) - low_cm(speed) + push.1;
    Landing {
        x,
        y,
        t: flight_in(speed, air.head),
        speed,
        draw,
        push,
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

    #[test]
    fn a_headwind_lands_the_arrow_lower_and_a_tailwind_higher_by_about_a_centimetre_per_metre_per_second() {
        let full = speed_of(1.0);
        let (_, head) = push_cm(full, Air { cross: 0.0, head: 1.0 });
        let (_, tail) = push_cm(full, Air { cross: 0.0, head: -1.0 });
        assert!((-1.7..-1.0).contains(&head), "{head}");
        assert!((1.0..1.7).contains(&tail), "{tail}");
        assert!(flight_in(full, 6.0) > flight(full) && flight_in(full, -6.0) < flight(full));
        assert_eq!(push_cm(full, Air::default()), (0.0, 0.0));
    }

    #[test]
    fn the_reference_pushes_the_pane_mirrors() {
        let full = speed_of(1.0);
        let (x, y) = push_cm(full, Air { cross: 4.0, head: 3.0 });
        assert!((x - 17.07).abs() < 0.05, "{x}");
        assert!((y + 3.98).abs() < 0.05, "{y}");
        assert!((flight_in(full, 3.0) - 0.93554).abs() < 0.0002, "{}", flight_in(full, 3.0));
    }
}
