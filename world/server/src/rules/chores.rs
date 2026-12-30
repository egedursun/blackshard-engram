pub const MINUTE_MS: u64 = 60 * 1000;
pub const HOUR_MS: u64 = 60 * MINUTE_MS;
pub const DAY_MS: u64 = 24 * HOUR_MS;

pub const STAGES: u8 = 3;
pub const FRESH_MS: u64 = MINUTE_MS;
pub const HOURS_FROM_MS: u64 = HOUR_MS;
pub const DAYS_FROM_MS: u64 = 2 * DAY_MS;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Comes {
    After { events: &'static [&'static str], every: u32 },
    Every(u64),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Chore {
    pub id: &'static str,
    pub comes: Comes,
    pub stage_ms: [u64; 2],
    pub stage_piles: [u32; 2],
    pub rooms: &'static [&'static str],
}

const fn after(
    id: &'static str,
    events: &'static [&'static str],
    every: u32,
    stage_piles: [u32; 2],
    stage_ms: [u64; 2],
    rooms: &'static [&'static str],
) -> Chore {
    Chore {
        id,
        comes: Comes::After { events, every },
        stage_ms,
        stage_piles,
        rooms,
    }
}

pub const fn fitted(every: u64, stage_ms: [u64; 2]) -> [u64; 2] {
    if stage_ms[0] > every || stage_ms[1] > every {
        [every, 2 * every]
    } else {
        stage_ms
    }
}

const fn every(id: &'static str, every: u64, stage_ms: [u64; 2], rooms: &'static [&'static str]) -> Chore {
    Chore {
        id,
        comes: Comes::Every(every),
        stage_ms: fitted(every, stage_ms),
        stage_piles: [0, 0],
        rooms,
    }
}

pub const PLANT_ROOM: &str = "makine";
pub const PLANT: &[&str] = &[PLANT_ROOM];
pub const PLANT_CHORES: [&str; 3] = ["scrubber_filter", "tank_check", "power_check"];

pub fn plant_chore(id: &str) -> bool {
    PLANT_CHORES.contains(&id)
}

pub const MEALS: &[&str] = &["eat", crate::rules::cooking::COOKED];
pub const TABLE_MEALS: &[&str] = &["eat"];
pub const SLEEPS: &[&str] = &["sleep"];
pub const SHOWERS: &[&str] = &["shower"];
pub const WASHES: &[&str] = &["laundry"];
pub const FOLDS: &[&str] = &["fold"];
pub const BITES: &[&str] = &["eat", crate::rules::cooking::COOKED, "snack", "fruit"];

pub const SHOWERS_PER_WASH: u32 = 1;
pub const BITES_PER_BAG: u32 = 2;

pub const CHORES: [Chore; 15] = [
    after("dishes", MEALS, 1, [2, 3], [12 * HOUR_MS, DAY_MS], &["salon"]),
    after("wipe_table", TABLE_MEALS, 1, [2, 3], [12 * HOUR_MS, DAY_MS], &["salon"]),
    after("make_bed", SLEEPS, 1, [0, 0], [6 * HOUR_MS, 18 * HOUR_MS], &["yatak"]),
    after("laundry", SHOWERS, SHOWERS_PER_WASH, [2, 3], [DAY_MS, 2 * DAY_MS], &["banyo"]),
    after("fold", WASHES, 1, [0, 0], [DAY_MS, 2 * DAY_MS], &["yatak"]),
    after("iron", FOLDS, 1, [0, 0], [DAY_MS, 2 * DAY_MS], &["yatak"]),
    after("trash", BITES, BITES_PER_BAG, [2, 3], [DAY_MS, 2 * DAY_MS], &["salon"]),
    every("sweep", 12 * HOUR_MS, [DAY_MS, 2 * DAY_MS], &["salon", "yatak"]),
    every("dust", 12 * HOUR_MS, [DAY_MS, 2 * DAY_MS], &["salon", "yatak"]),
    every("mop", 12 * HOUR_MS, [DAY_MS, 3 * DAY_MS], &["salon"]),
    every("clean_bathroom", DAY_MS, [DAY_MS, 3 * DAY_MS], &["banyo"]),
    every("windows", DAY_MS, [2 * DAY_MS, 5 * DAY_MS], &["salon"]),
    every("scrubber_filter", 2 * DAY_MS, [DAY_MS, 2 * DAY_MS], PLANT),
    every("tank_check", DAY_MS, [DAY_MS, 2 * DAY_MS], PLANT),
    every("power_check", DAY_MS, [DAY_MS, 2 * DAY_MS], PLANT),
];

pub const CHORE_MS: [(&str, u64); 15] = [
    ("dishes", 60 * 1000),
    ("wipe_table", 30 * 1000),
    ("make_bed", 30 * 1000),
    ("laundry", 30 * 1000),
    ("fold", 40 * 1000),
    ("iron", 60 * 1000),
    ("trash", 45 * 1000),
    ("sweep", 60 * 1000),
    ("dust", 45 * 1000),
    ("mop", 60 * 1000),
    ("clean_bathroom", 60 * 1000),
    ("windows", 45 * 1000),
    ("scrubber_filter", 45 * 1000),
    ("tank_check", 30 * 1000),
    ("power_check", 40 * 1000),
];

pub const MIN_SLICE_MS: u64 = 8 * 1000;

/// From this build-up on the engram is reminded of a chore, in the here note and in the wake prompt.
pub const REMIND_STAGE: u8 = 2;
/// A chore that has stood this long at build-up 3 with no worker on it and no robot sent for it is taken over by an
/// idle helper robot, through the same hand-off the engram makes itself.
pub const AUTO_ROBOT_MS: u64 = 6 * HOUR_MS;
/// The source of a robot row that took a chore over on its own (no job asked for it).
pub const AUTO_SOURCE: &str = "auto";
/// How long the here note keeps telling a chore a robot took over on its own.
pub const AUTO_TOLD_MS: u64 = 12 * HOUR_MS;

pub const ROBOT_JOB: &str = "chore";
pub const CLOSET: &str = "cleaning_closet";
pub const SINK: &str = "kitchen_sink";
pub const BIN: &str = "trash_bin";
pub const CHUTE: &str = "trash_chute";
pub const BOARD: &str = "ironing_board";
pub const BASKET: &str = "laundry_basket";

pub const CHORE_FIXTURES: [&str; 6] = [CLOSET, SINK, BIN, CHUTE, BOARD, BASKET];

pub const CHORE_ITEMS: [(&str, &str); 15] = [
    ("dishes", SINK),
    ("wipe_table", SINK),
    ("make_bed", "bed"),
    ("laundry", "washing_machine"),
    ("fold", BOARD),
    ("iron", BOARD),
    ("trash", BIN),
    ("sweep", CLOSET),
    ("dust", CLOSET),
    ("mop", CLOSET),
    ("clean_bathroom", BASKET),
    ("windows", CLOSET),
    ("scrubber_filter", "oxygen_scrubber"),
    ("tank_check", "water_recycler"),
    ("power_check", "power_panel"),
];

pub const CHORE_STOPS: [(&str, &[(&str, bool)]); 9] = [
    ("wipe_table", &[(SINK, false), ("dining_table", false), (SINK, false)]),
    ("laundry", &[(BASKET, false), ("washing_machine", false)]),
    ("trash", &[(BIN, false), (CHUTE, false), (BIN, false)]),
    ("sweep", &[(CLOSET, false), ("dining_table", false), (CLOSET, false)]),
    ("dust", &[(CLOSET, false), ("bookshelf", false), (CLOSET, false)]),
    ("mop", &[(CLOSET, false), ("kitchen_island", false), (CLOSET, false)]),
    ("clean_bathroom", &[(BASKET, false), ("shower", false), (BASKET, false)]),
    ("windows", &[(CLOSET, false), ("glass_wall", false), (CLOSET, false)]),
    ("make_bed", &[("bed", false), ("bed", true)]),
];

pub fn chore(id: &str) -> Option<&'static Chore> {
    CHORES.iter().find(|c| c.id == id)
}

const _: () = {
    let mut n = 0;
    while n < CHORES.len() {
        let c = &CHORES[n];
        assert!(c.stage_ms[0] < c.stage_ms[1] && !c.rooms.is_empty());
        assert!(c.stage_piles[0] <= c.stage_piles[1]);
        match c.comes {
            Comes::After { events, every } => assert!(every > 0 && !events.is_empty()),
            Comes::Every(ms) => assert!(ms > 0 && c.stage_piles[1] == 0 && c.stage_ms[1] <= 2 * ms),
        }
        n += 1;
    }
    assert!(FRESH_MS < HOURS_FROM_MS && HOURS_FROM_MS < DAYS_FROM_MS && STAGES == 3);
    assert!(REMIND_STAGE > 1 && REMIND_STAGE <= STAGES && AUTO_ROBOT_MS.is_multiple_of(HOUR_MS) && AUTO_TOLD_MS >= AUTO_ROBOT_MS);
    let mut n = 0;
    while n < CHORE_MS.len() {
        assert!(CHORE_MS[n].1 <= MINUTE_MS && CHORE_MS[n].1 > MIN_SLICE_MS);
        n += 1;
    }
};
