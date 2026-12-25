use serde_json::{json, Value};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Served {
    Cold,
    Hot,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Vessel {
    Tumbler,
    Highball,
    Juice,
    Milk,
    Smoothie,
    Shake,
    Shaker,
    Kulhad,
    Bubble,
    Coconut,
    Can,
    Sport,
    Demitasse,
    Cup,
    Latte,
    Mug,
    Teacup,
    Chai,
    Iced,
    Gourd,
}

impl Vessel {
    pub const ALL: [Vessel; 20] = [
        Vessel::Tumbler,
        Vessel::Highball,
        Vessel::Juice,
        Vessel::Milk,
        Vessel::Smoothie,
        Vessel::Shake,
        Vessel::Shaker,
        Vessel::Kulhad,
        Vessel::Bubble,
        Vessel::Coconut,
        Vessel::Can,
        Vessel::Sport,
        Vessel::Demitasse,
        Vessel::Cup,
        Vessel::Latte,
        Vessel::Mug,
        Vessel::Teacup,
        Vessel::Chai,
        Vessel::Iced,
        Vessel::Gourd,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            Vessel::Tumbler => "tumbler",
            Vessel::Highball => "highball",
            Vessel::Juice => "juice",
            Vessel::Milk => "milk",
            Vessel::Smoothie => "smoothie",
            Vessel::Shake => "shake",
            Vessel::Shaker => "shaker",
            Vessel::Kulhad => "kulhad",
            Vessel::Bubble => "bubble",
            Vessel::Coconut => "coconut",
            Vessel::Can => "can",
            Vessel::Sport => "sport",
            Vessel::Demitasse => "demitasse",
            Vessel::Cup => "cup",
            Vessel::Latte => "latte",
            Vessel::Mug => "mug",
            Vessel::Teacup => "teacup",
            Vessel::Chai => "chai",
            Vessel::Iced => "iced",
            Vessel::Gourd => "gourd",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Prep {
    Tap,
    Can,
    Bottle,
    Carton,
    Pitcher,
    Blender,
    Shaker,
    Tin,
    Sport,
    Straw,
    Pearls,
    Shot,
    Long,
    Drip,
    Milk,
    Iced,
    ColdBrew,
    Frappe,
    Teapot,
    Chai,
    Matcha,
    Mate,
    Cocoa,
    Warm,
}

impl Prep {
    pub const ALL: [Prep; 24] = [
        Prep::Tap,
        Prep::Can,
        Prep::Bottle,
        Prep::Carton,
        Prep::Pitcher,
        Prep::Blender,
        Prep::Shaker,
        Prep::Tin,
        Prep::Sport,
        Prep::Straw,
        Prep::Pearls,
        Prep::Shot,
        Prep::Long,
        Prep::Drip,
        Prep::Milk,
        Prep::Iced,
        Prep::ColdBrew,
        Prep::Frappe,
        Prep::Teapot,
        Prep::Chai,
        Prep::Matcha,
        Prep::Mate,
        Prep::Cocoa,
        Prep::Warm,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            Prep::Tap => "tap",
            Prep::Can => "can",
            Prep::Bottle => "bottle",
            Prep::Carton => "carton",
            Prep::Pitcher => "pitcher",
            Prep::Blender => "blender",
            Prep::Shaker => "shaker",
            Prep::Tin => "tin",
            Prep::Sport => "sport",
            Prep::Straw => "straw",
            Prep::Pearls => "pearls",
            Prep::Shot => "shot",
            Prep::Long => "long",
            Prep::Drip => "drip",
            Prep::Milk => "milk",
            Prep::Iced => "iced",
            Prep::ColdBrew => "cold_brew",
            Prep::Frappe => "frappe",
            Prep::Teapot => "teapot",
            Prep::Chai => "chai",
            Prep::Matcha => "matcha",
            Prep::Mate => "mate",
            Prep::Cocoa => "cocoa",
            Prep::Warm => "warm",
        }
    }

    pub fn served(self) -> Served {
        match self {
            Prep::Tap
            | Prep::Can
            | Prep::Bottle
            | Prep::Carton
            | Prep::Pitcher
            | Prep::Blender
            | Prep::Shaker
            | Prep::Tin
            | Prep::Sport
            | Prep::Straw
            | Prep::Pearls => Served::Cold,
            _ => Served::Hot,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Top {
    None,
    Foam,
    Cream,
    Art,
    Bubbles,
    Crema,
    Pearls,
}

impl Top {
    pub fn as_str(self) -> &'static str {
        match self {
            Top::None => "none",
            Top::Foam => "foam",
            Top::Cream => "cream",
            Top::Art => "art",
            Top::Bubbles => "bubbles",
            Top::Crema => "crema",
            Top::Pearls => "pearls",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Garnish {
    None,
    Lemon,
    Lime,
    Orange,
    Mint,
    Cinnamon,
    Celery,
    Cherry,
    Leaf,
}

impl Garnish {
    pub fn as_str(self) -> &'static str {
        match self {
            Garnish::None => "none",
            Garnish::Lemon => "lemon",
            Garnish::Lime => "lime",
            Garnish::Orange => "orange",
            Garnish::Mint => "mint",
            Garnish::Cinnamon => "cinnamon",
            Garnish::Celery => "celery",
            Garnish::Cherry => "cherry",
            Garnish::Leaf => "leaf",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Beverage {
    pub id: &'static str,
    pub tr: &'static str,
    pub en: &'static str,
    pub a: &'static str,
    pub vessel: Vessel,
    pub prep: Prep,
    pub colour: &'static str,
    pub ice: bool,
    pub top: Top,
    pub garnish: Garnish,
    pub weight: u64,
}

const fn bev(
    id: &'static str,
    (tr, en, a): (&'static str, &'static str, &'static str),
    vessel: Vessel,
    prep: Prep,
    (colour, ice): (&'static str, bool),
    top: Top,
    garnish: Garnish,
) -> Beverage {
    Beverage {
        id,
        tr,
        en,
        a,
        vessel,
        prep,
        colour,
        ice,
        top,
        garnish,
        weight: 1,
    }
}

const fn weighted(b: Beverage, weight: u64) -> Beverage {
    Beverage { weight, ..b }
}

pub const WATER_WEIGHT: u64 = 60;

use Garnish as G;
use Prep as P;
use Top as T;
use Vessel as V;

pub const COLD: [Beverage; 35] = [
    weighted(
        bev("water", ("su", "water", "water"), V::Tumbler, P::Tap, ("#d6eef7", false), T::None, G::None),
        WATER_WEIGHT,
    ),
    bev(
        "mineral_water",
        ("maden suyu", "mineral water", "mineral water"),
        V::Tumbler,
        P::Bottle,
        ("#e2f3f6", false),
        T::Bubbles,
        G::Lemon,
    ),
    bev(
        "lemon_water",
        ("limonlu su", "lemon water", "lemon water"),
        V::Tumbler,
        P::Tap,
        ("#eef2c6", true),
        T::None,
        G::Lemon,
    ),
    bev(
        "coconut_water",
        ("hindistan cevizi suyu", "coconut water", "coconut water"),
        V::Coconut,
        P::Straw,
        ("#f2efe2", false),
        T::None,
        G::None,
    ),
    bev("cola", ("kola", "cola", "a cola"), V::Highball, P::Can, ("#3b1d12", true), T::Bubbles, G::Lemon),
    bev(
        "diet_cola",
        ("diyet kola", "diet cola", "a diet cola"),
        V::Highball,
        P::Can,
        ("#4a2616", true),
        T::Bubbles,
        G::None,
    ),
    bev(
        "gazoz",
        ("gazoz", "lemon soda", "a lemon soda"),
        V::Highball,
        P::Bottle,
        ("#eef6e2", true),
        T::Bubbles,
        G::None,
    ),
    bev(
        "orange_soda",
        ("portakallı gazoz", "orange soda", "an orange soda"),
        V::Highball,
        P::Can,
        ("#f39a2b", true),
        T::Bubbles,
        G::Orange,
    ),
    bev(
        "tonic",
        ("tonik", "tonic water", "tonic water"),
        V::Highball,
        P::Can,
        ("#eef4f0", true),
        T::Bubbles,
        G::Lime,
    ),
    bev(
        "ginger_ale",
        ("zencefil gazozu", "ginger ale", "a ginger ale"),
        V::Highball,
        P::Can,
        ("#e2c27a", true),
        T::Bubbles,
        G::None,
    ),
    bev(
        "energy_drink",
        ("enerji içeceği", "energy drink", "an energy drink"),
        V::Can,
        P::Tin,
        ("#1f6fd1", false),
        T::None,
        G::None,
    ),
    bev(
        "sports_drink",
        ("sporcu içeceği", "sports drink", "a sports drink"),
        V::Sport,
        P::Sport,
        ("#5fc3e8", false),
        T::None,
        G::None,
    ),
    bev(
        "lemonade",
        ("limonata", "lemonade", "lemonade"),
        V::Highball,
        P::Pitcher,
        ("#f4e58a", true),
        T::None,
        G::Mint,
    ),
    bev(
        "iced_tea",
        ("buzlu çay", "iced tea", "iced tea"),
        V::Highball,
        P::Pitcher,
        ("#b0601f", true),
        T::None,
        G::Lemon,
    ),
    bev(
        "orange_juice",
        ("portakal suyu", "orange juice", "orange juice"),
        V::Juice,
        P::Bottle,
        ("#f6a21c", false),
        T::None,
        G::Orange,
    ),
    bev(
        "apple_juice",
        ("elma suyu", "apple juice", "apple juice"),
        V::Juice,
        P::Bottle,
        ("#e9c056", false),
        T::None,
        G::None,
    ),
    bev(
        "grape_juice",
        ("üzüm suyu", "grape juice", "grape juice"),
        V::Juice,
        P::Bottle,
        ("#5a1f3d", false),
        T::None,
        G::None,
    ),
    bev(
        "pineapple_juice",
        ("ananas suyu", "pineapple juice", "pineapple juice"),
        V::Juice,
        P::Carton,
        ("#f3d65a", false),
        T::None,
        G::None,
    ),
    bev(
        "pomegranate_juice",
        ("nar suyu", "pomegranate juice", "pomegranate juice"),
        V::Juice,
        P::Bottle,
        ("#a5122b", false),
        T::None,
        G::None,
    ),
    bev(
        "tomato_juice",
        ("domates suyu", "tomato juice", "tomato juice"),
        V::Juice,
        P::Carton,
        ("#c8321f", false),
        T::None,
        G::Celery,
    ),
    bev(
        "carrot_juice",
        ("havuç suyu", "carrot juice", "carrot juice"),
        V::Juice,
        P::Bottle,
        ("#ef7d1a", false),
        T::None,
        G::None,
    ),
    bev(
        "green_juice",
        ("yeşil sebze suyu", "green juice", "a green juice"),
        V::Smoothie,
        P::Blender,
        ("#6d9a2e", false),
        T::None,
        G::Leaf,
    ),
    bev(
        "smoothie",
        ("smoothie", "smoothie", "a smoothie"),
        V::Smoothie,
        P::Blender,
        ("#d9496f", false),
        T::None,
        G::None,
    ),
    bev(
        "milkshake",
        ("milkshake", "milkshake", "a milkshake"),
        V::Shake,
        P::Blender,
        ("#f2cfd6", false),
        T::Cream,
        G::Cherry,
    ),
    bev(
        "protein_shake",
        ("protein shake", "protein shake", "a protein shake"),
        V::Shaker,
        P::Shaker,
        ("#c8a27a", false),
        T::None,
        G::None,
    ),
    bev("milk", ("süt", "milk", "milk"), V::Milk, P::Carton, ("#f6f3ea", false), T::None, G::None),
    bev(
        "almond_milk",
        ("badem sütü", "almond milk", "almond milk"),
        V::Milk,
        P::Carton,
        ("#efe3cf", false),
        T::None,
        G::None,
    ),
    bev(
        "oat_milk",
        ("yulaf sütü", "oat milk", "oat milk"),
        V::Milk,
        P::Carton,
        ("#eadfc5", false),
        T::None,
        G::None,
    ),
    bev(
        "chocolate_milk",
        ("çikolatalı süt", "chocolate milk", "chocolate milk"),
        V::Milk,
        P::Carton,
        ("#8a5a3c", false),
        T::None,
        G::None,
    ),
    bev(
        "ayran",
        ("ayran", "ayran", "ayran"),
        V::Tumbler,
        P::Bottle,
        ("#f7f5ee", false),
        T::Foam,
        G::None,
    ),
    bev("kefir", ("kefir", "kefir", "kefir"), V::Milk, P::Bottle, ("#f3efe2", false), T::None, G::None),
    bev(
        "lassi",
        ("lassi", "lassi", "a lassi"),
        V::Kulhad,
        P::Blender,
        ("#f3ddb0", false),
        T::Foam,
        G::None,
    ),
    bev(
        "kombucha",
        ("kombucha", "kombucha", "kombucha"),
        V::Tumbler,
        P::Bottle,
        ("#d8a75a", true),
        T::Bubbles,
        G::None,
    ),
    bev(
        "horchata",
        ("horchata", "horchata", "horchata"),
        V::Tumbler,
        P::Pitcher,
        ("#efe6d3", true),
        T::None,
        G::Cinnamon,
    ),
    bev(
        "bubble_tea",
        ("bubble tea", "bubble tea", "a bubble tea"),
        V::Bubble,
        P::Pearls,
        ("#c9a07a", false),
        T::Pearls,
        G::None,
    ),
];

pub const HOT: [Beverage; 23] = [
    bev(
        "espresso",
        ("espresso", "espresso", "an espresso"),
        V::Demitasse,
        P::Shot,
        ("#3a2216", false),
        T::Crema,
        G::None,
    ),
    bev(
        "americano",
        ("americano", "americano", "an americano"),
        V::Mug,
        P::Long,
        ("#3d2518", false),
        T::Crema,
        G::None,
    ),
    bev(
        "filter_coffee",
        ("filtre kahve", "filter coffee", "a filter coffee"),
        V::Mug,
        P::Drip,
        ("#2f1b10", false),
        T::None,
        G::None,
    ),
    bev("latte", ("latte", "latte", "a latte"), V::Latte, P::Milk, ("#c9a27c", false), T::Art, G::None),
    bev(
        "cappuccino",
        ("cappuccino", "cappuccino", "a cappuccino"),
        V::Cup,
        P::Milk,
        ("#b98c63", false),
        T::Foam,
        G::None,
    ),
    bev(
        "flat_white",
        ("flat white", "flat white", "a flat white"),
        V::Cup,
        P::Milk,
        ("#a97c55", false),
        T::Art,
        G::None,
    ),
    bev(
        "macchiato",
        ("macchiato", "macchiato", "a macchiato"),
        V::Demitasse,
        P::Milk,
        ("#5a3a26", false),
        T::Foam,
        G::None,
    ),
    bev("mocha", ("mocha", "mocha", "a mocha"), V::Mug, P::Milk, ("#6e4630", false), T::Cream, G::None),
    bev(
        "iced_latte",
        ("buzlu latte", "iced latte", "an iced latte"),
        V::Iced,
        P::Iced,
        ("#c7a07a", true),
        T::None,
        G::None,
    ),
    bev(
        "cold_brew",
        ("cold brew", "cold brew", "a cold brew"),
        V::Iced,
        P::ColdBrew,
        ("#3b2416", true),
        T::None,
        G::None,
    ),
    bev(
        "frappe",
        ("frappe", "frappé", "a frappé"),
        V::Iced,
        P::Frappe,
        ("#a9825e", true),
        T::Cream,
        G::None,
    ),
    bev(
        "green_tea",
        ("yeşil çay", "green tea", "green tea"),
        V::Teacup,
        P::Teapot,
        ("#b9c46a", false),
        T::None,
        G::None,
    ),
    bev(
        "earl_grey",
        ("earl grey", "Earl Grey", "Earl Grey"),
        V::Teacup,
        P::Teapot,
        ("#9a4a1c", false),
        T::None,
        G::Lemon,
    ),
    bev(
        "milk_tea",
        ("sütlü çay", "milk tea", "milk tea"),
        V::Chai,
        P::Chai,
        ("#c99a6e", false),
        T::None,
        G::None,
    ),
    bev(
        "masala_chai",
        ("masala chai", "masala chai", "masala chai"),
        V::Chai,
        P::Chai,
        ("#b97f4f", false),
        T::Foam,
        G::Cinnamon,
    ),
    bev(
        "matcha_latte",
        ("matcha latte", "matcha latte", "a matcha latte"),
        V::Latte,
        P::Matcha,
        ("#8fb35a", false),
        T::Art,
        G::None,
    ),
    bev(
        "chamomile_tea",
        ("papatya çayı", "chamomile tea", "chamomile tea"),
        V::Teacup,
        P::Teapot,
        ("#e5c35a", false),
        T::None,
        G::None,
    ),
    bev(
        "mint_tea",
        ("nane çayı", "mint tea", "mint tea"),
        V::Teacup,
        P::Teapot,
        ("#a9b95a", false),
        T::None,
        G::Mint,
    ),
    bev(
        "ginger_tea",
        ("zencefil çayı", "ginger tea", "ginger tea"),
        V::Teacup,
        P::Teapot,
        ("#d9a441", false),
        T::None,
        G::Lemon,
    ),
    bev(
        "hibiscus_tea",
        ("hibiskus çayı", "hibiscus tea", "hibiscus tea"),
        V::Teacup,
        P::Teapot,
        ("#9e1830", false),
        T::None,
        G::None,
    ),
    bev("mate", ("mate", "mate", "mate"), V::Gourd, P::Mate, ("#7d8a3a", false), T::None, G::None),
    bev(
        "hot_chocolate",
        ("sıcak çikolata", "hot chocolate", "a hot chocolate"),
        V::Mug,
        P::Cocoa,
        ("#5b3220", false),
        T::Cream,
        G::None,
    ),
    bev(
        "hot_apple_juice",
        ("sıcak elma suyu", "hot apple juice", "hot apple juice"),
        V::Mug,
        P::Warm,
        ("#d99a3a", false),
        T::None,
        G::Cinnamon,
    ),
];

pub const CORNER_WINES: [&str; 3] = ["red_wine", "white_wine", "rose_wine"];

pub const BLACK_TEA: &str = "black_tea";
pub const TURKISH_COFFEE: &str = "turkish_coffee";

pub fn cold(id: &str) -> Option<&'static Beverage> {
    COLD.iter().find(|b| b.id == id)
}

pub fn hot(id: &str) -> Option<&'static Beverage> {
    HOT.iter().find(|b| b.id == id)
}

pub fn of(id: &str) -> Option<&'static Beverage> {
    cold(id).or_else(|| hot(id))
}

pub fn cold_ids() -> Vec<&'static str> {
    COLD.iter().map(|b| b.id).collect()
}

pub fn hot_ids() -> Vec<&'static str> {
    HOT.iter().map(|b| b.id).collect()
}

pub fn weight(id: &str) -> u64 {
    of(id).map_or(0, |b| b.weight)
}

pub fn corner_wine(id: &str) -> Option<&'static str> {
    CORNER_WINES.iter().copied().find(|w| *w == id)
}

pub fn catalog() -> Value {
    let row = |b: &Beverage| {
        json!({
            "id": b.id,
            "tr": b.tr,
            "en": b.en,
            "a": b.a,
            "vessel": b.vessel.as_str(),
            "prep": b.prep.as_str(),
            "colour": b.colour,
            "ice": b.ice,
            "top": b.top.as_str(),
            "garnish": b.garnish.as_str(),
        })
    };
    json!({
        "vessels": Vessel::ALL.iter().map(|v| v.as_str()).collect::<Vec<_>>(),
        "preps": Prep::ALL.iter().map(|p| p.as_str()).collect::<Vec<_>>(),
        "cold": COLD.iter().map(row).collect::<Vec<_>>(),
        "hot": HOT.iter().map(row).collect::<Vec<_>>(),
        "wines": CORNER_WINES,
    })
}

pub fn export(dir: &std::path::Path) -> Result<(), String> {
    let text = serde_json::to_string_pretty(&catalog()).map_err(|e| e.to_string())?;
    std::fs::write(dir.join("beverages.json"), format!("{text}\n")).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    const SPEC_COLD: [&str; 35] = [
        "su",
        "maden suyu",
        "limonlu su",
        "hindistan cevizi suyu",
        "kola",
        "diyet kola",
        "gazoz",
        "portakallı gazoz",
        "tonik",
        "zencefil gazozu",
        "enerji içeceği",
        "sporcu içeceği",
        "limonata",
        "buzlu çay",
        "portakal suyu",
        "elma suyu",
        "üzüm suyu",
        "ananas suyu",
        "nar suyu",
        "domates suyu",
        "havuç suyu",
        "yeşil sebze suyu",
        "smoothie",
        "milkshake",
        "protein shake",
        "süt",
        "badem sütü",
        "yulaf sütü",
        "çikolatalı süt",
        "ayran",
        "kefir",
        "lassi",
        "kombucha",
        "horchata",
        "bubble tea",
    ];

    const SPEC_HOT: [&str; 23] = [
        "espresso",
        "americano",
        "filtre kahve",
        "latte",
        "cappuccino",
        "flat white",
        "macchiato",
        "mocha",
        "buzlu latte",
        "cold brew",
        "frappe",
        "yeşil çay",
        "earl grey",
        "sütlü çay",
        "masala chai",
        "matcha latte",
        "papatya çayı",
        "nane çayı",
        "zencefil çayı",
        "hibiskus çayı",
        "mate",
        "sıcak çikolata",
        "sıcak elma suyu",
    ];

    #[test]
    fn the_cold_and_hot_lists_hold_the_spec_names_once_each_with_a_colour_a_vessel_and_a_preparation_of_their_own_kind() {
        assert_eq!(COLD.iter().map(|b| b.tr).collect::<Vec<_>>(), SPEC_COLD);
        assert_eq!(HOT.iter().map(|b| b.tr).collect::<Vec<_>>(), SPEC_HOT);
        let all: Vec<&Beverage> = COLD.iter().chain(HOT.iter()).collect();
        for (i, b) in all.iter().enumerate() {
            assert!(b.id.bytes().all(|c| c.is_ascii_lowercase() || c == b'_'), "{}", b.id);
            assert!(all[..i].iter().all(|o| o.id != b.id && o.en != b.en), "{}", b.id);
            assert!(crate::rules::bar::drink_of(b.id).is_none(), "{}", b.id);
            assert!(b.a.ends_with(b.en), "{}", b.id);
            let hex = b.colour.strip_prefix('#').unwrap_or("");
            assert!(hex.len() == 6 && hex.bytes().all(|c| c.is_ascii_hexdigit()), "{}", b.colour);
            assert_eq!(of(b.id), Some(*b));
        }
        for b in COLD {
            assert_eq!(b.prep.served(), Served::Cold, "{}", b.id);
        }
        for b in HOT {
            assert_eq!(b.prep.served(), Served::Hot, "{}", b.id);
        }
        for v in Vessel::ALL {
            assert!(all.iter().any(|b| b.vessel == v), "{}", v.as_str());
        }
        for p in Prep::ALL {
            assert!(all.iter().any(|b| b.prep == p), "{}", p.as_str());
        }
        assert_eq!(of(BLACK_TEA), None);
        assert_eq!(of(TURKISH_COFFEE), None);
    }

    #[test]
    fn water_is_most_of_the_cold_weight_and_the_corner_wines_are_bar_drinks() {
        let total: u64 = COLD.iter().map(|b| b.weight).sum();
        assert!(weight("water") * 2 > total, "{} of {total}", weight("water"));
        assert!(HOT.iter().all(|b| b.weight == 1));
        for w in CORNER_WINES {
            assert_eq!(crate::rules::bar::drink_of(w).map(|d| d.glass), Some(crate::rules::bar::Glass::Wine), "{w}");
        }
    }

    #[test]
    fn the_screen_reads_the_catalog_from_the_exported_file() {
        let dir = tempfile::tempdir().unwrap();
        export(dir.path()).unwrap();
        let v: Value = serde_json::from_str(&std::fs::read_to_string(dir.path().join("beverages.json")).unwrap()).unwrap();
        assert_eq!(v["cold"].as_array().unwrap().len(), 35);
        assert_eq!(v["hot"].as_array().unwrap().len(), 23);
        assert_eq!(v["cold"][29]["id"], "ayran");
        assert_eq!(v["vessels"].as_array().unwrap().len(), 20);
    }
}
