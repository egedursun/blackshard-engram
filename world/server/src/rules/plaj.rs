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
pub const WEIGHTS: [(&str, [u32; 4]); 5] = [
    ("plaj_sunbathe", [0, 4, 6, 2]),
    ("plaj_towel", [0, 3, 6, 2]),
    ("plaj_sandcastle", [0, 3, 5, 2]),
    ("plaj_sunset", [0, 0, 1, 9]),
    ("plaj_skip", [1, 4, 5, 4]),
];
