use std::collections::BTreeSet;
use std::sync::Arc;
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use tokio::sync::Notify;

use super::body::{owner, paced, scene, Scene};
use crate::body::robot_actor;
use crate::layout::{house, point};
use crate::life::{self, EXERCISE, EXERCISES, LEISURE, LIFE};
use crate::path::{along, distance, length};
use crate::protocol::{Body, JobKind, Point, ScreenMessage};
use crate::robots::AGENT_STATUS;
use crate::rules::chores::CHORE_FIXTURES;
use crate::rules::{AGENT, RULES};
use crate::store::{self, JobRow, NewJob};
use crate::testkit::fake::FakeApproval;
use crate::testkit::{eventually, start, Fake, FakeRobot, FakeRun, FakeTool, Screen, Turn, LONG, WAIT};

async fn patch(sc: &Scene, body: Value) {
    let answer =
        sc.w.http
            .patch(sc.w.url("/api/settings"))
            .header("cookie", format!("engram_world={}", sc.cookie))
            .json(&body)
            .send()
            .await
            .unwrap();
    assert_eq!(answer.status(), 200, "{body}");
}

fn row(sc: &Scene, wire: &Value) -> JobRow {
    store::job_by_blackshard(&sc.w.app.db(), sc.c, wire["id"].as_str().unwrap()).unwrap().unwrap()
}

fn body_of(sc: &Scene, wire: &Value) -> Body {
    row(sc, wire).embodied
}

fn body_by_id(sc: &Scene, id: &str) -> Body {
    store::job(&sc.w.app.db(), id).unwrap().unwrap().embodied
}

fn robot_of(sc: &Scene, wire: &Value) -> String {
    robot_actor(&row(sc, wire).id)
}

async fn robots(sc: &Scene, n: usize) -> Vec<Value> {
    let mut all = Vec::new();
    for i in 0..n {
        let robot = Fake::helper(owner(), "parent", i as i64);
        sc.fake.job_start(&robot).await.unwrap();
        all.push(robot);
    }
    all
}

async fn after(s: &mut Screen, from: usize, what: &str, check: impl Fn(&Value) -> bool) -> (usize, Value) {
    if let Some(k) = s.seen.iter().skip(from).position(&check) {
        return (from + k, s.seen[from + k].clone());
    }
    let deadline = tokio::time::Instant::now() + LONG;
    loop {
        match s.next_before(deadline).await {
            Some(v) if check(&v) => return (s.seen.len() - 1, v),
            Some(_) => {}
            None => panic!("the screen went quiet before {what}"),
        }
    }
}

fn is_move(actor: &str) -> impl Fn(&Value) -> bool + '_ {
    move |v| v["event"]["type"] == "actor_move" && v["event"]["actor"] == actor
}

fn is_anim<'a>(actor: &'a str, anim: &'a str) -> impl Fn(&Value) -> bool + 'a {
    move |v| v["event"]["type"] == "animation_start" && v["event"]["actor"] == actor && v["event"]["animation"] == anim
}

fn queue_is(kind: &str, queue: Value) -> impl Fn(&Value) -> bool + '_ {
    move |v| v["event"]["type"] == "item_state" && v["event"]["kind"] == kind && v["event"]["queue"] == queue
}

struct Walked {
    path: Vec<Point>,
    start: i64,
    duration: i64,
}

impl Walked {
    fn of(v: &Value) -> Walked {
        Walked {
            path: serde_json::from_value(v["event"]["path"].clone()).unwrap(),
            start: v["event"]["start"].as_i64().unwrap(),
            duration: v["event"]["duration_ms"].as_i64().unwrap(),
        }
    }

    fn end(&self) -> i64 {
        self.start + self.duration
    }

    fn at(&self, t: i64) -> Point {
        let f = ((t - self.start) as f64 / self.duration.max(1) as f64).clamp(0.0, 1.0);
        along(&self.path, length(&self.path) * f)
    }
}

fn stand(item: &str) -> Point {
    point(house().item(item).unwrap_or_else(|| panic!("no item {item}")).stand)
}

fn stands(kind: &str) -> Vec<Point> {
    house().copies_of(kind).map(|i| point(i.stand)).collect()
}

fn scaled(rules: &crate::rules::Rules, ms: i64) -> i64 {
    ms * rules.pace_permille as i64 / 1000
}

#[tokio::test(flavor = "multi_thread")]
async fn an_app_chat_takes_the_body_from_triggers_never_from_a_world_chat_and_gets_it_back_before_them() {
    assert_eq!((RULES.priority_chat, RULES.priority_app_chat, RULES.priority_trigger), (1, 2, 3));
    let mut sc = scene(paced(20)).await;
    patch(&sc, json!({ "show_app_chats": true })).await;
    let trigger = Fake::job("trigger", owner());
    sc.fake.job_start(&trigger).await.unwrap();
    assert_eq!(body_of(&sc, &trigger), Body::Agent);
    let app = Fake::job("chat", json!({ "type": "profile", "name": "Ege" }));
    sc.fake.job_start(&app).await.unwrap();
    assert_eq!(row(&sc, &app).kind, JobKind::AppChat);
    assert_eq!(
        (body_of(&sc, &app), body_of(&sc, &trigger)),
        (Body::Agent, Body::None),
        "an app chat takes the body from a trigger"
    );
    let late = Fake::job("trigger", owner());
    sc.fake.job_start(&late).await.unwrap();
    assert_eq!(body_of(&sc, &late), Body::None, "a trigger never takes the body from an app chat");
    let started = Arc::new(Notify::new());
    let hold = Arc::new(Notify::new());
    sc.fake.turn(Turn {
        answer: "buradayım".into(),
        started: Some(started.clone()),
        hold: Some(hold.clone()),
        ..Turn::default()
    });
    sc.s.say(json!({ "type": "send", "text": "bana bak" })).await;
    started.notified().await;
    let chat =
        sc.w.jobs(sc.world)
            .into_iter()
            .find(|j| j.kind == JobKind::Chat && j.status == "running")
            .unwrap();
    assert_eq!(chat.embodied, Body::Agent);
    assert_eq!(body_of(&sc, &app), Body::None, "a world chat takes the body from an app chat");
    let second = Fake::job("chat", json!({ "type": "profile", "name": "Ege" }));
    sc.fake.job_start(&second).await.unwrap();
    assert_eq!(body_of(&sc, &second), Body::None, "an app chat never takes the body from a world chat");
    hold.notify_one();
    eventually("the app chat gets the body back", || body_of(&sc, &app) == Body::Agent).await;
    assert_eq!(
        (body_of(&sc, &trigger), body_of(&sc, &late), body_of(&sc, &second)),
        (Body::None, Body::None, Body::None),
        "the older triggers wait behind the app chat"
    );
    sc.fake.job_end(&app, "done", "").await.unwrap();
    assert_eq!(
        (body_of(&sc, &second), body_of(&sc, &trigger)),
        (Body::Agent, Body::None),
        "a later app chat still comes before an older trigger"
    );
    sc.fake.job_end(&second, "done", "").await.unwrap();
    assert_eq!(
        (body_of(&sc, &trigger), body_of(&sc, &late)),
        (Body::Agent, Body::None),
        "then the oldest trigger"
    );
}

fn own_wake(sc: &Scene, id: &str) -> (Body, Option<String>) {
    let db = sc.w.app.db();
    let bs = format!("bs-{id}");
    store::insert_job(
        &db,
        &NewJob {
            id,
            world_id: sc.world,
            connection_id: sc.c,
            blackshard_job_id: Some(&bs),
            kind: JobKind::Wake,
            parent_job: None,
            run_id: None,
            helper_index: None,
            title: None,
            conversation_id: None,
        },
    )
    .unwrap();
    sc.w.app.add_pending(
        id,
        crate::app::Pending {
            world_id: sc.world,
            key_row: 0,
            connection_id: sc.c,
            kind: JobKind::Wake,
            conversation_id: None,
            fresh_conversation: false,
            matched: true,
        },
    );
    // A wake starts without the body and takes it with its first tool that needs it (App::claim_body).
    assert_eq!(sc.w.app.embody(&db, sc.world, id).unwrap(), (Body::None, None), "a wake waits for a body tool");
    assert!(sc.w.app.unclaimed(id));
    let row = store::job(&db, id).unwrap().unwrap();
    drop(db);
    let claimed = sc.w.app.claim_body(&row).unwrap();
    assert!(!sc.w.app.unclaimed(id));
    (claimed.embodied, None)
}

#[tokio::test(flavor = "multi_thread")]
async fn the_worlds_own_wake_comes_last_a_trigger_takes_its_body_and_it_gets_the_body_back_after() {
    assert_eq!(RULES.priority_wake, 4);
    let rank = |kind| crate::mapping::priority(&RULES, kind);
    assert!([JobKind::Chat, JobKind::RobotReport, JobKind::AppChat, JobKind::Trigger]
        .iter()
        .all(|k| rank(*k) < rank(JobKind::Wake)));
    let sc = scene(paced(20)).await;
    assert_eq!(own_wake(&sc, "wake-1"), (Body::Agent, None), "a wake's body tool takes a free body");
    let trigger = Fake::job("trigger", owner());
    sc.fake.job_start(&trigger).await.unwrap();
    assert_eq!(
        (body_of(&sc, &trigger), body_by_id(&sc, "wake-1")),
        (Body::Agent, Body::None),
        "a trigger takes the body from a wake"
    );
    assert_eq!(
        own_wake(&sc, "wake-2"),
        (Body::None, None),
        "a wake's body tool never takes the body from a trigger"
    );
    sc.fake.job_end(&trigger, "done", "").await.unwrap();
    assert_eq!(
        (body_by_id(&sc, "wake-1"), body_by_id(&sc, "wake-2")),
        (Body::Agent, Body::None),
        "the oldest wake gets the body back once nothing above it runs"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_tool_end_is_answered_at_once_while_its_animation_still_plays() {
    let mut sc = scene(paced(1000)).await;
    patch(&sc, json!({ "walk_mode": "teleport", "leisure": false, "forced_below": 0 })).await;
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    let from = sc.s.seen.len();
    assert_eq!(
        sc.fake.tool_start(&job, "e1", "web_search", json!({})).await.unwrap(),
        json!({ "decision": "run" })
    );
    let (_, anim) = after(&mut sc.s, from, "the tool animation", is_anim(AGENT, "web_search")).await;
    let first = anim["event"]["first_cycle_ms"].as_i64().unwrap();
    assert!(first >= RULES.tool_turn_min_ms as i64, "{first}");
    let turn_ends = anim["event"]["start"].as_i64().unwrap() + first;
    let sent = Instant::now();
    assert_eq!(sc.fake.tool_end(&job, "e1", "web_search", "done", "sonuç").await.unwrap(), json!({}));
    let answered = crate::db::now_ms();
    assert!(
        answered < turn_ends,
        "the tool end was answered {} ms after the animation's turn ended",
        answered - turn_ends
    );
    assert!(sent.elapsed() < Duration::from_millis(first as u64 / 2), "{:?}", sent.elapsed());
    let record = sc.w.activity(sc.world).into_iter().find(|a| a.call_id.as_deref() == Some("e1")).unwrap();
    assert_eq!(record.status, "done");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_character_already_at_a_free_copy_stays_there_and_runs_without_walking() {
    assert_eq!(RULES.at_copy_mm, 150);
    let mut sc = scene(paced(20)).await;
    patch(&sc, json!({ "leisure": false, "forced_below": 0 })).await;
    let first = Fake::job("trigger", owner());
    sc.fake.job_start(&first).await.unwrap();
    let from = sc.s.seen.len();
    sc.fake.tool_start(&first, "o1", "engram_search", json!({})).await.unwrap();
    let (_, used) = after(&mut sc.s, from, "the first table", is_anim(AGENT, "engram_search")).await;
    let copy = used["event"]["item"].as_str().unwrap().to_string();
    sc.fake.tool_end(&first, "o1", "engram_search", "done", "").await.unwrap();
    sc.fake.job_end(&first, "done", "").await.unwrap();
    eventually("the table is free and the agent still stands at it", || {
        sc.w.app.owners(sc.world, "obsidian_table").iter().all(Option::is_none)
            && sc.w.app.actor_position(sc.world, AGENT).is_some_and(|p| distance(p, stand(&copy)) < 1e-9)
    })
    .await;
    let second = Fake::job("trigger", owner());
    sc.fake.job_start(&second).await.unwrap();
    let from = sc.s.seen.len();
    let started = Instant::now();
    assert_eq!(
        sc.fake.tool_start(&second, "o2", "engram_search", json!({})).await.unwrap(),
        json!({ "decision": "run" })
    );
    assert!(started.elapsed() < Duration::from_secs(2), "{:?}", started.elapsed());
    let (_, again) = after(&mut sc.s, from, "the second table", is_anim(AGENT, "engram_search")).await;
    assert_eq!(again["event"]["item"].as_str(), Some(copy.as_str()), "it stays at the copy it stands at");
    assert!(
        sc.s.seen[from..]
            .iter()
            .all(|v| !((v["event"]["type"] == "actor_move" || v["event"]["type"] == "actor_teleport") && v["event"]["actor"] == AGENT)),
        "no step is taken"
    );
    let owners = sc.w.app.owners(sc.world, "obsidian_table");
    let at = house().copies_of("obsidian_table").position(|i| i.id == copy).unwrap();
    assert_eq!(owners[at].as_deref(), Some(AGENT));
}

#[tokio::test(flavor = "multi_thread")]
async fn the_queue_for_a_full_item_is_first_come_first_served_for_robots_and_the_agent_alike() {
    let mut sc = scene(paced(20)).await;
    patch(&sc, json!({ "copies": 1, "leisure": false, "forced_below": 0 })).await;
    let bots = robots(&sc, 3).await;
    let ids: Vec<String> = bots.iter().map(|b| robot_of(&sc, b)).collect();
    assert_eq!(
        sc.fake.tool_start(&bots[0], "a", "SearchIndexTool", json!({})).await.unwrap(),
        json!({ "decision": "run" })
    );
    assert_eq!(sc.w.app.owners(sc.world, "orb_cabinet")[0].as_deref(), Some(ids[0].as_str()));
    let call = |wire: &Value, id: &'static str| {
        let fake = sc.fake.clone();
        let wire = wire.clone();
        tokio::spawn(async move { fake.tool_start(&wire, id, "SearchIndexTool", json!({})).await.unwrap() })
    };
    let b = call(&bots[1], "b");
    sc.s.until("the first robot waits", queue_is("orb_cabinet", json!([ids[1]]))).await;
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    let g = call(&job, "g");
    sc.s.until("the agent waits second", queue_is("orb_cabinet", json!([ids[1], AGENT]))).await;
    let c = call(&bots[2], "c");
    sc.s.until("the last robot waits third", queue_is("orb_cabinet", json!([ids[1], AGENT, ids[2]])))
        .await;
    sc.fake.tool_end(&bots[0], "a", "SearchIndexTool", "done", "").await.unwrap();
    assert_eq!(b.await.unwrap(), json!({ "decision": "run" }));
    assert_eq!(sc.w.app.owners(sc.world, "orb_cabinet")[0].as_deref(), Some(ids[1].as_str()));
    assert!(sc.fake.answered_at("g").is_none() && sc.fake.answered_at("c").is_none());
    sc.fake.tool_end(&bots[1], "b", "SearchIndexTool", "done", "").await.unwrap();
    assert_eq!(g.await.unwrap(), json!({ "decision": "run" }));
    assert_eq!(sc.w.app.owners(sc.world, "orb_cabinet")[0].as_deref(), Some(AGENT));
    assert!(sc.fake.answered_at("c").is_none(), "the robot that came last is still waiting");
    sc.fake.tool_end(&job, "g", "SearchIndexTool", "done", "").await.unwrap();
    assert_eq!(c.await.unwrap(), json!({ "decision": "run" }));
    let order: Vec<i64> = ["b", "g", "c"].iter().map(|k| sc.fake.answered_at(k).unwrap()).collect();
    assert!(order.windows(2).all(|w| w[0] <= w[1]), "{order:?}");
}

#[tokio::test(flavor = "multi_thread")]
async fn two_characters_walk_through_each_other_on_their_plain_routes_without_waiting() {
    let mut sc = scene(paced(500)).await;
    let bots = robots(&sc, 5).await;
    let ids: Vec<String> = bots.iter().map(|b| robot_of(&sc, b)).collect();
    let docks: Vec<Point> = crate::body::robots::docks().iter().map(|d| d.out).collect();
    eventually("every robot stands at its own dock's way out", || {
        ids.iter()
            .enumerate()
            .all(|(n, id)| sc.w.app.actor_position(sc.world, id).is_some_and(|at| distance(at, docks[n]) < 1e-9))
    })
    .await;
    let from = sc.s.seen.len();
    let sent = crate::db::now_ms();
    let (east, west) = tokio::join!(
        sc.fake.tool_start(&bots[0], "east", "doc_read", json!({})),
        sc.fake.tool_start(&bots[4], "west", "SearchIndexTool", json!({}))
    );
    assert_eq!((east.unwrap(), west.unwrap()), (json!({ "decision": "run" }), json!({ "decision": "run" })));
    let (_, e) = after(&mut sc.s, from, "the eastward walk", |v| {
        is_move(&ids[0])(v) && v["event"]["start"].as_i64() >= Some(sent)
    })
    .await;
    let (_, w) = after(&mut sc.s, from, "the westward walk", |v| {
        is_move(&ids[4])(v) && v["event"]["start"].as_i64() >= Some(sent)
    })
    .await;
    let (e, w) = (Walked::of(&e), Walked::of(&w));
    let plain = |from: Point, kind: &str| house().grid.nearest(from, &stands(kind)).unwrap().1;
    let same = |a: &[Point], b: &[Point]| a.len() == b.len() && a.iter().zip(b).all(|(p, q)| distance(*p, *q) < 1e-9);
    let (east_plain, west_plain) = (plain(docks[0], "microfilm"), plain(docks[4], "orb_cabinet"));
    assert!(
        same(&e.path, &east_plain),
        "the route ignores every other character: {:?} {east_plain:?}",
        e.path
    );
    assert!(
        same(&w.path, &west_plain),
        "the route ignores every other character: {:?} {west_plain:?}",
        w.path
    );
    let settings = sc.w.app.settings_of(sc.world);
    let cut = scaled(&sc.w.app.rules, RULES.exit_cut_ms as i64);
    for (walked, kind, dock) in [(&e, "microfilm", docks[0]), (&w, "orb_cabinet", docks[4])] {
        let alone = crate::body::walk_ms(&[kind], dock, sc.w.app.rules, settings);
        let extra = walked.duration - alone;
        assert!(
            (0..=cut).contains(&extra),
            "nobody slows down for anybody: {} ms against {alone} ms alone",
            walked.duration
        );
    }
    let (lo, hi) = (e.start.max(w.start), e.end().min(w.end()));
    assert!(lo < hi, "both walk at the same time");
    let radius = RULES.actor_radius_mm as f64 / 1000.0;
    let points = |p: &[Point]| (0..=(length(p) / 0.05) as usize).map(|k| along(p, k as f64 * 0.05)).collect::<Vec<_>>();
    let (pe, pw) = (points(&e.path), points(&w.path));
    let closest = pe.iter().flat_map(|a| pw.iter().map(move |b| distance(*a, *b))).fold(f64::INFINITY, f64::min);
    assert!(closest < 2.0 * radius, "the two walks cross the same ground: closest {closest:.2} m");
    for (n, id) in ids.iter().enumerate().skip(1).take(3) {
        let crossed = (lo..=hi)
            .step_by(5)
            .map(|t| distance(e.at(t), docks[n]).min(distance(w.at(t), docks[n])))
            .fold(f64::INFINITY, f64::min);
        assert!(crossed < 2.0 * radius, "a walk goes through the robot {id} standing on the middle path");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_target_that_changes_mid_walk_starts_the_new_path_where_the_character_is() {
    let mut sc = scene(paced(400)).await;
    patch(&sc, json!({ "copies": 1, "leisure": false, "forced_below": 0 })).await;
    let bot = robots(&sc, 1).await.remove(0);
    assert_eq!(
        sc.fake.tool_start(&bot, "r", "SearchIndexTool", json!({})).await.unwrap(),
        json!({ "decision": "run" })
    );
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    let from = sc.s.seen.len();
    let fake = sc.fake.clone();
    let held_job = job.clone();
    let held = tokio::spawn(async move { fake.tool_start(&held_job, "a", "SearchIndexTool", json!({})).await.unwrap() });
    let (k, first) = after(&mut sc.s, from, "the walk to the queue", is_move(AGENT)).await;
    let first = Walked::of(&first);
    assert!(first.duration > 3000, "{}", first.duration);
    sc.s.until("the agent queues", queue_is("orb_cabinet", json!([AGENT]))).await;
    sc.fake.tool_end(&bot, "r", "SearchIndexTool", "done", "").await.unwrap();
    let (_, second) = after(&mut sc.s, k + 1, "the walk to the freed copy", is_move(AGENT)).await;
    let second = Walked::of(&second);
    assert!(
        second.start < first.end(),
        "the target changed {} ms before the first walk ended",
        first.end() - second.start
    );
    let off_path = first
        .path
        .windows(2)
        .map(|w| crate::path::to_segment(second.path[0], w[0], w[1]))
        .fold(f64::MAX, f64::min);
    assert!(
        off_path < 0.02,
        "the new path starts at {:?}, {off_path} m off the walk the character was on",
        second.path[0]
    );
    assert!(distance(second.path[0], first.path[0]) > 1.0 && distance(second.path[0], *first.path.last().unwrap()) > 1.0);
    assert_eq!(*second.path.last().unwrap(), stands("orb_cabinet")[0]);
    assert_eq!(held.await.unwrap(), json!({ "decision": "run" }));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_denied_or_cancelled_approval_turns_the_lock_off_and_clears_the_warning() {
    let mut sc = scene(paced(20)).await;
    for (n, state) in ["denied", "cancelled"].into_iter().enumerate() {
        let job = Fake::job("trigger", owner());
        sc.fake.job_start(&job).await.unwrap();
        let call = format!("s{n}");
        sc.fake.tool_start(&job, &call, "shell_run", json!({ "command": "ls" })).await.unwrap();
        let from = sc.s.seen.len();
        sc.fake.approval(&job, &call, "shell_run", "waiting").await.unwrap();
        after(&mut sc.s, from, "the lock", |v| {
            v["event"]["type"] == "item_state"
                && v["event"]["kind"] == "hacker_station"
                && v["event"]["copies"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .any(|c| c["owner"] == AGENT && c["lock"] == true)
        })
        .await;
        let from = sc.s.seen.len();
        sc.fake.approval(&job, &call, "shell_run", state).await.unwrap();
        after(&mut sc.s, from, "the lock goes off", |v| {
            v["event"]["type"] == "item_state"
                && v["event"]["kind"] == "hacker_station"
                && v["event"]["copies"].as_array().unwrap().iter().all(|c| c["lock"] == false)
        })
        .await;
        let (_, settled) = after(&mut sc.s, from, "the settled approval", |v| v["event"]["type"] == "approval").await;
        assert_eq!(settled["event"]["state"], state);
        let mut again = sc.w.screen(&sc.cookie).await;
        let snapshot = again.until("snapshot", crate::testkit::of_type("snapshot")).await;
        assert!(snapshot["event"]["approvals"].as_array().unwrap().is_empty(), "{state}");
        let copies: Vec<&Value> = snapshot["event"]["items"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|i| i["kind"] == "hacker_station")
            .flat_map(|i| i["copies"].as_array().unwrap())
            .collect();
        assert!(copies.iter().all(|c| c["lock"] == false), "{state}");
        sc.fake.tool_end(&job, &call, "shell_run", "cancelled", "").await.unwrap();
        sc.fake.job_end(&job, "done", "").await.unwrap();
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn robots_working_never_touch_the_needs() {
    let sc = scene(paced(20)).await;
    patch(&sc, json!({ "leisure": false, "forced_below": 0 })).await;
    sc.w.app.hold_life_clock();
    let (before, _) = sc.w.app.need_values(sc.world);
    let started = Instant::now();
    let from = sc.s.seen.len();
    let tools = ["SearchIndexTool", "read_person", "doc_read", "web_search", "life_save"];
    let runs = futures_util::future::join_all((0..3).map(|i| {
        let fake = sc.fake.clone();
        async move {
            let bot = Fake::helper(owner(), "parent", i);
            fake.job_start(&bot).await.unwrap();
            for (k, name) in tools.iter().enumerate() {
                let call = format!("n{i}-{k}");
                assert_eq!(fake.tool_start(&bot, &call, name, json!({})).await.unwrap(), json!({ "decision": "run" }));
                fake.tool_end(&bot, &call, name, "done", "").await.unwrap();
            }
            fake.job_end(&bot, "done", "rapor").await.unwrap();
        }
    }));
    tokio::time::timeout(WAIT * 2, runs).await.expect("the robots finish");
    assert_eq!(sc.w.activity(sc.world).iter().filter(|a| a.actor == "robot").count(), 3 * tools.len());
    let (after, _) = sc.w.app.need_values(sc.world);
    let elapsed = started.elapsed().as_millis() as f64;
    let fastest = crate::rules::NEED_DECAY_MS.iter().map(|(_, ms)| *ms).min().unwrap() as f64;
    let decay = elapsed * 100.0 / fastest * sc.w.app.rules.life_pace_permille as f64 / 1000.0;
    for (n, (b, a)) in before.iter().zip(after.iter()).enumerate() {
        assert!(*a <= *b + 1e-9, "need {n} rose from {b} to {a} while only robots worked");
        assert!(*b - *a <= decay * 2.0 + 0.05, "need {n} fell from {b} to {a}, more than time alone");
    }
    assert!(
        sc.s.seen[from..].iter().all(|v| v["event"]["type"] != "activity_state"),
        "no life activity starts for a robot"
    );
}

fn parent_job(sc: &Scene, name: &str, kind: JobKind, conversation: i64) -> Value {
    let id = format!("parent-{name}");
    let bs = format!("bs-{id}");
    store::insert_job(
        &sc.w.app.db(),
        &NewJob {
            id: &id,
            world_id: sc.world,
            connection_id: sc.c,
            blackshard_job_id: Some(&bs),
            kind,
            parent_job: None,
            run_id: None,
            helper_index: None,
            title: None,
            conversation_id: Some(conversation),
        },
    )
    .unwrap();
    json!({ "id": bs, "source": "api", "owner": owner(), "conversation_id": "work-k1" })
}

fn robot(title: &str, report: &str) -> FakeRobot {
    FakeRobot {
        title: title.into(),
        report: report.into(),
        ..FakeRobot::default()
    }
}

fn reports(fake: &Fake) -> Vec<String> {
    fake.chats()
        .into_iter()
        .filter(|(b, _)| b["metadata"]["world_kind"] == "robot_report")
        .map(|(b, _)| b["messages"].as_array().unwrap().last().unwrap()["content"].as_str().unwrap().to_string())
        .collect()
}

#[tokio::test(flavor = "multi_thread")]
async fn robots_report_back_only_when_a_world_job_started_them() {
    let sc = scene(paced(20)).await;
    let conversation = store::add_conversation(&sc.w.app.db(), sc.world, "raporlar").unwrap();
    let trigger = parent_job(&sc, "trigger", JobKind::Trigger, conversation);
    let app = parent_job(&sc, "app", JobKind::AppChat, conversation);
    let wake = parent_job(&sc, "wake", JobKind::Wake, conversation);
    let a = sc.fake.spawn_robot(&trigger, "r-trigger", 0, robot("Tetik", "Tetikten gelen rapor."));
    let b = sc.fake.spawn_robot(&app, "r-app", 0, robot("Uygulama", "Uygulamadan gelen rapor."));
    a.await.unwrap();
    b.await.unwrap();
    tokio::time::sleep(Duration::from_millis(400)).await;
    assert!(
        reports(&sc.fake).is_empty(),
        "a trigger's or an app chat's robots never report: {:?}",
        reports(&sc.fake)
    );
    sc.fake
        .spawn_robot(&wake, "r-wake", 0, robot("Uyanış", "Uyanıştan gelen rapor."))
        .await
        .unwrap();
    eventually("the wake's robot reports", || !reports(&sc.fake).is_empty()).await;
    tokio::time::sleep(Duration::from_millis(400)).await;
    let sent = reports(&sc.fake);
    assert_eq!(sent.len(), 1, "{sent:?}");
    assert!(sent[0].contains("### Uyanış (done)\nUyanıştan gelen rapor."), "{}", sent[0]);
    assert!(!sent[0].contains("Tetikten") && !sent[0].contains("Uygulamadan"), "{}", sent[0]);
    let delivered: i64 =
        sc.w.app
            .db()
            .query_row(
                "SELECT count(*) FROM robot_reports WHERE world_id = ?1 AND run_id IN ('r-trigger', 'r-app') AND delivered_at IS NOT NULL",
                [sc.world],
                |r| r.get(0),
            )
            .unwrap();
    assert_eq!(delivered, 0);
}

#[tokio::test(flavor = "multi_thread")]
async fn agent_status_after_a_robot_ends_marks_only_that_robots_report_read() {
    let mut sc = scene(paced(20)).await;
    let gate = Arc::new(Notify::new());
    sc.fake.turn(Turn {
        answer: "Durumlarına baktım".into(),
        run: Some(FakeRun {
            run_id: "r-st".into(),
            robots: vec![robot("Ay", "Ay yuvarlaktır."), robot("Güneş", "Güneş sıcaktır.")],
            wait: false,
        }),
        tools: vec![FakeTool {
            name: AGENT_STATUS.into(),
            input: json!({ "run_id": "r-st", "index": 0 }),
            result: "{}".into(),
        }],
        approvals: vec![FakeApproval {
            tool: 0,
            state: "allowed",
            gate: Some(Arc::clone(&gate)),
            suggestion: None,
        }],
        ..Turn::default()
    });
    let from = sc.s.seen.len();
    sc.s.say(json!({ "type": "send", "text": "robotlar ne durumda" })).await;
    sc.fake.until_robots_done("r-st", Duration::from_secs(20)).await;
    assert_eq!(sc.fake.robots_running("r-st"), 0);
    eventually("both reports are ended", || {
        sc.w.app
            .db()
            .query_row(
                "SELECT count(*) FROM robot_reports WHERE world_id = ?1 AND run_id = 'r-st' AND ended_at IS NOT NULL",
                [sc.world],
                |r| r.get::<_, i64>(0),
            )
            .unwrap()
            == 2
    })
    .await;
    gate.notify_one();
    after(&mut sc.s, from, "the answer", |v| {
        v["event"]["type"] == "message" && v["event"]["role"] == "agent" && v["event"]["text"] == "Durumlarına baktım" && v["event"]["status"] == "done"
    })
    .await;
    eventually("the unread report goes out", || !reports(&sc.fake).is_empty()).await;
    tokio::time::sleep(Duration::from_millis(300)).await;
    let sent = reports(&sc.fake);
    assert_eq!(sent.len(), 1, "{sent:?}");
    assert!(sent[0].contains("### Güneş (done)\nGüneş sıcaktır."), "{}", sent[0]);
    assert!(
        !sent[0].contains("Ay yuvarlaktır."),
        "the robot asked about with agent_status is read: {}",
        sent[0]
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn two_app_chat_tools_at_once_walk_the_agent_to_both_items_in_order_without_the_first_tool_end() {
    let mut sc = scene(paced(20)).await;
    patch(&sc, json!({ "show_app_chats": true, "leisure": false, "forced_below": 0 })).await;
    let job = Fake::job("chat", json!({ "type": "profile", "name": "Ege" }));
    sc.fake.job_start(&job).await.unwrap();
    assert_eq!((row(&sc, &job).kind, body_of(&sc, &job)), (JobKind::AppChat, Body::Agent));
    let from = sc.s.seen.len();
    let fake = sc.fake.clone();
    let (one, two) = tokio::join!(fake.tool_start(&job, "one", "web_search", json!({})), async {
        tokio::time::sleep(Duration::from_millis(20)).await;
        fake.tool_start(&job, "two", "SearchIndexTool", json!({})).await
    });
    assert_eq!((one.unwrap(), two.unwrap()), (json!({ "decision": "run" }), json!({ "decision": "run" })));
    let (k1, first) = after(&mut sc.s, from, "the first tool", is_anim(AGENT, "web_search")).await;
    let station = first["event"]["item"].as_str().unwrap().to_string();
    assert!(station.starts_with("hacker_station"), "{station}");
    let (k2, walk) = after(&mut sc.s, k1 + 1, "the walk to the second item", is_move(AGENT)).await;
    let (_, second) = after(&mut sc.s, k2 + 1, "the second tool", is_anim(AGENT, "SearchIndexTool")).await;
    let cabinet = second["event"]["item"].as_str().unwrap().to_string();
    assert!(cabinet.starts_with("orb_cabinet"), "{cabinet}");
    let walk = Walked::of(&walk);
    assert!(distance(walk.path[0], stand(&station)) < 1e-6, "the walk leaves from the first item");
    assert!(distance(*walk.path.last().unwrap(), stand(&cabinet)) < 1e-6, "the walk ends at the second item");
    let turn = first["event"]["start"].as_i64().unwrap() + first["event"]["first_cycle_ms"].as_i64().unwrap();
    assert!(walk.start >= turn, "the agent leaves only after the first turn");
    assert!(second["event"]["start"].as_i64().unwrap() >= walk.end(), "the second tool plays on arrival");
    assert!(
        sc.fake.answered_at("two").unwrap() >= walk.end(),
        "the second call waits for the walk, not for a tool end"
    );
    assert!(sc
        .w
        .activity(sc.world)
        .iter()
        .any(|a| a.call_id.as_deref() == Some("one") && a.status == "running"));
}

#[tokio::test(flavor = "multi_thread")]
async fn in_teleport_mode_a_robot_back_at_a_full_dock_does_not_wait_for_the_lift() {
    let mut sc = scene(paced(200)).await;
    patch(&sc, json!({ "walk_mode": "teleport" })).await;
    let bots = robots(&sc, 11).await;
    let ids: Vec<String> = bots.iter().map(|b| robot_of(&sc, b)).collect();
    sc.fake.job_end(&bots[0], "done", "").await.unwrap();
    sc.s.until("the first robot settles", |v| {
        v["event"]["type"] == "robot_state"
            && v["event"]["index"] == 0
            && v["event"]["robots"].as_array().is_some_and(|r| !r.iter().any(|x| x == ids[0].as_str()))
    })
    .await;
    let from = sc.s.seen.len();
    sc.fake.job_end(&bots[10], "done", "").await.unwrap();
    let (_, full) = after(&mut sc.s, from, "the swap at the full dock", |v| {
        v["event"]["type"] == "robot_state"
            && v["event"]["index"] == 0
            && v["event"]["moves"].as_array().is_some_and(|m| m.iter().any(|m| m["kind"] == "store"))
    })
    .await;
    let moves = full["event"]["moves"].as_array().unwrap();
    let store = moves.iter().find(|m| m["kind"] == "store").unwrap();
    let settle = moves.iter().find(|m| m["kind"] == "settle" && m["actor"] == ids[10].as_str()).unwrap();
    assert_eq!(store["duration_ms"], 0, "the lift is not waited for in teleport mode");
    assert_eq!(settle["start"], store["start"], "the robot settles as soon as it is back");
}

#[test]
fn the_screen_can_never_send_an_approval_to_the_world() {
    for kind in ["approval", "approve", "allow", "allowed", "deny", "denied", "cancel"] {
        let parsed = serde_json::from_value::<ScreenMessage>(json!({ "type": kind, "job_id": "j", "call_id": "c", "state": "allowed" }));
        assert!(parsed.is_err(), "{kind}");
    }
    assert!(serde_json::from_value::<ScreenMessage>(json!({ "type": "visibility", "visible": false })).is_ok());
}

#[test]
fn corridor_pastimes_take_every_copy_the_layout_file_has() {
    let file: Value = serde_json::from_str(crate::layout::SOURCE).unwrap();
    let corridor: Vec<&Value> = file["items"].as_array().unwrap().iter().filter(|i| i["room"] == "koridor").collect();
    let chores: BTreeSet<&str> = CHORE_FIXTURES.into_iter().collect();
    let fixtures: BTreeSet<&str> = corridor.iter().map(|i| i["item"].as_str().unwrap()).filter(|k| chores.contains(k)).collect();
    assert_eq!(fixtures, BTreeSet::from(["cleaning_closet", "trash_chute"]), "the corridor's chore fixtures");
    let docks = corridor.iter().filter(|i| i["item"] == crate::rules::mops::DOCK).count();
    assert_eq!(
        docks,
        crate::rules::mops::COUNT,
        "the corridors hold the mop robots' docks, which are no pastime"
    );
    let kinds: BTreeSet<&str> = corridor
        .iter()
        .map(|i| i["item"].as_str().unwrap())
        .filter(|k| !chores.contains(k) && *k != crate::rules::mops::DOCK)
        .collect();
    let pastimes: BTreeSet<&str> = LEISURE.iter().map(|(_, item)| *item).collect();
    assert!(kinds.is_subset(&pastimes), "every other corridor item is a pastime: {kinds:?}");
    let mut many = 0;
    for kind in &kinds {
        let in_file: Vec<&str> = corridor.iter().filter(|i| i["item"] == *kind).map(|i| i["id"].as_str().unwrap()).collect();
        let used: Vec<&str> = life::copies(kind).iter().filter(|i| i.room == "koridor").map(|i| i.id.as_str()).collect();
        assert_eq!(used, in_file, "{kind}");
        if in_file.len() > 1 {
            many += 1;
        }
    }
    assert!(many >= 4, "several corridor pastimes have more than one copy");
    assert_eq!(
        life::copies("bench").iter().filter(|i| i.room == "koridor").count(),
        corridor.iter().filter(|i| i["item"] == "bench").count()
    );
}

#[test]
fn every_gym_item_fills_movement_and_no_pastime_uses_one() {
    // Both sets come from the data: the gym is whatever the layout puts in its room, and the exercises are the
    // registry. Exercises also live outside the house, in the venues that meet movement (the park's equipment and
    // the beach's lanes), so the registry is checked against the layout, not against a list written here.
    let gym: BTreeSet<&str> = house().all_items().filter(|i| i.room == "spor").map(|i| i.item.as_str()).collect();
    assert!(!gym.is_empty(), "the layout has a gym");
    let exercised: BTreeSet<&str> = EXERCISES.iter().map(|(_, item)| *item).collect();
    assert!(
        gym.is_subset(&exercised),
        "every gym item is an exercise: {:?}",
        gym.difference(&exercised).collect::<Vec<_>>()
    );
    for item in &exercised {
        let rooms: BTreeSet<&str> = house().copies_of(item).map(|i| i.room.as_str()).collect();
        assert!(!rooms.is_empty(), "the exercise item {item} stands somewhere in the layout");
        assert!(
            rooms.iter().all(|r| *r == "spor" || *r == crate::park::ROOM || *r == crate::plaj::ROOM),
            "{item} is in the gym or a venue that meets movement, not in {rooms:?}"
        );
    }
    for (variant, item) in EXERCISES {
        assert_eq!(life::item_of(EXERCISE, Some(variant)), Some(item));
    }
    assert_eq!(life::affects(EXERCISE), "movement");
    assert!(LEISURE.iter().all(|(_, item)| !gym.contains(item)), "no pastime in the gym");
    assert!(LIFE.iter().filter(|(name, ..)| *name != EXERCISE).all(|(_, _, item, _)| !gym.contains(item)));
    assert!(life::kinds().filter(|k| gym.contains(k.item)).all(|k| k.name == EXERCISE));
}

#[test]
fn a_found_path_is_smoothed_to_points_in_sight_of_each_other_with_no_corner_left_to_cut() {
    let grid = &house().grid;
    let pairs = [
        ("cryo_pod_1", "typewriter_4"),
        ("cryo_pod_1", "orb_cabinet_1"),
        ("bed_1", "dna_helix_1"),
        ("robot_station_1", "mail_tube_1"),
        ("shower_1", "hacker_station_3"),
        ("treadmill_1", "obsidian_table_2"),
    ];
    for (a, b) in pairs {
        let (from, to) = (stand(a), stand(b));
        let path = grid.route(from, to).unwrap();
        assert_eq!((path[0], *path.last().unwrap()), (from, to), "{a} → {b}");
        let cells = (distance(from, to) / grid.step) as usize;
        assert!(path.len() * 10 < cells, "{a} → {b}: {} points for {cells} cells", path.len());
        for w in path.windows(2).skip(1).take(path.len().saturating_sub(3)) {
            assert!(grid.segment_clear(w[0], w[1]), "{a} → {b}: {:?} is in sight of {:?}", w[0], w[1]);
        }
        for w in path.windows(3) {
            assert!(!grid.segment_clear(w[0], w[2]), "{a} → {b}: {:?} could be cut", w[1]);
        }
    }
    let (from, to) = (Point { x: 30.3, y: 2.0 }, Point { x: 30.3, y: 7.0 });
    assert!(grid.is_free(from) && grid.is_free(to) && grid.segment_clear(from, to));
    assert_eq!(grid.route(from, to).unwrap(), vec![from, to], "a clear line is walked straight");
}

#[test]
fn a_walk_from_beyond_the_snap_reach_is_routed_from_the_nearest_free_cell_not_drawn_straight() {
    let grid = &house().grid;
    // Off the walking grid on three sides: beyond the station hull's north-west corner (the station wraps the house on
    // the north and west since #588), east of the house and south of it.
    let lost = [Point { x: -42.0, y: -50.0 }, Point { x: 80.0, y: 20.0 }, Point { x: 26.0, y: 74.0 }];
    for from in lost {
        let to = stand("arcade_cabinet_2");
        assert!(
            !grid.is_free(from) && grid.snap(from).is_none(),
            "{from:?} is farther than the snap reach from any free cell"
        );
        let path = grid.route(from, to).unwrap_or_else(|| panic!("{from:?} has a walk"));
        let first = grid.anchor(from).map(|c| grid.center(c)).unwrap();
        assert!(grid.is_free(first), "{from:?} is routed from a free cell");
        assert_eq!(*path.last().unwrap(), to);
        for w in path.windows(2).skip(1) {
            assert!(grid.segment_clear(w[0], w[1]), "{from:?}: {:?} to {:?} crosses a wall or a piece", w[0], w[1]);
        }
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn the_path_grid_is_built_once_and_every_world_walks_on_the_same_one() {
    let fresh = crate::layout::build(
        crate::layout::parse(crate::layout::SOURCE).unwrap(),
        crate::layout::parse_outdoor(crate::layout::OUTDOOR_SOURCE).unwrap(),
    );
    let one = start().await;
    let two = start().await;
    let shared = house() as *const crate::layout::House;
    for _ in 0..1000 {
        assert!(std::ptr::eq(house(), shared), "every lookup returns the one built grid");
    }
    assert_eq!((fresh.grid.cols, fresh.grid.rows), (house().grid.cols, house().grid.rows));
    assert!((0..fresh.grid.cols * fresh.grid.rows).all(|c| fresh.grid.walkable(c) == house().grid.walkable(c)));
    drop((one, two));
}

#[test]
fn the_farthest_two_points_of_the_house_are_thirty_seconds_plus_the_walks_across_the_east_wing_the_south_extension_and_into_the_bar() {
    const SPEC_SECONDS: f64 = 30.0;
    const SPEC_WIDTH_M: f64 = 46.06;
    const SPEC_DEPTH_M: f64 = 31.64;
    const TOLERANCE: f64 = 0.1;
    assert_eq!(RULES.walk_speed_mms, 2000);
    let [left, top, right, bottom] = house()
        .raw
        .walls
        .iter()
        .fold([f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY], |[l, t, r, b], w| {
            [l.min(w.rect[0]), t.min(w.rect[1]), r.max(w.rect[2]), b.max(w.rect[3])]
        });
    let wider = crate::rules::stride_ms(right - left - SPEC_WIDTH_M, RULES.walk_speed_mms) as f64 / 1000.0;
    let deeper = crate::rules::stride_ms(bottom - top - SPEC_DEPTH_M, RULES.walk_speed_mms) as f64 / 1000.0;
    let bar = &house().raw.rooms["bar"];
    let door = house().raw.doors.iter().find(|d| d.room == "bar").expect("the bar has a door");
    assert_eq!(door.side, "alt", "the bar opens to the corridor below it");
    let entry = Point {
        x: (door.a + door.b) / 2.0,
        y: bar.y + bar.h,
    };
    let inside = house()
        .raw
        .items
        .iter()
        .filter(|i| i.room == "bar")
        .map(|i| length(&house().grid.route(entry, point(i.stand)).unwrap()))
        .fold(0.0, f64::max);
    let into_bar = crate::rules::stride_ms(inside, RULES.walk_speed_mms) as f64 / 1000.0;
    let expected = SPEC_SECONDS + wider + deeper + into_bar;
    let stocked: BTreeSet<&str> = house().raw.items.iter().map(|i| i.room.as_str()).collect();
    let mut all: Vec<(String, Point)> = house().raw.items.iter().map(|i| (i.id.clone(), point(i.stand))).collect();
    let mut bare: Vec<(&String, &crate::layout::Room)> = house().raw.rooms.iter().filter(|(name, _)| !stocked.contains(name.as_str())).collect();
    bare.sort_by(|a, b| a.0.cmp(b.0));
    all.extend(bare.into_iter().map(|(name, r)| {
        (
            name.clone(),
            Point {
                x: r.x + r.w / 2.0,
                y: r.y + r.h / 2.0,
            },
        )
    }));
    let mut pairs: Vec<(f64, usize, usize)> = Vec::new();
    for a in 0..all.len() {
        for b in a + 1..all.len() {
            pairs.push((distance(all[a].1, all[b].1), a, b));
        }
    }
    pairs.sort_by(|x, y| y.0.total_cmp(&x.0));
    let (metres, a, b) = pairs
        .iter()
        .take(20)
        .map(|(_, a, b)| (length(&house().grid.route(all[*a].1, all[*b].1).unwrap()), *a, *b))
        .fold((0.0, 0, 0), |best, p| if p.0 > best.0 { p } else { best });
    let seconds = crate::rules::stride_ms(metres, RULES.walk_speed_mms) as f64 / 1000.0;
    let band = SPEC_SECONDS..=expected * (1.0 + TOLERANCE);
    assert!(
        band.contains(&seconds),
        "{} → {}: {metres:.1} m is {seconds:.1} s, expected {expected:.1} s",
        all[a].0,
        all[b].0
    );
}

#[test]
fn a_character_within_reach_of_a_free_copy_takes_it_and_steps_straight_onto_its_stand() {
    let reach = RULES.at_copy_mm as f64 / 1000.0;
    let mut checked = 0;
    for kind in crate::body::item_kinds() {
        for copy in house().copies_of(kind) {
            let at = point(copy.stand);
            for k in 0..16 {
                let turn = k as f64 * std::f64::consts::PI / 8.0;
                let here = Point {
                    x: at.x + 0.95 * reach * turn.cos(),
                    y: at.y + 0.95 * reach * turn.sin(),
                };
                let (chosen, path) = crate::body::choice(kind, here).unwrap();
                assert_eq!(chosen, copy.id, "{} from {here:?}", copy.id);
                assert_eq!(path, vec![here, at], "{} from {here:?}: it stays there instead of routing", copy.id);
                checked += 1;
            }
        }
    }
    assert!(checked > 1000);
}
