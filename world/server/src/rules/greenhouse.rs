use serde_json::{json, Value};

pub const ITEM: &str = "plant_bed";

pub const WATER_PLANTS: &str = "water_plants";
pub const PRUNE: &str = "prune";
pub const SOW: &str = "sow";
pub const REPOT: &str = "repot";
pub const HARVEST: &str = "harvest";
pub const PICK_FLOWERS: &str = "pick_flowers";

pub const PLANT_KEY: &str = "plant";
pub const ROOM: &str = "sera";
pub const SAME_STAND_M: f64 = 0.3;

pub const KINDS: [&str; 6] = [WATER_PLANTS, PRUNE, SOW, REPOT, HARVEST, PICK_FLOWERS];

pub const SPAN_MS: [(&str, u64, u64); 6] = [
    (WATER_PLANTS, 300_000, 900_000),
    (PRUNE, 300_000, 900_000),
    (SOW, 300_000, 900_000),
    (REPOT, 300_000, 900_000),
    (HARVEST, 300_000, 900_000),
    (PICK_FLOWERS, 300_000, 900_000),
];

pub const STAGES: [&str; 4] = ["seedling", "growing", "mature", "top"];
pub const TOP: u8 = 3;
pub const PICKED_TO: u8 = 2;

pub const WATER_FULL: f64 = 100.0;
pub const DRAIN_MS: i64 = 72 * 60 * 60 * 1000;
pub const DROOP_BELOW: f64 = 50.0;
pub const WILT_BELOW: f64 = 20.0;

pub const VASE: usize = 6;
pub const BASKET: usize = 6;

pub const VASE_PLACE: &str = "vase";
pub const BASKET_PLACE: &str = "basket";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Group {
    Fruit,
    Leaf,
    Flower,
    Succulent,
}

impl Group {
    pub fn as_str(self) -> &'static str {
        match self {
            Group::Fruit => "fruit",
            Group::Leaf => "leaf",
            Group::Flower => "flower",
            Group::Succulent => "succulent",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Station {
    Bed,
    Pot,
}

impl Station {
    pub fn as_str(self) -> &'static str {
        match self {
            Station::Bed => "bed",
            Station::Pot => "pot",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Words {
    pub name: &'static str,
    pub subject: &'static str,
    pub object: &'static str,
    pub one: &'static str,
    pub many: &'static str,
    pub eaten: &'static str,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PlantDef {
    pub id: &'static str,
    pub group: Group,
    pub station: Station,
    pub item: &'static str,
    pub default_stage: u8,
    pub also: &'static [&'static str],
    pub tr: Words,
    pub en: Words,
}

const fn w(name: &'static str, subject: &'static str, object: &'static str, one: &'static str, many: &'static str, eaten: &'static str) -> Words {
    Words {
        name,
        subject,
        object,
        one,
        many,
        eaten,
    }
}

pub const PLANTS: [PlantDef; 12] = [
    PlantDef {
        id: "domates",
        group: Group::Fruit,
        station: Station::Bed,
        item: "plant_bed_1",
        default_stage: 3,
        also: &["domatesler", "tomatoes"],
        tr: w("domates", "domatesler", "domatesleri", "domates", "domates", "domatesleri"),
        en: w("tomato", "tomatoes", "tomatoes", "tomato", "tomatoes", "tomatoes"),
    },
    PlantDef {
        id: "cilek",
        group: Group::Fruit,
        station: Station::Bed,
        item: "plant_bed_2",
        default_stage: 2,
        also: &["çilekler", "strawberries"],
        tr: w("çilek", "çilekler", "çilekleri", "çilek", "çilek", "çilekleri"),
        en: w("strawberry", "strawberries", "strawberries", "strawberry", "strawberries", "strawberries"),
    },
    PlantDef {
        id: "biber",
        group: Group::Fruit,
        station: Station::Bed,
        item: "plant_bed_3",
        default_stage: 2,
        also: &["biberler", "peppers"],
        tr: w("biber", "biberler", "biberleri", "biber", "biber", "biberleri"),
        en: w("pepper", "peppers", "peppers", "pepper", "peppers", "peppers"),
    },
    PlantDef {
        id: "marul",
        group: Group::Leaf,
        station: Station::Bed,
        item: "plant_bed_4",
        default_stage: 2,
        also: &["marullar", "lettuces"],
        tr: w("marul", "marullar", "marulları", "marul", "marul", "marulu"),
        en: w("lettuce", "lettuces", "lettuces", "head of lettuce", "heads of lettuce", "lettuce"),
    },
    PlantDef {
        id: "nane",
        group: Group::Leaf,
        station: Station::Bed,
        item: "plant_bed_5",
        default_stage: 3,
        also: &["naneler"],
        tr: w("nane", "naneler", "naneleri", "demet nane", "demet nane", "naneyi"),
        en: w("mint", "mint", "mint", "bunch of mint", "bunches of mint", "mint"),
    },
    PlantDef {
        id: "feslegen",
        group: Group::Leaf,
        station: Station::Bed,
        item: "plant_bed_6",
        default_stage: 2,
        also: &["fesleğenler"],
        tr: w("fesleğen", "fesleğenler", "fesleğenleri", "demet fesleğen", "demet fesleğen", "fesleğeni"),
        en: w("basil", "basil", "basil", "bunch of basil", "bunches of basil", "basil"),
    },
    PlantDef {
        id: "lale",
        group: Group::Flower,
        station: Station::Bed,
        item: "plant_bed_7",
        default_stage: 2,
        also: &["laleler", "tulips"],
        tr: w("lale", "laleler", "laleleri", "lale", "lale", ""),
        en: w("tulip", "tulips", "tulips", "tulip", "tulips", ""),
    },
    PlantDef {
        id: "aycicegi",
        group: Group::Flower,
        station: Station::Bed,
        item: "plant_bed_8",
        default_stage: 2,
        also: &["ayçiçekleri", "sunflowers", "günebakan"],
        tr: w("ayçiçeği", "ayçiçekleri", "ayçiçeklerini", "ayçiçeği", "ayçiçeği", ""),
        en: w("sunflower", "sunflowers", "sunflowers", "sunflower", "sunflowers", ""),
    },
    PlantDef {
        id: "limon",
        group: Group::Fruit,
        station: Station::Pot,
        item: "plant_bed_9",
        default_stage: 3,
        also: &["limon ağacı", "limonlar", "lemons", "lemon tree"],
        tr: w("limon", "limon ağacı", "limon ağacını", "limon", "limon", "limonu"),
        en: w("lemon", "lemon tree", "lemon tree", "lemon", "lemons", "lemon"),
    },
    PlantDef {
        id: "gul",
        group: Group::Flower,
        station: Station::Pot,
        item: "plant_bed_10",
        default_stage: 3,
        also: &["güller", "roses"],
        tr: w("gül", "güller", "gülleri", "gül", "gül", ""),
        en: w("rose", "roses", "roses", "rose", "roses", ""),
    },
    PlantDef {
        id: "orkide",
        group: Group::Flower,
        station: Station::Pot,
        item: "plant_bed_11",
        default_stage: 3,
        also: &["orkideler", "orchids"],
        tr: w("orkide", "orkide", "orkideyi", "orkide dalı", "orkide dalı", ""),
        en: w("orchid", "orchid", "orchid", "orchid stem", "orchid stems", ""),
    },
    PlantDef {
        id: "kaktus",
        group: Group::Succulent,
        station: Station::Pot,
        item: "plant_bed_12",
        default_stage: 2,
        also: &["kaktüsler", "cacti", "cactuses"],
        tr: w("kaktüs", "kaktüs", "kaktüsü", "kaktüs", "kaktüs", ""),
        en: w("cactus", "cactus", "cactus", "cactus", "cacti", ""),
    },
];

pub const STAGE_TR: [&str; 3] = ["fide", "büyüyor", "olgun"];
pub const STAGE_EN: [&str; 3] = ["seedling", "growing", "mature"];
pub const TOP_FRUIT: (&str, &str) = ("meyveli", "fruiting");
pub const TOP_BLOOM: (&str, &str) = ("çiçekli", "in bloom");

pub fn plant(id: &str) -> Option<&'static PlantDef> {
    PLANTS.iter().find(|p| p.id == id)
}

pub fn accepts(kind: &str, p: &PlantDef) -> bool {
    match kind {
        WATER_PLANTS | PRUNE => true,
        SOW => p.station == Station::Bed,
        REPOT => p.station == Station::Pot,
        HARVEST => matches!(p.group, Group::Fruit | Group::Leaf),
        PICK_FLOWERS => p.group == Group::Flower,
        _ => false,
    }
}

pub fn span_ms(kind: &str) -> Option<(u64, u64)> {
    SPAN_MS.iter().find(|(k, _, _)| *k == kind).map(|(_, a, b)| (*a, *b))
}

pub fn catalog() -> Value {
    json!({
        "stages": STAGES,
        "water": { "full": WATER_FULL, "drain_ms": DRAIN_MS, "droop_below": DROOP_BELOW, "wilt_below": WILT_BELOW },
        "vase": VASE,
        "basket": BASKET,
        "kinds": KINDS,
        "plants": PLANTS.iter().map(|p| json!({
            "id": p.id,
            "tr": p.tr.name,
            "en": p.en.name,
            "group": p.group.as_str(),
            "station": p.station.as_str(),
            "item": p.item,
            "default_stage": p.default_stage,
            "kinds": KINDS.iter().filter(|k| accepts(k, p)).collect::<Vec<_>>(),
        })).collect::<Vec<_>>(),
    })
}

pub fn export(dir: &std::path::Path) -> Result<(), String> {
    let text = serde_json::to_string_pretty(&catalog()).map_err(|e| e.to_string())?;
    std::fs::write(dir.join("greenhouse.json"), format!("{text}\n")).map_err(|e| e.to_string())
}
