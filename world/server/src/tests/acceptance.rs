use std::sync::Arc;

use serde_json::{json, Value};
use tokio::sync::Notify;

use super::answered;
use crate::hooks::{JOB_START, TOOL_START};
use crate::protocol::{Body, JobKind};
use crate::store;
use crate::testkit::fake::event;
use crate::testkit::{eventually, of_type, start, Fake, FakeTool, Turn};

fn initialize() -> Value {
    json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": { "protocolVersion": "2025-03-26", "capabilities": {}, "clientInfo": { "name": "probe", "version": "1" } } })
}

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_22_a_wrong_mcp_header_gets_401() {
    let w = start().await;
    let (fake, _, token) = w.unhooked("ev").await;
    for header in [
        None,
        Some("Bearer wrong".to_string()),
        Some(format!("Bearer {token}x")),
        Some(token.clone()),
        Some(format!("Basic {token}")),
    ] {
        let mut request = w.http.post(w.mcp()).header("accept", "application/json, text/event-stream").json(&initialize());
        if let Some(header) = &header {
            request = request.header("authorization", header);
        }
        let response = request.send().await.unwrap();
        assert_eq!(response.status(), 401, "{header:?}");
        assert!(response.headers().get("www-authenticate").is_none(), "a plain 401 with no OAuth challenge");
        let body: Value = response.json().await.unwrap();
        assert_eq!(body["error"]["code"], "mcp_unauthorized");
        assert!(!body["error"]["tr"].as_str().unwrap().is_empty() && !body["error"]["en"].as_str().unwrap().is_empty());
    }
    assert!(fake.connect(&w.mcp(), "wrong").await.is_err());
    let right = w
        .http
        .post(w.mcp())
        .header("accept", "application/json, text/event-stream")
        .header("authorization", format!("Bearer {token}"))
        .json(&initialize())
        .send()
        .await
        .unwrap();
    assert_eq!(right.status(), 200);
    assert_eq!(fake.connect(&w.mcp(), &token).await.unwrap(), 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_22_one_persons_key_cannot_open_anothers_world() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    let k1 = fake.key("k1", Some("p1"));
    let k2 = fake.key("k2", Some("p2"));
    let (cookie1, w1) = w.signed_in(c, &k1).await;
    let (cookie2, w2) = w.signed_in(c, &k2).await;
    assert_ne!(w1, w2);
    let mut s1 = w.screen(&cookie1).await;
    let mut s2 = w.screen(&cookie2).await;
    assert_eq!(s1.until("snapshot", of_type("snapshot")).await["event"]["world"]["world_id"], w1);
    assert_eq!(s2.until("snapshot", of_type("snapshot")).await["event"]["world"]["world_id"], w2);
    assert_eq!(answered(&mut s1, "birinci kişi").await["event"]["status"], "done");
    assert_eq!(answered(&mut s2, "ikinci kişi").await["event"]["status"], "done");
    eventually("both persons are known", || {
        w.world(w1).unwrap().person_id.as_deref() == Some("p1") && w.world(w2).unwrap().person_id.as_deref() == Some("p2")
    })
    .await;
    let app_chat = Fake::job("chat", json!({ "type": "person", "person_id": "p2", "name": "Ada" }));
    fake.job_start(&app_chat).await.unwrap();
    fake.tool_start(&app_chat, "c-p2", "web_search", json!({ "query": "p2" })).await.unwrap();
    assert!(w.activity(w1).is_empty());
    assert_eq!(w.activity(w2).len(), 1);
    assert!(w.jobs(w1).iter().all(|j| j.blackshard_job_id.as_deref() != app_chat["id"].as_str()));
    let (_, again) = w.signed_in(c, &k1).await;
    assert_eq!(again, w1, "a key always opens its own person's world");
    assert!(w.screen_from("forged", None).await.is_err());
    let settings = w.http.get(w.url("/api/settings")).header("cookie", "engram_world=forged").send().await.unwrap();
    assert_eq!(settings.status(), 401);
    let seen_worlds: Vec<Value> = s1
        .seen
        .iter()
        .filter_map(|v| v["event"]["world"]["world_id"].as_i64().or(v["event"]["world_id"].as_i64()).map(Value::from))
        .collect();
    assert!(seen_worlds.iter().all(|id| *id == json!(w1)), "{seen_worlds:?}");
}

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_22_a_revoked_key_cannot_open_a_world() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    let k1 = fake.key("k1", Some("p1"));
    let (cookie, w1) = w.signed_in(c, &k1).await;
    let mut s = w.screen(&cookie).await;
    assert_eq!(answered(&mut s, "iptal öncesi").await["event"]["status"], "done");
    fake.revoke("k1");
    tokio::time::sleep(std::time::Duration::from_millis(crate::testkit::quick().liveness_every_ms * 3)).await;
    assert!(w.app.session(&cookie).is_some(), "the liveness probe asks with no key, so it never drops one");
    s.say(json!({ "type": "send", "text": "iptal sonrası" })).await;
    s.until("the key is dropped", |v| {
        v["event"]["type"] == "world_state" && v["event"]["reason"]["code"] == "key_other_profile"
    })
    .await;
    assert!(s.closes().await);
    assert!(w.app.session(&cookie).is_none());
    let login = w.login(c, &k1).await;
    assert_eq!(login.status, 401);
    assert!(login.cookie.is_none());
    assert_eq!(
        login.body["error"]["code"], "key_other_profile",
        "with no other key to prove the address, a revoke and a port swap look the same and both are named"
    );
    let settings = w
        .http
        .get(w.url("/api/settings"))
        .header("cookie", format!("engram_world={cookie}"))
        .send()
        .await
        .unwrap();
    assert_eq!(settings.status(), 401);
    assert!(w.screen_from(&cookie, None).await.is_err());
    let state = w.app.world_state(w1);
    assert!(!state.open);
    assert_eq!(state.reason.unwrap().code, crate::text::Code::WorldClosedNoKey);
}

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_22_a_new_key_for_the_same_person_moves_to_the_same_world_after_the_first_message() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    let k1 = fake.key("k1", Some("p1"));
    let (cookie1, w1) = w.signed_in(c, &k1).await;
    let mut s1 = w.screen(&cookie1).await;
    answered(&mut s1, "eski anahtar").await;
    eventually("the person is learned", || w.world(w1).unwrap().person_id.as_deref() == Some("p1")).await;
    let k2 = fake.key("k2", Some("p1"));
    let (cookie2, w2) = w.signed_in(c, &k2).await;
    assert_ne!(w2, w1, "the person of a new key is not known before its first job");
    let mut s2 = w.screen(&cookie2).await;
    assert_eq!(s2.until("first snapshot", of_type("snapshot")).await["event"]["world"]["world_id"], w2);
    let done = answered(&mut s2, "yeni anahtar").await;
    assert_eq!(done["event"]["status"], "done");
    let snapshots: Vec<i64> = s2
        .seen
        .iter()
        .filter(|v| v["event"]["type"] == "snapshot")
        .filter_map(|v| v["event"]["world"]["world_id"].as_i64())
        .collect();
    assert_eq!(snapshots, vec![w2, w1], "the screen switches to the person's world");
    assert_eq!(w.session_world(&cookie2), Some(w1));
    assert!(w.world(w2).is_none(), "the empty world of the new key is gone");
    let conversation = done["event"]["conversation_id"].as_i64().unwrap();
    assert_eq!(store::conversation(&w.app.db(), conversation).unwrap().unwrap().0, w1);
    s1.until("the moved answer reaches the old screen too", |v| {
        v["event"]["type"] == "message" && v["event"]["conversation_id"] == conversation && v["event"]["status"] == "done"
    })
    .await;
    assert_eq!(w.jobs(w1).iter().filter(|j| j.kind == JobKind::Chat).count(), 2);
    let (_, again) = w.signed_in(c, &k2).await;
    assert_eq!(again, w1);
}

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_23_the_same_event_id_twice_runs_the_tool_once_and_repeats_the_first_answer() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    let k1 = fake.key("k1", Some("p1"));
    let (cookie, w1) = w.signed_in(c, &k1).await;
    let mut s = w.screen(&cookie).await;
    answered(&mut s, "ilk mesaj").await;
    let job = Fake::job("chat", Fake::owner("k1", Some("p1")));
    let start_event = event(&job, json!({}));
    let first_start = fake.send(JOB_START, start_event.clone()).await.unwrap();
    assert_eq!(fake.send(JOB_START, start_event).await.unwrap(), first_start);
    let tool = event(&job, json!({ "tool": { "call_id": "c1", "name": "web_search", "input": { "query": "hava" } } }));
    let first = fake.send(TOOL_START, tool.clone()).await.unwrap();
    assert_eq!(first, json!({ "decision": "run" }));
    let second = fake.send(TOOL_START, tool.clone()).await.unwrap();
    let (third, fourth) = tokio::join!(fake.send(TOOL_START, tool.clone()), fake.send(TOOL_START, tool.clone()));
    assert_eq!(second, first);
    assert_eq!(third.unwrap(), first);
    assert_eq!(fourth.unwrap(), first);
    assert_eq!(w.activity(w1).iter().filter(|a| a.call_id.as_deref() == Some("c1")).count(), 1);
    assert_eq!(w.jobs(w1).iter().filter(|j| j.blackshard_job_id.as_deref() == job["id"].as_str()).count(), 1);
    assert!(w.logs.all().contains("hook_repeat"), "{}", w.logs.all());
    let remembered = event(&job, json!({ "tool": { "call_id": "c2", "name": "web_search", "input": {} } }));
    let id = remembered["event_id"].as_str().unwrap();
    store::save_event(
        &w.app.db(),
        id,
        c,
        TOOL_START,
        &json!({ "decision": "deny", "reason": "ilk cevap" }).to_string(),
    )
    .unwrap();
    assert_eq!(
        fake.send(TOOL_START, remembered.clone()).await.unwrap(),
        json!({ "decision": "deny", "reason": "ilk cevap" }),
        "the first answer is repeated, not worked out again"
    );
    assert!(w.activity(w1).iter().all(|a| a.call_id.as_deref() != Some("c2")));
    w.app
        .db()
        .execute(
            "UPDATE hook_events SET received_at = received_at - ?1 WHERE event_id = ?2",
            rusqlite::params![w.app.rules.hook_events_keep_ms + 1000, id],
        )
        .unwrap();
    assert_eq!(w.app.prune_events(), 1);
    assert!(store::event_answer(&w.app.db(), c, id).unwrap().is_none());
    assert!(
        store::event_answer(&w.app.db(), c, tool["event_id"].as_str().unwrap()).unwrap().is_some(),
        "events younger than a day are kept"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn the_same_event_id_from_two_connections_is_two_events_and_no_event_lock_is_left_behind() {
    let w = start().await;
    let mut worlds = Vec::new();
    for name in ["ev", "iş"] {
        let (fake, c) = w.profile(name).await;
        let key = fake.key("k1", Some("p1"));
        let (cookie, world) = w.signed_in(c, &key).await;
        let mut s = w.screen(&cookie).await;
        answered(&mut s, "tanış").await;
        eventually("the person is learned", || w.world(world).unwrap().person_id.as_deref() == Some("p1")).await;
        worlds.push((fake, c, world));
    }
    let mut jobs = Vec::new();
    for (fake, _, _) in &worlds {
        let job = Fake::job("trigger", Fake::owner("k1", Some("p1")));
        let mut start_event = event(&job, json!({}));
        start_event["event_id"] = json!("same-event");
        fake.send(JOB_START, start_event.clone()).await.unwrap();
        fake.send(JOB_START, start_event).await.unwrap();
        jobs.push(job);
    }
    for ((_, c, world), job) in worlds.iter().zip(&jobs) {
        let found = store::job_by_blackshard(&w.app.db(), *c, job["id"].as_str().unwrap()).unwrap();
        assert_eq!(found.map(|j| j.world_id), Some(*world), "each connection's event is its own");
        assert!(store::event_answer(&w.app.db(), *c, "same-event").unwrap().is_some());
    }
    assert!(w.logs.all().matches("hook_repeat").count() >= 2);
    assert_eq!(w.app.lock_count(), 0, "repeats free their lock");
    w.app.db().execute_batch("DROP TABLE hook_events").unwrap();
    let (fake, _, _) = &worlds[0];
    assert!(fake.send(JOB_START, event(&jobs[0], json!({}))).await.is_err());
    assert_eq!(w.app.lock_count(), 0, "an event that fails frees its lock too");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_retry_waiting_on_a_failed_event_keeps_the_lock_so_a_third_copy_waits_its_turn() {
    let w = start().await;
    let key = "1:retried";
    let first = w.app.event_lock(key).lock_owned().await;
    let app = Arc::clone(&w.app);
    let retry = tokio::spawn(async move { app.event_lock(key).lock_owned().await });
    eventually("the retry waits on the lock", || Arc::strong_count(&w.app.event_lock(key)) == 4).await;
    drop(first);
    w.app.forget_lock(key);
    let second = retry.await.unwrap();
    assert_eq!(w.app.lock_count(), 1, "the failed first attempt leaves the lock to the waiting retry");
    let third = w.app.event_lock(key);
    assert!(third.try_lock().is_err(), "a third copy waits for the retry instead of running beside it");
    drop(second);
    assert!(third.try_lock().is_ok());
    drop(third);
    w.app.forget_lock(key);
    assert_eq!(w.app.lock_count(), 0, "the last one out frees the lock");
}

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_24_blackshard_without_hooks_shows_the_warning_and_chat_still_works() {
    let w = start().await;
    let (fake, c, _) = w.unhooked("ev").await;
    let k1 = fake.key("k1", Some("p1"));
    let (cookie, w1) = w.signed_in(c, &k1).await;
    let mut s = w.screen(&cookie).await;
    let first = s.until("snapshot", of_type("snapshot")).await;
    assert_eq!(first["event"]["connection"]["hooks"], "unknown");
    let from = s.mark();
    let done = answered(&mut s, "Merhaba?").await;
    assert_eq!(done["event"]["status"], "done");
    assert_eq!(done["event"]["text"], "Merhaba");
    let warning = s
        .until_from(from, "the setup warning", |v| {
            v["event"]["type"] == "connection" && v["event"]["warning"]["code"] == "hooks_setup"
        })
        .await;
    assert_eq!(warning["event"]["hooks"], "setup");
    assert!(!warning["event"]["warning"]["tr"].as_str().unwrap().is_empty());
    eventually("the chat job is closed", || {
        w.jobs(w1).iter().all(|j| j.status == "done" && j.embodied == Body::None)
    })
    .await;
    assert_eq!(w.jobs(w1).len(), 1);
    assert!(w.jobs(w1)[0].blackshard_job_id.is_none());
    assert!(fake.calls().is_empty());
}

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_25_two_profiles_at_once_keep_their_persons_jobs_and_records_apart() {
    let w = start().await;
    let (fa, ca) = w.profile("ev").await;
    let (fb, cb) = w.profile("iş").await;
    let ka = fa.key("k1", Some("p1"));
    let kb = fb.key("k1", Some("p1"));
    let (cookie_a, wa) = w.signed_in(ca, &ka).await;
    let (cookie_b, wb) = w.signed_in(cb, &kb).await;
    assert_ne!(wa, wb);
    let mut sa = w.screen(&cookie_a).await;
    let mut sb = w.screen(&cookie_b).await;
    assert_eq!(sa.until("snapshot", of_type("snapshot")).await["event"]["connection"]["connection_id"], ca);
    assert_eq!(sb.until("snapshot", of_type("snapshot")).await["event"]["connection"]["connection_id"], cb);
    let (da, db) = tokio::join!(answered(&mut sa, "ev profili"), answered(&mut sb, "iş profili"));
    assert_eq!((da["event"]["status"].clone(), db["event"]["status"].clone()), (json!("done"), json!("done")));
    eventually("each profile knows its person", || {
        w.world(wa).unwrap().person_id.as_deref() == Some("p1") && w.world(wb).unwrap().person_id.as_deref() == Some("p1")
    })
    .await;
    for (fake, tag) in [(&fa, "a"), (&fb, "b")] {
        let job = Fake::job("chat", Fake::owner("k1", Some("p1")));
        fake.job_start(&job).await.unwrap();
        fake.tool_start(&job, &format!("call-{tag}"), "web_search", json!({ "query": tag }))
            .await
            .unwrap();
        fake.tool_end(&job, &format!("call-{tag}"), "web_search", "done", tag).await.unwrap();
        fake.job_end(&job, "done", "").await.unwrap();
    }
    let calls = |world| w.activity(world).into_iter().filter_map(|a| a.call_id).collect::<Vec<_>>();
    assert_eq!(calls(wa), vec!["call-a".to_string()]);
    assert_eq!(calls(wb), vec!["call-b".to_string()]);
    let ids_of = |fake: &Fake| {
        fake.calls()
            .iter()
            .filter_map(|(_, payload, _)| payload["job"]["id"].as_str().map(str::to_string))
            .collect::<Vec<_>>()
    };
    let (from_a, from_b) = (ids_of(&fa), ids_of(&fb));
    assert!(w
        .jobs(wa)
        .iter()
        .filter_map(|j| j.blackshard_job_id.clone())
        .all(|id| from_a.contains(&id) && !from_b.contains(&id)));
    assert!(w
        .jobs(wb)
        .iter()
        .filter_map(|j| j.blackshard_job_id.clone())
        .all(|id| from_b.contains(&id) && !from_a.contains(&id)));
    let started = Arc::new(Notify::new());
    let hold = Arc::new(Notify::new());
    fa.turn(Turn {
        answer: "bekledim".into(),
        started: Some(Arc::clone(&started)),
        hold: Some(Arc::clone(&hold)),
        ..Turn::default()
    });
    sa.say(json!({ "type": "send", "text": "tut" })).await;
    started.notified().await;
    let (body, a_job) = fa.chats().last().cloned().unwrap();
    let world_job = body["metadata"]["world_job"].as_str().unwrap().to_string();
    let mut claim = Fake::job("api", Fake::owner("k1", Some("p1")));
    claim["metadata"] = json!({ "world_job": world_job, "world_kind": "chat" });
    fb.job_start(&claim).await.unwrap();
    let claimed = w.jobs(wb).into_iter().find(|j| j.blackshard_job_id.as_deref() == claim["id"].as_str()).unwrap();
    assert_eq!(claimed.kind, JobKind::AppChat, "another profile can't claim this profile's request");
    assert_eq!(
        store::job(&w.app.db(), &world_job).unwrap().unwrap().blackshard_job_id.as_deref(),
        a_job["id"].as_str()
    );
    hold.notify_one();
    sa.until("the held answer", |v| v["event"]["type"] == "message" && v["event"]["text"] == "bekledim")
        .await;
}

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_36_a_robot_or_trigger_with_our_old_world_job_is_not_chat_and_gets_its_own_body_and_priority() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    let k1 = fake.key("k1", Some("p1"));
    let (cookie, w1) = w.signed_in(c, &k1).await;
    let mut s = w.screen(&cookie).await;
    let started = Arc::new(Notify::new());
    let hold = Arc::new(Notify::new());
    fake.turn(Turn {
        answer: "Robotlar çalışıyor".into(),
        started: Some(Arc::clone(&started)),
        hold: Some(Arc::clone(&hold)),
        ..Turn::default()
    });
    s.say(json!({ "type": "send", "text": "araştır" })).await;
    started.notified().await;
    let (body, chat_job) = fake.chats().last().cloned().unwrap();
    let world_job = body["metadata"]["world_job"].as_str().unwrap().to_string();
    assert_eq!(body["metadata"]["world_kind"], "chat");
    let metadata = body["metadata"].clone();
    let helper = json!({
        "id": uuid::Uuid::new_v4().to_string(), "source": "helper", "owner": Fake::owner("k1", Some("p1")), "conversation_id": "work-k1", "metadata": metadata,
        "helper": { "run_id": "r1", "index": 0, "title": "Kaynak tara", "parent_job_id": chat_job["id"] }
    });
    assert_eq!(fake.job_start(&helper).await.unwrap(), json!({ "note": "" }));
    assert_eq!(
        fake.tool_start(&helper, "h1", "web_search", json!({ "query": "kaynak" })).await.unwrap(),
        json!({ "decision": "run" })
    );
    let trigger = json!({ "id": uuid::Uuid::new_v4().to_string(), "source": "trigger", "owner": Fake::owner("k1", Some("p1")), "conversation_id": "work-k1", "metadata": metadata, "trigger": { "id": "t1", "name": "Sabah özeti" } });
    fake.job_start(&trigger).await.unwrap();
    let jobs = w.jobs(w1);
    let find = |id: &Value| jobs.iter().find(|j| j.blackshard_job_id.as_deref() == id.as_str()).cloned().unwrap();
    let chat = jobs.iter().find(|j| j.id == world_job).cloned().unwrap();
    assert_eq!((chat.kind, chat.embodied), (JobKind::Chat, Body::Agent));
    let robot = find(&helper["id"]);
    assert_eq!((robot.kind, robot.embodied), (JobKind::Helper, Body::Robot));
    assert_eq!(robot.parent_job.as_deref(), Some(world_job.as_str()));
    assert_eq!(
        (robot.run_id.as_deref(), robot.helper_index, robot.title.as_deref()),
        (Some("r1"), Some(0), Some("Kaynak tara"))
    );
    let fired = find(&trigger["id"]);
    assert_eq!(
        (fired.kind, fired.embodied),
        (JobKind::Trigger, Body::None),
        "a trigger waits for the chat's body"
    );
    assert_eq!(fired.title.as_deref(), Some("Sabah özeti"));
    assert_eq!(jobs.iter().filter(|j| j.kind == JobKind::Chat).count(), 1);
    let tool = w.activity(w1).into_iter().find(|a| a.call_id.as_deref() == Some("h1")).unwrap();
    assert_eq!((tool.actor.as_str(), tool.source.as_str()), ("robot", "helper"));
    hold.notify_one();
    s.until("the chat answer", |v| {
        v["event"]["type"] == "message" && v["event"]["text"] == "Robotlar çalışıyor"
    })
    .await;
    eventually("the trigger inherits the body", || {
        w.jobs(w1).iter().any(|j| j.id == fired.id && j.embodied == Body::Agent)
    })
    .await;
    fake.job_end(&helper, "done", "rapor").await.unwrap();
    fake.job_end(&trigger, "done", "").await.unwrap();
    eventually("the robot's report is answered and nothing runs", || {
        store::running_jobs(&w.app.db(), w1).unwrap().is_empty()
    })
    .await;
    assert_eq!(store::job(&w.app.db(), &robot.id).unwrap().unwrap().final_text.as_deref(), Some("rapor"));
    let later = json!({ "id": uuid::Uuid::new_v4().to_string(), "source": "trigger", "owner": Fake::owner("k1", Some("p1")), "metadata": metadata, "trigger": { "id": "t1", "name": "Sabah özeti" } });
    fake.job_start(&later).await.unwrap();
    let again = w.jobs(w1).into_iter().find(|j| j.blackshard_job_id.as_deref() == later["id"].as_str()).unwrap();
    assert_eq!((again.kind, again.embodied), (JobKind::Trigger, Body::Agent));
}

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_40_an_answer_streamed_without_hooks_appears_warns_to_reconnect_leaves_nothing_stuck_and_the_next_hook_clears_it() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    let k1 = fake.key("k1", Some("p1"));
    let (cookie, w1) = w.signed_in(c, &k1).await;
    let mut s = w.screen(&cookie).await;
    assert_eq!(s.until("snapshot", of_type("snapshot")).await["event"]["connection"]["hooks"], "linked");
    fake.turn(Turn {
        answer: "Selam".into(),
        silent_hooks: true,
        tools: vec![FakeTool {
            name: "web_search".into(),
            input: json!({}),
            result: "x".into(),
        }],
        ..Turn::default()
    });
    let from = s.mark();
    let done = answered(&mut s, "kancasız").await;
    assert_eq!(
        (done["event"]["status"].clone(), done["event"]["text"].clone()),
        (json!("done"), json!("Selam"))
    );
    let warning = s
        .until_from(from, "the reconnect warning", |v| {
            v["event"]["type"] == "connection" && v["event"]["warning"]["code"] == "hooks_reconnect"
        })
        .await;
    assert_eq!(warning["event"]["hooks"], "reconnect");
    eventually("the job is closed", || w.jobs(w1).iter().all(|j| j.status != "running")).await;
    assert!(w.jobs(w1).iter().all(|j| j.embodied == Body::None));
    assert!(store::running_jobs(&w.app.db(), w1).unwrap().is_empty());
    assert!(w.activity(w1).is_empty());
    assert_eq!(fake.ran(), 1, "the tool still ran in BlackShard");
    let warned_at = warning["seq"].as_u64().unwrap();
    let linking = s.mark();
    assert_eq!(answered(&mut s, "kancalı").await["event"]["status"], "done");
    s.until_from(linking, "the warning to clear", |v| {
        v["event"]["type"] == "connection" && v["event"]["warning"].is_null() && v["event"]["hooks"] == "linked" && v["seq"].as_u64().unwrap() > warned_at
    })
    .await;
    assert!(w.app.connection_view(c).warning.is_none());
}
