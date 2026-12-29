use super::facts_follow_body::{running, stage, tick};
use super::*;
use crate::here::Doing;
use crate::plaj;
use crate::rules::spa;

fn place_at(st: &mut Stage, p: Point) {
    let a = st.actors.get_mut(AGENT).unwrap();
    a.at = p;
    a.walk = None;
}

fn stand_of(id: &str) -> Point {
    point(house().item(id).unwrap_or_else(|| panic!("{id} is in the station layout")).stand)
}

/// On the shore walk by the first sunset bench: inside the beach, by none of the places a test asks for.
fn at_beach() -> Point {
    stand_of("plaj_sunset_bench_1")
}

fn request(kind: &str, variant: Option<&'static str>, place: Option<&'static str>) -> Request {
    Request {
        kind: life::kind(kind).unwrap(),
        variant,
        minutes: None,
        book: None,
        game: None,
        wear: None,
        watch: None,
        place,
    }
}

fn ask_now(st: &mut Stage, kind: &str, variant: Option<&'static str>, place: Option<&'static str>, now: i64, out: &mut Out) {
    if let Some(Class::Need(n)) = life::kind(kind).map(|k| k.class) {
        st.life_set_need(n, 5.0, now, &mut Out::default());
    }
    let asked = [request(kind, variant, place)];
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

fn tick_out(st: &mut Stage, t: i64, out: &mut Out) {
    st.life_tick(&tick(t), out);
    for w in &out.life {
        if let LifeWrite::Look(l) = w {
            st.life.look = Some((**l).clone());
        }
    }
    out.life.retain(|w| !matches!(w, LifeWrite::Look(_)));
}

/// Ticks until the asked kind runs (past any change of clothes first); returns when.
fn reach(st: &mut Stage, kind: &str, from: i64, out: &mut Out) -> i64 {
    let mut t = from;
    while !running(st).is_some_and(|a| a.kind.name == kind) {
        t += 250;
        assert!(t < from + 1_800_000, "{kind}: never started");
        tick_out(st, t, out);
    }
    t
}

fn dry_look(body: crate::protocol::Physique) -> crate::wardrobe::Look {
    let mut look = crate::wardrobe::legacy(body);
    look.body = Some(body);
    look
}

fn moves(out: &Out) -> Vec<Vec<Point>> {
    out.events
        .iter()
        .filter_map(|e| match e {
            ServerEvent::ActorMove(m) if m.actor == AGENT && m.path.len() > 1 => Some(m.path.clone()),
            _ => None,
        })
        .collect()
}

// Every kind the beach has, asked at the beach.
fn beach_asks() -> Vec<(&'static str, Option<&'static str>)> {
    let mut all: Vec<(&'static str, Option<&'static str>)> = plaj::PASTIMES.iter().map(|(k, _)| (*k, None)).collect();
    all.extend([
        (crate::choices::EAT, None),
        (crate::choices::EAT, Some("sushi")),
        ("drink", None),
        ("drink", Some("ayran")),
        (crate::choices::SNACK, None),
        (plaj::ICE_CREAM, None),
        (life::READ, None),
        (life::EXERCISE, None),
        (life::EXERCISE, Some(plaj::SWIM)),
        (life::WARDROBE, None),
    ]);
    all
}

#[test]
fn at_the_beach_every_beach_activity_uses_the_beachs_places_and_never_walks_out_of_it() {
    for (kind, variant) in beach_asks() {
        for dressed in [false, true] {
            let mut st = stage();
            if dressed {
                st.life.look = Some(dry_look(crate::protocol::Physique::Female));
            }
            place_at(&mut st, at_beach());
            let mut out = Out::default();
            ask_now(&mut st, kind, variant, None, 0, &mut out);
            let t = reach(&mut st, kind, 0, &mut out);
            let act = running(&st).unwrap().clone();
            let copy = act.copy.unwrap_or_else(|| panic!("{kind}: no place"));
            assert!(plaj::at_plaj(copy), "{kind} {variant:?}: at the beach it uses {} in {}", copy.id, copy.room);
            for s in &act.stops {
                assert!(plaj::here(*s), "{kind} {variant:?}: its stop {s:?} is inside the beach");
            }
            for item in life::stop_items(kind, copy) {
                assert!(plaj::at_plaj(item), "{kind}: its stop {} is the beach's", item.id);
            }
            for path in moves(&out) {
                for p in &path {
                    assert!(
                        plaj::here(*p),
                        "{kind} {variant:?} (dressed {dressed}): a walk leaves the beach at {p:?}: {path:?}"
                    );
                }
            }
            let anim = life::act_anim(act.kind.name, act.variant, act.copy);
            let here = st.actors.get(AGENT).unwrap().position(t);
            assert!(distance(here, act.stops[0]) < 1e-3, "{kind}: {anim} starts where the engram stands");
            if crate::plaj::serves(kind) {
                assert!(
                    crate::plaj::served(kind, act.variant, act.copy),
                    "{kind} {:?}: the buffet serves it",
                    act.variant
                );
                assert_eq!(life::stop_items(kind, copy).first().map(|c| c.item.as_str()), Some(plaj::BUFFET));
            }
        }
    }
}

#[test]
fn from_home_the_beach_is_used_only_when_it_is_asked_for() {
    for (kind, variant) in [
        (crate::choices::EAT, None),
        ("drink", None),
        (crate::choices::SNACK, None),
        (life::READ, None),
        (life::EXERCISE, None),
        (plaj::ICE_CREAM, None),
        (life::WARDROBE, None),
    ] {
        let mut st = stage();
        let mut out = Out::default();
        ask_now(&mut st, kind, variant, None, 0, &mut out);
        let t = reach(&mut st, kind, 0, &mut out);
        let copy = running(&st).unwrap().copy.unwrap();
        assert!(!plaj::at_plaj(copy), "{kind}: from home it stays at home, not {}", copy.id);
        let _ = t;
        let mut st = stage();
        let mut out = Out::default();
        ask_now(&mut st, kind, variant, Some(plaj::ROOM), 0, &mut out);
        if kind == life::WARDROBE {
            continue;
        }
        reach(&mut st, kind, 0, &mut out);
        let copy = running(&st).unwrap().copy.unwrap();
        assert!(plaj::at_plaj(copy), "{kind}: asked for the beach by name, it goes to the beach: {}", copy.id);
    }
}

#[test]
fn a_beach_pastime_or_the_lane_swim_asked_from_home_walks_out_to_the_beach() {
    for (kind, variant) in plaj::PASTIMES.iter().map(|(k, _)| (*k, None)).chain([(life::EXERCISE, Some(plaj::SWIM))]) {
        let mut st = stage();
        let mut out = Out::default();
        ask_now(&mut st, kind, variant, None, 0, &mut out);
        reach(&mut st, kind, 0, &mut out);
        let copy = running(&st).unwrap().copy.unwrap();
        assert!(plaj::at_plaj(copy), "{kind}: only the beach has it, so it is had there: {}", copy.id);
    }
}

#[test]
fn at_the_beach_hunger_thirst_and_movement_are_met_there() {
    for (kind, need) in [(crate::choices::EAT, "hunger"), ("drink", "thirst"), (life::EXERCISE, "movement")] {
        let mut st = stage();
        st.life.look = Some(dry_look(crate::protocol::Physique::Male));
        place_at(&mut st, at_beach());
        let mut out = Out::default();
        ask_now(&mut st, kind, None, None, 0, &mut out);
        let t = reach(&mut st, kind, 0, &mut out);
        let act = running(&st).unwrap().clone();
        assert!(plaj::at_plaj(act.copy.unwrap()), "{kind}");
        let n = needs::index(need).unwrap();
        let before = st.life_values(t)[n];
        let mut t = t;
        while st.life.running.as_ref().is_some_and(|a| a.id == act.id) {
            t += 1_000;
            assert!(t < 3_600_000);
            tick_out(&mut st, t, &mut out);
        }
        assert!(st.life_values(t)[n] > before + 10.0, "{kind} meets {need} at the beach");
        if kind != life::EXERCISE {
            let row = out
                .life
                .iter()
                .filter_map(|w| match w {
                    LifeWrite::Row(r) if r.id == act.id && r.status == LifeStatus::Done => Some(r.clone()),
                    _ => None,
                })
                .next_back()
                .unwrap();
            let event = crate::cooking::event_name(row.activity, row.copy);
            assert_eq!(
                event,
                if kind == "drink" { "drink.plaj" } else { "eat.plaj" },
                "it leaves nothing to clear at home"
            );
            assert!(!crate::rules::chores::MEALS.contains(&event) && !crate::rules::chores::BITES.contains(&event));
        }
    }
}

#[test]
fn the_buffets_order_is_told_on_the_lounger_at_the_beach() {
    for (kind, variant) in [
        (crate::choices::EAT, Some("sushi")),
        ("drink", Some("ayran")),
        (crate::choices::SNACK, Some("potato_chips")),
        (plaj::ICE_CREAM, None),
    ] {
        let mut st = stage();
        place_at(&mut st, at_beach());
        let mut out = Out::default();
        ask_now(&mut st, kind, variant, None, 0, &mut out);
        let t = reach(&mut st, kind, 0, &mut out);
        let seen = st.seen(t + 1_000);
        assert_eq!(seen.doing, Doing::Plaj(kind, variant.unwrap_or_default()), "{kind}");
        let look = crate::wardrobe::legacy(crate::protocol::Physique::Female);
        let when = crate::calendar::calendar_at(t, None);
        let lines = crate::here::lines(&seen, &look, &when, &RULES);
        assert!(lines.tr.iter().any(|l| l.contains("plajda şezlongda")), "{kind}: {:?}", lines.tr);
        assert!(lines.en.iter().any(|l| l.contains("on a lounger at the beach")), "{kind}: {:?}", lines.en);
    }
}

// The lane swim: the engram changes into swimwear in a beach cabin first, swims in it, and stays in it for the
// beach's pastimes; before anything that is not the beach's, it changes back in a beach cabin. It never swims in its
// own clothes.
#[test]
fn the_lane_swim_changes_into_swimwear_in_a_beach_cabin_and_the_beach_pastimes_keep_it_on() {
    for (from, label) in [(None, "at the beach"), (Some(()), "from home")] {
        for body in [crate::protocol::Physique::Female, crate::protocol::Physique::Male] {
            let mut st = stage();
            let dry = dry_look(body);
            st.life.look = Some(dry.clone());
            if from.is_none() {
                place_at(&mut st, at_beach());
            }
            let mut out = Out::default();
            ask_now(&mut st, life::EXERCISE, Some(plaj::SWIM), None, 0, &mut out);
            let first = st.life.running.as_ref().unwrap();
            assert_eq!(first.kind.name, life::WARDROBE, "{label} {body:?}: a change first");
            let cabin = first.copy.unwrap();
            assert!(
                cabin.item == spa::CABIN && plaj::at_plaj(cabin),
                "{label} {body:?}: in a beach cabin, not {}",
                cabin.id
            );
            let t = reach(&mut st, life::EXERCISE, 0, &mut out);
            assert!(
                crate::swimwear::wearing(st.life.look.as_ref().unwrap()),
                "{label} {body:?}: it swims in swimwear"
            );
            assert_eq!(
                st.life.dry.as_ref(),
                Some(&dry),
                "{label} {body:?}: its own clothes are kept to change back into"
            );
            let lane = running(&st).unwrap().copy.unwrap();
            assert_eq!(lane.item, plaj::LANE);
            assert_eq!(life::act_anim(life::EXERCISE, Some(plaj::SWIM), Some(lane)), plaj::SWIM_MOVE);
            // While it swims, the swimwear stays on; after the swim, a beach pastime is had in it.
            let mut t = t;
            while running(&st).is_some_and(|a| a.kind.name == life::EXERCISE) {
                t += 500;
                tick_out(&mut st, t, &mut out);
                assert!(crate::swimwear::wearing(st.life.look.as_ref().unwrap()), "{label}: in the water in swimwear");
            }
            ask_now(&mut st, plaj::SUNBATHE, None, None, t, &mut out);
            let t = reach(&mut st, plaj::SUNBATHE, t, &mut out);
            assert!(
                crate::swimwear::wearing(st.life.look.as_ref().unwrap()),
                "{label}: the lounger in swimwear, no change between"
            );
            // Idle at the beach, it stays in its swimwear.
            let mut t = t;
            while st.life.running.is_some() {
                t += 1_000;
                tick_out(&mut st, t, &mut out);
            }
            for _ in 0..20 {
                t += 1_000;
                tick_out(&mut st, t, &mut out);
            }
            assert!(st.life.running.is_none(), "{label}: no change while it idles at the beach");
            assert!(crate::swimwear::wearing(st.life.look.as_ref().unwrap()));
            // Anything at home: a change back in a beach cabin first, into the same clothes.
            ask_now(&mut st, "coffee", None, None, t, &mut out);
            let back = st.life.running.as_ref().unwrap();
            assert_eq!(back.kind.name, life::WARDROBE, "{label}: it changes back before leaving the beach");
            assert!(plaj::at_plaj(back.copy.unwrap()), "{label}: in a beach cabin, not {}", back.copy.unwrap().id);
            reach(&mut st, "coffee", t, &mut out);
            assert_eq!(st.life.look.as_ref(), Some(&dry), "{label} {body:?}: back in its own clothes");
            assert!(st.life.dry.is_none());
        }
    }
}

#[test]
fn a_spa_swim_from_the_beach_changes_back_at_the_beach_and_into_swimwear_again_at_the_spa() {
    let mut st = stage();
    let dry = dry_look(crate::protocol::Physique::Female);
    st.life.look = Some(dry.clone());
    place_at(&mut st, at_beach());
    let mut out = Out::default();
    ask_now(&mut st, life::EXERCISE, Some(plaj::SWIM), None, 0, &mut out);
    let mut t = reach(&mut st, life::EXERCISE, 0, &mut out);
    while running(&st).is_some_and(|a| a.kind.name == life::EXERCISE) {
        t += 1_000;
        tick_out(&mut st, t, &mut out);
    }
    ask_now(&mut st, spa::SWIM, None, None, t, &mut out);
    let mut cabins = Vec::new();
    while !running(&st).is_some_and(|a| a.kind.name == spa::SWIM) {
        t += 250;
        assert!(t < 3_600_000);
        tick_out(&mut st, t, &mut out);
        if let Some(a) = running(&st).filter(|a| a.kind.name == life::WARDROBE) {
            let room = a.copy.unwrap().room.clone();
            if cabins.last() != Some(&room) {
                cabins.push(room);
            }
        }
    }
    assert_eq!(
        cabins,
        vec![plaj::ROOM.to_string(), spa::ROOM.to_string()],
        "out of swimwear at the beach, into it at the spa"
    );
    assert!(crate::swimwear::wearing(st.life.look.as_ref().unwrap()));
}

#[test]
fn a_spa_swim_asked_from_anywhere_changes_in_the_spa_cabin_never_a_beach_one() {
    for p in [at_beach(), stand_of("plaj_cabin_1"), house().home_door()] {
        let mut st = stage();
        st.life.look = Some(dry_look(crate::protocol::Physique::Male));
        place_at(&mut st, p);
        let mut out = Out::default();
        ask_now(&mut st, spa::SWIM, None, None, 0, &mut out);
        let first = st.life.running.as_ref().unwrap();
        assert_eq!(first.kind.name, life::WARDROBE);
        assert_eq!(first.copy.unwrap().room, spa::ROOM, "from {p:?}: the spa's cabin");
    }
}

#[test]
fn dressing_in_a_beach_cabin_and_at_the_wardrobe_ends_in_the_same_look_rows_and_facts() {
    let run = |place: &'static str, at: Option<Point>| {
        let mut st = stage();
        let dry = dry_look(crate::protocol::Physique::Female);
        st.life.look = Some(dry.clone());
        if let Some(p) = at {
            place_at(&mut st, p);
        }
        let wet = crate::swimwear::into_swimwear(&dry, &mut |_| 0).unwrap();
        let asked = [Request {
            wear: Some(Box::new(crate::wardrobe::dressing(&dry, &wet))),
            ..request(life::WARDROBE, None, Some(place))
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
        let mut out = Out::default();
        st.life_request(&ask, 1_000, &mut out);
        let copy = st.life.running.as_ref().and_then(|a| a.copy).map(|c| c.id.clone());
        let mut t = 1_000;
        while (st.life.running.is_some() || !st.life.queue.is_empty()) && t < 1_800_000 {
            t += 500;
            tick_out(&mut st, t, &mut out);
        }
        let done = out
            .life
            .iter()
            .filter_map(|w| match w {
                LifeWrite::Row(r) if r.status == LifeStatus::Done => Some(r.clone()),
                _ => None,
            })
            .next_back()
            .expect("the change is done");
        let mut input: serde_json::Value = serde_json::from_str(&done.input).unwrap();
        input.as_object_mut().unwrap().remove(crate::rules::PLACE_KEY);
        let look = st.life.look.clone().unwrap();
        let said = |lang| {
            let d = crate::wardrobe::describe(&look, lang);
            (d.body, d.skin, d.eyes, d.hair, d.beard, d.worn)
        };
        let span = done.ended_at.unwrap() - done.started_at.unwrap();
        (
            look.clone(),
            said(crate::text::Lang::Tr),
            said(crate::text::Lang::En),
            input,
            done.activity,
            done.item,
            done.result,
            span,
            copy,
        )
    };
    let wardrobe = run(life::WARDROBE, None);
    let cabin = run(spa::CABIN, Some(at_beach()));
    assert!(
        cabin.8.as_deref().is_some_and(|id| id.starts_with("plaj_cabin_")),
        "the beach's cabin: {:?}",
        cabin.8
    );
    assert!(crate::swimwear::wearing(&cabin.0), "the cabin put the swimsuit on");
    assert_eq!(wardrobe.0, cabin.0, "the same look");
    assert_eq!((&wardrobe.1, &wardrobe.2), (&cabin.1, &cabin.2), "the same facts about what is worn");
    assert_eq!((&wardrobe.3, wardrobe.4, &wardrobe.6), (&cabin.3, cabin.4, &cabin.6), "the same log row");
    assert_eq!(
        (wardrobe.5, cabin.5),
        (Some(life::WARDROBE), Some(spa::CABIN)),
        "each row names where it happened"
    );
    assert_eq!(wardrobe.7, cabin.7, "the same timing");
    let cabin_move = life::act_anim(life::WARDROBE, None, house().item("plaj_cabin_1"));
    assert_eq!(cabin_move, spa::CABIN_MOVE, "the beach cabin plays the spa cabin's move, the wardrobe's own");
}

#[test]
fn asked_to_change_at_the_beach_the_engram_uses_a_beach_cabin() {
    let mut st = stage();
    st.life.look = Some(dry_look(crate::protocol::Physique::Male));
    place_at(&mut st, at_beach());
    let mut out = Out::default();
    ask_now(&mut st, life::WARDROBE, None, None, 0, &mut out);
    let copy = st.life.running.as_ref().and_then(|a| a.copy).unwrap();
    assert!(copy.item == spa::CABIN && plaj::at_plaj(copy), "{}", copy.id);
}

fn next_walk_after_stop(st: &mut Stage, anim: &str, from: i64, cut_at: Option<i64>, next: &'static str) -> (i64, i64) {
    let mut t = from;
    let mut stop = None;
    let mut asked = false;
    loop {
        t += 100;
        assert!(t < from + 3_600_000, "{anim}: no walk after the stop");
        let mut out = Out::default();
        if cut_at.is_some_and(|c| t == c) {
            st.cut(AGENT, t, &mut out);
        }
        st.life_tick(&tick(t), &mut out);
        if stop.is_some() && !asked {
            asked = true;
            ask_now(st, next, None, None, t, &mut Out::default());
        }
        for e in &out.events {
            match e {
                ServerEvent::AnimationStop(s) if s.actor == AGENT && s.animation == anim && stop.is_none() => stop = Some(s.at),
                ServerEvent::ActorMove(m) if m.actor == AGENT && !m.path.is_empty() => {
                    if let Some(at) = stop {
                        return (at, m.start);
                    }
                }
                _ => {}
            }
        }
    }
}

// A beach pastime that is stopped or ends plays its whole walk out (back from the lounger, the towel, the castle or
// the jetty, out of the pool by its steps) before the next walk starts, so nothing plays fast.
#[test]
fn the_walk_after_a_beach_pastime_waits_for_the_clip_to_finish_so_nothing_plays_fast() {
    for (kind, variant) in [
        (plaj::SUNBATHE, None),
        (plaj::TOWEL, None),
        (plaj::SANDCASTLE, None),
        (plaj::SUNSET, None),
        (plaj::SKIP, None),
        (life::EXERCISE, Some(plaj::SWIM)),
        (life::READ, Some(plaj::LOUNGER)),
    ] {
        for cut in [false, true] {
            let mut st = stage();
            place_at(&mut st, at_beach());
            let mut out = Out::default();
            ask_now(&mut st, kind, variant, None, 0, &mut out);
            let t = reach(&mut st, kind, 0, &mut out);
            let act = running(&st).unwrap().clone();
            let anim = life::act_anim(act.kind.name, act.variant, act.copy);
            let exit = st.scaled(st.act_exit_ms(&act));
            let next = if kind == plaj::SKIP { plaj::SUNSET } else { plaj::SKIP };
            let (stopped, walk) = next_walk_after_stop(&mut st, &anim, t, cut.then_some(t + 20_000), next);
            assert!(
                walk >= stopped + exit,
                "{kind} (cut {cut}): the walk starts at {walk}, before the {exit} ms walk out from {stopped} ends"
            );
        }
    }
}

// Two beach pastimes asked one after the other: the second's walk starts where the first left the body, and its move
// starts where that walk ends. No snap between them.
#[test]
fn chained_beach_pastimes_walk_from_where_the_last_left_the_body() {
    let pairs = [
        (plaj::SUNBATHE, plaj::SKIP),
        (plaj::SKIP, plaj::SUNSET),
        (plaj::SUNSET, plaj::SANDCASTLE),
        (plaj::SANDCASTLE, plaj::TOWEL),
        (plaj::TOWEL, plaj::SUNBATHE),
    ];
    for (a, b) in pairs {
        let mut st = stage();
        place_at(&mut st, at_beach());
        let mut out = Out::default();
        let asked = [request(a, None, None), request(b, None, None)];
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
        st.life_request(&ask, 0, &mut out);
        let t = reach(&mut st, a, 0, &mut out);
        let first = running(&st).unwrap().clone();
        let left = *first.stops.last().unwrap();
        let mut out = Out::default();
        let t = reach(&mut st, b, t, &mut out);
        let second = running(&st).unwrap().clone();
        let walks = moves(&out);
        assert!(!walks.is_empty(), "{a} → {b}: the engram walks to the next place");
        assert!(
            distance(walks[0][0], left) < 0.05,
            "{a} → {b}: the walk starts where {a} left the body ({left:?}), not {:?}",
            walks[0][0]
        );
        for w in walks.windows(2) {
            assert!(
                distance(*w[0].last().unwrap(), w[1][0]) < 0.05,
                "{a} → {b}: one walk starts where the last ended"
            );
        }
        let at = st.actors.get(AGENT).unwrap().position(t);
        assert!(distance(at, second.stops[0]) < 1e-3, "{a} → {b}: {b} starts where the walk ends");
        for w in &walks {
            assert!(w.iter().all(|p| plaj::here(*p)), "{a} → {b}: the walk stays at the beach");
        }
    }
}

#[test]
fn a_sandcastle_stands_for_two_hours_after_its_build_and_a_new_build_replaces_it() {
    let mut st = stage();
    place_at(&mut st, at_beach());
    assert_eq!(st.plaj_view(0).castle, None, "no castle before one is built");
    let mut out = Out::default();
    ask_now(&mut st, plaj::SANDCASTLE, None, None, 0, &mut out);
    let mut t = reach(&mut st, plaj::SANDCASTLE, 0, &mut out);
    let start = match running(&st).unwrap().phase {
        Phase::Running { start, .. } => start,
        _ => unreachable!(),
    };
    while st.life.running.as_ref().is_some_and(|a| a.kind.name == plaj::SANDCASTLE) {
        t += 500;
        tick_out(&mut st, t, &mut out);
    }
    let told = out.events.iter().find_map(|e| match e {
        ServerEvent::Plaj(v) => Some(v.clone()),
        _ => None,
    });
    let view = told.expect("the screen is told of the castle when the build ends");
    let c = view.castle.clone().expect("the build left a castle");
    assert_eq!(c.item, "plaj_sandcastle_1");
    assert_eq!(c.until, c.built_at + 2 * 60 * 60 * 1000, "it stands two hours");
    assert_eq!(c.ran_ms, c.built_at - start, "how long the build ran");
    let act_enter = st.scaled(plaj::enter_ms(plaj::SANDCASTLE, st.settings.speed_mms));
    assert_eq!(c.loop_ms, c.ran_ms - act_enter, "how long it built, past the enter at the act's walking speed");
    assert!(c.loop_ms > 0);
    assert_eq!(st.plaj_view(c.built_at + 1).castle, Some(c.clone()), "a snapshot carries it");
    assert_eq!(st.plaj_view(c.until - 1).castle, Some(c.clone()));
    assert_eq!(st.plaj_view(c.until).castle, None, "after two hours it is gone");
    // A second build replaces the first when it ends.
    let mut out = Out::default();
    ask_now(&mut st, plaj::SANDCASTLE, None, None, t, &mut out);
    let mut t = reach(&mut st, plaj::SANDCASTLE, t, &mut out);
    assert_eq!(st.plaj_view(t).castle, Some(c.clone()), "the old castle stands while the new one is built");
    while st.life.running.as_ref().is_some_and(|a| a.kind.name == plaj::SANDCASTLE) {
        t += 500;
        tick_out(&mut st, t, &mut out);
    }
    let second = st.plaj_view(t).castle.unwrap();
    assert!(second.built_at > c.built_at, "the new castle replaces the old");
}

#[test]
fn a_build_cut_before_it_reached_the_sand_leaves_no_castle() {
    let mut st = stage();
    place_at(&mut st, at_beach());
    let mut out = Out::default();
    ask_now(&mut st, plaj::SANDCASTLE, None, None, 0, &mut out);
    let t = reach(&mut st, plaj::SANDCASTLE, 0, &mut out);
    let mut out = Out::default();
    st.life_cut(t + 500, None, Reason::Cut, &mut out);
    assert!(
        !out.events.iter().any(|e| matches!(e, ServerEvent::Plaj(_))),
        "no castle from a build cut on its way"
    );
    assert_eq!(st.plaj_view(t + 1_000).castle, None);
}

#[test]
fn the_last_castle_is_read_back_from_the_records_after_a_restart() {
    let conn = rusqlite::Connection::open_in_memory().unwrap();
    crate::db::migrate(&conn, None, crate::db::MIGRATIONS).unwrap();
    let c = crate::store::add_connection(&conn, "a", "http://a", "h").unwrap();
    let world = crate::store::add_world(&conn, c, Some("p")).unwrap();
    assert_eq!(plaj::stored_castle(&conn, world).unwrap(), None);
    for (start, end) in [(1_000_i64, 900_000_i64), (2_000_000, 2_700_000)] {
        conn.execute(
            "INSERT INTO life_activities (world_id, type, status, started_at, ended_at, copy) VALUES (?1, 'plaj_sandcastle', 'done', ?2, ?3, 'plaj_sandcastle_1')",
            rusqlite::params![world, start, end],
        )
        .unwrap();
    }
    let row = plaj::stored_castle(&conn, world).unwrap();
    let castle = plaj::castle_from(row.as_ref(), 10_000).unwrap();
    assert_eq!(
        (castle.copy, castle.at, castle.ran_ms, castle.loop_ms),
        ("plaj_sandcastle_1", 2_700_000, 700_000, 690_000),
        "the last build"
    );
    assert_eq!(plaj::castle_from(row.as_ref(), 800_000), None, "a build that never reached the sand left none");
}
