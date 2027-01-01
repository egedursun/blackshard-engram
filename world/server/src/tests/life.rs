use std::sync::atomic::Ordering;
use std::time::{Duration, Instant};

use serde_json::{json, Value};

use super::answered;
use super::body::{owner, scene, scene_with, Scene};
use crate::activity::{self, LifeRow};
use crate::db::now_ms;
use crate::protocol::{JobKind, LifeStatus};
use crate::rules::{Rules, AGENT};
use crate::testkit::{eventually, quick, Fake, FakeTool, Turn};

fn lively(life_pace: u64, body_pace: u64) -> Rules {
    Rules {
        pace_permille: body_pace,
        life_pace_permille: life_pace,
        life_tick_ms: 20,
        ..quick()
    }
}

async fn patch(sc: &Scene, body: Value) -> Value {
    let answer =
        sc.w.http
            .patch(sc.w.url("/api/settings"))
            .header("cookie", format!("engram_world={}", sc.cookie))
            .json(&body)
            .send()
            .await
            .unwrap();
    assert_eq!(answer.status(), 200, "{body}");
    answer.json().await.unwrap()
}

async fn quiet(sc: &Scene) {
    patch(sc, json!({ "leisure": false, "forced_below": 0 })).await;
}

async fn get(sc: &Scene, path: &str) -> (u16, Value) {
    let answer =
        sc.w.http
            .get(sc.w.url(path))
            .header("cookie", format!("engram_world={}", sc.cookie))
            .send()
            .await
            .unwrap();
    (answer.status().as_u16(), answer.json().await.unwrap_or(Value::Null))
}

fn state(activity: &'static str, status: &'static str) -> impl Fn(&Value) -> bool {
    move |v| v["event"]["type"] == "activity_state" && v["event"]["activity"] == activity && v["event"]["status"] == status
}

fn values(sc: &Scene) -> [f64; 7] {
    sc.w.app.need_values(sc.world).0
}

fn took_body_at(sc: &Scene, job: &str) -> i64 {
    sc.w.logs
        .all()
        .lines()
        .filter_map(|l| serde_json::from_str::<Value>(l).ok())
        .find(|v| v["event"] == "job" && v["job"] == job && v["body"] == "agent")
        .and_then(|v| v["at"].as_i64())
        .expect("the job is logged when it takes the body")
}

fn life(item: &str, input: Value) -> FakeTool {
    FakeTool {
        name: item.into(),
        input,
        result: String::new(),
    }
}

fn tool(name: &str) -> FakeTool {
    FakeTool {
        name: name.into(),
        input: json!({ "query": "hava" }),
        result: "sonuç".into(),
    }
}

async fn ask(sc: &Scene, job: &Value, body: Value) -> Value {
    let (failed, answer) = sc.fake.world_tool("live", body, job).await;
    assert!(!failed, "{answer}");
    answer
}

async fn trigger_asks(sc: &Scene, body: Value) -> (Value, Value) {
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    let answer = ask(sc, &job, body).await;
    sc.fake.job_end(&job, "done", "").await.unwrap();
    (job, answer)
}

fn leftovers(sc: &Scene) -> Vec<(i64, String)> {
    let db = sc.w.app.db();
    let mut stmt = db
        .prepare("SELECT activity_id, reason FROM leftovers WHERE world_id = ?1 ORDER BY rowid")
        .unwrap();
    stmt.query_map([sc.world], |r| Ok((r.get(0)?, r.get(1)?)))
        .unwrap()
        .map(Result::unwrap)
        .collect()
}

fn life_rows(sc: &Scene) -> Vec<(String, String, bool, String)> {
    let db = sc.w.app.db();
    let mut stmt = db
        .prepare("SELECT type, status, forced, source FROM life_activities WHERE world_id = ?1 ORDER BY id")
        .unwrap();
    stmt.query_map([sc.world], |r| Ok((r.get(0)?, r.get(1)?, r.get::<_, i64>(2)? == 1, r.get(3)?)))
        .unwrap()
        .map(Result::unwrap)
        .collect()
}

async fn read_then_another_jobs_step(watched: bool) -> String {
    let mut sc = scene(lively(1000, 10)).await;
    quiet(&sc).await;
    trigger_asks(&sc, json!({ "activities": [{ "type": "read" }] })).await;
    sc.s.until("the reading", state("read", "running")).await;
    if !watched {
        sc.s.say(json!({ "type": "visibility", "visible": false })).await;
        let (app, world) = (sc.w.app.clone(), sc.world);
        eventually("nobody watches", || !app.holding(world)).await;
    }
    let other = Fake::job("trigger", owner());
    sc.fake.job_start(&other).await.unwrap();
    let answer = sc.fake.tool_start(&other, "w1", "web_search", json!({ "query": "hava" })).await.unwrap();
    assert_eq!(answer["decision"], "run");
    let (app, world) = (sc.w.app.clone(), sc.world);
    let ended = move || {
        let db = app.db();
        db.query_row("SELECT status FROM life_activities WHERE world_id = ?1 AND type = 'read'", [world], |r| {
            r.get::<_, String>(0)
        })
        .unwrap()
    };
    eventually("the reading ends one way or another", || ended() != "running").await;
    sc.fake.tool_end(&other, "w1", "web_search", "done", "sonuç").await.unwrap();
    sc.fake.job_end(&other, "done", "").await.unwrap();
    ended()
}

#[tokio::test(flavor = "multi_thread")]
async fn another_jobs_step_cuts_a_running_pastime_the_same_whether_or_not_a_screen_watches() {
    let watched = read_then_another_jobs_step(true).await;
    let unwatched = read_then_another_jobs_step(false).await;
    assert_eq!(watched, "cut");
    assert_eq!(unwatched, watched, "whether the house is on screen never decides what happens to the activity");
}

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_7_a_message_during_sleep_cuts_it_at_once_and_twenty_minutes_slept_gain_a_third() {
    let pace = 4;
    let mut sc = scene(lively(pace, 10)).await;
    quiet(&sc).await;
    sc.w.app.set_need(sc.world, "sleep", 40.0);
    let (_, answer) = trigger_asks(&sc, json!({ "activities": [{ "type": "sleep", "minutes": 60 }] })).await;
    assert_eq!(answer["activities"][0]["affects"], "sleep");
    assert_eq!(answer["activities"][0]["starts_after_this_job"], true);
    let running = sc.s.until("the sleep", state("sleep", "running")).await;
    let started = running["event"]["started_at"].as_i64().unwrap();
    let twenty = 20 * 60_000 * pace as i64 / 1000;
    tokio::time::sleep(Duration::from_millis((started + twenty - now_ms()).max(0) as u64)).await;
    let sent = now_ms();
    sc.s.say(json!({ "type": "send", "text": "uyan" })).await;
    let cut = sc.s.until("the cut sleep", state("sleep", "cut")).await;
    let at = cut["event"]["at"].as_i64().unwrap();
    let by: String =
        sc.w.app
            .db()
            .query_row("SELECT cut_by FROM life_activities WHERE world_id = ?1 AND type = 'sleep'", [sc.world], |r| {
                r.get(0)
            })
            .unwrap();
    let chat = sc.w.jobs(sc.world).into_iter().find(|j| j.id == by).expect("the sleep is cut by a job");
    assert_eq!(chat.kind, JobKind::Chat, "the message's job cuts the sleep");
    let taken = took_body_at(&sc, &by);
    assert!(
        sent <= at && at <= taken,
        "the sleep is cut while the message's job takes the body: sent {sent}, cut {at}, taken by {taken}"
    );
    let slept_ms = (at - started) as f64 * 1000.0 / pace as f64;
    let until_taken_ms = (taken - started) as f64 * 1000.0 / pace as f64;
    assert!(slept_ms >= 20.0 * 60_000.0 && slept_ms <= until_taken_ms, "{slept_ms}");
    let gained = cut["event"]["gained"].as_f64().unwrap();
    let slept = slept_ms * 100.0 / 3_600_000.0;
    assert!(
        (gained - slept).abs() < 0.15,
        "the woken sleep gains what it slept, not its planned hour: {gained} vs {slept}"
    );
    assert!(gained >= 33.0, "twenty minutes of sleep gain a third: {gained}");
    assert!(
        values(&sc)[2] < 40.0 + gained + 0.5,
        "the woken sleep is not counted as complete: {:?}",
        values(&sc)
    );
    assert!(leftovers(&sc).is_empty(), "a woken sleep is told to the job that woke it, never left over");
    let row = sc.w.activity(sc.world).into_iter().find(|a| a.name == "sleep").unwrap();
    assert_eq!((row.status.as_str(), row.source.as_str(), row.item.as_deref()), ("cut", "trigger", Some("bed")));
}

#[tokio::test(flavor = "multi_thread")]
async fn the_logged_row_of_a_need_carries_the_same_gain_as_the_live_event_done_or_cut() {
    let mut sc = scene(lively(4, 10)).await;
    quiet(&sc).await;
    sc.w.app.set_need(sc.world, "hunger", 30.0);
    trigger_asks(&sc, json!({ "activities": [{ "type": "eat" }] })).await;
    let done = sc.s.until("the meal", state("eat", "done")).await;
    sc.w.app.set_need(sc.world, "sleep", 40.0);
    trigger_asks(&sc, json!({ "activities": [{ "type": "sleep", "minutes": 60 }] })).await;
    sc.s.until("the sleep", state("sleep", "running")).await;
    sc.s.say(json!({ "type": "send", "text": "uyan" })).await;
    let cut = sc.s.until("the cut sleep", state("sleep", "cut")).await;
    for (name, event) in [("eat", done), ("sleep", cut)] {
        let live = event["event"]["gained"].as_f64().unwrap();
        assert!(live > 0.0, "{name}: {event}");
        let row = sc.w.activity(sc.world).into_iter().find(|a| a.name == name).unwrap();
        let result: Value = serde_json::from_str(row.result.as_deref().unwrap()).unwrap();
        assert_eq!(
            result["gained"].as_i64(),
            Some(live.round() as i64),
            "{name}: the log shows what the screen was told: {result}"
        );
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_nap_is_woken_by_a_message_and_the_clone_hears_that_it_woke_and_how_long_a_whole_nap_lasted() {
    let mut sc = scene(lively(10, 10)).await;
    quiet(&sc).await;
    let (_, answer) = trigger_asks(&sc, json!({ "activities": [{ "type": "nap", "minutes": 30 }] })).await;
    assert_eq!(answer["activities"][0]["affects"], "none");
    sc.s.until("the nap", state("nap", "running")).await;
    let chat = Fake::job("trigger", owner());
    let sent = now_ms();
    let note = sc.fake.job_start(&chat).await.unwrap()["note"].as_str().unwrap().to_string();
    let answered = now_ms();
    let cut = sc.s.until("the woken nap", state("nap", "cut")).await;
    let at = cut["event"]["at"].as_i64().unwrap();
    assert!(
        sent <= at && at <= answered,
        "the nap is cut inside the job's start: sent {sent}, cut {at}, answered {answered}"
    );
    assert!(note.contains("Kestirirken uyandım."), "{note}");
    assert!(!note.contains("dakika kestirdim"), "{note}");
    let row = sc.w.activity(sc.world).into_iter().find(|a| a.name == "nap").unwrap();
    let seat = row.item.clone().expect("the nap names its seat");
    assert!(crate::rules::NAP_SEATS.contains(&seat.as_str()), "{seat}");
    sc.fake.job_end(&chat, "done", "").await.unwrap();
    let (_, _) = trigger_asks(&sc, json!({ "activities": [{ "type": "nap", "minutes": 5 }] })).await;
    sc.s.until("a whole nap", state("nap", "done")).await;
    let lines: Vec<String> =
        sc.w.activity(sc.world)
            .into_iter()
            .filter(|a| a.name == "nap" && a.status == "done")
            .map(|a| crate::life::capital_tr(crate::text::nap_place(a.item.as_deref()).0))
            .collect();
    assert_eq!(lines.len(), 1);
    let next = Fake::job("trigger", owner());
    let note = sc.fake.job_start(&next).await.unwrap()["note"].as_str().unwrap().to_string();
    let told = note.lines().find(|l| l.ends_with(" dakika kestirdim.")).unwrap_or_else(|| panic!("{note}"));
    assert!(told.starts_with(&format!("{} ", lines[0])), "{note}");
    sc.fake.job_end(&next, "done", "").await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_8_a_message_during_a_shower_waits_for_the_shower_then_runs_its_first_tool_and_the_queue_goes_on() {
    let mut sc = scene(lively(10, 10)).await;
    quiet(&sc).await;
    sc.w.app.hold_life_clock();
    sc.w.app.set_need(sc.world, "hygiene", 20.0);
    trigger_asks(&sc, json!({ "activities": [{ "type": "shower" }, { "type": "coffee" }] })).await;
    sc.s.until("the shower", state("shower", "running")).await;
    sc.fake.turn(Turn {
        answer: "Duştan çıktım, baktım".into(),
        tools: vec![tool("web_search")],
        ..Turn::default()
    });
    let before = sc.s.seen.len();
    let done = answered(&mut sc.s, "hava nasıl").await;
    assert_eq!(done["event"]["status"], "done");
    let shower = sc.s.until_from(before, "the shower ends", state("shower", "done")).await;
    let ended = shower["event"]["at"].as_i64().unwrap();
    let ran = sc.fake.answers().last().cloned().unwrap();
    assert_eq!(ran.1, json!({ "decision": "run" }));
    assert!(ran.2 >= ended, "the tool ran {} ms before the shower ended", ended - ran.2);
    let first_text = sc.s.seen[before..].iter().find(|v| v["event"]["type"] == "chat_delta").unwrap();
    assert!(first_text["server_time"].as_i64().unwrap() >= ended, "the answer waits for the shower too");
    assert!(!sc.s.seen.iter().any(state("shower", "cut")));
    sc.s.until_from(before, "the queue goes on", state("coffee", "walking")).await;
    assert!(!sc.s.seen.iter().any(state("coffee", "cancelled")));
    assert!((values(&sc)[3] - 100.0).abs() < 1.0);
    assert!(leftovers(&sc).is_empty());
}

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_9_eat_then_research_finishes_the_meal_before_the_research_starts() {
    let mut sc = scene(lively(10, 10)).await;
    quiet(&sc).await;
    sc.w.app.set_need(sc.world, "hunger", 30.0);
    sc.fake.turn(Turn {
        answer: "Yedim, sonra araştırdım".into(),
        tools: vec![life("live", json!({ "activities": [{ "type": "eat" }] })), tool("web_search")],
        ..Turn::default()
    });
    let from = sc.s.mark();
    answered(&mut sc.s, "yemek ye, sonra araştır").await;
    let eaten = sc.s.until_from(from, "the meal", state("eat", "done")).await;
    let ended = eaten["event"]["at"].as_i64().unwrap();
    let ran = sc.fake.answers().last().cloned().unwrap();
    assert_eq!(ran.1, json!({ "decision": "run" }));
    assert!(ran.2 >= ended, "the research ran {} ms before the meal ended", ended - ran.2);
    let live = sc.fake.world_results().into_iter().find(|r| r.0 == "live").unwrap();
    assert_eq!(live.2["activities"][0]["started"], true);
    assert_eq!(live.2["activities"][0]["affects"], "hunger");
    let fall_per_ms = 100.0 / (crate::rules::NEED_DECAY_MS[0].1 * sc.w.app.rules.life_pace_permille / 1000) as f64;
    let since = (now_ms() - ended) as f64;
    assert!(values(&sc)[0] + since * fall_per_ms > 99.0, "the meal filled hunger before the research");
    let row = sc.w.activity(sc.world).into_iter().find(|a| a.name == "eat").unwrap();
    assert_eq!((row.kind_is_life(), row.status.as_str(), row.source.as_str()), (true, "done", "chat"));
}

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_10_go_to_sleep_answers_at_once_and_sleep_starts_when_the_job_ends() {
    let mut sc = scene(lively(10, 10)).await;
    quiet(&sc).await;
    sc.w.app.set_need(sc.world, "sleep", 20.0);
    sc.fake.turn(Turn {
        answer: "İyi geceler".into(),
        tools: vec![life("live", json!({ "activities": [{ "type": "sleep", "minutes": 30 }] }))],
        ..Turn::default()
    });
    let before = sc.s.seen.len();
    let done = answered(&mut sc.s, "git uyu").await;
    assert_eq!(done["event"]["text"], "İyi geceler");
    assert!(
        !sc.s.seen[before..].iter().any(|v| state("sleep", "running")(v) || state("sleep", "done")(v)),
        "the answer does not wait for the sleep"
    );
    let live = sc.fake.world_results().into_iter().find(|r| r.0 == "live").unwrap();
    assert_eq!(live.2["activities"][0]["starts_after_this_job"], true);
    assert_eq!(live.2["activities"][0]["started"], false);
    // The job's end starts the sleep, and the answer's last event may be sent after that: the walk is looked for
    // from the message on, and its order against the answer's text is checked just below.
    let walking = sc.s.until_from(before, "the sleep starts", state("sleep", "walking")).await;
    let seen = &sc.s.seen[before..];
    let text_at = seen.iter().position(|v| v["event"]["type"] == "chat_delta").unwrap();
    let sleep_at = seen.iter().position(state("sleep", "walking")).unwrap();
    assert!(text_at < sleep_at, "the answer shows before the sleep starts");
    let chat = sc.w.jobs(sc.world).into_iter().rfind(|j| j.kind == JobKind::Chat).unwrap();
    assert!(
        walking["event"]["at"].as_i64().unwrap() >= chat.ended_at.unwrap(),
        "sleep starts when the job ends"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn sleep_asked_in_a_job_never_holds_that_jobs_later_tools() {
    let mut sc = scene(lively(10, 10)).await;
    quiet(&sc).await;
    sc.w.app.set_need(sc.world, "sleep", 20.0);
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    ask(&sc, &job, json!({ "activities": [{ "type": "sleep" }, { "type": "coffee" }] })).await;
    assert_eq!(sc.fake.tool_start(&job, "w", "web_search", json!({})).await.unwrap()["decision"], "run");
    assert!(
        !sc.s.seen.iter().any(state("sleep", "walking")),
        "the tool runs before the sleep, which waits for the job"
    );
    sc.fake.tool_end(&job, "w", "web_search", "done", "").await.unwrap();
    sc.fake.job_end(&job, "done", "").await.unwrap();
    sc.s.until("the sleep after the job", state("sleep", "walking")).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_11_thirst_falling_below_ten_in_an_hour_of_sleep_does_not_break_it_and_the_agent_drinks_on_waking() {
    let pace = 1;
    // At this pace a full thirst runs dry in 3.6 s, so nothing is forced until the sleep runs: a slow start would
    // otherwise force a drink (or the sleep) before the sleep that is asked for.
    let mut sc = scene_with(lively(pace, 10), json!({ "leisure": false, "forced_below": 0 })).await;
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    // Thirst falls from 15 below ten in three minutes of the world's time (180 ms here): it is set low once the sleep
    // runs, so a slow walk to the bed never lets it fall first and force a drink before the sleep.
    for (need, v) in [
        ("sleep", 0.0),
        ("thirst", 100.0),
        ("hunger", 100.0),
        ("toilet", 100.0),
        ("hygiene", 100.0),
        ("oral", 100.0),
        ("movement", 100.0),
    ] {
        sc.w.app.set_need(sc.world, need, v);
    }
    ask(&sc, &job, json!({ "activities": [{ "type": "sleep", "minutes": 60 }] })).await;
    sc.fake.job_end(&job, "done", "").await.unwrap();
    let running = sc.s.until("the sleep", state("sleep", "running")).await;
    let started = running["event"]["started_at"].as_i64().unwrap();
    patch(&sc, json!({ "forced_below": crate::rules::RULES.forced_below })).await;
    sc.w.app.set_need(sc.world, "thirst", 15.0);
    eventually("thirst falls below ten", || values(&sc)[1] < 10.0).await;
    let sleeping = life_rows(&sc).into_iter().rfind(|r| r.0 == "sleep").unwrap();
    assert_eq!(sleeping.1, "running", "thirst falls below ten while the agent still sleeps");
    let done = sc.s.until("the sleep ends", state("sleep", "done")).await;
    assert!(!sc.s.seen.iter().any(state("sleep", "cut")), "the sleep is not broken");
    let slept = done["event"]["at"].as_i64().unwrap() - started;
    assert!(slept >= 60 * 60_000 * pace as i64 / 1000 - 30, "{slept}");
    let drink = sc.s.until("the drink", state("drink", "walking")).await;
    assert_eq!(drink["event"]["forced"], true);
    assert!(drink["event"]["at"].as_i64().unwrap() >= done["event"]["at"].as_i64().unwrap());
    sc.s.until("the drink ends", state("drink", "done")).await;
    let rows: Vec<_> = life_rows(&sc)
        .into_iter()
        .filter(|r| crate::rules::LIFE_MS.iter().any(|(n, _)| *n == r.0))
        .collect();
    assert_eq!(rows[0].0, "sleep");
    assert_eq!((rows[1].0.as_str(), rows[1].2, rows[1].3.as_str()), ("drink", true, "self"));
}

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_18_needs_keep_their_closing_values_through_eight_closed_hours_and_through_computer_sleep() {
    let sc = scene(lively(1000, 10)).await;
    quiet(&sc).await;
    for (need, v) in [("hunger", 70.0), ("thirst", 55.0), ("sleep", 30.0)] {
        sc.w.app.set_need(sc.world, need, v);
    }
    let Scene { w, fake, world, cookie, s, .. } = sc;
    drop(s);
    eventually("the world closes", || !w.app.is_open(world)).await;
    eventually("life closes", || !w.app.need_values(world).1).await;
    let closed = w.app.need_values(world).0;
    w.app.advance_clock(8 * 60 * 60 * 1000);
    tokio::time::sleep(Duration::from_millis(100)).await;
    let mut s = w.screen(&cookie).await;
    s.until("snapshot", crate::testkit::of_type("snapshot")).await;
    eventually("life opens", || w.app.need_values(world).1).await;
    let reopened = w.app.need_values(world).0;
    for n in 0..7 {
        assert!((reopened[n] - closed[n]).abs() < 0.05, "need {n}: {} then {}", closed[n], reopened[n]);
    }
    assert!((closed[0] - 70.0).abs() < 0.1 && (closed[2] - 30.0).abs() < 0.1);
    s.until("the agent leaves the capsule", |v| {
        v["event"]["type"] == "animation_start" && v["event"]["animation"] == "cryo_out"
    })
    .await;
    let before = w.app.need_values(world).0;
    w.app.advance_clock(8 * 60 * 60 * 1000);
    tokio::time::sleep(Duration::from_millis(200)).await;
    let after = w.app.need_values(world).0;
    for n in 0..7 {
        assert!((after[n] - before[n]).abs() < 0.05, "computer sleep, need {n}: {} then {}", before[n], after[n]);
    }
    assert!(w.app.need_values(world).1, "the world opens again after the gap");
    drop(fake);
}

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_20_a_robot_calling_live_is_refused() {
    let sc = scene(lively(1000, 10)).await;
    let bot = Fake::helper(owner(), "parent", 0);
    sc.fake.job_start(&bot).await.unwrap();
    let (failed, answer) = sc.fake.world_tool("live", json!({ "activities": [{ "type": "coffee" }] }), &bot).await;
    assert!(failed);
    assert!(answer.as_str().unwrap().contains("Yardımcı robotlar (agent_run) live kullanamaz"), "{answer}");
    let (failed, answer) = sc
        .fake
        .world_tool("live", json!({ "activities": [{ "type": "dishes", "robot": true }] }), &bot)
        .await;
    assert!(failed);
    assert!(
        answer.as_str().unwrap().contains("kendi live çağrısında o ev işine robot: true ekler"),
        "{answer}"
    );
    assert!(life_rows(&sc).is_empty());
    let (failed, _) = sc.fake.world_tool("activity", json!({}), &bot).await;
    assert!(!failed, "robots may read the record");
}

#[tokio::test(flavor = "multi_thread")]
async fn every_world_tool_call_logs_one_tool_row_and_step_like_a_hooked_tool() {
    let mut sc = scene(lively(1000, 10)).await;
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    let calls = [
        (crate::living::CHAT_HISTORY, json!({ "query": "kahve" }), "done"),
        (crate::living::LIVE, json!({ "activities": [{ "type": "coffee" }] }), "done"),
        (crate::minigames::TOOL, json!({ "action": "state" }), "error"),
        (crate::living::WAKE_SETTINGS, json!({ "enabled": true }), "error"),
    ];
    for (tool, args, _) in &calls {
        sc.fake.world_tool(tool, args.clone(), &job).await;
    }
    let bot = Fake::helper(owner(), "parent", 0);
    sc.fake.job_start(&bot).await.unwrap();
    let (failed, _) = sc
        .fake
        .world_tool(crate::living::LIVE, json!({ "activities": [{ "type": "coffee" }] }), &bot)
        .await;
    assert!(failed);
    let rows: Vec<_> = sc.w.activity(sc.world).into_iter().filter(|a| a.call_id.is_some()).collect();
    for (tool, args, status) in &calls {
        let mine: Vec<_> = rows.iter().filter(|a| a.name == *tool && a.actor == AGENT).collect();
        assert_eq!(mine.len(), 1, "{tool}: one row per call: {rows:#?}");
        let row = mine[0];
        assert_eq!((row.source.as_str(), row.status.as_str()), ("trigger", *status), "{tool}");
        assert_eq!(serde_json::from_str::<Value>(&row.input).unwrap(), *args, "{tool}");
        assert!(row.ended_at.is_some(), "{tool}");
    }
    sc.fake.world_tool(crate::living::ACTIVITY, json!({}), &job).await;
    assert!(
        sc.w.activity(sc.world).iter().all(|a| a.name != crate::living::ACTIVITY),
        "reading the record writes nothing to it"
    );
    let robot: Vec<_> = rows.iter().filter(|a| a.actor == "robot").collect();
    assert_eq!(robot.len(), 1, "{rows:#?}");
    assert_eq!(
        (robot[0].name.as_str(), robot[0].source.as_str(), robot[0].status.as_str()),
        ("live", "helper", "error")
    );
    sc.s.until("the step of a World tool", |v| {
        v["event"]["type"] == "step" && v["event"]["name"] == crate::living::CHAT_HISTORY && v["event"]["status"] == "done"
    })
    .await;
}

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_26_make_a_coffee_and_every_other_pastime_affects_nothing_and_is_logged() {
    let mut sc = scene(lively(1000, 1)).await;
    quiet(&sc).await;
    sc.w.app.hold_life_clock();
    for need in ["hunger", "thirst", "sleep", "hygiene", "oral", "toilet", "movement"] {
        sc.w.app.set_need(sc.world, need, 60.0);
    }
    let before = values(&sc);
    sc.fake.turn(Turn {
        answer: "Kahve yapıyorum".into(),
        tools: vec![life("live", json!({ "activities": [{ "type": "coffee" }] }))],
        ..Turn::default()
    });
    let from = sc.s.mark();
    answered(&mut sc.s, "bir kahve yap").await;
    let coffee = sc.fake.world_results().into_iter().find(|r| r.0 == "live").unwrap();
    assert_eq!(coffee.2["activities"][0]["type"], "coffee");
    assert_eq!(coffee.2["activities"][0]["affects"], "none");
    assert_eq!(coffee.2["activities"][0]["started"], true);
    assert_eq!(coffee.2["needs"].as_array().unwrap().len(), 7);
    assert_eq!(coffee.2["needs"][0]["text"], "Pek aç değilim.");
    sc.s.until_from(from, "the coffee", state("coffee", "walking")).await;
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    // The fake BlackShard keeps no drawings: an empty gallery wall refuses looking at one of them, a hung one is looked at.
    let (failed, answer) = sc
        .fake
        .world_tool("live", json!({ "activities": [{ "type": crate::galeri::DRAWING }], "stop": true }), &job)
        .await;
    let refused = crate::text::say(crate::text::Code::GaleriNoDrawings, crate::text::Lang::Tr);
    assert!(failed && answer.as_str() == Some(refused.as_str()), "no drawing hangs: {answer}");
    super::hang_drawing(&sc).await;
    for (name, _) in crate::life::LEISURE {
        if crate::rules::FACIAL_HAIR_KINDS.contains(&name) {
            let (failed, answer) = sc
                .fake
                .world_tool("live", json!({ "activities": [{ "type": name }], "stop": true }), &job)
                .await;
            assert!(failed && answer.as_str().unwrap_or_default().contains("kirli sakal varken"), "{name}: {answer}");
            continue;
        }
        if name == crate::rules::karaoke::KARAOKE {
            let (failed, answer) = sc
                .fake
                .world_tool("live", json!({ "activities": [{ "type": name }], "stop": true }), &job)
                .await;
            let refused = crate::text::say(crate::text::Code::KaraokeNoSong, crate::text::Lang::Tr);
            assert!(
                failed && answer.as_str() == Some(refused.as_str()),
                "karaoke needs a sung song in the song book, and this one is empty: {answer}"
            );
            continue;
        }
        let answer = ask(&sc, &job, json!({ "activities": [{ "type": name }], "stop": true })).await;
        assert_eq!(answer["activities"][0]["affects"], "none", "{name}");
        if answer["activities"][0]["started"] != true {
            sc.s.until(name, |v| {
                v["event"]["type"] == "activity_state"
                    && v["event"]["activity"] == *name
                    && (v["event"]["status"] == "walking" || v["event"]["status"] == "running")
            })
            .await;
        }
    }
    sc.fake.job_end(&job, "done", "").await.unwrap();
    let after = values(&sc);
    for n in 0..7 {
        assert!(
            after[n] <= before[n] + 1e-9 && before[n] - after[n] < 0.5,
            "need {n}: {} then {}",
            before[n],
            after[n]
        );
    }
    let logged: Vec<String> = sc.w.activity(sc.world).into_iter().filter(|a| a.kind_is_leisure()).map(|a| a.name).collect();
    for (name, _) in crate::life::LEISURE
        .iter()
        .filter(|(n, _)| !crate::rules::FACIAL_HAIR_KINDS.contains(n) && *n != crate::rules::karaoke::KARAOKE)
    {
        assert!(logged.iter().any(|l| l == name), "{name} is logged");
    }
}

/// World's own wake turn, started through the hook as `run_wake` starts it: its job id and its wire job.
async fn own_wake(sc: &Scene) -> (String, Value) {
    let world_job = uuid::Uuid::new_v4().to_string();
    let pending = crate::app::Pending {
        world_id: sc.world,
        key_row: 1,
        connection_id: sc.c,
        kind: JobKind::Wake,
        conversation_id: None,
        fresh_conversation: false,
        matched: false,
    };
    sc.w.app.add_pending(&world_job, pending);
    crate::store::insert_job(
        &sc.w.app.db(),
        &crate::store::NewJob {
            id: &world_job,
            world_id: sc.world,
            connection_id: sc.c,
            blackshard_job_id: None,
            kind: JobKind::Wake,
            parent_job: None,
            run_id: None,
            helper_index: None,
            title: None,
            conversation_id: None,
        },
    )
    .unwrap();
    let mut wake = Fake::job("api", owner());
    wake["metadata"] = json!({ "world_job": world_job, "world_kind": "wake" });
    sc.fake.job_start(&wake).await.unwrap();
    (world_job, wake)
}

fn wake_body(sc: &Scene, id: &str) -> crate::protocol::Body {
    sc.w.jobs(sc.world).into_iter().find(|j| j.id == id).unwrap().embodied
}

#[tokio::test(flavor = "multi_thread")]
async fn a_wake_that_stays_silent_leaves_the_engine_pastime_going_to_its_own_end() {
    let mut sc = scene(lively(30, 10)).await;
    patch(&sc, json!({ "leisure": true, "leisure_gap_min": 1, "leisure_gap_max": 1, "forced_below": 0 })).await;
    let running =
        sc.s.until("an engine pastime at home", |v| {
            v["event"]["type"] == "activity_state"
                && v["event"]["engine"] == true
                && v["event"]["status"] == "running"
                && !outside_item(&v["event"]["item"])
                && v["event"]["ends_at"].as_i64().is_some_and(|end| end > now_ms() + 2_000)
        })
        .await;
    let name = running["event"]["activity"].as_str().unwrap().to_string();
    let id = running["event"]["activity_id"].clone();
    let (world_job, wake) = own_wake(&sc).await;
    assert_eq!(
        wake_body(&sc, &world_job),
        crate::protocol::Body::None,
        "the wake does not take the body up front"
    );
    assert_eq!(
        sc.w.app.wake_blocker(sc.world, now_ms()),
        Some("embodied"),
        "a wake without the body still holds the next wake back"
    );
    assert!(sc.w.logs.all().contains("\"body\":\"none\""), "the wake's job is logged without the body");
    // The agent answers nothing and calls nothing that needs the body: it stays silent, on its phone.
    assert_eq!(
        sc.fake.tool_start(&wake, "s1", "stay_silent", json!({})).await.unwrap(),
        json!({ "decision": "run" })
    );
    assert_eq!(wake_body(&sc, &world_job), crate::protocol::Body::None, "staying silent needs no body");
    sc.fake.tool_end(&wake, "s1", "stay_silent", "done", "").await.unwrap();
    sc.fake.job_end(&wake, "done", "").await.unwrap();
    let silent_at = now_ms();
    let end =
        sc.s.until("the pastime's own end", |v| {
            v["event"]["type"] == "activity_state" && v["event"]["activity_id"] == id && (v["event"]["status"] == "cut" || v["event"]["status"] == "done")
        })
        .await;
    assert_eq!(end["event"]["status"], "done", "a silent wake never cuts {name}");
    assert!(end["event"]["at"].as_i64().unwrap() >= silent_at, "{name} went on past the silent wake");
    assert_eq!(wake_body(&sc, &world_job), crate::protocol::Body::None, "the silent wake never held the body");
    assert!(leftovers(&sc).is_empty(), "nothing is left unfinished");
}

/// Whether an activity's item stands outside the house (past the airlock's outer door), where tools go on the tablet.
fn outside_item(item: &Value) -> bool {
    let stand = item.as_str().and_then(|id| crate::layout::house().item(id)).map(|i| i.stand);
    stand.is_some_and(|s| crate::here::outside(crate::protocol::Point { x: s[0], y: s[1] }))
}

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_27_an_engine_pastime_is_cut_at_once_by_a_message_and_by_a_wakes_first_body_tool_and_leaves_nothing_unfinished() {
    let mut sc = scene(lively(150, 10)).await;
    patch(&sc, json!({ "leisure": true, "leisure_gap_min": 1, "leisure_gap_max": 1, "forced_below": 0 })).await;
    // At home a message cuts an engine pastime at once; outside the house it goes on and the tools go on the tablet
    // (TABLET.md, checked in body::life::tablet_outside), so the message is sent during one at home.
    let running =
        sc.s.until("an engine pastime at home", |v| {
            v["event"]["type"] == "activity_state" && v["event"]["engine"] == true && v["event"]["status"] == "running" && !outside_item(&v["event"]["item"])
        })
        .await;
    let name = running["event"]["activity"].as_str().unwrap().to_string();
    let ends = running["event"]["ends_at"].as_i64().unwrap();
    assert!(sc.w.app.life_wake_allowed(sc.world), "an engine pastime never holds a wake back");
    sc.fake.turn(Turn {
        answer: "Buradayım".into(),
        tools: vec![tool("web_search")],
        ..Turn::default()
    });
    let sent = now_ms();
    sc.s.say(json!({ "type": "send", "text": "orada mısın" })).await;
    let cut =
        sc.s.until("the cut pastime", |v| {
            v["event"]["type"] == "activity_state" && v["event"]["activity"] == name.as_str() && v["event"]["status"] == "cut"
        })
        .await;
    let at = cut["event"]["at"].as_i64().unwrap();
    assert!(at >= sent && at < ends, "the pastime is cut by the message before it would end");
    eventually("the tool runs", || !sc.fake.answers().is_empty()).await;
    let ran = sc.fake.answers().last().unwrap().2;
    let walk =
        sc.s.until("the walk", |v| {
            v["event"]["type"] == "actor_move" && v["event"]["actor"] == AGENT && v["event"]["start"].as_i64().unwrap() >= at
        })
        .await;
    let walked = walk["event"]["start"].as_i64().unwrap() + walk["event"]["duration_ms"].as_i64().unwrap();
    assert!(ran >= walked, "the tool runs on arrival");
    let job = sc.w.jobs(sc.world).into_iter().rfind(|j| j.kind == JobKind::Chat).unwrap();
    let held = *sc.w.holds(sc.c, &json!({ "id": job.blackshard_job_id })).last().unwrap();
    let walk_ms = walk["event"]["duration_ms"].as_i64().unwrap();
    assert!(
        held - walk_ms < (ends - at).max(1),
        "the tool does not wait for the pastime: held {held} ms for a {walk_ms} ms walk"
    );
    let exit = crate::anims::timing(&name).exit_ms * sc.w.app.rules.pace_permille as i64 / 1000;
    assert!(
        walk["event"]["start"].as_i64().unwrap() - at <= exit + (ends - at) / 2,
        "nobody waits for the pastime or its exit"
    );
    let next =
        sc.s.until("another engine pastime", |v| {
            v["event"]["type"] == "activity_state"
                && v["event"]["engine"] == true
                && v["event"]["status"] == "running"
                && v["event"]["at"].as_i64().unwrap() > at
        })
        .await;
    let second = next["event"]["activity"].as_str().unwrap().to_string();
    let second_ends = next["event"]["ends_at"].as_i64().unwrap();
    assert!(sc.w.app.life_wake_allowed(sc.world));
    let (world_job, wake) = own_wake(&sc).await;
    assert_eq!(wake_body(&sc, &world_job), crate::protocol::Body::None, "a wake starts without the body");
    // Outside the house a job never cuts the activity: its tools go on the tablet, so the engine's outing goes on to its
    // own end (TABLET.md). At home the wake cuts it at once with its first tool that needs the body.
    if outside_item(&next["event"]["item"]) {
        let end =
            sc.s.until("the outing ends on its own", |v| {
                v["event"]["type"] == "activity_state"
                    && v["event"]["activity"] == second.as_str()
                    && (v["event"]["status"] == "cut" || v["event"]["status"] == "done")
            })
            .await;
        assert_eq!(end["event"]["status"], "done", "a job outside does not cut the engine's outing");
    } else {
        let woke = now_ms();
        let (ran, cut) = tokio::join!(
            sc.fake.tool_start(&wake, "w1", "web_search", json!({})),
            sc.s.until("the wake's tool cuts it", |v| {
                v["event"]["type"] == "activity_state" && v["event"]["activity"] == second.as_str() && v["event"]["status"] == "cut"
            })
        );
        assert_eq!(ran.unwrap(), json!({ "decision": "run" }));
        let cut_at = cut["event"]["at"].as_i64().unwrap();
        assert!(
            cut_at >= woke && cut_at < second_ends,
            "the wake's first body tool cuts the pastime before it would end"
        );
        assert_eq!(wake_body(&sc, &world_job), crate::protocol::Body::Agent, "the wake took the body with its tool");
        sc.fake.tool_end(&wake, "w1", "web_search", "done", "").await.unwrap();
    }
    assert!(leftovers(&sc).is_empty(), "engine pastimes are never left unfinished");
    let rows = sc.w.activity(sc.world);
    assert!(rows.iter().filter(|r| r.kind_is_leisure()).all(|r| r.source == "self"));
    sc.fake.job_end(&wake, "done", "").await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_32_reading_cut_by_a_message_drops_the_book_stands_up_and_walks_to_the_first_tool_within_a_second() {
    let mut sc = scene(Rules {
        life_write_ms: 500,
        ..lively(100, 1000)
    })
    .await;
    quiet(&sc).await;
    trigger_asks(&sc, json!({ "activities": [{ "type": "read" }] })).await;
    sc.s.until("reading", state("read", "running")).await;
    sc.fake.turn(Turn {
        answer: "Kitabı bıraktım".into(),
        tools: vec![tool("web_search")],
        ..Turn::default()
    });
    let before = sc.s.seen.len();
    sc.s.say(json!({ "type": "send", "text": "bir şey ara" })).await;
    let cut = sc.s.until("the cut", state("read", "cut")).await;
    let at = cut["event"]["at"].as_i64().unwrap();
    let walk =
        sc.s.until("the walk to the tool", |v| {
            v["event"]["type"] == "actor_move" && v["event"]["actor"] == AGENT && v["event"]["start"].as_i64().unwrap() >= at
        })
        .await;
    let start = walk["event"]["start"].as_i64().unwrap();
    let slack = sc.w.app.rules.life_tick_ms as i64 + 500;
    assert!(
        start - at <= sc.w.app.rules.exit_cut_ms as i64 + slack,
        "walks {} ms after the cut: the cut exit is at most a second, plus one tick and scheduling",
        start - at
    );
    let seen = &sc.s.seen[before..];
    assert!(seen.iter().any(|v| v["event"]["type"] == "animation_stop"
        && v["event"]["animation"].as_str().is_some_and(|a| a == "read" || a == "read.bed")
        && v["event"]["actor"] == AGENT));
    let end = walk["event"]["path"].as_array().unwrap().last().unwrap().clone();
    assert!(crate::layout::house()
        .copies_of("hacker_station")
        .any(|i| (i.stand[0] - end["x"].as_f64().unwrap()).abs() < 1e-6 && (i.stand[1] - end["y"].as_f64().unwrap()).abs() < 1e-6));
    let started = walk["event"]["path"][0].clone();
    let shelf = crate::layout::house().copies_of("bookshelf").next().unwrap();
    let chair = crate::layout::house().copies_of("armchair").next().unwrap();
    let from = crate::protocol::Point {
        x: started["x"].as_f64().unwrap(),
        y: started["y"].as_f64().unwrap(),
    };
    let bed = crate::layout::house().copies_of("bed").next().unwrap();
    let near = [shelf.stand, chair.stand, bed.alt.as_ref().unwrap().stand]
        .iter()
        .map(|p| crate::path::distance(from, crate::layout::point(*p)))
        .fold(f64::INFINITY, f64::min);
    assert!(near < 0.3, "the walk starts where the reading was, {near} m away");
}

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_34_a_day_of_engine_idling_leaves_the_default_record_on_tools_and_needs_with_the_right_hidden_count() {
    let sc = scene(lively(1000, 10)).await;
    quiet(&sc).await;
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    for n in 0..3 {
        let call = format!("t{n}");
        sc.fake.tool_start(&job, &call, "SearchIndexTool", json!({ "query": n })).await.unwrap();
        sc.fake.tool_end(&job, &call, "SearchIndexTool", "done", "bulundu").await.unwrap();
    }
    sc.fake.job_end(&job, "done", "").await.unwrap();
    let day = 24 * 60 * 60 * 1000;
    let start = now_ms() - day;
    let mut idle = 0;
    let mut t = start;
    while t < start + day {
        let name = crate::life::pick_leisure(None, idle, true, true, true);
        seed(&sc, name, "self", false, true, t);
        idle += 1;
        t += 3 * 60_000;
    }
    seed(&sc, "eat", "chat", false, false, start + 1000);
    seed(&sc, "shower", "self", true, false, start + 2000);
    let (failed, page) = sc.fake.world_tool("activity", json!({}), &job).await;
    assert!(!failed, "{page}");
    assert_eq!(page["hidden_idle"], idle as i64);
    assert_eq!(page["total"], 5);
    let names: Vec<&str> = page["activities"].as_array().unwrap().iter().map(|a| a["name"].as_str().unwrap()).collect();
    assert_eq!(names.iter().filter(|n| **n == "SearchIndexTool").count(), 3);
    assert!(names.contains(&"eat") && names.contains(&"shower"), "forced activities always show");
    let (_, leisure) = sc.fake.world_tool("activity", json!({ "kind": "leisure", "limit": 100 }), &job).await;
    assert_eq!((leisure["total"].as_i64(), leisure["hidden_idle"].as_i64()), (Some(idle as i64), Some(0)));
    assert_eq!(leisure["activities"].as_array().unwrap().len(), 100);
    let (_, own) = sc.fake.world_tool("activity", json!({ "source": "self" }), &job).await;
    assert_eq!(own["total"], idle as i64 + 1);
}

fn seed(sc: &Scene, name: &'static str, source: &'static str, forced: bool, engine: bool, at: i64) -> i64 {
    let id = sc.w.app.life_ids.fetch_add(1, Ordering::SeqCst) + 1;
    let kind = crate::life::kind(name).unwrap();
    let row = LifeRow {
        id,
        world_id: sc.world,
        kind: if kind.class == crate::life::Class::Leisure { "leisure" } else { "life" },
        activity: name,
        variant: None,
        item: crate::life::item_of(name, None),
        copy: None,
        planned_ms: 30_000,
        status: LifeStatus::Done,
        forced,
        engine,
        by_job: None,
        source,
        requested_at: at,
        begun_at: Some(at),
        started_at: Some(at),
        ended_at: Some(at + 30_000),
        gained: None,
        cut_by: None,
        input: json!({ "type": name }).to_string(),
        result: Some(json!({ "status": "done", "affects": crate::life::affects(name) }).to_string()),
        shown: None,
        book: None,
    };
    activity::save_life(&sc.w.app.db(), &row).unwrap();
    id
}

#[tokio::test(flavor = "multi_thread")]
async fn a_cut_step_still_carries_its_count_and_exit_code() {
    let sc = scene(lively(1000, 10)).await;
    quiet(&sc).await;
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    let shell = json!({ "output": "x".repeat(500), "exit_code": 2 }).to_string();
    let web: Vec<Value> = (0..6)
        .map(|i| json!({ "title": format!("Sayfa {i}"), "url": format!("https://ornek.org/{i}"), "snippet": "y".repeat(220) }))
        .collect();
    let web = json!({ "query": "fener", "results": web }).to_string();
    let hits: Vec<Value> = (0..5)
        .map(|i| json!({ "id": format!("r{i}"), "kind": "memory", "text": "z".repeat(200) }))
        .collect();
    let memory = json!({ "results": hits }).to_string();
    for (call, name, result) in [("s", "shell_run", &shell), ("w", "web_search", &web), ("m", "memory_search", &memory)] {
        sc.fake
            .tool_start(&job, call, name, json!({ "query": "fener", "command": "ls" }))
            .await
            .unwrap();
        sc.fake.tool_end(&job, call, name, "done", result).await.unwrap();
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    sc.fake.job_end(&job, "done", "").await.unwrap();
    let (_, page) = get(&sc, "/api/activity?names=shell_run,web_search,memory_search").await;
    let records = page["records"].as_array().unwrap();
    let pick = |name: &str| records.iter().find(|r| r["name"] == name).unwrap().clone();
    for name in ["shell_run", "web_search", "memory_search"] {
        let r = pick(name);
        assert_eq!(r["shortened"], true, "{name}");
        assert!(serde_json::from_str::<Value>(r["result"].as_str().unwrap()).is_err(), "{name} is cut");
    }
    assert_eq!(pick("shell_run")["summary"], json!({ "count": null, "exit_code": 2 }));
    assert_eq!(pick("web_search")["summary"], json!({ "count": 6, "exit_code": null }));
    assert_eq!(pick("memory_search")["summary"], json!({ "count": 5, "exit_code": null }));
}

#[tokio::test(flavor = "multi_thread")]
async fn the_activity_record_filters_sorts_pages_searches_turkish_and_gives_whole_rows_by_id() {
    let sc = scene(lively(1000, 10)).await;
    quiet(&sc).await;
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    let long = "ş".repeat(500);
    sc.fake.tool_start(&job, "a", "web_search", json!({ "query": "Işık hızı" })).await.unwrap();
    sc.fake.tool_end(&job, "a", "web_search", "done", "299 792 km/s").await.unwrap();
    tokio::time::sleep(Duration::from_millis(20)).await;
    sc.fake.tool_start(&job, "b", "doc_read", json!({ "text": long })).await.unwrap();
    sc.fake.tool_end(&job, "b", "doc_read", "error", "okunamadı").await.unwrap();
    sc.fake.job_end(&job, "done", "").await.unwrap();
    let bot = Fake::helper(owner(), "parent", 0);
    sc.fake.job_start(&bot).await.unwrap();
    sc.fake.tool_start(&bot, "r", "SearchIndexTool", json!({ "query": "anı" })).await.unwrap();
    sc.fake.tool_end(&bot, "r", "SearchIndexTool", "done", "ışıklı anı").await.unwrap();
    let now = now_ms();
    seed(&sc, "coffee", "self", false, true, now + 1000);
    seed(&sc, "shower", "self", true, false, now + 2000);
    seed(&sc, "eat", "chat", false, false, now + 3000);
    let sc = &sc;
    let list = |q: &str| {
        let path = format!("/api/activity{q}");
        async move { get(sc, &path).await }
    };
    let (_, all) = list("").await;
    assert_eq!((all["total"].as_i64(), all["hidden_idle"].as_i64()), (Some(5), Some(1)));
    let names = |v: &Value| {
        v["records"]
            .as_array()
            .unwrap()
            .iter()
            .map(|r| r["name"].as_str().unwrap().to_string())
            .collect::<Vec<_>>()
    };
    assert_eq!(names(&all), ["eat", "shower", "SearchIndexTool", "doc_read", "web_search"], "newest first");
    assert_eq!(names(&list("?sort=oldest").await.1)[0], "web_search");
    let (_, tools) = list("?kind=tool").await;
    assert_eq!((tools["total"].as_i64(), tools["hidden_idle"].as_i64()), (Some(3), Some(0)));
    assert_eq!(names(&list("?names=web_search,doc_read").await.1).len(), 2);
    assert_eq!(names(&list("?items=hacker_station").await.1), ["web_search"]);
    assert_eq!(names(&list("?actor=robot").await.1), ["SearchIndexTool"]);
    assert_eq!(names(&list("?source=helper").await.1), ["SearchIndexTool"]);
    assert_eq!(names(&list("?status=error").await.1), ["doc_read"]);
    assert_eq!(names(&list("?forced=true").await.1), ["shower"]);
    assert_eq!(names(&list("?kind=leisure").await.1), ["coffee"]);
    assert_eq!(names(&list("?source=self").await.1), ["shower", "coffee"]);
    for q in ["?query=isik", "?query=IŞIK", "?query=%C4%B1%C5%9F%C4%B1k", "?query=hizi"] {
        let (_, found) = list(q).await;
        assert!(names(&found).contains(&"web_search".to_string()), "{q}: {found}");
    }
    let (_, glow) = list("?query=ışık").await;
    assert_eq!(names(&glow).len(), 2, "the robot's result matches as well");
    assert_eq!(list("?query=hız&sort=relevance").await.0, 200);
    assert_eq!(list("?sort=relevance").await.0, 400, "relevance needs a query");
    let from = crate::life::iso(now + 1500);
    let (_, later) = list(&format!("?from={from}")).await;
    assert_eq!(names(&later), ["eat", "shower"]);
    let (_, first) = list("?limit=2").await;
    assert_eq!((first["next_offset"].as_i64(), first["records"].as_array().unwrap().len()), (Some(2), 2));
    let (_, last) = list("?limit=2&offset=4").await;
    assert_eq!((last["next_offset"].clone(), last["records"].as_array().unwrap().len()), (Value::Null, 1));
    let (_, longest) = list("?sort=longest&kind=life").await;
    assert_eq!(longest["records"].as_array().unwrap().len(), 2);
    let doc = all["records"].as_array().unwrap().iter().find(|r| r["name"] == "doc_read").unwrap().clone();
    let job_id = doc["job_id"].as_str().unwrap().to_string();
    assert_eq!(
        names(&list(&format!("?job={job_id}")).await.1),
        ["doc_read", "web_search"],
        "one job's tool steps"
    );
    assert_eq!(list("?job=nothing").await.1["total"], 0);
    assert_eq!(doc["input"].as_str().unwrap().chars().count(), 300);
    assert_eq!(doc["shortened"], true);
    let (status, whole) = list(&format!("/{}", doc["id"])).await;
    assert_eq!(status, 200);
    assert!(whole["input"].as_str().unwrap().contains(&long));
    assert_eq!(list("/999999").await.0, 404);
    assert_eq!(list("?kind=meal").await.0, 400);
    let (failed, by_tool) = sc.fake.world_tool("activity", json!({ "id": doc["id"] }), &bot).await;
    assert!(!failed);
    assert!(by_tool["input"].as_str().unwrap().contains(&long));
    assert!(by_tool["started_at"].as_str().unwrap().ends_with('Z'), "times are ISO 8601");
    let (_, paged) = sc.fake.world_tool("activity", json!({ "limit": 1, "offset": 1 }), &bot).await;
    assert_eq!(
        (paged["offset"].as_i64(), paged["next_offset"].as_i64(), paged["total"].as_i64()),
        (Some(1), Some(2), Some(5))
    );
    let (failed, _) = sc.fake.world_tool("activity", json!({ "sort": "loudest" }), &bot).await;
    assert!(failed);
    let deleted =
        sc.w.http
            .delete(sc.w.url("/api/activity"))
            .header("cookie", format!("engram_world={}", sc.cookie))
            .send()
            .await
            .unwrap();
    assert_eq!(deleted.json::<Value>().await.unwrap()["deleted"], 6);
    assert_eq!(list("").await.1["total"], 0);
    assert_eq!(list("?query=isik").await.1["total"], 0, "the search index goes with the rows");
}

#[tokio::test(flavor = "multi_thread")]
async fn the_world_tools_need_a_known_caller_and_an_open_world() {
    let sc = scene(lively(1000, 10)).await;
    let stranger = Fake::job("api", Fake::owner("nobody", Some("p9")));
    for tool in ["live", "activity"] {
        let (failed, answer) = sc.fake.world_tool(tool, json!({ "activities": [{ "type": "coffee" }] }), &stranger).await;
        assert!(failed);
        assert!(answer.as_str().unwrap().contains("Bu kişinin evreni açık değil"), "{answer}");
    }
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    let (failed, answer) = sc.fake.world_tool("live", json!({ "activities": [{ "type": "siesta" }] }), &job).await;
    assert!(failed && answer.as_str().unwrap().contains("live"));
    let Scene { w, fake, world, s, .. } = sc;
    drop(s);
    eventually("the world closes", || !w.app.is_open(world)).await;
    for tool in ["live", "activity"] {
        let (failed, answer) = fake.world_tool(tool, json!({ "activities": [{ "type": "coffee" }] }), &job).await;
        assert!(failed, "{tool}");
        assert!(answer.as_str().unwrap().contains("açık değil"));
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_bodiless_job_is_untouched_by_an_activity_and_its_own_request_waits_for_the_body() {
    let mut sc = scene(lively(10, 10)).await;
    quiet(&sc).await;
    let first = Fake::job("trigger", owner());
    sc.fake.job_start(&first).await.unwrap();
    ask(&sc, &first, json!({ "activities": [{ "type": "eat" }] })).await;
    sc.s.until("eating", state("eat", "running")).await;
    let other = Fake::job("trigger", owner());
    sc.fake.job_start(&other).await.unwrap();
    let answer = sc.fake.tool_start(&other, "x", "web_search", json!({})).await.unwrap();
    assert_eq!(answer, json!({ "decision": "run" }));
    assert!(sc.w.holds(sc.c, &other).is_empty(), "a bodiless job never waits");
    let late = ask(&sc, &other, json!({ "activities": [{ "type": "coffee" }] })).await;
    assert_eq!(late["activities"][0]["started"], false);
    sc.s.until("the meal goes on", state("eat", "done")).await;
    assert!(
        !sc.s.seen.iter().any(state("coffee", "walking")),
        "the coffee waits while another job holds the body"
    );
    sc.fake.job_end(&first, "done", "").await.unwrap();
    sc.s.until("the coffee starts once the body is free", state("coffee", "walking")).await;
    sc.fake.job_end(&other, "done", "").await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn the_same_jobs_next_tool_waits_for_a_short_activity_and_stop_cuts_and_empties_without_leftovers() {
    let mut sc = scene(lively(10, 10)).await;
    quiet(&sc).await;
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    ask(&sc, &job, json!({ "activities": [{ "type": "drink" }, { "type": "brush" }] })).await;
    let answer = sc.fake.tool_start(&job, "t", "SearchIndexTool", json!({})).await.unwrap();
    assert_eq!(answer["decision"], "run");
    let brushed = sc.s.until("the brushing ends", state("brush", "done")).await;
    assert!(sc.fake.answered_at("t").unwrap() >= brushed["event"]["at"].as_i64().unwrap());
    sc.fake.tool_end(&job, "t", "SearchIndexTool", "done", "").await.unwrap();
    sc.w.app.set_need(sc.world, "movement", 10.0);
    ask(
        &sc,
        &job,
        json!({ "activities": [{ "type": "exercise", "exercise": "punch_bag" }, { "type": "shower" }] }),
    )
    .await;
    sc.s.until("the workout", state("exercise", "running")).await;
    let stopped = ask(&sc, &job, json!({ "stop": true })).await;
    assert_eq!(stopped["stopped"], true);
    sc.s.until("cut", state("exercise", "cut")).await;
    sc.s.until("dropped", state("shower", "cancelled")).await;
    assert!(leftovers(&sc).is_empty(), "the agent's own stop leaves nothing unfinished");
    sc.fake.job_end(&job, "done", "").await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn closing_cuts_the_activity_turns_the_queue_into_leftovers_and_puts_the_agent_in_the_capsule() {
    let mut sc = scene(lively(100, 10)).await;
    quiet(&sc).await;
    trigger_asks(&sc, json!({ "activities": [{ "type": "eat" }, { "type": "shower" }] })).await;
    sc.s.until("eating", state("eat", "running")).await;
    sc.fake.silence_models(true);
    sc.s.until("the walk into the capsule", |v| {
        v["event"]["type"] == "animation_start" && v["event"]["animation"] == "cryo_in" && v["event"]["actor"] == AGENT
    })
    .await;
    let pod = crate::layout::house().copies_of("cryo_pod").next().unwrap().stand;
    let walk =
        sc.s.seen
            .iter()
            .rev()
            .find(|v| v["event"]["type"] == "actor_move" && v["event"]["actor"] == AGENT)
            .cloned()
            .unwrap();
    let end = walk["event"]["path"].as_array().unwrap().last().unwrap().clone();
    assert!(
        (end["x"].as_f64().unwrap() - pod[0]).abs() < 1e-6 && (end["y"].as_f64().unwrap() - pod[1]).abs() < 1e-6,
        "BlackShard dropped with the screen in view: the agent walks in"
    );
    assert!(sc.s.seen.iter().any(state("eat", "cut")));
    assert!(sc.s.seen.iter().any(state("shower", "cancelled")));
    assert_eq!(
        leftovers(&sc).iter().map(|(_, r)| r.as_str()).collect::<Vec<_>>(),
        ["closed"],
        "the started meal is met, the queued shower is left over"
    );
    let frozen = values(&sc);
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert_eq!(values(&sc), frozen, "the needs freeze");
    sc.fake.silence_models(false);
    sc.s.until("out of the capsule", |v| {
        v["event"]["type"] == "animation_start" && v["event"]["animation"] == "cryo_out"
    })
    .await;
    let Scene { w, world, s, .. } = sc;
    drop(s);
    eventually("closed without a screen", || !w.app.need_values(world).1).await;
    let actor = w.app.actor_position(world, AGENT).unwrap();
    assert!(
        crate::path::distance(actor, crate::layout::point(pod)) < 1e-6,
        "without a screen the agent is placed in the capsule"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_crash_applies_the_closing_rule_to_the_last_written_state_at_startup() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("world.db");
    let runtime = || tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().unwrap();
    let rules = Rules {
        life_write_ms: 100,
        ..lively(100, 10)
    };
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
    w.app.set_need(world, "hunger", 42.0);
    let job = Fake::job("trigger", owner());
    fake.job_start(&job).await.unwrap();
    fake.world_tool("live", json!({ "activities": [{ "type": "read" }, { "type": "eat" }] }), &job)
        .await;
    s.until("reading", state("read", "running")).await;
    let written = |w: &crate::testkit::TestWorld| -> (f64, i64) {
        w.app
            .db()
            .query_row("SELECT value, updated_at FROM needs WHERE world_id = ?1 AND need = 'hunger'", [world], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .unwrap()
    };
    let (_, at) = written(&w);
    eventually("a later state write", || written(&w).1 > at).await;
    tokio::task::spawn_blocking(move || first.shutdown_timeout(Duration::from_millis(100)))
        .await
        .unwrap();
    drop(w);
    let second = runtime();
    let w = crate::testkit::start_on(rules, path.clone(), &second).await;
    let statuses: Vec<(String, String)> = {
        let db = w.app.db();
        let mut stmt = db.prepare("SELECT type, status FROM life_activities ORDER BY id").unwrap();
        stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).unwrap().map(Result::unwrap).collect()
    };
    assert_eq!(
        statuses,
        [("read".to_string(), "cut".to_string()), ("eat".to_string(), "cancelled".to_string())]
    );
    let reasons: Vec<String> = {
        let db = w.app.db();
        let mut stmt = db.prepare("SELECT reason FROM leftovers ORDER BY rowid").unwrap();
        stmt.query_map([], |r| r.get(0)).unwrap().map(Result::unwrap).collect()
    };
    assert_eq!(reasons, ["closed", "closed"]);
    let logged: Vec<String> = w.activity(world).into_iter().map(|a| a.status).collect();
    assert!(logged.contains(&"cut".to_string()) && !logged.contains(&"running".to_string()));
    let last = written(&w).0;
    let (values, open) = w.app.need_values(world);
    assert!(!open);
    assert!((values[0] - last).abs() < 1e-9, "the needs stay at the last written state");
    assert!((last - 42.0).abs() < 1.0);
    second.shutdown_background();
}

fn late_life(app: &crate::app::App, job: &crate::store::JobRow) -> Option<crate::note::Said> {
    let said = crate::note::life(app, job);
    std::thread::sleep(std::time::Duration::from_millis(app.rules.note_ms + 100));
    said
}

#[tokio::test(flavor = "multi_thread")]
async fn a_life_part_that_misses_the_note_leaves_its_activities_untold_for_the_next_note() {
    let sc = scene(lively(10, 10)).await;
    patch(&sc, json!({ "leisure": false })).await;
    let id = seed(&sc, "plants", "self", false, true, now_ms());
    let job = sc.w.jobs(sc.world).into_iter().next().unwrap();
    let job = crate::store::JobRow { kind: JobKind::Trigger, ..job };
    let missed = sc.w.app.note_with(&job, &[late_life]).await;
    assert!(!missed.contains("Bitki duvarını suladım."), "{missed}");
    assert!(
        crate::activity::untold(&sc.w.app.db(), sc.world).unwrap().iter().any(|d| d.id == id),
        "a part cut off by the second is not told"
    );
    let note = sc.w.app.note_with(&job, crate::note::PARTS).await;
    assert!(note.contains("Bitki duvarını suladım."), "{note}");
    assert!(!crate::activity::untold(&sc.w.app.db(), sc.world).unwrap().iter().any(|d| d.id == id));
}

#[tokio::test(flavor = "multi_thread")]
async fn the_note_parts_tell_needs_forced_acts_the_last_engine_pastime_the_interruption_and_leftovers_once_to_the_next_job() {
    let mut sc = scene(lively(10, 10)).await;
    patch(&sc, json!({ "leisure": false })).await;
    sc.w.app.set_need(sc.world, "hygiene", 5.0);
    sc.s.until("the forced shower", state("shower", "done")).await;
    patch(&sc, json!({ "forced_below": 0 })).await;
    let now = now_ms();
    seed(&sc, "coffee", "self", false, true, now);
    seed(&sc, "plants", "self", false, true, now + 1);
    let first = Fake::job("trigger", owner());
    let note = sc.fake.job_start(&first).await.unwrap()["note"].as_str().unwrap().to_string();
    assert!(
        note.starts_with(&crate::text::say(crate::text::Code::NoteHeader, crate::text::Lang::Tr)),
        "{note}"
    );
    assert!(note.contains("Tertemizim.") && !note.contains("I'm spotless."), "{note}");
    assert!(note.contains("Dayanamadım, gidip duş aldım."), "{note}");
    assert!(note.contains("Bitki duvarını suladım."), "{note}");
    assert!(!note.contains("Kahve içtim."), "only the last engine pastime is told");
    ask(&sc, &first, json!({ "activities": [{ "type": "nap", "minutes": 30 }, { "type": "brush" }] })).await;
    sc.fake.job_end(&first, "done", "").await.unwrap();
    sc.s.until("napping", state("nap", "running")).await;
    let chat = Fake::job("trigger", owner());
    let note = sc.fake.job_start(&chat).await.unwrap()["note"].as_str().unwrap().to_string();
    assert!(note.contains("Kestirirken uyandım."), "{note}");
    assert!(!note.contains("duş aldım"), "each activity is told once");
    let lines: Vec<&str> = note.lines().collect();
    let left: Vec<usize> = (0..lines.len()).filter(|i| lines[*i].starts_with("Yarım kalan")).collect();
    assert_eq!(left.len(), 1, "the next job hears the leftovers, whatever its kind: {note}");
    assert_eq!(
        lines.get(left[0] + 1).copied(),
        Some(""),
        "the leftovers close the life part with nothing after them: {note}"
    );
    for kind in [JobKind::Wake, JobKind::Chat, JobKind::BlackshardWake, JobKind::EngramReply] {
        let (twice, _) = sc.w.app.life_note(sc.world, "next-job", kind);
        assert!(!twice.tr.iter().any(|l| l.starts_with("Yarım kalan")), "leftovers are told once: {kind:?}");
    }
    assert!(sc.w.app.life_note(sc.world, "x", JobKind::Helper).0.tr.is_empty());
    sc.fake.job_end(&chat, "done", "").await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn life_settings_round_trip_and_the_settings_page_gets_the_need_values_as_numbers() {
    let sc = scene(lively(1000, 10)).await;
    sc.w.app.set_need(sc.world, "thirst", 61.25);
    let (status, settings) = get(&sc, "/api/settings").await;
    assert_eq!(status, 200);
    let thirst = settings["needs"].as_array().unwrap().iter().find(|n| n["need"] == "thirst").unwrap().clone();
    assert_eq!(thirst["minutes"], 60);
    assert!((thirst["value"].as_f64().unwrap() - 61.2).abs() < 0.11);
    assert_eq!(settings["life_limits"]["minutes_max"], 7 * 24 * 60);
    let changed = patch(
        &sc,
        json!({ "need_minutes": [{ "need": "hunger", "minutes": 30 }], "forced_below": 20, "leisure": false, "leisure_gap_min": 2, "leisure_gap_max": 9 }),
    )
    .await;
    let hunger = changed["needs"].as_array().unwrap().iter().find(|n| n["need"] == "hunger").unwrap().clone();
    assert_eq!(hunger["minutes"], 30);
    assert_eq!((changed["forced_below"].as_i64(), changed["leisure"].as_bool()), (Some(20), Some(false)));
    assert_eq!((changed["leisure_gap_min"].as_i64(), changed["leisure_gap_max"].as_i64()), (Some(2), Some(9)));
    let refused =
        sc.w.http
            .patch(sc.w.url("/api/settings"))
            .header("cookie", format!("engram_world={}", sc.cookie))
            .json(&json!({ "need_minutes": [{ "need": "hunger", "minutes": 5 }] }))
            .send()
            .await
            .unwrap();
    assert_eq!(refused.status(), 400);
    let a = Instant::now();
    let before = values(&sc)[0];
    let b = Instant::now();
    tokio::time::sleep(Duration::from_millis(300)).await;
    let c = Instant::now();
    let after = values(&sc)[0];
    let d = Instant::now();
    let fell = before - after;
    let rate = 100.0 / 1_800_000.0;
    let (low, high) = ((c - b).as_millis() as f64 * rate, (d - a).as_millis() as f64 * rate);
    assert!(
        fell >= low - 1e-4 && fell <= high + 1e-4,
        "the new fall time applies: {fell} not in {low}..{high}"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn the_state_is_written_every_few_seconds_and_on_every_change_and_the_screen_gets_needs_and_activity_in_the_snapshot() {
    let rules = Rules {
        life_write_ms: 150,
        ..lively(1000, 10)
    };
    let sc = scene(rules).await;
    quiet(&sc).await;
    let stamp = || -> i64 {
        sc.w.app
            .db()
            .query_row("SELECT max(updated_at) FROM needs WHERE world_id = ?1", [sc.world], |r| r.get(0))
            .unwrap()
    };
    let first = stamp();
    eventually("a periodic write", || stamp() > first).await;
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    ask(&sc, &job, json!({ "activities": [{ "type": "shower" }] })).await;
    assert_eq!(life_rows(&sc).len(), 1, "the request is written at once");
    let mut late = sc.w.screen(&sc.cookie).await;
    let snapshot = late.until("snapshot", crate::testkit::of_type("snapshot")).await;
    assert_eq!(snapshot["event"]["needs"]["needs"].as_array().unwrap().len(), 7);
    assert_eq!(snapshot["event"]["activity"]["activity"], "shower");
    late.until("a needs event", crate::testkit::of_type("needs")).await;
    sc.fake.job_end(&job, "done", "").await.unwrap();
}

trait Kinds {
    fn kind_is_life(&self) -> bool;
    fn kind_is_leisure(&self) -> bool;
}

impl Kinds for crate::store::ActivityRow {
    fn kind_is_life(&self) -> bool {
        crate::life::kind(&self.name).is_some_and(|k| k.class != crate::life::Class::Leisure)
    }

    fn kind_is_leisure(&self) -> bool {
        crate::life::is_leisure(&self.name)
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn every_list_pages_twenty_by_default_and_a_hundred_at_most_with_total_and_next_offset() {
    let sc = scene(lively(1000, 10)).await;
    quiet(&sc).await;
    let rules = crate::rules::RULES;
    assert_eq!((rules.list_limit, rules.list_limit_max, rules.page_default, rules.page_max), (20, 100, 20, 100));
    assert_eq!(
        (
            sc.w.app.rules.list_limit,
            sc.w.app.rules.list_limit_max,
            sc.w.app.rules.page_default,
            sc.w.app.rules.page_max
        ),
        (20, 100, 20, 100)
    );
    let before = get(&sc, "/api/activity").await.1["total"].as_i64().unwrap();
    let now = now_ms();
    for n in 0..130 {
        seed(&sc, "eat", "chat", false, false, now + n * 1000);
    }
    let total = before + 130;
    let count = |v: &Value, list: &str| v[list].as_array().map(Vec::len).unwrap_or(0);
    let (_, first) = get(&sc, "/api/activity").await;
    assert_eq!(
        (count(&first, "records"), first["total"].as_i64(), first["next_offset"].as_i64()),
        (20, Some(total), Some(20))
    );
    let (_, most) = get(&sc, "/api/activity?limit=500").await;
    assert_eq!((count(&most, "records"), most["next_offset"].as_i64()), (100, Some(100)));
    let (_, tail) = get(&sc, &format!("/api/activity?offset={}", total - 5)).await;
    assert_eq!((count(&tail, "records"), tail["next_offset"].clone()), (5, Value::Null));
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    let (failed, by_tool) = sc.fake.world_tool("activity", json!({}), &job).await;
    assert!(!failed);
    assert_eq!(
        (
            count(&by_tool, "activities"),
            by_tool["offset"].as_i64(),
            by_tool["next_offset"].as_i64(),
            by_tool["total"].as_i64()
        ),
        (20, Some(0), Some(20), Some(total))
    );
    let (failed, widest) = sc.fake.world_tool("activity", json!({ "limit": 100 }), &job).await;
    assert!(!failed);
    assert_eq!((count(&widest, "activities"), widest["next_offset"].as_i64()), (100, Some(100)));
    for n in 0..130 {
        crate::store::add_conversation(&sc.w.app.db(), sc.world, &format!("Sohbet {n}")).unwrap();
    }
    let (failed, chats) = sc.fake.world_tool("chat_history", json!({ "view": "conversations" }), &job).await;
    assert!(!failed, "{chats}");
    let chats_total = chats["total"].as_i64().unwrap();
    assert!(chats_total >= 130);
    assert_eq!(
        (count(&chats, "items"), chats["offset"].as_i64(), chats["next_offset"].as_i64()),
        (20, Some(0), Some(20))
    );
    let (failed, widest) = sc.fake.world_tool("chat_history", json!({ "view": "conversations", "limit": 100 }), &job).await;
    assert!(!failed);
    assert_eq!((count(&widest, "items"), widest["next_offset"].as_i64()), (100, Some(100)));
    let (failed, _) = sc.fake.world_tool("chat_history", json!({ "view": "conversations", "limit": 101 }), &job).await;
    assert!(failed, "chat_history refuses more than a hundred");
    let (_, page) = get(&sc, "/api/conversations").await;
    assert_eq!((count(&page, "conversations"), page["next_offset"].as_i64()), (20, Some(20)));
    assert_eq!(page["total"].as_i64(), Some(chats_total));
    let (_, widest) = get(&sc, "/api/conversations?limit=500").await;
    assert_eq!((count(&widest, "conversations"), widest["next_offset"].as_i64()), (100, Some(100)));
}

#[tokio::test(flavor = "multi_thread")]
async fn each_job_start_note_opens_with_where_the_agent_is_what_it_does_and_what_it_wears() {
    let mut sc = scene(lively(10, 10)).await;
    patch(&sc, json!({ "leisure": false })).await;
    let first = Fake::job("trigger", owner());
    let note = sc.fake.job_start(&first).await.unwrap()["note"].as_str().unwrap().to_string();
    let header = crate::text::say(crate::text::Code::NoteHeader, crate::text::Lang::Tr);
    assert!(note.starts_with(&format!("{header}\n\n")), "{note}");
    assert!(
        note.contains("Üstümde: beyaz tişört, yeşil ceket, lacivert kumaş pantolon, kahverengi spor ayakkabı."),
        "{note}"
    );
    assert!(note.contains("robot yok."), "{note}");
    sc.fake.job_end(&first, "done", "").await.unwrap();
    patch(&sc, json!({ "body": "male" })).await;
    let chosen = Fake::job("trigger", owner());
    let note = sc.fake.job_start(&chosen).await.unwrap()["note"].as_str().unwrap().to_string();
    assert!(
        note.contains("Üstümde: mavi ceket, lacivert kumaş pantolon, lacivert spor ayakkabı."),
        "the body chosen in settings dresses the agent: {note}"
    );
    sc.fake.job_end(&chosen, "done", "").await.unwrap();
    sc.w.app.set_need(sc.world, "hygiene", 5.0);
    sc.s.until("the forced shower", state("shower", "running")).await;
    let second = Fake::job("trigger", owner());
    let note = sc.fake.job_start(&second).await.unwrap()["note"].as_str().unwrap().to_string();
    let here = note.split("\n\n").nth(1).unwrap_or_default();
    let (first, rest) = here.split_once('\n').unwrap_or_default();
    assert!(
        first.starts_with("Şu an duş alıyorum (başladı ") && first.ends_with(").") && !first.contains('·'),
        "{note}"
    );
    assert!(rest.starts_with("Banyodayım. Yanımda: ışık ve buhar kabini.\n"), "{note}");
    sc.fake.job_end(&second, "done", "").await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn the_screen_reads_the_look_from_the_world_and_a_chosen_look_dresses_the_note_too() {
    let mut sc = scene(lively(10, 10)).await;
    patch(&sc, json!({ "leisure": false })).await;
    let (status, settings) = get(&sc, "/api/settings").await;
    assert_eq!(status, 200);
    assert_eq!(
        settings["looks"]["female"],
        serde_json::to_value(crate::wardrobe::legacy(crate::protocol::Physique::Female)).unwrap()
    );
    assert_eq!(settings["looks"]["male"]["outer"]["tone"]["main"], "#3d5a94");
    let mut red = crate::wardrobe::legacy(crate::protocol::Physique::Female);
    red.outer = Some(crate::wardrobe::Worn {
        piece: "jacket".into(),
        colour: Some("red".into()),
        pattern: "plain".into(),
        tone: None,
    });
    crate::wardrobe::choose(&sc.w.app.db(), sc.world, &red, now_ms()).unwrap();
    let (_, settings) = get(&sc, "/api/settings").await;
    assert_eq!(settings["looks"]["male"], serde_json::to_value(&red).unwrap());
    let job = Fake::job("trigger", owner());
    let note = sc.fake.job_start(&job).await.unwrap()["note"].as_str().unwrap().to_string();
    assert!(
        note.contains("Üstümde: beyaz tişört, kırmızı ceket, lacivert kumaş pantolon, kahverengi spor ayakkabı."),
        "{note}"
    );
    sc.fake.job_end(&job, "done", "").await.unwrap();
    let _ = &mut sc;
}

#[tokio::test(flavor = "multi_thread")]
async fn every_glass_of_wine_raises_the_level_in_the_note_a_reloaded_world_remembers_it_and_time_alone_steps_it_down() {
    let sc = scene(lively(10, 10)).await;
    quiet(&sc).await;
    let note = |n: &Value| n["note"].as_str().unwrap().to_string();
    let first = Fake::job("trigger", owner());
    let sober = note(&sc.fake.job_start(&first).await.unwrap());
    assert!(!sober.contains("Çakırkeyfim.") && !sober.contains("arhoşum."), "{sober}");
    for n in 1..=2 {
        ask(&sc, &first, json!({ "activities": [{ "type": "wine" }] })).await;
        eventually("the glass is finished", || {
            sc.w.activity(sc.world).into_iter().filter(|a| a.name == "wine" && a.status == "done").count() == n
        })
        .await;
    }
    sc.fake.job_end(&first, "done", "").await.unwrap();
    let level = |sc: &Scene| sc.w.app.body.guard().get(&sc.world).map(|st| st.drunk_level(now_ms()));
    assert_eq!(level(&sc), Some(2));
    let second = Fake::job("trigger", owner());
    let drunk = note(&sc.fake.job_start(&second).await.unwrap());
    let lines: Vec<&str> = drunk.split("\n\n").nth(1).unwrap_or_default().lines().collect();
    let at = lines.iter().position(|l| *l == "Sarhoşum.").unwrap_or_else(|| panic!("{drunk}"));
    assert!(["Bedenim:", "Saçım:", "Üstümde:"].iter().any(|p| lines[at - 1].starts_with(p)), "{drunk}");
    sc.fake.job_end(&second, "done", "").await.unwrap();
    sc.w.app.body.guard().remove(&sc.world);
    let third = Fake::job("trigger", owner());
    let remembered = note(&sc.fake.job_start(&third).await.unwrap());
    assert!(remembered.contains("\nSarhoşum.\n"), "{remembered}");
    sc.fake.job_end(&third, "done", "").await.unwrap();
    eventually("the world is back with its life", || level(&sc).is_some_and(|l| l == 2)).await;
    sc.w.app.advance_clock(crate::drunk::step_ms(&sc.w.app.rules));
    eventually("a step down", || level(&sc).is_some_and(|l| l <= 1)).await;
    let fourth = Fake::job("trigger", owner());
    let tipsy = note(&sc.fake.job_start(&fourth).await.unwrap());
    assert!(tipsy.contains("\nÇakırkeyfim.\n") && !tipsy.contains("Sarhoşum."), "{tipsy}");
    sc.fake.job_end(&fourth, "done", "").await.unwrap();
    sc.w.app.advance_clock(crate::drunk::step_ms(&sc.w.app.rules));
    eventually("sober", || level(&sc).is_some_and(|l| l == 0)).await;
    let fifth = Fake::job("trigger", owner());
    let sober = note(&sc.fake.job_start(&fifth).await.unwrap());
    assert!(!sober.contains("Çakırkeyfim.") && !sober.contains("arhoşum."), "{sober}");
    sc.fake.job_end(&fifth, "done", "").await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_reloaded_world_counts_the_engines_wine_like_the_wine_the_clone_chose() {
    let sc = scene(lively(1000, 10)).await;
    quiet(&sc).await;
    let now = now_ms();
    let note = |n: &Value| n["note"].as_str().unwrap().to_string();
    seed(&sc, "wine", crate::rules::SELF_SOURCE, false, true, now - 60_000);
    sc.w.app.body.guard().remove(&sc.world);
    let first = Fake::job("trigger", owner());
    let engine = note(&sc.fake.job_start(&first).await.unwrap());
    assert!(engine.contains("\nÇakırkeyfim.\n"), "the engine's glass counts after a reload: {engine}");
    sc.fake.job_end(&first, "done", "").await.unwrap();
    seed(&sc, "wine", "trigger", false, false, now - 50_000);
    sc.w.app.body.guard().remove(&sc.world);
    sc.w.app
        .db()
        .execute(
            "DELETE FROM life_timers WHERE world_id = ?1 AND timer = ?2",
            rusqlite::params![sc.world, crate::drunk::TIMER],
        )
        .unwrap();
    let second = Fake::job("trigger", owner());
    let both = note(&sc.fake.job_start(&second).await.unwrap());
    assert!(both.contains("\nSarhoşum.\n"), "the clone's glass adds to it the same way: {both}");
    sc.fake.job_end(&second, "done", "").await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn the_engram_changes_its_body_type_at_the_wardrobe_and_the_screen_shows_that_body() {
    let sc = scene(lively(10, 10)).await;
    quiet(&sc).await;
    let (_, before) = get(&sc, "/api/settings").await;
    assert_eq!(before["shown_body"], "female", "{before}");
    let first = Fake::job("trigger", owner());
    sc.fake.job_start(&first).await.unwrap();
    let wear = json!({ "body": "male", "build": "slim", "skin": "dark", "eyes": "hazel" });
    let answer = ask(&sc, &first, json!({ "activities": [{ "type": "wardrobe", "wear": wear }] })).await;
    assert_eq!(answer["activities"][0]["body"], "erkek, ince", "{answer}");
    assert_eq!(answer["activities"][0]["skin"], "koyu", "{answer}");
    assert_eq!(answer["activities"][0]["eyes"], "ela", "{answer}");
    let (bad, refused) = sc
        .fake
        .world_tool("live", json!({ "activities": [{ "type": "wardrobe", "wear": { "build": "huge" } }] }), &first)
        .await;
    assert!(bad, "{refused}");
    eventually("the change ends", || {
        sc.w.activity(sc.world).into_iter().any(|a| a.name == "wardrobe" && a.status == "done")
    })
    .await;
    sc.fake.job_end(&first, "done", "").await.unwrap();
    let (_, settings) = get(&sc, "/api/settings").await;
    assert_eq!(
        (settings["body"].as_str(), settings["shown_body"].as_str()),
        (Some("male"), Some("male")),
        "{settings}"
    );
    assert_eq!(settings["looks"]["male"]["build"], "slim");
    assert_eq!(settings["looks"]["male"]["skin"]["name"], "dark");
    assert_eq!(settings["looks"]["male"]["eyes"]["name"], "hazel");
    assert_eq!(settings["looks"]["male"]["outer"]["piece"], "jacket", "the clothes stay on");
    let second = Fake::job("trigger", owner());
    let note = sc.fake.job_start(&second).await.unwrap()["note"].as_str().unwrap().to_string();
    assert!(note.contains("Bedenim: erkek, ince; tenim koyu, gözlerim ela."), "{note}");
    sc.fake.job_end(&second, "done", "").await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn the_engram_dresses_at_the_wardrobe_and_the_screen_and_the_note_show_the_new_look() {
    let sc = scene(lively(10, 10)).await;
    quiet(&sc).await;
    let first = Fake::job("trigger", owner());
    sc.fake.job_start(&first).await.unwrap();
    let wear = json!({ "pieces": [{ "piece": "sweater", "colour": "navy" }], "remove": ["outer"], "hair": { "style": "bun", "colour": "brown" } });
    let answer = ask(&sc, &first, json!({ "activities": [{ "type": "wardrobe", "wear": wear }] })).await;
    assert_eq!(
        answer["activities"][0]["wear"],
        json!(["lacivert kazak", "lacivert kumaş pantolon", "kahverengi spor ayakkabı"]),
        "{answer}"
    );
    assert_eq!(answer["activities"][0]["hair"], "topuz, kahverengi", "{answer}");
    let (bad, refused_hair) = sc
        .fake
        .world_tool(
            "live",
            json!({ "activities": [{ "type": "wardrobe", "wear": { "hair": { "style": "mohawk" } } }] }),
            &first,
        )
        .await;
    assert!(bad, "{refused_hair}");
    let (failed, refused) = sc
        .fake
        .world_tool(
            "live",
            json!({ "activities": [{ "type": "wardrobe", "wear": { "remove": ["top", "outer"] } }] }),
            &first,
        )
        .await;
    assert!(failed && refused.to_string().contains("giyemezsin"), "{refused}");
    let dressed = |sc: &Scene| sc.w.activity(sc.world).into_iter().any(|a| a.name == "wardrobe" && a.status == "done");
    eventually("dressing ends", || dressed(&sc)).await;
    sc.fake.job_end(&first, "done", "").await.unwrap();
    let (_, settings) = get(&sc, "/api/settings").await;
    assert_eq!(settings["looks"]["female"]["top"]["piece"], "sweater");
    assert!(settings["looks"]["female"]["outer"].is_null());
    assert_eq!(settings["looks"]["female"]["hair"]["style"], "bun");
    let second = Fake::job("trigger", owner());
    let note = sc.fake.job_start(&second).await.unwrap()["note"].as_str().unwrap().to_string();
    assert!(
        note.contains("Üstümde: lacivert kazak, lacivert kumaş pantolon, kahverengi spor ayakkabı."),
        "{note}"
    );
    assert!(note.contains("Saçım: topuz, kahverengi."), "{note}");
    sc.fake.job_end(&second, "done", "").await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_negroni_made_at_the_bar_is_told_by_name_counts_as_a_drink_and_leaves_every_need_alone() {
    let sc = scene(lively(10, 10)).await;
    quiet(&sc).await;
    for need in ["hunger", "thirst", "sleep", "hygiene", "oral", "toilet", "movement"] {
        sc.w.app.set_need(sc.world, need, 60.0);
    }
    let before = values(&sc);
    let first = Fake::job("trigger", owner());
    sc.fake.job_start(&first).await.unwrap();
    let answer = ask(&sc, &first, json!({ "activities": [{ "type": "bar", "drink": "negroni" }] })).await;
    assert_eq!(answer["activities"][0]["type"], "bar");
    assert_eq!(answer["activities"][0]["affects"], "none");
    eventually("the negroni is drunk", || {
        sc.w.activity(sc.world).into_iter().any(|a| a.name == "bar" && a.status == "done")
    })
    .await;
    sc.fake.job_end(&first, "done", "").await.unwrap();
    let after = values(&sc);
    for n in 0..7 {
        assert!(after[n] <= before[n] + 1e-9, "need {n}: {} then {}", before[n], after[n]);
    }
    let second = Fake::job("trigger", owner());
    let note = sc.fake.job_start(&second).await.unwrap()["note"].as_str().unwrap().to_string();
    assert!(note.contains("Barda negroni hazırlayıp içtim."), "{note}");
    assert!(note.contains("\nÇakırkeyfim.\n"), "{note}");
    sc.fake.job_end(&second, "done", "").await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_book_keeps_its_place_through_a_reloaded_world_the_note_tells_where_the_clone_is_and_the_log_shows_the_book_and_point() {
    let sc = scene(lively(10, 10)).await;
    quiet(&sc).await;
    let note = |n: &Value| n["note"].as_str().unwrap().to_string();
    let first = Fake::job("trigger", owner());
    sc.fake.job_start(&first).await.unwrap();
    let answer = ask(&sc, &first, json!({ "activities": [{ "type": "read", "book": { "title": "Suç ve Ceza" } }] })).await;
    assert_eq!(answer["activities"][0]["book"]["title"], "Suç ve Ceza");
    assert_eq!(answer["activities"][0]["book"]["author"], "Fyodor Dostoyevski");
    assert!(answer["activities"][0]["book"].get("point").is_none(), "a new book has no place yet: {answer}");
    let reads = |sc: &Scene| sc.w.activity(sc.world).into_iter().filter(|a| a.name == "read" && a.status == "done").count();
    eventually("the first reading ends", || reads(&sc) == 1).await;
    sc.fake.job_end(&first, "done", "").await.unwrap();
    let row = sc.w.activity(sc.world).into_iter().find(|a| a.name == "read" && a.status == "done").unwrap();
    let input: Value = serde_json::from_str(&row.input).unwrap();
    assert_eq!(input["book"]["title"], "Suç ve Ceza");
    let result: Value = serde_json::from_str(row.result.as_deref().unwrap()).unwrap();
    assert_eq!(
        (result["book"]["title"].clone(), result["book"]["point"].clone()),
        (json!("Suç ve Ceza"), json!(20))
    );
    let second = Fake::job("trigger", owner());
    let told = note(&sc.fake.job_start(&second).await.unwrap());
    assert!(
        told.contains("Suç ve Ceza'yı okumaya başladım.\nSuç ve Ceza'nın başlarındayım (yaklaşık %20)."),
        "{told}"
    );
    assert!(
        told.contains("\nOkumakta olduğum kitaplar: “Suç ve Ceza” (Fyodor Dostoyevski, %20).\n"),
        "{told}"
    );
    sc.fake.job_end(&second, "done", "").await.unwrap();
    sc.w.app.body.guard().remove(&sc.world);
    let third = Fake::job("trigger", owner());
    let remembered = note(&sc.fake.job_start(&third).await.unwrap());
    assert!(
        remembered.contains("Okumakta olduğum kitaplar: “Suç ve Ceza” (Fyodor Dostoyevski, %20)."),
        "{remembered}"
    );
    let again = ask(&sc, &third, json!({ "activities": [{ "type": "read" }] })).await;
    assert_eq!(again["activities"][0]["book"]["title"], "Suç ve Ceza");
    assert_eq!(again["activities"][0]["book"]["point"], 20);
    eventually("the second reading ends", || reads(&sc) == 2).await;
    sc.fake.job_end(&third, "done", "").await.unwrap();
    let stored: (i64, String) =
        sc.w.app
            .db()
            .query_row("SELECT point, title FROM books WHERE world_id = ?1", [sc.world], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap();
    assert_eq!(stored, (40, "Suç ve Ceza".to_string()));
    let fourth = Fake::job("trigger", owner());
    let later = note(&sc.fake.job_start(&fourth).await.unwrap());
    assert!(later.contains("Suç ve Ceza'nın ortalarına yaklaştım (yaklaşık %40)."), "{later}");
    assert!(!later.contains("okumaya başladım"), "{later}");
    sc.fake.job_end(&fourth, "done", "").await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_named_snack_and_a_fruit_the_world_picks_are_eaten_where_they_are_kept_told_by_name_and_change_no_need() {
    let sc = scene(lively(10, 10)).await;
    quiet(&sc).await;
    for need in ["hunger", "thirst", "sleep", "hygiene", "oral", "toilet", "movement"] {
        sc.w.app.set_need(sc.world, need, 60.0);
    }
    let before = values(&sc);
    let first = Fake::job("trigger", owner());
    sc.fake.job_start(&first).await.unwrap();
    let answer = ask(
        &sc,
        &first,
        json!({ "activities": [{ "type": "snack", "snack": "turkish_delight" }, { "type": "fruit" }] }),
    )
    .await;
    assert_eq!(answer["activities"][0]["affects"], "none");
    assert_eq!(answer["activities"][1]["affects"], "none");
    let eaten = |sc: &Scene| {
        sc.w.activity(sc.world)
            .into_iter()
            .filter(|a| (a.name == "snack" || a.name == "fruit") && a.status == "done")
            .count()
    };
    eventually("both are eaten", || eaten(&sc) == 2).await;
    sc.fake.job_end(&first, "done", "").await.unwrap();
    let after = values(&sc);
    for n in 0..7 {
        assert!(after[n] <= before[n] + 1e-9, "need {n}: {} then {}", before[n], after[n]);
    }
    let rows = sc.w.activity(sc.world);
    let input = |name: &str| -> Value { serde_json::from_str(&rows.iter().find(|a| a.name == name && a.status == "done").unwrap().input).unwrap() };
    assert_eq!(input("snack")["snack"], "turkish_delight");
    let fruit = input("fruit")["fruit"].as_str().unwrap().to_string();
    let picked = crate::rules::snacks::on_menu(crate::rules::snacks::Menu::Fruit, &fruit).unwrap_or_else(|| panic!("{fruit}"));
    let stored: Vec<(String, Option<String>, Option<String>)> = {
        let db = sc.w.app.db();
        let mut stmt = db
            .prepare("SELECT type, variant, item FROM life_activities WHERE world_id = ?1 ORDER BY id")
            .unwrap();
        stmt.query_map([sc.world], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .unwrap()
            .map(Result::unwrap)
            .collect()
    };
    assert!(
        stored.contains(&("snack".into(), Some("turkish_delight".into()), Some(crate::rules::snacks::PANTRY.into()))),
        "{stored:?}"
    );
    assert!(
        stored.contains(&("fruit".into(), Some(fruit.clone()), Some("kitchen_island".into()))),
        "{stored:?}"
    );
    let second = Fake::job("trigger", owner());
    let note = sc.fake.job_start(&second).await.unwrap()["note"].as_str().unwrap().to_string();
    assert!(note.contains("Mutfakta lokum yedim."), "{note}");
    assert!(note.contains(&format!("Mutfakta {} yedim.", picked.tr)), "{note}");
    sc.fake.job_end(&second, "done", "").await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_held_life_clock_keeps_the_needs_still_however_long_the_test_runs_and_moves_them_only_by_the_time_it_is_advanced() {
    let sc = scene(lively(1000, 1)).await;
    quiet(&sc).await;
    sc.w.app.hold_life_clock();
    sc.w.app.set_need(sc.world, "thirst", 60.0);
    let before = values(&sc);
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert_eq!(values(&sc), before, "real time does not move a held life clock");
    let step = sc.w.app.rules.clock_gap_ms / 2;
    let fall = step as f64 * 100.0 / (crate::rules::NEED_DECAY_MS[1].1 * sc.w.app.rules.life_pace_permille / 1000) as f64;
    sc.w.app.advance_clock(step);
    eventually("the advanced clock reaches life", || (before[1] - values(&sc)[1] - fall).abs() < 1e-9).await;
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert!((before[1] - values(&sc)[1] - fall).abs() < 1e-9, "only the advanced time moves the needs");
}

#[tokio::test(flavor = "multi_thread")]
async fn asked_in_a_chat_the_pastimes_that_take_a_choice_start_with_that_choice() {
    let mut sc = scene(lively(10, 10)).await;
    quiet(&sc).await;
    let asked = [
        ("televizyon izle", json!({ "type": "tv", "channel": "belgesel" }), "tv", Some("belgesel")),
        ("biraz kestir", json!({ "type": "nap", "minutes": 10 }), "nap", None),
        ("müzik dinle", json!({ "type": "music" }), "listen_music", None),
        ("kitap oku", json!({ "type": "read", "book": { "title": "Suç ve Ceza" } }), "read", None),
    ];
    for (text, activity, kind, variant) in asked {
        sc.fake.turn(Turn {
            answer: "Tamam".into(),
            tools: vec![life("live", json!({ "activities": [activity] }))],
            ..Turn::default()
        });
        // The pastime may start before the answer's last event is sent, so it is looked for from the message on.
        let from = sc.s.mark();
        answered(&mut sc.s, text).await;
        let live = sc.fake.world_results().into_iter().rfind(|r| r.0 == "live").unwrap();
        assert!(live.2["activities"][0]["affects"] == "none", "{text}: {}", live.2);
        sc.s.until_from(from, kind, state(kind, "running")).await;
        let db = sc.w.app.db();
        let (source, chosen): (String, Option<String>) = db
            .query_row(
                "SELECT source, variant FROM life_activities WHERE world_id = ?1 AND type = ?2 ORDER BY id DESC LIMIT 1",
                rusqlite::params![sc.world, kind],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!(source, "chat", "{text}");
        if let Some(channel) = variant {
            let program = chosen.unwrap_or_else(|| panic!("{text}: no program"));
            assert_eq!(crate::tv::channel_of(&program).map(|c| c.id.as_str()), Some(channel), "{text}: {program}");
        }
    }
}
