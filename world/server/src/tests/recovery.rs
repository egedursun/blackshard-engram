use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use super::body::scene;
use crate::app::{lock, Session};
use crate::rules::{Rules, TASK_CHAT, TASK_LIFE};
use crate::testkit::{eventually, quick, start};

fn lively() -> Rules {
    Rules {
        pace_permille: 10,
        life_pace_permille: 10,
        life_tick_ms: 20,
        ..quick()
    }
}

fn panics(w: &crate::testkit::TestWorld, task: &str) -> i64 {
    w.app.metrics.counts().panics.get(task).copied().unwrap_or(0)
}

#[tokio::test(flavor = "multi_thread")]
async fn a_step_that_panics_is_counted_and_logged_by_task_and_the_next_step_still_runs() {
    let w = start().await;
    let before = panics(&w, TASK_LIFE);
    assert_eq!(w.app.steady(TASK_LIFE, || -> u8 { panic!("a broken step") }), None);
    assert_eq!(w.app.steady(TASK_LIFE, || 7), Some(7));
    assert_eq!(panics(&w, TASK_LIFE), before + 1);
    assert!(w.logs.all().contains(r#""event":"task_panicked""#) && w.logs.all().contains(r#""task":"life_clock""#));
    assert!(!w.logs.all().contains("a broken step"), "the panic text is not logged");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_task_that_panics_runs_its_cleanup_and_is_counted() {
    let w = start().await;
    let cleaned = Arc::new(AtomicBool::new(false));
    let seen = Arc::clone(&cleaned);
    crate::app::spawn_kept(&w.app, TASK_CHAT, async { panic!("a broken answer") }, move |_| {
        seen.store(true, Ordering::SeqCst)
    });
    eventually("the cleanup runs", || cleaned.load(Ordering::SeqCst)).await;
    assert_eq!(panics(&w, TASK_CHAT), 1);
    let clean = Arc::new(AtomicBool::new(false));
    let fine = Arc::clone(&clean);
    crate::app::spawn_kept(&w.app, TASK_CHAT, async {}, move |_| fine.store(true, Ordering::SeqCst));
    tokio::time::sleep(Duration::from_millis(50)).await;
    assert!(!clean.load(Ordering::SeqCst), "a task that ends well runs no cleanup");
    assert_eq!(panics(&w, TASK_CHAT), 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn the_life_clock_keeps_ticking_after_its_ticks_panic_and_a_need_below_the_floor_still_forces_its_activity() {
    let mut sc = scene(lively()).await;
    *lock(&sc.w.app.fail_ticks) = Some((TASK_LIFE, 3));
    eventually("three ticks panic", || panics(&sc.w, TASK_LIFE) >= 3).await;
    sc.w.app.set_need(sc.world, "thirst", 1.0);
    let drink =
        sc.s.until("the forced drink", |v| {
            v["event"]["type"] == "activity_state" && v["event"]["activity"] == "drink"
        })
        .await;
    assert_eq!(drink["event"]["forced"], true);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_tick_that_refreshes_the_tv_news_never_takes_the_stages_while_it_holds_the_database() {
    let sc = scene(lively()).await;
    for _ in 0..3 {
        sc.w.app.life_tick_world(sc.world);
    }
    assert_eq!(panics(&sc.w, TASK_LIFE), 0, "no tick broke the lock order");
}

#[test]
#[should_panic(expected = "the stages lock is taken while the database lock is held")]
fn taking_the_stages_while_holding_the_database_is_caught() {
    let conn = crate::db::open(&tempfile::tempdir().unwrap().path().join("w.db")).unwrap();
    let app = crate::app::App::new(conn, &crate::vault::Memory::fresh(), quick(), Arc::new(crate::log::Memory::default())).unwrap();
    let _db = app.db();
    let _stages = app.body.guard();
}

#[tokio::test(flavor = "multi_thread")]
async fn logins_and_session_pruning_at_once_never_deadlock_and_never_drop_a_fresh_login() {
    let w = start().await;
    let app = Arc::clone(&w.app);
    let (done, finished) = std::sync::mpsc::channel();
    for n in 0..8 {
        let app = Arc::clone(&app);
        let done = done.clone();
        std::thread::spawn(move || {
            let mut lost = 0;
            for _ in 0..500 {
                let token = app.new_session(Session {
                    world_id: n,
                    key_row: n,
                    connection_id: n,
                });
                app.prune_sessions();
                if app.session(&token).is_none() {
                    lost += 1;
                }
            }
            let _ = done.send(lost);
        });
    }
    drop(done);
    let lost: Vec<i32> = (0..8)
        .map(|_| finished.recv_timeout(Duration::from_secs(120)).expect("a login deadlocked"))
        .collect();
    assert!(lost.iter().all(|l| *l == 0), "fresh logins were dropped: {lost:?}");
}
