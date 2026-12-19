use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};
use crate::profiles;
use crate::state::AppState;

const SEALED: &str = "mobile-secrets";

#[derive(Serialize, Deserialize, Clone, Copy, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Mode {
    #[default]
    Local,
    Managed,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct Push {
    pub endpoint: String,
    pub p256dh: String,
    pub auth: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct Device {
    pub id: String,
    pub name: String,
    pub paired_at: i64,
    #[serde(default)]
    pub last_seen: Option<i64>,
    #[serde(default)]
    pub push: Option<Push>,
    #[serde(default = "trusted_by_default")]
    pub trusted: bool,
}

fn trusted_by_default() -> bool {
    true
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct Secrets {
    pub key: Vec<u8>,
    pub cert: String,
    pub port: u16,
    #[serde(default)]
    pub mode: Mode,
    #[serde(default)]
    pub vapid: Vec<u8>,
    #[serde(default)]
    pub devices: Vec<Device>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Store {
    Keychain,
    Sealed,
}

#[cfg(not(test))]
fn native(profile: &str) -> Option<keyring::Entry> {
    keyring::Entry::new("BlackShard", &format!("mobile/{profile}")).ok()
}

#[cfg(test)]
fn native(_profile: &str) -> Option<keyring::Entry> {
    None
}

fn writes_keychain() -> bool {
    !cfg!(debug_assertions)
}

fn keychain(profile: &str) -> Option<keyring::Entry> {
    native(profile).filter(|_| writes_keychain())
}

pub fn before_unlock(state: &AppState, profile: &str) -> AppResult<Option<Secrets>> {
    if profiles::sealed_mobile(&*state.registry_conn()?, profile)?.is_some() {
        return Ok(None);
    }
    let Some(text) = keychain(profile).and_then(|entry| entry.get_password().ok()) else { return Ok(None) };
    serde_json::from_str(&text).map(Some).map_err(|e| AppError::Internal(e.to_string()))
}

pub fn load(state: &AppState, profile: &str) -> AppResult<Option<(Secrets, Store)>> {
    if let Some((nonce, secret)) = profiles::sealed_mobile(&*state.registry_conn()?, profile)? {
        let Some(runtime) = state.runtime(profile) else { return Ok(None) };
        let plain = runtime.data.vault.decrypt(SEALED, &nonce, &secret)?;
        let secrets = serde_json::from_slice(&plain).map_err(|e| AppError::Internal(e.to_string()))?;
        return Ok(Some((secrets, Store::Sealed)));
    }
    Ok(before_unlock(state, profile)?.map(|secrets| (secrets, Store::Keychain)))
}

pub fn save(state: &AppState, profile: &str, secrets: &Secrets) -> AppResult<Store> {
    let text = serde_json::to_string(secrets).map_err(|e| AppError::Internal(e.to_string()))?;
    let sealed_now = profiles::sealed_mobile(&*state.registry_conn()?, profile)?.is_some();
    if !sealed_now {
        if let Some(entry) = keychain(profile) {
            if entry.set_password(&text).is_ok() {
                return Ok(Store::Keychain);
            }
        }
    }
    let runtime = state.runtime(profile).ok_or_else(|| AppError::Validation(crate::t!("core.mobile.locked")))?;
    let (nonce, secret) = runtime.data.vault.encrypt(SEALED, text.as_bytes())?;
    profiles::store_sealed_mobile(&*state.registry_conn()?, profile, Some((&nonce, &secret)))?;
    Ok(Store::Sealed)
}

pub fn untrust_revoked(registry: &rusqlite::Connection, profile: &str, secrets: &mut Secrets) -> AppResult<()> {
    let revoked = profiles::revoked_mobile(registry, profile)?;
    for device in secrets.devices.iter_mut().filter(|d| revoked.contains(&d.id)) {
        device.trusted = false;
    }
    Ok(())
}

pub fn forget(registry: &rusqlite::Connection, profile: &str) -> AppResult<()> {
    if let Some(entry) = native(profile) {
        let _ = entry.delete_credential();
    }
    profiles::forget_mobile_revocations(registry, profile)?;
    profiles::store_sealed_mobile(registry, profile, None)
}

#[cfg(test)]
mod tests {
    use super::{Device, Secrets};

    fn phone(trusted: bool) -> Secrets {
        Secrets { devices: vec![Device { id: "phone".into(), name: String::new(), paired_at: 0, last_seen: None, push: None, trusted }], ..Secrets::default() }
    }

    mod integration {
        use super::*;

        #[test]
        fn a_phone_revoked_while_the_profile_is_locked_stays_revoked_after_a_restart() {
            let dir = std::env::temp_dir().join(format!("bs-revoked-{}", uuid::Uuid::new_v4().simple()));
            std::fs::create_dir_all(&dir).unwrap();
            let path = dir.join("profiles.db");
            crate::profiles::revoke_mobile(&crate::profiles::open(&path).unwrap(), "locked", "phone").unwrap();
            let restarted = crate::profiles::open(&path).unwrap();
            let mut stale = phone(true);
            super::super::untrust_revoked(&restarted, "locked", &mut stale).unwrap();
            assert!(!stale.devices[0].trusted, "the sealed copy still says trusted, the record wins");
            let mut elsewhere = phone(true);
            super::super::untrust_revoked(&restarted, "other", &mut elsewhere).unwrap();
            assert!(elsewhere.devices[0].trusted, "another profile is not touched");
            crate::profiles::restore_mobile(&restarted, "locked", "phone").unwrap();
            drop(restarted);
            let mut granted = phone(true);
            super::super::untrust_revoked(&crate::profiles::open(&path).unwrap(), "locked", &mut granted).unwrap();
            assert!(granted.devices[0].trusted, "a password or QR grant clears the record");
            let _ = std::fs::remove_dir_all(&dir);
        }
    }
}
