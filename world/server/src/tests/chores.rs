use serde_json::{json, Value};

use super::body::{owner, scene, Scene};
use crate::rules::chores::{DAY_MS, SHOWERS_PER_WASH};
use crate::rules::Rules;
use crate::testkit::{eventually, quick, Fake};

fn lively() -> Rules {
    Rules {
        pace_permille: 10,
        life_pace_permille: 10,
        life_tick_ms: 20,
        body_sweep_every_ms: 50,
        ..quick()
    }
}

async fn quiet(sc: &Scene) {
    let answer =
        sc.w.http
            .patch(sc.w.url("/api/settings"))
            .header("cookie", format!("engram_world={}", sc.cookie))
            .json(&json!({ "leisure": false, "forced_below": 0 }))
            .send()
            .await
            .unwrap();
    assert_eq!(answer.status(), 200);
}

fn due_in(chores: &Value, at: &Value) -> Vec<String> {
    let at = at.as_i64().unwrap();
    chores
        .as_array()
        .unwrap()
        .iter()
        .filter(|c| c["since"].as_i64().unwrap() <= at)
        .map(|c| c["chore"].as_str().unwrap().to_string())
        .collect()
}

fn ids(event: &Value) -> Vec<String> {
    due_in(&event["event"]["chores"], &event["server_time"])
}

fn upcoming(event: &Value, chores: &Value) -> Vec<String> {
    let at = event["server_time"].as_i64().unwrap();
    chores
        .as_array()
        .unwrap()
        .iter()
        .filter(|c| c["since"].as_i64().unwrap() > at)
        .map(|c| c["chore"].as_str().unwrap().to_string())
        .collect()
}

async fn did(sc: &mut Scene, kind: &str) {
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    let (failed, answer) = sc.fake.world_tool("live", json!({ "activities": [{ "type": kind }] }), &job).await;
    assert!(!failed, "{answer}");
    let done = |v: &Value| v["event"]["type"] == "activity_state" && v["event"]["activity"] == kind && v["event"]["status"] == "done";
    let before = sc.s.seen.iter().filter(|v| done(v)).count();
    while sc.s.seen.iter().filter(|v| done(v)).count() == before {
        sc.s.next().await.unwrap_or_else(|| panic!("{kind} never finished"));
    }
    sc.fake.job_end(&job, "done", "").await.unwrap();
}

async fn note(sc: &Scene) -> String {
    let job = Fake::job("trigger", owner());
    let note = sc.fake.job_start(&job).await.unwrap()["note"].as_str().unwrap().to_string();
    sc.fake.job_end(&job, "done", "").await.unwrap();
    note
}

#[tokio::test(flavor = "multi_thread")]
async fn a_meal_and_showers_bring_chores_the_screen_and_the_note_learn_them_and_doing_one_clears_it() {
    let mut sc = scene(lively()).await;
    quiet(&sc).await;
    let first = super::body::events(&sc.s, "snapshot").next().cloned().unwrap();
    assert_eq!(
        due_in(&first["event"]["chores"]["chores"], &first["server_time"]),
        Vec::<String>::new(),
        "a new home has nothing waiting yet"
    );
    assert_eq!(
        upcoming(&first, &first["event"]["chores"]["chores"]),
        ["dust", "mop", "sweep", "clean_bathroom", "windows"],
        "only the timed chores count down"
    );
    did(&mut sc, "eat").await;
    let after = sc.s.until("the chores after the meal", crate::testkit::of_type("chores")).await;
    assert_eq!(ids(&after), ["dishes", "wipe_table"]);
    let told = note(&sc).await;
    assert!(told.contains("Bekleyen ev işleri: bulaşık (yeni), masa silme (yeni)."), "{told}");
    for _ in 0..SHOWERS_PER_WASH {
        did(&mut sc, "shower").await;
    }
    let washed =
        sc.s.until("the laundry", |v| v["event"]["type"] == "chores" && ids(v).contains(&"laundry".to_string()))
            .await;
    assert_eq!(ids(&washed), ["dishes", "wipe_table", "laundry"]);
    let told = note(&sc).await;
    assert!(told.contains("masa silme (yeni), çamaşır yıkama (yeni)."), "{told}");
    did(&mut sc, "laundry").await;
    let next =
        sc.s.until("the fold", |v| v["event"]["type"] == "chores" && ids(v).contains(&"fold".to_string()))
            .await;
    assert!(!ids(&next).contains(&"laundry".to_string()), "a done chore comes off the list");
    let mut late = sc.w.screen(&sc.cookie).await;
    let snapshot = late.until("snapshot", crate::testkit::of_type("snapshot")).await;
    assert_eq!(
        due_in(&snapshot["event"]["chores"]["chores"], &snapshot["server_time"]),
        ["dishes", "wipe_table", "fold"]
    );
    let stored: i64 =
        sc.w.app
            .db()
            .query_row("SELECT count(*) FROM chores WHERE world_id = ?1", [sc.world], |r| r.get(0))
            .unwrap();
    assert!(stored >= 4, "the state is kept per world: {stored}");
    sc.w.app.advance_clock(2 * DAY_MS as i64 + 60_000);
    let told = note(&sc).await;
    assert!(
        told.contains("süpürme (") && told.contains("toz alma ("),
        "the timed chores come due in real time: {told}"
    );
    assert!(told.contains("bulaşık (2 gündür)"), "{told}");
}

#[tokio::test(flavor = "multi_thread")]
async fn the_engram_hands_a_chore_to_an_idle_robot_which_does_it_and_the_chore_clears() {
    let mut sc = scene(lively()).await;
    quiet(&sc).await;
    did(&mut sc, "eat").await;
    sc.s.until("the dishes", |v| v["event"]["type"] == "chores" && ids(v).contains(&"dishes".to_string()))
        .await;
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    let (failed, bad) = sc
        .fake
        .world_tool("live", json!({ "activities": [{ "type": "coffee", "robot": true }] }), &job)
        .await;
    assert!(failed, "only a chore goes to a robot: {bad}");
    let (failed, answer) = sc
        .fake
        .world_tool("live", json!({ "activities": [{ "type": "dishes", "robot": true }] }), &job)
        .await;
    assert!(!failed, "{answer}");
    let row = &answer["activities"][0];
    assert_eq!((row["type"].as_str(), row["robot"].as_bool()), (Some("dishes"), Some(true)), "{answer}");
    let moved =
        sc.s.until("the robot at the sink", |v| {
            v["event"]["type"] == "animation_start"
                && v["event"]["animation"] == "dishes"
                && v["event"]["actor"].as_str().is_some_and(|a| a.starts_with("robot"))
        })
        .await;
    assert_eq!(moved["event"]["item"], "kitchen_sink_1");
    sc.s.until("the dishes done", |v| {
        v["event"]["type"] == "chores" && !ids(v).contains(&"dishes".to_string()) && ids(v).contains(&"wipe_table".to_string())
    })
    .await;
    let agent_rows: i64 =
        sc.w.app
            .db()
            .query_row(
                "SELECT count(*) FROM life_activities WHERE world_id = ?1 AND type = 'dishes'",
                [sc.world],
                |r| r.get(0),
            )
            .unwrap();
    assert_eq!(agent_rows, 0, "the engram's body never did the dishes");
    sc.fake.job_end(&job, "done", "").await.unwrap();
}

fn worked(sc: &Scene, chore: &str) -> i64 {
    sc.w.app
        .db()
        .query_row(
            "SELECT worked_ms FROM chores WHERE world_id = ?1 AND chore = ?2",
            rusqlite::params![sc.world, chore],
            |r| r.get(0),
        )
        .unwrap()
}

#[tokio::test(flavor = "multi_thread")]
async fn a_chore_cut_midway_resumes_where_it_stopped_and_the_note_and_the_live_result_tell_the_progress() {
    let mut sc = scene(lively()).await;
    quiet(&sc).await;
    did(&mut sc, "eat").await;
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    let (failed, answer) = sc.fake.world_tool("live", json!({ "activities": [{ "type": "dishes" }] }), &job).await;
    assert!(!failed, "{answer}");
    assert!(answer["activities"][0].get("progress").is_none(), "nothing done yet: {answer}");
    let state =
        |status: &'static str| move |v: &Value| v["event"]["type"] == "activity_state" && v["event"]["activity"] == "dishes" && v["event"]["status"] == status;
    sc.s.until("the dishes running", state("running")).await;
    tokio::time::sleep(std::time::Duration::from_millis(150)).await;
    let (failed, stopped) = sc.fake.world_tool("live", json!({ "stop": true }), &job).await;
    assert!(!failed, "{stopped}");
    sc.s.until("the dishes cut", state("cut")).await;
    sc.fake.job_end(&job, "done", "").await.unwrap();
    let kept = worked(&sc, "dishes");
    assert!(kept > 0 && kept < 57_800, "{kept}");
    let told = note(&sc).await;
    assert!(told.contains("Bulaşığın ") && told.contains("saniyelik iş kaldı."), "{told}");
    assert!(told.contains("bulaşık (yeni; "), "the waiting list keeps the progress: {told}");
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    let (failed, answer) = sc.fake.world_tool("live", json!({ "activities": [{ "type": "dishes" }] }), &job).await;
    assert!(!failed, "{answer}");
    let row = &answer["activities"][0];
    assert_eq!(row["work"]["done_ms"], json!(kept), "{answer}");
    assert!(
        row["progress"]
            .as_str()
            .is_some_and(|p| p.starts_with("Bulaşığın ") && p.ends_with("saniyelik iş kaldı.")),
        "{answer}"
    );
    sc.s.until("the dishes done", state("done")).await;
    sc.s.until("the dishes cleared", |v| {
        v["event"]["type"] == "chores" && !ids(v).contains(&"dishes".to_string())
    })
    .await;
    sc.fake.job_end(&job, "done", "").await.unwrap();
    assert_eq!(worked(&sc, "dishes"), 0, "a done chore starts from nothing again");
}

fn robot_rows(sc: &Scene) -> Vec<(String, String, Option<Value>)> {
    let db = sc.w.app.db();
    let mut stmt = db
        .prepare("SELECT name, status, result FROM activity_log WHERE world_id = ?1 AND kind = 'chore' AND actor = 'robot' ORDER BY id")
        .unwrap();
    stmt.query_map([sc.world], |r| {
        let result: Option<Vec<u8>> = r.get(2)?;
        Ok((r.get(0)?, r.get(1)?, result.and_then(|b| serde_json::from_str(&crate::db::unpack(&b)).ok())))
    })
    .unwrap()
    .map(Result::unwrap)
    .collect()
}

fn reopened(sc: &Scene, rules: Rules) -> std::sync::Arc<crate::app::App> {
    crate::app::App::new(
        crate::db::open(&sc.w.app.data_dir.join(crate::rules::DB_FILE)).unwrap(),
        &crate::vault::Memory::fresh(),
        rules,
        std::sync::Arc::new(crate::log::Memory::default()),
    )
    .unwrap()
}

fn waiting(app: &crate::app::App, world: i64) -> Vec<String> {
    let now = app.chores_now();
    app.chores_of(world).chores.into_iter().filter(|c| c.since <= now).map(|c| c.chore).collect()
}

const THREE: [&str; 3] = ["dishes", "trash", "wipe_table"];

#[tokio::test(flavor = "multi_thread")]
async fn three_chores_handed_to_robots_by_a_chat_that_ends_are_finished_through_many_sweeps_and_stay_cleared_after_a_restart() {
    let rules = lively();
    let mut sc = scene(rules).await;
    quiet(&sc).await;
    did(&mut sc, "eat").await;
    did(&mut sc, "eat").await;
    sc.s.until("the three chores", |v| {
        v["event"]["type"] == "chores" && THREE.iter().all(|c| ids(v).contains(&c.to_string()))
    })
    .await;
    let job = Fake::job("chat", owner());
    sc.fake.job_start(&job).await.unwrap();
    let input = json!({ "activities": THREE.map(|c| json!({ "type": c, "robot": true })) });
    let decided = sc.fake.tool_start(&job, "hand", "live", input.clone()).await.unwrap();
    assert_eq!(decided, json!({ "decision": "run" }));
    let (failed, answer) = sc.fake.world_tool("live", input, &job).await;
    assert!(!failed, "{answer}");
    sc.fake.tool_end(&job, "hand", "live", "done", "{}").await.unwrap();
    sc.fake.job_end(&job, "done", "").await.unwrap();
    let swept_from = sc.w.logs.all().matches("body_sweep").count();
    did(&mut sc, "toilet").await;
    sc.s.until("the three chores cleared", |v| {
        v["event"]["type"] == "chores" && THREE.iter().all(|c| !ids(v).contains(&c.to_string()))
    })
    .await;
    let rows = robot_rows(&sc);
    assert_eq!(
        rows.iter().map(|(n, s, _)| (n.as_str(), s.as_str())).collect::<Vec<_>>(),
        [("dishes", "done"), ("trash", "done"), ("wipe_table", "done")],
        "every robot finished its chore after the chat ended: {rows:?}"
    );
    assert_eq!(
        sc.w.logs.all().matches("body_sweep").count(),
        swept_from,
        "the sweeps released no robot at work"
    );
    for c in THREE {
        assert_eq!(worked(&sc, c), 0, "{c}");
    }
    let again = reopened(&sc, rules);
    let left = waiting(&again, sc.world);
    assert!(
        THREE.iter().all(|c| !left.contains(&c.to_string())),
        "the chores stay cleared after a restart: {left:?}"
    );
    assert_eq!(
        robot_rows(&sc).iter().map(|(_, s, _)| s.as_str()).collect::<Vec<_>>(),
        ["done", "done", "done"],
        "the restart leaves the done rows done"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_robot_chore_keeps_its_progress_while_it_runs_and_a_shutdown_midway_stores_it_so_the_restart_resumes_it() {
    let rules = Rules {
        pace_permille: 50,
        life_write_ms: 50,
        ..lively()
    };
    let mut sc = scene(rules).await;
    quiet(&sc).await;
    did(&mut sc, "eat").await;
    let job = Fake::job("chat", owner());
    sc.fake.job_start(&job).await.unwrap();
    let (failed, answer) = sc
        .fake
        .world_tool("live", json!({ "activities": [{ "type": "dishes", "robot": true }] }), &job)
        .await;
    assert!(!failed, "{answer}");
    sc.fake.job_end(&job, "done", "").await.unwrap();
    sc.s.until("the robot at the sink", |v| {
        v["event"]["type"] == "animation_start"
            && v["event"]["animation"] == "dishes"
            && v["event"]["actor"].as_str().is_some_and(|a| a.starts_with(crate::rules::ROBOT_PREFIX))
    })
    .await;
    eventually("the progress is kept while the robot works", || worked(&sc, "dishes") > 0).await;
    assert_eq!(robot_rows(&sc)[0].1, "running", "kept before anything ended");
    sc.w.app.life_shutdown();
    let kept = worked(&sc, "dishes");
    assert!(kept > 0 && kept < 57_800, "{kept}");
    let (_, status, result) = robot_rows(&sc).remove(0);
    assert_eq!(status, "cut", "a shutdown midway is a cut, never a done");
    assert_eq!(result.unwrap()["work"]["done_ms"], json!(kept));
    let again = reopened(&sc, rules);
    assert!(waiting(&again, sc.world).contains(&"dishes".to_string()), "the dishes still wait");
    again.life_ensure(sc.world);
    let plan = again.with_stage(sc.world, |st, _| st.chore_ms("dishes"));
    assert_eq!(
        plan,
        Some(crate::chores::plan_ms("dishes", u64::try_from(kept).unwrap())),
        "the restart resumes the work left"
    );
    assert!(plan.unwrap() < crate::chores::base_ms("dishes"));
    assert_eq!(robot_rows(&sc)[0].1, "cut", "the restart keeps the row's true status");
}
