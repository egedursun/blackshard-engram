use super::*;
use crate::body::Settings;
use crate::here::Doing;
use crate::rules::RULES;

fn stage() -> Stage {
    let rules = Rules { cook_permille: 0, ..RULES };
    let mut st = Stage::new(rules, Settings::defaults(&rules));
    let settings = LifeSettings {
        leisure: false,
        forced_below: 0,
        ..LifeSettings::defaults(&rules)
    };
    st.life_load(1, Arc::new(AtomicI64::new(0)), settings, None, 0);
    st.life_tick(&tick(0), &mut Out::default());
    st
}

fn tick(now: i64) -> Tick<'static> {
    Tick {
        now,
        skew: 0,
        open: true,
        hold: true,
        visible: true,
        alive: true,
        holder: Some("j1"),
        running_jobs: &[],
        offset_ms: 0,
    }
}

fn place_at(st: &mut Stage, p: Point) {
    let a = st.actors.get_mut(AGENT).unwrap();
    a.at = p;
    a.walk = None;
}

fn at_cafe() -> Point {
    let t = house().item("kafe_table_6").expect("the café is in the station layout");
    point(t.stand)
}

fn ask(st: &mut Stage, kind: &str, variant: Option<&'static str>, place: Option<&'static str>, out: &mut Out) {
    ask_at(st, kind, variant, place, 0, out);
}

fn ask_at(st: &mut Stage, kind: &str, variant: Option<&'static str>, place: Option<&'static str>, now: i64, out: &mut Out) {
    let asked = [Request {
        kind: life::kind(kind).unwrap(),
        variant,
        minutes: None,
        book: None,
        game: None,
        wear: None,
        watch: None,
        place,
    }];
    let ask = Ask {
        job: "j1",
        source: "chat",
        embodied: true,
        asked: &asked,
        stop: false,
        now: false,
        holder: Some("j1"),
        hold: true,
    };
    st.life_request(&ask, now, out);
}

fn arrive(st: &mut Stage, out: &mut Out) -> i64 {
    let mut t = 0;
    while !matches!(st.life.running.as_ref().map(|a| a.phase), Some(Phase::Running { .. })) {
        t += 250;
        assert!(t < 900_000, "never arrived");
        st.life_tick(&tick(t), out);
    }
    t
}

fn started(out: &Out) -> AnimationStart {
    out.events
        .iter()
        .rev()
        .find_map(|e| match e {
            ServerEvent::AnimationStart(a) if a.actor == AGENT => Some((**a).clone()),
            _ => None,
        })
        .unwrap()
}

fn finish(st: &mut Stage, from: i64, out: &mut Out) -> LifeRow {
    let mut t = from;
    while st.life.running.is_some() {
        t += 1000;
        assert!(t < from + 3_600_000, "never ended");
        st.life_tick(&tick(t), out);
    }
    out.life
        .iter()
        .filter_map(|w| match w {
            LifeWrite::Row(r) => Some((**r).clone()),
            _ => None,
        })
        .rfind(|r| matches!(r.status, LifeStatus::Done | LifeStatus::Cut))
        .unwrap()
}

#[test]
fn at_the_cafe_a_meal_is_served_at_a_cafe_table_with_the_cafe_move_and_leaves_no_dishes_at_home() {
    let mut st = stage();
    place_at(&mut st, at_cafe());
    let mut out = Out::default();
    ask(&mut st, "eat", Some("ramen"), None, &mut out);
    let at = arrive(&mut st, &mut out);
    let act = st.life.running.as_ref().unwrap();
    assert_eq!(act.copy.map(|c| c.item.as_str()), Some(crate::kafe::TABLE));
    let start = started(&out);
    assert_eq!(start.animation, "kafe_eat.ramen");
    assert_eq!(start.item.as_deref(), act.copy.map(|c| c.id.as_str()));
    let (s, e) = match act.phase {
        Phase::Running { start, end } => (start, end),
        _ => unreachable!(),
    };
    let enter = st.scaled((anims::get("kafe_eat.ramen").unwrap().enter.unwrap() * 1000.0).round() as i64);
    assert!(e - s > enter, "the meal lasts past the served order: {} vs {enter}", e - s);
    let seen = st.seen(at + 1000);
    assert_eq!(seen.doing, Doing::Kafe("eat", "ramen", "kafe"));
    let row = finish(&mut st, at, &mut out);
    let event = crate::chores::event_of(&row).unwrap();
    assert_eq!(event.activity, "eat.kafe");
    assert!(!crate::rules::chores::MEALS.contains(&event.activity), "no dishes or table to wipe at home");
}

#[test]
fn at_home_a_meal_still_comes_from_the_synthesizer_and_never_from_the_cafe() {
    let mut st = stage();
    place_at(&mut st, house().home_door());
    let mut out = Out::default();
    ask(&mut st, "eat", Some("ramen"), None, &mut out);
    arrive(&mut st, &mut out);
    let act = st.life.running.as_ref().unwrap();
    assert_eq!(act.copy.map(|c| c.item.as_str()), Some("synthesizer_food"));
    assert_eq!(started(&out).animation, "eat.ramen");
}

#[test]
fn asked_for_the_cafe_from_home_the_engram_walks_out_to_a_cafe_table() {
    let mut st = stage();
    place_at(&mut st, house().home_door());
    let mut out = Out::default();
    ask(&mut st, "drink", Some("ayran"), Some(crate::kafe::ROOM), &mut out);
    arrive(&mut st, &mut out);
    let act = st.life.running.as_ref().unwrap();
    assert!(act.copy.is_some_and(crate::kafe::is_table));
    assert_eq!(started(&out).animation, "kafe_drink.ayran");
}

#[test]
fn at_the_cafe_drinks_and_coffee_come_to_the_table_and_the_toilet_is_the_cafes() {
    for (kind, variant, want) in [
        ("drink", Some("lemonade"), "kafe_drink.lemonade"),
        ("coffee", Some("latte"), "kafe_drink.latte"),
        ("toilet", None, "toilet"),
    ] {
        let mut st = stage();
        place_at(&mut st, at_cafe());
        let mut out = Out::default();
        ask(&mut st, kind, variant, None, &mut out);
        arrive(&mut st, &mut out);
        let act = st.life.running.as_ref().unwrap();
        assert!(act.copy.is_some_and(crate::kafe::at_kafe), "{kind} happens at the café");
        assert_eq!(started(&out).animation, want, "{kind}");
    }
}

#[test]
fn a_cafe_order_without_a_dish_gets_one_from_the_menu_for_the_time_of_day() {
    let mut st = stage();
    place_at(&mut st, at_cafe());
    let mut out = Out::default();
    ask(&mut st, "eat", None, None, &mut out);
    arrive(&mut st, &mut out);
    let anim = started(&out).animation;
    assert!(anim.starts_with("kafe_eat."), "{anim}");
    assert!(anims::get(&anim).is_some(), "{anim}");
}

#[test]
fn a_shower_at_the_cafe_is_still_taken_at_home() {
    let mut st = stage();
    place_at(&mut st, at_cafe());
    let mut out = Out::default();
    ask(&mut st, "shower", None, None, &mut out);
    arrive(&mut st, &mut out);
    let act = st.life.running.as_ref().unwrap();
    assert!(act.copy.is_some_and(|c| !crate::kafe::at_kafe(c)));
}

#[test]
fn every_cafe_table_and_the_cafe_toilet_is_walked_to_from_the_house_and_back_on_free_floor() {
    let h = house();
    let home = h.home_door();
    let radius = RULES.actor_radius_mm as f64 / 1000.0;
    let boxes: Vec<Rect> = h
        .raw
        .walls
        .iter()
        .map(|w| w.rect)
        .chain(h.raw.items.iter().map(|i| i.rect))
        .chain(h.raw.obstacles.iter().map(|o| o.rect))
        .chain(h.outdoor.walls.iter().map(|w| w.rect))
        .chain(h.outdoor.obstacles.iter().map(|o| o.rect))
        .chain(h.outdoor.items.iter().map(|i| i.rect))
        .collect();
    let mine: Vec<&Item> = crate::kafe::tables()
        .into_iter()
        .chain(life::copies(crate::kafe::TOILET).into_iter().filter(|c| crate::kafe::at_kafe(c)))
        .collect();
    assert_eq!(mine.len(), 19, "18 café tables and the café toilet");
    for c in mine {
        let stand = point(c.stand);
        assert!(h.grid.is_free(stand), "{}: its stand is free floor", c.id);
        for (from, to) in [(home, stand), (stand, home)] {
            let path = h.grid.route(from, to).unwrap_or_else(|| panic!("{}: no route", c.id));
            let clear = crate::body::path_clearance(&path, &boxes);
            assert!(clear >= radius - 1e-3, "{}: the walk comes {clear:.3} m from a wall or piece", c.id);
            assert!(crate::kafe::here(stand), "{}: its stand counts as being at the café", c.id);
        }
    }
}

fn at_seat(id: &str) -> Point {
    point(house().item(id).unwrap_or_else(|| panic!("{id} is in the station layout")).stand)
}

#[test]
fn at_the_restaurant_a_meal_and_a_drink_are_served_at_a_restaurant_table_under_the_restaurant_moves() {
    for (kind, variant, want, event) in [
        ("eat", "ramen", "restoran_eat.ramen", "eat.restoran"),
        ("coffee", "latte", "restoran_drink.latte", "coffee.restoran"),
    ] {
        let mut st = stage();
        place_at(&mut st, at_seat("restoran_table_8"));
        let mut out = Out::default();
        ask(&mut st, kind, Some(variant), None, &mut out);
        let at = arrive(&mut st, &mut out);
        let act = st.life.running.as_ref().unwrap();
        assert_eq!(act.copy.map(|c| c.item.as_str()), Some(crate::kafe::RESTORAN_TABLE), "{kind}");
        assert_eq!(started(&out).animation, want);
        let (s, e) = match act.phase {
            Phase::Running { start, end } => (start, end),
            _ => unreachable!(),
        };
        let enter = st.scaled((anims::get(want).unwrap().enter.unwrap() * 1000.0).round() as i64);
        assert!(e - s > enter, "{want}: the visit lasts past the served order");
        if kind == "eat" {
            assert_eq!(st.seen(at + 1000).doing, Doing::Kafe("eat", "ramen", "restoran"));
        }
        let row = finish(&mut st, at, &mut out);
        assert_eq!(crate::chores::event_of(&row).unwrap().activity, event, "no dishes or table to wipe at home");
    }
}

#[test]
fn at_the_bar_a_bar_drink_is_served_at_a_stool_or_a_high_table_and_counts_towards_drunkenness() {
    for (seat, item, prefix) in [
        ("bar_stool_3", crate::kafe::STOOL, "barsokak_drink."),
        ("bar_table_2", crate::kafe::HIGH_TABLE, "barsokak_table."),
    ] {
        let mut st = stage();
        place_at(&mut st, at_seat(seat));
        let mut out = Out::default();
        ask(&mut st, "bar", Some("negroni"), None, &mut out);
        let at = arrive(&mut st, &mut out);
        let act = st.life.running.as_ref().unwrap();
        assert_eq!(act.copy.map(|c| c.item.as_str()), Some(item), "{seat}");
        assert_eq!(started(&out).animation, format!("{prefix}negroni"));
        assert_eq!(st.drunk_level(at), 0);
        let row = finish(&mut st, at, &mut out);
        assert_eq!(row.status, LifeStatus::Done);
        assert_eq!(st.life.drunk.level, 1, "{seat}: a drink at the bar counts like one at home");
    }
}

#[test]
fn at_home_a_bar_drink_is_still_made_at_the_house_bar() {
    let mut st = stage();
    place_at(&mut st, house().home_door());
    let mut out = Out::default();
    ask(&mut st, "bar", Some("negroni"), None, &mut out);
    arrive(&mut st, &mut out);
    let act = st.life.running.as_ref().unwrap();
    assert_eq!(act.copy.map(|c| c.item.as_str()), Some("bar_counter"));
    assert_eq!(started(&out).animation, "bar.negroni");
}

#[test]
fn every_restaurant_table_bar_stool_and_high_table_is_walked_to_from_the_house_and_back_on_free_floor() {
    let h = house();
    let home = h.home_door();
    let radius = RULES.actor_radius_mm as f64 / 1000.0;
    let boxes: Vec<Rect> = h
        .raw
        .walls
        .iter()
        .map(|w| w.rect)
        .chain(h.raw.items.iter().map(|i| i.rect))
        .chain(h.raw.obstacles.iter().map(|o| o.rect))
        .chain(h.outdoor.walls.iter().map(|w| w.rect))
        .chain(h.outdoor.obstacles.iter().map(|o| o.rect))
        .chain(h.outdoor.items.iter().map(|i| i.rect))
        .collect();
    let mine: Vec<&Item> = [crate::kafe::RESTORAN_TABLE, crate::kafe::STOOL, crate::kafe::HIGH_TABLE]
        .iter()
        .flat_map(|k| life::copies(k))
        .collect();
    assert_eq!(
        mine.len(),
        40 + 8 + 6,
        "40 restaurant tables (24 in the hall, 16 in the garden), 8 stools and 6 high tables"
    );
    for c in mine {
        let stand = point(c.stand);
        assert!(h.grid.is_free(stand), "{}: its stand is free floor", c.id);
        for (from, to) in [(home, stand), (stand, home)] {
            let path = h.grid.route(from, to).unwrap_or_else(|| panic!("{}: no route", c.id));
            let clear = crate::body::path_clearance(&path, &boxes);
            assert!(clear >= radius - 1e-3, "{}: the walk comes {clear:.3} m from a wall or piece", c.id);
            assert!(crate::kafe::here(stand), "{}: its stand counts as being at Kafe sokak", c.id);
        }
    }
}

#[derive(Debug)]
#[allow(dead_code)]
enum Ev {
    Start(String, Option<String>, i64),
    Stop(String, i64),
    Move(Point, Point, i64, i64),
}

fn agent_events(out: &Out) -> Vec<Ev> {
    out.events
        .iter()
        .filter_map(|e| match e {
            ServerEvent::AnimationStart(a) if a.actor == AGENT => Some(Ev::Start(a.animation.clone(), a.item.clone(), a.start)),
            ServerEvent::AnimationStop(a) if a.actor == AGENT => Some(Ev::Stop(a.animation.clone(), a.at)),
            ServerEvent::ActorMove(m) if m.actor == AGENT && m.path.len() > 1 => Some(Ev::Move(m.path[0], *m.path.last().unwrap(), m.start, m.duration_ms)),
            _ => None,
        })
        .collect()
}

fn starts(ev: &[Ev]) -> Vec<(String, Option<String>, i64)> {
    ev.iter()
        .filter_map(|e| match e {
            Ev::Start(a, i, t) if a != IDLE => Some((a.clone(), i.clone(), *t)),
            _ => None,
        })
        .collect()
}

// Two orders at the café: the first, then the second asked `after` ms into the first while the engram sits there
// (or, with `other`, at another table by place). Returns the event stream and when the first act ended.
fn two_orders(first: (&str, &'static str), second: (&str, &'static str), after: i64) -> (Vec<Ev>, i64, Stage, Option<(i64, i64)>) {
    let mut st = stage();
    place_at(&mut st, at_cafe());
    let mut out = Out::default();
    ask(&mut st, first.0, Some(first.1), None, &mut out);
    let at = arrive(&mut st, &mut out);
    let end = match st.life.running.as_ref().unwrap().phase {
        Phase::Running { end, .. } => end,
        _ => unreachable!(),
    };
    let mut t = at + after;
    st.life_tick(&tick(t), &mut out);
    let mut asked = Out::default();
    ask_at(&mut st, second.0, Some(second.1), None, t, &mut asked);
    // The screen hears of the second order the moment it is asked, with its table and café move, so the café's
    // kitchen starts making it right away (station/kafe/service.ts).
    let table = st.life.running.as_ref().and_then(|a| a.copy).map(|c| c.id.clone());
    let planned = asked.events.iter().find_map(|e| match e {
        ServerEvent::ActivityState(v) if v.status == LifeStatus::Planned => Some(v.clone()),
        _ => None,
    });
    let planned = planned.expect("the second order is told to the screen when asked");
    assert_eq!(planned.item, table, "planned at the table the engram sits at");
    assert!(planned.animation.starts_with("kafe_"), "planned as a café move: {}", planned.animation);
    assert_eq!(planned.at, t);
    out.events.extend(asked.events);
    let mut next = None;
    while t < end + 120_000 {
        t += 250;
        st.life_tick(&tick(t), &mut out);
        if let Some(Phase::Running { start, end: e2 }) = st.life.running.as_ref().map(|a| a.phase) {
            if start >= end && next.is_none() {
                next = Some((start, e2));
            }
        }
    }
    (agent_events(&out), end, st, next)
}

// The engram never walks anywhere between two orders at the same café table: the second order's café move starts
// at the same table the moment the first ends (no exit, no idle, no walk), and its enter is shortened by exactly the
// seated offset, so the client (which starts it seated, anim/actor.ts) and the server agree.
#[test]
fn a_second_order_asked_while_seated_at_the_cafe_is_served_at_the_same_table_without_standing_up() {
    for (first, second) in [
        (("coffee", "latte"), ("eat", "omelette")),
        (("eat", "ramen"), ("drink", "lemonade")),
        (("drink", "lemonade"), ("coffee", "latte")),
    ] {
        let (ev, end, st, next) = two_orders(first, second, 20_000);
        let s = starts(&ev);
        let what = format!("{first:?} then {second:?}: {ev:?}");
        assert!(s.len() >= 2, "{what}");
        let (a, b) = (&s[s.len() - 2], &s[s.len() - 1]);
        assert!(a.0.starts_with("kafe_") && b.0.starts_with("kafe_"), "{what}");
        assert_eq!(a.1, b.1, "the same table: {what}");
        assert_eq!(b.2, end, "the second order's move starts the moment the first ends: {what}");
        assert!(!ev.iter().any(|e| matches!(e, Ev::Move(..))), "no walk at all: {what}");
        assert!(
            !ev.iter().any(|e| matches!(e, Ev::Start(x, _, t) if x == IDLE && *t == end)),
            "no idle between: {what}"
        );
        let (start, e2) = next.unwrap_or_else(|| panic!("{what}"));
        assert_eq!(start, end);
        let anim = &b.0;
        let enter = (anims::get(anim).unwrap().enter.unwrap() * 1000.0).round() as i64 - crate::kafe::seated_ms(anim);
        assert!(crate::kafe::seated_ms(anim) > 0);
        assert!(e2 - start > st.scaled(enter), "the order is served after the seated hand-over: {what}");
    }
}

// Not seated (the first order was cut by a stop, so the engram stood up): the next café order walks to its table
// from wherever the engram is, never the home route, and starts only on arrival.
#[test]
fn a_cafe_meal_walks_to_its_table_never_by_way_of_home() {
    let mut st = stage();
    place_at(&mut st, house().item("kafe_toilet_1").map(|t| point(t.stand)).unwrap());
    let mut out = Out::default();
    ask(&mut st, "eat", Some("omelette"), None, &mut out);
    arrive(&mut st, &mut out);
    let ev = agent_events(&out);
    let act = st.life.running.as_ref().unwrap();
    let table = point(act.copy.unwrap().stand);
    for e in &ev {
        if let Ev::Move(_, to, ..) = e {
            assert!(crate::kafe::here(*to), "walks only inside Kafe sokak: {ev:?}");
        }
    }
    let s = starts(&ev);
    let last = s.last().unwrap();
    assert!(last.0.starts_with("kafe_eat."), "{ev:?}");
    let here = st.actors.get(AGENT).unwrap().position(last.2);
    assert!(distance(here, table) < 1e-3, "the move starts where the engram stands: {ev:?}");
}

// A second order at the restaurant or the bar, asked while the engram sits there: served at the same seat the moment
// the first ends (no exit, no walk); one the seat does not serve (a meal at a bar stool) is served at a table.
fn chained(seat: &str, first: (&str, &'static str), second: (&str, &'static str)) -> (Vec<Ev>, i64, Option<String>, Option<String>) {
    let mut st = stage();
    place_at(&mut st, at_seat(seat));
    let mut out = Out::default();
    ask(&mut st, first.0, Some(first.1), None, &mut out);
    let at = arrive(&mut st, &mut out);
    let first_copy = st.life.running.as_ref().and_then(|a| a.copy).map(|c| c.id.clone());
    let end = match st.life.running.as_ref().unwrap().phase {
        Phase::Running { end, .. } => end,
        _ => unreachable!(),
    };
    let mut t = at + 5_000;
    st.life_tick(&tick(t), &mut out);
    ask_at(&mut st, second.0, Some(second.1), None, t, &mut out);
    let mut second_copy = None;
    while t < end + 180_000 {
        t += 250;
        st.life_tick(&tick(t), &mut out);
        if let Some(a) = st
            .life
            .running
            .as_ref()
            .filter(|a| a.kind.name == second.0 && matches!(a.phase, Phase::Running { .. }))
        {
            second_copy = a.copy.map(|c| c.id.clone());
        }
    }
    (agent_events(&out), end, first_copy, second_copy)
}

#[test]
fn a_second_order_at_the_restaurant_or_the_bar_is_served_at_the_same_seat_without_standing_up() {
    for (seat, first, second, prefix) in [
        ("restoran_table_8", ("coffee", "latte"), ("eat", "omelette"), "restoran_eat."),
        ("bar_stool_3", ("bar", "beer"), ("bar", "negroni"), "barsokak_drink."),
        ("bar_table_2", ("bar", "beer"), ("bar", "mojito"), "barsokak_table."),
    ] {
        let (ev, end, a, b) = chained(seat, first, second);
        assert_eq!(a.as_deref(), Some(seat));
        assert_eq!(b.as_deref(), Some(seat), "{seat}: the second order at the same seat");
        let s = starts(&ev);
        let next = s
            .iter()
            .find(|(m, _, t)| m.starts_with(prefix) && *t >= end)
            .unwrap_or_else(|| panic!("{seat}: {ev:?}"));
        assert_eq!(next.2, end, "{seat}: the second starts the moment the first ends");
        assert!(
            !ev.iter().any(|e| matches!(e, Ev::Move(_, _, s, _) if *s >= end - 1 && *s <= next.2)),
            "{seat}: no walk between the two"
        );
    }
}

#[test]
fn a_meal_asked_at_a_bar_stool_is_served_at_a_table_not_at_the_stool() {
    let (_, _, a, b) = chained("bar_stool_3", ("bar", "beer"), ("eat", "omelette"));
    assert_eq!(a.as_deref(), Some("bar_stool_3"));
    let b = b.expect("the meal is served");
    let item = house().item(&b).unwrap();
    assert!(crate::kafe::seat_serves(item, "eat"), "{b}: a seat that serves meals");
}
