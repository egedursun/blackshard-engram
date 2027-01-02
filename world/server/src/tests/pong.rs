//! Beer pong with the owner at the terrace table: whole games over the HTTP API and the fake BlackShard (the owner's
//! aimed throws, the engram's own from its turn facts), every cup the owner sinks drunk by the engram and fed to its
//! drunk level, the drunk level widening the engram's own throws, the table staged on the terrace, the result in the
//! activity log and the engram's end turn; the tool's refusals and a paused game.

use std::sync::Arc;
use std::time::Duration;

use serde_json::{json, Value};
use tokio::sync::Notify;

use super::minigames::{games_asked, open, pane, post, prompt};
use crate::minigames::{store, GameStatus, TOOL};
use crate::testkit::{eventually, FakeTool, Turn};

const SETTLE: Duration = Duration::from_millis(600);

fn shoot(input: Value) -> FakeTool {
    FakeTool {
        name: TOOL.into(),
        input,
        result: String::new(),
    }
}

fn middle() -> FakeTool {
    shoot(json!({ "action": "shoot", "aim": { "x": 0.0, "y": 180.0, "power": 0.5 } }))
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
    v["event"]["type"] == "animation_start" && v["event"]["animation"] == crate::life::PONG_GAME
}

fn cups(game: &Value, side: &str) -> Vec<Value> {
    game["game"]["pong"][side].as_array().cloned().unwrap_or_default()
}

#[tokio::test(flavor = "multi_thread")]
async fn a_whole_game_plays_to_the_last_cup_each_cup_the_owner_sinks_the_engram_drinks_and_the_result_is_kept() {
    let mut sc = open().await;
    for _ in 0..120 {
        sc.fake.game_turn(Turn {
            answer: String::new(),
            tools: vec![middle(), middle()],
            ..Turn::default()
        });
    }
    let mark = sc.s.mark();
    let (status, started) = post(&sc, "/api/game", json!({ "kind": "beer_pong", "color": "white" })).await;
    assert_eq!(status, 200, "{started}");
    let g = &started["game"];
    assert_eq!((g["status"].clone(), g["turn"].clone()), (json!("ready"), json!("owner")));
    assert_eq!((cups(&started, "owner").len(), cups(&started, "engram").len()), (10, 10));
    assert_eq!(g["pong"]["reracked"], json!([false, false]));
    let (status, refused) = post(&sc, "/api/game/move", json!({ "aim": { "x": 9000.0, "y": 0.0, "power": 0.5 } })).await;
    assert_eq!(status, 400, "an aim off the table is refused: {refused}");
    let mut owner_hits = 0u64;
    let mut seen_drunk = 0u64;
    let mut moves = 0;
    let world = sc.world;
    loop {
        let now = pane(&sc).await;
        if now["game"]["status"] == "over" {
            break;
        }
        if now["game"]["turn"] != "owner" {
            eventually("the engram's turn is played", || {
                sc.w.app
                    .game_pane(world)
                    .game
                    .is_some_and(|g| g.turn != Some(crate::minigames::Player::Engram) || g.status == GameStatus::Over)
            })
            .await;
            continue;
        }
        let target = cups(&now, "engram")[0].clone();
        let (status, thrown) = post(&sc, "/api/game/move", json!({ "aim": { "x": target["x"], "y": target["y"], "power": 0.5 } })).await;
        assert_eq!(status, 200, "{thrown}");
        moves += 1;
        assert!(moves < 250, "the game ends");
        let last = thrown["game"]["pong"]["throws"].as_array().unwrap().last().unwrap().clone();
        assert_eq!(last["by"], "owner");
        if ["cup", "rim", "next"].contains(&last["landing"].as_str().unwrap()) {
            owner_hits += 1;
            let level = drunk(&sc);
            if owner_hits == 1 {
                assert_eq!(level, 1, "the engram drinks the owner's first cup");
                let stored = crate::drunk::Drunk::stored(&sc.w.app.db(), sc.world).unwrap().unwrap();
                assert_eq!(stored.level, 1, "and the level is stored");
            }
            seen_drunk = seen_drunk.max(level);
        }
    }
    assert!(owner_hits > 0 && seen_drunk >= 1);
    let up = sc.s.until_from(mark, "the engram is staged at the terrace table", staged).await;
    assert_eq!(up["event"]["item"], "beer_pong_table_1");
    let stage = &up["event"]["board"]["skill"]["pong"];
    let mut racks = [stage["owner_before"].clone(), stage["engram_before"].clone()];
    for t in stage["throws"].as_array().unwrap() {
        if t["then"] == "overtime" {
            racks = [t["left"].clone(), t["left"].clone()];
        } else {
            racks[usize::from(t["engram"] != true)] = t["left"].clone();
        }
    }
    assert_eq!(
        racks,
        [stage["owner"].clone(), stage["engram"].clone()],
        "the table's throws take the racks from before to now"
    );
    let over = pane(&sc).await;
    let g = &over["game"];
    assert_eq!(g["outcome"]["end"], "cups");
    let winner = g["outcome"]["winner"].as_str().unwrap().to_string();
    let loser = if winner == "owner" { "engram" } else { "owner" };
    assert!(cups(&over, loser).is_empty(), "the loser's cups are all gone");
    let throws = g["pong"]["throws"].as_array().unwrap();
    let last = throws.last().unwrap();
    assert_eq!(
        (last["then"].clone(), last["rebuttal"].clone(), last["by"].clone()),
        (json!("over"), json!(true), json!(loser)),
        "it ends on a missed rebuttal"
    );
    assert!(
        throws.iter().any(|t| t["by"] == "engram" && t["drunk"].as_u64().unwrap() > 0),
        "the engram throws with what it has drunk in its hand"
    );
    let wait = sc.w.app.rules.pong_engram_wait_ms;
    for pair in throws.windows(2) {
        if pair[0]["by"] == "owner" && pair[1]["by"] == "engram" {
            let gap = pair[1]["at"].as_i64().unwrap() - pair[0]["at"].as_i64().unwrap();
            assert!(gap >= wait, "the engram throws only once the owner's ball has had its {wait} ms: {gap} ms");
        }
    }
    let engram_drank = g["pong"]["lost"][1].as_u64().unwrap();
    assert_eq!(engram_drank, owner_hits, "every cup the owner sank came off the engram's side");
    let row =
        sc.w.activity(sc.world)
            .into_iter()
            .find(|a| a.name == "game_beer_pong")
            .expect("the game in the activity log");
    let result: Value = serde_json::from_str(&row.result.unwrap_or_default()).unwrap();
    assert_eq!(result["cups"]["engram_drank"], json!(owner_hits));
    assert_eq!(result["cups"]["throws"], json!(throws.len()));
    assert!(result["tr"].as_str().unwrap().contains("son bardak"), "{result}");
    assert!(result["en"].as_str().unwrap().contains("the last cup, the winner had"), "{result}");
    if loser == "owner" {
        // The owner's missed rebuttal ended it: the engram gets its end turn.
        eventually("the engram's end turn", || {
            games_asked(&sc).last().is_some_and(|(body, _)| prompt(body).contains("beer pong oyunu bitti"))
        })
        .await;
        let facts = prompt(&games_asked(&sc).last().unwrap().0);
        has_all(&facts, &["Beer pong, bire bir", "son bardak"]);
        assert!(!facts.contains("Atış sırası sende"), "{facts}");
    }
    let latest = store::latest(&sc.w.app.db(), sc.world).unwrap().unwrap();
    assert_eq!(latest.status, GameStatus::Over);
    tokio::time::sleep(SETTLE).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn the_engram_throws_two_a_turn_from_facts_only_a_named_cup_must_be_on_the_table_and_its_drinks_widen_its_hand() {
    let sc = open().await;
    let hold = Arc::new(Notify::new());
    let started = Arc::new(Notify::new());
    sc.fake.game_turn(Turn {
        answer: String::new(),
        started: Some(started.clone()),
        hold: Some(hold.clone()),
        ..Turn::default()
    });
    post(&sc, "/api/game", json!({ "kind": "beer_pong", "color": "black" })).await;
    started.notified().await;
    let (body, job) = games_asked(&sc)[0].clone();
    assert_eq!(body["metadata"]["world_kind"], "game");
    let facts = prompt(&body);
    has_all(
        &facts,
        &[
            "ile başlattığın beer pong oyunu sürüyor.",
            "Beer pong, bire bir",
            "x sağına doğru",
            "aim.power 0–1",
            "adlı oyuncunun bardakları (sen bunlara atarsın): 10 tane: 1 (0, 299)",
            " 7   8   9  10",
            "Atış sırası sende: turun 1. atışı (2 atıştan).",
            "Beer pong seviyen acemi (bundan önce bitirdiğin 0 oyun)",
            "bir sonraki seviye 3 oyunda",
        ],
    );
    for advice in ["öneri", "should", "strateji", "dene "] {
        assert!(!facts.contains(advice), "facts only: {advice}\n{facts}");
    }
    assert!(!facts.contains("Sarhoşluk"), "sober: no drunk line\n{facts}");
    let call = |input: Value| {
        let fake = &sc.fake;
        let job = job.clone();
        async move { fake.world_tool(TOOL, input, &job).await }
    };
    let (failed, refused) = call(json!({ "action": "shoot", "target": "12", "aim": { "power": 0.5 } })).await;
    assert!(failed, "{refused}");
    let (failed, refused) = call(json!({ "action": "shoot", "target": "4" })).await;
    assert!(failed, "no power, no throw: {refused}");
    // Two drinks down (as if two of its cups went), the engram's hand is wider.
    for _ in 0..2 {
        sc.w.app.with_stage(sc.world, |st, out| st.life_shot(crate::db::now_ms(), out));
    }
    assert_eq!(drunk(&sc), 2);
    let (failed, shot) = call(json!({ "action": "shoot", "target": "5", "aim": { "power": 0.5 } })).await;
    assert!(!failed, "{shot}");
    assert!(shot["shot"].as_str().unwrap().starts_with("Atışın yapıldı: "), "{shot}");
    let state = shot["state"].as_str().unwrap();
    has_all(
        state,
        &[
            "Sarhoşluk düzeyin 2/3: elinin değişkenliği %20 daha geniş.",
            "Son atışın: (0, 140) noktasına 0,50 güçle attın",
        ],
    );
    let now = pane(&sc).await;
    let first = now["game"]["pong"]["throws"][0].clone();
    assert_eq!(
        (first["by"].clone(), first["drunk"].clone(), first["aim_x"].clone()),
        (json!("engram"), json!(2), json!(0.0))
    );
    let hit = ["cup", "rim", "next"].contains(&first["landing"].as_str().unwrap());
    if hit {
        let gone = first["cup"]["n"].as_u64().unwrap();
        let (failed, refused) = call(json!({ "action": "shoot", "target": gone.to_string(), "aim": { "power": 0.5 } })).await;
        assert!(failed);
        assert_eq!(refused, json!("O bardak artık masada değil; kalan bardaklar durumda yazılı."));
    }
    assert!(state.contains("turun 2. atışı"), "the second throw of the turn: {state}");
    assert_eq!(post(&sc, "/api/game/pause", json!({})).await.0, 200);
    let (failed, refused) = call(json!({ "action": "shoot", "target": "1", "aim": { "power": 0.5 } })).await;
    assert!(failed);
    assert_eq!(refused, json!("Oyun duraklatılmış."));
    assert_eq!(post(&sc, "/api/game/resume", json!({})).await.0, 200);
    let (failed, second) = call(json!({ "action": "shoot", "aim": { "x": 0.0, "y": 100.0, "power": 0.55 } })).await;
    assert!(!failed, "{second}");
    hold.notify_one();
    let after = pane(&sc).await;
    let both = after["game"]["pong"]["throws"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|t| ["cup", "rim", "next"].contains(&t["landing"].as_str().unwrap()))
        .count();
    let want = if both == 2 { "engram" } else { "owner" };
    assert_eq!(after["game"]["turn"], want, "two throws, then the owner's turn (balls back when both went in)");
    let (status, _) = post(&sc, "/api/game/move", json!({ "aim": { "x": 0.0, "y": 180.0, "power": 0.5 } })).await;
    assert_eq!(status, if want == "owner" { 200 } else { 409 });
    tokio::time::sleep(SETTLE).await;
}

/// The terrace's walks with the beer pong table placed, against the same terrace without it: from inside the terrace's
/// door to every other activity's stand (and its other stand), none is cut off and none grows by more than a short
/// step round the table's end.
#[test]
fn the_table_leaves_every_terrace_walk_open_and_about_as_short_as_before() {
    use crate::layout::{build, parse, parse_outdoor, point, OUTDOOR_SOURCE, SOURCE};
    use crate::path::length;
    let with = build(parse(SOURCE).unwrap(), parse_outdoor(OUTDOOR_SOURCE).unwrap());
    let mut raw = parse(SOURCE).unwrap();
    raw.items.retain(|i| i.item != crate::life::PONG_ITEM);
    let without = build(raw, parse_outdoor(OUTDOOR_SOURCE).unwrap());
    let room = &with.raw.rooms["teras"];
    let door = with.raw.doors.iter().find(|d| d.room == "teras").unwrap();
    let inside = point([(door.a + door.b) / 2.0, room.y + 0.45]);
    let mut longest = 0.0f64;
    for item in with.raw.items.iter().filter(|i| i.room == "teras" && i.item != crate::life::PONG_ITEM) {
        let stands = std::iter::once(item.stand).chain(item.alt.as_ref().map(|a| a.stand));
        for s in stands {
            let to = point(s);
            let a = length(&without.grid.route(inside, to).unwrap_or_else(|| panic!("{} reachable before", item.id)));
            let b = length(&with.grid.route(inside, to).unwrap_or_else(|| panic!("{} cut off by the table", item.id)));
            eprintln!("walk to {} {:?}: {:.2} m before, {:.2} m with the table", item.id, s, a, b);
            longest = longest.max(b - a);
            assert!(b - a <= 0.6, "{}: {a:.2} m → {b:.2} m", item.id);
        }
    }
    eprintln!("the longest added walk: {longest:.2} m");
}
