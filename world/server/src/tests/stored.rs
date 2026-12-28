use super::body::scene;
use crate::body::life::LifeWrite;
use crate::needs::COUNT;
use crate::testkit::quick;

fn failures(sc: &super::body::Scene, site: &str) -> i64 {
    sc.w.app.metrics.counts().store_failures.get(site).copied().unwrap_or(0)
}

fn stored_needs(sc: &super::body::Scene) -> i64 {
    sc.w.app
        .db()
        .query_row("SELECT count(*) FROM needs WHERE world_id = ?1 AND updated_at = 424242", [sc.world], |r| {
            r.get(0)
        })
        .unwrap()
}

#[tokio::test(flavor = "multi_thread")]
async fn a_store_write_that_fails_is_logged_by_site_and_counted_on_health_without_its_content() {
    let sc = scene(quick()).await;
    sc.w.app.db().execute_batch("PRAGMA query_only = 1").unwrap();
    sc.w.app.life_told(
        sc.world,
        &crate::note::Told {
            activities: vec![1],
            leftovers: vec![2],
        },
    );
    sc.w.app.db().execute_batch("PRAGMA query_only = 0").unwrap();
    assert_eq!(failures(&sc, "life_told"), 2, "both marks failed and both are counted");
    let logs = sc.w.logs.all();
    assert!(logs.contains(r#""event":"store_failed""#) && logs.contains(r#""site":"life_told""#), "{logs}");
    assert!(!logs.contains("readonly"), "the database error text is not logged");
}

#[tokio::test(flavor = "multi_thread")]
async fn life_writes_are_all_or_nothing_and_a_failed_batch_is_counted() {
    let sc = scene(quick()).await;
    let before = failures(&sc, "life_write");
    let writes = vec![
        LifeWrite::Needs {
            values: [0.5; COUNT],
            at: 424_242,
            frozen: 0,
        },
        LifeWrite::Leftover {
            id: 987_654_321,
            reason: "cut",
        },
    ];
    sc.w.app.life_apply(sc.world, writes);
    assert_eq!(stored_needs(&sc), 0, "the needs written before the failing leftover are rolled back");
    assert_eq!(failures(&sc, "life_write"), before + 1);
    sc.w.app.life_apply(
        sc.world,
        vec![LifeWrite::Needs {
            values: [0.5; COUNT],
            at: 424_242,
            frozen: 0,
        }],
    );
    assert_eq!(stored_needs(&sc), COUNT as i64, "a good batch is stored whole");
    assert_eq!(failures(&sc, "life_write"), before + 1);
}
