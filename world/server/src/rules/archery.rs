pub const DISTANCE_M: f64 = 50.0;
pub const FACE_CM: f64 = 61.0;
pub const RINGS: u32 = 10;
pub const X_CM: f64 = 3.05;
pub const ARROW_CM: f64 = 0.55;
pub const AIM_CM: f64 = 90.0;
pub const ARROWS: usize = 3;
pub const SET_WIN: u32 = 2;
pub const SET_TIE: u32 = 1;
pub const MATCH_POINTS: u32 = 6;
pub const SHOOT_OFF_AT: u32 = 5;
pub const SPEED_MPS: f64 = 56.0;
pub const DRAG_PER_M: f64 = 0.00167;
pub const BRACE: f64 = 0.31;
pub const GRAVITY: f64 = 9.81;
pub const DRAW_MIN: f64 = 0.36;

pub struct Noise {
    pub sway_mrad: f64,
    pub pluck_mrad: f64,
    pub creep: f64,
    pub tremor_mrad: f64,
}

pub const ENGRAM_NOISE: Noise = Noise {
    sway_mrad: 2.8,
    pluck_mrad: 1.4,
    creep: 0.006,
    tremor_mrad: 1.2,
};

pub const OWNER_NOISE: Noise = Noise {
    sway_mrad: 0.0,
    pluck_mrad: 0.6,
    creep: 0.0,
    tremor_mrad: 1.8,
};

pub const OWNER_SWAY_CM: (f64, f64) = (10.7, 12.2);

pub const WIND_MPS: (f64, f64) = (1.0, 7.0);
pub const WIND_SHAPE: f64 = 1.1;
pub const GUST: f64 = 0.25;
pub const GUST_PERIODS_S: [f64; 3] = [3.1, 5.3, 8.7];
pub const GUST_WEIGHTS: [f64; 3] = [0.5, 0.3, 0.2];
pub const WOBBLE_DEG: f64 = 8.0;

pub const CALIBRATION_ARROW: (f64, f64) = (6.6, 7.4);
pub const CALIBRATION_OWNER_ARROW: (f64, f64) = (6.8, 8.0);
pub const SPREAD_CM: (u32, u32) = (17, 17);

pub const STAGE_ENDS: usize = 2;
pub const PLAYOUT_MS: i64 = 4000;
