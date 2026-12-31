use std::time::{Duration, Instant};

use serde_json::{json, Value};

use super::answered;
use crate::protocol::{Body, JobKind};
use crate::rules::{Rules, AGENT};
use crate::store;
use crate::testkit::{eventually, hold_screens, lag, of_type, quick, start_with, Fake, FakeTool, Screen, TestWorld, Turn, SOON, WAIT};

pub struct Scene {
    pub w: TestWorld,
    pub fake: Fake,
    pub c: i64,
    pub world: i64,
    pub cookie: String,
    pub s: Screen,
}

pub fn paced(pace: u64) -> Rules {
    Rules {
        pace_permille: pace,
        ..quick()
    }
}

pub async fn scene(rules: Rules) -> Scene {
    scene_with(rules, Value::Null).await
}

/// A scene whose world opens with these settings (`PATCH /api/settings`) already in place, so nothing the settings
/// turn off (a pastime, a forced need) can begin while the scene is set up.
pub async fn scene_with(rules: Rules, settings: Value) -> Scene {
    let w = start_with(rules).await;
    let (fake, c) = w.profile("ev").await;
    let key = fake.key("k1", Some("p1"));
    let (cookie, world) = w.signed_in(c, &key).await;
    if !settings.is_null() {
        let answer = w
            .http
            .patch(w.url("/api/settings"))
            .header("cookie", format!("{}={cookie}", crate::rules::COOKIE))
            .json(&settings)
            .send()
            .await
            .unwrap();
        assert_eq!(answer.status(), 200, "{settings}");
    }
    let mut s = w.screen(&cookie).await;
    answered(&mut s, "tanış").await;
    eventually("the person is learned", || w.world(world).unwrap().person_id.as_deref() == Some("p1")).await;
    no_job_running(&w, world, &mut s).await;
    Scene { w, fake, c, world, cookie, s }
}

/// Waits until no job runs in the world, then reads the screen up to now. The greeting's job ends through its own
/// hook after its answer is shown: a job a test starts while it still runs would find the body taken. Reading up to a
/// fresh snapshot leaves what the greeting sent meanwhile in `seen`, so it is never taken for what a test triggers.
pub async fn no_job_running(w: &TestWorld, world: i64, s: &mut Screen) {
    eventually("the greeting's job has ended", || {
        store::running_jobs(&w.app.db(), world).is_ok_and(|running| running.is_empty())
    })
    .await;
    s.caught_up().await;
}

pub fn owner() -> Value {
    Fake::owner("k1", Some("p1"))
}

pub fn events<'a>(s: &'a Screen, kind: &'a str) -> impl Iterator<Item = &'a Value> + 'a {
    s.seen.iter().filter(move |v| v["event"]["type"] == kind)
}

fn of_actor<'a>(s: &'a Screen, kind: &'a str, actor: &'a str) -> Vec<&'a Value> {
    events(s, kind).filter(|v| v["event"]["actor"] == actor).collect()
}

fn arrival(v: &Value) -> i64 {
    v["event"]["start"].as_i64().unwrap() + v["event"]["duration_ms"].as_i64().unwrap()
}

fn agent_starts(seen: &[Value], animation: &str) -> bool {
    seen.iter()
        .any(|v| v["event"]["type"] == "animation_start" && v["event"]["actor"] == AGENT && v["event"]["animation"] == animation)
}

fn chat_wire(sc: &Scene) -> Value {
    sc.fake.chats().last().cloned().unwrap().1
}

async fn timed(fake: &Fake, job: &Value, call: &str, name: &str, input: Value) -> (Value, u128) {
    let started = Instant::now();
    let answer = fake.tool_start(job, call, name, input).await.unwrap();
    (answer, started.elapsed().as_millis())
}

async fn walk_then_run(tool: &str, item: &str) {
    let mut sc = scene(paced(50)).await;
    sc.fake.turn(Turn {
        answer: "Buldum, işte cevap".into(),
        tools: vec![FakeTool {
            name: tool.into(),
            input: json!({ "query": "hava" }),
            result: "sonuç".into(),
        }],
        ..Turn::default()
    });
    let before = sc.s.seen.len();
    let done = answered(&mut sc.s, "hava nasıl").await;
    assert_eq!(done["event"]["text"], "Buldum, işte cevap");
    let seen = &sc.s.seen[before..];
    let walk = seen
        .iter()
        .find(|v| v["event"]["type"] == "actor_move" && v["event"]["actor"] == AGENT)
        .expect("the agent walks");
    let arrive = arrival(walk);
    let end = walk["event"]["path"].as_array().unwrap().last().unwrap().clone();
    let copy = house_copy_at(item, &end);
    let call = sc.fake.answers().last().cloned().unwrap();
    assert_eq!(call.1, json!({ "decision": "run" }));
    assert!(call.2 >= arrive, "the tool ran {} ms before the character arrived", arrive - call.2);
    let held = *sc.w.holds(sc.c, &chat_wire(&sc)).iter().max().expect("the call was held");
    let walk_ms = walk["event"]["duration_ms"].as_i64().unwrap();
    let turn = crate::anims::timing(tool).first_ms * sc.w.app.rules.pace_permille as i64 / 1000;
    assert!(held >= walk_ms - 50, "held {held} ms for a {walk_ms} ms walk");
    assert!(
        held < walk_ms + turn.max(SOON.as_millis() as i64),
        "the tool runs on arrival, not {} ms later",
        held - walk_ms
    );
    let anim = seen
        .iter()
        .find(|v| v["event"]["type"] == "animation_start" && v["event"]["animation"] == tool)
        .expect("the tool animation");
    assert_eq!(anim["event"]["item"].as_str(), Some(copy.as_str()));
    let shown = anim["event"]["start"].as_i64().unwrap() + anim["event"]["first_cycle_ms"].as_i64().unwrap();
    let first_text = seen.iter().find(|v| v["event"]["type"] == "chat_delta").expect("the answer streams");
    assert!(
        first_text["server_time"].as_i64().unwrap() >= shown,
        "the answer showed {} ms before the animation's first turn ended",
        shown - first_text["server_time"].as_i64().unwrap()
    );
    let row = sc.w.activity(sc.world).into_iter().find(|a| a.name == tool).unwrap();
    assert_eq!(
        (row.item.as_deref(), row.actor.as_str(), row.source.as_str(), row.status.as_str()),
        (Some(item), "agent", "chat", "done")
    );
    assert_eq!(sc.fake.ran(), 1);
}

fn house_copy_at(kind: &str, at: &Value) -> String {
    let (x, y) = (at["x"].as_f64().unwrap(), at["y"].as_f64().unwrap());
    crate::layout::house()
        .copies_of(kind)
        .find(|i| (i.stand[0] - x).abs() < 1e-6 && (i.stand[1] - y).abs() < 1e-6)
        .map(|i| i.id.clone())
        .unwrap_or_else(|| panic!("the walk ends at no {kind} stand: {at}"))
}

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_1_web_search_waits_for_the_walk_runs_on_arrival_and_the_answer_shows_after_the_animation() {
    walk_then_run("web_search", "hacker_station").await;
}

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_2_search_index_tool_does_the_same() {
    walk_then_run("SearchIndexTool", "orb_cabinet").await;
}

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_3_five_searches_in_a_row_on_one_item_walk_once_and_play_one_unbroken_animation() {
    let mut sc = scene(paced(400)).await;
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    let before = sc.s.seen.len();
    let calls: Vec<String> = (0..5).map(|n| format!("s{n}")).collect();
    let paused = hold_screens(&sc.w.app);
    let holds = futures_util::future::join_all(calls.iter().map(|c| timed(&sc.fake, &job, c, "SearchIndexTool", json!({ "query": c })))).await;
    assert!(holds.iter().all(|(a, _)| *a == json!({ "decision": "run" })));
    for c in &calls {
        sc.fake.tool_end(&job, c, "SearchIndexTool", "done", "bulundu").await.unwrap();
    }
    paused.release_in(300);
    sc.s.until_seen(before, "the walk and the search", |seen| {
        seen.iter().any(|v| v["event"]["type"] == "actor_move" && v["event"]["actor"] == AGENT) && agent_starts(seen, "SearchIndexTool")
    })
    .await;
    sc.s.caught_up().await;
    let seen = &sc.s.seen[before..];
    let walks = seen
        .iter()
        .filter(|v| v["event"]["type"] == "actor_move" && v["event"]["actor"] == AGENT)
        .count();
    assert_eq!(walks, 1, "one walk");
    let starts: Vec<&Value> = seen
        .iter()
        .filter(|v| v["event"]["type"] == "animation_start" && v["event"]["animation"] == "SearchIndexTool")
        .collect();
    assert_eq!(starts.len(), 1, "one animation");
    let last_run = calls.iter().filter_map(|c| sc.fake.answered_at(c)).max().unwrap();
    assert!(
        seen.iter().all(|v| !(v["event"]["type"] == "animation_stop"
            && v["event"]["animation"] == "SearchIndexTool"
            && v["event"]["at"].as_i64().unwrap() < last_run)),
        "the animation is not cut between the searches"
    );
    let turn = crate::anims::timing("SearchIndexTool").first_ms * sc.w.app.rules.pace_permille as i64 / 1000;
    let released: Vec<i64> = sc.w.released(sc.c, &job).into_iter().map(|(at, _)| at).collect();
    assert_eq!(released.len(), 5, "{released:?}");
    let spread = released.iter().max().unwrap() - released.iter().min().unwrap();
    assert!(
        spread < turn,
        "the repeats run together after the one walk, never a turn apart: {spread} ms, a turn is {turn} ms"
    );
    assert_eq!(sc.w.activity(sc.world).iter().filter(|a| a.name == "SearchIndexTool").count(), 5);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_repeated_tool_never_waits_again_and_another_tool_on_the_same_item_does_not_walk() {
    let mut sc = scene(paced(200)).await;
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    timed(&sc.fake, &job, "a", "SearchIndexTool", json!({})).await;
    sc.fake.tool_end(&job, "a", "SearchIndexTool", "done", "").await.unwrap();
    lag(&sc.w.app, 300);
    sc.s.caught_up().await;
    let before = sc.s.seen.len();
    timed(&sc.fake, &job, "b", "SearchIndexTool", json!({})).await;
    sc.fake.tool_end(&job, "b", "SearchIndexTool", "done", "").await.unwrap();
    let first_cycle = crate::anims::timing("SearchIndexTool").first_ms * sc.w.app.rules.pace_permille as i64 / 1000;
    let again = sc.w.holds(sc.c, &job)[1];
    assert!(again < first_cycle / 2, "the same tool again on the same item waits {again} ms");
    timed(&sc.fake, &job, "c", "CountTool", json!({})).await;
    let other = sc.w.holds(sc.c, &job)[2];
    lag(&sc.w.app, 300);
    sc.s.until_seen(before, "the count", |seen| agent_starts(seen, "CountTool")).await;
    sc.s.caught_up().await;
    let seen = &sc.s.seen[before..];
    assert!(
        seen.iter().all(|v| !(v["event"]["type"] == "actor_move" && v["event"]["actor"] == AGENT)),
        "no walk on the same item"
    );
    assert!(other <= first_cycle + 100, "another tool only waits out the turn: {other} ms");
    assert!(seen
        .iter()
        .any(|v| v["event"]["type"] == "animation_start" && v["event"]["animation"] == "CountTool"));
}

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_4_with_the_screen_hidden_twenty_tools_are_held_under_a_second_in_total() {
    let mut sc = scene(paced(1000)).await;
    sc.s.say(json!({ "type": "visibility", "visible": false })).await;
    eventually("the screen is hidden", || sc.w.app.screens(sc.world) == (1, 0)).await;
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    let tools = [
        "SearchIndexTool",
        "web_search",
        "read_person",
        "life_save",
        "doc_read",
        "artifact_create",
        "compose",
        "draw",
        "task_list",
        "dna_traits",
    ];
    for n in 0..20 {
        let name = tools[n % tools.len()];
        let call = format!("h{n}");
        let (answer, _) = timed(&sc.fake, &job, &call, name, json!({ "kind": "document" })).await;
        assert_eq!(answer, json!({ "decision": "run" }));
        sc.fake.tool_end(&job, &call, name, "done", "").await.unwrap();
    }
    let holds = sc.w.holds(sc.c, &job);
    assert_eq!(holds.len(), 20);
    let total: i64 = holds.iter().sum();
    assert!(total < 1000, "twenty tools are held {total} ms in total: {holds:?}");
    sc.s.until("a direct placement", |v| {
        v["event"]["type"] == "actor_teleport" && v["event"]["duration_ms"] == 0
    })
    .await;
    assert!(events(&sc.s, "actor_move").all(|v| v["event"]["actor"] != AGENT || arrival(v) < crate::db::now_ms() - 1000 || v["event"]["duration_ms"] == 0));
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

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_5_with_four_robots_on_an_item_the_agent_queues_fifth_and_takes_the_first_copy_freed() {
    let mut sc = scene(paced(20)).await;
    let bots = robots(&sc, 4).await;
    let names: Vec<String> = (0..bots.len()).map(|i| format!("r{i}")).collect();
    let held = futures_util::future::join_all(bots.iter().zip(&names).map(|(b, n)| timed(&sc.fake, b, n, "SearchIndexTool", json!({})))).await;
    assert!(held.iter().all(|(a, _)| *a == json!({ "decision": "run" })));
    let robot_ids: Vec<String> = bots
        .iter()
        .map(|b| {
            let row = store::job_by_blackshard(&sc.w.app.db(), sc.c, b["id"].as_str().unwrap()).unwrap().unwrap();
            assert_eq!(row.embodied, Body::Robot);
            crate::body::robot_actor(&row.id)
        })
        .collect();
    assert!(sc
        .w
        .app
        .owners(sc.world, "orb_cabinet")
        .iter()
        .all(|o| o.as_ref().is_some_and(|o| robot_ids.contains(o))));
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    let fake = sc.fake.clone();
    let agent_job = job.clone();
    let agent = tokio::spawn(async move { fake.tool_start(&agent_job, "a1", "SearchIndexTool", json!({})).await.unwrap() });
    sc.s.until("the agent in the queue", |v| {
        v["event"]["type"] == "item_state" && v["event"]["kind"] == "orb_cabinet" && v["event"]["queue"] == json!([AGENT])
    })
    .await;
    tokio::time::sleep(Duration::from_millis(200)).await;
    assert!(sc.fake.answered_at("a1").is_none(), "the agent waits in the queue");
    let freed =
        sc.w.app
            .owners(sc.world, "orb_cabinet")
            .iter()
            .position(|o| o.as_deref() == Some(robot_ids[2].as_str()))
            .unwrap();
    sc.fake.tool_end(&bots[2], "r2", "SearchIndexTool", "done", "").await.unwrap();
    assert_eq!(agent.await.unwrap(), json!({ "decision": "run" }));
    let owners = sc.w.app.owners(sc.world, "orb_cabinet");
    assert_eq!(owners[freed].as_deref(), Some(AGENT), "the agent takes the copy robot 2 freed");
    for (i, id) in robot_ids.iter().enumerate().filter(|(i, _)| *i != 2) {
        assert!(owners.iter().any(|o| o.as_deref() == Some(id.as_str())), "robot {i} keeps its copy");
    }
    let queued = of_actor(&sc.s, "animation_start", AGENT)
        .into_iter()
        .any(|v| v["event"]["animation"] == "queue");
    assert!(queued, "the agent waits with the queue animation");
}

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_6_ten_robots_wanting_two_items_crosswise_all_finish_without_a_deadlock() {
    let sc = scene(paced(10)).await;
    let bots = robots(&sc, 10).await;
    let started = Instant::now();
    let runs = futures_util::future::join_all(bots.iter().enumerate().map(|(i, bot)| {
        let fake = sc.fake.clone();
        let bot = bot.clone();
        async move {
            for k in 0..4 {
                let name = if (i + k) % 2 == 0 { "SearchIndexTool" } else { "read_person" };
                let call = format!("r{i}-{k}");
                let answer = fake.tool_start(&bot, &call, name, json!({})).await.unwrap();
                assert_eq!(answer, json!({ "decision": "run" }));
                fake.tool_end(&bot, &call, name, "done", "").await.unwrap();
            }
            fake.job_end(&bot, "done", "rapor").await.unwrap();
        }
    }));
    tokio::time::timeout(Duration::from_secs(60), runs).await.expect("no deadlock");
    assert!(started.elapsed() < Duration::from_secs(60));
    assert_eq!(sc.w.activity(sc.world).iter().filter(|a| a.actor == "robot" && a.status == "done").count(), 40);
    eventually("every copy is free again", || {
        ["orb_cabinet", "hologram"]
            .iter()
            .all(|k| sc.w.app.owners(sc.world, k).iter().all(Option::is_none))
    })
    .await;
}

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_33_four_robots_thinking_between_tools_give_the_agent_a_copy_without_waiting() {
    let mut sc = scene(paced(50)).await;
    let bots = robots(&sc, 4).await;
    for (i, b) in bots.iter().enumerate() {
        let call = format!("r{i}");
        sc.fake.tool_start(b, &call, "SearchIndexTool", json!({})).await.unwrap();
        sc.fake.tool_end(b, &call, "SearchIndexTool", "done", "").await.unwrap();
    }
    for b in &bots {
        let id = crate::body::robot_actor(&store::job_by_blackshard(&sc.w.app.db(), sc.c, b["id"].as_str().unwrap()).unwrap().unwrap().id);
        sc.s.until("the robot thinks between tools", |v| {
            v["event"]["type"] == "animation_start" && v["event"]["actor"] == id.as_str() && v["event"]["animation"] == "think"
        })
        .await;
    }
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    let before = sc.s.seen.len();
    let (answer, _) = timed(&sc.fake, &job, "a1", "SearchIndexTool", json!({})).await;
    assert_eq!(answer, json!({ "decision": "run" }));
    let walk =
        sc.s.until("the agent walk", |v| v["event"]["type"] == "actor_move" && v["event"]["actor"] == AGENT)
            .await;
    let walk_ms = walk["event"]["duration_ms"].as_i64().unwrap();
    let held = sc.w.holds(sc.c, &job)[0];
    assert!(
        held < walk_ms + SOON.as_millis() as i64,
        "held {held} ms for a {walk_ms} ms walk: the agent never waits on the thinking robots"
    );
    assert!(
        sc.s.seen[before..]
            .iter()
            .all(|v| !(v["event"]["type"] == "item_state" && v["event"]["queue"].as_array().is_some_and(|q| !q.is_empty()))),
        "nobody queues"
    );
    assert!(sc.w.app.owners(sc.world, "orb_cabinet").iter().any(|o| o.as_deref() == Some(AGENT)));
}

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_37_two_tools_at_once_from_an_app_chat_go_in_order_even_without_the_first_tool_end() {
    let sc = scene(paced(20)).await;
    let on =
        sc.w.http
            .patch(sc.w.url("/api/settings"))
            .header("cookie", format!("engram_world={}", sc.cookie))
            .json(&json!({ "show_app_chats": true }))
            .send()
            .await
            .unwrap();
    assert_eq!(on.status(), 200);
    let job = Fake::job("chat", json!({ "type": "profile", "name": "Ege" }));
    sc.fake.job_start(&job).await.unwrap();
    let row =
        sc.w.jobs(sc.world)
            .into_iter()
            .find(|j| j.blackshard_job_id.as_deref() == job["id"].as_str())
            .unwrap();
    assert_eq!((row.kind, row.embodied), (JobKind::AppChat, Body::Agent));
    let (first, second) = tokio::join!(timed(&sc.fake, &job, "one", "web_search", json!({})), async {
        tokio::time::sleep(Duration::from_millis(20)).await;
        timed(&sc.fake, &job, "two", "SearchIndexTool", json!({})).await
    });
    assert_eq!((first.0, second.0.clone()), (json!({ "decision": "run" }), json!({ "decision": "run" })));
    let (one, two) = (sc.fake.answered_at("one").unwrap(), sc.fake.answered_at("two").unwrap());
    let turn = crate::anims::timing("web_search").first_ms * sc.w.app.rules.pace_permille as i64 / 1000;
    assert!(two >= one + turn, "the second waits for the first animation's turn: {} ms", two - one);
    assert!(sc
        .w
        .activity(sc.world)
        .iter()
        .any(|a| a.call_id.as_deref() == Some("one") && a.status == "running"));
}

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_31_a_message_without_tools_stands_up_thinks_and_talks_without_holding_or_logging() {
    let mut sc = scene(paced(20)).await;
    let before = sc.s.seen.len();
    let sent = Instant::now();
    let done = answered(&mut sc.s, "nasılsın").await;
    assert_eq!(done["event"]["status"], "done");
    assert!(sent.elapsed() < WAIT);
    let seen = &sc.s.seen[before..];
    let order: Vec<&str> = seen
        .iter()
        .filter(|v| v["event"]["type"] == "animation_start" && v["event"]["actor"] == AGENT)
        .filter_map(|v| v["event"]["animation"].as_str())
        .collect();
    let think = order.iter().position(|a| *a == "think").expect("thinks");
    let talk = order.iter().position(|a| *a == "talk").unwrap_or_else(|| {
        panic!(
            "talks: {order:?} {:#?}",
            seen.iter()
                .map(|v| (v["event"]["type"].clone(), v["event"]["animation"].clone(), v["event"]["actor"].clone()))
                .collect::<Vec<_>>()
        )
    });
    assert!(think < talk, "{order:?}");
    let started = seen
        .iter()
        .find(|v| v["event"]["type"] == "animation_start" && v["event"]["animation"] == "think")
        .unwrap();
    let message = seen.iter().find(|v| v["event"]["type"] == "message" && v["event"]["role"] == "person").unwrap();
    assert!(
        started["server_time"].as_i64().unwrap() - message["server_time"].as_i64().unwrap() < 1000,
        "stands up within a second"
    );
    assert!(sc.w.activity(sc.world).is_empty(), "moments without tools are never logged");
}

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_13_a_job_stopped_mid_walk_never_runs_its_tool_and_frees_the_character() {
    let mut sc = scene(paced(1000)).await;
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    let fake = sc.fake.clone();
    let held_job = job.clone();
    let held = tokio::spawn(async move { fake.tool_start(&held_job, "w1", "web_search", json!({})).await.unwrap() });
    let walk =
        sc.s.until("the walk", |v| v["event"]["type"] == "actor_move" && v["event"]["actor"] == AGENT)
            .await;
    sc.fake.job_end(&job, "stopped", "").await.unwrap();
    let answer = tokio::time::timeout(WAIT, held).await.expect("released").unwrap();
    assert!(sc.fake.answered_at("w1").unwrap() < arrival(&walk), "released before the walk would have ended");
    assert_eq!(answer["decision"], "deny");
    sc.s.until("the stopped pose", |v| {
        v["event"]["type"] == "animation_start" && v["event"]["actor"] == AGENT && v["event"]["animation"] == "stopped"
    })
    .await;
    assert!(sc.w.app.owners(sc.world, "hacker_station").iter().all(Option::is_none));
    let row = sc.w.activity(sc.world).into_iter().find(|a| a.call_id.as_deref() == Some("w1")).unwrap();
    assert_eq!(row.status, "cancelled");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_refused_chat_after_a_stop_shows_the_puzzled_reaction_not_the_stopped_pose() {
    let mut sc = scene(paced(50)).await;
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    sc.fake.job_end(&job, "stopped", "").await.unwrap();
    sc.s.until("the stopped pose", |v| {
        v["event"]["type"] == "animation_start" && v["event"]["actor"] == AGENT && v["event"]["animation"] == "stopped"
    })
    .await;
    sc.fake.switch_services(false, true);
    let from = sc.s.mark();
    sc.s.say(json!({ "type": "send", "text": "bu hata alacak" })).await;
    sc.s.until("the refused answer", |v| v["event"]["type"] == "message" && v["event"]["status"] == "error")
        .await;
    sc.s.until_from(from, "the puzzled reaction", |v| {
        v["event"]["type"] == "animation_start" && v["event"]["actor"] == AGENT && v["event"]["animation"] == "error"
    })
    .await;
    sc.s.until("back to rest", |v| {
        v["event"]["type"] == "animation_start" && v["event"]["actor"] == AGENT && v["event"]["animation"] == "idle"
    })
    .await;
}

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_35_a_screen_with_a_clock_ten_minutes_ahead_puts_the_character_where_the_server_has_it() {
    let mut sc = scene(paced(200)).await;
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    let fake = sc.fake.clone();
    let held_job = job.clone();
    let held = tokio::spawn(async move { fake.tool_start(&held_job, "w1", "web_search", json!({})).await.unwrap() });
    let walk =
        sc.s.until("the walk", |v| v["event"]["type"] == "actor_move" && v["event"]["actor"] == AGENT)
            .await;
    let received = crate::db::now_ms();
    let skew = 10 * 60 * 1000;
    let offset = walk["server_time"].as_i64().unwrap() - (received + skew);
    let path: Vec<crate::protocol::Point> = serde_json::from_value(walk["event"]["path"].clone()).unwrap();
    let stride = crate::rules::stride_ms(
        crate::path::length(&serde_json::from_value::<Vec<crate::protocol::Point>>(walk["event"]["path"].clone()).unwrap()),
        sc.w.app.rules.walk_speed_mms,
    ) * sc.w.app.rules.pace_permille as i64
        / 1000;
    let hold = walk["event"]["hold_ms"].as_i64().unwrap();
    let turn = sc.w.app.rules.turn_allow_ms as i64 * sc.w.app.rules.pace_permille as i64 / 1000;
    let walking = walk["event"]["duration_ms"].as_i64().unwrap() - hold;
    assert!(
        (walking - stride).abs() <= 1 || (walking - stride - turn).abs() <= 1,
        "the walk says when walking starts: {walking} ms for a {stride} ms stride"
    );
    let cut = crate::anims::cut_ms(crate::anims::THINK, sc.w.app.rules.exit_cut_ms as i64) * sc.w.app.rules.pace_permille as i64 / 1000;
    let longest = crate::anims::all().iter().map(|a| crate::anims::timing(&a.id).exit_ms).max().unwrap_or(0) * sc.w.app.rules.pace_permille as i64 / 1000;
    assert!(hold > 0 && hold <= cut.max(longest), "the walk waits for the exit before it: {hold} ms");
    let position_on_screen = |at_skewed_clock: i64| {
        let server_now = at_skewed_clock + offset;
        let t = (server_now - walk["event"]["start"].as_i64().unwrap() - hold) as f64 / (walk["event"]["duration_ms"].as_i64().unwrap() - hold) as f64;
        crate::path::along(&path, crate::path::length(&path) * t.clamp(0.0, 1.0))
    };
    tokio::time::sleep(Duration::from_millis(300)).await;
    let screen = position_on_screen(crate::db::now_ms() + skew);
    let server = sc.w.app.actor_position(sc.world, AGENT).unwrap();
    assert!(crate::path::distance(screen, server) < 0.25, "screen {screen:?} server {server:?}");
    let mut late = sc.w.screen(&sc.cookie).await;
    let snapshot = late.until("the snapshot", of_type("snapshot")).await;
    let agent = snapshot["event"]["actors"]
        .as_array()
        .unwrap()
        .iter()
        .find(|a| a["actor"] == AGENT)
        .unwrap()
        .clone();
    assert_eq!(agent["walking"]["start"], walk["event"]["start"], "a screen opened mid-walk gets the same walk");
    assert!(snapshot["server_time"].as_i64().is_some());
    sc.fake.job_end(&job, "done", "").await.unwrap();
    let _ = held.await;
}

#[tokio::test(flavor = "multi_thread")]
async fn hiding_the_screen_mid_walk_releases_the_held_call_and_places_the_character_at_the_item() {
    let mut sc = scene(paced(200)).await;
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    let fake = sc.fake.clone();
    let held_job = job.clone();
    let held = tokio::spawn(async move { fake.tool_start(&held_job, "w1", "web_search", json!({})).await.unwrap() });
    let walk =
        sc.s.until("the walk", |v| v["event"]["type"] == "actor_move" && v["event"]["actor"] == AGENT)
            .await;
    assert!(walk["event"]["duration_ms"].as_i64().unwrap() > 2000);
    sc.s.say(json!({ "type": "visibility", "visible": false })).await;
    let answer = tokio::time::timeout(WAIT, held).await.expect("released").unwrap();
    assert_eq!(answer, json!({ "decision": "run" }));
    assert!(sc.fake.answered_at("w1").unwrap() < arrival(&walk), "released before the walk would have ended");
    let end = walk["event"]["path"].as_array().unwrap().last().unwrap().clone();
    let placed =
        sc.s.until("the placement", |v| v["event"]["type"] == "actor_teleport" && v["event"]["actor"] == AGENT)
            .await;
    assert_eq!(placed["event"]["at"], end);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_closed_world_and_a_bodiless_job_never_hold_or_take_a_copy() {
    let sc = scene(paced(1000)).await;
    let app_chat = Fake::job("chat", json!({ "type": "person", "person_id": "p1", "name": "Ada" }));
    sc.fake.job_start(&app_chat).await.unwrap();
    let (answer, _) = timed(&sc.fake, &app_chat, "b1", "web_search", json!({})).await;
    assert_eq!(answer, json!({ "decision": "run" }));
    assert!(sc.w.holds(sc.c, &app_chat).is_empty(), "a bodiless job is never held");
    assert!(sc.w.app.owners(sc.world, "hacker_station").iter().all(Option::is_none));
    let row = sc.w.activity(sc.world).into_iter().find(|a| a.call_id.as_deref() == Some("b1")).unwrap();
    assert_eq!(row.item.as_deref(), Some("hacker_station"), "bodiless tools are still logged with their item");
    drop(sc.s);
    eventually("the world closes", || !sc.w.app.is_open(sc.world)).await;
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    let (answer, _) = timed(&sc.fake, &job, "c1", "web_search", json!({})).await;
    assert_eq!(answer, json!({ "decision": "run" }));
    assert!(sc.w.holds(sc.c, &job).is_empty(), "a closed world never holds");
    assert!(sc.w.app.owners(sc.world, "hacker_station").iter().all(Option::is_none));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_higher_priority_job_takes_the_body_releases_the_held_call_and_hands_it_back_when_done() {
    let mut sc = scene(paced(200)).await;
    let trigger = Fake::job("trigger", owner());
    sc.fake.job_start(&trigger).await.unwrap();
    let fake = sc.fake.clone();
    let held_job = trigger.clone();
    let held = tokio::spawn(async move { fake.tool_start(&held_job, "t1", "web_search", json!({})).await.unwrap() });
    sc.s.until("the trigger walks", |v| v["event"]["type"] == "actor_move" && v["event"]["actor"] == AGENT)
        .await;
    let wake = Fake::job("trigger", owner());
    sc.fake.job_start(&wake).await.unwrap();
    let wake_row =
        sc.w.jobs(sc.world)
            .into_iter()
            .find(|j| j.blackshard_job_id.as_deref() == wake["id"].as_str())
            .unwrap();
    assert_eq!(wake_row.embodied, Body::None, "equal priority runs bodiless");
    let (answer, _) = timed(&sc.fake, &wake, "w1", "SearchIndexTool", json!({})).await;
    assert_eq!(answer, json!({ "decision": "run" }));
    assert!(sc.w.holds(sc.c, &wake).is_empty(), "a bodiless job is never held");
    let chat = Fake::job("api", owner());
    let mut chat = chat;
    let started = std::sync::Arc::new(tokio::sync::Notify::new());
    let hold = std::sync::Arc::new(tokio::sync::Notify::new());
    sc.fake.turn(Turn {
        answer: "geldim".into(),
        started: Some(started.clone()),
        hold: Some(hold.clone()),
        ..Turn::default()
    });
    sc.s.say(json!({ "type": "send", "text": "bana bak" })).await;
    started.notified().await;
    let answer = tokio::time::timeout(Duration::from_secs(1), held)
        .await
        .expect("the displaced call runs at once")
        .unwrap();
    assert_eq!(answer, json!({ "decision": "run" }));
    let jobs = sc.w.jobs(sc.world);
    let chat_row = jobs.iter().find(|j| j.kind == JobKind::Chat && j.status == "running").unwrap();
    assert_eq!(chat_row.embodied, Body::Agent);
    assert_eq!(
        jobs.iter().find(|j| j.blackshard_job_id.as_deref() == trigger["id"].as_str()).unwrap().embodied,
        Body::None
    );
    assert!(
        sc.w.app.owners(sc.world, "hacker_station").iter().all(Option::is_none),
        "the displaced job's copy is released"
    );
    chat["id"] = json!(chat_row.blackshard_job_id.clone().unwrap());
    hold.notify_one();
    eventually("the chat ends and the oldest trigger gets the body", || {
        sc.w.jobs(sc.world)
            .iter()
            .any(|j| j.blackshard_job_id.as_deref() == trigger["id"].as_str() && j.embodied == Body::Agent)
    })
    .await;
    let back = timed(&sc.fake, &trigger, "t2", "SearchIndexTool", json!({})).await;
    assert_eq!(back.0, json!({ "decision": "run" }));
    assert!(back.1 > 100, "the body is back, so the walk is held again");
}

#[tokio::test(flavor = "multi_thread")]
async fn an_approval_lights_the_lock_holds_the_copy_and_the_next_tool_waits_for_it() {
    let mut sc = scene(paced(20)).await;
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    timed(&sc.fake, &job, "s1", "shell_run", json!({ "command": "ls" })).await;
    let from = sc.s.mark();
    sc.fake.approval(&job, "s1", "shell_run", "waiting").await.unwrap();
    let locked =
        sc.s.until_from(from, "the lock", |v| {
            v["event"]["type"] == "item_state"
                && v["event"]["kind"] == "hacker_station"
                && v["event"]["copies"].as_array().unwrap().iter().any(|c| c["lock"] == true)
        })
        .await;
    assert!(locked["event"]["copies"]
        .as_array()
        .unwrap()
        .iter()
        .any(|c| c["owner"] == AGENT && c["lock"] == true));
    let approval = sc.s.until_from(from, "the approval", of_type("approval")).await;
    assert_eq!(
        (approval["event"]["state"].clone(), approval["event"]["tool"].clone()),
        (json!("waiting"), json!("shell_run"))
    );
    sc.s.until_from(from, "the wave", |v| {
        v["event"]["type"] == "animation_start" && v["event"]["animation"] == "approval"
    })
    .await;
    let fake = sc.fake.clone();
    let next_job = job.clone();
    let next = tokio::spawn(async move { fake.tool_start(&next_job, "n1", "SearchIndexTool", json!({})).await.unwrap() });
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert!(
        sc.fake.answered_at("n1").is_none(),
        "a tool waiting for approval keeps its copy and the character"
    );
    assert!(sc.w.app.owners(sc.world, "hacker_station").iter().any(|o| o.as_deref() == Some(AGENT)));
    sc.fake.approval(&job, "s1", "shell_run", "allowed").await.unwrap();
    sc.s.until("the lock goes off", |v| {
        v["event"]["type"] == "item_state"
            && v["event"]["kind"] == "hacker_station"
            && v["event"]["copies"].as_array().unwrap().iter().all(|c| c["lock"] == false)
    })
    .await;
    sc.fake.tool_end(&job, "s1", "shell_run", "done", "").await.unwrap();
    assert_eq!(next.await.unwrap(), json!({ "decision": "run" }));
    let snapshot = {
        let mut again = sc.w.screen(&sc.cookie).await;
        again.until("snapshot", of_type("snapshot")).await
    };
    assert!(snapshot["event"]["approvals"].as_array().unwrap().is_empty());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_reconnecting_screen_sees_the_approval_wait_exactly_as_the_live_screen_got_it() {
    let mut sc = scene(paced(20)).await;
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    timed(&sc.fake, &job, "s1", "shell_run", json!({ "command": "ls" })).await;
    sc.fake.approval(&job, "s1", "shell_run", "waiting").await.unwrap();
    let live =
        sc.s.until("the wait", |v| v["event"]["type"] == "animation_start" && v["event"]["animation"] == "approval")
            .await;
    let snapshot = {
        let mut again = sc.w.screen(&sc.cookie).await;
        again.until("snapshot", of_type("snapshot")).await
    };
    let agent = snapshot["event"]["actors"]
        .as_array()
        .unwrap()
        .iter()
        .find(|a| a["actor"] == AGENT)
        .unwrap()
        .clone();
    let mut shown = live["event"].clone();
    shown.as_object_mut().unwrap().remove("type");
    assert_eq!(agent["animation"], shown, "the snapshot shows the same wait, item and start");
    sc.fake.approval(&job, "s1", "shell_run", "allowed").await.unwrap();
    sc.s.until("the tool again", |v| {
        v["event"]["type"] == "animation_start" && v["event"]["animation"] == "shell_run"
    })
    .await;
    let after = {
        let mut again = sc.w.screen(&sc.cookie).await;
        again.until("snapshot", of_type("snapshot")).await
    };
    let agent = after["event"]["actors"]
        .as_array()
        .unwrap()
        .iter()
        .find(|a| a["actor"] == AGENT)
        .unwrap()
        .clone();
    assert_eq!(agent["animation"]["animation"], "shell_run", "once allowed, the tool shows again");
}

#[tokio::test(flavor = "multi_thread")]
async fn world_refusing_one_of_its_own_tools_shrugs_as_when_it_refuses_a_hooked_one() {
    let mut sc = scene(paced(20)).await;
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    let from = sc.s.seen.len();
    let (failed, answer) = sc
        .fake
        .world_tool(crate::living::LIVE, json!({ "activities": [{ "type": "no_such_thing" }] }), &job)
        .await;
    assert!(failed, "{answer}");
    sc.s.until("a shrug", |v| {
        v["event"]["type"] == "animation_start" && v["event"]["actor"] == AGENT && v["event"]["animation"] == "denied"
    })
    .await;
    assert!(sc.s.seen.len() > from);
    let db = sc.w.app.db();
    let row = crate::store::job_by_blackshard(&db, sc.c, job["id"].as_str().unwrap()).unwrap().unwrap();
    crate::store::start_activity(
        &db,
        &crate::store::NewActivity {
            world_id: sc.world,
            job_id: &row.id,
            call_id: "c-x",
            name: "shell_run",
            item: None,
            actor: AGENT,
            source: "chat",
            input: "{}",
            status: "denied",
        },
    )
    .unwrap();
    crate::store::end_activity(&db, &row.id, "c-x", "error", "late end").unwrap();
    let status: String = db.query_row("SELECT status FROM activity_log WHERE call_id = 'c-x'", [], |r| r.get(0)).unwrap();
    assert_eq!(status, "denied", "a refused step stays refused whatever end comes after it");
}

#[tokio::test(flavor = "multi_thread")]
async fn world_writing_tools_are_denied_in_world_chats_with_the_world_way_and_robots_are_never_held_on_phones() {
    let mut sc = scene(paced(20)).await;
    let started = std::sync::Arc::new(tokio::sync::Notify::new());
    let hold = std::sync::Arc::new(tokio::sync::Notify::new());
    sc.fake.turn(Turn {
        answer: "tamam".into(),
        started: Some(started.clone()),
        hold: Some(hold.clone()),
        ..Turn::default()
    });
    sc.s.say(json!({ "type": "send", "text": "yaz bana" })).await;
    started.notified().await;
    let (_, chat_job) = sc.fake.chats().last().cloned().unwrap();
    for (tool, word) in [
        ("reach_out", "Cevabın"),
        ("reach_out_list", "chat_history"),
        ("proactive_update", "wake_settings"),
    ] {
        let answer = sc.fake.tool_start(&chat_job, &format!("d-{tool}"), tool, json!({})).await.unwrap();
        assert_eq!(answer["decision"], "deny", "{tool}");
        let reason = answer["reason"].as_str().unwrap();
        assert!(reason.contains(word) && !reason.contains(" / "), "{reason}");
    }
    let denied: Vec<String> = sc.w.activity(sc.world).into_iter().filter(|a| a.status == "denied").map(|a| a.name).collect();
    assert_eq!(denied, vec!["reach_out", "reach_out_list", "proactive_update"]);
    sc.s.until("a shrug", |v| v["event"]["type"] == "animation_start" && v["event"]["animation"] == "denied")
        .await;
    hold.notify_one();
    eventually("the chat gives the body back", || {
        sc.w.jobs(sc.world).iter().all(|j| j.kind != JobKind::Chat || j.status != "running")
    })
    .await;
    let trigger = Fake::job("trigger", owner());
    sc.fake.job_start(&trigger).await.unwrap();
    for tool in ["reach_out", "ask_user", "agent_status", "result_page"] {
        let (answer, _) = timed(&sc.fake, &trigger, &format!("p-{tool}"), tool, json!({})).await;
        assert_eq!(answer, json!({ "decision": "run" }), "{tool}");
    }
    assert!(sc.w.holds(sc.c, &trigger).is_empty(), "phones, agent tools and result_page run at once");
    sc.s.until("the phone plays in place", |v| {
        v["event"]["type"] == "animation_start" && v["event"]["animation"] == "ask_user"
    })
    .await;
    assert!(sc.w.activity(sc.world).iter().filter(|a| a.name == "ask_user").all(|a| a.item.is_none()));
}

#[tokio::test(flavor = "multi_thread")]
async fn artifact_tools_pick_the_typewriter_or_the_board_from_the_kind_they_learn() {
    let mut sc = scene(paced(20)).await;
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    timed(
        &sc.fake,
        &job,
        "a1",
        "artifact_create",
        json!({ "title": "plan", "kind": "slides", "content": "# a" }),
    )
    .await;
    sc.fake
        .tool_end(
            &job,
            "a1",
            "artifact_create",
            "done",
            &json!({ "artifact": { "id": "art-9", "kind": "slides", "title": "plan" } }).to_string(),
        )
        .await
        .unwrap();
    timed(&sc.fake, &job, "a2", "artifact_view", json!({ "id": "art-9" })).await;
    sc.fake.tool_end(&job, "a2", "artifact_view", "done", "").await.unwrap();
    timed(&sc.fake, &job, "a3", "artifact_list", json!({})).await;
    let items: Vec<(String, Option<String>)> = sc.w.activity(sc.world).into_iter().map(|a| (a.name, a.item)).collect();
    assert_eq!(
        items,
        vec![
            ("artifact_create".to_string(), Some("whiteboard".to_string())),
            ("artifact_view".to_string(), Some("whiteboard".to_string())),
            ("artifact_list".to_string(), Some("typewriter".to_string())),
        ]
    );
    sc.s.until("the board animation", |v| {
        v["event"]["type"] == "animation_start" && v["event"]["animation"] == "artifact_view.whiteboard"
    })
    .await;
}

#[tokio::test(flavor = "multi_thread")]
async fn outside_tools_go_to_the_plasma_core_and_unknown_built_ins_warn_in_the_log() {
    let sc = scene(paced(20)).await;
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    timed(&sc.fake, &job, "x1", "takvim__list_events", json!({})).await;
    sc.fake.tool_end(&job, "x1", "takvim__list_events", "done", "").await.unwrap();
    timed(&sc.fake, &job, "x2", "brand_new_tool", json!({})).await;
    sc.fake.tool_end(&job, "x2", "brand_new_tool", "done", "").await.unwrap();
    let held_before = sc.w.holds(sc.c, &job).len();
    let (answer, _) = timed(&sc.fake, &job, "x3", "codex_apply_patch", json!({})).await;
    assert_eq!(answer, json!({ "decision": "run" }));
    assert_eq!(sc.w.holds(sc.c, &job).len(), held_before, "codex tools already run, nothing waits");
    let items: Vec<Option<String>> = sc.w.activity(sc.world).into_iter().map(|a| a.item).collect();
    assert_eq!(
        items,
        vec![Some("plasma_core".into()), Some("plasma_core".into()), Some("hacker_station".into())]
    );
    let logs = sc.w.logs.all();
    assert!(logs.contains("tool_unrecognized") && logs.contains("brand_new_tool"), "{logs}");
    assert!(!logs.contains("takvim__list_events\",\"event\":\"tool_unrecognized"));
}

#[tokio::test(flavor = "multi_thread")]
async fn walk_mode_speed_and_copy_count_come_from_the_persons_settings() {
    let mut sc = scene(paced(20)).await;
    let patch = |body: Value| {
        sc.w.http
            .patch(sc.w.url("/api/settings"))
            .header("cookie", format!("engram_world={}", sc.cookie))
            .json(&body)
            .send()
    };
    assert_eq!(patch(json!({ "walk_speed": 9.0 })).await.unwrap().status(), 400);
    assert_eq!(patch(json!({ "copies": 0 })).await.unwrap().status(), 400);
    let from = sc.s.mark();
    let set = patch(json!({ "walk_mode": "teleport", "copies": 1 })).await.unwrap();
    assert_eq!(set.status(), 200);
    let body: Value = set.json().await.unwrap();
    assert_eq!((body["walk_mode"].clone(), body["copies"].clone()), (json!("teleport"), json!(1)));
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    timed(&sc.fake, &job, "t1", "web_search", json!({})).await;
    let jump =
        sc.s.until("a teleport", |v| v["event"]["type"] == "actor_teleport" && v["event"]["actor"] == AGENT)
            .await;
    let pace = sc.w.app.rules.pace_permille;
    let cut = crate::anims::cut_ms(crate::anims::THINK, sc.w.app.rules.exit_cut_ms as i64) as u64 * pace / 1000;
    let hold = jump["event"]["hold_ms"].as_u64().unwrap();
    assert_eq!(jump["event"]["duration_ms"].as_u64().unwrap(), sc.w.app.rules.teleport_ms * pace / 1000 + hold);
    let longest = crate::anims::all().iter().map(|a| crate::anims::timing(&a.id).exit_ms).max().unwrap_or(0) as u64 * pace / 1000;
    assert!(hold > 0 && hold <= cut.max(longest), "the teleport waits for the exit before it: {hold} ms");
    let state =
        sc.s.until_from(from, "one active copy", |v| {
            v["event"]["type"] == "item_state" && v["event"]["kind"] == "orb_cabinet"
        })
        .await;
    let active = state["event"]["copies"].as_array().unwrap().iter().filter(|c| c["active"] == true).count();
    assert_eq!(active, 1);
    let bot = robots(&sc, 1).await.remove(0);
    timed(&sc.fake, &bot, "r1", "SearchIndexTool", json!({})).await;
    let fake = sc.fake.clone();
    let agent_job = job.clone();
    let waiting = tokio::spawn(async move { fake.tool_start(&agent_job, "t2", "SearchIndexTool", json!({})).await.unwrap() });
    sc.s.until("the agent queues for the only copy", |v| {
        v["event"]["type"] == "item_state" && v["event"]["queue"] == json!([AGENT])
    })
    .await;
    sc.fake.job_end(&bot, "done", "").await.unwrap();
    assert_eq!(waiting.await.unwrap(), json!({ "decision": "run" }));
    let stored = sc.w.app.settings_of(sc.world);
    assert_eq!((stored.walk_mode, stored.copies), (crate::protocol::WalkMode::Teleport, 1));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_missing_tool_end_is_cancelled_when_the_job_ends_and_its_copy_is_released() {
    let sc = scene(paced(20)).await;
    let job = Fake::job("trigger", owner());
    sc.fake.tool_start(&job, "m1", "web_search", json!({})).await.unwrap();
    let row =
        sc.w.jobs(sc.world)
            .into_iter()
            .find(|j| j.blackshard_job_id.as_deref() == job["id"].as_str())
            .unwrap();
    assert_eq!(
        (row.kind, row.embodied),
        (JobKind::Trigger, Body::Agent),
        "a tool start from an unknown job builds the job"
    );
    assert!(sc.w.app.owners(sc.world, "hacker_station").iter().any(|o| o.as_deref() == Some(AGENT)));
    sc.fake.job_end(&job, "done", "").await.unwrap();
    assert_eq!(
        sc.w.activity(sc.world).into_iter().find(|a| a.call_id.as_deref() == Some("m1")).unwrap().status,
        "cancelled"
    );
    assert!(sc.w.app.owners(sc.world, "hacker_station").iter().all(Option::is_none));
    sc.fake.tool_end(&job, "m1", "web_search", "done", "geç").await.unwrap();
    let late = sc.w.activity(sc.world).into_iter().find(|a| a.call_id.as_deref() == Some("m1")).unwrap();
    assert_eq!((late.status.as_str(), late.result.as_deref()), ("done", Some("geç")));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_missing_job_end_closes_when_blackshard_goes_silent_and_frees_the_body() {
    let sc = scene(paced(20)).await;
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    timed(&sc.fake, &job, "s1", "SearchIndexTool", json!({})).await;
    assert!(sc.w.app.owners(sc.world, "orb_cabinet").iter().any(|o| o.as_deref() == Some(AGENT)));
    let id = store::job_by_blackshard(&sc.w.app.db(), sc.c, job["id"].as_str().unwrap()).unwrap().unwrap().id;
    sc.fake.silence_models(true);
    // The orphan is logged once its close has run to the end: the row is closed first and the body freed after it.
    eventually("the orphan is logged", || {
        sc.w.logs
            .all()
            .lines()
            .filter_map(|l| serde_json::from_str::<Value>(l).ok())
            .any(|v| v["event"] == "job_orphaned" && v["job"] == id.as_str())
    })
    .await;
    assert!(sc.w.jobs(sc.world).iter().any(|j| j.id == id && j.status == "error"));
    assert!(sc.w.app.owners(sc.world, "orb_cabinet").iter().all(Option::is_none));
    assert_eq!(
        sc.w.activity(sc.world).into_iter().find(|a| a.call_id.as_deref() == Some("s1")).unwrap().status,
        "cancelled"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn the_sweep_frees_copies_owned_by_no_living_job_and_unsticks_the_queue() {
    let mut sc = scene(paced(20)).await;
    let bot = robots(&sc, 1).await.remove(0);
    let patch =
        sc.w.http
            .patch(sc.w.url("/api/settings"))
            .header("cookie", format!("engram_world={}", sc.cookie))
            .json(&json!({ "copies": 1 }))
            .send()
            .await
            .unwrap();
    assert_eq!(patch.status(), 200);
    timed(&sc.fake, &bot, "r1", "SearchIndexTool", json!({})).await;
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    let fake = sc.fake.clone();
    let agent_job = job.clone();
    let waiting = tokio::spawn(async move { fake.tool_start(&agent_job, "a1", "SearchIndexTool", json!({})).await.unwrap() });
    sc.s.until("the queue", |v| v["event"]["type"] == "item_state" && v["event"]["queue"] == json!([AGENT]))
        .await;
    let robot = store::job_by_blackshard(&sc.w.app.db(), sc.c, bot["id"].as_str().unwrap()).unwrap().unwrap();
    store::close_job_if_running(&sc.w.app.db(), &robot.id, "error").unwrap();
    assert_eq!(sc.w.app.body_sweep(), 1);
    // WAIT only guards against a hang: the freed copy's answer travels back through the fake BlackShard.
    assert_eq!(tokio::time::timeout(WAIT, waiting).await.unwrap().unwrap(), json!({ "decision": "run" }));
    assert!(sc.w.logs.all().contains("body_sweep"));
    assert_eq!(sc.w.app.body_sweep(), 0, "nothing is left to sweep");
}

async fn raw_hook_call(w: &TestWorld, token: &str, payload: Value) -> (Value, Vec<u128>) {
    let post = |body: Value, session: Option<&str>| {
        let mut request = w
            .http
            .post(w.mcp())
            .header("authorization", format!("Bearer {token}"))
            .header("accept", "application/json, text/event-stream")
            .header("mcp-protocol-version", "2025-03-26")
            .json(&body);
        if let Some(session) = session {
            request = request.header("mcp-session-id", session);
        }
        request.send()
    };
    let init = json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": { "protocolVersion": "2025-03-26", "capabilities": {}, "clientInfo": { "name": "raw", "version": "1" } } });
    let opened = post(init, None).await.unwrap();
    let session = opened.headers().get("mcp-session-id").unwrap().to_str().unwrap().to_string();
    let _ = opened.bytes().await;
    post(json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }), Some(&session))
        .await
        .unwrap();
    let call = json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": { "name": crate::hooks::TOOL_START, "arguments": payload } });
    let response = post(call, Some(&session)).await.unwrap();
    let mut stream = futures_util::StreamExt::boxed(response.bytes_stream());
    let started = Instant::now();
    let (mut keep_alives, mut buffer) = (Vec::new(), String::new());
    while let Some(chunk) = futures_util::StreamExt::next(&mut stream).await {
        buffer.push_str(&String::from_utf8_lossy(&chunk.unwrap()));
        while let Some(end) = buffer.find('\n') {
            let line: String = buffer.drain(..=end).collect();
            let line = line.trim_end();
            if line.starts_with(':') {
                keep_alives.push(started.elapsed().as_millis());
            } else if let Some(data) = line.strip_prefix("data:") {
                if let Ok(message) = serde_json::from_str::<Value>(data.trim()) {
                    if message["id"] == 2 {
                        return (message["result"].clone(), keep_alives);
                    }
                }
            }
        }
    }
    panic!("the held call ended without an answer");
}

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_15_an_eleven_minute_hold_streams_keep_alive_lines_and_does_not_drop() {
    assert_eq!(crate::rules::RULES.mcp_keep_alive_ms, 15_000, "a keep-alive line every 15 s");
    let scale = 100;
    let keep_alive = crate::rules::RULES.mcp_keep_alive_ms / scale;
    let eleven_minutes = Duration::from_millis(11 * 60 * 1000 / scale);
    let rules = Rules {
        pace_permille: 1,
        mcp_keep_alive_ms: keep_alive,
        ..quick()
    };
    let w = start_with(rules).await;
    let (fake, c, token) = w.unhooked("ev").await;
    fake.connect(&w.mcp(), &token).await.unwrap();
    let key = fake.key("k1", Some("p1"));
    let (cookie, world) = w.signed_in(c, &key).await;
    let mut s = w.screen(&cookie).await;
    answered(&mut s, "tanış").await;
    eventually("the person is learned", || w.world(world).unwrap().person_id.as_deref() == Some("p1")).await;
    let mut bots = Vec::new();
    for i in 0..4 {
        let bot = Fake::helper(owner(), "parent", i);
        fake.job_start(&bot).await.unwrap();
        fake.tool_start(&bot, &format!("r{i}"), "SearchIndexTool", json!({})).await.unwrap();
        bots.push(bot);
    }
    let job = Fake::job("trigger", owner());
    fake.job_start(&job).await.unwrap();
    let payload = crate::testkit::fake::event(&job, json!({ "tool": { "call_id": "long", "name": "SearchIndexTool", "input": {} } }));
    let releaser = fake.clone();
    let robot = bots[0].clone();
    tokio::spawn(async move {
        tokio::time::sleep(eleven_minutes).await;
        releaser.tool_end(&robot, "r0", "SearchIndexTool", "done", "").await.unwrap();
    });
    let started = Instant::now();
    let (result, keep_alives) = raw_hook_call(&w, &token, payload).await;
    let held = started.elapsed();
    assert!(held >= eleven_minutes, "{held:?}");
    assert_eq!(result["structuredContent"], json!({ "decision": "run" }), "{result}");
    let expected = held.as_millis() / keep_alive as u128;
    assert!(
        keep_alives.len() as u128 + 2 >= expected * 2 / 3,
        "{} keep-alive lines in {held:?}, about {expected} expected: {keep_alives:?}",
        keep_alives.len()
    );
    let quiet = keep_alive as u128 * 10;
    let mut marks = vec![0];
    marks.extend(keep_alives.iter().copied());
    marks.push(held.as_millis());
    let gaps: Vec<u128> = marks.windows(2).map(|w| w[1] - w[0]).collect();
    assert!(gaps.iter().all(|g| *g < quiet), "the stream never goes quiet from start to end: {gaps:?}");
}

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_14_killing_the_server_mid_hold_runs_the_tool_and_nothing_is_stuck_after_the_restart() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("world.db");
    let runtime = || tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().unwrap();
    let rules = paced(100);
    let first = runtime();
    let w = crate::testkit::start_on(rules, path.clone(), &first).await;
    let fake = Fake::start().await;
    let (c, token) = w.app.add_connection("ev", &fake.base_url).unwrap();
    fake.connect(&w.mcp(), &token).await.unwrap();
    let key = fake.key("k1", Some("p1"));
    let (cookie, world) = w.signed_in(c, &key).await;
    let mut s = w.screen(&cookie).await;
    answered(&mut s, "tanış").await;
    eventually("the person is learned", || w.world(world).unwrap().person_id.as_deref() == Some("p1")).await;
    let job = Fake::job("trigger", owner());
    fake.job_start(&job).await.unwrap();
    let caller = fake.clone();
    let held_job = job.clone();
    let held = tokio::spawn(async move { caller.tool_start(&held_job, "k1", "web_search", json!({})).await });
    s.until("the walk", |v| v["event"]["type"] == "actor_move" && v["event"]["actor"] == AGENT)
        .await;
    assert!(w.app.owners(world, "hacker_station").iter().any(|o| o.as_deref() == Some(AGENT)));
    let killed = Instant::now();
    tokio::task::spawn_blocking(move || first.shutdown_timeout(Duration::from_millis(100)))
        .await
        .unwrap();
    let broken = tokio::time::timeout(WAIT, held).await.expect("the hold breaks with the server").unwrap();
    assert!(broken.is_err(), "BlackShard sees the hook fail and runs the tool at once");
    assert!(killed.elapsed() < WAIT);
    drop(w);
    let second = runtime();
    let w = crate::testkit::start_on(rules, path.clone(), &second).await;
    let old = store::job_by_blackshard(&w.app.db(), c, job["id"].as_str().unwrap()).unwrap().unwrap();
    assert_eq!((old.status.as_str(), old.embodied), ("running", Body::None), "the job goes on bodiless");
    assert!(crate::body::item_kinds().iter().all(|k| w.app.owners(world, k).iter().all(Option::is_none)));
    fake.connect(&w.mcp(), &token).await.unwrap();
    let (cookie, again) = w.signed_in(c, &key).await;
    assert_eq!(again, world);
    let mut s = w.screen(&cookie).await;
    let snapshot = s.until("snapshot", of_type("snapshot")).await;
    assert!(snapshot["event"]["items"]
        .as_array()
        .unwrap()
        .iter()
        .all(|i| i["copies"].as_array().unwrap().iter().all(|c| c["owner"].is_null())));
    let next = Fake::job("trigger", owner());
    fake.job_start(&next).await.unwrap();
    let ran = tokio::time::timeout(Duration::from_secs(60), fake.tool_start(&next, "k2", "SearchIndexTool", json!({})))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(ran, json!({ "decision": "run" }));
    assert!(w.app.owners(world, "orb_cabinet").iter().any(|o| o.as_deref() == Some(AGENT)));
    second.shutdown_background();
}

#[tokio::test(flavor = "multi_thread")]
async fn an_answer_written_while_the_denied_shrug_still_plays_is_voiced_once_the_shrug_ends() {
    let mut sc = scene(paced(1000)).await;
    sc.fake.turn(Turn {
        answer: "Sana buradan yazıyorum.".into(),
        tools: vec![
            FakeTool {
                name: "web_search".into(),
                input: json!({ "query": "fener" }),
                result: "{}".into(),
            },
            FakeTool {
                name: "reach_out".into(),
                input: json!({ "message": "selam" }),
                result: "{}".into(),
            },
        ],
        approvals: vec![crate::testkit::fake::FakeApproval {
            tool: 0,
            state: "denied",
            gate: None,
            suggestion: None,
        }],
        ..Turn::default()
    });
    let before = sc.s.seen.len();
    answered(&mut sc.s, "bana ulaş").await;
    lag(&sc.w.app, 300);
    sc.s.until_seen(before, "the shrug and the talk", |seen| {
        agent_starts(seen, "denied") && agent_starts(seen, "talk")
    })
    .await;
    let starts: Vec<(String, i64)> = sc.s.seen[before..]
        .iter()
        .filter(|v| v["event"]["type"] == "animation_start" && v["event"]["actor"] == AGENT)
        .map(|v| {
            (
                v["event"]["animation"].as_str().unwrap_or("").to_string(),
                v["event"]["start"].as_i64().unwrap_or(0),
            )
        })
        .collect();
    let shrug = starts.iter().find(|(a, _)| a == "denied").expect("the agent shrugs").1;
    let talk = starts.iter().find(|(a, _)| a == "talk");
    assert!(talk.is_some_and(|(_, at)| *at >= shrug), "the agent talks after the shrug: {starts:?}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_tool_that_ends_at_once_still_plays_one_full_turn_before_its_animation_stops() {
    let mut sc = scene(paced(400)).await;
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    let before = sc.s.seen.len();
    let (answer, _) = timed(&sc.fake, &job, "t1", "web_search", json!({ "query": "hava" })).await;
    assert_eq!(answer, json!({ "decision": "run" }));
    sc.fake.tool_end(&job, "t1", "web_search", "done", "sonuç").await.unwrap();
    let ended = crate::db::now_ms();
    let stop =
        sc.s.until("the stop", |v| {
            v["event"]["type"] == "animation_stop" && v["event"]["animation"] == "web_search"
        })
        .await;
    let start = sc.s.seen[before..]
        .iter()
        .find(|v| v["event"]["type"] == "animation_start" && v["event"]["animation"] == "web_search")
        .cloned()
        .expect("the tool animation starts");
    let first_turn = start["event"]["start"].as_i64().unwrap() + start["event"]["first_cycle_ms"].as_i64().unwrap();
    let turn = crate::anims::timing("web_search").first_ms * sc.w.app.rules.pace_permille as i64 / 1000;
    assert_eq!(start["event"]["first_cycle_ms"].as_i64().unwrap(), turn);
    assert!(ended < first_turn, "the tool ended {} ms before its first turn would end", first_turn - ended);
    let at = stop["event"]["at"].as_i64().unwrap();
    assert!(
        (first_turn - 5..=first_turn + 5).contains(&at),
        "the stop waits for the full first turn: {at} vs {first_turn}"
    );
    assert!(
        stop["server_time"].as_i64().unwrap() >= first_turn - 5,
        "the stop is sent {} ms before the turn ends",
        first_turn - stop["server_time"].as_i64().unwrap()
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn while_the_last_screen_is_gone_but_the_grace_runs_no_tool_is_held_and_the_world_stays_open() {
    let sc = scene(Rules {
        screen_grace_ms: 60_000,
        ..paced(1000)
    })
    .await;
    assert_eq!(crate::rules::RULES.screen_grace_ms, 30_000);
    drop(sc.s);
    eventually("the screen leaves", || sc.w.app.screens(sc.world).0 == 0).await;
    assert!(sc.w.app.is_open(sc.world), "the grace keeps the world open");
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    for (n, tool) in ["web_search", "SearchIndexTool", "draw"].into_iter().enumerate() {
        let call = format!("g{n}");
        let (answer, ms) = timed(&sc.fake, &job, &call, tool, json!({})).await;
        assert_eq!(answer, json!({ "decision": "run" }));
        assert!(ms < 500, "{tool} answered after {ms} ms during the grace");
        sc.fake.tool_end(&job, &call, tool, "done", "").await.unwrap();
    }
    assert!(sc.w.holds(sc.c, &job).iter().all(|ms| *ms < 100), "{:?}", sc.w.holds(sc.c, &job));
    assert!(sc.w.app.is_open(sc.world), "still in the grace");
    assert!(sc.w.app.owners(sc.world, "hacker_station").iter().all(Option::is_none));
}

#[test]
fn a_timer_that_fires_a_tick_late_wakes_the_body_at_its_scheduled_moment() {
    use crate::body::woke_at;
    let slack = crate::rules::RULES.body_wake_slack_ms;
    assert_eq!(woke_at(Some(1_000), 1_016, slack), 1_000, "one Windows timer tick late");
    assert_eq!(
        woke_at(Some(1_000), 1_000 + slack + 1, slack),
        1_000 + slack + 1,
        "a stall beyond the slack keeps real time"
    );
    assert_eq!(woke_at(None, 1_016, slack), 1_016, "a notified wake uses real time");
    assert_eq!(woke_at(Some(1_050), 1_016, slack), 1_016, "never ahead of real time");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_job_that_ends_while_the_agent_talks_lets_the_talk_finish_its_first_turn() {
    let mut sc = scene(paced(1000)).await;
    sc.fake.turn(Turn {
        answer: "Buradayım, dinliyorum.".into(),
        ..Turn::default()
    });
    let before = sc.s.seen.len();
    answered(&mut sc.s, "orada mısın").await;
    lag(&sc.w.app, 300);
    sc.s.until_seen(before, "the talk and its end", |seen| {
        seen.iter()
            .position(|v| v["event"]["type"] == "animation_start" && v["event"]["actor"] == AGENT && v["event"]["animation"] == "talk")
            .is_some_and(|k| {
                seen[k..]
                    .iter()
                    .any(|v| v["event"]["type"] == "animation_stop" && v["event"]["actor"] == AGENT && v["event"]["animation"] == "talk")
            })
    })
    .await;
    let agent: Vec<&Value> = sc.s.seen[before..]
        .iter()
        .filter(|v| v["event"]["actor"] == AGENT && (v["event"]["type"] == "animation_start" || v["event"]["type"] == "animation_stop"))
        .collect();
    let started = agent
        .iter()
        .position(|v| v["event"]["type"] == "animation_start" && v["event"]["animation"] == "talk")
        .expect("the agent talks");
    let talk = agent[started];
    let turn_end = talk["event"]["start"].as_i64().unwrap() + talk["event"]["first_cycle_ms"].as_i64().unwrap();
    // The stop of this talk, after its start: the greeting's own talk may still end once this test has begun.
    let stop = agent[started..]
        .iter()
        .find(|v| v["event"]["type"] == "animation_stop" && v["event"]["animation"] == "talk")
        .expect("the talk ends");
    let at = stop["event"]["at"].as_i64().unwrap();
    assert!(at >= turn_end, "the talk plays its first turn: stopped {} ms early", turn_end - at);
}

#[tokio::test(flavor = "multi_thread")]
async fn an_answer_written_after_the_job_ended_during_the_shrug_still_waits_for_the_shrug() {
    let mut sc = scene(paced(1000)).await;
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    eventually("the world knows the job", || sc.w.jobs(sc.world).iter().any(|j| j.status == "running")).await;
    let world_job = sc.w.jobs(sc.world).into_iter().rfind(|j| j.status == "running").unwrap().id;
    let before = sc.s.seen.len();
    sc.w.app.body_shrug(sc.world, &world_job);
    sc.fake.job_end(&job, "done", "").await.unwrap();
    eventually("the job ends", || sc.w.jobs(sc.world).iter().all(|j| j.status != "running")).await;
    sc.w.app.body_talk(sc.world, &world_job);
    lag(&sc.w.app, 300);
    sc.s.until_seen(before, "the shrug and the talk", |seen| {
        agent_starts(seen, "denied") && agent_starts(seen, "talk")
    })
    .await;
    let starts: Vec<(String, i64)> = sc.s.seen[before..]
        .iter()
        .filter(|v| v["event"]["type"] == "animation_start" && v["event"]["actor"] == AGENT)
        .map(|v| {
            (
                v["event"]["animation"].as_str().unwrap_or("").to_string(),
                v["event"]["start"].as_i64().unwrap_or(0),
            )
        })
        .collect();
    let shrug = starts.iter().find(|(a, _)| a == "denied").expect("the agent shrugs").1;
    let talk = starts.iter().find(|(a, _)| a == "talk").expect("the agent talks").1;
    let held = crate::anims::SHRUG_MS * sc.w.app.rules.pace_permille as i64 / 1000;
    assert!(
        talk >= shrug + held,
        "the talk waits for the shrug the job's end scheduled: {} ms after it, {held} ms held ({starts:?})",
        talk - shrug
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn an_answer_written_after_the_job_ended_mid_tool_turn_waits_for_that_turn() {
    let mut sc = scene(paced(1000)).await;
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    eventually("the world knows the job", || sc.w.jobs(sc.world).iter().any(|j| j.status == "running")).await;
    let world_job = sc.w.jobs(sc.world).into_iter().rfind(|j| j.status == "running").unwrap().id;
    sc.fake.tool_start(&job, "w1", "web_search", json!({})).await.unwrap();
    let tool =
        sc.s.until("the tool plays", |v| {
            v["event"]["type"] == "animation_start" && v["event"]["actor"] == AGENT && v["event"]["animation"] == "web_search"
        })
        .await;
    let turn_end = tool["event"]["start"].as_i64().unwrap() + tool["event"]["first_cycle_ms"].as_i64().unwrap();
    sc.fake.tool_end(&job, "w1", "web_search", "done", "tamam").await.unwrap();
    sc.fake.job_end(&job, "done", "").await.unwrap();
    eventually("the job ends", || sc.w.jobs(sc.world).iter().all(|j| j.status != "running")).await;
    let before = sc.s.seen.len();
    let called = crate::db::now_ms();
    sc.w.app.body_talk(sc.world, &world_job);
    lag(&sc.w.app, 300);
    sc.s.until_seen(before, "the talk", |seen| agent_starts(seen, "talk")).await;
    assert!(
        called < turn_end,
        "the answer comes while the tool's first turn still plays: {} ms left",
        turn_end - called
    );
    let talk = sc.s.seen[before..]
        .iter()
        .find(|v| v["event"]["type"] == "animation_start" && v["event"]["actor"] == AGENT && v["event"]["animation"] == "talk")
        .expect("the agent talks");
    let at = talk["event"]["start"].as_i64().unwrap();
    assert!(at >= turn_end, "the talk waits for the tool's first turn: {} ms early", turn_end - at);
}

#[tokio::test(flavor = "multi_thread")]
async fn an_answer_that_starts_the_moment_the_agent_shrugs_waits_for_the_shrug() {
    let mut sc = scene(paced(1000)).await;
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    eventually("the world knows the job", || sc.w.jobs(sc.world).iter().any(|j| j.status == "running")).await;
    let world_job = sc.w.jobs(sc.world).into_iter().rfind(|j| j.status == "running").unwrap().id;
    let before = sc.s.seen.len();
    sc.w.app.body_shrug(sc.world, &world_job);
    sc.w.app.body_talk(sc.world, &world_job);
    lag(&sc.w.app, 300);
    sc.s.until_seen(before, "the shrug and the talk", |seen| {
        agent_starts(seen, "denied") && agent_starts(seen, "talk")
    })
    .await;
    let starts: Vec<(String, i64)> = sc.s.seen[before..]
        .iter()
        .filter(|v| v["event"]["type"] == "animation_start" && v["event"]["actor"] == AGENT)
        .map(|v| {
            (
                v["event"]["animation"].as_str().unwrap_or("").to_string(),
                v["event"]["start"].as_i64().unwrap_or(0),
            )
        })
        .collect();
    let shrug = starts.iter().find(|(a, _)| a == "denied").expect("the agent shrugs").1;
    let talk = starts.iter().find(|(a, _)| a == "talk").expect("the agent talks").1;
    let held = crate::anims::SHRUG_MS * sc.w.app.rules.pace_permille as i64 / 1000;
    assert!(
        talk >= shrug + held,
        "the talk waits for the shrug: {} ms after it, {held} ms held ({starts:?})",
        talk - shrug
    );
}
