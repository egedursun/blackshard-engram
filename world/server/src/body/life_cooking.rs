use super::*;
use crate::body::Settings;
use crate::here::Doing;
use crate::rules::cooking::{Method, COOKED, MENU, ROOM, STOVE};
use crate::rules::RULES;

fn stage(rules: Rules) -> Stage {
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

fn free(now: i64) -> Tick<'static> {
    Tick { holder: None, ..tick(now) }
}

fn ask(st: &mut Stage, meal: Option<&'static str>, place: Option<&'static str>, now: i64, out: &mut Out) -> Outcome {
    let asked = [Request {
        kind: life::kind("eat").unwrap(),
        variant: meal,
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
    st.life_request(&ask, now, out).0.remove(0)
}

fn run(st: &mut Stage, from: i64, to: i64, out: &mut Out) {
    let mut t = from;
    while t < to {
        st.life_tick(&tick(t), out);
        t += 250;
    }
    st.life_tick(&tick(to), out);
}

fn rows(out: &Out) -> Vec<LifeRow> {
    out.life
        .iter()
        .filter_map(|w| match w {
            LifeWrite::Row(r) => Some((**r).clone()),
            _ => None,
        })
        .collect()
}

fn ended(out: &Out) -> Option<LifeRow> {
    rows(out)
        .into_iter()
        .rfind(|r| matches!(r.status, LifeStatus::Done | LifeStatus::Cut | LifeStatus::Cancelled))
}

fn running(st: &Stage) -> (i64, i64) {
    match st.life.running.as_ref().map(|a| a.phase) {
        Some(Phase::Running { start, end }) => (start, end),
        p => panic!("not running: {p:?}"),
    }
}

fn arrive(st: &mut Stage, out: &mut Out) -> i64 {
    let mut t = 0;
    while !matches!(st.life.running.as_ref().map(|a| a.phase), Some(Phase::Running { .. })) {
        t += 250;
        assert!(t < 600_000, "never arrived");
        st.life_tick(&tick(t), out);
    }
    t
}

fn hungry(st: &mut Stage) {
    let n = needs::index("hunger").unwrap();
    st.life_set_need(n, 20.0, 0, &mut Out::default());
}

fn hunger(st: &Stage, now: i64) -> f64 {
    st.life_values(now)[needs::index("hunger").unwrap()]
}

#[test]
fn a_meal_asked_in_the_cooking_studio_cooks_the_named_dish_there_plays_its_methods_move_and_ends_at_the_sink() {
    let mut st = stage(Rules { cook_permille: 0, ..RULES });
    let mut out = Out::default();
    ask(&mut st, Some("omelette"), Some(ROOM), 0, &mut out);
    let at = arrive(&mut st, &mut out);
    let act = st.life.running.as_ref().unwrap();
    assert_eq!(act.copy.map(|c| c.item.as_str()), Some(STOVE));
    assert_eq!(act.stops.len(), crate::rules::cooking::stations(Method::Pan).len());
    let start = out
        .events
        .iter()
        .rev()
        .find_map(|e| match e {
            ServerEvent::AnimationStart(a) if a.actor == AGENT => Some((**a).clone()),
            _ => None,
        })
        .unwrap();
    assert_eq!(start.animation, "cook.pan");
    assert_eq!(start.dish.as_deref(), Some("omelette"));
    let (s, e) = running(&st);
    let cook = st.scaled(crate::cooking::enter_ms(Method::Pan));
    let synth = st.scaled(crate::cooking::eat_enter_ms());
    assert!(e - s >= cook, "the meal outlasts its cooking: {} vs {cook}", e - s);
    assert_eq!(
        (e - s) - cook,
        needs::paced(120_000, &st.rules).round() as i64 - synth,
        "the eating is the synthesizer meal's eating"
    );
    let mut out = Out::default();
    run(&mut st, at, e + 1_000, &mut out);
    let done = ended(&out).unwrap();
    assert_eq!(done.status, LifeStatus::Done);
    assert_eq!(done.copy, Some("studio_stove_1"));
    let sink = crate::cooking::station("studio_sink").unwrap();
    assert_eq!(st.actors.get(AGENT).unwrap().at, point(sink.stand));
}

#[test]
fn every_dish_on_the_menu_plays_the_move_of_its_method_and_none_has_a_move_of_its_own() {
    for d in MENU {
        let copy = crate::cooking::stove()[0];
        assert_eq!(life::act_anim("eat", Some(d.id), Some(copy)), d.method.move_id(), "{}", d.id);
    }
    let synth = life::copies("synthesizer_food")[0];
    assert_eq!(life::act_anim("eat", Some("omelette"), Some(synth)), "eat.omelette");
    assert_eq!(
        crate::anims::all()
            .iter()
            .filter(|a| a.id.starts_with(crate::rules::cooking::MOVE_PREFIX))
            .count(),
        Method::ALL.len()
    );
}

#[test]
fn cooking_then_eating_meets_hunger_exactly_like_a_synthesizer_meal_and_adds_one_dish_but_no_table_wiping() {
    let mut values = Vec::new();
    let mut events = Vec::new();
    for place in [None, Some(ROOM)] {
        let mut st = stage(Rules { cook_permille: 0, ..RULES });
        hungry(&mut st);
        let mut out = Out::default();
        ask(&mut st, Some("pilaf"), place, 0, &mut out);
        let at = arrive(&mut st, &mut out);
        let (_, e) = running(&st);
        run(&mut st, at, e + 500, &mut out);
        values.push(hunger(&st, e + 500));
        let done = ended(&out).unwrap();
        events.push(crate::chores::event_of(&done).unwrap().activity);
    }
    assert_eq!(values[0], values[1], "the same hunger after a synthesizer meal and a cooked one");
    assert!((values[1] - RULES.need_full as f64).abs() < 0.05, "{}", values[1]);
    assert_eq!(events, ["eat", COOKED]);
    let mut states = crate::chores::fresh(0);
    let changed = crate::chores::record(
        &mut states,
        &crate::chores::Event {
            activity: COOKED,
            happened: true,
            done: true,
            worked: None,
            began: false,
        },
        1,
    );
    let ids: Vec<&str> = changed.iter().map(|n| crate::rules::chores::CHORES[*n].id).collect();
    assert_eq!(ids, ["dishes", "trash"]);
    let tally = |id: &str| states[crate::chores::index(id).unwrap()].tally;
    assert_eq!((tally("dishes"), tally("wipe_table"), tally("trash")), (1, 0, 1));
    assert!(
        !crate::rules::chores::CHORES.iter().any(|c| c.id.contains("pot") || c.id.contains("pan")),
        "no pot or pan tally"
    );
}

#[test]
fn a_meal_cut_while_cooking_never_happened_and_one_cut_while_eating_did() {
    for (cut_eating, want_event) in [(false, false), (true, true)] {
        let mut st = stage(Rules { cook_permille: 0, ..RULES });
        hungry(&mut st);
        let mut out = Out::default();
        ask(&mut st, Some("lasagne"), Some(ROOM), 0, &mut out);
        let at = arrive(&mut st, &mut out);
        let (s, _) = running(&st);
        let cook = st.scaled(crate::cooking::enter_ms(Method::Oven));
        let when = if cut_eating { s + cook + 2_000 } else { s + cook / 2 };
        run(&mut st, at, when, &mut out);
        let act = st.life.running.as_ref().unwrap();
        let seen = st.seen(when);
        assert_eq!(seen.doing, Doing::Cooking("lasagne", cut_eating), "{cut_eating}");
        assert_eq!(st.mid_cook(act, when), !cut_eating);
        let before = hunger(&st, when);
        let mut out = Out::default();
        st.life_cut(when, Some("j2"), Reason::Cut, &mut out);
        let row = ended(&out).unwrap();
        assert_eq!(row.status, LifeStatus::Cut);
        assert_eq!(crate::chores::event_of(&row).is_some(), want_event, "{cut_eating}");
        let after = hunger(&st, when);
        if cut_eating {
            assert_eq!(after, RULES.need_full as f64);
        } else {
            assert!((after - before).abs() < 1e-9, "no hunger met mid-cook");
            assert_eq!(row.started_at, None);
            let at = st.actors.get(AGENT).unwrap().at;
            assert!(crate::here::region(at) == ROOM, "the body stops in the studio: {at:?}");
        }
    }
}

#[test]
fn the_world_closing_mid_cook_cuts_the_meal_as_not_eaten_and_leaves_it_as_a_leftover() {
    let mut st = stage(Rules { cook_permille: 0, ..RULES });
    hungry(&mut st);
    let mut out = Out::default();
    ask(&mut st, Some("fries"), Some(ROOM), 0, &mut out);
    let at = arrive(&mut st, &mut out);
    run(&mut st, at, at + 5_000, &mut out);
    let mut out = Out::default();
    st.life_shut(at + 5_000, &mut out);
    let row = ended(&out).unwrap();
    assert_eq!((row.status, row.started_at), (LifeStatus::Cut, None));
    assert!(out.life.iter().any(|w| matches!(w, LifeWrite::Leftover { reason: "closed", .. })));
    assert!(crate::chores::event_of(&row).is_none());
}

#[test]
fn a_meal_without_a_place_comes_from_the_synthesizer_and_the_studio_menu_picks_by_the_hour() {
    let mut st = stage(Rules { cook_permille: 0, ..RULES });
    let mut out = Out::default();
    ask(&mut st, Some("omelette"), None, 0, &mut out);
    arrive(&mut st, &mut out);
    assert_eq!(st.life.running.as_ref().unwrap().copy.map(|c| c.item.as_str()), Some("synthesizer_food"));
    for hour in 0..24 {
        let picks = crate::cooking::picks(hour);
        assert!(!picks.is_empty(), "{hour}");
        for (id, _) in picks {
            assert!(crate::rules::cooking::on_menu(id) && crate::rules::meals::fits(id, hour), "{hour} {id}");
        }
    }
    let mut st = stage(Rules { cook_permille: 0, ..RULES });
    let mut out = Out::default();
    ask(&mut st, None, Some(ROOM), 0, &mut out);
    let act = st.life.running.as_ref().or(st.life.queue.front()).unwrap();
    assert!(act.variant.is_some_and(crate::rules::cooking::on_menu), "{:?}", act.variant);
}

#[test]
fn the_engine_sometimes_cooks_a_hungry_meal_in_the_studio_instead_of_the_synthesizer() {
    let mut cooked = 0;
    let mut synth = 0;
    for world in 0..40 {
        let mut st = stage(RULES);
        st.life.world = world;
        let n = needs::index("hunger").unwrap();
        let mut out = Out::default();
        st.life_set_need(n, 0.0, 0, &mut out);
        st.life.settings.forced_below = 30;
        st.life_tick(&free(1_000 + world * 7_919), &mut out);
        let Some(act) = st.life.running.as_ref().filter(|a| a.kind.name == "eat") else {
            continue;
        };
        if crate::cooking::studio_copy(act.copy) {
            assert!(act.variant.is_some_and(crate::rules::cooking::on_menu));
            cooked += 1;
        } else {
            synth += 1;
        }
    }
    assert!(
        cooked > 0 && synth > cooked,
        "cooked {cooked}, synthesizer {synth}, none {}",
        40 - cooked - synth
    );
    let mut st = stage(Rules { cook_permille: 0, ..RULES });
    let n = needs::index("hunger").unwrap();
    st.life_set_need(n, 0.0, 0, &mut Out::default());
    st.life.settings.forced_below = 30;
    st.life_tick(&free(1_000), &mut Out::default());
    assert!(!crate::cooking::studio_copy(st.life.running.as_ref().unwrap().copy));
}

#[test]
fn every_cooking_leg_lasts_on_the_server_exactly_as_long_as_in_the_clip_at_the_real_pace_and_keeps_the_engram_at_its_station() {
    assert_eq!(RULES.pace_permille, 1000);
    for m in Method::ALL {
        let a = crate::anims::get(m.move_id()).unwrap();
        let ms = |v: f64| (v * 1000.0).round() as i64;
        let enter: Vec<&crate::anims::Leg> = a.legs.iter().filter(|l| l.phase == "enter").collect();
        let exit: Vec<&crate::anims::Leg> = a.legs.iter().filter(|l| l.phase == "exit").collect();
        assert!(enter.len() > 6 && exit.len() == 3, "{m:?}");
        assert_eq!(enter.iter().map(|l| ms(l.dur)).sum::<i64>(), crate::cooking::enter_ms(m), "{m:?} enter");
        assert_eq!(exit.iter().map(|l| ms(l.dur)).sum::<i64>(), ms(a.exit.unwrap()), "{m:?} exit");
        let dish = MENU.iter().find(|d| d.method == m).unwrap();
        let mut st = stage(Rules { cook_permille: 0, ..RULES });
        let mut out = Out::default();
        ask(&mut st, Some(dish.id), Some(ROOM), 0, &mut out);
        arrive(&mut st, &mut out);
        let (start, end) = running(&st);
        let act = st.life.running.clone().unwrap();
        assert_eq!(st.cook_end(&act), Some(start + crate::cooking::enter_ms(m)), "{m:?} cooks at the clip's pace");
        assert!(end - start > crate::cooking::enter_ms(m), "{m:?}");
        let mut at = 0;
        for l in &enter {
            let mid = start + at + ms(l.dur) / 2;
            if l.kind != "walk" {
                let stand = point(crate::cooking::station(&l.station).unwrap().stand);
                assert_eq!(st.cook_stop(&act, mid), Some(stand), "{m:?} {} at {} ms", l.kind, at);
            }
            at += ms(l.dur);
        }
        assert_eq!(at, crate::cooking::enter_ms(m));
    }
}
