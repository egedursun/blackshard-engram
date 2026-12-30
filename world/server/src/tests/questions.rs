use serde_json::{json, Value};

use super::body::{paced, scene, Scene};
use crate::rules::AGENT;
use crate::testkit::fake::FakePicture;
use crate::testkit::{of_type, FakeTool, Turn};

async fn post(sc: &Scene, path: &str, body: Value) -> (u16, Value) {
    let response =
        sc.w.http
            .post(sc.w.url(path))
            .header("cookie", format!("engram_world={}", sc.cookie))
            .json(&body)
            .send()
            .await
            .unwrap();
    let status = response.status().as_u16();
    (status, response.json().await.unwrap_or(Value::Null))
}

async fn get(sc: &Scene, path: &str, cookie: bool) -> (u16, String, Vec<u8>) {
    let mut request = sc.w.http.get(sc.w.url(path));
    if cookie {
        request = request.header("cookie", format!("engram_world={}", sc.cookie));
    }
    let response = request.send().await.unwrap();
    let status = response.status().as_u16();
    let mime = response.headers().get("content-type").and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
    (status, mime, response.bytes().await.unwrap_or_default().to_vec())
}

fn ask_tool() -> FakeTool {
    FakeTool {
        name: "ask_user".into(),
        input: json!({ "questions": [{ "question": "Çay mı kahve mi?", "header": "İçecek", "options": [{ "label": "Çay" }, { "label": "Kahve", "description": "sade" }] }] }),
        result: String::new(),
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_question_waits_in_the_panel_the_body_waits_for_you_and_the_answer_reaches_blackshard() {
    let mut sc = scene(paced(20)).await;
    sc.fake.turn(Turn {
        answer: "Çay iyi seçim.".into(),
        tools: vec![ask_tool()],
        ..Turn::default()
    });
    let from = sc.s.mark();
    sc.s.say(json!({ "type": "send", "text": "ne içeyim?" })).await;
    let waiting =
        sc.s.until("the question", |v| v["event"]["type"] == "question" && v["event"]["state"] == "waiting")
            .await;
    let question = waiting["event"].clone();
    assert_eq!(question["questions"][0]["question"], "Çay mı kahve mi?");
    assert_eq!(question["questions"][0]["header"], "İçecek");
    assert_eq!(question["questions"][0]["options"][1]["description"], "sade");
    assert_eq!(question["questions"][0]["multi_select"], false);
    assert!(question["conversation_id"].as_i64().is_some(), "{question}");
    let wait =
        sc.s.until_from(from, "the body waits for you", |v| {
            v["event"]["type"] == "animation_start" && v["event"]["actor"] == AGENT && v["event"]["animation"] == "answer_wait"
        })
        .await;
    assert_eq!(sc.fake.chats().last().unwrap().0["questions"], true);
    let snapshot = {
        let mut again = sc.w.screen(&sc.cookie).await;
        again.until("snapshot", of_type("snapshot")).await
    };
    assert_eq!(snapshot["event"]["questions"][0]["question_id"], question["question_id"]);
    let agent = snapshot["event"]["actors"]
        .as_array()
        .unwrap()
        .iter()
        .find(|a| a["actor"] == AGENT)
        .unwrap()
        .clone();
    let mut shown = wait["event"].clone();
    shown.as_object_mut().unwrap().remove("type");
    assert_eq!(
        agent["animation"], shown,
        "a reconnecting screen sees the body waiting for you, as the live screen does"
    );
    let id = question["question_id"].as_str().unwrap().to_string();
    let path = format!("/api/questions/{id}/answer");
    assert_eq!(
        post(&sc, &path, json!({ "answers": [{ "choices": ["Su"], "other": null }] })).await.0,
        400,
        "an unknown choice never leaves the world"
    );
    assert_eq!(post(&sc, &path, json!({ "answers": [] })).await.0, 400);
    assert_eq!(
        post(&sc, "/api/questions/nope/answer", json!({ "answers": [{ "choices": ["Çay"] }] })).await.0,
        404
    );
    assert!(sc.fake.questions_answered().is_empty());
    assert_eq!(sc.fake.questions_waiting().len(), 1);
    let answering = sc.s.mark();
    let (status, body) = post(&sc, &path, json!({ "answers": [{ "choices": ["Çay"], "other": null }] })).await;
    assert_eq!((status, body), (200, json!({ "answered": true })));
    assert_eq!(
        sc.fake.questions_answered(),
        vec![(id.clone(), json!({ "answers": [{ "choices": ["Çay"], "other": null }] }))]
    );
    let settled =
        sc.s.until("the question is answered", |v| {
            v["event"]["type"] == "question" && v["event"]["state"] != "waiting"
        })
        .await;
    assert_eq!(settled["event"]["state"], "answered");
    let waved =
        sc.s.seen
            .iter()
            .position(|v| v["event"]["type"] == "animation_start" && v["event"]["animation"] == "answer_wait")
            .unwrap();
    sc.s.until_from(answering, "the phone again once answered", |v| {
        v["event"]["type"] == "animation_start" && v["event"]["actor"] == AGENT && v["event"]["animation"] == "ask_user"
    })
    .await;
    assert!(
        sc.s.seen
            .iter()
            .rposition(|v| v["event"]["type"] == "animation_start" && v["event"]["animation"] == "ask_user")
            .unwrap()
            > waved
    );
    let done =
        sc.s.until("the answer", |v| {
            v["event"]["type"] == "message"
                && v["event"]["role"] == "agent"
                && v["event"]["status"] == "done"
                && v["event"]["conversation_id"] == question["conversation_id"]
                && v["event"]["text"] != ""
        })
        .await;
    assert_eq!(done["event"]["text"], "Çay iyi seçim.");
    let step =
        sc.s.seen
            .iter()
            .rev()
            .find(|v| v["event"]["type"] == "step" && v["event"]["name"] == "ask_user")
            .unwrap();
    assert_eq!(step["event"]["status"], "done");
    let result: Value = serde_json::from_str(step["event"]["result"].as_str().unwrap()).unwrap();
    assert_eq!(result["answers"][0]["answer"], "Çay");
    assert_eq!(
        post(&sc, &path, json!({ "answers": [{ "choices": ["Çay"] }] })).await.0,
        404,
        "an answered question is gone"
    );
    assert!(sc.w.app.asking.of(sc.world).is_empty());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_question_left_unanswered_goes_when_the_person_stops_the_turn() {
    let mut sc = scene(paced(20)).await;
    sc.fake.turn(Turn {
        answer: "hiç".into(),
        tools: vec![ask_tool()],
        ..Turn::default()
    });
    sc.s.say(json!({ "type": "send", "text": "sor bana" })).await;
    let waiting =
        sc.s.until("the question", |v| v["event"]["type"] == "question" && v["event"]["state"] == "waiting")
            .await;
    sc.s.say(json!({ "type": "stop", "conversation_id": waiting["event"]["conversation_id"] }))
        .await;
    let gone =
        sc.s.until("the question goes", |v| v["event"]["type"] == "question" && v["event"]["state"] != "waiting")
            .await;
    assert_eq!(gone["event"]["state"], "gone");
    assert_eq!(gone["event"]["question_id"], waiting["event"]["question_id"]);
    crate::testkit::eventually("no question is left", || sc.w.app.asking.of(sc.world).is_empty()).await;
    assert!(sc.fake.questions_answered().is_empty());
}

#[tokio::test(flavor = "multi_thread")]
async fn the_images_a_tool_saw_are_kept_on_its_record_and_fetched_only_through_the_world() {
    let mut sc = scene(paced(20)).await;
    let bytes = vec![137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3];
    sc.fake.turn(Turn {
        answer: "Fenere baktım.".into(),
        tools: vec![
            FakeTool {
                name: "view_photos".into(),
                input: json!({ "photo_ids": ["p1"] }),
                result: "{\"photo_id\":\"p1\",\"taken_on\":\"2024-06-01\",\"user_caption\":\"Fener\"}\n\n[image]".into(),
            },
            FakeTool {
                name: "shell_run".into(),
                input: json!({ "command": "ls" }),
                result: json!({ "output": "a" }).to_string(),
            },
        ],
        pictures: vec![(
            0,
            vec![FakePicture {
                mime: "image/png".into(),
                bytes: bytes.clone(),
                width: Some(640),
                height: Some(480),
            }],
        )],
        ..Turn::default()
    });
    super::answered(&mut sc.s, "fenere bak").await;
    let step =
        sc.s.seen
            .iter()
            .rev()
            .find(|v| v["event"]["type"] == "step" && v["event"]["name"] == "view_photos" && v["event"]["status"] == "done")
            .unwrap()
            .clone();
    assert_eq!(step["event"]["images"], json!([{ "mime": "image/png", "width": 640, "height": 480 }]));
    assert!(!step.to_string().contains("/v1/files"), "the screen never learns BlackShard's file paths");
    let shell =
        sc.s.seen
            .iter()
            .rev()
            .find(|v| v["event"]["type"] == "step" && v["event"]["name"] == "shell_run" && v["event"]["status"] == "done")
            .unwrap();
    assert!(shell["event"].get("images").is_none());
    let record = step["event"]["id"].as_i64().unwrap();
    let (status, mime, got) = get(&sc, &format!("/api/tool-images/{record}/0"), true).await;
    assert_eq!((status, mime.as_str(), got), (200, "image/png", bytes));
    assert_eq!(get(&sc, &format!("/api/tool-images/{record}/1"), true).await.0, 404);
    assert_eq!(get(&sc, &format!("/api/tool-images/{}/0", shell["event"]["id"]), true).await.0, 404);
    assert_eq!(get(&sc, &format!("/api/tool-images/{record}/0"), false).await.0, 401);
    let (_, _, page) = get(&sc, &format!("/api/activity/{record}"), true).await;
    let page: Value = serde_json::from_slice(&page).unwrap();
    assert_eq!(page["images"][0]["width"], 640);
    let tool_end = sc
        .fake
        .calls()
        .into_iter()
        .find(|(t, p, _)| t == crate::hooks::TOOL_END && p["tool"]["name"] == "view_photos")
        .unwrap();
    assert!(tool_end.1["tool"]["images"][0]["url"].as_str().unwrap().starts_with("/v1/files/"));
}
