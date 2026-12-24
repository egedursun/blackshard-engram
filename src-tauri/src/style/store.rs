use std::collections::{BTreeMap, HashMap, HashSet};

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use sha2::{Digest, Sha256};

use super::schema;
use super::units::{self, Form, Unit};
use crate::error::AppResult;

const STATE: &str = "style.state";
pub const BATCH: usize = 5;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    pub labelled: usize,
    pub total: usize,
    pub skipped: usize,
    pub pending: usize,
    pub calls: usize,
    pub needed: usize,
    pub sampled: usize,
    pub forms: usize,
}

#[derive(serde::Deserialize, Serialize)]
struct Saved {
    print: String,
    total: usize,
}

fn digest(parts: &[String]) -> String {
    let mut hasher = Sha256::new();
    for part in parts {
        hasher.update(part.as_bytes());
        hasher.update([0u8]);
    }
    hex::encode(hasher.finalize())
}

fn one(conn: &Connection, sql: &str) -> AppResult<String> {
    Ok(conn.query_row(sql, [], |r| r.get::<_, Option<String>>(0))?.unwrap_or_default())
}

pub fn fingerprint(conn: &Connection) -> AppResult<String> {
    let parts = vec![
        schema::version().to_string(),
        one(conn, "SELECT count(*) || ':' || total(length(COALESCE(edited_text, ''))) || ':' || total(length(COALESCE(raw_text, ''))) || ':' || COALESCE(max(updated_at), 0) FROM answers")?,
        one(conn, "SELECT count(*) || ':' || total(length(COALESCE(edited_text, ''))) || ':' || total(length(COALESCE(raw_text, ''))) || ':' || COALESCE(max(updated_at), 0) FROM memories")?,
        one(conn, "SELECT group_concat(id || ':' || updated_at || ':' || category || ':' || length(body) || ':' || COALESCE(source_kind, '') || ':' || COALESCE(style_channel, '') || ':' || COALESCE(style_target, ''), ',') FROM (SELECT * FROM writings ORDER BY id)")?,
        one(conn, "SELECT group_concat(id || ':' || status || ':' || updated_at, ',') FROM (SELECT * FROM experiences ORDER BY id)")?,
        one(conn, "SELECT count(*) || ':' || total(length(text)) || ':' || total(seq * length(COALESCE(speaker, ''))) || ':' || total(length(COALESCE(speaker, '')) * length(text)) FROM experience_segments")?,
        one(conn, "SELECT group_concat(experience_id || speaker || ':' || COALESCE(person_id, '') || ':' || is_self || ':' || COALESCE(label, ''), ',') FROM (SELECT * FROM experience_speakers ORDER BY experience_id, speaker)")?,
        one(conn, "SELECT group_concat(id || ':' || COALESCE(rol, '') || ':' || COALESCE(yakinlik, '') || ':' || name, ',') FROM (SELECT * FROM people ORDER BY id)")?,
        one(conn, "SELECT group_concat(COALESCE(person_id, '') || ':' || COALESCE(rol, '') || ':' || COALESCE(yakinlik, ''), ',') FROM (SELECT * FROM post_people WHERE speaker_key IS NULL ORDER BY id)")?,
        one(conn, "SELECT group_concat(writing_id || ':' || person_id || ':' || position, ',') FROM (SELECT * FROM writing_recipients ORDER BY writing_id, position)")?,
    ];
    Ok(digest(&parts))
}

fn saved(conn: &Connection) -> AppResult<Option<Saved>> {
    Ok(crate::db::get_setting(conn, STATE)?.and_then(|raw| serde_json::from_str(&raw).ok()))
}

pub fn sync(conn: &Connection, now: i64) -> AppResult<Vec<Unit>> {
    sync_all(conn, now).map(|(_, pending)| pending)
}

pub fn sync_all(conn: &Connection, now: i64) -> AppResult<(Vec<Unit>, Vec<Unit>)> {
    let units = units::collect(conn)?;
    let version = schema::version();
    let pending = crate::db::atomically(conn, || {
        let mut stmt = conn.prepare("SELECT record_key, ord, hash, schema_version FROM style_labels")?;
        let rows: Vec<(String, i64, String, i64)> = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?.collect::<Result<_, _>>()?;
        drop(stmt);
        let current: HashMap<(&str, i64), &Unit> = units.iter().map(|u| ((u.record_key.as_str(), u.ord), u)).collect();
        let mut kept: HashMap<(String, i64), i64> = HashMap::new();
        for (key, ord, hash, label_version) in rows {
            match current.get(&(key.as_str(), ord)) {
                Some(unit) if unit.hash == hash => {
                    kept.insert((key, ord), label_version);
                }
                _ => {
                    conn.execute("DELETE FROM style_labels WHERE record_key = ?1 AND ord = ?2", params![key, ord])?;
                }
            }
        }
        let mut pending = Vec::new();
        let mut update = conn.prepare("UPDATE style_labels SET form = ?3 WHERE record_key = ?1 AND ord = ?2 AND form IS NOT ?3")?;
        for unit in &units {
            let form = unit.form.map(Form::key);
            match kept.get(&(unit.record_key.clone(), unit.ord)) {
                Some(v) => {
                    update.execute(params![unit.record_key, unit.ord, form])?;
                    if *v != version && !reuse(conn, unit, version, now)? {
                        pending.push(unit.clone());
                    }
                }
                None => {
                    if !reuse(conn, unit, version, now)? {
                        pending.push(unit.clone());
                    }
                }
            }
        }
        rebuild(conn)?;
        Ok(pending)
    })?;
    let state = Saved { print: fingerprint(conn)?, total: units.len() };
    crate::db::set_setting(conn, STATE, &serde_json::to_string(&state).unwrap_or_default())?;
    super::sample::view(conn, &units)?;
    Ok((units, pending))
}

fn reuse(conn: &Connection, unit: &Unit, version: i64, now: i64) -> AppResult<bool> {
    let donor: Option<(Option<String>, String)> = conn
        .query_row(
            "SELECT options, model FROM style_labels WHERE hash = ?1 AND schema_version = ?2 AND NOT (record_key = ?3 AND ord = ?4) ORDER BY options IS NULL, created_at LIMIT 1",
            params![unit.hash, version, unit.record_key, unit.ord],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let Some((options, model)) = donor else { return Ok(false) };
    put(conn, unit, options.as_deref(), &model, now)?;
    Ok(true)
}

fn put(conn: &Connection, unit: &Unit, options: Option<&str>, model: &str, now: i64) -> AppResult<()> {
    conn.execute(
        "INSERT INTO style_labels (record_key, ord, hash, form, options, schema_version, model, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
         ON CONFLICT(record_key, ord) DO UPDATE SET hash = excluded.hash, form = excluded.form, options = excluded.options, schema_version = excluded.schema_version, model = excluded.model, created_at = excluded.created_at",
        params![unit.record_key, unit.ord, unit.hash, unit.form.map(Form::key), options, schema::version(), model, now],
    )?;
    Ok(())
}

pub fn label(conn: &Connection, unit: &Unit, options: Option<&[String]>, model: &str, now: i64) -> AppResult<()> {
    let encoded = options.map(|o| serde_json::to_string(o).unwrap_or_else(|_| "[]".into()));
    put(conn, unit, encoded.as_deref(), model, now)
}

pub fn rebuild(conn: &Connection) -> AppResult<()> {
    let mut stmt = conn.prepare("SELECT form, options FROM style_labels WHERE form IS NOT NULL AND options IS NOT NULL")?;
    let mut n: HashMap<String, i64> = HashMap::new();
    let mut k: BTreeMap<(String, String), i64> = BTreeMap::new();
    let index = schema::index();
    for row in stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))? {
        let (form, options) = row?;
        *n.entry(form.clone()).or_insert(0) += 1;
        let ids: Vec<String> = serde_json::from_str(&options).unwrap_or_default();
        let unique: HashSet<String> = ids.into_iter().filter(|id| index.known(id)).collect();
        for id in unique {
            *k.entry((form.clone(), id)).or_insert(0) += 1;
        }
    }
    drop(stmt);
    conn.execute("DELETE FROM style_profiles", [])?;
    let mut insert = conn.prepare("INSERT INTO style_profiles (form, option, k, n, rate) VALUES (?1, ?2, ?3, ?4, ?5)")?;
    for ((form, option), count) in k {
        let total = n[&form];
        insert.execute(params![form, option, count, total, count as f64 / total as f64])?;
    }
    Ok(())
}

pub fn ensure(conn: &Connection, now: i64) -> AppResult<()> {
    let fresh = fingerprint(conn)?;
    if saved(conn)?.is_some_and(|s| s.print == fresh) && super::sample::viewed(conn)? {
        return Ok(());
    }
    sync(conn, now).map(|_| ())
}

pub fn progress(conn: &Connection, now: i64) -> AppResult<Progress> {
    ensure(conn, now)?;
    let total = saved(conn)?.map(|s| s.total).unwrap_or(0);
    let mut out = Progress { total, ..Progress::default() };
    for share in super::sample::shares(conn)?.values() {
        out.labelled += share.labelled;
        out.skipped += share.skipped;
        out.pending += share.pending;
        out.needed += share.needed;
        out.calls += share.pending.div_ceil(BATCH);
        out.sampled += usize::from(share.sampled);
        out.forms += usize::from(share.units > 0);
    }
    Ok(out)
}

pub fn counts(conn: &Connection) -> AppResult<HashMap<String, usize>> {
    let mut stmt = conn.prepare("SELECT form, count(*) FROM style_labels WHERE form IS NOT NULL AND options IS NOT NULL GROUP BY form")?;
    let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)? as usize)))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn profile(conn: &Connection, form: &str) -> AppResult<Vec<(String, i64, i64)>> {
    let mut stmt = conn.prepare("SELECT option, k, n FROM style_profiles WHERE form = ?1")?;
    let rows = stmt.query_map(params![form], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn examples(conn: &Connection, form: &str) -> AppResult<Vec<(String, String)>> {
    let mut stmt = conn.prepare("SELECT record_key, hash FROM style_labels WHERE form = ?1 AND options IS NOT NULL ORDER BY record_key, ord")?;
    let rows = stmt.query_map(params![form], |r| Ok((r.get(0)?, r.get(1)?)))?;
    Ok(rows.collect::<Result<_, _>>()?)
}
