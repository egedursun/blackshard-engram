use crate::layout::{house, point, Item};
use crate::protocol::Point;
use crate::rules::cooking::{self as rules, Dish, Method, COOKED, ROOM, STOVE};
use crate::rules::meals::{self, Meal};

pub fn is_meal(name: &str) -> bool {
    name == crate::choices::EAT
}

pub fn at_studio(item: &Item) -> bool {
    item.room == ROOM
}

pub fn studio_copy(copy: Option<&Item>) -> bool {
    copy.is_some_and(at_studio)
}

pub fn copy_id_at_studio(copy: Option<&str>) -> bool {
    copy.and_then(|id| house().item(id)).is_some_and(at_studio)
}

pub fn stove() -> Vec<&'static Item> {
    crate::life::copies(STOVE)
}

pub fn studio_place(place: &str) -> bool {
    place == ROOM || place == STOVE
}

pub fn dish(variant: Option<&str>) -> Option<&'static Dish> {
    variant.and_then(rules::dish_of)
}

pub fn method(variant: Option<&str>) -> Option<Method> {
    dish(variant).map(|d| d.method)
}

pub fn move_of(variant: Option<&str>) -> Option<&'static str> {
    method(variant).map(Method::move_id)
}

pub fn station(kind: &str) -> Option<&'static Item> {
    crate::life::copies(kind).into_iter().next()
}

pub fn stops(m: Method) -> Vec<Point> {
    rules::stations(m).into_iter().filter_map(station).map(|i| point(i.stand)).collect()
}

pub fn enter_ms(m: Method) -> i64 {
    crate::anims::get(m.move_id()).and_then(|a| a.enter).map_or(0, |s| (s * 1000.0).round() as i64)
}

pub fn eat_enter_ms() -> i64 {
    crate::anims::get(crate::choices::EAT)
        .and_then(|a| a.enter)
        .map_or(0, |s| (s * 1000.0).round() as i64)
}

pub fn marks_ms(m: Method) -> Vec<i64> {
    crate::anims::get(m.move_id())
        .map(|a| a.marks.iter().map(|s| (s * 1000.0).round() as i64).collect())
        .unwrap_or_default()
}

pub fn stop_index(m: Method, move_ms: i64) -> usize {
    let marks = marks_ms(m);
    marks.iter().rposition(|at| *at <= move_ms).unwrap_or(0)
}

pub fn picks(hour: u32) -> Vec<(&'static str, u64)> {
    let fit: Vec<(&'static str, u64)> = rules::MENU
        .iter()
        .filter(|d| rules::fits(d.id, hour))
        .map(|d| (d.id, meals::weight(d.id)))
        .collect();
    if fit.is_empty() {
        rules::MENU
            .iter()
            .filter(|d| !meals::ASKED_ONLY.contains(&meal(d).course))
            .map(|d| (d.id, 1))
            .collect()
    } else {
        fit
    }
}

fn meal(d: &Dish) -> &'static Meal {
    meals::meal_of(d.id).unwrap_or(&meals::MEALS[0])
}

pub fn event_name(activity: &'static str, copy: Option<&str>) -> &'static str {
    if is_meal(activity) && copy_id_at_studio(copy) {
        COOKED
    } else {
        activity
    }
}

pub fn menu_line(lang: crate::text::Lang) -> String {
    let mut parts = Vec::new();
    for m in Method::ALL {
        let names: Vec<&str> = rules::MENU
            .iter()
            .filter(|d| d.method == m)
            .map(|d| match lang {
                crate::text::Lang::Tr => meal(d).tr,
                crate::text::Lang::En => meal(d).en,
            })
            .collect();
        let (tr, en) = crate::text::cooking::method_words(m);
        parts.push(format!("{}: {}", lang.pick((tr, en)), names.join(", ")));
    }
    let (head_tr, head_en) = crate::text::cooking::MENU_HEAD;
    format!("{} {}", lang.pick((head_tr, head_en)), parts.join("; "))
}
