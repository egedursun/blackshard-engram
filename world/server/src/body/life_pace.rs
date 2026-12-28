use super::*;
use crate::body::chores::Errand;
use crate::body::{Actor, Settings, Step, Target};
use crate::drunk::{slowed, Drunk};
use crate::protocol::{ActorMove, AnimationStop, DockMoveKind, WalkMode};
use crate::rules::{stride_ms, RULES};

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

fn run(st: &mut Stage, from: i64, to: i64, out: &mut Out) {
    let mut t = from;
    while t < to {
        st.life_tick(&tick(t), out);
        t += 1_000;
    }
    st.life_tick(&tick(to), out);
}

fn ask(st: &mut Stage, name: &str, now: i64, out: &mut Out) -> Outcome {
    let asked = [Request {
        kind: life::kind(name).unwrap(),
        variant: None,
        minutes: None,
        book: None,
        wear: None,
        game: None,
        watch: None,
        place: None,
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

fn pace(st: &mut Stage, mms: u64, now: i64) -> Out {
    let settings = Settings { speed_mms: mms, ..st.settings };
    let mut out = Out::default();
    st.set_settings(settings, now, &mut out);
    out
}

fn moves(out: &Out, aid: &str) -> Vec<ActorMove> {
    out.events
        .iter()
        .filter_map(|e| match e {
            ServerEvent::ActorMove(m) if m.actor == aid => Some(m.clone()),
            _ => None,
        })
        .collect()
}

fn end_of(st: &Stage, aid: &str) -> i64 {
    let w = st.actors[aid].walk.as_ref().expect("walking");
    w.start + w.duration
}

fn arrive_of(st: &Stage) -> i64 {
    match st.life.running.as_ref().map(|a| a.phase) {
        Some(Phase::Walking { arrive }) => arrive,
        other => panic!("not walking: {other:?}"),
    }
}

fn near(a: Point, b: Point) -> bool {
    distance(a, b) < 1e-6
}

const SPEEDS: [u64; 3] = [RULES.walk_speed_min_mms, 3_000, RULES.walk_speed_max_mms];

#[test]
fn a_speed_change_mid_stride_walks_the_rest_of_the_path_from_where_the_engram_is_at_the_new_speed_drunk_slowing_on_top() {
    let path = vec![Point { x: 22.0, y: 10.0 }, Point { x: 22.0, y: 16.0 }, Point { x: 26.0, y: 16.0 }];
    for to in SPEEDS {
        for level in [0, 2] {
            let mut st = Stage::new(RULES, Settings::defaults(&RULES));
            st.life.drunk = Drunk { level, since: 0 };
            let a = st.actors.get_mut(AGENT).unwrap();
            a.at = path[0];
            a.facing = Some(0.0);
            let old = st.walk(AGENT, path.clone(), 0, &mut Out::default());
            let mid = old * 2 / 5;
            let here = st.actors[AGENT].position(mid);
            let out = pace(&mut st, to, mid);
            let [m] = moves(&out, AGENT).try_into().expect("one retimed walk");
            assert_eq!((m.start, m.hold_ms, m.teleport), (mid, 0, false), "{to} mm/s level {level}");
            assert!(
                near(m.path[0], here) && near(*m.path.last().unwrap(), path[2]),
                "{to} mm/s: from the engram on to the same end"
            );
            let travelled = length(&path) * mid as f64 / old as f64;
            assert!((length(&m.path) - (length(&path) - travelled)).abs() < 1e-6, "{to} mm/s: only what is left");
            let want = st.scaled(stride_ms(length(&m.path), slowed(to, level)));
            assert_eq!(m.duration_ms, want, "{to} mm/s level {level}: the rest at the new speed, slowed for the drink");
            assert_eq!(end_of(&st, AGENT), mid + want);
            assert!(near(st.actors[AGENT].position(mid), here), "the body does not jump");
            assert_eq!(st.actors[AGENT].at, path[2]);
        }
    }
}

#[test]
fn a_walk_still_in_its_hold_keeps_the_hold_and_its_turn_and_only_the_stride_changes() {
    let path = vec![Point { x: 22.0, y: 16.0 }, Point { x: 22.0, y: 10.0 }];
    let mut st = Stage::new(RULES, Settings::defaults(&RULES));
    let a = st.actors.get_mut(AGENT).unwrap();
    a.at = path[0];
    a.facing = Some(0.0);
    a.stopped_until = 800;
    let mut out = Out::default();
    let old = st.walk(AGENT, path.clone(), 0, &mut out);
    let turn = st.scaled(RULES.turn_allow_ms as i64);
    assert_eq!(old, 800 + st.stride_ms(&path) + turn);
    let out = pace(&mut st, RULES.walk_speed_max_mms, 300);
    let [m] = moves(&out, AGENT).try_into().expect("one retimed walk");
    assert_eq!((m.start, m.hold_ms, m.path.clone()), (300, 500, path.clone()));
    assert_eq!(m.duration_ms, 500 + st.stride_ms(&path) + turn);
    assert!(end_of(&st, AGENT) < old);
}

#[test]
fn the_same_speed_or_a_teleport_retimes_nothing() {
    let path = vec![Point { x: 22.0, y: 10.0 }, Point { x: 22.0, y: 16.0 }];
    let mut st = Stage::new(RULES, Settings::defaults(&RULES));
    st.actors.get_mut(AGENT).unwrap().at = path[0];
    let old = st.walk(AGENT, path.clone(), 0, &mut Out::default());
    let mut out = Out::default();
    st.set_settings(Settings { copies: 1, ..st.settings }, old / 2, &mut out);
    assert!(moves(&out, AGENT).is_empty() && out.kicks.is_empty());
    assert_eq!(end_of(&st, AGENT), old);
    let mut st = Stage::new(
        RULES,
        Settings {
            walk_mode: WalkMode::Teleport,
            ..Settings::defaults(&RULES)
        },
    );
    let old = st.walk(AGENT, path, 0, &mut Out::default());
    assert!(moves(&pace(&mut st, 4_000, old / 2), AGENT).is_empty());
    assert_eq!(end_of(&st, AGENT), old);
}

fn value_at(st: &Stage, kind: Kind, at: i64) -> f64 {
    match kind.class {
        Class::Need(n) => st.life_values(at)[n],
        Class::Leisure | Class::Chore => 0.0,
    }
}

#[test]
fn an_activity_starts_at_the_new_arrival_never_at_the_old_one_and_its_length_does_not_change() {
    let coffee = life::kind("coffee").unwrap();
    for to in [RULES.walk_speed_min_mms, RULES.walk_speed_max_mms] {
        let mut st = stage();
        st.actors.get_mut(AGENT).unwrap().at = Point { x: 30.0, y: 3.0 };
        let mut out = Out::default();
        ask(&mut st, "coffee", 1_000, &mut out);
        let old = arrive_of(&st);
        let planned = st.life.running.as_ref().unwrap().planned_ms;
        let out = pace(&mut st, to, (1_000 + old) / 2);
        let new = arrive_of(&st);
        assert_eq!(new, end_of(&st, AGENT), "{to} mm/s: the activity waits for the body");
        assert_ne!(new, old);
        let told = out
            .events
            .iter()
            .find_map(|e| match e {
                ServerEvent::ActivityState(v) if v.status == LifeStatus::Walking => Some(v.clone()),
                _ => None,
            })
            .expect("the screen hears the new end");
        assert_eq!(told.ends_at, Some(new + st.duration_from(coffee, planned, value_at(&st, coffee, new))));
        let mut out = Out::default();
        st.life_tick(&tick(new.min(old) + if new < old { -1 } else { 0 }), &mut out);
        assert!(
            matches!(st.life.running.as_ref().unwrap().phase, Phase::Walking { .. }),
            "{to} mm/s: nothing starts at the old time"
        );
        st.life_tick(&tick(new), &mut out);
        let act = st.life.running.as_ref().unwrap();
        let Phase::Running { start, end } = act.phase else {
            panic!("{to} mm/s: running")
        };
        assert_eq!(start, new, "{to} mm/s: begins on arrival");
        assert_eq!(end - start, st.duration_from(coffee, planned, act.begin_value), "{to} mm/s: the usual length");
    }
}

fn drink_running() -> (Stage, i64) {
    let mut st = stage();
    let mut out = Out::default();
    let Class::Need(need) = life::kind("drink").unwrap().class else {
        panic!("a drink meets a need")
    };
    st.life_set_need(need, 20.0, 500, &mut out);
    ask(&mut st, "drink", 1_000, &mut out);
    let arrive = arrive_of(&st);
    run(&mut st, 1_000, arrive, &mut out);
    (st, arrive)
}

#[test]
fn a_speed_change_leaves_a_running_activitys_length_and_need_gain_unchanged() {
    let (mut st, arrive) = drink_running();
    let (mut twin, _) = drink_running();
    assert_eq!(st.life_values(arrive), twin.life_values(arrive));
    let before = st.life.running.as_ref().unwrap().phase;
    let Phase::Running { end, .. } = before else { panic!("running") };
    let at = arrive + 2_000;
    pace(&mut st, RULES.walk_speed_max_mms, at);
    assert_eq!(st.life.running.as_ref().unwrap().phase, before, "the same start and end");
    for t in [at, (at + end) / 2, end - 1] {
        assert_eq!(st.life_values(t), twin.life_values(t), "the needs move at the same rate at {t}");
    }
    let (mut a, mut b) = (Out::default(), Out::default());
    st.life_tick(&tick(end), &mut a);
    twin.life_tick(&tick(end), &mut b);
    let gained = |out: &Out| {
        out.life.iter().find_map(|w| match w {
            LifeWrite::Row(r) if r.status == LifeStatus::Done => Some(r.gained),
            _ => None,
        })
    };
    assert!(gained(&a).flatten().is_some_and(|g| g > 0.0));
    assert_eq!(gained(&a), gained(&b), "the same need gain");
}

#[test]
fn an_idle_beat_walk_settles_at_the_new_arrival() {
    let mut st = stage();
    let from = st.actors[AGENT].position(1_000);
    let to = Point { x: from.x, y: from.y + 3.0 };
    let path = st.route(from, to);
    let mut out = Out::default();
    st.beat_walk(path, 1_000, &mut out);
    let old = st.life.settle_at.unwrap();
    pace(&mut st, RULES.walk_speed_min_mms, 1_200);
    let new = end_of(&st, AGENT);
    assert!(new > old);
    assert_eq!((st.life.settle_at, st.life.moved_at, st.life.spot_at), (Some(new), new, new));
}

#[test]
fn closing_the_world_mid_walk_moves_the_capsule_entry_to_the_new_arrival() {
    let mut st = stage();
    st.actors.get_mut(AGENT).unwrap().at = Point { x: 30.0, y: 3.0 };
    let mut out = Out::default();
    st.life_close(1_000, 1_000, true, &mut out);
    let old = end_of(&st, AGENT);
    assert_eq!(st.actors[AGENT].playing.as_ref().map(|p| (p.id.as_str(), p.start)), Some((CRYO_IN, old)));
    let at = (1_000 + old) / 2;
    let out = pace(&mut st, RULES.walk_speed_max_mms, at);
    let new = end_of(&st, AGENT);
    assert!(new < old);
    assert_eq!(st.actors[AGENT].playing.as_ref().map(|p| (p.id.as_str(), p.start)), Some((CRYO_IN, new)));
    let stop = out
        .events
        .iter()
        .position(|e| matches!(e, ServerEvent::AnimationStop(AnimationStop { animation, at: t, .. }) if animation == CRYO_IN && *t == at));
    let start = out
        .events
        .iter()
        .position(|e| matches!(e, ServerEvent::AnimationStart(s) if s.animation == CRYO_IN && s.start == new));
    assert!(stop.is_some() && start > stop, "the screen drops the old capsule entry and hears the new one");
}

#[test]
fn a_tool_step_walking_to_its_item_finishes_at_the_new_arrival() {
    let mut st = Stage::new(RULES, Settings::defaults(&RULES));
    st.actors.get_mut(AGENT).unwrap().steps.push_back(Step {
        job: "j1".into(),
        call_id: "c1".into(),
        seq: 0,
        target: Target::Item {
            kind: "orb_cabinet",
            anim: crate::anims::THINK.into(),
        },
        reply: None,
        phase: crate::body::Phase::Waiting,
        timed: false,
    });
    let mut out = Out::default();
    let Next::Sleep(old, _) = st.advance(AGENT, 0, true, &mut out) else {
        panic!("walks to the cabinet")
    };
    pace(&mut st, RULES.walk_speed_min_mms, old / 3);
    let new = end_of(&st, AGENT);
    assert!(new > old);
    let Next::Sleep(at, _) = st.advance(AGENT, old, true, &mut Out::default()) else {
        panic!("still walking at the old arrival")
    };
    assert_eq!(at, new);
    assert_eq!(st.actors[AGENT].steps.len(), 1);
    st.advance(AGENT, new, true, &mut Out::default());
    assert!(st.actors[AGENT].steps.is_empty(), "the tool starts on arrival");
}

#[test]
fn a_chore_robot_walking_to_its_chore_starts_work_at_the_new_arrival_and_the_dock_exit_keeps_the_new_speed() {
    for to in [RULES.walk_speed_min_mms, RULES.walk_speed_max_mms] {
        let mut st = stage();
        let mut out = Out::default();
        let aid = st.robot_chore(life::kind("sweep").unwrap(), 1_000, true, &mut out).expect("a robot goes");
        let leave = st.actors[&aid].leave_at;
        let old = end_of(&st, &aid);
        let at = (leave + old) / 2;
        pace(&mut st, to, at);
        let new = end_of(&st, &aid);
        assert_ne!(new, old, "{to} mm/s");
        let Errand::Walking { arrive } = st.life.errands[0].phase else {
            panic!("walking")
        };
        assert_eq!(arrive, new, "{to} mm/s: the errand waits for the robot");
        let mut out = Out::default();
        st.errands_tick(new.min(old) + if new < old { -1 } else { 0 }, true, &mut out);
        assert!(
            matches!(st.life.errands[0].phase, Errand::Walking { .. }),
            "{to} mm/s: nothing starts at the old time"
        );
        st.errands_tick(new, true, &mut out);
        assert!(matches!(st.life.errands[0].phase, Errand::Working { start, .. } if start == new), "{to} mm/s");
    }
}

#[test]
fn a_robot_retimed_on_its_way_out_of_the_dock_keeps_its_start_and_walks_at_the_new_speed() {
    let mut st = stage();
    let mut out = Out::default();
    let aid = st.robot_chore(life::kind("sweep").unwrap(), 1_000, true, &mut out).expect("a robot goes");
    let leave = st.actors[&aid].leave_at;
    let w = st.actors[&aid].walk.clone().unwrap();
    assert_eq!(w.start, leave);
    let out = pace(&mut st, RULES.walk_speed_max_mms, 1_100);
    let [m] = moves(&out, &aid).try_into().expect("one retimed walk");
    assert_eq!(
        (m.start, m.hold_ms, m.path.clone()),
        (leave, w.hold, w.path.clone()),
        "the walk still begins when the robot is out"
    );
    assert_eq!(m.duration_ms, w.hold + st.stride_ms(&w.path) + w.turn);
    assert_eq!(st.actors[&aid].leave_at, leave);
    let Errand::Walking { arrive } = st.life.errands[0].phase else {
        panic!("walking")
    };
    assert_eq!(arrive, leave + m.duration_ms);
}

#[test]
fn a_robot_walking_home_settles_into_its_dock_at_the_new_arrival() {
    let mut st = stage();
    let mut out = Out::default();
    let aid = st.robot_chore(life::kind("sweep").unwrap(), 1_000, true, &mut out).expect("a robot goes");
    let leave = st.actors[&aid].leave_at;
    let t = end_of(&st, &aid) + 10;
    st.robot_home(&aid, false, true, t, &mut out);
    let d = st.actors[&aid].dock.unwrap();
    let old = end_of(&st, &aid);
    let back = st.actors[&aid].back.unwrap();
    assert!(back >= old && leave < t);
    let out = pace(&mut st, RULES.walk_speed_min_mms, (t + old) / 2);
    let new = end_of(&st, &aid);
    let shift = new - old;
    assert!(shift > 0);
    assert_eq!(st.actors[&aid].back, Some(back + shift));
    assert_eq!((st.docks[d].ready_at, st.docks[d].free_at), (back + shift, back + shift));
    let told = out
        .events
        .iter()
        .find_map(|e| match e {
            ServerEvent::RobotState(r) if r.index == d => Some(r.clone()),
            _ => None,
        })
        .expect("the dock is told again");
    let settle = told
        .moves
        .iter()
        .find(|m| m.kind == DockMoveKind::Settle && m.actor.as_deref() == Some(aid.as_str()))
        .unwrap();
    assert_eq!(settle.start, back + shift);
    assert!(matches!(st.robot_back(&aid, back, &mut Out::default()), Some(Next::Sleep(at, _)) if at == back + shift));
}

#[test]
fn a_duel_starts_once_both_retimed_walkers_are_at_the_table() {
    for to in [RULES.walk_speed_min_mms, RULES.walk_speed_max_mms] {
        let kind = crate::rules::games::DUELS[0];
        let mut st = stage();
        let mut out = Out::default();
        ask(&mut st, kind, 1_000, &mut out);
        let aid = st.life.opponent.clone().expect("an opponent comes out");
        assert_eq!(st.life.running.as_ref().unwrap().variant, Some(crate::rules::games::DUEL));
        let old = arrive_of(&st);
        let at = st.actors[&aid].leave_at + 100;
        assert!(at < end_of(&st, AGENT).min(end_of(&st, &aid)), "both still walking");
        pace(&mut st, to, at);
        let new = arrive_of(&st);
        assert_eq!(new, end_of(&st, AGENT).max(end_of(&st, &aid)), "{to} mm/s");
        assert_ne!(new, old);
        let mut out = Out::default();
        run(&mut st, at, new - 1, &mut out);
        assert!(
            matches!(st.life.running.as_ref().unwrap().phase, Phase::Walking { .. }),
            "{to} mm/s: not before both are there"
        );
        st.life_tick(&tick(new), &mut out);
        let both: Vec<i64> = out
            .events
            .iter()
            .filter_map(|e| match e {
                ServerEvent::AnimationStart(s) if s.animation.starts_with(kind) => Some(s.start),
                _ => None,
            })
            .collect();
        assert_eq!(both, [new, new], "{to} mm/s: one instant for both");
    }
}

#[test]
fn robots_walk_at_the_new_speed_and_never_the_drunk_one() {
    let path = vec![Point { x: 22.0, y: 10.0 }, Point { x: 22.0, y: 16.0 }];
    let mut st = Stage::new(RULES, Settings::defaults(&RULES));
    st.life.drunk = Drunk { level: 3, since: 0 };
    let mut robot = Actor::new(true, path[0]);
    robot.facing = Some(0.0);
    st.actors.insert("robot:r".into(), robot);
    let old = st.walk("robot:r", path.clone(), 0, &mut Out::default());
    let out = pace(&mut st, 3_000, old / 2);
    let [m] = moves(&out, "robot:r").try_into().expect("one retimed walk");
    assert_eq!(m.duration_ms, st.scaled(stride_ms(length(&m.path), 3_000)));
    assert!(out.kicks.contains(&"robot:r".to_string()));
}
