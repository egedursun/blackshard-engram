use std::sync::Arc;

use serde_json::{json, Value};
use tokio::sync::Notify;

use super::minigames::{games_asked, mover, open, pane, post, prompt};
use crate::testkit::{eventually, Turn};

fn point(text: &str, size: u8) -> u64 {
    u64::from(crate::minigames::go::parse_point(text, size).unwrap())
}

#[tokio::test(flavor = "multi_thread")]
async fn the_owner_starts_go_on_the_size_picked_places_a_stone_and_the_engram_answers_from_facts_only() {
    let mut sc = open().await;
    sc.fake.game_turn(Turn {
        answer: String::new(),
        tools: vec![mover("C3")],
        ..Turn::default()
    });
    let (status, started) = post(&sc, "/api/game", json!({ "kind": "go", "color": "black", "options": { "size": 9 } })).await;
    assert_eq!(status, 200, "{started}");
    let go = &started["game"]["go"];
    assert_eq!(go["size"], 9);
    assert_eq!(go["legal"].as_array().unwrap().len(), 81);
    assert_eq!(go["komi"], 7.5);
    assert_eq!(started["game"]["turn"], "owner", "black moves first");
    assert_eq!(started["game"]["options"], json!({ "size": 9 }));
    assert_eq!(
        started["game"]["can_offer_draw"], false,
        "Go has no draw offers: half a point of komi means no ties"
    );
    let (status, moved) = post(&sc, "/api/game/move", json!({ "text": "E5" })).await;
    assert_eq!(status, 200, "{moved}");
    eventually("the engram's turn is asked", || !games_asked(&sc).is_empty()).await;
    let (body, _) = games_asked(&sc)[0].clone();
    assert_eq!(body["metadata"]["world_kind"], "game");
    let facts = prompt(&body);
    for part in [
        "ile Go oyunu başladı.",
        "ile başlattığın Go oyunu sürüyor.",
        "Seçenek: 9×9 tahta.",
        "Sen beyaz taşlarla oynuyorsun",
        "Hamle sırası sende.",
        "son hamlesinde E5 oynadı.",
        "Kurallar: 9×9 tahta; alan sayımı",
        "beyaza 7,5 komi; pozisyonel süper-ko; intihar yasak.",
        "5 . . . . X . . . .",
        "  A B C D E F G H J",
        "Alınan taşlar: senin aldığın 0",
        "Skor (Go): sen 0",
    ] {
        assert!(facts.contains(part), "{part} missing from:\n{facts}");
    }
    for advice in ["öneri", "en iyi", "dikkat", "should", "best move", "Düşün", "iyi bir hamle"] {
        assert!(!facts.contains(advice), "the facts carry no steering: {advice}");
    }
    let world = sc.world;
    eventually("the engram's stone lands on the board", || {
        sc.w.app.game_pane(world).game.and_then(|g| g.go).is_some_and(|g| g.moves == ["E5", "C3"])
    })
    .await;
    let after = pane(&sc).await;
    let go = &after["game"]["go"];
    assert_eq!(after["game"]["turn"], "owner");
    assert_eq!(go["last"], point("C3", 9));
    assert_eq!(go["cells"][point("E5", 9) as usize], "b");
    assert_eq!(go["cells"][point("C3", 9) as usize], "w");
    assert_eq!(go["history"][0]["by"], "owner");
    assert_eq!(go["history"][1]["by"], "engram");
    assert_eq!(go["history"][1]["at"], point("C3", 9));
    assert_eq!(go["legal"].as_array().unwrap().len(), 79);
    let (status, refused) = post(&sc, "/api/game/move", json!({ "text": "C3" })).await;
    assert_eq!((status, refused["error"]["code"].clone()), (400, json!("game_illegal")), "{refused}");
    sc.s.until("a game event on the screen", |v| {
        v["event"]["type"] == "game" && v["event"]["game"]["go"]["moves"].as_array().is_some_and(|m| m.len() == 2)
    })
    .await;
}

#[tokio::test(flavor = "multi_thread")]
async fn an_illegal_go_move_is_refused_with_its_reason_and_after_three_the_legal_points_and_the_pass_are_listed() {
    let sc = open().await;
    let started = Arc::new(Notify::new());
    let hold = Arc::new(Notify::new());
    sc.fake.game_turn(Turn {
        answer: String::new(),
        started: Some(started.clone()),
        hold: Some(hold.clone()),
        ..Turn::default()
    });
    post(&sc, "/api/game", json!({ "kind": "go", "color": "black", "options": { "size": 9 } })).await;
    post(&sc, "/api/game/move", json!({ "text": "E5" })).await;
    started.notified().await;
    let (_, job) = games_asked(&sc)[0].clone();
    let game = |input: Value| {
        let fake = &sc.fake;
        let job = job.clone();
        async move { fake.world_tool(crate::minigames::TOOL, input, &job).await }
    };
    let (failed, text) = game(json!({ "action": "move", "move": "E5" })).await;
    assert!(failed);
    assert!(text.as_str().unwrap().contains("o noktada zaten bir taş var"), "{text}");
    let (failed, text) = game(json!({ "action": "move", "move": "accept" })).await;
    assert!(failed);
    assert!(text.as_str().unwrap().contains("oyun puanlama aşamasında değil"), "{text}");
    let (failed, text) = game(json!({ "action": "move", "move": "Z1" })).await;
    assert!(failed);
    let text = text.as_str().unwrap().to_string();
    assert!(text.contains("bu yazım okunamadı (okunan yazımlar: D4, Q16, pass"), "{text}");
    assert!(
        text.contains("Geçerli hamleler: pass, A1, B1, C1"),
        "the third miss lists the pass and the legal points: {text}"
    );
    assert!(!text.contains(", E5,"), "the taken point is not listed: {text}");
    let (failed, state) = game(json!({ "action": "state" })).await;
    assert!(!failed);
    assert!(state["state"].as_str().unwrap().contains("Son denediğin hamle (Z1) geçersizdi"), "{state}");
    let (failed, played) = game(json!({ "action": "move", "move": "pass" })).await;
    assert!(!failed, "{played}");
    assert_eq!(played["played"], "Hamlen yapıldı: pass.");
    assert!(
        played["state"]
            .as_str()
            .unwrap()
            .contains("Son hamle pastı; bir pas daha oyunu puanlama aşamasına geçirir."),
        "{played}"
    );
    hold.notify_one();
    let now = pane(&sc).await;
    assert_eq!(now["game"]["go"]["moves"], json!(["E5", "pass"]));
    assert_eq!(now["game"]["go"]["passes"], 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn two_passes_open_the_scoring_the_owner_marks_and_accepts_the_engram_accepts_and_the_count_ends_the_game() {
    let sc = open().await;
    let world = sc.world;
    let app = &sc.w.app;
    sc.fake.game_turn(Turn {
        answer: String::new(),
        tools: vec![mover("pass")],
        ..Turn::default()
    });
    let asked = Arc::new(Notify::new());
    let held = Arc::new(Notify::new());
    sc.fake.game_turn(Turn {
        answer: String::new(),
        started: Some(asked.clone()),
        hold: Some(held.clone()),
        ..Turn::default()
    });
    post(&sc, "/api/game", json!({ "kind": "go", "color": "black", "options": { "size": 9 } })).await;
    post(&sc, "/api/game/move", json!({ "text": "E5" })).await;
    eventually("the engram passes", || {
        app.game_pane(world).game.and_then(|g| g.go).is_some_and(|g| g.moves.len() == 2)
    })
    .await;
    let (status, scoring) = post(&sc, "/api/game/move", json!({ "text": "pass" })).await;
    assert_eq!(status, 200, "{scoring}");
    let go = &scoring["game"]["go"];
    assert!(go["scoring"].is_object(), "{scoring}");
    assert_eq!(scoring["game"]["turn"], "owner", "the owner marks first");
    assert!(go["legal"].as_array().unwrap().is_empty(), "no stone goes down while scoring");
    let (status, _) = post(&sc, "/api/game/move", json!({ "text": "alive E5" })).await;
    assert_eq!(status, 200);
    let (status, refused) = post(&sc, "/api/game/move", json!({ "text": "D4" })).await;
    assert_eq!(status, 400, "{refused}");
    let (status, accepted) = post(&sc, "/api/game/move", json!({ "text": "accept" })).await;
    assert_eq!(status, 200, "{accepted}");
    assert_eq!(accepted["game"]["go"]["scoring"]["owner_accepted"], true);
    assert_eq!(accepted["game"]["turn"], "engram");
    asked.notified().await;
    let (body, job) = games_asked(&sc).last().cloned().unwrap();
    let facts = prompt(&body);
    for part in [
        "Oyun iki pasla puanlama aşamasında.",
        "dead D4 (o taşın grubu ölü)",
        "Ölü işaretli taş yok.",
        "Bu işaretle sayım: sen 7,5,",
        "81 (komi 7,5 dahil);",
        "73,5 puan önde.",
        "bu işareti kabul etti.",
    ] {
        assert!(facts.contains(part), "{part} missing from:\n{facts}");
    }
    let (failed, done) = sc
        .fake
        .world_tool(crate::minigames::TOOL, json!({ "action": "move", "move": "accept" }), &job)
        .await;
    held.notify_one();
    assert!(!failed, "{done}");
    assert!(done["state"].as_str().unwrap().contains("kazandı (sayım, 73,5 puan farkla)."), "{done}");
    let over = pane(&sc).await;
    assert_eq!(over["game"]["status"], "over");
    assert_eq!(over["game"]["outcome"], json!({ "winner": "owner", "end": "score", "points": 1 }));
    let count = &over["game"]["go"]["count"];
    assert_eq!(
        (count["owner"].clone(), count["engram"].clone(), count["margin"].clone()),
        (json!(81.0), json!(7.5), json!(73.5))
    );
    assert_eq!(count["winner"], "owner");
    assert!(count["territory"].as_array().unwrap().iter().all(|t| t == "b"), "every point is black's");
    let logged = sc.w.activity(world);
    let row = logged.iter().find(|r| r.name == "game_go").expect("the game is logged");
    assert_eq!(row.status, "done");
    assert!(row.result.clone().unwrap_or_default().contains("sayım, 73,5 puan farkla"), "{:?}", row.result);
    assert!(app.game_note(world, true).is_empty(), "its own accept told it the result");
}

#[tokio::test(flavor = "multi_thread")]
async fn when_the_owner_resigns_at_go_the_engram_gets_its_last_word_with_the_final_board() {
    let sc = open().await;
    let world = sc.world;
    let app = &sc.w.app;
    sc.fake.game_turn(Turn {
        answer: String::new(),
        tools: vec![mover("G7")],
        ..Turn::default()
    });
    post(&sc, "/api/game", json!({ "kind": "go", "color": "black", "options": { "size": 9 } })).await;
    post(&sc, "/api/game/move", json!({ "text": "C3" })).await;
    eventually("the engram answers", || {
        app.game_pane(world).game.and_then(|g| g.go).is_some_and(|g| g.moves.len() == 2)
    })
    .await;
    let (status, over) = post(&sc, "/api/game/resign", json!({})).await;
    assert_eq!(status, 200, "{over}");
    eventually("the engram's turn after the resignation", || games_asked(&sc).len() == 2).await;
    let facts = prompt(&games_asked(&sc)[1].0);
    for part in ["ile başlattığın Go oyunu bitti.", "Oyunu sen kazandın (oyunu bırakma).", "7 . . . . . . O . ."] {
        assert!(facts.contains(part), "{part} missing from:\n{facts}");
    }
    assert!(!facts.contains("Hamle sırası"), "{facts}");
    let done = pane(&sc).await;
    assert!(done["game"]["go"]["count"].is_null(), "a resigned game is not counted");
}

#[tokio::test(flavor = "multi_thread")]
async fn the_engram_offers_go_on_a_size_it_picks_and_bad_sizes_are_refused_everywhere() {
    let mut sc = open().await;
    for bad in [
        json!({ "kind": "go", "options": { "size": 11 } }),
        json!({ "kind": "chess", "options": { "size": 9 } }),
        json!({ "kind": "go", "options": { "start": 501 } }),
    ] {
        let (status, refused) = post(&sc, "/api/game", bad.clone()).await;
        assert_eq!(status, 400, "{bad} gives {refused}");
    }
    let (_, plain) = post(&sc, "/api/game", json!({ "kind": "go" })).await;
    assert_eq!(plain["game"]["go"]["size"], 19, "19×19 when no size is picked");
    let id = plain["game"]["game_id"].as_i64().unwrap();
    post(&sc, "/api/game/discard", json!({ "game_id": id })).await;
    let started = Arc::new(Notify::new());
    let hold = Arc::new(Notify::new());
    sc.fake.turn(Turn {
        answer: String::new(),
        started: Some(started.clone()),
        hold: Some(hold.clone()),
        ..Turn::default()
    });
    sc.s.say(json!({ "type": "send", "text": "go?" })).await;
    started.notified().await;
    let (_, chat) = sc.fake.chats().last().cloned().unwrap();
    let (failed, text) = sc
        .fake
        .world_tool(
            crate::minigames::TOOL,
            json!({ "action": "offer", "game": "go", "options": { "size": 11 } }),
            &chat,
        )
        .await;
    assert!(failed);
    assert_eq!(text, json!("Bu oyun için bu seçenekler geçerli değil."));
    let (failed, text) = sc
        .fake
        .world_tool(
            crate::minigames::TOOL,
            json!({ "action": "offer", "game": "go", "options": { "size": 13 }, "level": "casual" }),
            &chat,
        )
        .await;
    assert!(!failed, "{text}");
    hold.notify_one();
    let offered = pane(&sc).await;
    assert_eq!(offered["offer"]["kind"], "go");
    assert_eq!(offered["offer"]["options"], json!({ "size": 13 }));
    let offer = offered["offer"]["offer_id"].as_i64().unwrap();
    let (status, accepted) = post(&sc, &format!("/api/game/offers/{offer}/accept"), json!({})).await;
    assert_eq!(status, 200, "{accepted}");
    assert_eq!(accepted["game"]["go"]["size"], 13);
    assert_eq!(accepted["game"]["started_by"], "engram");
    assert_eq!(accepted["game"]["level"], "casual");
    let schema = Value::Object((*crate::minigames::tool::tool(crate::text::Lang::En).input_schema).clone()).to_string();
    assert!(schema.contains("the board size in Go, 9, 13 or 19"), "{schema}");
    assert!(schema.contains("\"go\""), "{schema}");
}

struct Path {
    kind: &'static str,
    color: &'static str,
    name: &'static str,
    first: Value,
    second: Value,
    answer: &'static str,
}

#[tokio::test(flavor = "multi_thread")]
async fn go_and_chess_take_the_same_level_path_stated_once_kept_told_back_logged_and_carried_to_the_next_game() {
    let paths = [
        Path {
            kind: "chess",
            color: "white",
            name: "satranç",
            first: json!({ "from": 12, "to": 28 }),
            second: json!({ "from": 11, "to": 27 }),
            answer: "e5",
        },
        Path {
            kind: "go",
            color: "black",
            name: "Go",
            first: json!({ "text": "D4" }),
            second: json!({ "text": "Q4" }),
            answer: "Q16",
        },
    ];
    let mut seen = Vec::new();
    for p in &paths {
        let sc = open().await;
        let world = sc.world;
        let app = &sc.w.app;
        let started = Arc::new(Notify::new());
        let hold = Arc::new(Notify::new());
        sc.fake.game_turn(Turn {
            answer: String::new(),
            started: Some(started.clone()),
            hold: Some(hold.clone()),
            ..Turn::default()
        });
        post(&sc, "/api/game", json!({ "kind": p.kind, "color": p.color })).await;
        post(&sc, "/api/game/move", p.first.clone()).await;
        started.notified().await;
        let (body, job) = games_asked(&sc)[0].clone();
        let facts = prompt(&body);
        assert!(facts.contains(&format!("ile {} oyunu başladı.", p.name)), "{}: {facts}", p.kind);
        assert!(!facts.contains("seviye"), "{}: {facts}", p.kind);
        let game = |input: Value| {
            let fake = &sc.fake;
            let job = job.clone();
            async move { fake.world_tool(crate::minigames::TOOL, input, &job).await }
        };
        let (failed, set) = game(json!({ "action": "level", "level": "intermediate" })).await;
        assert!(!failed, "{set}");
        let (failed, again) = game(json!({ "action": "move", "move": p.answer, "level": "master" })).await;
        assert!(!failed, "{again}");
        hold.notify_one();
        let now = pane(&sc).await;
        post(&sc, "/api/game/move", p.second.clone()).await;
        eventually("the next move turn", || games_asked(&sc).len() >= 2).await;
        let told = prompt(&games_asked(&sc)[1].0);
        post(&sc, "/api/game/resign", json!({})).await;
        let logged = sc.w.activity(world);
        let row = logged.iter().find(|r| r.name == format!("game_{}", p.kind)).expect("logged");
        let result = row.result.clone().unwrap_or_default();
        eventually("the end turn", || games_asked(&sc).len() >= 3).await;
        post(&sc, "/api/game", json!({ "kind": p.kind, "color": p.color })).await;
        post(&sc, "/api/game/move", p.first.clone()).await;
        eventually("the earlier level is carried over", || {
            app.game_pane(world).game.is_some_and(|g| g.level_from.is_some())
        })
        .await;
        let second = pane(&sc).await;
        seen.push((
            set["level"].clone(),
            again["level"].clone(),
            now["game"]["level"].clone(),
            now["game"]["level_from"].clone(),
            told.contains("Bu oyun için belirttiğin seviye: Orta."),
            told.contains("oyunu başladı"),
            result.contains("\"level\":\"intermediate\""),
            second["game"]["level"].clone(),
            second["game"]["level_from"].clone(),
        ));
        post(&sc, "/api/game/resign", json!({})).await;
    }
    assert_eq!(
        seen[0],
        (
            json!("Bu oyun için seviyen kaydedildi: Orta."),
            json!("Bu oyun için seviye zaten belirtildi: Orta."),
            json!("intermediate"),
            json!("engram"),
            true,
            false,
            true,
            json!("intermediate"),
            json!("earlier"),
        )
    );
    assert_eq!(seen[1], seen[0], "Go goes through chess's level path step for step");
    assert!(crate::minigames::level::leveled(crate::minigames::GameKind::Go));
}
