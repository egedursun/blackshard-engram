use std::collections::{BTreeMap, HashSet};

use rusqlite::{params, Connection, OptionalExtension};
use serde::{de::DeserializeOwned, Deserialize, Serialize};

use super::card::{self, Values};
use super::ledger::Ledger;
use super::schema;
use crate::db;
use crate::error::{AppError, AppResult};
use crate::i18n::Lang;

const META: &str = "engrave.meta";
const PARTS: &str = "engrave.parts";
const BODY: &str = "engrave.body";
const LEDGER: &str = "engrave.ledger";
const JOB: &str = "engrave.job";
const JOB_LEDGER: &str = "engrave.job.ledger";
const STAGE: &str = "engrave.stage.";
const SPECTRAL: &str = "engrave.spectral.";
const STYLE_ERROR: &str = "engrave.style.error";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum JobState {
    Running,
    Paused,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Job {
    pub id: String,
    pub started_at: i64,
    pub lang: String,
    pub state: JobState,
    pub error: Option<String>,
    #[serde(default = "main_default")]
    pub main: bool,
    #[serde(default)]
    pub specters: Vec<String>,
    #[serde(default)]
    pub retagged: bool,
}

fn main_default() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Meta {
    pub version: u32,
    pub lang: String,
    pub created_at: i64,
    pub started_at: i64,
    pub provider: String,
    pub model: String,
    pub records: usize,
    pub sections: usize,
    pub fields: usize,
    pub filled: usize,
}

fn read<T: DeserializeOwned>(conn: &Connection, key: &str) -> AppResult<Option<T>> {
    Ok(db::get_setting(conn, key)?.and_then(|raw| serde_json::from_str(&raw).ok()))
}

fn recover<T: Serialize + DeserializeOwned>(conn: &Connection, key: &str, base: impl FnOnce() -> T) -> AppResult<Option<T>> {
    Ok(db::get_setting(conn, key)?.map(|raw| crate::lenient::over(base(), Some(&raw), |_| true)))
}

fn write<T: Serialize>(conn: &Connection, key: &str, value: &T) -> AppResult<()> {
    db::set_setting(conn, key, &serde_json::to_string(value).map_err(|e| AppError::Internal(e.to_string()))?)
}

fn stage_like() -> String {
    format!("{}%", STAGE.replace('_', "\\_"))
}

fn spectral_like(id: Option<&str>) -> String {
    format!("{SPECTRAL}{}%", id.map(|i| format!("{i}.")).unwrap_or_default())
}

pub fn sections_for(fields: &std::collections::BTreeSet<u16>) -> Vec<&'static schema::Section> {
    schema::sections().iter().filter(|s| s.fields.iter().any(|f| fields.contains(&f.id))).collect()
}

pub fn spectral_staged(conn: &Connection, id: &str) -> AppResult<HashSet<String>> {
    let prefix = format!("{SPECTRAL}{id}.");
    let mut stmt = conn.prepare("SELECT key, value FROM settings WHERE key LIKE ?1")?;
    let rows = stmt.query_map(params![spectral_like(Some(id))], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?.collect::<Result<Vec<_>, _>>()?;
    Ok(rows.into_iter().filter_map(|(k, raw)| k.strip_prefix(&prefix).filter(|k| fits(k, &raw)).map(str::to_string)).collect())
}

pub fn spectral_stage(conn: &Connection, id: &str, section: &str, values: &Values) -> AppResult<()> {
    let found = schema::find(section).ok_or_else(|| AppError::Internal(format!("engrave section {section} unknown")))?;
    if values.len() != found.fields.len() {
        return Err(AppError::Internal(format!("engrave part {section} has the wrong shape")));
    }
    write(conn, &format!("{SPECTRAL}{id}.{section}"), &card::keyed(found, values))
}

fn spectral_body(conn: &Connection, specter: &crate::specters::Specter, lang: Lang) -> AppResult<Option<String>> {
    let fields: std::collections::BTreeSet<u16> = specter.fields().into_iter().collect();
    let mut parts: BTreeMap<String, Values> = BTreeMap::new();
    for section in sections_for(&fields) {
        let raw: Option<String> = conn.query_row("SELECT value FROM settings WHERE key = ?1", params![format!("{SPECTRAL}{}.{}", specter.id, section.key)], |r| r.get(0)).optional()?;
        let Some(values) = raw.and_then(|r| serde_json::from_str::<serde_json::Value>(&r).ok()).and_then(|v| card::stored(section, &v)) else { return Ok(None) };
        parts.insert(section.key.clone(), values);
    }
    Ok(Some(card::render(schema::sections(), &parts, lang)))
}

const SPECTER_CARD: &str = "engrave.specter.";

pub fn specter_card_key(id: &str) -> String {
    format!("{SPECTER_CARD}{id}")
}

pub fn has_card(conn: &Connection, specter: &crate::specters::Specter) -> AppResult<bool> {
    if specter.is_legacy() {
        return Ok(meta(conn)?.is_some());
    }
    Ok(db::get_setting(conn, &specter_card_key(&specter.id))?.is_some())
}

pub fn meta(conn: &Connection) -> AppResult<Option<Meta>> {
    recover(conn, META, || Meta { version: 0, lang: crate::i18n::parse_or_default("").code().to_string(), created_at: 0, started_at: 0, provider: String::new(), model: String::new(), records: 0, sections: 0, fields: 0, filled: 0 })
}

pub fn ledger(conn: &Connection) -> AppResult<Option<Ledger>> {
    read(conn, LEDGER)
}

pub fn body(conn: &Connection) -> AppResult<Option<(Lang, String)>> {
    let Some(meta) = meta(conn)? else { return Ok(None) };
    let Some(text) = db::get_setting(conn, BODY)? else { return Ok(None) };
    if text.trim().is_empty() {
        return Ok(None);
    }
    Ok(Some((crate::i18n::parse_or_default(&meta.lang), text)))
}

pub fn job(conn: &Connection) -> AppResult<Option<Job>> {
    recover(conn, JOB, || Job { id: crate::chat::store::new_id(), started_at: crate::commands::common::now_ms(), lang: crate::i18n::parse_or_default("").code().to_string(), state: JobState::Paused, error: None, main: true, specters: Vec::new(), retagged: false })
}

pub fn begin(conn: &Connection, job: &Job, snapshot: &Ledger) -> AppResult<()> {
    let tx = conn.unchecked_transaction()?;
    tx.execute("DELETE FROM settings WHERE key LIKE ?1 ESCAPE '\\'", params![stage_like()])?;
    tx.execute("DELETE FROM settings WHERE key LIKE ?1", params![spectral_like(None)])?;
    write(&tx, JOB_LEDGER, snapshot)?;
    write(&tx, JOB, job)?;
    tx.commit()?;
    Ok(())
}

pub fn set_job(conn: &Connection, job: &Job) -> AppResult<()> {
    write(conn, JOB, job)
}

fn fits(key: &str, raw: &str) -> bool {
    let Some(section) = schema::find(key) else { return false };
    serde_json::from_str::<serde_json::Value>(raw).ok().and_then(|v| card::stored(section, &v)).is_some()
}

pub fn staged(conn: &Connection) -> AppResult<HashSet<String>> {
    let mut stmt = conn.prepare("SELECT key, value FROM settings WHERE key LIKE ?1 ESCAPE '\\'")?;
    let rows = stmt.query_map(params![stage_like()], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?.collect::<Result<Vec<_>, _>>()?;
    Ok(rows.into_iter().filter_map(|(k, raw)| k.strip_prefix(STAGE).filter(|k| fits(k, &raw)).map(str::to_string)).collect())
}

pub fn stage(conn: &Connection, section: &str, values: &Values) -> AppResult<()> {
    let found = schema::find(section).ok_or_else(|| AppError::Internal(format!("engrave section {section} unknown")))?;
    if values.len() != found.fields.len() {
        return Err(AppError::Internal(format!("engrave part {section} has the wrong shape")));
    }
    write(conn, &format!("{STAGE}{section}"), &card::keyed(found, values))
}

pub fn discard(conn: &Connection) -> AppResult<()> {
    let tx = conn.unchecked_transaction()?;
    tx.execute("DELETE FROM settings WHERE key LIKE ?1 ESCAPE '\\'", params![stage_like()])?;
    tx.execute("DELETE FROM settings WHERE key LIKE ?1", params![spectral_like(None)])?;
    tx.execute("DELETE FROM settings WHERE key IN (?1, ?2)", params![JOB, JOB_LEDGER])?;
    tx.commit()?;
    Ok(())
}

pub struct Publish<'a> {
    pub provider: &'a str,
    pub model: &'a str,
    pub now: i64,
}

pub fn publish(conn: &Connection, publish: Publish<'_>) -> AppResult<Option<Meta>> {
    let job = job(conn)?.ok_or_else(|| AppError::Internal("engrave job missing".into()))?;
    let lang = crate::i18n::parse_or_default(&job.lang);
    let book = crate::specters::load(conn)?;
    let mut bodies: Vec<(String, String)> = Vec::new();
    for id in &job.specters {
        let Some(specter) = book.get(id).filter(|s| !s.is_legacy()) else { continue };
        let body = spectral_body(conn, specter, lang)?.ok_or_else(|| AppError::Internal(crate::t!("core.engrave.card_missing")))?;
        bodies.push((id.clone(), body));
    }
    let main = if job.main {
        let sections = schema::sections();
        let mut parts: BTreeMap<String, Values> = BTreeMap::new();
        for section in sections {
            let raw: Option<String> = conn.query_row("SELECT value FROM settings WHERE key = ?1", params![format!("{STAGE}{}", section.key)], |r| r.get(0)).optional()?;
            let values: Values = raw
                .and_then(|r| serde_json::from_str::<serde_json::Value>(&r).ok())
                .and_then(|v| card::stored(section, &v))
                .ok_or_else(|| AppError::Internal(crate::t!("core.engrave.part_missing", section = section.title(lang))))?;
            parts.insert(section.key.clone(), values);
        }
        let snapshot: Ledger = read(conn, JOB_LEDGER)?.unwrap_or_default();
        let meta = Meta {
            version: schema::version(),
            lang: lang.code().to_string(),
            created_at: publish.now,
            started_at: job.started_at,
            provider: publish.provider.to_string(),
            model: publish.model.to_string(),
            records: snapshot.len(),
            sections: sections.len(),
            fields: sections.iter().map(|s| s.fields.len()).sum(),
            filled: parts.values().map(|v| card::filled(v)).sum(),
        };
        let body = card::render(sections, &parts, lang);
        let keyed: BTreeMap<String, serde_json::Map<String, serde_json::Value>> = sections.iter().filter_map(|s| parts.get(&s.key).map(|v| (s.key.clone(), card::keyed(s, v)))).collect();
        Some((meta, body, keyed, snapshot))
    } else {
        None
    };
    let tx = conn.unchecked_transaction()?;
    if let Some((meta, body, keyed, snapshot)) = &main {
        write(&tx, PARTS, keyed)?;
        db::set_setting(&tx, BODY, body)?;
        write(&tx, LEDGER, snapshot)?;
        write(&tx, META, meta)?;
    }
    for (id, body) in &bodies {
        db::set_setting(&tx, &specter_card_key(id), body)?;
    }
    tx.execute("DELETE FROM settings WHERE key LIKE ?1 ESCAPE '\\'", params![stage_like()])?;
    tx.execute("DELETE FROM settings WHERE key LIKE ?1", params![spectral_like(None)])?;
    tx.execute("DELETE FROM settings WHERE key IN (?1, ?2)", params![JOB, JOB_LEDGER])?;
    tx.commit()?;
    Ok(main.map(|(meta, ..)| meta))
}

pub fn style_error(conn: &Connection) -> AppResult<Option<String>> {
    db::get_setting(conn, STYLE_ERROR)
}

pub fn set_style_error(conn: &Connection, error: Option<&str>) -> AppResult<()> {
    match error {
        Some(error) => db::set_setting(conn, STYLE_ERROR, error),
        None => db::delete_setting(conn, STYLE_ERROR),
    }
}

pub fn specter_card(conn: &Connection, specter: &crate::specters::Specter) -> AppResult<Option<String>> {
    if specter.is_legacy() {
        if meta(conn)?.is_none() {
            return Ok(None);
        }
        return Ok(Some(db::get_setting(conn, BODY)?.unwrap_or_default()));
    }
    db::get_setting(conn, &specter_card_key(&specter.id))
}

pub fn card_rows(conn: &Connection, specter: &crate::specters::Specter) -> AppResult<Option<(Lang, card::Rows)>> {
    let Some(meta) = meta(conn)? else { return Ok(None) };
    let lang = crate::i18n::parse_or_default(&meta.lang);
    let parts: BTreeMap<String, Values> = if specter.is_legacy() {
        let Some(keyed) = read::<BTreeMap<String, serde_json::Value>>(conn, PARTS)? else { return Ok(None) };
        schema::sections().iter().filter_map(|s| keyed.get(&s.key).and_then(|v| card::stored(s, v)).map(|v| (s.key.clone(), v))).collect()
    } else {
        let Some(text) = specter_card(conn, specter)? else { return Ok(None) };
        card::read_rendered(&text, schema::sections(), lang)
    };
    let open: std::collections::BTreeSet<u16> = specter.fields().into_iter().collect();
    let rows = card::rows(schema::sections(), &parts).into_iter().filter(|(field, _)| specter.is_legacy() || open.contains(field)).collect();
    Ok(Some((lang, rows)))
}

#[cfg(test)]
mod tests {
    use serde_json::{json, Value};

    use super::*;

    fn conn() -> (std::path::PathBuf, Connection) {
        let dir = std::env::temp_dir().join(format!("bs-engrave-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        let conn = db::open(&dir.join("t.db")).unwrap();
        (dir, conn)
    }

    fn sample_job() -> Job {
        Job { id: "j".into(), started_at: 5, lang: "tr".into(), state: JobState::Running, error: None, main: true, specters: Vec::new(), retagged: false }
    }

    fn fill(conn: &Connection, upto: usize) {
        for section in schema::sections().iter().take(upto) {
            let mut values = vec![Value::Null; section.fields.len()];
            values[0] = json!("x");
            stage(conn, &section.key, &values).unwrap();
        }
    }

    fn job_is_gone(conn: &Connection) -> bool {
        job(conn).unwrap().is_none() && db::get_setting(conn, JOB_LEDGER).unwrap().is_none()
    }

    mod integration {
        use super::*;

        #[test]
        fn an_empty_card_written_by_engrave_still_counts_as_the_specters_card() {
            let (dir, conn) = conn();
            let bond = crate::specters::Specter::preset(crate::specters::Kind::Bond);
            let legacy = crate::specters::Specter::preset(crate::specters::Kind::Legacy);
            assert!(!has_card(&conn, &bond).unwrap() && specter_card(&conn, &bond).unwrap().is_none());
            assert!(!has_card(&conn, &legacy).unwrap() && specter_card(&conn, &legacy).unwrap().is_none());
            write(&conn, META, &Meta { version: 2, lang: "tr".into(), created_at: 1, started_at: 1, provider: String::new(), model: String::new(), records: 0, sections: 0, fields: 0, filled: 0 }).unwrap();
            db::set_setting(&conn, BODY, "").unwrap();
            db::set_setting(&conn, &specter_card_key(&bond.id), "").unwrap();
            for specter in [&bond, &legacy] {
                assert!(has_card(&conn, specter).unwrap());
                assert_eq!(specter_card(&conn, specter).unwrap().as_deref(), Some(""));
            }
            assert!(card_rows(&conn, &bond).unwrap().is_some_and(|(_, rows)| rows.is_empty()), "an empty card is indexed with no rows instead of dropping the Specter");
            drop(conn);
            let _ = std::fs::remove_dir_all(dir);
        }

        #[test]
        fn cancelling_discards_every_staged_part_and_never_touches_the_published_card() {
            let (dir, conn) = conn();
            assert!(meta(&conn).unwrap().is_none() && body(&conn).unwrap().is_none());
            let snapshot: Ledger = [("answer:C01-001".to_string(), "p".to_string())].into();
            begin(&conn, &sample_job(), &snapshot).unwrap();
            fill(&conn, 3);
            assert_eq!(staged(&conn).unwrap().len(), 3);
            assert!(stage(&conn, "C01.04", &vec![json!("x"); 99]).is_err() && stage(&conn, "C99.01", &vec![json!("x")]).is_err());
            db::set_setting(&conn, &format!("{STAGE}C01.04"), &json!(vec!["x"; 99]).to_string()).unwrap();
            db::set_setting(&conn, &format!("{STAGE}C99.01"), "[\"x\"]").unwrap();
            assert_eq!(staged(&conn).unwrap().len(), 3, "a part of another shape or an unknown section is not finished");
            let raw: serde_json::Value = serde_json::from_str(&db::get_setting(&conn, &format!("{STAGE}C01.01")).unwrap().unwrap()).unwrap();
            let first = &schema::sections()[0];
            assert_eq!(raw.get(card::key(&first.fields[0])), Some(&json!("x")), "a staged part is keyed by permanent field ids");
            let legacy = schema::find("C01.04").unwrap();
            let mut positional = vec![Value::Null; legacy.fields.len()];
            positional[0] = json!("eski");
            db::set_setting(&conn, &format!("{STAGE}C01.04"), &serde_json::to_string(&positional).unwrap()).unwrap();
            assert_eq!(staged(&conn).unwrap().len(), 4, "a part staged before field ids still counts, in schema order");
            discard(&conn).unwrap();
            assert!(job_is_gone(&conn));
            assert!(staged(&conn).unwrap().is_empty());
            assert!(meta(&conn).unwrap().is_none() && body(&conn).unwrap().is_none());
            drop(conn);
            let _ = std::fs::remove_dir_all(dir);
        }

        #[test]
        fn publishing_needs_every_section_then_replaces_the_card_atomically_and_clears_the_job() {
            let (dir, conn) = conn();
            let snapshot: Ledger = [("answer:C01-001".to_string(), "p".to_string()), ("memory:m".to_string(), "q".to_string())].into();
            begin(&conn, &sample_job(), &snapshot).unwrap();
            fill(&conn, schema::total() - 1);
            assert!(publish(&conn, Publish { provider: "claude", model: "m", now: 9 }).is_err());
            assert!(meta(&conn).unwrap().is_none(), "a partial card is never published");
            fill(&conn, schema::total());
            let meta = publish(&conn, Publish { provider: "claude", model: "m", now: 9 }).unwrap().unwrap();
            assert_eq!((meta.version, meta.records, meta.sections, meta.filled, meta.started_at, meta.created_at), (schema::version(), 2, schema::total(), schema::total(), 5, 9));
            assert!(job_is_gone(&conn) && staged(&conn).unwrap().is_empty());
            let (lang, text) = body(&conn).unwrap().unwrap();
            assert_eq!(lang, Lang::Tr);
            assert!(text.starts_with("## Kimlik, Aile Kökeni ve Yaşam Öyküsü"));
            assert_eq!(ledger(&conn).unwrap().unwrap(), snapshot);

            begin(&conn, &Job { id: "k".into(), ..sample_job() }, &Ledger::new()).unwrap();
            fill(&conn, 10);
            discard(&conn).unwrap();
            assert_eq!(body(&conn).unwrap().unwrap().1, text, "discarding a rebuild keeps the previous card");
            drop(conn);
            let _ = std::fs::remove_dir_all(dir);
        }
    }
}
