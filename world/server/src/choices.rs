use crate::life::{self, Kind};
use crate::rules::beverages;

pub struct Choice {
    pub kind: &'static str,
    pub key: &'static str,
    pub ids: fn() -> Vec<&'static str>,
    pub item: fn(&str) -> Option<&'static str>,
    pub moves: bool,
    pub weight: fn(&str) -> u64,
}

pub struct Route {
    pub kind: &'static str,
    pub keys: &'static [&'static str],
    pub ids: fn() -> Vec<&'static str>,
    pub keep: bool,
}

fn exercises() -> Vec<&'static str> {
    life::EXERCISES.iter().map(|(v, _)| *v).collect()
}

fn exercise_item(id: &str) -> Option<&'static str> {
    life::EXERCISES.iter().find(|(e, _)| *e == id).map(|(_, item)| *item)
}

fn even(_: &str) -> u64 {
    1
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

pub const CHOICES: [Choice; 4] = [
    Choice {
        kind: life::EXERCISE,
        key: "exercise",
        ids: exercises,
        item: exercise_item,
        moves: true,
        weight: even,
    },
    Choice {
        kind: "drink",
        key: BEVERAGE,
        ids: beverages::cold_ids,
        item: synthesizer,
        moves: true,
        weight: beverages::weight,
    },
    Choice {
        kind: "coffee",
        key: BREW,
        ids: beverages::hot_ids,
        item: coffee_machine,
        moves: true,
        weight: even,
    },
    Choice {
        kind: "wine",
        key: WINE,
        ids: corner_wines,
        item: wine_corner,
        moves: true,
        weight: even,
    },
];

pub const ROUTES: [Route; 5] = [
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
];

pub fn of(kind: &str) -> Option<&'static Choice> {
    CHOICES.iter().find(|c| c.kind == kind)
}

pub fn ids(kind: &str) -> Vec<&'static str> {
    of(kind).map(|c| (c.ids)()).unwrap_or_default()
}

pub fn named(kind: &str, name: &str) -> Option<&'static str> {
    ids(kind).into_iter().find(|id| *id == name)
}

pub fn item_of(kind: &str, id: &str) -> Option<&'static str> {
    let c = of(kind)?;
    named(kind, id).and_then(c.item)
}

pub fn weighted(kind: &str) -> Vec<(&'static str, u64)> {
    of(kind).map(|c| (c.ids)().into_iter().map(|id| (id, (c.weight)(id))).collect()).unwrap_or_default()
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
    let to = life::kind(r.kind)?;
    let variant = if r.keep { named(r.kind, id).or(Some(id)) } else { None };
    Some((to, variant))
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

pub fn keys() -> Vec<&'static str> {
    let mut out: Vec<&'static str> = Vec::new();
    for c in &CHOICES {
        if !out.contains(&c.key) {
            out.push(c.key);
        }
    }
    out
}

pub fn accepted_under(key: &str) -> Vec<&'static str> {
    let mut out: Vec<&'static str> = Vec::new();
    for c in CHOICES.iter().filter(|c| c.key == key) {
        for id in accepted(c.kind) {
            if !out.contains(&id) {
                out.push(id);
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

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
        assert!(accepted_under(WINE).iter().all(|id| crate::rules::bar::drink_of(id).is_some()));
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
