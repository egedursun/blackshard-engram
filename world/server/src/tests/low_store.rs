use serde_json::Value;

use super::answered;
use crate::protocol::JobKind;
use crate::rules::Rules;
use crate::store::{self, NewJob};
use crate::testkit::{quick, start_with};

fn rules() -> Rules {
    Rules {
        world_files_bytes: 12,
        hook_job_silent_ms: 60_000,
        ..quick()
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn uploads_stop_at_the_worlds_file_quota() {
    let w = start_with(rules()).await;
    let (fake, c) = w.profile("ev").await;
    let key = fake.key("k1", Some("p1"));
    let (cookie, _) = w.signed_in(c, &key).await;
    let up = |bytes: &'static [u8]| {
        w.http
            .post(w.url("/api/attachments?name=not.txt"))
            .header("cookie", format!("engram_world={cookie}"))
            .header("content-type", "text/plain")
            .body(bytes)
            .send()
    };
    assert_eq!(up(b"12345678").await.unwrap().status(), 201);
    let full = up(b"12345678").await.unwrap();
    assert_eq!(full.status(), 413);
    let body: Value = full.json().await.unwrap();
    assert_eq!(body["error"]["code"], "world_files_full");
    assert!(
        body["error"]["en"].as_str().unwrap().contains("12 B") && body["error"]["tr"].as_str().unwrap().contains("12 B"),
        "{body}"
    );
    assert!(w.logs.all().contains("world_files_full"));
    assert_eq!(up(b"1234").await.unwrap().status(), 201, "what still fits is taken");
}

#[test]
fn the_master_key_file_is_made_whole_or_not_at_all_and_kept_private() {
    let dir = tempfile::tempdir().unwrap();
    let entries = crate::vault::Remembered::new(Nothing);
    let made = crate::vault::master_from_file(&entries, dir.path(), None).unwrap();
    let names: Vec<String> = std::fs::read_dir(dir.path())
        .unwrap()
        .flatten()
        .map(|e| e.file_name().to_string_lossy().to_string())
        .collect();
    assert_eq!(names, vec![crate::rules::MASTER_FILE.to_string()], "no half-written file is left beside it");
    assert_eq!(
        crate::vault::master_from_file(&entries, dir.path(), None).unwrap(),
        made,
        "the key read back is the one made"
    );
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let path = dir.path().join(crate::rules::MASTER_FILE);
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o644)).unwrap();
        assert_eq!(crate::vault::master_from_file(&entries, dir.path(), None).unwrap(), made);
        assert_eq!(
            std::fs::metadata(&path).unwrap().permissions().mode() & 0o777,
            0o600,
            "a readable key file is made private again"
        );
    }
}

struct Nothing;

impl crate::vault::Entries for Nothing {
    fn get(&self, _: &str) -> Result<Option<String>, String> {
        Ok(None)
    }

    fn set(&self, _: &str, _: &str) -> Result<(), String> {
        Ok(())
    }
}

#[test]
fn an_unreadable_packed_text_is_counted_and_shown_on_health() {
    let before = crate::db::unreadable();
    assert_eq!(crate::db::unpack(b"not zstd at all"), "");
    assert!(crate::db::unreadable() > before);
    let counts = crate::metrics::Metrics::default().counts();
    assert!(counts.unreadable_texts > before);
}

#[test]
fn the_database_keeps_one_daily_backup_that_is_replaced_and_counted() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("world.db");
    let conn = crate::db::open(&path).unwrap();
    assert!(crate::db::checked(&conn));
    let daily = crate::db::backup_if_due(&conn, 60_000).unwrap().expect("a first backup");
    assert_eq!(daily.file_name(), crate::db::daily_backup(&path).file_name());
    assert_eq!(
        crate::db::version(&rusqlite::Connection::open(&daily).unwrap()).unwrap(),
        crate::db::MIGRATIONS.last().unwrap().version
    );
    assert!(crate::db::backup_if_due(&conn, 60_000).unwrap().is_none(), "not twice within the day");
    for _ in 0..5 {
        assert!(crate::db::backup_if_due(&conn, 0).unwrap().is_some());
    }
    let names: Vec<String> = std::fs::read_dir(dir.path())
        .unwrap()
        .flatten()
        .map(|e| e.file_name().to_string_lossy().to_string())
        .collect();
    assert_eq!(
        names.iter().filter(|n| n.contains(".bak")).count(),
        1,
        "one daily copy, no leftovers: {names:?}"
    );
    assert!(crate::db::backups(&path).is_empty(), "the migration backups are left alone");
    let kept = std::fs::metadata(&daily).unwrap().len() as i64;
    assert!(crate::db::size(&conn, dir.path()) >= kept, "the copy counts in the database size");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_hook_job_blackshard_went_silent_on_is_closed_and_a_lively_one_is_kept() {
    let w = start_with(rules()).await;
    let (fake, c) = w.profile("ev").await;
    let key = fake.key("k1", Some("p1"));
    let (cookie, world) = w.signed_in(c, &key).await;
    let mut s = w.screen(&cookie).await;
    answered(&mut s, "tanış").await;
    let old = crate::db::now_ms() - 120_000;
    for (id, at) in [("silent", old), ("lively", crate::db::now_ms())] {
        let db = w.app.db();
        store::insert_job(
            &db,
            &NewJob {
                id,
                world_id: world,
                connection_id: c,
                blackshard_job_id: Some(id),
                kind: JobKind::AppChat,
                parent_job: None,
                run_id: None,
                helper_index: None,
                title: None,
                conversation_id: None,
            },
        )
        .unwrap();
        db.execute("UPDATE jobs SET started_at = ?2 WHERE id = ?1", rusqlite::params![id, at]).unwrap();
    }
    assert_eq!(w.app.close_silent_jobs(), 1);
    let status = |id: &str| store::job(&w.app.db(), id).unwrap().unwrap().status;
    assert_eq!((status("silent"), status("lively")), ("error".to_string(), "running".to_string()));
    assert!(w.logs.all().contains("job_silent"));
}

#[tokio::test(flavor = "multi_thread")]
async fn the_start_checks_the_database_and_says_so() {
    let w = start_with(rules()).await;
    let (fake, c) = w.profile("ev").await;
    let key = fake.key("k1", Some("p1"));
    let (cookie, _) = w.signed_in(c, &key).await;
    let mut s = w.screen(&cookie).await;
    answered(&mut s, "tanış").await;
    let checked = w
        .logs
        .all()
        .lines()
        .filter_map(|l| serde_json::from_str::<Value>(l).ok())
        .find(|v| v["event"] == "database_checked")
        .expect("the start checks the database");
    assert_eq!(checked["ok"], 1);
}

#[test]
fn an_event_time_from_the_future_counts_as_now() {
    let now = crate::db::now_ms();
    let ahead = crate::hooks::event_ms(Some("2099-01-01T00:00:00Z"));
    assert!(ahead >= now && ahead < now + 5_000);
    let past = crate::hooks::event_ms(Some("2020-01-01T00:00:00Z"));
    assert_eq!(past, 1_577_836_800_000);
    assert!(crate::hooks::event_ms(Some("yarın")) >= now);
}

#[tokio::test(flavor = "multi_thread")]
async fn the_daily_backup_reads_through_its_own_connection_and_never_holds_the_world_database() {
    let w = start_with(rules()).await;
    let backup = crate::db::daily_backup(&w.app.data_dir.join(crate::rules::DB_FILE));
    let _ = std::fs::remove_file(&backup);
    let held = w.app.db();
    let app = std::sync::Arc::clone(&w.app);
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let _ = tx.send(app.backup_daily());
    });
    let made = rx.recv_timeout(std::time::Duration::from_secs(10));
    drop(held);
    assert_eq!(made, Ok(true), "the backup is written while the world's own connection is busy");
    assert!(backup.exists());
}

#[test]
fn the_world_database_syncs_at_checkpoints_not_at_every_commit() {
    let dir = tempfile::tempdir().unwrap();
    let conn = crate::db::open(&dir.path().join(crate::rules::DB_FILE)).unwrap();
    let mode: String = conn.query_row("PRAGMA journal_mode", [], |r| r.get(0)).unwrap();
    let sync: i64 = conn.query_row("PRAGMA synchronous", [], |r| r.get(0)).unwrap();
    assert_eq!((mode.as_str(), sync), ("wal", 1), "WAL with synchronous = {}", crate::db::WAL_SYNCHRONOUS);
}
