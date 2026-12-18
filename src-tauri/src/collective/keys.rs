use crate::error::{AppError, AppResult};
use crate::profiles;
use crate::state::AppState;
use crate::vault::Vault;

const SECRET: &str = "collective-credit-key";

#[cfg(not(test))]
fn native(profile: &str) -> Option<keyring::Entry> {
    keyring::Entry::new("BlackShard", &format!("credit-key/{profile}")).ok()
}

#[cfg(test)]
fn native(_profile: &str) -> Option<keyring::Entry> {
    None
}

fn writes_keychain() -> bool {
    !cfg!(debug_assertions)
}

pub fn store(state: &AppState, vault: &Vault, key: &str) -> AppResult<()> {
    let profile = vault.profile_id();
    if let Some(entry) = native(profile).filter(|_| writes_keychain()) {
        if entry.set_password(key).is_ok() {
            return profiles::store_sealed_credit_key(&*state.registry_conn()?, profile, None);
        }
    }
    let (nonce, secret) = vault.encrypt(SECRET, key.as_bytes())?;
    profiles::store_sealed_credit_key(&*state.registry_conn()?, profile, Some((&nonce, &secret)))
}

pub fn load(state: &AppState, vault: &Vault) -> AppResult<Option<String>> {
    let profile = vault.profile_id();
    if let Some((nonce, secret)) = profiles::sealed_credit_key(&*state.registry_conn()?, profile)? {
        let plain = vault.decrypt(SECRET, &nonce, &secret)?;
        return String::from_utf8(plain.to_vec()).map(Some).map_err(|_| AppError::Internal(crate::t!("core.vault.secret_corrupt")));
    }
    let found = native(profile).and_then(|entry| entry.get_password().ok());
    if let Some(key) = found.as_deref().filter(|_| !writes_keychain()) {
        let (nonce, secret) = vault.encrypt(SECRET, key.as_bytes())?;
        profiles::store_sealed_credit_key(&*state.registry_conn()?, profile, Some((&nonce, &secret)))?;
    }
    Ok(found)
}

pub fn before_unlock(profile: &str) -> Option<String> {
    if !writes_keychain() {
        return None;
    }
    native(profile).and_then(|entry| entry.get_password().ok())
}

pub fn forget(registry: &rusqlite::Connection, profile: &str) -> AppResult<()> {
    if let Some(entry) = native(profile) {
        let _ = entry.delete_credential();
    }
    profiles::store_sealed_credit_key(registry, profile, None)
}
