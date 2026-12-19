use argon2::{Algorithm, Argon2, Version};
use chacha20poly1305::aead::{rand_core::RngCore, Aead, KeyInit, OsRng, Payload};
use chacha20poly1305::{XChaCha20Poly1305, XNonce};
use rusqlite::{params, Connection, OptionalExtension};
use zeroize::Zeroizing;

use crate::error::{AppError, AppResult};

#[cfg(not(test))]
pub const KDF: &str = "argon2id-v19-m65536-t3-p1";
#[cfg(test)]
pub const KDF: &str = "argon2id-v19-m256-t1-p1";
pub const MIN_PASSWORD_CHARS: usize = 8;
pub const MAX_PASSWORD_CHARS: usize = 256;
pub const LEGACY_PASSWORD: &str = "Admin12345!";

pub struct Sealed {
    pub salt: Vec<u8>,
    pub nonce: Vec<u8>,
    pub wrapped: Vec<u8>,
}

#[derive(Clone)]
pub struct Vault {
    profile_id: String,
    key: std::sync::Arc<Zeroizing<[u8; 32]>>,
}

fn random<const N: usize>() -> [u8; N] {
    let mut out = [0u8; N];
    OsRng.fill_bytes(&mut out);
    out
}

fn cost(kdf: &str) -> Option<(u32, u32)> {
    let rest = kdf.strip_prefix("argon2id-v19-m")?.strip_suffix("-p1")?;
    let (memory, passes) = rest.split_once("-t")?;
    let (memory, passes) = (memory.parse::<u32>().ok()?, passes.parse::<u32>().ok()?);
    ((256..=1_048_576).contains(&memory) && (1..=16).contains(&passes)).then_some((memory, passes))
}

fn kek(password: &str, salt: &[u8], kdf: &str) -> AppResult<Zeroizing<[u8; 32]>> {
    derive(password, salt, kdf, None)
}

fn derive(password: &str, salt: &[u8], kdf: &str, label: Option<&[u8]>) -> AppResult<Zeroizing<[u8; 32]>> {
    let (memory, passes) = cost(kdf).ok_or_else(|| AppError::Internal(crate::t!("core.vault.unknown_kdf", kdf = kdf)))?;
    let mut builder = argon2::ParamsBuilder::new();
    builder.m_cost(memory).t_cost(passes).p_cost(1).output_len(32);
    if let Some(label) = label {
        builder.data(argon2::AssociatedData::new(label).map_err(|e| AppError::Internal(e.to_string()))?);
    }
    let params = builder.build().map_err(|e| AppError::Internal(e.to_string()))?;
    let mut out = Zeroizing::new([0u8; 32]);
    Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
        .hash_password_into(password.as_bytes(), salt, out.as_mut())
        .map_err(|e| AppError::Internal(e.to_string()))?;
    Ok(out)
}

fn aad(profile_id: &str) -> Vec<u8> {
    format!("blackshard/profile-key/{profile_id}").into_bytes()
}

pub fn validate_password(password: &str) -> AppResult<()> {
    let count = password.chars().count();
    if count < MIN_PASSWORD_CHARS {
        return Err(AppError::Validation(crate::t!("core.vault.password_too_short", min = MIN_PASSWORD_CHARS)));
    }
    if count > MAX_PASSWORD_CHARS {
        return Err(AppError::Validation(crate::t!("core.vault.password_too_long", max = MAX_PASSWORD_CHARS)));
    }
    if password.trim().is_empty() {
        return Err(AppError::Validation(crate::t!("core.vault.password_blank")));
    }
    if password.chars().any(|c| c.is_control()) {
        return Err(AppError::Validation(crate::t!("core.vault.password_control_chars")));
    }
    Ok(())
}

pub fn collective_proof(password: &str, salt: &[u8]) -> AppResult<Zeroizing<[u8; 32]>> {
    derive(password, salt, KDF, Some(b"blackshard-collective/proof"))
}

impl Sealed {
    pub fn to_wire(&self) -> collective_protocol::api::Sealed {
        collective_protocol::api::Sealed { kdf: KDF.to_string(), salt: hex::encode(&self.salt), nonce: hex::encode(&self.nonce), wrapped: hex::encode(&self.wrapped) }
    }

    pub fn from_wire(wire: &collective_protocol::api::Sealed) -> Option<Self> {
        Some(Self { salt: hex::decode(&wire.salt).ok()?, nonce: hex::decode(&wire.nonce).ok()?, wrapped: hex::decode(&wire.wrapped).ok()? })
    }
}

pub fn seal_new(profile_id: &str, password: &str) -> AppResult<Sealed> {
    Vault::generate(profile_id).reseal(password)
}

fn seal(profile_id: &str, password: &str, data_key: &[u8; 32]) -> AppResult<Sealed> {
    let salt = random::<16>().to_vec();
    let nonce = random::<24>();
    let kek = kek(password, &salt, KDF)?;
    let cipher = XChaCha20Poly1305::new(kek.as_ref().into());
    let wrapped = cipher
        .encrypt(XNonce::from_slice(&nonce), Payload { msg: data_key, aad: &aad(profile_id) })
        .map_err(|_| AppError::Internal(crate::t!("core.vault.key_seal_failed")))?;
    Ok(Sealed { salt, nonce: nonce.to_vec(), wrapped })
}

pub fn open(profile_id: &str, password: &str, kdf: &str, sealed: &Sealed) -> AppResult<Option<Vault>> {
    if sealed.nonce.len() != 24 {
        return Err(AppError::Internal(crate::t!("core.vault.key_corrupt")));
    }
    let kek = kek(password, &sealed.salt, kdf)?;
    let cipher = XChaCha20Poly1305::new(kek.as_ref().into());
    let Ok(plain) = cipher.decrypt(XNonce::from_slice(&sealed.nonce), Payload { msg: &sealed.wrapped, aad: &aad(profile_id) }) else {
        return Ok(None);
    };
    let plain = Zeroizing::new(plain);
    if plain.len() != 32 {
        return Err(AppError::Internal(crate::t!("core.vault.key_corrupt")));
    }
    let mut key = Zeroizing::new([0u8; 32]);
    key.copy_from_slice(&plain);
    Ok(Some(Vault { profile_id: profile_id.to_string(), key: std::sync::Arc::new(key) }))
}

impl Vault {
    pub fn generate(profile_id: &str) -> Self {
        Vault { profile_id: profile_id.to_string(), key: std::sync::Arc::new(Zeroizing::new(random::<32>())) }
    }

    #[cfg(test)]
    pub fn for_tests(profile_id: &str) -> Self {
        Self::generate(profile_id)
    }

    #[cfg(test)]
    pub fn shares_key_with(&self, other: &Vault) -> bool {
        self.key.as_ref() == other.key.as_ref()
    }

    pub fn profile_id(&self) -> &str {
        &self.profile_id
    }

    pub fn subkey(&self, label: &str) -> Zeroizing<[u8; 32]> {
        use hmac::{Mac, SimpleHmac};
        let mut mac = <SimpleHmac<sha2::Sha256> as Mac>::new_from_slice(self.key.as_ref().as_ref()).expect("HMAC takes a key of any length");
        mac.update(format!("blackshard/subkey/{label}").as_bytes());
        Zeroizing::new(mac.finalize().into_bytes().into())
    }

    pub fn reseal(&self, password: &str) -> AppResult<Sealed> {
        seal(&self.profile_id, password, &self.key)
    }

    pub fn move_secrets(&self, conn: &Connection, to: &Vault) -> AppResult<()> {
        let rows: Vec<(String, Vec<u8>, Vec<u8>)> = {
            let mut stmt = conn.prepare("SELECT name, nonce, ciphertext FROM secrets")?;
            let mapped = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?;
            mapped.collect::<Result<Vec<_>, _>>()?
        };
        for (name, nonce, ct) in rows {
            let plain = self.decrypt(&name, &nonce, &ct)?;
            let (nonce, ct) = to.encrypt(&name, &plain)?;
            conn.execute("UPDATE secrets SET nonce = ?2, ciphertext = ?3 WHERE name = ?1", params![name, nonce, ct])?;
        }
        Ok(())
    }

    fn cipher(&self) -> XChaCha20Poly1305 {
        XChaCha20Poly1305::new(self.key.as_ref().as_ref().into())
    }

    fn secret_aad(&self, name: &str) -> Vec<u8> {
        format!("blackshard/secret/{}/{name}", self.profile_id).into_bytes()
    }

    pub fn encrypt(&self, name: &str, plain: &[u8]) -> AppResult<(Vec<u8>, Vec<u8>)> {
        let nonce = random::<24>();
        let ct = self
            .cipher()
            .encrypt(XNonce::from_slice(&nonce), Payload { msg: plain, aad: &self.secret_aad(name) })
            .map_err(|_| AppError::Internal(crate::t!("core.vault.secret_seal_failed")))?;
        Ok((nonce.to_vec(), ct))
    }

    pub fn decrypt(&self, name: &str, nonce: &[u8], ct: &[u8]) -> AppResult<Zeroizing<Vec<u8>>> {
        if nonce.len() != 24 {
            return Err(AppError::Internal(crate::t!("core.vault.secret_corrupt")));
        }
        self.cipher()
            .decrypt(XNonce::from_slice(nonce), Payload { msg: ct, aad: &self.secret_aad(name) })
            .map(Zeroizing::new)
            .map_err(|_| AppError::Internal(crate::t!("core.vault.secret_open_failed")))
    }

    pub fn put(&self, conn: &Connection, name: &str, plain: &str) -> AppResult<()> {
        let (nonce, ct) = self.encrypt(name, plain.as_bytes())?;
        conn.execute(
            "INSERT INTO secrets (name, nonce, ciphertext) VALUES (?1, ?2, ?3)
             ON CONFLICT(name) DO UPDATE SET nonce = excluded.nonce, ciphertext = excluded.ciphertext",
            params![name, nonce, ct],
        )?;
        Ok(())
    }

    pub fn get(&self, conn: &Connection, name: &str) -> AppResult<Option<Zeroizing<String>>> {
        let row: Option<(Vec<u8>, Vec<u8>)> = conn
            .query_row("SELECT nonce, ciphertext FROM secrets WHERE name = ?1", params![name], |r| Ok((r.get(0)?, r.get(1)?)))
            .optional()?;
        let Some((nonce, ct)) = row else { return Ok(None) };
        let plain = self.decrypt(name, &nonce, &ct)?;
        let text = String::from_utf8(plain.to_vec()).map_err(|_| AppError::Internal(crate::t!("core.vault.secret_corrupt")))?;
        Ok(Some(Zeroizing::new(text)))
    }

    pub fn remove(conn: &Connection, name: &str) -> AppResult<()> {
        conn.execute("DELETE FROM secrets WHERE name = ?1", params![name])?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn key_derivation_settings_come_from_the_stored_label() {
        assert_eq!(cost("argon2id-v19-m65536-t3-p1"), Some((65536, 3)));
        assert_eq!(cost(KDF), Some((256, 1)));
        assert_eq!(cost("argon2id-v19-m64-t3-p1"), None);
        assert_eq!(cost("argon2id-v19-m65536-t99-p1"), None);
        assert_eq!(cost("scrypt"), None);
    }

    #[test]
    fn subkeys_and_proofs_are_stable_and_separate() {
        let vault = Vault::for_tests("0123456789abcdef0123456789abcdef");
        assert_eq!(*vault.subkey("chunk-id"), *vault.subkey("chunk-id"));
        assert_ne!(*vault.subkey("chunk-id"), *vault.subkey("chunk-seal"));
        assert_ne!(*vault.subkey("chunk-id"), *Vault::for_tests("0123456789abcdef0123456789abcdef").subkey("chunk-id"), "another data key gives other subkeys");
        let salt = [7u8; 16];
        assert_eq!(*collective_proof("doğru-şifre-1", &salt).unwrap(), *collective_proof("doğru-şifre-1", &salt).unwrap());
        assert_ne!(*collective_proof("doğru-şifre-1", &salt).unwrap(), *collective_proof("doğru-şifre-2", &salt).unwrap());
        assert_ne!(*collective_proof("doğru-şifre-1", &salt).unwrap(), *kek("doğru-şifre-1", &salt, KDF).unwrap(), "the proof never equals the key that wraps the data key");
    }

    #[test]
    fn seal_open_reseal_roundtrip() {
        let id = "0123456789abcdef0123456789abcdef";
        let sealed = seal_new(id, "doğru-şifre-1").unwrap();
        assert!(open(id, "yanlis-sifre", KDF, &sealed).unwrap().is_none());
        assert!(open("fedcba9876543210fedcba9876543210", "doğru-şifre-1", KDF, &sealed).unwrap().is_none());
        let vault = open(id, "doğru-şifre-1", KDF, &sealed).unwrap().unwrap();
        let (nonce, ct) = vault.encrypt("openrouter", b"sk-test").unwrap();
        let resealed = vault.reseal("yeni-şifre-22").unwrap();
        assert!(open(id, "doğru-şifre-1", KDF, &resealed).unwrap().is_none());
        let again = open(id, "yeni-şifre-22", KDF, &resealed).unwrap().unwrap();
        assert_eq!(again.decrypt("openrouter", &nonce, &ct).unwrap().as_slice(), b"sk-test");
        assert!(again.decrypt("other", &nonce, &ct).is_err());
    }

    #[test]
    fn passwords_are_checked_by_characters_not_bytes() {
        assert!(validate_password("şşşşşşşş").is_ok(), "eight Turkish letters are eight characters");
        assert!(validate_password("şşşşşşş").is_err());
        assert!(validate_password(&"a".repeat(MAX_PASSWORD_CHARS)).is_ok());
        assert!(validate_password(&"a".repeat(MAX_PASSWORD_CHARS + 1)).is_err());
        assert!(validate_password("          ").is_err(), "blank");
        assert!(validate_password("abcd\nefgh").is_err(), "control characters");
        assert!(validate_password("abcd\u{0}efgh").is_err());
    }

    #[test]
    fn a_broken_or_foreign_key_record_is_refused_without_a_panic() {
        let id = "0123456789abcdef0123456789abcdef";
        let sealed = seal_new(id, "doğru-şifre-1").unwrap();
        assert!(open(id, "doğru-şifre-1", "argon2id-v19-m16-t1-p1", &sealed).is_err(), "an unknown cost label is refused before any work");
        assert!(open(id, "doğru-şifre-1", "pbkdf2", &sealed).is_err());
        let short = Sealed { salt: sealed.salt.clone(), nonce: sealed.nonce[..23].to_vec(), wrapped: sealed.wrapped.clone() };
        assert!(open(id, "doğru-şifre-1", KDF, &short).is_err());
        let mut flipped = Sealed { salt: sealed.salt.clone(), nonce: sealed.nonce.clone(), wrapped: sealed.wrapped.clone() };
        flipped.wrapped[0] ^= 1;
        assert!(open(id, "doğru-şifre-1", KDF, &flipped).unwrap().is_none(), "a tampered key reads as a wrong password");
        let wire = sealed.to_wire();
        assert_eq!(wire.kdf, KDF);
        let back = Sealed::from_wire(&wire).unwrap();
        assert!(open(id, "doğru-şifre-1", KDF, &back).unwrap().is_some());
        assert!(Sealed::from_wire(&collective_protocol::api::Sealed { kdf: KDF.into(), salt: "zz".into(), nonce: wire.nonce.clone(), wrapped: wire.wrapped.clone() }).is_none());
        let vault = Vault::for_tests(id);
        assert!(vault.decrypt("x", &[0u8; 12], b"ciphertext").is_err());
        assert!(vault.decrypt("x", &[0u8; 24], b"").is_err());
    }

    mod secrets_table {
        use super::*;

        fn secrets() -> Connection {
            let conn = Connection::open_in_memory().unwrap();
            conn.execute_batch("CREATE TABLE secrets (name TEXT PRIMARY KEY, nonce BLOB NOT NULL, ciphertext BLOB NOT NULL)").unwrap();
            conn
        }

        #[test]
        fn secrets_are_sealed_per_name_and_move_to_a_new_key_intact() {
            let conn = secrets();
            let id = "0123456789abcdef0123456789abcdef";
            let old = Vault::for_tests(id);
            old.put(&conn, "openrouter", "sk-ilk").unwrap();
            old.put(&conn, "openrouter", "sk-ikinci").unwrap();
            old.put(&conn, "anthropic", "sk-ant").unwrap();
            assert_eq!(old.get(&conn, "openrouter").unwrap().unwrap().as_str(), "sk-ikinci");
            assert!(old.get(&conn, "missing").unwrap().is_none());
            let raw: Vec<u8> = conn.query_row("SELECT ciphertext FROM secrets WHERE name = 'anthropic'", [], |r| r.get(0)).unwrap();
            assert!(!raw.windows(6).any(|w| w == b"sk-ant"), "the stored value is not readable");
            conn.execute("UPDATE secrets SET name = 'swapped' WHERE name = 'anthropic'", []).unwrap();
            assert!(old.get(&conn, "swapped").is_err(), "a sealed value cannot be moved to another name");
            conn.execute("UPDATE secrets SET name = 'anthropic' WHERE name = 'swapped'", []).unwrap();
            let other = Vault::for_tests("fedcba9876543210fedcba9876543210");
            assert!(other.get(&conn, "anthropic").is_err(), "another profile's key reads nothing");
            let new = Vault::generate(id);
            assert!(!new.shares_key_with(&old));
            old.move_secrets(&conn, &new).unwrap();
            assert_eq!(new.get(&conn, "anthropic").unwrap().unwrap().as_str(), "sk-ant");
            assert_eq!(new.get(&conn, "openrouter").unwrap().unwrap().as_str(), "sk-ikinci");
            assert!(old.get(&conn, "anthropic").is_err(), "the old key no longer opens moved secrets");
            Vault::remove(&conn, "anthropic").unwrap();
            assert!(new.get(&conn, "anthropic").unwrap().is_none());
            assert_eq!(new.profile_id(), id);
        }

        #[test]
        fn a_secret_that_is_not_text_is_reported_as_corrupt() {
            let conn = secrets();
            let vault = Vault::for_tests("0123456789abcdef0123456789abcdef");
            let (nonce, ct) = vault.encrypt("binary", &[0xff, 0xfe, 0x00]).unwrap();
            conn.execute("INSERT INTO secrets VALUES ('binary', ?1, ?2)", params![nonce, ct]).unwrap();
            assert!(vault.get(&conn, "binary").is_err());
        }
    }
}
