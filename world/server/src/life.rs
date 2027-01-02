use crate::choices;
use crate::layout::{house, point, Item};
use crate::needs::{self, COUNT};
use crate::path::distance;
use crate::protocol::Point;
use crate::rules::chores::{CHORE_ITEMS, CHORE_MS, CHORE_STOPS};
use crate::rules::music::TRACK_KEY;
use crate::rules::{games, Rules, FACIAL_HAIR_KINDS, LEISURE_MS, LEISURE_SPAN_MS, LIFE_MS, NAP_SEATS, NONE_AFFECTED, RULES};
use crate::text::{left_half, life_words, music_words, named_of, nap_place, phrase_of, LifeWords};

pub const CRYO_IN: &str = "cryo_in";
pub const CRYO_OUT: &str = "cryo_out";
pub const EXERCISE: &str = "exercise";
pub const MUSIC: &str = "listen_music";
pub const NAP: &str = "nap";
pub const READ: &str = "read";
pub const SLEEP: &str = "sleep";
pub const BAR: &str = "bar";
pub const TV: &str = "tv";
pub const WARDROBE: &str = "wardrobe";

pub const LIFE: [(&str, &str, &str, bool); 7] = [
    ("eat", "hunger", "synthesizer_food", false),
    ("drink", "thirst", "synthesizer_food", true),
    ("sleep", "sleep", "bed", false),
    ("shower", "hygiene", "shower", true),
    ("brush", "oral", "washbasin", true),
    ("toilet", "toilet", "toilet", true),
    ("exercise", "movement", "", false),
];

pub const EXERCISES: [(&str, &str); 10] = [
    ("pull_up", "pull_up_bar"),
    ("weights", "weight_bench"),
    ("jump_rope", "jump_rope"),
    ("punch_bag", "punch_bag"),
    ("treadmill", "treadmill"),
    ("park_run", "park_track"),
    ("park_pull_up", "park_pull_up_bar"),
    ("park_dips", "park_parallel_bars"),
    ("park_stretch", "park_stretch"),
    ("plaj_swim", "plaj_lane"),
];

pub const LEISURE: [(&str, &str); 116] = [
    ("coffee", "coffee_machine"),
    ("snack", "fridge"),
    ("fruit", "kitchen_island"),
    ("lounge", "sofa"),
    ("spin", "swivel_chair"),
    ("puzzle", "coffee_table"),
    ("listen_music", "music_player"),
    ("stargaze", "glass_wall"),
    ("plants", "plant_wall"),
    ("handheld", "armchair"),
    ("read", "bookshelf"),
    ("wine", "wine_corner"),
    ("bar", "bar_counter"),
    ("wardrobe", "wardrobe"),
    ("mirror", "mirror"),
    ("aquarium", "aquarium"),
    ("swing", "hanging_chair"),
    ("telescope", "telescope"),
    ("chess", "chess_table"),
    ("planet", "planet_model"),
    ("gallery", "gallery"),
    ("garden", "garden_bench"),
    ("water_wall", "water_wall"),
    ("showcase", "showcase"),
    ("view_sculpture", "sculpture"),
    ("window_seat", "window_seat"),
    ("bench", "bench"),
    ("console", "console"),
    ("planter", "planter"),
    ("tv", "tv"),
    ("guitar", "guitar"),
    ("violin", "violin"),
    ("piano", "piano"),
    ("harp", "harp"),
    ("flute", "flute"),
    ("cigarette", "ashtray_stand"),
    ("cigar", "cigar_chair"),
    ("tea", "samovar"),
    ("turkish_coffee", "sand_stove"),
    ("ice_cream", "ice_cream_counter"),
    ("face_wash", "washbasin"),
    ("shave", "washbasin"),
    ("beard_trim", "washbasin"),
    ("hair_comb", "washbasin"),
    ("hair_dry", "washbasin"),
    ("face_mask", "washbasin"),
    ("cream", "washbasin"),
    ("makeup", "vanity"),
    ("nail_clip", "vanity"),
    ("nail_polish", "vanity"),
    ("perfume", "vanity"),
    ("video_game", "game_console"),
    ("pool", "pool_table"),
    ("darts", "dartboard"),
    ("foosball", "foosball_table"),
    ("table_tennis", "ping_pong_table"),
    ("arcade", "arcade_cabinet"),
    ("pinball", "pinball_machine"),
    ("go", "go_table"),
    ("knitting", "craft_table"),
    ("sewing", "craft_table"),
    ("jewellery", "craft_table"),
    ("calligraphy", "craft_table"),
    ("origami", "craft_table"),
    ("pottery", "pottery_wheel"),
    ("scale_model", "workbench"),
    ("wood_carving", "workbench"),
    ("painting", "easel"),
    ("run_model_train", "train_table"),
    ("jigsaw", "puzzle_table"),
    ("block_building", "puzzle_table"),
    ("juggling", "juggling_spot"),
    ("yoga", "yoga_mat"),
    ("meditation", "meditation_cushion"),
    ("film", "cinema_seat"),
    ("series", "cinema_seat"),
    ("documentary", "cinema_seat"),
    ("popcorn", "popcorn_machine"),
    ("water_plants", "plant_bed"),
    ("prune", "plant_bed"),
    ("sow", "plant_bed"),
    ("repot", "plant_bed"),
    ("harvest", "plant_bed"),
    ("pick_flowers", "plant_bed"),
    ("gauges", "control_console"),
    ("plant_walk", "water_recycler"),
    ("dance", "dance_mark"),
    ("dance_practice", "ballet_barre"),
    ("karaoke", "karaoke_stage"),
    ("swim", "swimming_pool"),
    ("poolside", "pool_lounger"),
    ("sauna", "sauna"),
    ("steam_room", "steam_room"),
    ("jacuzzi", "jacuzzi"),
    ("massage", "massage_table"),
    ("park_walk", "park_trail"),
    ("park_bench", "park_bench"),
    ("park_lawn", "park_lawn"),
    ("park_sketch", "park_bench"),
    ("park_yoga", "park_mat"),
    ("park_meditation", "park_mat"),
    ("park_listen_music", "park_bench"),
    ("park_pond", "park_jetty"),
    // The gallery, named in galeri.rs: only the gallery has these copies, so they always happen there.
    ("galeri_view_artwork", "galeri_artwork"),
    ("galeri_view_own_drawing", "galeri_drawing"),
    ("galeri_view_sculpture", "galeri_sculpture"),
    ("galeri_sit_bench", "galeri_bench"),
    ("galeri_sit_pool", "galeri_pool_seat"),
    // The beach, named in plaj.rs: only the beach has these copies, so they always happen there.
    ("plaj_sunbathe", "plaj_lounger"),
    ("plaj_towel", "plaj_towel"),
    ("plaj_sandcastle", "plaj_sandcastle"),
    ("plaj_sunset", "plaj_sunset_bench"),
    ("plaj_skip", "plaj_skip"),
    // The camp: marshmallows and the guitar at a chair by the fire, and the hammock; kamp.rs names them the same.
    ("kamp_marshmallow", "kamp_chair"),
    ("kamp_guitar", "kamp_chair"),
    ("kamp_hammock", "kamp_hammock"),
];

pub const ASKED: [(&str, &str); 1] = [(NAP, NAP_SEATS[0])];

pub const BOARD_GAME: &str = "board_game";
pub const DARTS_GAME: &str = "darts_game";
pub const POOL_GAME: &str = "pool_game";
pub const BOWLING_GAME: &str = "bowling_game";
pub const ARCHERY_GAME: &str = "archery_game";
pub const GO_GAME: &str = "go_game";
pub const NEVER_GAME: &str = "never_game";
pub const NEVER_ITEM: &str = "bar_counter";
pub const NEVER_ROOM: &str = "bar";
pub const PONG_GAME: &str = "pong_game";
pub const PONG_ITEM: &str = "beer_pong_table";

pub const STAGED: [(&str, &str); 8] = [
    (BOARD_GAME, "chess_table"),
    (GO_GAME, "go_table"),
    (DARTS_GAME, "dartboard"),
    (POOL_GAME, "pool_table"),
    (BOWLING_GAME, "bowling_lane"),
    (ARCHERY_GAME, "bow_rack"),
    (NEVER_GAME, NEVER_ITEM),
    (PONG_GAME, PONG_ITEM),
];

pub const STAGED_GAMES: [(&str, &str); 5] = [
    ("darts", DARTS_GAME),
    ("pool", POOL_GAME),
    ("bowling", BOWLING_GAME),
    ("archery", ARCHERY_GAME),
    ("beer_pong", PONG_GAME),
];

pub const STAGED_BOARDS: [(&str, &str); 2] = [("go", GO_GAME), ("never_have_i_ever", NEVER_GAME)];

pub fn staged_for(game: &str) -> &'static str {
    STAGED_GAMES
        .iter()
        .chain(STAGED_BOARDS.iter())
        .find(|(g, _)| *g == game)
        .map(|(_, a)| *a)
        .unwrap_or(BOARD_GAME)
}

pub fn skill_staged(game: &str) -> bool {
    STAGED_GAMES.iter().any(|(g, _)| *g == game)
}

pub fn is_staged(name: &str) -> bool {
    STAGED.iter().any(|(k, _)| *k == name)
}

pub const STOPS: [(&str, &[(&str, bool)]); 21] = [
    (
        crate::rules::music::RECORD_MOVE,
        &[
            (crate::rules::music::RECORD, false),
            (crate::rules::music::CHAIR, false),
            (crate::rules::music::RECORD, false),
        ],
    ),
    ("eat", &[("synthesizer_food", false), ("dining_table", false)]),
    ("read", &[("bookshelf", false), ("armchair", false), ("bookshelf", false)]),
    ("read.bed", &[("bed", true)]),
    ("wine", &[("wine_corner", false), ("wine_corner", true)]),
    (
        "bar",
        &[
            ("bar_counter", false),
            ("bar_counter", true),
            ("bar_counter", true),
            ("bar_counter", true),
            ("bar_counter", true),
            ("bar_counter", true),
        ],
    ),
    ("chess", &[("chess_table", false), ("chess_table", true)]),
    // Never have I ever: the engram goes straight to the guests' side of the counter, where its stool is.
    (NEVER_GAME, &[("bar_counter", true)]),
    ("tea", &[("samovar", false), ("samovar", true), ("samovar", false)]),
    ("turkish_coffee", &[("sand_stove", false), ("sand_stove", true), ("sand_stove", false)]),
    ("ice_cream", &[("ice_cream_counter", false), ("ice_cream_counter", true)]),
    (
        "plant_walk",
        &[
            ("water_recycler", false),
            ("oxygen_scrubber", false),
            ("battery_bank", false),
            ("power_panel", false),
            ("water_recycler", false),
        ],
    ),
    ("dance_practice", &[("ballet_barre", false), ("dance_mark", false)]),
    // The park: a book or a sketchbook from the book-exchange shelf and back, a mat from the rack and back.
    (
        "read.park_bench",
        &[("park_book_shelf", false), ("park_bench", false), ("park_book_shelf", false)],
    ),
    (
        "read.park_lawn",
        &[("park_book_shelf", false), ("park_lawn", false), ("park_book_shelf", false)],
    ),
    ("park_sketch", &[("park_book_shelf", false), ("park_bench", false), ("park_book_shelf", false)]),
    ("park_yoga", &[("park_mat_rack", false), ("park_mat", false), ("park_mat_rack", false)]),
    ("park_meditation", &[("park_mat_rack", false), ("park_mat", false), ("park_mat_rack", false)]),
    // The beach: a book from the buffet's shelf, a towel from the towel shelf, a bucket and spade from the rack, and
    // each taken back where it came from.
    (
        "read.plaj_lounger",
        &[("plaj_book_shelf", false), ("plaj_lounger", false), ("plaj_book_shelf", false)],
    ),
    ("plaj_towel", &[("plaj_towel_shelf", false), ("plaj_towel", false), ("plaj_towel_shelf", false)]),
    (
        "plaj_sandcastle",
        &[("plaj_toy_rack", false), ("plaj_sandcastle", false), ("plaj_toy_rack", false)],
    ),
];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Class {
    Need(usize),
    Leisure,
    Chore,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Kind {
    pub name: &'static str,
    pub class: Class,
    pub item: &'static str,
    pub short: bool,
}

pub fn kinds() -> impl Iterator<Item = Kind> {
    let life = LIFE.iter().map(|(name, need, item, short)| Kind {
        name,
        class: Class::Need(needs::index(need).unwrap_or(0)),
        item,
        short: *short,
    });
    let leisure = LEISURE.iter().map(|(name, item)| Kind {
        name,
        class: Class::Leisure,
        item,
        short: false,
    });
    let asked = ASKED.iter().map(|(name, item)| Kind {
        name,
        class: Class::Leisure,
        item,
        short: false,
    });
    let staged = STAGED.iter().map(|(name, item)| Kind {
        name,
        class: Class::Leisure,
        item,
        short: false,
    });
    let chores = CHORE_ITEMS.iter().map(|(name, item)| Kind {
        name,
        class: Class::Chore,
        item,
        short: false,
    });
    life.chain(leisure).chain(asked).chain(staged).chain(chores)
}

/// Kinds renamed so their ids say what the engram does there, not what it might make: the gallery's pastimes look and
/// sit, they make no painting or drawing, the park's headphones and the house's music system are listened to, the
/// corridor's sculpture is looked at and the model train is run. An old id still reads as its new
/// one in a live call, and migration 31 (db.rs `SCHEMA_RENAMED_KINDS`) moves stored rows to the new id.
pub const RENAMED: [(&str, &str); 9] = [
    ("galeri_painting", "galeri_view_artwork"),
    ("galeri_drawing", "galeri_view_own_drawing"),
    ("galeri_sculpture", "galeri_view_sculpture"),
    ("galeri_bench", "galeri_sit_bench"),
    ("galeri_pool", "galeri_sit_pool"),
    ("park_music", "park_listen_music"),
    ("sculpture", "view_sculpture"),
    ("music", "listen_music"),
    ("model_train", "run_model_train"),
];

/// The current id of a kind asked for by an id it had before.
pub fn renamed(old: &str) -> Option<&'static str> {
    RENAMED.iter().find(|(o, _)| *o == old).map(|(_, n)| *n)
}

pub fn kind(name: &str) -> Option<Kind> {
    kinds().find(|k| k.name == name)
}

pub fn table_of(name: &str) -> &'static str {
    if LIFE.iter().any(|(k, _, _, _)| *k == name) {
        "need"
    } else if LEISURE.iter().any(|(k, _)| *k == name) {
        "pastime"
    } else if ASKED.iter().any(|(k, _)| *k == name) {
        "asked"
    } else if is_staged(name) {
        "staged"
    } else {
        "chore"
    }
}

pub fn variants(name: &str) -> Vec<Option<&'static str>> {
    let mut all: Vec<Option<&'static str>> = vec![None];
    all.extend(choices::ids(name).into_iter().map(Some));
    if name == EXERCISE {
        all.extend(EXERCISES.iter().map(|(v, _)| Some(*v)));
    }
    if name == NAP {
        all.extend(NAP_SEATS.iter().map(|s| Some(*s)));
    }
    if name == READ {
        all.extend(crate::rules::books::SPOTS.iter().map(|s| Some(*s)));
    }
    if crate::games::is_duel(name) {
        all.push(Some(games::DUEL));
    }
    if name == crate::rules::spa::MASSAGE {
        all.push(Some(crate::rules::spa::CHAIR));
    }
    if name == crate::kamp::MARSHMALLOW || name == crate::kamp::GUITAR {
        all.push(Some(crate::kamp::LIGHT));
    }
    if name == choices::EAT {
        all.push(Some(crate::kamp::TROUT));
    }
    if crate::greenhouse::is_kind(name) {
        all.extend(crate::greenhouse::ids(name).into_iter().map(Some));
    }
    all
}

pub fn moves(name: &str) -> Vec<String> {
    let mut all: Vec<String> = Vec::new();
    let mut every = variants(name);
    for v in crate::park::park_variants(name) {
        if !every.contains(&Some(v)) {
            every.push(Some(v));
        }
    }
    for variant in every {
        for copy in spots_of(name, variant) {
            let id = act_anim(name, variant, Some(copy));
            if crate::anims::get(&id).is_some() && !all.contains(&id) {
                all.push(id);
            }
        }
    }
    // Outside the house a board game is played on the tablet at a station seat (body/tablet.rs).
    if crate::body::tablet::board_on_tablet(name) {
        for seat in crate::body::tablet::GAME_SEATS {
            let id = format!("{}.{seat}", crate::body::tablet::SEAT_MOVE);
            if crate::anims::get(&id).is_some() && !all.contains(&id) {
                all.push(id);
            }
        }
    }
    all
}

#[derive(serde::Serialize)]
struct KindRow {
    name: &'static str,
    table: &'static str,
    item: &'static str,
    moves: Vec<String>,
}

#[derive(serde::Serialize)]
struct KindTable {
    kinds: Vec<KindRow>,
    pastimes: usize,
}

pub fn export(dir: &std::path::Path) -> Result<(), String> {
    let kinds = kinds()
        .map(|k| KindRow {
            name: k.name,
            table: table_of(k.name),
            item: k.item,
            moves: moves(k.name),
        })
        .collect();
    let text = serde_json::to_string_pretty(&KindTable {
        kinds,
        pastimes: LEISURE.len() + ASKED.len(),
    })
    .map_err(|e| e.to_string())?;
    std::fs::write(dir.join("kinds.json"), format!("{text}\n")).map_err(|e| e.to_string())
}

pub fn affects(name: &str) -> &'static str {
    match kind(name).map(|k| k.class) {
        Some(Class::Need(n)) => needs::KEYS[n],
        _ => NONE_AFFECTED,
    }
}

pub fn is_leisure(name: &str) -> bool {
    kind(name).is_some_and(|k| k.class == Class::Leisure)
}

pub fn is_chore(name: &str) -> bool {
    kind(name).is_some_and(|k| k.class == Class::Chore)
}

pub fn plays_music(name: &str) -> bool {
    name == MUSIC || name == crate::park::MUSIC || crate::dance::is_kind(name)
}

pub fn variant_key(name: &str) -> &'static str {
    if plays_music(name) {
        TRACK_KEY
    } else if name == crate::rules::karaoke::KARAOKE {
        crate::rules::karaoke::SONG_KEY
    } else if crate::hobby::makes(name) {
        crate::rules::hobby::WORK_KEY
    } else if crate::greenhouse::is_kind(name) {
        crate::rules::greenhouse::PLANT_KEY
    } else {
        choices::key(name).unwrap_or(EXERCISE)
    }
}

pub fn music_pick(asked: Option<&str>, seed: i64) -> Option<&'static str> {
    if let Some(t) = asked.and_then(crate::music::track) {
        return Some(t.id.as_str());
    }
    let pool: Vec<&'static crate::music::Track> = match asked.and_then(crate::music::genre) {
        Some(g) => crate::music::of_genre(g),
        None => crate::music::player().collect(),
    };
    let n = pool.len();
    (n > 0).then(|| pool[(seed.unsigned_abs() as usize).wrapping_mul(2_654_435_761) % n].id.as_str())
}

pub fn item_of(name: &str, variant: Option<&str>) -> Option<&'static str> {
    if let Some(item) = variant.and_then(|v| choices::item_of(name, v)) {
        return Some(item);
    }
    if name == EXERCISE {
        return None;
    }
    if name == crate::rules::spa::MASSAGE && variant == Some(crate::rules::spa::CHAIR) {
        return Some(crate::rules::spa::CHAIR_SEAT);
    }
    if name == NAP {
        return variant.and_then(|v| NAP_SEATS.iter().copied().find(|s| *s == v)).or(Some(NAP_SEATS[0]));
    }
    if name == READ {
        if let Some(spot) = read_spot(variant) {
            return Some(spot);
        }
    }
    kind(name).map(|k| k.item)
}

pub fn read_spot(variant: Option<&str>) -> Option<&'static str> {
    variant.and_then(|v| crate::rules::books::SPOTS.iter().copied().find(|s| *s == v))
}

pub fn anim_of(name: &str, variant: Option<&str>) -> String {
    match variant {
        Some(v) if name == NAP || choices::moves(name, v) => format!("{name}.{v}"),
        Some(v) if name == READ && read_spot(Some(v)).is_some_and(|s| s != crate::rules::books::SHELF) => format!("{name}.{v}"),
        Some(games::DUEL) if crate::games::is_duel(name) => format!("{name}.{}", games::DUEL),
        Some(crate::rules::spa::CHAIR) if name == crate::rules::spa::MASSAGE => crate::rules::spa::CHAIR_MOVE.to_string(),
        _ => name.to_string(),
    }
}

pub fn robot_anim(name: &str) -> String {
    format!("{name}.{}", games::ROBOT_SIDE)
}

pub fn base_ms(name: &str) -> u64 {
    if name == NAP {
        return RULES.nap_minutes * 60 * 1000;
    }
    if is_staged(name) {
        return crate::rules::minigames::STAGE_MS;
    }
    LIFE_MS
        .iter()
        .chain(LEISURE_MS.iter())
        .chain(CHORE_MS.iter())
        .find(|(k, _)| *k == name)
        .map(|(_, ms)| *ms)
        .unwrap_or(0)
}

/// The gain a paced need activity cut after it started keeps out of its whole planned gain
/// (`whole`): a sleep keeps what it had slept (`ran`), at least `SLEEP_CUT_FLOOR` of the
/// whole; a workout keeps the whole, as a started need activity counts in full.
pub fn cut_gain(name: &str, ran: f64, whole: f64) -> f64 {
    let whole = whole.max(0.0);
    if name != SLEEP {
        return whole;
    }
    ran.max(whole * crate::rules::SLEEP_CUT_FLOOR).min(whole).max(0.0)
}

pub fn gain_ms(name: &str, rules: &Rules) -> Option<u64> {
    match name {
        SLEEP => Some(rules.sleep_full_ms),
        EXERCISE => Some(rules.exercise_full_ms),
        _ => None,
    }
}

pub fn minutes_range(name: &str, rules: &Rules) -> Option<(u64, u64)> {
    match name {
        SLEEP => Some((rules.minutes_min, rules.sleep_minutes_max)),
        EXERCISE => Some((rules.minutes_min, rules.exercise_minutes_max)),
        NAP => Some((rules.nap_minutes_min, rules.nap_minutes_max)),
        _ if crate::games::is_game(name) => Some((games::MINUTES_MIN, games::MINUTES_MAX)),
        _ if crate::hobby::is_hobby(name) => Some((crate::rules::hobby::MINUTES_MIN, crate::rules::hobby::MINUTES_MAX)),
        _ if crate::greenhouse::is_kind(name) => Some((crate::rules::greenhouse::MINUTES_MIN, crate::rules::greenhouse::MINUTES_MAX)),
        _ if crate::dance::is_kind(name) => Some((crate::rules::dance::MINUTES_MIN, crate::rules::dance::MINUTES_MAX)),
        _ => None,
    }
}

pub fn span_ms(name: &str) -> Option<(u64, u64)> {
    LEISURE_SPAN_MS.iter().find(|(k, _, _)| *k == name).map(|(_, from, to)| (*from, *to))
}

pub fn spanned_ms(name: &str, roll: usize) -> Option<u64> {
    span_ms(name).map(|(from, to)| from + (roll as u64 % ((to - from) / 1000 + 1)) * 1000)
}

pub fn planned_ms(name: &str, minutes: Option<u64>, rules: &Rules) -> u64 {
    match (minutes_range(name, rules), minutes) {
        (Some(_), Some(m)) => m * 60 * 1000,
        _ => base_ms(name),
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct LifeSettings {
    pub decay_ms: [u64; COUNT],
    pub forced_below: u64,
    pub leisure: bool,
    pub gap_min_ms: u64,
    pub gap_max_ms: u64,
}

impl LifeSettings {
    pub fn defaults(rules: &Rules) -> LifeSettings {
        LifeSettings {
            decay_ms: needs::default_decay(),
            forced_below: rules.forced_below,
            leisure: true,
            gap_min_ms: rules.leisure_gap_min_ms,
            gap_max_ms: rules.leisure_gap_max_ms,
        }
    }
}

impl Default for LifeSettings {
    fn default() -> Self {
        LifeSettings::defaults(&crate::rules::RULES)
    }
}

pub fn random_below(n: usize) -> usize {
    if n == 0 {
        return 0;
    }
    (uuid::Uuid::new_v4().as_u128() % n as u128) as usize
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Seeded(pub u64);

impl Seeded {
    pub fn new(seed: u64, world: i64) -> Seeded {
        Seeded(seed ^ (world as u64).wrapping_mul(0x2545_f491_4f6c_dd1d))
    }

    pub fn slot(seed: u64, world: i64, slot: i64) -> Seeded {
        Seeded::new(seed ^ (slot as u64).wrapping_mul(0xd6e8_feb8_6659_fd93), world)
    }

    pub fn roll(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        z ^ (z >> 31)
    }

    pub fn below(&mut self, n: usize) -> usize {
        if n == 0 {
            return 0;
        }
        (self.roll() % n as u64) as usize
    }

    pub fn weighted<T: Copy>(&mut self, choices: &[(T, u64)]) -> Option<T> {
        let total: u64 = choices.iter().map(|(_, w)| *w).sum();
        if total == 0 {
            return None;
        }
        let mut roll = self.roll() % total;
        for (choice, weight) in choices {
            if roll < *weight {
                return Some(*choice);
            }
            roll -= weight;
        }
        None
    }
}

pub fn day_part(hour: u32) -> usize {
    crate::rules::DAY_PARTS.iter().position(|(from, to)| hour >= *from && hour < *to).unwrap_or(0)
}

pub fn leisure_weight(name: &str, hour: u32) -> u64 {
    crate::rules::LEISURE_WEIGHTS
        .iter()
        .find(|(k, _)| *k == name)
        .map(|(_, w)| u64::from(w[day_part(hour)]))
        .unwrap_or(1)
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Recent {
    pub kinds: std::collections::VecDeque<&'static str>,
    pub spots: std::collections::VecDeque<String>,
    pub rooms: std::collections::VecDeque<String>,
    /// A short outing the engine chose (DISARI.md "Kim karar verir"): the station venue it went out to and how many
    /// more of its own pastimes it stays for before the usual pick takes it elsewhere, home in practice.
    pub outing: Option<(String, usize)>,
}

impl Recent {
    pub fn push(&mut self, kind: &'static str, spot: &Item, rules: &Rules) {
        fn keep<T>(list: &mut std::collections::VecDeque<T>, item: T, most: usize) {
            list.push_back(item);
            while list.len() > most {
                list.pop_front();
            }
        }
        keep(&mut self.kinds, kind, rules.leisure_repeat_window);
        keep(&mut self.spots, spot.id.clone(), rules.leisure_spot_window);
        if self.rooms.back() != Some(&spot.room) {
            keep(&mut self.rooms, spot.room.clone(), rules.leisure_rooms_window);
        }
    }
}

pub fn offered(name: &str, bearded: bool) -> bool {
    bearded || !FACIAL_HAIR_KINDS.contains(&name)
}

pub fn is_long(name: &str, rules: &Rules) -> bool {
    base_ms(name) > rules.leisure_long_ms
}

/// The venue an outing keeps the engine's picks in: while it lasts and the engram is still there.
pub fn outing_room(recent: &Recent, here: Option<Point>) -> Option<&str> {
    let (room, left) = recent.outing.as_ref()?;
    (*left > 0 && here.is_some_and(|p| crate::here::region(p) == room.as_str())).then_some(room.as_str())
}

#[allow(clippy::too_many_arguments)]
pub fn pick_pastime(
    rng: &mut Seeded,
    recent: &Recent,
    hour: u32,
    bearded: bool,
    rules: &Rules,
    here: Option<Point>,
    long_ok: bool,
    sings: bool,
) -> Option<(&'static str, &'static Item)> {
    let choices = pastime_choices(rng, recent, hour, bearded, rules, here, long_ok, sings);
    rng.weighted(&choices)
}

/// The engine's weighted pastime choices at an hour: each offered pastime with one of its copies (drawn from `rng`)
/// and its weight, after the same-room rule. `pick_pastime` draws from exactly these.
#[allow(clippy::too_many_arguments)]
pub fn pastime_choices(
    rng: &mut Seeded,
    recent: &Recent,
    hour: u32,
    bearded: bool,
    rules: &Rules,
    here: Option<Point>,
    long_ok: bool,
    sings: bool,
) -> Vec<((&'static str, &'static Item), u64)> {
    let stay = outing_room(recent, here);
    let mut choices: Vec<((&'static str, &'static Item), u64)> = Vec::new();
    for (name, item) in LEISURE.iter() {
        if recent.kinds.contains(name) || !offered(name, bearded) || (!long_ok && is_long(name, rules)) || (*name == crate::rules::karaoke::KARAOKE && !sings) {
            continue;
        }
        let base = leisure_weight(name, hour);
        let spots: Vec<&'static Item> = copies(item)
            .into_iter()
            .filter(|c| {
                !recent.spots.contains(&c.id) && crate::greenhouse::tends_at(name, c) && crate::kamp::usable(name, c) && stay.is_none_or(|r| c.room == r)
            })
            .collect();
        if spots.is_empty() || base == 0 {
            continue;
        }
        let spot = spots[rng.below(spots.len())];
        let room = if stay.is_some() {
            1000
        } else if recent.rooms.back() == Some(&spot.room) {
            rules.leisure_same_room_permille
        } else if recent.rooms.contains(&spot.room) {
            rules.leisure_recent_room_permille
        } else {
            1000
        };
        let near = here.map_or(1000, |p| {
            let away = (distance(p, point(spot.stand)) * 1000.0).round() as u64;
            rules.leisure_near_mm * 1000 / (rules.leisure_near_mm + away)
        });
        choices.push(((*name, spot), base * room * near));
    }
    let elsewhere = choices.iter().any(|((_, spot), _)| recent.rooms.back() != Some(&spot.room));
    if elsewhere && stay.is_none() {
        choices.retain(|((_, spot), _)| recent.rooms.back() != Some(&spot.room));
    }
    choices
}

pub fn pick_leisure(last: Option<&str>, roll: usize, bearded: bool, long_ok: bool, sings: bool) -> &'static str {
    let choices: Vec<&'static str> = LEISURE
        .iter()
        .map(|(k, _)| *k)
        .filter(|k| Some(*k) != last && offered(k, bearded) && (long_ok || !is_long(k, &RULES)) && (sings || *k != crate::rules::karaoke::KARAOKE))
        .collect();
    choices[roll % choices.len()]
}

pub fn spots_of(name: &str, variant: Option<&str>) -> Vec<&'static Item> {
    if name == MUSIC {
        return crate::rules::music::SPOTS.iter().flat_map(|kind| copies(kind)).collect();
    }
    if name == WARDROBE {
        return [WARDROBE, crate::rules::spa::CABIN].iter().flat_map(|kind| copies(kind)).collect();
    }
    if name == crate::park::MUSIC {
        return crate::park::SEATS.iter().flat_map(|kind| copies(kind)).collect();
    }
    // Never have I ever is the house bar's game: the karaoke bar's counter is not its place.
    if name == NEVER_GAME {
        return copies(NEVER_ITEM).into_iter().filter(|c| c.room == NEVER_ROOM).collect();
    }
    if name == NAP && variant.is_none() {
        return NAP_SEATS.iter().flat_map(|kind| copies(kind)).collect();
    }
    if name == READ && read_spot(variant).is_none() {
        return crate::rules::books::SPOTS.iter().flat_map(|kind| copies(kind)).collect();
    }
    if let Some(station) = variant.filter(|_| crate::greenhouse::is_kind(name)).and_then(crate::greenhouse::item_of) {
        return house().item(station).into_iter().collect();
    }
    let mut out = item_of(name, variant).map(copies).unwrap_or_default();
    if crate::cooking::is_meal(name) && variant.is_none_or(crate::rules::cooking::on_menu) {
        out.extend(crate::cooking::stove());
    }
    if crate::kafe::serves(name) && variant.is_none_or(|v| choices::named(name, v).is_some()) {
        out.extend(crate::kafe::seats_for(name));
    }
    if variant == Some(crate::kamp::TROUT) {
        out.clear();
    }
    out.extend(crate::kamp::served_spots(name, variant));
    out.extend(crate::park::served_spots(name, variant));
    out.extend(crate::plaj::served_spots(name, variant));
    out
}

pub fn default_spots(name: &str, variant: Option<&str>) -> Vec<&'static Item> {
    let all = spots_of(name, variant);
    if crate::cooking::is_meal(name) {
        all.into_iter().filter(|c| !crate::cooking::at_studio(c)).collect()
    } else if name == WARDROBE {
        all.into_iter().filter(|c| c.item != crate::rules::spa::CABIN).collect()
    } else {
        all
    }
}

pub fn places(name: &str) -> Vec<&'static str> {
    let mut items: Vec<&'static str> = Vec::new();
    let mut rooms: Vec<&'static str> = Vec::new();
    for c in spots_of(name, None) {
        if !items.contains(&c.item.as_str()) {
            items.push(c.item.as_str());
        }
        if !rooms.contains(&c.room.as_str()) {
            rooms.push(c.room.as_str());
        }
    }
    let mut out = Vec::new();
    if items.len() > 1 {
        out.extend(items);
    }
    if rooms.len() > 1 {
        out.extend(rooms);
    }
    out
}

pub fn all_places() -> Vec<&'static str> {
    let mut out: Vec<&'static str> = Vec::new();
    for k in kinds() {
        for p in places(k.name) {
            if !out.contains(&p) {
                out.push(p);
            }
        }
    }
    out
}

pub fn at_place(name: &str, variant: Option<&str>, place: &str) -> Vec<&'static Item> {
    let variant = if name == NAP || name == READ { None } else { variant };
    spots_of(name, variant).into_iter().filter(|c| c.item == place || c.room == place).collect()
}

pub fn copies(item: &str) -> Vec<&'static Item> {
    let h = house();
    h.raw.items.iter().chain(h.outdoor.items.iter()).filter(|i| i.item == item).collect()
}

pub fn act_anim(name: &str, variant: Option<&str>, copy: Option<&Item>) -> String {
    if let Some(m) = crate::body::tablet::seat_move(name, copy) {
        return m;
    }
    if let Some(m) = crate::kamp::move_of(name, variant, copy) {
        return m;
    }
    if let Some(m) = crate::kafe::move_of(name, variant, copy) {
        return m;
    }
    if let Some(m) = crate::park::move_of(name, variant, copy).or_else(|| crate::park::seat_move(name, copy)) {
        return m;
    }
    if let Some(m) = crate::plaj::move_of(name, variant, copy) {
        return m;
    }
    if name == MUSIC && copy.is_some_and(|c| c.item == crate::rules::music::RECORD) {
        return crate::rules::music::RECORD_MOVE.to_string();
    }
    if name == MUSIC && copy.is_some_and(|c| c.item == crate::rules::karaoke::JUKEBOX) {
        return crate::rules::music::JUKEBOX_MOVE.to_string();
    }
    if crate::cooking::is_meal(name) && crate::cooking::studio_copy(copy) {
        if let Some(id) = crate::cooking::move_of(variant) {
            return id.to_string();
        }
    }
    if name == WARDROBE && copy.is_some_and(|c| c.item == crate::rules::spa::CABIN) {
        return crate::rules::spa::CABIN_MOVE.to_string();
    }
    anim_of(name, variant)
}

pub fn log_item(name: &str, variant: Option<&str>, copy: Option<&'static Item>) -> Option<&'static str> {
    match copy {
        Some(c) if name == MUSIC || name == WARDROBE || crate::kafe::seat_serves(c, name) || crate::kamp::served(name, variant, Some(c)) => {
            Some(c.item.as_str())
        }
        Some(c) if crate::park::served(name, variant, Some(c)) || name == crate::park::MUSIC => Some(c.item.as_str()),
        Some(c) if crate::cooking::is_meal(name) && crate::cooking::at_studio(c) => Some(c.item.as_str()),
        Some(c) if crate::plaj::served(name, variant, Some(c)) => Some(c.item.as_str()),
        _ => item_of(name, variant),
    }
}

pub fn music_spot(copy: Option<&str>) -> &'static str {
    match copy.and_then(|id| house().item(id)).map(|i| i.item.as_str()) {
        Some(crate::rules::music::RECORD) => crate::rules::music::RECORD,
        Some(crate::rules::karaoke::JUKEBOX) => crate::rules::karaoke::JUKEBOX,
        _ => crate::rules::music::PLAYER,
    }
}

/// The copy of a stop's item a visit to `copy` uses: the copy itself, else one in the same room or venue, else the
/// first. A venue's visit never takes a stop from the house (a park book comes from the park's shelf, a beach book
/// from the beach's).
fn stop_copy(item: &str, copy: &'static Item) -> Option<&'static Item> {
    if item == copy.item {
        return Some(copy);
    }
    let all = copies(item);
    let same = all.iter().copied().find(|c| c.room == copy.room);
    if crate::here::outdoors(&copy.room) {
        return same;
    }
    same.or_else(|| all.first().copied())
}

/// The STOPS key of a visit to `copy`: a reading place names its own reading move.
fn stops_key(name: &str, copy: &Item) -> String {
    if name == READ {
        anim_of(READ, Some(&copy.item))
    } else {
        act_anim(name, None, Some(copy))
    }
}

/// The park buffet's served orders: to the kiosk counter, to the picnic place or the bench, and back to the counter.
fn park_served_stops(name: &str, copy: &'static Item) -> Option<Vec<&'static Item>> {
    if !crate::park::at_park(copy) || !crate::park::serves(name) || crate::park::served_spots(name, None).iter().all(|c| c.id != copy.id) {
        return None;
    }
    let kiosk = stop_copy(crate::park::KIOSK, copy)?;
    Some(vec![kiosk, copy, kiosk])
}

/// The beach buffet's served orders: to the counter, to the lounger, and back to the counter with the empties.
fn plaj_served_stops(name: &str, copy: &'static Item) -> Option<Vec<&'static Item>> {
    if !crate::plaj::at_plaj(copy) || copy.item != crate::plaj::LOUNGER || !crate::plaj::serves(name) {
        return None;
    }
    let counter = stop_copy(crate::plaj::BUFFET, copy)?;
    Some(vec![counter, copy, counter])
}

pub fn stop_items(name: &str, copy: &'static Item) -> Vec<&'static Item> {
    if let Some(list) = park_served_stops(name, copy) {
        return list;
    }
    if let Some(list) = plaj_served_stops(name, copy) {
        return list;
    }
    let key = stops_key(name, copy);
    let Some((_, list)) = STOPS.iter().chain(CHORE_STOPS.iter()).find(|(k, _)| *k == key) else {
        return vec![copy];
    };
    list.iter().filter_map(|(item, _)| stop_copy(item, copy)).collect()
}

pub fn cook_stops(name: &str, variant: Option<&str>, copy: &Item) -> Option<Vec<Point>> {
    if !crate::cooking::is_meal(name) || !crate::cooking::at_studio(copy) {
        return None;
    }
    let m = crate::cooking::method(variant).unwrap_or(crate::rules::cooking::Method::Prep);
    Some(crate::cooking::stops(m))
}

pub fn stops(name: &str, copy: &'static Item) -> Vec<Point> {
    if let Some(s) = crate::kamp::stops(name, None, copy) {
        return s;
    }
    if let Some(s) = cook_stops(name, None, copy) {
        return s;
    }
    if let Some(list) = park_served_stops(name, copy) {
        return list.iter().map(|c| point(c.stand)).collect();
    }
    if let Some(list) = plaj_served_stops(name, copy) {
        return list.iter().map(|c| point(c.stand)).collect();
    }
    // A served seat is the whole visit: never the home route of the same kind (eat: synthesizer, then table).
    if crate::kafe::served_seat(Some(copy)) {
        return vec![point(copy.stand)];
    }
    let key = stops_key(name, copy);
    let Some((_, list)) = STOPS.iter().chain(CHORE_STOPS.iter()).find(|(k, _)| *k == key) else {
        return vec![point(copy.stand)];
    };
    list.iter()
        .filter_map(|(item, alt)| {
            let found = stop_copy(item, copy)?;
            Some(match (alt, &found.alt) {
                (true, Some(a)) => point(a.stand),
                _ => point(found.stand),
            })
        })
        .collect()
}

fn civil(days: i64) -> (i64, i64, i64) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (yoe + era * 400 + i64::from(m <= 2), m, d)
}

fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = (m + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

pub fn iso(ms: i64) -> String {
    let days = ms.div_euclid(86_400_000);
    let rest = ms.rem_euclid(86_400_000);
    let (y, m, d) = civil(days);
    let (h, min, s, milli) = (rest / 3_600_000, rest / 60_000 % 60, rest / 1000 % 60, rest % 1000);
    format!("{y:04}-{m:02}-{d:02}T{h:02}:{min:02}:{s:02}.{milli:03}Z")
}

pub fn parse_iso(text: &str) -> Option<i64> {
    let text = text.trim();
    let (date, time) = match text.split_once(['T', 't', ' ']) {
        Some((d, t)) => (d, t),
        None => (text, "00:00:00Z"),
    };
    let mut parts = date.split('-');
    let y: i64 = parts.next()?.parse().ok()?;
    let m: i64 = parts.next()?.parse().ok()?;
    let d: i64 = parts.next()?.parse().ok()?;
    if parts.next().is_some() || !(0..=crate::rules::ISO_YEAR_MAX).contains(&y) || !(1..=12).contains(&m) || !(1..=31).contains(&d) {
        return None;
    }
    let (clock, offset) = match time.find(['Z', 'z', '+', '-']) {
        Some(i) => time.split_at(i),
        None => (time, ""),
    };
    let mut hms = clock.split(':');
    let h: i64 = hms.next()?.parse().ok()?;
    let min: i64 = hms.next().unwrap_or("0").parse().ok()?;
    let sec: f64 = hms.next().unwrap_or("0").parse().ok()?;
    if h > 23 || min > 59 || !(0.0..61.0).contains(&sec) {
        return None;
    }
    let shift = match offset.chars().next() {
        None | Some('Z') | Some('z') => 0,
        Some(sign) => {
            let rest = &offset[1..];
            let (oh, om) = rest.split_once(':').unwrap_or((rest.get(..2)?, rest.get(2..).unwrap_or("0")));
            let (oh, om) = (oh.parse::<i64>().ok()?, om.parse::<i64>().ok().unwrap_or(0));
            let total = oh * 60 + om;
            if !(0..=59).contains(&om) || !(0..=crate::rules::ISO_OFFSET_MINUTES_MAX).contains(&total) {
                return None;
            }
            if sign == '-' {
                -total
            } else {
                total
            }
        }
    };
    let ms = days_from_civil(y, m, d) * 86_400_000 + h * 3_600_000 + min * 60_000 + (sec * 1000.0).round() as i64;
    Some(ms - shift * 60_000)
}

#[derive(Clone, Debug, PartialEq)]
pub struct Told {
    pub kind: String,
    pub status: String,
    pub forced: bool,
    pub engine: bool,
    pub ran_ms: i64,
    pub reason: Option<String>,
    pub variant: Option<String>,
    pub shown: Option<String>,
    pub book: Option<String>,
    pub copy: Option<String>,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct NoteFacts {
    pub needs: Option<[f64; COUNT]>,
    pub since: Vec<Told>,
    pub interrupted: Option<Told>,
    pub leftovers: Vec<Told>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct NoteLines {
    pub tr: Vec<String>,
    pub en: Vec<String>,
}

pub fn capital_tr(text: &str) -> String {
    let mut chars = text.chars();
    match chars.next() {
        Some('i') => format!("İ{}", chars.as_str()),
        Some('ı') => format!("I{}", chars.as_str()),
        Some(c) => format!("{}{}", c.to_uppercase(), chars.as_str()),
        None => String::new(),
    }
}

fn capital(text: &str) -> String {
    let mut chars = text.chars();
    match chars.next() {
        Some(c) => format!("{}{}", c.to_uppercase(), chars.as_str()),
        None => String::new(),
    }
}

fn fill(template: &str, past: &str, noun: &str, minutes: i64, reason: &str, place: &str) -> String {
    let template = if minutes == 1 {
        template.replace("{minutes} minutes", "1 minute")
    } else {
        template.to_string()
    };
    template
        .replace("{place}", place)
        .replace("{past}", past)
        .replace("{noun}", noun)
        .replace("{minutes}", &minutes.to_string())
        .replace("{reason}", reason)
}

fn reason_words(reason: Option<&str>) -> (&'static str, &'static str) {
    match reason {
        Some("closed") => life_words(LifeWords::ReasonClosed),
        Some("cancelled") => life_words(LifeWords::ReasonCancelled),
        _ => life_words(LifeWords::ReasonCut),
    }
}

fn drink_words(variant: Option<&str>) -> (String, String) {
    match variant.and_then(crate::rules::bar::drink_of) {
        Some(d) => (d.tr.to_string(), d.en.to_string()),
        None => {
            let (tr, en) = life_words(LifeWords::SomeDrink);
            (tr.to_string(), en.to_string())
        }
    }
}

fn article(noun: &str) -> String {
    let an = noun.chars().next().is_some_and(|c| "aeiouAEIOU".contains(c));
    format!("{} {noun}", if an { "an" } else { "a" })
}

fn watched_lines(t: &Told, words: Option<LifeWords>) -> Option<Vec<(String, String)>> {
    if t.kind != TV || t.status != "done" || words.is_some() {
        return None;
    }
    let lines = crate::tv::watched(t.variant.as_deref()?, t.shown.as_deref())?;
    let (tt, te) = life_words(if t.forced { LifeWords::Forced } else { LifeWords::Done });
    Some(
        lines
            .into_iter()
            .enumerate()
            .map(|(k, (tr, en))| {
                if k == 0 {
                    (capital_tr(&fill(tt, &tr, "", 0, "", "")), capital(&fill(te, &en, "", 0, "", "")))
                } else {
                    (tr, en)
                }
            })
            .collect(),
    )
}

fn played_lines(t: &Told, words: Option<LifeWords>) -> Option<Vec<(String, String)>> {
    if !crate::games::is_game(&t.kind) || t.status != "done" || words.is_some() {
        return None;
    }
    let played = crate::games::Played::parse(t.shown.as_deref()?)?;
    crate::games::told(&played).map(|line| vec![line])
}

fn made_lines(t: &Told, words: Option<LifeWords>) -> Option<Vec<(String, String)>> {
    if !crate::hobby::makes(&t.kind) || t.status != "done" || words.is_some() {
        return None;
    }
    let made = crate::hobby::Made::parse(t.shown.as_deref()?)?;
    let lines = crate::hobby::told(&made);
    (!lines.is_empty()).then_some(lines)
}

fn screened_lines(t: &Told, words: Option<LifeWords>) -> Option<Vec<(String, String)>> {
    if !crate::cinema::is_watch(&t.kind) || t.status != "done" || words.is_some() {
        return None;
    }
    let s = crate::cinema::Screening::parse(t.shown.as_deref()?)?;
    let lines = crate::cinema::told(&s);
    (!lines.is_empty()).then_some(lines)
}

fn tended_lines(t: &Told, words: Option<LifeWords>) -> Option<Vec<(String, String)>> {
    if !crate::greenhouse::is_kind(&t.kind) || t.status != "done" || words.is_some() {
        return None;
    }
    let tended = crate::greenhouse::Tended::parse(t.shown.as_deref()?)?;
    let lines = crate::greenhouse::told_lines(&t.kind, &tended);
    (!lines.is_empty()).then_some(lines)
}

fn told_lines(t: &Told, words: Option<LifeWords>) -> Vec<(String, String)> {
    watched_lines(t, words)
        .or_else(|| tended_lines(t, words))
        .or_else(|| screened_lines(t, words))
        .or_else(|| played_lines(t, words))
        .or_else(|| made_lines(t, words))
        .or_else(|| read_lines(t, words))
        .or_else(|| crate::chores::told_lines(t, words, told_line))
        .unwrap_or_else(|| told_line(t, words).into_iter().collect())
}

pub fn beverage_words(id: &str) -> Option<(&'static str, &'static str, String)> {
    if let Some(b) = crate::rules::beverages::of(id) {
        return Some((b.tr, b.en, b.a.to_string()));
    }
    let d = crate::rules::bar::drink_of(id)?;
    let an = d.en.chars().next().is_some_and(|c| "aeiouAEIOU".contains(c));
    Some((d.tr, d.en, format!("{} {}", if an { "an" } else { "a" }, d.en)))
}

fn named_line(t: &Told) -> Option<(&'static crate::text::Phrase, (&'static str, &'static str, String))> {
    let phrase = named_of(&t.kind)?;
    let phrase = match crate::kafe::table_section(t.copy.as_deref()) {
        Some(section) => crate::text::kafe::drank(section),
        None if park_thermos(t) => &crate::text::park::DRANK,
        None if crate::plaj::served_copy_id(&t.kind, t.copy.as_deref()) => &crate::text::plaj::DRANK,
        None if crate::text::kamp::served_at(&t.kind, t.variant.as_deref(), t.copy.as_deref()).is_some() => crate::text::kamp::named(&t.kind).unwrap_or(phrase),
        None => phrase,
    };
    Some((phrase, beverage_words(t.variant.as_deref()?)?))
}

pub fn noun_of(kind: &str, variant: Option<&str>) -> Option<(String, String)> {
    if let Some(id) = variant.and_then(|v| choices::named(kind, v)) {
        if let Some(s) = crate::rules::snacks::snack_of(id) {
            return Some(crate::text::snacks::said(crate::text::snacks::SnackWords::Noun, s));
        }
        if let Some(m) = crate::rules::meals::meal_of(id) {
            return Some(crate::text::meals::said(crate::text::meals::MealWords::Noun, m));
        }
    }
    let named = variant.and_then(|v| Some((named_of(kind)?, beverage_words(v)?)));
    let p = match &named {
        Some((p, _)) => *p,
        None => phrase_of(kind)?,
    };
    let (mut tr, mut en) = (p.noun.0.to_string(), p.noun.1.to_string());
    if kind == BAR {
        let (dtr, den) = drink_words(variant);
        tr = tr.replace("{drink}", &dtr);
        en = en.replace("{drink}", &den);
    } else if let Some((_, (dt, de, _))) = &named {
        tr = tr.replace("{drink}", dt);
        en = en.replace("{drink}", de);
    }
    Some((tr, en))
}

fn told_line(t: &Told, words: Option<LifeWords>) -> Option<(String, String)> {
    let named = named_line(t);
    let p = match &named {
        Some((p, _)) => *p,
        None if t.kind == EXERCISE && t.variant.as_deref() == Some(crate::plaj::SWIM) => &crate::text::plaj::SWAM,
        None if t.kind == crate::plaj::ICE_CREAM && crate::plaj::served_copy_id(&t.kind, t.copy.as_deref()) => &crate::text::plaj::ICE_CREAM,
        None => crate::text::greenhouse::room_phrase(&t.kind, t.copy.as_deref())
            .or_else(|| crate::text::kamp::served_at(&t.kind, t.variant.as_deref(), t.copy.as_deref()).and_then(|_| crate::text::kamp::own(&t.kind)))
            .or_else(|| phrase_of(&t.kind))?,
    };
    let paced = t.kind == SLEEP;
    let timed = gain_ms(&t.kind, &crate::rules::RULES).is_some() || t.kind == NAP;
    let minutes = ((t.ran_ms as f64) / 60_000.0).round().max(1.0) as i64;
    let met = t.status == "cut" && !paced && kind(&t.kind).is_some_and(|k| matches!(k.class, Class::Need(_)));
    let status = if met { "met" } else { t.status.as_str() };
    let paced_cut = paced && t.status == "cut";
    let words = match words {
        Some(LifeWords::Interrupted) if met => Some(LifeWords::MetInterrupted),
        Some(LifeWords::Interrupted) if paced_cut => Some(LifeWords::MinutesInterrupted),
        None if paced_cut => Some(if t.forced { LifeWords::ForcedMinutesCut } else { LifeWords::MinutesCut }),
        w => w,
    };
    let words = words.unwrap_or(match (status, t.forced, timed) {
        ("met", true, _) => LifeWords::Forced,
        ("met", false, _) => LifeWords::Done,
        ("done", true, true) => LifeWords::ForcedMinutes,
        ("done", true, false) => LifeWords::Forced,
        ("done", false, true) => LifeWords::Minutes,
        ("done", false, false) => LifeWords::Done,
        ("cancelled", _, _) => LifeWords::Cancelled,
        _ => LifeWords::Cut,
    });
    let words = match (t.kind == NAP, words) {
        (true, LifeWords::Minutes) => LifeWords::Napped,
        (true, LifeWords::Cut | LifeWords::Interrupted) => LifeWords::Woke,
        (_, w) => w,
    };
    let (rt, re) = reason_words(t.reason.as_deref());
    let beach = crate::plaj::served_copy_id(&t.kind, t.copy.as_deref());
    if let Some(s) = eaten(t).filter(|_| beach) {
        return Some(plaj_snack_line(s, words, (rt, re)));
    }
    if let Some(m) = served(t).filter(|_| beach) {
        return Some(plaj_meal_line(m, words, (rt, re)));
    }
    if let Some(s) = eaten(t) {
        let picked = crate::greenhouse::produce_plant(s.id).filter(|_| matches!(words, LifeWords::Done | LifeWords::Forced));
        if let Some(line) = picked.and_then(crate::greenhouse::eaten_line) {
            return Some(line);
        }
        return Some(snack_line(s, words, (rt, re)));
    }
    if let Some((m, section)) = served(t).zip(crate::kafe::table_section(t.copy.as_deref())) {
        return Some(kafe_meal_line(m, section, words, (rt, re)));
    }
    if let Some(m) = served(t).filter(|_| crate::park::event_name(choices::EAT, t.copy.as_deref()).is_some()) {
        return Some(park_meal_line(m, words, (rt, re)));
    }
    if let Some(m) = served(t).filter(|_| crate::text::kamp::served_at(&t.kind, t.variant.as_deref(), t.copy.as_deref()).is_some()) {
        return Some(kamp_meal_line(m, words, (rt, re)));
    }
    if let Some(m) = served(t) {
        let cooked = crate::cooking::dish(t.variant.as_deref()).filter(|_| crate::cooking::copy_id_at_studio(t.copy.as_deref()));
        if let Some(d) = cooked {
            return Some(cooked_line(
                m,
                d.method,
                if t.status == "cut" && t.ran_ms == 0 { None } else { Some(words) },
                (rt, re),
            ));
        }
        return Some(meal_line(m, words, (rt, re)));
    }
    let half = left_half(&t.kind).filter(|_| t.status == "cut");
    let (words, past) = match (words, half) {
        (LifeWords::Cut, Some(h)) => (LifeWords::HalfCut, h),
        (LifeWords::Interrupted, Some(h)) => (LifeWords::HalfInterrupted, h),
        _ => (words, p.past),
    };
    let (tt, te) = life_words(words);
    let (pt, pe) = nap_place(t.variant.as_deref());
    let track = (t.kind == MUSIC && t.status != "cancelled")
        .then(|| t.variant.as_deref().and_then(crate::music::track))
        .flatten();
    let spot = music_spot(t.copy.as_deref());
    let heard = track.map(|m| music_words(m.genre.as_deref().unwrap_or(""), &m.title, &m.artist, spot));
    let sung = (t.kind == crate::rules::karaoke::KARAOKE)
        .then(|| t.shown.as_deref().and_then(crate::karaoke::Sung::parse))
        .flatten();
    let karaoke = sung.as_ref().map(|s| (crate::karaoke::past(s), crate::karaoke::noun(s)));
    let danced = (crate::dance::is_kind(&t.kind) && t.status != "cancelled")
        .then(|| t.variant.as_deref().map(|v| crate::dance::played(v, t.ran_ms)))
        .flatten()
        .and_then(|songs| crate::text::dance_words(&t.kind, &songs));
    // A gallery pastime names what it looked at: the work, the sculpture or the engram's own drawing (galeri.rs).
    let looked = crate::galeri::object_line(&t.kind, t.variant.as_deref(), false, crate::text::Lang::Tr)
        .zip(crate::galeri::object_line(&t.kind, t.variant.as_deref(), false, crate::text::Lang::En))
        .filter(|_| t.status != "cancelled");
    let (past, noun) = match (heard.as_ref().or(karaoke.as_ref()), &danced, &looked) {
        (Some(((ptr, pen), (ntr, nen))), _, _) | (None, Some(((ptr, pen), (ntr, nen), _)), _) => ((ptr.as_str(), pen.as_str()), (ntr.as_str(), nen.as_str())),
        (None, None, Some((ltr, len))) => ((ltr.as_str(), len.as_str()), p.noun),
        (None, None, None) => (past, p.noun),
    };
    let doing = match (track, &danced, &sung) {
        (Some(m), _, _) => crate::text::music_doing(&m.title, spot),
        (None, Some((_, _, d)), _) => d.clone(),
        (None, None, Some(s)) => crate::karaoke::doing(s).0,
        (None, None, None) if looked.is_some() => crate::galeri::object_line(&t.kind, t.variant.as_deref(), true, crate::text::Lang::Tr).unwrap_or_default(),
        (None, None, None) => match t
            .variant
            .as_deref()
            .zip(crate::kafe::table_section(t.copy.as_deref()))
            .and_then(|(v, section)| crate::text::kafe::drinking(section, v))
            .or_else(|| t.variant.as_deref().filter(|_| park_thermos(t)).and_then(crate::text::park::drinking))
            .or_else(|| {
                crate::text::kamp::served_at(&t.kind, t.variant.as_deref(), t.copy.as_deref())
                    .and_then(|_| crate::text::kamp::doing(&t.kind, t.variant.as_deref()))
            }) {
            Some((tr, _)) => tr,
            None => doing_tr(&t.kind, t.variant.as_deref()),
        },
    };
    let mut tr = turkish(&fill(tt, past.0, noun.0, minutes, rt, pt), noun.0, &doing);
    let mut en = fill(te, past.1, noun.1, minutes, re, pe);
    if t.kind == BAR {
        let (dtr, den) = drink_words(t.variant.as_deref());
        tr = tr.replace("{drink}", &dtr);
        en = en.replace("{a_drink}", &article(&den)).replace("{drink}", &den);
    } else if let Some((_, (dt, de, da))) = &named {
        tr = tr.replace("{drink}", dt);
        en = en.replace("{a_drink}", da).replace("{drink}", de);
    }
    Some((capital_tr(&tr), capital(&en)))
}

pub fn eaten(t: &Told) -> Option<&'static crate::rules::snacks::Snack> {
    let id = choices::named(&t.kind, t.variant.as_deref()?)?;
    crate::rules::snacks::snack_of(id)
}

pub fn served(t: &Told) -> Option<&'static crate::rules::meals::Meal> {
    let id = choices::named(&t.kind, t.variant.as_deref()?)?;
    crate::rules::meals::meal_of(id).filter(|_| t.kind == choices::EAT)
}

fn meal_line(m: &crate::rules::meals::Meal, words: LifeWords, reason: (&str, &str)) -> (String, String) {
    use crate::text::meals::{said, MealWords};
    let (pt, pe) = said(MealWords::Ate, m);
    let (nt, ne) = said(MealWords::Noun, m);
    let (dt, _) = said(MealWords::Eating, m);
    let (tt, te) = life_words(words);
    let tr = turkish(&fill(tt, &pt, &nt, 0, reason.0, ""), &nt, &dt);
    (capital_tr(&tr), capital(&fill(te, &pe, &ne, 0, reason.1, "")))
}

fn kafe_meal_line(m: &crate::rules::meals::Meal, section: &str, words: LifeWords, reason: (&str, &str)) -> (String, String) {
    use crate::text::kafe::{said, KafeWords};
    let (pt, pe) = said(KafeWords::Ate, section, m);
    let (nt, ne) = crate::text::meals::said(crate::text::meals::MealWords::Noun, m);
    let (dt, _) = said(KafeWords::Eating, section, m);
    let (tt, te) = life_words(words);
    let tr = turkish(&fill(tt, &pt, &nt, 0, reason.0, ""), &nt, &dt);
    (capital_tr(&tr), capital(&fill(te, &pe, &ne, 0, reason.1, "")))
}

/// A thermos drink from the park buffet, drunk on a park bench.
fn park_thermos(t: &Told) -> bool {
    let bench = t
        .copy
        .as_deref()
        .and_then(|id| house().item(id))
        .is_some_and(|c| crate::park::at_park(c) && c.item == crate::park::BENCH);
    bench && crate::park::THERMOS_KINDS.contains(&t.kind.as_str()) && t.variant.as_deref().is_some_and(crate::park::thermos_drink)
}

fn park_meal_line(m: &crate::rules::meals::Meal, words: LifeWords, reason: (&str, &str)) -> (String, String) {
    use crate::text::park::{said, ParkWords};
    let (pt, pe) = said(ParkWords::Ate, m);
    let (nt, ne) = crate::text::meals::said(crate::text::meals::MealWords::Noun, m);
    let (dt, _) = said(ParkWords::Eating, m);
    let (tt, te) = life_words(words);
    let tr = turkish(&fill(tt, &pt, &nt, 0, reason.0, ""), &nt, &dt);
    (capital_tr(&tr), capital(&fill(te, &pe, &ne, 0, reason.1, "")))
}

fn kamp_meal_line(m: &crate::rules::meals::Meal, words: LifeWords, reason: (&str, &str)) -> (String, String) {
    use crate::text::kamp::{said, KampWords};
    let (pt, pe) = said(KampWords::Ate, m);
    let (nt, ne) = crate::text::meals::said(crate::text::meals::MealWords::Noun, m);
    let (dt, _) = said(KampWords::Eating, m);
    let (tt, te) = life_words(words);
    let tr = turkish(&fill(tt, &pt, &nt, 0, reason.0, ""), &nt, &dt);
    (capital_tr(&tr), capital(&fill(te, &pe, &ne, 0, reason.1, "")))
}

fn cooked_line(m: &crate::rules::meals::Meal, method: crate::rules::cooking::Method, words: Option<LifeWords>, reason: (&str, &str)) -> (String, String) {
    use crate::text::cooking::{said, CookWords};
    let Some(words) = words else {
        let (tr, en) = said(CookWords::Half, method, m);
        return (capital_tr(&format!("{tr}.")), capital(&format!("{en}.")));
    };
    let (pt, pe) = said(CookWords::Cooked, method, m);
    let (nt, ne) = said(CookWords::Noun, method, m);
    let (dt, _) = said(CookWords::Cooking, method, m);
    let (tt, te) = life_words(words);
    let tr = turkish(&fill(tt, &pt, &nt, 0, reason.0, ""), &nt, &dt);
    (capital_tr(&tr), capital(&fill(te, &pe, &ne, 0, reason.1, "")))
}

fn task(noun: &str) -> String {
    let verbal = noun.split(' ').count() > 1 && (noun.ends_with("ma") || noun.ends_with("me"));
    if verbal {
        format!("{noun} işi")
    } else {
        noun.to_string()
    }
}

fn was_doing(doing: &str) -> String {
    if let Some(stem) = doing.strip_suffix("yorum") {
        format!("{stem}yordum")
    } else if let Some(stem) = doing.strip_suffix("yim") {
        format!("{stem}ydim")
    } else {
        doing.to_string()
    }
}

fn turkish(line: &str, noun: &str, doing: &str) -> String {
    line.replace("{task}", &task(noun)).replace("{doing}", &was_doing(doing))
}

pub fn doing_tr(kind: &str, variant: Option<&str>) -> String {
    if let Some(v) = variant {
        if let Some(s) = choices::named(kind, v).and_then(crate::rules::snacks::snack_of) {
            return crate::text::snacks::said(crate::text::snacks::SnackWords::Eating, s).0;
        }
        if let Some(m) = choices::named(kind, v).and_then(crate::rules::meals::meal_of) {
            return crate::text::meals::said(crate::text::meals::MealWords::Eating, m).0;
        }
        if let Some((tr, _)) = crate::text::here::doing_named(kind, v) {
            return tr;
        }
    }
    match crate::text::here::doing(kind) {
        Some((tr, _)) => tr.to_string(),
        None => String::new(),
    }
}

/// A snack from the beach buffet, eaten on a lounger at the beach.
fn plaj_snack_line(s: &crate::rules::snacks::Snack, words: LifeWords, reason: (&str, &str)) -> (String, String) {
    use crate::text::plaj::{snack_said as said, SnackWords};
    match words {
        LifeWords::Cut => said(SnackWords::Left, s),
        LifeWords::Interrupted => said(SnackWords::LeftForJob, s),
        _ => {
            let (pt, pe) = said(SnackWords::Ate, s);
            let (nt, ne) = said(SnackWords::Noun, s);
            let (dt, _) = said(SnackWords::Eating, s);
            let (tt, te) = life_words(words);
            let tr = turkish(&fill(tt, &pt, &nt, 0, reason.0, ""), &nt, &dt);
            let en = fill(te, &pe, &ne, 0, reason.1, "");
            (capital_tr(&tr), capital(&en))
        }
    }
}

/// A cold meal from the beach buffet, had on a lounger at the beach.
fn plaj_meal_line(m: &crate::rules::meals::Meal, words: LifeWords, reason: (&str, &str)) -> (String, String) {
    use crate::text::plaj::{said, PlajWords};
    let (pt, pe) = said(PlajWords::Ate, m);
    let (nt, ne) = crate::text::meals::said(crate::text::meals::MealWords::Noun, m);
    let (dt, _) = said(PlajWords::Eating, m);
    let (tt, te) = life_words(words);
    let tr = turkish(&fill(tt, &pt, &nt, 0, reason.0, ""), &nt, &dt);
    (capital_tr(&tr), capital(&fill(te, &pe, &ne, 0, reason.1, "")))
}

fn snack_line(s: &crate::rules::snacks::Snack, words: LifeWords, reason: (&str, &str)) -> (String, String) {
    use crate::text::snacks::{said, SnackWords};
    match words {
        LifeWords::Cut => said(SnackWords::Left, s),
        LifeWords::Interrupted => said(SnackWords::LeftForJob, s),
        _ => {
            let (pt, pe) = said(SnackWords::Ate, s);
            let (nt, ne) = said(SnackWords::Noun, s);
            let (dt, _) = said(SnackWords::Eating, s);
            let (tt, te) = life_words(words);
            let tr = turkish(&fill(tt, &pt, &nt, 0, reason.0, ""), &nt, &dt);
            let en = fill(te, &pe, &ne, 0, reason.1, "");
            (capital_tr(&tr), capital(&en))
        }
    }
}

fn read_lines(t: &Told, words: Option<LifeWords>) -> Option<Vec<(String, String)>> {
    if t.kind != READ {
        return None;
    }
    let r = t.book.as_deref().and_then(crate::books::Reading::parse)?;
    let done = t.status == "done" && words.is_none();
    let facts = crate::books::told_lines(&r, done);
    if done && !facts.is_empty() {
        return Some(facts);
    }
    Some(told_line(t, words).into_iter().chain(facts).collect())
}

pub fn told_since(all: &[Told]) -> Vec<Told> {
    let last_idle = all.iter().rposition(|t| t.engine);
    all.iter()
        .enumerate()
        .filter(|(n, t)| !t.engine || Some(*n) == last_idle)
        .map(|(_, t)| t.clone())
        .collect()
}

pub fn note_lines(facts: &NoteFacts, rules: &Rules) -> NoteLines {
    let mut lines = NoteLines::default();
    let mut push = |pair: Option<(String, String)>| {
        if let Some((tr, en)) = pair {
            lines.tr.push(tr);
            lines.en.push(en);
        }
    };
    if let Some(values) = &facts.needs {
        let (tr, en) = needs::sentences(values, rules);
        for pair in tr.into_iter().zip(en) {
            push(Some(pair));
        }
    }
    for t in told_since(&facts.since) {
        for pair in told_lines(&t, None) {
            push(Some(pair));
        }
    }
    if let Some(t) = &facts.interrupted {
        let words = if t.status == "cut" || t.status == "cancelled" {
            LifeWords::Interrupted
        } else {
            LifeWords::Awaited
        };
        for pair in told_lines(t, Some(words)) {
            push(Some(pair));
        }
    }
    for t in &facts.leftovers {
        for pair in told_lines(t, Some(LifeWords::Leftover)) {
            push(Some(pair));
        }
    }
    lines
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::rules::RULES;

    #[test]
    fn every_turkish_note_line_names_its_activity_in_natural_turkish_in_every_state() {
        const REAL: [&str; 2] = ["tamam", "hamam"];
        let at = 1_798_189_560_000;
        let calendar = crate::calendar::calendar_at(at, Some("Europe/Istanbul".parse().unwrap()));
        let look = crate::wardrobe::legacy(crate::protocol::Physique::Female);
        let mut all = std::collections::BTreeSet::new();
        for k in kinds() {
            let mut variants: Vec<Option<&'static str>> = vec![None];
            variants.extend(choices::ids(k.name).into_iter().map(Some));
            if k.name == MUSIC {
                variants.extend(crate::music::genres().filter_map(|g| crate::music::of_genre(g).first().map(|t| Some(t.id.as_str()))));
            }
            if k.name == NAP {
                variants.extend(NAP_SEATS.iter().map(|s| Some(*s)));
            }
            let spots: Vec<Option<String>> = if k.name == MUSIC {
                spots_of(MUSIC, None).iter().map(|c| Some(c.id.clone())).collect()
            } else {
                vec![None]
            };
            for (v, copy) in variants.iter().flat_map(|v| spots.iter().map(move |c| (v, c))) {
                for status in ["done", "cut", "cancelled", "running"] {
                    let mut t = told(k.name, status, false, false, 5 * 60_000);
                    t.variant = v.map(str::to_string);
                    t.copy = copy.clone();
                    t.reason = Some("cut".into());
                    let facts = NoteFacts {
                        since: if status == "running" { Vec::new() } else { vec![t.clone()] },
                        interrupted: Some(t.clone()),
                        leftovers: if status == "running" { Vec::new() } else { vec![t] },
                        ..NoteFacts::default()
                    };
                    all.extend(note_lines(&facts, &RULES).tr);
                }
                let seen = crate::here::Seen {
                    at: Point { x: 6.0, y: 22.7 },
                    doing: crate::here::Doing::Life(match music_spot(copy.as_deref()) {
                        crate::rules::music::RECORD => crate::rules::music::RECORD_MOVE,
                        crate::rules::karaoke::JUKEBOX if k.name == MUSIC => crate::rules::music::JUKEBOX_MOVE,
                        _ => k.name,
                    }),
                    item: None,
                    robots: Vec::new(),
                    drunk: 0,
                    books: Vec::new(),
                    works: crate::hobby::Works::default(),
                    garden: crate::greenhouse::Garden::default(),
                    garden_at: 0,
                    screenings: Vec::new(),
                    showing: None,
                    singing: None,
                    fleet: crate::here::Fleet::default(),
                    chores: Vec::new(),
                    taken: Vec::new(),
                    waiting: crate::here::Waiting {
                        since: Some(at - 60_000),
                        queue: vec![(k.name, *v)],
                    },
                };
                all.extend(crate::here::lines(&seen, &look, &calendar, &RULES).tr);
            }
        }
        let mut wrong = Vec::new();
        for line in &all {
            println!("{line}");
            let words = line.split(|c: char| !c.is_alphabetic()).map(str::to_lowercase);
            for w in words.filter(|w| (w.ends_with("mam") || w.ends_with("mem")) && !REAL.contains(&w.as_str())) {
                wrong.push(format!("{w}: {line}"));
            }
        }
        let infinitive = |w: &str| (w.ends_with("mak") || w.ends_with("mek")) && !["yemek", "mercimek"].contains(&w);
        for line in &all {
            let words: Vec<String> = line
                .split(|c: char| !c.is_alphabetic())
                .filter(|w| !w.is_empty())
                .map(str::to_lowercase)
                .collect();
            for pair in words.windows(2) {
                if infinitive(&pair[0]) && ["iptal", "yarıda", "sürüyordu"].contains(&pair[1].as_str()) {
                    wrong.push(format!("{} {}: {line}", pair[0], pair[1]));
                }
            }
            for marker in ["Yarım kalan: ", "Sırada: "] {
                if let Some(rest) = line.split_once(marker).map(|(_, r)| r) {
                    let named = rest.split(" (").next().unwrap_or_default();
                    for w in named.split(|c: char| !c.is_alphabetic()).map(str::to_lowercase).filter(|w| infinitive(w)) {
                        wrong.push(format!("{marker}{w}: {line}"));
                    }
                }
            }
            if words.iter().any(|w| w == "sürüyordu") || line.starts_with("Bu iş gelince") || line.contains('{') || line.contains('}') {
                wrong.push(format!("template: {line}"));
            }
        }
        assert!(all.len() > 1000, "{}", all.len());
        assert!(wrong.is_empty(), "{wrong:#?}");
    }

    #[test]
    fn music_tells_the_genre_track_and_artist_it_played_in_turkish_and_english() {
        let t = crate::music::of_genre("jazz")[0];
        let mut done = told(MUSIC, "done", false, false, 45_000);
        done.variant = Some(t.id.clone());
        let lines = note_lines(
            &NoteFacts {
                since: vec![done.clone()],
                ..NoteFacts::default()
            },
            &RULES,
        );
        assert_eq!(lines.tr, vec![format!("Salonda caz dinledim: {}, {}.", t.title, t.artist)]);
        assert_eq!(lines.en, vec![format!("I listened to jazz in the salon: {}, {}.", t.title, t.artist)]);
        let c = crate::music::of_genre("classical")[0];
        let mut classical = done.clone();
        classical.variant = Some(c.id.clone());
        let lines = note_lines(
            &NoteFacts {
                since: vec![classical],
                ..NoteFacts::default()
            },
            &RULES,
        );
        assert_eq!(lines.tr, vec![format!("Salonda klasik müzik dinledim: {}, {}.", c.title, c.artist)]);
        let mut cut = done.clone();
        cut.status = "cut".into();
        let lines = note_lines(
            &NoteFacts {
                interrupted: Some(cut),
                ..NoteFacts::default()
            },
            &RULES,
        );
        assert_eq!(
            lines.tr,
            vec![format!("Bu iş geldiğinde salonda “{}” eşliğinde dans ediyordum, yarıda bıraktım.", t.title)]
        );
        assert_eq!(lines.en, vec![format!("This job cut the {} playing in the salon short.", t.title)]);
        let mut queued = done.clone();
        queued.status = "cancelled".into();
        let lines = note_lines(
            &NoteFacts {
                since: vec![queued],
                ..NoteFacts::default()
            },
            &RULES,
        );
        assert_eq!(lines.tr, vec!["Sıradaki müzik ve dans iptal oldu.".to_string()]);
        let plain = told(MUSIC, "done", false, false, 45_000);
        let lines = note_lines(
            &NoteFacts {
                since: vec![plain],
                ..NoteFacts::default()
            },
            &RULES,
        );
        assert_eq!(lines.tr, vec!["Müzik açıp dans ettim.".to_string()]);
    }

    #[test]
    fn music_keeps_a_named_track_draws_from_an_asked_genre_and_otherwise_picks_any_track() {
        let t = crate::music::of_genre("folk")[1];
        assert_eq!(music_pick(Some(&t.id), 7), Some(t.id.as_str()));
        for seed in 0..40 {
            let jazz = crate::music::track(music_pick(Some("jazz"), seed).unwrap()).unwrap();
            assert_eq!(jazz.genre.as_deref(), Some("jazz"));
            assert!(crate::music::track(music_pick(None, seed).unwrap()).is_some());
        }
        let spread: std::collections::HashSet<&str> = (0..200).filter_map(|s| music_pick(None, s)).collect();
        assert!(spread.len() > 20, "{}", spread.len());
        assert_eq!(variant_key(MUSIC), "track");
        assert_eq!(variant_key(EXERCISE), "exercise");
        assert_eq!(item_of(MUSIC, Some(&t.id)), Some("music_player"));
        assert_eq!(anim_of(MUSIC, Some(&t.id)), MUSIC);
    }

    #[test]
    fn music_at_the_record_shelf_moves_sits_and_is_told_from_the_music_room() {
        use crate::rules::music::{CHAIR, PLAYER, RECORD, RECORD_MOVE};
        let t = crate::music::of_genre("jazz")[0];
        let shelf = copies(RECORD)[0];
        let player = copies(PLAYER)[0];
        let chair = copies(CHAIR)[0];
        assert_eq!(shelf.room, "muzik");
        assert_eq!(chair.room, "muzik");
        let spots: Vec<&str> = spots_of(MUSIC, Some(&t.id)).iter().map(|c| c.item.as_str()).collect();
        assert_eq!(spots, vec![PLAYER, RECORD, crate::rules::karaoke::JUKEBOX]);
        assert_eq!(act_anim(MUSIC, Some(&t.id), Some(shelf)), RECORD_MOVE);
        assert_eq!(act_anim(MUSIC, Some(&t.id), Some(player)), MUSIC);
        assert_eq!(act_anim(MUSIC, Some(&t.id), None), MUSIC);
        assert!(crate::anims::get(RECORD_MOVE).is_some());
        assert_eq!(stops(MUSIC, shelf), vec![point(shelf.stand), point(chair.stand), point(shelf.stand)]);
        assert_eq!(stops(MUSIC, player), vec![point(player.stand)]);
        assert_eq!(log_item(MUSIC, Some(&t.id), Some(shelf)), Some(RECORD));
        assert_eq!(log_item(MUSIC, Some(&t.id), Some(player)), Some(PLAYER));
        let heard = |copy: Option<&str>, status: &str| {
            let mut told = told(MUSIC, status, false, false, 45_000);
            told.variant = Some(t.id.clone());
            told.copy = copy.map(str::to_string);
            let lines = note_lines(
                &NoteFacts {
                    since: vec![told],
                    ..NoteFacts::default()
                },
                &RULES,
            );
            (lines.tr[0].clone(), lines.en[0].clone())
        };
        let (tr, en) = heard(Some(&shelf.id), "done");
        assert_eq!(tr, format!("Müzik odasında pikaba bir plak koyup caz dinledim: {}, {}.", t.title, t.artist));
        assert_eq!(
            en,
            format!("I put a record on in the music room and listened to jazz: {}, {}.", t.title, t.artist)
        );
        let (tr, _) = heard(Some(&player.id), "done");
        assert_eq!(tr, format!("Salonda caz dinledim: {}, {}.", t.title, t.artist));
        let (tr, en) = heard(Some(&shelf.id), "cut");
        assert_eq!(tr, format!("Müzik odasında pikapta çalan “{}” yarıda kaldı.", t.title));
        assert_eq!(en, format!("The {} playing on the record player in the music room was cut short.", t.title));
    }

    fn tv(status: &str, program: &str, shown: Option<String>) -> Told {
        Told {
            kind: TV.to_string(),
            status: status.to_string(),
            forced: false,
            engine: false,
            ran_ms: 120_000,
            reason: None,
            variant: Some(program.to_string()),
            shown,
            book: None,
            copy: None,
        }
    }

    #[test]
    fn what_the_engram_makes_itself_at_the_camp_is_told_where_it_happened() {
        let at = |kind: &str, variant: Option<&str>, item: &str| Told {
            kind: kind.to_string(),
            status: "done".to_string(),
            forced: false,
            engine: false,
            ran_ms: 600_000,
            reason: None,
            variant: variant.map(str::to_string),
            shown: None,
            book: None,
            copy: house().copies_of(item).next().map(|c| c.id.clone()),
        };
        let line = |t: Told| {
            told_lines(&t, None)
                .into_iter()
                .map(|(tr, en)| format!("{tr} | {en}"))
                .collect::<Vec<_>>()
                .join(" / ")
        };
        for (t, want) in [
            (at("drink", Some("cola"), crate::kamp::CHAIR), "from the cooler at the camp"),
            (at("coffee", Some("espresso"), crate::kamp::CHAIR), "in the cezve on the camp stove"),
            (at("turkish_coffee", None, crate::kamp::CHAIR), "in the cezve on the camp stove"),
            (at(choices::EAT, Some("kofte"), crate::kamp::CHAIR), "at the camp"),
            (
                at(choices::EAT, Some(crate::kamp::TROUT), crate::kamp::FISHING),
                "caught a trout in the camp's pond",
            ),
            (at(SLEEP, None, crate::kamp::TENT), "in a tent at the camp"),
        ] {
            let said = line(t);
            assert!(said.contains(want), "{said}");
            assert!(
                !said.contains("kitchen") && !said.contains("mutfakta") && !said.contains("coffee machine"),
                "{said}"
            );
        }
        // At home the same kinds keep the house's words.
        assert!(line(at("drink", Some("cola"), "synthesizer_food")).contains("kitchen"));
        for (kind, variant) in [
            ("drink", Some("cola")),
            ("turkish_coffee", None),
            (SLEEP, None),
            (choices::EAT, Some(crate::kamp::TROUT)),
        ] {
            let (tr, en) = crate::text::kamp::doing(kind, variant).unwrap();
            assert!(tr.starts_with("kamp") && en.contains("camp"), "{kind}: {tr} / {en}");
        }
    }

    #[test]
    fn watching_tv_is_told_with_the_channel_and_the_program_and_the_news_that_was_on() {
        let since = |t: Told| NoteFacts {
            needs: None,
            since: vec![t],
            interrupted: None,
            leftovers: vec![],
        };
        let doc = note_lines(&since(tv("done", "okyanus_derinlikleri", None)), &RULES);
        assert_eq!(doc.tr, vec!["Belgesel kanalında Okyanus Derinlikleri'ni izledim.".to_string()]);
        assert_eq!(doc.en, vec!["I watched Ocean Depths on the documentary channel.".to_string()]);
        let news = crate::tv::Lines {
            tr: vec!["Robot «Atlas» işini bitirdi".into(), "Kolektif'te Ayşe ile bir odada yeni mesajlar var".into()],
            en: vec!["A robot finished “Atlas”".into(), "New messages in a Collective room with Ayşe".into()],
        };
        let shown = crate::tv::show_of("ana_haber", &news, 0).map(|s| s.stored());
        let told = note_lines(&since(tv("done", "ana_haber", shown)), &RULES);
        assert_eq!(
            told.tr,
            vec![
                "Haber kanalında Ana Haber'i izledim.".to_string(),
                "Haberlerde: Robot «Atlas» işini bitirdi; Kolektif'te Ayşe ile bir odada yeni mesajlar var.".to_string(),
            ]
        );
        assert_eq!(
            told.en[1],
            "On the news: A robot finished “Atlas”; New messages in a Collective room with Ayşe."
        );
        let cartoon = note_lines(&since(tv("done", "kup_kedi", None)), &RULES);
        assert_eq!(cartoon.tr, vec!["Çizgi film kanalında Küp Kedi'yi izledim.".to_string()]);
    }

    #[test]
    fn a_cut_tv_follows_the_same_interruption_words_as_every_pastime_and_changes_no_need() {
        let cut = note_lines(
            &NoteFacts {
                needs: None,
                since: vec![],
                interrupted: Some(tv("cut", "mac_gunu", None)),
                leftovers: vec![],
            },
            &RULES,
        );
        assert_eq!(cut.tr, vec!["Bu iş geldiğinde salonda televizyon izliyordum, yarıda bıraktım.".to_string()]);
        assert_eq!(cut.en, vec!["This job cut watching TV short.".to_string()]);
        let early = note_lines(
            &NoteFacts {
                needs: None,
                since: vec![tv("cut", "mac_gunu", None)],
                interrupted: None,
                leftovers: vec![],
            },
            &RULES,
        );
        assert_eq!(early.tr, vec!["Televizyon izleme yarıda kaldı.".to_string()]);
        assert_eq!(affects(TV), NONE_AFFECTED);
        assert!(is_leisure(TV));
        assert_eq!(item_of(TV, Some("okyanus_derinlikleri")), Some("tv"));
        assert_eq!(anim_of(TV, Some("okyanus_derinlikleri")), "tv");
    }

    fn read(status: &str, from: Option<u8>, to: Option<u8>) -> Told {
        let book = crate::books::known("Suç ve Ceza").unwrap();
        Told {
            book: Some(crate::books::Reading { book, from, to }.stored()),
            ..told(READ, status, false, false, 120_000)
        }
    }

    #[test]
    fn a_reading_is_told_as_where_the_clone_is_in_the_book_and_a_cut_one_keeps_its_place() {
        let since = |list: Vec<Told>| NoteFacts {
            since: list,
            ..NoteFacts::default()
        };
        let lines = note_lines(&since(vec![read("done", Some(0), Some(20)), read("done", Some(80), Some(100))]), &RULES);
        assert_eq!(
            lines.tr,
            [
                "Suç ve Ceza'yı okumaya başladım.",
                "Suç ve Ceza'nın başlarındayım (yaklaşık %20).",
                "Suç ve Ceza'yı bitirdim.",
            ]
        );
        assert_eq!(
            lines.en,
            [
                "I started reading Crime and Punishment.",
                "I am near the beginning of Crime and Punishment (about 20%).",
                "I finished Crime and Punishment.",
            ]
        );
        let cut = note_lines(&since(vec![read("cut", Some(40), None)]), &RULES);
        assert_eq!(cut.tr, ["Kitap okuma yarıda kaldı.", "Suç ve Ceza'nın ortalarına yaklaştım (yaklaşık %40)."]);
        assert_eq!(
            cut.en,
            ["My reading was cut short.", "I am getting near the middle of Crime and Punishment (about 40%)."]
        );
        let job = note_lines(
            &NoteFacts {
                interrupted: Some(read("cut", Some(60), None)),
                leftovers: vec![Told {
                    reason: Some("closed".into()),
                    ..read("cut", Some(0), None)
                }],
                ..NoteFacts::default()
            },
            &RULES,
        );
        assert_eq!(
            job.tr,
            [
                "Bu iş geldiğinde kitap okuyordum, yarıda bıraktım.",
                "Suç ve Ceza'nın ortasını geçtim (yaklaşık %60).",
                "Yarım kalan: kitap okuma (evren kapandı).",
                "Suç ve Ceza'yı okumaya başladım.",
            ]
        );
        let cancelled = note_lines(&since(vec![read("cancelled", None, None)]), &RULES);
        assert_eq!(cancelled.tr, ["Sıradaki kitap okuma işi iptal oldu."]);
        let plain = note_lines(&since(vec![told(READ, "done", false, false, 120_000)]), &RULES);
        assert_eq!(plain.tr, ["Kitap okudum."]);
    }

    fn told(kind: &str, status: &str, forced: bool, engine: bool, ran_ms: i64) -> Told {
        Told {
            kind: kind.into(),
            status: status.into(),
            forced,
            engine,
            ran_ms,
            reason: None,
            variant: None,
            shown: None,
            book: None,
            copy: None,
        }
    }

    #[test]
    fn a_named_drink_is_told_in_the_first_person_with_its_name_and_its_place() {
        let told_as = |kind: &str, variant: &str, status: &str, forced: bool| {
            let mut t = told(kind, status, forced, false, 15_000);
            t.variant = Some(variant.into());
            told_line(&t, None).unwrap()
        };
        assert_eq!(
            told_as("drink", "ayran", "done", false),
            ("Mutfakta ayran içtim.".to_string(), "I drank ayran in the kitchen.".to_string())
        );
        assert_eq!(
            told_as("drink", "water", "done", true),
            (
                "Dayanamadım, gidip mutfakta su içtim.".to_string(),
                "I couldn't hold out, so I drank water in the kitchen.".to_string()
            )
        );
        assert_eq!(told_as("drink", "smoothie", "done", false).1, "I drank a smoothie in the kitchen.");
        assert_eq!(told_as("drink", "energy_drink", "done", false).1, "I drank an energy drink in the kitchen.");
        assert_eq!(told_as("drink", "orange_soda", "done", false).0, "Mutfakta portakallı gazoz içtim.");
        assert_eq!(
            told_as("coffee", "latte", "done", false),
            (
                "Kahve makinesinde latte hazırlayıp içtim.".to_string(),
                "I made a latte at the coffee machine and drank it.".to_string()
            )
        );
        assert_eq!(
            told_as("coffee", "espresso", "done", false).1,
            "I made an espresso at the coffee machine and drank it."
        );
        assert_eq!(
            told_as("coffee", "chamomile_tea", "done", false).0,
            "Kahve makinesinde papatya çayı hazırlayıp içtim."
        );
        assert_eq!(
            told_as("wine", "rose_wine", "done", false),
            (
                "Şarap köşesinde roze şarap içtim.".to_string(),
                "I had a glass of rosé wine at the wine corner.".to_string()
            )
        );
        assert_eq!(
            told_as("drink", "uzum_suyu_yok", "done", false),
            ("Su içtim.".to_string(), "I drank some water.".to_string())
        );
        assert_eq!(
            told_as("drink", "grape_juice", "cut", false),
            ("Mutfakta üzüm suyu içtim.".to_string(), "I drank grape juice in the kitchen.".to_string())
        );
        assert_eq!(told_as("coffee", "earl_grey", "cancelled", false).0, "Sıradaki earl grey iptal oldu.");
        let mut t = told("drink", "cut", false, false, 5_000);
        t.variant = Some("ice_tea_yok".into());
        assert_eq!(told_line(&t, None).unwrap().0, "Su içtim.");
        for b in crate::rules::beverages::COLD {
            let (tr, en) = told_as("drink", b.id, "done", false);
            assert_eq!(tr, format!("Mutfakta {} içtim.", b.tr), "{}", b.id);
            assert_eq!(en, format!("I drank {} in the kitchen.", b.a), "{}", b.id);
            let mut t = told("drink", "cut", false, false, 5_000);
            t.variant = Some(b.id.into());
            assert_eq!(
                told_line(&t, Some(LifeWords::Interrupted)).unwrap().0,
                format!("Mutfakta {} içtim; bu iş o sırada geldi.", b.tr)
            );
        }
        for b in crate::rules::beverages::HOT {
            assert_eq!(
                told_as("coffee", b.id, "done", false).0,
                format!("Kahve makinesinde {} hazırlayıp içtim.", b.tr),
                "{}",
                b.id
            );
        }
        for d in ["drink", "coffee", "wine"] {
            for id in crate::choices::ids(d) {
                assert!(crate::anims::get(&anim_of(d, Some(id))).is_some(), "{d} {id}");
                assert_eq!(item_of(d, Some(id)), kind(d).map(|k| k.item), "{d} {id}");
            }
        }
        assert_eq!(anim_of("drink", None), "drink");
        assert_eq!(item_of("drink", None), Some("synthesizer_food"));
        assert_eq!(item_of("exercise", None), None);
    }

    #[test]
    fn a_snack_or_fruit_is_told_by_name_with_its_source_its_move_and_the_accusative_when_left_half_eaten() {
        let told_as = |kind: &str, status: &str, variant: Option<&str>, words: Option<LifeWords>| {
            let mut t = told(kind, status, false, false, 30_000);
            t.variant = variant.map(str::to_string);
            told_line(&t, words).unwrap()
        };
        assert_eq!(
            told_as("snack", "done", Some("turkish_delight"), None),
            ("Mutfakta lokum yedim.".to_string(), "I ate Turkish delight in the kitchen.".to_string())
        );
        assert_eq!(told_as("fruit", "done", Some("banana"), None).1, "I ate a banana in the kitchen.");
        assert_eq!(told_as("fruit", "done", Some("apple"), None).1, "I ate an apple in the kitchen.");
        assert_eq!(
            told_as("snack", "cut", Some("turkish_delight"), None),
            (
                "Mutfakta lokumu yarıda bıraktım.".to_string(),
                "I left my Turkish delight in the kitchen half-eaten.".to_string()
            )
        );
        assert_eq!(told_as("snack", "cut", Some("yogurt"), None).0, "Mutfakta yoğurdu yarıda bıraktım.");
        assert_eq!(
            told_as("fruit", "cut", Some("cherries"), Some(LifeWords::Interrupted)).0,
            "Bu iş geldiğinde mutfakta kiraz yiyordum, yarıda bıraktım."
        );
        assert_eq!(told_as("snack", "cancelled", Some("popcorn"), None).0, "Sıradaki patlamış mısır iptal oldu.");
        assert_eq!(
            told_as("snack", "done", None, None),
            ("Buzdolabından bir şey atıştırdım.".to_string(), "I had a snack from the fridge.".to_string())
        );
        assert_eq!(told_as("snack", "done", Some("banana"), None).0, "Buzdolabından bir şey atıştırdım.");
        assert_eq!(item_of("snack", Some("potato_chips")), Some(crate::rules::snacks::PANTRY));
        assert_eq!(item_of("snack", Some("yogurt")), Some("fridge"));
        assert_eq!(item_of("fruit", Some("banana")), Some("kitchen_island"));
        assert_eq!(item_of("snack", None), Some("fridge"));
        assert_eq!(anim_of("snack", Some("yogurt")), "snack.yogurt");
        assert_eq!(anim_of("snack", Some("banana")), "snack");
        assert_eq!(anim_of("coffee", Some("yogurt")), "coffee");
        assert_eq!(base_ms("snack"), 30_000);
        assert_eq!(base_ms("fruit"), 30_000);
        assert_eq!(affects("snack"), crate::rules::NONE_AFFECTED);
        for s in crate::rules::snacks::SNACKS {
            let kind = s.menu.as_str();
            let id = anim_of(kind, Some(s.id));
            let a = crate::anims::get(&id).unwrap_or_else(|| panic!("{id}"));
            assert_eq!(a.item.as_deref(), item_of(kind, Some(s.id)), "{id}");
            for status in ["done", "cut", "cancelled"] {
                let (tr, en) = told_as(kind, status, Some(s.id), None);
                assert!(tr.contains(if status == "cut" { s.acc } else { s.tr }) && en.contains(s.en), "{tr} / {en}");
            }
        }
    }

    #[test]
    fn the_bar_plays_one_move_per_drink_and_tells_which_drink_was_made_and_drunk() {
        assert_eq!(item_of("bar", Some("negroni")), Some("bar_counter"));
        assert_eq!(anim_of("bar", Some("negroni")), "bar.negroni");
        assert_eq!(anim_of("wine", Some("negroni")), "wine");
        assert!(is_leisure("bar") && crate::drunk::is_alcohol("bar"));
        let made = |variant: Option<&str>| {
            let mut t = told("bar", "done", false, false, 240_000);
            t.variant = variant.map(str::to_string);
            told_line(&t, None).unwrap()
        };
        assert_eq!(
            made(Some("negroni")),
            (
                "Barda negroni hazırlayıp içtim.".to_string(),
                "I made myself a negroni at the bar and drank it.".to_string()
            )
        );
        assert_eq!(made(Some("aperol_spritz")).1, "I made myself an Aperol spritz at the bar and drank it.");
        assert_eq!(made(Some("pina_colada")).0, "Barda piña colada hazırlayıp içtim.");
        assert_eq!(
            made(None),
            (
                "Barda bir içki hazırlayıp içtim.".to_string(),
                "I made myself a drink at the bar and drank it.".to_string()
            )
        );
        let mut cut = told("bar", "cut", false, false, 60_000);
        cut.variant = Some("whisky".into());
        assert_eq!(
            told_line(&cut, None).unwrap(),
            (
                "Barda viski hazırlama yarıda kaldı.".to_string(),
                "My whisky at the bar was cut short.".to_string()
            )
        );
        for d in crate::rules::bar::DRINKS {
            assert!(crate::anims::get(&anim_of("bar", Some(d.id))).is_some(), "{}", d.id);
        }
    }

    #[test]
    fn every_kind_has_one_item_in_the_layout_a_duration_and_a_phrase() {
        let all: Vec<Kind> = kinds().collect();
        assert_eq!(all.len(), LIFE.len() + LEISURE.len() + ASKED.len() + STAGED.len() + CHORE_ITEMS.len());
        for k in &all {
            assert!(base_ms(k.name) > 0, "{}", k.name);
            assert!(phrase_of(k.name).is_some(), "{}", k.name);
            if k.name != EXERCISE {
                assert!(house().copies_of(k.item).next().is_some(), "{}: {}", k.name, k.item);
            }
        }
        for (v, item) in EXERCISES {
            assert!(house().copies_of(item).next().is_some(), "{v}");
            assert_eq!(item_of(EXERCISE, Some(v)), Some(item));
            assert_eq!(anim_of(EXERCISE, Some(v)), format!("exercise.{v}"));
        }
        assert_eq!(item_of(EXERCISE, None), None);
        assert_eq!(anim_of("coffee", None), "coffee");
    }

    #[test]
    fn needs_activities_affect_their_need_and_every_pastime_affects_none() {
        let pairs: Vec<(&str, &str)> = LIFE.iter().map(|(n, _, _, _)| (*n, affects(n))).collect();
        assert_eq!(
            pairs,
            [
                ("eat", "hunger"),
                ("drink", "thirst"),
                ("sleep", "sleep"),
                ("shower", "hygiene"),
                ("brush", "oral"),
                ("toilet", "toilet"),
                ("exercise", "movement")
            ]
        );
        for (name, _) in LEISURE {
            assert_eq!(affects(name), "none", "{name}");
            assert!(is_leisure(name));
        }
        let short: Vec<&str> = kinds().filter(|k| k.short).map(|k| k.name).collect();
        assert_eq!(short, ["drink", "shower", "brush", "toilet"]);
    }

    #[test]
    fn durations_follow_the_tables_and_minutes_only_count_for_sleep_and_exercise() {
        assert_eq!(planned_ms("eat", None, &RULES), 120_000);
        assert_eq!(planned_ms("drink", Some(9), &RULES), 15_000);
        assert_eq!(planned_ms("sleep", None, &RULES), 3_600_000);
        assert_eq!(planned_ms("sleep", Some(20), &RULES), 1_200_000);
        assert_eq!(planned_ms("exercise", Some(3), &RULES), 180_000);
        assert_eq!(planned_ms("read", None, &RULES), 120_000);
        assert_eq!(planned_ms("chess", None, &RULES), 90_000);
        assert_eq!(minutes_range("sleep", &RULES), Some((1, 60)));
        assert_eq!(minutes_range("exercise", &RULES), Some((1, 5)));
        assert_eq!(minutes_range("eat", &RULES), None);
    }

    #[test]
    fn multi_stop_moves_go_through_their_stops() {
        let food = house().copies_of("synthesizer_food").next().unwrap();
        let table = house().copies_of("dining_table").next().unwrap();
        assert_eq!(stops("eat", food), vec![point(food.stand), point(table.stand)]);
        let shelf = house().copies_of("bookshelf").next().unwrap();
        let chair = house().copies_of("armchair").next().unwrap();
        assert_eq!(stops("read", shelf), vec![point(shelf.stand), point(chair.stand), point(shelf.stand)]);
        let bed = house().copies_of("bed").next().unwrap();
        assert_eq!(stops("read", bed), vec![point(bed.alt.as_ref().unwrap().stand)]);
        assert_eq!(anim_of(READ, Some("bookshelf")), "read");
        assert_eq!(anim_of(READ, Some("bed")), "read.bed");
        assert_eq!(item_of(READ, Some("bed")), Some("bed"));
        assert_eq!(item_of(READ, None), Some("bookshelf"));
        let mut spots: Vec<&str> = spots_of(READ, None).iter().map(|i| i.item.as_str()).collect();
        spots.dedup();
        assert_eq!(spots, vec!["bookshelf", "bed", "park_bench", "park_lawn", "plaj_lounger"]);
        let lounger = house().copies_of("plaj_lounger").next().unwrap();
        let beach_shelf = house().copies_of("plaj_book_shelf").next().unwrap();
        assert_eq!(
            stops("read", lounger),
            vec![point(beach_shelf.stand), point(lounger.stand), point(beach_shelf.stand)],
            "a book read on a beach lounger comes from the beach's shelf and goes back to it"
        );
        let wine = house().copies_of("wine_corner").next().unwrap();
        assert_eq!(stops("wine", wine), vec![point(wine.stand), point(wine.alt.as_ref().unwrap().stand)]);
        let ashtray = house().copies_of("ashtray_stand").next().unwrap();
        assert_eq!(stops("cigarette", ashtray), vec![point(ashtray.stand)]);
        let samovar = house().copies_of("samovar").next().unwrap();
        let seat = point(samovar.alt.as_ref().unwrap().stand);
        assert_eq!(stops("tea", samovar), vec![point(samovar.stand), seat, point(samovar.stand)]);
        let stove = house().copies_of("sand_stove").next().unwrap();
        assert_eq!(
            stops("turkish_coffee", stove),
            vec![point(stove.stand), point(stove.alt.as_ref().unwrap().stand), point(stove.stand)]
        );
        let ice = house().copies_of("ice_cream_counter").next().unwrap();
        assert_eq!(stops("ice_cream", ice), vec![point(ice.stand), point(ice.alt.as_ref().unwrap().stand)]);
        let bench = house().copies_of("bench").nth(3).unwrap();
        assert_eq!(stops("bench", bench), vec![point(bench.stand)]);
    }

    #[test]
    fn a_cigarette_takes_three_to_five_minutes_and_a_cigar_ten_to_twenty() {
        assert_eq!(span_ms("cigarette"), Some((180_000, 300_000)));
        assert_eq!(span_ms("cigar"), Some((600_000, 1_200_000)));
        assert_eq!(span_ms("tea"), None);
        for roll in [0, 1, 59, 60, 61, 120, 121, 99_999] {
            let c = spanned_ms("cigarette", roll).unwrap();
            assert!((180_000..=300_000).contains(&c) && c.is_multiple_of(1000), "{c}");
            let g = spanned_ms("cigar", roll).unwrap();
            assert!((600_000..=1_200_000).contains(&g) && g.is_multiple_of(1000), "{g}");
        }
        assert_eq!(spanned_ms("cigarette", 120), Some(300_000));
        assert_eq!(spanned_ms("tea", 5), None);
    }

    #[test]
    fn terrace_facts_are_told_in_the_first_person() {
        let done = |kind: &str| {
            note_lines(
                &NoteFacts {
                    since: vec![told(kind, "done", false, false, 60_000)],
                    ..NoteFacts::default()
                },
                &RULES,
            )
        };
        assert_eq!(done("cigarette").tr, ["Terasta sigara içtim."]);
        assert_eq!(done("cigarette").en, ["I smoked a cigarette on the terrace."]);
        assert_eq!(done("tea").tr, ["Semaverden çay içtim."]);
        assert_eq!(done("turkish_coffee").tr, ["Kumda Türk kahvesi pişirip içtim."]);
        assert_eq!(done("turkish_coffee").en, ["I made Turkish coffee on hot sand and drank it."]);
        assert_eq!(done("ice_cream").tr, ["Terasta dondurma yedim."]);
        assert_eq!(done("cigar").tr, ["Terasta puro içtim."]);
        let cut = note_lines(
            &NoteFacts {
                since: vec![told("cigar", "cut", false, false, 300_000)],
                ..NoteFacts::default()
            },
            &RULES,
        );
        assert_eq!(cut.tr, ["Puroyu yarıda bıraktım."]);
        assert_eq!(cut.en, ["I left the cigar half smoked."]);
        let job = note_lines(
            &NoteFacts {
                interrupted: Some(told("cigar", "cut", false, false, 300_000)),
                ..NoteFacts::default()
            },
            &RULES,
        );
        assert_eq!(job.tr, ["Bu iş geldiğinde terasta puro içiyordum, puroyu yarıda bıraktım."]);
        assert_eq!(job.en, ["This job came in, so I left the cigar half smoked."]);
        let tea = note_lines(
            &NoteFacts {
                since: vec![told("tea", "cut", false, false, 30_000)],
                ..NoteFacts::default()
            },
            &RULES,
        );
        assert_eq!(tea.tr, ["Çay yarıda kaldı."]);
    }

    #[test]
    fn times_go_out_and_come_in_as_iso_8601() {
        assert_eq!(iso(0), "1970-01-01T00:00:00.000Z");
        assert_eq!(iso(1_797_993_000_123), "2026-12-23T02:30:00.123Z");
        assert_eq!(parse_iso("2026-12-23T02:30:00.123Z"), Some(1_797_993_000_123));
        assert_eq!(parse_iso("2026-12-23T05:30:00+03:00"), Some(1_797_993_000_000));
        assert_eq!(parse_iso("2026-12-23"), Some(1_797_984_000_000));
        assert_eq!(parse_iso("2024-02-29T23:59:59Z").map(iso).as_deref(), Some("2024-02-29T23:59:59.000Z"));
        assert_eq!(parse_iso("yarın"), None);
        assert_eq!(parse_iso("2026-13-01"), None);
    }

    #[test]
    fn a_forced_activity_is_told_as_the_agents_own_act() {
        let facts = NoteFacts {
            needs: None,
            since: vec![told("shower", "done", true, false, 60_000)],
            ..NoteFacts::default()
        };
        let lines = note_lines(&facts, &RULES);
        assert_eq!(lines.tr, ["Dayanamadım, gidip duş aldım."]);
        assert_eq!(lines.en, ["I couldn't hold out, so I took a shower."]);
        let slept = note_lines(
            &NoteFacts {
                since: vec![told("sleep", "done", true, false, 54 * 60_000)],
                ..NoteFacts::default()
            },
            &RULES,
        );
        assert_eq!(slept.tr, ["Dayanamadım, gidip 54 dakika uyudum."]);
    }

    #[test]
    fn the_note_lists_needs_then_activities_with_only_the_last_engine_pastime_then_the_interruption_then_leftovers() {
        let facts = NoteFacts {
            needs: Some([100.0, 60.0, 40.0, 10.0, 80.0, 50.0, 25.0]),
            since: vec![
                told("coffee", "done", false, true, 45_000),
                told("eat", "done", false, false, 120_000),
                told("plants", "done", false, true, 30_000),
                told("read", "cut", false, false, 30_000),
                told("bench", "done", false, true, 30_000),
                told("drink", "cancelled", false, false, 0),
            ],
            interrupted: Some(told("sleep", "cut", false, false, 20 * 60_000)),
            leftovers: vec![Told {
                reason: Some("closed".into()),
                ..told("exercise", "cut", false, false, 60_000)
            }],
        };
        let lines = note_lines(&facts, &RULES);
        assert_eq!(
            lines.tr,
            [
                "Tokum.",
                "Biraz su içebilirim.",
                "Uykum var.",
                "Çok kirlendim.",
                "Ağzım tertemiz.",
                "Az tuvaletim var.",
                "Uzun süredir hareketsizim.",
                "Yemek yedim.",
                "Kitap okuma yarıda kaldı.",
                "Koridor bankında oturdum.",
                "Sıradaki su içme işi iptal oldu.",
                "20 dakika uyudum; bu iş gelince yarıda bıraktım.",
                "Yarım kalan: spor (evren kapandı)."
            ]
        );
        assert_eq!(lines.en[7], "I ate a meal.");
        assert_eq!(lines.en[11], "I slept for 20 minutes; this job cut it short.");
        assert_eq!(lines.en[9], "I sat on a corridor bench.");
        assert_eq!(lines.tr.len(), lines.en.len());
        let closed = note_lines(&NoteFacts::default(), &RULES);
        assert!(closed.tr.is_empty(), "a closed world gives no need sentences");
    }

    #[test]
    fn a_cut_sleep_is_told_with_the_minutes_it_really_slept_and_a_cut_workout_or_meal_as_met() {
        let facts = NoteFacts {
            needs: None,
            since: vec![
                told("sleep", "cut", false, false, 60_000),
                told("exercise", "cut", false, false, 2 * 60_000),
                told("sleep", "cut", true, false, 7 * 60_000),
                told("sleep", "done", false, false, 45 * 60_000),
                told("eat", "cut", false, false, 30_000),
            ],
            interrupted: Some(told("sleep", "cut", false, false, 10_000)),
            ..NoteFacts::default()
        };
        let lines = note_lines(&facts, &RULES);
        assert_eq!(
            lines.tr,
            [
                "1 dakika uyudum, sonra yarıda kaldı.",
                "Spor yaptım.",
                "Dayanamadım, gidip 7 dakika uyudum, sonra yarıda kaldı.",
                "45 dakika uyudum.",
                "Yemek yedim.",
                "1 dakika uyudum; bu iş gelince yarıda bıraktım.",
            ]
        );
        assert_eq!(
            lines.en,
            [
                "I slept for 1 minute before it was cut short.",
                "I worked out.",
                "I couldn't hold out, so I slept for 7 minutes before it was cut short.",
                "I slept for 45 minutes.",
                "I ate a meal.",
                "I slept for 1 minute; this job cut it short.",
            ]
        );
    }

    #[test]
    fn the_engine_never_picks_the_same_pastime_twice_in_a_row() {
        let mut last = None;
        let mut seen = std::collections::HashSet::new();
        for roll in 0..2000 {
            let next = pick_leisure(last, random_below(1000) + roll, true, true, true);
            assert_ne!(Some(next), last);
            seen.insert(next);
            last = Some(next);
        }
        assert_eq!(seen.len(), LEISURE.len(), "every pastime comes up");
        for (name, _) in LEISURE {
            for roll in 0..LEISURE.len() {
                assert_ne!(pick_leisure(Some(name), roll, true, true, true), name);
            }
        }
    }

    #[test]
    fn shave_and_beard_trim_are_only_picked_for_a_look_with_facial_hair() {
        let mut bare = std::collections::HashSet::new();
        let mut bearded = std::collections::HashSet::new();
        for seed in 0..60 {
            let mut rng = Seeded::new(RULES.life_seed, seed);
            for hour in [7, 9, 19, 21] {
                for _ in 0..20 {
                    if let Some((name, _)) = pick_pastime(&mut rng, &Recent::default(), hour, false, &RULES, None, true, true) {
                        bare.insert(name);
                    }
                    if let Some((name, _)) = pick_pastime(&mut rng, &Recent::default(), hour, true, &RULES, None, true, true) {
                        bearded.insert(name);
                    }
                }
            }
        }
        for roll in 0..LEISURE.len() * 4 {
            bare.insert(pick_leisure(None, roll, false, true, true));
        }
        for kind in crate::rules::FACIAL_HAIR_KINDS {
            assert!(!bare.contains(kind), "{kind} is never picked without facial hair");
            assert!(bearded.contains(kind), "{kind} is picked with facial hair");
            assert!(!offered(kind, false) && offered(kind, true));
        }
        assert!(offered("face_wash", false) && offered("makeup", false));
    }

    #[test]
    fn turkish_capitals_keep_the_dotted_i() {
        assert_eq!(capital_tr("iç bahçede oturdum."), "İç bahçede oturdum.");
        assert_eq!(capital_tr("ılık"), "Ilık");
        assert_eq!(capital_tr("şarap"), "Şarap");
    }

    #[test]
    fn personal_care_takes_three_to_ten_minutes_at_the_washbasin_or_the_vanity_and_changes_no_need() {
        use crate::rules::{CARE_KINDS, CARE_MS_MAX, CARE_MS_MIN};
        for kind in CARE_KINDS {
            let k = super::kind(kind).unwrap_or_else(|| panic!("{kind}"));
            assert_eq!(k.class, Class::Leisure, "{kind}");
            assert_eq!(affects(kind), "none", "{kind}");
            assert!(LEISURE.iter().any(|(n, _)| *n == kind), "the engine may pick {kind}");
            assert!(["washbasin", "vanity"].contains(&k.item), "{kind}");
            assert!(!copies(k.item).is_empty(), "{kind}");
            let ms = planned_ms(kind, None, &RULES);
            assert!((CARE_MS_MIN..=CARE_MS_MAX).contains(&ms), "{kind}: {ms}");
        }
        assert_eq!(affects("shower"), "hygiene");
        assert_eq!(affects("brush"), "oral");
        for (lang, text) in [(crate::text::Lang::Tr, "her biri"), (crate::text::Lang::En, "each lasts")] {
            let d = crate::text::say(crate::text::Code::LiveDescription, lang);
            assert!(d.contains(&format!("{text} {}-{} ", CARE_MS_MIN / 60_000, CARE_MS_MAX / 60_000)), "{d}");
        }
    }

    #[test]
    fn personal_care_facts_are_told_in_the_first_person() {
        let lines = |t: Told| {
            note_lines(
                &NoteFacts {
                    since: vec![t],
                    ..NoteFacts::default()
                },
                &RULES,
            )
        };
        let done = |kind: &str| lines(told(kind, "done", false, false, 180_000));
        assert_eq!(done("face_wash").tr, ["Lavaboda yüzümü yıkadım."]);
        assert_eq!(done("face_wash").en, ["I washed my face at the washbasin."]);
        assert_eq!(done("shave").tr, ["Lavaboda tıraş oldum."]);
        assert_eq!(done("beard_trim").en, ["I trimmed my beard at the washbasin."]);
        assert_eq!(done("hair_comb").tr, ["Aynanın karşısında saçımı taradım."]);
        assert_eq!(done("hair_dry").en, ["I dried my hair with the hair dryer."]);
        assert_eq!(done("face_mask").tr, ["Yüzüme maske yaptım."]);
        assert_eq!(done("cream").en, ["I put cream on my face."]);
        assert_eq!(done("makeup").tr, ["Makyaj masasında makyaj yaptım."]);
        assert_eq!(done("nail_clip").en, ["I clipped my nails."]);
        assert_eq!(done("nail_polish").tr, ["Tırnaklarıma oje sürdüm."]);
        assert_eq!(done("perfume").en, ["I put on perfume."]);
        let cut = lines(told("shave", "cut", false, false, 60_000));
        assert_eq!(
            (cut.tr.as_slice(), cut.en.as_slice()),
            (
                ["Tıraş yarıda kaldı.".to_string()].as_slice(),
                ["My shave was cut short.".to_string()].as_slice()
            )
        );
        let job = note_lines(
            &NoteFacts {
                interrupted: Some(told("nail_polish", "cut", false, false, 60_000)),
                ..NoteFacts::default()
            },
            &RULES,
        );
        assert_eq!(job.tr, ["Bu iş geldiğinde tırnaklarıma oje sürüyordum, yarıda bıraktım."]);
        assert_eq!(job.en, ["This job cut my nail polish short."]);
    }

    #[test]
    fn a_nap_is_told_in_the_first_person_with_its_seat_and_minutes_and_a_cut_one_as_waking() {
        let nap = |status: &str, ran: i64, seat: &str| Told {
            variant: Some(seat.into()),
            ..told(NAP, status, false, false, ran)
        };
        let lines = note_lines(
            &NoteFacts {
                since: vec![
                    nap("done", 15 * 60_000, "sofa"),
                    nap("done", 10 * 60_000, "armchair"),
                    nap("cut", 3 * 60_000, "window_seat"),
                ],
                ..NoteFacts::default()
            },
            &RULES,
        );
        assert_eq!(
            lines.tr,
            ["Kanepede 15 dakika kestirdim.", "Tekli koltukta 10 dakika kestirdim.", "Kestirirken uyandım."]
        );
        assert_eq!(
            lines.en,
            [
                "I napped on the sofa for 15 minutes.",
                "I napped in the armchair for 10 minutes.",
                "I woke up from my nap."
            ]
        );
        let woke = note_lines(
            &NoteFacts {
                interrupted: Some(nap("cut", 60_000, "hanging_chair")),
                ..NoteFacts::default()
            },
            &RULES,
        );
        assert_eq!(
            (woke.tr.as_slice(), woke.en.as_slice()),
            (
                ["Kestirirken uyandım.".to_string()].as_slice(),
                ["I woke up from my nap.".to_string()].as_slice()
            )
        );
        assert_eq!(affects(NAP), "none");
        assert!(is_leisure(NAP));
        assert_eq!(planned_ms(NAP, None, &RULES), RULES.nap_minutes * 60_000);
        assert_eq!(minutes_range(NAP, &RULES), Some((5, 30)));
        assert!(!LEISURE.iter().any(|(k, _)| *k == NAP), "the engine never naps on its own");
    }
}
