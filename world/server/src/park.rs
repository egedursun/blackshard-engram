//! The park: its fitness equipment and running loop meet the movement need, a picnic packed at its buffet meets the
//! hunger need and a thermos of tea or coffee from the buffet meets the thirst need (DISARI.md "Dışarıdayken
//! ihtiyaçlar": park = food and sport; the owner added the thermos for thirst). Its pastimes are the walking lap, a
//! bench, the lawn, reading, sketching, music on headphones, yoga, meditation and the pond's jetty. While the
//! engram is in the park these happen there; anywhere else every need is met at home and the park's copies are never
//! picked unless the park is asked for by name.
//!
//! The picnic and thermos moves are listed by the screen's move table (`assets/animations.json`): a meal is a
//! picnic meal when `park_picnic.<meal>` exists, a beverage a thermos drink when `park_thermos.<beverage>` exists.

use crate::layout::Item;
use crate::protocol::Point;

pub const ROOM: &str = "park";
pub const PICNIC: &str = "park_picnic";
pub const BENCH: &str = "park_bench";
pub const LAWN: &str = "park_lawn";
pub const KIOSK: &str = "park_kiosk";
pub const SHELF: &str = "park_book_shelf";
pub const MAT_RACK: &str = "park_mat_rack";
pub const MAT: &str = "park_mat";
pub const PICNIC_MOVE: &str = "park_picnic";
pub const THERMOS_MOVE: &str = "park_thermos";
pub const MUSIC: &str = "park_listen_music";
/// The places to listen to music on headphones and to read: a bench or the lawn.
pub const SEATS: [&str; 2] = [BENCH, LAWN];
/// The park's exercise variants and their equipment.
pub const EXERCISES: [(&str, &str); 4] = [
    ("park_run", "park_track"),
    ("park_pull_up", "park_pull_up_bar"),
    ("park_dips", "park_parallel_bars"),
    ("park_stretch", "park_stretch"),
];
/// The kinds a thermos serves: the thirst need's drink and a coffee asked for.
pub const THERMOS_KINDS: [&str; 2] = ["drink", "coffee"];
/// How the chores and logs see an order met in the park: it leaves no dishes at home.
pub const EVENTS: [(&str, &str); 3] = [(crate::choices::EAT, "eat.park"), ("drink", "drink.park"), ("coffee", "coffee.park")];

pub fn at_park(item: &Item) -> bool {
    item.room == ROOM
}

/// Whether a floor point is in the park.
pub fn here(p: Point) -> bool {
    crate::here::region(p) == ROOM
}

pub fn picnic_meal(meal: &str) -> bool {
    crate::anims::get(&format!("{PICNIC_MOVE}.{meal}")).is_some()
}

pub fn thermos_drink(beverage: &str) -> bool {
    crate::anims::get(&format!("{THERMOS_MOVE}.{beverage}")).is_some()
}

/// The meals the buffet packs and the beverages it fills a thermos with, from the move table.
pub fn picnic_meals() -> Vec<&'static str> {
    crate::choices::ids(crate::choices::EAT).into_iter().filter(|m| picnic_meal(m)).collect()
}

pub fn thermos_drinks() -> Vec<&'static str> {
    crate::rules::beverages::hot_ids().into_iter().filter(|b| thermos_drink(b)).collect()
}

/// The variants a served kind takes only in the park: a thermos of tea or coffee for thirst, which is no house drink
/// (the house's drink variants are cold), so the kinds table lists the park's thirst moves too.
pub fn park_variants(kind: &str) -> Vec<&'static str> {
    if THERMOS_KINDS.contains(&kind) {
        thermos_drinks()
    } else {
        Vec::new()
    }
}

pub fn serves(kind: &str) -> bool {
    kind == crate::choices::EAT || THERMOS_KINDS.contains(&kind)
}

/// The park's copies of a served kind's place: the picnic places for a meal, the benches for a thermos.
pub fn served_spots(kind: &str, variant: Option<&str>) -> Vec<&'static Item> {
    if kind == crate::choices::EAT && variant.is_none_or(picnic_meal) {
        return crate::life::copies(PICNIC);
    }
    if THERMOS_KINDS.contains(&kind) && variant.is_none_or(thermos_drink) {
        return crate::life::copies(BENCH);
    }
    Vec::new()
}

/// The park's move for a served order: `park_picnic.<meal>` at a picnic place, `park_thermos.<beverage>` at a bench.
pub fn move_of(kind: &str, variant: Option<&str>, copy: Option<&Item>) -> Option<String> {
    let copy = copy.filter(|c| at_park(c))?;
    let v = variant?;
    if kind == crate::choices::EAT && copy.item == PICNIC && picnic_meal(v) {
        return Some(format!("{PICNIC_MOVE}.{v}"));
    }
    if THERMOS_KINDS.contains(&kind) && copy.item == BENCH && thermos_drink(v) {
        return Some(format!("{THERMOS_MOVE}.{v}"));
    }
    None
}

/// Whether an act at this copy is one of the buffet's served orders.
pub fn served(kind: &str, variant: Option<&str>, copy: Option<&Item>) -> bool {
    move_of(kind, variant, copy).is_some()
}

pub fn event_name(activity: &'static str, copy: Option<&str>) -> Option<&'static str> {
    let c = copy.and_then(|id| crate::layout::house().item(id))?;
    if !at_park(c) || !(c.item == PICNIC || c.item == BENCH) {
        return None;
    }
    EVENTS.iter().find(|(k, _)| *k == activity).map(|(_, e)| *e)
}

/// The copies to use from where the engram stands: in the park, the park's own copies when it has any; anywhere
/// else, never the park's, unless only the park has the thing (a walk round the park's loop is had in the park).
pub fn local(copies: Vec<&'static Item>, at: Point) -> Vec<&'static Item> {
    let (mine, rest): (Vec<&'static Item>, Vec<&'static Item>) = copies.into_iter().partition(|c| at_park(c));
    if (here(at) && !mine.is_empty()) || rest.is_empty() {
        mine
    } else {
        rest
    }
}

/// The park's pastimes with more than one kind of place: the move names the place (`park_listen_music.park_bench`).
pub fn seat_move(name: &str, copy: Option<&Item>) -> Option<String> {
    let c = copy.filter(|c| at_park(c) && SEATS.contains(&c.item.as_str()))?;
    (name == MUSIC).then(|| format!("{MUSIC}.{}", c.item))
}

/// Whether a park move is timed by its walking legs (the walk between the kiosk, the shelf or the rack and the
/// place): the server reads its enter and exit at the act's walking speed, as the screen does (anims::paced).
pub fn paced_move(anim: &str) -> bool {
    let park = anim.starts_with("park_") || anim.starts_with("exercise.park_") || anim.starts_with("read.park_");
    park && crate::anims::get(anim).is_some_and(|a| !a.legs.is_empty())
}

/// The enter of a park move at a walking speed, in ms (unscaled): its paced legs when it has them.
pub fn enter_ms(anim: &str, speed_mms: u64) -> i64 {
    match crate::anims::paced(anim, speed_mms) {
        Some(p) => p.enter_ms,
        None => crate::anims::get(anim).and_then(|a| a.enter).map_or(0, |e| (e * 1000.0).round() as i64),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_park_tables_agree_with_the_life_tables() {
        for (v, item) in EXERCISES {
            assert!(crate::life::EXERCISES.contains(&(v, item)), "{v} at {item} is a life exercise");
        }
        for s in SEATS {
            assert!(crate::rules::books::SPOTS.contains(&s), "{s} is a reading spot");
        }
        assert!(crate::life::LEISURE.contains(&(MUSIC, BENCH)));
        for (k, _) in EVENTS {
            assert!(serves(k));
        }
    }
}
