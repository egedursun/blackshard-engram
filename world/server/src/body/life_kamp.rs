//! The camp in the life engine: what it serves and where, the walks inside it, the fire and the overnight rule.

use super::*;
use crate::body::Settings;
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

fn stand_of(id: &str) -> Point {
    point(house().item(id).unwrap_or_else(|| panic!("{id} is in the station layout")).stand)
}

fn ask_at(st: &mut Stage, kind: &str, variant: Option<&'static str>, place: Option<&'static str>, minutes: Option<u64>, now: i64, out: &mut Out) {
    let asked = [Request {
        kind: life::kind(kind).unwrap(),
        variant,
        minutes,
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

fn ask(st: &mut Stage, kind: &str, variant: Option<&'static str>, place: Option<&'static str>, out: &mut Out) {
    ask_at(st, kind, variant, place, None, 0, out);
}

fn arrive_from(st: &mut Stage, from: i64, out: &mut Out) -> i64 {
    let mut t = from;
    while !matches!(st.life.running.as_ref().map(|a| a.phase), Some(Phase::Running { .. })) {
        t += 250;
        assert!(t < from + 900_000, "never arrived");
        st.life_tick(&tick(t), out);
    }
    t
}

fn started(out: &Out) -> AnimationStart {
    out.events
        .iter()
        .rev()
        .find_map(|e| match e {
            ServerEvent::AnimationStart(a) if a.actor == AGENT && a.animation != IDLE => Some((**a).clone()),
            _ => None,
        })
        .unwrap()
}

fn walks(out: &Out) -> Vec<Vec<Point>> {
    out.events
        .iter()
        .filter_map(|e| match e {
            ServerEvent::ActorMove(m) if m.actor == AGENT && m.path.len() > 1 => Some(m.path.clone()),
            _ => None,
        })
        .collect()
}

fn running_end(st: &Stage) -> i64 {
    match st.life.running.as_ref().unwrap().phase {
        Phase::Running { end, .. } => end,
        _ => unreachable!(),
    }
}

// Runs the current act to its end and whatever is queued after it, until `until`.
fn run_until(st: &mut Stage, from: i64, until: i64, out: &mut Out) {
    let mut t = from;
    while t < until {
        t += 250;
        st.life_tick(&tick(t), out);
    }
}

const SEATS_AT_CAMP: &str = "kamp_chair_3";

#[test]
fn at_the_camp_a_drink_comes_from_the_cooler_to_a_chair_and_every_walk_stays_inside_the_camp() {
    let mut st = stage();
    place_at(&mut st, stand_of(SEATS_AT_CAMP));
    let mut out = Out::default();
    ask(&mut st, "drink", Some("lemonade"), None, &mut out);
    arrive_from(&mut st, 0, &mut out);
    let act = st.life.running.as_ref().unwrap();
    assert_eq!(act.copy.map(|c| c.item.as_str()), Some(crate::kamp::CHAIR));
    assert_eq!(started(&out).animation, "kamp_drink.lemonade");
    let cooler = stand_of("kamp_cooler_1");
    assert!(distance(act.stops[0], cooler) < 1e-6, "the move starts at the cooler");
    for path in walks(&out) {
        for p in &path {
            assert!(crate::kamp::here(*p), "the walk to the cooler stays in the camp: {path:?}");
        }
    }
    let here = st.actors.get(AGENT).unwrap().position(started(&out).start);
    assert!(distance(here, cooler) < 1e-3, "the play starts where the walk left the body");
}

#[test]
fn at_the_camp_every_cold_drink_comes_from_the_cooler_the_machine_made_ones_ready_made() {
    for variant in ["smoothie", "milkshake", "bubble_tea", "green_juice", "lassi", "protein_shake"] {
        let mut st = stage();
        place_at(&mut st, stand_of(SEATS_AT_CAMP));
        let mut out = Out::default();
        ask(&mut st, "drink", Some(variant), None, &mut out);
        arrive_from(&mut st, 0, &mut out);
        let act = st.life.running.as_ref().unwrap();
        assert_eq!(act.copy.map(|c| c.item.as_str()), Some(crate::kamp::CHAIR), "{variant}");
        assert_eq!(started(&out).animation, format!("kamp_drink.{variant}"));
    }
}

#[test]
fn at_the_camp_a_named_house_dish_or_hot_drink_the_camp_has_not_got_is_made_at_home() {
    for (kind, variant) in [("eat", "ramen"), ("coffee", "latte")] {
        let mut st = stage();
        place_at(&mut st, stand_of(SEATS_AT_CAMP));
        let mut out = Out::default();
        ask(&mut st, kind, Some(variant), None, &mut out);
        arrive_from(&mut st, 0, &mut out);
        let act = st.life.running.as_ref().unwrap();
        assert!(act.copy.is_some_and(|c| !crate::kamp::at_kamp(c)), "{kind} {variant} walks home");
    }
}

#[test]
fn at_the_camp_a_meal_is_a_grill_dish_and_the_fishing_deck_serves_the_trout() {
    let mut st = stage();
    place_at(&mut st, stand_of(SEATS_AT_CAMP));
    let mut out = Out::default();
    ask(&mut st, "eat", None, None, &mut out);
    arrive_from(&mut st, 0, &mut out);
    let anim = started(&out).animation;
    let act = st.life.running.as_ref().unwrap();
    assert!(act.copy.is_some_and(crate::kamp::at_kamp));
    assert!(anim.starts_with("kamp_grill.") || anim == crate::kamp::FISH_MOVE, "{anim}");
    let mut st = stage();
    place_at(&mut st, stand_of(SEATS_AT_CAMP));
    let mut out = Out::default();
    ask(&mut st, "eat", None, Some(crate::kamp::FISHING), &mut out);
    arrive_from(&mut st, 0, &mut out);
    let act = st.life.running.as_ref().unwrap();
    assert_eq!(act.variant, Some(crate::kamp::TROUT));
    assert_eq!(started(&out).animation, crate::kamp::FISH_MOVE);
    let names: Vec<&str> = act.stops.iter().filter_map(|p| crate::here::item_at(*p).map(|i| i.item.as_str())).collect();
    assert_eq!(names, vec![crate::kamp::FISHING, crate::kamp::GRILL, crate::kamp::CHAIR, crate::kamp::GRILL]);
}

#[test]
fn asked_for_the_camp_from_home_the_engram_walks_out_to_it() {
    for (kind, variant, want) in [
        ("eat", None, "kamp_grill."),
        ("drink", Some("cola"), "kamp_drink.cola"),
        ("turkish_coffee", None, "kamp_coffee"),
    ] {
        let mut st = stage();
        place_at(&mut st, house().home_door());
        let mut out = Out::default();
        ask(&mut st, kind, variant, Some(crate::kamp::ROOM), &mut out);
        arrive_from(&mut st, 0, &mut out);
        let act = st.life.running.as_ref().unwrap();
        assert!(act.copy.is_some_and(crate::kamp::at_kamp), "{kind}");
        assert!(started(&out).animation.starts_with(want), "{kind}: {}", started(&out).animation);
    }
}

#[test]
fn a_coffee_at_the_camp_meets_thirst_and_one_at_home_does_not() {
    for (at, quenched) in [(stand_of(SEATS_AT_CAMP), true), (house().home_door(), false)] {
        let mut st = stage();
        place_at(&mut st, at);
        let n = crate::needs::index("thirst").unwrap();
        st.life.needs.values[n] = 10.0;
        let mut out = Out::default();
        ask(&mut st, "turkish_coffee", None, None, &mut out);
        let t = arrive_from(&mut st, 0, &mut out);
        let end = running_end(&st);
        run_until(&mut st, t, end + 1000, &mut out);
        let after = st.life_values(end + 1000)[n];
        assert_eq!(after >= RULES.need_full as f64 - 1.0, quenched, "{at:?}: thirst {after}");
    }
}

#[test]
fn the_fire_pastimes_light_the_fire_when_it_is_out_and_the_fire_dies_once_the_engram_has_left() {
    let mut st = stage();
    place_at(&mut st, stand_of(SEATS_AT_CAMP));
    let mut out = Out::default();
    ask(&mut st, crate::kamp::MARSHMALLOW, None, None, &mut out);
    let t = arrive_from(&mut st, 0, &mut out);
    let act = st.life.running.as_ref().unwrap();
    assert_eq!(act.variant, Some(crate::kamp::LIGHT), "the fire is out: the engram lights it first");
    assert!(act.copy.is_some_and(crate::kamp::at_fire), "toasted in a chair at the fire");
    let lit = st.life.camp.lit_at.expect("the fire is lit by the move");
    assert!(lit > t, "the fire catches inside the move, at the end of its light leg");
    assert!(
        out.events.iter().any(|e| matches!(e, ServerEvent::Camp(v) if v.lit_at == Some(lit))),
        "the screen is told"
    );
    // A second fire pastime while it burns does not light it again.
    let end = running_end(&st);
    run_until(&mut st, t, end + 30_000, &mut out);
    let mut again = Out::default();
    ask_at(&mut st, crate::kamp::GUITAR, None, None, None, end + 30_000, &mut again);
    arrive_from(&mut st, end + 30_000, &mut again);
    assert_eq!(st.life.running.as_ref().unwrap().variant, None);
    assert!(st.life.camp.burning(end + 30_000));
    // Home: the fire starts to die as the engram leaves the camp and is out five minutes later.
    let now = running_end(&st) + 1000;
    run_until(&mut st, end + 30_000, now, &mut again);
    let mut home = Out::default();
    ask_at(&mut st, "drink", Some("water"), Some("synthesizer_food"), None, now, &mut home);
    run_until(&mut st, now, now + 120_000, &mut home);
    let left = st.life.camp.left_at.expect("the engram has left the camp");
    assert!(!st.life.camp.burning(now + 120_000));
    let v = st.life.camp.view();
    assert_eq!(v.out_at, Some(left + crate::kamp::OUT_MS));
}

#[test]
fn only_the_engram_decides_to_stay_the_night_a_sleep_due_on_an_engine_outing_is_slept_at_home() {
    let at = stand_of(SEATS_AT_CAMP);
    let tents = crate::kamp::served_spots(life::SLEEP, None);
    let all: Vec<&'static Item> = life::default_spots(life::SLEEP, None);
    let chosen = crate::kamp::local(all.clone(), at, life::SLEEP, None, true);
    assert!(
        !chosen.is_empty() && chosen.iter().all(|c| tents.iter().any(|t| t.id == c.id)),
        "asked at the camp: a tent"
    );
    let engine = crate::kamp::local(all.clone(), at, life::SLEEP, None, false);
    assert!(
        !engine.is_empty() && engine.iter().all(|c| !crate::kamp::at_kamp(c)),
        "the engine's outing: home"
    );
    let home = crate::kamp::local(all, house().home_door(), life::SLEEP, None, true);
    assert!(home.iter().all(|c| !crate::kamp::at_kamp(c)), "at home: the bed");
    // Asked by the engram at the camp, the tent and its move, under the house's sleep rules.
    let mut st = stage();
    place_at(&mut st, at);
    let mut out = Out::default();
    ask(&mut st, life::SLEEP, None, None, &mut out);
    arrive_from(&mut st, 0, &mut out);
    let act = st.life.running.as_ref().unwrap();
    assert_eq!(act.copy.map(|c| c.item.as_str()), Some(crate::kamp::TENT));
    assert_eq!(started(&out).animation, crate::kamp::SLEEP_MOVE);
    assert_eq!(act.kind.name, life::SLEEP, "the house's sleep kind: its gain and the cut rule are the house's");
}

#[test]
fn chained_camp_acts_walk_from_where_the_last_one_left_the_body_and_never_by_way_of_home() {
    // A drink (back at the cooler at its end), then a coffee (from the stove): the walk between stays in the camp.
    let mut st = stage();
    place_at(&mut st, stand_of(SEATS_AT_CAMP));
    let mut out = Out::default();
    ask(&mut st, "drink", Some("cola"), None, &mut out);
    let t = arrive_from(&mut st, 0, &mut out);
    let first = st.life.running.as_ref().unwrap().stops.clone();
    ask_at(&mut st, "turkish_coffee", None, None, None, t + 1000, &mut out);
    let end = running_end(&st);
    let mut next = Out::default();
    let mut tt = t + 1000;
    while tt < end + 600_000 {
        tt += 250;
        st.life_tick(&tick(tt), &mut next);
        if st
            .life
            .running
            .as_ref()
            .is_some_and(|a| a.kind.name == "turkish_coffee" && matches!(a.phase, Phase::Running { .. }))
        {
            break;
        }
    }
    let act = st.life.running.as_ref().unwrap();
    assert_eq!(act.kind.name, "turkish_coffee");
    let left = *first.last().unwrap();
    let paths = walks(&next);
    assert!(!paths.is_empty(), "a walk from the cooler to the stove");
    assert!(
        distance(paths[0][0], left) < 0.1,
        "the walk starts where the drink's exit left the body: {:?} vs {left:?}",
        paths[0][0]
    );
    for p in paths.iter().flatten() {
        assert!(crate::kamp::here(*p), "never by way of home: {p:?}");
    }
    let start = started(&next);
    assert_eq!(start.animation, crate::kamp::COFFEE_MOVE);
    let here = st.actors.get(AGENT).unwrap().position(start.start);
    assert!(distance(here, act.stops[0]) < 1e-3, "the coffee starts at its first stop, where the walk ends");
}

#[test]
fn every_camp_place_is_walked_to_from_the_house_and_back_on_free_floor() {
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
    let mine: Vec<&Item> = h.outdoor.items.iter().filter(|i| crate::kamp::at_kamp(i)).collect();
    assert_eq!(
        mine.len(),
        15,
        "the fire, 4 chairs, 2 chests, the cooler, the grill, the stove, the fishing deck, 3 tents, the hammock"
    );
    for c in mine {
        let stand = point(c.stand);
        assert!(h.grid.is_free(stand), "{}: its stand is free floor", c.id);
        assert!(crate::kamp::here(stand), "{}: its stand is in the camp", c.id);
        for (from, to) in [(home, stand), (stand, home)] {
            let path = h.grid.route(from, to).unwrap_or_else(|| panic!("{}: no route", c.id));
            let clear = crate::body::path_clearance(&path, &boxes);
            assert!(clear >= radius - 1e-3, "{}: the walk comes {clear:.3} m from a wall or piece", c.id);
        }
    }
}
