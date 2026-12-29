//! The park: its needs are met there (exercise, a picnic, a thermos), its pastimes happen at its own places, every
//! walk between two park places stays inside the park (never a house route, the café's #600 lesson), and anything the
//! park does not serve sends the engram home.

use super::*;
use crate::body::Settings;
use crate::here::{region, Doing};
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

/// Standing on the loop by the buffet, inside the park.
fn in_park() -> Point {
    stand_of("park_kiosk_1")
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

fn ask(st: &mut Stage, kind: &str, variant: Option<&'static str>, place: Option<&'static str>, out: &mut Out) {
    ask_at(st, kind, variant, place, 0, out);
}

fn arrive_from(st: &mut Stage, from: i64, out: &mut Out) -> i64 {
    // Arrival is the activity's own move starting on the body at or after `from` (it may start inside the request,
    // with the body already at its stand, and a need met at once may end within one tick).
    let found = |out: &Out| {
        out.events.iter().find_map(|e| match e {
            ServerEvent::AnimationStart(a) if a.actor == AGENT && a.animation != IDLE && a.item.is_some() && a.start >= from => Some(a.start),
            _ => None,
        })
    };
    let mut t = from;
    loop {
        if let Some(start) = found(out) {
            return start;
        }
        t += 250;
        assert!(t < from + 900_000, "never arrived");
        st.life_tick(&tick(t), out);
    }
}

fn arrive(st: &mut Stage, out: &mut Out) -> i64 {
    arrive_from(st, 0, out)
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

fn finish(st: &mut Stage, from: i64, out: &mut Out) -> i64 {
    let mut t = from;
    while st.life.running.is_some() {
        t += 1000;
        assert!(t < from + 3_600_000, "never ended");
        st.life_tick(&tick(t), out);
    }
    t
}

/// The place the last started activity plays at, and its entry stand.
fn entry(out: &Out, kind: &str) -> (&'static Item, Point) {
    let copy = house().item(started(out).item.as_deref().unwrap_or_default()).expect("a placed move");
    (copy, life::stops(kind, copy)[0])
}

/// Every walk the agent was sent on: its whole path.
fn walks(out: &Out) -> Vec<Vec<Point>> {
    out.events
        .iter()
        .filter_map(|e| match e {
            ServerEvent::ActorMove(m) if m.actor == AGENT && m.path.len() > 1 => Some(m.path.clone()),
            _ => None,
        })
        .collect()
}

/// Every point of every walk, sampled along each leg at 0.25 m, lies in the park.
fn walked_in_park(out: &Out, what: &str) {
    for path in walks(out) {
        for w in path.windows(2) {
            let n = (distance(w[0], w[1]) / 0.25).ceil().max(1.0) as usize;
            for k in 0..=n {
                let f = k as f64 / n as f64;
                let p = Point {
                    x: w[0].x + (w[1].x - w[0].x) * f,
                    y: w[0].y + (w[1].y - w[0].y) * f,
                };
                assert_eq!(region(p), crate::park::ROOM, "{what}: the walk {path:?} leaves the park at {p:?}");
            }
        }
    }
}

fn park_items() -> Vec<&'static Item> {
    house().outdoor.items.iter().filter(|i| crate::park::at_park(i)).collect()
}

#[test]
fn the_park_layout_has_every_place_its_activities_need() {
    let kinds: Vec<&str> = park_items().iter().map(|i| i.item.as_str()).collect();
    for want in [
        crate::park::BENCH,
        crate::park::LAWN,
        crate::park::PICNIC,
        crate::park::MAT,
        crate::park::MAT_RACK,
        crate::park::KIOSK,
        crate::park::SHELF,
        "park_pull_up_bar",
        "park_parallel_bars",
        "park_stretch",
        "park_track",
        "park_trail",
        "park_jetty",
    ] {
        assert!(kinds.contains(&want), "the park has a {want}");
    }
    for i in park_items() {
        assert_eq!(region(point(i.stand)), crate::park::ROOM, "{}: its stand is in the park", i.id);
    }
}

#[test]
fn every_park_place_is_walked_to_from_the_house_and_back_on_free_floor() {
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
    for c in park_items() {
        let stand = point(c.stand);
        assert!(h.grid.is_free(stand), "{}: its stand is free floor", c.id);
        for (from, to) in [(home, stand), (stand, home)] {
            let path = h.grid.route(from, to).unwrap_or_else(|| panic!("{}: no route", c.id));
            let clear = crate::body::path_clearance(&path, &boxes);
            assert!(clear >= radius - 1e-3, "{}: the walk comes {clear:.3} m from a wall or piece", c.id);
        }
    }
}

/// Every park kind and variant the park offers, with the place it happens at.
fn park_asks() -> Vec<(&'static str, Option<&'static str>)> {
    let mut out: Vec<(&'static str, Option<&'static str>)> = crate::park::EXERCISES.iter().map(|(v, _)| (life::EXERCISE, Some(*v))).collect();
    out.extend(crate::park::picnic_meals().into_iter().take(3).map(|m| (crate::choices::EAT, Some(m))));
    out.extend(crate::park::thermos_drinks().into_iter().take(2).map(|b| ("drink", Some(b))));
    out.extend(crate::park::thermos_drinks().into_iter().take(1).map(|b| ("coffee", Some(b))));
    out.extend(life::LEISURE.iter().filter(|(_, item)| item.starts_with("park_")).map(|(k, _)| (*k, None)));
    out.extend(crate::park::SEATS.iter().map(|s| (life::READ, Some(*s))));
    out
}

#[test]
fn the_park_offers_its_picnic_meals_thermos_drinks_and_every_move_in_the_move_table() {
    assert!(
        crate::park::picnic_meals().len() >= 10,
        "the buffet packs the house menu: {:?}",
        crate::park::picnic_meals()
    );
    let drinks = crate::park::thermos_drinks();
    assert!(!drinks.is_empty(), "the buffet fills a thermos");
    for b in &drinks {
        assert!(crate::rules::beverages::hot(b).is_some(), "{b} is a hot drink");
    }
    for (kind, variant) in park_asks() {
        for c in life::spots_of(kind, variant).into_iter().filter(|c| crate::park::at_park(c)) {
            let anim = life::act_anim(kind, variant, Some(c));
            assert!(anims::get(&anim).is_some(), "{kind} {variant:?} at {}: {anim} is in the move table", c.id);
        }
    }
}

#[test]
fn every_park_activity_started_in_the_park_walks_only_inside_the_park_and_its_stops_are_the_parks() {
    let starts = ["park_kiosk_1", "park_bench_1", "park_mat_1", "park_track_1", "park_jetty_1"];
    for (kind, variant) in park_asks() {
        for from in starts {
            let mut st = stage();
            place_at(&mut st, stand_of(from));
            let mut out = Out::default();
            ask(&mut st, kind, variant, None, &mut out);
            arrive(&mut st, &mut out);
            let start = started(&out);
            let copy = house()
                .item(start.item.as_deref().unwrap_or_default())
                .unwrap_or_else(|| panic!("{kind} {variant:?}: a place"));
            let what = format!("{kind} {variant:?} from {from} at {}", copy.id);
            assert!(crate::park::at_park(copy), "{what}: happens in the park");
            let stops = life::stops(kind, copy);
            for s in &stops {
                assert_eq!(region(*s), crate::park::ROOM, "{what}: every stop is the park's");
            }
            for c in life::stop_items(kind, copy) {
                assert!(crate::park::at_park(c), "{what}: stop item {} is the park's, never the house's", c.id);
            }
            walked_in_park(&out, &what);
            let here = st.actors.get(AGENT).unwrap().position(start.start);
            assert!(distance(here, stops[0]) < 1e-3, "{what}: the move starts at its entry stand");
        }
    }
}

#[test]
fn in_the_park_a_meal_is_a_picnic_from_the_buffet_and_leaves_no_dishes_at_home() {
    let mut st = stage();
    place_at(&mut st, in_park());
    let mut out = Out::default();
    ask(&mut st, "eat", None, None, &mut out);
    let at = arrive(&mut st, &mut out);
    let act = st.life.running.as_ref().unwrap();
    assert_eq!(act.copy.map(|c| c.item.as_str()), Some(crate::park::PICNIC));
    let anim = started(&out).animation;
    assert!(anim.starts_with("park_picnic."), "{anim}");
    let kiosk = stand_of("park_kiosk_1");
    assert!(
        distance(act.stops[0], kiosk) < 1e-3 && distance(*act.stops.last().unwrap(), kiosk) < 1e-3,
        "from the buffet and back to it"
    );
    let seen = st.seen(at + 1000);
    assert!(matches!(seen.doing, Doing::Park("eat", _)), "{:?}", seen.doing);
    let end = finish(&mut st, at, &mut out);
    let row = out
        .life
        .iter()
        .filter_map(|w| match w {
            LifeWrite::Row(r) => Some((**r).clone()),
            _ => None,
        })
        .rfind(|r| matches!(r.status, LifeStatus::Done | LifeStatus::Cut))
        .unwrap();
    let event = crate::chores::event_of(&row).unwrap();
    assert_eq!(event.activity, "eat.park");
    assert!(!crate::rules::chores::MEALS.contains(&event.activity), "no dishes or table to wipe at home");
    assert!(end > at);
}

#[test]
fn the_kinds_table_lists_the_thermos_under_thirst_and_coffee() {
    // The screen's About plan reads what a venue offers from this table, so the park's thirst must be in it.
    for kind in ["drink", "coffee"] {
        let moves = crate::life::moves(kind);
        assert!(moves.iter().any(|m| m.starts_with("park_thermos.")), "{kind}: {moves:?}");
    }
}

#[test]
fn in_the_park_thirst_and_a_coffee_are_a_thermos_on_a_bench_and_a_cold_drink_is_had_at_home() {
    for kind in ["drink", "coffee"] {
        let mut st = stage();
        place_at(&mut st, in_park());
        let mut out = Out::default();
        ask(&mut st, kind, None, None, &mut out);
        arrive(&mut st, &mut out);
        let act = st.life.running.as_ref().unwrap();
        assert_eq!(act.copy.map(|c| c.item.as_str()), Some(crate::park::BENCH), "{kind}");
        let anim = started(&out).animation;
        assert!(anim.starts_with("park_thermos."), "{kind}: {anim}");
        assert!(crate::park::thermos_drink(act.variant.unwrap()));
    }
    let mut st = stage();
    place_at(&mut st, in_park());
    let mut out = Out::default();
    ask(&mut st, "drink", Some("lemonade"), None, &mut out);
    arrive(&mut st, &mut out);
    let act = st.life.running.as_ref().unwrap();
    assert!(act.copy.is_some_and(|c| !crate::park::at_park(c)), "the buffet has no lemonade: had at home");
}

#[test]
fn in_the_park_exercise_is_on_its_equipment_and_at_home_never_is() {
    for _ in 0..6 {
        let mut st = stage();
        place_at(&mut st, in_park());
        let mut out = Out::default();
        ask(&mut st, "exercise", None, None, &mut out);
        arrive(&mut st, &mut out);
        let (copy, _) = entry(&out, "exercise");
        assert!(crate::park::at_park(copy), "in the park: {}", copy.id);
        assert!(crate::park::EXERCISES.iter().any(|(_, item)| *item == copy.item), "{}", copy.item);
        let mut st = stage();
        place_at(&mut st, house().home_door());
        let mut out = Out::default();
        ask(&mut st, "exercise", None, None, &mut out);
        arrive(&mut st, &mut out);
        let (copy, _) = entry(&out, "exercise");
        assert!(!crate::park::at_park(copy), "at home: {}", copy.id);
    }
}

#[test]
fn asked_for_the_park_from_home_the_engram_walks_out_to_exercise_or_picnic_there() {
    for kind in ["exercise", "eat", "drink"] {
        let mut st = stage();
        place_at(&mut st, house().home_door());
        let mut out = Out::default();
        ask(&mut st, kind, None, Some(crate::park::ROOM), &mut out);
        arrive(&mut st, &mut out);
        let (copy, _) = entry(&out, kind);
        assert!(crate::park::at_park(copy), "{kind}: {}", copy.id);
        assert!(anims::get(&started(&out).animation).is_some(), "{kind}: {}", started(&out).animation);
    }
}

#[test]
fn what_the_park_cannot_give_is_had_at_home() {
    for kind in ["shower", "brush", "toilet", "sleep"] {
        let mut st = stage();
        place_at(&mut st, in_park());
        let mut out = Out::default();
        ask(&mut st, kind, None, None, &mut out);
        arrive(&mut st, &mut out);
        let act = st.life.running.as_ref().unwrap();
        assert!(
            act.copy.is_some_and(|c| !crate::park::at_park(c) && !crate::here::outdoors(&c.room)),
            "{kind} at home"
        );
    }
}

#[test]
fn park_pastimes_chained_walk_from_place_to_place_inside_the_park_and_never_snap() {
    let mut st = stage();
    place_at(&mut st, stand_of("park_trail_1"));
    let mut out = Out::default();
    let mut t = 0;
    let mut last: Option<Point> = None;
    for (kind, variant) in [("park_bench", None), ("park_pond", None), ("exercise", Some("park_run")), ("park_lawn", None)] {
        let mut asked = Out::default();
        ask_at(&mut st, kind, variant, None, t, &mut asked);
        out.events.extend(asked.events);
        t = arrive_from(&mut st, t, &mut out);
        let (_, stand) = entry(&out, kind);
        let here = st.actors.get(AGENT).unwrap().position(t);
        assert!(distance(here, stand) < 1e-3, "{kind}: starts at its stand");
        if let Some(prev) = last {
            assert!(distance(prev, stand) > 0.5, "{kind}: a different place");
        }
        last = Some(stand);
        t = finish(&mut st, t, &mut out);
    }
    walked_in_park(&out, "the chain");
    // Every walk starts where the body is: the agent's moves are continuous.
    let mut at: Option<Point> = None;
    for e in &out.events {
        if let ServerEvent::ActorMove(m) = e {
            if m.actor == AGENT && m.path.len() > 1 {
                if let Some(p) = at {
                    assert!(
                        distance(p, m.path[0]) < 0.05,
                        "a walk starts where the last one ended: {p:?} -> {:?}",
                        m.path[0]
                    );
                }
                at = m.path.last().copied();
            }
        }
    }
}

#[test]
fn the_engram_reads_that_it_is_in_the_park_what_is_here_and_how_far_home_is() {
    let at = in_park();
    let home = crate::here::way_home(at).expect("a way home from the park");
    assert!(home > 20.0 && home < 90.0, "{home:.1} m");
    let mut st = stage();
    place_at(&mut st, at);
    let seen = st.seen(0);
    let lines = crate::here::lines(
        &seen,
        &crate::wardrobe::legacy(crate::protocol::Physique::Female),
        &crate::here::tests::today(),
        &RULES,
    );
    assert!(lines.tr.iter().any(|l| l.starts_with("İstasyonda, parktayım.")), "{:?}", lines.tr);
    assert!(lines.tr.iter().any(|l| l == "Mekân: park."), "{:?}", lines.tr);
    assert!(
        lines.en.iter().any(|l| l.contains("park buffet") || l.contains("book-exchange shelf")),
        "{:?}",
        lines.en
    );
    let metres = format!("{} m", home.round() as i64);
    assert!(lines.tr.iter().any(|l| l.starts_with("Eve uzaklık:") && l.contains(&metres)), "{:?}", lines.tr);
    for l in lines.tr.iter().chain(lines.en.iter()) {
        for steer in ["yapmalısın", "should", "try ", "öneri"] {
            assert!(!l.contains(steer), "facts only, no steering: {l}");
        }
    }
}

#[test]
fn a_park_music_listen_names_a_track_from_the_house_music_library() {
    let mut st = stage();
    place_at(&mut st, stand_of("park_bench_1"));
    let mut out = Out::default();
    ask(&mut st, crate::park::MUSIC, None, None, &mut out);
    arrive(&mut st, &mut out);
    let start = started(&out);
    assert!(start.animation.starts_with("park_music."), "{}", start.animation);
    let track = start.track.expect("a track");
    assert!(crate::music::track(&track).is_some(), "{track} is in the music catalogue");
}

#[test]
fn an_outing_the_engine_chose_stays_in_the_park_for_a_few_pastimes_then_the_usual_pick_takes_it_home() {
    let at = stand_of("park_bench_1");
    let mut recent = life::Recent::default();
    recent.rooms.push_back(crate::park::ROOM.to_string());
    recent.outing = Some((crate::park::ROOM.to_string(), 3));
    for seed in 0..40u64 {
        let mut rng = life::Seeded::new(seed, 1);
        let (name, spot) = life::pick_pastime(&mut rng, &recent, 15, true, &RULES, Some(at), true, true).unwrap();
        assert_eq!(spot.room, crate::park::ROOM, "seed {seed}: {name} at {} while the outing lasts", spot.id);
    }
    recent.outing = Some((crate::park::ROOM.to_string(), 0));
    for seed in 0..40u64 {
        let mut rng = life::Seeded::new(seed, 1);
        let (_, spot) = life::pick_pastime(&mut rng, &recent, 15, true, &RULES, Some(at), true, true).unwrap();
        assert_ne!(spot.room, crate::park::ROOM, "seed {seed}: the outing is over, the next pastime is elsewhere");
    }
    let mut st = stage();
    let bench = house().item("park_bench_1").unwrap();
    st.outing_after(Some(bench));
    let (room, left) = st.life.recent.outing.clone().unwrap();
    assert_eq!(room, crate::park::ROOM);
    let (lo, hi) = RULES.outing_picks;
    assert!(left + 1 >= lo && left < hi, "{left} more after the first of {lo}..{hi}");
    st.outing_after(Some(bench));
    assert_eq!(st.life.recent.outing.as_ref().map(|o| o.1), Some(left - 1));
    st.outing_after(house().raw.items.first());
    assert_eq!(st.life.recent.outing, None, "a pick at home ends it");
}
