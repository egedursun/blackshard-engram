mod common;

use std::io::{Error as IoError, ErrorKind};
use std::path::{Path, PathBuf};

use common::{place, start};
use engram_world_desktop::server::{storage, Failure};
use engram_world_desktop::shell::{failure_detail, failure_event};
use engram_world_desktop::updater::{classify, io_failure, UpdateFailure};
use engram_world_desktop::words::Lang;
use engram_world_server::db::{self, DbError, MIGRATIONS};
use engram_world_server::rules::DB_FILE;
use tauri_plugin_updater::Error as PluginError;

const RAW: &str = "os error 28 at /private/raw";

fn source(name: &str) -> String {
    std::fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join(name)).unwrap()
}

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
fn every_update_failure_is_told_in_words_in_both_languages() {
    for lang in [Lang::Tr, Lang::En] {
        for failure in UpdateFailure::ALL {
            let said = lang.update_failed(failure);
            one_language(lang, &said);
            assert!(said.contains("Engram World"), "{said}");
        }
        let distinct: std::collections::HashSet<&str> = UpdateFailure::ALL.iter().map(|f| lang.update_failure(*f)).collect();
        assert_eq!(distinct.len(), UpdateFailure::ALL.len(), "each failure says something of its own");
        for text in [
            lang.update_title(),
            lang.update_check(),
            lang.updates_title(),
            lang.update_off(),
            lang.update_busy(),
            lang.update_check_failed_title(),
            lang.update_failed_title(),
        ] {
            assert!(!text.trim().is_empty());
            one_language(lang, text);
        }
        assert!(lang.update_current("1.2.3").contains("1.2.3"));
        let body = lang.update_body("1.2.3", "1.2.2", Some("**Faster** rooms"));
        assert!(
            body.contains("1.2.3") && body.contains("1.2.2") && body.contains("Faster rooms") && !body.contains("**"),
            "{body}"
        );
        assert!(!lang.update_body("1.2.3", "1.2.2", Some("  ")).contains("\n\n"));
    }
}

#[test]
fn the_two_languages_say_different_things() {
    for failure in UpdateFailure::ALL {
        assert_ne!(Lang::Tr.update_failed(failure), Lang::En.update_failed(failure));
    }
}

#[test]
fn update_errors_are_sorted_into_what_the_person_can_do() {
    assert_eq!(classify(&PluginError::Io(IoError::from(ErrorKind::StorageFull))), UpdateFailure::Disk);
    assert_eq!(
        io_failure(&IoError::from_raw_os_error(if cfg!(windows) { 112 } else { 28 })),
        UpdateFailure::Disk
    );
    assert_eq!(classify(&PluginError::Io(IoError::from(ErrorKind::PermissionDenied))), UpdateFailure::Install);
    assert_eq!(classify(&PluginError::MissingSignedVersion), UpdateFailure::Signature);
    assert_eq!(
        classify(&PluginError::SignedVersionMismatch {
            signed: "1".into(),
            announced: "2".into()
        }),
        UpdateFailure::Signature
    );
    assert_eq!(classify(&PluginError::ReleaseNotFound), UpdateFailure::Server);
    assert_eq!(classify(&PluginError::Network("502".into())), UpdateFailure::Server);
    assert_eq!(classify(&PluginError::TempDirNotOnSameMountPoint), UpdateFailure::Install);
    let updater = source("src/updater.rs");
    assert!(!updater.contains("&e.to_string()"), "no raw update error reaches a dialog");
    assert!(
        updater.contains("bridge.tell_if_allowed("),
        "the update notice never asks for notification permission"
    );
    assert!(!updater.contains("bridge.tell("));
    let menus = source("src/menu.rs");
    assert_eq!(
        menus.matches("lang.update_check()").count(),
        2,
        "the tray and the macOS app menu both offer the check"
    );
    assert!(source("src/shell.rs").contains("menu::CHECK => crate::updater::check_now(app)"));
}

fn refused(dir: &Path) -> Failure {
    start(&place(dir, 0, None)).err().expect("the server refuses to start")
}

#[test]
fn a_data_folder_from_a_newer_world_is_refused_in_one_language_and_left_alone() {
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
    for lang in [Lang::Tr, Lang::En] {
        let said = lang.refusal(&failure, Path::new("/logs/desktop.log"));
        one_language(lang, &said);
        assert!(said.contains(&(latest + 2).to_string()) && said.contains(&latest.to_string()), "{said}");
        assert!(!said.contains("/logs/"), "nothing went wrong that the log would explain: {said}");
        assert_ne!(lang.headline(&failure), lang.headline(&Failure::Storage(String::new())));
    }
    let conn = rusqlite::Connection::open(dir.path().join(DB_FILE)).unwrap();
    assert_eq!(db::version(&conn).unwrap(), latest + 2, "the newer data is untouched");
    assert!(db::backups(&dir.path().join(DB_FILE)).is_empty());
    assert_eq!(failure_event(&failure), "start_failed_newer_data");
}

#[test]
fn a_damaged_or_unwritable_data_folder_says_what_to_do() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join(DB_FILE), vec![7u8; 8192]).unwrap();
    let damaged = refused(dir.path());
    assert_eq!(damaged, Failure::Damaged(dir.path().to_path_buf()));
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
            let said = lang.refusal(&denied, Path::new("/logs/desktop.log"));
            one_language(lang, &said);
            assert!(said.contains(&data.display().to_string()), "{said}");
        }
    }
    for lang in [Lang::Tr, Lang::En] {
        let said = lang.refusal(&damaged, Path::new("/logs/desktop.log"));
        one_language(lang, &said);
        assert!(
            said.contains("world.db.daily.bak") && said.contains(&dir.path().display().to_string()),
            "{said}"
        );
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
    let full = rusqlite::Error::SqliteFailure(rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_FULL), None);
    assert_eq!(storage(&DbError::Sql(full), &data), Failure::DiskFull);
    let busy = rusqlite::Error::SqliteFailure(rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_IOERR), Some(RAW.into()));
    let other = storage(&DbError::Sql(busy), &data);
    assert!(matches!(other, Failure::Storage(ref detail) if detail.contains(RAW)));
    assert!(failure_detail(&other).is_some_and(|d| d.contains(RAW)), "the detail is kept for the log");
    for lang in [Lang::Tr, Lang::En] {
        for failure in [other.clone(), Failure::Listen(RAW.into()), Failure::Keychain(RAW.into())] {
            let said = lang.refusal(&failure, Path::new("/logs/desktop.log"));
            one_language(lang, &said);
            assert!(said.contains("/logs/desktop.log"), "{said}");
        }
        let full = lang.refusal(&Failure::DiskFull, Path::new("/logs/desktop.log"));
        one_language(lang, &full);
        assert!(!full.contains("/logs/"));
    }
}
