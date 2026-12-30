//! Kafe sokak: the café, the restaurant and the bar. Their guest seats serve the house's menus, brought by each
//! section's own robots: the café and restaurant tables the house meals, cold drinks and coffee, the bar's stools and
//! high tables the house bar's drinks. The café's WC is a copy of the house toilet. While the engram is at Kafe sokak,
//! eating, drinking, coffee, the bar and the toilet happen there; anywhere else they happen at home.

use crate::layout::{house, Item};
use crate::protocol::Point;

pub const ROOM: &str = "kafe";
pub const TABLE: &str = "cafe_table";
pub const RESTORAN_TABLE: &str = "restoran_table";
pub const STOOL: &str = "bar_stool";
pub const HIGH_TABLE: &str = "bar_high_table";
pub const TOILET: &str = "toilet";
pub const EAT_MOVE: &str = "kafe_eat";
pub const DRINK_MOVE: &str = "kafe_drink";
pub const KINDS: [&str; 3] = [crate::choices::EAT, "drink", "coffee"];
pub const BAR_KINDS: [&str; 1] = [crate::life::BAR];
pub const EVENTS: [(&str, &str); 3] = [(crate::choices::EAT, "eat.kafe"), ("drink", "drink.kafe"), ("coffee", "coffee.kafe")];
pub const RESTORAN_EVENTS: [(&str, &str); 3] = [
    (crate::choices::EAT, "eat.restoran"),
    ("drink", "drink.restoran"),
    ("coffee", "coffee.restoran"),
];

/// A kind of guest seat: the item it is, the section it is in, what it serves, the move prefixes for a meal and for
/// a drink, and the names its orders are logged under (none: the house name, as for the bar).
pub struct Seat {
    pub item: &'static str,
    pub section: &'static str,
    pub kinds: &'static [&'static str],
    pub eat: &'static str,
    pub drink: &'static str,
    pub events: &'static [(&'static str, &'static str)],
}

pub const SEATS: [Seat; 4] = [
    Seat {
        item: TABLE,
        section: "kafe",
        kinds: &KINDS,
        eat: EAT_MOVE,
        drink: DRINK_MOVE,
        events: &EVENTS,
    },
    Seat {
        item: RESTORAN_TABLE,
        section: "restoran",
        kinds: &KINDS,
        eat: "restoran_eat",
        drink: "restoran_drink",
        events: &RESTORAN_EVENTS,
    },
    Seat {
        item: STOOL,
        section: "bar",
        kinds: &BAR_KINDS,
        eat: "",
        drink: "barsokak_drink",
        events: &[],
    },
    Seat {
        item: HIGH_TABLE,
        section: "bar",
        kinds: &BAR_KINDS,
        eat: "",
        drink: "barsokak_table",
        events: &[],
    },
];

pub fn seat_of(item: &Item) -> Option<&'static Seat> {
    SEATS.iter().find(|s| s.item == item.item)
}

/// Whether some guest seat at Kafe sokak serves this kind.
pub fn serves(kind: &str) -> bool {
    SEATS.iter().any(|s| s.kinds.contains(&kind))
}

/// Whether this seat serves this kind.
pub fn seat_serves(item: &Item, kind: &str) -> bool {
    seat_of(item).is_some_and(|s| s.kinds.contains(&kind))
}

pub fn at_kafe(item: &Item) -> bool {
    item.room == ROOM
}

/// Whether an item is a guest seat of Kafe sokak (a café or restaurant table, a bar stool or a high table).
pub fn is_table(item: &Item) -> bool {
    seat_of(item).is_some()
}

pub fn table_copy(copy: Option<&Item>) -> bool {
    copy.is_some_and(is_table)
}

/// A seat where orders are served to the engram (a café or restaurant table, a bar stool or high table): the engram
/// walks straight to it, and a further order it serves, asked while the engram sits there, is served at the same seat
/// without it standing up in between.
pub fn served_seat(copy: Option<&Item>) -> bool {
    table_copy(copy)
}

/// How far into a served move's enter the guest is seated (the served move's `seated` in animations.json): an
/// order chained at the same seat starts its move there, so both sides skip the sitting down.
pub fn seated_ms(anim: &str) -> i64 {
    crate::anims::get(anim).and_then(|a| a.seated).map_or(0, |s| (s * 1000.0).round() as i64)
}

pub fn table_id(copy: Option<&str>) -> bool {
    copy.and_then(|id| house().item(id)).is_some_and(is_table)
}

/// The section a seat copy is in, for the café and the restaurant tables (whose orders are told with their place).
pub fn table_section(copy: Option<&str>) -> Option<&'static str> {
    copy.and_then(|id| house().item(id))
        .and_then(seat_of)
        .filter(|s| !s.events.is_empty())
        .map(|s| s.section)
}

/// The café's guest tables.
pub fn tables() -> Vec<&'static Item> {
    crate::life::copies(TABLE)
}

/// Every guest seat at Kafe sokak that serves this kind.
pub fn seats_for(kind: &str) -> Vec<&'static Item> {
    SEATS
        .iter()
        .filter(|s| s.kinds.contains(&kind))
        .flat_map(|s| crate::life::copies(s.item))
        .collect()
}

/// The seat's move for an order: `kafe_eat.<meal>`, `restoran_drink.<beverage>`, `barsokak_drink.<bar drink>` and so on.
pub fn move_of(kind: &str, variant: Option<&str>, copy: Option<&Item>) -> Option<String> {
    let seat = copy.and_then(seat_of)?;
    if !seat.kinds.contains(&kind) {
        return None;
    }
    let v = variant.filter(|v| crate::choices::named(kind, v).is_some())?;
    Some(format!("{}.{v}", if kind == crate::choices::EAT { seat.eat } else { seat.drink }))
}

/// The chores and logs see a café or restaurant order under its own name, so it leaves no dishes and no table to wipe
/// at home. A bar order keeps the house bar's name (the bar makes no chores).
pub fn event_name(activity: &'static str, copy: Option<&str>) -> Option<&'static str> {
    let seat = copy.and_then(|id| house().item(id)).and_then(seat_of)?;
    seat.events.iter().find(|(k, _)| *k == activity).map(|(_, e)| *e)
}

/// Whether a floor point is in Kafe sokak (any of its sections, their frontage, or the gate street).
pub fn here(p: Point) -> bool {
    crate::here::region(p) == ROOM
}

/// The copies to use from where the engram stands: at Kafe sokak, its own copies when it has any; anywhere else,
/// never Kafe sokak's.
pub fn local(copies: Vec<&'static Item>, at: Point) -> Vec<&'static Item> {
    if here(at) {
        let mine: Vec<&'static Item> = copies.iter().copied().filter(|c| at_kafe(c)).collect();
        if !mine.is_empty() {
            return mine;
        }
    }
    copies.into_iter().filter(|c| !at_kafe(c)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seat(item: &str) -> Item {
        Item {
            id: "kafe_table_1".into(),
            item: item.into(),
            room: ROOM.into(),
            rect: [0.0, 0.0, 0.7, 1.68],
            stand: [1.05, 0.23],
            look: [0.35, 0.84],
            pose: [0.35, 0.23],
            pose_look: [0.35, 1.84],
            alt: None,
            variant: None,
        }
    }

    #[test]
    fn a_cafe_table_turns_a_meal_or_a_drink_into_the_cafe_move() {
        let t = seat(TABLE);
        assert_eq!(move_of("eat", Some("ramen"), Some(&t)).as_deref(), Some("kafe_eat.ramen"));
        assert_eq!(move_of("drink", Some("ayran"), Some(&t)).as_deref(), Some("kafe_drink.ayran"));
        assert_eq!(move_of("coffee", Some("latte"), Some(&t)).as_deref(), Some("kafe_drink.latte"));
        assert_eq!(move_of("eat", None, Some(&t)), None, "an order always names its dish");
        assert_eq!(move_of("eat", Some("latte"), Some(&t)), None, "a drink is no dish");
        assert_eq!(move_of("toilet", None, Some(&t)), None);
        assert_eq!(move_of("bar", Some("beer"), Some(&t)), None, "the café pours no bar drinks");
        let home = Item {
            item: "synthesizer_food".into(),
            room: "salon".into(),
            ..t
        };
        assert_eq!(move_of("eat", Some("ramen"), Some(&home)), None);
    }

    #[test]
    fn a_restaurant_table_serves_the_same_menus_under_its_own_moves_and_the_bar_serves_the_bar_drinks() {
        let r = seat(RESTORAN_TABLE);
        assert_eq!(move_of("eat", Some("ramen"), Some(&r)).as_deref(), Some("restoran_eat.ramen"));
        assert_eq!(move_of("coffee", Some("latte"), Some(&r)).as_deref(), Some("restoran_drink.latte"));
        assert_eq!(move_of("bar", Some("beer"), Some(&r)), None);
        let stool = seat(STOOL);
        assert_eq!(move_of("bar", Some("negroni"), Some(&stool)).as_deref(), Some("barsokak_drink.negroni"));
        assert_eq!(move_of("eat", Some("ramen"), Some(&stool)), None, "the bar serves no meals");
        assert_eq!(move_of("drink", Some("ayran"), Some(&stool)), None);
        let high = seat(HIGH_TABLE);
        assert_eq!(move_of("bar", Some("beer"), Some(&high)).as_deref(), Some("barsokak_table.beer"));
        assert!(seat_serves(&high, "bar") && !seat_serves(&high, "eat") && seat_serves(&r, "eat"));
    }

    #[test]
    fn every_menu_item_has_its_move_at_every_seat_in_the_timing_table() {
        for s in &SEATS {
            let t = seat(s.item);
            for kind in s.kinds {
                for id in crate::choices::ids(kind) {
                    let m = move_of(kind, Some(id), Some(&t)).unwrap();
                    let a = crate::anims::get(&m).unwrap_or_else(|| panic!("{m} is not in animations.json"));
                    assert_eq!(a.item.as_deref(), Some(s.item), "{m}");
                    assert_eq!(a.group, "activity", "{m}");
                }
            }
        }
    }

    #[test]
    fn a_cafe_or_restaurant_order_is_logged_apart_from_the_house_meals() {
        for (kind, event) in EVENTS.iter().chain(RESTORAN_EVENTS.iter()) {
            assert!(!crate::rules::chores::MEALS.contains(event), "{event} must not make dishes");
            assert!(!crate::rules::chores::BITES.contains(event), "{event} must not fill the bin");
            assert!(serves(kind));
        }
        assert!(serves("bar"));
    }
}
