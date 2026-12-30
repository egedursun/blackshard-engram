use serde::Serialize;

pub const ROOM: &str = "hobi";
pub const WORK_KEY: &str = "work";
pub const MINUTES_MIN: u64 = 5;
pub const MINUTES_MAX: u64 = 15;
pub const MINUTES_DEFAULT: u64 = 10;
pub const SUMMARY_CHARS: usize = 360;

pub const KNITTING: &str = "knitting";
pub const SEWING: &str = "sewing";
pub const JIGSAW: &str = "jigsaw";
pub const SCALE_MODEL: &str = "scale_model";
pub const MODEL_TRAIN: &str = "run_model_train";
pub const BLOCK_BUILDING: &str = "block_building";
pub const ORIGAMI: &str = "origami";
pub const POTTERY: &str = "pottery";
pub const WOOD_CARVING: &str = "wood_carving";
pub const JEWELLERY: &str = "jewellery";
pub const CALLIGRAPHY: &str = "calligraphy";
pub const PAINTING: &str = "painting";
pub const JUGGLING: &str = "juggling";
pub const YOGA: &str = "yoga";
pub const MEDITATION: &str = "meditation";

pub const ART_WALL: &str = "art_wall";
pub const POTTERY_SHELF: &str = "pottery_shelf";
pub const MODEL_VITRINE: &str = "model_vitrine";
pub const ORIGAMI_TABLE: &str = "origami_table";
pub const TEXTILE_LADDER: &str = "textile_ladder";

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct Display {
    pub id: &'static str,
    pub decor: &'static str,
    pub slots: u8,
}

pub const DISPLAYS: [Display; 5] = [
    Display {
        id: ART_WALL,
        decor: "hobi tablo duvari",
        slots: 8,
    },
    Display {
        id: POTTERY_SHELF,
        decor: "comlek rafi",
        slots: 8,
    },
    Display {
        id: MODEL_VITRINE,
        decor: "maket vitrini",
        slots: 6,
    },
    Display {
        id: ORIGAMI_TABLE,
        decor: "origami sehpasi",
        slots: 6,
    },
    Display {
        id: TEXTILE_LADDER,
        decor: "orgu merdiveni",
        slots: 4,
    },
];

pub const PAINT: [&str; 8] = ["red", "orange", "yellow", "green", "teal", "blue", "purple", "pink"];
pub const GLAZES: [&str; 6] = ["white", "blue", "green", "terracotta", "black", "cream"];
pub const WOODS: [&str; 3] = ["light", "honey", "dark"];
pub const PAPERS: [&str; 7] = ["red", "orange", "yellow", "green", "blue", "purple", "white"];
pub const YARNS: [&str; 7] = ["red", "mustard", "green", "navy", "grey", "cream", "plum"];
pub const METALS: [&str; 3] = ["gold", "silver", "copper"];
pub const INKS: [&str; 2] = ["black", "indigo"];
pub const BRICKS: [&str; 5] = ["red", "yellow", "blue", "green", "white"];

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct Hobby {
    pub id: &'static str,
    pub item: &'static str,
    pub display: Option<&'static str>,
    pub works: &'static [&'static str],
    pub colours: &'static [&'static str],
    pub said: bool,
}

pub const HOBBIES: [Hobby; 15] = [
    Hobby {
        id: KNITTING,
        item: "craft_table",
        display: Some(TEXTILE_LADDER),
        works: &["scarf", "beanie", "mittens", "socks"],
        colours: &YARNS,
        said: true,
    },
    Hobby {
        id: SEWING,
        item: "craft_table",
        display: Some(TEXTILE_LADDER),
        works: &["tote_bag", "cushion_cover", "apron", "pouch"],
        colours: &YARNS,
        said: true,
    },
    Hobby {
        id: JEWELLERY,
        item: "craft_table",
        display: Some(MODEL_VITRINE),
        works: &["necklace", "bracelet", "ring", "earrings"],
        colours: &METALS,
        said: false,
    },
    Hobby {
        id: CALLIGRAPHY,
        item: "craft_table",
        display: Some(ART_WALL),
        works: &["verse", "quote", "alphabet", "monogram"],
        colours: &INKS,
        said: false,
    },
    Hobby {
        id: ORIGAMI,
        item: "craft_table",
        display: Some(ORIGAMI_TABLE),
        works: &["crane", "frog", "fox", "boat", "star", "flower", "butterfly"],
        colours: &PAPERS,
        said: true,
    },
    Hobby {
        id: POTTERY,
        item: "pottery_wheel",
        display: Some(POTTERY_SHELF),
        works: &["vase", "bowl", "cup", "jug", "plate", "teapot"],
        colours: &GLAZES,
        said: true,
    },
    Hobby {
        id: SCALE_MODEL,
        item: "workbench",
        display: Some(MODEL_VITRINE),
        works: &["ship", "airplane", "car", "castle", "lighthouse"],
        colours: &PAINT,
        said: false,
    },
    Hobby {
        id: WOOD_CARVING,
        item: "workbench",
        display: Some(POTTERY_SHELF),
        works: &["bird", "fish", "bear", "owl", "cat"],
        colours: &WOODS,
        said: false,
    },
    Hobby {
        id: PAINTING,
        item: "easel",
        display: Some(ART_WALL),
        works: &["landscape", "seascape", "still_life", "portrait", "abstract", "cityscape"],
        colours: &PAINT,
        said: false,
    },
    Hobby {
        id: MODEL_TRAIN,
        item: "train_table",
        display: None,
        works: &[],
        colours: &[],
        said: false,
    },
    Hobby {
        id: JIGSAW,
        item: "puzzle_table",
        display: Some(ART_WALL),
        works: &["mountains", "harbour", "flowers", "space", "city"],
        colours: &PAINT,
        said: false,
    },
    Hobby {
        id: BLOCK_BUILDING,
        item: "puzzle_table",
        display: Some(MODEL_VITRINE),
        works: &["house", "tower", "bridge", "robot", "rocket"],
        colours: &BRICKS,
        said: true,
    },
    Hobby {
        id: JUGGLING,
        item: "juggling_spot",
        display: None,
        works: &[],
        colours: &[],
        said: false,
    },
    Hobby {
        id: YOGA,
        item: "yoga_mat",
        display: None,
        works: &[],
        colours: &[],
        said: false,
    },
    Hobby {
        id: MEDITATION,
        item: "meditation_cushion",
        display: None,
        works: &[],
        colours: &[],
        said: false,
    },
];

#[derive(Serialize)]
struct Catalog {
    hobbies: &'static [Hobby],
    displays: &'static [Display],
}

pub fn export(dir: &std::path::Path) -> Result<(), String> {
    let text = serde_json::to_string_pretty(&Catalog {
        hobbies: &HOBBIES,
        displays: &DISPLAYS,
    })
    .map_err(|e| e.to_string())?;
    std::fs::write(dir.join("hobby.json"), format!("{text}\n")).map_err(|e| e.to_string())
}
