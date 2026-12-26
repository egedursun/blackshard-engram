use chacha20poly1305::aead::{rand_core::RngCore, OsRng};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::error::{AppError, AppResult};

const CONFIG_KEY: &str = "serve.config";
const KEYS_KEY: &str = "serve.keys";
pub const DEFAULT_PORT: u16 = crate::rules::LOCAL.serve_port as u16;

pub fn default_url() -> String {
    format!("http://127.0.0.1:{DEFAULT_PORT}/mcp")
}
const KEY_PREFIX: &str = "bsk_";
const MAX_NAME_CHARS: usize = crate::rules::LOCAL.key_name_chars as usize;
pub const MAX_RATE_LIMIT: u32 = crate::rules::LOCAL.key_rate_limit_max as u32;
use collective_protocol::rules::MINUTE_MS;

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum McpMode {
    #[default]
    Persona,
    Narrator,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct Config {
    pub enabled: bool,
    pub port: u16,
    pub lan: bool,
    pub openai: bool,
    pub mcp: bool,
    pub mcp_mode: McpMode,
}

impl Default for Config {
    fn default() -> Self {
        Self { enabled: false, port: DEFAULT_PORT, lan: false, openai: true, mcp: true, mcp_mode: McpMode::Persona }
    }
}

impl Config {
    pub fn validate(self) -> AppResult<Self> {
        if self.port < 1024 {
            return Err(AppError::Validation(crate::t!("core.serve.port_range")));
        }
        Ok(self)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct StoredKey {
    id: String,
    name: String,
    hash: String,
    hint: String,
    created_at: i64,
    last_used_at: Option<i64>,
    #[serde(default)]
    expires_at: Option<i64>,
    #[serde(default)]
    rate_limit: Option<u32>,
    #[serde(default)]
    speaker: Option<String>,
    #[serde(default)]
    person: Option<String>,
    #[serde(default)]
    keep: bool,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct KeyLimits {
    pub rate_limit: Option<u32>,
    pub expires_at: Option<i64>,
}

impl KeyLimits {
    fn validate(self, now: i64) -> AppResult<Self> {
        if self.rate_limit.is_some_and(|r| r == 0 || r > MAX_RATE_LIMIT) {
            return Err(AppError::Validation(crate::t!("core.serve.rate_limit_range", max = MAX_RATE_LIMIT)));
        }
        if self.expires_at.is_some_and(|t| t <= now) {
            return Err(AppError::Validation(crate::t!("core.serve.expiry_past")));
        }
        Ok(self)
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct KeyView {
    pub id: String,
    pub name: String,
    pub hint: String,
    pub created_at: i64,
    pub last_used_at: Option<i64>,
    pub expires_at: Option<i64>,
    pub rate_limit: Option<u32>,
    pub speaker: Option<String>,
    pub person_id: Option<String>,
    pub keep: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Access {
    Denied,
    Expired,
    Granted { id: String, rate_limit: Option<u32> },
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatedKey {
    pub key: KeyView,
    pub secret: String,
}

fn hash(secret: &str) -> String {
    hex::encode(Sha256::digest(secret.as_bytes()))
}

fn same(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

fn view(k: &StoredKey) -> KeyView {
    KeyView { id: k.id.clone(), name: k.name.clone(), hint: k.hint.clone(), created_at: k.created_at, last_used_at: k.last_used_at, expires_at: k.expires_at, rate_limit: k.rate_limit, speaker: k.speaker.clone(), person_id: k.person.clone(), keep: k.keep }
}

pub fn load_config(conn: &Connection) -> AppResult<Config> {
    let raw = crate::db::get_setting(conn, CONFIG_KEY)?;
    Ok(crate::lenient::settings(raw.as_deref(), |c: &Config| c.validate().is_ok()))
}

pub fn config_saved(conn: &Connection) -> AppResult<bool> {
    Ok(crate::db::get_setting(conn, CONFIG_KEY)?.is_some())
}

pub fn first_free_port(taken: &[u16]) -> u16 {
    (DEFAULT_PORT..u16::MAX).find(|p| !taken.contains(p)).unwrap_or(DEFAULT_PORT)
}

pub fn save_config(conn: &Connection, config: Config) -> AppResult<Config> {
    let config = config.validate()?;
    crate::db::set_setting(conn, CONFIG_KEY, &serde_json::to_string(&config).map_err(|e| AppError::Internal(e.to_string()))?)?;
    Ok(config)
}

fn load_keys(conn: &Connection) -> AppResult<Vec<StoredKey>> {
    let raw = crate::db::get_setting(conn, KEYS_KEY)?;
    Ok(crate::lenient::list(raw.as_deref()))
}

fn changes() -> &'static tokio::sync::watch::Sender<u64> {
    static CHANGES: std::sync::OnceLock<tokio::sync::watch::Sender<u64>> = std::sync::OnceLock::new();
    CHANGES.get_or_init(|| tokio::sync::watch::channel(0).0)
}

pub fn keys_changed() {
    changes().send_modify(|v| *v += 1);
}

pub fn watch_keys() -> tokio::sync::watch::Receiver<u64> {
    changes().subscribe()
}

pub fn keys_version() -> u64 {
    *changes().borrow()
}

pub fn key_live(conn: &Connection, id: &str, now: i64) -> AppResult<bool> {
    Ok(load_keys(conn)?.iter().any(|k| k.id == id && k.expires_at.is_none_or(|t| now < t)))
}

fn save_keys(conn: &Connection, keys: &[StoredKey]) -> AppResult<()> {
    crate::db::set_setting(conn, KEYS_KEY, &serde_json::to_string(keys).map_err(|e| AppError::Internal(e.to_string()))?)
}

pub fn list_keys(conn: &Connection) -> AppResult<Vec<KeyView>> {
    Ok(load_keys(conn)?.iter().map(view).collect())
}

pub fn create_key(conn: &Connection, name: &str, limits: KeyLimits, now: i64) -> AppResult<CreatedKey> {
    let limits = limits.validate(now)?;
    let name: String = name.trim().chars().filter(|c| !c.is_control()).collect();
    if name.is_empty() {
        return Err(AppError::Validation(crate::t!("core.serve.key_name_required")));
    }
    if name.chars().count() > MAX_NAME_CHARS {
        return Err(AppError::Validation(crate::t!("core.serve.key_name_too_long", max = MAX_NAME_CHARS)));
    }
    let mut keys = load_keys(conn)?;
    let mut raw = [0u8; 24];
    OsRng.fill_bytes(&mut raw);
    let secret = format!("{KEY_PREFIX}{}", hex::encode(raw));
    let hint = format!("{KEY_PREFIX}…{}", &secret[secret.len() - 4..]);
    let stored = StoredKey { id: crate::chat::store::new_id(), name, hash: hash(&secret), hint, created_at: now, last_used_at: None, expires_at: limits.expires_at, rate_limit: limits.rate_limit, speaker: None, person: None, keep: false };
    keys.push(stored.clone());
    save_keys(conn, &keys)?;
    Ok(CreatedKey { key: view(&stored), secret })
}

pub fn update_key(conn: &Connection, id: &str, limits: KeyLimits, now: i64) -> AppResult<KeyView> {
    let limits = limits.validate(now)?;
    let mut keys = load_keys(conn)?;
    let key = keys.iter_mut().find(|k| k.id == id).ok_or_else(|| AppError::Validation(crate::t!("core.serve.key_not_found")))?;
    key.rate_limit = limits.rate_limit;
    key.expires_at = limits.expires_at;
    let updated = view(key);
    save_keys(conn, &keys)?;
    keys_changed();
    Ok(updated)
}

pub fn revoke_key(conn: &Connection, id: &str) -> AppResult<Vec<KeyView>> {
    let mut keys = load_keys(conn)?;
    let before = keys.len();
    keys.retain(|k| k.id != id);
    if keys.len() == before {
        return Err(AppError::Validation(crate::t!("core.serve.key_not_found")));
    }
    save_keys(conn, &keys)?;
    keys_changed();
    Ok(keys.iter().map(view).collect())
}

pub fn expire_all(conn: &Connection, now: i64) -> AppResult<usize> {
    let mut keys = load_keys(conn)?;
    let mut expired = 0;
    for key in keys.iter_mut().filter(|k| k.expires_at.is_none_or(|t| t > now)) {
        key.expires_at = Some(now);
        expired += 1;
    }
    if expired > 0 {
        save_keys(conn, &keys)?;
        keys_changed();
    }
    Ok(expired)
}

pub fn work_session(conn: &Connection, key: &str, speaker: Option<&str>, now: i64) -> AppResult<String> {
    let setting = format!("serve.work.{key}");
    let existing = crate::db::get_setting(conn, &setting)?.filter(|id| crate::chat::store::get_session(conn, id).ok().flatten().is_some());
    let session = match existing {
        Some(id) => id,
        None => {
            let name = list_keys(conn)?.into_iter().find(|k| k.id == key).map(|k| k.name).unwrap_or_default();
            let created = crate::chat::store::create_session(conn, &crate::t!("core.serve.work_title", name = name), now)?;
            crate::db::set_setting(conn, &setting, &created.id)?;
            created.id
        }
    };
    if let Some(name) = speaker {
        let current = crate::agent::session_speaker(conn, &session)?.map(|s| s.0);
        if current.as_deref() != Some(name) {
            crate::agent::set_session_speaker(conn, &session, Some(name), true, now)?;
        }
    }
    let person = key_person(conn, key)?;
    if crate::agent::person::of_session(conn, &session)? != person {
        crate::agent::person::bind_session(conn, &session, person.as_deref())?;
    }
    Ok(session)
}

pub const OWNER_SETTING: &str = "serve.owner.";

pub fn chat_owner(conn: &Connection, session: &str) -> Option<String> {
    crate::db::get_setting(conn, &format!("{OWNER_SETTING}{session}")).ok().flatten()
}

pub fn own_chat(conn: &Connection, session: &str, key: &str, speaker: Option<&str>, now: i64) -> AppResult<()> {
    crate::db::set_setting(conn, &format!("{OWNER_SETTING}{session}"), key)?;
    if let Some(name) = speaker {
        crate::agent::set_session_speaker(conn, session, Some(name), true, now)?;
    }
    if let Some(person) = key_person(conn, key)? {
        crate::agent::person::bind_session(conn, session, Some(&person))?;
    }
    Ok(())
}

pub fn key_of_work(conn: &Connection, session: &str) -> Option<String> {
    conn.query_row("SELECT substr(key, length('serve.work.') + 1) FROM settings WHERE key LIKE 'serve.work.%' AND value = ?1 LIMIT 1", [session], |r| r.get(0)).ok()
}

pub fn key_speaker(conn: &Connection, id: &str) -> AppResult<Option<String>> {
    Ok(load_keys(conn)?.into_iter().find(|k| k.id == id).and_then(|k| k.speaker))
}

fn scope_of(id: &str, name: &str) -> String {
    let label: String = name.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(24).collect();
    let tag: String = id.chars().take(6).collect();
    if label.is_empty() {
        format!(" #{tag}")
    } else {
        format!(" · {label} #{tag}")
    }
}

pub fn key_scope(conn: &Connection, id: &str) -> AppResult<String> {
    let name = load_keys(conn)?.into_iter().find(|k| k.id == id).map(|k| k.name).unwrap_or_default();
    Ok(scope_of(id, &name))
}

pub fn key_person(conn: &Connection, id: &str) -> AppResult<Option<String>> {
    Ok(load_keys(conn)?.into_iter().find(|k| k.id == id).and_then(|k| k.person))
}

pub fn scoped_person(conn: &Connection, speaker: &str) -> AppResult<Option<Option<String>>> {
    Ok(load_keys(conn)?.into_iter().find(|k| {
        let scope = scope_of(&k.id, &k.name);
        speaker.len() > scope.len() && speaker.ends_with(&scope)
    }).map(|k| k.person))
}

pub fn set_key_keep(conn: &Connection, id: &str, keep: bool) -> AppResult<KeyView> {
    let mut keys = load_keys(conn)?;
    let key = keys.iter_mut().find(|k| k.id == id).ok_or_else(|| AppError::Validation(crate::t!("core.serve.key_not_found")))?;
    key.keep = keep;
    let updated = view(key);
    save_keys(conn, &keys)?;
    Ok(updated)
}

pub fn key_keeps(conn: &Connection, id: &str) -> AppResult<bool> {
    Ok(load_keys(conn)?.into_iter().find(|k| k.id == id).is_some_and(|k| k.keep))
}

pub fn set_key_person(conn: &Connection, id: &str, person: Option<&str>) -> AppResult<KeyView> {
    let wanted = match person.map(str::trim).filter(|p| !p.is_empty()) {
        Some(raw) => {
            let pid = raw.to_ascii_lowercase();
            if !crate::chat::store::is_id(&pid) || !crate::people::exists(conn, &pid)? {
                return Err(AppError::Validation(crate::t!("core.serve.key_person_missing")));
            }
            Some(pid)
        }
        None => None,
    };
    let mut keys = load_keys(conn)?;
    let key = keys.iter_mut().find(|k| k.id == id).ok_or_else(|| AppError::Validation(crate::t!("core.serve.key_not_found")))?;
    let scope = scope_of(&key.id, &key.name);
    if key.person != wanted {
        key.person = wanted.clone();
        let updated = view(key);
        crate::db::atomically(conn, || {
            save_keys(conn, &keys)?;
            conn.execute(
                "UPDATE chat_sessions SET speaker_person = ?2 WHERE speaker IS NOT NULL AND length(speaker) > length(?1) AND substr(speaker, -length(?1)) = ?1",
                rusqlite::params![scope, wanted],
            )?;
            if let Some(work) = crate::db::get_setting(conn, &format!("serve.work.{id}"))? {
                crate::agent::person::bind_session(conn, &work, wanted.as_deref())?;
            }
            Ok(())
        })?;
        keys_changed();
        return Ok(updated);
    }
    Ok(view(key))
}

pub fn backfill_people(conn: &Connection) -> AppResult<()> {
    let mut keys = load_keys(conn)?;
    let mut changed = false;
    for key in keys.iter_mut().filter(|k| k.person.is_none()) {
        let Some(name) = key.speaker.clone() else { continue };
        let seen = crate::agent::scoped(&name, Some(&scope_of(&key.id, &key.name)));
        let found = crate::agent::person::candidates(conn, &name, Some(&crate::agent::speaker_key(&seen)))?;
        if let [only] = found.as_slice() {
            if !only.person_id.starts_with(crate::agent::person::POST) {
                key.person = Some(only.person_id.clone());
                changed = true;
            }
        }
    }
    if changed {
        save_keys(conn, &keys)?;
    }
    Ok(())
}

pub fn bound_speaker(conn: &Connection, id: &str) -> AppResult<Option<String>> {
    let scope = key_scope(conn, id)?;
    Ok(key_speaker(conn, id)?.map(|name| crate::agent::scoped(&name, Some(&scope))))
}

pub fn set_key_speaker(conn: &Connection, id: &str, speaker: Option<&str>) -> AppResult<Vec<KeyView>> {
    let mut keys = load_keys(conn)?;
    let key = keys.iter_mut().find(|k| k.id == id).ok_or_else(|| AppError::Validation(crate::t!("core.serve.key_not_found")))?;
    let wanted = speaker.and_then(crate::agent::clean_speaker);
    if key.speaker != wanted {
        key.speaker = wanted;
        save_keys(conn, &keys)?;
        keys_changed();
    }
    Ok(keys.iter().map(view).collect())
}

pub fn forget_key_speaker(conn: &Connection, id: &str) -> AppResult<bool> {
    if key_speaker(conn, id)?.is_none() {
        return Ok(false);
    }
    set_key_speaker(conn, id, None)?;
    Ok(true)
}

pub fn authorize(conn: &Connection, secret: &str, now: i64) -> AppResult<Access> {
    if !secret.starts_with(KEY_PREFIX) {
        return Ok(Access::Denied);
    }
    let presented = hash(secret);
    let mut keys = load_keys(conn)?;
    let Some(key) = keys.iter_mut().find(|k| same(k.hash.as_bytes(), presented.as_bytes())) else { return Ok(Access::Denied) };
    if key.expires_at.is_some_and(|t| now >= t) {
        return Ok(Access::Expired);
    }
    let access = Access::Granted { id: key.id.clone(), rate_limit: key.rate_limit };
    if key.last_used_at.is_none_or(|t| now - t > MINUTE_MS) {
        key.last_used_at = Some(now);
        save_keys(conn, &keys)?;
    }
    Ok(access)
}

#[derive(Default)]
pub struct Limiter(std::sync::Mutex<std::collections::HashMap<String, std::collections::VecDeque<i64>>>);

impl Limiter {
    pub fn admit(&self, id: &str, limit: u32, cost: usize, now: i64) -> Result<(), u64> {
        if cost == 0 {
            return Ok(());
        }
        let mut map = self.0.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let window = map.entry(id.to_string()).or_default();
        while window.front().is_some_and(|t| now - t >= MINUTE_MS) {
            window.pop_front();
        }
        if window.len() + cost > limit as usize {
            let oldest = window.front().copied().unwrap_or(now);
            return Err(((MINUTE_MS - (now - oldest)).max(0) as u64).div_ceil(1000).max(1));
        }
        window.extend(std::iter::repeat_n(now, cost));
        Ok(())
    }

    pub fn clear(&self) {
        self.0.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clear();
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_new_profile_gets_the_first_port_no_other_profile_uses() {
        assert_eq!(super::first_free_port(&[]), super::DEFAULT_PORT);
        assert_eq!(super::first_free_port(&[7731, 7733]), 7732);
        assert_eq!(super::first_free_port(&[7731, 7732]), 7733);
    }

    use super::*;

    #[test]
    fn a_name_given_through_a_key_belongs_to_that_key_and_cannot_borrow_anyone_elses_memory() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("CREATE TABLE settings (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL)").unwrap();
        let laptop = create_key(&conn, "Laptop", KeyLimits::default(), 1).unwrap().key;
        let phone = create_key(&conn, "Laptop", KeyLimits::default(), 1).unwrap().key;
        let (a, b) = (key_scope(&conn, &laptop.id).unwrap(), key_scope(&conn, &phone.id).unwrap());
        assert_ne!(a, b, "two keys with the same name still keep their speakers apart");
        assert!(a.starts_with(" · Laptop #") && a.ends_with(&laptop.id[..6]));
        let claimed = crate::agent::SpeakerCell::bound(Some("Ayşe".into()), true, a.clone(), &laptop.id);
        assert_eq!(claimed.plain().as_deref(), Some("Ayşe"));
        let as_seen = claimed.get().unwrap();
        assert_ne!(crate::agent::speaker_key(&as_seen), crate::agent::speaker_key("Ayşe"), "claiming a name through a key never reaches what that person said in the app");
        let other = crate::agent::SpeakerCell::bound(Some("Ayşe".into()), true, b, &phone.id);
        assert_ne!(crate::agent::speaker_key(&other.get().unwrap()), crate::agent::speaker_key(&as_seen), "nor what was said through another key");
        let forged = crate::agent::SpeakerCell::bound(Some(as_seen.clone()), false, key_scope(&conn, &phone.id).unwrap(), &phone.id);
        assert_ne!(crate::agent::speaker_key(&forged.get().unwrap()), crate::agent::speaker_key(&as_seen), "typing another key's full name doesn't help either");
        assert!(crate::agent::scoped(&"x".repeat(200), Some(&a)).chars().count() <= crate::agent::MAX_SPEAKER);
        assert_eq!(bound_speaker(&conn, &laptop.id).unwrap(), None);
        set_key_speaker(&conn, &laptop.id, Some("Ayşe")).unwrap();
        assert_eq!(bound_speaker(&conn, &laptop.id).unwrap(), Some(format!("Ayşe{a}")));
        assert_eq!(key_speaker(&conn, &laptop.id).unwrap().as_deref(), Some("Ayşe"), "the key list still shows the plain name");
        assert_eq!(key_scope(&conn, "abcdef0123").unwrap(), " #abcdef", "a key that is gone still keeps its own tag");
    }

    #[test]
    fn keys_are_stored_hashed_and_revocable() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("CREATE TABLE settings (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL)").unwrap();
        let created = create_key(&conn, "  Open WebUI ", KeyLimits::default(), 1).unwrap();
        assert!(created.secret.starts_with("bsk_") && created.secret.len() == 52);
        assert_eq!(created.key.name, "Open WebUI");
        assert!(!crate::db::get_setting(&conn, KEYS_KEY).unwrap().unwrap().contains(&created.secret), "the secret itself must never be stored");
        assert_eq!(authorize(&conn, &created.secret, 2).unwrap(), Access::Granted { id: created.key.id.clone(), rate_limit: None });
        assert_eq!(authorize(&conn, "bsk_000000000000000000000000000000000000000000000000", 2).unwrap(), Access::Denied);
        assert_eq!(authorize(&conn, "sk-something", 2).unwrap(), Access::Denied);
        assert_eq!(list_keys(&conn).unwrap()[0].last_used_at, Some(2));
        assert_eq!(key_speaker(&conn, &created.key.id).unwrap(), None);
        let listed = set_key_speaker(&conn, &created.key.id, Some("  Ayşe   Yılmaz ")).unwrap();
        assert_eq!(listed[0].speaker.as_deref(), Some("Ayşe Yılmaz"), "the person using a key is remembered with it");
        assert_eq!(key_speaker(&conn, &created.key.id).unwrap().as_deref(), Some("Ayşe Yılmaz"));
        set_key_speaker(&conn, &created.key.id, None).unwrap();
        assert_eq!(key_speaker(&conn, &created.key.id).unwrap(), None);
        set_key_speaker(&conn, &created.key.id, Some("Mehmet")).unwrap();
        revoke_key(&conn, &created.key.id).unwrap();
        assert_eq!(key_speaker(&conn, &created.key.id).unwrap(), None, "revoking a key forgets who used it");
        assert_eq!(authorize(&conn, &created.secret, 3).unwrap(), Access::Denied);
        assert!(create_key(&conn, "   ", KeyLimits::default(), 4).is_err());
        assert!(save_config(&conn, Config { enabled: true, port: 80, ..Config::default() }).is_err());
        assert_eq!(load_config(&conn).unwrap(), Config::default());
        crate::db::set_setting(&conn, CONFIG_KEY, r#"{"enabled":true,"port":7800,"lan":false}"#).unwrap();
        let old = load_config(&conn).unwrap();
        assert!(old.enabled && old.port == 7800 && old.openai && old.mcp && old.mcp_mode == McpMode::Persona, "settings saved before MCP existed must keep working");
    }

    #[test]
    fn keys_can_expire_and_carry_a_rate_limit() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("CREATE TABLE settings (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL)").unwrap();
        assert!(create_key(&conn, "x", KeyLimits { rate_limit: Some(0), expires_at: None }, 10).is_err());
        assert!(create_key(&conn, "x", KeyLimits { rate_limit: Some(MAX_RATE_LIMIT + 1), expires_at: None }, 10).is_err());
        assert!(create_key(&conn, "x", KeyLimits { rate_limit: None, expires_at: Some(10) }, 10).is_err());
        let created = create_key(&conn, "Script", KeyLimits { rate_limit: Some(2), expires_at: Some(1_000) }, 10).unwrap();
        assert_eq!((created.key.rate_limit, created.key.expires_at), (Some(2), Some(1_000)));
        assert!(matches!(authorize(&conn, &created.secret, 999).unwrap(), Access::Granted { rate_limit: Some(2), .. }));
        assert_eq!(authorize(&conn, &created.secret, 1_000).unwrap(), Access::Expired);
        let updated = update_key(&conn, &created.key.id, KeyLimits { rate_limit: None, expires_at: None }, 2_000).unwrap();
        assert_eq!((updated.rate_limit, updated.expires_at), (None, None));
        assert!(matches!(authorize(&conn, &created.secret, 5_000).unwrap(), Access::Granted { rate_limit: None, .. }));
        assert!(update_key(&conn, "missing", KeyLimits::default(), 1).is_err());
        crate::db::set_setting(&conn, KEYS_KEY, r#"[{"id":"a","name":"Old","hash":"00","hint":"bsk_…0000","createdAt":1,"lastUsedAt":null}]"#).unwrap();
        assert_eq!(list_keys(&conn).unwrap()[0].rate_limit, None, "keys saved before limits existed must keep working");
    }

    #[test]
    fn the_rate_limiter_uses_a_sliding_minute() {
        let limiter = Limiter::default();
        assert!(limiter.admit("k", 2, 1, 0).is_ok());
        assert!(limiter.admit("k", 2, 1, 10_000).is_ok());
        assert_eq!(limiter.admit("k", 2, 1, 20_000), Err(40));
        assert!(limiter.admit("other", 2, 1, 20_000).is_ok(), "limits are per key");
        assert!(limiter.admit("k", 2, 0, 20_000).is_ok(), "free requests are never limited");
        assert!(limiter.admit("k", 2, 1, 60_000).is_ok(), "the oldest request left the window");
        assert!(limiter.admit("k", 2, 3, 200_000).is_err(), "a batch larger than the limit is refused");
    }

    mod integration {
        use super::*;

        #[test]
        fn each_key_keeps_one_work_conversation_marked_as_a_connection() {
            let root = crate::testing::TempDir::new("serve-work");
            let profile = "0123456789abcdef0123456789abcdef";
            let data = crate::user_data::UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap();
            let conn = data.conn().unwrap();
            let key = create_key(&conn, "Open WebUI", KeyLimits::default(), 1).unwrap().key.id;
            let work = work_session(&conn, &key, Some("Ayşe"), 2).unwrap();
            assert_eq!(work_session(&conn, &key, None, 3).unwrap(), work, "the same key always works in the same conversation");
            let plain = crate::chat::store::create_session(&conn, "Sohbet", 4).unwrap();
            let listed = crate::chat::store::list_sessions(&conn).unwrap();
            let found = listed.iter().find(|s| s.id == work).unwrap();
            assert!(found.connection && found.title.contains("Open WebUI") && found.speaker.as_deref() == Some("Ayşe"));
            assert!(!listed.iter().find(|s| s.id == plain.id).unwrap().connection);
            drop(conn);
        }
    }
}
