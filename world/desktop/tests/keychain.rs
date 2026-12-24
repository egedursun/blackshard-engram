mod common;

use std::sync::{Arc, Mutex};

use common::{place, start};
use engram_world_desktop::bridge::{system_keys, Cached, KeyStore, SealedFile, SCREEN_KEYS_FILE};
use engram_world_desktop::server::Running;
use engram_world_server::rules::MASTER_FILE;
use engram_world_server::vault::{keychain_calls, system, uses_keychain};

#[test]
fn an_unsigned_build_never_calls_the_keychain() {
    assert!(!uses_keychain(), "tests build without the keychain feature, like local builds");
    let before = keychain_calls();
    let dir = tempfile::tempdir().unwrap();
    let master = system().master_for(dir.path(), None).unwrap();
    assert_eq!(system().master_for(dir.path(), None).unwrap(), master);
    assert!(dir.path().join(MASTER_FILE).exists());
    let running = Running::new(start(&place(dir.path(), 0, None)).unwrap());
    let (keys, kept) = system_keys(running.app(), dir.path());
    assert!(kept);
    keys.store("screen-key s 1", "bsk_one").unwrap();
    assert_eq!(keys.read("screen-key s 1").unwrap().as_deref(), Some("bsk_one"));
    keys.clear("screen-key s 1").unwrap();
    assert_eq!(keys.read("screen-key s 1").unwrap(), None);
    let (fallback, kept) = system_keys(None, dir.path());
    assert!(!kept);
    fallback.store("a", "b").unwrap();
    assert_eq!(keychain_calls(), before, "zero keychain calls in an unsigned build");
    running.stop();
}

#[test]
fn screen_keys_are_sealed_by_the_vault_in_a_private_file() {
    let dir = tempfile::tempdir().unwrap();
    let running = Running::new(start(&place(dir.path(), 0, None)).unwrap());
    let app = running.app().unwrap();
    let store = SealedFile::new(Arc::clone(&app), dir.path());
    store.store("screen-key s 1", "bsk_secret_value").unwrap();
    store.store("screen-key s 2", "bsk_other").unwrap();
    let text = std::fs::read_to_string(dir.path().join(SCREEN_KEYS_FILE)).unwrap();
    assert!(!text.contains("bsk_"), "keys are sealed, never plain");
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(
            std::fs::metadata(dir.path().join(SCREEN_KEYS_FILE)).unwrap().permissions().mode() & 0o777,
            0o600
        );
    }
    let again = SealedFile::new(app, dir.path());
    assert_eq!(again.read("screen-key s 1").unwrap().as_deref(), Some("bsk_secret_value"));
    assert_eq!(again.read("screen-key s 2").unwrap().as_deref(), Some("bsk_other"));
    again.clear("screen-key s 1").unwrap();
    assert_eq!(store.read("screen-key s 1").unwrap(), None);
    assert_eq!(store.read("nobody").unwrap(), None);
    running.stop();
}

#[derive(Default)]
struct Counting {
    kept: Mutex<std::collections::HashMap<String, String>>,
    calls: Mutex<usize>,
}

impl KeyStore for Counting {
    fn read(&self, account: &str) -> Result<Option<String>, String> {
        *self.calls.lock().unwrap() += 1;
        Ok(self.kept.lock().unwrap().get(account).cloned())
    }
    fn store(&self, account: &str, key: &str) -> Result<(), String> {
        *self.calls.lock().unwrap() += 1;
        self.kept.lock().unwrap().insert(account.into(), key.into());
        Ok(())
    }
    fn clear(&self, account: &str) -> Result<(), String> {
        *self.calls.lock().unwrap() += 1;
        self.kept.lock().unwrap().remove(account);
        Ok(())
    }
}

#[test]
fn a_signed_build_touches_each_keychain_item_at_most_once_per_run() {
    let inner = Arc::new(Counting::default());
    let cached = Cached::new(Arc::clone(&inner));
    for _ in 0..5 {
        assert_eq!(cached.read("screen-key s 1").unwrap(), None);
    }
    assert_eq!(*inner.calls.lock().unwrap(), 1);
    cached.store("screen-key s 1", "bsk").unwrap();
    for _ in 0..5 {
        cached.store("screen-key s 1", "bsk").unwrap();
        assert_eq!(cached.read("screen-key s 1").unwrap().as_deref(), Some("bsk"));
    }
    assert_eq!(*inner.calls.lock().unwrap(), 2);
    cached.clear("screen-key s 1").unwrap();
    cached.clear("screen-key s 1").unwrap();
    assert_eq!(cached.read("screen-key s 1").unwrap(), None);
    assert_eq!(*inner.calls.lock().unwrap(), 3);
}

#[test]
fn only_the_signed_release_build_turns_the_keychain_on() {
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
    let manifest = std::fs::read_to_string(root.join("Cargo.toml")).unwrap();
    assert!(manifest.contains("keychain = [\"engram-world-server/keychain\"]"));
    let run = std::fs::read_to_string(root.join("run.mjs")).unwrap();
    let build = run.split("mode === \"build\"").nth(1).unwrap().lines().nth(1).unwrap();
    let release = run.split("mode === \"release\"").nth(1).unwrap().lines().nth(1).unwrap();
    assert!(!build.contains("keychain"), "local builds stay away from the keychain");
    assert!(release.contains("\"--features\", \"keychain\""));
    let flow = std::fs::read_to_string(root.join("../../.github/workflows/world-release.yml")).unwrap();
    assert!(flow.contains("npm run desktop:release"));
}
