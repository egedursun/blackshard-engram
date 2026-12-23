use aes_gcm::aead::rand_core::RngCore;
use aes_gcm::aead::{Aead, KeyInit, OsRng, Payload};
use aes_gcm::{Aes256Gcm, Key, Nonce};
use sha2::{Digest, Sha256};

use crate::rules::{KEYCHAIN_SERVICE, KEYCHAIN_USER, RULES, SEAL_CONTEXT};

pub trait Vault: Send + Sync {
    fn master(&self) -> Result<Vec<u8>, String>;
}

pub struct Keychain;

impl Vault for Keychain {
    fn master(&self) -> Result<Vec<u8>, String> {
        let entry = keyring::Entry::new(KEYCHAIN_SERVICE, KEYCHAIN_USER).map_err(|e| e.to_string())?;
        match entry.get_password() {
            Ok(stored) => hex::decode(stored.trim()).map_err(|e| e.to_string()).and_then(|b| {
                if b.len() == RULES.master_key_bytes {
                    Ok(b)
                } else {
                    Err("bad master key".into())
                }
            }),
            Err(keyring::Error::NoEntry) => {
                let fresh = random_bytes(RULES.master_key_bytes);
                entry.set_password(&hex::encode(&fresh)).map_err(|e| e.to_string())?;
                Ok(fresh)
            }
            Err(e) => Err(e.to_string()),
        }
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
        let master = vault.master()?;
        if master.len() != RULES.master_key_bytes {
            return Err("bad master key".into());
        }
        Ok(Sealer {
            cipher: Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(&master)),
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
