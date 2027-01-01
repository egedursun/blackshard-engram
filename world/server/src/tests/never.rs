//! Never have I ever with the owner at the bar counter: the statements in turn, both answers, the shots (the engram's
//! feed its drunk level), the memory search every engram answer waits for, either side ending it, and the engram's turn
//! once the owner has ended it.

use std::sync::Arc;
use std::time::Duration;

use serde_json::{json, Value};
use tokio::sync::Notify;

use super::minigames::{games_asked, open, pane, post, prompt};
use crate::minigames::{store, GameStatus, TOOL};
use crate::testkit::{eventually, FakeTool, Turn};

const SETTLE: Duration = Duration::from_millis(600);

fn game(input: Value) -> FakeTool {
    FakeTool {
        name: TOOL.into(),
        input,
        result: String::new(),
    }
}

fn search(q: &str) -> FakeTool {
    FakeTool {
        name: "memory_search".into(),
        input: json!({ "q": q }),
        result: json!({ "results": [] }).to_string(),
    }
}

fn has_all(text: &str, parts: &[&str]) {
    for part in parts {
        assert!(text.contains(part), "{part} missing from:\n{text}");
    }
}

fn drunk(sc: &super::body::Scene) -> u64 {
    sc.w.app.with_stage(sc.world, |st, _| st.drunk_level(crate::db::now_ms()))
}

fn staged(v: &Value) -> bool {
    v["event"]["type"] == "animation_start" && v["event"]["animation"] == crate::life::NEVER_GAME
}

#[tokio::test(flavor = "multi_thread")]
async fn the_owner_and_the_engram_write_in_turn_both_answer_the_engram_searches_before_it_answers_and_its_shot_makes_it_drunk() {
    let mut sc = open().await;
    sc.fake.game_turn(Turn {
        answer: "Dalış mı? Hiç yapmadım.".into(),
        tools: vec![search("dalış"), game(json!({ "action": "reply", "did": false }))],
        ..Turn::default()
    });
    let (status, started) = post(&sc, "/api/game", json!({ "kind": "never_have_i_ever", "color": "white" })).await;
    assert_eq!(status, 200, "{started}");
    let g = &started["game"];
    assert_eq!((g["status"].clone(), g["turn"].clone()), (json!("ready"), json!("owner")), "white writes first");
    assert_eq!(g["never"]["can_say"], true);
    assert_eq!(g["never"]["can_answer"], false, "nothing to answer yet");
    let (status, refused) = post(&sc, "/api/game/move", json!({ "did": true })).await;
    assert_eq!(status, 409, "{refused}");
    let (status, said) = post(&sc, "/api/game/move", json!({ "text": "Ben hiç dalış yapmadım." })).await;
    assert_eq!(status, 200, "{said}");
    let g = &said["game"];
    assert_eq!((g["status"].clone(), g["turn"].clone()), (json!("playing"), json!("engram")));
    assert_eq!((g["never"]["can_say"].clone(), g["never"]["can_answer"].clone()), (json!(false), json!(true)));
    let (status, _) = post(&sc, "/api/game/move", json!({ "text": "Ben hiç uçmadım." })).await;
    assert_eq!(status, 409, "no statement while one is open");
    let (status, answered) = post(&sc, "/api/game/move", json!({ "did": true })).await;
    assert_eq!(status, 200, "the owner answers while the engram thinks: {answered}");
    assert_eq!(answered["game"]["never"]["owner_shots"], 1);
    eventually("the engram's turn is asked", || !games_asked(&sc).is_empty()).await;
    let (body, _) = games_asked(&sc)[0].clone();
    assert_eq!(body["metadata"]["world_kind"], "game");
    let facts = prompt(&body);
    has_all(
        &facts,
        &[
            "ile başlattığın Ben hiç oyunu sürüyor.",
            "Kurallar: iki oyuncu sırayla",
            "memory_search",
            "şu cümleyi yazdı: “Ben hiç dalış yapmadım.” Senin cevabın bekleniyor",
            "İçilen shot: sen 0,",
        ],
    );
    for advice in ["öneri", "should", "eğlen", "dürüst ol", "Skor ("] {
        assert!(!facts.contains(advice), "the facts carry no steering and no series score: {advice}\n{facts}");
    }
    let world = sc.world;
    eventually("the engram's answer lands", || {
        sc.w.app
            .game_pane(world)
            .game
            .and_then(|g| g.never)
            .is_some_and(|n| n.rounds[0].engram == Some(false))
    })
    .await;
    let now = pane(&sc).await;
    assert_eq!(now["game"]["turn"], "engram", "the engram writes the next statement");
    assert_eq!(drunk(&sc), 0, "no shot for the engram yet");

    let hold = Arc::new(Notify::new());
    let started = Arc::new(Notify::new());
    sc.fake.game_turn(Turn {
        answer: String::new(),
        started: Some(started.clone()),
        hold: Some(hold.clone()),
        ..Turn::default()
    });
    post(&sc, "/api/game/ask", json!({})).await;
    started.notified().await;
    let (_, job) = games_asked(&sc).last().unwrap().clone();
    let call = |input: Value| {
        let fake = &sc.fake;
        let job = job.clone();
        async move { fake.world_tool(TOOL, input, &job).await }
    };
    let (failed, said) = call(json!({ "action": "say", "statement": "Ben hiç karaoke yapmadım.", "did": true })).await;
    assert!(!failed, "{said}");
    assert_eq!(said["written"], "Cümlen yazıldı: “Ben hiç karaoke yapmadım.”");
    assert!(said.get("answer").is_none(), "no answer without a search first: {said}");
    assert!(said["unanswered"].as_str().unwrap().contains("Önce ara"), "{said}");
    assert!(said["state"].as_str().unwrap().contains("Kendi cevabın bekleniyor"), "{said}");
    let (failed, refused) = call(json!({ "action": "reply", "did": true })).await;
    assert!(failed);
    assert!(refused.as_str().unwrap().contains("memory_search"), "{refused}");
    let (failed, refused) = call(json!({ "action": "say", "statement": "Ben hiç uçmadım." })).await;
    assert!(failed);
    assert!(refused.as_str().unwrap().contains("cümle yazma sırası sende değil"), "{refused}");
    let call_id = "call-search-1";
    sc.fake.tool_start(&job, call_id, "memory_search", json!({ "q": "karaoke" })).await.unwrap();
    sc.fake.tool_end(&job, call_id, "memory_search", "done", "{\"results\":[]}").await.unwrap();
    let (failed, replied) = call(json!({ "action": "reply", "did": true })).await;
    assert!(!failed, "{replied}");
    assert_eq!(replied["answer"], "Cevabın kaydedildi: yaptım (shot içildi). Bir shot içtin.");
    hold.notify_one();
    assert_eq!(drunk(&sc), 1, "the engram's shot feeds its drunk level");
    let stored = crate::drunk::Drunk::stored(&sc.w.app.db(), sc.world).unwrap().unwrap();
    assert_eq!(stored.level, 1, "and the level is stored");
    let seen =
        sc.s.until("the bar shows the engram's shot", |v| {
            staged(v) && v["event"]["board"]["never"]["engram"].as_array().is_some_and(|a| a.len() == 1)
        })
        .await;
    assert_eq!(seen["event"]["item"], "bar_counter_1", "the house bar, not the karaoke bar");
    assert_eq!(seen["event"]["board"]["never"]["owner"].as_array().unwrap().len(), 1);
    let now = pane(&sc).await;
    let n = &now["game"]["never"];
    assert_eq!((n["owner_shots"].clone(), n["engram_shots"].clone()), (json!(1), json!(1)));
    assert_eq!((n["can_answer"].clone(), n["can_say"].clone()), (json!(true), json!(false)));
    assert_eq!(
        n["rounds"][1],
        json!({ "by": "engram", "text": "Ben hiç karaoke yapmadım.", "owner": null, "engram": true })
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn the_owner_ending_it_gives_the_engram_one_turn_told_the_shots_and_the_result_is_kept_in_its_activity_log() {
    let sc = open().await;
    sc.fake.game_turn(Turn {
        answer: String::new(),
        tools: vec![search("paraşüt"), game(json!({ "action": "reply", "did": true }))],
        ..Turn::default()
    });
    post(&sc, "/api/game", json!({ "kind": "never_have_i_ever", "color": "white" })).await;
    post(&sc, "/api/game/move", json!({ "text": "Ben hiç paraşütle atlamadım." })).await;
    post(&sc, "/api/game/move", json!({ "did": false })).await;
    let world = sc.world;
    eventually("the engram's answer lands", || {
        sc.w.app.game_pane(world).game.and_then(|g| g.never).is_some_and(|n| n.engram_shots == 1)
    })
    .await;
    let answer = "Yeter, başım döndü.";
    sc.fake.game_turn(Turn {
        answer: answer.into(),
        ..Turn::default()
    });
    let asked = games_asked(&sc).len();
    let (status, ended) = post(&sc, "/api/game/resign", json!({})).await;
    assert_eq!(status, 200, "{ended}");
    assert_eq!(ended["game"]["status"], "over");
    assert_eq!(ended["game"]["outcome"], json!({ "winner": null, "end": "enough", "points": 0 }));
    assert_eq!(ended["game"]["never"]["enough"], "owner");
    eventually("the engram's end turn", || games_asked(&sc).len() == asked + 1).await;
    let facts = prompt(&games_asked(&sc).last().unwrap().0);
    has_all(
        &facts,
        &["ile başlattığın Ben hiç oyunu bitti.", "İçilen shot: sen 1,", "Oyunu Karşıdaki bitirdi."],
    );
    assert!(!facts.contains("Senin cevabın bekleniyor"), "{facts}");
    tokio::time::sleep(SETTLE).await;
    assert_eq!(games_asked(&sc).len(), asked + 1, "exactly one turn for the end");
    let row =
        sc.w.activity(sc.world)
            .into_iter()
            .find(|a| a.name == "game_never_have_i_ever")
            .expect("the game in the activity log");
    let result: Value = serde_json::from_str(&row.result.unwrap_or_default()).unwrap();
    assert_eq!(result["shots"], json!({ "owner": 0, "engram": 1, "statements": 1 }));
    assert!(result["tr"].as_str().unwrap().contains("Ben hiç oynadım: ben 1,"), "{result}");
    assert!(result["en"].as_str().unwrap().contains("I drank 1 shots"), "{result}");
}

#[tokio::test(flavor = "multi_thread")]
async fn the_engram_ends_it_itself_with_no_second_turn_and_a_paused_game_takes_no_statement() {
    let sc = open().await;
    let hold = Arc::new(Notify::new());
    let started = Arc::new(Notify::new());
    sc.fake.game_turn(Turn {
        answer: String::new(),
        started: Some(started.clone()),
        hold: Some(hold.clone()),
        ..Turn::default()
    });
    post(&sc, "/api/game", json!({ "kind": "never_have_i_ever", "color": "black" })).await;
    started.notified().await;
    let (_, job) = games_asked(&sc)[0].clone();
    let facts = prompt(&games_asked(&sc)[0].0);
    assert!(facts.contains("Cümle yazma sırası sende."), "{facts}");
    let call = |input: Value| {
        let fake = &sc.fake;
        let job = job.clone();
        async move { fake.world_tool(TOOL, input, &job).await }
    };
    let (failed, refused) = call(json!({ "action": "say", "statement": "   " })).await;
    assert!(failed, "{refused}");
    let (failed, said) = call(json!({ "action": "say", "statement": "Never have I ever been to Japan." })).await;
    assert!(!failed, "{said}");
    assert_eq!(post(&sc, "/api/game/pause", json!({})).await.0, 200);
    let (failed, refused) = call(json!({ "action": "reply", "did": false })).await;
    assert!(failed);
    assert_eq!(refused, json!("Oyun duraklatılmış."));
    assert_eq!(
        post(&sc, "/api/game/move", json!({ "did": true })).await.0,
        409,
        "a paused game takes no answer"
    );
    assert_eq!(post(&sc, "/api/game/resume", json!({})).await.0, 200);
    let (failed, over) = call(json!({ "action": "end" })).await;
    assert!(!failed, "{over}");
    assert!(over["over"].as_str().unwrap().starts_with("Oyunu sen bitirdin. İçilen shot: sen 0,"), "{over}");
    hold.notify_one();
    let latest = store::latest(&sc.w.app.db(), sc.world).unwrap().unwrap();
    assert_eq!(latest.status, GameStatus::Over);
    assert!(latest.told, "its own end needs no telling");
    tokio::time::sleep(SETTLE).await;
    assert_eq!(games_asked(&sc).len(), 1, "no end turn after the engram's own end");
    let (failed, refused) = {
        let job = crate::testkit::Fake::job("trigger", super::body::owner());
        sc.fake.job_start(&job).await.unwrap();
        let out = sc.fake.world_tool(TOOL, json!({ "action": "end" }), &job).await;
        sc.fake.job_end(&job, "done", "").await.unwrap();
        out
    };
    assert!(failed, "nothing to end now: {refused}");
}
