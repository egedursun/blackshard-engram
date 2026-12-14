use argon2::{Algorithm, Argon2, Params, Version};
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
    let (memory, passes) = cost(kdf).ok_or_else(|| AppError::Internal(crate::t!("core.vault.unknown_kdf", kdf = kdf)))?;
    let params = Params::new(memory, passes, 1, Some(32)).map_err(|e| AppError::Internal(e.to_string()))?;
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

}
