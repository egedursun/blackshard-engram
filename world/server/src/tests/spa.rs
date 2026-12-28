use serde_json::json;

use super::body::{owner, scene, Scene};
use crate::rules::{spa, Rules};
use crate::testkit::{eventually, quick, Fake};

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

fn here(sc: &Scene) -> (String, String) {
    let n = sc.w.app.here_note(sc.world);
    (n.tr.join(" "), n.en.join(" "))
}

#[test]
fn each_spa_pastime_has_one_place_so_the_live_call_needs_only_its_name() {
    for name in spa::KINDS {
        assert!(crate::life::places(name).is_empty(), "{name} offers a place choice");
        let spots = crate::life::spots_of(name, None);
        assert!(!spots.is_empty() && spots.iter().all(|c| c.room == spa::ROOM), "{name}");
    }
    let chair = crate::life::spots_of(spa::MASSAGE, Some(spa::CHAIR));
    assert!(chair.iter().all(|c| c.item == spa::CHAIR_SEAT && c.room == spa::ROOM));
}

#[tokio::test(flavor = "multi_thread")]
async fn swimming_sauna_jacuzzi_and_massage_asked_by_name_happen_in_the_spa_and_the_facts_say_so() {
    let sc = scene(lively()).await;
    quiet(&sc).await;
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    for (kind, tr, en) in [
        (spa::SWIM, "spa merkezinde havuzda yüzüyorum", "swimming in the pool in the spa center"),
        (spa::SAUNA, "spa merkezinde saunadayım", "in the sauna in the spa center"),
        (spa::JACUZZI, "spa merkezinde jakuzideyim", "in the jacuzzi in the spa center"),
        (
            spa::MASSAGE,
            "spa merkezinde masaj masasındayım; bir robot bana masaj yapıyor",
            "on the massage table in the spa center; a robot is giving me a massage",
        ),
    ] {
        let (failed, answer) = sc.fake.world_tool("live", json!({ "activities": [{ "type": kind }], "now": true }), &job).await;
        assert!(!failed, "{kind}: {answer}");
        let mut last = String::new();
        for _ in 0..400 {
            let (t, e) = here(&sc);
            if t.contains(tr) && e.contains(en) {
                last.clear();
                break;
            }
            last = t;
            tokio::time::sleep(std::time::Duration::from_millis(50)).await;
        }
        assert!(last.is_empty(), "{kind}: {last}");
        let row = sc.w.activity(sc.world).into_iter().find(|a| a.name == kind && a.status == "running");
        assert!(row.is_some(), "{kind} is logged as running");
        sc.w.app.life_stopped(sc.world);
        eventually("cut", || sc.w.activity(sc.world).iter().any(|a| a.name == kind && a.status == "cut")).await;
        eventually("no robot stays", || {
            sc.w.app.body.guard().get(&sc.world).is_some_and(|st| st.life.opponent.is_none())
        })
        .await;
    }
    sc.fake.job_end(&job, "done", "").await.unwrap();
}
