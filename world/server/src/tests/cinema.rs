use serde_json::{json, Value};

use super::body::{owner, scene, Scene};
use crate::rules::Rules;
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

async fn ask(sc: &Scene, job: &Value, body: Value) -> Value {
    let (failed, answer) = sc.fake.world_tool("live", body, job).await;
    assert!(!failed, "{answer}");
    answer
}

fn done(sc: &Scene, kind: &str) -> usize {
    sc.w.activity(sc.world).into_iter().filter(|a| a.name == kind && a.status == "done").count()
}

fn note(v: &Value) -> String {
    v["note"].as_str().unwrap().to_string()
}

#[tokio::test(flavor = "multi_thread")]
async fn the_cinema_plays_a_named_film_a_picked_documentary_and_a_series_whose_episode_survives_a_reloaded_world() {
    let sc = scene(lively()).await;
    quiet(&sc).await;
    let first = Fake::job("trigger", owner());
    sc.fake.job_start(&first).await.unwrap();
    let film = ask(
        &sc,
        &first,
        json!({ "activities": [{ "type": "film", "watch": { "title": "the godfather" } }] }),
    )
    .await;
    assert_eq!(film["activities"][0]["type"], "film");
    assert_eq!(film["activities"][0]["affects"], "none");
    assert_eq!(film["activities"][0]["watch"]["title"], "Baba");
    assert_eq!(film["activities"][0]["watch"]["title_en"], "The Godfather");
    assert_eq!(film["activities"][0]["watch"]["genre"], "crime");
    eventually("the film ends", || done(&sc, "film") == 1).await;
    let doc = ask(&sc, &first, json!({ "activities": [{ "type": "documentary" }] })).await;
    let picked = doc["activities"][0]["watch"].clone();
    let title = picked["title"].as_str().expect("the world picks a documentary").to_string();
    assert!(crate::cinema::known("documentary", &title).is_some(), "{picked}");
    eventually("the documentary ends", || done(&sc, "documentary") == 1).await;
    let series = ask(&sc, &first, json!({ "activities": [{ "type": "series", "watch": { "title": "Dark" } }] })).await;
    assert_eq!(
        (
            series["activities"][0]["watch"]["season"].clone(),
            series["activities"][0]["watch"]["episode"].clone()
        ),
        (json!(1), json!(1))
    );
    eventually("the first episode ends", || done(&sc, "series") == 1).await;
    sc.fake.job_end(&first, "done", "").await.unwrap();
    let row = sc.w.activity(sc.world).into_iter().find(|a| a.name == "film" && a.status == "done").unwrap();
    let result: Value = serde_json::from_str(row.result.as_deref().unwrap()).unwrap();
    assert_eq!(result["watch"]["title"], "Baba");
    let second = Fake::job("trigger", owner());
    let told = note(&sc.fake.job_start(&second).await.unwrap());
    assert!(told.contains("Sinemada Baba'yı izledim."), "{told}");
    assert!(told.contains(&format!("Sinemada {title} belgeselini izledim.")), "{told}");
    assert!(told.contains("Sinemada Dark'ın 1. sezon 1. bölümünü izledim."), "{told}");
    assert!(told.contains("\nYarıda kalan dizilerim: “Dark” (en son 1. sezon 1. bölüm).\n"), "{told}");
    sc.fake.job_end(&second, "done", "").await.unwrap();
    sc.w.app.body.guard().remove(&sc.world);
    let third = Fake::job("trigger", owner());
    let remembered = note(&sc.fake.job_start(&third).await.unwrap());
    assert!(
        remembered.contains("Yarıda kalan dizilerim: “Dark” (en son 1. sezon 1. bölüm)."),
        "{remembered}"
    );
    let again = ask(&sc, &third, json!({ "activities": [{ "type": "series" }] })).await;
    assert_eq!(again["activities"][0]["watch"]["title"], "Dark");
    assert_eq!(again["activities"][0]["watch"]["episode"], 2);
    eventually("the second episode ends", || done(&sc, "series") == 2).await;
    sc.fake.job_end(&third, "done", "").await.unwrap();
    let stored: (String, i64, i64) =
        sc.w.app
            .db()
            .query_row(
                "SELECT title, season, episode FROM screenings WHERE world_id = ?1 AND kind = 'series'",
                [sc.world],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .unwrap();
    assert_eq!(stored, ("Dark".to_string(), 1, 2));
    let fourth = Fake::job("trigger", owner());
    let later = note(&sc.fake.job_start(&fourth).await.unwrap());
    assert!(later.contains("Sinemada Dark'ın 1. sezon 2. bölümünü izledim."), "{later}");
    sc.fake.job_end(&fourth, "done", "").await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_genre_from_another_kind_and_a_watch_on_a_pastime_without_one_are_refused() {
    let sc = scene(lively()).await;
    quiet(&sc).await;
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    for body in [
        json!({ "activities": [{ "type": "documentary", "watch": { "genre": "comedy" } }] }),
        json!({ "activities": [{ "type": "film", "watch": { "genre": "nature" } }] }),
        json!({ "activities": [{ "type": "film", "watch": { "title": 4 } }] }),
        json!({ "activities": [{ "type": "series", "watch": { "title": "x".repeat(crate::rules::cinema::TITLE_CHARS + 1) } }] }),
    ] {
        let (failed, _) = sc.fake.world_tool("live", body.clone(), &job).await;
        assert!(failed, "{body}");
    }
    let ignored = ask(&sc, &job, json!({ "activities": [{ "type": "popcorn", "watch": { "title": "Baba" } }] })).await;
    assert!(ignored["activities"][0].get("watch").is_none());
    sc.fake.job_end(&job, "done", "").await.unwrap();
}
