use std::collections::BTreeSet;

use serde_json::{json, Value};

use super::body::{owner, scene, Scene};
use crate::layout::house;
use crate::life;
use crate::rules::{Rules, PLACE_KEY, RULES};
use crate::testkit::{eventually, quick, Fake};
use crate::text::Lang;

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

async fn drained(sc: &mut Scene) {
    while sc
        .s
        .next_before(tokio::time::Instant::now() + std::time::Duration::from_millis(5))
        .await
        .is_some()
    {}
    sc.s.seen.clear();
}

async fn done_at(sc: &mut Scene, job: &mut Value, kind: &str, place: &str) -> (String, Value) {
    let ran = |a: &crate::store::ActivityRow| a.name == kind && (a.status == "done" || a.status == "cut");
    let before = sc.w.activity(sc.world).iter().filter(|a| ran(a)).count();
    // A kind with a length of its own (sleep, now that it has places: the bed and the camp's tents) is asked for its
    // shortest, so the call can be followed to its end.
    let mut activity = json!({ "type": kind, PLACE_KEY: place });
    if let Some((least, _)) = life::minutes_range(kind, &RULES) {
        activity["minutes"] = json!(least);
    }
    let (failed, answer) = sc.fake.world_tool("live", json!({ "activities": [activity], "now": true }), job).await;
    assert!(!failed, "{kind} at {place}: {answer}");
    // Sleep waits for the job that asked for it to end (the house's rule): the job ends, and the next call comes
    // from a new one.
    if answer["activities"][0]["starts_after_this_job"] == json!(true) {
        sc.fake.job_end(job, "done", "ok").await.unwrap();
        *job = Fake::job("trigger", owner());
        sc.fake.job_start(job).await.unwrap();
    }
    eventually(&format!("{kind} at {place} to run"), || {
        sc.w.activity(sc.world).iter().filter(|a| ran(a)).count() > before
    })
    .await;
    drained(sc).await;
    let row = sc.w.activity(sc.world).into_iter().rfind(|a| ran(a)).unwrap();
    (row.item.unwrap_or_default(), serde_json::from_str(&row.input).unwrap_or_default())
}

fn offered() -> Vec<String> {
    let tools = crate::living::tools(&RULES, Lang::Tr);
    let live = tools.iter().find(|t| t.name == crate::living::LIVE).unwrap();
    live.input_schema["properties"]["activities"]["items"]["properties"][PLACE_KEY]["enum"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|v| v.as_str().map(str::to_string))
        .collect()
}

#[test]
fn every_kind_with_more_than_one_spot_offers_places_that_name_every_spot_and_the_schema_names_them_plainly() {
    let offered = offered();
    let mut many = Vec::new();
    for k in life::kinds() {
        let spots = life::spots_of(k.name, None);
        let pairs: BTreeSet<(&str, &str)> = spots.iter().map(|c| (c.item.as_str(), c.room.as_str())).collect();
        let places = life::places(k.name);
        if pairs.len() < 2 {
            assert!(places.is_empty(), "{}: one place, yet it offers {places:?}", k.name);
            continue;
        }
        many.push(k.name);
        for c in &spots {
            assert!(
                places.iter().any(|p| *p == c.item || *p == c.room),
                "{}: no place names the spot {} ({} in {})",
                k.name,
                c.id,
                c.item,
                c.room
            );
        }
        for p in &places {
            assert!(offered.iter().any(|o| o == p), "{}: the live schema does not offer the place {p}", k.name);
            for lang in [Lang::Tr, Lang::En] {
                let hint = crate::text::place_hint(lang);
                assert!(
                    hint.contains(&format!("{p} (")),
                    "{}: the {lang:?} place hint does not name {p}: {hint}",
                    k.name
                );
            }
        }
    }
    assert!(many.contains(&life::MUSIC), "{many:?}");
    let all: BTreeSet<&str> = many.iter().flat_map(|k| life::places(k)).collect();
    assert_eq!(
        offered.iter().map(String::as_str).collect::<BTreeSet<_>>(),
        all,
        "the schema offers exactly the places of these kinds"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_live_call_naming_each_place_of_a_kind_with_many_spots_lands_there_and_an_unknown_place_is_refused() {
    let mut sc = scene(lively()).await;
    quiet(&sc).await;
    let mut job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    for k in life::kinds() {
        for place in life::places(k.name) {
            let (item, input) = done_at(&mut sc, &mut job, k.name, place).await;
            let there: Vec<&str> = life::at_place(k.name, None, place).iter().map(|c| c.item.as_str()).collect();
            assert!(there.contains(&item.as_str()), "{} asked at {place} happened at {item}", k.name);
            assert!(
                house().copies_of(&item).any(|c| c.item == place || c.room == place),
                "{} at {place}: {item}",
                k.name
            );
            assert_eq!(input[PLACE_KEY], item, "{} at {place}: the log keeps the item", k.name);
        }
        let mine = life::places(k.name);
        if !mine.is_empty() {
            let others: Vec<&str> = life::all_places().into_iter().filter(|p| !mine.contains(p)).collect();
            for wrong in std::iter::once("kitchen").chain(others.into_iter().take(1)) {
                let (failed, answer) = sc
                    .fake
                    .world_tool("live", json!({ "activities": [{ "type": k.name, PLACE_KEY: wrong }] }), &job)
                    .await;
                assert!(failed, "{} at {wrong} is refused: {answer}", k.name);
            }
        }
    }
    sc.fake.job_end(&job, "done", "").await.unwrap();
}

