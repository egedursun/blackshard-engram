use std::time::Duration;

use serde_json::{json, Value};

use super::answered;
use super::body::{owner, scene, Scene};
use crate::protocol::JobKind;
use crate::rules::Rules;
use crate::testkit::{eventually, quick, Fake, FakeRobot, FakeRun, FakeTool, Turn};

const CHAT: &str = "chatfacts01";

fn lively() -> Rules {
    Rules {
        pace_permille: 10,
        life_pace_permille: 10,
        life_tick_ms: 20,
        body_sweep_every_ms: 50,
        stop_wait_ms: 400,
        job_end_wait_ms: 1_500,
        ..quick()
    }
}

async fn request(sc: &Scene, method: reqwest::Method, path: &str, body: Value) -> Value {
    let answer =
        sc.w.http
            .request(method, sc.w.url(path))
            .header("cookie", format!("engram_world={}", sc.cookie))
            .json(&body)
            .send()
            .await
            .unwrap();
    assert_eq!(answer.status(), 200, "{path} {body}");
    answer.json().await.unwrap()
}

async fn did(sc: &mut Scene, kind: &str) {
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    let (failed, answer) = sc.fake.world_tool("live", json!({ "activities": [{ "type": kind }] }), &job).await;
    assert!(!failed, "{answer}");
    sc.s.until("the meal", |v| {
        v["event"]["type"] == "activity_state" && v["event"]["activity"] == kind && v["event"]["status"] == "done"
    })
    .await;
    sc.fake.job_end(&job, "done", "").await.unwrap();
}

async fn half_done(sc: &mut Scene, chore: &str) {
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    let (failed, answer) = sc.fake.world_tool("live", json!({ "activities": [{ "type": chore }] }), &job).await;
    assert!(!failed, "{answer}");
    let state = |status: &'static str| {
        let chore = chore.to_string();
        move |v: &Value| v["event"]["type"] == "activity_state" && v["event"]["activity"] == chore && v["event"]["status"] == status
    };
    sc.s.until("the chore running", state("running")).await;
    tokio::time::sleep(Duration::from_millis(150)).await;
    let (failed, stopped) = sc.fake.world_tool("live", json!({ "stop": true }), &job).await;
    assert!(!failed, "{stopped}");
    sc.s.until("the chore cut", state("cut")).await;
    sc.fake.job_end(&job, "done", "").await.unwrap();
}

async fn game(sc: &Scene) {
    request(sc, reqwest::Method::POST, "/api/game", json!({ "kind": "dama", "color": "white" })).await;
    let a3 = crate::minigames::chess::parse_square("a3").unwrap();
    let a4 = crate::minigames::chess::parse_square("a4").unwrap();
    request(sc, reqwest::Method::POST, "/api/game/move", json!({ "path": [a3, a4] })).await;
    let (app, world) = (sc.w.app.clone(), sc.world);
    eventually("a live game", || app.game_note(world, true).iter().any(|l| l.contains("dama"))).await;
}

async fn engram_chat(sc: &mut Scene) {
    sc.fake.engram_chat("k1", CHAT, &"a".repeat(32), "Ayşe");
    let result = json!({ "status": "sent", "message_id": "m-1", "conversation": "conv-x", "held_credits": 1, "chat_id": CHAT });
    sc.fake.turn(Turn {
        answer: "Ayşe'ye yazdım.".into(),
        tools: vec![FakeTool {
            name: "engram_contact".into(),
            input: json!({ "to": "a".repeat(32), "specters": ["expert"], "message": "Merhaba Ayşe", "price": 1 }),
            result: result.to_string(),
        }],
        ..Turn::default()
    });
    answered(&mut sc.s, "Ayşe'ye yaz").await;
    let (app, world) = (sc.w.app.clone(), sc.world);
    eventually("the engram chat is kept", || crate::mirror::chat(&app.db(), world, CHAT).unwrap().is_some()).await;
}

fn started_notes(sc: &Scene) -> Vec<(Value, String)> {
    sc.fake
        .calls()
        .into_iter()
        .filter(|(tool, _, _)| tool == crate::hooks::JOB_START)
        .map(|(_, payload, answer)| (payload["job"].clone(), answer["note"].as_str().unwrap_or_default().to_string()))
        .collect()
}

fn note_of_world_kind(sc: &Scene, kind: JobKind) -> Option<String> {
    started_notes(sc)
        .into_iter()
        .rev()
        .find(|(job, _)| job["metadata"]["world_kind"] == kind.as_str())
        .map(|(_, note)| note)
}

async fn theirs(sc: &Scene, job: Value) -> String {
    let note = sc.fake.job_start(&job).await.unwrap()["note"].as_str().unwrap_or_default().to_string();
    sc.fake.job_end(&job, "done", "").await.unwrap();
    note
}

async fn wire_notes(sc: &mut Scene) -> Vec<(JobKind, String)> {
    let mut all = Vec::new();
    answered(&mut sc.s, "Nasılsın?").await;
    all.push((JobKind::Chat, note_of_world_kind(sc, JobKind::Chat).expect("the chat's hook_job_start")));
    sc.w.app.run_wake(sc.world).await;
    all.push((JobKind::Wake, note_of_world_kind(sc, JobKind::Wake).expect("the wake's hook_job_start")));
    sc.fake.turn(Turn {
        answer: "Robotu gönderdim.".into(),
        run: Some(FakeRun {
            run_id: "r-facts".into(),
            robots: vec![FakeRobot {
                title: "Hava".into(),
                report: "Güneşli.".into(),
                ..FakeRobot::default()
            }],
            wait: false,
        }),
        ..Turn::default()
    });
    sc.fake.turn(Turn {
        answer: "Rapor geldi.".into(),
        ..Turn::default()
    });
    answered(&mut sc.s, "Bir robot gönder").await;
    let fake = sc.fake.clone();
    eventually("the robot report's hook_job_start", || {
        fake.calls()
            .iter()
            .any(|(tool, payload, _)| tool == crate::hooks::JOB_START && payload["job"]["metadata"]["world_kind"] == "robot_report")
    })
    .await;
    all.push((JobKind::RobotReport, note_of_world_kind(sc, JobKind::RobotReport).unwrap()));
    all.push((JobKind::Trigger, theirs(sc, Fake::job("trigger", owner())).await));
    all.push((JobKind::BlackshardWake, theirs(sc, Fake::job("wake", owner())).await));
    all.push((JobKind::AppChat, theirs(sc, Fake::job("chat", owner())).await));
    sc.fake.engram_reply(CHAT, "Tabii.", None, Vec::new());
    all.push((JobKind::EngramReply, theirs(sc, Fake::engram_job(CHAT, "k1", Some("p1"))).await));
    all
}

const THINKING: [JobKind; 7] = [
    JobKind::Chat,
    JobKind::Wake,
    JobKind::RobotReport,
    JobKind::Trigger,
    JobKind::BlackshardWake,
    JobKind::AppChat,
    JobKind::EngramReply,
];

fn kinds_of(sc: &Scene) -> Vec<JobKind> {
    let mut kinds: Vec<JobKind> = sc.w.jobs(sc.world).into_iter().map(|j| j.kind).filter(|k| THINKING.contains(k)).collect();
    kinds.sort_by_key(|k| k.as_str());
    kinds.dedup();
    kinds
}

fn live_block(sc: &Scene, kind: JobKind) -> String {
    let job = sc.w.jobs(sc.world).into_iter().next().expect("a job row");
    let row = crate::store::JobRow {
        kind,
        id: format!("live-{}", kind.as_str()),
        ..job
    };
    let parts: Vec<String> = crate::note::LIVE
        .iter()
        .filter_map(|part| part(&sc.w.app, &row))
        .map(|said| said.text)
        .collect();
    parts.join("\n\n")
}

#[tokio::test(flavor = "multi_thread")]
async fn every_job_kind_on_the_wire_gets_the_same_needs_chores_activity_room_and_game_facts() {
    let mut sc = scene(lively()).await;
    request(&sc, reqwest::Method::PATCH, "/api/settings", json!({ "leisure": false, "forced_below": 0 })).await;
    did(&mut sc, "eat").await;
    half_done(&mut sc, "dishes").await;
    engram_chat(&mut sc).await;
    game(&sc).await;
    sc.w.app.hold_life_clock();
    let notes = wire_notes(&mut sc).await;
    let mut asked: Vec<JobKind> = notes.iter().map(|(k, _)| *k).collect();
    asked.sort_by_key(|k| k.as_str());
    assert_eq!(asked, kinds_of(&sc), "every thinking kind went over the wire");
    let (values, open) = sc.w.app.need_values(sc.world);
    assert!(open, "the life runs");
    let (needs, _) = crate::needs::sentences(&values, &sc.w.app.rules);
    for (kind, note) in &notes {
        for need in &needs {
            assert!(note.contains(need.as_str()), "{kind:?} lacks the need {need}:\n{note}");
        }
        for fact in [
            "Şu an ",
            "Bedenim: ",
            "Bekleyen ev işleri: bulaşık (yeni; ",
            "masa silme (yeni)",
            "Evdeki robotlar: 10 robot yuvası",
            "Mevsim: kış",
            "Bulunduğum yerin komşuları: ",
            "dama oyunu sürüyor",
        ] {
            assert!(note.contains(fact), "{kind:?} lacks {fact}:\n{note}");
        }
        assert!(
            note.lines().any(|l| crate::text::here::ROOMS.iter().any(|r| l.starts_with(r.here.0))),
            "{kind:?} lacks its room:\n{note}"
        );
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn one_builder_gives_every_thinking_kind_the_same_live_state_block_leftovers_included() {
    let mut sc = scene(lively()).await;
    request(&sc, reqwest::Method::PATCH, "/api/settings", json!({ "leisure": false, "forced_below": 0 })).await;
    did(&mut sc, "eat").await;
    half_done(&mut sc, "dishes").await;
    game(&sc).await;
    request(&sc, reqwest::Method::POST, "/api/game/pause", json!({})).await;
    sc.w.app.hold_life_clock();
    let (app, world) = (sc.w.app.clone(), sc.world);
    eventually("no game turn runs", || {
        crate::store::running_jobs(&app.db(), world)
            .unwrap_or_default()
            .iter()
            .all(|j| j.kind != JobKind::Game)
    })
    .await;
    let mut last = app.here_note(world).tr;
    for _ in 0..50 {
        tokio::time::sleep(Duration::from_millis(150)).await;
        let now = app.here_note(world).tr;
        if now == last {
            break;
        }
        last = now;
    }
    let meal: i64 =
        sc.w.app
            .db()
            .query_row("SELECT id FROM life_activities WHERE world_id = ?1 AND type = 'eat'", [sc.world], |r| r.get(0))
            .unwrap();
    crate::activity::add_leftover(&sc.w.app.db(), sc.world, meal, "closed").unwrap();
    // The house goes on living while the blocks are built: a mop robot leaves its dock, the clock's minute turns. The
    // blocks are compared only when the chat's block reads the same before and after them, so every kind is built from
    // one moment of the house.
    for _ in 0..50 {
        let chat = live_block(&sc, JobKind::Chat);
        for fact in ["Bekleyen ev işleri: ", "Yarım kalan: ", "dama oyunu sürüyor", "Tokum."] {
            assert!(chat.contains(fact), "{fact}:\n{chat}");
        }
        let blocks: Vec<(JobKind, String)> = THINKING.into_iter().map(|kind| (kind, live_block(&sc, kind))).collect();
        if live_block(&sc, JobKind::Chat) != chat {
            continue;
        }
        for (kind, block) in blocks {
            assert_eq!(block, chat, "{kind:?} sees the chat's live state");
        }
        return;
    }
    panic!("the house never stood still for one round of blocks");
}
