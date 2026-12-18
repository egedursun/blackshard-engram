
use std::path::Path;

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};

pub const MAX_NAME_CHARS: usize = 256;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Gender {
    Male,
    Female,
    #[default]
    Other,
}

impl Gender {
    pub fn code(self) -> &'static str {
        match self {
            Gender::Male => "male",
            Gender::Female => "female",
            Gender::Other => "other",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim() {
            "male" => Some(Gender::Male),
            "female" => Some(Gender::Female),
            "other" => Some(Gender::Other),
            _ => None,
        }
    }

    pub fn require(raw: &str) -> AppResult<Self> {
        Self::parse(raw).ok_or_else(|| AppError::Validation(crate::t!("core.profile.gender_required")))
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub id: String,
    pub display_name: String,
    pub created_at: i64,
    pub last_signed_in_at: Option<i64>,
    pub birth_date: Option<String>,
    pub password_change_required: bool,
    pub language: String,
    pub gender: Gender,
}

pub struct Credentials {
    pub kdf: String,
    pub sealed: crate::vault::Sealed,
    pub locked_until: Option<i64>,
}

const LOCK_FREE_ATTEMPTS: i64 = collective_protocol::rules::RULES.lock_free_attempts;
const LOCK_BASE_MS: i64 = collective_protocol::rules::RULES.lock_base_ms();
const LOCK_MAX_MS: i64 = collective_protocol::rules::RULES.lock_max_ms();

const MIGRATIONS: &[(i64, &str)] = &[(
    1,
    "
    CREATE TABLE profiles (
        id                  TEXT    PRIMARY KEY NOT NULL
                                    CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        display_name        TEXT    NOT NULL
                                    CHECK (length(display_name) BETWEEN 1 AND 40),
        created_at          INTEGER NOT NULL,
        last_signed_in_at   INTEGER
    );
    CREATE UNIQUE INDEX profiles_name_unique ON profiles(lower(display_name));
    ",
),
(
    2,
    "
    CREATE TABLE profiles_v2 (
        id                  TEXT    PRIMARY KEY NOT NULL
                                    CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
        display_name        TEXT    NOT NULL
                                    CHECK (length(display_name) BETWEEN 1 AND 256),
        created_at          INTEGER NOT NULL,
        last_signed_in_at   INTEGER
    );
    INSERT INTO profiles_v2 SELECT id, display_name, created_at, last_signed_in_at FROM profiles;
    DROP TABLE profiles;
    ALTER TABLE profiles_v2 RENAME TO profiles;
    CREATE UNIQUE INDEX profiles_name_unique ON profiles(lower(display_name));
    ",
),
(
    3,
    "
    ALTER TABLE profiles ADD COLUMN birth_date TEXT
        CHECK (birth_date IS NULL OR length(birth_date) = 10);
    ",
),
(
    4,
    "
    ALTER TABLE profiles ADD COLUMN kdf TEXT;
    ALTER TABLE profiles ADD COLUMN kdf_salt BLOB;
    ALTER TABLE profiles ADD COLUMN key_nonce BLOB;
    ALTER TABLE profiles ADD COLUMN wrapped_key BLOB;
    ALTER TABLE profiles ADD COLUMN password_change_required INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE profiles ADD COLUMN failed_attempts INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE profiles ADD COLUMN locked_until INTEGER;
    ",
),
(
    5,
    "
    ALTER TABLE profiles ADD COLUMN language TEXT NOT NULL DEFAULT 'tr';
    ",
),
(
    6,
    "
    ALTER TABLE profiles ADD COLUMN gender TEXT NOT NULL DEFAULT 'other' CHECK (gender IN ('male', 'female', 'other'));
    ",
),
(
    7,
    "
    ALTER TABLE profiles ADD COLUMN ancestors TEXT NOT NULL DEFAULT '[]'
        CHECK (json_valid(ancestors) AND json_type(ancestors) = 'array');
    ALTER TABLE profiles ADD COLUMN identity_public BLOB
        CHECK (identity_public IS NULL OR length(identity_public) = 32);
    ALTER TABLE profiles ADD COLUMN identity_nonce BLOB;
    ALTER TABLE profiles ADD COLUMN identity_secret BLOB;
    ",
),
(
    8,
    "
    ALTER TABLE profiles ADD COLUMN credit_key_nonce BLOB;
    ALTER TABLE profiles ADD COLUMN credit_key_secret BLOB;
    ",
),
(
    9,
    "
    ALTER TABLE profiles ADD COLUMN mobile_nonce BLOB;
    ALTER TABLE profiles ADD COLUMN mobile_secret BLOB;
    ",
),
(
    10,
    "
    CREATE TABLE mobile_revoked (
        profile TEXT NOT NULL,
        device TEXT NOT NULL,
        PRIMARY KEY (profile, device)
    );
    ",
)];

fn latest() -> i64 {
    MIGRATIONS.last().map(|m| m.0).unwrap_or(0)
}

pub fn newer_than_app(path: &Path) -> bool {
    path.is_file()
        && rusqlite::Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
            .and_then(|conn| conn.pragma_query_value(None, "user_version", |row| row.get::<_, i64>(0)))
            .is_ok_and(|version| version > latest())
}

pub fn open(path: &Path) -> AppResult<Connection> {
    let conn = crate::db::connect(path)?;
    crate::db::refuse_newer(&conn, latest())?;
    crate::db::migrate(&conn, MIGRATIONS)?;
    secure_legacy(&conn)?;
    Ok(conn)
}

fn secure_legacy(conn: &Connection) -> AppResult<()> {
    let ids: Vec<String> = {
        let mut stmt = conn.prepare("SELECT id FROM profiles WHERE wrapped_key IS NULL")?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
        rows.collect::<Result<Vec<_>, _>>()?
    };
    for id in ids {
        let sealed = crate::vault::seal_new(&id, crate::vault::LEGACY_PASSWORD)?;
        conn.execute(
            "UPDATE profiles SET kdf = ?2, kdf_salt = ?3, key_nonce = ?4, wrapped_key = ?5, password_change_required = 1
             WHERE id = ?1 AND wrapped_key IS NULL",
            params![id, crate::vault::KDF, sealed.salt, sealed.nonce, sealed.wrapped],
        )?;
    }
    Ok(())
}

pub fn credentials(conn: &Connection, id: &str) -> AppResult<Option<Credentials>> {
    Ok(conn
        .query_row(
            "SELECT kdf, kdf_salt, key_nonce, wrapped_key, locked_until FROM profiles WHERE id = ?1 AND wrapped_key IS NOT NULL",
            params![id],
            |r| {
                Ok(Credentials {
                    kdf: r.get(0)?,
                    sealed: crate::vault::Sealed { salt: r.get(1)?, nonce: r.get(2)?, wrapped: r.get(3)? },
                    locked_until: r.get(4)?,
                })
            },
        )
        .optional()?)
}

pub fn store_credentials(conn: &Connection, id: &str, sealed: &crate::vault::Sealed, change_required: bool) -> AppResult<()> {
    conn.execute(
        "UPDATE profiles SET kdf = ?2, kdf_salt = ?3, key_nonce = ?4, wrapped_key = ?5, password_change_required = ?6,
                failed_attempts = 0, locked_until = NULL
         WHERE id = ?1",
        params![id, crate::vault::KDF, sealed.salt, sealed.nonce, sealed.wrapped, change_required as i64],
    )?;
    Ok(())
}

pub fn lock_message(locked_until: i64, now_ms: i64) -> String {
    let secs = ((locked_until - now_ms).max(0) + 999) / 1000;
    if secs >= 60 {
        crate::t!("core.profiles.locked_minutes", minutes = (secs + 59) / 60)
    } else {
        crate::t!("core.profiles.locked_seconds", seconds = secs)
    }
}

pub fn record_failure(conn: &Connection, id: &str, now_ms: i64) -> AppResult<String> {
    let attempts: i64 = conn.query_row(
        "UPDATE profiles SET failed_attempts = failed_attempts + 1 WHERE id = ?1 RETURNING failed_attempts",
        params![id],
        |r| r.get(0),
    )?;
    if attempts >= LOCK_FREE_ATTEMPTS {
        let exponent = (attempts - LOCK_FREE_ATTEMPTS).min(10) as u32;
        let lock = (LOCK_BASE_MS.saturating_mul(1i64 << exponent)).min(LOCK_MAX_MS);
        let until = now_ms + lock;
        conn.execute("UPDATE profiles SET locked_until = ?2 WHERE id = ?1", params![id, until])?;
        return Ok(lock_message(until, now_ms));
    }
    let left = LOCK_FREE_ATTEMPTS - attempts;
    Ok(crate::t!("core.profiles.wrong_password_left", left = left))
}

pub fn clear_failures(conn: &Connection, id: &str) -> AppResult<()> {
    conn.execute("UPDATE profiles SET failed_attempts = 0, locked_until = NULL WHERE id = ?1", params![id])?;
    Ok(())
}

pub fn normalize_name(raw: &str) -> AppResult<String> {
    let name = raw.trim();
    if name.is_empty() {
        return Err(AppError::Validation(crate::t!("core.profiles.name_empty")));
    }
    if name.chars().count() > MAX_NAME_CHARS {
        return Err(AppError::Validation(crate::t!("core.profiles.name_too_long", max = MAX_NAME_CHARS)));
    }
    if name.chars().any(|c| c.is_control()) {
        return Err(AppError::Validation(crate::t!("core.profiles.name_control_chars")));
    }
    Ok(name.to_string())
}

pub fn is_valid_id(id: &str) -> bool {
    id.len() == 32 && id.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn map_profile(row: &rusqlite::Row<'_>) -> rusqlite::Result<Profile> {
    Ok(Profile {
        id: row.get(0)?,
        display_name: row.get(1)?,
        created_at: row.get(2)?,
        last_signed_in_at: row.get(3)?,
        birth_date: row.get(4)?,
        password_change_required: row.get::<_, i64>(5)? != 0,
        language: row.get(6)?,
        gender: Gender::parse(&row.get::<_, String>(7)?).unwrap_or_default(),
    })
}

pub fn list(conn: &Connection) -> AppResult<Vec<Profile>> {
    let mut stmt = conn.prepare(
        "SELECT id, display_name, created_at, last_signed_in_at, birth_date, password_change_required, language, gender FROM profiles
         ORDER BY COALESCE(last_signed_in_at, created_at) DESC",
    )?;
    let rows = stmt.query_map([], map_profile)?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn get(conn: &Connection, id: &str) -> AppResult<Option<Profile>> {
    Ok(conn
        .query_row(
            "SELECT id, display_name, created_at, last_signed_in_at, birth_date, password_change_required, language, gender FROM profiles WHERE id = ?1",
            params![id],
            map_profile,
        )
        .optional()?)
}

pub struct NewProfile<'a> {
    pub id: &'a str,
    pub display_name: &'a str,
    pub birth_date: Option<&'a str>,
    pub created_at: i64,
    pub kdf: &'a str,
    pub sealed: &'a crate::vault::Sealed,
    pub language: crate::i18n::Lang,
    pub gender: Gender,
    pub ancestors: &'a [String],
    pub identity: &'a crate::identity::Sealed,
}

pub fn insert(conn: &Connection, p: &NewProfile<'_>) -> AppResult<Profile> {
    let ancestors = serde_json::to_string(p.ancestors).map_err(|e| AppError::Internal(e.to_string()))?;
    let result = conn.execute(
        "INSERT INTO profiles (id, display_name, created_at, birth_date, kdf, kdf_salt, key_nonce, wrapped_key, language, gender, ancestors, identity_public, identity_nonce, identity_secret)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
        params![p.id, p.display_name, p.created_at, p.birth_date, p.kdf, p.sealed.salt, p.sealed.nonce, p.sealed.wrapped, p.language.code(), p.gender.code(), ancestors, p.identity.public, p.identity.nonce, p.identity.secret],
    );
    match result {
        Ok(_) => Ok(Profile {
            id: p.id.to_string(),
            display_name: p.display_name.to_string(),
            created_at: p.created_at,
            last_signed_in_at: None,
            birth_date: p.birth_date.map(str::to_string),
            password_change_required: false,
            language: p.language.code().to_string(),
            gender: p.gender,
        }),
        Err(rusqlite::Error::SqliteFailure(err, _))
            if err.code == rusqlite::ErrorCode::ConstraintViolation =>
        {
            Err(AppError::Validation(crate::t!("core.profiles.name_taken")))
        }
        Err(e) => Err(AppError::Db(e)),
    }
}

pub fn ancestors(conn: &Connection, id: &str) -> AppResult<Vec<String>> {
    let raw: String = conn.query_row("SELECT ancestors FROM profiles WHERE id = ?1", params![id], |r| r.get(0))?;
    serde_json::from_str(&raw).map_err(|e| AppError::Internal(e.to_string()))
}

pub fn has_identity(conn: &Connection, id: &str) -> AppResult<bool> {
    Ok(conn.query_row("SELECT identity_public IS NOT NULL FROM profiles WHERE id = ?1", params![id], |r| r.get(0)).optional()?.unwrap_or(false))
}

pub fn store_identity(conn: &Connection, id: &str, identity: &crate::identity::Sealed) -> AppResult<()> {
    conn.execute(
        "UPDATE profiles SET identity_public = ?2, identity_nonce = ?3, identity_secret = ?4 WHERE id = ?1 AND identity_public IS NULL",
        params![id, identity.public, identity.nonce, identity.secret],
    )?;
    Ok(())
}

pub fn identity(conn: &Connection, id: &str) -> AppResult<Option<crate::identity::Sealed>> {
    let found = conn
        .query_row("SELECT identity_public, identity_nonce, identity_secret FROM profiles WHERE id = ?1", params![id], |r| {
            Ok(match (r.get::<_, Option<Vec<u8>>>(0)?, r.get::<_, Option<Vec<u8>>>(1)?, r.get::<_, Option<Vec<u8>>>(2)?) {
                (Some(public), Some(nonce), Some(secret)) => Some(crate::identity::Sealed { public, nonce, secret }),
                _ => None,
            })
        })
        .optional()?;
    Ok(found.flatten())
}

pub fn sealed_credit_key(conn: &Connection, id: &str) -> AppResult<Option<(Vec<u8>, Vec<u8>)>> {
    let found = conn
        .query_row("SELECT credit_key_nonce, credit_key_secret FROM profiles WHERE id = ?1", params![id], |r| Ok(r.get::<_, Option<Vec<u8>>>(0)?.zip(r.get::<_, Option<Vec<u8>>>(1)?)))
        .optional()?;
    Ok(found.flatten())
}

pub fn store_sealed_credit_key(conn: &Connection, id: &str, sealed: Option<(&[u8], &[u8])>) -> AppResult<()> {
    let (nonce, secret) = sealed.unzip();
    conn.execute("UPDATE profiles SET credit_key_nonce = ?2, credit_key_secret = ?3 WHERE id = ?1", params![id, nonce, secret])?;
    Ok(())
}

pub fn sealed_mobile(conn: &Connection, id: &str) -> AppResult<Option<(Vec<u8>, Vec<u8>)>> {
    let found = conn
        .query_row("SELECT mobile_nonce, mobile_secret FROM profiles WHERE id = ?1", params![id], |r| Ok(r.get::<_, Option<Vec<u8>>>(0)?.zip(r.get::<_, Option<Vec<u8>>>(1)?)))
        .optional()?;
    Ok(found.flatten())
}

pub fn store_sealed_mobile(conn: &Connection, id: &str, sealed: Option<(&[u8], &[u8])>) -> AppResult<()> {
    let (nonce, secret) = sealed.unzip();
    conn.execute("UPDATE profiles SET mobile_nonce = ?2, mobile_secret = ?3 WHERE id = ?1", params![id, nonce, secret])?;
    Ok(())
}

pub fn revoke_mobile(conn: &Connection, profile: &str, device: &str) -> AppResult<()> {
    conn.execute("INSERT OR IGNORE INTO mobile_revoked (profile, device) VALUES (?1, ?2)", params![profile, device])?;
    Ok(())
}

pub fn restore_mobile(conn: &Connection, profile: &str, device: &str) -> AppResult<()> {
    conn.execute("DELETE FROM mobile_revoked WHERE profile = ?1 AND device = ?2", params![profile, device])?;
    Ok(())
}

pub fn revoked_mobile(conn: &Connection, profile: &str) -> AppResult<std::collections::HashSet<String>> {
    let mut stmt = conn.prepare("SELECT device FROM mobile_revoked WHERE profile = ?1")?;
    let rows = stmt.query_map(params![profile], |r| r.get::<_, String>(0))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn forget_mobile_revocations(conn: &Connection, profile: &str) -> AppResult<()> {
    conn.execute("DELETE FROM mobile_revoked WHERE profile = ?1", params![profile])?;
    Ok(())
}

pub fn name_taken(conn: &Connection, display_name: &str) -> AppResult<bool> {
    Ok(conn
        .query_row("SELECT 1 FROM profiles WHERE lower(display_name) = lower(?1)", params![display_name], |_| Ok(()))
        .optional()?
        .is_some())
}

pub fn set_birth_date(conn: &Connection, id: &str, birth_date: &str) -> AppResult<()> {
    conn.execute(
        "UPDATE profiles SET birth_date = ?2 WHERE id = ?1",
        params![id, birth_date],
    )?;
    Ok(())
}

pub fn set_gender(conn: &Connection, id: &str, gender: Gender) -> AppResult<()> {
    conn.execute("UPDATE profiles SET gender = ?2 WHERE id = ?1", params![id, gender.code()])?;
    Ok(())
}

pub fn set_language(conn: &Connection, id: &str, language: crate::i18n::Lang) -> AppResult<()> {
    conn.execute("UPDATE profiles SET language = ?2 WHERE id = ?1", params![id, language.code()])?;
    Ok(())
}

pub fn touch_sign_in(conn: &Connection, id: &str, now_ms: i64) -> AppResult<()> {
    conn.execute(
        "UPDATE profiles SET last_signed_in_at = ?2 WHERE id = ?1",
        params![id, now_ms],
    )?;
    Ok(())
}

pub fn delete(conn: &Connection, id: &str) -> AppResult<()> {
    conn.execute("DELETE FROM profiles WHERE id = ?1", params![id])?;
    Ok(())
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_profile_migration_that_already_ran_is_never_edited() {
        const APPLIED: &[(i64, u64)] = &[(1, 0xdc44e598bdebbb9a), (2, 0x917dfdf79770f490), (3, 0xa386d7913ae34d1e), (4, 0xb0399422c1e433ef), (5, 0xf83d26dfbd25e1e7), (6, 0xf950744dabc8fc5b), (7, 0xadd945c1ac892531), (8, 0x2df1e33f1740c690)];
        let now = crate::db::fingerprints(super::MIGRATIONS);
        assert!(now.len() >= APPLIED.len() && now.windows(2).all(|w| w[1].0 == w[0].0 + 1), "versions only grow, one at a time");
        assert_eq!(&now[..APPLIED.len()], APPLIED, "a profile that already ran this version never sees the edit; add a new migration and record it here");
    }
}
