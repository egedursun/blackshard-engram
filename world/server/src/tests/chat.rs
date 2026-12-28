use std::sync::Arc;
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use tokio::sync::Notify;

use super::body::{owner, paced, scene, Scene};
use crate::protocol::{Body, JobKind, MessageStatus, SpeakerSource};
use crate::rules::{Rules, AGENT};
use crate::store;
use crate::testkit::{eventually, Fail, Fake, FakeFile, FakeTool, Screen, TestWorld, Turn, WAIT};
use crate::text::Code;

fn rules(pace: u64) -> Rules {
    Rules {
        unavailable_retry_ms: [60, 120, 180],
        stop_wait_ms: 400,
        job_end_wait_ms: 1_500,
        retry_after_default_ms: 100,
        ..paced(pace)
    }
}

async fn later(s: &mut Screen, from: usize, what: &str, check: impl Fn(&Value) -> bool) -> Value {
    if let Some(found) = s.seen.iter().skip(from).find(|v| check(v)).cloned() {
        return found;
    }
    let deadline = tokio::time::Instant::now() + crate::testkit::LONG;
    loop {
        match s.next_before(deadline).await {
            Some(v) if check(&v) => return v,
            Some(_) => {}
            None => panic!("the screen went quiet before {what}; saw {:#?}", &s.seen[from.min(s.seen.len())..]),
        }
    }
}

fn agent_message(v: &Value) -> bool {
    v["event"]["type"] == "message" && v["event"]["role"] == "agent"
}

fn settled(v: &Value) -> bool {
    agent_message(v) && v["event"]["status"] != "streaming" && v["event"]["status"] != "queued"
}

async fn say(s: &mut Screen, kind: &str, text: &str, conversation: Option<i64>) {
    let mut asked = json!({ "type": kind, "text": text });
    if let Some(c) = conversation {
        asked["conversation_id"] = json!(c);
    }
    s.say(asked).await;
}

async fn ask(sc: &mut Scene, text: &str, conversation: Option<i64>) -> Value {
    let from = sc.s.seen.len();
    say(&mut sc.s, "send", text, conversation).await;
    let person = later(&mut sc.s, from, "the person's message", |v| {
        v["event"]["type"] == "message" && v["event"]["role"] == "person" && v["event"]["text"] == text
    })
    .await;
    let c = person["event"]["conversation_id"].clone();
    later(&mut sc.s, from, "the answer", |v| settled(v) && v["event"]["conversation_id"] == c).await
}

fn last_request(fake: &Fake) -> Value {
    fake.chats().last().cloned().unwrap().0
}

fn turns_of(body: &Value) -> Vec<(String, Value)> {
    body["messages"]
        .as_array()
        .unwrap()
        .iter()
        .map(|m| (m["role"].as_str().unwrap().to_string(), m["content"].clone()))
        .collect()
}

async fn call(w: &TestWorld, cookie: &str, method: reqwest::Method, path: &str, body: Option<Value>) -> (u16, Value) {
    let mut request = w.http.request(method, w.url(path)).header("cookie", format!("engram_world={cookie}"));
    if let Some(body) = body {
        request = request.json(&body);
    }
    let response = request.send().await.unwrap();
    let status = response.status().as_u16();
    (status, response.json().await.unwrap_or(Value::Null))
}

async fn upload(w: &TestWorld, cookie: &str, name: &str, mime: &str, bytes: Vec<u8>) -> (u16, Value) {
    let response = w
        .http
        .post(w.url(&format!("/api/attachments?name={name}")))
        .header("cookie", format!("engram_world={cookie}"))
        .header("content-type", mime)
        .body(bytes)
        .send()
        .await
        .unwrap();
    let status = response.status().as_u16();
    (status, response.json().await.unwrap_or(Value::Null))
}

fn chat_job(sc: &Scene) -> Option<store::JobRow> {
    sc.w.jobs(sc.world).into_iter().find(|j| j.kind == JobKind::Chat && j.status == "running")
}

#[tokio::test(flavor = "multi_thread")]
async fn a_message_sent_while_nothing_answers_is_saved_and_sent_at_once() {
    let mut sc = scene(rules(20)).await;
    let before = sc.fake.chats().len();
    let sent = Instant::now();
    let done = ask(&mut sc, "selam", None).await;
    assert_eq!(done["event"]["status"], "done");
    assert!(sent.elapsed() < WAIT);
    assert_eq!(sc.fake.chats().len(), before + 1);
    let c = done["event"]["conversation_id"].as_i64().unwrap();
    let saved = store::messages(&sc.w.app.db(), c).unwrap();
    assert_eq!(
        saved.iter().map(|m| (m.text.as_str(), m.status)).collect::<Vec<_>>(),
        vec![("selam", MessageStatus::Done), ("Merhaba", MessageStatus::Done)]
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn messages_sent_while_an_answer_is_made_wait_in_line_and_go_one_by_one() {
    let mut sc = scene(rules(20)).await;
    let started = Arc::new(Notify::new());
    let hold = Arc::new(Notify::new());
    sc.fake.turn(Turn {
        answer: "birinci cevap".into(),
        started: Some(started.clone()),
        hold: Some(hold.clone()),
        ..Turn::default()
    });
    sc.fake.turn(Turn {
        answer: "ikinci cevap".into(),
        ..Turn::default()
    });
    sc.fake.turn(Turn {
        answer: "üçüncü cevap".into(),
        ..Turn::default()
    });
    let from = sc.s.seen.len();
    say(&mut sc.s, "send", "bir", None).await;
    started.notified().await;
    let first = later(&mut sc.s, from, "the first message", |v| {
        v["event"]["type"] == "message" && v["event"]["text"] == "bir"
    })
    .await;
    let c = first["event"]["conversation_id"].as_i64().unwrap();
    let asked = sc.fake.chats().len();
    say(&mut sc.s, "send", "iki", Some(c)).await;
    say(&mut sc.s, "send", "üç", None).await;
    let line = later(&mut sc.s, from, "two in line", |v| {
        v["event"]["type"] == "chat_state" && v["event"]["queued"].as_array().unwrap().len() == 2
    })
    .await;
    let queued: Vec<Value> = line["event"]["queued"].as_array().unwrap().iter().map(|m| m["text"].clone()).collect();
    assert_eq!(queued, vec![json!("iki"), json!("üç")]);
    assert!(line["event"]["queued"].as_array().unwrap().iter().all(|m| m["status"] == "queued"));
    assert_eq!(line["event"]["answering"]["conversation_id"], c);
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert_eq!(sc.fake.chats().len(), asked, "nothing more goes while the first answer is made");
    hold.notify_one();
    later(&mut sc.s, from, "the third answer", |v| settled(v) && v["event"]["text"] == "üçüncü cevap").await;
    let chats = sc.fake.chats();
    let lasts: Vec<Value> = chats[asked - 1..]
        .iter()
        .map(|(b, _)| b["messages"].as_array().unwrap().last().unwrap()["content"].clone())
        .collect();
    assert_eq!(lasts, vec![json!("bir"), json!("iki"), json!("üç")]);
    let second = turns_of(&chats[asked].0);
    assert_eq!(
        second,
        vec![
            ("user".to_string(), json!("bir")),
            ("assistant".to_string(), json!("birinci cevap")),
            ("user".to_string(), json!("iki"))
        ],
        "the next one goes only after the answer before it is whole"
    );
    later(&mut sc.s, from, "an empty line", |v| {
        v["event"]["type"] == "chat_state" && v["event"]["queued"].as_array().unwrap().is_empty() && v["event"]["answering"].is_null()
    })
    .await;
}

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_13_send_now_while_walking_closes_the_old_job_within_five_seconds_sends_the_new_message_and_the_old_tool_never_runs() {
    let mut sc = scene(Rules {
        stop_wait_ms: 5_000,
        ..rules(1000)
    })
    .await;
    sc.fake.turn(Turn {
        answer: "eski cevap".into(),
        tools: vec![FakeTool {
            name: "web_search".into(),
            input: json!({ "query": "uzak" }),
            result: "sonuç".into(),
        }],
        ..Turn::default()
    });
    sc.fake.turn(Turn {
        answer: "yeni cevap".into(),
        ..Turn::default()
    });
    let from = sc.s.seen.len();
    say(&mut sc.s, "send", "araştır", None).await;
    later(&mut sc.s, from, "the walk", |v| {
        v["event"]["type"] == "actor_move" && v["event"]["actor"] == AGENT
    })
    .await;
    let old = chat_job(&sc).expect("the old chat job runs");
    assert_eq!(old.embodied, Body::Agent);
    let old_message = sc.s.seen[from..].iter().find(|v| agent_message(v)).cloned().unwrap();
    let stopped = crate::db::now_ms();
    say(&mut sc.s, "send_now", "vazgeç, şunu yap", old.conversation_id).await;
    let done = later(&mut sc.s, from, "the new answer", |v| settled(v) && v["event"]["text"] == "yeni cevap").await;
    assert_eq!(done["event"]["status"], "done");
    eventually("the old job is closed", || {
        store::job(&sc.w.app.db(), &old.id).unwrap().unwrap().status != "running"
    })
    .await;
    let closed = store::job(&sc.w.app.db(), &old.id).unwrap().unwrap();
    assert!(["stopped", "done"].contains(&closed.status.as_str()), "{}", closed.status);
    let closed_after = closed.ended_at.unwrap() - stopped;
    assert!(closed_after < 5_000, "the old job closes {closed_after} ms after send now");
    assert_eq!(sc.fake.ran(), 0, "the old job's tool never runs");
    eventually("the held tool is denied", || sc.fake.answers().iter().any(|(_, a, _)| a["decision"] == "deny")).await;
    let denied = sc.fake.answers().into_iter().find(|(_, a, _)| a["decision"] == "deny").unwrap();
    assert!(denied.1["reason"].as_str().unwrap().contains("Kişi durdurdu"), "{denied:?}");
    let old_id = old_message["event"]["message_id"].clone();
    let old_final = later(&mut sc.s, from, "the old answer settles", |v| settled(v) && v["event"]["message_id"] == old_id).await;
    assert_eq!(old_final["event"]["status"], "partial");
    assert_eq!(old_final["event"]["error"]["error"]["code"], "person_stopped");
    later(&mut sc.s, from, "the stopped pose", |v| {
        v["event"]["type"] == "animation_start" && v["event"]["actor"] == AGENT && v["event"]["animation"] == "stopped"
    })
    .await;
    let sent = turns_of(&last_request(&sc.fake));
    assert_eq!(
        sent,
        vec![("user".to_string(), json!("araştır")), ("user".to_string(), json!("vazgeç, şunu yap"))],
        "an empty partial answer does not go back as a silence"
    );
    let new_job = sc.w.jobs(sc.world).into_iter().rfind(|j| j.kind == JobKind::Chat).unwrap();
    assert_ne!(new_job.id, old.id);
    assert!(sc.w.app.owners(sc.world, "hacker_station").iter().all(Option::is_none));
    let row = sc.w.activity(sc.world).into_iter().find(|a| a.name == "web_search").unwrap();
    assert_ne!(row.status, "done");
}

#[tokio::test(flavor = "multi_thread")]
async fn stop_keeps_the_text_so_far_as_a_partial_answer_that_goes_back_next_time() {
    let mut sc = scene(rules(20)).await;
    let pause = Arc::new(Notify::new());
    sc.fake.turn(Turn {
        answer: "Yarısı burada, yarısı orada".into(),
        pause: Some(pause.clone()),
        ..Turn::default()
    });
    let from = sc.s.seen.len();
    say(&mut sc.s, "send", "anlat", None).await;
    let delta = later(&mut sc.s, from, "the first half", |v| v["event"]["type"] == "chat_delta").await;
    let c = delta["event"]["conversation_id"].as_i64().unwrap();
    s_stop(&mut sc.s, None).await;
    let partial = later(&mut sc.s, from, "the partial answer", settled).await;
    assert_eq!(partial["event"]["status"], "partial");
    assert_eq!(partial["event"]["text"], "Yarısı burada");
    eventually("the job ends", || chat_job(&sc).is_none()).await;
    assert_eq!(sc.fake.gone().len(), 1, "the HTTP connection was closed");
    let again = ask(&mut sc, "devam", Some(c)).await;
    assert_eq!(again["event"]["status"], "done");
    assert_eq!(
        turns_of(&last_request(&sc.fake)),
        vec![
            ("user".to_string(), json!("anlat")),
            ("assistant".to_string(), json!("Yarısı burada")),
            ("user".to_string(), json!("devam"))
        ]
    );
}

async fn patch_life(sc: &Scene, body: Value) {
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

async fn s_stop(s: &mut Screen, conversation: Option<i64>) {
    let mut asked = json!({ "type": "stop" });
    if let Some(c) = conversation {
        asked["conversation_id"] = json!(c);
    }
    s.say(asked).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_stopped_job_that_never_reports_its_end_is_closed_here_after_the_wait_and_its_late_calls_are_denied() {
    let mut sc = scene(rules(20)).await;
    let started = Arc::new(Notify::new());
    let hold = Arc::new(Notify::new());
    sc.fake.turn(Turn {
        answer: "hiç gelmeyecek".into(),
        started: Some(started.clone()),
        hold: Some(hold.clone()),
        ignore_stop: true,
        late_tool: Some(FakeTool {
            name: "web_search".into(),
            input: json!({}),
            result: String::new(),
        }),
        ..Turn::default()
    });
    let from = sc.s.seen.len();
    say(&mut sc.s, "send", "bekle", None).await;
    started.notified().await;
    let job = chat_job(&sc).unwrap();
    let stopped = Instant::now();
    s_stop(&mut sc.s, None).await;
    later(&mut sc.s, from, "the partial", settled).await;
    eventually("the late call is answered", || sc.fake.answers().iter().any(|(c, _, _)| c.starts_with("late-"))).await;
    let late = sc.fake.answers().into_iter().find(|(c, _, _)| c.starts_with("late-")).unwrap();
    assert_eq!(late.1["decision"], "deny");
    assert!(late.1["reason"].as_str().unwrap().contains("Kişi durdurdu"));
    assert_eq!(sc.fake.ran(), 0);
    eventually("the job is closed here", || {
        store::job(&sc.w.app.db(), &job.id).unwrap().unwrap().status == "stopped"
    })
    .await;
    assert!(stopped.elapsed() >= Duration::from_millis(sc.w.app.rules.stop_wait_ms));
    assert!(sc.w.logs.all().contains("chat_closed_here"), "the close is logged before the status shows it");
    assert!(sc.w.logs.all().contains("late_call_denied"));
    let row =
        sc.w.activity(sc.world)
            .into_iter()
            .find(|a| a.call_id.as_deref().is_some_and(|c| c.starts_with("late-")))
            .unwrap();
    assert_eq!(row.status, crate::rules::STOPPED_STEP);
    hold.notify_one();
}

#[tokio::test(flavor = "multi_thread")]
async fn pressing_stop_in_a_world_chat_cuts_and_cancels_its_activities_like_live_stop() {
    let mut sc = scene(rules(20)).await;
    patch_life(&sc, json!({ "leisure": false, "forced_below": 0 })).await;
    let hold = Arc::new(Notify::new());
    sc.fake.turn(Turn {
        answer: "okuyorum".into(),
        tools: vec![
            FakeTool {
                name: crate::living::LIVE.into(),
                input: json!({ "activities": [{ "type": "read" }, { "type": "coffee" }] }),
                result: String::new(),
            },
            FakeTool {
                name: "result_page".into(),
                input: json!({}),
                result: String::new(),
            },
        ],
        holds: vec![(1, hold.clone())],
        ..Turn::default()
    });
    let from = sc.s.seen.len();
    say(&mut sc.s, "send", "kitap oku sonra kahve", None).await;
    let state = |activity: &'static str, statuses: &'static [&'static str]| {
        move |v: &Value| {
            v["event"]["type"] == "activity_state" && v["event"]["activity"] == activity && statuses.contains(&v["event"]["status"].as_str().unwrap_or(""))
        }
    };
    later(&mut sc.s, from, "the reading starts", state("read", &["walking", "running"])).await;
    s_stop(&mut sc.s, None).await;
    let read = later(&mut sc.s, from, "the reading ends", state("read", &["cut", "cancelled", "done"])).await;
    let coffee = later(&mut sc.s, from, "the coffee ends", state("coffee", &["cut", "cancelled", "done", "walking"])).await;
    assert!(["cut", "cancelled"].contains(&read["event"]["status"].as_str().unwrap()), "{read}");
    assert_eq!(
        coffee["event"]["status"], "cancelled",
        "the queued coffee is cancelled, as live stop does: {coffee}"
    );
    hold.notify_one();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_stop_logs_the_step_it_caught_on_the_way_and_a_late_one_the_same() {
    let mut sc = scene(rules(400)).await;
    let started = Arc::new(Notify::new());
    sc.fake.turn(Turn {
        answer: "hiç gelmeyecek".into(),
        started: Some(started.clone()),
        ignore_stop: true,
        tools: vec![FakeTool {
            name: "shell_run".into(),
            input: json!({ "command": "ls" }),
            result: String::new(),
        }],
        late_tool: Some(FakeTool {
            name: "web_search".into(),
            input: json!({}),
            result: String::new(),
        }),
        ..Turn::default()
    });
    let from = sc.s.seen.len();
    say(&mut sc.s, "send", "listele", None).await;
    started.notified().await;
    later(&mut sc.s, from, "the walk to the station", |v| {
        v["event"]["type"] == "actor_move" && v["event"]["actor"] == AGENT
    })
    .await;
    let job = chat_job(&sc).unwrap();
    eventually("the step waits at its walk", || {
        sc.w.activity(sc.world).iter().any(|a| a.name == "shell_run" && a.status == "running")
    })
    .await;
    s_stop(&mut sc.s, None).await;
    eventually("the late call is answered", || sc.fake.answers().iter().any(|(c, _, _)| c.starts_with("late-"))).await;
    let rows: Vec<_> =
        sc.w.activity(sc.world)
            .into_iter()
            .filter(|a| a.job_id.as_deref() == Some(job.id.as_str()))
            .collect();
    let held = rows.iter().find(|a| a.name == "shell_run").unwrap();
    let late = rows.iter().find(|a| a.name == "web_search").unwrap();
    assert_eq!(
        (held.status.as_str(), late.status.as_str()),
        (crate::rules::STOPPED_STEP, crate::rules::STOPPED_STEP),
        "the same Stop logs the same, whenever the step came"
    );
    assert_eq!(late.item.as_deref(), Some("hacker_station"), "the late step names its item as any step does");
    sc.s.until("the stopped step on the screen", |v| {
        v["event"]["type"] == "step" && v["event"]["name"] == "shell_run" && v["event"]["status"] == crate::rules::STOPPED_STEP
    })
    .await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_stopped_jobs_late_call_to_a_world_tool_is_refused_like_a_late_hooked_tool() {
    let mut sc = scene(rules(20)).await;
    let started = Arc::new(Notify::new());
    let hold = Arc::new(Notify::new());
    sc.fake.turn(Turn {
        answer: "hiç gelmeyecek".into(),
        started: Some(started.clone()),
        hold: Some(hold.clone()),
        ignore_stop: true,
        late_tool: Some(FakeTool {
            name: crate::living::LIVE.into(),
            input: json!({ "activities": [{ "type": "coffee" }], "now": true }),
            result: String::new(),
        }),
        ..Turn::default()
    });
    let from = sc.s.seen.len();
    say(&mut sc.s, "send", "bekle", None).await;
    started.notified().await;
    s_stop(&mut sc.s, None).await;
    later(&mut sc.s, from, "the partial", settled).await;
    eventually("the late call is answered", || {
        sc.fake.world_results().iter().any(|(tool, _, _, _)| tool == crate::living::LIVE)
    })
    .await;
    let (_, _, answer, _) = sc.fake.world_results().into_iter().find(|(tool, _, _, _)| tool == crate::living::LIVE).unwrap();
    assert!(answer.as_str().is_some_and(|t| t.contains("Kişi durdurdu")), "{answer}");
    assert_eq!(sc.fake.ran(), 0);
    assert!(sc.w.logs.all().contains("late_call_denied"));
    assert!(
        sc.w.activity(sc.world).iter().all(|a| a.name != "coffee"),
        "a stopped job's late live call plans nothing"
    );
    hold.notify_one();
}

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_16_a_trigger_during_a_chat_finishes_without_waiting_and_takes_the_body_when_the_chat_ends() {
    let mut sc = scene(rules(100)).await;
    let started = Arc::new(Notify::new());
    let hold = Arc::new(Notify::new());
    sc.fake.turn(Turn {
        answer: "sohbet bitti".into(),
        started: Some(started.clone()),
        hold: Some(hold.clone()),
        ..Turn::default()
    });
    let from = sc.s.seen.len();
    say(&mut sc.s, "send", "konuşalım", None).await;
    started.notified().await;
    assert_eq!(chat_job(&sc).unwrap().embodied, Body::Agent);
    let quick = Fake::job("trigger", owner());
    sc.fake.job_start(&quick).await.unwrap();
    let answer = sc.fake.tool_start(&quick, "q1", "web_search", json!({ "query": "hızlı" })).await.unwrap();
    assert_eq!(answer, json!({ "decision": "run" }));
    sc.fake.tool_end(&quick, "q1", "web_search", "done", "x").await.unwrap();
    sc.fake.job_end(&quick, "done", "").await.unwrap();
    assert!(sc.w.holds(sc.c, &quick).is_empty(), "the trigger finishes without waiting");
    let quick_row =
        sc.w.jobs(sc.world)
            .into_iter()
            .find(|j| j.blackshard_job_id.as_deref() == quick["id"].as_str())
            .unwrap();
    assert_eq!((quick_row.status.as_str(), quick_row.embodied), ("done", Body::None));
    let slow = Fake::job("trigger", owner());
    sc.fake.job_start(&slow).await.unwrap();
    let answer = sc.fake.tool_start(&slow, "s1", "web_search", json!({})).await.unwrap();
    assert_eq!(answer, json!({ "decision": "run" }));
    assert!(sc.w.holds(sc.c, &slow).is_empty(), "a bodiless trigger does not wait");
    sc.fake.tool_end(&slow, "s1", "web_search", "done", "x").await.unwrap();
    assert!(sc.w.app.owners(sc.world, "hacker_station").iter().all(Option::is_none));
    hold.notify_one();
    later(&mut sc.s, from, "the chat answer", |v| settled(v) && v["event"]["text"] == "sohbet bitti").await;
    eventually("the trigger takes the body", || {
        sc.w.jobs(sc.world)
            .iter()
            .any(|j| j.blackshard_job_id.as_deref() == slow["id"].as_str() && j.embodied == Body::Agent)
    })
    .await;
    let walked = sc.s.seen.len();
    let fake = sc.fake.clone();
    let next = slow.clone();
    let t = Instant::now();
    let answer = fake.tool_start(&next, "s2", "SearchIndexTool", json!({})).await.unwrap();
    assert_eq!(answer, json!({ "decision": "run" }));
    assert!(t.elapsed() > Duration::from_millis(100), "now the trigger walks: {:?}", t.elapsed());
    later(&mut sc.s, walked, "the body walks for the trigger", |v| {
        v["event"]["type"] == "actor_move" && v["event"]["actor"] == AGENT
    })
    .await;
    sc.fake.job_end(&slow, "done", "").await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn the_request_streams_with_usage_and_metadata_and_carries_no_user_or_system_message() {
    let mut sc = scene(rules(20)).await;
    let done = ask(&mut sc, "merhaba", None).await;
    let body = last_request(&sc.fake);
    assert_eq!(body["stream"], true);
    assert_eq!(body["stream_options"]["include_usage"], true);
    assert_eq!(body["model"], "blackshard");
    assert_eq!(body["metadata"]["world_kind"], "chat");
    assert_eq!(body["questions"], true, "every turn asks BlackShard for ask_user");
    let job = body["metadata"]["world_job"].as_str().unwrap();
    assert!(store::job(&sc.w.app.db(), job).unwrap().is_some());
    assert!(body.get("user").is_none());
    assert!(body["messages"]
        .as_array()
        .unwrap()
        .iter()
        .all(|m| m["role"] != "system" && m["role"] != "developer"));
    let id = done["event"]["message_id"].as_i64().unwrap();
    let usage: Option<String> = sc.w.app.db().query_row("SELECT usage FROM messages WHERE id = ?1", [id], |r| r.get(0)).unwrap();
    assert!(usage.unwrap().contains("total_tokens"));
}

fn named(name: &str) -> FakeTool {
    FakeTool {
        name: crate::rules::SPEAKER_TOOL.into(),
        input: json!({ "name": name }),
        result: json!({ crate::rules::SPEAKER_HEARD: name }).to_string(),
    }
}

fn spoken(body: &Value) -> (Value, Value) {
    (
        body.get("user").cloned().unwrap_or(Value::Null),
        body["blackshard"].get("speaker").cloned().unwrap_or(json!("absent")),
    )
}

#[tokio::test(flavor = "multi_thread")]
async fn each_conversation_has_its_own_speaker_and_a_game_keeps_whom_it_was_started_with() {
    let w = crate::testkit::start_with(rules(20)).await;
    let (fake, c) = w.profile("ev").await;
    let key = fake.key("k1", None);
    let (cookie, world) = w.signed_in(c, &key).await;
    let s = w.screen(&cookie).await;
    let mut sc = Scene { w, fake, c, world, cookie, s };
    super::answered(&mut sc.s, "tanış").await;
    assert!(sc.w.world(world).unwrap().person_id.is_none());
    let speaker = |sc: &Scene, id: i64| store::conversation_speaker(&sc.w.app.db(), id).unwrap();

    sc.fake.turn(Turn {
        answer: "Memnun oldum Valencio.".into(),
        tools: vec![named("Valencio")],
        ..Turn::default()
    });
    let first = ask(&mut sc, "Merhaba, ben Valencio.", None).await;
    let valencio = first["event"]["conversation_id"].as_i64().unwrap();
    assert_eq!(
        spoken(&last_request(&sc.fake)),
        (Value::Null, Value::Null),
        "a new conversation starts with nobody named"
    );
    eventually("the engram's name for the person lands on its conversation", || {
        speaker(&sc, valencio) == Some(("Valencio".into(), SpeakerSource::Agent))
    })
    .await;
    ask(&mut sc, "Satranç oynayalım.", Some(valencio)).await;
    assert_eq!(
        spoken(&last_request(&sc.fake)),
        (Value::Null, json!("Valencio")),
        "the name the engram learned goes back as that conversation's own"
    );
    let (status, started) = call(
        &sc.w,
        &sc.cookie,
        reqwest::Method::POST,
        "/api/game",
        Some(json!({ "kind": "chess", "color": "white", "conversation_id": valencio })),
    )
    .await;
    assert_eq!(status, 200, "{started}");
    sc.fake.game_turn(Turn {
        answer: String::new(),
        tools: vec![FakeTool {
            name: crate::minigames::TOOL.into(),
            input: json!({ "action": "move", "move": "e7e5" }),
            result: String::new(),
        }],
        ..Turn::default()
    });
    let (status, moved) = call(
        &sc.w,
        &sc.cookie,
        reqwest::Method::POST,
        "/api/game/move",
        Some(json!({ "from": 12, "to": 28 })),
    )
    .await;
    assert_eq!(status, 200, "{moved}");
    eventually("the game is under way", || {
        sc.w.app.game_pane(world).game.and_then(|g| g.chess).is_some_and(|c| c.moves == ["e4", "e5"])
    })
    .await;

    let second = ask(&mut sc, "Selam, ben Kumsal.", None).await;
    let kumsal = second["event"]["conversation_id"].as_i64().unwrap();
    assert_ne!(kumsal, valencio);
    let body = last_request(&sc.fake);
    assert_eq!(
        spoken(&body),
        (Value::Null, Value::Null),
        "the next conversation on the same key is nobody's yet"
    );
    let noted = sc
        .fake
        .calls()
        .into_iter()
        .rev()
        .find(|(tool, _, _)| tool == crate::hooks::JOB_START)
        .map(|(_, _, answer)| answer.to_string())
        .unwrap_or_default();
    assert!(
        noted.contains("Valencio ile başlattığım satranç oyunu sürüyor."),
        "the running game names whom it was started with: {noted}"
    );
    assert_eq!(speaker(&sc, kumsal), None);

    let (status, set) = call(
        &sc.w,
        &sc.cookie,
        reqwest::Method::PUT,
        &format!("/api/conversations/{kumsal}/speaker"),
        Some(json!({ "speaker": "  Kumsal \n" })),
    )
    .await;
    assert_eq!(status, 200, "{set}");
    assert_eq!((set["speaker"].clone(), set["speaker_source"].clone()), (json!("Kumsal"), json!("person")));
    sc.fake.turn(Turn {
        answer: "Tamam.".into(),
        tools: vec![named("Mert")],
        ..Turn::default()
    });
    ask(&mut sc, "Benim.", Some(kumsal)).await;
    assert_eq!(
        spoken(&last_request(&sc.fake)),
        (json!("Kumsal"), Value::Null),
        "a name the person typed goes as the user"
    );
    assert_eq!(
        speaker(&sc, kumsal),
        Some(("Kumsal".into(), SpeakerSource::Person)),
        "the engram never renames a name the person typed"
    );
    ask(&mut sc, "Hamlemi yaptım.", Some(valencio)).await;
    assert_eq!(
        spoken(&last_request(&sc.fake)),
        (Value::Null, json!("Valencio")),
        "the first conversation keeps its own speaker"
    );

    let (_, listed) = call(&sc.w, &sc.cookie, reqwest::Method::GET, "/api/conversations", None).await;
    let of = |id: i64| {
        listed["conversations"]
            .as_array()
            .unwrap()
            .iter()
            .find(|c| c["conversation_id"] == id)
            .cloned()
            .unwrap()
    };
    assert_eq!(
        (of(valencio)["speaker"].clone(), of(valencio)["speaker_source"].clone()),
        (json!("Valencio"), json!("agent"))
    );
    assert_eq!(of(kumsal)["speaker"], "Kumsal");

    let (_, cleared) = call(
        &sc.w,
        &sc.cookie,
        reqwest::Method::PUT,
        &format!("/api/conversations/{kumsal}/speaker"),
        Some(json!({ "speaker": null })),
    )
    .await;
    assert!(cleared["speaker"].is_null() && cleared["speaker_source"].is_null());
    ask(&mut sc, "Yine ben.", Some(kumsal)).await;
    assert_eq!(spoken(&last_request(&sc.fake)), (Value::Null, Value::Null));
    let (_, capped) = call(
        &sc.w,
        &sc.cookie,
        reqwest::Method::PUT,
        &format!("/api/conversations/{kumsal}/speaker"),
        Some(json!({ "speaker": "a".repeat(200) })),
    )
    .await;
    assert_eq!(capped["speaker"].as_str().unwrap().chars().count(), crate::rules::SPEAKER_MAX_CHARS);
    assert_eq!(
        call(
            &sc.w,
            &sc.cookie,
            reqwest::Method::PUT,
            "/api/conversations/999999/speaker",
            Some(json!({ "speaker": "x" }))
        )
        .await
        .0,
        404
    );
    let (_, settings) = call(&sc.w, &sc.cookie, reqwest::Method::GET, "/api/settings", None).await;
    assert!(settings.get("speaker").is_none(), "the world itself has no speaker any more");
    assert_eq!(settings["key_person"], false);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_key_that_belongs_to_a_person_never_sends_a_name_that_could_disagree_with_it() {
    let mut sc = scene(rules(20)).await;
    let first = ask(&mut sc, "kimim ben", None).await;
    let id = first["event"]["conversation_id"].as_i64().unwrap();
    let (status, _) = call(
        &sc.w,
        &sc.cookie,
        reqwest::Method::PUT,
        &format!("/api/conversations/{id}/speaker"),
        Some(json!({ "speaker": "Mert" })),
    )
    .await;
    assert_eq!(status, 200);
    let (_, settings) = call(&sc.w, &sc.cookie, reqwest::Method::GET, "/api/settings", None).await;
    assert_eq!(settings["key_person"], true);
    sc.fake.turn(Turn {
        answer: "Tamam.".into(),
        tools: vec![named("Ayşe")],
        ..Turn::default()
    });
    ask(&mut sc, "yine ben", Some(id)).await;
    let body = last_request(&sc.fake);
    assert!(body.get("user").is_none() && body["blackshard"].get("speaker").is_none(), "{body}");
    assert_eq!(
        store::conversation_speaker(&sc.w.app.db(), id).unwrap(),
        Some(("Mert".into(), SpeakerSource::Person))
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn messages_go_as_first_then_the_summary_then_the_rest_then_the_new_one_and_a_silence_goes_back_empty() {
    let mut sc = scene(rules(20)).await;
    for answer in ["1", "2", "", ""] {
        sc.fake.turn(Turn {
            answer: answer.into(),
            ..Turn::default()
        });
    }
    let first = ask(&mut sc, "bir", None).await;
    let c = first["event"]["conversation_id"].as_i64().unwrap();
    ask(&mut sc, "iki", Some(c)).await;
    let quiet = ask(&mut sc, "üç", Some(c)).await;
    assert_eq!(quiet["event"]["status"], "silent");
    assert_eq!(quiet["event"]["text"], "");
    sc.w.app
        .db()
        .execute(
            "INSERT INTO summary_parts (conversation_id, kind, from_seq, to_seq, text, created_at) VALUES (?1, 'compact', 2, 4, ?2, 1)",
            rusqlite::params![c, crate::db::pack("iki konuşuldu")],
        )
        .unwrap();
    ask(&mut sc, "dört", Some(c)).await;
    let header = crate::text::say(Code::SummaryHeader, crate::text::Lang::Tr);
    assert_eq!(
        turns_of(&last_request(&sc.fake)),
        vec![
            ("user".to_string(), json!("bir")),
            ("user".to_string(), json!(format!("{header}\n\niki konuşuldu"))),
            ("user".to_string(), json!("üç")),
            ("assistant".to_string(), json!("")),
            ("user".to_string(), json!("dört")),
        ]
    );
    let chats = sc.fake.chats();
    assert_eq!(
        turns_of(&chats[chats.len() - 2].0),
        vec![
            ("user".to_string(), json!("bir")),
            ("assistant".to_string(), json!("1")),
            ("user".to_string(), json!("iki")),
            ("assistant".to_string(), json!("2")),
            ("user".to_string(), json!("üç")),
        ]
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn an_image_with_a_missing_or_wrong_type_is_still_shown_live_in_history_and_reaches_blackshard() {
    let mut sc = scene(rules(20)).await;
    let png = vec![137, 80, 78, 71, 13, 10, 26, 10, 7, 7, 7];
    let (status, image) = upload(&sc.w, &sc.cookie, "ekran.png", "application/octet-stream", png.clone()).await;
    assert_eq!(status, 201, "{image}");
    assert_eq!(image["mime"], "image/png");
    let (_, liar) = upload(&sc.w, &sc.cookie, "foto.heic", "image/png", b"not a picture".to_vec()).await;
    assert_eq!(liar["mime"], "application/octet-stream");
    let shown =
        sc.w.http
            .get(sc.w.url(&format!("/api/attachments/{}", image["attachment_id"])))
            .header("cookie", format!("engram_world={}", sc.cookie))
            .send()
            .await
            .unwrap();
    assert_eq!(shown.headers()["content-type"], "image/png");
    assert!(shown.headers()["content-disposition"].to_str().unwrap().starts_with("inline"));
    let from = sc.s.seen.len();
    sc.s.say(json!({ "type": "send", "text": "", "attachments": [image["attachment_id"]] })).await;
    let done = later(&mut sc.s, from, "the answer", settled).await;
    let c = done["event"]["conversation_id"].as_i64().unwrap();
    let person = sc.s.seen[from..]
        .iter()
        .find(|v| v["event"]["type"] == "message" && v["event"]["role"] == "person")
        .cloned()
        .unwrap();
    assert_eq!(person["event"]["attachments"][0]["mime"], "image/png");
    let last = last_request(&sc.fake)["messages"].as_array().unwrap().last().cloned().unwrap();
    assert_eq!(
        last["content"],
        json!([{ "type": "image_url", "image_url": { "url": format!("data:image/png;base64,{}", crate::request::base64(&png)) } }])
    );
    let (_, page) = call(&sc.w, &sc.cookie, reqwest::Method::GET, &format!("/api/conversations/{c}/messages"), None).await;
    let kept = page["messages"].as_array().unwrap().iter().find(|m| m["role"] == "person").cloned().unwrap();
    assert_eq!(kept["attachments"][0]["attachment_id"], image["attachment_id"]);
    assert_eq!(kept["attachments"][0]["mime"], "image/png");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_screen_reports_an_image_it_could_not_show_and_the_log_keeps_only_the_id_and_status() {
    let mut sc = scene(rules(20)).await;
    let (_, image) = upload(&sc.w, &sc.cookie, "Ekran görüntüsü.jpg", "image/jpeg", vec![0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).await;
    let id = image["attachment_id"].as_i64().unwrap();
    sc.s.say(json!({ "type": "image_failed", "attachment_id": id, "status": 404, "stalled": false }))
        .await;
    sc.s.say(json!({ "type": "image_failed", "attachment_id": 999_999, "status": null, "stalled": true }))
        .await;
    let failed = |id: i64| {
        sc.w.logs
            .all()
            .lines()
            .filter_map(|l| serde_json::from_str::<Value>(l).ok())
            .find(|l| l["event"] == "chat_image_failed" && l["attachment"] == id)
    };
    let mut waited = 0;
    while (failed(id).is_none() || failed(999_999).is_none()) && waited < 100 {
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
        waited += 1;
    }
    let known = failed(id).expect("the failure is logged");
    assert_eq!(
        (known["status"].as_i64(), known["stalled"].as_i64(), known["known"].as_i64()),
        (Some(404), Some(0), Some(1))
    );
    let unknown = failed(999_999).expect("a stall is logged");
    assert_eq!(
        (unknown["status"].as_i64(), unknown["stalled"].as_i64(), unknown["known"].as_i64()),
        (Some(0), Some(1), Some(0))
    );
    let text = sc.w.logs.all();
    assert!(!text.contains("Ekran"), "the log never carries the file's name or content");
}

fn photo(seed: u32, len: usize) -> Vec<u8> {
    let mut state = seed;
    let mut out = vec![0xff, 0xd8, 0xff, 0xe0];
    out.extend((4..len).map(|_| {
        state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        (state >> 24) as u8
    }));
    out
}

#[tokio::test(flavor = "multi_thread")]
async fn four_large_photos_reach_blackshard_as_images_under_its_body_limit_and_get_an_answer() {
    let mut sc = scene(rules(20)).await;
    let mut ids = Vec::new();
    let mut photos = Vec::new();
    for i in 0..4u32 {
        let bytes = photo(i + 1, 1_900_000);
        let (status, view) = upload(&sc.w, &sc.cookie, &format!("IMG_{i}.jpg"), "image/jpeg", bytes.clone()).await;
        assert_eq!(status, 201, "{view}");
        assert_eq!((view["mime"].as_str(), view["size"].as_u64()), (Some("image/jpeg"), Some(bytes.len() as u64)));
        ids.push(view["attachment_id"].clone());
        photos.push(bytes);
    }
    let from = sc.s.seen.len();
    sc.s.say(json!({ "type": "send", "text": "bu fotoğraflara bak", "attachments": ids })).await;
    let done = later(&mut sc.s, from, "the answer", settled).await;
    assert_eq!(done["event"]["status"], "done", "{done}");
    assert!(done["event"]["error"].is_null(), "{done}");
    let body = last_request(&sc.fake);
    assert!(body.to_string().len() < sc.w.app.rules.request_body_bytes);
    let last = body["messages"].as_array().unwrap().last().cloned().unwrap();
    let parts = last["content"].as_array().unwrap();
    let images: Vec<&Value> = parts.iter().filter(|p| p["type"] == "image_url").collect();
    assert_eq!(images.len(), 4);
    for (part, bytes) in images.iter().zip(&photos) {
        assert_eq!(part["image_url"]["url"], format!("data:image/jpeg;base64,{}", crate::request::base64(bytes)));
    }
    let c = done["event"]["conversation_id"].as_i64().unwrap();
    ask(&mut sc, "ve şimdi?", Some(c)).await;
    let follow = last_request(&sc.fake).to_string();
    assert!(!follow.contains("base64"), "earlier photos are not sent again");
    assert!(follow.len() < 100_000);
}

#[tokio::test(flavor = "multi_thread")]
async fn new_files_go_as_base64_parts_and_old_ones_as_showed_lines() {
    let mut sc = scene(rules(20)).await;
    let png = vec![137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3];
    let (status, image) = upload(&sc.w, &sc.cookie, "deniz.png", "image/png", png.clone()).await;
    assert_eq!(status, 201, "{image}");
    let (_, doc) = upload(&sc.w, &sc.cookie, "kira.pdf", "application/pdf", b"%PDF-1.4".to_vec()).await;
    let fetch = |id: &Value, cookie: Option<String>| {
        let mut request = sc.w.http.get(sc.w.url(&format!("/api/attachments/{id}")));
        if let Some(c) = cookie {
            request = request.header("cookie", format!("engram_world={c}"));
        }
        request.send()
    };
    let shown = fetch(&image["attachment_id"], Some(sc.cookie.clone())).await.unwrap();
    assert_eq!(shown.status().as_u16(), 200);
    assert_eq!(shown.headers()["content-type"], "image/png");
    assert!(shown.headers()["content-disposition"].to_str().unwrap().starts_with("inline"));
    assert_eq!(shown.bytes().await.unwrap().to_vec(), png);
    let pdf = fetch(&doc["attachment_id"], Some(sc.cookie.clone())).await.unwrap();
    assert!(pdf.headers()["content-disposition"].to_str().unwrap().starts_with("attachment"));
    assert_eq!(fetch(&image["attachment_id"], None).await.unwrap().status().as_u16(), 401);
    assert_eq!(fetch(&json!(999_999), Some(sc.cookie.clone())).await.unwrap().status().as_u16(), 404);
    let from = sc.s.seen.len();
    sc.s.say(json!({ "type": "send", "text": "bak", "attachments": [image["attachment_id"], doc["attachment_id"]] }))
        .await;
    let done = later(&mut sc.s, from, "the answer", settled).await;
    let c = done["event"]["conversation_id"].as_i64().unwrap();
    let person = sc.s.seen[from..]
        .iter()
        .find(|v| v["event"]["type"] == "message" && v["event"]["role"] == "person")
        .cloned()
        .unwrap();
    assert_eq!(person["event"]["attachments"].as_array().unwrap().len(), 2);
    let last = last_request(&sc.fake)["messages"].as_array().unwrap().last().cloned().unwrap();
    assert_eq!(
        last["content"],
        json!([
            { "type": "text", "text": "bak" },
            { "type": "image_url", "image_url": { "url": format!("data:image/png;base64,{}", crate::request::base64(&png)) } },
            { "type": "file", "file": { "filename": "kira.pdf", "file_data": format!("data:application/pdf;base64,{}", crate::request::base64(b"%PDF-1.4")) } }
        ])
    );
    ask(&mut sc, "ne gördün", Some(c)).await;
    let showed = crate::text::say(Code::Showed, crate::text::Lang::Tr);
    let turns = turns_of(&last_request(&sc.fake));
    assert_eq!(
        turns[0],
        ("user".to_string(), json!(format!("bak\n({showed}: deniz.png)\n({showed}: kira.pdf)")))
    );
    assert!(!last_request(&sc.fake).to_string().contains("base64"), "old files are not sent again");
    let (_, again) = upload(&sc.w, &sc.cookie, "tek.png", "image/png", png).await;
    let from = sc.s.seen.len();
    sc.s.say(json!({ "type": "send", "text": "", "attachments": [again["attachment_id"]] })).await;
    let alone = later(&mut sc.s, from, "a file-only message", |v| v["event"]["type"] == "conversation").await;
    assert_eq!(alone["event"]["title"], "tek.png", "a file-only message names its conversation after the file");
}

#[tokio::test(flavor = "multi_thread")]
async fn more_than_ten_files_or_more_than_the_total_or_someone_elses_files_are_refused() {
    let mut sc = scene(Rules {
        attachments_total_bytes: 1_000,
        ..rules(20)
    })
    .await;
    let mut ids = Vec::new();
    for n in 0..11 {
        let (status, a) = upload(&sc.w, &sc.cookie, &format!("f{n}.txt"), "text/plain", vec![b'a'; 10]).await;
        assert_eq!(status, 201);
        ids.push(a["attachment_id"].clone());
    }
    let from = sc.s.seen.len();
    sc.s.say(json!({ "type": "send", "text": "on bir", "attachments": ids })).await;
    let refused = later(&mut sc.s, from, "the refusal", |v| v["event"]["type"] == "refused").await;
    assert_eq!(refused["event"]["error"]["code"], "too_many_files");
    let (_, big1) = upload(&sc.w, &sc.cookie, "a.bin", "application/octet-stream", vec![1; 600]).await;
    let (_, big2) = upload(&sc.w, &sc.cookie, "b.bin", "application/octet-stream", vec![1; 600]).await;
    sc.s.say(json!({ "type": "send", "text": "büyük", "attachments": [big1["attachment_id"], big2["attachment_id"]] }))
        .await;
    let refused = later(&mut sc.s, from, "the size refusal", |v| {
        v["event"]["type"] == "refused" && v["event"]["error"]["code"] == "files_too_large"
    })
    .await;
    assert!(!refused["event"]["error"]["tr"].as_str().unwrap().is_empty());
    let (status, body) = upload(&sc.w, &sc.cookie, "c.bin", "application/octet-stream", vec![1; 1_200]).await;
    assert_eq!(status, 413, "{body}");
    let other = sc.fake.key("k2", Some("p2"));
    let (cookie2, _) = sc.w.signed_in(sc.c, &other).await;
    let (_, theirs) = upload(&sc.w, &cookie2, "gizli.txt", "text/plain", b"gizli".to_vec()).await;
    sc.s.say(json!({ "type": "send", "text": "başkasının", "attachments": [theirs["attachment_id"]] }))
        .await;
    later(&mut sc.s, from, "the foreign file refusal", |v| {
        v["event"]["type"] == "refused" && v["event"]["error"]["code"] == "unknown_file"
    })
    .await;
    assert!(sc
        .fake
        .chats()
        .iter()
        .all(|(b, _)| !b.to_string().contains("on bir") && !b.to_string().contains("büyük")));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_401_marks_the_answer_asks_for_a_new_key_and_keeps_the_rest_waiting() {
    let mut sc = scene(Rules {
        liveness_every_ms: 60_000,
        liveness_dead_ms: 180_000,
        ..rules(20)
    })
    .await;
    let started = Arc::new(Notify::new());
    let hold = Arc::new(Notify::new());
    sc.fake.turn(Turn {
        answer: "son cevap".into(),
        started: Some(started.clone()),
        hold: Some(hold.clone()),
        ..Turn::default()
    });
    let from = sc.s.seen.len();
    say(&mut sc.s, "send", "önce", None).await;
    started.notified().await;
    say(&mut sc.s, "send", "sonra", None).await;
    say(&mut sc.s, "send", "en son", None).await;
    later(&mut sc.s, from, "two in line", |v| {
        v["event"]["type"] == "chat_state" && v["event"]["queued"].as_array().unwrap().len() == 2
    })
    .await;
    sc.fake.revoke("k1");
    hold.notify_one();
    let refused = later(&mut sc.s, from, "the refused answer", |v| settled(v) && v["event"]["status"] == "error").await;
    assert_eq!(
        refused["event"]["error"]["error"]["code"], "key_other_profile",
        "no other key proves the address"
    );
    assert_eq!(refused["event"]["error"]["retry"], true);
    eventually("the key is dropped", || sc.w.app.session(&sc.cookie).is_none()).await;
    let asked = sc.fake.chats().len();
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert_eq!(sc.fake.chats().len(), asked, "requests stop");
    let waiting: Vec<MessageStatus> = store::messages(&sc.w.app.db(), refused["event"]["conversation_id"].as_i64().unwrap() + 1)
        .unwrap()
        .into_iter()
        .map(|m| m.status)
        .collect();
    assert_eq!(waiting, vec![MessageStatus::Queued]);
    let fresh = sc.fake.key("k3", Some("p1"));
    let (cookie, _) = sc.w.signed_in(sc.c, &fresh).await;
    let mut s = sc.w.screen(&cookie).await;
    super::answered(&mut s, "yeni anahtar").await;
    eventually("the waiting message goes with the new key", || {
        sc.fake
            .chats()
            .iter()
            .any(|(b, _)| b["messages"].as_array().unwrap().last().unwrap()["content"] == "en son")
    })
    .await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_429_waits_for_retry_after_and_tries_once_more() {
    let mut sc = scene(rules(20)).await;
    sc.fake.turn(Turn {
        fail: Some(Fail::Status {
            status: 429,
            code: "rate_limit_exceeded",
            message: "Bu anahtarın dakikalık sınırı doldu.".into(),
            retry_after: Some(1),
        }),
        ..Turn::default()
    });
    sc.fake.turn(Turn {
        answer: "sonunda".into(),
        ..Turn::default()
    });
    let before = sc.fake.chats().len();
    let sent = Instant::now();
    let done = ask(&mut sc, "acele", None).await;
    assert_eq!(done["event"]["text"], "sonunda");
    assert!(sent.elapsed() >= Duration::from_millis(1_000), "{:?}", sent.elapsed());
    assert_eq!(sc.fake.chats().len(), before + 2);
    for _ in 0..2 {
        sc.fake.turn(Turn {
            fail: Some(Fail::Status {
                status: 429,
                code: "rate_limit_exceeded",
                message: "Sınır doldu.".into(),
                retry_after: None,
            }),
            ..Turn::default()
        });
    }
    let before = sc.fake.chats().len();
    let failed = ask(&mut sc, "yine", None).await;
    assert_eq!(sc.fake.chats().len(), before + 2, "only once more");
    assert_eq!(failed["event"]["status"], "error");
    assert_eq!(failed["event"]["error"]["error"]["code"], "chat_rate_limited");
    assert_eq!(failed["event"]["error"]["detail"], "Sınır doldu.");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_502_shows_the_error_with_a_retry_that_answers_into_the_same_message() {
    let mut sc = scene(rules(20)).await;
    sc.fake.turn(Turn {
        fail: Some(Fail::Status {
            status: 502,
            code: "model_error",
            message: "Model çöktü.".into(),
            retry_after: None,
        }),
        ..Turn::default()
    });
    sc.fake.turn(Turn {
        answer: "biraz yazdım".into(),
        fail: Some(Fail::ModelError {
            message: "Model akışta düştü.".into(),
            step_limit: false,
        }),
        ..Turn::default()
    });
    let before = sc.fake.chats().len();
    let failed = ask(&mut sc, "dene", None).await;
    assert_eq!(sc.fake.chats().len(), before + 1, "BlackShard already retries passing errors itself");
    assert_eq!(failed["event"]["status"], "error");
    assert_eq!(failed["event"]["error"]["error"]["code"], "chat_model_error");
    assert_eq!(failed["event"]["error"]["detail"], "Model çöktü.");
    assert_eq!(failed["event"]["error"]["retry"], true);
    let id = failed["event"]["message_id"].as_i64().unwrap();
    let from = sc.s.seen.len();
    let (status, _) = call(&sc.w, &sc.cookie, reqwest::Method::POST, &format!("/api/messages/{id}/retry"), None).await;
    assert_eq!(status, 202);
    let streamed = later(&mut sc.s, from, "the streamed failure", |v| settled(v) && v["event"]["message_id"] == id).await;
    assert_eq!(streamed["event"]["status"], "error");
    assert_eq!(streamed["event"]["text"], "biraz ");
    assert_eq!(streamed["event"]["error"]["detail"], "Model akışta düştü.");
    let from = sc.s.seen.len();
    call(&sc.w, &sc.cookie, reqwest::Method::POST, &format!("/api/messages/{id}/retry"), None).await;
    let fixed = later(&mut sc.s, from, "the retried answer", |v| settled(v) && v["event"]["message_id"] == id).await;
    assert_eq!(
        (fixed["event"]["status"].clone(), fixed["event"]["text"].clone()),
        (json!("done"), json!("Merhaba"))
    );
    assert!(fixed["event"]["error"].is_null());
    let c = fixed["event"]["conversation_id"].as_i64().unwrap();
    assert_eq!(store::messages(&sc.w.app.db(), c).unwrap().len(), 2, "the retry answers into the same message");
    sc.fake.turn(Turn {
        answer: "yeniden yazdım".into(),
        ..Turn::default()
    });
    let from = sc.s.seen.len();
    let (status, _) = call(&sc.w, &sc.cookie, reqwest::Method::POST, &format!("/api/messages/{id}/retry"), None).await;
    assert_eq!(status, 202, "the newest finished answer is written again, as BlackShard's regenerate does");
    let again = later(&mut sc.s, from, "the regenerated answer", |v| {
        settled(v) && v["event"]["message_id"] == id && v["event"]["text"] != "Merhaba"
    })
    .await;
    assert_eq!(
        (again["event"]["status"].clone(), again["event"]["text"].clone()),
        (json!("done"), json!("yeniden yazdım"))
    );
    assert_eq!(
        store::messages(&sc.w.app.db(), c).unwrap().len(),
        2,
        "regenerating answers into the same message"
    );
    let newer = ask(&mut sc, "başka bir şey", Some(c)).await;
    assert_eq!(newer["event"]["status"], "done");
    let (status, _) = call(&sc.w, &sc.cookie, reqwest::Method::POST, &format!("/api/messages/{id}/retry"), None).await;
    assert_eq!(status, 404, "an answer that is no longer the newest is not written again");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_503_or_no_connection_is_tried_again_on_the_ladder_then_blackshards_text_is_shown() {
    let mut sc = scene(rules(20)).await;
    for _ in 0..4 {
        sc.fake.turn(Turn {
            fail: Some(Fail::Status {
                status: 503,
                code: "unavailable",
                message: "Seçili motor kurulu değil.".into(),
                retry_after: None,
            }),
            ..Turn::default()
        });
    }
    let before = sc.fake.chats().len();
    let from = sc.s.seen.len();
    let sent = Instant::now();
    let failed = ask(&mut sc, "kurulu mu", None).await;
    let ladder: u64 = sc.w.app.rules.unavailable_retry_ms.iter().sum();
    assert!(sent.elapsed() >= Duration::from_millis(ladder));
    assert_eq!(sc.fake.chats().len(), before + 4, "the first try and three more");
    assert_eq!(failed["event"]["error"]["error"]["code"], "chat_unavailable");
    assert_eq!(failed["event"]["error"]["detail"], "Seçili motor kurulu değil.");
    let waits: Vec<i64> = sc.s.seen[from..]
        .iter()
        .filter(|v| agent_message(v) && v["event"]["error"]["next_try_at"].is_i64())
        .map(|v| v["event"]["error"]["next_try_at"].as_i64().unwrap() - v["server_time"].as_i64().unwrap())
        .collect();
    assert_eq!(waits.len(), 3, "{waits:?}");
    for (wait, rule) in waits.iter().zip(sc.w.app.rules.unavailable_retry_ms) {
        assert!(*wait <= rule as i64 && *wait > rule as i64 / 2, "the ladder waits {waits:?}");
    }
    sc.fake.turn(Turn {
        fail: Some(Fail::Status {
            status: 503,
            code: "unavailable",
            message: "Hafıza hazır değil.".into(),
            retry_after: None,
        }),
        ..Turn::default()
    });
    assert_eq!(ask(&mut sc, "şimdi", None).await["event"]["status"], "done", "a later try that works ends well");
    let closed = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap();
    sc.w.app.relink(sc.c, &format!("http://{closed}"));
    let failed = ask(&mut sc, "kimse yok mu", None).await;
    assert_eq!(failed["event"]["error"]["error"]["code"], "unreachable");
    assert_eq!(failed["event"]["error"]["retry"], true);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_chat_that_meets_a_signed_out_profile_says_so_instead_of_a_generic_failure() {
    let mut sc = scene(rules(20)).await;
    for _ in 0..4 {
        sc.fake.turn(Turn {
            fail: Some(Fail::Status {
                status: 503,
                code: "signed_out",
                message: "Signed out.".into(),
                retry_after: None,
            }),
            ..Turn::default()
        });
    }
    let failed = ask(&mut sc, "orada mısın", None).await;
    assert_eq!(failed["event"]["error"]["error"]["code"], "blackshard_locked");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_stream_that_goes_quiet_past_the_idle_limit_ends_as_a_broken_stream_with_its_text_kept() {
    let mut sc = scene(Rules {
        stream_idle_ms: 400,
        ..rules(20)
    })
    .await;
    let never = Arc::new(Notify::new());
    sc.fake.turn(Turn {
        answer: "Donan akış burada".into(),
        pause: Some(never.clone()),
        ..Turn::default()
    });
    let started = Instant::now();
    let answer = ask(&mut sc, "anlat", None).await;
    assert!(started.elapsed() >= Duration::from_millis(400));
    assert_eq!(answer["event"]["status"], "partial");
    assert_eq!(answer["event"]["text"], "Donan ak");
    assert_eq!(answer["event"]["error"]["error"]["code"], "stream_broken");
    assert_eq!(answer["event"]["error"]["retry"], true);
    eventually("the job ends", || chat_job(&sc).is_none()).await;
    assert_eq!(sc.fake.gone().len(), 1, "the frozen request was closed");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_broken_stream_is_kept_as_partial_and_a_step_limit_shows_its_text() {
    let mut sc = scene(rules(20)).await;
    sc.fake.turn(Turn {
        answer: "kesik bir cevap".into(),
        fail: Some(Fail::Break),
        ..Turn::default()
    });
    let broken = ask(&mut sc, "anlat", None).await;
    assert_eq!(broken["event"]["status"], "partial");
    assert_eq!(broken["event"]["text"], "kesik b");
    assert_eq!(broken["event"]["error"]["error"]["code"], "stream_broken");
    sc.fake.turn(Turn {
        answer: "adım adım".into(),
        fail: Some(Fail::ModelError {
            message: "Adım sınırına ulaşıldı (24).".into(),
            step_limit: true,
        }),
        ..Turn::default()
    });
    let limited = ask(&mut sc, "çok iş", None).await;
    assert_eq!(limited["event"]["status"], "error");
    assert_eq!(limited["event"]["error"]["error"]["code"], "step_limit");
    assert_eq!(limited["event"]["error"]["detail"], "Adım sınırına ulaşıldı (24).");
    assert_eq!(limited["event"]["error"]["retry"], false);
    assert!(limited["event"]["error"]["error"]["tr"].as_str().unwrap().contains("adım sınırı"));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_file_blackshard_cannot_give_leaves_its_label_and_a_note_and_never_the_blackshard_address() {
    let mut sc = scene(rules(20)).await;
    sc.fake.lose_files(true);
    sc.fake.turn(Turn {
        answer: "Çizdim.".into(),
        files: vec![FakeFile {
            ext: "png".into(),
            mime: "image/png".into(),
            label: "Deniz feneri".into(),
            bytes: vec![137, 80, 78, 71],
        }],
        ..Turn::default()
    });
    let done = ask(&mut sc, "çiz", None).await;
    let text = done["event"]["text"].as_str().unwrap();
    assert!(!text.contains(&sc.fake.base_url) && !text.contains("/v1/files/"), "{text}");
    assert_eq!(text, "Çizdim.\n\nDeniz feneri (dosya alınamadı)");
    assert!(done["event"]["files"].as_array().is_none_or(|f| f.is_empty()));
    let stored = crate::store::messages(&sc.w.app.db(), done["event"]["conversation_id"].as_i64().unwrap()).unwrap();
    assert!(stored.iter().all(|m| !m.text.contains("/v1/files/")));
}

#[tokio::test(flavor = "multi_thread")]
async fn blackshard_drawings_songs_and_documents_are_kept_here_and_their_links_point_here() {
    let mut sc = scene(rules(20)).await;
    let png = vec![137, 80, 78, 71, 9, 9];
    sc.fake.turn(Turn {
        answer: "İşte yaptıklarım.".into(),
        files: vec![
            FakeFile {
                ext: "png".into(),
                mime: "image/png".into(),
                label: "Deniz feneri".into(),
                bytes: png.clone(),
            },
            FakeFile {
                ext: "mp3".into(),
                mime: "audio/mpeg".into(),
                label: "Gece şarkısı".into(),
                bytes: b"ID3".to_vec(),
            },
            FakeFile {
                ext: "csv".into(),
                mime: "text/csv".into(),
                label: "Fiyatlar".into(),
                bytes: b"a,b".to_vec(),
            },
        ],
        ..Turn::default()
    });
    let from = sc.s.seen.len();
    let done = ask(&mut sc, "çiz, söyle, yaz", None).await;
    let text = done["event"]["text"].as_str().unwrap();
    assert!(!text.contains(&sc.fake.base_url), "{text}");
    assert!(sc.s.seen[from..]
        .iter()
        .filter(|v| v["event"]["type"] == "chat_delta")
        .all(|v| !v["event"]["text"].as_str().unwrap().contains("/v1/files/")));
    let files = done["event"]["files"].as_array().unwrap().clone();
    let kinds: Vec<&str> = files.iter().map(|f| f["kind"].as_str().unwrap()).collect();
    assert_eq!(kinds, vec!["image", "audio", "document"]);
    for f in &files {
        assert!(text.contains(f["url"].as_str().unwrap()), "{text}");
    }
    assert!(text.starts_with("İşte yaptıklarım.\n\n![Deniz feneri](/api/files/"), "{text}");
    let image =
        sc.w.http
            .get(sc.w.url(files[0]["url"].as_str().unwrap()))
            .header("cookie", format!("engram_world={}", sc.cookie))
            .send()
            .await
            .unwrap();
    assert_eq!(image.headers()["content-type"], "image/png");
    assert!(image.headers()["content-disposition"].to_str().unwrap().starts_with("inline"));
    assert_eq!(image.headers()["x-content-type-options"], "nosniff");
    assert_eq!(image.bytes().await.unwrap().to_vec(), png);
    let doc =
        sc.w.http
            .get(sc.w.url(files[2]["url"].as_str().unwrap()))
            .header("cookie", format!("engram_world={}", sc.cookie))
            .send()
            .await
            .unwrap();
    assert!(doc.headers()["content-disposition"].to_str().unwrap().starts_with("attachment"));
    assert_eq!(doc.headers()["content-type"], "application/octet-stream");
    let other = sc.fake.key("k2", Some("p2"));
    let (cookie2, _) = sc.w.signed_in(sc.c, &other).await;
    let (status, _) = call(&sc.w, &cookie2, reqwest::Method::GET, files[0]["url"].as_str().unwrap(), None).await;
    assert_eq!(status, 404, "another person's world never serves it");
}

#[tokio::test(flavor = "multi_thread")]
async fn conversations_are_found_by_title_or_message_text_with_turkish_folding_sorted_and_paged() {
    let mut sc = scene(rules(20)).await;
    sc.fake.turn(Turn {
        answer: "Şafakta IŞIK yanar".into(),
        ..Turn::default()
    });
    let lit = ask(&mut sc, "fener", None).await["event"]["conversation_id"].as_i64().unwrap();
    let titled = ask(&mut sc, "Çağrı'nın doğum günü", None).await["event"]["conversation_id"].as_i64().unwrap();
    for (query, expected) in [
        ("isik", vec![lit]),
        ("ŞAFAK", vec![lit]),
        ("cagri", vec![titled]),
        ("DOĞUM", vec![titled]),
        ("yok-böyle", vec![]),
    ] {
        let (status, page) = call(&sc.w, &sc.cookie, reqwest::Method::GET, &format!("/api/conversations?query={query}"), None).await;
        assert_eq!(status, 200);
        let found: Vec<i64> = page["conversations"]
            .as_array()
            .unwrap()
            .iter()
            .map(|c| c["conversation_id"].as_i64().unwrap())
            .collect();
        assert_eq!(found, expected, "{query}");
        assert_eq!(page["total"], expected.len());
    }
    for n in 0..100 {
        let (status, _) = call(
            &sc.w,
            &sc.cookie,
            reqwest::Method::POST,
            "/api/conversations",
            Some(json!({ "title": format!("boş {n}") })),
        )
        .await;
        assert_eq!(status, 201);
    }
    let (_, page) = call(&sc.w, &sc.cookie, reqwest::Method::GET, "/api/conversations", None).await;
    assert_eq!(page["conversations"].as_array().unwrap().len(), 20);
    assert_eq!(page["total"], 103);
    assert_eq!(page["next_offset"], 20);
    assert_eq!(page["conversations"][0]["title"], "boş 99", "newest first");
    let (_, page) = call(&sc.w, &sc.cookie, reqwest::Method::GET, "/api/conversations?limit=500&offset=0", None).await;
    assert_eq!(page["conversations"].as_array().unwrap().len(), 100);
    assert_eq!(page["next_offset"], 100);
    let (_, last) = call(&sc.w, &sc.cookie, reqwest::Method::GET, "/api/conversations?offset=100&limit=100", None).await;
    assert_eq!(last["conversations"].as_array().unwrap().len(), 3);
    assert!(last["next_offset"].is_null());
    let (_, oldest) = call(&sc.w, &sc.cookie, reqwest::Method::GET, "/api/conversations?sort=oldest&limit=1", None).await;
    assert_eq!(oldest["conversations"][0]["title"], "tanış");
    let other = sc.fake.key("k2", Some("p2"));
    let (cookie2, _) = sc.w.signed_in(sc.c, &other).await;
    let (_, theirs) = call(&sc.w, &cookie2, reqwest::Method::GET, "/api/conversations?query=isik", None).await;
    assert_eq!(theirs["total"], 0, "search never crosses worlds");
}

#[tokio::test(flavor = "multi_thread")]
async fn messages_page_from_the_newest_and_a_streaming_answer_shows_only_what_was_revealed() {
    let mut sc = scene(rules(20)).await;
    let first = ask(&mut sc, "1", None).await;
    let c = first["event"]["conversation_id"].as_i64().unwrap();
    ask(&mut sc, "2", Some(c)).await;
    ask(&mut sc, "3", Some(c)).await;
    let (_, page) = call(
        &sc.w,
        &sc.cookie,
        reqwest::Method::GET,
        &format!("/api/conversations/{c}/messages?limit=2"),
        None,
    )
    .await;
    let seqs: Vec<i64> = page["messages"].as_array().unwrap().iter().map(|m| m["seq"].as_i64().unwrap()).collect();
    assert_eq!(seqs, vec![5, 6]);
    assert_eq!((page["total"].clone(), page["next_offset"].clone()), (json!(6), json!(2)));
    let (_, older) = call(
        &sc.w,
        &sc.cookie,
        reqwest::Method::GET,
        &format!("/api/conversations/{c}/messages?limit=4&offset=2"),
        None,
    )
    .await;
    assert_eq!(older["messages"].as_array().unwrap().len(), 4);
    assert!(older["next_offset"].is_null());
    let pause = Arc::new(Notify::new());
    sc.fake.turn(Turn {
        answer: "Önce bu, sonra şu".into(),
        pause: Some(pause.clone()),
        ..Turn::default()
    });
    let from = sc.s.seen.len();
    say(&mut sc.s, "send", "4", Some(c)).await;
    later(&mut sc.s, from, "the first half", |v| v["event"]["type"] == "chat_delta").await;
    let (_, live) = call(
        &sc.w,
        &sc.cookie,
        reqwest::Method::GET,
        &format!("/api/conversations/{c}/messages?limit=1"),
        None,
    )
    .await;
    assert_eq!(live["messages"][0]["status"], "streaming");
    assert_eq!(live["messages"][0]["text"], "Önce bu,");
    let mut other = sc.w.screen(&sc.cookie).await;
    other.say(json!({ "type": "conversation_open", "conversation_id": c })).await;
    let told = later(&mut other, 0, "the open answer", |v| agent_message(v) && v["event"]["status"] == "streaming").await;
    assert_eq!(told["event"]["text"], "Önce bu,");
    pause.notify_one();
    later(&mut sc.s, from, "the end", settled).await;
    let (status, _) = call(&sc.w, &sc.cookie, reqwest::Method::GET, "/api/conversations/99999/messages", None).await;
    assert_eq!(status, 404);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_conversation_is_renamed_and_deleted_for_good_in_its_own_world_only() {
    let mut sc = scene(rules(20)).await;
    let long = "a".repeat(80);
    sc.fake.turn(Turn {
        answer: "çizdim".into(),
        files: vec![FakeFile {
            ext: "png".into(),
            mime: "image/png".into(),
            label: "Çizim".into(),
            bytes: vec![1, 2, 3],
        }],
        ..Turn::default()
    });
    let (_, att) = upload(&sc.w, &sc.cookie, "not.txt", "text/plain", b"not".to_vec()).await;
    let from = sc.s.seen.len();
    sc.s.say(json!({ "type": "send", "text": long, "attachments": [att["attachment_id"]] })).await;
    let done = later(&mut sc.s, from, "the answer", settled).await;
    let c = done["event"]["conversation_id"].as_i64().unwrap();
    let title = store::conversation(&sc.w.app.db(), c).unwrap().unwrap().1.title;
    assert_eq!(
        title,
        format!("{}…", "a".repeat(59)),
        "a long first message gives a 60-character title that ends in an ellipsis"
    );
    let other = sc.fake.key("k2", Some("p2"));
    let (cookie2, _) = sc.w.signed_in(sc.c, &other).await;
    let (status, _) = call(
        &sc.w,
        &cookie2,
        reqwest::Method::PATCH,
        &format!("/api/conversations/{c}"),
        Some(json!({ "title": "ele geçir" })),
    )
    .await;
    assert_eq!(status, 404);
    let (status, _) = call(&sc.w, &cookie2, reqwest::Method::DELETE, &format!("/api/conversations/{c}"), None).await;
    assert_eq!(status, 404);
    let (status, renamed) = call(
        &sc.w,
        &sc.cookie,
        reqwest::Method::PATCH,
        &format!("/api/conversations/{c}"),
        Some(json!({ "title": "  Yeni ad  " })),
    )
    .await;
    assert_eq!((status, renamed["title"].clone()), (200, json!("Yeni ad")));
    let (status, _) = call(
        &sc.w,
        &sc.cookie,
        reqwest::Method::PATCH,
        &format!("/api/conversations/{c}"),
        Some(json!({ "title": "   " })),
    )
    .await;
    assert_eq!(status, 400);
    let paths: Vec<String> = {
        let db = sc.w.app.db();
        let mut stmt = db.prepare("SELECT path FROM attachments UNION ALL SELECT path FROM files").unwrap();
        let rows = stmt.query_map([], |r| r.get(0)).unwrap();
        rows.map(Result::unwrap).collect()
    };
    assert_eq!(paths.len(), 2);
    assert!(paths.iter().all(|p| std::path::Path::new(p).exists()));
    let mut watcher = sc.w.screen(&sc.cookie).await;
    let (status, _) = call(&sc.w, &sc.cookie, reqwest::Method::DELETE, &format!("/api/conversations/{c}"), None).await;
    assert_eq!(status, 204);
    later(&mut watcher, 0, "the gone conversation", |v| {
        v["event"]["type"] == "conversation_gone" && v["event"]["conversation_id"] == c
    })
    .await;
    let db = sc.w.app.db();
    let left: i64 = db
        .query_row(
            "SELECT (SELECT count(*) FROM messages WHERE conversation_id = ?1) + (SELECT count(*) FROM conversations WHERE id = ?1) + (SELECT count(*) FROM attachments) + (SELECT count(*) FROM files)",
            [c],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(left, 0);
    let indexed: i64 = db
        .query_row("SELECT count(*) FROM messages_fts WHERE messages_fts MATCH 'cizdim'", [], |r| r.get(0))
        .unwrap();
    assert_eq!(indexed, 0);
    drop(db);
    assert!(paths.iter().all(|p| !std::path::Path::new(p).exists()));
    assert!(store::running_jobs(&sc.w.app.db(), sc.world).unwrap().is_empty());
}

#[tokio::test(flavor = "multi_thread")]
async fn the_job_start_note_opens_with_the_info_line_and_brings_the_other_conversations_summaries() {
    let mut sc = scene(rules(20)).await;
    let first = ask(&mut sc, "eski konu", None).await;
    let other = first["event"]["conversation_id"].as_i64().unwrap();
    sc.w.app
        .db()
        .execute(
            "INSERT INTO summary_parts (conversation_id, kind, from_seq, to_seq, text, created_at) VALUES (?1, 'part', 1, 2, ?2, 5)",
            rusqlite::params![other, crate::db::pack("Kişi taşınmayı düşünüyor.")],
        )
        .unwrap();
    let done = ask(&mut sc, "yeni konu", None).await;
    let here = done["event"]["conversation_id"].as_i64().unwrap();
    sc.w.app
        .db()
        .execute(
            "INSERT INTO summary_parts (conversation_id, kind, from_seq, to_seq, text, created_at) VALUES (?1, 'part', 1, 2, ?2, 6)",
            rusqlite::params![here, crate::db::pack("Bu sohbetin kendi özeti.")],
        )
        .unwrap();
    ask(&mut sc, "devam", Some(here)).await;
    let notes: Vec<String> = sc
        .fake
        .calls()
        .into_iter()
        .filter(|(tool, _, _)| tool == crate::hooks::JOB_START)
        .map(|(_, _, a)| a["note"].as_str().unwrap_or("").to_string())
        .collect();
    let last = notes.last().unwrap();
    assert!(last.starts_with(&crate::text::say(Code::NoteHeader, crate::text::Lang::Tr)), "{last}");
    assert!(last.contains("Kişi taşınmayı düşünüyor."));
    assert!(!last.contains("Bu sohbetin kendi özeti."), "{last}");
    assert!(!notes.first().unwrap().contains("Kişi taşınmayı"), "no summaries before there are any");
    let helper = Fake::helper(owner(), "parent", 0);
    assert_eq!(sc.fake.job_start(&helper).await.unwrap(), json!({ "note": "" }), "robots get no note");
}

fn slow(_: &crate::app::App, _: &store::JobRow) -> Option<crate::note::Said> {
    std::thread::sleep(Duration::from_millis(600));
    Some(crate::note::Said::text("yavaş"))
}

fn stuck(_: &crate::app::App, _: &store::JobRow) -> Option<crate::note::Said> {
    std::thread::sleep(Duration::from_millis(4_000));
    Some(crate::note::Said::text("takıldı"))
}

fn fast(_: &crate::app::App, _: &store::JobRow) -> Option<crate::note::Said> {
    Some(crate::note::Said::text("hızlı"))
}

#[tokio::test(flavor = "multi_thread")]
async fn a_note_is_ready_within_a_second_and_skips_what_is_late() {
    let sc = scene(rules(20)).await;
    let job = sc.w.jobs(sc.world).into_iter().next().unwrap();
    let started = Instant::now();
    let note = sc.w.app.note_with(&job, &[fast, slow, slow, fast]).await;
    let second = Duration::from_millis(sc.w.app.rules.note_ms);
    assert_eq!(second, Duration::from_secs(1));
    assert!(
        started.elapsed() < second + Duration::from_millis(150),
        "the note never waits past the second, not even for the part under way: {:?}",
        started.elapsed()
    );
    assert!(note.starts_with(&crate::text::say(Code::NoteHeader, crate::text::Lang::Tr)));
    assert_eq!(note.matches("hızlı").count(), 1, "{note}");
    assert_eq!(note.matches("yavaş").count(), 1, "{note}");
    assert!(sc.w.logs.all().contains("note_cut"));
    let started = Instant::now();
    let stuck = sc.w.app.note_with(&job, &[fast, stuck]).await;
    assert!(
        started.elapsed() < second + Duration::from_millis(150),
        "a part stuck for seconds is cut at the second: {:?}",
        started.elapsed()
    );
    assert_eq!(stuck.matches("hızlı").count(), 1, "{stuck}");
    assert!(!stuck.contains("takıldı"), "{stuck}");
    let summary = store::JobRow { kind: JobKind::Summary, ..job };
    assert_eq!(sc.w.app.note_with(&summary, &[fast]).await, "");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 1)]
async fn a_note_part_that_misses_the_second_blocks_no_runtime_worker() {
    let sc = scene(rules(20)).await;
    let job = sc.w.jobs(sc.world).into_iter().next().unwrap();
    let ticks = Arc::new(std::sync::atomic::AtomicU64::new(0));
    let counting = Arc::clone(&ticks);
    let ticker = tokio::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_millis(20)).await;
            counting.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        }
    });
    let started = Instant::now();
    let note = sc.w.app.note_with(&job, &[stuck]).await;
    let waited = started.elapsed();
    let during = ticks.load(std::sync::atomic::Ordering::SeqCst);
    ticker.abort();
    assert_eq!(note, "");
    assert!(waited < Duration::from_millis(sc.w.app.rules.note_ms + 150), "{waited:?}");
    assert!(
        during >= 10,
        "the one runtime worker kept running other tasks while the part was stuck: {during} ticks in {waited:?}"
    );
    let next = tokio::time::timeout(Duration::from_millis(500), sc.w.app.note_with(&job, &[fast])).await;
    assert!(next.is_ok_and(|n| n.contains("hızlı")), "the next note does not wait for the stuck part");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_job_start_answers_within_the_second_while_the_database_is_held_and_the_job_is_still_recorded() {
    let sc = scene(rules(20)).await;
    let wire: crate::mapping::WireJob = serde_json::from_value(Fake::job("trigger", owner())).unwrap();
    let app = Arc::clone(&sc.w.app);
    let (held, holding) = std::sync::mpsc::channel();
    let holder = std::thread::spawn(move || {
        let db = app.db();
        held.send(()).unwrap();
        std::thread::sleep(Duration::from_millis(1_500));
        drop(db);
    });
    holding.recv().unwrap();
    let (app, connection, asked) = (Arc::clone(&sc.w.app), sc.c, wire.clone());
    let (answer, waited) = tokio::task::spawn_blocking(move || {
        let own = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        own.block_on(async {
            let started = Instant::now();
            let deadline = tokio::time::Instant::now() + Duration::from_millis(app.rules.note_ms);
            let answer = app.job_start(connection, &asked, deadline).await.unwrap();
            (answer, started.elapsed())
        })
    })
    .await
    .unwrap();
    assert_eq!(answer, json!({ "note": "" }));
    assert!(waited < Duration::from_millis(sc.w.app.rules.note_ms + 150), "{waited:?}");
    assert!(sc.w.logs.all().contains("job_start_late"));
    tokio::task::spawn_blocking(move || holder.join().unwrap()).await.unwrap();
    eventually("the late job is still recorded", || {
        store::job_by_blackshard(&sc.w.app.db(), sc.c, &wire.id).unwrap().is_some()
    })
    .await;
}

#[test]
fn a_restart_leaves_no_answer_streaming_and_no_message_waiting_unseen() {
    let conn = rusqlite::Connection::open_in_memory().unwrap();
    crate::db::migrate(&conn, None, crate::db::MIGRATIONS).unwrap();
    let c = store::add_connection(&conn, "a", "http://a", "h").unwrap();
    let w = store::add_world(&conn, c, None).unwrap();
    let conversation = store::add_conversation(&conn, w, "t").unwrap();
    let person = store::add_message(&conn, conversation, crate::protocol::Role::Person, "bekleyen", MessageStatus::Queued, None).unwrap();
    let half = store::add_message(&conn, conversation, crate::protocol::Role::Agent, "", MessageStatus::Streaming, None).unwrap();
    store::finish_message(&conn, half, "yarı", MessageStatus::Streaming, None, None).unwrap();
    let empty = store::add_message(&conn, conversation, crate::protocol::Role::Agent, "", MessageStatus::Streaming, None).unwrap();
    crate::messages::recover(&conn).unwrap();
    let all = store::messages(&conn, conversation).unwrap();
    let by_id = |id| all.iter().find(|m| m.message_id == id).unwrap();
    assert_eq!(by_id(person).status, MessageStatus::Error);
    assert_eq!(by_id(person).error.as_ref().unwrap().error.code, Code::NotSent);
    assert!(by_id(person).error.as_ref().unwrap().retry);
    assert_eq!(by_id(half).status, MessageStatus::Partial);
    assert_eq!(by_id(empty).status, MessageStatus::Error);
}

#[test]
fn a_retry_notice_and_world_state_updates_at_once_never_deadlock_on_the_database_and_screen_locks() {
    let runtime = tokio::runtime::Builder::new_multi_thread().worker_threads(4).enable_all().build().unwrap();
    let (sc, message) = runtime.block_on(async {
        let mut sc = scene(rules(20)).await;
        let answered = ask(&mut sc, "merhaba", None).await;
        let message = answered["event"]["message_id"].as_i64().unwrap();
        (sc, message)
    });
    let (world, (tx, done)) = (sc.world, std::sync::mpsc::channel::<()>());
    let rounds = 3_000;
    let noticing = {
        let (app, tx) = (Arc::clone(&sc.w.app), tx.clone());
        std::thread::spawn(move || {
            for _ in 0..rounds {
                app.notice(world, message, Code::ChatRetrying, None, crate::db::now_ms());
            }
            let _ = tx.send(());
        })
    };
    let stating = {
        let app = Arc::clone(&sc.w.app);
        std::thread::spawn(move || {
            for _ in 0..rounds {
                app.emit_state(world);
                let _ = app.is_open(world);
            }
            let _ = tx.send(());
        })
    };
    let finished = (0..2).all(|_| done.recv_timeout(Duration::from_secs(30)).is_ok());
    if !finished {
        std::mem::forget(sc);
        std::mem::forget(runtime);
        panic!("a retry notice and a world state update deadlocked on the database and screen locks");
    }
    noticing.join().unwrap();
    stating.join().unwrap();
    runtime.block_on(async move { drop(sc) });
}
