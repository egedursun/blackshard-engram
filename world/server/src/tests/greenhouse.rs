use serde_json::{json, Value};

use super::body::{owner, scene, Scene};
use crate::greenhouse::{Outcome, Tended};
use crate::rules::greenhouse::{self as rules, KINDS, PLANTS};
use crate::rules::Rules;
use crate::testkit::{quick, Fake};
use crate::text::{text, Code};

fn lively() -> Rules {
    Rules {
        pace_permille: 1,
        life_pace_permille: 1,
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

fn row(sc: &Scene, id: &Value) -> (String, Option<String>, Option<String>, String) {
    let db = sc.w.app.db();
    db.query_row(
        "SELECT status, variant, shown, input FROM life_activities WHERE id = ?1",
        [id.as_i64().unwrap()],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
    )
    .unwrap()
}

async fn live(sc: &mut Scene, item: Value) -> (bool, Value) {
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    let (failed, answer) = sc.fake.world_tool("live", json!({ "activities": [item], "now": true }), &job).await;
    if !failed {
        let id = answer["activities"][0]["id"].clone();
        sc.s.until("the session to end", |v| {
            v["event"]["type"] == "activity_state" && v["event"]["activity_id"] == id && v["event"]["status"] == "done"
        })
        .await;
    }
    sc.fake.job_end(&job, "done", "").await.unwrap();
    (failed, answer)
}

async fn note(sc: &Scene) -> String {
    let job = Fake::job("trigger", owner());
    let note = sc.fake.job_start(&job).await.unwrap()["note"].as_str().unwrap().to_string();
    sc.fake.job_end(&job, "done", "").await.unwrap();
    note
}

fn stage_of(view: &Value, plant: &str) -> Option<u64> {
    view["plants"].as_array()?.iter().find(|p| p["id"] == plant)?["stage"].as_u64()
}

#[tokio::test(flavor = "multi_thread")]
async fn every_gardening_pastime_runs_through_the_live_tool_on_the_named_plant_and_the_change_reaches_the_screen_the_store_and_the_facts() {
    let mut sc = scene(lively()).await;
    quiet(&sc).await;
    let first = sc.s.seen_or_until("the first snapshot", |v| v["event"]["type"] == "snapshot").await;
    for p in &PLANTS {
        assert_eq!(stage_of(&first["event"]["greenhouse"], p.id), Some(u64::from(p.default_stage)), "{}", p.id);
    }
    for kind in KINDS {
        let plant = PLANTS.iter().rev().find(|p| rules::accepts(kind, p)).unwrap();
        let tending = sc.s.mark();
        let (failed, answer) = live(&mut sc, json!({ "type": kind, "plant": plant.tr.name, "minutes": 5 })).await;
        assert!(!failed, "{kind}: {answer}");
        assert_eq!(answer["activities"][0]["affects"], "none", "{kind}");
        let (status, variant, shown, input) = row(&sc, &answer["activities"][0]["id"]);
        assert_eq!((status.as_str(), variant.as_deref()), ("done", Some(plant.id)), "{kind}");
        let input: Value = serde_json::from_str(&input).unwrap();
        assert_eq!(input[rules::PLANT_KEY], plant.id, "{kind}: the log keeps the plant");
        let tended = Tended::parse(shown.as_deref().unwrap()).unwrap();
        assert_eq!(tended.plant, plant.id);
        let seen =
            sc.s.until_from(tending, "the garden on the screen", |v| {
                v["event"]["type"] == "greenhouse" && stage_of(&v["event"], plant.id) == Some(u64::from(tended.to))
            })
            .await;
        let stored = crate::greenhouse::load(&sc.w.app.db(), sc.world, crate::db::now_ms()).unwrap();
        assert_eq!(stored.plant(plant.id).map(|p| p.stage), Some(tended.to), "{kind}: the store keeps the stage");
        assert_eq!(serde_json::to_value(stored.view()).unwrap()["basket"], seen["event"]["basket"]);
        let said = note(&sc).await;
        let told = crate::greenhouse::told_lines(kind, &tended);
        assert!(said.contains(&told[0].0), "{kind}: {said}");
    }
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    for bad in [json!({ "type": "sow", "plant": "gul" }), json!({ "type": "water_plants", "plant": "palmiye" })] {
        let (failed, answer) = sc.fake.world_tool("live", json!({ "activities": [bad.clone()] }), &job).await;
        assert!(failed, "{bad}: {answer}");
    }
    sc.fake.job_end(&job, "done", "").await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn produce_is_a_snack_only_while_it_is_in_the_kitchen_basket_and_eating_it_is_told_and_takes_it_out() {
    let mut sc = scene(lively()).await;
    quiet(&sc).await;
    let refused = text(Code::LiveNotInBasket);
    let (failed, answer) = live(&mut sc, json!({ "type": "snack", "snack": "greenhouse_strawberry" })).await;
    assert!(
        failed
            && answer
                .as_str()
                .is_some_and(|a| a.contains(refused.en.as_str()) || a.contains(refused.tr.as_str())),
        "{answer}"
    );
    let (failed, _) = live(&mut sc, json!({ "type": "water_plants", "plant": "cilek", "minutes": 5 })).await;
    assert!(!failed);
    let (failed, answer) = live(&mut sc, json!({ "type": "harvest", "plant": "cilek", "minutes": 5 })).await;
    assert!(!failed, "{answer}");
    let (_, _, shown, _) = row(&sc, &answer["activities"][0]["id"]);
    assert_eq!(Tended::parse(shown.as_deref().unwrap()).map(|t| t.outcome), Some(Outcome::Picked));
    let said = note(&sc).await;
    assert!(said.contains("Mutfaktaki sepette seradan topladığım ürünler var: 1 çilek."), "{said}");
    let from = sc.s.mark();
    let (failed, answer) = live(&mut sc, json!({ "type": "snack", "snack": "greenhouse_strawberry" })).await;
    assert!(!failed, "{answer}");
    let (status, variant, _, _) = row(&sc, &answer["activities"][0]["id"]);
    assert_eq!((status.as_str(), variant.as_deref()), ("done", Some("greenhouse_strawberry")));
    sc.s.until_from(from, "the basket empty on the screen", |v| {
        v["event"]["type"] == "greenhouse" && v["event"]["basket"].as_array().is_some_and(|b| b.is_empty())
    })
    .await;
    assert!(crate::greenhouse::load(&sc.w.app.db(), sc.world, crate::db::now_ms())
        .unwrap()
        .basket
        .is_empty());
    let said = note(&sc).await;
    assert!(said.contains("Seradan topladığım çileği yedim."), "{said}");
    assert!(!said.contains("Mutfaktaki sepette"), "{said}");
    let (failed, _) = live(&mut sc, json!({ "type": "snack", "snack": "greenhouse_strawberry" })).await;
    assert!(failed, "the basket is empty again");
}
