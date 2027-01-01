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

async fn since_mark(s: &mut crate::testkit::Screen, from: usize, what: &str, check: impl Fn(&Value) -> bool) -> Value {
    loop {
        if let Some(found) = s.seen[from..].iter().find(|v| check(v)) {
            return found.clone();
        }
        s.next().await.unwrap_or_else(|| panic!("the screen went quiet before {what}"));
    }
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
    let mut sc = scene(Rules {
        clock_gap_ms: 3 * DAY_MS as i64,
        ..lively()
    })
    .await;
    quiet(&sc).await;
    let first = super::body::events(&sc.s, "snapshot").next().cloned().unwrap();
    assert_eq!(
        due_in(&first["event"]["chores"]["chores"], &first["server_time"]),
        Vec::<String>::new(),
        "a new home has nothing waiting yet"
    );
    assert_eq!(
        upcoming(&first, &first["event"]["chores"]["chores"]),
        [
            "dust",
            "mop",
            "sweep",
            "clean_bathroom",
            "power_check",
            "tank_check",
            "windows",
            "scrubber_filter"
        ],
        "only the timed chores count down"
    );
    did(&mut sc, "eat").await;
    let after =
        sc.s.until("the chores after the meal", |v| v["event"]["type"] == "chores" && !ids(v).is_empty())
            .await;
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
        "the timed chores come due in real time while the world is open: {told}"
    );
    assert!(told.contains("bulaşık (2 gündür)"), "{told}");
}

fn stored_needs_at(app: &crate::app::App, world: i64) -> i64 {
    app.db()
        .query_row("SELECT max(updated_at) FROM needs WHERE world_id = ?1", [world], |r| r.get(0))
        .unwrap()
}

fn stage_in(view: &Value, chore: &str, at: i64) -> usize {
    view.as_array()
        .unwrap()
        .iter()
        .find(|c| c["chore"] == chore)
        .map_or(0, |c| c["stages"].as_array().unwrap().iter().filter(|s| s.as_i64().unwrap() <= at).count())
}

#[tokio::test(flavor = "multi_thread")]
async fn a_closed_world_keeps_every_chore_where_it_was_and_a_screen_that_opens_it_sees_the_same_stages() {
    const H: i64 = crate::rules::chores::HOUR_MS as i64;
    const D: i64 = DAY_MS as i64;
    const KEPT: [&str; 5] = ["dust", "dishes", "scrubber_filter", "tank_check", "power_check"];
    let sc = scene(lively()).await;
    quiet(&sc).await;
    sc.w.app.hold_life_clock();
    let at = sc.w.app.chores_now();
    {
        let db = sc.w.app.db();
        let mut states = crate::chores::load(&db, sc.world).unwrap();
        let n = |id: &str| crate::chores::index(id).unwrap();
        states[n("dust")].done_at = at - 13 * H;
        states[n("dishes")].tally = 1;
        states[n("dishes")].since = Some(at - H);
        for (id, every) in [("scrubber_filter", 2 * D), ("tank_check", D), ("power_check", D)] {
            states[n(id)].done_at = at - every - H;
        }
        let all: Vec<usize> = (0..crate::chores::COUNT).collect();
        crate::chores::save(&db, sc.world, &states, &all).unwrap();
    }
    let Scene { w, fake, c, world, cookie, s } = sc;
    drop(s);
    eventually("the world closes", || !w.app.is_open(world)).await;
    eventually("life closes", || !w.app.need_values(world).1).await;
    let closed_at = stored_needs_at(&w.app, world);
    let before = crate::chores::load(&w.app.db(), world).unwrap();
    let staged = |states: &crate::chores::States, now: i64| {
        let mut found: Vec<(&str, u8)> = crate::chores::due(states, now).into_iter().map(|d| (d.chore.id, d.stage)).collect();
        found.sort_unstable();
        found
    };
    let waiting = staged(&before, w.app.chores_now());
    for id in KEPT {
        assert!(waiting.contains(&(id, 1)), "{id} waits at the first stage when the world closes: {waiting:?}");
    }
    w.app.advance_clock(2 * D);
    let dust = crate::chores::index("dust").unwrap();
    eventually("the closed days reach the chores", || {
        crate::chores::load(&w.app.db(), world).unwrap()[dust].done_at == before[dust].done_at + 2 * D
    })
    .await;
    let mut s = w.screen(&cookie).await;
    let snapshot = s.until("snapshot", crate::testkit::of_type("snapshot")).await;
    eventually("life opens", || w.app.need_values(world).1).await;
    let after = crate::chores::load(&w.app.db(), world).unwrap();
    for n in 0..crate::chores::COUNT {
        assert_eq!(after[n], before[n].shifted(2 * D), "{}", crate::rules::chores::CHORES[n].id);
    }
    assert_eq!(stored_needs_at(&w.app, world) - closed_at, 2 * D, "the needs and the chores skip the same span");
    assert_eq!(staged(&after, w.app.chores_now()), waiting, "every chore resumes at the stage it had");
    let server_time = w.app.chores_now();
    let shown = &snapshot["event"]["chores"]["chores"];
    assert_eq!(
        shown,
        &serde_json::to_value(crate::chores::view(&after)).unwrap()["chores"],
        "the screen gets the frozen state"
    );
    for id in KEPT {
        assert_eq!(stage_in(shown, id, server_time), 1, "the screen shows {id} at the stage it had");
    }
    let told = note(&Scene { w, fake, c, world, cookie, s }).await;
    assert!(
        told.contains("toz alma (") && !told.contains("gündür"),
        "the facts tell the frozen waits: {told}"
    );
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
    let fed = sc.s.seen.len();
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
    since_mark(&mut sc.s, fed, "the dishes cleared", |v| {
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
    let handed = sc.s.seen.len();
    let job = Fake::job("chat", owner());
    sc.fake.job_start(&job).await.unwrap();
    let input = json!({ "activities": THREE.map(|c| json!({ "type": c, "robot": true })) });
    let (failed, answer) = sc.fake.world_tool("live", input, &job).await;
    assert!(!failed, "{answer}");
    sc.fake.job_end(&job, "done", "").await.unwrap();
    let swept_from = sc.w.logs.all().matches("body_sweep").count();
    did(&mut sc, "toilet").await;
    since_mark(&mut sc.s, handed, "the three chores cleared", |v| {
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

fn errand(key: &str, chore: &'static str, status: &'static str, result: Option<Value>) -> crate::body::chores::ErrandRow {
    crate::body::chores::ErrandRow {
        job: Some("job-1".into()),
        key: key.into(),
        source: "chat".into(),
        chore,
        item: "kitchen_sink".into(),
        bay: 0,
        status,
        started_at: 1_000,
        ended_at: None,
        result: result.map(|v| v.to_string()),
    }
}

fn logged(conn: &rusqlite::Connection, key: &str) -> (String, Option<Value>) {
    conn.query_row(
        "SELECT status, result FROM activity_log WHERE call_id = ?1 OR CAST(life_id AS TEXT) = ?1",
        [key],
        |r| {
            let result: Option<Vec<u8>> = r.get(1)?;
            Ok((r.get(0)?, result.and_then(|b| serde_json::from_str(&crate::db::unpack(&b)).ok())))
        },
    )
    .unwrap()
}

#[test]
fn a_crash_recovers_chore_rows_with_saved_progress_as_cut_with_their_work_and_only_unstarted_ones_as_cancelled() {
    let conn = rusqlite::Connection::open_in_memory().unwrap();
    crate::db::migrate(&conn, None, crate::db::MIGRATIONS).unwrap();
    let c = crate::store::add_connection(&conn, "a", "http://a", "h").unwrap();
    let world = crate::store::add_world(&conn, c, None).unwrap();
    conn.execute(
        "INSERT INTO jobs (id, world_id, connection_id, kind, status, started_at) VALUES ('job-1', ?1, ?2, 'chat', 'done', 0)",
        rusqlite::params![world, c],
    )
    .unwrap();
    let work = json!({ "done_ms": 20_000, "left_ms": 37_800 });
    crate::activity::save_errand(&conn, world, &errand("worked", "dishes", "running", None)).unwrap();
    crate::activity::save_errand(
        &conn,
        world,
        &errand(
            "worked",
            "dishes",
            "running",
            Some(json!({ "status": "running", "affects": "none", "robot": true, "bay": 0, "work": work })),
        ),
    )
    .unwrap();
    crate::activity::save_errand(&conn, world, &errand("walking", "trash", "running", None)).unwrap();
    assert_eq!(logged(&conn, "worked").0, "running", "progress kept while it runs does not end the row");
    crate::chores::apply(
        &conn,
        world,
        &[crate::chores::Event {
            activity: "wipe_table",
            happened: false,
            done: false,
            worked: Some(9_000),
            began: false,
        }],
        2_000,
    )
    .unwrap();
    for (id, kind, status) in [(901, "wipe_table", "running"), (902, "sweep", "walking"), (903, "mop", "running")] {
        conn.execute(
            "INSERT INTO life_activities (id, world_id, type, status, kind, source, engine, started_at) VALUES (?1, ?2, ?3, ?4, 'chore', 'chat', 1, 1000)",
            rusqlite::params![id, world, kind, status],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO activity_log (world_id, kind, name, actor, source, status, started_at, life_id) VALUES (?1, 'chore', ?2, 'agent', 'chat', 'running', 1000, ?3)",
            rusqlite::params![world, kind, id],
        )
        .unwrap();
    }
    crate::activity::recover(&conn, &crate::rules::RULES).unwrap();
    let (status, result) = logged(&conn, "worked");
    assert_eq!(status, "cut", "a robot that had worked is cut, not cancelled");
    let result = result.unwrap();
    assert_eq!((result["status"].as_str(), &result["work"]), (Some("cut"), &work));
    assert_eq!(logged(&conn, "walking").0, "cancelled", "a robot that never started its loop is cancelled");
    assert_eq!(
        crate::chores::resumes(&conn, world).unwrap(),
        [
            crate::chores::Resume {
                chore: "dishes",
                job: Some("job-1".into()),
                source: "chat".into()
            },
            crate::chores::Resume {
                chore: "trash",
                job: Some("job-1".into()),
                source: "chat".into()
            },
        ],
        "both robots the crash stopped are sent back for their job once the world opens"
    );
    let (status, result) = logged(&conn, "901");
    assert_eq!(status, "cut");
    assert_eq!(
        result.unwrap()["work"],
        json!({ "done_ms": 9_000, "left_ms": crate::chores::need_ms("wipe_table") - 9_000 })
    );
    let shown: Option<String> = conn.query_row("SELECT shown FROM life_activities WHERE id = 901", [], |r| r.get(0)).unwrap();
    assert_eq!(
        shown.as_deref().and_then(crate::chores::Work::parse).map(|w| w.done_ms),
        Some(9_000),
        "the note tells the progress"
    );
    assert_eq!(logged(&conn, "902").0, "cancelled", "the engram on its way had not started");
    let (status, result) = logged(&conn, "903");
    assert_eq!(status, "cut");
    assert!(
        result.as_ref().is_some_and(|r| r.get("work").is_none() && r["status"] == "cut"),
        "a chore cut in its enter keeps no work to tell, and its row says how it ended as a live cut does: {result:?}"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn after_a_crash_with_no_shutdown_the_chores_come_back_cut_with_their_work_shown_unfinished_and_resumable() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join(crate::rules::DB_FILE);
    let rules = Rules {
        pace_permille: 100,
        life_pace_permille: 100,
        life_write_ms: 50,
        ..lively()
    };
    let first = tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().unwrap();
    let w = crate::testkit::start_on(rules, path.clone(), &first).await;
    let (fake, c) = w.profile("ev").await;
    let key = fake.key("k1", Some("p1"));
    let (cookie, world) = w.signed_in(c, &key).await;
    let mut s = w.screen(&cookie).await;
    super::answered(&mut s, "tanış").await;
    eventually("the person is learned", || w.world(world).unwrap().person_id.as_deref() == Some("p1")).await;
    super::body::no_job_running(&w, world, &mut s).await;
    let sc = Scene { w, fake, c, world, cookie, s };
    quiet(&sc).await;
    let meal = crate::chores::Event {
        activity: "eat",
        happened: true,
        done: true,
        worked: None,
        began: false,
    };
    crate::chores::apply(&sc.w.app.db(), world, &[meal, meal], sc.w.app.chores_now()).unwrap();
    let job = Fake::job("chat", owner());
    sc.fake.job_start(&job).await.unwrap();
    let (failed, answer) = sc
        .fake
        .world_tool(
            "live",
            json!({ "activities": [{ "type": "trash" }, { "type": "dishes", "robot": true }] }),
            &job,
        )
        .await;
    assert!(!failed, "{answer}");
    let saved = |sc: &Scene| robot_rows(sc).first().and_then(|r| r.2.clone()).filter(|r| r.get("work").is_some());
    eventually("both chores keep their progress while they run", || {
        worked(&sc, "dishes") > 0 && worked(&sc, "trash") > 0 && saved(&sc).is_some()
    })
    .await;
    let rows = robot_rows(&sc);
    assert_eq!(rows[0].1, "running", "the robot is still at work at the crash: {rows:?}");
    let Scene { w, fake, .. } = sc;
    tokio::task::spawn_blocking(move || first.shutdown_timeout(std::time::Duration::from_millis(100)))
        .await
        .unwrap();
    drop(w);
    drop(fake);
    let (dishes, trash) = {
        let conn = crate::db::open(&path).unwrap();
        let s = crate::chores::load(&conn, world).unwrap();
        (
            s[crate::chores::index("dishes").unwrap()].worked_ms,
            s[crate::chores::index("trash").unwrap()].worked_ms,
        )
    };
    assert!(dishes > 0 && trash > 0);
    let second = tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().unwrap();
    let w = crate::testkit::start_on(rules, path.clone(), &second).await;
    let (status, result): (String, Vec<u8>) = w
        .app
        .db()
        .query_row(
            "SELECT status, result FROM activity_log WHERE world_id = ?1 AND kind = 'chore' AND actor = 'robot'",
            [world],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .unwrap();
    let result: Value = serde_json::from_str(&crate::db::unpack(&result)).unwrap();
    assert_eq!((status.as_str(), result["status"].as_str()), ("cut", Some("cut")), "{result}");
    assert!(result["work"]["done_ms"].as_u64().is_some_and(|d| d > 0 && d <= dishes), "{result}");
    let (status, result): (String, Vec<u8>) = w
        .app
        .db()
        .query_row(
            "SELECT status, result FROM activity_log WHERE world_id = ?1 AND name = 'trash' AND actor = 'agent'",
            [world],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .unwrap();
    let result: Value = serde_json::from_str(&crate::db::unpack(&result)).unwrap();
    assert_eq!(status, "cut");
    assert_eq!(result["work"]["done_ms"], json!(trash), "{result}");
    let view = w.app.chores_of(world);
    let done = |id: &str| view.chores.iter().find(|c| c.chore == id).and_then(|c| c.done);
    for (id, ms) in [("dishes", dishes), ("trash", trash)] {
        let percent = crate::chores::work_of(id, ms).unwrap().percent();
        assert_eq!(done(id), Some(percent), "{id} is shown unfinished with its share done");
        assert!((1..=99).contains(&percent));
    }
    assert_eq!(done("wipe_table"), None, "a chore nobody started shows no share");
    w.app.life_ensure(world);
    let plans = w.app.with_stage(world, |st, _| (st.chore_ms("dishes"), st.chore_ms("trash")));
    assert_eq!(
        plans,
        (Some(crate::chores::plan_ms("dishes", dishes)), Some(crate::chores::plan_ms("trash", trash))),
        "the restart resumes only the work left"
    );
    drop(w);
    tokio::task::spawn_blocking(move || second.shutdown_timeout(std::time::Duration::from_millis(100)))
        .await
        .unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_chore_handed_twice_goes_to_one_robot_the_second_answer_says_one_is_on_it_and_a_screen_joining_midway_sees_it_work() {
    let mut sc = scene(Rules { pace_permille: 50, ..lively() }).await;
    quiet(&sc).await;
    let job = Fake::job("chat", owner());
    sc.fake.job_start(&job).await.unwrap();
    let twice = json!({ "activities": [{ "type": "dishes", "robot": true }, { "type": "dishes", "robot": true }] });
    let (failed, answer) = sc.fake.world_tool("live", twice, &job).await;
    assert!(!failed, "{answer}");
    assert_eq!(answer["activities"].as_array().unwrap().len(), 1, "one hand-off for the same chore: {answer}");
    let (failed, again) = sc
        .fake
        .world_tool("live", json!({ "activities": [{ "type": "dishes", "robot": true }] }), &job)
        .await;
    assert!(!failed, "{again}");
    assert_eq!(
        (again["activities"][0]["started"].as_bool(), again["activities"][0]["already"].as_bool()),
        (Some(false), Some(true)),
        "{again}"
    );
    let live =
        sc.s.until("the robot at the sink", |v| {
            v["event"]["type"] == "animation_start"
                && v["event"]["animation"] == "dishes"
                && v["event"]["actor"].as_str().is_some_and(|a| a.starts_with(crate::rules::ROBOT_PREFIX))
        })
        .await;
    assert_eq!(robot_rows(&sc).len(), 1, "one robot row");
    let mut late = sc.w.screen(&sc.cookie).await;
    let snapshot = late.until("snapshot", crate::testkit::of_type("snapshot")).await;
    let robot = snapshot["event"]["actors"]
        .as_array()
        .unwrap()
        .iter()
        .find(|a| a["actor"] == live["event"]["actor"])
        .cloned()
        .unwrap_or_else(|| panic!("the robot is in the snapshot: {snapshot}"));
    assert_eq!(robot["animation"]["item"], live["event"]["item"], "{robot}");
    assert_eq!(robot["animation"]["first_cycle_ms"], live["event"]["first_cycle_ms"], "{robot}");
    assert_eq!(robot["animation"]["start"], live["event"]["start"], "{robot}");
    sc.fake.job_end(&job, "done", "").await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn with_every_robot_out_more_chores_are_refused_whole_and_no_row_is_written_for_them() {
    // The robots walk and work at the house's own pace, so none is back in its bay before the last call, however slow
    // the machine is between the calls.
    let sc = scene(Rules {
        pace_permille: 1000,
        life_pace_permille: 1000,
        ..lively()
    })
    .await;
    quiet(&sc).await;
    let job = Fake::job("chat", owner());
    sc.fake.job_start(&job).await.unwrap();
    let ids: Vec<&str> = crate::rules::chores::CHORES.iter().map(|c| c.id).collect();
    let docks = crate::layout::house().copies_of(crate::rules::ROBOT_HOME).count();
    for part in ids[..docks].chunks(5) {
        let some = json!({ "activities": part.iter().map(|c| json!({ "type": c, "robot": true })).collect::<Vec<_>>() });
        let (failed, answer) = sc.fake.world_tool("live", some, &job).await;
        assert!(!failed, "{answer}");
    }
    let more = json!({ "activities": ids[docks..].iter().map(|c| json!({ "type": c, "robot": true })).collect::<Vec<_>>() });
    let (failed, refused) = sc.fake.world_tool("live", more, &job).await;
    assert!(failed, "{refused}");
    assert!(
        refused.to_string().contains("Boşta robot yok") || refused.to_string().contains("No robot is idle"),
        "{refused}"
    );
    assert_eq!(robot_rows(&sc).len(), docks, "nothing was written for the refused chores");
    sc.fake.job_end(&job, "done", "").await.unwrap();
}

fn meal_row(conn: &rusqlite::Connection, world: i64) -> (String, Option<i64>, Value) {
    let (status, ended, result): (String, Option<i64>, Option<Vec<u8>>) = conn
        .query_row(
            "SELECT status, ended_at, result FROM activity_log WHERE world_id = ?1 AND name = 'eat'",
            [world],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .unwrap();
    let result = result.map(|b| serde_json::from_str(&crate::db::unpack(&b)).unwrap()).unwrap_or(Value::Null);
    (status, ended, result)
}

fn hunger(conn: &rusqlite::Connection, world: i64) -> f64 {
    conn.query_row("SELECT value FROM needs WHERE world_id = ?1 AND need = 'hunger'", [world], |r| r.get(0))
        .unwrap()
}

fn meal_leftovers(conn: &rusqlite::Connection, world: i64) -> i64 {
    conn.query_row(
        "SELECT count(*) FROM leftovers l JOIN life_activities a ON a.id = l.activity_id WHERE l.world_id = ?1 AND a.type = 'eat'",
        [world],
        |r| r.get(0),
    )
    .unwrap()
}

async fn eating(sc: &mut Scene) {
    sc.w.app.set_need(sc.world, "hunger", 20.0);
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    let (failed, answer) = sc.fake.world_tool("live", json!({ "activities": [{ "type": "eat" }] }), &job).await;
    assert!(!failed, "{answer}");
    sc.fake.job_end(&job, "done", "").await.unwrap();
    sc.s.until("the meal", |v| {
        v["event"]["type"] == "activity_state" && v["event"]["activity"] == "eat" && v["event"]["status"] == "running"
    })
    .await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_shutdown_mid_meal_ends_it_like_a_world_close_and_the_restart_leaves_it_as_it_is() {
    let rules = Rules { life_write_ms: 50, ..lively() };
    let mut sc = scene(rules).await;
    quiet(&sc).await;
    eating(&mut sc).await;
    let before = crate::db::now_ms();
    sc.w.app.life_shutdown();
    let after = crate::db::now_ms();
    let conn = crate::db::open(&sc.w.app.data_dir.join(crate::rules::DB_FILE)).unwrap();
    let (status, ended, result) = meal_row(&conn, sc.world);
    assert_eq!(status, "cut");
    let exit = crate::anims::timing("eat").exit_ms;
    assert!(
        ended.is_some_and(|e| e >= before && e <= after + exit),
        "it ends at the shutdown, with its way out"
    );
    assert!(
        result["gained"].as_i64().is_some_and(|g| g > 0),
        "the started meal is met, as when the world closes: {result}"
    );
    assert!(hunger(&conn, sc.world) > 99.0);
    assert!(waiting(&sc.w.app, sc.world).contains(&"dishes".to_string()), "the meal leaves its dishes");
    assert_eq!(meal_leftovers(&conn, sc.world), 0, "a met need is never left over");
    let again = reopened(&sc, rules);
    assert_eq!(
        meal_row(&again.db(), sc.world),
        (status, ended, result),
        "the restart finds nothing left to recover"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn quitting_from_the_desktop_main_thread_ends_the_meal_without_a_runtime_and_never_panics() {
    let rules = Rules { life_write_ms: 50, ..lively() };
    let mut sc = scene(rules).await;
    quiet(&sc).await;
    eating(&mut sc).await;
    let job = Fake::job("chat", owner());
    sc.fake.job_start(&job).await.unwrap();
    let (failed, answer) = sc
        .fake
        .world_tool("live", json!({ "activities": [{ "type": "trash", "robot": true }] }), &job)
        .await;
    assert!(!failed, "{answer}");
    sc.fake.job_end(&job, "done", "").await.unwrap();
    sc.s.until("the robot at work", |v| {
        v["event"]["type"] == "animation_start"
            && v["event"]["animation"] == "trash"
            && v["event"]["actor"].as_str().is_some_and(|a| a.starts_with(crate::rules::ROBOT_PREFIX))
    })
    .await;
    let app = sc.w.app.clone();
    let quit = std::thread::spawn(move || {
        assert!(
            tokio::runtime::Handle::try_current().is_err(),
            "the desktop quits from a thread outside the server's runtime"
        );
        app.life_shutdown();
    });
    let joined = tokio::task::spawn_blocking(move || quit.join()).await.unwrap();
    assert!(joined.is_ok(), "the quit path never panics");
    let conn = crate::db::open(&sc.w.app.data_dir.join(crate::rules::DB_FILE)).unwrap();
    assert_eq!(meal_row(&conn, sc.world).0, "cut", "and still ends the meal for the restart");
}

#[tokio::test(flavor = "multi_thread")]
async fn after_a_crash_mid_meal_the_restart_ends_it_when_the_world_was_last_alive_and_meets_it_like_a_live_cut() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join(crate::rules::DB_FILE);
    let rules = Rules { life_write_ms: 50, ..lively() };
    let first = tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().unwrap();
    let w = crate::testkit::start_on(rules, path.clone(), &first).await;
    let (fake, c) = w.profile("ev").await;
    let key = fake.key("k1", Some("p1"));
    let (cookie, world) = w.signed_in(c, &key).await;
    let mut s = w.screen(&cookie).await;
    super::answered(&mut s, "tanış").await;
    eventually("the person is learned", || w.world(world).unwrap().person_id.as_deref() == Some("p1")).await;
    super::body::no_job_running(&w, world, &mut s).await;
    let mut sc = Scene { w, fake, c, world, cookie, s };
    quiet(&sc).await;
    eating(&mut sc).await;
    eventually("the needs are written while it eats", || {
        sc.w.app
            .db()
            .query_row("SELECT max(updated_at) FROM needs WHERE world_id = ?1", [world], |r| r.get::<_, Option<i64>>(0))
            .unwrap()
            .is_some()
    })
    .await;
    let Scene { w, fake, .. } = sc;
    tokio::task::spawn_blocking(move || first.shutdown_timeout(std::time::Duration::from_millis(100)))
        .await
        .unwrap();
    drop(w);
    drop(fake);
    let alive: i64 = {
        let conn = crate::db::open(&path).unwrap();
        assert_eq!(meal_row(&conn, world).0, "running", "the crash left the meal open");
        conn.query_row("SELECT max(updated_at) FROM needs WHERE world_id = ?1", [world], |r| r.get(0))
            .unwrap()
    };
    tokio::time::sleep(std::time::Duration::from_millis(300)).await;
    let booted = crate::db::now_ms();
    let second = tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().unwrap();
    let w = crate::testkit::start_on(rules, path.clone(), &second).await;
    let conn = w.app.db();
    let (status, ended, result) = meal_row(&conn, world);
    assert_eq!(status, "cut");
    assert!(
        ended.is_some_and(|e| e >= alive && e < booted),
        "it ends when the world was last alive ({alive}), never at the boot ({booted}): {ended:?}"
    );
    assert!(result["gained"].as_i64().is_some_and(|g| g > 0), "the started meal is met: {result}");
    assert!(hunger(&conn, world) > 99.0);
    assert_eq!(meal_leftovers(&conn, world), 0, "a met need is never left over, as on a live cut");
    drop(conn);
    assert!(waiting(&w.app, world).contains(&"dishes".to_string()), "the meal leaves its dishes");
    drop(w);
    tokio::task::spawn_blocking(move || second.shutdown_timeout(std::time::Duration::from_millis(100)))
        .await
        .unwrap();
}

const MIN: i64 = crate::rules::chores::MINUTE_MS as i64;
const SIX_HOURS: i64 = crate::rules::chores::AUTO_ROBOT_MS as i64;

fn robot_sources(sc: &Scene) -> Vec<(String, Option<String>, String, String)> {
    let db = sc.w.app.db();
    let mut stmt = db
        .prepare("SELECT name, job_id, source, status FROM activity_log WHERE world_id = ?1 AND kind = 'chore' AND actor = 'robot' ORDER BY id")
        .unwrap();
    stmt.query_map([sc.world], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
        .unwrap()
        .map(Result::unwrap)
        .collect()
}

#[tokio::test(flavor = "multi_thread")]
async fn a_chore_left_six_hours_at_build_up_three_goes_to_an_idle_robot_unless_the_engram_handed_it_first_and_the_note_says_so() {
    // The test clock moves ten minutes on: wide enough a gap allowance that the jump counts as time the world saw.
    let sc = scene(Rules {
        clock_gap_ms: 3 * DAY_MS as i64,
        ..lively()
    })
    .await;
    quiet(&sc).await;
    let app = sc.w.app.clone();
    let start = app.chores_now() - SIX_HOURS + 10 * MIN;
    for k in 0..3 {
        crate::chores::apply(
            &app.db(),
            sc.world,
            &[crate::chores::Event {
                activity: "eat",
                happened: true,
                done: true,
                worked: None,
                began: false,
            }],
            start - (2 - k) * 10 * MIN,
        )
        .unwrap();
    }
    let told = note(&sc).await;
    assert!(
        told.contains("İhmal ettiğim ev işleri: bulaşık (birikme 3/3, 6 saattir), masa silme (birikme 3/3, 6 saattir)."),
        "{told}"
    );
    let job = Fake::job("chat", owner());
    sc.fake.job_start(&job).await.unwrap();
    let (failed, answer) = sc
        .fake
        .world_tool("live", json!({ "activities": [{ "type": "wipe_table", "robot": true }] }), &job)
        .await;
    assert!(!failed, "{answer}");
    sc.fake.job_end(&job, "done", "").await.unwrap();
    app.chores_auto(sc.world);
    assert_eq!(
        robot_sources(&sc).iter().map(|r| (r.0.as_str(), r.2.as_str())).collect::<Vec<_>>(),
        [("wipe_table", "app_chat")],
        "short of six hours at build-up 3: only the engram's hand-off went"
    );
    assert!(!sc.w.logs.all().contains("chore_auto_robot"));
    app.advance_clock(10 * MIN);
    app.chores_auto(sc.world);
    let rows = robot_sources(&sc);
    let auto: Vec<_> = rows.iter().filter(|r| r.2 == crate::rules::chores::AUTO_SOURCE).collect();
    assert_eq!(auto.len(), 1, "{rows:?}");
    assert_eq!((auto[0].0.as_str(), auto[0].1.as_deref()), ("dishes", None), "the dishes, asked by nobody");
    assert!(
        rows.iter().filter(|r| r.0 == "wipe_table").all(|r| r.2 == "app_chat"),
        "the table the engram handed is never taken over: {rows:?}"
    );
    let logs = sc.w.logs.all();
    let line: Value = logs
        .lines()
        .filter_map(|l| serde_json::from_str::<Value>(l).ok())
        .find(|v| v["event"] == "chore_auto_robot")
        .unwrap_or_else(|| panic!("{logs}"));
    assert_eq!(line["chore"], "dishes", "{line}");
    assert!(
        line["waited_ms"].as_i64().is_some_and(|ms| (SIX_HOURS..SIX_HOURS + 10 * MIN).contains(&ms)),
        "the log tells how long it stood at build-up 3: {line}"
    );
    app.chores_auto(sc.world);
    assert_eq!(robot_sources(&sc).len(), rows.len(), "one robot per chore, however often the house looks");
    let told = note(&sc).await;
    assert!(
        told.contains("Robotların kendiliğinden devraldığı ev işleri (birikmesi 3/3'te 6 saat durdukları için): bulaşık ("),
        "{told}"
    );
    eventually("the robot finishes the dishes", || {
        robot_sources(&sc).iter().any(|r| r.0 == "dishes" && r.3 == "done")
    })
    .await;
    eventually("both chores cleared", || {
        let left = waiting(&app, sc.world);
        !left.contains(&"dishes".to_string()) && !left.contains(&"wipe_table".to_string())
    })
    .await;
    let told = note(&sc).await;
    assert!(told.contains("bulaşık (bitti)"), "{told}");
    assert!(!told.contains("İhmal ettiğim"), "{told}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_robot_stopped_by_a_restart_goes_back_to_its_chore_for_the_same_job_and_finishes_only_what_was_left() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join(crate::rules::DB_FILE);
    let rules = Rules {
        pace_permille: 50,
        life_write_ms: 50,
        ..lively()
    };
    let first = tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().unwrap();
    let w = crate::testkit::start_on(rules, path.clone(), &first).await;
    let (fake, c, token) = w.unhooked("ev").await;
    fake.connect(&w.mcp(), &token).await.unwrap();
    let key = fake.key("k1", Some("p1"));
    let (cookie, world) = w.signed_in(c, &key).await;
    let mut s = w.screen(&cookie).await;
    super::answered(&mut s, "tanış").await;
    eventually("the person is learned", || w.world(world).unwrap().person_id.as_deref() == Some("p1")).await;
    super::body::no_job_running(&w, world, &mut s).await;
    let sc = Scene { w, fake, c, world, cookie, s };
    quiet(&sc).await;
    let meal = crate::chores::Event {
        activity: "eat",
        happened: true,
        done: true,
        worked: None,
        began: false,
    };
    crate::chores::apply(&sc.w.app.db(), world, &[meal], sc.w.app.chores_now()).unwrap();
    let job = Fake::job("chat", owner());
    sc.fake.job_start(&job).await.unwrap();
    let (failed, answer) = sc
        .fake
        .world_tool("live", json!({ "activities": [{ "type": "dishes", "robot": true }] }), &job)
        .await;
    assert!(!failed, "{answer}");
    sc.fake.job_end(&job, "done", "").await.unwrap();
    eventually("the robot is at work", || worked(&sc, "dishes") > 0).await;
    sc.w.app.life_shutdown();
    let kept = worked(&sc, "dishes");
    let asked = robot_sources(&sc)[0].1.clone();
    assert!(asked.is_some());
    assert_eq!(
        crate::chores::resumes(&sc.w.app.db(), world).unwrap(),
        [crate::chores::Resume {
            chore: "dishes",
            job: asked.clone(),
            source: "app_chat".into()
        }],
        "the stop leaves a note to send a robot back for the chat that asked"
    );
    let percent = crate::chores::work_of("dishes", u64::try_from(kept).unwrap()).unwrap().percent();
    let Scene { w, fake, .. } = sc;
    tokio::task::spawn_blocking(move || first.shutdown_timeout(std::time::Duration::from_millis(100)))
        .await
        .unwrap();
    drop(w);
    let second = tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().unwrap();
    let w = crate::testkit::start_on(rules, path.clone(), &second).await;
    let shown = w.app.chores_of(world).chores.into_iter().find(|c| c.chore == "dishes").and_then(|c| c.done);
    assert_eq!(shown, Some(percent), "the panel shows it unfinished with its share until a robot is back on it");
    fake.connect(&w.mcp(), &token).await.unwrap();
    let (cookie, again) = w.signed_in(c, &key).await;
    assert_eq!(again, world);
    let mut s = w.screen(&cookie).await;
    let back = s
        .until("a robot back at the sink", |v| {
            v["event"]["type"] == "animation_start"
                && v["event"]["animation"] == "dishes"
                && v["event"]["actor"].as_str().is_some_and(|a| a.starts_with(crate::rules::ROBOT_PREFIX))
        })
        .await;
    let planned = crate::chores::plan_ms("dishes", u64::try_from(kept).unwrap()) as i64 * 50 / 1000;
    assert_eq!(back["event"]["first_cycle_ms"].as_i64(), Some(planned), "only the work left: {back}");
    let sc = Scene { w, fake, c, world, cookie, s };
    eventually("the dishes done", || robot_sources(&sc).iter().any(|r| r.3 == "done")).await;
    let rows = robot_sources(&sc);
    assert_eq!(
        rows.iter()
            .map(|r| (r.0.as_str(), r.1.as_deref(), r.2.as_str(), r.3.as_str()))
            .collect::<Vec<_>>(),
        [
            ("dishes", asked.as_deref(), "app_chat", "cut"),
            ("dishes", asked.as_deref(), "app_chat", "done")
        ],
        "the cut row keeps its status and a new row for the same job finishes it"
    );
    assert!(sc.w.logs.all().contains("chore_resumed"));
    assert!(crate::chores::resumes(&sc.w.app.db(), world).unwrap().is_empty());
    eventually("the dishes cleared", || !waiting(&sc.w.app, world).contains(&"dishes".to_string())).await;
    assert_eq!(worked(&sc, "dishes"), 0);
    let Scene { w, fake, .. } = sc;
    drop(w);
    drop(fake);
    tokio::task::spawn_blocking(move || second.shutdown_timeout(std::time::Duration::from_millis(100)))
        .await
        .unwrap();
}
