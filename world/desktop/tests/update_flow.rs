mod common;

use std::io::{Error as IoError, ErrorKind};
use std::path::{Path, PathBuf};

use common::{place, start};
use engram_world_desktop::server::{storage, Failure};
use engram_world_desktop::shell::{failure_event, failure_line, failure_shows_logs};
use engram_world_desktop::updater::{trouble, Trouble};
use engram_world_desktop::words::Lang;
use engram_world_server::db::{self, DbError, MIGRATIONS};
use engram_world_server::rules::DB_FILE;
use tauri_plugin_updater::Error as PluginError;

const RAW: &str = "os error 28 at /private/raw";

fn other(lang: Lang) -> &'static [&'static str] {
    match lang {
        Lang::Tr => &["The ", "This ", " could", " can't"],
        Lang::En => &["Bu ", "Engram World'ü", "veritabanı", " yok"],
    }
}

fn one_language(lang: Lang, text: &str) {
    for word in other(lang) {
        assert!(!text.contains(word), "{lang:?} text carries {word:?}: {text}");
    }
    assert!(!text.contains('{') && !text.contains(RAW), "{text}");
}

#[test]
fn a_full_disk_during_an_update_is_named_and_told_in_both_languages() {
    assert_eq!(trouble(&PluginError::Io(IoError::from(ErrorKind::StorageFull))), Trouble::Disk);
    assert_eq!(
        trouble(&PluginError::Io(IoError::from_raw_os_error(if cfg!(windows) { 112 } else { 28 }))),
        Trouble::Disk
    );
    assert_eq!(trouble(&PluginError::Io(IoError::from(ErrorKind::PermissionDenied))), Trouble::Install);
    for lang in [Lang::Tr, Lang::En] {
        let said = lang.update_failed(Trouble::Disk);
        one_language(lang, &said);
        assert_ne!(lang.trouble(Trouble::Disk), lang.trouble(Trouble::Install));
    }
    assert_ne!(Lang::Tr.trouble(Trouble::Disk), Lang::En.trouble(Trouble::Disk));
}

#[test]
fn the_offer_says_a_version_is_out_and_shows_its_notes_before_anything_is_downloaded() {
    for lang in [Lang::Tr, Lang::En] {
        one_language(lang, lang.update_title());
        let body = lang.update_body("1.2.3", "1.2.2", Some("**Faster** rooms"));
        assert!(
            body.contains("1.2.3") && body.contains("1.2.2") && body.contains("Faster rooms") && !body.contains("**"),
            "{body}"
        );
        assert!(!lang.update_body("1.2.3", "1.2.2", Some("  ")).contains("\n\n"));
        assert!(!lang.update_body("1.2.3", "1.2.2", None).contains("\n\n"));
    }
    assert!(
        !Lang::En.update_title().contains("ready") && !Lang::Tr.update_title().contains("hazır"),
        "nothing is ready before the download"
    );
}

fn refused(dir: &Path) -> Failure {
    start(&place(dir, 0, None)).err().expect("the server refuses to start")
}

#[test]
fn a_data_folder_from_a_newer_world_is_refused_and_left_alone() {
    let dir = tempfile::tempdir().unwrap();
    let latest = MIGRATIONS.last().unwrap().version;
    db::open(&dir.path().join(DB_FILE))
        .unwrap()
        .execute_batch(&format!("PRAGMA user_version = {}", latest + 2))
        .unwrap();
    let failure = refused(dir.path());
    assert_eq!(
        failure,
        Failure::Newer {
            found: latest + 2,
            known: latest
        }
    );
    let conn = rusqlite::Connection::open(dir.path().join(DB_FILE)).unwrap();
    assert_eq!(db::version(&conn).unwrap(), latest + 2, "the newer data is untouched");
    assert!(db::backups(&dir.path().join(DB_FILE)).is_empty());
}

#[test]
fn a_damaged_or_unwritable_data_folder_says_what_to_do() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join(DB_FILE), vec![7u8; 8192]).unwrap();
    let damaged = refused(dir.path());
    assert_eq!(damaged, Failure::Damaged(dir.path().to_path_buf()));
    assert_eq!(failure_event(&damaged), "start_failed_data_damaged");
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let parent = tempfile::tempdir().unwrap();
        std::fs::set_permissions(parent.path(), std::fs::Permissions::from_mode(0o500)).unwrap();
        let data = parent.path().join("engram-world");
        let denied = refused(&data);
        std::fs::set_permissions(parent.path(), std::fs::Permissions::from_mode(0o700)).unwrap();
        assert_eq!(denied, Failure::Denied(data.clone()));
        for lang in [Lang::Tr, Lang::En] {
            let said = lang.failure(&denied);
            one_language(lang, &said);
            assert!(said.contains(&data.display().to_string()), "{said}");
            assert_ne!(lang.headline(&denied), "Engram World");
        }
    }
    for lang in [Lang::Tr, Lang::En] {
        let said = lang.failure(&damaged);
        one_language(lang, &said);
        assert!(
            said.contains("world.db.daily.bak") && said.contains(&dir.path().display().to_string()),
            "{said}"
        );
        assert_ne!(lang.headline(&damaged), lang.headline(&Failure::Storage(String::new())));
    }
}

#[test]
fn storage_errors_are_named_and_raw_details_go_to_the_log_only() {
    let data = PathBuf::from("/data/engram-world");
    assert_eq!(storage(&DbError::Io(IoError::from(ErrorKind::StorageFull)), &data), Failure::DiskFull);
    assert_eq!(
        storage(&DbError::Io(IoError::from(ErrorKind::ReadOnlyFilesystem)), &data),
        Failure::Denied(data.clone())
    );
    assert_eq!(storage(&DbError::Newer { found: 9, known: 8 }, &data), Failure::Newer { found: 9, known: 8 });
    let full = rusqlite::Error::SqliteFailure(rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_FULL), None);
    assert_eq!(storage(&DbError::Sql(full), &data), Failure::DiskFull);
    let io = rusqlite::Error::SqliteFailure(rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_IOERR), Some(RAW.into()));
    let other = storage(&DbError::Sql(io), &data);
    assert!(matches!(other, Failure::Storage(ref detail) if detail.contains(RAW)));
    assert!(failure_line(&other).contains(RAW), "the detail is kept for the log");
    assert!(failure_shows_logs(&other));
    for failure in [Failure::DiskFull, Failure::Denied(data.clone()), Failure::Damaged(data.clone())] {
        assert!(!failure_shows_logs(&failure), "the dialog already says what to do");
        for lang in [Lang::Tr, Lang::En] {
            one_language(lang, &lang.failure(&failure));
        }
    }
    for lang in [Lang::Tr, Lang::En] {
        one_language(lang, &lang.failure(&other));
    }
}
