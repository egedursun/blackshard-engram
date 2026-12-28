use serde_json::{json, Value};

use super::body::{paced, scene, Scene};
use crate::testkit::{FakeFile, FakeTool, Turn};

async fn call(sc: &Scene, path: &str) -> (u16, Value, String) {
    let response =
        sc.w.http
            .get(sc.w.url(path))
            .header("cookie", format!("engram_world={}", sc.cookie))
            .send()
            .await
            .unwrap();
    let status = response.status().as_u16();
    let mime = response.headers().get("content-type").and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
    let bytes = response.bytes().await.unwrap_or_default();
    let body = serde_json::from_slice(&bytes).unwrap_or_else(|_| Value::String(String::from_utf8_lossy(&bytes).to_string()));
    (status, body, mime)
}

async fn asked(sc: &mut Scene, text: &str) -> i64 {
    let done = super::answered(&mut sc.s, text).await;
    done["event"]["conversation_id"].as_i64().unwrap()
}

fn created(id: &str, title: &str, content: &str) -> FakeTool {
    FakeTool {
        name: "artifact_create".into(),
        input: json!({ "title": title, "kind": "document", "content": content }),
        result: json!({ "artifact": { "id": id, "title": title, "kind": "document", "version": 1 } }).to_string(),
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn the_library_lists_what_a_turn_wrote_and_drew() {
    let mut sc = scene(paced(20)).await;
    sc.fake.turn(Turn {
        answer: "Yazdım ve çizdim".into(),
        tools: vec![created("a1", "Akşam notları", "bir\niki\nüç")],
        files: vec![FakeFile {
            ext: "png".into(),
            mime: "image/png".into(),
            label: "Deniz feneri".into(),
            bytes: vec![137, 80, 78, 71],
        }],
        ..Turn::default()
    });
    asked(&mut sc, "yaz").await;
    let (status, page, _) = call(&sc, "/api/made?kind=artifacts").await;
    assert_eq!(status, 200);
    assert_eq!(page["kind"], "artifacts");
    assert_eq!(page["total"], 1);
    assert!(page["next_offset"].is_null());
    let item = &page["items"][0];
    assert_eq!(
        (
            item["id"].clone(),
            item["title"].clone(),
            item["kind"].clone(),
            item["version"].clone(),
            item["lines"].clone()
        ),
        (json!("a1"), json!("Akşam notları"), json!("document"), json!(1), json!(3))
    );
    assert!(item["updated_at"].as_i64().unwrap() > 0 && item.get("updatedAt").is_none());
    let (_, drawings, _) = call(&sc, "/api/made?kind=drawings").await;
    assert_eq!(drawings["total"], 1);
    let drawing = &drawings["items"][0];
    assert_eq!(
        (drawing["title"].clone(), drawing["prompt"].clone(), drawing["width"].clone()),
        (json!("Deniz feneri"), json!("Deniz feneri"), json!(512))
    );
    let id = drawing["id"].as_str().unwrap().to_string();
    let (status, body, mime) = call(&sc, &format!("/api/made/file/{id}?ext=png")).await;
    assert_eq!((status, mime.as_str()), (200, "image/png"));
    assert_eq!(body, Value::String(String::from_utf8_lossy(&[137, 80, 78, 71]).to_string()));
    let (_, songs, _) = call(&sc, "/api/made?kind=songs").await;
    assert_eq!((songs["total"].clone(), songs["items"].clone()), (json!(0), json!([])));
    assert_eq!(call(&sc, "/api/made?kind=chats").await.0, 400);
}

#[tokio::test(flavor = "multi_thread")]
async fn the_library_search_folds_turkish_letters_and_pages_the_matches() {
    let mut sc = scene(paced(20)).await;
    sc.fake.turn(Turn {
        answer: "Üç yapıt".into(),
        tools: vec![
            created("a1", "Akşam Şarkısı", "x"),
            created("a2", "Bütçe", "y"),
            created("a3", "ŞARKI listesi", "z"),
        ],
        ..Turn::default()
    });
    asked(&mut sc, "yaz").await;
    let (_, all, _) = call(&sc, "/api/made?kind=artifacts").await;
    assert_eq!(all["total"], 3);
    let (_, found, _) = call(&sc, "/api/made?kind=artifacts&query=sarki").await;
    let ids: Vec<Value> = found["items"].as_array().unwrap().iter().map(|v| v["id"].clone()).collect();
    assert_eq!(found["total"], 2);
    assert!(ids.contains(&json!("a1")) && ids.contains(&json!("a3")));
    let (_, first, _) = call(&sc, "/api/made?kind=artifacts&query=%C5%9Fark%C4%B1&limit=1").await;
    assert_eq!(
        (first["total"].clone(), first["items"].as_array().unwrap().len(), first["next_offset"].clone()),
        (json!(2), 1, json!(1))
    );
    let (_, rest, _) = call(&sc, "/api/made?kind=artifacts&query=sarki&offset=1&limit=1").await;
    assert_eq!((rest["items"].as_array().unwrap().len(), rest["next_offset"].clone()), (1, Value::Null));
    let (_, none, _) = call(&sc, "/api/made?kind=artifacts&query=caz").await;
    assert_eq!((none["total"].clone(), none["items"].clone()), (json!(0), json!([])));
}

#[tokio::test(flavor = "multi_thread")]
async fn the_file_proxy_refuses_odd_ids_and_kinds_and_says_when_a_file_is_gone() {
    let sc = scene(paced(20)).await;
    assert_eq!(call(&sc, "/api/made/file/..%2Fx?ext=png").await.0, 400);
    assert_eq!(call(&sc, "/api/made/file/a1?ext=exe").await.0, 400);
    assert_eq!(call(&sc, "/api/made/file/a1").await.0, 400);
    assert_eq!(call(&sc, "/api/made/file/missing?ext=mp3").await.0, 404);
    assert_eq!(call(&sc, "/api/made/where?id=..%2Fx").await.0, 400);
    assert_eq!(call(&sc, "/api/made/where").await.0, 400);
    let anon = sc.w.http.get(sc.w.url("/api/made?kind=artifacts")).send().await.unwrap();
    assert_eq!(anon.status().as_u16(), 401);
}

#[tokio::test(flavor = "multi_thread")]
async fn where_finds_the_conversation_a_piece_was_made_in() {
    let mut sc = scene(paced(20)).await;
    sc.fake.turn(Turn {
        answer: "Yazdım".into(),
        tools: vec![
            created("a1-x", "Notlar", "ilk"),
            FakeTool {
                name: "draw".into(),
                input: json!({ "prompt": "fener" }),
                result: json!({ "drawing": { "id": "d9", "url": "/v1/files/d9.png" } }).to_string(),
            },
        ],
        ..Turn::default()
    });
    let first = asked(&mut sc, "yaz").await;
    sc.fake.turn(Turn {
        answer: "Baktım".into(),
        tools: vec![FakeTool {
            name: "artifact_view".into(),
            input: json!({ "id": "a1-x" }),
            result: json!({ "artifact": { "id": "a1-x" } }).to_string(),
        }],
        ..Turn::default()
    });
    let second = asked(&mut sc, "bak").await;
    assert_ne!(first, second);
    let (status, found, _) = call(&sc, "/api/made/where?id=a1-x").await;
    assert_eq!(status, 200);
    assert_eq!(found, json!({ "conversation_id": first }));
    assert_eq!(call(&sc, "/api/made/where?id=d9").await.1, json!({ "conversation_id": first }));
    assert_eq!(call(&sc, "/api/made/where?id=a1").await.1, json!({ "conversation_id": null }));
    assert_eq!(call(&sc, "/api/made/where?id=nothing").await.1, json!({ "conversation_id": null }));
}

#[tokio::test(flavor = "multi_thread")]
async fn the_agents_tasks_are_listed_read_only_with_their_status() {
    let mut sc = super::body::scene(super::body::paced(20)).await;
    sc.fake.turn(crate::testkit::Turn {
        answer: "Görev ekledim".into(),
        tools: vec![crate::testkit::FakeTool {
            name: "task_create".into(),
            input: serde_json::json!({ "title": "Raporu bitir", "details": "Cuma'ya kadar", "status": "in_progress" }),
            result: serde_json::json!({ "task": { "id": "t1" } }).to_string(),
        }],
        ..crate::testkit::Turn::default()
    });
    sc.s.say(serde_json::json!({ "type": "send", "text": "görev ekle" })).await;
    sc.s.until("the answer", |v| {
        v["event"]["type"] == "message" && v["event"]["role"] == "agent" && v["event"]["text"] == "Görev ekledim"
    })
    .await;
    let page: serde_json::Value =
        sc.w.http
            .get(sc.w.url("/api/made?kind=tasks"))
            .header("cookie", format!("engram_world={}", sc.cookie))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
    assert_eq!(page["items"][0]["title"], "Raporu bitir");
    assert_eq!(page["items"][0]["status"], "in_progress");
    assert_eq!(page["items"][0]["details"], "Cuma'ya kadar");
}

#[tokio::test(flavor = "multi_thread")]
async fn the_library_lists_every_kind_together_newest_first_and_searches_them_all() {
    let mut sc = scene(paced(20)).await;
    sc.fake.turn(Turn {
        answer: "Yazdım ve çizdim".into(),
        tools: vec![created("a1", "Akşam notları", "bir\niki")],
        files: vec![FakeFile {
            ext: "png".into(),
            mime: "image/png".into(),
            label: "Deniz feneri".into(),
            bytes: vec![137, 80, 78, 71],
        }],
        ..Turn::default()
    });
    asked(&mut sc, "yaz").await;
    let (status, page, _) = call(&sc, "/api/made?kind=all").await;
    assert_eq!((status, page["kind"].clone(), page["total"].clone()), (200, json!("all"), json!(2)));
    let made: Vec<Value> = page["items"].as_array().unwrap().iter().map(|v| v["made"].clone()).collect();
    assert!(made.contains(&json!("artifacts")) && made.contains(&json!("drawings")));
    let times: Vec<i64> = page["items"].as_array().unwrap().iter().map(|v| v["updated_at"].as_i64().unwrap()).collect();
    assert!(times.windows(2).all(|w| w[0] >= w[1]));
    let (_, found, _) = call(&sc, "/api/made?kind=all&query=feneri").await;
    assert_eq!((found["total"].clone(), found["items"][0]["made"].clone()), (json!(1), json!("drawings")));
    let (_, first, _) = call(&sc, "/api/made?kind=all&limit=1").await;
    assert_eq!((first["items"].as_array().unwrap().len(), first["next_offset"].clone()), (1, json!(1)));
}
