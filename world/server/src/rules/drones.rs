pub const MINUTE_MS: i64 = 60_000;

pub const COUNT: usize = 3;

pub const CEILING_M: f64 = 3.0;
pub const DOCK_PLATE_M: f64 = 0.64;
pub const DOCK_DROP_M: f64 = 0.3;
pub const DOCK_Z: f64 = 2.86;
pub const DOCK_CLEAR_M: f64 = 0.7;
pub const DOCK_STEP_M: f64 = 0.5;
pub const COVER_STEP_M: f64 = 1.0;

pub const LANES_Z: [f64; COUNT] = [2.24, 2.37, 2.5];
pub const HOVER_Z: f64 = 2.1;
pub const GREET_Z: f64 = 2.08;
pub const MIN_Z: f64 = 2.03;
pub const HALF_H: f64 = 0.06;
pub const RADIUS_M: f64 = 0.26;
pub const GRID_M: f64 = 0.36;
pub const CLEAR_M: f64 = 0.34;
pub const TILT_MAX: f64 = 0.2;
pub const HEAD_MARGIN_M: f64 = 0.062;
pub const DIP_M: f64 = 0.45;
pub const DIP_SLOPE: f64 = 1.0;

/// The doors whose head is not the house's (the layout's `door_head`, under the first-person lintels): the greenhouse's
/// glass door and the terrace's. Every other door has the house's head.
pub const DOOR_HEADS: [(&str, f64); 2] = [("sera", 2.25), ("teras", 2.6)];

/// The rooms whose first-person ceiling hangs lower than the drones' lanes over their open floor, with the lowest it
/// hangs there (the screen's scene/ceilings.ts, which tests/drones.test.ts holds to these): the terrace's pergola, whose
/// bulbs hang under its beams. A drone flies under it there as under a door head. Every other room's ceiling stays
/// above the lanes, or hangs lower only over furniture the drones keep clear of.
pub const ROOM_CEILINGS: [(&str, f64); 1] = [("teras", 2.237)];

pub const SEP_H_M: f64 = 0.9;
pub const SEP_V_M: f64 = 0.25;
pub const SEP_STEP_MS: i64 = 100;

pub const SPEED: f64 = 0.9;
pub const CLIMB: f64 = 0.35;
pub const ACCEL: f64 = 0.5;
pub const TURN_ACCEL: f64 = 0.7;
pub const STEP_M: f64 = 0.15;
pub const KEEP_M: f64 = 0.004;
pub const FILLET_M: f64 = 0.6;

pub const FIRST_MS: i64 = 30_000;
pub const STAGGER_MS: i64 = 10_000;
pub const ROUND_MS: i64 = 20 * MINUTE_MS;
pub const ROUND_MIN_MS: i64 = 3 * MINUTE_MS;
pub const CHARGE_MS: i64 = 90_000;
pub const RETRY_MS: i64 = 30_000;
pub const DELAY_MS: i64 = 4_000;
pub const DELAYS: usize = 8;

pub const MIST_STOPS: usize = 3;
pub const MIST_MS: i64 = 7_000;
pub const CHECK_MS: i64 = 9_000;
pub const HOLOGRAM_MS: i64 = 14_000;
pub const WAVE_MS: i64 = 5_000;
pub const SETTLE_MS: i64 = 600;

pub const GREET_EVERY_MS: i64 = 25 * MINUTE_MS;
pub const GREET_NEAR_M: f64 = 1.1;
pub const GREET_LEFT_M: f64 = 0.4;
pub const AWAY_M: f64 = 1.6;
pub const HOVER_REACH_M: f64 = 0.45;
pub const AIM_IN_M: f64 = 0.25;
pub const CLEAR_OF_ENGRAM_M: f64 = 1.0;
pub const BASKETS: [(f64, f64); 4] = [(0.3, 0.5), (0.7, 0.5), (0.5, 0.28), (0.5, 0.72)];
pub const BASKET_M: f64 = 0.28;
pub const VINE_M: f64 = 0.3;

pub const GREENHOUSE_ROOM: &str = "sera";
pub const GREENHOUSE_BED: &str = "plant_bed";
pub const SALON_ROOM: &str = "salon";
pub const SALON_PLANTS: &str = "plant_wall";
pub const SALON_POT: &str = "saksi";
pub const PLANTER: &str = "planter";
pub const PLANTER_STOPS: usize = 2;
pub const AQUARIUM: &str = "aquarium";
pub const TELESCOPE: &str = "telescope";
pub const CONSOLE: &str = "control_console";

pub const SLEEPS: [&str; 2] = ["sleep", "nap"];

const _: () = {
    assert!(LANES_Z[0] < LANES_Z[1] && LANES_Z[1] < LANES_Z[2]);
    assert!(LANES_Z[2] + HALF_H < CEILING_M - DOCK_DROP_M);
    assert!(DOCK_Z + HALF_H < CEILING_M);
    assert!(MIN_Z <= GREET_Z && GREET_Z <= HOVER_Z && HOVER_Z < LANES_Z[0]);
    assert!(DOCK_Z - LANES_Z[2] >= SEP_V_M);
    assert!(CLEAR_M > RADIUS_M && CLEAR_M < GRID_M && 2.0 * GRID_M < 0.95);
    assert!(HEAD_MARGIN_M > RADIUS_M * TILT_MAX);
    assert!(DOOR_HEADS[0].1 - HALF_H - HEAD_MARGIN_M >= MIN_Z);
    assert!(ROOM_CEILINGS[0].1 - HALF_H - HEAD_MARGIN_M - KEEP_M >= GREET_Z);
    assert!(FIRST_MS < ROUND_MS && CHARGE_MS < ROUND_MS && ROUND_MIN_MS < ROUND_MS / 2 && FIRST_MS + 2 * STAGGER_MS <= 60_000);
};
