use std::sync::Arc;

use serde_json::{json, Value};
use tokio::sync::Notify;

use super::body::{paced, scene, Scene};
use crate::testkit::{FakeApproval, FakeTool, Turn};

async fn call(sc: &Scene, path: &str) -> (u16, Value, String) {
    let response =
        sc.w.http
            .get(sc.w.url(path))
            .header("cookie", format!("engram_world={}", sc.cookie))
            .send()
            .await
            .unwrap();
    let status = response.status().as_u16();
    let disposition = response
        .headers()
        .get("content-disposition")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();
    let text = response.text().await.unwrap_or_default();
    (status, serde_json::from_str(&text).unwrap_or(Value::String(text)), disposition)
}

async fn after(sc: &mut Scene, from: usize, what: &str, check: impl Fn(&Value) -> bool) -> Value {
    if let Some(found) = sc.s.seen.iter().skip(from).find(|v| check(v)).cloned() {
        return found;
    }
    let deadline = tokio::time::Instant::now() + crate::testkit::LONG;
    loop {
        match sc.s.next_before(deadline).await {
            Some(v) if check(&v) => return v,
            Some(_) => {}
            None => panic!("the screen went quiet before {what}"),
        }
    }
}

async fn asked(sc: &mut Scene, text: &str, conversation: Option<i64>) -> Value {
    let mut said = json!({ "type": "send", "text": text });
    if let Some(c) = conversation {
        said["conversation_id"] = json!(c);
    }
    let from = sc.s.seen.len();
    sc.s.say(said).await;
    let person = after(sc, from, "the person's message", |v| {
        v["event"]["type"] == "message" && v["event"]["role"] == "person" && v["event"]["text"] == text
    })
    .await;
    let c = person["event"]["conversation_id"].clone();
    after(sc, from, "the answer", |v| {
        v["event"]["type"] == "message"
            && v["event"]["role"] == "agent"
            && v["event"]["conversation_id"] == c
            && v["event"]["status"] != "streaming"
            && v["event"]["status"] != "queued"
    })
    .await
}

#[tokio::test(flavor = "multi_thread")]
async fn an_answer_carries_its_tokens_and_how_long_it_took() {
    let mut sc = scene(paced(20)).await;
    sc.fake.turn(Turn {
        answer: "Kısa cevap".into(),
        prompt_tokens: Some(40),
        ..Turn::default()
    });
    let done = asked(&mut sc, "say", None).await;
    assert_eq!(done["event"]["usage"], json!({ "prompt": 40, "completion": 2, "total": 42 }));
    assert!(done["event"]["took_ms"].as_i64().unwrap() >= 0);
    let c = done["event"]["conversation_id"].as_i64().unwrap();
    let (_, page, _) = call(&sc, &format!("/api/conversations/{c}/messages?offset=0")).await;
    let list = page["messages"].as_array().unwrap();
    assert!(
        list[0]["usage"].is_null() && list[0]["took_ms"].is_null(),
        "the person's own message has no usage"
    );
    assert_eq!(list[1]["usage"]["total"], 42);
}

#[tokio::test(flavor = "multi_thread")]
async fn the_list_shows_the_last_message_and_an_unread_answer_until_it_is_read() {
    let mut sc = scene(paced(20)).await;
    sc.fake.turn(Turn {
        answer: "Deniz **feneri** yanıyor".into(),
        ..Turn::default()
    });
    let done = asked(&mut sc, "fener", None).await;
    let c = done["event"]["conversation_id"].as_i64().unwrap();
    let (_, page, _) = call(&sc, "/api/conversations").await;
    let row = page["conversations"]
        .as_array()
        .unwrap()
        .iter()
        .find(|v| v["conversation_id"] == c)
        .unwrap()
        .clone();
    assert_eq!(
        row["preview"],
        json!({ "role": "agent", "text": "Deniz feneri yanıyor", "status": "done", "files": 0 })
    );
    assert_eq!(row["unread"], true);
    assert!(page["unread"].as_i64().unwrap() >= 1);
    let before = page["unread"].as_i64().unwrap();
    let from = sc.s.seen.len();
    sc.s.say(json!({ "type": "read", "conversation_id": c })).await;
    let read = after(&mut sc, from, "the read row", |v| {
        v["event"]["type"] == "conversation" && v["event"]["conversation_id"] == c && v["event"]["preview"]["role"] == "agent"
    })
    .await;
    assert_eq!(read["event"]["unread"], false);
    let (_, page, _) = call(&sc, "/api/conversations").await;
    assert_eq!(page["unread"].as_i64().unwrap(), before - 1);
    sc.fake.turn(Turn {
        answer: "İkinci".into(),
        ..Turn::default()
    });
    asked(&mut sc, "devam", Some(c)).await;
    let (_, page, _) = call(&sc, "/api/conversations").await;
    let row = page["conversations"]
        .as_array()
        .unwrap()
        .iter()
        .find(|v| v["conversation_id"] == c)
        .unwrap()
        .clone();
    assert_eq!(row["unread"], true, "a new answer after the person wrote is unread again");
}

#[tokio::test(flavor = "multi_thread")]
async fn an_approval_names_the_command_and_the_conversation_it_waits_in() {
    let mut sc = scene(paced(20)).await;
    let gate = Arc::new(Notify::new());
    sc.fake.turn(Turn {
        answer: "Çalıştı".into(),
        tools: vec![FakeTool {
            name: "shell_run".into(),
            input: json!({ "command": "ls -la /tmp" }),
            result: json!({ "output": "x", "exit_code": 0 }).to_string(),
        }],
        approvals: vec![FakeApproval {
            tool: 0,
            state: "allowed",
            gate: Some(gate.clone()),
            suggestion: None,
        }],
        ..Turn::default()
    });
    sc.s.say(json!({ "type": "send", "text": "komut" })).await;
    let person =
        sc.s.until("the person's message", |v| v["event"]["type"] == "message" && v["event"]["text"] == "komut")
            .await;
    let waiting =
        sc.s.until("the approval", |v| v["event"]["type"] == "approval" && v["event"]["state"] == "waiting")
            .await;
    let input: Value = serde_json::from_str(waiting["event"]["input"].as_str().unwrap()).unwrap();
    assert_eq!(input["command"], "ls -la /tmp");
    assert_eq!(waiting["event"]["conversation_id"], person["event"]["conversation_id"]);
    assert!(waiting["event"]["robot"].is_null());
    gate.notify_one();
    sc.s.until("settled", |v| v["event"]["type"] == "approval" && v["event"]["state"] == "allowed")
        .await;
}

#[tokio::test(flavor = "multi_thread")]
async fn an_approval_the_person_denies_leaves_its_step_not_approved_apart_from_a_world_deny_and_never_cancelled() {
    let mut sc = scene(paced(20)).await;
    sc.fake.turn(Turn {
        answer: "Reddedildi, çalıştırmadım.".into(),
        tools: vec![FakeTool {
            name: "shell_run".into(),
            input: json!({ "command": "rm -rf /tmp/eski" }),
            result: json!({ "output": "", "exit_code": 0 }).to_string(),
        }],
        approvals: vec![FakeApproval {
            tool: 0,
            state: "denied",
            gate: None,
            suggestion: None,
        }],
        ..Turn::default()
    });
    sc.s.say(json!({ "type": "send", "text": "sil" })).await;
    let denied =
        sc.s.until("the step you did not approve", |v| {
            v["event"]["type"] == "step" && v["event"]["name"] == "shell_run" && v["event"]["status"] == "declined"
        })
        .await;
    let job = denied["event"]["job_id"].as_str().unwrap().to_string();
    sc.s.until("the answer", |v| v["event"]["type"] == "message" && v["event"]["status"] == "done")
        .await;
    let (_, page, _) = call(&sc, &format!("/api/activity?job={job}")).await;
    let statuses: Vec<Value> = page["records"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|r| r["name"] == "shell_run")
        .map(|r| r["status"].clone())
        .collect();
    assert_eq!(
        statuses,
        vec![json!("declined")],
        "the cancelled tool end after your denial keeps the step not approved"
    );
    assert!(crate::activity::STATUSES.contains(&"denied") && crate::activity::STATUSES.contains(&"declined"));
}

#[tokio::test(flavor = "multi_thread")]
async fn an_artifact_is_read_back_from_blackshard_at_its_latest_version() {
    let mut sc = scene(paced(20)).await;
    sc.fake.turn(Turn {
        answer: "Yazdım".into(),
        tools: vec![
            FakeTool {
                name: "artifact_create".into(),
                input: json!({ "title": "Notlar", "kind": "document", "content": "ilk sürüm v1" }),
                result: json!({ "artifact": { "id": "a1", "title": "Notlar", "kind": "document", "version": 1 } }).to_string(),
            },
            FakeTool {
                name: "artifact_str_replace".into(),
                input: json!({ "id": "a1", "old_str": "v1", "new_str": "v2 düzeltildi" }),
                result: json!({ "artifact": { "id": "a1", "title": "Notlar", "kind": "document", "version": 2 } }).to_string(),
            },
        ],
        ..Turn::default()
    });
    asked(&mut sc, "yaz", None).await;
    let (status, body, disposition) = call(&sc, "/api/artifacts/a1?format=md").await;
    assert_eq!(status, 200);
    assert_eq!(body, Value::String("ilk sürüm v2 düzeltildi".into()));
    assert!(disposition.starts_with("inline"));
    let (_, _, disposition) = call(&sc, "/api/artifacts/a1?format=md&download=1").await;
    assert!(disposition.starts_with("attachment"));
    assert_eq!(call(&sc, "/api/artifacts/..%2Fx?format=md").await.0, 400);
    assert_eq!(call(&sc, "/api/artifacts/a1?format=x%2Fy").await.0, 400);
    assert_eq!(call(&sc, "/api/artifacts/zz?format=md").await.0, 404);
}

#[tokio::test(flavor = "multi_thread")]
async fn every_tool_step_is_pushed_to_the_screen_when_it_starts_and_when_it_ends() {
    let mut sc = scene(paced(20)).await;
    sc.fake.turn(Turn {
        answer: "Aradım".into(),
        tools: vec![FakeTool {
            name: "web_search".into(),
            input: json!({ "query": "fener" }),
            result: json!({ "results": [{ "title": "Fener", "url": "https://example.com/f" }] }).to_string(),
        }],
        ..Turn::default()
    });
    let from = sc.s.seen.len();
    let done = asked(&mut sc, "ara", None).await;
    let job = done["event"]["job_id"].clone();
    let steps: Vec<Value> = sc.s.seen[from..].iter().filter(|v| v["event"]["type"] == "step").cloned().collect();
    let states: Vec<(Value, Value)> = steps.iter().map(|v| (v["event"]["name"].clone(), v["event"]["status"].clone())).collect();
    assert_eq!(states, vec![(json!("web_search"), json!("running")), (json!("web_search"), json!("done"))]);
    assert!(steps.iter().all(|v| v["event"]["job_id"] == job));
    let result: Value = serde_json::from_str(steps[1]["event"]["result"].as_str().unwrap()).unwrap();
    assert_eq!(result["results"][0]["url"], "https://example.com/f");
    assert_eq!(steps[0]["event"]["id"], steps[1]["event"]["id"]);
}

#[tokio::test(flavor = "multi_thread")]
async fn an_answer_lists_the_robots_it_sent_with_their_reports() {
    let mut sc = scene(paced(20)).await;
    sc.fake.turn(Turn {
        answer: "Hepsi geldi".into(),
        run: Some(crate::testkit::FakeRun {
            run_id: "r-crew".into(),
            robots: vec![
                crate::testkit::FakeRobot {
                    title: "Kaynak bul".into(),
                    report: "üç kaynak".into(),
                    ..Default::default()
                },
                crate::testkit::FakeRobot {
                    title: "Özetle".into(),
                    report: "kısa özet".into(),
                    ..Default::default()
                },
            ],
            wait: true,
        }),
        ..Turn::default()
    });
    let done = asked(&mut sc, "robotlarla araştır", None).await;
    sc.fake.until_robots_done("r-crew", std::time::Duration::from_secs(5)).await;
    tokio::time::sleep(std::time::Duration::from_millis(400)).await;
    let job = done["event"]["job_id"].as_str().unwrap().to_string();
    let (status, crew, _) = call(&sc, &format!("/api/robots?job={job}")).await;
    assert_eq!(status, 200);
    let rows: Vec<(Value, Value)> = crew.as_array().unwrap().iter().map(|r| (r["title"].clone(), r["status"].clone())).collect();
    assert_eq!(rows, vec![(json!("Kaynak bul"), json!("done")), (json!("Özetle"), json!("done"))]);
    assert!(crew[0]["report"].as_str().unwrap().contains("üç kaynak"));
    assert!(crew[0]["steps"].is_i64(), "each robot carries its step count");
    assert_eq!(crew[0]["tool"], Value::Null, "a finished robot runs no tool");
    let foreign =
        sc.w.http
            .get(sc.w.url(&format!("/api/robots?job={job}")))
            .header("cookie", format!("engram_world={}", sc.cookie))
            .header("origin", "http://evil.example")
            .send()
            .await
            .unwrap();
    assert_ne!(foreign.status().as_u16(), 200, "another origin can't read the robots");
    assert_eq!(call(&sc, "/api/robots").await.0, 400);
    let (_, none, _) = call(&sc, "/api/robots?job=yok").await;
    assert_eq!(none, json!([]));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_message_tells_whether_it_reached_out_or_a_named_trigger_brought_it() {
    let sc = scene(paced(20)).await;
    let id = sc.w.app.deliver(sc.world, "Aklıma geldin.", crate::wake::ORIGIN_REACH, None).unwrap();
    let view = crate::store::message(&sc.w.app.db(), id).unwrap().unwrap();
    assert_eq!((view.origin.as_deref(), view.origin_title.as_deref()), (Some("reach_out"), None));
    {
        let db = sc.w.app.db();
        db.execute(
            "INSERT INTO jobs (id, world_id, connection_id, kind, title, status, started_at) VALUES ('tj', ?1, ?2, 'trigger', 'Sabah özeti', 'done', 1)",
            rusqlite::params![sc.world, sc.c],
        )
        .unwrap();
    }
    let id =
        sc.w.app
            .deliver(sc.world, "Günaydın, özet hazır.", crate::wake::ORIGIN_TRIGGER, Some("tj"))
            .unwrap();
    let view = crate::store::message(&sc.w.app.db(), id).unwrap().unwrap();
    assert_eq!((view.origin.as_deref(), view.origin_title.as_deref()), (Some("trigger"), Some("Sabah özeti")));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_drawing_in_progress_pushes_its_stage_and_percent_from_blackshards_feed() {
    let mut sc = scene(paced(20)).await;
    let hold = Arc::new(Notify::new());
    sc.fake.turn(Turn {
        answer: "Çizdim".into(),
        tools: vec![FakeTool {
            name: "draw".into(),
            input: json!({ "title": "Fener", "prompt": "gece" }),
            result: json!({ "drawing_id": "d1", "title": "Fener" }).to_string(),
        }],
        progress: vec![("load".into(), 0.1), ("draw".into(), 0.4), ("draw".into(), 0.8)],
        progress_hold: Some(hold.clone()),
        ..Turn::default()
    });
    let from = sc.s.seen.len();
    sc.s.say(json!({ "type": "send", "text": "çiz" })).await;
    let last = after(&mut sc, from, "the last progress", |v| {
        v["event"]["type"] == "progress" && v["event"]["progress"] == 0.8
    })
    .await;
    assert_eq!((last["event"]["tool"].clone(), last["event"]["stage"].clone()), (json!("draw"), json!("draw")));
    let step = sc.s.seen[from..]
        .iter()
        .find(|v| v["event"]["type"] == "step" && v["event"]["name"] == "draw")
        .cloned()
        .unwrap();
    assert_eq!(last["event"]["job_id"], step["event"]["job_id"]);
    hold.notify_one();
    after(&mut sc, from, "the answer", |v| {
        v["event"]["type"] == "message" && v["event"]["role"] == "agent" && v["event"]["status"] == "done"
    })
    .await;
}

#[tokio::test(flavor = "multi_thread")]
async fn old_progress_in_blackshards_feed_and_progress_from_nowhere_never_reach_the_screen() {
    let mut sc = scene(paced(20)).await;
    for i in 0..300 {
        let conversation = if i % 6 == 0 { None } else { Some("work-k1") };
        sc.fake.feed(
            "tool.progress",
            conversation,
            json!({ "job": "old", "tool": "draw", "stage": "save", "progress": 0.99 }),
        );
    }
    let hold = Arc::new(Notify::new());
    sc.fake.turn(Turn {
        answer: "Çizdim".into(),
        tools: vec![FakeTool {
            name: "draw".into(),
            input: json!({ "title": "Fener", "prompt": "gece" }),
            result: json!({ "drawing_id": "d1", "title": "Fener" }).to_string(),
        }],
        progress: vec![("load".into(), 0.1), ("draw".into(), 0.4)],
        progress_hold: Some(hold.clone()),
        ..Turn::default()
    });
    let from = sc.s.seen.len();
    sc.s.say(json!({ "type": "send", "text": "çiz" })).await;
    after(&mut sc, from, "the live progress", |v| {
        v["event"]["type"] == "progress" && v["event"]["progress"] == 0.4
    })
    .await;
    sc.fake.feed(
        "tool.progress",
        None,
        json!({ "job": "gen-9", "tool": "draw", "stage": "elsewhere", "progress": 0.7 }),
    );
    tokio::time::sleep(std::time::Duration::from_millis(600)).await;
    sc.fake.feed(
        "tool.progress",
        Some("work-k1"),
        json!({ "job": "gen-1", "tool": "draw", "stage": "draw", "progress": 0.6 }),
    );
    after(&mut sc, from, "the progress after the stray one", |v| {
        v["event"]["type"] == "progress" && v["event"]["progress"] == 0.6
    })
    .await;
    let shown: Vec<(Value, Value)> = sc.s.seen[from..]
        .iter()
        .filter(|v| v["event"]["type"] == "progress")
        .map(|v| (v["event"]["stage"].clone(), v["event"]["progress"].clone()))
        .collect();
    let live = [(json!("load"), json!(0.1)), (json!("draw"), json!(0.4)), (json!("draw"), json!(0.6))];
    assert!(shown.iter().all(|p| live.contains(p)), "{shown:?}");
    assert_eq!(shown.last(), Some(&live[2]), "{shown:?}");
    let asks = sc.fake.feed_asks();
    assert!(
        !asks.is_empty() && asks.iter().all(|q| q.get("conversation").map(String::as_str) == Some("work-k1")),
        "{asks:?}"
    );
    hold.notify_one();
    after(&mut sc, from, "the answer", |v| {
        v["event"]["type"] == "message" && v["event"]["role"] == "agent" && v["event"]["status"] == "done"
    })
    .await;
}

#[tokio::test(flavor = "multi_thread")]
async fn notification_kinds_can_be_turned_off_one_by_one() {
    let sc = scene(paced(20)).await;
    let r =
        sc.w.http
            .patch(sc.w.url("/api/preferences"))
            .header("cookie", format!("engram_world={}", sc.cookie))
            .json(&json!({ "alerts": { "robots": false } }))
            .send()
            .await
            .unwrap();
    let body: Value = r.json().await.unwrap();
    assert_eq!(body["alerts"], json!({ "waiting": true, "triggers": true, "proactive": true, "robots": false }));
    let (_, again, _) = call(&sc, "/api/preferences").await;
    assert_eq!(again["alerts"]["robots"], false);
}

#[tokio::test(flavor = "multi_thread")]
async fn the_chosen_reasoning_effort_goes_with_every_chat_request() {
    let mut sc = scene(paced(20)).await;
    asked(&mut sc, "önce", None).await;
    assert!(
        sc.fake.chats().last().unwrap().0.get("reasoning_effort").is_none(),
        "nothing is sent until the person picks one"
    );
    let r =
        sc.w.http
            .patch(sc.w.url("/api/preferences"))
            .header("cookie", format!("engram_world={}", sc.cookie))
            .json(&json!({ "effort": "high" }))
            .send()
            .await
            .unwrap();
    assert_eq!(r.json::<Value>().await.unwrap()["effort"], "high");
    asked(&mut sc, "sonra", None).await;
    assert_eq!(sc.fake.chats().last().unwrap().0["reasoning_effort"], "high");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_dictated_recording_goes_to_blackshard_as_input_audio() {
    let mut sc = scene(paced(20)).await;
    let response =
        sc.w.http
            .post(sc.w.url("/api/attachments?name=kayit.webm"))
            .header("cookie", format!("engram_world={}", sc.cookie))
            .header("content-type", "audio/webm")
            .body(vec![26, 69, 223, 163])
            .send()
            .await
            .unwrap();
    let a: Value = response.json().await.unwrap();
    let from = sc.s.seen.len();
    sc.s.say(json!({ "type": "send", "text": "", "attachments": [a["attachment_id"]] })).await;
    after(&mut sc, from, "the answer", |v| {
        v["event"]["type"] == "message" && v["event"]["role"] == "agent" && v["event"]["status"] == "done"
    })
    .await;
    let body = sc.fake.chats().last().unwrap().0.clone();
    let parts = body["messages"].as_array().unwrap().last().unwrap()["content"].clone();
    assert_eq!(parts[0]["type"], "input_audio");
    assert_eq!(parts[0]["input_audio"]["format"], "webm");
    assert_eq!(parts[0]["input_audio"]["data"], "GkXfow==");
}

#[tokio::test(flavor = "multi_thread")]
async fn an_attached_text_document_says_how_many_characters_it_has() {
    let sc = scene(paced(20)).await;
    let up = |name: &'static str, mime: &'static str, bytes: Vec<u8>| {
        sc.w.http
            .post(sc.w.url(&format!("/api/attachments?name={name}")))
            .header("cookie", format!("engram_world={}", sc.cookie))
            .header("content-type", mime)
            .body(bytes)
            .send()
    };
    let text: Value = up("not.md", "text/markdown", "Merhaba dünya".as_bytes().to_vec())
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(text["chars"], 13);
    let image: Value = up("a.png", "image/png", vec![137, 80, 78, 71]).await.unwrap().json().await.unwrap();
    assert!(image["chars"].is_null());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_robots_row_never_makes_a_conversation_unread() {
    let mut sc = scene(paced(20)).await;
    sc.fake.turn(Turn {
        answer: "tamam".into(),
        ..Turn::default()
    });
    let done = asked(&mut sc, "selam", None).await;
    let c = done["event"]["conversation_id"].as_i64().unwrap();
    let from = sc.s.seen.len();
    sc.s.say(json!({ "type": "read", "conversation_id": c })).await;
    after(&mut sc, from, "the read row", |v| {
        v["event"]["type"] == "conversation" && v["event"]["conversation_id"] == c && v["event"]["unread"] == false
    })
    .await;
    let (_, before, _) = call(&sc, "/api/conversations").await;
    crate::store::add_message(
        &sc.w.app.db(),
        c,
        crate::protocol::Role::Robots,
        "Robotlar işini bitirdi",
        crate::protocol::MessageStatus::Done,
        None,
    )
    .unwrap();
    let (_, page, _) = call(&sc, "/api/conversations").await;
    let row = page["conversations"]
        .as_array()
        .unwrap()
        .iter()
        .find(|v| v["conversation_id"] == c)
        .unwrap()
        .clone();
    assert_eq!(row["unread"], false);
    assert_eq!(page["unread"], before["unread"]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_conversation_lists_its_background_commands_and_robots_and_a_made_file_answers_from_its_record() {
    let mut sc = scene(paced(20)).await;
    let held = Arc::new(Notify::new());
    sc.fake.keep_file("d7.png", "image/png", vec![137, 80, 78, 71]);
    sc.fake.turn(Turn {
        answer: "Sunucu açık".into(),
        tools: vec![
            FakeTool {
                name: "task_create".into(),
                input: json!({ "title": "Sunucuyu izle" }),
                result: json!({ "task": { "id": "t-izle", "title": "Sunucuyu izle" }, "hint": "" }).to_string(),
            },
            FakeTool {
                name: "shell_run".into(),
                input: json!({ "command": "npm run dev", "background": true }),
                result: json!({ "job_id": "s1", "status": "running", "cwd": "/work" }).to_string(),
            },
            FakeTool {
                name: "shell_output".into(),
                input: json!({ "job_id": "s1" }),
                result: json!({ "job_id": "s1", "status": "running", "exit_code": null, "output": "ready\n" }).to_string(),
            },
            FakeTool {
                name: "computer".into(),
                input: json!({ "action": "left_click" }),
                result: "{}".into(),
            },
        ],
        holds: vec![(3, held.clone())],
        ..Turn::default()
    });
    let from = sc.s.seen.len();
    sc.s.say(json!({ "type": "send", "text": "sunucuyu aç" })).await;
    let running = after(&mut sc, from, "the computer step", |v| {
        v["event"]["type"] == "step" && v["event"]["name"] == "computer" && v["event"]["status"] == "running"
    })
    .await;
    assert_eq!(
        serde_json::from_str::<Value>(running["event"]["input"].as_str().unwrap()).unwrap()["action"],
        "left_click"
    );
    let conversation = sc.s.seen[from..].iter().find_map(|v| v["event"]["conversation_id"].as_i64()).unwrap();
    let (status, view, _) = call(&sc, &format!("/api/background?conversation={conversation}")).await;
    assert_eq!(status, 200);
    assert_eq!(
        (
            view["jobs"][0]["command"].clone(),
            view["jobs"][0]["status"].clone(),
            view["jobs"][0]["output"].clone()
        ),
        (json!("npm run dev"), json!("running"), json!("ready\n"))
    );
    assert_eq!(view["robots"], json!([]));
    assert_eq!(view["tasks"], json!(["t-izle"]));
    held.notify_one();
    after(&mut sc, from, "the answer", |v| {
        v["event"]["type"] == "message" && v["event"]["role"] == "agent" && v["event"]["status"] == "done"
    })
    .await;
    assert_eq!(call(&sc, "/api/background").await.0, 400);
    let (_, other, _) = call(&sc, "/api/background?conversation=999").await;
    assert_eq!(other, json!({ "robots": [], "jobs": [], "tasks": [] }));
    assert_eq!(call(&sc, "/api/made/file/d7?ext=png").await.0, 200);
    assert_eq!(call(&sc, "/api/made/file/d8?ext=png").await.0, 404);
}
