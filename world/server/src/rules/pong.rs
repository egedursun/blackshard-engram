//! Beer pong on the house terrace (minigames/pong.rs): a regulation table, ten 16 oz party cups a side racked in a
//! triangle, the ball's flight and the variation a human hand puts on it. The geometry is exported to
//! `src/protocol/pong.json`, so the terrace's table, the pane's scene and the World's move draw the very table, cups
//! and arc the engine scores.

use serde_json::json;

/// The table: 8 ft by 2 ft, 27.5 in high (metres).
pub const TABLE_M: f64 = 2.44;
pub const TABLE_W_M: f64 = 0.61;
pub const TABLE_H_M: f64 = 0.76;

/// Cups a side at the start, in the 4-3-2-1 triangle with its point toward the thrower.
pub const CUPS: usize = 10;
/// The one re-rack each side gets: when this many of its cups are left they are set in a small triangle.
pub const RERACK_AT: usize = 3;
/// Overtime: this many cups a side, in the small triangle.
pub const OVERTIME_CUPS: usize = 3;
/// Throws in a turn (both in: balls back, the same side throws again).
pub const THROWS: u8 = 2;

/// A 16 oz party cup (millimetres): the rim's outer and inner radius, the base's radius and the height.
pub const CUP_RIM_MM: f64 = 46.0;
pub const CUP_INNER_MM: f64 = 44.0;
pub const CUP_BASE_MM: f64 = 30.0;
pub const CUP_H_MM: f64 = 120.0;
/// The beer in a full cup, measured up from the cup's floor: to the party cup's top fill line (about 350 ml), so its
/// surface sits 28 mm under the rim and shows from any camera more than about 17 degrees above the table.
pub const BEER_MM: f64 = 90.0;
/// The ball's radius: a 40 mm ball.
pub const BALL_MM: f64 = 20.0;
/// The back row's centres, in from the table's end (the rack touches the end with a finger's room).
pub const BACK_MM: f64 = 60.0;

/// Where the ball leaves the hand: behind the thrower's own end of the table (the elbow stays behind the edge), and
/// above the floor at about eye level, the arc shot's release (metres).
pub const RELEASE_BACK_M: f64 = 0.16;
pub const RELEASE_H_M: f64 = 1.48;
pub const GRAVITY: f64 = 9.81;

/// The throw's speed (m/s) over aim.power 0..1, and the natural lob at 0.5.
pub const SPEED_MIN: f64 = 3.2;
pub const SPEED_MAX: f64 = 6.0;
pub const SPEED_NATURAL: f64 = 4.6;
/// How much a throw away from the natural speed widens the hand's variation (as in darts).
pub const SPEED_STRAIN: f64 = 1.2;

/// A ball coming down this close to a cup's centre drops in clean: the inner mouth less the ball, so the ball clears the
/// rim (millimetres).
pub const CLEAN_MM: f64 = CUP_INNER_MM - BALL_MM;
/// A ball coming down on the rim (from CLEAN_MM out to the rim plus the ball) goes in with this chance at the rim's inner
/// edge, falling off to none at its outer edge (its power `RIM_CURVE`): about a quarter go in with the ball's centre over
/// the mouth's edge, few once it is further out. Most rims are rim-outs.
pub const RIM_IN: f64 = 0.8;
pub const RIM_CURVE: f64 = 1.6;
/// A ball off a rim hops this far (millimetres), straight out from the cup's centre give or take `HOP_TURN` radians,
/// and drifts on with the throw's way by `HOP_DRIFT_MM`; it drops into another cup only when it comes down within
/// CLEAN_MM of its centre.
pub const HOP_MM: (f64, f64) = (55.0, 185.0);
pub const HOP_TURN: f64 = 0.55;
pub const HOP_DRIFT_MM: f64 = 35.0;

/// How far from the rack an aim may be (millimetres): across the table and from the far end toward the thrower.
pub const AIM_X_MM: f64 = 450.0;
pub const AIM_Y_MM: (f64, f64) = (-400.0, 1600.0);

pub struct Noise {
    pub yaw: f64,
    pub pitch: f64,
    pub speed: f64,
}

/// The engram's hand at the natural speed, a beginner's: one standard deviation about 65 mm sideways and 105 mm along the
/// table at the far rack (view.rs `spread_mm`), a casual player's lob. It steadies with practice (`HAND`).
pub const ENGRAM_NOISE: Noise = Noise {
    yaw: 0.026,
    pitch: 0.032,
    speed: 0.018,
};

/// The engram's beer pong level (minigames/level.rs) comes from its practice: the games of beer pong it has finished in
/// this World before the one it plays. `PRACTICE[k]` earlier games make it `Level::ALL[k]`, and its hand's variation is
/// `HAND[k]` of ENGRAM_NOISE: sober, about a quarter of its throws go in over a game as a beginner and some four in ten
/// as a master (minigames/pong/sim.rs).
pub const PRACTICE: [u32; 5] = [0, 3, 8, 15, 25];
pub const HAND: [f64; 5] = [1.0, 0.9, 0.8, 0.69, 0.58];

/// The owner's hand tremor at the release: the pane adds the pointer, the sway of holding the aim (OWNER_SWAY_MM at
/// natural inputs) and the power meter's timing (METER).
pub const TREMOR: Noise = Noise {
    yaw: 0.018,
    pitch: 0.012,
    speed: 0.008,
};

/// How much of a speed away from the meant one the hand makes up for. The engram's throw is worked out at its own speed
/// (it has no meter); the owner's at the natural speed for the depth it aims at (physics.rs `natural_speed`), none of
/// the release's error made up: a release off the meter's sweet spot lands short or long by all of it.
pub const ENGRAM_FEEL: f64 = 1.0;
pub const OWNER_FEEL: f64 = 0.0;
/// The natural lob's launch angle (radians above level): the arc every depth's natural speed throws.
pub const NATURAL_PITCH: f64 = 0.96;

/// The pane's power meter: it rises from 0 to 1 over `cycle` seconds and falls back, eased (slow at the ends, quickest
/// through the middle, where the sweet spots are); the sweet band it marks for an aim is the powers whose lob comes down
/// within `band_mm` of the aimed depth, inside the cup's mouth (narrower for the far cups, a faster throw's reach moving
/// more with its speed).
pub struct MeterRule {
    pub cycle: f64,
    pub band_mm: f64,
}

pub const METER: MeterRule = MeterRule { cycle: 1.25, band_mm: 40.0 };

/// The pane's aim sway: its size at the rack (millimetres; aim/rules.ts PONG_SWAY takes it from pong.json).
pub const OWNER_SWAY_MM: f64 = 30.0;

/// Each drunk level (drunk.rs, 0..3) widens the engram's variation by this share.
pub const DRUNK_SPREAD: f64 = 0.1;

/// After the last throw, how long the World's table keeps playing (the flight, the splash and the drink) before the
/// engram leaves it.
pub const PLAYOUT_MS: i64 = 9000;
/// The throws the World's table is sent (with both racks before the first of them): enough to play out a run of drinks
/// behind the game.
pub const STAGE_THROWS: usize = 12;

/// The gap between two cup centres in a row (touching rims) and between two rows.
pub fn pitch_mm() -> f64 {
    CUP_RIM_MM * 2.0
}

pub fn row_mm() -> f64 {
    pitch_mm() * 3f64.sqrt() / 2.0
}

/// The rim plane: where the ball is scored, the cups' mouths (metres above the floor).
pub fn rim_h_m() -> f64 {
    TABLE_H_M + CUP_H_MM / 1000.0
}

/// The rack as it is set: each cup's label and centre in the rack frame (x across toward the thrower's right, y in from
/// the far end of the table, millimetres), rows from the back. Labels count from the point (1) to the back row's
/// thrower-left cup.
pub fn triangle(n: usize) -> Vec<(u8, f64, f64)> {
    let rows: usize = (1..=4).find(|r| r * (r + 1) / 2 >= n).unwrap_or(4);
    let mut out = Vec::new();
    let mut label = n as u8;
    for k in 0..rows {
        let count = rows - k;
        let y = BACK_MM + k as f64 * row_mm();
        // The back rows carry the high labels: walk each row from the thrower's right to its left, counting down.
        for i in (0..count).rev() {
            let x = (i as f64 - (count as f64 - 1.0) / 2.0) * pitch_mm();
            out.push((label, x, y));
            label -= 1;
        }
    }
    out.sort_by_key(|c| c.0);
    out
}

pub fn export(dir: &std::path::Path) -> Result<(), String> {
    let cups = |n: usize| triangle(n).into_iter().map(|(l, x, y)| json!([l, x, y])).collect::<Vec<_>>();
    let out = json!({
        "table": { "length": TABLE_M, "width": TABLE_W_M, "height": TABLE_H_M },
        "cup": { "rim": CUP_RIM_MM, "inner": CUP_INNER_MM, "base": CUP_BASE_MM, "height": CUP_H_MM, "beer": BEER_MM },
        "ball": BALL_MM,
        "back": BACK_MM,
        "release": { "back": RELEASE_BACK_M, "height": RELEASE_H_M },
        "gravity": GRAVITY,
        "speed": { "min": SPEED_MIN, "max": SPEED_MAX, "natural": SPEED_NATURAL },
        "clean": CLEAN_MM,
        "owner_feel": OWNER_FEEL,
        "natural_pitch": NATURAL_PITCH,
        "meter": { "cycle": METER.cycle, "band_mm": METER.band_mm },
        "sway_mm": OWNER_SWAY_MM,
        "rim_in": { "at": RIM_IN, "curve": RIM_CURVE },
        // The engine's sweet band at each cup of the full rack (label, low, middle, high), for the pane's check.
        "sweet": triangle(CUPS).into_iter().map(|(n, x, y)| {
            let (lo, mid, hi) = crate::minigames::pong::physics::sweet(x, y);
            json!([n, (lo * 1e6).round() / 1e6, (mid * 1e6).round() / 1e6, (hi * 1e6).round() / 1e6])
        }).collect::<Vec<_>>(),
        "rack": cups(CUPS),
        "small": cups(RERACK_AT),
        "throws": THROWS,
        "playout_ms": PLAYOUT_MS,
    });
    let text = serde_json::to_string_pretty(&out).map_err(|e| e.to_string())?;
    std::fs::write(dir.join("pong.json"), format!("{text}\n")).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_rack_is_a_touching_four_three_two_one_triangle_pointing_at_the_thrower_and_fits_the_table() {
        let rack = triangle(CUPS);
        assert_eq!(rack.len(), 10);
        assert_eq!(rack.iter().map(|c| c.0).collect::<Vec<_>>(), (1..=10).collect::<Vec<u8>>());
        let (_, x1, y1) = rack[0];
        assert!(
            x1.abs() < 1e-9 && rack.iter().all(|c| c.2 <= y1 + 1e-9),
            "cup 1 is the point, nearest the thrower"
        );
        let back: Vec<_> = rack.iter().filter(|c| (c.2 - BACK_MM).abs() < 1e-9).collect();
        assert_eq!(back.iter().map(|c| c.0).collect::<Vec<_>>(), vec![7, 8, 9, 10]);
        assert!(back[0].1 < back[3].1, "7 is on the thrower's left");
        for (i, a) in rack.iter().enumerate() {
            for b in &rack[i + 1..] {
                assert!((a.1 - b.1).hypot(a.2 - b.2) >= pitch_mm() - 1e-6, "cups never overlap: {a:?} {b:?}");
            }
            assert!(a.1.abs() + CUP_RIM_MM < TABLE_W_M * 500.0, "on the table: {a:?}");
            assert!(a.2 - CUP_RIM_MM > 0.0, "inside the end: {a:?}");
        }
        let small = triangle(RERACK_AT);
        assert_eq!(small.iter().map(|c| c.0).collect::<Vec<_>>(), vec![1, 2, 3]);
        assert!(small[0].1.abs() < 1e-9 && small[0].2 > small[1].2 && small[1].1 < small[2].1);
        const { assert!(BEER_MM < CUP_H_MM && CUP_INNER_MM < CUP_RIM_MM && CLEAN_MM < CUP_INNER_MM && BALL_MM * 2.0 < CUP_INNER_MM * 2.0) };
    }
}
