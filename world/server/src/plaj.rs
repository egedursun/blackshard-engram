//! Yapay plaj, the beach venue (DISARI.md "Plaj", "Sahil", "Dışarıdayken ihtiyaçlar"; the owner's answers of 29 Dec).
//! Its four-lane pool meets the movement need (lane swimming, an exercise variant). Its buffet meets hunger, with the
//! cold-buffet meals from the house menu, and thirst, with the house's cold drinks; it also serves the house snack menu
//! and the house's ice cream as pastimes (as at home, where ice cream is the terrace counter's pastime, not a meal). The robot makes each order behind the counter and sets it there; the engram carries it to a lounger,
//! eats or drinks it there, and takes the empties back. The beach's pastimes: sunbathing on a lounger, reading on a
//! lounger with a book from the buffet's shelf, lying on a towel from the towel shelf, building a sandcastle with a
//! bucket and spade from the rack, watching the sunset from a bench facing the horizon, and skipping stones from
//! the jetty. Swimming is done in swimwear put on in one of the beach's changing cabins (the spa's cabin, a second
//! place of the wardrobe). While the engram is at the beach, the beach's own copies serve these; anywhere else, every
//! need is met at home and the beach's copies are never picked unless the beach is asked for by name.

use crate::layout::{house, Item};
use crate::protocol::Point;

pub const ROOM: &str = "plaj";
pub const LANE: &str = "plaj_lane";
pub const LOUNGER: &str = "plaj_lounger";
pub const TOWEL_PLACE: &str = "plaj_towel";
pub const CASTLE_PLACE: &str = "plaj_sandcastle";
pub const BENCH: &str = "plaj_sunset_bench";
pub const SKIP_PLACE: &str = "plaj_skip";
pub const TOWEL_SHELF: &str = "plaj_towel_shelf";
pub const TOY_RACK: &str = "plaj_toy_rack";
pub const BUFFET: &str = "plaj_buffet";
pub const SHELF: &str = "plaj_book_shelf";

/// The lane swim: an exercise variant at a lane, so it meets the movement need.
pub const SWIM: &str = "plaj_swim";
pub const SWIM_MOVE: &str = "exercise.plaj_swim";

pub const SUNBATHE: &str = "plaj_sunbathe";
pub const TOWEL: &str = "plaj_towel";
pub const SANDCASTLE: &str = "plaj_sandcastle";
pub const SUNSET: &str = "plaj_sunset";
pub const SKIP: &str = "plaj_skip";
/// The beach's own pastimes and their places (life::LEISURE holds the same pairs).
pub const PASTIMES: [(&str, &str); 5] = [
    (SUNBATHE, LOUNGER),
    (TOWEL, TOWEL_PLACE),
    (SANDCASTLE, CASTLE_PLACE),
    (SUNSET, BENCH),
    (SKIP, SKIP_PLACE),
];

/// The house meals the beach buffet serves cold (the owner, 29 Dec). The owner's list also names ice cream, which the
/// house serves as its own pastime (`ice_cream`, meals::ROUTES): the buffet serves that pastime on a lounger.
pub const MEALS: [&str; 10] = [
    "sandwich",
    "club_sandwich",
    "wrap",
    "hummus_pita",
    "greek_salad",
    "caesar_salad",
    "poke_bowl",
    "sushi",
    "fruit_plate",
    "cheese_plate",
];

pub const EAT_MOVE: &str = "plaj_eat";
pub const DRINK_MOVE: &str = "plaj_drink";
pub const SNACK_MOVE: &str = "plaj_snack";
pub const ICE_CREAM: &str = "ice_cream";
pub const ICE_CREAM_MOVE: &str = "plaj_ice_cream";
/// The kinds the buffet serves at a lounger and the move prefix of each (the ice cream's move has no variant).
pub const SERVED: [(&str, &str); 4] = [
    (crate::choices::EAT, EAT_MOVE),
    ("drink", DRINK_MOVE),
    (crate::choices::SNACK, SNACK_MOVE),
    (ICE_CREAM, ICE_CREAM_MOVE),
];
/// How the chores and logs see a beach order: it leaves no dishes, no table to wipe and no bin to empty at home.
pub const EVENTS: [(&str, &str); 3] = [
    (crate::choices::EAT, "eat.plaj"),
    ("drink", "drink.plaj"),
    (crate::choices::SNACK, "snack.plaj"),
];

/// How long a built sandcastle stays on the sand after the build ends (the owner, 29 Dec): two hours.
pub const CASTLE_MS: i64 = 2 * 60 * 60 * 1000;

/// The last sandcastle built, from the activity records: the place it stands on, when its build ended, how long its
/// play ran and how much of that was the building itself (past the move's enter at the act's walking speed). It stands
/// for CASTLE_MS after the build ends; a new build replaces it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Castle {
    pub copy: &'static str,
    pub at: i64,
    pub ran_ms: i64,
    pub loop_ms: i64,
}

impl Castle {
    pub fn stands(&self, now: i64) -> bool {
        now < self.at + CASTLE_MS
    }
}

pub fn view(castle: Option<&Castle>, now: i64) -> crate::protocol::PlajView {
    crate::protocol::PlajView {
        castle: castle.filter(|c| c.stands(now)).map(|c| crate::protocol::CastleView {
            item: c.copy.to_string(),
            built_at: c.at,
            until: c.at + CASTLE_MS,
            ran_ms: c.ran_ms,
            loop_ms: c.loop_ms,
        }),
    }
}

/// The castle a build leaves behind: one that ran into its building (past the move's walk from the rack and the
/// kneeling down), at a beach castle place.
pub fn castle_of(copy: Option<&'static Item>, started: i64, ended: i64, enter_ms: i64) -> Option<Castle> {
    let c = copy.filter(|c| at_plaj(c) && c.item == CASTLE_PLACE)?;
    let ran = ended - started;
    (ran > enter_ms).then_some(Castle {
        copy: c.id.as_str(),
        at: ended,
        ran_ms: ran,
        loop_ms: ran - enter_ms,
    })
}

/// The last sandcastle build in the activity records: its place, when it started and when it ended.
pub type CastleRow = (Option<String>, i64, i64);

/// The last sandcastle build, read from the activity records at load.
pub fn stored_castle(conn: &rusqlite::Connection, world: i64) -> rusqlite::Result<Option<CastleRow>> {
    use rusqlite::OptionalExtension;
    conn.query_row(
            "SELECT copy, started_at, ended_at FROM life_activities WHERE world_id = ?1 AND type = ?2 AND started_at IS NOT NULL AND ended_at IS NOT NULL ORDER BY ended_at DESC LIMIT 1",
            rusqlite::params![world, SANDCASTLE],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
    )
    .optional()
}

/// The castle a stored build left, if it ran into its building. The records keep no walking speed, so a restored
/// castle's building time is read against the move's enter at the default speed.
pub fn castle_from(row: Option<&CastleRow>, enter_ms: i64) -> Option<Castle> {
    let (copy, start, end) = row?;
    castle_of(copy.as_deref().and_then(|id| house().item(id)), *start, *end, enter_ms)
}

pub fn at_plaj(item: &Item) -> bool {
    item.room == ROOM
}

/// Whether a floor point is at the beach.
pub fn here(p: Point) -> bool {
    crate::here::region(p) == ROOM
}

pub fn is_pastime(name: &str) -> bool {
    PASTIMES.iter().any(|(k, _)| *k == name)
}

/// Whether the buffet serves this kind at all.
pub fn serves(kind: &str) -> bool {
    SERVED.iter().any(|(k, _)| *k == kind)
}

/// Whether the buffet serves this kind and variant: one of its meals, any cold drink, any snack on the house menu.
pub fn serves_variant(kind: &str, variant: &str) -> bool {
    match kind {
        crate::choices::EAT => MEALS.contains(&variant),
        "drink" => crate::rules::beverages::cold(variant).is_some(),
        // The snacks the buffet keeps: the house snack menu's, as the screen's move table lists them (the greenhouse's
        // produce is picked at home, not kept at the buffet).
        crate::choices::SNACK => {
            crate::rules::snacks::on_menu(crate::rules::snacks::Menu::Snack, variant).is_some()
                && crate::anims::get(&format!("{SNACK_MOVE}.{variant}")).is_some()
        }
        _ => false,
    }
}

/// Whether the buffet serves this kind with this variant (or none): the ice cream needs none, the others name one.
pub fn serves_order(kind: &str, variant: Option<&str>) -> bool {
    if kind == ICE_CREAM {
        return true;
    }
    variant.is_some_and(|v| serves_variant(kind, v))
}

/// What the buffet offers for a served kind.
pub fn offered(kind: &str) -> Vec<&'static str> {
    crate::choices::ids(kind).into_iter().filter(|v| serves_variant(kind, v)).collect()
}

/// The beach's loungers for a served kind (an order is had on a lounger).
pub fn served_spots(kind: &str, variant: Option<&str>) -> Vec<&'static Item> {
    if serves(kind) && (kind == ICE_CREAM || variant.is_none_or(|v| serves_variant(kind, v))) {
        crate::life::copies(LOUNGER)
    } else {
        Vec::new()
    }
}

/// The buffet's move for an order had on a beach lounger: `plaj_eat.<meal>`, `plaj_drink.<beverage>`, `plaj_snack.<snack>`.
pub fn move_of(kind: &str, variant: Option<&str>, copy: Option<&Item>) -> Option<String> {
    copy.filter(|c| at_plaj(c) && c.item == LOUNGER)?;
    if kind == ICE_CREAM {
        return Some(ICE_CREAM_MOVE.to_string());
    }
    let v = variant.filter(|v| serves_variant(kind, v))?;
    let prefix = SERVED.iter().find(|(k, _)| *k == kind).map(|(_, m)| *m)?;
    Some(format!("{prefix}.{v}"))
}

/// Whether an act at this copy is one of the buffet's served orders.
pub fn served(kind: &str, variant: Option<&str>, copy: Option<&Item>) -> bool {
    move_of(kind, variant, copy).is_some()
}

pub fn served_copy_id(kind: &str, copy: Option<&str>) -> bool {
    serves(kind) && copy.and_then(|id| house().item(id)).is_some_and(|c| at_plaj(c) && c.item == LOUNGER)
}

pub fn event_name(activity: &'static str, copy: Option<&str>) -> Option<&'static str> {
    if !served_copy_id(activity, copy) {
        return None;
    }
    EVENTS.iter().find(|(k, _)| *k == activity).map(|(_, e)| *e)
}

/// The copies to use from where the engram stands: at the beach, the beach's own copies when it has any; anywhere else,
/// never the beach's when the house has the same (a meal at home is the synthesizer's). What only the beach has (its
/// pastimes) is the beach's from anywhere: asked for from home, the engram walks out to it.
pub fn local(copies: Vec<&'static Item>, at: Point) -> Vec<&'static Item> {
    if here(at) {
        let mine: Vec<&'static Item> = copies.iter().copied().filter(|c| at_plaj(c)).collect();
        if !mine.is_empty() {
            return mine;
        }
    }
    let home: Vec<&'static Item> = copies.iter().copied().filter(|c| !at_plaj(c)).collect();
    if home.is_empty() {
        copies
    } else {
        home
    }
}

/// `local`, and a change of clothes asked for at the beach is made in one of its changing cabins (a second place of
/// the wardrobe, as the spa's cabin is), not by walking home to the wardrobe.
pub fn local_spots(name: &str, copies: Vec<&'static Item>, at: Point) -> Vec<&'static Item> {
    if name == crate::life::WARDROBE && here(at) {
        let cabins: Vec<&'static Item> = crate::life::copies(crate::rules::spa::CABIN).into_iter().filter(|c| at_plaj(c)).collect();
        if !cabins.is_empty() {
            return cabins;
        }
    }
    local(copies, at)
}

/// Whether an activity is in the pool: the lane swim. It needs swimwear.
pub fn in_water(name: &str, variant: Option<&str>) -> bool {
    name == crate::life::EXERCISE && variant == Some(SWIM)
}

/// Whether an activity happens at the beach, so the engram may stay in its swimwear for it: one at a beach copy, or,
/// before its copy is chosen, one the beach serves asked for while the engram is there.
pub fn keeps_swimwear(name: &str, variant: Option<&str>, copy: Option<&Item>, at: Point) -> bool {
    if let Some(c) = copy {
        return at_plaj(c);
    }
    if is_pastime(name) || in_water(name, variant) {
        return true;
    }
    here(at)
        && (serves(name) || name == crate::life::READ || name == crate::life::EXERCISE && variant.is_none_or(|v| v == SWIM) || name == crate::life::WARDROBE)
}

/// Whether a beach move is timed by its walking legs (the lane's steps, the walks to the shelf, the rack or the
/// buffet and back): the server reads its enter and exit at the act's walking speed, as the screen does (anims::paced).
pub fn paced_move(anim: &str) -> bool {
    let plaj = anim.starts_with("plaj_") || anim.starts_with("exercise.plaj_") || anim.starts_with("read.plaj_");
    plaj && crate::anims::get(anim).is_some_and(|a| !a.legs.is_empty())
}

/// The enter of a beach move at a walking speed, in ms (unscaled): its paced legs when it has them.
pub fn enter_ms(anim: &str, speed_mms: u64) -> i64 {
    match crate::anims::paced(anim, speed_mms) {
        Some(p) => p.enter_ms,
        None => crate::anims::get(anim).and_then(|a| a.enter).map_or(0, |e| (e * 1000.0).round() as i64),
    }
}

/// The beach cabin to change in: the beach's changing cabin nearest to `at`.
pub fn cabin_near(at: Point) -> Option<&'static Item> {
    crate::life::copies(crate::rules::spa::CABIN)
        .into_iter()
        .filter(|c| at_plaj(c))
        .min_by(|a, b| crate::path::distance(at, crate::layout::point(a.stand)).total_cmp(&crate::path::distance(at, crate::layout::point(b.stand))))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_beach_tables_agree_with_the_life_tables_and_the_menus() {
        assert!(crate::life::EXERCISES.contains(&(SWIM, LANE)), "the lane swim is a life exercise");
        for (k, item) in PASTIMES {
            assert!(crate::life::LEISURE.contains(&(k, item)), "{k} at {item} is a pastime");
        }
        assert!(crate::rules::books::SPOTS.contains(&LOUNGER), "a lounger is a reading spot");
        for m in MEALS {
            assert!(crate::rules::meals::meal_of(m).is_some(), "{m} is a house meal");
            assert!(serves_variant(crate::choices::EAT, m));
        }
        assert_eq!(offered(crate::choices::EAT).len(), MEALS.len());
        assert!(
            crate::life::LEISURE.contains(&(ICE_CREAM, "ice_cream_counter")),
            "the house's ice cream is a pastime"
        );
        assert_eq!(
            crate::rules::meals::routed(ICE_CREAM),
            Some(ICE_CREAM),
            "a meal of ice cream is the ice cream pastime"
        );
        assert!(!serves_variant(crate::choices::EAT, "steak"), "the buffet serves no hot meal");
        assert_eq!(offered("drink"), crate::rules::beverages::cold_ids(), "every cold drink, from the house list");
        assert!(!serves("coffee"), "nothing hot at the beach");
        let snacks = offered(crate::choices::SNACK);
        assert!(snacks.len() >= 60, "the house snack menu: {}", snacks.len());
        let menu = crate::rules::snacks::ids(crate::rules::snacks::Menu::Snack);
        assert!(snacks.iter().all(|s| menu.contains(s)), "only the house snack menu");
        assert!(serves_order(ICE_CREAM, None) && !serves_order(crate::choices::EAT, None));
        for (k, _) in EVENTS {
            assert!(serves(k));
        }
    }

    #[test]
    fn the_beach_is_in_the_station_layout_with_every_place_it_needs() {
        for item in [
            LANE,
            LOUNGER,
            TOWEL_PLACE,
            CASTLE_PLACE,
            BENCH,
            SKIP_PLACE,
            TOWEL_SHELF,
            TOY_RACK,
            BUFFET,
            SHELF,
        ] {
            let all = crate::life::copies(item);
            assert!(!all.is_empty(), "{item} is placed");
            assert!(all.iter().all(|c| at_plaj(c)), "{item} is the beach's");
            for c in all {
                assert!(here(crate::layout::point(c.stand)), "{}: its stand is inside the beach", c.id);
            }
        }
        let cabins: Vec<_> = crate::life::copies(crate::rules::spa::CABIN).into_iter().filter(|c| at_plaj(c)).collect();
        assert_eq!(cabins.len(), 2, "two changing cabins at the beach");
        assert_eq!(crate::life::copies(LANE).len(), 4, "four lanes");
    }

    #[test]
    fn every_order_the_buffet_offers_has_its_move_on_the_screen() {
        let l = crate::life::copies(LOUNGER)[0];
        for (kind, _) in SERVED {
            let ids: Vec<Option<&str>> = if kind == ICE_CREAM {
                vec![None]
            } else {
                offered(kind).into_iter().map(Some).collect()
            };
            assert!(!ids.is_empty(), "{kind}");
            for v in ids {
                let m = move_of(kind, v, Some(l)).unwrap_or_else(|| panic!("{kind} {v:?}"));
                let a = crate::anims::get(&m).unwrap_or_else(|| panic!("{m} is not in animations.json"));
                assert_eq!(a.item.as_deref(), Some(LOUNGER), "{m}");
            }
        }
        for (k, item) in PASTIMES {
            assert_eq!(crate::anims::get(k).and_then(|a| a.item.clone()).as_deref(), Some(item), "{k}");
        }
        assert_eq!(crate::anims::get(SWIM_MOVE).and_then(|a| a.item.clone()).as_deref(), Some(LANE));
        assert!(crate::anims::get("read.plaj_lounger").is_some());
    }

    #[test]
    fn an_order_on_a_beach_lounger_names_the_buffet_move() {
        let l = crate::life::copies(LOUNGER)[0];
        assert_eq!(move_of("eat", Some("sushi"), Some(l)).as_deref(), Some("plaj_eat.sushi"));
        assert_eq!(move_of("drink", Some("ayran"), Some(l)).as_deref(), Some("plaj_drink.ayran"));
        assert_eq!(move_of("snack", Some("potato_chips"), Some(l)).as_deref(), Some("plaj_snack.potato_chips"));
        assert_eq!(move_of("eat", Some("steak"), Some(l)), None);
        assert_eq!(move_of("ice_cream", None, Some(l)).as_deref(), Some("plaj_ice_cream"));
        assert_eq!(move_of("eat", None, Some(l)), None, "an order names its dish");
        let bench = crate::life::copies(BENCH)[0];
        assert_eq!(move_of("eat", Some("sushi"), Some(bench)), None, "orders are had on a lounger");
    }
}
