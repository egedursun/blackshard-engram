use crate::text::Phrase;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum GardenWords {
    Watered,
    Pruned,
    Sowed,
    Repotted,
    Harvested,
    HarvestEmpty,
    Picked,
    PickEmpty,
    Sprouted,
    Ripened,
    Fruited,
    Bloomed,
    Revived,
    Eaten,
    Plants,
    Drooping,
    Yellowing,
    Vase,
    Basket,
    Entry,
}

pub const ALL: [GardenWords; 20] = [
    GardenWords::Watered,
    GardenWords::Pruned,
    GardenWords::Sowed,
    GardenWords::Repotted,
    GardenWords::Harvested,
    GardenWords::HarvestEmpty,
    GardenWords::Picked,
    GardenWords::PickEmpty,
    GardenWords::Sprouted,
    GardenWords::Ripened,
    GardenWords::Fruited,
    GardenWords::Bloomed,
    GardenWords::Revived,
    GardenWords::Eaten,
    GardenWords::Plants,
    GardenWords::Drooping,
    GardenWords::Yellowing,
    GardenWords::Vase,
    GardenWords::Basket,
    GardenWords::Entry,
];

pub fn garden_words(words: GardenWords) -> (&'static str, &'static str) {
    match words {
        GardenWords::Watered => ("Seradaki {object} suladım.", "I watered the {object} in the greenhouse."),
        GardenWords::Pruned => ("Seradaki {object} budadım.", "I pruned the {object} in the greenhouse."),
        GardenWords::Sowed => ("Seraya yeniden {name} ektim.", "I sowed {crop} again in the greenhouse."),
        GardenWords::Repotted => ("{object} daha büyük bir saksıya aldım.", "I moved the {object} into a bigger pot."),
        GardenWords::Harvested => (
            "Seradan {name} topladım ve mutfaktaki sepete koydum.",
            "I picked {crop} in the greenhouse and put the harvest in the kitchen basket.",
        ),
        GardenWords::HarvestEmpty => (
            "Serada toplanacak olgun {name} yoktu.",
            "The {object} in the greenhouse had nothing ripe to pick.",
        ),
        GardenWords::Picked => (
            "Seradan {name} topladım ve salondaki vazoya koydum.",
            "I picked {crop} in the greenhouse and put them in the living-room vase.",
        ),
        GardenWords::PickEmpty => ("Serada açmış {name} yoktu.", "The {object} in the greenhouse had no flowers open."),
        GardenWords::Sprouted => ("{subject} büyümeye başladı.", "The {object} started growing."),
        GardenWords::Ripened => ("{subject} olgunlaştı.", "The {object} ripened."),
        GardenWords::Fruited => ("{subject} meyve verdi.", "The {object} bore fruit."),
        GardenWords::Bloomed => ("{subject} çiçek açtı.", "The {object} came into bloom."),
        GardenWords::Revived => ("{subject} yeniden toparlandı.", "The {object} perked up again."),
        GardenWords::Eaten => ("Seradan topladığım {eaten} yedim.", "I ate the {eaten} I picked in the greenhouse."),
        GardenWords::Plants => ("Seradaki bitkiler: {list}.", "Greenhouse plants: {list}."),
        GardenWords::Drooping => ("Solmaya başlayan bitkiler: {list}.", "Plants starting to droop: {list}."),
        GardenWords::Yellowing => ("Yaprakları sararan bitkiler: {list}.", "Plants with yellowing leaves: {list}."),
        GardenWords::Vase => (
            "Salondaki vazoda seradan topladığım çiçekler var: {list}.",
            "The living-room vase holds flowers I picked in the greenhouse: {list}.",
        ),
        GardenWords::Basket => (
            "Mutfaktaki sepette seradan topladığım ürünler var: {list}.",
            "The kitchen basket holds produce I picked in the greenhouse: {list}.",
        ),
        GardenWords::Entry => ("{name} ({stage})", "{name} ({stage})"),
    }
}

pub const PLANT_HINT: (&str, &str) = (
    "Seradaki etkinliğin bitkisi, adıyla: {plants}. Her etkinliğin bitkileri: {kinds}. Verilmezse bitkiyi World seçer.",
    "The plant a greenhouse pastime tends, by name: {plants}. The plants each pastime takes: {kinds}. Without it the World picks the plant.",
);

pub const ROOM_PHRASES: [(&str, &str, Phrase); 1] = [(
    "bench",
    "sera",
    phrase(
        "bench",
        ("seradaki bankta oturdum", "sat on the bench in the greenhouse"),
        ("seradaki bankta oturma", "the greenhouse bench"),
    ),
)];

pub const ROOM_DOING: [(&str, &str, &str, &str); 1] = [("bench", "sera", "seradaki bankta oturuyorum", "I am sitting on the bench in the greenhouse")];

fn room_of(copy: &str) -> Option<&'static str> {
    crate::layout::house().item(copy).map(|i| i.room.as_str())
}

pub fn room_phrase(kind: &str, copy: Option<&str>) -> Option<&'static Phrase> {
    let room = room_of(copy?)?;
    ROOM_PHRASES.iter().find(|(k, r, _)| *k == kind && *r == room).map(|(_, _, p)| p)
}

pub fn room_doing(kind: &str, copy: &str) -> Option<(&'static str, &'static str)> {
    let room = room_of(copy)?;
    ROOM_DOING.iter().find(|(k, r, _, _)| *k == kind && *r == room).map(|(_, _, tr, en)| (*tr, *en))
}

pub const TR_OPENERS: [&str; 6] = [
    "Seradaki bitkiler:",
    "Solmaya başlayan bitkiler:",
    "Yaprakları sararan bitkiler:",
    "Salondaki vazoda",
    "Mutfaktaki sepette",
    "Seradan topladığım",
];

pub const EN_OPENERS: [&str; 6] = [
    "Greenhouse plants:",
    "Plants starting to droop:",
    "Plants with yellowing leaves:",
    "The living-room vase holds",
    "The kitchen basket holds",
    "I ate the",
];

const fn phrase(kind: &'static str, past: (&'static str, &'static str), noun: (&'static str, &'static str)) -> Phrase {
    Phrase { kind, past, noun }
}

pub const PHRASES: [Phrase; 6] = [
    phrase(
        "water_plants",
        ("serada bitkileri suladım", "watered the plants in the greenhouse"),
        ("seradaki sulama", "my watering in the greenhouse"),
    ),
    phrase(
        "prune",
        ("serada bitkileri budadım", "pruned the plants in the greenhouse"),
        ("budama", "my pruning"),
    ),
    phrase("sow", ("seraya tohum ektim", "sowed seeds in the greenhouse"), ("ekim", "my sowing")),
    phrase(
        "repot",
        ("serada saksı değiştirdim", "repotted a plant in the greenhouse"),
        ("saksı değiştirme", "my repotting"),
    ),
    phrase("harvest", ("seradan ürün topladım", "harvested in the greenhouse"), ("hasat", "my harvest")),
    phrase(
        "pick_flowers",
        ("seradan çiçek topladım", "picked flowers in the greenhouse"),
        ("çiçek toplama", "my flower picking"),
    ),
];
