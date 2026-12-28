use super::*;
use crate::body::Settings;
use crate::greenhouse::{Garden, Outcome, Tended};
use crate::rules::greenhouse::{self as rules, KINDS, PLANTS};
use crate::rules::RULES;

const MIN: i64 = 60 * 1000;

fn stage() -> Stage {
    let mut st = Stage::new(RULES, Settings::defaults(&RULES));
    let settings = LifeSettings {
        leisure: false,
        forced_below: 0,
        ..LifeSettings::defaults(&RULES)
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

fn ask(st: &mut Stage, name: &str, variant: Option<&'static str>, now: i64, out: &mut Out) {
    let asked = [Request {
        kind: life::kind(name).unwrap(),
        variant,
        minutes: None,
        book: None,
        game: None,
        wear: None,
        watch: None,
        place: None,
    }];
    let ask = Ask {
        job: "j1",
        source: "chat",
        embodied: true,
        asked: &asked,
        stop: false,
        now: true,
        holder: Some("j1"),
        hold: true,
    };
    st.life_request(&ask, now, out);
}

fn run(st: &mut Stage, from: i64, to: i64, out: &mut Out) {
    let mut t = from;
    while t < to {
        st.life_tick(&tick(t), out);
        t += 500;
    }
    st.life_tick(&tick(to), out);
}

fn done(out: &Out) -> Vec<LifeRow> {
    out.life
        .iter()
        .filter_map(|w| match w {
            LifeWrite::Row(r) if r.status == LifeStatus::Done => Some((**r).clone()),
            _ => None,
        })
        .collect()
}

fn saved(out: &Out) -> Vec<Garden> {
    out.life
        .iter()
        .filter_map(|w| match w {
            LifeWrite::Garden(g) => Some((**g).clone()),
            _ => None,
        })
        .collect()
}

fn views(out: &Out) -> Vec<crate::protocol::GreenhouseView> {
    out.events
        .iter()
        .filter_map(|e| match e {
            ServerEvent::Greenhouse(v) => Some(v.clone()),
            _ => None,
        })
        .collect()
}

fn arrive(st: &Stage) -> i64 {
    match st.life.running.as_ref().map(|a| a.phase) {
        Some(Phase::Walking { arrive }) => arrive,
        Some(Phase::Running { start, .. }) => start,
        other => panic!("not started: {other:?}"),
    }
}

fn running(st: &Stage) -> (i64, i64) {
    match st.life.running.as_ref().map(|a| a.phase) {
        Some(Phase::Running { start, end }) => (start, end),
        other => panic!("not running: {other:?}"),
    }
}

fn session(st: &mut Stage, kind: &str, plant: Option<&'static str>, now: i64) -> (Out, i64) {
    let mut out = Out::default();
    ask(st, kind, plant, now, &mut out);
    let at = arrive(st);
    run(st, now, at, &mut out);
    let (_, end) = running(st);
    run(st, at, end + 1_000, &mut out);
    (out, end + 1_000)
}

#[test]
fn every_gardening_pastime_works_at_the_named_plants_station_for_five_to_fifteen_minutes_and_changes_the_plant_when_done() {
    for kind in KINDS {
        for p in PLANTS.iter().filter(|p| rules::accepts(kind, p)) {
            let mut st = stage();
            let before = *st.life.garden.plant(p.id).unwrap();
            let mut out = Out::default();
            ask(&mut st, kind, Some(p.id), 1_000, &mut out);
            assert_eq!(
                st.life.running.as_ref().and_then(|a| a.copy).map(|c| c.id.as_str()),
                Some(p.item),
                "{kind} {}",
                p.id
            );
            let at = arrive(&st);
            run(&mut st, 1_000, at, &mut out);
            let (start, end) = running(&st);
            assert!((5 * MIN..=15 * MIN).contains(&(end - start)), "{kind}: {}", end - start);
            let anim = out.events.iter().find_map(|e| match e {
                ServerEvent::AnimationStart(a) if a.actor == AGENT && a.animation == kind => Some((**a).clone()),
                _ => None,
            });
            assert_eq!(anim.and_then(|a| a.item), Some(p.item.to_string()), "{kind} plays its own move at {}", p.item);
            assert!(saved(&out).is_empty() && views(&out).is_empty(), "{kind}: nothing changes before the end");
            let mut out = Out::default();
            run(&mut st, at, end + 1_000, &mut out);
            let rows = done(&out);
            assert_eq!(rows.len(), 1, "{kind}");
            assert_eq!(rows[0].variant, Some(p.id));
            let tended = Tended::parse(rows[0].shown.as_deref().unwrap()).unwrap();
            assert_eq!((tended.plant.as_str(), tended.from), (p.id, before.stage), "{kind}");
            assert_eq!(st.life.garden.plant(p.id).unwrap().stage, tended.to, "{kind} {}", p.id);
            assert_eq!(saved(&out).last(), Some(&st.life.garden), "{kind}: the garden is saved");
            assert_eq!(views(&out).last(), Some(&st.garden_view()), "{kind}: the screen hears the garden");
            assert_eq!(life::affects(kind), crate::rules::NONE_AFFECTED);
        }
    }
}

#[test]
fn without_a_plant_the_world_picks_one_the_pastime_takes_and_a_cut_session_leaves_the_garden_as_it_was() {
    for kind in KINDS {
        let mut st = stage();
        let garden = st.life.garden.clone();
        let mut out = Out::default();
        ask(&mut st, kind, None, 1_000, &mut out);
        let act = st.life.running.as_ref().unwrap();
        let plant = act.variant.unwrap_or_else(|| panic!("{kind}: the World picks a plant"));
        assert!(crate::greenhouse::accepts(kind, plant), "{kind} {plant}");
        assert_eq!(act.copy.map(|c| c.id.as_str()), crate::greenhouse::item_of(plant), "{kind}");
        let at = arrive(&st);
        run(&mut st, 1_000, at + MIN, &mut out);
        st.life_cut(at + MIN, Some("j2"), Reason::Cut, &mut out);
        assert!(saved(&out).is_empty() && views(&out).is_empty(), "{kind}");
        assert_eq!(st.life.garden, garden, "{kind}");
    }
}

#[test]
fn the_harvest_fills_the_kitchen_basket_newest_over_oldest_and_a_snack_from_it_empties_it_again() {
    let mut st = stage();
    let snack = life::kind(crate::choices::SNACK).unwrap();
    let produce = |st: &Stage| -> Vec<&'static str> {
        st.offered(snack, 0)
            .into_iter()
            .map(|(id, _)| id)
            .filter(|id| crate::greenhouse::produce_plant(id).is_some())
            .collect()
    };
    assert!(produce(&st).is_empty(), "an empty basket offers no produce");
    let mut now = 1_000;
    let mut picked = Vec::new();
    for k in 0..(rules::BASKET + 1) {
        st.life.garden.plants.iter_mut().find(|p| p.id == "cilek").unwrap().stage = rules::TOP;
        let (out, end) = session(&mut st, rules::HARVEST, Some("cilek"), now);
        let tended = Tended::parse(done(&out)[0].shown.as_deref().unwrap()).unwrap();
        assert_eq!((tended.outcome, tended.to), (Outcome::Picked, rules::PICKED_TO), "harvest {k}");
        picked.push(end);
        now = end + 20_000;
    }
    assert_eq!(st.life.garden.basket.len(), rules::BASKET, "the basket keeps its room");
    assert_eq!(produce(&st), ["greenhouse_strawberry"]);
    let before = st.life.garden.basket.len();
    let (out, _) = session(&mut st, crate::choices::SNACK, Some("greenhouse_strawberry"), now);
    assert_eq!(st.life.garden.basket.len(), before - 1, "eating takes one from the basket");
    assert_eq!(views(&out).last().map(|v| v.basket.len()), Some(before - 1));
    let row = done(&out).pop().unwrap();
    let told = crate::life::note_lines(
        &crate::life::NoteFacts {
            since: vec![crate::life::Told {
                kind: row.activity.to_string(),
                status: "done".into(),
                forced: false,
                engine: false,
                ran_ms: 60_000,
                reason: None,
                variant: row.variant.map(str::to_string),
                shown: None,
                book: None,
                copy: None,
            }],
            ..Default::default()
        },
        &RULES,
    );
    assert_eq!(told.tr, ["Seradan topladığım çileği yedim."]);
    assert_eq!(told.en, ["I ate the strawberry I picked in the greenhouse."]);
    st.life.garden.basket.clear();
    assert!(produce(&st).is_empty(), "the list is back to normal once the basket is empty");
}
