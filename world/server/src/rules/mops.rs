pub const COUNT: usize = 6;
pub const DOCK: &str = "mop_dock";
pub const ROOM: &str = "koridor";
pub const PREFIX: &str = "mop:";

pub const DOCK_W_MM: u64 = 560;
pub const DOCK_D_MM: u64 = 460;
pub const DOCK_OUT_MM: u64 = 380;
pub const BODY_MM: u64 = 350;

pub const CELL_MM: u64 = 300;
pub const KMEANS_ROUNDS: usize = 200;
pub const WALL_T_MM: u64 = 160;
pub const SPOT_STEP_MM: u64 = 100;
pub const DOOR_CLEAR_MM: u64 = 1_500;
pub const STAND_CLEAR_MM: u64 = 1_000;
pub const FURNITURE_GAP_MM: u64 = 50;
pub const WINDOW_CLEAR_MM: u64 = 500;
pub const PASSAGE_MM: u64 = 2_200;
pub const WAY_REACH_MM: u64 = 24_000;
pub const WAY_CLEAR_MM: u64 = 350;
pub const DOCKS_APART_MM: u64 = 8_000;
pub const ZONE_SLACK_MM: u64 = 8_000;
pub const ZONE_RATIO_MAX_PERMILLE: u64 = 1_500;

pub const LANE_MM: u64 = 600;
pub const CORRIDOR_LANE_MM: u64 = 900;
pub const RUN_MIN_MM: u64 = 800;
pub const CORRIDOR_RUN_MIN_MM: u64 = 1_500;
pub const CHUNK_MM: u64 = 24_000;
pub const CHUNK_MIN_MM: u64 = 2_000;
pub const BODY_CLEAR_MM: u64 = 250;

pub const SPEED_PERMILLE: u64 = 300;
pub const SCAN_MS: i64 = 2_400;
pub const CHARGE_MS: i64 = 8 * 60 * 1000;
pub const NIGHT_CHARGE_MS: i64 = 32 * 60 * 1000;
pub const FIRST_GAP_MS: i64 = 40 * 1000;
pub const DAY_TASKS: usize = 2;
pub const NIGHT_TASKS: usize = 1;
pub const NIGHT_OUT_MAX: usize = 1;
pub const NIGHT_GAP_MS: i64 = 10 * 60 * 1000;

pub const YIELD_MM: u64 = 900;
pub const YIELD_AHEAD_MS: i64 = 2_500;
pub const YIELD_STEP_MS: i64 = 250;
pub const YIELD_WAIT_MAX_MS: i64 = 6_000;
pub const ASIDE_MM: [u64; 3] = [700, 1_000, 1_400];

const _: () = {
    assert!(COUNT > 0 && DOCK_W_MM > BODY_MM && DOCK_D_MM > BODY_MM);
    assert!(SPEED_PERMILLE > 0 && SPEED_PERMILLE < 1000);
    assert!(DAY_TASKS >= NIGHT_TASKS && NIGHT_TASKS > 0 && NIGHT_OUT_MAX > 0 && NIGHT_OUT_MAX < COUNT);
    assert!(NIGHT_CHARGE_MS > CHARGE_MS && CHARGE_MS > SCAN_MS);
    assert!(BODY_CLEAR_MM * 2 >= BODY_MM && LANE_MM >= BODY_MM && CORRIDOR_LANE_MM >= LANE_MM);
    assert!(YIELD_STEP_MS > 0 && YIELD_AHEAD_MS > YIELD_STEP_MS && YIELD_WAIT_MAX_MS > YIELD_AHEAD_MS);
    assert!(ZONE_RATIO_MAX_PERMILLE > 1000 && DOCKS_APART_MM > DOOR_CLEAR_MM);
};
