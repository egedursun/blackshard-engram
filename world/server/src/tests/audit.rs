use std::sync::Arc;
use std::time::Duration;

use serde_json::{json, Value};

use super::answered;
use super::body::{paced, scene};
use crate::log::{Memory, Sink};
use crate::protocol::WakePatch;
use crate::rules::{Rules, AGENT, COOKIE, DB_FILE};
use crate::store;
use crate::testkit::{eventually, quick, start, start_with, Fake, Turn};

async fn call(w: &crate::testkit::TestWorld, cookie: &str, method: reqwest::Method, path: &str, body: Option<Value>) -> (u16, Value, String) {
    let mut request = w.http.request(method, w.url(path)).header("cookie", format!("{COOKIE}={cookie}"));
    if let Some(body) = body {
        request = request.json(&body);
    }
    let response = request.send().await.unwrap();
    let status = response.status().as_u16();
    let set_cookie = response.headers().get("set-cookie").and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
    (status, response.json().await.unwrap_or(Value::Null), set_cookie)
}

#[tokio::test(flavor = "multi_thread")]
async fn a_session_ends_on_logout_or_after_its_idle_time_and_the_map_is_pruned() {
    // Idle time is aged into a session instead of slept through: a slow machine's own pauses between two calls never
    // come near the idle limit, and the checks do not hang on how long a sleep really lasted.
    const IDLE: Duration = Duration::from_secs(60);
    let w = start_with(Rules {
        session_idle_ms: IDLE.as_millis() as u64,
        ..quick()
    })
    .await;
    let (fake, c) = w.profile("ev").await;
    let key = fake.key("k1", Some("p1"));
    let (cookie, _) = w.signed_in(c, &key).await;
    let mut s = w.screen(&cookie).await;
    s.until("snapshot", |v| v["event"]["type"] == "snapshot").await;
    let (status, _, _) = call(&w, &cookie, reqwest::Method::GET, "/api/settings", None).await;
    assert_eq!(status, 200);
    let (status, _, cleared) = call(&w, &cookie, reqwest::Method::POST, "/api/logout", None).await;
    assert_eq!(status, 204);
    assert!(cleared.contains("Max-Age=0"), "{cleared}");
    let (status, _, _) = call(&w, &cookie, reqwest::Method::GET, "/api/settings", None).await;
    assert_eq!(status, 401, "the logged out session is gone");
    assert!(s.closes().await, "its screen is closed");
    let (idle, _) = w.signed_in(c, &key).await;
    w.app.age_sessions(Some(&idle), IDLE);
    let (status, _, _) = call(&w, &idle, reqwest::Method::GET, "/api/settings", None).await;
    assert_eq!(status, 401, "an idle session expires");
    let (kept, _) = w.signed_in(c, &key).await;
    for _ in 0..4 {
        w.app.age_sessions(Some(&kept), IDLE * 3 / 4);
        let (status, _, _) = call(&w, &kept, reqwest::Method::GET, "/api/settings", None).await;
        assert_eq!(status, 200, "use keeps a session alive");
    }
    let _left = w.signed_in(c, &key).await;
    w.app.age_sessions(None, IDLE);
    assert!(w.app.session_count() >= 2);
    w.app.prune_sessions();
    assert_eq!(w.app.session_count(), 0, "expired sessions leave the map");
}

#[tokio::test(flavor = "multi_thread")]
async fn an_event_sent_while_a_behind_screen_catches_up_never_comes_before_its_fresh_snapshot() {
    let w = start_with(Rules { screen_queue: 4, ..quick() }).await;
    let (fake, c) = w.profile("ev").await;
    let (cookie, world) = w.signed_in(c, &fake.key("k1", Some("p1"))).await;
    let (tx, mut rx) = tokio::sync::mpsc::channel(w.app.rules.screen_queue);
    let screen = w.app.attach(&cookie, tx).unwrap();
    for _ in 0..10 {
        w.app.emit_state(world);
    }
    assert!(w.app.is_behind(screen));
    while rx.try_recv().is_ok() {}
    let view = w.app.connection_view(c);
    let held = w.app.db();
    let app = Arc::clone(&w.app);
    let catching = std::thread::spawn(move || app.catch_up(screen));
    let deadline = std::time::Instant::now() + Duration::from_secs(10);
    while !w.logs.all().contains("screen_caught_up") {
        assert!(std::time::Instant::now() < deadline, "catch_up never started");
        std::thread::sleep(Duration::from_millis(2));
    }
    w.app.emit(world, crate::protocol::ServerEvent::Connection(view));
    drop(held);
    assert!(catching.join().unwrap());
    let first: Value = serde_json::from_str(&rx.try_recv().expect("something is queued")).unwrap();
    assert_eq!(first["event"]["type"], "snapshot", "the fresh snapshot comes first: {first}");
    assert!(!w.app.is_behind(screen));
    w.app.emit_state(world);
    let mut flowed = false;
    while let Ok(line) = rx.try_recv() {
        flowed |= serde_json::from_str::<Value>(&line).unwrap()["event"]["type"] == "world_state";
    }
    assert!(flowed, "events flow again");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_screen_that_falls_behind_stops_queueing_and_gets_a_fresh_snapshot_once_it_drains() {
    let w = start_with(Rules { screen_queue: 4, ..quick() }).await;
    let (fake, c) = w.profile("ev").await;
    let (cookie, world) = w.signed_in(c, &fake.key("k1", Some("p1"))).await;
    let (tx, mut rx) = tokio::sync::mpsc::channel(w.app.rules.screen_queue);
    let screen = w.app.attach(&cookie, tx).unwrap();
    for _ in 0..50 {
        w.app.emit_state(world);
    }
    assert!(w.app.is_behind(screen));
    let mut queued = Vec::new();
    while let Ok(line) = rx.try_recv() {
        queued.push(serde_json::from_str::<Value>(&line).unwrap());
    }
    assert_eq!(queued.len(), 4, "the queue never grows past its bound");
    assert_eq!(queued[0]["event"]["type"], "snapshot");
    w.app.emit_state(world);
    assert!(rx.try_recv().is_err(), "nothing more is queued while it is behind");
    assert!(w.app.catch_up(screen));
    let fresh: Value = serde_json::from_str(&rx.try_recv().unwrap()).unwrap();
    assert_eq!(fresh["event"]["type"], "snapshot", "it starts over from a snapshot");
    assert!(fresh["seq"].as_u64().unwrap() >= 51);
    assert!(!w.app.is_behind(screen));
    w.app.emit_state(world);
    assert!(rx.try_recv().is_ok(), "events flow again");
    assert!(!w.app.catch_up(screen), "a screen that kept up gets no extra snapshot");
}

#[tokio::test(flavor = "multi_thread")]
async fn stopped_jobs_and_uploads_never_sent_are_pruned_after_their_time() {
    let w = start_with(Rules {
        halted_keep_ms: 100,
        upload_keep_ms: 100,
        ..quick()
    })
    .await;
    let (fake, c) = w.profile("ev").await;
    let (cookie, _) = w.signed_in(c, &fake.key("k1", Some("p1"))).await;
    w.app.chats.halt_job("eski-iş");
    let response = w
        .http
        .post(w.url("/api/attachments?name=not.txt"))
        .header("cookie", format!("{COOKIE}={cookie}"))
        .header("content-type", "text/plain")
        .body("gönderilmedi")
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), 201);
    let path: String = w.app.db().query_row("SELECT path FROM attachments", [], |r| r.get(0)).unwrap();
    assert!(std::path::Path::new(&path).exists());
    w.app.prune_leaks();
    assert_eq!(w.app.chats.halted_count(), 1, "young entries stay");
    tokio::time::sleep(Duration::from_millis(200)).await;
    w.app.prune_leaks();
    assert_eq!(w.app.chats.halted_count(), 0);
    let left: i64 = w.app.db().query_row("SELECT count(*) FROM attachments", [], |r| r.get(0)).unwrap();
    assert_eq!(left, 0);
    assert!(!std::path::Path::new(&path).exists(), "the file goes with its row");
    assert!(w.logs.all().contains("\"pruned\""));
}

#[tokio::test(flavor = "multi_thread")]
async fn the_log_counts_the_queue_and_the_tokens_each_person_spends() {
    let mut sc = scene(paced(20)).await;
    sc.fake.turn(Turn {
        answer: "tamam".into(),
        prompt_tokens: Some(120),
        ..Turn::default()
    });
    answered(&mut sc.s, "say").await;
    let lines: Vec<Value> = sc.w.logs.all().lines().filter_map(|l| serde_json::from_str(l).ok()).collect();
    let queued = lines.iter().rfind(|l| l["event"] == "chat_queued").unwrap();
    assert!(queued["queue"].as_i64().unwrap() >= 1, "{queued}");
    eventually("the tokens line", || sc.w.logs.all().contains("\"tokens\"")).await;
    let lines: Vec<Value> = sc.w.logs.all().lines().filter_map(|l| serde_json::from_str(l).ok()).collect();
    let tokens = lines.iter().rfind(|l| l["event"] == "tokens").unwrap();
    assert_eq!(
        (tokens["person"].clone(), tokens["prompt"].clone(), tokens["completion"].clone()),
        (json!("p1"), json!(120), json!(2))
    );
    assert_eq!(tokens["world"], json!(sc.world));
}

#[tokio::test(flavor = "multi_thread")]
async fn settings_show_the_database_size_and_quiet_hours_follow_the_persons_own_time_zone() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    let key = fake.key("k1", Some("p1"));
    let login = w
        .http
        .post(w.url("/api/login"))
        .json(&json!({ "connection_id": c, "api_key": key, "time_zone": "Pacific/Kiritimati" }))
        .send()
        .await
        .unwrap();
    assert_eq!(login.status(), 200);
    let cookie = login
        .headers()
        .get("set-cookie")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.split(';').next())
        .and_then(|v| v.strip_prefix(&format!("{COOKIE}=")))
        .unwrap()
        .to_string();
    let world: i64 = login.json::<Value>().await.unwrap()["world_id"].as_i64().unwrap();
    let (status, settings, _) = call(&w, &cookie, reqwest::Method::GET, "/api/settings", None).await;
    assert_eq!(status, 200);
    let size = settings["database_bytes"].as_i64().unwrap();
    let pages: i64 = w.app.db().query_row("PRAGMA page_count", [], |r| r.get(0)).unwrap();
    assert!(size >= pages * 512 && size > 0, "{size}");
    assert_eq!(settings["time_zone"], "Pacific/Kiritimati");
    let hour_there = crate::continuity::hour_in(crate::continuity::parse_zone("Pacific/Kiritimati"), chrono::Utc::now());
    let quiet_there = WakePatch {
        quiet_from: Some(hour_there),
        quiet_to: Some((hour_there + 1) % 24),
        ..WakePatch::default()
    };
    w.app.set_wake(world, &quiet_there).unwrap();
    assert!(w.app.is_quiet_now(world), "quiet by the clock where the person is");
    let (status, _, _) = call(
        &w,
        &cookie,
        reqwest::Method::PATCH,
        "/api/settings",
        Some(json!({ "time_zone": "Pacific/Pago_Pago" })),
    )
    .await;
    assert_eq!(status, 200);
    assert!(!w.app.is_quiet_now(world), "twenty-five hours apart, the same hour is not quiet there");
    let (status, refused, _) = call(
        &w,
        &cookie,
        reqwest::Method::PATCH,
        "/api/settings",
        Some(json!({ "time_zone": "Mars/Olympus" })),
    )
    .await;
    assert_eq!((status, refused["error"]["code"].clone()), (400, json!("bad_request")));
    let (_, settings, _) = call(&w, &cookie, reqwest::Method::GET, "/api/settings", None).await;
    assert_eq!(settings["time_zone"], "Pacific/Pago_Pago");
}

#[tokio::test(flavor = "multi_thread")]
async fn the_first_snapshot_of_a_new_world_has_the_agent_in_its_pod_and_the_needs() {
    let w = start().await;
    let fake = Fake::start().await;
    let (c, _) = w.app.add_connection("ev", &fake.base_url).unwrap();
    let (cookie, _) = w.signed_in(c, &fake.key("k1", Some("p1"))).await;
    let mut s = w.screen(&cookie).await;
    let first = s.until("snapshot", |v| v["event"]["type"] == "snapshot").await;
    let agent = first["event"]["actors"].as_array().unwrap().iter().find(|a| a["actor"] == AGENT).cloned();
    let agent = agent.expect("the agent is there from the first snapshot");
    let at = (agent["at"]["x"].as_f64().unwrap(), agent["at"]["y"].as_f64().unwrap());
    let pods: Vec<[f64; 2]> = crate::layout::house().copies_of(crate::rules::AGENT_HOME).map(|i| i.stand).collect();
    assert!(
        pods.iter().any(|p| (p[0] - at.0).abs() < 1e-6 && (p[1] - at.1).abs() < 1e-6),
        "{agent} {pods:?}"
    );
    let needs = &first["event"]["needs"];
    assert_eq!(needs["needs"].as_array().map(Vec::len), Some(7), "{needs}");
}

#[tokio::test(flavor = "multi_thread")]
async fn each_screen_gets_the_calendar_of_its_worlds_zone_in_the_snapshot_and_again_when_the_zone_or_the_minute_changes() {
    let w = start().await;
    let fake = Fake::start().await;
    let (c, _) = w.app.add_connection("ev", &fake.base_url).unwrap();
    let (cookie, world) = w.signed_in(c, &fake.key("k1", Some("p1"))).await;
    let mut s = w.screen(&cookie).await;
    let first = s.until("snapshot", |v| v["event"]["type"] == "snapshot").await;
    let shown = &first["event"]["calendar"];
    let expected = serde_json::to_value(w.app.calendar_of(world)).unwrap();
    assert_eq!(
        (shown["zone"].clone(), shown["date"].clone(), shown["season"].clone()),
        (expected["zone"].clone(), expected["date"].clone(), expected["season"].clone())
    );
    let (status, _, _) = call(
        &w,
        &cookie,
        reqwest::Method::PATCH,
        "/api/settings",
        Some(json!({ "time_zone": "Pacific/Auckland" })),
    )
    .await;
    assert_eq!(status, 200);
    let moved = s.until("calendar", |v| v["event"]["type"] == "calendar").await;
    assert_eq!(moved["event"]["zone"], "Pacific/Auckland");
    let there = crate::calendar::calendar_at(w.app.calendar_now(), crate::continuity::parse_zone("Pacific/Auckland"));
    assert_eq!(moved["event"]["date"], json!(there.date));
    w.app.advance_clock(120 * 24 * 60 * 60 * 1000);
    w.app.emit_calendars();
    let later = s
        .until("calendar", |v| v["event"]["type"] == "calendar" && v["event"]["date"] != moved["event"]["date"])
        .await;
    assert_ne!(later["event"]["season"], moved["event"]["season"]);
}

struct Lost;

impl crate::vault::Vault for Lost {
    fn master(&self) -> Result<Vec<u8>, String> {
        Ok(crate::vault::random_bytes(crate::rules::RULES.master_key_bytes))
    }

    fn master_for(&self, _place: &std::path::Path, sealed: Option<&[u8]>) -> Result<Vec<u8>, String> {
        match sealed {
            Some(_) => Err(crate::vault::lost()),
            None => self.master(),
        }
    }
}

#[test]
fn a_lost_master_key_stops_the_start_loudly_before_anything_is_recovered() {
    let dir = tempfile::tempdir().unwrap();
    let conn = crate::db::open(&dir.path().join(DB_FILE)).unwrap();
    let c = store::add_connection(&conn, "ev", "http://127.0.0.1:9", "h").unwrap();
    let world = store::add_world(&conn, c, Some("p1")).unwrap();
    store::add_key(&conn, world, "kh", b"sealed-before").unwrap();
    conn.execute(
        "INSERT INTO jobs (id, world_id, connection_id, kind, embodied, status, started_at) VALUES ('j', ?1, ?2, 'chat', 'agent', 'running', 1)",
        rusqlite::params![world, c],
    )
    .unwrap();
    let logs: Arc<dyn Sink> = Arc::new(Memory::default());
    let failed = crate::app::App::new(conn, &Lost, crate::rules::RULES, logs).err().expect("the start stops");
    let t = crate::text::text(crate::text::Code::KeychainLost);
    assert!(failed.contains(&t.en) && failed.contains(&t.tr), "{failed}");
    let conn = crate::db::open(&dir.path().join(DB_FILE)).unwrap();
    let job = store::job(&conn, "j").unwrap().unwrap();
    assert_eq!(
        (job.status.as_str(), job.embodied),
        ("running", crate::protocol::Body::Agent),
        "nothing was touched"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_blackshard_with_another_hook_version_gets_the_warning_with_both_versions() {
    let info = crate::hooks::tools().into_iter().find(|t| t.name == crate::hooks::INFO).unwrap();
    assert_eq!(
        info.input_schema["properties"]["protocol"]["type"], "integer",
        "contract 1.1: {{ \"protocol\": 1 }}"
    );
    assert!(info.input_schema.get("required").is_none(), "an old BlackShard sends no input");
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    fake.send(crate::hooks::INFO, json!({ "protocol": 2 })).await.unwrap();
    let view = w.app.connection_view(c);
    let warning = view.warning.expect("a mismatch is shown on the connection");
    assert_eq!(warning.code, crate::text::Code::HooksVersion);
    assert!(
        warning.en.contains("BlackShard speaks hook protocol 2, Engram World speaks 1"),
        "{}",
        warning.en
    );
    assert!(warning.tr.contains("kanca protokolü 2 ile, Engram World 1 ile"), "{}", warning.tr);
    assert_eq!(view.hooks, crate::protocol::HookState::Setup);
    let health = w.health().await;
    assert_eq!(health["connections"][0]["blackshard_hook_protocol"], 2);
    let checks = crate::setup::checks_of(&w.app, c, true).await.unwrap();
    assert_eq!((checks.hook_protocol, checks.blackshard_hook_protocol), (1, Some(2)));
    eventually("the version is saved", || {
        store::connections(&w.app.db())
            .unwrap()
            .iter()
            .any(|l| l.id == c && l.their_protocol == Some(2))
    })
    .await;
    let reopened = crate::app::App::new(
        crate::db::open(&w.app.data_dir.join(DB_FILE)).unwrap(),
        &crate::vault::Memory::fresh(),
        crate::testkit::quick(),
        Arc::new(crate::log::Memory::default()),
    )
    .unwrap();
    let again = reopened.connection_view(c);
    assert_eq!(
        (again.warning.map(|t| t.code), again.hooks),
        (Some(crate::text::Code::HooksVersion), crate::protocol::HookState::Setup),
        "the warning comes back after a restart"
    );
    fake.send(crate::hooks::INFO, json!({ "protocol": 1 })).await.unwrap();
    assert!(w.app.connection_view(c).warning.is_none(), "a matching version clears it");
}

#[tokio::test(flavor = "multi_thread")]
async fn health_counts_hold_time_api_errors_wake_results_queue_length_and_tokens_per_person() {
    let mut sc = scene(paced(20)).await;
    sc.fake.turn(Turn {
        answer: "araştırdım".into(),
        tools: vec![crate::testkit::FakeTool {
            name: "web_search".into(),
            input: json!({}),
            result: String::new(),
        }],
        prompt_tokens: Some(50),
        ..Turn::default()
    });
    answered(&mut sc.s, "araştır").await;
    sc.fake.turn(Turn {
        fail: Some(crate::testkit::Fail::Status {
            status: 400,
            code: "bad",
            message: "olmaz".into(),
            retry_after: None,
        }),
        ..Turn::default()
    });
    answered(&mut sc.s, "hata").await;
    sc.w.app.run_wake(sc.world).await;
    let health = sc.w.health().await;
    let m = &health["metrics"];
    assert!(m["holds"].as_i64().unwrap() >= 1 && m["held_ms"].as_i64().unwrap() > 0, "{m}");
    assert_eq!(m["api_errors"]["chat_refused"], 1, "{m}");
    assert_eq!(m["wakes"]["silent"], 1, "{m}");
    assert!(m["queue"][sc.world.to_string()].as_i64().unwrap() >= 1, "{m}");
    assert!(m["tokens"]["p1"]["prompt"].as_i64().unwrap() >= 50, "{m}");
}

#[tokio::test(flavor = "multi_thread")]
async fn the_public_health_says_only_whether_the_server_lives_and_the_details_need_the_admin_token() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    let k1 = fake.key("k1", Some("p1"));
    let (cookie, _) = w.signed_in(c, &k1).await;
    let public = w.http.get(w.url("/health")).send().await.unwrap();
    assert_eq!(public.status(), 200);
    let public: Value = public.json().await.unwrap();
    assert_eq!(
        public,
        json!({ "app": "engram-world", "ok": true, "database": true }),
        "the public body names the app and nothing more"
    );
    let forged: Value = w
        .http
        .get(w.url("/health"))
        .header(crate::rules::ADMIN_HEADER, "0".repeat(64))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(forged, public, "a wrong admin token sees only liveness");
    let full = w.health().await;
    assert_eq!(full["connections"][0]["name"], "ev");
    assert_eq!(full["hook_protocol"], 1);
    assert_eq!(full["app"], crate::rules::APP_ID);
    assert!(full["metrics"].is_object());
    fake.job_start(&Fake::job("trigger", Fake::owner("k1", Some("p1")))).await.unwrap();
    assert_eq!(w.health().await["connections"][0]["hooks"], "linked", "a hook call shows the link");
    let (_, _, cleared) = call(&w, &cookie, reqwest::Method::POST, "/api/logout", None).await;
    assert!(
        cleared.contains("Max-Age=0") && !cleared.contains("Secure"),
        "plain HTTP keeps the cookie usable: {cleared}"
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_held_database_stalls_no_worker_so_health_screen_pings_and_hook_acks_still_answer_in_time() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    let key = fake.key("k1", Some("p1"));
    let (cookie, world) = w.signed_in(c, &key).await;
    let mut screen = w.screen(&cookie).await;
    answered(&mut screen, "tanış").await;
    eventually("the person is learned", || w.world(world).unwrap().person_id.as_deref() == Some("p1")).await;
    let job = Fake::job("trigger", Fake::owner("k1", Some("p1")));
    fake.job_start(&job).await.unwrap();
    fake.tool_start(&job, "c1", "ask_user", json!({})).await.unwrap();
    assert!(w.activity(world).iter().any(|a| a.call_id.as_deref() == Some("c1") && a.status == "running"));
    let app = Arc::clone(&w.app);
    let (held, holding) = std::sync::mpsc::channel();
    let (free, freed) = std::sync::mpsc::channel::<()>();
    let holder = std::thread::spawn(move || {
        let db = app.db();
        held.send(()).unwrap();
        let _ = freed.recv_timeout(Duration::from_secs(20));
        drop(db);
    });
    holding.recv().unwrap();
    let slack = Duration::from_millis(600);
    let started = std::time::Instant::now();
    let health = w.http.get(w.url("/health")).send().await.unwrap();
    assert!(
        started.elapsed() < Duration::from_millis(w.app.rules.health_db_ms) + slack,
        "{:?}",
        started.elapsed()
    );
    assert_eq!(health.status(), 503, "a database that cannot be reached in time is reported");
    assert_eq!(health.json::<Value>().await.unwrap()["database"], false);
    screen.say(json!({ "type": "snapshot" })).await;
    for _ in 0..3 {
        assert!(
            screen.pong_within(Duration::from_millis(500)).await,
            "the screen answers pings while its own work waits"
        );
    }
    let ack = Duration::from_millis(w.app.rules.hook_ack_ms + w.app.rules.hook_ack_grace_ms) + slack;
    let started = std::time::Instant::now();
    let ended = fake
        .send(
            crate::hooks::TOOL_END,
            crate::testkit::fake::event(
                &job,
                json!({ "tool": { "call_id": "c1", "name": "ask_user", "status": "done", "result": "tamam" } }),
            ),
        )
        .await
        .unwrap();
    assert_eq!(ended, json!({}));
    let asked = fake
        .send(
            crate::hooks::APPROVAL,
            crate::testkit::fake::event(
                &job,
                json!({ "tool": { "call_id": "c2", "name": "web_search", "input": {} }, "state": "waiting" }),
            ),
        )
        .await
        .unwrap();
    assert_eq!(asked, json!({}));
    assert!(started.elapsed() < ack * 2, "both acks came within their deadline: {:?}", started.elapsed());
    assert!(w.logs.all().contains("hook_late"));
    free.send(()).unwrap();
    tokio::task::spawn_blocking(move || holder.join().unwrap()).await.unwrap();
    eventually("the late tool end is recorded once the database is free", || {
        w.activity(world).iter().any(|a| a.call_id.as_deref() == Some("c1") && a.status == "done")
    })
    .await;
    eventually("the late events are saved for replay", || w.app.lock_count() == 0).await;
    assert_eq!(w.http.get(w.url("/health")).send().await.unwrap().status(), 200);
    assert!(screen.pong_within(Duration::from_millis(500)).await);
}

#[tokio::test(flavor = "multi_thread")]
async fn loading_a_worlds_life_seeds_its_garden_and_chores_in_one_commit() {
    let w = start_with(Rules {
        life_tick_ms: 3_600_000,
        ..quick()
    })
    .await;
    let (fake, c) = w.profile("ev").await;
    let key = fake.key("k1", Some("p1"));
    let (_cookie, world) = w.signed_in(c, &key).await;
    w.app.life_ensure(world);
    w.app.body.guard().remove(&world);
    {
        let db = w.app.db();
        db.execute("DELETE FROM plants WHERE world_id = ?1", [world]).unwrap();
        db.execute("DELETE FROM chores WHERE world_id = ?1", [world]).unwrap();
    }
    // The hook sits on the app's one connection, so it also sees other threads committing in this window (the
    // sign-in's profile refresh saved the profile here on a 2-CPU runner); only the commits life_ensure makes, on
    // this thread, are its own.
    let commits = Arc::new(std::sync::atomic::AtomicUsize::new(0));
    let counted = Arc::clone(&commits);
    let here = std::thread::current().id();
    w.app.db().commit_hook(Some(move || {
        if std::thread::current().id() == here {
            counted.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        }
        false
    }));
    w.app.life_ensure(world);
    w.app.db().commit_hook(None::<fn() -> bool>);
    let planted: i64 = w
        .app
        .db()
        .query_row("SELECT count(*) FROM plants WHERE world_id = ?1", [world], |r| r.get(0))
        .unwrap();
    assert!(planted > 0, "the garden is seeded");
    assert_eq!(
        commits.load(std::sync::atomic::Ordering::SeqCst),
        1,
        "the seeds are one commit, so a slow disk holds the database once"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn health_answers_within_its_budget_while_life_is_saved_on_a_slow_disk() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    let key = fake.key("k1", Some("p1"));
    let (_cookie, world) = w.signed_in(c, &key).await;
    let commit_ms = w.app.rules.health_db_ms / 4;
    w.app.db().commit_hook(Some(move || {
        std::thread::sleep(Duration::from_millis(commit_ms));
        false
    }));
    let writes: Vec<crate::body::life::LifeWrite> = (0..4)
        .map(|i| crate::body::life::LifeWrite::Needs {
            values: [0.5; crate::needs::COUNT],
            at: i,
            frozen: 0,
        })
        .collect();
    let app = Arc::clone(&w.app);
    let saving = std::thread::spawn(move || app.life_apply(world, writes));
    tokio::time::sleep(Duration::from_millis(commit_ms / 2)).await;
    let started = std::time::Instant::now();
    let health = w.http.get(w.url("/health")).send().await.unwrap();
    let took = started.elapsed();
    tokio::task::spawn_blocking(move || saving.join().unwrap()).await.unwrap();
    w.app.db().commit_hook(None::<fn() -> bool>);
    assert_eq!(
        health.status(),
        200,
        "the life writes are one commit, so the database is free in time ({took:?})"
    );
    let stored: i64 = w
        .app
        .db()
        .query_row("SELECT count(*) FROM needs WHERE world_id = ?1 AND updated_at = 3", [world], |r| r.get(0))
        .unwrap();
    assert_eq!(stored as usize, crate::needs::COUNT, "every need is saved");
}
