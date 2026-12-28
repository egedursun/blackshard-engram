use super::*;
use crate::body::{Actor, Settings};
use crate::drunk::{slowed, step_ms, Drunk};
use crate::rules::{ALCOHOL_KINDS, DRUNK_TOP, RULES};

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
        hold: false,
        visible: false,
        alive: true,
        holder: Some("j1"),
        running_jobs: &[],
        offset_ms: 0,
    }
}

fn ask(st: &mut Stage, name: &str, minutes: Option<u64>, now: i64) -> Outcome {
    let asked = [Request {
        kind: life::kind(name).unwrap(),
        variant: None,
        minutes,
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
        hold: false,
    };
    st.life_request(&ask, now, &mut Out::default()).0.remove(0)
}

fn run(st: &mut Stage, from: i64, to: i64) {
    let mut t = from;
    while t <= to {
        st.life_tick(&tick(t), &mut Out::default());
        t += 1_000;
    }
}

fn drink(st: &mut Stage, kind: &str, at: i64) -> i64 {
    live(st, kind, None, at)
}

fn live(st: &mut Stage, kind: &str, minutes: Option<u64>, at: i64) -> i64 {
    ask(st, kind, minutes, at);
    let mut t = at;
    while st.life.running.is_some() || !st.life.queue.is_empty() {
        assert!(t < at + 30 * MIN, "{kind} ends");
        t += 1_000;
        st.life_tick(&tick(t), &mut Out::default());
    }
    if crate::drunk::is_alcohol(kind) {
        st.life.drunk.since
    } else {
        t
    }
}

fn moved(out: &Out) -> i64 {
    out.events
        .iter()
        .find_map(|e| match e {
            ServerEvent::ActorMove(m) => Some(m.duration_ms - m.hold_ms),
            _ => None,
        })
        .unwrap()
}

#[test]
fn one_two_and_three_wines_make_the_three_levels_and_each_steps_down_fifteen_minutes_after_the_last() {
    let mut st = stage();
    assert_eq!(st.drunk_level(0), 0);
    let mut t = 0;
    let mut ends = Vec::new();
    for (before, want) in [(0, 1), (1, 2), (2, 3), (3, 3)] {
        let end = drink(&mut st, "wine", t);
        assert_eq!(st.drunk_level(end), want);
        let drinking = st.life.drunk.since;
        assert_eq!(
            Drunk::of_drinks(&ends, &RULES).level_at(end - 1, &RULES),
            before,
            "the glass counts once it is finished"
        );
        ends.push(drinking);
        t = end + 10_000;
    }
    let last = *ends.last().unwrap();
    assert_eq!(st.life.drunk, Drunk { level: DRUNK_TOP, since: last });
    let at = |m: i64| st.drunk_level(last + m);
    assert_eq!([at(15 * MIN - 1), at(15 * MIN), at(30 * MIN), at(45 * MIN - 1), at(45 * MIN)], [3, 2, 1, 1, 0]);
}

#[test]
fn a_drink_past_three_holds_zil_zurna_fifteen_more_minutes_from_its_own_end() {
    let mut st = stage();
    let mut t = 0;
    for _ in 0..3 {
        t = drink(&mut st, "wine", t) + 1_000;
    }
    let third = st.life.drunk.since;
    let fourth = drink(&mut st, "wine", third + 10 * MIN);
    assert_eq!(st.drunk_level(third + 15 * MIN), 3, "the third glass alone would have stepped down here");
    assert_eq!(st.drunk_level(fourth + 15 * MIN - 1), 3);
    assert_eq!(st.drunk_level(fourth + 15 * MIN), 2);
}

#[test]
fn sleep_ages_the_level_and_a_closed_world_keeps_it_where_it_was() {
    let mut st = stage();
    let mut t = 0;
    for _ in 0..3 {
        t = drink(&mut st, "wine", t) + 1_000;
    }
    let last = st.life.drunk.since;
    st.life_set_need(2, 40.0, t, &mut Out::default());
    let woke = live(&mut st, "sleep", Some(10), t);
    assert!(woke > t + 10 * MIN - 2_000 && woke < last + 15 * MIN, "{t} {woke}");
    assert_eq!(st.drunk_level(woke + 1_000), 3, "ten minutes of sleep leave zil zurna");
    let shut = woke + 2_000;
    let mut closed = tick(shut);
    closed.open = false;
    st.life_tick(&closed, &mut Out::default());
    assert!(!st.life.open);
    let mut later = tick(shut + 60 * MIN);
    later.open = false;
    let mut out = Out::default();
    st.life_tick(&later, &mut out);
    let back = shut + 60 * MIN + 1_000;
    st.life_tick(&tick(back), &mut out);
    assert!(st.life.open);
    let span = back - shut;
    assert_eq!(st.drunk_level(back), 3, "a closed hour leaves the level where it was");
    assert!(out.life.contains(&LifeWrite::Drunk(st.life.drunk)), "and the moved level is stored");
    assert_eq!(st.drunk_level(last + 15 * MIN + span - 1), 3);
    assert_eq!(st.drunk_level(last + 15 * MIN + span), 2, "open time wears it off again");
    assert_eq!(st.drunk_level(last + 45 * MIN + span), 0);
}

#[test]
fn a_glass_cut_while_drinking_counts_one_cut_on_the_way_does_not_and_nothing_else_counts() {
    let mut st = stage();
    let mut out = Out::default();
    let o = ask(&mut st, "wine", None, 0);
    let end = o.expected_end.unwrap();
    run(&mut st, 0, end / 2);
    assert!(matches!(st.life.running.as_ref().map(|a| a.phase), Some(Phase::Running { .. })));
    st.life_cut(end / 2, Some("j2"), Reason::Cut, &mut out);
    assert_eq!(st.drunk_level(end / 2), 1);
    let mut hold = stage();
    hold.actors.get_mut(AGENT).unwrap().at = Point { x: 30.0, y: 3.0 };
    let asked = [Request {
        kind: life::kind("wine").unwrap(),
        variant: None,
        minutes: None,
        book: None,
        wear: None,
        game: None,
        watch: None,
        place: None,
    }];
    let walking = Ask {
        job: "j1",
        source: "chat",
        embodied: true,
        asked: &asked,
        stop: false,
        now: false,
        holder: Some("j1"),
        hold: true,
    };
    hold.life_request(&walking, 0, &mut out);
    assert!(matches!(hold.life.running.as_ref().map(|a| a.phase), Some(Phase::Walking { .. })));
    hold.life_cut(500, Some("j2"), Reason::Cut, &mut out);
    assert_eq!(hold.drunk_level(500), 0);
    let mut dry = stage();
    let mut t = 0;
    for kind in ["coffee", "snack", "fruit", "read", "drink"] {
        t = drink(&mut dry, kind, t) + 1_000;
    }
    assert_eq!(dry.drunk_level(t), 0);
}

#[test]
fn wine_the_engine_picks_on_its_own_raises_the_level_like_wine_the_clone_asks_for() {
    let mut st = stage();
    let mut act = st.new_act(life::kind("wine").unwrap(), None, None, 0);
    act.engine = true;
    let mut out = Out::default();
    st.life_start(act, 0, false, &mut out);
    let Some(Phase::Running { end, .. }) = st.life.running.as_ref().map(|a| a.phase) else {
        panic!("the wine runs")
    };
    run(&mut st, 0, end + 1_000);
    assert!(st.life.running.is_none());
    let mut asked = stage();
    let at = drink(&mut asked, "wine", 0);
    assert_eq!(asked.drunk_level(at), 1);
    assert_eq!(st.drunk_level(end), asked.drunk_level(at), "the same glass counts the same whoever chose it");
    for kind in ALCOHOL_KINDS {
        assert!(crate::drunk::counts(kind));
    }
}

#[test]
fn a_cigar_the_engine_picks_counts_its_glass_like_a_cigar_the_clone_asks_for() {
    assert!(crate::drunk::is_alcohol("cigar") && crate::drunk::counts("cigar"));
    assert!(!crate::drunk::is_alcohol("cigarette") && !crate::drunk::is_alcohol("tea") && !crate::drunk::is_alcohol("turkish_coffee"));
    let mut st = stage();
    let mut act = st.new_act(life::kind("cigar").unwrap(), None, None, 0);
    act.engine = true;
    let mut out = Out::default();
    st.life_start(act, 0, false, &mut out);
    let Some(Phase::Running { end, .. }) = st.life.running.as_ref().map(|a| a.phase) else {
        panic!("the cigar runs")
    };
    run(&mut st, 0, end + 1_000);
    assert!(st.life.running.is_none());
    let mut asked = stage();
    let at = drink(&mut asked, "cigar", 0);
    assert_eq!(asked.drunk_level(at), 1);
    assert_eq!(st.drunk_level(end), asked.drunk_level(at), "the same cigar counts the same whoever chose it");
}

#[test]
fn the_agents_walk_slows_five_ten_and_fifteen_percent_through_the_shared_walk_timing_and_robots_keep_their_pace() {
    let from = Point { x: 22.0, y: 16.0 };
    let speed = Settings::defaults(&RULES).speed_mms;
    for metres in [0.4, 1.0, 3.0, 6.0] {
        let path = vec![from, Point { x: 22.0, y: 16.0 + metres }];
        let mut sober = 0;
        for level in 0..=DRUNK_TOP + 1 {
            let mut st = Stage::new(RULES, Settings::defaults(&RULES));
            st.life.drunk = Drunk { level, since: 0 };
            let a = st.actors.get_mut(AGENT).unwrap();
            a.at = from;
            a.facing = Some(0.0);
            let mut out = Out::default();
            st.walk(AGENT, path.clone(), 0, &mut out);
            let ms = moved(&out);
            let want = crate::rules::stride_ms(metres, slowed(speed, level));
            assert_eq!(ms, st.scaled(want), "{metres} m at level {level}");
            assert_eq!(ms, st.stride_of(AGENT, &path, 0));
            if level == 0 {
                sober = ms;
            } else {
                assert!(ms > sober, "{metres} m at level {level}");
            }
            let mut robot = Actor::new(true, from);
            robot.facing = Some(0.0);
            st.actors.insert("robot:r".into(), robot);
            let mut out = Out::default();
            st.walk("robot:r", path.clone(), 0, &mut out);
            assert_eq!(moved(&out), st.stride_ms(&path), "a robot at level {level}");
            assert_eq!(moved(&out), sober, "a robot walks at the sober pace");
        }
    }
    let mut st = stage();
    st.life.drunk = Drunk { level: 3, since: 0 };
    let path = vec![from, Point { x: 22.0, y: 22.0 }];
    let step = step_ms(&RULES);
    let at = |st: &Stage, t: i64| st.stride_of(AGENT, &path, t);
    assert_eq!(
        [at(&st, 0), at(&st, step), at(&st, 2 * step), at(&st, 3 * step)],
        [3, 2, 1, 0].map(|l| crate::rules::stride_ms(6.0, slowed(speed, l)))
    );
}

#[test]
fn a_drunk_agent_walks_to_its_pastime_in_the_slowed_time_and_the_estimate_ends_where_the_walk_does() {
    let mut extra = Vec::new();
    for level in 0..=DRUNK_TOP {
        let mut st = stage();
        run(&mut st, 0, 20_000);
        st.life.drunk = Drunk { level, since: 20_000 };
        st.actors.get_mut(AGENT).unwrap().at = Point { x: 30.0, y: 3.0 };
        let coffee = life::kind("coffee").unwrap();
        let asked = [Request {
            kind: coffee,
            variant: None,
            minutes: None,
            book: None,
            wear: None,
            game: None,
            watch: None,
            place: None,
        }];
        let walking = Ask {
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
        let o = st.life_request(&walking, 20_000, &mut out).0.remove(0);
        let act = st.life.running.as_ref().unwrap();
        let Phase::Walking { arrive } = act.phase else {
            panic!("level {level}: the agent walks")
        };
        let m = out
            .events
            .iter()
            .find_map(|e| match e {
                ServerEvent::ActorMove(m) if m.actor == AGENT => Some(m.clone()),
                _ => None,
            })
            .unwrap();
        assert_eq!(arrive, m.start + m.duration_ms, "level {level}");
        let stride = st.scaled(crate::rules::stride_ms(length(&m.path), slowed(st.settings.speed_mms, level)));
        assert_eq!(stride, st.stride_of(AGENT, &m.path, m.start));
        extra.push(m.duration_ms - m.hold_ms - stride);
        assert_eq!(o.expected_end, Some(arrive + st.duration_from(coffee, act.planned_ms, 0.0)), "level {level}");
    }
    assert!(
        extra.iter().all(|e| *e == extra[0] && *e >= 0),
        "only the stride changes with the level: {extra:?}"
    );
}

#[test]
fn a_drink_made_at_the_bar_counts_and_the_world_picks_one_when_none_is_named() {
    let mut st = stage();
    let bar = life::kind("bar").unwrap();
    for _ in 0..8 {
        let v = st.random_variant(bar, 0).unwrap();
        assert!(crate::rules::bar::drink_of(v).is_some(), "{v}");
    }
    let asked = [Request {
        kind: bar,
        variant: Some("negroni"),
        minutes: None,
        book: None,
        game: None,
        watch: None,
        place: None,
        wear: None,
    }];
    let ask = Ask {
        job: "j1",
        source: "chat",
        embodied: true,
        asked: &asked,
        stop: false,
        now: false,
        holder: Some("j1"),
        hold: false,
    };
    st.life_request(&ask, 0, &mut Out::default());
    assert_eq!(st.life.running.as_ref().map(|a| a.variant), Some(Some("negroni")));
    let mut t = 0;
    while st.life.running.is_some() || !st.life.queue.is_empty() {
        t += 1_000;
        st.life_tick(&tick(t), &mut Out::default());
    }
    assert_eq!(st.drunk_level(t), 1);
    let unnamed = drink(&mut st, "bar", t + 10_000);
    assert_eq!(st.drunk_level(unnamed), 2);
}
