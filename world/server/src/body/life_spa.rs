use super::facts_follow_body::{ask, run, running, stage, tick, until};
use super::*;
use crate::here::{Doing, RobotDoing};
use crate::rules::spa;
use crate::rules::ROBOT_PREFIX;

fn robots_out(st: &Stage) -> usize {
    st.actors.keys().filter(|a| a.starts_with(ROBOT_PREFIX)).count()
}

fn reach(st: &mut Stage, name: &'static str, at: &str) -> i64 {
    assert!(ask(st, name, None, 1_000), "{at}: the engram does not start");
    until(st, 1_000, 180_000, at, |st| running(st).is_some_and(|a| a.kind.name == name))
}

#[test]
fn a_massage_takes_an_idle_robot_to_the_table_and_sends_it_home_after() {
    let mut st = stage();
    let docked = robots_out(&st);
    let t = reach(&mut st, spa::MASSAGE, "massage");
    let act = running(&st).unwrap();
    assert_eq!(act.variant, Some(spa::ROBOT), "an idle robot gives the massage");
    assert_eq!(act.copy.map(|c| c.item.as_str()), Some(spa::TABLE));
    let table = act.copy.unwrap();
    let aid = st.life.opponent.clone().expect("the robot is out");
    let playing = st.actors.get(&aid).and_then(|a| a.playing.as_ref()).map(|p| p.id.clone());
    assert_eq!(playing.as_deref(), Some(spa::ROBOT_MOVE));
    let alt = point(table.alt.as_ref().unwrap().stand);
    assert!(
        crate::path::distance(st.actors[&aid].position(t), alt) < 1e-6,
        "the robot stands at the table's side"
    );
    let seen = st.seen(t);
    assert_eq!(seen.doing, Doing::Life(spa::MASSAGE));
    assert!(
        seen.robots.iter().any(|r| r.doing == RobotDoing::Playing(table.id.as_str())),
        "the robot is seen giving the massage"
    );
    let end = until(&mut st, t, 3_600_000, "massage", |st| st.life.running.is_none());
    assert!(st.life.opponent.is_none(), "the robot is released when the massage ends");
    assert!(st.actors.get(&aid).is_none_or(|a| a.back.is_some()), "the robot heads back to its bay");
    run(&mut st, end, end + 60_000, "massage, after");
    assert!(robots_out(&st) <= docked + 1);
}

#[test]
fn with_no_idle_robot_the_massage_chair_is_used_and_no_robot_leaves_its_bay() {
    for (case, busy) in [("robots out", false), ("robots not ready", true)] {
        let mut st = stage();
        for d in st.docks.iter_mut() {
            if busy {
                d.ready_at = i64::MAX / 4;
            } else {
                d.occupied = false;
            }
        }
        let before = robots_out(&st);
        let t = reach(&mut st, spa::MASSAGE, case);
        let act = running(&st).unwrap();
        assert_eq!(act.variant, Some(spa::CHAIR), "{case}");
        assert_eq!(act.copy.map(|c| c.item.as_str()), Some(spa::CHAIR_SEAT), "{case}");
        assert!(st.life.opponent.is_none(), "{case}: no robot is taken");
        assert_eq!(robots_out(&st), before, "{case}: no robot leaves");
        assert_eq!(st.seen(t).doing, Doing::Life(spa::CHAIR_MOVE), "{case}");
        let played = st.actors.get(AGENT).and_then(|a| a.playing.as_ref()).map(|p| p.id.clone());
        assert_eq!(played.as_deref(), Some(spa::CHAIR_MOVE), "{case}");
    }
}

#[test]
fn every_spa_pastime_is_leisure_at_its_spa_item_and_fills_no_need() {
    for name in spa::KINDS {
        let kind = life::kind(name).unwrap();
        assert_eq!(kind.class, Class::Leisure, "{name}");
        assert_eq!(life::affects(name), crate::rules::NONE_AFFECTED, "{name}");
        assert!(life::gain_ms(name, &RULES).is_none(), "{name} gains no need");
        let (lo, hi) = life::span_ms(name).unwrap();
        let (_, a, b) = spa::SPANS_MIN.iter().find(|(k, _, _)| *k == name).unwrap();
        assert_eq!((lo, hi), (a * 60_000, b * 60_000), "{name}");
        let mut st = stage();
        for need in ["hygiene", "movement"] {
            st.life_set_need(needs::index(need).unwrap(), 30.0, 0, &mut Out::default());
        }
        let t = reach(&mut st, name, name);
        let act = running(&st).unwrap();
        assert_eq!(act.copy.map(|c| c.room.as_str()), Some(spa::ROOM), "{name}");
        let start = st.life_values(t);
        let end = until(&mut st, t, 3_600_000, name, |st| st.life.running.is_none());
        let after = st.life_values(end);
        for need in ["hygiene", "movement"] {
            let n = needs::index(need).unwrap();
            assert!(after[n] <= start[n] + 1e-9, "{name} fills {need}: {} -> {}", start[n], after[n]);
        }
        st.life_tick(&tick(end + STEP_AFTER), &mut Out::default());
    }
}

const STEP_AFTER: i64 = 500;

#[test]
fn a_cut_spa_pastime_waits_for_the_whole_walk_out_the_screen_plays() {
    for name in spa::KINDS {
        let mut st = stage();
        reach(&mut st, name, name);
        let act = running(&st).unwrap().clone();
        let anim = life::act_anim(act.kind.name, act.variant, act.copy);
        assert!(anims::walks_out(&anim), "{name}: {anim} walks out on the screen");
        assert!(crate::cinema::walks_out(&anim), "{name}: a stopped {anim} keeps its whole exit");
        let exit = st.scaled(st.act_exit_ms(&act));
        assert!(exit > st.scaled(st.rules.exit_cut_ms as i64), "{name}: the exit is longer than a quick cut");
        assert_eq!(
            st.exit_of(&act, true),
            exit,
            "{name}: a cut reserves the whole exit, so the next walk is not squeezed"
        );
        assert_eq!(st.exit_of(&act, false), exit, "{name}");
    }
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
            assert!(ask(st, next, None, t), "{anim}: {next} is not taken after the stop");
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

#[test]
fn the_walk_after_a_spa_pastime_waits_for_the_clip_to_finish_so_nothing_plays_fast() {
    for name in spa::KINDS {
        for cut in [false, true] {
            let mut st = stage();
            let t = reach(&mut st, name, name);
            let act = running(&st).unwrap().clone();
            let anim = life::act_anim(act.kind.name, act.variant, act.copy);
            let exit = st.scaled(st.act_exit_ms(&act));
            let next = if name == spa::STEAM { spa::SAUNA } else { spa::STEAM };
            let (stopped, walk) = next_walk_after_stop(&mut st, &anim, t, cut.then_some(t + 20_000), next);
            assert!(
                walk >= stopped + exit,
                "{name} (cut {cut}): the walk starts at {walk}, before the {exit} ms walk out from {stopped} ends"
            );
        }
    }
}

#[test]
fn spa_walks_inside_a_clip_follow_the_walk_speed_setting_at_the_slowest_default_and_fastest_speeds() {
    let ms = |v: f64| (v * 1000.0).round() as i64;
    for name in spa::KINDS {
        let mut probe = stage();
        reach(&mut probe, name, name);
        let act = running(&probe).unwrap().clone();
        let anim = life::act_anim(act.kind.name, act.variant, act.copy);
        let table = anims::get(&anim).unwrap();
        if table.legs.is_empty() {
            continue;
        }
        assert_eq!(table.paced.len(), 3, "{anim} has paced rows at the slowest, default and fastest speeds");
        for row in &table.paced {
            let p = anims::paced(&anim, row.walk_mms).unwrap();
            assert_eq!(
                (p.enter_ms, p.exit_ms),
                (ms(row.enter), ms(row.exit)),
                "{anim} at {} mm/s matches the screen",
                row.walk_mms
            );
        }
        let walks = table.legs.iter().any(|l| l.kind == anims::WALK_LEG);
        let slow = anims::paced(&anim, RULES.walk_speed_min_mms).unwrap();
        let base = anims::paced(&anim, RULES.walk_speed_mms).unwrap();
        assert_eq!(
            (base.enter_ms, base.exit_ms),
            (ms(table.enter.unwrap_or(0.0)), ms(table.exit.unwrap_or(0.0))),
            "{anim} at the default speed is the table's own timing"
        );
        if walks {
            assert!(
                slow.enter_ms > base.enter_ms && slow.exit_ms > base.exit_ms,
                "{anim}: a slower walk speed lengthens only its walks"
            );
        }
        for speed in [RULES.walk_speed_min_mms, RULES.walk_speed_mms, RULES.walk_speed_max_mms] {
            let mut st = stage();
            st.settings.speed_mms = speed;
            reach(&mut st, name, name);
            let act = running(&st).unwrap().clone();
            assert_eq!(
                act.walk_mms,
                Some(speed),
                "{name} at {speed}: the activity keeps the speed it sends to the screen"
            );
            let p = anims::paced(&anim, speed).unwrap();
            assert_eq!(
                st.exit_of(&act, true),
                st.scaled(p.exit_ms),
                "{name} at {speed}: a cut keeps the paced walk out"
            );
            assert_eq!(st.exit_of(&act, false), st.scaled(p.exit_ms), "{name} at {speed}");
        }
    }
}

fn dry_look(body: crate::protocol::Physique) -> crate::wardrobe::Look {
    let mut look = crate::wardrobe::legacy(body);
    look.body = Some(body);
    look
}

fn wet_look(dry: &crate::wardrobe::Look) -> crate::wardrobe::Look {
    crate::swimwear::into_swimwear(dry, &mut |_| 0).expect("swimwear is in the catalogue and drawable")
}

fn worn(st: &mut Stage, out: Out, rows: &mut Vec<crate::activity::LifeRow>) {
    for w in out.life {
        match w {
            LifeWrite::Look(l) => st.life.look = Some(*l),
            LifeWrite::Row(r) => rows.push(*r),
            _ => {}
        }
    }
}

fn wear_tick(st: &mut Stage, t: i64, rows: &mut Vec<crate::activity::LifeRow>) {
    let mut out = Out::default();
    st.life_tick(&tick(t), &mut out);
    worn(st, out, rows);
}

fn ask_wear(st: &mut Stage, place: &'static str, wear: crate::wardrobe::Dressing, now: i64, rows: &mut Vec<crate::activity::LifeRow>) {
    let asked = [Request {
        kind: life::kind(life::WARDROBE).unwrap(),
        variant: None,
        minutes: None,
        book: None,
        game: None,
        wear: Some(Box::new(wear)),
        watch: None,
        place: Some(place),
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
    st.life_request(&ask, now, &mut out);
    worn(st, out, rows);
}

#[test]
fn the_changing_cabin_is_a_second_wardrobe_place_with_the_same_move_and_timing() {
    let places = life::places(life::WARDROBE);
    assert!(places.contains(&life::WARDROBE) && places.contains(&spa::CABIN), "{places:?}");
    assert!(life::all_places().contains(&spa::CABIN), "the live tool offers the cabin as a place");
    let cabin = life::at_place(life::WARDROBE, None, spa::CABIN);
    let rooms: Vec<&str> = cabin.iter().map(|c| c.room.as_str()).collect();
    assert_eq!(
        rooms,
        vec![spa::ROOM, crate::plaj::ROOM, crate::plaj::ROOM],
        "the spa's cabin and the beach's two"
    );
    for c in &cabin {
        assert_eq!(life::act_anim(life::WARDROBE, None, Some(c)), spa::CABIN_MOVE, "{}", c.id);
    }
    assert!(
        life::default_spots(life::WARDROBE, None).iter().all(|c| c.item == life::WARDROBE),
        "unasked, the engram still dresses at the wardrobe"
    );
    let (a, b) = (anims::get(crate::rules::wardrobe::DRESS_ANIM).unwrap(), anims::get(spa::CABIN_MOVE).unwrap());
    assert_eq!(
        (a.enter, a.cycle, a.exit),
        (b.enter, b.cycle, b.exit),
        "the cabin dresses on the wardrobe's own clock"
    );
}

#[test]
fn dressing_in_the_cabin_and_at_the_wardrobe_ends_in_the_same_look_rows_and_facts() {
    let run = |place: &'static str| {
        let mut st = stage();
        let dry = dry_look(crate::protocol::Physique::Female);
        st.life.look = Some(dry.clone());
        let mut rows = Vec::new();
        ask_wear(&mut st, place, crate::wardrobe::dressing(&dry, &wet_look(&dry)), 1_000, &mut rows);
        let mut t = 1_000;
        while (st.life.running.is_some() || !st.life.queue.is_empty()) && t < 1_800_000 {
            t += 500;
            wear_tick(&mut st, t, &mut rows);
        }
        let done = rows.iter().rev().find(|r| r.status == LifeStatus::Done).cloned().expect("the change is done");
        let mut input: serde_json::Value = serde_json::from_str(&done.input).unwrap();
        input.as_object_mut().unwrap().remove(crate::rules::PLACE_KEY);
        let look = st.life.look.clone().unwrap();
        let span = done.ended_at.unwrap() - done.started_at.unwrap();
        let said = |lang| {
            let d = crate::wardrobe::describe(&look, lang);
            (d.body, d.skin, d.eyes, d.hair, d.beard, d.worn)
        };
        (
            look.clone(),
            said(crate::text::Lang::Tr),
            said(crate::text::Lang::En),
            input,
            done.activity,
            done.item,
            done.result,
            span,
        )
    };
    let (wardrobe, cabin) = (run(life::WARDROBE), run(spa::CABIN));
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
}

fn follow(st: &mut Stage, from: i64, until_ms: i64, seen: &mut Vec<(&'static str, Option<String>, bool)>) -> i64 {
    let mut rows = Vec::new();
    let mut t = from;
    while t < until_ms {
        t += 500;
        wear_tick(st, t, &mut rows);
        let now = running(st).map(|a| {
            (
                a.kind.name,
                a.copy.map(|c| c.item.clone()),
                crate::swimwear::wearing(st.life.look.as_ref().unwrap()),
            )
        });
        if let Some(n) = now {
            if seen.last().map(|s| (s.0, s.1.clone())) != Some((n.0, n.1.clone())) {
                seen.push(n.clone());
            }
            if n.0 == spa::SWIM || n.0 == spa::JACUZZI {
                assert!(n.2, "{}: the swimwear is on for the whole time in the water", n.0);
            }
        }
        if running(st).is_none() && st.life.queue.is_empty() && seen.len() >= 3 && !crate::swimwear::wearing(st.life.look.as_ref().unwrap()) {
            break;
        }
    }
    t
}

#[test]
fn swimming_and_the_jacuzzi_change_into_swimwear_in_the_cabin_and_back_after() {
    for body in [crate::protocol::Physique::Female, crate::protocol::Physique::Male] {
        for kind in spa::WATER {
            let mut st = stage();
            let dry = dry_look(body);
            st.life.look = Some(dry.clone());
            assert!(ask(&mut st, kind, None, 1_000), "{kind}");
            let mut seen = Vec::new();
            follow(&mut st, 1_000, 7_200_000, &mut seen);
            let cabin = Some(spa::CABIN.to_string());
            let kinds: Vec<(&str, Option<String>)> = seen.iter().map(|s| (s.0, s.1.clone())).collect();
            assert_eq!(
                kinds.first(),
                Some(&(life::WARDROBE, cabin.clone())),
                "{body:?} {kind}: it changes in the cabin first: {seen:?}"
            );
            assert_eq!(kinds.get(1).map(|k| k.0), Some(kind), "{body:?} {kind}: {seen:?}");
            assert_eq!(
                kinds.get(2),
                Some(&(life::WARDROBE, cabin)),
                "{body:?} {kind}: and back in the cabin after: {seen:?}"
            );
            assert_eq!(st.life.look.as_ref(), Some(&dry), "{body:?} {kind}: back in the same clothes");
            assert!(st.life.dry.is_none(), "{body:?} {kind}: nothing is left to change back");
        }
    }
}

#[test]
fn a_swim_cut_by_another_pastime_still_changes_back_before_it() {
    let mut st = stage();
    let dry = dry_look(crate::protocol::Physique::Male);
    st.life.look = Some(dry.clone());
    assert!(ask(&mut st, spa::SWIM, None, 1_000));
    let mut rows = Vec::new();
    let mut t = 1_000;
    while running(&st).is_none_or(|a| a.kind.name != spa::SWIM) {
        t += 500;
        wear_tick(&mut st, t, &mut rows);
        assert!(t < 600_000, "the swim starts");
    }
    let asked = [Request {
        kind: life::kind("coffee").unwrap(),
        variant: None,
        minutes: None,
        book: None,
        game: None,
        wear: None,
        watch: None,
        place: None,
    }];
    let ask_now = Ask {
        job: "j2",
        source: "chat",
        embodied: true,
        asked: &asked,
        stop: false,
        now: true,
        holder: Some("j2"),
        hold: true,
    };
    let mut out = Out::default();
    st.life_request(&ask_now, t, &mut out);
    worn(&mut st, out, &mut rows);
    let mut order: Vec<(&str, Option<String>)> = Vec::new();
    while t < 3_600_000 {
        t += 500;
        wear_tick(&mut st, t, &mut rows);
        if let Some(a) = running(&st) {
            let k = (a.kind.name, a.copy.map(|c| c.item.clone()));
            if order.last() != Some(&k) {
                order.push(k);
            }
            if a.kind.name == "coffee" {
                assert!(!crate::swimwear::wearing(st.life.look.as_ref().unwrap()), "the coffee is had in dry clothes");
                break;
            }
        }
    }
    assert_eq!(order.first(), Some(&(life::WARDROBE, Some(spa::CABIN.to_string()))), "{order:?}");
    assert_eq!(st.life.look.as_ref(), Some(&dry));
}

#[test]
fn after_a_restart_the_engram_never_stays_in_swimwear_out_of_the_water() {
    for kept in [true, false] {
        let mut st = stage();
        let dry = dry_look(crate::protocol::Physique::Female);
        st.life.look = Some(wet_look(&dry));
        st.life.dry = kept.then(|| dry.clone());
        let mut out = Out::default();
        st.life_tick(
            &Tick {
                now: 1_000,
                skew: 0,
                open: true,
                hold: false,
                visible: true,
                alive: true,
                holder: None,
                running_jobs: &[],
                offset_ms: 0,
            },
            &mut out,
        );
        let act = st.life.running.as_ref().expect("a change starts at once");
        assert_eq!(act.kind.name, life::WARDROBE);
        assert_eq!(act.copy.map(|c| c.item.as_str()), Some(spa::CABIN));
        let to = &act.wear.as_ref().unwrap().look;
        assert!(!crate::swimwear::wearing(to), "kept {kept}: it changes into dry clothes");
        if kept {
            assert_eq!(to, &dry, "the clothes it wore before");
        }
    }
}
