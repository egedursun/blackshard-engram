use rusqlite::types::Value as SqlValue;
use rusqlite::{params, params_from_iter, Connection, OptionalExtension, Row};

use crate::db::{now_ms, pack, unpack};
use crate::life::parse_iso;
use crate::protocol::{ActivityPage, ActivityQuery, ActivityRecord, LifeStatus, StepSummary};
use crate::rules::chores::AUTO_SOURCE;
use crate::rules::{Rules, PANEL_SOURCE, PERSON, SELF_SOURCE};
use crate::store::Sql;
use crate::text::Code;

pub const KINDS: [&str; 4] = ["tool", "life", "leisure", "chore"];
pub const ACTORS: [&str; 3] = ["agent", "robot", PERSON];
pub const SOURCES: [&str; 12] = [
    "chat",
    "robot_report",
    "engram_reply",
    "app_chat",
    "trigger",
    "wake",
    "blackshard_wake",
    "game",
    "helper",
    SELF_SOURCE,
    AUTO_SOURCE,
    PANEL_SOURCE,
];
pub const STATUSES: [&str; 7] = ["running", "done", "cut", "error", "denied", "declined", "cancelled"];
pub const SORTS: [&str; 5] = ["newest", "oldest", "longest", "shortest", "relevance"];

pub fn fold(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            'İ' | 'I' | 'ı' | 'î' | 'Î' => out.push('i'),
            'Ş' | 'ş' => out.push('s'),
            'Ğ' | 'ğ' => out.push('g'),
            'Ç' | 'ç' => out.push('c'),
            'Ö' | 'ö' => out.push('o'),
            'Ü' | 'ü' | 'û' | 'Û' => out.push('u'),
            'Â' | 'â' => out.push('a'),
            other => out.extend(other.to_lowercase()),
        }
    }
    out
}

type TextRow = (i64, String, Option<Vec<u8>>, Option<Vec<u8>>);

pub fn index(conn: &Connection, id: i64, name: &str, input: &str, result: &str) -> Sql<()> {
    conn.execute("DELETE FROM activity_fts WHERE rowid = ?1", [id])?;
    conn.execute(
        "INSERT INTO activity_fts (rowid, name, input, result) VALUES (?1, ?2, ?3, ?4)",
        params![id, fold(name), fold(input), fold(result)],
    )
    .map(|_| ())
}

pub fn index_call(conn: &Connection, job_id: &str, call_id: &str) -> Sql<()> {
    let row: Option<TextRow> = conn
        .query_row(
            "SELECT id, name, input, result FROM activity_log WHERE job_id = ?1 AND call_id = ?2",
            params![job_id, call_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .optional()?;
    if let Some((id, name, input, result)) = row {
        let input = input.map(|b| unpack(&b)).unwrap_or_default();
        let result = result.map(|b| unpack(&b)).unwrap_or_default();
        index(conn, id, &name, &input, &result)?;
    }
    Ok(())
}

pub fn reindex_missing(conn: &Connection) -> Sql<usize> {
    let mut stmt = conn.prepare("SELECT id, name, input, result FROM activity_log WHERE id NOT IN (SELECT rowid FROM activity_fts)")?;
    let rows: Vec<TextRow> = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?.collect::<Sql<_>>()?;
    for (id, name, input, result) in &rows {
        let input = input.as_ref().map(|b| unpack(b)).unwrap_or_default();
        let result = result.as_ref().map(|b| unpack(b)).unwrap_or_default();
        index(conn, *id, name, &input, &result)?;
    }
    Ok(rows.len())
}

#[derive(Clone, Debug, PartialEq)]
pub struct LifeRow {
    pub id: i64,
    pub world_id: i64,
    pub kind: &'static str,
    pub activity: &'static str,
    pub variant: Option<&'static str>,
    pub item: Option<&'static str>,
    pub copy: Option<&'static str>,
    pub planned_ms: i64,
    pub status: LifeStatus,
    pub forced: bool,
    pub engine: bool,
    pub by_job: Option<String>,
    pub source: &'static str,
    pub requested_at: i64,
    pub begun_at: Option<i64>,
    pub started_at: Option<i64>,
    pub ended_at: Option<i64>,
    pub gained: Option<f64>,
    pub cut_by: Option<String>,
    pub input: String,
    pub result: Option<String>,
    pub shown: Option<String>,
    pub book: Option<String>,
}

pub fn log_status(status: LifeStatus) -> &'static str {
    match status {
        LifeStatus::Planned | LifeStatus::Walking | LifeStatus::Running => "running",
        LifeStatus::Done => "done",
        LifeStatus::Cut => "cut",
        LifeStatus::Cancelled => "cancelled",
    }
}

pub fn save_life(conn: &Connection, row: &LifeRow) -> Sql<()> {
    conn.execute(
        "INSERT INTO life_activities (id, world_id, type, variant, planned_ms, status, forced, by_job, started_at, ended_at, gained, kind, item, copy, source, engine, cut_by, requested_at, input, shown, book)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21)
         ON CONFLICT(id) DO UPDATE SET status = excluded.status, started_at = excluded.started_at, ended_at = excluded.ended_at, gained = excluded.gained, copy = excluded.copy, cut_by = excluded.cut_by, variant = excluded.variant, item = excluded.item, shown = coalesce(excluded.shown, shown), book = coalesce(excluded.book, book)",
        params![
            row.id,
            row.world_id,
            row.activity,
            row.variant,
            row.planned_ms,
            row.status.as_str(),
            row.forced as i64,
            row.by_job,
            row.started_at,
            row.ended_at,
            row.gained,
            row.kind,
            row.item,
            row.copy,
            row.source,
            row.engine as i64,
            row.cut_by,
            row.requested_at,
            row.input,
            row.shown,
            row.book,
        ],
    )?;
    if row.status == LifeStatus::Planned || crate::life::is_staged(row.activity) {
        return Ok(());
    }
    let existing: Option<i64> = conn
        .query_row("SELECT id FROM activity_log WHERE life_id = ?1", [row.id], |r| r.get(0))
        .optional()?;
    let result = row.result.clone().unwrap_or_default();
    let log_id = match existing {
        Some(id) => {
            conn.execute(
                "UPDATE activity_log SET status = ?2, result = ?3, ended_at = ?4, item = coalesce(?5, item) WHERE id = ?1",
                params![id, log_status(row.status), row.result.as_deref().map(pack), row.ended_at, row.item],
            )?;
            id
        }
        None => {
            conn.execute(
                "INSERT INTO activity_log (world_id, job_id, call_id, kind, name, item, actor, source, input, result, status, forced, started_at, ended_at, life_id)
                 VALUES (?1, ?2, NULL, ?3, ?4, ?5, 'agent', ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
                params![
                    row.world_id,
                    row.by_job,
                    row.kind,
                    row.activity,
                    row.item,
                    row.source,
                    pack(&row.input),
                    row.result.as_deref().map(pack),
                    log_status(row.status),
                    row.forced as i64,
                    row.begun_at.unwrap_or(row.requested_at),
                    row.ended_at,
                    row.id,
                ],
            )?;
            conn.last_insert_rowid()
        }
    };
    index(conn, log_id, row.activity, &row.input, &result)
}

pub const ROBOT_CHORE: &str = "(kind = 'chore' AND actor = 'robot')";

pub fn save_errand(conn: &Connection, world_id: i64, row: &crate::body::chores::ErrandRow) -> Sql<()> {
    let input = serde_json::json!({ "type": row.chore, "robot": true, "bay": row.bay }).to_string();
    // A robot that took a chore over on its own has no job: `IS` finds its row by the key as `=` finds a job's.
    let found = |conn: &Connection| -> Sql<Option<i64>> {
        conn.query_row(
            "SELECT id FROM activity_log WHERE job_id IS ?1 AND call_id = ?2",
            params![row.job, row.key],
            |r| r.get(0),
        )
        .optional()
    };
    let id = match found(conn)? {
        Some(id) => id,
        None => {
            conn.execute(
                "INSERT INTO activity_log (world_id, job_id, call_id, kind, name, item, actor, source, input, status, started_at)
                 VALUES (?1, ?2, ?3, 'chore', ?4, ?5, 'robot', ?6, ?7, 'running', ?8)",
                params![world_id, row.job, row.key, row.chore, row.item, row.source, pack(&input), row.started_at],
            )?;
            conn.last_insert_rowid()
        }
    };
    if let Some(ended) = row.ended_at {
        conn.execute(
            "UPDATE activity_log SET status = ?2, result = ?3, ended_at = ?4 WHERE id = ?1 AND status = 'running'",
            params![id, row.status, row.result.as_deref().map(pack), ended],
        )?;
    } else if let Some(result) = row.result.as_deref() {
        conn.execute(
            "UPDATE activity_log SET result = ?2 WHERE id = ?1 AND status = 'running'",
            params![id, pack(result)],
        )?;
    }
    let (name, input, result): (String, Option<Vec<u8>>, Option<Vec<u8>>) =
        conn.query_row("SELECT name, input, result FROM activity_log WHERE id = ?1", [id], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?))
        })?;
    let input = input.map(|b| unpack(&b)).unwrap_or_default();
    let result = result.map(|b| unpack(&b)).unwrap_or_default();
    index(conn, id, &name, &input, &result)
}

pub fn next_life_id(conn: &Connection) -> Sql<i64> {
    conn.query_row("SELECT coalesce(max(id), 0) FROM life_activities", [], |r| r.get(0))
}

pub fn add_leftover(conn: &Connection, world_id: i64, id: i64, reason: &str) -> Sql<()> {
    conn.execute(
        "INSERT INTO leftovers (world_id, activity_id, reason) VALUES (?1, ?2, ?3)",
        params![world_id, id, reason],
    )
    .map(|_| ())
}

#[derive(Clone, Debug, PartialEq)]
pub struct LifeDone {
    pub id: i64,
    pub activity: String,
    pub status: String,
    pub forced: bool,
    pub engine: bool,
    pub ran_ms: i64,
    pub cut_by: Option<String>,
    pub by_job: Option<String>,
    pub reason: Option<String>,
    pub variant: Option<String>,
    pub shown: Option<String>,
    pub book: Option<String>,
    pub copy: Option<String>,
}

fn done_of(r: &Row) -> Sql<LifeDone> {
    let started: Option<i64> = r.get(5)?;
    let ended: Option<i64> = r.get(6)?;
    Ok(LifeDone {
        id: r.get(0)?,
        activity: r.get(1)?,
        status: r.get(2)?,
        forced: r.get::<_, i64>(3)? == 1,
        engine: r.get::<_, i64>(4)? == 1,
        ran_ms: match (started, ended) {
            (Some(s), Some(e)) => (e - s).max(0),
            _ => 0,
        },
        cut_by: r.get(7)?,
        by_job: r.get(8)?,
        reason: r.get(9)?,
        variant: r.get(10)?,
        shown: r.get(11)?,
        book: r.get(12)?,
        copy: r.get(13)?,
    })
}

const DONE_COLUMNS: &str = "l.id, l.type, l.status, l.forced, l.engine, l.started_at, l.ended_at, l.cut_by, l.by_job";

pub fn untold(conn: &Connection, world_id: i64) -> Sql<Vec<LifeDone>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {DONE_COLUMNS}, NULL, l.variant, l.shown, l.book, l.copy FROM life_activities l WHERE l.world_id = ?1 AND l.noted_at IS NULL AND l.status IN ('done', 'cut', 'cancelled') ORDER BY coalesce(l.ended_at, l.requested_at), l.id"
    ))?;
    let rows = stmt.query_map([world_id], done_of)?;
    rows.collect()
}

pub fn mark_noted(conn: &Connection, ids: &[i64]) -> Sql<()> {
    let now = now_ms();
    for id in ids {
        conn.execute("UPDATE life_activities SET noted_at = ?2 WHERE id = ?1", params![id, now])?;
    }
    Ok(())
}

pub fn leftovers(conn: &Connection, world_id: i64) -> Sql<Vec<LifeDone>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {DONE_COLUMNS}, o.reason, l.variant, l.shown, l.book, l.copy FROM leftovers o JOIN life_activities l ON l.id = o.activity_id WHERE o.world_id = ?1 AND o.told_at IS NULL ORDER BY o.rowid"
    ))?;
    let rows = stmt.query_map([world_id], done_of)?;
    rows.collect()
}

pub fn tell_leftovers(conn: &Connection, world_id: i64, activities: &[i64]) -> Sql<usize> {
    let now = now_ms();
    let mut told = 0;
    for id in activities {
        told += conn.execute(
            "UPDATE leftovers SET told_at = ?3 WHERE world_id = ?1 AND activity_id = ?2 AND told_at IS NULL",
            params![world_id, id, now],
        )?;
    }
    Ok(told)
}

fn kept_work(conn: &Connection, world: i64, chore: &str) -> Sql<Option<crate::chores::Work>> {
    let worked: Option<i64> = conn
        .query_row("SELECT worked_ms FROM chores WHERE world_id = ?1 AND chore = ?2", params![world, chore], |r| {
            r.get(0)
        })
        .optional()?;
    Ok(crate::chores::work_of(chore, u64::try_from(worked.unwrap_or(0).max(0)).unwrap_or(0)))
}

type RobotRow = (i64, Option<Vec<u8>>, i64, String, Option<String>, String);

fn recover_robots(conn: &Connection, now: i64) -> Sql<()> {
    let running: Vec<RobotRow> = {
        let mut stmt = conn.prepare(&format!(
            "SELECT id, result, world_id, name, job_id, source FROM activity_log WHERE status = 'running' AND {ROBOT_CHORE}"
        ))?;
        let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)))?;
        rows.collect::<Sql<_>>()?
    };
    for (id, result, world, chore, job, source) in running {
        if let Some(n) = crate::chores::index(&chore) {
            let resume = crate::chores::Resume {
                chore: crate::rules::chores::CHORES[n].id,
                job,
                source,
            };
            crate::chores::set_resume(conn, world, &resume)?;
        }
        let kept = result
            .and_then(|b| serde_json::from_str::<serde_json::Value>(&unpack(&b)).ok())
            .filter(|v| v.get("work").is_some());
        match kept {
            Some(mut v) => {
                v["status"] = serde_json::json!("cut");
                conn.execute(
                    "UPDATE activity_log SET status = 'cut', result = ?2, ended_at = ?3 WHERE id = ?1",
                    params![id, pack(&v.to_string()), now],
                )?
            }
            None => conn.execute("UPDATE activity_log SET status = 'cancelled', ended_at = ?2 WHERE id = ?1", params![id, now])?,
        };
    }
    Ok(())
}

struct Open {
    id: i64,
    world: i64,
    kind: String,
    status: String,
    forced: bool,
    engine: bool,
    started_at: Option<i64>,
    requested_at: i64,
    input: String,
    gained: Option<f64>,
    planned_ms: i64,
}

fn last_alive(conn: &Connection, world: i64) -> Sql<Option<i64>> {
    conn.query_row("SELECT max(updated_at) FROM needs WHERE world_id = ?1", [world], |r| r.get(0))
}

fn recovered_need(conn: &Connection, o: &Open, need: usize, ended: i64, rules: &Rules) -> Sql<Option<f64>> {
    let key = crate::needs::KEYS[need];
    let stored: Option<(f64, i64)> = conn
        .query_row(
            "SELECT value, updated_at FROM needs WHERE world_id = ?1 AND need = ?2",
            params![o.world, key],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let Some((value, at)) = stored else { return Ok(None) };
    let (to, gained) = recovered_gain(&o.kind, value, o.gained, o.planned_ms, rules);
    conn.execute(
        "UPDATE needs SET value = ?3, updated_at = ?4 WHERE world_id = ?1 AND need = ?2",
        params![o.world, key, to, at.max(ended)],
    )?;
    Ok(Some(gained))
}

fn recovered_gain(kind: &str, value: f64, logged: Option<f64>, planned_ms: i64, rules: &Rules) -> (f64, f64) {
    let full = rules.need_full as f64;
    if let Some(whole) = crate::life::gain_ms(kind, rules) {
        let ran = logged.unwrap_or(0.0).max(0.0);
        let begin = (value - ran).max(0.0);
        let planned = (planned_ms.max(0) as f64 * full / crate::needs::paced(whole, rules).max(1.0)).min(full - begin);
        let to = (begin + crate::life::cut_gain(kind, ran, planned)).min(full).max(value);
        return (to, to - begin);
    }
    let to = full.max(value);
    (to, to - value)
}

fn mid_cook(o: &Open, ended: i64, rules: &Rules, speed: u64) -> bool {
    if !crate::cooking::is_meal(&o.kind) {
        return false;
    }
    let asked: serde_json::Value = serde_json::from_str(&o.input).unwrap_or_default();
    let studio = asked[crate::rules::PLACE_KEY].as_str().is_some_and(crate::cooking::studio_place);
    let method = asked[crate::choices::MEAL].as_str().and_then(|m| crate::cooking::method(Some(m)));
    match (studio, method, o.started_at) {
        (true, Some(m), Some(start)) => ended - start < crate::cooking::enter_ms(m, speed) * rules.pace_permille as i64 / 1000,
        _ => false,
    }
}

pub fn recover(conn: &Connection, rules: &Rules) -> Sql<usize> {
    let now = now_ms();
    recover_robots(conn, now)?;
    let open: Vec<Open> = {
        let mut stmt = conn.prepare(
            "SELECT id, world_id, type, status, forced, engine, started_at, gained, coalesce(requested_at, coalesce(started_at, 0)), coalesce(input, '{}'), coalesce(planned_ms, 0) FROM life_activities WHERE status IN ('planned', 'walking', 'running')",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(Open {
                id: r.get(0)?,
                world: r.get(1)?,
                kind: r.get(2)?,
                status: r.get(3)?,
                forced: r.get::<_, i64>(4)? == 1,
                engine: r.get::<_, i64>(5)? == 1,
                started_at: r.get(6)?,
                gained: r.get(7)?,
                requested_at: r.get(8)?,
                input: r.get(9)?,
                planned_ms: r.get(10)?,
            })
        })?;
        rows.collect::<Sql<_>>()?
    };
    for o in &open {
        let floor = o.started_at.unwrap_or(o.requested_at).min(now);
        let ended = last_alive(conn, o.world)?.unwrap_or(now).clamp(floor, now);
        let speed = crate::store::body_settings(conn, o.world, rules).map_or(rules.walk_speed_mms, |s| s.speed_mms);
        let running = o.status == "running" && !mid_cook(o, ended, rules, speed);
        let next = if running { LifeStatus::Cut } else { LifeStatus::Cancelled };
        let kind = crate::life::kind(&o.kind);
        let need = kind.and_then(|k| match k.class {
            crate::life::Class::Need(n) => Some(n),
            _ => None,
        });
        let gained = match need.filter(|_| running) {
            Some(n) => recovered_need(conn, o, n, ended, rules)?,
            None => None,
        };
        let work = if running { kept_work(conn, o.world, &o.kind)? } else { None };
        let mut result = serde_json::json!({ "status": next.as_str(), "affects": crate::life::affects(&o.kind) });
        if let Some(g) = gained {
            result["gained"] = serde_json::json!(g.round() as i64);
        }
        if let Some(w) = &work {
            result["work"] = serde_json::json!(w);
        }
        if o.forced {
            result["forced"] = serde_json::json!(true);
        }
        let asked: serde_json::Value = serde_json::from_str(&o.input).unwrap_or_default();
        for key in crate::rules::KEPT_INPUT_KEYS {
            if let Some(v) = asked.get(key) {
                result[key] = v.clone();
            }
        }
        let result = result.to_string();
        conn.execute(
            "UPDATE life_activities SET status = ?2, ended_at = ?3, gained = ?4, shown = coalesce(?5, shown) WHERE id = ?1",
            params![o.id, next.as_str(), ended, gained, work.map(|w| w.stored())],
        )?;
        let logged = conn.execute(
            "UPDATE activity_log SET status = ?2, ended_at = ?3, result = ?4 WHERE life_id = ?1",
            params![o.id, log_status(next), ended, pack(&result)],
        )?;
        if logged == 0 {
            conn.execute(
                "INSERT INTO activity_log (world_id, job_id, call_id, kind, name, item, actor, source, input, result, status, forced, started_at, ended_at, life_id)
                 SELECT world_id, by_job, NULL, kind, type, item, 'agent', source, ?2, ?3, ?4, forced, coalesce(started_at, requested_at), ?5, id FROM life_activities WHERE id = ?1",
                params![o.id, pack(&o.input), pack(&result), log_status(next), ended],
            )?;
            index(conn, conn.last_insert_rowid(), &o.kind, &o.input, &result)?;
        }
        if running {
            if let Some(k) = kind.filter(|k| k.class != crate::life::Class::Chore) {
                let studio = crate::cooking::is_meal(k.name) && asked[crate::rules::PLACE_KEY].as_str().is_some_and(crate::cooking::studio_place);
                let event = crate::chores::Event {
                    activity: if studio { crate::rules::cooking::COOKED } else { k.name },
                    happened: true,
                    done: false,
                    worked: None,
                    began: false,
                };
                crate::chores::apply(conn, o.world, &[event], ended)?;
            }
        }
        let met = running && need.is_some();
        if !o.forced && !o.engine && !met {
            add_leftover(conn, o.world, o.id, "closed")?;
        }
    }
    Ok(open.len())
}

pub fn drinks(conn: &Connection, world_id: i64, kinds: &[&str], since: i64) -> Sql<Vec<i64>> {
    let marks = vec!["?"; kinds.len()].join(", ");
    let sql = format!(
        "SELECT ended_at FROM life_activities WHERE world_id = ? AND started_at IS NOT NULL AND ended_at IS NOT NULL AND ended_at >= ? AND type IN ({marks}) ORDER BY ended_at"
    );
    let mut args: Vec<SqlValue> = vec![SqlValue::Integer(world_id), SqlValue::Integer(since)];
    args.extend(kinds.iter().map(|k| SqlValue::Text(k.to_string())));
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params_from_iter(args), |r| r.get(0))?;
    rows.collect()
}

pub fn load_needs(conn: &Connection, world_id: i64) -> Sql<Vec<(String, f64, i64)>> {
    let mut stmt = conn.prepare("SELECT need, value, updated_at FROM needs WHERE world_id = ?1")?;
    let rows = stmt.query_map([world_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?;
    rows.collect()
}

pub fn save_needs(conn: &Connection, world_id: i64, keys: &[&str], values: &[f64], at: i64) -> Sql<()> {
    for (key, value) in keys.iter().zip(values) {
        conn.execute(
            "INSERT INTO needs (world_id, need, value, updated_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(world_id, need) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
            params![world_id, key, value, at],
        )?;
    }
    Ok(())
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Sort {
    Newest,
    Oldest,
    Longest,
    Shortest,
    Relevance,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Filter {
    pub query: Option<String>,
    pub from: Option<i64>,
    pub to: Option<i64>,
    pub kind: Option<String>,
    pub names: Vec<String>,
    pub items: Vec<String>,
    pub actor: Option<String>,
    pub source: Option<String>,
    pub status: Option<String>,
    pub forced: Option<bool>,
    pub job: Option<String>,
    pub sort: Sort,
    pub offset: i64,
    pub limit: i64,
}

fn one_of(value: &Option<String>, allowed: &[&str]) -> Result<Option<String>, Code> {
    match value.as_deref().map(str::trim).filter(|v| !v.is_empty()) {
        None => Ok(None),
        Some(v) if allowed.contains(&v) => Ok(Some(v.to_string())),
        Some(_) => Err(Code::ActivityBadInput),
    }
}

fn time_of(value: &Option<String>) -> Result<Option<i64>, Code> {
    match value.as_deref().map(str::trim).filter(|v| !v.is_empty()) {
        None => Ok(None),
        Some(v) => parse_iso(v).map(Some).ok_or(Code::ActivityBadInput),
    }
}

pub fn match_expr(query: &str) -> Option<String> {
    let folded = fold(query);
    let words: Vec<String> = folded
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .map(|w| format!("\"{w}\"*"))
        .collect();
    (!words.is_empty()).then(|| words.join(" "))
}

pub fn filter_of(q: &ActivityQuery, rules: &Rules) -> Result<Filter, Code> {
    if q.query.as_deref().is_some_and(|t| !crate::search::query_fits(t)) {
        return Err(Code::ActivityBadInput);
    }
    let too_many = |list: &Option<Vec<String>>| list.as_ref().is_some_and(|l| l.len() > crate::rules::FILTER_NAMES_MAX);
    if too_many(&q.names) || too_many(&q.items) {
        return Err(Code::ActivityBadInput);
    }
    let query = q.query.as_deref().and_then(match_expr);
    let sort = match q.sort.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        None if query.is_some() => Sort::Relevance,
        None | Some("newest") => Sort::Newest,
        Some("oldest") => Sort::Oldest,
        Some("longest") => Sort::Longest,
        Some("shortest") => Sort::Shortest,
        Some("relevance") if query.is_some() => Sort::Relevance,
        Some(_) => return Err(Code::ActivityBadInput),
    };
    let offset = q.offset.unwrap_or(0);
    let limit = q.limit.unwrap_or(rules.list_limit as i64);
    if offset < 0 || limit < 1 {
        return Err(Code::ActivityBadInput);
    }
    let clean = |list: &Option<Vec<String>>| -> Vec<String> { list.iter().flatten().map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect() };
    Ok(Filter {
        query,
        from: time_of(&q.from)?,
        to: time_of(&q.to)?,
        kind: one_of(&q.kind, &KINDS)?,
        names: clean(&q.names),
        items: clean(&q.items),
        actor: one_of(&q.actor, &ACTORS)?,
        source: one_of(&q.source, &SOURCES)?,
        status: one_of(&q.status, &STATUSES)?,
        forced: q.forced,
        job: q.job.as_deref().map(str::trim).filter(|j| !j.is_empty()).map(str::to_string),
        sort,
        offset,
        limit: limit.min(rules.list_limit_max as i64),
    })
}

const RECORD_COLUMNS: &str =
    "a.id, a.kind, a.name, a.item, a.actor, a.source, a.status, a.forced, a.job_id, a.started_at, a.ended_at, a.input, a.result, a.images, (SELECT j.title FROM jobs j WHERE j.id = a.job_id AND j.kind = 'helper')";

fn cut_text(text: String, chars: usize) -> (String, bool) {
    if text.chars().count() > chars {
        (text.chars().take(chars).collect(), true)
    } else {
        (text, false)
    }
}

fn result_object(text: &str) -> Option<serde_json::Value> {
    let trimmed = text.trim();
    let start = if trimmed.starts_with('{') || trimmed.starts_with('[') {
        0
    } else {
        trimmed.find('{')?
    };
    serde_json::from_str(&trimmed[start..]).ok().filter(serde_json::Value::is_object)
}

fn listed<'a>(value: &'a serde_json::Value, key: &str) -> impl Iterator<Item = &'a serde_json::Map<String, serde_json::Value>> {
    value
        .get(key)
        .and_then(serde_json::Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(serde_json::Value::as_object)
}

fn distinct<'a>(items: impl Iterator<Item = &'a serde_json::Map<String, serde_json::Value>>, key: &str, keep: impl Fn(&serde_json::Value) -> bool) -> usize {
    let mut seen = std::collections::HashSet::new();
    items
        .filter_map(|m| m.get(key).filter(|v| !v.is_null() && keep(v)))
        .filter(|v| seen.insert(v.to_string()))
        .count()
}

fn line_objects(text: &str) -> Vec<serde_json::Map<String, serde_json::Value>> {
    text.lines()
        .filter(|l| l.trim_start().starts_with('{'))
        .filter_map(|l| serde_json::from_str::<serde_json::Value>(l).ok())
        .filter_map(|v| match v {
            serde_json::Value::Object(m) => Some(m),
            _ => None,
        })
        .collect()
}

fn web_link(v: &serde_json::Value) -> bool {
    v.as_str().map(str::trim).is_some_and(|u| {
        let lower = u.to_ascii_lowercase();
        lower.starts_with("http://") || lower.starts_with("https://")
    })
}

pub fn summary_of(name: &str, result: &str) -> Option<StepSummary> {
    let counted = |n: usize| {
        Some(StepSummary {
            count: Some(u32::try_from(n).unwrap_or(u32::MAX)),
            exit_code: None,
        })
    };
    let any = |_: &serde_json::Value| true;
    match name {
        "shell_run" | "shell_output" => {
            let code = result_object(result)?.get("exit_code")?.as_i64()?;
            Some(StepSummary {
                count: None,
                exit_code: Some(code),
            })
        }
        "view_photos" => counted(distinct(line_objects(result).iter(), "photo_id", any)),
        "image_view" => counted(distinct(line_objects(result).iter(), "image_id", any)),
        _ => {
            let v = result_object(result)?;
            match name {
                "web_search" => counted(distinct(listed(&v, "results"), "url", web_link)),
                "doc_search" => {
                    let current = listed(&v, "results").count();
                    counted(if current > 0 { current } else { listed(&v, "passages").count() })
                }
                "memory_search" | "received_search" => counted(listed(&v, "results").filter(|r| r.get("id").is_some_and(|i| !i.is_null())).count()),
                "memory_list" | "received_list" | "memory_read" | "received_read" => {
                    counted(listed(&v, "records").filter(|r| r.get("id").is_some_and(|i| !i.is_null())).count())
                }
                "image_search" | "image_list" => counted(distinct(listed(&v, "images"), "image_id", any)),
                "search_photos" | "list_photos" => counted(distinct(listed(&v, "photos"), "photo_id", any)),
                "find_people" => counted(usize::try_from(v.get("count")?.as_u64()?).ok()?),
                "SearchIndexTool" | "MsearchTool" => {
                    let groups: Vec<&serde_json::Value> = match v.get("responses").and_then(serde_json::Value::as_array) {
                        Some(list) => list.iter().filter(|g| g.is_object()).collect(),
                        None => vec![&v],
                    };
                    let mut seen = std::collections::HashSet::new();
                    for (gi, g) in groups.iter().enumerate() {
                        for (hi, hit) in g.get("hits").map(|h| listed(h, "hits")).into_iter().flatten().enumerate() {
                            let key = hit
                                .get("_id")
                                .filter(|i| !i.is_null())
                                .map(|i| i.to_string())
                                .unwrap_or_else(|| format!("{gi}:{hi}"));
                            seen.insert(key);
                        }
                    }
                    counted(seen.len())
                }
                _ => None,
            }
        }
    }
}

fn record_of(r: &Row, preview: Option<usize>) -> Sql<ActivityRecord> {
    let input: Option<Vec<u8>> = r.get(11)?;
    let result: Option<Vec<u8>> = r.get(12)?;
    let input = input.map(|b| unpack(&b)).unwrap_or_default();
    let result = result.map(|b| unpack(&b));
    let name: String = r.get(2)?;
    let summary = result.as_deref().and_then(|text| summary_of(&name, text));
    let (input, a) = match preview {
        Some(n) => cut_text(input, n),
        None => (input, false),
    };
    let (result, b) = match (result, preview) {
        (Some(text), Some(n)) => {
            let (t, cut) = cut_text(text, n);
            (Some(t), cut)
        }
        (other, _) => (other, false),
    };
    Ok(ActivityRecord {
        id: r.get(0)?,
        kind: r.get(1)?,
        name,
        item: r.get(3)?,
        actor: r.get(4)?,
        source: r.get(5)?,
        status: r.get(6)?,
        forced: r.get::<_, i64>(7)? == 1,
        job_id: r.get(8)?,
        started_at: r.get(9)?,
        ended_at: r.get(10)?,
        input,
        result,
        shortened: a || b,
        summary,
        images: crate::pictures::shown(r.get::<_, Option<String>>(13)?.as_deref()),
        robot_title: r.get(14)?,
    })
}

pub const IDLE_ROW: &str = "(a.kind = 'leisure' AND a.source = 'self' AND a.forced = 0)";

fn conditions(world_id: i64, f: &Filter) -> (String, Vec<SqlValue>) {
    let mut sql = String::from(" WHERE a.world_id = ?");
    let mut args: Vec<SqlValue> = vec![SqlValue::Integer(world_id)];
    let mut add = |clause: &str, values: Vec<SqlValue>| {
        sql.push_str(" AND ");
        sql.push_str(clause);
        args.extend(values);
    };
    if let Some(q) = &f.query {
        add("activity_fts MATCH ?", vec![SqlValue::Text(q.clone())]);
    }
    if let Some(from) = f.from {
        add("a.started_at >= ?", vec![SqlValue::Integer(from)]);
    }
    if let Some(to) = f.to {
        add("a.started_at <= ?", vec![SqlValue::Integer(to)]);
    }
    if let Some(kind) = &f.kind {
        add("a.kind = ?", vec![SqlValue::Text(kind.clone())]);
    }
    for (column, list) in [("a.name", &f.names), ("a.item", &f.items)] {
        if !list.is_empty() {
            let marks = vec!["?"; list.len()].join(", ");
            add(&format!("{column} IN ({marks})"), list.iter().map(|v| SqlValue::Text(v.clone())).collect());
        }
    }
    if let Some(actor) = &f.actor {
        add("a.actor = ?", vec![SqlValue::Text(actor.clone())]);
    }
    if let Some(source) = &f.source {
        add("a.source = ?", vec![SqlValue::Text(source.clone())]);
    }
    if let Some(status) = &f.status {
        add("a.status = ?", vec![SqlValue::Text(status.clone())]);
    }
    if let Some(forced) = f.forced {
        add("a.forced = ?", vec![SqlValue::Integer(forced as i64)]);
    }
    if let Some(job) = &f.job {
        add("a.job_id = ?", vec![SqlValue::Text(job.clone())]);
    }
    (sql, args)
}

pub fn page(conn: &Connection, world_id: i64, f: &Filter, preview: usize) -> Sql<ActivityPage> {
    let from = if f.query.is_some() {
        " FROM activity_log a JOIN activity_fts ON activity_fts.rowid = a.id"
    } else {
        " FROM activity_log a"
    };
    let (mut where_sql, args) = conditions(world_id, f);
    let hides = f.kind.is_none() && f.source.is_none();
    let hidden_idle: i64 = if hides {
        conn.query_row(
            &format!("SELECT count(*){from}{where_sql} AND {IDLE_ROW}"),
            params_from_iter(args.iter()),
            |r| r.get(0),
        )?
    } else {
        0
    };
    if hides {
        where_sql.push_str(&format!(" AND NOT {IDLE_ROW}"));
    }
    let total: i64 = conn.query_row(&format!("SELECT count(*){from}{where_sql}"), params_from_iter(args.iter()), |r| r.get(0))?;
    let order = match f.sort {
        Sort::Newest => "a.started_at DESC, a.id DESC".to_string(),
        Sort::Oldest => "a.started_at ASC, a.id ASC".to_string(),
        Sort::Longest => format!("(coalesce(a.ended_at, {}) - a.started_at) DESC, a.id DESC", now_ms()),
        Sort::Shortest => format!("(coalesce(a.ended_at, {}) - a.started_at) ASC, a.id ASC", now_ms()),
        Sort::Relevance => "bm25(activity_fts) ASC, a.started_at DESC, a.id DESC".to_string(),
    };
    let mut all = args;
    all.push(SqlValue::Integer(f.limit));
    all.push(SqlValue::Integer(f.offset));
    let mut stmt = conn.prepare(&format!("SELECT {RECORD_COLUMNS}{from}{where_sql} ORDER BY {order} LIMIT ? OFFSET ?"))?;
    let records: Vec<ActivityRecord> = stmt
        .query_map(params_from_iter(all.iter()), |r| record_of(r, Some(preview)))?
        .collect::<Sql<_>>()?;
    let next = f.offset + records.len() as i64;
    Ok(ActivityPage {
        total,
        offset: f.offset,
        next_offset: (next < total).then_some(next),
        hidden_idle,
        records,
    })
}

pub fn record(conn: &Connection, world_id: i64, id: i64) -> Sql<Option<ActivityRecord>> {
    conn.query_row(
        &format!("SELECT {RECORD_COLUMNS} FROM activity_log a WHERE a.world_id = ?1 AND a.id = ?2"),
        params![world_id, id],
        |r| record_of(r, None),
    )
    .optional()
}

pub fn call_record(conn: &Connection, job_id: &str, call_id: &str, preview: usize) -> Sql<Option<(i64, ActivityRecord)>> {
    conn.query_row(
        &format!("SELECT {RECORD_COLUMNS}, a.world_id FROM activity_log a WHERE a.job_id = ?1 AND a.call_id = ?2"),
        params![job_id, call_id],
        |r| Ok((r.get(15)?, record_of(r, Some(preview))?)),
    )
    .optional()
}

pub fn delete_all(conn: &Connection, world_id: i64) -> Sql<i64> {
    conn.execute(
        "DELETE FROM activity_fts WHERE rowid IN (SELECT id FROM activity_log WHERE world_id = ?1)",
        [world_id],
    )?;
    Ok(conn.execute("DELETE FROM activity_log WHERE world_id = ?1", [world_id])? as i64)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_source_a_row_can_carry_is_a_listed_source() {
        use crate::protocol::JobKind;
        let written: Vec<&str> = JobKind::ALL
            .into_iter()
            .filter(|k| *k != JobKind::Summary)
            .map(JobKind::as_str)
            .chain([SELF_SOURCE, AUTO_SOURCE, PANEL_SOURCE])
            .collect();
        let mut listed = SOURCES.to_vec();
        let mut wanted = written.clone();
        listed.sort_unstable();
        wanted.sort_unstable();
        assert_eq!(
            listed, wanted,
            "a row's source is its job's kind, self, a robot's own chore take-over or the panel; summaries run without tools and write none"
        );
    }

    #[test]
    fn a_step_summary_counts_what_each_tool_found_and_keeps_the_exit_code() {
        let n = |name: &str, result: serde_json::Value| summary_of(name, &result.to_string()).and_then(|s| s.count);
        let web =
            serde_json::json!({ "results": [{ "url": "https://a.org" }, { "url": "https://a.org" }, { "url": "javascript:x" }, { "url": "http://b.org" }] });
        assert_eq!(n("web_search", web), Some(2));
        assert_eq!(n("doc_search", serde_json::json!({ "passages": [{}, {}] })), Some(2));
        assert_eq!(
            n(
                "memory_search",
                serde_json::json!({ "results": [{ "id": "a" }, { "id": null }, { "id": "b" }] })
            ),
            Some(2)
        );
        assert_eq!(n("received_read", serde_json::json!({ "records": [{ "id": 1 }] })), Some(1));
        assert_eq!(
            n("image_list", serde_json::json!({ "images": [{ "image_id": "i" }, { "image_id": "i" }] })),
            Some(1)
        );
        assert_eq!(
            n("search_photos", serde_json::json!({ "photos": [{ "photo_id": 1 }, { "photo_id": 2 }] })),
            Some(2)
        );
        assert_eq!(n("find_people", serde_json::json!({ "count": 3 })), Some(3));
        let msearch = serde_json::json!({ "responses": [{ "hits": { "hits": [{ "_id": "a" }, { "_id": "b" }] } }, { "hits": { "hits": [{ "_id": "a" }] } }] });
        assert_eq!(n("MsearchTool", msearch), Some(2));
        assert_eq!(
            summary_of("view_photos", "{\"photo_id\":1}\n{\"photo_id\":2}\nnot json").and_then(|s| s.count),
            Some(2)
        );
        assert_eq!(
            summary_of("shell_run", &serde_json::json!({ "output": "", "exit_code": 2 }).to_string()),
            Some(StepSummary {
                count: None,
                exit_code: Some(2)
            })
        );
        assert_eq!(summary_of("shell_run", "{\"output\": \"cut"), None);
        assert_eq!(summary_of("web_fetch", "{}"), None);
        assert_eq!(summary_of("web_search", "no json"), None);
    }

    #[test]
    fn a_crash_mid_sleep_keeps_what_it_slept_at_least_the_floor_while_a_started_workout_or_meal_still_counts_in_full() {
        let rules = crate::rules::RULES;
        let half_hour_sleep = 30 * 60_000;
        assert_eq!(
            recovered_gain("sleep", 75.0, Some(35.0), half_hour_sleep, &rules),
            (75.0, 35.0),
            "a sleep that had gained 35 of its 50 keeps them"
        );
        assert_eq!(
            recovered_gain("sleep", 42.0, Some(2.0), half_hour_sleep, &rules),
            (50.0, 10.0),
            "one that had gained 2 of 50 keeps the floor of 10"
        );
        assert_eq!(
            recovered_gain("sleep", 40.0, None, half_hour_sleep, &rules),
            (50.0, 10.0),
            "no gain logged: the floor"
        );
        assert_eq!(
            recovered_gain("sleep", 95.0, None, half_hour_sleep, &rules),
            (96.0, 1.0),
            "never more than the need maximum allows"
        );
        let two_minute_workout = 2 * 60_000;
        assert_eq!(recovered_gain("exercise", 70.0, Some(30.0), two_minute_workout, &rules), (80.0, 40.0));
        assert_eq!(
            recovered_gain("exercise", 41.0, Some(1.0), two_minute_workout, &rules),
            (80.0, 40.0),
            "a started workout counts its whole planned span"
        );
        assert_eq!(recovered_gain("eat", 30.0, Some(2.0), 120_000, &rules), (100.0, 70.0));
        assert_eq!(recovered_gain("toilet", 100.0, None, 30_000, &rules), (100.0, 0.0));
    }

    #[test]
    fn turkish_letters_fold_so_either_spelling_finds_the_other() {
        assert_eq!(fold("Işık İÇİN Şarkı Ğ Çay Öğle Üzüm"), "isik icin sarki g cay ogle uzum");
        assert_eq!(fold("ılık"), fold("ILIK"));
        assert_eq!(fold("istasyon"), fold("İSTASYON"));
        assert_eq!(match_expr("Kitap, OKU!"), Some("\"kitap\"* \"oku\"*".to_string()));
        assert_eq!(match_expr(" ,. "), None);
    }
}
