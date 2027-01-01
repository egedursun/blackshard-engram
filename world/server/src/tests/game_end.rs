//! The engram's word when a game with the owner ends. Whatever ends the game (the owner's winning move, throw, shot or
//! frame, the owner's resignation, a draw or a count the owner accepted), the engram gets one game turn told the final
//! result; when its own move ends the game, that move's answer carries the result and no second turn follows. A closed
//! world takes no such turn, and a game the engram plays with a robot in its own life never asks for one.

use std::sync::Arc;
use std::time::Duration;

use serde_json::{json, Value};
use tokio::sync::Notify;

use super::minigames::{games_asked, open, pane, post, prompt};
use crate::minigames::archery::{score_at, Arrow};
use crate::minigames::{store, Board, GameStatus, Player};
use crate::rules::Rules;
use crate::testkit::{eventually, quick, Fake, Turn};

/// Long enough for a spawned game turn to have reached the fake BlackShard, had one been spawned.
const SETTLE: Duration = Duration::from_millis(600);

/// Plays the readied archery game on to its last arrow, as the game itself counts it, with `by` to shoot it: the sets
/// go to the other side, to `by`, to the other side and to `by` (4–4, so the other side opens the fifth set), and in
/// the fifth set `by` has two tens in while the other side missed all three, so `by`'s last arrow wins the set and the
/// match 6–4 wherever it lands.
fn archery_at_the_last_arrow(sc: &super::body::Scene, by: Player) {
    let db = sc.w.app.db();
    let mut game = store::ready(&db, sc.world).unwrap().expect("a readied archery game");
    let last = game.index_of(by);
    let first = 1 - last;
    let Board::Archery(a) = &mut game.board else { panic!("archery") };
    let ten = score_at(0.0, 0.0);
    let miss = score_at(0.0, 100.0);
    assert_eq!((ten.points, miss.points), (10, 0));
    let at = crate::db::now_ms() - 60_000;
    let arrow = |a: Arrow| Arrow { at, ..a };
    while a.sets.len() < 5 {
        let wins = if a.sets.len() % 2 == 1 { first } else { last };
        let shot = if a.turn == wins { ten } else { miss };
        a.count(arrow(shot), at);
    }
    assert_eq!(a.sets[4].first, first, "the other side opens the fifth set");
    for seat in [first, last, first, last, first] {
        assert_eq!(a.turn, seat, "the fifth set alternates");
        a.count(arrow(if seat == last { ten } else { miss }), at);
    }
    assert_eq!(a.points, [4, 4]);
    assert_eq!((a.sets[4].arrows[first].len(), a.sets[4].arrows[last].len(), a.turn), (3, 2, last));
    assert!(a.winner.is_none());
    store::save(&db, &game).unwrap();
}

fn has_all(text: &str, parts: &[&str]) {
    for part in parts {
        assert!(text.contains(part), "{part} missing from:\n{text}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn the_owners_last_arrow_wins_archery_and_the_engram_gets_one_turn_told_the_final_score_and_says_it_in_the_game_chat() {
    let mut sc = open().await;
    let answer = "Tebrikler, son okun tam isabetti.";
    sc.fake.game_turn(Turn {
        answer: answer.into(),
        ..Turn::default()
    });
    let (status, set) = post(&sc, "/api/game", json!({ "kind": "archery", "color": "white" })).await;
    assert_eq!((status, set["game"]["status"].clone()), (200, json!("ready")), "{set}");
    archery_at_the_last_arrow(&sc, Player::Owner);
    let (status, over) = post(&sc, "/api/game/move", json!({ "aim": { "x": 0.0, "y": 0.0, "power": 0.8 } })).await;
    assert_eq!(status, 200, "{over}");
    assert_eq!(
        (over["game"]["status"].clone(), over["game"]["outcome"].clone()),
        (json!("over"), json!({ "winner": "owner", "end": "ends", "points": 1 }))
    );
    eventually("the engram's turn after the owner's last arrow", || games_asked(&sc).len() == 1).await;
    let (body, _) = games_asked(&sc)[0].clone();
    let facts = prompt(&body);
    has_all(
        &facts,
        &[
            "ile başlattığın okçuluk oyunu bitti.",
            "son hamlesinde",
            "Set puanı: sende 4,",
            "adlı oyuncuda 6.",
            "kazandı (set sistemi).",
        ],
    );
    assert!(!facts.contains("Atış sırası"), "a finished game has no shot to take:\n{facts}");
    assert_eq!(body["metadata"]["world_kind"], "game");
    let said =
        sc.s.until("the engram's word in the game chat", |v| {
            v["event"]["type"] == "message" && v["event"]["role"] == "agent" && v["event"]["text"] == answer
        })
        .await;
    let game = store::latest(&sc.w.app.db(), sc.world).unwrap().expect("the game");
    assert_eq!(
        said["event"]["conversation_id"],
        json!(game.conversation.expect("the game's chat")),
        "the game's own conversation"
    );
    tokio::time::sleep(SETTLE).await;
    assert_eq!(games_asked(&sc).len(), 1, "exactly one turn for the end");
    assert!(
        sc.w.app.game_note(sc.world, true).is_empty(),
        "the end turn told the result, so the next chat does not repeat it"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn the_owner_resigning_a_skill_game_gives_the_engram_one_turn_told_that_it_won_by_resignation() {
    let sc = open().await;
    let (status, _) = post(&sc, "/api/game", json!({ "kind": "darts", "color": "white" })).await;
    assert_eq!(status, 200);
    let (status, thrown) = post(&sc, "/api/game/move", json!({ "aim": { "x": 0.0, "y": 0.0, "power": 0.7 } })).await;
    assert_eq!(status, 200, "{thrown}");
    assert_eq!(
        (thrown["game"]["status"].clone(), thrown["game"]["turn"].clone()),
        (json!("playing"), json!("owner"))
    );
    let (status, _) = post(&sc, "/api/game/resign", json!({})).await;
    assert_eq!(status, 200);
    eventually("the engram's turn after the resignation", || games_asked(&sc).len() == 1).await;
    let facts = prompt(&games_asked(&sc)[0].0);
    has_all(&facts, &["ile başlattığın dart oyunu bitti.", "Oyunu sen kazandın (oyunu bırakma)."]);
    tokio::time::sleep(SETTLE).await;
    assert_eq!(games_asked(&sc).len(), 1, "exactly one turn for the end");
}

#[tokio::test(flavor = "multi_thread")]
async fn the_engrams_own_winning_arrow_answers_with_the_final_result_and_no_second_turn_follows() {
    let sc = open().await;
    let started = Arc::new(Notify::new());
    let hold = Arc::new(Notify::new());
    sc.fake.game_turn(Turn {
        answer: String::new(),
        started: Some(started.clone()),
        hold: Some(hold.clone()),
        ..Turn::default()
    });
    let (status, _) = post(&sc, "/api/game", json!({ "kind": "archery", "color": "black" })).await;
    assert_eq!(status, 200);
    // The engram opens as white; its opening turn is held, so the game is still a draft while it is readied.
    started.notified().await;
    archery_at_the_last_arrow(&sc, Player::Engram);
    let (_, job) = games_asked(&sc)[0].clone();
    let (failed, shot) = sc
        .fake
        .world_tool(
            crate::minigames::TOOL,
            json!({ "action": "shoot", "aim": { "x": 0.0, "y": 0.0, "power": 0.8 } }),
            &job,
        )
        .await;
    assert!(!failed, "{shot}");
    hold.notify_one();
    let state = shot["state"].as_str().unwrap_or_default().to_string();
    has_all(
        &state,
        &[
            "ile başlattığın okçuluk oyunu bitti.",
            "Son hamlende",
            "Set puanı: sende 6,",
            "Oyunu sen kazandın (set sistemi).",
        ],
    );
    let over = pane(&sc).await;
    assert_eq!(over["game"]["outcome"], json!({ "winner": "engram", "end": "ends", "points": 1 }));
    let world = sc.world;
    let app = &sc.w.app;
    eventually("the engram's turn is over", || app.game_pane(world).game.is_some_and(|g| !g.thinking)).await;
    tokio::time::sleep(SETTLE).await;
    assert_eq!(games_asked(&sc).len(), 1, "its own last arrow told it the result; no second turn");
    assert!(app.game_note(world, true).is_empty(), "nothing left untold");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_game_the_owner_ends_while_the_world_is_closed_takes_no_turn_and_the_result_waits_for_the_next_one() {
    let sc = open().await;
    let (status, _) = post(&sc, "/api/game", json!({ "kind": "darts", "color": "white" })).await;
    assert_eq!(status, 200);
    let (status, thrown) = post(&sc, "/api/game/move", json!({ "aim": { "x": 0.0, "y": 0.0, "power": 0.7 } })).await;
    assert_eq!((status, thrown["game"]["turn"].clone()), (200, json!("owner")), "{thrown}");
    let super::body::Scene { w, fake, world, cookie, s, .. } = sc;
    drop(s);
    eventually("the world closes", || !w.app.is_open(world)).await;
    let answer = w
        .http
        .post(w.url("/api/game/resign"))
        .header("cookie", format!("engram_world={cookie}"))
        .json(&json!({}))
        .send()
        .await
        .unwrap();
    assert_eq!(answer.status().as_u16(), 200);
    let over = store::latest(&w.app.db(), world).unwrap().expect("the game");
    assert_eq!(over.status, GameStatus::Over);
    tokio::time::sleep(SETTLE).await;
    assert!(fake.asked("game").is_empty(), "a closed world takes no turn");
    assert!(!w.app.games.ending.lock().unwrap().contains_key(&world), "no end turn is kept for later");
    let told = w.app.game_note(world, true);
    assert!(
        told.iter().any(|l| l.contains("dart oynadım ve kazandım (oyunu bırakma).")),
        "the result stays untold, so the engram's next turn hears it: {told:?}"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_game_the_engram_plays_with_a_robot_in_its_own_life_asks_for_no_game_turn() {
    let mut sc = super::body::scene(Rules {
        pace_permille: 10,
        life_pace_permille: 10,
        life_tick_ms: 20,
        body_sweep_every_ms: 50,
        ..quick()
    })
    .await;
    super::minigames::calm(&sc).await;
    let job = Fake::job("trigger", super::body::owner());
    sc.fake.job_start(&job).await.unwrap();
    let kind = crate::rules::games::POOL;
    let (failed, answer) = sc
        .fake
        .world_tool("live", json!({ "activities": [{ "type": kind, "minutes": 5 }] }), &job)
        .await;
    assert!(!failed, "{answer}");
    let (app, world) = (Arc::clone(&sc.w.app), sc.world);
    eventually("a robot comes out to play", || app.with_stage(world, |st, _| st.life.opponent.is_some())).await;
    sc.s.until("the robot game is over", |v: &Value| {
        v["event"]["type"] == "activity_state" && v["event"]["activity"] == kind && v["event"]["status"] == "done"
    })
    .await;
    sc.fake.job_end(&job, "done", "").await.unwrap();
    tokio::time::sleep(SETTLE).await;
    assert!(games_asked(&sc).is_empty(), "a robot game is no game with the owner");
    assert!(store::latest(&app.db(), world).unwrap().is_none(), "nor is it one in the games table");
    assert!(!app.games.ending.lock().unwrap().contains_key(&world));
}
