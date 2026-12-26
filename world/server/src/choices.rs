use crate::life::{self, Kind, BAR, EXERCISE, EXERCISES};
use crate::rules::bar::{self, DRINK_KEY};
use crate::rules::beverages;
use crate::rules::meals;
use crate::rules::snacks::{self, Menu};
use crate::text::Code;
use serde_json::{json, Map, Value};

pub const SNACK: &str = "snack";
pub const FRUIT: &str = "fruit";
pub const EAT: &str = "eat";
pub const MEAL: &str = "meal";

#[derive(Clone, Copy, Debug)]
pub struct Choice {
    pub kind: &'static str,
    pub key: &'static str,
    pub ids: fn() -> Vec<&'static str>,
    pub item: fn(&str) -> Option<&'static str>,
    pub weight: fn(&str) -> u64,
    pub moves: bool,
    pub fits: fn(&str, u32) -> bool,
}

fn exercise_ids() -> Vec<&'static str> {
    EXERCISES.iter().map(|(v, _)| *v).collect()
}

fn exercise_item(id: &str) -> Option<&'static str> {
    EXERCISES.iter().find(|(v, _)| *v == id).map(|(_, item)| *item)
}

fn snack_ids() -> Vec<&'static str> {
    snacks::ids(Menu::Snack)
}

fn fruit_ids() -> Vec<&'static str> {
    snacks::ids(Menu::Fruit)
}

fn snack_item(id: &str) -> Option<&'static str> {
    snacks::on_menu(Menu::Snack, id).map(|s| s.source.item())
}

fn fruit_item(id: &str) -> Option<&'static str> {
    snacks::on_menu(Menu::Fruit, id).map(|s| s.source.item())
}

fn drink_item(id: &str) -> Option<&'static str> {
    bar::drink_of(id).map(|_| "bar_counter")
}

fn even(_: &str) -> u64 {
    1
}

fn always(_: &str, _: u32) -> bool {
    true
}

fn synthesizer(_: &str) -> Option<&'static str> {
    Some("synthesizer_food")
}

fn coffee_machine(_: &str) -> Option<&'static str> {
    Some("coffee_machine")
}

fn wine_corner(_: &str) -> Option<&'static str> {
    Some("wine_corner")
}

fn corner_wines() -> Vec<&'static str> {
    beverages::CORNER_WINES.to_vec()
}

fn bar_drinks() -> Vec<&'static str> {
    crate::rules::bar::DRINKS.iter().map(|d| d.id).collect()
}

fn black_tea() -> Vec<&'static str> {
    vec![beverages::BLACK_TEA]
}

fn turkish_coffee() -> Vec<&'static str> {
    vec![beverages::TURKISH_COFFEE]
}

pub const BEVERAGE: &str = "beverage";
pub const BREW: &str = "brew";
pub const DRINK: &str = "drink";
pub const WINE: &str = "wine";

pub struct Route {
    pub kind: &'static str,
    pub keys: &'static [&'static str],
    pub ids: fn() -> Vec<&'static str>,
    pub keep: bool,
}

pub const ROUTES: [Route; 6] = [
    Route {
        kind: "drink",
        keys: &[BEVERAGE, BREW],
        ids: beverages::cold_ids,
        keep: true,
    },
    Route {
        kind: "coffee",
        keys: &[BEVERAGE, BREW],
        ids: beverages::hot_ids,
        keep: true,
    },
    Route {
        kind: "tea",
        keys: &[BEVERAGE, BREW],
        ids: black_tea,
        keep: false,
    },
    Route {
        kind: "turkish_coffee",
        keys: &[BEVERAGE, BREW],
        ids: turkish_coffee,
        keep: false,
    },
    Route {
        kind: "bar",
        keys: &[BEVERAGE, BREW, DRINK, WINE],
        ids: bar_drinks,
        keep: true,
    },
    Route {
        kind: "ice_cream",
        keys: &[MEAL],
        ids: meals::routed_ids,
        keep: false,
    },
];

pub const CHOICES: [Choice; 8] = [
    Choice {
        kind: EXERCISE,
        key: "exercise",
        ids: exercise_ids,
        item: exercise_item,
        weight: even,
        moves: true,
        fits: always,
    },
    Choice {
        kind: SNACK,
        key: "snack",
        ids: snack_ids,
        item: snack_item,
        weight: even,
        moves: true,
        fits: always,
    },
    Choice {
        kind: FRUIT,
        key: "fruit",
        ids: fruit_ids,
        item: fruit_item,
        weight: even,
        moves: true,
        fits: always,
    },
    Choice {
        kind: "drink",
        key: BEVERAGE,
        ids: beverages::cold_ids,
        item: synthesizer,
        weight: beverages::weight,
        moves: true,
        fits: always,
    },
    Choice {
        kind: "coffee",
        key: BREW,
        ids: beverages::hot_ids,
        item: coffee_machine,
        weight: even,
        moves: true,
        fits: always,
    },
    Choice {
        kind: "wine",
        key: WINE,
        ids: corner_wines,
        item: wine_corner,
        weight: even,
        moves: true,
        fits: always,
    },
    Choice {
        kind: EAT,
        key: MEAL,
        ids: meals::ids,
        item: meals::item,
        weight: meals::weight,
        moves: true,
        fits: meals::fits,
    },
    Choice {
        kind: BAR,
        key: DRINK_KEY,
        ids: bar_drinks,
        item: drink_item,
        weight: even,
        fits: always,
        moves: true,
    },
];

pub fn of(kind: &str) -> Option<&'static Choice> {
    CHOICES.iter().find(|c| c.kind == kind)
}

pub fn key(kind: &str) -> Option<&'static str> {
    of(kind).map(|c| c.key)
}

pub fn ids(kind: &str) -> Vec<&'static str> {
    of(kind).map(|c| (c.ids)()).unwrap_or_default()
}

pub fn named(kind: &str, name: &str) -> Option<&'static str> {
    ids(kind).into_iter().find(|id| *id == name)
}

pub fn item_of(kind: &str, id: &str) -> Option<&'static str> {
    of(kind).and_then(|c| (c.item)(id))
}

pub fn moves(kind: &str, id: &str) -> bool {
    of(kind).is_some_and(|c| c.moves) && named(kind, id).is_some()
}

pub fn weighted(kind: &str) -> Vec<(&'static str, u64)> {
    of(kind)
        .map(|c| (c.ids)().into_iter().map(|id| (id, (c.weight)(id))).collect())
        .unwrap_or_default()
}

pub fn weighted_at(kind: &str, hour: u32) -> Vec<(&'static str, u64)> {
    let Some(c) = of(kind) else { return Vec::new() };
    weighted(kind).into_iter().filter(|(id, _)| (c.fits)(id, hour)).collect()
}

pub fn schema() -> Map<String, Value> {
    CHOICES
        .iter()
        .map(|c| (c.key.to_string(), json!({ "type": "string", "enum": accepted(c.kind) })))
        .collect()
}

fn routes(key: &str) -> impl Iterator<Item = &'static Route> + '_ {
    ROUTES.iter().filter(move |r| r.keys.contains(&key) && life::kind(r.kind).is_some())
}

pub fn routed(kind: &str, name: &str) -> Option<(Kind, Option<&'static str>)> {
    let c = of(kind)?;
    if let Some(id) = named(kind, name) {
        return Some((life::kind(kind)?, Some(id)));
    }
    let r = routes(c.key).find(|r| (r.ids)().contains(&name))?;
    let id = (r.ids)().into_iter().find(|id| *id == name)?;
    let variant = if r.keep { named(r.kind, id).or(Some(id)) } else { None };
    Some((life::kind(r.kind)?, variant))
}

pub fn routed_ask(kind: &str, request: &Value) -> Result<Option<(Kind, Option<&'static str>)>, Code> {
    let Some(c) = of(kind) else { return Ok(None) };
    match request.get(c.key) {
        None | Some(Value::Null) => Ok(None),
        Some(v) => v.as_str().and_then(|name| routed(kind, name)).map(Some).ok_or(Code::LiveBadInput),
    }
}

pub fn accepted(kind: &str) -> Vec<&'static str> {
    let Some(c) = of(kind) else { return Vec::new() };
    let mut out = (c.ids)();
    for r in routes(c.key) {
        for id in (r.ids)() {
            if !out.contains(&id) {
                out.push(id);
            }
        }
    }
    out
}

pub fn asked(kind: &str, request: &Value) -> Result<Option<&'static str>, Code> {
    let Some(c) = of(kind) else { return Ok(None) };
    match request.get(c.key) {
        None | Some(Value::Null) => Ok(None),
        Some(v) => v.as_str().and_then(|name| named(kind, name)).map(Some).ok_or(Code::LiveBadInput),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_kind_with_choices_has_its_own_key_and_every_choice_has_an_item_and_a_weight() {
        for (i, c) in CHOICES.iter().enumerate() {
            assert!(CHOICES[..i].iter().all(|o| o.kind != c.kind && o.key != c.key), "{}", c.kind);
            assert!(crate::life::kind(c.kind).is_some(), "{}", c.kind);
            let ids = (c.ids)();
            assert!(!ids.is_empty(), "{}", c.kind);
            for id in ids {
                assert!((c.item)(id).is_some(), "{} {id}", c.kind);
                assert!((c.weight)(id) > 0, "{} {id}", c.kind);
                assert_eq!(named(c.kind, id), Some(id));
            }
        }
        assert_eq!(ids(EXERCISE), exercise_ids());
        assert_eq!(item_of(EXERCISE, "treadmill"), Some("treadmill"));
        assert_eq!(item_of(SNACK, "yogurt"), Some("fridge"));
        assert_eq!(item_of(SNACK, "turkish_delight"), Some(snacks::PANTRY));
        assert_eq!(item_of(FRUIT, "banana"), Some("kitchen_island"));
        assert_eq!(item_of(SNACK, "banana"), None);
        assert_eq!(named("coffee", "banana"), None);
        assert!(weighted("read").is_empty());
    }

    #[test]
    fn a_request_names_its_choice_under_its_key_and_a_wrong_name_is_bad_input() {
        assert_eq!(
            asked(SNACK, &json!({ "type": "snack", "snack": "turkish_delight" })),
            Ok(Some("turkish_delight"))
        );
        assert_eq!(asked(FRUIT, &json!({ "type": "fruit", "fruit": "banana" })), Ok(Some("banana")));
        assert_eq!(asked(SNACK, &json!({ "type": "snack" })), Ok(None));
        assert_eq!(asked(SNACK, &json!({ "type": "snack", "snack": null })), Ok(None));
        assert_eq!(asked("coffee", &json!({ "type": "coffee", "snack": "turkish_delight" })), Ok(None));
        for bad in [json!({ "snack": "banana" }), json!({ "snack": 3 }), json!({ "snack": "" })] {
            assert_eq!(asked(SNACK, &bad), Err(Code::LiveBadInput), "{bad}");
        }
        assert_eq!(asked(FRUIT, &json!({ "fruit": "potato_chips" })), Err(Code::LiveBadInput));
        let s = schema();
        assert_eq!(s["snack"]["enum"].as_array().unwrap().len(), snacks::ids(Menu::Snack).len());
        assert_eq!(s["fruit"]["enum"].as_array().unwrap().len(), snacks::ids(Menu::Fruit).len());
        assert_eq!(s["exercise"]["enum"], json!(exercise_ids()));
    }

    #[test]
    fn every_row_names_a_kind_and_every_id_has_its_item() {
        for c in &CHOICES {
            assert!(life::kind(c.kind).is_some(), "{}", c.kind);
            for id in (c.ids)() {
                let item = item_of(c.kind, id).unwrap();
                assert!(!life::copies(item).is_empty(), "{} {id} {item}", c.kind);
                assert!((c.weight)(id) > 0, "{} {id}", c.kind);
            }
        }
        assert_eq!(named("drink", "ayran"), Some("ayran"));
        assert_eq!(named("drink", "latte"), None);
        assert_eq!(named("coffee", "latte"), Some("latte"));
        assert_eq!(named("wine", "red_wine"), Some("red_wine"));
        assert_eq!(named("wine", "negroni"), None);
        assert_eq!(item_of("exercise", "treadmill"), Some("treadmill"));
    }

    #[test]
    fn a_name_goes_to_the_place_that_makes_it() {
        let to = |kind: &str, name: &str| routed(kind, name).map(|(k, v)| (k.name, v));
        assert_eq!(to("drink", "ayran"), Some(("drink", Some("ayran"))));
        assert_eq!(to("drink", "latte"), Some(("coffee", Some("latte"))));
        assert_eq!(to("coffee", "water"), Some(("drink", Some("water"))));
        assert_eq!(to("coffee", "cappuccino"), Some(("coffee", Some("cappuccino"))));
        assert_eq!(to("wine", "white_wine"), Some(("wine", Some("white_wine"))));
        assert_eq!(to("drink", "nonsense"), None);
        assert_eq!(to("eat", "water"), None);
        let tea = life::kind("tea").is_some();
        assert_eq!(to("drink", beverages::BLACK_TEA).is_some(), tea);
        assert_eq!(to("coffee", beverages::TURKISH_COFFEE).is_some(), life::kind("turkish_coffee").is_some());
        let bar = life::kind("bar").is_some();
        assert_eq!(to("drink", "negroni").is_some(), bar);
        assert_eq!(to("wine", "negroni").is_some(), bar);
        assert_eq!(to("wine", "water"), None);
        for id in accepted("drink") {
            assert!(routed("drink", id).is_some(), "{id}");
            assert!(routed("coffee", id).is_some(), "{id}");
        }
        assert_eq!(accepted("drink").len(), accepted("coffee").len());
        assert!(accepted("wine").iter().all(|id| crate::rules::bar::drink_of(id).is_some()));
    }

    #[test]
    fn the_world_picks_water_most_of_the_time_when_the_thirst_names_nothing() {
        let w = weighted("drink");
        let total: u64 = w.iter().map(|(_, n)| n).sum();
        let water = w.iter().find(|(id, _)| *id == "water").map(|(_, n)| *n).unwrap();
        assert!(water * 2 > total);
        assert!(weighted("coffee").iter().all(|(_, n)| *n == 1));
        assert!(weighted("exercise").iter().all(|(_, n)| *n == 1));
    }
}
