#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Named {
    pub id: &'static str,
    pub tr: &'static str,
    pub en: &'static str,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Swatch {
    pub id: &'static str,
    pub tr: &'static str,
    pub en: &'static str,
    pub tone: &'static str,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Style {
    pub id: &'static str,
    pub tr: &'static str,
    pub en: &'static str,
    pub modelled: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Slot {
    OnePiece,
    Top,
    Outer,
    Bottom,
    Shoes,
    Socks,
    Head,
    Eyewear,
    Extra,
}

impl Slot {
    pub const ALL: [Slot; 9] = [
        Slot::OnePiece,
        Slot::Top,
        Slot::Outer,
        Slot::Bottom,
        Slot::Shoes,
        Slot::Socks,
        Slot::Head,
        Slot::Eyewear,
        Slot::Extra,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            Slot::OnePiece => "one_piece",
            Slot::Top => "top",
            Slot::Outer => "outer",
            Slot::Bottom => "bottom",
            Slot::Shoes => "shoes",
            Slot::Socks => "socks",
            Slot::Head => "head",
            Slot::Eyewear => "eyewear",
            Slot::Extra => "extra",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Modelled {
    No,
    Yes,
    UnderOuter,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Piece {
    pub id: &'static str,
    pub tr: &'static str,
    pub en: &'static str,
    pub slot: Slot,
    pub coloured: bool,
    pub patterned: bool,
    pub modelled: Modelled,
}

const fn piece(id: &'static str, tr: &'static str, en: &'static str, slot: Slot, coloured: bool, patterned: bool, modelled: Modelled) -> Piece {
    Piece {
        id,
        tr,
        en,
        slot,
        coloured,
        patterned,
        modelled,
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Shortcut {
    pub id: &'static str,
    pub tr: &'static str,
    pub en: &'static str,
    pub pieces: &'static [&'static str],
    pub fixed: &'static [(&'static str, &'static str)],
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Delta {
    pub part: &'static str,
    pub width: f64,
    pub depth: f64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Build {
    pub id: &'static str,
    pub tr: &'static str,
    pub en: &'static str,
    pub modelled: bool,
    pub deltas: &'static [Delta],
}

const fn delta(part: &'static str, width: f64, depth: f64) -> Delta {
    Delta { part, width, depth }
}

pub const PLAIN: &str = "plain";
pub const MEDIUM: &str = "medium";
pub const NO_BEARD: &str = "none";
pub const BALD: &str = "bald";
pub const JACKET: &str = "jacket";
pub const TSHIRT: &str = "tshirt";
pub const TROUSERS: &str = "trousers";
pub const TRAINERS: &str = "trainers";
pub const NO_SOCKS: &str = "no_socks";
pub const BAREFOOT: &str = "barefoot";

pub const COLOURS: [Swatch; 12] = [
    Swatch {
        id: "black",
        tr: "siyah",
        en: "black",
        tone: "#1f2125",
    },
    Swatch {
        id: "white",
        tr: "beyaz",
        en: "white",
        tone: "#f2f2ef",
    },
    Swatch {
        id: "grey",
        tr: "gri",
        en: "grey",
        tone: "#8a8f98",
    },
    Swatch {
        id: "navy",
        tr: "lacivert",
        en: "navy",
        tone: "#26304f",
    },
    Swatch {
        id: "blue",
        tr: "mavi",
        en: "blue",
        tone: "#3a63b8",
    },
    Swatch {
        id: "green",
        tr: "yeşil",
        en: "green",
        tone: "#2f7d4f",
    },
    Swatch {
        id: "red",
        tr: "kırmızı",
        en: "red",
        tone: "#c23b3b",
    },
    Swatch {
        id: "orange",
        tr: "turuncu",
        en: "orange",
        tone: "#e07b2e",
    },
    Swatch {
        id: "yellow",
        tr: "sarı",
        en: "yellow",
        tone: "#e8c63a",
    },
    Swatch {
        id: "pink",
        tr: "pembe",
        en: "pink",
        tone: "#e58fb1",
    },
    Swatch {
        id: "purple",
        tr: "mor",
        en: "purple",
        tone: "#6a4c93",
    },
    Swatch {
        id: "brown",
        tr: "kahverengi",
        en: "brown",
        tone: "#6b4a35",
    },
];

pub const HAIR_COLOURS: [Swatch; 6] = [
    Swatch {
        id: "black",
        tr: "siyah",
        en: "black",
        tone: "#1c1a1a",
    },
    Swatch {
        id: "brown",
        tr: "kahverengi",
        en: "brown",
        tone: "#4a3022",
    },
    Swatch {
        id: "blond",
        tr: "sarı",
        en: "blond",
        tone: "#d9b86a",
    },
    Swatch {
        id: "red",
        tr: "kızıl",
        en: "red",
        tone: "#a4472a",
    },
    Swatch {
        id: "grey",
        tr: "gri",
        en: "grey",
        tone: "#8d8d8d",
    },
    Swatch {
        id: "white",
        tr: "beyaz",
        en: "white",
        tone: "#e8e6e1",
    },
];

pub const SKINS: [Swatch; 6] = [
    Swatch {
        id: "very_light",
        tr: "çok açık",
        en: "very light",
        tone: "#f7dfcc",
    },
    Swatch {
        id: "light",
        tr: "açık",
        en: "light",
        tone: "#eec3a0",
    },
    Swatch {
        id: "wheat",
        tr: "buğday",
        en: "wheat",
        tone: "#d6a47c",
    },
    Swatch {
        id: "tan",
        tr: "esmer",
        en: "tan",
        tone: "#b07a55",
    },
    Swatch {
        id: "dark",
        tr: "koyu",
        en: "dark",
        tone: "#7e5238",
    },
    Swatch {
        id: "very_dark",
        tr: "çok koyu",
        en: "very dark",
        tone: "#4f3224",
    },
];

pub const EYES: [Swatch; 6] = [
    Swatch {
        id: "brown",
        tr: "kahverengi",
        en: "brown",
        tone: "#5a3a22",
    },
    Swatch {
        id: "hazel",
        tr: "ela",
        en: "hazel",
        tone: "#8a6a3a",
    },
    Swatch {
        id: "green",
        tr: "yeşil",
        en: "green",
        tone: "#4f7a4a",
    },
    Swatch {
        id: "blue",
        tr: "mavi",
        en: "blue",
        tone: "#4a6fa5",
    },
    Swatch {
        id: "grey",
        tr: "gri",
        en: "grey",
        tone: "#7d8590",
    },
    Swatch {
        id: "black",
        tr: "siyah",
        en: "black",
        tone: "#1d2029",
    },
];

pub const PATTERNS: [Named; 5] = [
    Named {
        id: PLAIN,
        tr: "düz",
        en: "plain",
    },
    Named {
        id: "striped",
        tr: "çizgili",
        en: "striped",
    },
    Named {
        id: "checked",
        tr: "kareli",
        en: "checked",
    },
    Named {
        id: "dotted",
        tr: "puantiyeli",
        en: "polka-dot",
    },
    Named {
        id: "camo",
        tr: "kamuflaj",
        en: "camouflage",
    },
];

pub const HAIR_STYLES: [Style; 7] = [
    Style {
        id: BALD,
        tr: "kel",
        en: "bald",
        modelled: true,
    },
    Style {
        id: "short",
        tr: "kısa",
        en: "short",
        modelled: true,
    },
    Style {
        id: "bob",
        tr: "küt",
        en: "bob",
        modelled: true,
    },
    Style {
        id: "long",
        tr: "uzun",
        en: "long",
        modelled: true,
    },
    Style {
        id: "ponytail",
        tr: "atkuyruğu",
        en: "ponytail",
        modelled: true,
    },
    Style {
        id: "bun",
        tr: "topuz",
        en: "bun",
        modelled: true,
    },
    Style {
        id: "afro",
        tr: "afro",
        en: "afro",
        modelled: true,
    },
];

pub const BEARDS: [Style; 8] = [
    Style {
        id: NO_BEARD,
        tr: "yok",
        en: "none",
        modelled: true,
    },
    Style {
        id: "stubble",
        tr: "kirli sakal",
        en: "stubble",
        modelled: true,
    },
    Style {
        id: "moustache",
        tr: "bıyık",
        en: "moustache",
        modelled: true,
    },
    Style {
        id: "thick_moustache",
        tr: "kalın bıyık",
        en: "thick moustache",
        modelled: true,
    },
    Style {
        id: "goatee",
        tr: "keçi sakalı",
        en: "goatee",
        modelled: true,
    },
    Style {
        id: "sideburns",
        tr: "favori",
        en: "sideburns",
        modelled: true,
    },
    Style {
        id: "short_beard",
        tr: "kısa sakal",
        en: "short beard",
        modelled: true,
    },
    Style {
        id: "long_beard",
        tr: "uzun sakal",
        en: "long beard",
        modelled: true,
    },
];

pub const PIECES: [Piece; 44] = [
    piece("dress", "elbise", "dress", Slot::OnePiece, true, true, Modelled::Yes),
    piece("jumpsuit", "tulum", "jumpsuit", Slot::OnePiece, true, true, Modelled::Yes),
    piece("bathrobe", "bornoz", "bathrobe", Slot::OnePiece, true, true, Modelled::Yes),
    piece("swimsuit", "mayo", "swimsuit", Slot::OnePiece, true, true, Modelled::Yes),
    piece(TSHIRT, "tişört", "T-shirt", Slot::Top, true, true, Modelled::Yes),
    piece("long_sleeve", "uzun kollu", "long-sleeved top", Slot::Top, true, true, Modelled::Yes),
    piece("shirt", "gömlek", "shirt", Slot::Top, true, true, Modelled::Yes),
    piece("sweater", "kazak", "sweater", Slot::Top, true, true, Modelled::Yes),
    piece("hoodie", "kapüşonlu", "hoodie", Slot::Top, true, true, Modelled::Yes),
    piece("tank_top", "atlet", "tank top", Slot::Top, true, true, Modelled::Yes),
    piece("pyjama_top", "pijama üstü", "pyjama top", Slot::Top, true, true, Modelled::Yes),
    piece("swim_shirt", "yüzme tişörtü", "swim shirt", Slot::Top, true, true, Modelled::Yes),
    piece(JACKET, "ceket", "jacket", Slot::Outer, true, true, Modelled::Yes),
    piece("jeans", "kot", "jeans", Slot::Bottom, true, true, Modelled::Yes),
    piece(TROUSERS, "kumaş pantolon", "trousers", Slot::Bottom, true, true, Modelled::Yes),
    piece("joggers", "eşofman altı", "joggers", Slot::Bottom, true, true, Modelled::Yes),
    piece("shorts", "şort", "shorts", Slot::Bottom, true, true, Modelled::Yes),
    piece("skirt", "etek", "skirt", Slot::Bottom, true, true, Modelled::Yes),
    piece("leggings", "tayt", "leggings", Slot::Bottom, true, true, Modelled::Yes),
    piece("pyjama_bottoms", "pijama altı", "pyjama bottoms", Slot::Bottom, true, true, Modelled::Yes),
    piece("swim_shorts", "deniz şortu", "swim shorts", Slot::Bottom, true, true, Modelled::Yes),
    piece(TRAINERS, "spor ayakkabı", "trainers", Slot::Shoes, true, false, Modelled::Yes),
    piece("dress_shoes", "klasik ayakkabı", "dress shoes", Slot::Shoes, true, false, Modelled::Yes),
    piece("boots", "bot", "boots", Slot::Shoes, true, false, Modelled::Yes),
    piece("heels", "topuklu", "heels", Slot::Shoes, true, false, Modelled::Yes),
    piece("sandals", "sandalet", "sandals", Slot::Shoes, true, false, Modelled::Yes),
    piece("slippers", "terlik", "slippers", Slot::Shoes, true, false, Modelled::Yes),
    piece(BAREFOOT, "çıplak ayak", "bare feet", Slot::Shoes, false, false, Modelled::Yes),
    piece(NO_SOCKS, "çorapsız", "no socks", Slot::Socks, false, false, Modelled::Yes),
    piece("short_socks", "kısa çorap", "short socks", Slot::Socks, true, false, Modelled::Yes),
    piece("long_socks", "uzun çorap", "long socks", Slot::Socks, true, false, Modelled::Yes),
    piece(
        "over_knee_socks",
        "diz üstü çorap",
        "over-the-knee socks",
        Slot::Socks,
        true,
        false,
        Modelled::Yes,
    ),
    piece("hat", "şapka", "hat", Slot::Head, true, true, Modelled::Yes),
    piece("beanie", "bere", "beanie", Slot::Head, true, true, Modelled::Yes),
    piece("cap", "kasket", "flat cap", Slot::Head, true, true, Modelled::Yes),
    piece("glasses", "gözlük", "glasses", Slot::Eyewear, true, false, Modelled::Yes),
    piece("sunglasses", "güneş gözlüğü", "sunglasses", Slot::Eyewear, true, false, Modelled::Yes),
    piece("scarf", "atkı", "scarf", Slot::Extra, true, true, Modelled::Yes),
    piece("tie", "kravat", "tie", Slot::Extra, true, true, Modelled::Yes),
    piece("necklace", "kolye", "necklace", Slot::Extra, true, false, Modelled::Yes),
    piece("earrings", "küpe", "earrings", Slot::Extra, true, false, Modelled::Yes),
    piece("watch", "saat", "watch", Slot::Extra, true, false, Modelled::Yes),
    piece("backpack", "sırt çantası", "backpack", Slot::Extra, true, true, Modelled::Yes),
    piece("headphones", "kulaklık", "headphones", Slot::Extra, true, false, Modelled::Yes),
];

pub const SHORTCUTS: [Shortcut; 6] = [
    Shortcut {
        id: "tshirt_jeans",
        tr: "tişört ve kot",
        en: "T-shirt and jeans",
        pieces: &[TSHIRT, "jeans"],
        fixed: &[],
    },
    Shortcut {
        id: "hoodie_joggers",
        tr: "kapüşonlu ve eşofman",
        en: "hoodie and joggers",
        pieces: &["hoodie", "joggers"],
        fixed: &[],
    },
    Shortcut {
        id: "shirt_trousers",
        tr: "gömlek ve pantolon",
        en: "shirt and trousers",
        pieces: &["shirt", TROUSERS],
        fixed: &[],
    },
    Shortcut {
        id: "suit",
        tr: "takım elbise",
        en: "suit",
        pieces: &["shirt", JACKET, TROUSERS, "tie"],
        fixed: &[("shirt", "white")],
    },
    Shortcut {
        id: "pyjamas",
        tr: "pijama",
        en: "pyjamas",
        pieces: &["pyjama_top", "pyjama_bottoms"],
        fixed: &[],
    },
    Shortcut {
        id: "tank_shorts",
        tr: "atlet ve şort",
        en: "tank top and shorts",
        pieces: &["tank_top", "shorts"],
        fixed: &[],
    },
];

pub const SLIM: [Delta; 9] = [
    delta("neck", 0.92, 0.92),
    delta("chest", 0.9, 0.9),
    delta("waist", 0.86, 0.88),
    delta("hips", 0.9, 0.9),
    delta("shoulder", 0.9, 0.9),
    delta("upperArm", 0.86, 0.86),
    delta("forearm", 0.88, 0.88),
    delta("thigh", 0.86, 0.86),
    delta("shin", 0.9, 0.9),
];

pub const LARGE: [Delta; 9] = [
    delta("neck", 1.12, 1.12),
    delta("chest", 1.12, 1.16),
    delta("waist", 1.2, 1.24),
    delta("hips", 1.12, 1.14),
    delta("shoulder", 1.1, 1.1),
    delta("upperArm", 1.16, 1.16),
    delta("forearm", 1.12, 1.12),
    delta("thigh", 1.16, 1.16),
    delta("shin", 1.1, 1.1),
];

pub const BUILDS: [Build; 3] = [
    Build {
        id: "slim",
        tr: "ince",
        en: "slim",
        modelled: true,
        deltas: &SLIM,
    },
    Build {
        id: MEDIUM,
        tr: "orta",
        en: "medium",
        modelled: true,
        deltas: &[],
    },
    Build {
        id: "large",
        tr: "iri",
        en: "large",
        modelled: true,
        deltas: &LARGE,
    },
];

pub const MAX_EXTRAS: usize = 7;
pub const TONE_SHADES_MAX: usize = 3;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct LegacyTone {
    pub main: &'static str,
    pub shades: &'static [&'static str],
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Legacy {
    pub hair_style: &'static str,
    pub hair: LegacyTone,
    pub skin: LegacyTone,
    pub eyes: LegacyTone,
    pub top: Option<LegacyTone>,
    pub outer: LegacyTone,
    pub bottom: LegacyTone,
    pub shoes: LegacyTone,
}

pub const LEGACY_MALE: Legacy = Legacy {
    hair_style: "short",
    hair: LegacyTone { main: "#3b2a24", shades: &[] },
    skin: LegacyTone {
        main: "#f1c6a4",
        shades: &["#e2b08e"],
    },
    eyes: LegacyTone { main: "#1d2029", shades: &[] },
    top: None,
    outer: LegacyTone {
        main: "#3d5a94",
        shades: &["#4a6aa8", "#33497c"],
    },
    bottom: LegacyTone { main: "#28324f", shades: &[] },
    shoes: LegacyTone {
        main: "#2b2f37",
        shades: &["#eef1f5"],
    },
};

pub const LEGACY_FEMALE: Legacy = Legacy {
    hair_style: "long",
    hair: LegacyTone { main: "#5b3626", shades: &[] },
    skin: LegacyTone {
        main: "#eec09a",
        shades: &["#ddaa84"],
    },
    eyes: LegacyTone { main: "#1d2029", shades: &[] },
    top: Some(LegacyTone { main: "#efe6d8", shades: &[] }),
    outer: LegacyTone {
        main: "#1f6168",
        shades: &["#2a737b", "#1a535a"],
    },
    bottom: LegacyTone { main: "#3b3350", shades: &[] },
    shoes: LegacyTone {
        main: "#6a4a3e",
        shades: &["#eef1f5"],
    },
};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Face {
    pub white: &'static str,
    pub mouth: &'static str,
    pub lashes: bool,
    pub brows: &'static str,
}

pub const FACE_MALE: Face = Face {
    white: "#ffffff",
    mouth: "#b8574a",
    lashes: false,
    brows: "straight",
};

pub const FACE_FEMALE: Face = Face {
    white: "#ffffff",
    mouth: "#c4645c",
    lashes: true,
    brows: "soft",
};

pub const JACKET_TRIM: &str = "#ff8a5c";
pub const TRAINER_SOLE: &str = "#eef1f5";
pub const LIGHTER_PERMILLE: u32 = 120;
pub const DEEPER_PERMILLE: u32 = 160;
pub const STUBBLE_PERMILLE: u32 = 300;
pub const STAND_BACK_PERMILLE: u32 = 1000;
pub const BELLY_OUT_PERMILLE: u32 = 500;
pub const BELLY_WIDTH_PERMILLE: u32 = 880;
pub const BELLY_HEIGHT_PERMILLE: u32 = 800;
pub const BELLY_DROP_PERMILLE: u32 = 100;
pub const BELLY_SINK_PERMILLE: u32 = 150;
pub const ARM_BULK_PERMILLE: u32 = 900;

pub const HAIR: &str = "hair";
pub const BEARD: &str = "beard";
pub const DRESS_ANIM: &str = "wardrobe";
pub const BODY: &str = "body";
pub const BUILD: &str = "build";
pub const SKIN: &str = "skin";
pub const EYE: &str = "eyes";
pub const IDENTITY: [&str; 4] = [BODY, BUILD, SKIN, EYE];
pub const DRESS_ORDER: [&str; 15] = [
    BODY,
    BUILD,
    SKIN,
    EYE,
    "one_piece",
    "top",
    "outer",
    "bottom",
    "socks",
    "shoes",
    HAIR,
    BEARD,
    EXTRA,
    "head",
    "eyewear",
];
pub const EXTRA: &str = "extra";
pub const BODIES: [Named; 2] = [
    Named {
        id: "female",
        tr: "kadın",
        en: "female",
    },
    Named {
        id: "male",
        tr: "erkek",
        en: "male",
    },
];
pub const DRESS_SWAP_PERMILLE: i64 = 560;
pub const BROWSE_BEATS: i64 = 2;
pub const DRESSING: &str = "dressing";
pub const RESTYLING: &str = "restyling";
