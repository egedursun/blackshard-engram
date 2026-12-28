use serde_json::{json, Value};

use super::body::{owner, scene, Scene};
use crate::rules::Rules;
use crate::testkit::{eventually, quick, Fake};

const OWN: &str = "0a1b2c3d4e5f60718293a4b5c6d7e8f9";
const DESCRIBED: &str = "1a1b2c3d4e5f60718293a4b5c6d7e8f9";
const OTHER: &str = "2a1b2c3d4e5f60718293a4b5c6d7e8f9";

fn lively() -> Rules {
    Rules {
        pace_permille: 100,
        life_pace_permille: 100,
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

pub(crate) fn song(id: &str, title: &str, voice: &str, recorded: Option<bool>) -> Value {
    json!({
        "id": id,
        "title": title,
        "style": "warm pop",
        "voice": voice,
        "recorded": recorded,
        "lyrics": "[Verse 1]\nDeniz kenarında\nyaz akşamı\n[Chorus]\nŞarkım sensin",
        "lines": [
            { "startMs": 2_000, "endMs": 5_000, "text": "Deniz kenarında" },
            { "startMs": 5_000, "endMs": 8_000, "text": "yaz akşamı" },
            { "startMs": 12_000, "endMs": 16_000, "text": "Şarkım sensin" }
        ],
        "language": "tr",
        "durationMs": 20_000,
        "bpm": 96,
        "createdAt": 1
    })
}

fn done(sc: &Scene, status: &str) -> Vec<crate::store::ActivityRow> {
    sc.w.activity(sc.world)
        .into_iter()
        .filter(|a| a.name == "karaoke" && a.status == status)
        .collect()
}

fn here(sc: &Scene) -> String {
    sc.w.app.here_note(sc.world).tr.join(" ")
}

#[tokio::test(flavor = "multi_thread")]
async fn karaoke_sings_only_the_engrams_own_songs_says_own_voice_only_for_a_recorded_one_and_robots_listen_then_leave() {
    let sc = scene(lively()).await;
    quiet(&sc).await;
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    let (failed, empty) = sc.fake.world_tool("live", json!({ "activities": [{ "type": "karaoke" }] }), &job).await;
    assert!(
        failed && empty.to_string().contains("şarkı defterinde"),
        "an empty book is said plainly: {empty}"
    );
    sc.fake.add_made("songs", song(OTHER, "Başkasının Şarkısı", "other", None));
    sc.fake.add_made("songs", song(DESCRIBED, "Tarif", "own", Some(false)));
    sc.fake.add_made("songs", song(OWN, "Yaz Akşamı", "own", Some(true)));
    let (failed, unknown) = sc
        .fake
        .world_tool("live", json!({ "activities": [{ "type": "karaoke", "song": "Başkasının Şarkısı" }] }), &job)
        .await;
    assert!(
        failed && unknown.to_string().contains("bu adla"),
        "another voice's song is not in the book: {unknown}"
    );
    let (failed, bad) = sc
        .fake
        .world_tool("live", json!({ "activities": [{ "type": "karaoke", "song": 7 }] }), &job)
        .await;
    assert!(failed, "{bad}");
    let (failed, answer) = sc
        .fake
        .world_tool("live", json!({ "activities": [{ "type": "karaoke", "song": "yaz akşamı" }] }), &job)
        .await;
    assert!(!failed, "{answer}");
    eventually("the engram sings", || {
        here(&sc).contains("kendi bestem “Yaz Akşamı”; onu kendi sesimle söylüyorum")
    })
    .await;
    let seated = {
        let stages = sc.w.app.body.guard();
        let st = stages.get(&sc.world).unwrap();
        assert!(st.life.listeners.len() <= crate::rules::karaoke::LISTENERS_MAX);
        st.life.listeners.iter().all(|(_, p)| p.seat.item == crate::rules::karaoke::BOOTH)
    };
    assert!(seated, "listeners sit only in the booths");
    let view: Value =
        sc.w.http
            .get(sc.w.url(&format!("/api/karaoke/{OWN}")))
            .header("cookie", format!("engram_world={}", sc.cookie))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
    assert_eq!(
        (view["title"].as_str(), view["recorded"].as_bool(), view["estimated"].as_bool()),
        (Some("Yaz Akşamı"), Some(true), Some(false))
    );
    assert_eq!(view["lines"][2]["section"], "Chorus");
    eventually("the song ends", || done(&sc, "done").len() == 1).await;
    let row = &done(&sc, "done")[0];
    let input: Value = serde_json::from_str(&row.input).unwrap();
    assert_eq!(input["song"], OWN, "the log keeps which song was sung");
    eventually("the listeners go home", || {
        sc.w.app.body.guard().get(&sc.world).is_some_and(|st| st.life.listeners.is_empty())
    })
    .await;
    let (failed, answer) = sc
        .fake
        .world_tool("live", json!({ "activities": [{ "type": "karaoke", "song": "Tarif" }] }), &job)
        .await;
    assert!(!failed, "{answer}");
    eventually("the second song is sung", || here(&sc).contains("kendi bestem “Tarif”")).await;
    assert!(
        !here(&sc).contains("kendi sesimle"),
        "a song sung with a described voice never claims the recorded one"
    );
    eventually("the second song ends", || done(&sc, "done").len() == 2).await;
    sc.fake.job_end(&job, "done", "").await.unwrap();
    let next = Fake::job("trigger", owner());
    let told = sc.fake.job_start(&next).await.unwrap()["note"].as_str().unwrap().to_string();
    assert!(told.contains("Karaoke sahnesinde “Yaz Akşamı” şarkımı kendi sesimle söyledim."), "{told}");
    assert!(told.contains("Karaoke sahnesinde “Tarif” şarkımı söyledim."), "{told}");
    sc.fake.job_end(&next, "done", "").await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_song_cut_or_stopped_halfway_is_told_as_cut_and_no_robot_stays() {
    let sc = scene(lively()).await;
    quiet(&sc).await;
    sc.fake.add_made("songs", song(OWN, "Yaz Akşamı", "own", Some(true)));
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    let (failed, answer) = sc.fake.world_tool("live", json!({ "activities": [{ "type": "karaoke" }] }), &job).await;
    assert!(!failed, "{answer}");
    eventually("the engram sings the only song", || here(&sc).contains("“Yaz Akşamı”")).await;
    sc.w.app.life_stopped(sc.world);
    eventually("the song is cut", || done(&sc, "cut").len() == 1).await;
    assert!(sc.w.app.body.guard().get(&sc.world).is_some_and(|st| st.life.listeners.is_empty()));
    sc.fake.job_end(&job, "done", "").await.unwrap();
    let next = Fake::job("trigger", owner());
    let told = sc.fake.job_start(&next).await.unwrap()["note"].as_str().unwrap().to_string();
    assert!(
        told.contains("“Yaz Akşamı”") && !told.contains("Karaoke sahnesinde “Yaz Akşamı” şarkımı kendi sesimle söyledim."),
        "{told}"
    );
    sc.fake.job_end(&next, "done", "").await.unwrap();
}
