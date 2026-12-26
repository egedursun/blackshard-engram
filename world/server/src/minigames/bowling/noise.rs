use super::physics::{board_x, Release};
use crate::minigames::skill::{Aim, More, Spread};
use crate::rules::bowling::*;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Execution {
    pub release: Release,
    pub timing_ms: f64,
}

pub fn speed_of(power: f64) -> f64 {
    SPEED_MPS.0 + (SPEED_MPS.1 - SPEED_MPS.0) * power.clamp(0.0, 1.0)
}

pub fn hook_of(spin: f64) -> (f64, f64) {
    let k = spin.abs().clamp(0.0, 1.0);
    let rpm = REV_RPM.0 + (REV_RPM.1 - REV_RPM.0) * k;
    let axis = (AXIS_DEG.0 + (AXIS_DEG.1 - AXIS_DEG.0) * k) * if spin < 0.0 { -1.0 } else { 1.0 };
    (rpm, axis)
}

struct Plan {
    laydown: f64,
    target: f64,
    speed: f64,
    rpm: f64,
    axis: f64,
    timing: f64,
    loft: f64,
}

fn timed(mut p: Plan, spread: &mut dyn Spread) -> Plan {
    let excess = (p.timing.abs() - TIMING_WINDOW_MS).max(0.0);
    if excess > 0.0 {
        p.target += spread.normal() * TIMING_SPREAD_BOARDS * excess;
        if p.timing < 0.0 {
            p.speed *= (1.0 - EARLY_SPEED_LOSS * excess).max(0.7);
            p.rpm *= (1.0 - EARLY_SPEED_LOSS * excess).max(0.6);
        } else {
            p.target += LATE_PULL_BOARDS * excess;
            p.loft += 0.002 * excess;
        }
    }
    p
}

fn release_of(p: Plan) -> Release {
    let x = board_x(p.laydown.clamp(-2.0, 41.0));
    let tx = board_x(p.target.clamp(-6.0, 45.0));
    Release {
        x,
        angle: (tx - x).atan2(ARROWS_M),
        speed: p.speed.max(3.0),
        rpm: p.rpm.max(0.0),
        axis_deg: p.axis,
        loft: p.loft,
    }
}

pub fn engram(aim: &Aim, spread: &mut dyn Spread) -> Execution {
    let (rpm, axis) = hook_of(aim.spin);
    let plan = Plan {
        laydown: aim.x - BALL_OFFSET_BOARDS + spread.normal() * LAYDOWN_SIGMA_BOARDS,
        target: aim.y + spread.normal() * ARROW_SIGMA_BOARDS,
        speed: speed_of(aim.power) + spread.normal() * SPEED_SIGMA_MPS,
        rpm: rpm * (1.0 + spread.normal() * REV_SIGMA),
        axis: axis + spread.normal() * AXIS_SIGMA_DEG,
        timing: spread.normal() * TIMING_SIGMA_MS,
        loft: LOFT_M,
    };
    let timing = plan.timing;
    Execution {
        release: release_of(timed(plan, spread)),
        timing_ms: timing,
    }
}

pub fn owner(aim: &Aim, more: &More, spread: &mut dyn Spread) -> Execution {
    let (rpm, axis) = hook_of(aim.spin);
    let (steer, timing, keys) = match more.stroke {
        Some(s) if !s.keys => (s.steer.clamp(-OWNER_STEER_MAX_BOARDS, OWNER_STEER_MAX_BOARDS), s.timing, false),
        Some(s) => (0.0, s.timing, true),
        None => (0.0, spread.normal() * TIMING_SIGMA_MS, true),
    };
    let (lay, arrow, speed) = if keys {
        (LAYDOWN_SIGMA_BOARDS, ARROW_SIGMA_BOARDS, SPEED_SIGMA_MPS)
    } else {
        (OWNER_LAYDOWN_SIGMA_BOARDS, OWNER_ARROW_SIGMA_BOARDS, OWNER_SPEED_SIGMA_MPS)
    };
    let plan = Plan {
        laydown: aim.x - BALL_OFFSET_BOARDS + spread.normal() * lay,
        target: aim.y + steer + spread.normal() * arrow,
        speed: speed_of(aim.power) + spread.normal() * speed,
        rpm: rpm * (1.0 + spread.normal() * REV_SIGMA * 0.5),
        axis: axis + spread.normal() * AXIS_SIGMA_DEG * 0.5,
        timing,
        loft: LOFT_M,
    };
    Execution {
        release: release_of(timed(plan, spread)),
        timing_ms: timing,
    }
}
