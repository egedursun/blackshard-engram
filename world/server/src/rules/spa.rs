pub const ROOM: &str = "spa";

pub const POOL: &str = "swimming_pool";
pub const LOUNGER: &str = "pool_lounger";
pub const SAUNA_ROOM: &str = "sauna";
pub const STEAM_ROOM: &str = "steam_room";
pub const TUB: &str = "jacuzzi";
pub const TABLE: &str = "massage_table";
pub const CHAIR_SEAT: &str = "massage_chair";
pub const CABIN: &str = "changing_cabin";
pub const CABIN_MOVE: &str = "wardrobe.cabin";
pub const DRESSING_CABIN: &str = "wardrobe.cabin_dressing";
pub const RESTYLING_CABIN: &str = "wardrobe.cabin_restyling";

pub const SWIM: &str = "swim";
pub const POOLSIDE: &str = "poolside";
pub const SAUNA: &str = "sauna";
pub const STEAM: &str = "steam_room";
pub const JACUZZI: &str = "jacuzzi";
pub const MASSAGE: &str = "massage";
pub const KINDS: [&str; 6] = [SWIM, POOLSIDE, SAUNA, STEAM, JACUZZI, MASSAGE];

pub const ROBOT: &str = "robot";
pub const CHAIR: &str = "chair";
pub const ROBOT_MOVE: &str = "massage.robot";
pub const CHAIR_MOVE: &str = "massage.chair";
pub const ALONE: &str = "massage.alone";

pub const SPANS_MIN: [(&str, u64, u64); 6] = [
    (SWIM, 8, 15),
    (POOLSIDE, 10, 20),
    (SAUNA, 8, 12),
    (STEAM, 8, 12),
    (JACUZZI, 10, 15),
    (MASSAGE, 10, 20),
];

pub const fn base_min(kind: usize) -> u64 {
    (SPANS_MIN[kind].1 + SPANS_MIN[kind].2) / 2
}

pub fn is_kind(name: &str) -> bool {
    KINDS.contains(&name)
}

pub const WATER: [&str; 2] = [SWIM, JACUZZI];

pub fn in_water(name: &str) -> bool {
    WATER.contains(&name)
}

pub const SUIT: &str = "swimsuit";
pub const SWIM_TOP: &str = "swim_shirt";
pub const SWIM_BOTTOM: &str = "swim_shorts";
pub const SWIMWEAR: [&str; 3] = [SUIT, SWIM_TOP, SWIM_BOTTOM];

pub fn is_swimwear(piece: &str) -> bool {
    SWIMWEAR.contains(&piece)
}
