//! The café of Kafe sokak: its guest tables serve the house's meal and drink menus, brought by the café's own
//! service robots, and its WC is a copy of the house toilet. While the engram is at Kafe sokak, eating, drinking,
//! coffee and the toilet happen there; anywhere else they happen at home.

use crate::layout::{house, Item};
use crate::protocol::Point;

pub const ROOM: &str = "kafe";
pub const TABLE: &str = "cafe_table";
pub const TOILET: &str = "toilet";
pub const EAT_MOVE: &str = "kafe_eat";
pub const DRINK_MOVE: &str = "kafe_drink";
pub const KINDS: [&str; 3] = [crate::choices::EAT, "drink", "coffee"];
pub const EVENTS: [(&str, &str); 3] = [(crate::choices::EAT, "eat.kafe"), ("drink", "drink.kafe"), ("coffee", "coffee.kafe")];

pub fn serves(kind: &str) -> bool {
    KINDS.contains(&kind)
}

pub fn at_kafe(item: &Item) -> bool {
    item.room == ROOM
}

pub fn is_table(item: &Item) -> bool {
    item.item == TABLE
}

pub fn table_copy(copy: Option<&Item>) -> bool {
    copy.is_some_and(is_table)
}

/// A seat where orders are served to the engram (the café's tables): the engram walks straight to it, and a
/// further order asked while it sits there is served at the same seat without it standing up in between.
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

pub fn tables() -> Vec<&'static Item> {
    crate::life::copies(TABLE)
}

/// The café's move for an order at one of its tables: `kafe_eat.<meal>` or `kafe_drink.<beverage>`.
pub fn move_of(kind: &str, variant: Option<&str>, copy: Option<&Item>) -> Option<String> {
    if !table_copy(copy) || !serves(kind) {
        return None;
    }
    let v = variant.filter(|v| crate::choices::named(kind, v).is_some())?;
    Some(format!("{}.{v}", if kind == crate::choices::EAT { EAT_MOVE } else { DRINK_MOVE }))
}

/// The chores and logs see a café order under its own name, so it leaves no dishes and no table to wipe at home.
pub fn event_name(activity: &'static str, copy: Option<&str>) -> Option<&'static str> {
    if !table_id(copy) {
        return None;
    }
    EVENTS.iter().find(|(k, _)| *k == activity).map(|(_, e)| *e)
}

/// Whether a floor point is in Kafe sokak (the café, its terrace and frontage, or the gate street).
pub fn here(p: Point) -> bool {
    crate::here::region(p) == ROOM
}

/// The copies to use from where the engram stands: at the café, its own copies when it has any; anywhere else,
/// never the café's.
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

    fn table() -> Item {
        Item {
            id: "kafe_table_1".into(),
            item: TABLE.into(),
            room: ROOM.into(),
            rect: [0.0, 0.0, 0.7, 1.68],
            stand: [1.05, 0.23],
            look: [0.35, 0.84],
            pose: [0.35, 0.23],
            pose_look: [0.35, 1.84],
            alt: None,
        }
    }

    #[test]
    fn a_cafe_table_turns_a_meal_or_a_drink_into_the_cafe_move() {
        let t = table();
        assert_eq!(move_of("eat", Some("ramen"), Some(&t)).as_deref(), Some("kafe_eat.ramen"));
        assert_eq!(move_of("drink", Some("ayran"), Some(&t)).as_deref(), Some("kafe_drink.ayran"));
        assert_eq!(move_of("coffee", Some("latte"), Some(&t)).as_deref(), Some("kafe_drink.latte"));
        assert_eq!(move_of("eat", None, Some(&t)), None, "an order always names its dish");
        assert_eq!(move_of("eat", Some("latte"), Some(&t)), None, "a drink is no dish");
        assert_eq!(move_of("toilet", None, Some(&t)), None);
        let home = Item {
            item: "synthesizer_food".into(),
            room: "salon".into(),
            ..t
        };
        assert_eq!(move_of("eat", Some("ramen"), Some(&home)), None);
    }

    #[test]
    fn every_menu_item_has_its_cafe_move_in_the_timing_table() {
        let t = table();
        for kind in KINDS {
            for id in crate::choices::ids(kind) {
                let m = move_of(kind, Some(id), Some(&t)).unwrap();
                let a = crate::anims::get(&m).unwrap_or_else(|| panic!("{m} is not in animations.json"));
                assert_eq!(a.item.as_deref(), Some(TABLE), "{m}");
                assert_eq!(a.group, "activity", "{m}");
            }
        }
    }

    #[test]
    fn a_cafe_order_is_logged_apart_from_the_house_meals() {
        for (kind, event) in EVENTS {
            assert!(!crate::rules::chores::MEALS.contains(&event), "{event} must not make dishes");
            assert!(!crate::rules::chores::BITES.contains(&event), "{event} must not fill the bin");
            assert!(serves(kind));
        }
    }
}
