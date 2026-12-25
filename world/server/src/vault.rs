use aes_gcm::aead::rand_core::RngCore;
use aes_gcm::aead::{Aead, KeyInit, OsRng, Payload};
use aes_gcm::{Aes256Gcm, Key, Nonce};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::path::Path;
use std::sync::{LazyLock, Mutex};

use crate::rules::{KEYCHAIN_SERVICE, KEYCHAIN_USER, MASTER_FILE, RULES, SEAL_CONTEXT};

static KEYCHAIN_CALLS: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);

pub fn uses_keychain() -> bool {
    cfg!(feature = "keychain")
}

pub fn keychain_calls() -> usize {
    KEYCHAIN_CALLS.load(std::sync::atomic::Ordering::SeqCst)
}

pub fn count_keychain_call() {
    KEYCHAIN_CALLS.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
}

pub trait Vault: Send + Sync {
    fn master(&self) -> Result<Vec<u8>, String>;

    fn master_for(&self, _place: &Path, _sealed: Option<&[u8]>) -> Result<Vec<u8>, String> {
        self.master()
    }
}

pub trait Entries {
    fn get(&self, account: &str) -> Result<Option<String>, String>;
    fn set(&self, account: &str, value: &str) -> Result<(), String>;
}

pub struct Remembered<E: Entries> {
    inner: E,
    seen: Mutex<HashMap<String, Option<String>>>,
}

impl<E: Entries> Remembered<E> {
    pub fn new(inner: E) -> Remembered<E> {
        Remembered {
            inner,
            seen: Mutex::new(HashMap::new()),
        }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<String, Option<String>>> {
        self.seen.lock().unwrap_or_else(|e| e.into_inner())
    }
}

impl<E: Entries> Entries for Remembered<E> {
    fn get(&self, account: &str) -> Result<Option<String>, String> {
        if let Some(known) = self.lock().get(account) {
            return Ok(known.clone());
        }
        let found = self.inner.get(account)?;
        self.lock().insert(account.to_string(), found.clone());
        Ok(found)
    }

    fn set(&self, account: &str, value: &str) -> Result<(), String> {
        self.inner.set(account, value)?;
        self.lock().insert(account.to_string(), Some(value.to_string()));
        Ok(())
    }
}

static KEYRING: LazyLock<Remembered<Keyring>> = LazyLock::new(|| Remembered::new(Keyring));

pub struct Keyring;

impl Entries for Keyring {
    fn get(&self, account: &str) -> Result<Option<String>, String> {
        count_keychain_call();
        let entry = keyring::Entry::new(KEYCHAIN_SERVICE, account).map_err(|e| e.to_string())?;
        match entry.get_password() {
            Ok(stored) => Ok(Some(stored)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }

    fn set(&self, account: &str, value: &str) -> Result<(), String> {
        count_keychain_call();
        keyring::Entry::new(KEYCHAIN_SERVICE, account)
            .and_then(|e| e.set_password(value))
            .map_err(|e| e.to_string())
    }
}

pub fn account_for(place: &Path) -> String {
    let place = place.canonicalize().unwrap_or_else(|_| place.to_path_buf());
    format!("{KEYCHAIN_USER}:{}", digest(&place.to_string_lossy()))
}

fn decoded(stored: &str) -> Result<Vec<u8>, String> {
    let bytes = hex::decode(stored.trim()).map_err(|e| e.to_string())?;
    if bytes.len() == RULES.master_key_bytes {
        Ok(bytes)
    } else {
        Err("bad master key".into())
    }
}

fn opens(master: &[u8], sealed: &[u8]) -> bool {
    Sealer::from_master(master).is_ok_and(|s| s.open(sealed).is_some())
}

pub fn lost() -> String {
    let t = crate::text::text(crate::text::Code::KeychainLost);
    format!("{} / {}", t.en, t.tr)
}

pub fn master_from(entries: &dyn Entries, place: &Path, sealed: Option<&[u8]>) -> Result<Vec<u8>, String> {
    let account = account_for(place);
    if let Some(stored) = entries.get(&account)? {
        return decoded(&stored);
    }
    if let Some(sealed) = sealed {
        let legacy = entries.get(KEYCHAIN_USER)?.and_then(|s| decoded(&s).ok());
        return match legacy.filter(|m| opens(m, sealed)) {
            Some(master) => {
                entries.set(&account, &hex::encode(&master))?;
                Ok(master)
            }
            None => Err(lost()),
        };
    }
    let fresh = random_bytes(RULES.master_key_bytes);
    entries.set(&account, &hex::encode(&fresh))?;
    Ok(fresh)
}

fn kept_master(entries: &dyn Entries, place: &Path, sealed: &[u8]) -> Result<Vec<u8>, String> {
    if let Some(stored) = entries.get(&account_for(place))? {
        return decoded(&stored);
    }
    entries
        .get(KEYCHAIN_USER)?
        .and_then(|s| decoded(&s).ok())
        .filter(|m| opens(m, sealed))
        .ok_or_else(lost)
}

fn write_master(path: &Path, master: &[u8]) -> Result<(), String> {
    if let Some(dir) = path.parent() {
        crate::db::private_dir(dir).map_err(|e| e.to_string())?;
    }
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(crate::rules::PRIVATE_FILE_MODE);
    }
    use std::io::Write;
    let fresh = path.with_extension(format!("new-{}", uuid::Uuid::new_v4().simple()));
    let written = options.open(&fresh).and_then(|mut file| {
        file.write_all(hex::encode(master).as_bytes())?;
        file.sync_all()
    });
    let placed = written.and_then(|_| std::fs::hard_link(&fresh, path));
    let _ = std::fs::remove_file(&fresh);
    placed.map_err(|e| e.to_string())
}

pub fn master_from_file(entries: &dyn Entries, place: &Path, sealed: Option<&[u8]>) -> Result<Vec<u8>, String> {
    let path = place.join(MASTER_FILE);
    if let Ok(stored) = std::fs::read_to_string(&path) {
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(crate::rules::PRIVATE_FILE_MODE)).map_err(|e| e.to_string())?;
        }
        return decoded(&stored);
    }
    let master = match sealed {
        Some(sealed) => kept_master(entries, place, sealed)?,
        None => random_bytes(RULES.master_key_bytes),
    };
    write_master(&path, &master)?;
    Ok(master)
}

fn data_place() -> (std::path::PathBuf, Option<Vec<u8>>) {
    let place = crate::db::data_dir();
    let sealed = crate::db::open(&place.join(crate::rules::DB_FILE))
        .ok()
        .and_then(|c| crate::store::any_sealed(&c).ok().flatten());
    (place, sealed)
}

pub struct Keychain;

impl Vault for Keychain {
    fn master(&self) -> Result<Vec<u8>, String> {
        let (place, sealed) = data_place();
        master_from(&*KEYRING, &place, sealed.as_deref())
    }

    fn master_for(&self, place: &Path, sealed: Option<&[u8]>) -> Result<Vec<u8>, String> {
        master_from(&*KEYRING, place, sealed)
    }
}

pub struct KeyFile;

impl Vault for KeyFile {
    fn master(&self) -> Result<Vec<u8>, String> {
        let (place, sealed) = data_place();
        master_from_file(&*KEYRING, &place, sealed.as_deref())
    }

    fn master_for(&self, place: &Path, sealed: Option<&[u8]>) -> Result<Vec<u8>, String> {
        master_from_file(&*KEYRING, place, sealed)
    }
}

pub fn keychain_available() -> bool {
    keyring::Entry::new(KEYCHAIN_SERVICE, KEYCHAIN_USER).is_ok()
}

pub fn choose(keychain: bool, available: bool) -> &'static str {
    if keychain && available {
        "keychain"
    } else {
        "file"
    }
}

pub fn system() -> Box<dyn Vault> {
    if choose(uses_keychain(), uses_keychain() && keychain_available()) == "keychain" {
        Box::new(Keychain)
    } else {
        Box::new(KeyFile)
    }
}

#[cfg(test)]
pub struct Memory(pub Vec<u8>);

#[cfg(test)]
impl Memory {
    pub fn fresh() -> Memory {
        Memory(random_bytes(RULES.master_key_bytes))
    }
}

#[cfg(test)]
impl Vault for Memory {
    fn master(&self) -> Result<Vec<u8>, String> {
        Ok(self.0.clone())
    }
}

pub struct Sealer {
    cipher: Aes256Gcm,
}

impl Sealer {
    pub fn new(vault: &dyn Vault) -> Result<Sealer, String> {
        Sealer::from_master(&vault.master()?)
    }

    pub fn from_master(master: &[u8]) -> Result<Sealer, String> {
        if master.len() != RULES.master_key_bytes {
            return Err("bad master key".into());
        }
        Ok(Sealer {
            cipher: Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(master)),
        })
    }

    pub fn seal(&self, plain: &str) -> Vec<u8> {
        let nonce = random_bytes(RULES.nonce_bytes);
        let sealed = self
            .cipher
            .encrypt(
                Nonce::from_slice(&nonce),
                Payload {
                    msg: plain.as_bytes(),
                    aad: SEAL_CONTEXT,
                },
            )
            .unwrap_or_default();
        [nonce, sealed].concat()
    }

    pub fn open(&self, sealed: &[u8]) -> Option<String> {
        if sealed.len() <= RULES.nonce_bytes {
            return None;
        }
        let (nonce, body) = sealed.split_at(RULES.nonce_bytes);
        let plain = self.cipher.decrypt(Nonce::from_slice(nonce), Payload { msg: body, aad: SEAL_CONTEXT }).ok()?;
        String::from_utf8(plain).ok()
    }
}

pub fn random_bytes(count: usize) -> Vec<u8> {
    let mut bytes = vec![0u8; count];
    OsRng.fill_bytes(&mut bytes);
    bytes
}

pub fn secret() -> String {
    hex::encode(random_bytes(RULES.secret_bytes))
}

pub fn digest(text: &str) -> String {
    hex::encode(Sha256::digest(text.as_bytes()))
}

pub fn same(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(Default)]
    struct Counted {
        stored: Mutex<HashMap<String, String>>,
        gets: Mutex<usize>,
        sets: Mutex<usize>,
    }

    impl Counted {
        fn with(account: &str, value: &str) -> Counted {
            let c = Counted::default();
            c.stored.lock().unwrap().insert(account.into(), value.into());
            c
        }
        fn calls(&self) -> (usize, usize) {
            (*self.gets.lock().unwrap(), *self.sets.lock().unwrap())
        }
    }

    impl Entries for Counted {
        fn get(&self, account: &str) -> Result<Option<String>, String> {
            *self.gets.lock().unwrap() += 1;
            Ok(self.stored.lock().unwrap().get(account).cloned())
        }
        fn set(&self, account: &str, value: &str) -> Result<(), String> {
            *self.sets.lock().unwrap() += 1;
            self.stored.lock().unwrap().insert(account.into(), value.into());
            Ok(())
        }
    }

    #[test]
    fn an_unsigned_build_keeps_a_new_master_key_in_a_private_file_and_never_calls_the_keychain() {
        let dir = tempfile::tempdir().unwrap();
        let keychain = Counted::default();
        let first = master_from_file(&keychain, dir.path(), None).unwrap();
        assert_eq!(first.len(), RULES.master_key_bytes);
        let again = master_from_file(&keychain, dir.path(), None).unwrap();
        assert_eq!(first, again);
        let sealed = Sealer::from_master(&first).unwrap().seal("bsk_secret");
        assert_eq!(master_from_file(&keychain, dir.path(), Some(&sealed)).unwrap(), first);
        assert_eq!(keychain.calls(), (0, 0), "no keychain call at all");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(dir.path().join(MASTER_FILE)).unwrap().permissions().mode();
            assert_eq!(mode & 0o777, 0o600);
        }
    }

    #[test]
    fn sealed_data_from_a_keychain_build_moves_its_master_key_to_the_file_once() {
        let dir = tempfile::tempdir().unwrap();
        let master = random_bytes(RULES.master_key_bytes);
        let sealed = Sealer::from_master(&master).unwrap().seal("bsk_secret");
        let keychain = Counted::with(&account_for(dir.path()), &hex::encode(&master));
        assert_eq!(master_from_file(&keychain, dir.path(), Some(&sealed)).unwrap(), master);
        assert_eq!(keychain.calls(), (1, 0), "one read, never a write");
        for _ in 0..3 {
            assert_eq!(master_from_file(&keychain, dir.path(), Some(&sealed)).unwrap(), master);
        }
        assert_eq!(keychain.calls(), (1, 0), "after the move the keychain is never touched again");
        let legacy_dir = tempfile::tempdir().unwrap();
        let legacy = Counted::with(KEYCHAIN_USER, &hex::encode(&master));
        assert_eq!(master_from_file(&legacy, legacy_dir.path(), Some(&sealed)).unwrap(), master);
        assert_eq!(legacy.calls(), (2, 0));
    }

    #[test]
    fn a_new_master_key_is_never_made_over_sealed_data() {
        let dir = tempfile::tempdir().unwrap();
        let sealed = Sealer::from_master(&random_bytes(RULES.master_key_bytes)).unwrap().seal("bsk_secret");
        let keychain = Counted::default();
        assert_eq!(master_from_file(&keychain, dir.path(), Some(&sealed)), Err(lost()));
        assert!(!dir.path().join(MASTER_FILE).exists());
        let wrong = Counted::with(KEYCHAIN_USER, &hex::encode(random_bytes(RULES.master_key_bytes)));
        assert_eq!(master_from_file(&wrong, dir.path(), Some(&sealed)), Err(lost()));
        assert_eq!(wrong.calls().1, 0);
    }

    #[test]
    fn a_signed_build_without_a_keychain_service_keeps_the_key_in_the_file() {
        assert_eq!(choose(true, true), "keychain");
        assert_eq!(choose(true, false), "file", "Linux without Secret Service still starts");
        assert_eq!(choose(false, true), "file");
        assert_eq!(choose(false, false), "file");
    }

    #[test]
    fn a_signed_build_reads_each_keychain_item_once_per_run() {
        let dir = tempfile::tempdir().unwrap();
        let counted = Counted::default();
        let remembered = Remembered::new(counted);
        let first = master_from(&remembered, dir.path(), None).unwrap();
        for _ in 0..5 {
            assert_eq!(master_from(&remembered, dir.path(), None).unwrap(), first);
        }
        assert_eq!(remembered.inner.calls(), (1, 1), "one read and one write for a new key, then the memory");
        assert!(!dir.path().join(MASTER_FILE).exists(), "the keychain build keeps no key file");
        assert_eq!(uses_keychain(), cfg!(feature = "keychain"));
    }

    #[test]
    fn a_sealed_key_opens_only_with_the_same_master() {
        let sealer = Sealer::new(&Memory::fresh()).unwrap();
        let sealed = sealer.seal("bsk_secret");
        assert!(!sealed.windows(10).any(|w| w == b"bsk_secret"));
        assert_eq!(sealer.open(&sealed).as_deref(), Some("bsk_secret"));
        assert_ne!(sealer.seal("bsk_secret"), sealed, "every seal has its own nonce");
        let other = Sealer::new(&Memory::fresh()).unwrap();
        assert_eq!(other.open(&sealed), None);
        let mut tampered = sealed.clone();
        *tampered.last_mut().unwrap() ^= 1;
        assert_eq!(sealer.open(&tampered), None);
    }

    #[derive(Default)]
    struct Book(std::sync::Mutex<std::collections::HashMap<String, String>>);

    impl Entries for Book {
        fn get(&self, account: &str) -> Result<Option<String>, String> {
            Ok(self.0.lock().unwrap().get(account).cloned())
        }

        fn set(&self, account: &str, value: &str) -> Result<(), String> {
            self.0.lock().unwrap().insert(account.to_string(), value.to_string());
            Ok(())
        }
    }

    #[test]
    fn each_data_folder_has_its_own_master_key_and_a_lost_one_is_never_replaced_silently() {
        let (a, b) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let book = Book::default();
        let first = master_from(&book, a.path(), None).unwrap();
        assert_eq!(master_from(&book, a.path(), None).unwrap(), first);
        let other = master_from(&book, b.path(), None).unwrap();
        assert_ne!(first, other, "another data folder gets another key");
        assert!(book.get(KEYCHAIN_USER).unwrap().is_none(), "no global entry is made");
        let sealed = Sealer::from_master(&first).unwrap().seal("bsk_k");
        let empty = Book::default();
        let lost = master_from(&empty, a.path(), Some(&sealed)).unwrap_err();
        let t = crate::text::text(crate::text::Code::KeychainLost);
        assert!(lost.contains(&t.en) && lost.contains(&t.tr), "{lost}");
        assert!(empty.0.lock().unwrap().is_empty(), "nothing new is made over sealed keys");
        let wrong = Book::default();
        wrong.set(KEYCHAIN_USER, &hex::encode(random_bytes(RULES.master_key_bytes))).unwrap();
        assert!(
            master_from(&wrong, a.path(), Some(&sealed)).is_err(),
            "an old global key that can't open them is not taken"
        );
        let old = Book::default();
        old.set(KEYCHAIN_USER, &hex::encode(&first)).unwrap();
        assert_eq!(
            master_from(&old, a.path(), Some(&sealed)).unwrap(),
            first,
            "the old global key is carried over when it opens them"
        );
        assert_eq!(old.get(&account_for(a.path())).unwrap(), Some(hex::encode(&first)));
    }

    #[test]
    fn secrets_are_random_and_compared_whole() {
        let a = secret();
        assert_eq!(a.len(), RULES.secret_bytes * 2);
        assert_ne!(a, secret());
        assert!(same(&digest(&a), &digest(&a)));
        assert!(!same(&digest(&a), &digest("other")));
        assert!(!same("abc", "abcd"));
    }
}
