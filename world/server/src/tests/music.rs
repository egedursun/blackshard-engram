use serde_json::{json, Value};

use super::body::{owner, scene, Scene};
use crate::layout::{house, point};
use crate::rules::music::{PLAYER, RECORD};
use crate::rules::{Rules, AGENT_HOME};
use crate::testkit::{eventually, quick, Fake};

fn lively() -> Rules {
    Rules {
        pace_permille: 10,
        life_pace_permille: 10,
        life_tick_ms: 20,
        ..quick()
    }
}

async fn quiet(sc: &Scene) {
    let answer =
        sc.w.http
            .patch(sc.w.url("/api/settings"))
            .header("cookie", format!("engram_world={}", sc.cookie))
            .json(&json!({ "leisure": false, "forced_below": 0 }))
            .send()
            .await
            .unwrap();
    assert_eq!(answer.status(), 200);
}

async fn listen(sc: &Scene, job: &Value, activity: Value) -> String {
    let before = sc.w.activity(sc.world).iter().filter(|a| a.name == crate::life::MUSIC).count();
    let (failed, answer) = sc.fake.world_tool("live", json!({ "activities": [activity], "now": true }), job).await;
    assert!(!failed, "{answer}");
    eventually("the music ends", || {
        sc.w.activity(sc.world)
            .iter()
            .filter(|a| a.name == crate::life::MUSIC && a.status == "done")
            .count()
            > before
    })
    .await;
    let row =
        sc.w.activity(sc.world)
            .into_iter()
            .rfind(|a| a.name == crate::life::MUSIC && a.status == "done")
            .unwrap();
    row.item.unwrap_or_default()
}

fn nearer_from_home() -> &'static str {
    let h = house();
    let home = point(h.copies_of(AGENT_HOME).next().unwrap().stand);
    let walk = |kind: &str| {
        let to = point(h.copies_of(kind).next().unwrap().stand);
        h.grid.route(home, to).map(|p| crate::path::length(&p)).unwrap_or(f64::INFINITY)
    };
    if walk(RECORD) < walk(PLAYER) {
        RECORD
    } else {
        PLAYER
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn music_named_for_the_record_shelf_or_the_music_room_plays_a_record_there_and_without_a_place_goes_to_the_nearer_player() {
    let sc = scene(lively()).await;
    quiet(&sc).await;
    let nearer = nearer_from_home();
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    let plain = listen(
        &sc,
        &job,
        json!({ "type": "music", "track": "Chopin: Nocturne in E-flat major, Op. 9 No. 2 — Peter Johnston" }),
    )
    .await;
    assert_eq!(plain, nearer, "without a place the music happens at the nearer of the two");
    let other = if nearer == RECORD { "salon" } else { "muzik" };
    let moved = listen(&sc, &job, json!({ "type": "music", "genre": "jazz", "place": other })).await;
    assert_eq!(moved, if other == "muzik" { RECORD } else { PLAYER });
    for place in ["record_shelf", "muzik"] {
        let shelf = listen(
            &sc,
            &job,
            json!({ "type": "music", "track": "Chopin: Nocturne in E-flat major, Op. 9 No. 2 — Peter Johnston", "place": place }),
        )
        .await;
        assert_eq!(shelf, RECORD, "{place}");
    }
    let row =
        sc.w.activity(sc.world)
            .into_iter()
            .rfind(|a| a.name == crate::life::MUSIC && a.item.as_deref() == Some(RECORD))
            .unwrap();
    let input: Value = serde_json::from_str(&row.input).unwrap();
    assert_eq!(input["place"], RECORD);
    let (failed, answer) = sc
        .fake
        .world_tool("live", json!({ "activities": [{ "type": "music", "place": "kitchen" }] }), &job)
        .await;
    assert!(failed, "an unknown place is refused: {answer}");
    sc.fake.job_end(&job, "done", "").await.unwrap();
    let next = Fake::job("trigger", owner());
    let told = sc.fake.job_start(&next).await.unwrap()["note"].as_str().unwrap_or_default().to_string();
    assert!(
        told.contains("Müzik odasında pikaba bir plak koyup klasik müzik dinledim: Chopin: Nocturne in E-flat major, Op. 9 No. 2"),
        "{told}"
    );
}
