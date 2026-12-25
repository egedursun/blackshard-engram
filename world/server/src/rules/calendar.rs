#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CalendarRules {
    pub season_start_months: [u32; 4],
    pub blend_days: f64,
    pub part_start_hours: [u32; 4],
    pub solar_noon_hours: f64,
    pub half_day_hours: f64,
    pub half_day_swing_hours: f64,
    pub longest_day_ordinal: f64,
    pub year_days: f64,
    pub twilight_hours: f64,
    pub dusk_hours: f64,
    pub tick_slack_ms: i64,
}

pub const CALENDAR: CalendarRules = CalendarRules {
    season_start_months: [12, 3, 6, 9],
    blend_days: 10.0,
    part_start_hours: [5, 11, 17, 21],
    solar_noon_hours: 12.5,
    half_day_hours: 6.05,
    half_day_swing_hours: 1.45,
    longest_day_ordinal: 171.0,
    year_days: 365.25,
    twilight_hours: 0.75,
    dusk_hours: 1.1,
    tick_slack_ms: 50,
};

pub const LOCAL_ZONE: &str = "local";

pub const MINUTE_MS: i64 = 60_000;
