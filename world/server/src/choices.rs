use crate::life::{EXERCISE, EXERCISES};
use crate::rules::meals;
use crate::rules::snacks::{self, Menu};
use crate::text::Code;
use serde_json::{json, Map, Value};

pub const SNACK: &str = "snack";
pub const FRUIT: &str = "fruit";
pub const EAT: &str = "eat";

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

fn even(_: &str) -> u64 {
    1
}

fn always(_: &str, _: u32) -> bool {
    true
}

pub const CHOICES: [Choice; 4] = [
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
        kind: EAT,
        key: "meal",
        ids: meals::ids,
        item: meals::item,
        weight: meals::weight,
        moves: true,
        fits: meals::fits,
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
        .map(|c| (c.key.to_string(), json!({ "type": "string", "enum": (c.ids)() })))
        .collect()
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
        assert!(weighted("coffee").is_empty());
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
}
