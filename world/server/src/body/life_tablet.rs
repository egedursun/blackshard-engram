//! The tablet outside the house (TABLET.md, body/tablet.rs): the server's gates for each of the owner's rules.

use std::collections::HashMap;

use super::*;
use crate::body::tablet::{Owner, TABLET, TYPING};
use crate::body::{Reply, Settings};
use crate::protocol::{AnimationStop, BoardView, JobKind};
use crate::rules::RULES;
use crate::tools::{self, Rule};
use serde_json::json;

const STEP: i64 = 100;

fn stage() -> Stage {
    let mut st = Stage::new(RULES, Settings::defaults(&RULES));
    let settings = LifeSettings {
        leisure: false,
        forced_below: 0,
        ..LifeSettings::defaults(&RULES)
    };
    st.life_load(1, Arc::new(AtomicI64::new(0)), settings, None, 0);
    st.life_tick(&tick(0, None), &mut Out::default());
    st
}

fn tick(now: i64, holder: Option<&'static str>) -> Tick<'static> {
    Tick {
        now,
        skew: 0,
        open: true,
        hold: true,
        visible: true,
        alive: true,
        holder,
        running_jobs: &[],
        offset_ms: 0,
    }
}

fn stand_of(id: &str) -> Point {
    point(house().item(id).unwrap_or_else(|| panic!("{id} is in the layout")).stand)
}

fn place_at(st: &mut Stage, p: Point) {
    let a = st.actors.get_mut(AGENT).unwrap();
    a.at = p;
    a.walk = None;
}

/// On the station's road just past the airlock's outer door.
fn on_road() -> Point {
    let o = house().outdoor.airlock.outer;
    Point {
        x: (o[0] + o[2]) / 2.0,
        y: o[1] - 1.5,
    }
}

/// Inside the airlock, between its doors: home for the tools.
fn in_airlock() -> Point {
    let b = house().outdoor.airlock.bridge;
    Point {
        x: (b[0] + b[2]) / 2.0,
        y: (b[1] + b[3]) / 2.0,
    }
}

fn ask(st: &mut Stage, job: &str, kind: &str, variant: Option<&'static str>, place: Option<&'static str>, now: i64, out: &mut Out) {
    if let Some(Class::Need(n)) = life::kind(kind).map(|k| k.class) {
        st.life_set_need(n, 5.0, now, &mut Out::default());
    }
    let asked = [Request {
        kind: life::kind(kind).unwrap(),
        variant,
        minutes: Some(30),
        book: None,
        game: None,
        wear: None,
        watch: None,
        place,
    }];
    let ask = Ask {
        job,
        source: "chat",
        embodied: true,
        asked: &asked,
        stop: false,
        now: false,
        holder: Some(job),
        hold: true,
    };
    st.life_request(&ask, now, out);
}

/// Life ticks and the engram's driver every 100 ms, the tool calls answered as the app answers them.
fn drive(st: &mut Stage, from: i64, to: i64, holder: Option<&'static str>, out: &mut Out) -> i64 {
    let mut t = from;
    while t <= to {
        let seen = out.events.len();
        st.life_tick(&tick(t, holder), out);
        st.advance(AGENT, t, true, out);
        // What `with_stage` does before it sends a batch: the stage keeps each actor's play as the screen got it.
        st.remember(&out.events[seen..]);
        for (tx, r) in out.replies.drain(..) {
            let _ = tx.send(r);
        }
        t += STEP;
    }
    to
}

fn until(st: &mut Stage, from: i64, holder: Option<&'static str>, out: &mut Out, done: impl Fn(&Stage) -> bool) -> i64 {
    let mut t = from;
    while !done(st) {
        t += STEP;
        assert!(t < from + 1_800_000, "never happened");
        drive(st, t, t, holder, out);
    }
    t
}

fn running_now(st: &Stage) -> bool {
    st.life.running.as_ref().is_some_and(|a| matches!(a.phase, Phase::Running { .. }))
}

fn tool(st: &mut Stage, job: &str, name: &str, now: i64, out: &mut Out) -> tokio::sync::oneshot::Receiver<Reply> {
    let rule = tools::map(name, &json!({}), JobKind::Trigger, &HashMap::new()).rule;
    st.tool_step(AGENT, job, None, &format!("call-{name}"), &rule, false, true, now, out)
        .expect("a body tool")
}

fn tool_end(st: &mut Stage, name: &str, now: i64, out: &mut Out) {
    let _ = st.tablet_tool_end(&format!("call-{name}"), now, out);
}

fn job_gone(st: &mut Stage, job: &str, now: i64, out: &mut Out) {
    st.drop_job(AGENT, job, Reply::Run, Some(anims::IDLE), now, out);
    st.life_job_gone(job, now);
}

fn starts(out: &Out, anim: &str) -> Vec<AnimationStart> {
    out.events
        .iter()
        .filter_map(|e| match e {
            ServerEvent::AnimationStart(a) if a.actor == AGENT && a.animation == anim => Some((**a).clone()),
            _ => None,
        })
        .collect()
}

fn stops(out: &Out, anim: &str) -> Vec<AnimationStop> {
    out.events
        .iter()
        .filter_map(|e| match e {
            ServerEvent::AnimationStop(a) if a.actor == AGENT && a.animation == anim => Some(a.clone()),
            _ => None,
        })
        .collect()
}

fn walks(out: &Out) -> usize {
    out.events
        .iter()
        .filter(|e| matches!(e, ServerEvent::ActorMove(m) if m.actor == AGENT && m.path.len() > 1))
        .count()
}

fn rows(out: &Out, status: LifeStatus) -> Vec<LifeRow> {
    out.life
        .iter()
        .filter_map(|w| match w {
            LifeWrite::Row(r) if r.status == status => Some((**r).clone()),
            _ => None,
        })
        .collect()
}

/// Every kind of tool the body would use at a station or on the phone: one tool of each station item, the documents,
/// codex, an outside service, an unknown built-in, the phone tools and the robot tools.
fn every_body_tool() -> Vec<String> {
    let mut all: Vec<String> = tools::ITEM_TOOLS.iter().flat_map(|(_, t)| t.iter().map(|s| s.to_string())).collect();
    all.extend(tools::ARTIFACT_TOOLS.iter().map(|s| s.to_string()));
    all.extend(tools::PHONE_TOOLS.iter().map(|s| s.to_string()));
    all.extend(["codex_shell", "takvim__events", "brand_new", "agent_wait", "agent_status", "agent_message"].map(str::to_string));
    all
}

#[test]
fn outside_every_station_and_phone_tool_is_used_on_the_tablet_where_the_engram_stands_and_it_never_walks_home() {
    for name in every_body_tool() {
        let mut st = stage();
        place_at(&mut st, on_road());
        let mut out = Out::default();
        let mut rx = tool(&mut st, "j1", &name, 0, &mut out);
        drive(&mut st, 0, 3_000, Some("j1"), &mut out);
        assert_eq!(walks(&out), 0, "{name}: no walk home for a tool");
        assert_eq!(st.actors[AGENT].position(3_000), on_road(), "{name}: it stays where it is");
        let shown = starts(&out, TABLET);
        let expected = match tools::map(&name, &json!({}), JobKind::Trigger, &HashMap::new()).rule {
            Rule::Item { anim, .. } | Rule::Codex { anim, .. } | Rule::InPlace { anim } => anim,
            other => panic!("{name}: {other:?}"),
        };
        assert!(
            shown
                .iter()
                .any(|s| s.tablet.as_ref().and_then(|t| t.tool.as_deref()) == Some(expected.as_str())),
            "{name}: its screen is on the tablet"
        );
        assert_eq!(rx.try_recv().ok(), Some(Reply::Run), "{name}: the tool runs once the tablet is in the hands");
    }
}

#[test]
fn at_home_and_inside_the_airlock_the_tools_stay_at_their_stations_with_no_tablet() {
    for at in [None, Some(in_airlock())] {
        let mut st = stage();
        if let Some(p) = at {
            place_at(&mut st, p);
        }
        let mut out = Out::default();
        let _rx = tool(&mut st, "j1", "web_search", 0, &mut out);
        drive(&mut st, 0, 2_000, Some("j1"), &mut out);
        assert!(walks(&out) > 0, "{at:?}: the engram walks to the hacker station");
        assert!(starts(&out, TABLET).is_empty(), "{at:?}: no tablet at home");
        assert!(!st.tablet_open());
    }
}

#[test]
fn the_tablet_stays_out_through_every_tool_of_the_job_and_goes_away_only_when_the_job_ends() {
    let mut st = stage();
    place_at(&mut st, on_road());
    let mut out = Out::default();
    let mut t = 0;
    for name in ["web_search", "web_fetch", "life_save"] {
        let _rx = tool(&mut st, "j1", name, t, &mut out);
        t = drive(&mut st, t, t + 6_000, Some("j1"), &mut out);
        tool_end(&mut st, name, t, &mut out);
        t = drive(&mut st, t, t + 2_000, Some("j1"), &mut out);
        assert!(stops(&out, TABLET).is_empty(), "no put-away between tools");
    }
    let firsts: std::collections::HashSet<i64> = starts(&out, TABLET).iter().map(|s| s.start).collect();
    assert_eq!(firsts.len(), 1, "one tablet for the whole job: each tool updates the same play");
    let tools: Vec<Option<String>> = starts(&out, TABLET).iter().map(|s| s.tablet.as_ref().and_then(|v| v.tool.clone())).collect();
    for name in ["web_search", "web_fetch", "life_save"] {
        assert!(tools.contains(&Some(name.to_string())), "{name} came up on the screen");
    }
    job_gone(&mut st, "j1", t, &mut out);
    drive(&mut st, t, t + 2_000, None, &mut out);
    assert_eq!(stops(&out, TABLET).len(), 1, "put away once, at the job's end");
    assert!(!st.tablet_open());
}

#[test]
fn a_long_pastime_with_free_hands_is_held_in_place_and_goes_on_from_where_it_stopped_with_nothing_cut() {
    let mut st = stage();
    place_at(&mut st, stand_of("plaj_lounger_1"));
    let mut out = Out::default();
    ask(&mut st, "j1", "plaj_sunbathe", None, Some("plaj_lounger"), 0, &mut out);
    st.life_job_gone("j1", 0);
    let at = until(&mut st, 0, None, &mut out, running_now);
    let enter = (anims::get("plaj_sunbathe").unwrap().enter.unwrap() * 1000.0) as i64;
    let t = drive(&mut st, at, at + enter + 2_000, None, &mut out);
    let Some(Phase::Running { start, end }) = st.life.running.as_ref().map(|a| a.phase) else {
        panic!("sunbathing")
    };
    st.life_job_came("j2", t, &mut out);
    let _rx = tool(&mut st, "j2", "web_search", t, &mut out);
    let t = drive(&mut st, t, t + 5_000, Some("j2"), &mut out);
    let held = starts(&out, TABLET);
    let base = held[0].tablet.as_ref().and_then(|v| v.base.as_deref()).expect("held over the sunbathing");
    assert_eq!(base.animation, "plaj_sunbathe");
    assert!(stops(&out, "plaj_sunbathe").is_empty(), "the lying pose is never left: no exit");
    assert!(st.life.running.as_ref().is_some_and(|a| a.held.is_some()));
    assert_eq!(walks(&out), 0);
    tool_end(&mut st, "web_search", t, &mut out);
    job_gone(&mut st, "j2", t, &mut out);
    let back = t + st.tablet_exit_ms();
    drive(&mut st, t, back + 1_000, None, &mut out);
    let resumed = starts(&out, "plaj_sunbathe").into_iter().find(|s| s.resumed.is_some()).expect("goes on");
    let hold = held[0].tablet.as_ref().and_then(|v| v.hold_from).unwrap();
    assert_eq!((resumed.start, resumed.resumed), (back, Some(hold - base.start)), "from the moment it was held");
    let Some(Phase::Running { start: s2, end: e2 }) = st.life.running.as_ref().map(|a| a.phase) else {
        panic!("still sunbathing")
    };
    assert_eq!((s2 - start, e2 - end), (back - hold, back - hold), "its time moves on by the tablet's time");
    assert!(rows(&out, LifeStatus::Cut).is_empty(), "nothing was cut");
    let ended = until(&mut st, back, None, &mut out, |s| s.life.running.is_none());
    assert!(ended >= e2 && rows(&out, LifeStatus::Done).iter().any(|r| r.activity == "plaj_sunbathe"));
}

#[test]
fn at_the_cafe_table_the_meal_waits_on_its_plate_the_fork_goes_down_at_a_bite_and_it_goes_on_from_the_same_plate() {
    let mut st = stage();
    place_at(&mut st, stand_of("kafe_table_1"));
    let mut out = Out::default();
    ask(&mut st, "j1", "eat", Some("pizza"), Some("cafe_table"), 0, &mut out);
    st.life_job_gone("j1", 0);
    let at = until(&mut st, 0, None, &mut out, running_now);
    let anim = st.actors[AGENT].playing.as_ref().unwrap().id.clone();
    assert!(anim.starts_with("kafe_eat."), "{anim}");
    let a = anims::get(&anim).unwrap();
    let (enter, cycle) = ((a.enter.unwrap() * 1000.0) as i64, (a.cycle.unwrap() * 1000.0) as i64);
    let t = drive(&mut st, at, at + enter + cycle + 700, None, &mut out);
    st.life_job_came("j2", t, &mut out);
    let _rx = tool(&mut st, "j2", "web_search", t, &mut out);
    let t = drive(&mut st, t, t + cycle + 3_000, Some("j2"), &mut out);
    let held = starts(&out, TABLET);
    let view = held[0].tablet.as_ref().unwrap();
    assert_eq!(view.base.as_ref().unwrap().animation, anim, "held over the meal, seated at the table");
    assert_eq!(
        (view.hold_from.unwrap() - (at + enter)) % cycle,
        0,
        "held at a bite's end, the cutlery set down"
    );
    assert!(stops(&out, &anim).is_empty(), "no cut exit at the table: the plate stays");
    tool_end(&mut st, "web_search", t, &mut out);
    job_gone(&mut st, "j2", t, &mut out);
    let ended = until(&mut st, t, None, &mut out, |s| s.life.running.is_none());
    assert!(ended > t);
    assert!(rows(&out, LifeStatus::Cut).is_empty());
    assert!(
        rows(&out, LifeStatus::Done).iter().any(|r| r.activity == "eat"),
        "the same meal, from the same plate, to its end"
    );
}

#[test]
fn a_short_drink_at_the_cafe_finishes_first_and_the_tablet_comes_out_after_it() {
    let mut st = stage();
    place_at(&mut st, stand_of("kafe_table_1"));
    let mut out = Out::default();
    ask(&mut st, "j1", "drink", Some("water"), Some("cafe_table"), 0, &mut out);
    st.life_job_gone("j1", 0);
    let at = until(&mut st, 0, None, &mut out, running_now);
    let Some(Phase::Running { end, .. }) = st.life.running.as_ref().map(|a| a.phase) else {
        unreachable!()
    };
    st.life_job_came("j2", at, &mut out);
    let _rx = tool(&mut st, "j2", "web_search", at, &mut out);
    let done = until(&mut st, at, Some("j2"), &mut out, |s| s.tablet_open());
    assert!(done >= end, "the drink is drunk first");
    assert!(rows(&out, LifeStatus::Cut).is_empty());
    assert!(rows(&out, LifeStatus::Done).iter().any(|r| r.activity == "drink"));
    assert!(
        starts(&out, TABLET)[0].tablet.as_ref().unwrap().base.is_none(),
        "it stands from the table, then uses the tablet"
    );
}

#[test]
fn a_tent_sleep_wakes_and_counts_as_at_home_and_the_engram_uses_the_tablet_lying_in_its_bag_then_crawls_out() {
    let mut st = stage();
    place_at(&mut st, stand_of("kamp_tent_1"));
    let mut out = Out::default();
    ask(&mut st, "j1", "sleep", None, Some("kamp_tent"), 0, &mut out);
    st.life_job_gone("j1", 0);
    let at = until(&mut st, 0, None, &mut out, running_now);
    assert_eq!(st.actors[AGENT].playing.as_ref().map(|p| p.id.as_str()), Some("kamp_sleep"));
    let t = drive(&mut st, at, at + 60_000, None, &mut out);
    st.life_job_came("j2", t, &mut out);
    let cut = rows(&out, LifeStatus::Cut);
    assert!(cut.iter().any(|r| r.activity == "sleep"), "the sleep is cut and counted by the house's rule");
    assert_eq!(
        st.actors[AGENT].playing.as_ref().map(|p| p.id.as_str()),
        Some("kamp_sleep"),
        "still lying in the bag"
    );
    assert!(stops(&out, "kamp_sleep").is_empty());
    let _rx = tool(&mut st, "j2", "web_search", t, &mut out);
    let t = drive(&mut st, t, t + 5_000, Some("j2"), &mut out);
    assert_eq!(
        starts(&out, TABLET)[0].tablet.as_ref().unwrap().base.as_ref().unwrap().animation,
        "kamp_sleep",
        "lying, the tablet over the chest"
    );
    tool_end(&mut st, "web_search", t, &mut out);
    job_gone(&mut st, "j2", t, &mut out);
    let back = t + st.tablet_exit_ms();
    drive(&mut st, t, back + 1_000, None, &mut out);
    assert!(starts(&out, "kamp_sleep").iter().any(|s| s.resumed.is_some()));
    let out_of_bag = stops(&out, "kamp_sleep");
    assert_eq!(out_of_bag.len(), 1);
    assert!(!out_of_bag[0].cut, "the tent's whole crawl-out");
    assert!(st.life.running.is_none(), "the sleep stays cut, as at home");
}

#[test]
fn walking_the_engram_halts_where_it_is_uses_the_tablet_and_then_walks_on_to_the_same_place() {
    let mut st = stage();
    place_at(&mut st, stand_of("plaj_sunset_bench_1"));
    let mut out = Out::default();
    ask(&mut st, "j1", "plaj_sunbathe", None, Some("plaj_lounger"), 0, &mut out);
    st.life_job_gone("j1", 0);
    let t = until(&mut st, 0, None, &mut out, |s| {
        s.life.running.as_ref().is_some_and(|a| matches!(a.phase, Phase::Walking { .. }))
    });
    let t = drive(&mut st, t, t + 1_500, None, &mut out);
    let goal = st.life.running.as_ref().unwrap().stops[0];
    let here = st.actors[AGENT].position(t);
    st.life_job_came("j2", t, &mut out);
    let _rx = tool(&mut st, "j2", "web_search", t, &mut out);
    let t = drive(&mut st, t, t + 3_000, Some("j2"), &mut out);
    assert!(distance(st.actors[AGENT].position(t), here) < 0.05, "it stops where it was");
    assert!(st.tablet_open());
    let walked = walks(&out);
    tool_end(&mut st, "web_search", t, &mut out);
    job_gone(&mut st, "j2", t, &mut out);
    until(&mut st, t, None, &mut out, running_now);
    assert!(walks(&out) > walked, "it walks on");
    assert!(
        distance(
            st.actors[AGENT].position(
                st.life
                    .running
                    .as_ref()
                    .map(|a| match a.phase {
                        Phase::Running { start, .. } => start,
                        _ => 0,
                    })
                    .unwrap()
            ),
            goal
        ) < 0.05
    );
}

#[test]
fn a_pastime_the_engine_chose_on_an_outing_is_held_like_any_other_and_goes_on_after_the_tablet() {
    let mut st = stage();
    place_at(&mut st, stand_of("plaj_lounger_1"));
    let mut out = Out::default();
    ask(&mut st, "j1", "plaj_sunbathe", None, Some("plaj_lounger"), 0, &mut out);
    st.life_job_gone("j1", 0);
    let at = until(&mut st, 0, None, &mut out, running_now);
    st.life.running.as_mut().unwrap().engine = true;
    let outing = st.life.recent.outing.clone();
    let t = drive(&mut st, at, at + 8_000, None, &mut out);
    st.life_job_came("j2", t, &mut out);
    assert!(st.life.running.is_some(), "outside, the job's coming does not cut the outing's pastime");
    let _rx = tool(&mut st, "j2", "web_search", t, &mut out);
    let t = drive(&mut st, t, t + 4_000, Some("j2"), &mut out);
    assert!(st.life.running.as_ref().is_some_and(|a| a.held.is_some()));
    tool_end(&mut st, "web_search", t, &mut out);
    job_gone(&mut st, "j2", t, &mut out);
    drive(&mut st, t, t + 3_000, None, &mut out);
    assert!(
        st.life.running.as_ref().is_some_and(|a| a.held.is_none() && a.kind.name == "plaj_sunbathe"),
        "it goes on"
    );
    assert_eq!(st.life.recent.outing, outing, "the outing's own count is the engine's, untouched by the tablet");
}

#[test]
fn the_persons_chat_outside_opens_the_tablet_for_typing_from_the_answers_start() {
    let mut st = stage();
    place_at(&mut st, on_road());
    let mut out = Out::default();
    st.life_job_came("j1", 0, &mut out);
    st.tablet_step("j1", "typing-j1", TYPING);
    drive(&mut st, 0, 2_000, Some("j1"), &mut out);
    assert!(st.tablet_open());
    let shown = starts(&out, TABLET);
    assert!(
        !shown.is_empty() && shown.iter().all(|s| s.tablet.as_ref().is_some_and(|v| v.tool.is_none())),
        "the typing screen: no tool on it"
    );
    job_gone(&mut st, "j1", 2_000, &mut out);
    assert!(!st.tablet_open());
}

#[test]
fn an_approval_waits_on_the_tablets_screen_and_the_body_keeps_holding_it() {
    let mut st = stage();
    place_at(&mut st, on_road());
    let mut out = Out::default();
    let _rx = tool(&mut st, "j1", "shell_run", 0, &mut out);
    drive(&mut st, 0, 2_000, Some("j1"), &mut out);
    st.tablet_wait(Some(crate::protocol::TabletWait::Approval), &mut out);
    let last = starts(&out, TABLET).pop().unwrap();
    assert_eq!(last.tablet.unwrap().waiting, Some(crate::protocol::TabletWait::Approval));
    assert!(st.actors[AGENT].pose.is_none(), "no standing approval pose over the tablet");
}

#[test]
fn a_robot_ordered_on_the_tablet_leaves_its_bay_on_the_orders_tap_as_for_the_console() {
    let mut st = stage();
    place_at(&mut st, on_road());
    let mut out = Out::default();
    let _rx = tool(&mut st, "j1", "agent_run", 0, &mut out);
    drive(&mut st, 0, 2_000, Some("j1"), &mut out);
    assert!(st.tablet_ordering(), "the remote order is on the tablet");
    let tool_at = st.tablet.session.as_ref().unwrap().tool_at;
    let lever = anims::beat_ms(crate::robots::AGENT_RUN, "lever").unwrap() - (anims::get(crate::robots::AGENT_RUN).unwrap().enter.unwrap() * 1000.0) as i64;
    assert_eq!(
        st.lever_at(true),
        tool_at + lever,
        "the robot leaves at the order's tap, the console lever's beat"
    );
    let kind = life::kind("dishes").unwrap();
    assert_eq!(st.can_hand(&[kind], &[], 2_000), Ok(()), "a chore is handed over remotely from the tablet");
    let mut st2 = stage();
    place_at(&mut st2, on_road());
    assert_eq!(st2.can_hand(&[kind], &[], 0), Err(crate::text::Code::LiveStation), "but never without an order");
}

#[test]
fn a_robots_motion_for_a_remote_order_is_the_consoles_own_only_later() {
    let paths = |remote: bool| {
        let mut st = stage();
        let mut out = Out::default();
        if remote {
            place_at(&mut st, on_road());
            let _rx = tool(&mut st, "j1", "agent_run", 0, &mut out);
            drive(&mut st, 0, 2_000, Some("j1"), &mut out);
        } else {
            let _rx = tool(&mut st, "j1", "agent_run", 0, &mut out);
            until(&mut st, 0, Some("j1"), &mut out, |s| s.at_station(AGENT));
        }
        let now = 200_000;
        let mut o = Out::default();
        let aid = st.robot_chore(life::kind("dishes").unwrap(), now, true, &mut o).expect("a robot");
        let moves: Vec<(Vec<Point>, i64)> = o
            .events
            .iter()
            .filter_map(|e| match e {
                ServerEvent::ActorMove(m) if m.actor == aid => Some((m.path.clone(), m.duration_ms)),
                _ => None,
            })
            .collect();
        moves
    };
    assert_eq!(paths(true), paths(false), "the robot walks out of its bay to the chore the same way");
}

fn board(game: &str) -> BoardView {
    let n = if game == "go" { 81 } else { 64 };
    let mut cells = vec![String::new(); n];
    cells[0] = "wr".into();
    cells[n - 1] = "bk".into();
    BoardView {
        game: game.into(),
        color: "white".into(),
        cells,
        mine: vec![],
        theirs: vec![],
        moved: None,
        ply: 0,
        skill: None,
        never: None,
    }
}

#[test]
fn a_board_game_outside_is_played_on_the_tablet_in_place_when_sitting_or_lying_and_at_the_nearest_seat_when_standing() {
    for (spot, kind, place) in [
        ("park_bench_1", "park_bench", "park_bench"),
        ("plaj_lounger_1", "plaj_sunbathe", "plaj_lounger"),
    ] {
        let mut st = stage();
        place_at(&mut st, stand_of(spot));
        let mut out = Out::default();
        ask(&mut st, "j1", kind, None, Some(place), 0, &mut out);
        st.life_job_gone("j1", 0);
        let at = until(&mut st, 0, None, &mut out, running_now);
        let t = drive(&mut st, at, at + 10_000, None, &mut out);
        st.board_sync(Some(board("chess")), true, t, None, true, &mut out);
        let t = drive(&mut st, t, t + 1_000, None, &mut out);
        assert!(st.tablet_of(&Owner::Game), "{kind}: played right there");
        let shown = starts(&out, TABLET).pop().unwrap();
        assert_eq!(shown.tablet.as_ref().unwrap().base.as_ref().unwrap().animation, kind);
        assert!(shown.board.is_some(), "{kind}: the board is on the tablet's screen");
        st.board_sync(None, true, t, None, true, &mut out);
        drive(&mut st, t, t + 3_000, None, &mut out);
        assert!(
            st.life.running.as_ref().is_some_and(|a| a.kind.name == kind && a.held.is_none()),
            "{kind}: the game over, it goes on"
        );
    }
    let mut st = stage();
    place_at(&mut st, stand_of("park_lawn_1"));
    let mut out = Out::default();
    st.board_sync(Some(board("go")), true, 0, None, true, &mut out);
    let at = until(&mut st, 0, None, &mut out, running_now);
    let act = st.life.running.as_ref().unwrap();
    let seat = act.copy.unwrap();
    assert!(
        crate::body::tablet::GAME_SEATS.contains(&seat.item.as_str()) && crate::here::outdoors(&seat.room),
        "standing, it sits at a station seat: {}",
        seat.id
    );
    assert_eq!(st.actors[AGENT].playing.as_ref().unwrap().id, format!("tablet_seat.{}", seat.item));
    let near = crate::body::tablet::nearest_seat(stand_of("park_lawn_1")).unwrap();
    assert_eq!(seat.id, near.id, "the nearest one");
    assert!(at > 0);
}

#[test]
fn a_skill_game_outside_is_played_at_home_where_it_stands() {
    let mut st = stage();
    place_at(&mut st, stand_of("park_lawn_1"));
    let mut out = Out::default();
    let mut darts = board("chess");
    darts.game = "darts".into();
    st.board_sync(Some(darts), true, 0, None, true, &mut out);
    until(&mut st, 0, None, &mut out, running_now);
    let copy = st.life.running.as_ref().unwrap().copy.unwrap();
    assert!(!crate::here::outdoors(&copy.room), "the dartboard at home: {}", copy.id);
    assert!(walks(&out) > 0, "it walks home to play");
}

#[test]
fn every_long_activity_is_held_and_only_what_the_hands_hold_is_set_down_beside_the_body() {
    let mut st = stage();
    let act = |st: &mut Stage, kind: &str, variant: Option<&'static str>, item: &str| {
        let mut a = st.new_act(life::kind(kind).unwrap(), variant, None, 0);
        a.copy = house().all_items().find(|i| i.item == item);
        a.stops = vec![Point { x: 0.0, y: 0.0 }; 3];
        a
    };
    for (kind, variant, item, busy) in [
        ("plaj_sunbathe", None, "plaj_lounger", false),
        ("kamp_hammock", None, "kamp_hammock", false),
        ("park_bench", None, "park_bench", false),
        ("park_listen_music", Some("park_bench"), "park_bench", false),
        ("read", Some("park_bench"), "park_bench", true),
        ("plaj_sandcastle", None, "plaj_sandcastle", true),
        ("plaj_skip", None, "plaj_skip", true),
        ("kamp_guitar", None, "kamp_chair", true),
        ("kamp_marshmallow", None, "kamp_chair", true),
    ] {
        let a = act(&mut st, kind, variant, item);
        assert!(st.tablet_holds(&a), "{kind}: held, never cut");
        assert_eq!(crate::body::tablet::hands_busy(&a), busy, "{kind} {variant:?} at {item}: set down first");
    }
}

fn held_at(st: &mut Stage, spot: &str, kind: &str, variant: Option<&'static str>, place: &'static str, out: &mut Out) -> i64 {
    place_at(st, stand_of(spot));
    ask(st, "j1", kind, variant, Some(place), 0, out);
    st.life_job_gone("j1", 0);
    let at = until(st, 0, None, out, running_now);
    let anim = st.actors[AGENT].playing.as_ref().unwrap().id.clone();
    let enter =
        anims::paced(&anim, st.walk_of(st.life.running.as_ref().unwrap())).map_or((anims::get(&anim).unwrap().enter.unwrap() * 1000.0) as i64, |p| p.enter_ms);
    drive(st, at, at + enter + 3_000, None, out)
}

#[test]
fn a_picnic_sets_its_plate_down_beside_the_body_and_goes_on_from_the_same_plate() {
    let mut st = stage();
    let mut out = Out::default();
    let t = held_at(&mut st, "park_picnic_1", "eat", None, "park_picnic", &mut out);
    let anim = st.actors[AGENT].playing.as_ref().unwrap().id.clone();
    assert!(anim.starts_with("park_picnic."), "{anim}");
    st.life_job_came("j2", t, &mut out);
    let _rx = tool(&mut st, "j2", "web_search", t, &mut out);
    let ready = until(&mut st, t, Some("j2"), &mut out, |s| {
        s.tablet.session.as_ref().is_some_and(|x| x.tool.is_some())
    });
    let view = starts(&out, TABLET).pop().unwrap().tablet.unwrap();
    assert!(view.set_down, "the plate goes down first");
    assert_eq!(view.base.as_ref().unwrap().animation, anim, "the same picnic, paused");
    assert!(ready - t >= st.tablet_beat_ms("set_down"), "the tool waits for the set-down and the take-out");
    assert!(stops(&out, &anim).is_empty() && rows(&out, LifeStatus::Cut).is_empty(), "no exit, nothing cut");
    tool_end(&mut st, "web_search", ready, &mut out);
    job_gone(&mut st, "j2", ready, &mut out);
    let back = ready + st.tablet_exit_ms() + st.tablet_beat_ms("pick_up");
    drive(&mut st, ready, back + 500, None, &mut out);
    let resumed = starts(&out, &anim).into_iter().find(|s| s.resumed.is_some()).expect("picked up and goes on");
    assert_eq!(resumed.dish, view.base.as_ref().unwrap().dish, "from the same plate");
    until(&mut st, back, None, &mut out, |s| s.life.running.is_none());
    assert!(rows(&out, LifeStatus::Done).iter().any(|r| r.activity == "eat"));
}

#[test]
fn a_lap_halts_where_the_body_is_and_laps_on_from_the_exact_point() {
    let mut st = stage();
    let mut out = Out::default();
    let t = held_at(&mut st, "park_track_1", "exercise", Some("park_run"), "park_track", &mut out);
    let act = st.life.running.clone().unwrap();
    let Phase::Running { end, .. } = act.phase else { panic!("the lap runs") };
    // Held half its braking time on, where the screen's steady stop leaves it.
    let tail = st.tablet_beat_ms("halt") / 2;
    assert!(tail > 0, "the tablet times the lap's braking");
    let halt = st.halt_of(&act, t + tail).expect("the lap's halt table");
    st.life_job_came("j2", t, &mut out);
    let _rx = tool(&mut st, "j2", "web_search", t, &mut out);
    let t2 = drive(&mut st, t, t + 3_000, Some("j2"), &mut out);
    assert!(distance(st.actors[AGENT].position(t2), halt) < 0.01, "it stands where the lap was held");
    let view = starts(&out, TABLET).pop().unwrap().tablet.unwrap();
    assert!(view.standing && view.base.is_some());
    let hold = view.hold_from.unwrap();
    assert_eq!(hold, t + tail, "the screen draws the lap braking to where it is held");
    assert!(stops(&out, "exercise.park_run").is_empty(), "no lap exit back to the start");
    tool_end(&mut st, "web_search", t2, &mut out);
    job_gone(&mut st, "j2", t2, &mut out);
    let back = t2 + st.tablet_exit_ms();
    drive(&mut st, t2, back + 500, None, &mut out);
    let resumed = starts(&out, "exercise.park_run").into_iter().find(|s| s.resumed.is_some()).expect("laps on");
    let base = view.base.unwrap();
    assert_eq!(
        (resumed.start, resumed.resumed),
        (back, Some(hold - base.start)),
        "from the exact point it was held"
    );
    // Starting again loses what braking ran on: the lap ends exactly as late as the tablet kept it.
    let Some(Phase::Running { end: after, .. }) = st.life.running.as_ref().map(|a| a.phase) else {
        panic!("laps on")
    };
    assert_eq!(after, end + (back - t), "no lap time gained or lost");
    assert!(rows(&out, LifeStatus::Cut).is_empty());
}

#[test]
fn a_bar_exercise_steps_off_by_its_short_exit_and_gets_back_on_with_no_extra_time() {
    for (spot, variant, place) in [
        ("park_pull_up_bar_1", "park_pull_up", "park_pull_up_bar"),
        ("park_parallel_bars_1", "park_dips", "park_parallel_bars"),
    ] {
        let mut st = stage();
        let mut out = Out::default();
        let t = held_at(&mut st, spot, "exercise", Some(variant), place, &mut out);
        let anim = format!("exercise.{variant}");
        let exit = anims::timing(&anim).exit_ms;
        assert!(exit <= 4_000, "{anim}: a short step off the bar, not a walk ({exit} ms)");
        let Some(Phase::Running { end, .. }) = st.life.running.as_ref().map(|a| a.phase) else {
            unreachable!()
        };
        let left = end - t;
        st.life_job_came("j2", t, &mut out);
        let _rx = tool(&mut st, "j2", "web_search", t, &mut out);
        let t2 = drive(&mut st, t, t + exit + 3_000, Some("j2"), &mut out);
        assert_eq!(stops(&out, &anim).len(), 1, "{anim}: steps off with its own exit");
        let first = starts(&out, TABLET)[0].start;
        assert!(first >= t + exit, "{anim}: the tablet comes out once it stands at the bar's stand");
        tool_end(&mut st, "web_search", t2, &mut out);
        job_gone(&mut st, "j2", t2, &mut out);
        let back = t2 + st.tablet_exit_ms();
        drive(&mut st, t2, back + 500, None, &mut out);
        let again = starts(&out, &anim).into_iter().rfind(|s| s.start >= back).expect("back on the bar");
        let enter = (anims::get(&anim).unwrap().enter.unwrap() * 1000.0) as i64;
        let Some(Phase::Running { start, end: e2 }) = st.life.running.as_ref().map(|a| a.phase) else {
            panic!("exercising again")
        };
        assert_eq!((again.start, start), (back, back));
        assert_eq!(e2 - start, enter + left, "{anim}: only its enter again, then the time it had left");
    }
}

#[test]
fn a_swim_climbs_out_at_the_nearest_edge_uses_the_tablet_on_the_deck_and_swims_on_from_where_it_was() {
    let mut st = stage();
    let mut out = Out::default();
    let t = held_at(&mut st, "plaj_lane_2", "exercise", Some("plaj_swim"), "plaj_lane", &mut out);
    let t = drive(&mut st, t, t + 20_000, None, &mut out);
    st.life_job_came("j2", t, &mut out);
    let _rx = tool(&mut st, "j2", "web_search", t, &mut out);
    let view = {
        drive(&mut st, t, t + 500, Some("j2"), &mut out);
        starts(&out, TABLET).pop().unwrap().tablet.unwrap()
    };
    let swim = view.swim.clone().expect("climbs out at an edge");
    assert!(distance(st.actors[AGENT].position(t + 500), swim.at) < 0.01, "on the deck at the edge");
    assert!(swim.swim_ms < 6_000, "the nearest edge: a few strokes ({} ms)", swim.swim_ms);
    assert!(
        stops(&out, "exercise.plaj_swim").is_empty(),
        "the step exit stays for the swim's own end and cut"
    );
    let ready = until(&mut st, t, Some("j2"), &mut out, |s| {
        s.tablet.session.as_ref().is_some_and(|x| x.tool.is_some())
    });
    assert!(
        ready - t >= swim.swim_ms + st.tablet_beat_ms("climb"),
        "the tool waits for the swim out and the climb"
    );
    tool_end(&mut st, "web_search", ready, &mut out);
    job_gone(&mut st, "j2", ready, &mut out);
    let back = ready + st.tablet_exit_ms() + st.tablet_beat_ms("climb") + swim.swim_ms;
    drive(&mut st, ready, back + 500, None, &mut out);
    let resumed = starts(&out, "exercise.plaj_swim").into_iter().find(|s| s.resumed.is_some()).expect("swims on");
    assert_eq!(
        (resumed.start, resumed.resumed),
        (back, Some(view.hold_from.unwrap() - view.base.unwrap().start)),
        "its laps go on from the same point"
    );
    assert_eq!(
        st.actors[AGENT].position(back + 500),
        st.life.running.as_ref().unwrap().stops[0],
        "the lane's own place again"
    );
}
