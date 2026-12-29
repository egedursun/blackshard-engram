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

pub fn paced(m: Method, speed_mms: u64) -> crate::anims::Paced {
    crate::anims::paced(m.move_id(), speed_mms).unwrap_or(crate::anims::Paced {
        enter_ms: 0,
        exit_ms: 0,
        marks: vec![0],
        legs: Vec::new(),
    })
}

pub fn enter_ms(m: Method, speed_mms: u64) -> i64 {
    paced(m, speed_mms).enter_ms
}

pub fn exit_ms(m: Method, speed_mms: u64) -> i64 {
    paced(m, speed_mms).exit_ms
}

pub fn eat_enter_ms(speed_mms: u64) -> i64 {
    crate::anims::paced(crate::choices::EAT, speed_mms).map_or(0, |p| p.enter_ms)
}

pub fn stop_index(m: Method, move_ms: i64, speed_mms: u64) -> usize {
    paced(m, speed_mms).marks.iter().rposition(|at| *at <= move_ms).unwrap_or(0)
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
    if let Some(e) = crate::kafe::event_name(activity, copy) {
        return e;
    }
    if let Some(e) = crate::park::event_name(activity, copy) {
        return e;
    }
    if let Some(e) = crate::plaj::event_name(activity, copy) {
        return e;
    }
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
