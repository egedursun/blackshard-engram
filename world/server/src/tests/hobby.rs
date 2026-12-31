use std::time::Duration;

use serde_json::{json, Value};

use super::answered;
use super::body::{owner, scene, Scene};
use crate::hobby::Made;
use crate::rules::hobby::{HOBBIES, POTTERY_SHELF};
use crate::rules::Rules;
use crate::testkit::{eventually, quick, start_on, Fake};

fn lively() -> Rules {
    Rules {
        pace_permille: 1,
        life_pace_permille: 1,
        life_tick_ms: 20,
        ..quick()
    }
}

async fn quiet(w: &crate::testkit::TestWorld, cookie: &str) {
    let answer = w
        .http
        .patch(w.url("/api/settings"))
        .header("cookie", format!("engram_world={cookie}"))
        .json(&json!({ "leisure": false, "forced_below": 0 }))
        .send()
        .await
        .unwrap();
    assert_eq!(answer.status(), 200);
}

fn done_rows(sc: &Scene, kind: &str) -> Vec<(String, Option<String>)> {
    let db = sc.w.app.db();
    let mut stmt = db
        .prepare("SELECT status, shown FROM life_activities WHERE world_id = ?1 AND type = ?2 ORDER BY id")
        .unwrap();
    stmt.query_map(rusqlite::params![sc.world, kind], |r| Ok((r.get(0)?, r.get(1)?)))
        .unwrap()
        .map(Result::unwrap)
        .collect()
}

fn works_on(w: &crate::testkit::TestWorld, world: i64) -> Vec<(String, i64, String)> {
    let db = w.app.db();
    let mut stmt = db
        .prepare("SELECT display, slot, work FROM hobby_works WHERE world_id = ?1 ORDER BY display, slot")
        .unwrap();
    stmt.query_map([world], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
        .unwrap()
        .map(Result::unwrap)
        .collect()
}

async fn hobby(sc: &mut Scene, name: &str, extra: Value) -> Value {
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    let mut item = json!({ "type": name, "minutes": 5 });
    if let (Some(o), Some(e)) = (item.as_object_mut(), extra.as_object()) {
        o.extend(e.clone());
    }
    let (failed, answer) = sc.fake.world_tool("live", json!({ "activities": [item], "now": true }), &job).await;
    assert!(!failed, "{name}: {answer}");
    sc.fake.job_end(&job, "done", "").await.unwrap();
    let id = answer["activities"][0]["id"].clone();
    sc.s.until(name, |v| {
        v["event"]["type"] == "activity_state" && v["event"]["activity_id"] == id && v["event"]["status"] == "done"
    })
    .await;
    answer
}

#[tokio::test(flavor = "multi_thread")]
async fn every_hobby_runs_through_the_live_tool_is_logged_and_a_finished_work_reaches_the_display_the_screen_and_the_facts() {
    let mut sc = scene(lively()).await;
    quiet(&sc.w, &sc.cookie).await;
    for h in &HOBBIES {
        let extra = match h.works.last() {
            Some(w) => json!({ "work": w }),
            None => json!({}),
        };
        let from = sc.s.mark();
        let answer = hobby(&mut sc, h.id, extra).await;
        assert_eq!(answer["activities"][0]["type"], h.id);
        assert_eq!(answer["activities"][0]["affects"], "none", "{}", h.id);
        let rows = done_rows(&sc, h.id);
        assert_eq!(rows.last().map(|r| r.0.as_str()), Some("done"), "{}", h.id);
        let job = Fake::job("trigger", owner());
        let note = sc.fake.job_start(&job).await.unwrap()["note"].as_str().unwrap().to_string();
        sc.fake.job_end(&job, "done", "").await.unwrap();
        match h.display {
            Some(d) => {
                let made = Made::parse(rows.last().unwrap().1.as_deref().unwrap()).unwrap();
                assert_eq!(made.work, *h.works.last().unwrap(), "the named work is made");
                assert_eq!(made.display.as_deref(), Some(d));
                assert!(works_on(&sc.w, sc.world).iter().any(|(on, _, w)| on == d && *w == made.work), "{}", h.id);
                let told = crate::hobby::told(&made);
                assert!(note.contains(&told[0].0), "{}: {note}", h.id);
                let seen =
                    sc.s.until_from(from, "the work on the screen", |v| {
                        v["event"]["type"] == "hobby"
                            && v["event"]["works"]
                                .as_array()
                                .is_some_and(|l| l.iter().any(|w| w["hobby"] == h.id && w["display"] == d))
                    })
                    .await;
                assert!(seen["event"]["making"].is_null());
            }
            None => {
                let past = crate::text::phrase_of(h.id).unwrap().past.0;
                assert!(note.to_lowercase().contains(past), "{}: {note}", h.id);
            }
        }
    }
    let logged: Vec<String> =
        sc.w.activity(sc.world)
            .into_iter()
            .filter(|a| crate::life::is_leisure(&a.name))
            .map(|a| a.name)
            .collect();
    for h in &HOBBIES {
        assert!(logged.iter().any(|l| l == h.id), "{} is in the activity log", h.id);
    }
    let job = Fake::job("trigger", owner());
    let (failed, _) = sc
        .fake
        .world_tool("live", json!({ "activities": [{ "type": "pottery", "work": "crane" }] }), &job)
        .await;
    assert!(failed, "a work of another hobby is refused");
    let (failed, _) = sc
        .fake
        .world_tool("live", json!({ "activities": [{ "type": "yoga", "minutes": 16 }] }), &job)
        .await;
    assert!(failed, "a hobby lasts at most fifteen minutes");
}

fn runtime() -> tokio::runtime::Runtime {
    tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().unwrap()
}

#[tokio::test(flavor = "multi_thread")]
async fn the_works_on_the_displays_survive_a_restart_with_the_oldest_replaced_and_reach_the_snapshot() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("world.db");
    let first = runtime();
    let w = start_on(lively(), path.clone(), &first).await;
    let fake = Fake::start().await;
    let (c, token) = w.app.add_connection("ev", &fake.base_url).unwrap();
    fake.connect(&w.mcp(), &token).await.unwrap();
    let key = fake.key("k1", Some("p1"));
    let (cookie, world) = w.signed_in(c, &key).await;
    let mut s = w.screen(&cookie).await;
    answered(&mut s, "tanış").await;
    eventually("the person is learned", || w.world(world).unwrap().person_id.as_deref() == Some("p1")).await;
    super::body::no_job_running(&w, world, &mut s).await;
    quiet(&w, &cookie).await;
    let mut sc = Scene { w, fake, c, world, cookie, s };
    for k in 0..9 {
        let work = if k == 0 { "vase" } else { "bowl" };
        hobby(&mut sc, "pottery", json!({ "work": work })).await;
    }
    eventually("the ninth pot is saved", || works_on(&sc.w, sc.world).len() == 8).await;
    let before = works_on(&sc.w, sc.world);
    assert!(
        before.iter().all(|(d, _, w)| d == POTTERY_SHELF && w == "bowl"),
        "the first vase made room: {before:?}"
    );
    let Scene { w, fake, c, world, .. } = sc;
    tokio::task::spawn_blocking(move || first.shutdown_timeout(Duration::from_millis(100)))
        .await
        .unwrap();
    drop(w);
    let second = runtime();
    let w = start_on(lively(), path.clone(), &second).await;
    assert_eq!(works_on(&w, world), before);
    fake.connect(&w.mcp(), &token).await.unwrap();
    let (cookie, again) = w.signed_in(c, &key).await;
    assert_eq!(again, world);
    let mut s = w.screen(&cookie).await;
    let snap = s.until("the snapshot", |v| v["event"]["type"] == "snapshot").await;
    let shelf = snap["event"]["hobby"]["works"].as_array().unwrap();
    assert_eq!(shelf.len(), 8);
    assert!(shelf.iter().all(|x| x["display"] == POTTERY_SHELF && x["work"] == "bowl"));
    second.shutdown_background();
}
