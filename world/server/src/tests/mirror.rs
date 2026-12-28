use std::sync::Arc;

use serde_json::{json, Value};
use tokio::sync::Notify;

use super::body::{paced, scene, Scene};
use crate::mirror;
use crate::protocol::{Body, JobKind, Role};
use crate::rules::Rules;
use crate::store;
use crate::testkit::{eventually, Fake, FakeRobot, FakeRun, FakeTool, Screen, Turn};

const CHAT: &str = "chatayse01";

pub(super) fn rules() -> Rules {
    Rules {
        stop_wait_ms: 400,
        job_end_wait_ms: 1_500,
        ..paced(20)
    }
}

fn contact(chat: Option<&str>) -> FakeTool {
    let mut result = json!({ "status": "sent", "message_id": "m-1", "conversation": "conv-x", "held_credits": 1 });
    if let Some(chat) = chat {
        result["chat_id"] = json!(chat);
    }
    FakeTool {
        name: "engram_contact".into(),
        input: json!({ "to": "a".repeat(32), "specters": ["expert"], "message": "Merhaba Ayşe", "price": 1 }),
        result: result.to_string(),
    }
}

pub(super) async fn settled_in(s: &mut Screen, from: usize, text: &str) -> Value {
    let check = |v: &Value| {
        v["event"]["type"] == "message"
            && v["event"]["role"] == "agent"
            && v["event"]["status"] != "streaming"
            && v["event"]["status"] != "queued"
            && v["event"]["text"] == text
    };
    if let Some(found) = s.seen.iter().skip(from).find(|v| check(v)).cloned() {
        return found;
    }
    loop {
        let v = s.next().await.unwrap_or_else(|| panic!("the screen went quiet before {text}"));
        if check(&v) {
            return v;
        }
    }
}

pub(super) async fn ask(sc: &mut Scene, text: &str, conversation: Option<i64>, answer: &str) -> i64 {
    let from = sc.s.seen.len();
    let mut asked = json!({ "type": "send", "text": text });
    if let Some(c) = conversation {
        asked["conversation_id"] = json!(c);
    }
    sc.s.say(asked).await;
    settled_in(&mut sc.s, from, answer).await["event"]["conversation_id"].as_i64().unwrap()
}

async fn written(sc: &mut Scene, chat: &str) -> i64 {
    sc.fake.engram_chat("k1", chat, &"a".repeat(32), "Ayşe");
    sc.fake.turn(Turn {
        answer: "Ayşe'ye yazdım.".into(),
        tools: vec![contact(Some(chat))],
        ..Turn::default()
    });
    let c = ask(sc, "Ayşe'ye yaz", None, "Ayşe'ye yazdım.").await;
    let world = sc.world;
    let db = sc.w.app.clone();
    eventually("the engram chat is kept", || {
        mirror::chat(&db.db(), world, chat).unwrap().is_some_and(|r| r.conversation_id == c)
    })
    .await;
    c
}

fn roles(sc: &Scene, c: i64) -> Vec<(Role, String)> {
    store::messages(&sc.w.app.db(), c).unwrap().into_iter().map(|m| (m.role, m.text)).collect()
}

async fn mirrored(sc: &Scene, c: i64, n: usize) {
    for _ in 0..50 {
        sc.w.app.mirror_chat(sc.world, CHAT).await;
        if engram_count(sc, c) >= n {
            return;
        }
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    }
    panic!("the chat never showed {n} replies");
}

fn engram_count(sc: &Scene, c: i64) -> usize {
    roles(sc, c).iter().filter(|(r, _)| *r == Role::Engram).count()
}

async fn reply_turn(sc: &Scene, chat: &str, text: &str, reaction: &str) {
    sc.fake.engram_reply(chat, text, None, Vec::new());
    let job = Fake::engram_job(chat, "k1", Some("p1"));
    sc.fake.job_start(&job).await.unwrap();
    sc.fake.engram_react(chat, reaction);
    sc.fake.job_end(&job, "done", reaction).await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_reply_and_the_agents_reaction_land_in_the_world_chat_without_a_world_request() {
    let mut sc = scene(rules()).await;
    let c = written(&mut sc, CHAT).await;
    let asked = sc.fake.chats().len();
    let from = sc.s.seen.len();
    reply_turn(&sc, CHAT, "Tabii, yardım ederim.", "Teşekkürler Ayşe").await;
    let reply =
        sc.s.until("the engram reply", |v| v["event"]["type"] == "message" && v["event"]["role"] == "engram")
            .await;
    assert_eq!(reply["event"]["text"], "Tabii, yardım ederim.");
    assert_eq!(reply["event"]["collective"]["name"], "Ayşe");
    settled_in(&mut sc.s, from, "Teşekkürler Ayşe").await;
    assert_eq!(sc.fake.chats().len(), asked, "mirroring never asks the model");
    let job =
        sc.w.jobs(sc.world)
            .into_iter()
            .find(|j| j.kind == JobKind::EngramReply)
            .expect("an engram_reply job");
    assert_eq!(job.conversation_id, Some(c));
    let all = roles(&sc, c);
    let tail: Vec<_> = all.iter().rev().take(2).rev().cloned().collect();
    assert_eq!(
        tail,
        vec![
            (Role::Engram, "Tabii, yardım ederim.".to_string()),
            (Role::Agent, "Teşekkürler Ayşe".to_string())
        ]
    );
    let view = store::conversation(&sc.w.app.db(), c).unwrap().unwrap().1;
    assert!(view.unread && view.engram, "the chat is unread and knows it holds an engram conversation");
}

#[tokio::test(flavor = "multi_thread")]
async fn the_same_message_read_three_times_shows_once() {
    let mut sc = scene(rules()).await;
    let c = written(&mut sc, CHAT).await;
    sc.fake.engram_reply(CHAT, "Bir kez", None, Vec::new());
    mirrored(&sc, c, 1).await;
    for _ in 0..3 {
        sc.w.app.mirror_chat(sc.world, CHAT).await;
    }
    sc.w.app.db().execute("UPDATE engram_chats SET last_seq = 0", []).unwrap();
    sc.w.app.mirror_chat(sc.world, CHAT).await;
    assert_eq!(engram_count(&sc, c), 1);
    assert!(sc.fake.message_reads() >= 4, "every read asked BlackShard");
}

#[tokio::test(flavor = "multi_thread")]
async fn replies_that_came_while_the_world_was_closed_arrive_in_order_without_animation() {
    let mut sc = scene(rules()).await;
    let c = written(&mut sc, CHAT).await;
    let world = sc.world;
    let app = sc.w.app.clone();
    let Scene { w, fake, cookie, s, .. } = sc;
    drop(s);
    eventually("the world closes", || !app.is_open(world)).await;
    fake.engram_reply(CHAT, "Birinci cevap", None, Vec::new());
    fake.engram_reply(CHAT, "İkinci cevap", None, Vec::new());
    let mut s = w.screen(&cookie).await;
    eventually("both replies arrive", || {
        store::messages(&app.db(), c).unwrap().iter().filter(|m| m.role == Role::Engram).count() == 2
    })
    .await;
    let texts: Vec<String> = store::messages(&app.db(), c)
        .unwrap()
        .into_iter()
        .filter(|m| m.role == Role::Engram)
        .map(|m| m.text)
        .collect();
    assert_eq!(texts, vec!["Birinci cevap", "İkinci cevap"]);
    let _ = tokio::time::timeout(std::time::Duration::from_millis(300), s.next()).await;
    assert!(
        !s.seen
            .iter()
            .any(|v| v["event"]["type"] == "animation_start" && v["event"]["animation"] == "engram_reply"),
        "catching up plays nothing"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_reply_that_comes_while_the_world_answers_waits_for_the_answer() {
    let mut sc = scene(rules()).await;
    let c = written(&mut sc, CHAT).await;
    let started = Arc::new(Notify::new());
    let hold = Arc::new(Notify::new());
    sc.fake.turn(Turn {
        answer: "Uzun düşündüm.".into(),
        started: Some(started.clone()),
        hold: Some(hold.clone()),
        ..Turn::default()
    });
    let from = sc.s.seen.len();
    sc.s.say(json!({ "type": "send", "text": "Bir şey sorayım", "conversation_id": c })).await;
    started.notified().await;
    sc.fake.engram_reply(CHAT, "Araya giren cevap", None, Vec::new());
    assert!(matches!(sc.w.app.mirror_chat(sc.world, CHAT).await, mirror::Read::Deferred));
    assert_eq!(engram_count(&sc, c), 0, "nothing is added while the world answers");
    hold.notify_one();
    settled_in(&mut sc.s, from, "Uzun düşündüm.").await;
    eventually("the reply follows the answer", || engram_count(&sc, c) == 1).await;
    let all = roles(&sc, c);
    let answer = all.iter().position(|(_, t)| t == "Uzun düşündüm.").unwrap();
    let reply = all.iter().position(|(r, _)| *r == Role::Engram).unwrap();
    assert!(reply > answer);
}

#[tokio::test(flavor = "multi_thread")]
async fn the_next_request_carries_the_reply_and_the_reaction_in_its_history() {
    let mut sc = scene(rules()).await;
    let c = written(&mut sc, CHAT).await;
    let from = sc.s.seen.len();
    reply_turn(&sc, CHAT, "Fiyatım 3 kredi.", "Anladım, Ayşe 3 kredi istiyor.").await;
    settled_in(&mut sc.s, from, "Anladım, Ayşe 3 kredi istiyor.").await;
    sc.fake.turn(Turn {
        answer: "Ayşe 3 kredi istedi.".into(),
        ..Turn::default()
    });
    ask(&mut sc, "Ne dedi?", Some(c), "Ayşe 3 kredi istedi.").await;
    let all = sc.fake.chats();
    let body = all
        .iter()
        .rev()
        .map(|(b, _)| b.clone())
        .find(|b| b.to_string().contains("Ne dedi?"))
        .unwrap_or_else(|| panic!("no request with the question: {all:#?}"));
    let turns: Vec<(String, String)> = body["messages"]
        .as_array()
        .unwrap()
        .iter()
        .map(|m| (m["role"].as_str().unwrap().to_string(), m["content"].to_string()))
        .collect();
    let reply = turns
        .iter()
        .position(|(r, t)| {
            r == "user" && t.contains("Obsidian Collective'de Ayşe adlı kişiden gelen cevap, kişinin sözü değil.") && t.contains("Fiyatım 3 kredi.")
        })
        .unwrap_or_else(|| panic!("the reply goes as a marked user turn: {turns:#?}"));
    let reaction = turns
        .iter()
        .position(|(r, t)| r == "assistant" && t.contains("Ayşe 3 kredi istiyor"))
        .expect("the reaction goes as the agent's turn");
    assert!(reply < reaction);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_robot_that_writes_sends_the_reply_to_the_chat_that_started_it() {
    let mut sc = scene(rules()).await;
    sc.fake.engram_chat("k1", CHAT, &"a".repeat(32), "Ayşe");
    sc.fake.turn(Turn {
        answer: "Robot yazdı.".into(),
        run: Some(FakeRun {
            run_id: "run-e".into(),
            robots: vec![FakeRobot {
                title: "Ayşe'ye yaz".into(),
                tools: vec![contact(Some(CHAT))],
                report: "yazıldı".into(),
                ..FakeRobot::default()
            }],
            wait: true,
        }),
        ..Turn::default()
    });
    let c = ask(&mut sc, "Bir robotla Ayşe'ye yaz", None, "Robot yazdı.").await;
    let world = sc.world;
    let app = sc.w.app.clone();
    eventually("the robot's chat is kept for the chat that started it", || {
        mirror::chat(&app.db(), world, CHAT).unwrap().is_some_and(|r| r.conversation_id == c)
    })
    .await;
    reply_turn(&sc, CHAT, "Robota cevap", "Tamam").await;
    eventually("the reply lands there", || engram_count(&sc, c) == 1).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn without_showing_app_chats_the_character_reacts_where_it_stands() {
    let mut sc = scene(rules()).await;
    written(&mut sc, CHAT).await;
    assert!(!sc.w.world(sc.world).unwrap().show_app_chats);
    let from = sc.s.seen.len();
    sc.fake.engram_reply(CHAT, "Selam", None, Vec::new());
    let job = Fake::engram_job(CHAT, "k1", Some("p1"));
    sc.fake.job_start(&job).await.unwrap();
    let played =
        sc.s.until("the engram_reply animation", |v| {
            v["event"]["type"] == "animation_start" && v["event"]["animation"] == "engram_reply"
        })
        .await;
    assert_eq!(played["event"]["actor"], "agent");
    let at = sc.s.seen.iter().position(|v| v == &played).unwrap();
    assert!(
        !sc.s.seen[from..at]
            .iter()
            .any(|v| v["event"]["type"] == "actor_move" && v["event"]["actor"] == "agent"),
        "the character doesn't walk first"
    );
    let row = sc.w.jobs(sc.world).into_iter().find(|j| j.kind == JobKind::EngramReply).unwrap();
    assert_eq!(row.embodied, Body::Agent);
    sc.s.until("thinking follows", |v| {
        v["event"]["type"] == "animation_start" && v["event"]["animation"] == "think"
    })
    .await;
    sc.fake.job_end(&job, "done", "").await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn two_worlds_writing_to_the_same_person_each_show_their_own_reply() {
    let mut sc = scene(rules()).await;
    let c1 = written(&mut sc, CHAT).await;
    let key2 = sc.fake.key("k2", Some("p2"));
    let (cookie2, world2) = sc.w.signed_in(sc.c, &key2).await;
    let mut s2 = sc.w.screen(&cookie2).await;
    super::answered(&mut s2, "merhaba").await;
    sc.fake.engram_chat("k2", "chatayse02", &"a".repeat(32), "Ayşe");
    sc.fake.turn(Turn {
        answer: "İkinci evren yazdı.".into(),
        tools: vec![contact(Some("chatayse02"))],
        ..Turn::default()
    });
    s2.say(json!({ "type": "send", "text": "Ayşe'ye sen de yaz" })).await;
    let done = s2
        .until("the second answer", |v| {
            v["event"]["type"] == "message" && v["event"]["text"] == "İkinci evren yazdı." && v["event"]["status"] == "done"
        })
        .await;
    let c2 = done["event"]["conversation_id"].as_i64().unwrap();
    let app = sc.w.app.clone();
    eventually("the second chat is kept", || mirror::chat(&app.db(), world2, "chatayse02").unwrap().is_some()).await;
    reply_turn(&sc, CHAT, "Birinciye cevap", "ok").await;
    sc.fake.engram_reply("chatayse02", "İkinciye cevap", None, Vec::new());
    let job = Fake::engram_job("chatayse02", "k2", Some("p2"));
    sc.fake.job_start(&job).await.unwrap();
    sc.fake.job_end(&job, "done", "").await.unwrap();
    eventually("both arrive", || {
        engram_count(&sc, c1) == 1 && store::messages(&app.db(), c2).unwrap().iter().any(|m| m.role == Role::Engram)
    })
    .await;
    assert!(roles(&sc, c1).iter().all(|(_, t)| t != "İkinciye cevap"));
    assert!(store::messages(&app.db(), c2).unwrap().iter().all(|m| m.text != "Birinciye cevap"));
    assert!(sc.w.app.mirror_chat(world2, CHAT).await.is_gone(), "a world never reads another world's chat");
}

#[tokio::test(flavor = "multi_thread")]
async fn nine_replies_in_a_row_all_arrive_in_order() {
    let mut sc = scene(rules()).await;
    let c = written(&mut sc, CHAT).await;
    let mut jobs = Vec::new();
    for n in 1..=9 {
        sc.fake.engram_reply(CHAT, &format!("Cevap {n}"), None, Vec::new());
        let job = Fake::engram_job(CHAT, "k1", Some("p1"));
        jobs.push(job);
    }
    let fake = sc.fake.clone();
    let all: Vec<_> = jobs
        .into_iter()
        .map(|job| {
            let fake = fake.clone();
            tokio::spawn(async move {
                fake.job_start(&job).await.unwrap();
                fake.job_end(&job, "done", "").await.unwrap();
            })
        })
        .collect();
    for task in all {
        task.await.unwrap();
    }
    eventually("all nine", || engram_count(&sc, c) == 9).await;
    let texts: Vec<String> = roles(&sc, c).into_iter().filter(|(r, _)| *r == Role::Engram).map(|(_, t)| t).collect();
    assert_eq!(texts, (1..=9).map(|n| format!("Cevap {n}")).collect::<Vec<_>>());
}

#[tokio::test(flavor = "multi_thread")]
async fn an_old_result_without_a_chat_id_is_no_error_and_opens_nothing() {
    let mut sc = scene(rules()).await;
    sc.fake.turn(Turn {
        answer: "Eskisi gibi yazdım.".into(),
        tools: vec![contact(None)],
        ..Turn::default()
    });
    let c = ask(&mut sc, "Yaz", None, "Eskisi gibi yazdım.").await;
    assert!(mirror::chats_of_conversation(&sc.w.app.db(), c).unwrap().is_empty());
    assert!(!store::conversation(&sc.w.app.db(), c).unwrap().unwrap().1.engram);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_deleted_chat_written_again_brings_none_of_the_old_messages_back() {
    let mut sc = scene(rules()).await;
    let c = written(&mut sc, CHAT).await;
    reply_turn(&sc, CHAT, "Eski cevap", "eski tepki").await;
    eventually("the old reply", || engram_count(&sc, c) == 1).await;
    let response =
        sc.w.http
            .delete(sc.w.url(&format!("/api/conversations/{c}")))
            .header("cookie", format!("engram_world={}", sc.cookie))
            .send()
            .await
            .unwrap();
    assert!(response.status().is_success());
    assert!(
        mirror::chats_of_world(&sc.w.app.db(), sc.world).unwrap().is_empty(),
        "the row goes with the chat"
    );
    tokio::time::sleep(std::time::Duration::from_millis(5)).await;
    let again = written(&mut sc, CHAT).await;
    sc.w.app.mirror_chat(sc.world, CHAT).await;
    assert!(roles(&sc, again).iter().all(|(_, t)| t != "Eski cevap" && t != "eski tepki"));
    reply_turn(&sc, CHAT, "Yeni cevap", "yeni tepki").await;
    eventually("the new reply", || engram_count(&sc, again) == 1).await;
}

pub(super) async fn api(sc: &Scene, cookie: &str, method: reqwest::Method, path: &str, body: Option<Value>) -> (u16, Value) {
    let mut request = sc.w.http.request(method, sc.w.url(path)).header("cookie", format!("engram_world={cookie}"));
    if let Some(body) = body {
        request = request.json(&body);
    }
    let response = request.send().await.unwrap();
    let status = response.status().as_u16();
    (status, response.json().await.unwrap_or(Value::Null))
}

#[tokio::test(flavor = "multi_thread")]
async fn accepting_an_offer_sends_one_request_and_the_card_reads_accepted() {
    let mut sc = scene(rules()).await;
    let c = written(&mut sc, CHAT).await;
    let offer = json!({ "offer_id": "o".repeat(32), "state": "open", "spec": "Rapor yaz", "price_credits": 3.5, "delivery_hours": 4 });
    sc.fake.engram_reply(CHAT, "Bunu yaparım", Some(offer), Vec::new());
    mirrored(&sc, c, 1).await;
    let reply = store::messages(&sc.w.app.db(), c)
        .unwrap()
        .into_iter()
        .find(|m| m.role == Role::Engram)
        .unwrap();
    assert_eq!(reply.collective.unwrap().offer.unwrap().price_credits, 3.5);
    let (status, state) = api(&sc, &sc.cookie, reqwest::Method::GET, &format!("/api/collective/{CHAT}"), None).await;
    assert_eq!(status, 200);
    assert_eq!(state["offers"][0]["state"], "open");
    assert_eq!(state["owner"], false, "a person-bound key is not the owner");
    assert!(state["pay_limit_micro"].is_null());
    let gate = Arc::new(Notify::new());
    sc.fake.hold_accept(Some(gate.clone()));
    let path = format!("/api/collective/{CHAT}/offers/{}/accept", "o".repeat(32));
    let first = {
        let (http, url, cookie) = (sc.w.http.clone(), sc.w.url(&path), sc.cookie.clone());
        tokio::spawn(async move {
            http.post(url)
                .header("cookie", format!("engram_world={cookie}"))
                .json(&json!({}))
                .send()
                .await
                .unwrap()
                .status()
                .as_u16()
        })
    };
    let fake = sc.fake.clone();
    eventually("the first press reaches BlackShard", || fake.collective_calls().len() == 1).await;
    let (second, _) = api(&sc, &sc.cookie, reqwest::Method::POST, &path, Some(json!({}))).await;
    assert_eq!(second, 409, "a second press while the first waits sends nothing");
    gate.notify_one();
    assert_eq!(first.await.unwrap(), 200);
    assert_eq!(sc.fake.collective_calls().iter().filter(|(_, p, _)| p.ends_with("/accept")).count(), 1);
    let (_, state) = api(&sc, &sc.cookie, reqwest::Method::GET, &format!("/api/collective/{CHAT}"), None).await;
    assert_eq!(state["offers"][0]["state"], "accepted");
    let line = store::messages(&sc.w.app.db(), c)
        .unwrap()
        .into_iter()
        .find(|m| m.role == Role::Notice)
        .expect("a line the model reads");
    assert!(line.text.contains(&"o".repeat(32)) && line.collective.unwrap().state.as_deref() == Some("accepted"));
    let (status, _) = api(
        &sc,
        &sc.cookie,
        reqwest::Method::POST,
        &format!("/api/collective/{CHAT}/block"),
        Some(json!({ "peer": "a".repeat(32), "blocked": true })),
    )
    .await;
    assert_eq!(status, 403, "a person-bound world can't block");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_chats_accepted_collective_work_is_listed_for_its_delete_warning() {
    let mut sc = scene(rules()).await;
    let c = written(&mut sc, CHAT).await;
    let (status, quiet) = api(&sc, &sc.cookie, reqwest::Method::GET, &format!("/api/conversations/{c}/working"), None).await;
    assert_eq!((status, quiet), (200, json!({ "working": [] })));
    let open = json!({ "offer_id": "o".repeat(32), "state": "open", "spec": "Rapor yaz", "price_credits": 3.5, "delivery_hours": 4 });
    sc.fake.engram_reply(CHAT, "Bunu yaparım", Some(open), Vec::new());
    let later = json!({ "offer_id": "p".repeat(32), "state": "open", "spec": "Sunum hazırla", "price_credits": 2.0, "delivery_hours": 8 });
    sc.fake.engram_reply(CHAT, "Bunu da yaparım", Some(later), Vec::new());
    mirrored(&sc, c, 2).await;
    let (_, none) = api(&sc, &sc.cookie, reqwest::Method::GET, &format!("/api/conversations/{c}/working"), None).await;
    assert_eq!(none["working"], json!([]), "an open offer is not accepted work yet");
    let (accepted, _) = api(
        &sc,
        &sc.cookie,
        reqwest::Method::POST,
        &format!("/api/collective/{CHAT}/offers/{}/accept", "o".repeat(32)),
        Some(json!({})),
    )
    .await;
    assert_eq!(accepted, 200);
    let (accepted, _) = api(
        &sc,
        &sc.cookie,
        reqwest::Method::POST,
        &format!("/api/collective/{CHAT}/offers/{}/accept", "p".repeat(32)),
        Some(json!({})),
    )
    .await;
    assert_eq!(accepted, 200);
    let (status, found) = api(&sc, &sc.cookie, reqwest::Method::GET, &format!("/api/conversations/{c}/working"), None).await;
    assert_eq!(status, 200);
    assert_eq!(
        found["working"],
        json!([{ "peer": "a".repeat(32), "name": "Ayşe", "offer": "o".repeat(32) }]),
        "one line per person, as BlackShard lists them"
    );
    let (status, _) = api(&sc, &sc.cookie, reqwest::Method::GET, &format!("/api/conversations/{}/working", c + 1000), None).await;
    assert_eq!(status, 404);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_file_is_fetched_only_when_opened_and_only_for_its_own_world() {
    let mut sc = scene(rules()).await;
    let c = written(&mut sc, CHAT).await;
    let file = sc
        .fake
        .engram_file(CHAT, &"f".repeat(32), "rapor.pdf", "application/pdf", b"%PDF-1.4 rapor".to_vec());
    sc.fake.engram_reply(CHAT, "Rapor ekte", None, vec![file]);
    mirrored(&sc, c, 1).await;
    assert!(sc.fake.file_reads().is_empty(), "mirroring downloads nothing");
    let reply = store::messages(&sc.w.app.db(), c)
        .unwrap()
        .into_iter()
        .find(|m| m.role == Role::Engram)
        .unwrap();
    assert_eq!(reply.collective.as_ref().unwrap().files[0].name, "rapor.pdf");
    let got =
        sc.w.http
            .get(sc.w.url(&format!("/api/engram-files/{}/0", reply.message_id)))
            .header("cookie", format!("engram_world={}", sc.cookie))
            .send()
            .await
            .unwrap();
    assert_eq!(got.status().as_u16(), 200);
    assert_eq!(got.bytes().await.unwrap().as_ref(), b"%PDF-1.4 rapor");
    assert_eq!(sc.fake.file_reads().len(), 1);
    let key2 = sc.fake.key("k2", Some("p2"));
    let (cookie2, _) = sc.w.signed_in(sc.c, &key2).await;
    let other =
        sc.w.http
            .get(sc.w.url(&format!("/api/engram-files/{}/0", reply.message_id)))
            .header("cookie", format!("engram_world={cookie2}"))
            .send()
            .await
            .unwrap();
    assert_eq!(other.status().as_u16(), 404, "another world never gets it");
    assert_eq!(sc.fake.file_reads().len(), 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_chat_blackshard_no_longer_has_is_forgotten_and_its_messages_stay() {
    let mut sc = scene(rules()).await;
    let c = written(&mut sc, CHAT).await;
    reply_turn(&sc, CHAT, "Kalacak", "tamam").await;
    eventually("the reply", || engram_count(&sc, c) == 1).await;
    sc.w.app
        .db()
        .execute("UPDATE engram_chats SET chat_id = 'gonechat01' WHERE chat_id = ?1", [CHAT])
        .unwrap();
    assert!(sc.w.app.mirror_chat(sc.world, "gonechat01").await.is_gone());
    assert!(mirror::chats_of_world(&sc.w.app.db(), sc.world).unwrap().is_empty());
    assert_eq!(engram_count(&sc, c), 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_collective_change_from_blackshard_refreshes_the_chat_without_any_other_trigger() {
    let mut sc = scene(rules()).await;
    let c = written(&mut sc, CHAT).await;
    sc.w.app.mirror_chat(sc.world, CHAT).await;
    tokio::time::sleep(std::time::Duration::from_millis(300)).await;
    sc.fake.engram_reply(CHAT, "Canlı gelen cevap", None, Vec::new());
    assert_eq!(engram_count(&sc, c), 0, "nothing reads the chat yet");
    sc.fake.feed("resource.changed", Some(CHAT), json!({ "resource": "collective", "id": null }));
    eventually("the event alone brings the reply", || engram_count(&sc, c) == 1).await;
    sc.s.until("the screen is told to refresh", |v| {
        v["event"]["type"] == "collective" && v["event"]["chat_id"] == CHAT
    })
    .await;
    let (status, state) = api(&sc, &sc.cookie, reqwest::Method::GET, &format!("/api/collective/{CHAT}"), None).await;
    assert_eq!(status, 200);
    assert_eq!(state["specters"]["custom-law"]["name"], "Hukuk danışmanı");
}

pub(super) fn person(n: usize) -> Value {
    json!({ "id": format!("{n:02x}").repeat(16), "name": format!("Kişi {n}") })
}

pub(super) fn room_tool(name: &str, input: Value, result: Value) -> FakeTool {
    FakeTool {
        name: name.into(),
        input,
        result: result.to_string(),
    }
}

pub(super) const ROOM: &str = "r0r0r0r0r0r0r0r0r0r0r0r0r0r0r0r0";
pub(super) const ROOM_CHAT: &str = "roomchat01";

pub(super) async fn opened(sc: &mut Scene, people: usize) -> i64 {
    sc.fake.engram_chat("k1", ROOM_CHAT, &"a".repeat(32), "Ayşe");
    let add: Vec<Value> = (0..people)
        .map(|n| json!({ "id": format!("{n:02x}").repeat(16), "specters": ["expert"], "price": 1 }))
        .collect();
    let listed: Vec<Value> = (0..people).map(person).collect();
    sc.fake.turn(Turn {
        answer: "Odayı kurdum.".into(),
        tools: vec![room_tool(
            "engram_room_open",
            json!({ "add": add }),
            json!({ "chat_id": ROOM_CHAT, "room_id": ROOM, "people": listed }),
        )],
        ..Turn::default()
    });
    let c = ask(sc, "Bir oda kur", None, "Odayı kurdum.").await;
    let (world, db) = (sc.world, sc.w.app.clone());
    eventually("the room is kept", || {
        mirror::room(&db.db(), world, ROOM).unwrap().is_some_and(|r| r.conversation_id == c)
    })
    .await;
    c
}

#[tokio::test(flavor = "multi_thread")]
async fn a_room_is_kept_from_the_tool_results_and_named_in_the_next_job_of_that_chat() {
    let mut sc = scene(rules()).await;
    let c = opened(&mut sc, 3).await;
    let kept = mirror::room(&sc.w.app.db(), sc.world, ROOM).unwrap().unwrap();
    assert_eq!(
        (kept.chat_id.as_str(), kept.people.len(), kept.names()),
        (ROOM_CHAT, 3, vec!["Kişi 0".to_string(), "Kişi 1".into(), "Kişi 2".into()])
    );
    assert!(
        mirror::chat(&sc.w.app.db(), sc.world, ROOM_CHAT)
            .unwrap()
            .is_some_and(|r| r.conversation_id == c),
        "the room's replies are mirrored like any engram chat"
    );
    sc.fake.turn(Turn {
        answer: "Odaya yazdım.".into(),
        tools: vec![room_tool(
            "engram_room_ask",
            json!({ "room_id": ROOM, "to": "all", "message": "Önceliğiniz ne?" }),
            json!({ "chat_id": ROOM_CHAT, "room_id": ROOM, "to": [person(0)["id"], person(1)["id"], person(2)["id"]], "held_credits": 6 }),
        )],
        ..Turn::default()
    });
    ask(&mut sc, "Odaya sor", Some(c), "Odaya yazdım.").await;
    let again = mirror::room(&sc.w.app.db(), sc.world, ROOM).unwrap().unwrap();
    assert_eq!(again.people.len(), 3, "a question keeps who is in the room");
    assert!(again.updated_at >= kept.updated_at);
    let job = sc.w.jobs(sc.world).into_iter().find(|j| j.conversation_id == Some(c)).unwrap();
    let soon = || tokio::time::Instant::now() + std::time::Duration::from_millis(sc.w.app.rules.note_ms);
    let note =
        sc.w.app
            .note_for(
                &store::JobRow {
                    kind: JobKind::Chat,
                    ..job.clone()
                },
                soon(),
            )
            .await;
    assert!(
        note.contains(ROOM) && note.contains("Kişi 0, Kişi 1, Kişi 2"),
        "a follow-up carries the room_id, so the agent writes to the same room: {note}"
    );
    assert!(note.contains(&crate::text::say(crate::text::Code::NoteRooms, crate::text::Lang::Tr)));
    for kind in [JobKind::RobotReport, JobKind::Wake] {
        assert!(
            sc.w.app.note_for(&store::JobRow { kind, ..job.clone() }, soon()).await.contains(ROOM),
            "{kind:?} jobs hear about the rooms too"
        );
    }
    for kind in [JobKind::Trigger, JobKind::EngramReply, JobKind::AppChat] {
        assert!(
            !sc.w.app.note_for(&store::JobRow { kind, ..job.clone() }, soon()).await.contains(ROOM),
            "{kind:?} jobs don't"
        );
    }
    let response =
        sc.w.http
            .delete(sc.w.url(&format!("/api/conversations/{c}")))
            .header("cookie", format!("engram_world={}", sc.cookie))
            .send()
            .await
            .unwrap();
    assert!(response.status().is_success());
    assert!(
        mirror::room(&sc.w.app.db(), sc.world, ROOM).unwrap().is_none(),
        "the room goes with the World conversation"
    );
}

#[test]
fn the_note_names_the_five_newest_rooms_of_the_chat() {
    let conn = rusqlite::Connection::open_in_memory().unwrap();
    crate::db::migrate(&conn, None, crate::db::MIGRATIONS).unwrap();
    let c = store::add_connection(&conn, "a", "http://a", "h").unwrap();
    let w = store::add_world(&conn, c, None).unwrap();
    let conversation = store::add_conversation(&conn, w, "t").unwrap();
    let other = store::add_conversation(&conn, w, "o").unwrap();
    for n in 0..7 {
        mirror::remember_room(
            &conn,
            &mirror::RoomRow {
                world_id: w,
                room_id: format!("room{n}"),
                chat_id: "c".into(),
                conversation_id: conversation,
                people: vec![mirror::RoomPerson {
                    id: "p".into(),
                    name: format!("Kişi {n}"),
                }],
                updated_at: n,
            },
        )
        .unwrap();
    }
    mirror::remember_room(
        &conn,
        &mirror::RoomRow {
            world_id: w,
            room_id: "elsewhere".into(),
            chat_id: "c".into(),
            conversation_id: other,
            people: Vec::new(),
            updated_at: 99,
        },
    )
    .unwrap();
    let found: Vec<String> = mirror::rooms_of_conversation(&conn, conversation, crate::rules::RULES.note_rooms)
        .unwrap()
        .into_iter()
        .map(|r| r.room_id)
        .collect();
    assert_eq!(found, ["room6", "room5", "room4", "room3", "room2"]);
}

#[test]
fn seats_follow_the_stored_room_and_the_call_capped_at_nine_people() {
    let ids: Vec<String> = (0..9).map(|n| format!("{n:02x}").repeat(16)).collect();
    let stored = mirror::RoomRow {
        world_id: 1,
        room_id: "r".into(),
        chat_id: "c".into(),
        conversation_id: 1,
        people: ids
            .iter()
            .map(|id| mirror::RoomPerson {
                id: id.clone(),
                name: String::new(),
            })
            .collect(),
        updated_at: 0,
    };
    let nine = mirror::seats(
        None,
        "engram_room_open",
        &json!({ "add": ids.iter().map(|id| json!({ "id": id })).collect::<Vec<_>>() }),
    )
    .unwrap();
    assert_eq!((nine.people, nine.lit.len()), (9, 9), "nine people give nine silhouettes");
    let out = mirror::seats(Some(&stored), "engram_room_open", &json!({ "remove": [ids[4]] })).unwrap();
    assert_eq!(
        (out.people, out.lit.len(), out.lit.contains(&4)),
        (9, 8, false),
        "one taken out fades, eight stay"
    );
    let asked = mirror::seats(Some(&stored), "engram_room_ask", &json!({ "room_id": "r", "to": [ids[1], ids[3]] })).unwrap();
    assert_eq!((asked.people, asked.lit), (9, vec![1, 3]), "only the two asked glow");
    let everyone = mirror::seats(Some(&stored), "engram_room_ask", &json!({ "room_id": "r", "to": "all" })).unwrap();
    assert_eq!(everyone.lit.len(), 9);
    let crowd = mirror::seats(Some(&stored), "engram_room_open", &json!({ "add": [{ "id": "f".repeat(32) }] })).unwrap();
    assert_eq!(crowd.people, 9, "never more than nine at the table");
    assert!(mirror::seats(Some(&stored), "engram_contact", &json!({})).is_none());
}

#[tokio::test(flavor = "multi_thread")]
async fn the_room_animations_carry_how_many_sit_at_the_table_and_who_is_lit() {
    let mut sc = scene(rules()).await;
    let c = opened(&mut sc, 4).await;
    let from = sc.s.seen.len();
    sc.fake.turn(Turn {
        answer: "İkisine sordum.".into(),
        tools: vec![room_tool(
            "engram_room_ask",
            json!({ "room_id": ROOM, "to": [person(1)["id"], person(3)["id"]], "message": "Siz?" }),
            json!({ "chat_id": ROOM_CHAT, "room_id": ROOM, "to": [person(1)["id"], person(3)["id"]], "held_credits": 4 }),
        )],
        ..Turn::default()
    });
    ask(&mut sc, "İkisine sor", Some(c), "İkisine sordum.").await;
    let start =
        sc.s.seen
            .iter()
            .skip(from)
            .find(|v| v["event"]["type"] == "animation_start" && v["event"]["animation"] == "engram_room_ask")
            .cloned()
            .expect("the ask plays at the obsidian table");
    assert_eq!(start["event"]["people"], json!(4));
    assert_eq!(start["event"]["lit"], json!([1, 3]));
    assert_eq!(start["event"]["item"].as_str().map(|i| i.starts_with("obsidian_table")), Some(true));
    let plain =
        sc.s.seen
            .iter()
            .find(|v| v["event"]["type"] == "animation_start" && v["event"]["animation"] == "think");
    assert!(
        plain.is_none_or(|v| v["event"].get("people").is_none()),
        "other animations leave the fields out"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_collective_photo_comes_through_blackshard_only_for_a_signed_in_world() {
    let sc = scene(rules()).await;
    let (peer, bare, odd) = ("a".repeat(32), "b".repeat(32), "c".repeat(32));
    sc.fake.collective_person(&peer, "Ayşe", Some(&Fake::portrait()));
    sc.fake.collective_person(&bare, "Mert", None);
    sc.fake.collective_person(&odd, "Can", Some(b"not a picture"));
    let get = |path: String, cookie: Option<String>| {
        let mut request = sc.w.http.get(sc.w.url(&path));
        if let Some(cookie) = cookie {
            request = request.header("cookie", format!("engram_world={cookie}"));
        }
        request.send()
    };
    let shown = get(format!("/api/collective-photos/{peer}"), Some(sc.cookie.clone())).await.unwrap();
    assert_eq!(shown.status().as_u16(), 200);
    assert_eq!(shown.headers()["content-type"], "image/jpeg");
    assert_eq!(shown.headers()["x-content-type-options"], "nosniff");
    assert!(shown.headers()["cache-control"].to_str().unwrap().starts_with("private, max-age="));
    assert_eq!(shown.bytes().await.unwrap().as_ref(), Fake::portrait().as_slice());
    for missing in [bare.as_str(), odd.as_str(), "d".repeat(32).as_str()] {
        let none = get(format!("/api/collective-photos/{missing}"), Some(sc.cookie.clone())).await.unwrap();
        assert_eq!(none.status().as_u16(), 404, "{missing}");
        assert!(none.headers()["cache-control"].to_str().unwrap().starts_with("private, max-age="));
    }
    assert_eq!(
        get("/api/collective-photos/a%2Fb".into(), Some(sc.cookie.clone()))
            .await
            .unwrap()
            .status()
            .as_u16(),
        400
    );
    let before = sc.fake.collective_calls().len();
    assert_eq!(get(format!("/api/collective-photos/{peer}"), None).await.unwrap().status().as_u16(), 401);
    assert_eq!(sc.fake.collective_calls().len(), before, "a stranger never reaches BlackShard");
}

async fn posted(sc: &Scene, path: &str, body: &str, cookie: Option<&str>) -> (u16, Value) {
    let mut request = sc.w.http.post(sc.w.url(path)).header("content-type", "application/json").body(body.to_string());
    if let Some(cookie) = cookie {
        request = request.header("cookie", format!("engram_world={cookie}"));
    }
    let response = request.send().await.unwrap();
    let status = response.status().as_u16();
    (status, response.json().await.unwrap_or(Value::Null))
}

#[tokio::test(flavor = "multi_thread")]
async fn a_collective_search_page_and_a_specters_card_come_through_blackshard_only_for_a_signed_in_world() {
    let sc = scene(rules()).await;
    let cookie = sc.cookie.clone();
    let (status, page) = posted(
        &sc,
        "/api/collective-search",
        r#"{"criteria":["şef İstanbul"],"rank":[{"text":"sıcak","weight":2}],"online":true,"page":1,"extra":"dropped"}"#,
        Some(&cookie),
    )
    .await;
    assert_eq!(status, 200, "{page}");
    assert_eq!(page["page"], 2);
    assert_eq!(page["people"][0]["name"], "Sayfa 2");
    let sent = sc.fake.collective_calls().into_iter().rfind(|c| c.1 == "search").unwrap().2;
    assert_eq!(
        sent,
        json!({ "criteria": ["şef İstanbul"], "rank": [{ "text": "sıcak", "weight": 2.0 }], "online": true, "page": 1 }),
        "only the search's own fields reach BlackShard"
    );
    let peer = "a".repeat(32);
    let (status, found) = posted(&sc, "/api/collective-inspect", &json!({ "ids": [peer] }).to_string(), Some(&cookie)).await;
    assert_eq!(status, 200, "{found}");
    assert_eq!(
        found,
        json!({ "people": [{ "id": peer, "found": true, "name": "Ayşe", "specters": [{ "id": "s1", "kind": "expert", "card": "## Kariyer\nŞef." }] }] })
    );
    let before = sc.fake.collective_calls().len();
    for (path, body) in [
        ("/api/collective-search", r#"{"criteria":[]}"#),
        ("/api/collective-search", r#"{"criteria":["a"],"page":-1}"#),
        ("/api/collective-search", "kırık"),
        ("/api/collective-inspect", r#"{"ids":[]}"#),
        ("/api/collective-inspect", r#"{"ids":["a/b"]}"#),
    ] {
        assert_eq!(posted(&sc, path, body, Some(&cookie)).await.0, 400, "{path} {body}");
    }
    assert_eq!(posted(&sc, "/api/collective-search", r#"{"criteria":["a"]}"#, None).await.0, 401);
    assert_eq!(posted(&sc, "/api/collective-inspect", &json!({ "ids": [peer] }).to_string(), None).await.0, 401);
    assert_eq!(
        sc.fake.collective_calls().len(),
        before,
        "a malformed ask or a stranger never reaches BlackShard"
    );
}

pub(super) fn watchful() -> Rules {
    Rules {
        collective_wait_s: 1,
        collective_retry_ms: 100,
        ..rules()
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn the_collective_watch_comes_back_with_blackshard_while_the_same_screen_stays_open() {
    let mut sc = scene(watchful()).await;
    let c = written(&mut sc, CHAT).await;
    eventually("the watch runs", || sc.w.app.mirror.watching(sc.world)).await;
    sc.fake.silence_models(true);
    eventually("the world closes with blackshard", || !sc.w.app.is_open(sc.world)).await;
    eventually("the watch stops with the world", || !sc.w.app.mirror.watching(sc.world)).await;
    sc.fake.silence_models(false);
    eventually("the world opens again", || sc.w.app.is_open(sc.world)).await;
    eventually("the watch is back without a new screen", || sc.w.app.mirror.watching(sc.world)).await;
    tokio::time::sleep(std::time::Duration::from_millis(1_500)).await;
    sc.fake.engram_reply(CHAT, "Dönüşte gelen cevap", None, Vec::new());
    sc.fake.feed("resource.changed", Some(CHAT), json!({ "resource": "collective", "id": null }));
    eventually("the reply arrives on the screen that never left", || engram_count(&sc, c) == 1).await;
    sc.s.until("the screen is told", |v| v["event"]["type"] == "collective" && v["event"]["chat_id"] == CHAT)
        .await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_busy_blackshard_feed_is_retried_and_the_collective_watch_keeps_going() {
    let mut sc = scene(watchful()).await;
    let c = written(&mut sc, CHAT).await;
    eventually("the watch runs", || sc.w.app.mirror.watching(sc.world)).await;
    sc.fake.fail_events(3);
    eventually("the busy answers are retried", || {
        sc.w.logs.all().matches("collective_watch_retry").count() >= 3
    })
    .await;
    assert!(sc.w.app.mirror.watching(sc.world), "a 503 does not end the watch");
    tokio::time::sleep(std::time::Duration::from_millis(1_500)).await;
    sc.fake.engram_reply(CHAT, "Meşgulden sonra", None, Vec::new());
    sc.fake.feed("resource.changed", Some(CHAT), json!({ "resource": "collective", "id": null }));
    eventually("the reply still arrives", || engram_count(&sc, c) == 1).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_thread_another_engram_started_and_our_engrams_offer_in_it_come_through_and_the_offer_can_be_withdrawn() {
    let w = crate::testkit::start_with(rules()).await;
    let (fake, c) = w.profile("ev").await;
    let owner_key = fake.key("k1", None);
    let (cookie, _) = w.signed_in(c, &owner_key).await;
    let posted = |path: String, cookie: Option<String>| {
        let mut request = w.http.post(w.url(&path)).header("content-type", "application/json").body("{}");
        if let Some(cookie) = cookie {
            request = request.header("cookie", format!("engram_world={cookie}"));
        }
        async move {
            let response = request.send().await.unwrap();
            let status = response.status().as_u16();
            (status, response.json::<Value>().await.unwrap_or(Value::Null))
        }
    };
    let session = "s".repeat(32);
    let offer = "e".repeat(32);
    fake.agent_thread(json!({
        "thread": { "direction": "in", "peer": "a".repeat(32), "conversation": "c".repeat(32), "kind": "in", "sessionId": session, "specters": ["expert"], "createdAt": 1 },
        "person": { "peer": "a".repeat(32), "name": "Mert", "photo": null, "saved": false, "blocked": false, "updatedAt": 1 },
        "messages": [],
        "offers": [{ "id": offer, "state": "open", "direction": "in" }],
        "chat": [{ "id": "m1", "role": "user", "content": { "text": "Bu kodu hızlandırır mısın?" } }],
        "specters": {}
    }));
    let get = |path: String, cookie: Option<String>| {
        let mut request = w.http.get(w.url(&path));
        if let Some(cookie) = cookie {
            request = request.header("cookie", format!("engram_world={cookie}"));
        }
        request.send()
    };
    let listed: Value = get("/api/collective-threads".into(), Some(cookie.clone())).await.unwrap().json().await.unwrap();
    assert_eq!(listed["threads"][0]["thread"]["sessionId"], session.as_str(), "{listed}");
    assert_eq!(listed["threads"][0]["offers"][0]["id"], offer.as_str());
    let read: Value = get(format!("/api/collective-threads/{session}"), Some(cookie.clone()))
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(read["chat"][0]["content"]["text"], "Bu kodu hızlandırır mısın?", "{read}");
    assert_eq!(
        get(format!("/api/collective-threads/{}", "x".repeat(32)), Some(cookie.clone()))
            .await
            .unwrap()
            .status()
            .as_u16(),
        404,
        "a thread BlackShard doesn't show is not found"
    );
    let (status, withdrawn) = posted(format!("/api/collective-offers/{offer}/withdraw"), Some(cookie.clone())).await;
    assert_eq!(status, 200, "{withdrawn}");
    assert_eq!(withdrawn["offer"]["state"], "withdrawn");
    let (status, again) = posted(format!("/api/collective-offers/{offer}/withdraw"), Some(cookie.clone())).await;
    assert_eq!(status, 409, "an offer that is no longer open stays as it is: {again}");
    let before = fake.collective_calls().len();
    assert_eq!(get("/api/collective-threads".into(), None).await.unwrap().status().as_u16(), 401);
    assert_eq!(posted("/api/collective-offers/a.b/withdraw".into(), Some(cookie.clone())).await.0, 400);
    assert_eq!(posted(format!("/api/collective-offers/{offer}/withdraw"), None).await.0, 401);
    assert_eq!(fake.collective_calls().len(), before, "a stranger or a malformed id never reaches BlackShard");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_world_on_a_key_given_to_a_person_never_sees_another_engrams_threads() {
    let sc = scene(rules()).await;
    let cookie = sc.cookie.clone();
    let response =
        sc.w.http
            .get(sc.w.url("/api/collective-threads"))
            .header("cookie", format!("engram_world={cookie}"))
            .send()
            .await
            .unwrap();
    assert_eq!(response.status().as_u16(), 403);
}
