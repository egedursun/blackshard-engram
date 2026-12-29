//! The beach's pastimes: how long each lasts, in minutes (the shortest and the longest), and when in the day it is
//! chosen. The beach follows the real sky: the lounger, the towel and the sandcastle belong to the day, the sunset
//! bench to the evening, and skipping stones to any lit hour.

pub const SPANS_MIN: [(&str, u64, u64); 5] = [
    ("plaj_sunbathe", 10, 20),
    ("plaj_towel", 10, 20),
    ("plaj_sandcastle", 8, 15),
    ("plaj_sunset", 8, 15),
    ("plaj_skip", 4, 8),
];

pub const fn base_min(kind: usize) -> u64 {
    (SPANS_MIN[kind].1 + SPANS_MIN[kind].2) / 2
}

/// The pastimes' weights in the four parts of the day (night, morning, afternoon, evening), as LEISURE_WEIGHTS reads them.
/// The beach is an outing, so its pastimes weigh a little less than the house's: the day belongs to the lounger, the
/// towel and the sandcastle (most in the afternoon), the evening to the sunset bench, and none is chosen at night.
pub const WEIGHTS: [(&str, [u32; 4]); 5] = [
    ("plaj_sunbathe", [0, 2, 5, 2]),
    ("plaj_towel", [0, 2, 4, 1]),
    ("plaj_sandcastle", [0, 2, 4, 1]),
    ("plaj_sunset", [0, 0, 1, 8]),
    ("plaj_skip", [0, 2, 4, 3]),
];
