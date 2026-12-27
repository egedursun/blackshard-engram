pub const DARTS: usize = 3;
pub const BULL_MM: f64 = 6.35;
pub const OUTER_BULL_MM: f64 = 15.9;
pub const TRIPLE_MM: (f64, f64) = (99.0, 107.0);
pub const DOUBLE_MM: (f64, f64) = (162.0, 170.0);
pub const BOARD_MM: f64 = 170.0;
pub const AIM_MM: f64 = 250.0;
pub const OCHE_M: f64 = 2.37;
pub const BULL_HEIGHT_M: f64 = 1.73;
pub const RELEASE_M: f64 = 1.9;
pub const RELEASE_HEIGHT_M: f64 = 1.68;
pub const GRAVITY: f64 = 9.81;
pub const SPEED_MIN: f64 = 3.0;
pub const SPEED_MAX: f64 = 9.0;
pub const SPEED_NATURAL: f64 = 6.0;
pub const SPEED_STRAIN: f64 = 1.2;
pub const FLOOR_MM: f64 = -1730.0;

pub struct Noise {
    pub yaw: f64,
    pub pitch: f64,
    pub speed: f64,
}

pub const ENGRAM_NOISE: Noise = Noise {
    yaw: 0.0145,
    pitch: 0.0075,
    speed: 0.012,
};

pub const TREMOR: Noise = Noise {
    yaw: 0.0105,
    pitch: 0.0035,
    speed: 0.008,
};

pub const ENGRAM_FEEL: f64 = 1.0;
pub const OWNER_FEEL: f64 = 0.85;
pub const OWNER_SWAY_MM: (f64, f64) = (17.5, 18.0);
pub const OWNER_TIMING: f64 = 0.06;

pub const CALIBRATION_AVERAGE: (f64, f64) = (40.0, 55.0);
pub const CALIBRATION_T20: (f64, f64) = (0.05, 0.15);
pub const CALIBRATION_S20: (f64, f64) = (0.30, 0.40);
pub const CALIBRATION_NEIGHBOUR: f64 = 0.15;
pub const CALIBRATION_DOUBLE: (f64, f64) = (0.07, 0.15);
pub const SCATTER_MM: (u32, u32) = (28, 19);
