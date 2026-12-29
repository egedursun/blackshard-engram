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
/// As the park's, they follow the real sky: the day belongs to the lounger, the towel and the sandcastle (most in the
/// afternoon), the evening to the sunset bench, and the beach stays open at night with a small weight for each (the
/// lagoon's stones a little more). A morning weight is never more than three times the night's, so no house
/// pastime's share of the morning against the night moves past its bound; the sunset bench has neither.
pub const WEIGHTS: [(&str, [u32; 4]); 5] = [
    ("plaj_sunbathe", [1, 3, 6, 2]),
    ("plaj_towel", [1, 3, 6, 2]),
    ("plaj_sandcastle", [1, 3, 5, 2]),
    ("plaj_sunset", [0, 0, 1, 9]),
    ("plaj_skip", [2, 4, 5, 4]),
];
