use std::sync::Arc;

use serde_json::{json, Value};
use tokio::sync::Notify;

use super::body::{paced, scene, Scene};
use crate::testkit::{eventually, FakeTool, Turn};

pub(super) async fn call(sc: &Scene, method: reqwest::Method, path: &str, body: Option<Value>) -> (u16, Value) {
    let mut request =
        sc.w.http
            .request(method, sc.w.url(path))
            .header("cookie", format!("engram_world={}", sc.cookie));
    if let Some(body) = body {
        request = request.json(&body);
    } else if path != "/api/game" {
        request = request.json(&json!({}));
    }
    let answer = request.send().await.unwrap();
    (answer.status().as_u16(), answer.json().await.unwrap_or(Value::Null))
}

pub(super) async fn post(sc: &Scene, path: &str, body: Value) -> (u16, Value) {
    call(sc, reqwest::Method::POST, path, Some(body)).await
}

pub(super) async fn pane(sc: &Scene) -> Value {
    call(sc, reqwest::Method::GET, "/api/game", None).await.1
}

pub(super) async fn calm(sc: &Scene) {
    let (status, answer) = call(
        sc,
        reqwest::Method::PATCH,
        "/api/settings",
        Some(json!({ "leisure": false, "forced_below": 0 })),
    )
    .await;
    assert_eq!(status, 200, "{answer}");
}

pub(super) fn games_asked(sc: &Scene) -> Vec<(Value, Value)> {
    sc.fake.asked("game")
}

pub(super) fn prompt(body: &Value) -> String {
    body["messages"].as_array().unwrap().last().unwrap()["content"]
        .as_str()
        .unwrap_or_default()
        .to_string()
}

pub(super) fn mover(text: &str) -> FakeTool {
    FakeTool {
        name: crate::minigames::TOOL.into(),
        input: json!({ "action": "move", "move": text }),
        result: String::new(),
    }
}

pub(super) async fn open() -> Scene {
    let sc = scene(paced(10)).await;
    calm(&sc).await;
    sc
}

#[tokio::test(flavor = "multi_thread")]
async fn the_owner_starts_chess_moves_and_the_engram_answers_with_its_own_move_from_facts_only() {
    let mut sc = open().await;
    sc.fake.game_turn(Turn {
        answer: String::new(),
        tools: vec![mover("e7e5")],
        ..Turn::default()
    });
    let (status, started) = post(&sc, "/api/game", json!({ "kind": "chess", "color": "white" })).await;
    assert_eq!(status, 200, "{started}");
    assert_eq!(started["game"]["turn"], "owner");
    assert_eq!(started["game"]["chess"]["legal"].as_array().unwrap().len(), 20);
    let (status, moved) = post(&sc, "/api/game/move", json!({ "from": 12, "to": 28 })).await;
    assert_eq!(status, 200, "{moved}");
    eventually("the engram's turn is asked", || !games_asked(&sc).is_empty()).await;
    let (body, _) = games_asked(&sc)[0].clone();
    assert_eq!(body["metadata"]["world_kind"], "game");
    let facts = prompt(&body);
    for part in [
        "ile başlattığın satranç oyunu sürüyor.",
        "Sen siyah taşlarla oynuyorsun",
        "Hamle sırası sende.",
        "son hamlesinde e4 oynadı.",
        "Tahta (FEN): rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1",
        "Skor (satranç): sen 0",
    ] {
        assert!(facts.contains(part), "{part} missing from:\n{facts}");
    }
    for advice in ["öneri", "en iyi", "dikkat", "should", "best move", "Düşün"] {
        assert!(!facts.contains(advice), "the facts carry no steering: {advice}");
    }
    let world = sc.world;
    eventually("the engram's move lands on the board", || {
        sc.w.app.game_pane(world).game.and_then(|g| g.chess).is_some_and(|c| c.moves == ["e4", "e5"])
    })
    .await;
    let after = pane(&sc).await;
    assert_eq!(after["game"]["turn"], "owner");
    assert_eq!(after["game"]["chess"]["last"], json!([52, 36]));
    sc.s.until("a game event on the screen", |v| {
        v["event"]["type"] == "game" && v["event"]["game"]["chess"]["moves"].as_array().is_some_and(|m| m.len() == 2)
    })
    .await;
    let (status, refused) = post(&sc, "/api/game", json!({ "kind": "tavla" })).await;
    assert_eq!((status, refused["error"]["code"].clone()), (409, json!("game_going")));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_game_turn_is_a_world_conversation_so_reach_out_is_denied_there_as_in_a_world_chat() {
    let sc = open().await;
    sc.fake.game_turn(Turn {
        answer: String::new(),
        tools: vec![
            FakeTool {
                name: "reach_out".into(),
                input: json!({ "text": "hamleni bekliyorum" }),
                result: String::new(),
            },
            mover("e7e5"),
        ],
        ..Turn::default()
    });
    let (status, started) = post(&sc, "/api/game", json!({ "kind": "chess", "color": "white" })).await;
    assert_eq!(status, 200, "{started}");
    post(&sc, "/api/game/move", json!({ "from": 12, "to": 28 })).await;
    eventually("the game turn's reach_out is answered", || {
        sc.fake.answers().iter().any(|(c, _, _)| c.starts_with("call-0-"))
    })
    .await;
    let (_, answer, _) = sc.fake.answers().into_iter().find(|(c, _, _)| c.starts_with("call-0-")).unwrap();
    assert_eq!(answer["decision"], "deny", "{answer}");
    assert_eq!(
        answer["reason"],
        crate::text::say(crate::text::Code::DenyReachOut, crate::text::Lang::Tr),
        "{answer}"
    );
    let row = sc.w.activity(sc.world).into_iter().find(|a| a.name == "reach_out").unwrap();
    assert_eq!((row.source.as_str(), row.status.as_str()), ("game", "denied"));
}

#[tokio::test(flavor = "multi_thread")]
async fn an_illegal_engram_move_is_refused_with_its_reason_and_after_three_the_legal_moves_are_listed() {
    let sc = open().await;
    let started = Arc::new(Notify::new());
    let hold = Arc::new(Notify::new());
    sc.fake.game_turn(Turn {
        answer: String::new(),
        started: Some(started.clone()),
        hold: Some(hold.clone()),
        ..Turn::default()
    });
    post(&sc, "/api/game", json!({ "kind": "chess", "color": "white" })).await;
    post(&sc, "/api/game/move", json!({ "from": 12, "to": 28 })).await;
    started.notified().await;
    let (_, job) = games_asked(&sc)[0].clone();
    let game = |input: Value| {
        let fake = &sc.fake;
        let job = job.clone();
        async move { fake.world_tool(crate::minigames::TOOL, input, &job).await }
    };
    let (failed, said) = game(json!({ "action": "move", "move": "e4e5" })).await;
    assert!(failed);
    assert!(said.as_str().unwrap().contains("o taş rakibine ait"), "{said}");
    assert!(!said.as_str().unwrap().contains("Geçerli hamleler"));
    let (failed, said) = game(json!({ "action": "move", "move": "Qh4" })).await;
    assert!(failed);
    assert!(said.as_str().unwrap().contains("o taş oraya gidemez"), "{said}");
    let (failed, said) = game(json!({ "action": "move", "move": "zz" })).await;
    assert!(failed);
    let said = said.as_str().unwrap().to_string();
    assert!(said.contains("bu yazım okunamadı"), "{said}");
    assert!(
        said.contains("Geçerli hamleler: ") && said.contains("e5") && said.contains("Nf6"),
        "the third miss lists the legal moves: {said}"
    );
    let (failed, state) = game(json!({ "action": "state" })).await;
    assert!(!failed);
    let state = state["state"].as_str().unwrap().to_string();
    assert!(state.contains("Son denediğin hamle (zz) geçersizdi"), "{state}");
    assert!(state.contains("Geçerli hamleler: "), "{state}");
    let (failed, played) = game(json!({ "action": "move", "move": "Nf6" })).await;
    assert!(!failed, "{played}");
    assert_eq!(played["played"], "Hamlen yapıldı: Nf6.");
    assert!(played["state"].as_str().unwrap().contains("adlı oyuncuda."), "{played}");
    let (failed, said) = game(json!({ "action": "move", "move": "e5" })).await;
    assert!(failed);
    assert_eq!(said, json!("Hamle sırası sende değil."));
    hold.notify_one();
    let now = pane(&sc).await;
    assert_eq!(now["game"]["chess"]["moves"], json!(["e4", "Nf6"]));
}

fn seat_state(v: &Value, status: &str) -> bool {
    v["event"]["type"] == "activity_state" && v["event"]["activity"] == crate::life::BOARD_GAME && v["event"]["status"] == status
}

#[tokio::test(flavor = "multi_thread")]
async fn a_paused_game_lets_the_engram_up_and_its_own_live_stop_pauses_the_game_so_it_stays_up() {
    let mut sc = open().await;
    sc.fake.game_turn(Turn {
        answer: String::new(),
        tools: vec![mover("e5")],
        ..Turn::default()
    });
    post(&sc, "/api/game", json!({ "kind": "chess", "color": "white" })).await;
    post(&sc, "/api/game/move", json!({ "from": 12, "to": 28 })).await;
    sc.s.until("seated", |v| seat_state(v, "running")).await;
    let from = sc.s.seen.len();
    assert_eq!(post(&sc, "/api/game/pause", json!({})).await.0, 200);
    sc.s.until("up from a paused game", |v| seat_state(v, "cut")).await;
    tokio::time::sleep(std::time::Duration::from_millis(2_500)).await;
    sc.s.caught_up().await;
    assert!(
        !sc.s.seen[from..].iter().any(|v| seat_state(v, "walking") || seat_state(v, "running")),
        "a paused game leaves the engram free, as any finished sitting would"
    );
    let resumed = sc.s.seen.len();
    assert_eq!(post(&sc, "/api/game/resume", json!({})).await.0, 200);
    sc.s.until_seen(resumed, "seated again", |seen| seen.iter().any(|v| seat_state(v, "running")))
        .await;
    let job = crate::testkit::Fake::job("trigger", super::body::owner());
    sc.fake.job_start(&job).await.unwrap();
    let (failed, answer) = sc.fake.world_tool(crate::living::LIVE, json!({ "stop": true }), &job).await;
    assert!(!failed, "{answer}");
    sc.fake.job_end(&job, "done", "").await.unwrap();
    let world = sc.world;
    eventually("the engram's stop pauses the game", || {
        sc.w.app.game_pane(world).game.is_some_and(|g| g.status == crate::minigames::GameStatus::Paused)
    })
    .await;
    sc.s.caught_up().await;
    let after = sc.s.seen.len();
    tokio::time::sleep(std::time::Duration::from_millis(2_500)).await;
    sc.s.caught_up().await;
    assert!(
        !sc.s.seen[after..].iter().any(|v| seat_state(v, "walking") || seat_state(v, "running")),
        "stopping keeps the engram up instead of sitting it back down within a second"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn the_owner_pauses_and_resumes_and_an_urgent_need_pauses_until_it_is_met() {
    let sc = open().await;
    let started = Arc::new(Notify::new());
    let hold = Arc::new(Notify::new());
    sc.fake.game_turn(Turn {
        answer: String::new(),
        tools: vec![mover("a6-a5")],
        ..Turn::default()
    });
    sc.fake.game_turn(Turn {
        answer: "Biraz su içip geliyorum.".into(),
        started: Some(started.clone()),
        hold: Some(hold.clone()),
        ..Turn::default()
    });
    post(&sc, "/api/game", json!({ "kind": "dama", "color": "white" })).await;
    let sq = |s: &str| crate::minigames::chess::parse_square(s).unwrap();
    post(&sc, "/api/game/move", json!({ "path": [sq("a3"), sq("a4")] })).await;
    let world = sc.world;
    eventually("the engram answers the first move", || {
        sc.w.app.game_pane(world).game.and_then(|g| g.dama).is_some_and(|d| d.moves.len() == 2)
    })
    .await;
    let (status, paused) = post(&sc, "/api/game/pause", json!({})).await;
    assert_eq!(status, 200, "{paused}");
    assert_eq!(
        (paused["game"]["status"].clone(), paused["game"]["pause"]["by"].clone()),
        (json!("paused"), json!("owner"))
    );
    let (status, _) = post(&sc, "/api/game/move", json!({ "path": [sq("b3"), sq("b4")] })).await;
    assert_eq!(status, 409, "no move while paused");
    let (status, resumed) = post(&sc, "/api/game/resume", json!({})).await;
    assert_eq!(status, 200);
    assert_eq!(resumed["game"]["status"], "playing");
    let (status, _) = call(&sc, reqwest::Method::PATCH, "/api/settings", Some(json!({ "forced_below": 10 }))).await;
    assert_eq!(status, 200);
    sc.w.app.with_stage(world, |st, _| {
        st.life.needs.values = [100.0, 4.0, 100.0, 100.0, 100.0, 100.0, 100.0];
        st.life.needs.at = crate::db::now_ms();
    });
    eventually("an urgent thirst pauses the game", || {
        let p = sc.w.app.game_pane(world);
        p.game
            .as_ref()
            .and_then(|g| g.pause.clone())
            .is_some_and(|p| p.by == crate::minigames::PauseBy::Need && p.need.as_deref() == Some("thirst"))
    })
    .await;
    let (status, refused) = post(&sc, "/api/game/resume", json!({})).await;
    assert_eq!((status, refused["error"]["code"].clone()), (409, json!("game_need_pause")));
    started.notified().await;
    assert!(
        games_asked(&sc)
            .iter()
            .any(|(b, _)| prompt(b).contains("Susuzluğun acil hale geldi ve oyun duraklatıldı.")),
        "the engram is told why the game paused"
    );
    hold.notify_one();
    sc.w.app.with_stage(world, |st, _| {
        st.life.needs.values = [100.0; 7];
        st.life.needs.at = crate::db::now_ms();
    });
    eventually("the game picks up where it stopped", || {
        sc.w.app
            .game_pane(world)
            .game
            .is_some_and(|g| g.status == crate::minigames::GameStatus::Playing)
    })
    .await;
    let now = pane(&sc).await;
    assert_eq!(now["game"]["dama"]["moves"], json!(["a3-a4", "a6-a5"]));
    assert_eq!(now["game"]["turn"], "owner");
}

#[tokio::test(flavor = "multi_thread")]
async fn the_engram_offers_a_game_the_owner_answers_and_the_result_goes_to_the_log_and_the_facts() {
    let mut sc = open().await;
    let started = Arc::new(Notify::new());
    let hold = Arc::new(Notify::new());
    sc.fake.turn(Turn {
        answer: "Bir oyun?".into(),
        started: Some(started.clone()),
        hold: Some(hold.clone()),
        ..Turn::default()
    });
    sc.s.say(json!({ "type": "send", "text": "canım sıkıldı" })).await;
    started.notified().await;
    let (_, chat) = sc.fake.chats().last().cloned().unwrap();
    let (failed, offered) = sc
        .fake
        .world_tool(crate::minigames::TOOL, json!({ "action": "offer", "game": "chess" }), &chat)
        .await;
    assert!(!failed, "{offered}");
    let (failed, again) = sc
        .fake
        .world_tool(crate::minigames::TOOL, json!({ "action": "offer", "game": "tavla" }), &chat)
        .await;
    assert!(failed);
    assert_eq!(again, json!("Cevap bekleyen bir teklif var."));
    sc.s.until("the offer on the screen", |v| {
        v["event"]["type"] == "game" && v["event"]["offer"]["kind"] == "chess"
    })
    .await;
    let offer = pane(&sc).await["offer"]["offer_id"].as_i64().unwrap();
    let (status, accepted) = post(&sc, &format!("/api/game/offers/{offer}/accept"), json!({})).await;
    assert_eq!(status, 200, "{accepted}");
    assert_eq!(accepted["game"]["started_by"], "engram");
    assert!(accepted["offer"].is_null());
    let white = accepted["game"]["owner_color"] == "white";
    assert!(white, "the first game of a kind gives the owner white");
    let sq = |s: &str| crate::minigames::chess::parse_square(s).unwrap();
    post(&sc, "/api/game/move", json!({ "from": sq("f2"), "to": sq("f3") })).await;
    let (failed, _) = sc
        .fake
        .world_tool(crate::minigames::TOOL, json!({ "action": "move", "move": "e5" }), &chat)
        .await;
    assert!(!failed);
    eventually("the engram's turn after f3 is asked", || !games_asked(&sc).is_empty()).await;
    let asked = Arc::new(Notify::new());
    let held = Arc::new(Notify::new());
    sc.fake.game_turn(Turn {
        answer: String::new(),
        started: Some(asked.clone()),
        hold: Some(held.clone()),
        ..Turn::default()
    });
    post(&sc, "/api/game/move", json!({ "from": sq("g2"), "to": sq("g4") })).await;
    asked.notified().await;
    let (failed, mate) = sc
        .fake
        .world_tool(crate::minigames::TOOL, json!({ "action": "move", "move": "Qh4#" }), &chat)
        .await;
    held.notify_one();
    assert!(!failed, "{mate}");
    assert!(mate["state"].as_str().unwrap().contains("Oyunu sen kazandın (şah mat)."), "{mate}");
    let over = pane(&sc).await;
    assert_eq!(over["game"]["status"], "over");
    assert_eq!(over["game"]["outcome"]["winner"], "engram");
    assert_eq!(over["game"]["score"], json!({ "owner": 0, "engram": 1, "draws": 0 }));
    let logged = sc.w.activity(sc.world);
    assert!(
        logged.iter().any(|r| r.name == "game_chess" && r.status == "done"),
        "the result is in the activity log"
    );
    assert!(
        sc.w.app.game_note(sc.world, true).is_empty(),
        "its own mating move told it the result in the tool reply, so no later turn repeats it"
    );
    let (failed, _) = sc
        .fake
        .world_tool(crate::minigames::TOOL, json!({ "action": "offer", "game": "tavla" }), &chat)
        .await;
    assert!(!failed);
    let offer = pane(&sc).await["offer"]["offer_id"].as_i64().unwrap();
    let (status, declined) = post(&sc, &format!("/api/game/offers/{offer}/decline"), json!({})).await;
    assert_eq!(status, 200);
    assert!(declined["offer"].is_null());
    let told = sc.w.app.game_note(sc.world, true);
    assert!(told.iter().any(|l| l.contains("tavla teklifini geri çevirdi.")), "{told:?}");
    hold.notify_one();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_board_game_seats_the_engram_at_the_chess_table_shows_each_of_its_moves_and_lets_it_go_when_the_game_ends() {
    let mut sc = open().await;
    sc.fake.game_turn(Turn {
        answer: String::new(),
        tools: vec![mover("e5")],
        ..Turn::default()
    });
    let from = sc.s.seen.len();
    post(&sc, "/api/game", json!({ "kind": "chess", "color": "white" })).await;
    assert!(
        sc.s.seen[from..]
            .iter()
            .all(|v| !(v["event"]["type"] == "animation_start" && v["event"]["animation"] == crate::life::BOARD_GAME)),
        "a game that is only set up seats nobody"
    );
    let moving = sc.s.mark();
    post(&sc, "/api/game/move", json!({ "from": 12, "to": 28 })).await;
    let sat =
        sc.s.until("the engram sits at the chess table", |v| {
            v["event"]["type"] == "animation_start" && v["event"]["animation"] == crate::life::BOARD_GAME
        })
        .await;
    assert_eq!(sat["event"]["actor"], crate::rules::AGENT);
    assert!(sat["event"]["item"].as_str().unwrap().starts_with("chess_table"), "{sat}");
    assert_eq!(sat["event"]["board"]["game"], "chess");
    assert_eq!(sat["event"]["board"]["color"], "black");
    assert_eq!(sat["event"]["board"]["cells"].as_array().unwrap().len(), 64);
    assert_eq!(sat["event"]["board"]["cells"][28], "wp");
    let start = sat["event"]["start"].clone();
    let moved =
        sc.s.until_from(moving, "its own move shows on the table", |v| {
            v["event"]["type"] == "animation_start" && v["event"]["animation"] == crate::life::BOARD_GAME && !v["event"]["board"]["moved"].is_null()
        })
        .await;
    assert_eq!(moved["event"]["start"], start, "the same sitting goes on; only the board changes");
    assert_eq!(moved["event"]["board"]["moved"]["from"], json!(52));
    assert_eq!(moved["event"]["board"]["moved"]["to"], json!(36));
    assert_eq!(moved["event"]["board"]["cells"][36], "bp");
    assert!(
        sc.s.seen[from..]
            .iter()
            .all(|v| !(v["event"]["type"] == "animation_start" && v["event"]["actor"] == crate::rules::AGENT && v["event"]["animation"] == "talk")),
        "the turn job takes no body, so the engram stays seated"
    );
    post(&sc, "/api/game/resign", json!({})).await;
    sc.s.until("the engram gets up when the game ends", |v| {
        v["event"]["type"] == "animation_stop" && v["event"]["animation"] == crate::life::BOARD_GAME
    })
    .await;
    let ended =
        sc.s.until("the sitting ends", |v| {
            v["event"]["type"] == "activity_state"
                && v["event"]["activity"] == crate::life::BOARD_GAME
                && ["done", "cut"].contains(&v["event"]["status"].as_str().unwrap_or(""))
        })
        .await;
    assert_eq!(
        ended["event"]["status"], "done",
        "a game that is over ends its sitting like a finished pastime: {ended}"
    );
    let world = sc.world;
    eventually("the game is logged", || sc.w.activity(world).iter().any(|a| a.name == "game_chess")).await;
    let logged = sc.w.activity(sc.world);
    assert!(
        logged.iter().all(|a| a.name != crate::life::BOARD_GAME),
        "the sitting is part of the game, not a row of its own"
    );
    let games: Vec<_> = logged.iter().filter(|a| a.name == "game_chess").collect();
    assert_eq!(games.len(), 1, "one finished game, one row");
    assert_eq!((games[0].status.as_str(), games[0].source.as_str()), ("done", "game"));
    let (_, page) = call(&sc, reqwest::Method::GET, "/api/activity", None).await;
    assert!(
        page["records"].as_array().unwrap().iter().any(|r| r["name"] == "game_chess"),
        "the game shows in the default log, not hidden among the pastimes it chose itself: {page}"
    );
    assert!(
        crate::living::parse_requests(&json!({ "activities": [{ "type": crate::life::BOARD_GAME }] }), &crate::rules::RULES).is_err(),
        "the staged sitting is not a pastime the engram can ask for"
    );
    let listed = crate::living::tools(&crate::rules::RULES, crate::text::Lang::Tr);
    let live = listed.iter().find(|t| t.name == crate::living::LIVE).unwrap();
    assert!(!serde_json::Value::Object((*live.input_schema).clone())
        .to_string()
        .contains(crate::life::BOARD_GAME));
}

#[tokio::test(flavor = "multi_thread")]
async fn darts_takes_the_owners_aimed_throws_and_the_engram_throws_its_own_from_facts_only() {
    let sc = open().await;
    let started = Arc::new(Notify::new());
    let hold = Arc::new(Notify::new());
    sc.fake.game_turn(Turn {
        answer: String::new(),
        started: Some(started.clone()),
        hold: Some(hold.clone()),
        ..Turn::default()
    });
    let (status, begun) = post(&sc, "/api/game", json!({ "kind": "darts", "color": "white" })).await;
    assert_eq!(status, 200, "{begun}");
    assert_eq!(begun["game"]["darts"]["left"], json!([301, 301]));
    let (status, refused) = post(&sc, "/api/game/move", json!({ "aim": { "x": 0.0, "y": 0.0, "power": 1.5 } })).await;
    assert_eq!(status, 400, "{refused}");
    for k in 0..3 {
        let (status, after) = post(&sc, "/api/game/move", json!({ "aim": { "x": 0.0, "y": 0.0, "power": 0.65 } })).await;
        assert_eq!(status, 200, "{after}");
        if k < 2 {
            assert_eq!(after["game"]["turn"], "owner");
            assert_eq!(after["game"]["darts"]["visit"].as_array().unwrap().len(), k + 1);
        }
    }
    let after = pane(&sc).await;
    assert_eq!(after["game"]["turn"], "engram");
    assert_eq!(after["game"]["darts"]["last"]["by"], "owner");
    assert_eq!(after["game"]["darts"]["last"]["hits"].as_array().unwrap().len(), 3);
    started.notified().await;
    let (body, job) = games_asked(&sc)[0].clone();
    let facts = prompt(&body);
    for part in [
        "Dart: 301'den sıfıra inersin",
        "çift bitirirsin",
        "aim.power 0–1 atış hızıdır",
        "Atış sırası sende.",
        "Kalan puan: sende 301",
        "son turu:",
    ] {
        assert!(facts.contains(part), "{part} missing from:\n{facts}");
    }
    for advice in [
        "öneri",
        "en iyi",
        "dikkat",
        "should",
        "best",
        "Düşün",
        "T20'ye",
        "bitiriş yolu",
        "checkout",
        "T20 T20",
    ] {
        assert!(!facts.contains(advice), "the facts carry no steering: {advice}");
    }
    let game = |input: Value| {
        let fake = &sc.fake;
        let job = job.clone();
        async move { fake.world_tool(crate::minigames::TOOL, input, &job).await }
    };
    let (failed, said) = game(json!({ "action": "move", "move": "T20" })).await;
    assert!(failed);
    assert!(said.as_str().unwrap().contains("Bu atış okunamadı"), "{said}");
    let (failed, said) = game(json!({ "action": "shoot", "aim": { "x": 0.0, "y": 0.0, "power": 7.0 } })).await;
    assert!(failed);
    assert!(said.as_str().unwrap().contains("Bu atış okunamadı"), "{said}");
    for _ in 0..3 {
        let (failed, shot) = game(json!({ "action": "shoot", "target": "T20", "aim": { "x": 0.0, "y": 0.0, "power": 0.65 } })).await;
        assert!(!failed, "{shot}");
        assert!(shot["shot"].as_str().unwrap().starts_with("Atışın yapıldı: "), "{shot}");
    }
    let (failed, said) = game(json!({ "action": "shoot", "target": "T20", "aim": { "x": 0.0, "y": 0.0, "power": 0.65 } })).await;
    assert!(failed);
    assert_eq!(said, json!("Hamle sırası sende değil."));
    hold.notify_one();
    let now = pane(&sc).await;
    assert_eq!(now["game"]["turn"], "owner");
    assert_eq!(now["game"]["darts"]["last"]["by"], "engram");
    assert!(now["game"]["darts"]["left"][1].as_u64().unwrap() < 301, "{now}");
}

#[tokio::test(flavor = "multi_thread")]
async fn archery_bowling_and_pool_each_take_an_aimed_shot_and_show_it() {
    let sc = open().await;
    let (_, begun) = post(&sc, "/api/game", json!({ "kind": "archery", "color": "white" })).await;
    assert_eq!(begun["game"]["archery"]["to_win"], 6);
    let (status, shot) = post(&sc, "/api/game/move", json!({ "aim": { "x": 0.0, "y": 0.0, "power": 0.8 } })).await;
    assert_eq!(status, 200, "{shot}");
    assert_eq!(shot["game"]["archery"]["sets"][0]["owner"].as_array().unwrap().len(), 1);
    assert!(shot["game"]["archery"]["last"]["arrow"]["flight"].as_f64().unwrap() > 0.8);
    post(&sc, "/api/game/resign", json!({})).await;
    let (_, begun) = post(&sc, "/api/game", json!({ "kind": "bowling", "color": "white" })).await;
    assert_eq!(begun["game"]["bowling"]["pins"].as_array().unwrap().len(), 10);
    let (status, shot) = post(
        &sc,
        "/api/game/move",
        json!({ "aim": { "x": 22.0, "y": 10.0, "power": 0.55, "spin": 0.5, "stroke": { "timing": 10.0 } } }),
    )
    .await;
    assert_eq!(status, 200, "{shot}");
    let b = &shot["game"]["bowling"];
    assert_eq!(b["last"]["by"], "owner");
    assert!(b["last"]["ball"].as_array().unwrap().len() > 40);
    assert!(!b["last"]["pins"].as_array().unwrap().is_empty());
    assert_eq!(
        b["owner"]["frames"][0][0].as_u64().unwrap() as usize,
        b["last"]["down"].as_array().unwrap().len()
    );
    post(&sc, "/api/game/resign", json!({})).await;
    let (_, begun) = post(&sc, "/api/game", json!({ "kind": "pool", "color": "white" })).await;
    assert_eq!(begun["game"]["pool"]["balls"].as_array().unwrap().len(), 16);
    let (status, shot) = post(&sc, "/api/game/move", json!({ "aim": { "x": 0.0, "y": 0.0, "power": 0.9 } })).await;
    assert_eq!(status, 200, "{shot}");
    let p = &shot["game"]["pool"];
    assert_eq!(p["shots"], 1);
    assert_eq!(p["last"]["first"], 1, "the break hits the apex ball: {p}");
    assert!(p["last"]["frames"].as_array().unwrap().len() > 5);
    let (status, refused) = post(&sc, "/api/game/move", json!({ "from": 1, "to": 2 })).await;
    assert!(status == 400 || status == 409, "{refused}");
}

#[tokio::test(flavor = "multi_thread")]
async fn darts_and_pool_stand_the_engram_at_the_game_room_equipment_with_every_dart_and_shot_timed() {
    let mut sc = open().await;
    sc.fake.game_turn(Turn {
        answer: String::new(),
        tools: (0..3)
            .map(|_| FakeTool {
                name: crate::minigames::TOOL.into(),
                input: json!({ "action": "shoot", "target": "T20", "aim": { "x": 0.0, "y": 0.0, "power": 0.65 } }),
                result: String::new(),
            })
            .collect(),
        ..Turn::default()
    });
    post(&sc, "/api/game", json!({ "kind": "darts", "color": "white" })).await;
    post(&sc, "/api/game/move", json!({ "aim": { "x": 0.0, "y": 0.0, "power": 0.65 } })).await;
    let up =
        sc.s.until("the engram goes to the dartboard once the first dart starts the game", |v| {
            v["event"]["type"] == "animation_start" && v["event"]["animation"] == crate::life::DARTS_GAME
        })
        .await;
    assert!(up["event"]["item"].as_str().unwrap().starts_with("dartboard"), "{up}");
    assert_eq!(up["event"]["board"]["game"], "darts");
    let start = up["event"]["start"].clone();
    for _ in 0..2 {
        post(&sc, "/api/game/move", json!({ "aim": { "x": 0.0, "y": 0.0, "power": 0.65 } })).await;
    }
    let thrown =
        sc.s.until("its three darts show with their times", |v| {
            v["event"]["type"] == "animation_start"
                && v["event"]["animation"] == crate::life::DARTS_GAME
                && v["event"]["board"]["skill"]["visits"]
                    .as_array()
                    .is_some_and(|vs| vs.iter().any(|x| x["engram"] == true && x["darts"].as_array().is_some_and(|d| d.len() == 3)))
        })
        .await;
    assert_eq!(thrown["event"]["start"], start, "the same stand goes on; only the board changes");
    let visits = thrown["event"]["board"]["skill"]["visits"].as_array().unwrap();
    let owner = visits.iter().find(|x| x["engram"] == false).unwrap();
    let engram = visits.iter().find(|x| x["engram"] == true).unwrap();
    assert_eq!(owner["darts"].as_array().unwrap().len(), 3);
    assert!(engram["darts"].as_array().unwrap().iter().all(|d| d["at"].as_i64().unwrap() > 0));
    assert!(engram["from"].as_i64().unwrap() >= owner["darts"][2]["at"].as_i64().unwrap());
    post(&sc, "/api/game/resign", json!({})).await;
    sc.s.until("the engram leaves the dartboard", |v| {
        v["event"]["type"] == "animation_stop" && v["event"]["animation"] == crate::life::DARTS_GAME
    })
    .await;
    let breaking = sc.s.mark();
    post(&sc, "/api/game", json!({ "kind": "pool", "color": "white" })).await;
    post(&sc, "/api/game/move", json!({ "aim": { "x": 0.0, "y": 0.0, "power": 0.9 } })).await;
    sc.s.until("the engram goes to the pool table once the break starts the game", |v| {
        v["event"]["type"] == "animation_start" && v["event"]["animation"] == crate::life::POOL_GAME
    })
    .await;
    let shot =
        sc.s.until_from(breaking, "the break shows with its frames", |v| {
            v["event"]["type"] == "animation_start"
                && v["event"]["animation"] == crate::life::POOL_GAME
                && !v["event"]["board"]["skill"]["pool"]["shot"].is_null()
        })
        .await;
    let pool = &shot["event"]["board"]["skill"]["pool"];
    assert_eq!(pool["shot"]["engram"], false);
    assert!(pool["shot"]["at"].as_i64().unwrap() > 0);
    assert!(pool["shot"]["frames"].as_array().unwrap().len() > 5);
    assert_eq!(pool["width_mm"], 2240);
    post(&sc, "/api/game/resign", json!({})).await;
}

fn arrow_stage(v: &Value) -> &Value {
    &v["event"]["board"]["skill"]["archery"]
}

fn staged_arrows(v: &Value) -> Vec<Value> {
    arrow_stage(v)["arrows"].as_array().cloned().unwrap_or_default()
}

fn pane_arrows(game: &Value) -> Vec<(bool, usize, Value)> {
    let a = &game["game"]["archery"];
    let mut out: Vec<(bool, usize, Value)> = Vec::new();
    for (end, set) in a["sets"].as_array().unwrap().iter().enumerate() {
        for (who, mine) in [("owner", false), ("engram", true)] {
            out.extend(set[who].as_array().unwrap().iter().map(|x| (mine, end, x.clone())));
        }
    }
    out.sort_by_key(|(_, _, x)| x["at"].as_i64().unwrap());
    out
}

#[tokio::test(flavor = "multi_thread")]
async fn archery_sends_the_engram_to_the_range_and_puts_every_arrow_on_the_house_target_as_the_game_scored_it() {
    let mut sc = open().await;
    let shoot = FakeTool {
        name: crate::minigames::TOOL.into(),
        input: json!({ "action": "shoot", "aim": { "x": 0.0, "y": 0.0, "power": 1.0 } }),
        result: String::new(),
    };
    for _ in 0..5 {
        sc.fake.game_turn(Turn {
            answer: String::new(),
            tools: vec![shoot.clone()],
            ..Turn::default()
        });
    }
    let shooting = sc.s.mark();
    post(&sc, "/api/game", json!({ "kind": "archery", "color": "white" })).await;
    let owner = json!({ "aim": { "x": 4.0, "y": -3.0, "power": 1.0 } });
    let (status, first) = post(&sc, "/api/game/move", owner.clone()).await;
    assert_eq!(status, 200, "{first}");
    let up =
        sc.s.until("the engram goes to the archery range once the first arrow starts the match", |v| {
            v["event"]["type"] == "animation_start" && v["event"]["animation"] == crate::life::ARCHERY_GAME
        })
        .await;
    assert!(up["event"]["item"].as_str().unwrap().starts_with("bow_rack"), "{up}");
    assert_eq!(up["event"]["board"]["game"], "archery");
    let stage = arrow_stage(&up);
    assert_eq!(stage["face_mm"], 1220);
    assert_eq!(stage["game"], first["game"]["game_id"]);
    let start = up["event"]["start"].clone();
    for want in 2..=7usize {
        let game = pane(&sc).await;
        if game["game"]["turn"] == "owner" {
            post(&sc, "/api/game/move", owner.clone()).await;
        }
        let seen =
            sc.s.until_from(shooting, "each arrow reaches the house target", |v| {
                v["event"]["type"] == "animation_start" && v["event"]["animation"] == crate::life::ARCHERY_GAME && pane_count(v) >= want
            })
            .await;
        assert_eq!(seen["event"]["start"], start, "the same stand goes on; only the target changes");
    }
    let game = pane(&sc).await;
    let shots = pane_arrows(&game);
    assert_eq!(shots.len(), 7);
    let last =
        sc.s.until_from(shooting, "the seventh arrow is staged", |v| {
            v["event"]["type"] == "animation_start" && v["event"]["animation"] == crate::life::ARCHERY_GAME && pane_count(v) == 7
        })
        .await;
    let staged = staged_arrows(&last);
    assert_eq!(
        staged.len(),
        7,
        "the finished end stays on the target until the next end's first arrow lands: {staged:?}"
    );
    for (k, (mine, end, x)) in shots.iter().enumerate() {
        let s = &staged[k];
        assert_eq!(s["index"], k, "{s}");
        assert_eq!(s["engram"], *mine, "{s}");
        assert_eq!(s["end"], *end, "{s}");
        assert_eq!(s["x_mm"].as_i64().unwrap(), (x["x"].as_f64().unwrap() * 10.0).round() as i64, "{s} {x}");
        assert_eq!(s["y_mm"].as_i64().unwrap(), (x["y"].as_f64().unwrap() * 10.0).round() as i64, "{s} {x}");
        assert_eq!(s["at"], x["at"]);
        assert_eq!(s["flight_ms"].as_i64().unwrap(), (x["flight"].as_f64().unwrap() * 1000.0).round() as i64);
    }
    assert_eq!(staged.iter().filter(|s| s["end"] == 0).count(), 6);
    assert_eq!(staged.iter().filter(|s| s["engram"] == true).count(), 3 + usize::from(shots[6].0));
    assert_eq!(
        arrow_stage(&last)["next_engram"],
        game["game"]["turn"] == "engram" && game["game"]["status"] == "playing"
    );
    post(&sc, "/api/game/resign", json!({})).await;
    sc.s.until("the engram puts the bow back and leaves once the last arrow has played out", |v| {
        v["event"]["type"] == "animation_stop" && v["event"]["animation"] == crate::life::ARCHERY_GAME
    })
    .await;
}

fn pane_count(v: &Value) -> usize {
    staged_arrows(v).last().map(|a| a["index"].as_u64().unwrap() as usize + 1).unwrap_or(0)
}

fn bowl_stage(v: &Value) -> &Value {
    &v["event"]["board"]["skill"]["bowling"]
}

fn knocked(stage: &Value) -> usize {
    let up = |k: &str| stage["last"][k].as_array().unwrap().iter().filter(|b| b.as_bool() == Some(true)).count();
    up("before") - up("left")
}

#[tokio::test(flavor = "multi_thread")]
async fn bowling_sends_the_engram_to_the_alley_and_plays_each_roll_on_the_house_lane_in_step_with_the_game() {
    let mut sc = open().await;
    let shoot = FakeTool {
        name: crate::minigames::TOOL.into(),
        input: json!({ "action": "shoot", "aim": { "x": 20.0, "y": 17.0, "power": 0.6, "spin": 0.4 } }),
        result: String::new(),
    };
    for _ in 0..2 {
        sc.fake.game_turn(Turn {
            answer: String::new(),
            tools: vec![shoot.clone()],
            ..Turn::default()
        });
    }
    post(&sc, "/api/game", json!({ "kind": "bowling", "color": "white" })).await;
    let owner = json!({ "aim": { "x": 22.0, "y": 10.0, "power": 0.55, "spin": 0.5, "stroke": { "timing": 10.0 } } });
    let (status, first) = post(&sc, "/api/game/move", owner.clone()).await;
    assert_eq!(status, 200, "{first}");
    let up =
        sc.s.until("the engram goes to the bowling lane once the first ball starts the game", |v| {
            v["event"]["type"] == "animation_start" && v["event"]["animation"] == crate::life::BOWLING_GAME
        })
        .await;
    assert!(up["event"]["item"].as_str().unwrap().starts_with("bowling_lane"), "{up}");
    assert_eq!(up["event"]["board"]["game"], "bowling");
    let stage = bowl_stage(&up);
    assert_eq!(stage["last"]["engram"], false, "the owner's ball is on the house lane: {stage}");
    let owner_down = first["game"]["bowling"]["owner"]["frames"][0][0].as_u64().unwrap() as usize;
    assert_eq!(knocked(stage), owner_down, "the house pins fall as the game's pins did");
    assert!(stage["last"]["ball"].as_array().unwrap().len() > 40);
    assert_eq!(stage["last"]["pins"][0].as_array().unwrap().len(), 40);
    let start = up["event"]["start"].clone();
    if pane(&sc).await["game"]["turn"] == "owner" {
        post(&sc, "/api/game/move", owner.clone()).await;
    }
    let rolled =
        sc.s.until("the engram's own roll reaches the house lane", |v| {
            v["event"]["type"] == "animation_start" && v["event"]["animation"] == crate::life::BOWLING_GAME && bowl_stage(v)["last"]["engram"] == true
        })
        .await;
    assert_eq!(rolled["event"]["start"], start, "the same stand goes on; only the lane changes");
    let stage = bowl_stage(&rolled);
    let routine = stage["last"]["routine_ms"].as_i64().unwrap();
    assert!((1000..=1400).contains(&routine), "{stage}");
    assert_eq!(stage["prev"]["engram"], false, "the owner's last ball is kept for the walk's timing: {stage}");
    assert!(
        stage["last"]["at"].as_i64().unwrap() >= stage["prev"]["at"].as_i64().unwrap() + routine,
        "{stage}"
    );
    let game = pane(&sc).await;
    let engram_frames = &game["game"]["bowling"]["engram"]["frames"];
    assert_eq!(
        knocked(stage),
        engram_frames[0][0].as_u64().unwrap() as usize,
        "the house lane drops the engram's pins"
    );
    assert_eq!(stage["score"]["engram"]["frames"][0][0], engram_frames[0][0]);
    assert_eq!(
        stage["before"]["engram"]["frames"].as_array().unwrap().len(),
        0,
        "the screen shows the score before the ball lands"
    );
    let left: Vec<bool> = stage["last"]["left"].as_array().unwrap().iter().map(|b| b.as_bool().unwrap()).collect();
    let standing: Vec<bool> = stage["standing"].as_array().unwrap().iter().map(|b| b.as_bool().unwrap()).collect();
    if stage["next_engram"] == true {
        assert_eq!(standing, left, "a second ball faces the pins the first one left");
    } else {
        assert!(standing.iter().all(|s| *s), "a closed frame racks ten fresh pins");
    }
    post(&sc, "/api/game/resign", json!({})).await;
    sc.s.until("the engram leaves the alley once the last ball has played out", |v| {
        v["event"]["type"] == "animation_stop" && v["event"]["animation"] == crate::life::BOWLING_GAME
    })
    .await;
}

#[tokio::test(flavor = "multi_thread")]
async fn when_the_owner_resigns_or_mates_the_engram_gets_an_immediate_turn_with_the_final_position_the_last_move_and_the_result() {
    let mut sc = open().await;
    sc.fake.game_turn(Turn {
        answer: String::new(),
        tools: vec![mover("e5")],
        ..Turn::default()
    });
    let world = sc.world;
    let app = &sc.w.app;
    let (status, _) = post(&sc, "/api/game", json!({ "kind": "chess", "color": "white" })).await;
    assert_eq!(status, 200);
    post(&sc, "/api/game/move", json!({ "from": 12, "to": 28 })).await;
    eventually("the engram answers", || {
        app.game_pane(world).game.and_then(|g| g.chess).is_some_and(|c| c.moves.len() == 2)
    })
    .await;
    let (status, over) = post(&sc, "/api/game/resign", json!({})).await;
    assert_eq!(status, 200, "{over}");
    eventually("the engram's turn after the resignation", || games_asked(&sc).len() == 2).await;
    let facts = prompt(&games_asked(&sc)[1].0);
    for part in [
        "ile başlattığın satranç oyunu bitti.",
        "Oyunu sen kazandın (oyunu bırakma).",
        "Tahta (FEN): rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq e6 0 2",
    ] {
        assert!(facts.contains(part), "{part} missing from:\n{facts}");
    }
    assert!(!facts.contains("Hamle sırası"), "a finished game has no move to make:\n{facts}");
    assert!(
        sc.w.app.game_note(sc.world, true).is_empty(),
        "the end turn told the result, so the next chat does not repeat it"
    );

    sc.fake.game_turn(Turn {
        answer: String::new(),
        tools: vec![mover("f3")],
        ..Turn::default()
    });
    sc.fake.game_turn(Turn {
        answer: String::new(),
        tools: vec![mover("g4")],
        ..Turn::default()
    });
    let sq = |s: &str| crate::minigames::chess::parse_square(s).unwrap();
    post(&sc, "/api/game", json!({ "kind": "chess", "color": "black" })).await;
    let moves = |n: usize| move || app.game_pane(world).game.and_then(|g| g.chess).is_some_and(|c| c.moves.len() == n);
    eventually("the engram opens", moves(1)).await;
    post(&sc, "/api/game/move", json!({ "from": sq("e7"), "to": sq("e5") })).await;
    eventually("the engram answers", moves(3)).await;
    let (status, mated) = post(&sc, "/api/game/move", json!({ "from": sq("d8"), "to": sq("h4") })).await;
    assert_eq!(status, 200, "{mated}");
    assert_eq!(mated["game"]["outcome"]["end"], "checkmate");
    eventually("the engram's turn after the mate", || games_asked(&sc).len() == 5).await;
    let facts = prompt(&games_asked(&sc)[4].0);
    for part in [
        "son hamlesinde Qh4# oynadı.",
        "kazandı (şah mat).",
        "Tahta (FEN): rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3",
    ] {
        assert!(facts.contains(part), "{part} missing from:\n{facts}");
    }
    sc.s.until("the final position on the screen", |v| {
        v["event"]["type"] == "game"
            && v["event"]["game"]["status"] == "over"
            && v["event"]["game"]["chess"]["history"].as_array().is_some_and(|h| h.len() == 4)
    })
    .await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_draw_is_offered_both_ways_and_the_engram_answers_on_its_own_turn() {
    let sc = open().await;
    let world = sc.world;
    let app = &sc.w.app;
    sc.fake.game_turn(Turn {
        answer: String::new(),
        tools: vec![mover("e5")],
        ..Turn::default()
    });
    let started = Arc::new(Notify::new());
    let hold = Arc::new(Notify::new());
    sc.fake.game_turn(Turn {
        answer: String::new(),
        started: Some(started.clone()),
        hold: Some(hold.clone()),
        ..Turn::default()
    });
    post(&sc, "/api/game", json!({ "kind": "chess", "color": "white" })).await;
    let (status, early) = post(&sc, "/api/game/draw", json!({})).await;
    assert_eq!(status, 409, "no draw before the game has started: {early}");
    post(&sc, "/api/game/move", json!({ "from": 12, "to": 28 })).await;
    eventually("the engram answers", || {
        app.game_pane(world).game.and_then(|g| g.chess).is_some_and(|c| c.moves.len() == 2)
    })
    .await;
    let (status, offered) = post(&sc, "/api/game/draw", json!({})).await;
    assert_eq!(status, 200, "{offered}");
    assert_eq!(offered["game"]["draw"]["by"], "owner");
    assert_eq!(offered["game"]["can_offer_draw"], false);
    started.notified().await;
    let (body, job) = games_asked(&sc)[1].clone();
    let facts = prompt(&body);
    assert!(facts.contains("beraberlik teklif etti; cevap bekliyor."), "{facts}");
    for advice in ["kabul etmelisin", "should", "öneri"] {
        assert!(!facts.contains(advice), "the facts carry no steering: {advice}");
    }
    let (failed, said) = sc
        .fake
        .world_tool(crate::minigames::TOOL, json!({ "action": "draw", "answer": "decline" }), &job)
        .await;
    assert!(!failed, "{said}");
    assert!(said["state"].as_str().unwrap().contains("beraberlik teklifini kabul etmedin."), "{said}");
    let (failed, again) = sc
        .fake
        .world_tool(crate::minigames::TOOL, json!({ "action": "draw", "answer": "accept" }), &job)
        .await;
    assert!(failed);
    assert_eq!(again, json!("Şu an beraberlik teklif edilemez ya da cevaplanamaz."));
    hold.notify_one();
    let now = pane(&sc).await;
    assert_eq!(now["game"]["declined"], "engram");
    assert!(now["game"]["draw"].is_null());
    let (status, refused) = post(&sc, "/api/game/draw", json!({})).await;
    assert_eq!(
        (status, refused["error"]["code"].clone()),
        (409, json!("game_draw")),
        "an offer again waits a few moves"
    );

    let started = Arc::new(Notify::new());
    let hold = Arc::new(Notify::new());
    sc.fake.game_turn(Turn {
        answer: String::new(),
        started: Some(started.clone()),
        hold: Some(hold.clone()),
        ..Turn::default()
    });
    post(&sc, "/api/game/move", json!({ "from": 11, "to": 27 })).await;
    started.notified().await;
    let (_, job) = games_asked(&sc).last().cloned().unwrap();
    let (failed, said) = sc
        .fake
        .world_tool(crate::minigames::TOOL, json!({ "action": "draw", "answer": "offer" }), &job)
        .await;
    assert!(!failed, "{said}");
    let (failed, _) = sc
        .fake
        .world_tool(crate::minigames::TOOL, json!({ "action": "move", "move": "d5" }), &job)
        .await;
    assert!(!failed);
    hold.notify_one();
    let asked = games_asked(&sc).len();
    let now = pane(&sc).await;
    assert_eq!(now["game"]["draw"]["by"], "engram", "its own move keeps its own offer open");
    let (status, agreed) = post(&sc, "/api/game/draw-accept", json!({})).await;
    assert_eq!(status, 200, "{agreed}");
    assert_eq!(agreed["game"]["status"], "over");
    assert_eq!(agreed["game"]["outcome"], json!({ "winner": null, "end": "agreed", "points": 0 }));
    eventually("the engram's turn after the agreed draw", || games_asked(&sc).len() == asked + 1).await;
    let facts = prompt(&games_asked(&sc)[asked].0);
    assert!(facts.contains("Oyun berabere bitti (anlaşmalı beraberlik)."), "{facts}");
    assert_eq!(pane(&sc).await["game"]["score"]["draws"], 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn the_owner_plays_tavla_hop_by_hop_or_along_a_chain_and_the_turn_ends_only_when_confirmed() {
    let sc = open().await;
    let mut started = None;
    for _ in 0..20 {
        let (_, pane) = post(&sc, "/api/game", json!({ "kind": "tavla", "color": "white" })).await;
        if pane["game"]["turn"] == "owner" {
            started = Some(pane);
            break;
        }
        post(&sc, "/api/game/resign", json!({})).await;
    }
    let started = started.expect("the owner wins an opening roll within twenty tries");
    let t = &started["game"]["tavla"];
    let hops = t["hops"].as_array().unwrap();
    let chains = t["chains"].as_array().unwrap();
    assert!(!hops.is_empty());
    let chain = chains.first().expect("a non-double opening can always move one checker with both dice");
    let path: Vec<Value> = std::iter::once(chain["from"].clone())
        .chain(chain["hops"].as_array().unwrap().iter().map(|h| h["to"].clone()))
        .collect();
    let (status, moved) = post(&sc, "/api/game/move", json!({ "path": path })).await;
    assert_eq!(status, 200, "{moved}");
    assert_eq!(moved["game"]["turn"], "owner", "the play waits for the confirm");
    assert_eq!(moved["game"]["tavla"]["can_confirm"], true);
    assert_eq!(moved["game"]["tavla"]["pending"].as_array().unwrap().len(), 2);
    let (_, undone) = post(&sc, "/api/game/undo", json!({})).await;
    assert_eq!(undone["game"]["tavla"]["pending"].as_array().unwrap().len(), 1);
    assert_eq!(undone["game"]["tavla"]["can_confirm"], false);
    let (status, early) = post(&sc, "/api/game/confirm", json!({})).await;
    assert_eq!(status, 400, "{early}");
    let second = &chain["hops"].as_array().unwrap()[1];
    post(&sc, "/api/game/move", json!({ "from": second["from"], "to": second["to"] })).await;
    let (status, done) = post(&sc, "/api/game/confirm", json!({})).await;
    assert_eq!(status, 200, "{done}");
    assert_eq!(done["game"]["turn"], "engram");
    let history = done["game"]["tavla"]["history"].as_array().unwrap();
    assert_eq!(history.len(), 1);
    assert_eq!(history[0]["by"], "owner");
    assert_eq!(history[0]["hops"].as_array().unwrap().len(), 2);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_picked_game_is_a_draft_until_its_first_move_and_closing_the_pane_leaves_nothing() {
    let sc = open().await;
    let world = sc.world;
    let (status, set) = post(&sc, "/api/game", json!({ "kind": "chess", "color": "white" })).await;
    assert_eq!(status, 200, "{set}");
    assert_eq!(set["game"]["status"], "ready");
    assert_eq!(set["game"]["turn"], "owner");
    assert!(sc.w.app.game_note(world, true).is_empty(), "a draft is not in the engram's facts");
    assert!(crate::minigames::store::live(&sc.w.app.db(), world).unwrap().is_none());
    let (status, refused) = post(&sc, "/api/game/pause", json!({})).await;
    assert_eq!(status, 409, "a draft can't be paused: {refused}");
    let id = set["game"]["game_id"].as_i64().unwrap();
    let (status, gone) = post(&sc, "/api/game/discard", json!({ "game_id": id })).await;
    assert_eq!(status, 200, "{gone}");
    assert!(gone["game"].is_null(), "closing the pane leaves no game behind: {gone}");
    assert!(pane(&sc).await["game"].is_null());
    assert_eq!(
        crate::minigames::store::played(&sc.w.app.db(), world, crate::minigames::GameKind::Chess).unwrap(),
        0
    );

    let (_, set) = post(&sc, "/api/game", json!({ "kind": "chess", "color": "white" })).await;
    let id = set["game"]["game_id"].as_i64().unwrap();
    let (_, other) = post(&sc, "/api/game", json!({ "kind": "dama", "color": "white" })).await;
    assert_eq!(other["game"]["kind"], "dama", "picking another game replaces the draft");
    assert_eq!(
        crate::minigames::store::status_of(&sc.w.app.db(), id).unwrap(),
        Some(crate::minigames::GameStatus::Discarded)
    );
    let dama = other["game"]["game_id"].as_i64().unwrap();
    let a3 = crate::minigames::chess::parse_square("a3").unwrap();
    let a4 = crate::minigames::chess::parse_square("a4").unwrap();
    let (status, moved) = post(&sc, "/api/game/move", json!({ "path": [a3, a4] })).await;
    assert_eq!(status, 200, "{moved}");
    assert_eq!(moved["game"]["status"], "playing", "the first move starts the game");
    let (_, late) = post(&sc, "/api/game/discard", json!({ "game_id": dama })).await;
    assert_eq!(
        late["game"]["status"], "playing",
        "a discard sent just after the first move doesn't undo the game"
    );
    assert!(
        sc.w.app.game_note(world, true).iter().any(|l| l.contains("ile başlattığım dama oyunu sürüyor")),
        "a started game is in the facts"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn the_engrams_opening_move_starts_the_game_a_draft_resign_counts_nothing_and_an_accepted_offer_waits_for_a_move() {
    let mut sc = open().await;
    let world = sc.world;
    sc.fake.game_turn(Turn {
        answer: String::new(),
        tools: vec![mover("e4")],
        ..Turn::default()
    });
    let (_, set) = post(&sc, "/api/game", json!({ "kind": "chess", "color": "black" })).await;
    assert_eq!(set["game"]["status"], "ready");
    assert_eq!(set["game"]["turn"], "engram");
    eventually("the engram's opening move starts the game", || {
        sc.w.app
            .game_pane(world)
            .game
            .is_some_and(|g| g.status == crate::minigames::GameStatus::Playing)
    })
    .await;
    let facts = prompt(&games_asked(&sc)[0].0);
    assert!(facts.contains("Hamle sırası sende."), "the engram is asked for its opening move:\n{facts}");
    assert_eq!(pane(&sc).await["game"]["chess"]["moves"], json!(["e4"]));
    post(&sc, "/api/game/resign", json!({})).await;

    let before = pane(&sc).await["game"]["score"].clone();
    post(&sc, "/api/game", json!({ "kind": "chess", "color": "white" })).await;
    let (status, _) = post(&sc, "/api/game/resign", json!({})).await;
    assert_eq!(status, 200);
    let after = pane(&sc).await;
    assert_eq!(after["game"]["score"], before, "resigning a draft gives nobody a point");
    assert_eq!(
        after["game"]["outcome"]["end"], "resign",
        "the pane still shows the last finished game, not the draft"
    );

    let (failed, _) = {
        let started = Arc::new(Notify::new());
        let hold = Arc::new(Notify::new());
        sc.fake.turn(Turn {
            answer: String::new(),
            started: Some(started.clone()),
            hold: Some(hold.clone()),
            ..Turn::default()
        });
        sc.s.say(json!({ "type": "send", "text": "oyun?" })).await;
        started.notified().await;
        let (_, chat) = sc.fake.chats().last().cloned().unwrap();
        let out = sc
            .fake
            .world_tool(crate::minigames::TOOL, json!({ "action": "offer", "game": "tavla" }), &chat)
            .await;
        hold.notify_one();
        out
    };
    assert!(!failed);
    let offer = pane(&sc).await["offer"]["offer_id"].as_i64().unwrap();
    let (_, accepted) = post(&sc, &format!("/api/game/offers/{offer}/accept"), json!({})).await;
    assert_eq!(accepted["game"]["status"], "ready", "an accepted offer is set up, not started");
    assert!(sc
        .w
        .app
        .game_note(world, true)
        .iter()
        .all(|l| !l.contains("ile başlattığım tavla oyunu sürüyor")));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_skill_game_starts_with_its_first_throw() {
    let sc = open().await;
    let (_, set) = post(&sc, "/api/game", json!({ "kind": "darts", "color": "white" })).await;
    assert_eq!(set["game"]["status"], "ready");
    let (status, thrown) = post(&sc, "/api/game/move", json!({ "aim": { "x": 0.0, "y": 0.0, "power": 0.65 } })).await;
    assert_eq!(status, 200, "{thrown}");
    assert_eq!(thrown["game"]["status"], "playing");
}

#[tokio::test(flavor = "multi_thread")]
async fn the_engram_states_its_level_once_in_its_first_turn_it_is_kept_and_told_back_and_the_next_game_starts_from_it() {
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
    post(&sc, "/api/game", json!({ "kind": "chess", "color": "white" })).await;
    post(&sc, "/api/game/move", json!({ "from": 12, "to": 28 })).await;
    started.notified().await;
    let (body, job) = games_asked(&sc)[0].clone();
    let facts = prompt(&body);
    assert!(
        facts.contains("ile satranç oyunu başladı."),
        "the engram's first turn says the game started:\n{facts}"
    );
    assert!(!facts.contains("seviye"), "no level line before one is stated:\n{facts}");
    let tool = crate::minigames::tool::tool(crate::text::Lang::Tr);
    let schema = serde_json::Value::Object((*tool.input_schema).clone()).to_string();
    for part in [
        "intermediate (Orta)",
        "düzenli oynayan, yaygın planları ve taktikleri bilen oyuncu",
        "master (Usta)",
    ] {
        assert!(schema.contains(part), "{part} missing from the schema");
    }
    for advice in ["hafıza", "memory", "seçmelisin", "should", "göre seç"] {
        assert!(!schema.contains(advice) && !facts.contains(advice), "no steering: {advice}");
    }
    let game = |input: Value| {
        let fake = &sc.fake;
        let job = job.clone();
        async move { fake.world_tool(crate::minigames::TOOL, input, &job).await }
    };
    let (failed, said) = game(json!({ "action": "level", "level": "grandmaster" })).await;
    assert!(failed, "{said}");
    let (failed, said) = game(json!({ "action": "level", "level": "intermediate" })).await;
    assert!(!failed, "{said}");
    assert_eq!(said["level"], "Bu oyun için seviyen kaydedildi: Orta.");
    let (failed, again) = game(json!({ "action": "move", "move": "e5", "level": "master" })).await;
    assert!(!failed, "{again}");
    assert_eq!(again["level"], "Bu oyun için seviye zaten belirtildi: Orta.");
    hold.notify_one();
    let now = pane(&sc).await;
    assert_eq!(now["game"]["level"], "intermediate");
    assert_eq!(now["game"]["level_from"], "engram");
    post(&sc, "/api/game/move", json!({ "from": 11, "to": 27 })).await;
    eventually("the next move turn", || games_asked(&sc).len() >= 2).await;
    let facts = prompt(&games_asked(&sc)[1].0);
    assert!(facts.contains("Bu oyun için belirttiğin seviye: Orta."), "{facts}");
    assert!(!facts.contains("oyunu başladı"), "{facts}");
    post(&sc, "/api/game/resign", json!({})).await;
    let logged = sc.w.activity(world);
    let row = logged.iter().find(|r| r.name == "game_chess").expect("the game is logged");
    let result = row.result.clone().unwrap_or_default();
    assert!(result.contains("\"level\":\"intermediate\""), "{result}");

    eventually("the end turn", || games_asked(&sc).len() >= 3).await;
    post(&sc, "/api/game", json!({ "kind": "chess", "color": "white" })).await;
    post(&sc, "/api/game/move", json!({ "from": 12, "to": 28 })).await;
    eventually("the earlier level is carried over after the first turn", || {
        app.game_pane(world).game.is_some_and(|g| g.level_from.is_some())
    })
    .await;
    let second = pane(&sc).await;
    assert_eq!(second["game"]["level"], "intermediate");
    assert_eq!(second["game"]["level_from"], "earlier");
    let opened = || {
        let asked = games_asked(&sc);
        asked
            .iter()
            .rposition(|(body, _)| prompt(body).contains("oyunu başladı"))
            .filter(|&at| at > 0 && asked.len() > at + 1)
    };
    eventually("the engram is asked again", || opened().is_some()).await;
    let facts = prompt(&games_asked(&sc)[opened().unwrap() + 1].0);
    assert!(facts.contains("Bu oyun için seviye: Orta (önceki satranç oyunundan)."), "{facts}");
    post(&sc, "/api/game/resign", json!({})).await;

    let a3 = crate::minigames::chess::parse_square("a3").unwrap();
    let a4 = crate::minigames::chess::parse_square("a4").unwrap();
    post(&sc, "/api/game", json!({ "kind": "dama", "color": "white" })).await;
    post(&sc, "/api/game/move", json!({ "path": [a3, a4] })).await;
    eventually("the engram's first dama turn is done", || {
        app.game_pane(world)
            .game
            .is_some_and(|g| g.kind == crate::minigames::GameKind::Dama && !g.thinking && g.stalled)
    })
    .await;
    assert!(pane(&sc).await["game"]["level"].is_null(), "no earlier dama game, so no level");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_game_carries_its_options_from_the_picker_or_the_offer_into_the_pane_and_the_facts_and_bad_ones_are_refused() {
    let mut sc = open().await;
    let (status, set) = post(&sc, "/api/game", json!({ "kind": "darts", "color": "white", "options": { "start": 501 } })).await;
    assert_eq!(status, 200, "{set}");
    assert_eq!(set["game"]["options"], json!({ "start": 501 }));
    let id = set["game"]["game_id"].as_i64().unwrap();
    post(&sc, "/api/game/discard", json!({ "game_id": id })).await;
    for bad in [
        json!({ "kind": "darts", "options": { "start": 401 } }),
        json!({ "kind": "chess", "options": { "start": 501 } }),
        json!({ "kind": "darts", "options": { "size": 9 } }),
    ] {
        let (status, refused) = post(&sc, "/api/game", bad.clone()).await;
        assert_eq!(status, 400, "{bad} gives {refused}");
    }
    let (_, plain) = post(&sc, "/api/game", json!({ "kind": "chess" })).await;
    assert_eq!(plain["game"]["options"], json!({}), "a game with no options says so");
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
    sc.s.say(json!({ "type": "send", "text": "dart?" })).await;
    started.notified().await;
    let (_, chat) = sc.fake.chats().last().cloned().unwrap();
    let (failed, said) = sc
        .fake
        .world_tool(
            crate::minigames::TOOL,
            json!({ "action": "offer", "game": "chess", "options": { "start": 501 } }),
            &chat,
        )
        .await;
    assert!(failed);
    assert_eq!(said, json!("Bu oyun için bu seçenekler geçerli değil."));
    let (failed, said) = sc
        .fake
        .world_tool(
            crate::minigames::TOOL,
            json!({ "action": "offer", "game": "darts", "options": { "start": 501 } }),
            &chat,
        )
        .await;
    assert!(!failed, "{said}");
    hold.notify_one();
    let offered = pane(&sc).await;
    assert_eq!(offered["offer"]["options"], json!({ "start": 501 }));
    let offer = offered["offer"]["offer_id"].as_i64().unwrap();
    sc.fake.game_turn(Turn::default());
    let (_, accepted) = post(&sc, &format!("/api/game/offers/{offer}/accept"), json!({})).await;
    assert_eq!(accepted["game"]["options"], json!({ "start": 501 }));
    if accepted["game"]["turn"] == "owner" {
        post(&sc, "/api/game/move", json!({ "aim": { "x": 0.0, "y": 0.0, "power": 0.65 } })).await;
        post(&sc, "/api/game/move", json!({ "aim": { "x": 0.0, "y": 0.0, "power": 0.65 } })).await;
        post(&sc, "/api/game/move", json!({ "aim": { "x": 0.0, "y": 0.0, "power": 0.65 } })).await;
    }
    eventually("the engram is asked to throw", || !games_asked(&sc).is_empty()).await;
    let facts = prompt(&games_asked(&sc)[0].0);
    assert!(facts.contains("Seçenek: başlangıç puanı 501."), "{facts}");
    let schema = serde_json::Value::Object((*crate::minigames::tool::tool(crate::text::Lang::En).input_schema).clone()).to_string();
    assert!(schema.contains("the starting score in darts, 301 or 501"), "{schema}");
}

#[tokio::test(flavor = "multi_thread")]
async fn darts_started_at_501_shows_and_counts_down_from_501() {
    let sc = open().await;
    let (status, set) = post(&sc, "/api/game", json!({ "kind": "darts", "color": "white", "options": { "start": 501 } })).await;
    assert_eq!(status, 200, "{set}");
    assert_eq!(set["game"]["darts"]["start"], 501);
    assert_eq!(set["game"]["darts"]["left"], json!([501, 501]));
    let (_, thrown) = post(&sc, "/api/game/move", json!({ "aim": { "x": 0.0, "y": 0.0, "power": 0.5 } })).await;
    assert_eq!(thrown["game"]["darts"]["start"], 501);
    let left = thrown["game"]["darts"]["left"][0].as_u64().unwrap();
    assert!((451..=501).contains(&left), "{thrown}");
    let dart = &thrown["game"]["darts"]["visit"][0];
    assert!(dart["flight"].as_f64().unwrap() > 0.2 && dart["speed"].as_f64().unwrap() > 5.0, "{dart}");
}

#[tokio::test(flavor = "multi_thread")]
async fn archery_facts_give_the_wind_and_the_set_score_without_steering() {
    let sc = open().await;
    let (_, set) = post(&sc, "/api/game", json!({ "kind": "archery", "color": "black" })).await;
    assert_eq!(set["game"]["status"], "ready");
    let world = sc.world;
    let facts = sc.w.app.game_facts(world, false).unwrap_or_default();
    for part in [
        "set sistemi",
        "50 metrede",
        "aim.power çekiştir",
        "Set puanı: sende 0",
        "Ortalamada rüzgâr bileşenleri: menzile dik",
        "m/s), yönü ±8° salınır",
        "karşıdan esen rüzgâr her 1 m/s için",
    ] {
        assert!(facts.contains(part), "{part} missing from:\n{facts}");
    }
    for advice in ["öneri", "en iyi", "dikkat", "nişan al ", "should", "best", "kompanse"] {
        assert!(!facts.contains(advice), "the facts carry no steering: {advice}");
    }
}

fn here_now(sc: &Scene) -> String {
    sc.w.app.here_note(sc.world).tr.join(" ")
}

async fn meditate(sc: &mut Scene) {
    let job = crate::testkit::Fake::job("chat", super::body::owner());
    sc.fake.job_start(&job).await.unwrap();
    let (failed, answer) = sc.fake.world_tool("live", json!({ "activities": [{ "type": "meditation" }] }), &job).await;
    assert!(!failed, "{answer}");
    sc.s.until("the engram meditates", |v| {
        v["event"]["type"] == "activity_state" && v["event"]["activity"] == "meditation" && v["event"]["status"] == "running"
    })
    .await;
    sc.fake.job_end(&job, "done", "").await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_game_started_while_the_engram_meditates_gets_it_up_and_to_the_pool_table_before_its_first_shot_and_the_facts_follow_the_body() {
    let mut sc = open().await;
    sc.fake.game_turn(Turn {
        answer: String::new(),
        tools: vec![FakeTool {
            name: crate::minigames::TOOL.into(),
            input: json!({ "action": "shoot", "aim": { "x": 0.0, "y": 0.0, "power": 0.6 } }),
            result: String::new(),
        }],
        ..Turn::default()
    });
    meditate(&mut sc).await;
    let before = here_now(&sc);
    assert!(before.contains("Şu an meditasyon yapıyorum"), "{before}");
    let from = sc.s.seen.len();
    post(&sc, "/api/game", json!({ "kind": "pool", "color": "white" })).await;
    post(&sc, "/api/game/move", json!({ "aim": { "x": 0.0, "y": 0.0, "power": 0.9 } })).await;
    sc.s.until("the meditation is cut for the game", |v| {
        v["event"]["type"] == "activity_state" && v["event"]["activity"] == "meditation" && v["event"]["status"] == "cut"
    })
    .await;
    let walking = here_now(&sc);
    let world = sc.world;
    let app = std::sync::Arc::clone(&sc.w.app);
    let on_way = move || app.here_note(world).tr.join(" ");
    let probe = on_way.clone();
    eventually("the facts say it walks to the pool table", move || {
        let t = probe();
        t.starts_with("Şu an yürüyorum.") && t.contains("Gittiğim yer: oyun odası, bilardo masası.")
    })
    .await;
    let going = on_way();
    let up =
        sc.s.until("the engram reaches the pool table", |v| {
            v["event"]["type"] == "animation_start" && v["event"]["animation"] == crate::life::POOL_GAME
        })
        .await;
    let at_table = here_now(&sc);
    for _ in 0..8 {
        if pane(&sc).await["game"]["turn"] != "owner" {
            break;
        }
        post(&sc, "/api/game/move", json!({ "aim": { "x": 0.3, "y": 0.1, "power": 0.4 } })).await;
    }
    // From before the game started: the engram's turn is asked at once, so its first shot can be decided while it is
    // still walking, and then the very event that seats it at the table carries that shot (played after it sits down);
    // read from after that event, the shot was never found (2 of 6 runs).
    let shot =
        sc.s.until_from(from, "the engram's own shot reaches the house", |v| {
            v["event"]["type"] == "animation_start"
                && v["event"]["animation"] == crate::life::POOL_GAME
                && v["event"]["board"]["skill"]["pool"]["shot"]["engram"] == true
        })
        .await;
    let start = up["event"]["start"].as_i64().unwrap();
    let first_shot = shot["event"]["board"]["skill"]["pool"]["shot"]["at"].as_i64().unwrap();
    assert!(start <= first_shot, "the engram is at the table ({start}) before its first shot ({first_shot})");
    let order: Vec<String> = sc.s.seen[from..]
        .iter()
        .filter(|v| v["event"]["type"] == "animation_start" || v["event"]["type"] == "animation_stop")
        .map(|v| format!("{}:{}", v["event"]["type"], v["event"]["animation"]))
        .collect();
    let cut = order.iter().position(|e| e == "\"animation_stop\":\"meditation\"").unwrap_or(usize::MAX);
    let game = order.iter().position(|e| e == "\"animation_start\":\"pool_game\"").unwrap();
    assert!(cut < game, "{order:?}");
    assert!(
        !walking.contains("meditasyon yapıyorum"),
        "the facts say the meditation is over once it is cut: {walking}"
    );
    assert!(
        at_table.contains("bilardo masasında bilardo oynuyorum"),
        "the facts say it plays pool at the table: {at_table}"
    );
    std::fs::write(
        std::env::temp_dir().join("bowl-facts.txt"),
        format!("BEFORE: {before}\nCUT: {walking}\nWALKING: {going}\nAT TABLE: {at_table}\n"),
    )
    .unwrap();
    post(&sc, "/api/game/resign", json!({})).await;
}
