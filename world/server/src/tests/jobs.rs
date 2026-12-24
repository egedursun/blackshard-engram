use serde_json::{json, Value};

use super::answered;
use crate::hooks::{caller_job, tools, EVENTS, INFO};
use crate::protocol::{Body, JobKind};
use crate::rules::RULES;
use crate::store;
use crate::testkit::{eventually, of_type, quick, start, start_with, Fake};

#[tokio::test(flavor = "multi_thread")]
async fn a_job_whose_person_is_unknown_appears_nowhere_and_runs_at_once_without_a_note() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    let k1 = fake.key("k1", Some("p1"));
    let (cookie, w1) = w.signed_in(c, &k1).await;
    let mut s = w.screen(&cookie).await;
    answered(&mut s, "tanış").await;
    for owner in [
        Fake::owner("stranger", None),
        Fake::owner("stranger", Some("p9")),
        json!({ "type": "person", "name": "Adsız" }),
        json!({ "type": "profile", "name": "Ege" }),
    ] {
        let job = Fake::job("chat", owner.clone());
        assert_eq!(fake.job_start(&job).await.unwrap(), json!({ "note": "" }), "{owner}");
        assert_eq!(fake.tool_start(&job, "c", "web_search", json!({})).await.unwrap(), json!({ "decision": "run" }));
        fake.job_end(&job, "done", "").await.unwrap();
        assert!(w.jobs(w1).iter().all(|j| j.blackshard_job_id.as_deref() != job["id"].as_str()));
    }
    assert!(w.activity(w1).is_empty());
    let total: i64 = w.app.db().query_row("SELECT count(*) FROM jobs", [], |r| r.get(0)).unwrap();
    assert_eq!(total, 1);
    assert!(w.logs.all().contains("job_nowhere"));
}

#[tokio::test(flavor = "multi_thread")]
async fn blackshards_own_wake_follows_the_app_chat_rule_and_a_wake_with_no_world_is_logged_once() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    let k1 = fake.key("k1", Some("p1"));
    let (cookie, w1) = w.signed_in(c, &k1).await;
    let mut s = w.screen(&cookie).await;
    answered(&mut s, "tanış").await;
    eventually("the person is learned", || w.world(w1).unwrap().person_id.as_deref() == Some("p1")).await;
    let wake = Fake::job("wake", json!({ "type": "profile", "name": "Ege" }));
    assert_eq!(fake.job_start(&wake).await.unwrap(), json!({ "note": "" }));
    assert_eq!(
        fake.tool_start(&wake, "c1", "web_search", json!({})).await.unwrap(),
        json!({ "decision": "run" })
    );
    fake.job_end(&wake, "done", "").await.unwrap();
    let nowhere: Vec<String> = w.logs.all().lines().filter(|l| l.contains("\"job_nowhere\"")).map(str::to_string).collect();
    assert_eq!(nowhere.len(), 1, "one line per job, not one per hook event: {nowhere:?}");
    assert!(
        nowhere[0].contains("\"blackshard_wake\"") && nowhere[0].contains("\"profile\""),
        "{}",
        nowhere[0]
    );
    assert!(w.jobs(w1).iter().all(|j| j.kind != JobKind::BlackshardWake));
    store::set_show_app_chats(&w.app.db(), w1, true).unwrap();
    let shown = Fake::job("wake", json!({ "type": "profile", "name": "Ege" }));
    fake.job_start(&shown).await.unwrap();
    fake.job_end(&shown, "done", "").await.unwrap();
    let landed = w
        .jobs(w1)
        .into_iter()
        .find(|j| j.blackshard_job_id.as_deref() == shown["id"].as_str())
        .expect("the wake lands in the world that shows BlackShard chats");
    assert_eq!((landed.kind, landed.embodied), (JobKind::BlackshardWake, Body::None));
    let keyed = Fake::job("wake", Fake::owner("k1", Some("p1")));
    fake.job_start(&keyed).await.unwrap();
    assert!(
        w.jobs(w1).iter().any(|j| j.blackshard_job_id.as_deref() == keyed["id"].as_str()),
        "a wake owned by a key goes to that person's world"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_tool_start_from_an_unknown_job_creates_the_job_and_a_job_end_closes_its_open_tools() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    let k1 = fake.key("k1", Some("p1"));
    let (cookie, w1) = w.signed_in(c, &k1).await;
    let mut s = w.screen(&cookie).await;
    answered(&mut s, "tanış").await;
    let job = Fake::job("trigger", Fake::owner("k1", Some("p1")));
    fake.tool_start(&job, "first", "web_search", json!({ "query": "a" })).await.unwrap();
    fake.tool_start(&job, "second", "shell_run", json!({ "command": "ls" })).await.unwrap();
    fake.approval(&job, "second", "shell_run", "waiting").await.unwrap();
    fake.tool_end(&job, "first", "web_search", "done", "bulundu").await.unwrap();
    let row = w.jobs(w1).into_iter().find(|j| j.blackshard_job_id.as_deref() == job["id"].as_str()).unwrap();
    assert_eq!((row.kind, row.embodied, row.status.as_str()), (JobKind::Trigger, Body::Agent, "running"));
    fake.job_end(&job, "step_limit", "").await.unwrap();
    let ended = store::job(&w.app.db(), &row.id).unwrap().unwrap();
    assert_eq!((ended.status.as_str(), ended.embodied), ("step_limit", Body::None));
    let tools: Vec<(String, String)> = w.activity(w1).into_iter().map(|a| (a.call_id.unwrap(), a.status)).collect();
    assert_eq!(
        tools,
        vec![("first".to_string(), "done".to_string()), ("second".to_string(), "cancelled".to_string())]
    );
    fake.tool_end(&job, "second", "shell_run", "done", "geç geldi").await.unwrap();
    let late = w.activity(w1).into_iter().find(|a| a.call_id.as_deref() == Some("second")).unwrap();
    assert_eq!(
        (late.status.as_str(), late.result.as_deref()),
        ("done", Some("geç geldi")),
        "a late tool end is written to its own record"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn blackshard_chats_show_in_one_world_per_connection_and_only_then_take_the_body() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    let k1 = fake.key("k1", Some("p1"));
    let k2 = fake.key("k2", Some("p2"));
    let (cookie1, w1) = w.signed_in(c, &k1).await;
    let (cookie2, w2) = w.signed_in(c, &k2).await;
    let mut s1 = w.screen(&cookie1).await;
    answered(&mut s1, "bir").await;
    let mut s2 = w.screen(&cookie2).await;
    answered(&mut s2, "iki").await;
    let person_chat = Fake::job("chat", json!({ "type": "person", "person_id": "p1", "name": "Ada" }));
    fake.job_start(&person_chat).await.unwrap();
    let row = w
        .jobs(w1)
        .into_iter()
        .find(|j| j.blackshard_job_id.as_deref() == person_chat["id"].as_str())
        .unwrap();
    assert_eq!(
        (row.kind, row.embodied),
        (JobKind::AppChat, Body::None),
        "an app chat has no body while the setting is off"
    );
    let profile_chat = Fake::job("chat", json!({ "type": "profile", "name": "Ege" }));
    fake.job_start(&profile_chat).await.unwrap();
    assert!(w
        .jobs(w1)
        .iter()
        .chain(w.jobs(w2).iter())
        .all(|j| j.blackshard_job_id.as_deref() != profile_chat["id"].as_str()));
    let patch = |cookie: String, on: bool| {
        let request = w
            .http
            .patch(w.url("/api/settings"))
            .header("cookie", format!("engram_world={cookie}"))
            .json(&json!({ "show_app_chats": on }));
        async move { request.send().await.unwrap() }
    };
    let on = patch(cookie1.clone(), true).await;
    assert_eq!(on.status(), 200);
    assert_eq!(on.json::<Value>().await.unwrap()["show_app_chats"], json!(true));
    let taken = patch(cookie2.clone(), true).await;
    assert_eq!(taken.status(), 409);
    assert_eq!(taken.json::<Value>().await.unwrap()["error"]["code"], "app_chats_taken");
    let owner_chat = Fake::job("chat", json!({ "type": "profile", "name": "Ege" }));
    fake.job_start(&owner_chat).await.unwrap();
    let shown = w
        .jobs(w1)
        .into_iter()
        .find(|j| j.blackshard_job_id.as_deref() == owner_chat["id"].as_str())
        .unwrap();
    assert_eq!((shown.kind, shown.embodied), (JobKind::AppChat, Body::Agent));
    let owner_wake = Fake::job("wake", json!({ "type": "profile", "name": "Ege" }));
    fake.job_start(&owner_wake).await.unwrap();
    let wake = w
        .jobs(w1)
        .into_iter()
        .find(|j| j.blackshard_job_id.as_deref() == owner_wake["id"].as_str())
        .unwrap();
    assert_eq!((wake.kind, wake.embodied), (JobKind::BlackshardWake, Body::None));
    assert_eq!(patch(cookie1, false).await.status(), 200);
    assert_eq!(patch(cookie2, true).await.status(), 200, "the setting moves once it is turned off");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_chat_answered_401_drops_the_key_and_closes_the_world() {
    let w = start_with(crate::rules::Rules {
        liveness_every_ms: 60_000,
        liveness_dead_ms: 180_000,
        ..quick()
    })
    .await;
    let (fake, c) = w.profile("ev").await;
    let k1 = fake.key("k1", Some("p1"));
    let (cookie, w1) = w.signed_in(c, &k1).await;
    let mut s = w.screen(&cookie).await;
    s.until("snapshot", of_type("snapshot")).await;
    fake.revoke("k1");
    s.say(json!({ "type": "send", "text": "geçersiz" })).await;
    s.until("the dropped key", |v| {
        v["event"]["type"] == "world_state" && v["event"]["reason"]["code"] == "key_other_profile"
    })
    .await;
    assert!(s.closes().await);
    eventually("the world closes", || !w.app.is_open(w1)).await;
    eventually("the answer fails", || {
        store::messages(&w.app.db(), 1).unwrap().last().unwrap().status == crate::protocol::MessageStatus::Error
    })
    .await;
    eventually("the job is closed", || w.jobs(w1).iter().all(|j| j.status != "running")).await;
    let key = store::key_by_hash(&w.app.db(), c, &crate::vault::digest(&k1)).unwrap().unwrap();
    assert!(key.invalid_at.is_some());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_person_with_no_valid_key_left_gets_no_new_records() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    let k1 = fake.key("k1", Some("p1"));
    let (cookie, w1) = w.signed_in(c, &k1).await;
    let mut s = w.screen(&cookie).await;
    answered(&mut s, "tanış").await;
    eventually("the person is learned", || w.world(w1).unwrap().person_id.as_deref() == Some("p1")).await;
    let key = store::key_by_hash(&w.app.db(), c, &crate::vault::digest(&k1)).unwrap().unwrap();
    w.app.invalidate_key(key.id);
    let (jobs, rows) = (w.jobs(w1).len(), w.activity(w1).len());
    for owner in [Fake::owner("k1", Some("p1")), Fake::owner("k1", None)] {
        let later = Fake::job("trigger", owner);
        assert_eq!(fake.job_start(&later).await.unwrap(), json!({ "note": "" }));
        assert_eq!(
            fake.tool_start(&later, "after", "web_search", json!({})).await.unwrap(),
            json!({ "decision": "run" })
        );
        fake.job_end(&later, "done", "").await.unwrap();
    }
    assert_eq!((w.jobs(w1).len(), w.activity(w1).len()), (jobs, rows), "the world's records stop");
    assert!(w.logs.all().contains("job_keyless"));
}

#[tokio::test(flavor = "multi_thread")]
async fn the_hook_tools_follow_the_contract_and_other_tools_find_the_job_in_meta() {
    let listed = tools();
    let names: Vec<&str> = listed.iter().map(|t| t.name.as_ref()).collect();
    assert_eq!(names, [INFO].into_iter().chain(EVENTS).collect::<Vec<_>>());
    for tool in &listed[1..] {
        let required: Vec<&str> = tool.input_schema["required"].as_array().unwrap().iter().filter_map(Value::as_str).collect();
        assert!(["event_id", "at", "job"].iter().all(|r| required.contains(r)), "{}", tool.name);
    }
    let end = listed.iter().find(|t| t.name == "hook_job_end").unwrap();
    assert_eq!(
        end.input_schema["properties"]["status"]["enum"],
        json!(["done", "silent", "stopped", "error", "step_limit"])
    );
    let job = Fake::job("chat", Fake::owner("k1", Some("p1")));
    assert_eq!(caller_job(Some(&json!({ "blackshard/job": job }))).unwrap().id, job["id"].as_str().unwrap());
    assert!(caller_job(Some(&json!({}))).is_none());
    let w = start().await;
    let (fake, _) = w.profile("ev").await;
    let answer = fake.ordinary("live", json!({ "stop": true }), Some(&job)).await.unwrap();
    assert_eq!(answer.is_error, Some(true));
    assert!(fake.calls().is_empty(), "ordinary tools send no hook events");
    assert!(w.logs.all().contains(job["id"].as_str().unwrap()), "{}", w.logs.all());
    assert_eq!(RULES.hook_protocol, 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn keys_are_sealed_at_rest_and_neither_keys_inputs_nor_results_reach_the_log() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    let k1 = fake.key("k1", Some("p1"));
    let (cookie, w1) = w.signed_in(c, &k1).await;
    let mut s = w.screen(&cookie).await;
    fake.turn(crate::testkit::Turn {
        answer: "gizli cevap metni".into(),
        tools: vec![crate::testkit::FakeTool {
            name: "life_save".into(),
            input: json!({ "text": "gizli girdi metni" }),
            result: "gizli sonuç metni".into(),
        }],
        ..Default::default()
    });
    answered(&mut s, "gizli soru metni").await;
    eventually("the tool is recorded", || w.activity(w1).iter().any(|a| a.status == "done")).await;
    let record = &w.activity(w1)[0];
    assert_eq!(record.result.as_deref(), Some("gizli sonuç metni"));
    let stored: Vec<u8> = w.app.db().query_row("SELECT api_key FROM world_keys", [], |r| r.get(0)).unwrap();
    assert!(!stored.windows(k1.len()).any(|win| win == k1.as_bytes()));
    assert_eq!(w.app.key_of(1).as_deref(), Some(k1.as_str()));
    let raw: Vec<u8> = w.app.db().query_row("SELECT input FROM activity_log", [], |r| r.get(0)).unwrap();
    assert_eq!(crate::db::unpack(&raw), json!({ "text": "gizli girdi metni" }).to_string());
    let logs = w.logs.all();
    assert!(!logs.is_empty());
    for secret in [k1.as_str(), "gizli girdi", "gizli sonuç", "gizli cevap", "gizli soru", "Bearer"] {
        assert!(!logs.contains(secret), "{secret} reached the log");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_waiting_approval_is_listed_for_its_world_even_with_no_screen_open() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    let k1 = fake.key("k1", Some("p1"));
    let (cookie, w1) = w.signed_in(c, &k1).await;
    let mut s = w.screen(&cookie).await;
    answered(&mut s, "tanış").await;
    drop(s);
    let job = Fake::job("trigger", Fake::owner("k1", Some("p1")));
    fake.tool_start(&job, "second", "shell_run", json!({ "command": "ls" })).await.unwrap();
    fake.approval(&job, "second", "shell_run", "waiting").await.unwrap();
    let waiting = w.app.waiting_approvals(w1);
    assert_eq!(waiting.len(), 1);
    assert_eq!(
        (waiting[0].tool.as_str(), waiting[0].call_id.as_deref(), waiting[0].world_id),
        ("shell_run", Some("second"), w1)
    );
    assert!(w.app.waiting_approvals(w1 + 1000).is_empty());
    fake.approval(&job, "second", "shell_run", "allowed").await.unwrap();
    assert!(w.app.waiting_approvals(w1).is_empty());
    fake.approval(&job, "second", "shell_run", "waiting").await.unwrap();
    assert_eq!(w.app.waiting_approvals(w1).len(), 1);
    fake.job_end(&job, "done", "").await.unwrap();
    assert!(w.app.waiting_approvals(w1).is_empty(), "an ended job leaves nothing waiting");
}
