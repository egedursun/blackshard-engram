//! The camp (DISARI.md "Kamp", the owner's decisions of 29 Dec): food, water and sleep are met here, from the camp's
//! own always-stocked cooler, supply chest and stove, by the engram itself; there is no robot and no buffet.
//!
//! - Food: one of the house's grill dishes (the cooking studio's grill method: köfte, kebab, chicken, salmon,
//!   vegetables), raw from the cooler, cooked on the grill and eaten in a camp chair; or a trout the engram catches
//!   at the pond, cooks on the grill and eats in a chair. Any other dish is eaten at home.
//! - Water: a house cold drink the cooler holds (bottles, cans, cartons and jugs, poured into a camp cup unless it is
//!   drunk from its can, bottle or coconut), drunk in a chair; or coffee brewed in the cezve on the camp stove, which
//!   meets thirst too. A drink made with a blender, a shaker or tapioca pearls is made at home.
//! - Sleep: in a tent, in a sleeping bag, under the house's sleep rules, when the engram itself chose to be at the
//!   camp; during a short outing the engine chose, the engram walks home to its bed (only the engram decides to stay
//!   the night).
//! - Pastimes: lighting the fire and toasting marshmallows, the guitar from its chest played by the fire, the
//!   hammock between two birches.
//!
//! While the engram is at the camp these happen there; anywhere else every need is met at home and the camp's copies
//! are never picked unless the camp is asked for by name.

use crate::layout::{house, Item};
use crate::protocol::Point;
use crate::rules::beverages::{self, Prep};

pub const ROOM: &str = "kamp";
pub const CHAIR: &str = "kamp_chair";
pub const FIRE: &str = "kamp_fire";
pub const CHEST: &str = "kamp_chest";
pub const GUITAR_CHEST: &str = "kamp_guitar_chest";
pub const COOLER: &str = "kamp_cooler";
pub const GRILL: &str = "kamp_grill";
pub const STOVE: &str = "kamp_stove";
pub const FISHING: &str = "kamp_fishing";
pub const TENT: &str = "kamp_tent";
pub const HAMMOCK: &str = "kamp_hammock";

/// The camp's pastimes and their places.
pub const MARSHMALLOW: &str = "kamp_marshmallow";
pub const GUITAR: &str = "kamp_guitar";
pub const HAMMOCK_KIND: &str = "kamp_hammock";
pub const PASTIMES: [(&str, &str); 3] = [(MARSHMALLOW, CHAIR), (GUITAR, CHAIR), (HAMMOCK_KIND, HAMMOCK)];

/// The variant a fire pastime takes when the fire is out: the engram lights it first.
pub const LIGHT: &str = "light";

/// The served moves: `kamp_grill.<meal>`, `kamp_fish`, `kamp_drink.<beverage>`, `kamp_coffee`, `kamp_sleep`.
pub const GRILL_MOVE: &str = "kamp_grill";
pub const FISH_MOVE: &str = "kamp_fish";
pub const DRINK_MOVE: &str = "kamp_drink";
pub const COFFEE_MOVE: &str = "kamp_coffee";
pub const SLEEP_MOVE: &str = "kamp_sleep";

/// The trout the engram catches: a camp-only meal, never on the house menu.
pub const TROUT: &str = "trout";

/// The house's grill dishes (rules/cooking.rs, the grill method): the cooler holds them raw.
pub const GRILL_MEALS: [&str; 5] = ["kofte", "kebab", "grilled_chicken", "grilled_salmon", "grilled_vegetables"];

/// The kinds the camp stove brews in the cezve. Both meet thirst at the camp (the owner's decision).
pub const COFFEE_KINDS: [&str; 2] = ["coffee", "turkish_coffee"];

/// How the chores and logs see a meal or drink at the camp: it leaves no dishes at home.
pub const EVENTS: [(&str, &str); 4] = [
    (crate::choices::EAT, "eat.kamp"),
    ("drink", "drink.kamp"),
    ("coffee", "coffee.kamp"),
    ("turkish_coffee", "turkish_coffee.kamp"),
];

/// The fire after the engram has left the camp: it burns on for `DIM_MS`, falls to embers and is out `OUT_MS` after
/// the engram left.
pub const DIM_MS: i64 = 60_000;
pub const OUT_MS: i64 = 300_000;

/// Whether a live call's place names the camp (the camp itself or one of its pieces).
pub fn is_place(place: &str) -> bool {
    place == ROOM || [CHAIR, FISHING, TENT, HAMMOCK].contains(&place)
}

pub fn at_kamp(item: &Item) -> bool {
    item.room == ROOM
}

/// Whether a floor point is in the camp.
pub fn here(p: Point) -> bool {
    crate::here::region(p) == ROOM
}

/// A cold drink the cooler holds: every house cold drink (the owner's decision). The ones a machine makes at home
/// stand in it ready-made: green juice and lassi in a bottle, the protein shake in a carton, the smoothie, the
/// milkshake and the bubble tea in a lidded cup with a straw (the screen's anim/kits/kamp/geo.ts READY_MADE).
pub fn cooler_drink(id: &str) -> bool {
    beverages::cold(id).is_some()
}

/// The machine-made drinks the cooler holds ready-made in a lidded cup with a straw, drunk from it.
pub const LIDDED: [&str; 3] = ["smoothie", "milkshake", "bubble_tea"];

/// Whether a cooler drink is drunk from its own can, bottle, coconut or lidded cup (no camp cup).
pub fn from_container(id: &str) -> bool {
    LIDDED.contains(&id) || beverages::cold(id).is_some_and(|b| matches!(b.prep, Prep::Can | Prep::Tin | Prep::Sport | Prep::Straw))
}

pub fn cooler_drinks() -> Vec<&'static str> {
    beverages::cold_ids().into_iter().filter(|b| cooler_drink(b)).collect()
}

pub fn grill_meal(meal: &str) -> bool {
    GRILL_MEALS.contains(&meal)
}

/// Whether the camp serves this kind (with this variant, when one is named).
pub fn serves(kind: &str, variant: Option<&str>) -> bool {
    match kind {
        crate::choices::EAT => variant.is_none_or(|v| grill_meal(v) || v == TROUT),
        "drink" => variant.is_none_or(cooler_drink),
        "coffee" => variant.is_none(),
        "turkish_coffee" => true,
        crate::life::SLEEP => true,
        _ => false,
    }
}

/// The camp's copies of a served kind's place: the chairs for a meal, a drink or a coffee, the fishing deck for the
/// trout, the tents for sleep.
pub fn served_spots(kind: &str, variant: Option<&str>) -> Vec<&'static Item> {
    if !serves(kind, variant) {
        return Vec::new();
    }
    let of = |item: &str| crate::life::copies(item);
    match kind {
        crate::choices::EAT if variant == Some(TROUT) => of(FISHING),
        crate::choices::EAT if variant.is_none() => of(CHAIR).into_iter().chain(of(FISHING)).collect(),
        crate::choices::EAT | "drink" | "coffee" | "turkish_coffee" => of(CHAIR),
        crate::life::SLEEP => of(TENT),
        _ => Vec::new(),
    }
}

/// The camp move of a served kind at a camp copy.
pub fn move_of(kind: &str, variant: Option<&str>, copy: Option<&Item>) -> Option<String> {
    let c = copy.filter(|c| at_kamp(c))?;
    match (kind, c.item.as_str()) {
        (crate::choices::EAT, FISHING) => Some(FISH_MOVE.to_string()),
        (crate::choices::EAT, CHAIR) => variant.filter(|v| grill_meal(v)).map(|v| format!("{GRILL_MOVE}.{v}")),
        ("drink", CHAIR) => variant.filter(|v| cooler_drink(v)).map(|v| format!("{DRINK_MOVE}.{v}")),
        ("coffee" | "turkish_coffee", CHAIR) => Some(COFFEE_MOVE.to_string()),
        (crate::life::SLEEP, TENT) => Some(SLEEP_MOVE.to_string()),
        (MARSHMALLOW | GUITAR, CHAIR) => Some(if variant == Some(LIGHT) {
            format!("{kind}.{LIGHT}")
        } else {
            kind.to_string()
        }),
        _ => None,
    }
}

/// Whether an act at this copy is one of the camp's served meals, drinks or sleeps.
pub fn served(kind: &str, variant: Option<&str>, copy: Option<&Item>) -> bool {
    copy.is_some_and(|c| at_kamp(c) && !matches!(kind, MARSHMALLOW | GUITAR | HAMMOCK_KIND)) && move_of(kind, variant, copy).is_some()
}

/// A camp coffee meets thirst as well as being a pastime (the owner's decision: coffee at the camp meets water).
pub fn quenches(kind: &str, copy: Option<&Item>) -> bool {
    COFFEE_KINDS.contains(&kind) && copy.is_some_and(|c| at_kamp(c) && c.item == CHAIR)
}

pub fn event_name(activity: &'static str, copy: Option<&str>) -> Option<&'static str> {
    let c = copy.and_then(|id| house().item(id)).filter(|c| at_kamp(c))?;
    if c.item != CHAIR && c.item != FISHING {
        return None;
    }
    EVENTS.iter().find(|(k, _)| *k == activity).map(|(_, e)| *e)
}

fn nearest(item: &str, to: &Item) -> Option<&'static Item> {
    let at = crate::layout::point(to.stand);
    crate::life::copies(item)
        .into_iter()
        .filter(|c| at_kamp(c))
        .min_by(|a, b| crate::path::distance(at, crate::layout::point(a.stand)).total_cmp(&crate::path::distance(at, crate::layout::point(b.stand))))
}

/// How far a fire chair's seat may be from the fire pit's centre: a seated engram's roasting stick reaches the flames.
pub const FIRE_REACH: f64 = 1.6;

/// Whether a chair is one of the two at the fire.
pub fn at_fire(c: &Item) -> bool {
    let Some(fire) = crate::life::copies(FIRE).into_iter().find(|f| at_kamp(f)) else {
        return false;
    };
    let mid = |r: [f64; 4]| Point {
        x: (r[0] + r[2]) / 2.0,
        y: (r[1] + r[3]) / 2.0,
    };
    c.item == CHAIR && crate::path::distance(crate::layout::point(c.pose), mid(fire.rect)) <= FIRE_REACH
}

/// Whether a pastime can be had at this copy: the fire pastimes only in a chair at the fire.
pub fn usable(name: &str, c: &Item) -> bool {
    !(name == MARSHMALLOW || name == GUITAR) || at_fire(c)
}

/// Whether a camp move is timed by its walking legs (between the cooler, the grill, the stove, the chests, the chair
/// and the tent door): the server reads its enter and exit at the act's walking speed, as the screen does.
pub fn paced_move(anim: &str) -> bool {
    anim.starts_with("kamp_") && crate::anims::get(anim).is_some_and(|a| !a.legs.is_empty())
}

/// The enter of a camp move at a walking speed, in ms (unscaled).
pub fn enter_ms(anim: &str, speed_mms: u64) -> i64 {
    match crate::anims::paced(anim, speed_mms) {
        Some(p) => p.enter_ms,
        None => crate::anims::get(anim).and_then(|a| a.enter).map_or(0, |e| (e * 1000.0).round() as i64),
    }
}

/// How far into a camp move the match lights the kindling (the end of its `light` leg), in ms (unscaled).
pub fn light_ms(anim: &str, speed_mms: u64) -> Option<i64> {
    let a = crate::anims::get(anim)?;
    let p = crate::anims::paced(anim, speed_mms)?;
    let k = a.legs.iter().position(|l| l.kind == "light")?;
    Some(p.legs[..=k].iter().sum())
}

/// The places a camp move visits, in order: the first is where it starts (the server walks the engram there), the
/// last where its exit leaves the body. Its walks between them are the move's own (the screen's legs).
pub fn stop_items(kind: &str, variant: Option<&str>, copy: &Item) -> Option<Vec<&'static Item>> {
    if !at_kamp(copy) {
        return None;
    }
    let copy = house().item(&copy.id)?;
    let near = |item: &str| nearest(item, copy);
    let list: Vec<Option<&'static Item>> = match (kind, copy.item.as_str()) {
        // The grill dish's tin plate came out of the cooler with the raw food on it and goes back there empty; the
        // fork goes back in the grill shelf's cutlery tin on the way.
        (crate::choices::EAT, CHAIR) => vec![near(COOLER), near(GRILL), Some(copy), near(GRILL), near(COOLER)],
        // The chair the trout is eaten in: the one nearest the deck (the screen resolves a move's stops the same way,
        // by the nearest copy of each kind to the act's own copy).
        (crate::choices::EAT, FISHING) => vec![Some(copy), near(GRILL), near(CHAIR), near(GRILL)],
        ("drink", CHAIR) => vec![near(COOLER), Some(copy), near(COOLER)],
        ("coffee" | "turkish_coffee", CHAIR) => vec![near(STOVE), Some(copy), near(STOVE)],
        (MARSHMALLOW, CHAIR) => vec![near(CHEST), Some(copy), near(CHEST)],
        (GUITAR, CHAIR) if variant == Some(LIGHT) => vec![near(CHEST), near(GUITAR_CHEST), Some(copy), near(GUITAR_CHEST)],
        (GUITAR, CHAIR) => vec![near(GUITAR_CHEST), Some(copy), near(GUITAR_CHEST)],
        _ => return None,
    };
    list.into_iter().collect()
}

pub fn stops(kind: &str, variant: Option<&str>, copy: &Item) -> Option<Vec<Point>> {
    stop_items(kind, variant, copy).map(|l| l.iter().map(|c| crate::layout::point(c.stand)).collect())
}

/// The copies to use from where the engram stands. At the camp: its own copies of what it serves, when it has any
/// (and sleep only when the engram chose to be here); anywhere else, never the camp's, unless only the camp has the
/// thing (its pastimes are had at the camp).
pub fn local(copies: Vec<&'static Item>, at: Point, kind: &str, variant: Option<&str>, chosen: bool) -> Vec<&'static Item> {
    let (mine, rest): (Vec<&'static Item>, Vec<&'static Item>) = copies.into_iter().partition(|c| at_kamp(c));
    let stay = here(at) && serves(kind, variant) && (kind != crate::life::SLEEP || chosen);
    if (stay && !mine.is_empty()) || (rest.is_empty() && !serves(kind, variant)) {
        return mine;
    }
    rest
}

/// The fire: when the engram lit it, and when it began to die down after the engram left the camp. Server ms.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Camp {
    pub lit_at: Option<i64>,
    pub left_at: Option<i64>,
    /// The engram came to the camp of its own choice (an act it asked for), not on an outing the engine chose.
    pub chosen: bool,
}

impl Camp {
    /// Whether the fire burns at `now` (lit and the engram has not left).
    pub fn burning(&self, now: i64) -> bool {
        self.lit_at.is_some_and(|l| l <= now) && self.left_at.is_none()
    }

    pub fn out_at(&self) -> Option<i64> {
        self.left_at.map(|l| l + OUT_MS)
    }

    pub fn view(&self) -> crate::protocol::CampView {
        crate::protocol::CampView {
            lit_at: self.lit_at,
            dim_at: self.left_at.map(|l| l + DIM_MS),
            out_at: self.out_at(),
        }
    }

    pub fn shifted(&self, by: i64) -> Camp {
        Camp {
            lit_at: self.lit_at.map(|t| t + by),
            left_at: self.left_at.map(|t| t + by),
            chosen: self.chosen,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_cooler_holds_every_house_cold_drink_the_machine_made_ones_ready_made() {
        assert_eq!(cooler_drinks(), beverages::cold_ids());
        for d in [
            "water",
            "cola",
            "lemonade",
            "orange_juice",
            "ayran",
            "coconut_water",
            "energy_drink",
            "green_juice",
            "smoothie",
            "milkshake",
            "protein_shake",
            "lassi",
            "bubble_tea",
        ] {
            assert!(cooler_drink(d), "{d}");
        }
        assert!(from_container("cola") && from_container("coconut_water") && from_container("sports_drink"));
        assert!(from_container("smoothie") && from_container("milkshake") && from_container("bubble_tea"));
        assert!(!from_container("water") && !from_container("lemonade") && !from_container("milk"));
        assert!(!from_container("green_juice") && !from_container("lassi") && !from_container("protein_shake"));
    }

    #[test]
    fn the_grill_dishes_are_the_cooking_studios_grill_dishes() {
        let studio: Vec<&str> = crate::rules::cooking::MENU
            .iter()
            .filter(|d| d.method == crate::rules::cooking::Method::Grill)
            .map(|d| d.id)
            .collect();
        assert_eq!(studio, GRILL_MEALS.to_vec());
        for m in GRILL_MEALS {
            assert!(crate::rules::meals::meal_of(m).is_some(), "{m} is a house meal");
        }
        assert!(crate::rules::meals::meal_of(TROUT).is_none(), "the trout is the camp's own");
    }

    #[test]
    fn the_fire_pastimes_are_had_only_in_the_two_chairs_at_the_fire() {
        let chairs = crate::life::copies(CHAIR);
        let near: Vec<&str> = chairs.iter().filter(|c| at_fire(c)).map(|c| c.id.as_str()).collect();
        assert_eq!(near.len(), 2, "{near:?}");
        for c in &chairs {
            assert_eq!(usable(MARSHMALLOW, c), near.contains(&c.id.as_str()));
            assert!(usable("drink", c));
        }
    }

    #[test]
    fn the_fire_burns_until_the_engram_leaves_then_dies_down_and_is_out_five_minutes_later() {
        let mut c = Camp {
            lit_at: Some(1000),
            ..Camp::default()
        };
        assert!(!c.burning(999) && c.burning(1000));
        c.left_at = Some(50_000);
        assert!(!c.burning(60_000));
        let v = c.view();
        assert_eq!((v.dim_at, v.out_at), (Some(110_000), Some(350_000)));
        assert_eq!(c.shifted(5).lit_at, Some(1005));
    }
}
