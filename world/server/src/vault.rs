use aes_gcm::aead::rand_core::RngCore;
use aes_gcm::aead::{Aead, KeyInit, OsRng, Payload};
use aes_gcm::{Aes256Gcm, Key, Nonce};
use sha2::{Digest, Sha256};
use std::path::Path;

use crate::rules::{KEYCHAIN_SERVICE, KEYCHAIN_USER, RULES, SEAL_CONTEXT};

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

struct Keyring;

impl Entries for Keyring {
    fn get(&self, account: &str) -> Result<Option<String>, String> {
        let entry = keyring::Entry::new(KEYCHAIN_SERVICE, account).map_err(|e| e.to_string())?;
        match entry.get_password() {
            Ok(stored) => Ok(Some(stored)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }

    fn set(&self, account: &str, value: &str) -> Result<(), String> {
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

pub struct Keychain;

impl Vault for Keychain {
    fn master(&self) -> Result<Vec<u8>, String> {
        let place = crate::db::data_dir();
        let sealed = crate::db::open(&place.join(crate::rules::DB_FILE))
            .ok()
            .and_then(|c| crate::store::any_sealed(&c).ok().flatten());
        master_from(&Keyring, &place, sealed.as_deref())
    }

    fn master_for(&self, place: &Path, sealed: Option<&[u8]>) -> Result<Vec<u8>, String> {
        master_from(&Keyring, place, sealed)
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
