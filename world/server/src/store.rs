use rusqlite::{params, Connection, OptionalExtension, Row};

use crate::body::Settings;
use crate::db::{now_ms, pack, read_text, stored_text, unpack};
use crate::protocol::{Body, ConversationView, JobKind, MessageStatus, MessageView, PreviewView, Role, SpeakerSource, UsageView, WalkMode};
use crate::rules::Rules;

pub type Sql<T> = Result<T, rusqlite::Error>;

#[derive(Clone, Debug, PartialEq)]
pub struct ConnectionRow {
    pub id: i64,
    pub name: String,
    pub base_url: String,
    pub token_hash: String,
    pub linked: bool,
    pub seen: bool,
    pub their_protocol: Option<u64>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct WorldRow {
    pub id: i64,
    pub connection_id: i64,
    pub person_id: Option<String>,
    pub name: String,
    pub show_app_chats: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub struct KeyRow {
    pub id: i64,
    pub world_id: i64,
    pub blackshard_key_id: Option<String>,
    pub invalid_at: Option<i64>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct JobRow {
    pub id: String,
    pub world_id: i64,
    pub blackshard_job_id: Option<String>,
    pub kind: JobKind,
    pub parent_job: Option<String>,
    pub run_id: Option<String>,
    pub helper_index: Option<i64>,
    pub title: Option<String>,
    pub conversation_id: Option<i64>,
    pub embodied: Body,
    pub status: String,
    pub final_text: Option<String>,
    pub started_at: i64,
    pub ended_at: Option<i64>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct ActivityRow {
    pub id: i64,
    pub world_id: i64,
    pub job_id: Option<String>,
    pub call_id: Option<String>,
    pub name: String,
    pub item: Option<String>,
    pub actor: String,
    pub source: String,
    pub input: String,
    pub result: Option<String>,
    pub status: String,
    pub started_at: i64,
    pub ended_at: Option<i64>,
}

pub struct NewJob<'a> {
    pub id: &'a str,
    pub world_id: i64,
    pub connection_id: i64,
    pub blackshard_job_id: Option<&'a str>,
    pub kind: JobKind,
    pub parent_job: Option<&'a str>,
    pub run_id: Option<&'a str>,
    pub helper_index: Option<i64>,
    pub title: Option<&'a str>,
    pub conversation_id: Option<i64>,
}

pub struct NewActivity<'a> {
    pub world_id: i64,
    pub job_id: &'a str,
    pub call_id: &'a str,
    pub name: &'a str,
    pub item: Option<&'a str>,
    pub actor: &'static str,
    pub source: &'static str,
    pub input: &'a str,
    pub status: &'static str,
}

pub fn add_connection(conn: &Connection, name: &str, base_url: &str, token_hash: &str) -> Sql<i64> {
    conn.execute(
        "INSERT INTO connections (name, base_url, mcp_token_hash, created_at) VALUES (?1, ?2, ?3, ?4)",
        params![name, base_url, token_hash, now_ms()],
    )?;
    Ok(conn.last_insert_rowid())
}

pub fn connections(conn: &Connection) -> Sql<Vec<ConnectionRow>> {
    let mut stmt = conn.prepare("SELECT id, name, base_url, mcp_token_hash, hooks_linked, mcp_seen, hook_protocol FROM connections ORDER BY id")?;
    let rows = stmt.query_map([], |r| {
        Ok(ConnectionRow {
            id: r.get(0)?,
            name: r.get(1)?,
            base_url: r.get(2)?,
            token_hash: r.get(3)?,
            linked: r.get(4)?,
            seen: r.get(5)?,
            their_protocol: r.get::<_, Option<i64>>(6)?.map(|p| p.max(0) as u64),
        })
    })?;
    rows.collect()
}

pub fn save_link_state(conn: &Connection, id: i64, linked: bool, seen: bool, their_protocol: Option<u64>) -> Sql<()> {
    conn.execute(
        "UPDATE connections SET hooks_linked = ?2, mcp_seen = ?3, hook_protocol = ?4 WHERE id = ?1",
        params![id, linked, seen, their_protocol.map(|p| p as i64)],
    )
    .map(|_| ())
}

fn world_of(r: &Row) -> Sql<WorldRow> {
    Ok(WorldRow {
        id: r.get(0)?,
        connection_id: r.get(1)?,
        person_id: r.get(2)?,
        name: r.get(3)?,
        show_app_chats: r.get::<_, i64>(4)? == 1,
    })
}

pub fn world(conn: &Connection, id: i64) -> Sql<Option<WorldRow>> {
    conn.query_row(
        "SELECT id, connection_id, person_id, name, show_app_chats FROM worlds WHERE id = ?1",
        [id],
        world_of,
    )
    .optional()
}

pub fn conversation_speaker(conn: &Connection, conversation_id: i64) -> Sql<Option<(String, SpeakerSource)>> {
    let row: Option<(Option<String>, Option<String>)> = conn
        .query_row("SELECT speaker, speaker_source FROM conversations WHERE id = ?1", [conversation_id], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })
        .optional()?;
    Ok(row.and_then(|(name, source)| named(name, source)))
}

#[derive(Debug, PartialEq, Eq)]
pub enum SpeakerChange {
    Unchanged,
    Changed,
    Kept,
}

pub fn set_conversation_speaker(conn: &Connection, conversation_id: i64, raw: Option<&str>, by: SpeakerSource) -> Sql<SpeakerChange> {
    let current: Option<(Option<String>, Option<String>)> = conn
        .query_row("SELECT speaker, speaker_source FROM conversations WHERE id = ?1", [conversation_id], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })
        .optional()?;
    let Some((name, source)) = current else { return Ok(SpeakerChange::Unchanged) };
    if by == SpeakerSource::Agent && source.as_deref() == Some(SpeakerSource::Person.as_str()) {
        return Ok(SpeakerChange::Kept);
    }
    let wanted = raw.and_then(speaker_of);
    let wanted_source = wanted.as_ref().map(|_| by.as_str());
    if name == wanted && source.as_deref() == wanted_source {
        return Ok(SpeakerChange::Unchanged);
    }
    conn.execute(
        "UPDATE conversations SET speaker = ?2, speaker_source = ?3 WHERE id = ?1",
        params![conversation_id, wanted, wanted_source],
    )?;
    Ok(SpeakerChange::Changed)
}

pub fn speaker_of(raw: &str) -> Option<String> {
    let name: String = raw
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .filter(|c| !c.is_control())
        .take(crate::rules::SPEAKER_MAX_CHARS)
        .collect();
    let name = name.trim().to_string();
    (!name.is_empty()).then_some(name)
}

pub fn worlds_of(conn: &Connection, connection_id: i64) -> Sql<Vec<i64>> {
    let mut stmt = conn.prepare("SELECT id FROM worlds WHERE connection_id = ?1 ORDER BY id")?;
    let rows = stmt.query_map([connection_id], |r| r.get(0))?;
    rows.collect()
}

pub fn add_world(conn: &Connection, connection_id: i64, person_id: Option<&str>) -> Sql<i64> {
    conn.execute(
        "INSERT INTO worlds (connection_id, person_id, created_at) VALUES (?1, ?2, ?3)",
        params![connection_id, person_id, now_ms()],
    )?;
    Ok(conn.last_insert_rowid())
}

pub fn world_by_person(conn: &Connection, connection_id: i64, person_id: &str) -> Sql<Option<i64>> {
    conn.query_row(
        "SELECT id FROM worlds WHERE connection_id = ?1 AND person_id = ?2",
        params![connection_id, person_id],
        |r| r.get(0),
    )
    .optional()
}

pub fn app_chats_world(conn: &Connection, connection_id: i64) -> Sql<Option<i64>> {
    conn.query_row("SELECT id FROM worlds WHERE connection_id = ?1 AND show_app_chats = 1", [connection_id], |r| {
        r.get(0)
    })
    .optional()
}

pub fn set_person(conn: &Connection, world_id: i64, person_id: &str) -> Sql<()> {
    conn.execute("UPDATE worlds SET person_id = ?2 WHERE id = ?1", params![world_id, person_id])
        .map(|_| ())
}

pub fn set_show_app_chats(conn: &Connection, world_id: i64, on: bool) -> Sql<()> {
    conn.execute("UPDATE worlds SET show_app_chats = ?2 WHERE id = ?1", params![world_id, on as i64])
        .map(|_| ())
}

pub fn world_is_empty(conn: &Connection, world_id: i64) -> Sql<bool> {
    let used: i64 = conn.query_row(
        "SELECT (SELECT count(*) FROM world_keys WHERE world_id = ?1) + (SELECT count(*) FROM conversations WHERE world_id = ?1) + (SELECT count(*) FROM jobs WHERE world_id = ?1) + (SELECT count(*) FROM activity_log WHERE world_id = ?1 AND life_id IS NULL) + (SELECT count(*) FROM worlds WHERE id = ?1 AND person_id IS NOT NULL)",
        [world_id],
        |r| r.get(0),
    )?;
    Ok(used == 0)
}

pub fn delete_world(conn: &Connection, world_id: i64) -> Sql<()> {
    crate::activity::delete_all(conn, world_id)?;
    for table in [
        "needs",
        "leftovers",
        "life_activities",
        "engram_chats",
        "engram_rooms",
        "books",
        "screenings",
        "plants",
        "plant_picks",
        "hobby_works",
    ] {
        conn.execute(&format!("DELETE FROM {table} WHERE world_id = ?1"), [world_id])?;
    }
    conn.execute("DELETE FROM worlds WHERE id = ?1", [world_id]).map(|_| ())
}

fn key_of(r: &Row) -> Sql<KeyRow> {
    Ok(KeyRow {
        id: r.get(0)?,
        world_id: r.get(1)?,
        blackshard_key_id: r.get(2)?,
        invalid_at: r.get(3)?,
    })
}

const KEY_COLUMNS: &str = "k.id, k.world_id, k.blackshard_key_id, k.invalid_at";

pub fn key(conn: &Connection, id: i64) -> Sql<Option<KeyRow>> {
    conn.query_row(&format!("SELECT {KEY_COLUMNS} FROM world_keys k WHERE k.id = ?1"), [id], key_of)
        .optional()
}

pub fn key_by_hash(conn: &Connection, connection_id: i64, hash: &str) -> Sql<Option<KeyRow>> {
    conn.query_row(
        &format!("SELECT {KEY_COLUMNS} FROM world_keys k JOIN worlds w ON w.id = k.world_id WHERE w.connection_id = ?1 AND k.key_hash = ?2"),
        params![connection_id, hash],
        key_of,
    )
    .optional()
}

pub fn key_by_blackshard(conn: &Connection, connection_id: i64, key_id: &str) -> Sql<Option<KeyRow>> {
    conn.query_row(
        &format!("SELECT {KEY_COLUMNS} FROM world_keys k JOIN worlds w ON w.id = k.world_id WHERE w.connection_id = ?1 AND k.blackshard_key_id = ?2 ORDER BY k.invalid_at IS NOT NULL, k.id DESC LIMIT 1"),
        params![connection_id, key_id],
        key_of,
    )
    .optional()
}

pub fn add_key(conn: &Connection, world_id: i64, hash: &str, sealed: &[u8]) -> Sql<i64> {
    conn.execute(
        "INSERT INTO world_keys (world_id, key_hash, api_key, added_at) VALUES (?1, ?2, ?3, ?4)",
        params![world_id, hash, sealed, now_ms()],
    )?;
    Ok(conn.last_insert_rowid())
}

pub fn renew_key(conn: &Connection, id: i64, sealed: &[u8]) -> Sql<()> {
    conn.execute("UPDATE world_keys SET api_key = ?2, invalid_at = NULL WHERE id = ?1", params![id, sealed])
        .map(|_| ())
}

pub fn set_key_blackshard(conn: &Connection, id: i64, key_id: &str) -> Sql<()> {
    conn.execute("UPDATE world_keys SET blackshard_key_id = ?2 WHERE id = ?1", params![id, key_id])
        .map(|_| ())
}

pub fn move_key(conn: &Connection, id: i64, world_id: i64) -> Sql<()> {
    conn.execute("UPDATE world_keys SET world_id = ?2 WHERE id = ?1", params![id, world_id])
        .map(|_| ())
}

pub fn invalidate_key(conn: &Connection, id: i64) -> Sql<()> {
    conn.execute(
        "UPDATE world_keys SET invalid_at = ?2 WHERE id = ?1 AND invalid_at IS NULL",
        params![id, now_ms()],
    )
    .map(|_| ())
}

pub fn revive_key(conn: &Connection, id: i64) -> Sql<()> {
    conn.execute("UPDATE world_keys SET invalid_at = NULL WHERE id = ?1", [id]).map(|_| ())
}

pub fn sealed_keys(conn: &Connection, connection_id: i64, most: usize) -> Sql<Vec<(KeyRow, String, Vec<u8>)>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {KEY_COLUMNS}, k.key_hash, k.api_key FROM world_keys k JOIN worlds w ON w.id = k.world_id WHERE w.connection_id = ?1 ORDER BY k.invalid_at IS NOT NULL, k.added_at DESC, k.id DESC LIMIT ?2"
    ))?;
    let rows = stmt.query_map(params![connection_id, most as i64], |r| Ok((key_of(r)?, r.get(4)?, r.get(5)?)))?;
    rows.collect()
}

pub fn key_secret(conn: &Connection, id: i64) -> Sql<Option<Vec<u8>>> {
    conn.query_row("SELECT api_key FROM world_keys WHERE id = ?1 AND invalid_at IS NULL", [id], |r| r.get(0))
        .optional()
}

pub fn any_sealed(conn: &Connection) -> Sql<Option<Vec<u8>>> {
    conn.query_row("SELECT api_key FROM world_keys ORDER BY id LIMIT 1", [], |r| r.get(0))
        .optional()
}

pub fn valid_keys(conn: &Connection, world_id: i64) -> Sql<i64> {
    conn.query_row("SELECT count(*) FROM world_keys WHERE world_id = ?1 AND invalid_at IS NULL", [world_id], |r| {
        r.get(0)
    })
}

pub fn probe_key(conn: &Connection, connection_id: i64) -> Sql<Option<(i64, Vec<u8>)>> {
    conn.query_row(
        "SELECT k.id, k.api_key FROM world_keys k JOIN worlds w ON w.id = k.world_id WHERE w.connection_id = ?1 AND k.invalid_at IS NULL ORDER BY k.added_at DESC LIMIT 1",
        [connection_id],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )
    .optional()
}

const JOB_COLUMNS: &str =
    "id, world_id, blackshard_job_id, kind, parent_job, run_id, helper_index, title, conversation_id, embodied, status, final_text, started_at, ended_at";

fn job_of(r: &Row) -> Sql<JobRow> {
    let kind: String = r.get(3)?;
    let embodied: String = r.get(9)?;
    let final_text: Option<Vec<u8>> = r.get(11)?;
    Ok(JobRow {
        id: r.get(0)?,
        world_id: r.get(1)?,
        blackshard_job_id: r.get(2)?,
        kind: JobKind::parse(&kind).unwrap_or(JobKind::AppChat),
        parent_job: r.get(4)?,
        run_id: r.get(5)?,
        helper_index: r.get(6)?,
        title: r.get(7)?,
        conversation_id: r.get(8)?,
        embodied: Body::parse(&embodied),
        status: r.get(10)?,
        final_text: final_text.map(|b| unpack(&b)),
        started_at: r.get(12)?,
        ended_at: r.get(13)?,
    })
}

pub fn insert_job(conn: &Connection, job: &NewJob) -> Sql<bool> {
    let changed = conn.execute(
        "INSERT OR IGNORE INTO jobs (id, world_id, connection_id, blackshard_job_id, kind, parent_job, run_id, helper_index, title, conversation_id, embodied, status, started_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'none', 'running', ?11)",
        params![job.id, job.world_id, job.connection_id, job.blackshard_job_id, job.kind.as_str(), job.parent_job, job.run_id, job.helper_index, job.title, job.conversation_id, now_ms()],
    )?;
    Ok(changed == 1)
}

pub fn job(conn: &Connection, id: &str) -> Sql<Option<JobRow>> {
    conn.query_row(&format!("SELECT {JOB_COLUMNS} FROM jobs WHERE id = ?1"), [id], job_of)
        .optional()
}

pub fn job_by_blackshard(conn: &Connection, connection_id: i64, blackshard_job_id: &str) -> Sql<Option<JobRow>> {
    conn.query_row(
        &format!("SELECT {JOB_COLUMNS} FROM jobs WHERE connection_id = ?1 AND blackshard_job_id = ?2"),
        params![connection_id, blackshard_job_id],
        job_of,
    )
    .optional()
}

pub fn set_job_blackshard(conn: &Connection, id: &str, blackshard_job_id: &str) -> Sql<()> {
    conn.execute(
        "UPDATE jobs SET blackshard_job_id = ?2 WHERE id = ?1 AND blackshard_job_id IS NULL",
        params![id, blackshard_job_id],
    )
    .map(|_| ())
}

pub fn set_embodied(conn: &Connection, id: &str, body: Body) -> Sql<()> {
    conn.execute("UPDATE jobs SET embodied = ?2 WHERE id = ?1", params![id, body.as_str()])
        .map(|_| ())
}

pub fn move_job(conn: &Connection, id: &str, world_id: i64) -> Sql<()> {
    conn.execute("UPDATE jobs SET world_id = ?2 WHERE id = ?1", params![id, world_id])?;
    conn.execute("UPDATE activity_log SET world_id = ?2 WHERE job_id = ?1", params![id, world_id])
        .map(|_| ())
}

pub fn jobs_of(conn: &Connection, world_id: i64) -> Sql<Vec<JobRow>> {
    let mut stmt = conn.prepare(&format!("SELECT {JOB_COLUMNS} FROM jobs WHERE world_id = ?1 ORDER BY started_at, rowid"))?;
    let rows = stmt.query_map([world_id], job_of)?;
    rows.collect()
}

pub fn running_jobs(conn: &Connection, world_id: i64) -> Sql<Vec<JobRow>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {JOB_COLUMNS} FROM jobs WHERE world_id = ?1 AND status = 'running' ORDER BY started_at, rowid"
    ))?;
    let rows = stmt.query_map([world_id], job_of)?;
    rows.collect()
}

pub fn end_job(conn: &Connection, id: &str, status: &str, final_text: Option<&str>) -> Sql<bool> {
    let changed = conn.execute(
        "UPDATE jobs SET status = CASE WHEN status = 'running' THEN ?2 ELSE status END, final_text = coalesce(?3, final_text), ended_at = coalesce(ended_at, ?4), embodied = 'none' WHERE id = ?1",
        params![id, status, final_text.filter(|t| !t.is_empty()).map(pack), now_ms()],
    )?;
    Ok(changed == 1)
}

pub fn close_job_if_running(conn: &Connection, id: &str, status: &str) -> Sql<bool> {
    let changed = conn.execute(
        "UPDATE jobs SET status = ?2, ended_at = ?3, embodied = 'none' WHERE id = ?1 AND status = 'running'",
        params![id, status, now_ms()],
    )?;
    Ok(changed == 1)
}

fn activity_of(r: &Row) -> Sql<ActivityRow> {
    let input: Option<Vec<u8>> = r.get(8)?;
    let result: Option<Vec<u8>> = r.get(9)?;
    Ok(ActivityRow {
        id: r.get(0)?,
        world_id: r.get(1)?,
        job_id: r.get(2)?,
        call_id: r.get(3)?,
        name: r.get(4)?,
        item: r.get(5)?,
        actor: r.get(6)?,
        source: r.get(7)?,
        input: input.map(|b| unpack(&b)).unwrap_or_default(),
        result: result.map(|b| unpack(&b)),
        status: r.get(10)?,
        started_at: r.get(11)?,
        ended_at: r.get(12)?,
    })
}

pub fn start_activity(conn: &Connection, a: &NewActivity) -> Sql<bool> {
    let now = now_ms();
    let ended = (a.status != "running").then_some(now);
    let changed = conn.execute(
        "INSERT OR IGNORE INTO activity_log (world_id, job_id, call_id, kind, name, item, actor, source, input, status, started_at, ended_at) VALUES (?1, ?2, ?3, 'tool', ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
        params![a.world_id, a.job_id, a.call_id, a.name, a.item, a.actor, a.source, pack(a.input), a.status, now, ended],
    )?;
    if changed == 1 {
        crate::activity::index(conn, conn.last_insert_rowid(), a.name, a.input, "")?;
    }
    Ok(changed == 1)
}

pub fn end_activity(conn: &Connection, job_id: &str, call_id: &str, status: &str, result: &str) -> Sql<bool> {
    let changed = conn.execute(
        "UPDATE activity_log SET status = CASE WHEN status IN ('denied', 'declined') THEN status ELSE ?3 END, result = ?4, ended_at = ?5 WHERE job_id = ?1 AND call_id = ?2",
        params![job_id, call_id, status, pack(result), now_ms()],
    )?;
    if changed == 1 {
        crate::activity::index_call(conn, job_id, call_id)?;
    }
    Ok(changed == 1)
}

pub fn person_activity(conn: &Connection, world_id: i64, name: &str, input: &str, result: &str, status: &str) -> Sql<i64> {
    let now = now_ms();
    conn.execute(
        "INSERT INTO activity_log (world_id, job_id, call_id, kind, name, item, actor, source, input, result, status, started_at, ended_at) VALUES (?1, NULL, NULL, 'tool', ?2, NULL, ?3, ?4, ?5, ?6, ?7, ?8, ?8)",
        params![world_id, name, crate::rules::PERSON, crate::rules::PANEL_SOURCE, pack(input), pack(result), status, now],
    )?;
    let id = conn.last_insert_rowid();
    crate::activity::index(conn, id, name, input, result)?;
    Ok(id)
}

pub fn decline_activity(conn: &Connection, job_id: &str, call_id: &str) -> Sql<bool> {
    let changed = conn.execute(
        "UPDATE activity_log SET status = 'declined', ended_at = ?3 WHERE job_id = ?1 AND call_id = ?2 AND status = 'running'",
        params![job_id, call_id, now_ms()],
    )?;
    Ok(changed == 1)
}

/// Cancels the ended job's tool calls still open. Only calls: a life activity the job asked for (its row has no
/// call id) goes on after the job and is ended by the life, so a meal already on its way or running is never logged
/// as cancelled while the engram eats.
pub fn cancel_open_activity(conn: &Connection, job_id: &str) -> Sql<Vec<String>> {
    let open = format!(
        "job_id = ?1 AND status = 'running' AND NOT {} AND call_id IS NOT NULL",
        crate::activity::ROBOT_CHORE
    );
    let calls: Vec<String> = {
        let mut stmt = conn.prepare(&format!("SELECT call_id FROM activity_log WHERE {open}"))?;
        let rows = stmt.query_map([job_id], |r| r.get(0))?;
        rows.collect::<Sql<_>>()?
    };
    conn.execute(
        &format!("UPDATE activity_log SET status = 'cancelled', ended_at = ?2 WHERE {open}"),
        params![job_id, now_ms()],
    )?;
    Ok(calls)
}

pub fn activity(conn: &Connection, world_id: i64) -> Sql<Vec<ActivityRow>> {
    let mut stmt =
        conn.prepare("SELECT id, world_id, job_id, call_id, name, item, actor, source, input, result, status, started_at, ended_at FROM activity_log WHERE world_id = ?1 ORDER BY id")?;
    let rows = stmt.query_map([world_id], activity_of)?;
    rows.collect()
}

pub fn running_on(conn: &Connection, connection_id: i64) -> Sql<Vec<JobRow>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {JOB_COLUMNS} FROM jobs WHERE connection_id = ?1 AND status = 'running' ORDER BY started_at, rowid"
    ))?;
    let rows = stmt.query_map([connection_id], job_of)?;
    rows.collect()
}

pub fn silent_jobs(conn: &Connection, before: i64) -> Sql<Vec<JobRow>> {
    let kinds: Vec<String> = WORLD_KINDS.iter().map(|k| format!("'{}'", k.as_str())).collect();
    let mut stmt = conn.prepare(&format!(
        "SELECT {JOB_COLUMNS} FROM jobs j WHERE status = 'running' AND kind NOT IN ({}) AND max(started_at, coalesce((SELECT max(max(a.started_at, coalesce(a.ended_at, 0))) FROM activity_log a WHERE a.job_id = j.id), 0)) < ?1 ORDER BY started_at, rowid",
        kinds.join(", ")
    ))?;
    let rows = stmt.query_map([before], job_of)?;
    rows.collect()
}

pub fn unbody_running(conn: &Connection) -> Sql<usize> {
    conn.execute("UPDATE jobs SET embodied = 'none' WHERE status = 'running' AND embodied = 'agent'", [])
}

pub const WORLD_KINDS: [JobKind; 5] = JobKind::WORLD;

pub fn close_world_jobs(conn: &Connection) -> Sql<Vec<String>> {
    let kinds: Vec<&str> = WORLD_KINDS.iter().map(|k| k.as_str()).collect();
    let mut stmt = conn.prepare("SELECT id FROM jobs WHERE status = 'running' AND kind IN (?1, ?2, ?3, ?4, ?5) ORDER BY started_at, rowid")?;
    let ids = stmt
        .query_map(rusqlite::params_from_iter(kinds.iter()), |r| r.get::<_, String>(0))?
        .collect::<Sql<Vec<String>>>()?;
    for id in &ids {
        close_job_if_running(conn, id, "error")?;
        cancel_open_activity(conn, id)?;
    }
    Ok(ids)
}

pub fn body_settings(conn: &Connection, world_id: i64, rules: &Rules) -> Sql<Settings> {
    let text: String = conn.query_row("SELECT settings FROM worlds WHERE id = ?1", [world_id], |r| r.get(0))?;
    let stored: serde_json::Value = serde_json::from_str(&text).unwrap_or_default();
    let base = Settings::defaults(rules);
    let walk_mode = match stored.get("walk_mode").and_then(serde_json::Value::as_str) {
        Some("teleport") => WalkMode::Teleport,
        _ => base.walk_mode,
    };
    let speed_mms = stored
        .get("walk_speed")
        .and_then(serde_json::Value::as_f64)
        .map(|s| ((s * 1000.0).round() as u64).min(rules.walk_speed_max_mms))
        .filter(|s| (rules.walk_speed_min_mms..=rules.walk_speed_max_mms).contains(s))
        .unwrap_or(base.speed_mms);
    let copies = stored
        .get("copies")
        .and_then(serde_json::Value::as_u64)
        .map(|c| c as u8)
        .filter(|c| (rules.copies_min..=rules.copies_max).contains(c))
        .unwrap_or(base.copies);
    Ok(Settings { walk_mode, speed_mms, copies })
}

pub fn save_body_settings(conn: &Connection, world_id: i64, settings: &Settings) -> Sql<()> {
    let text: String = conn.query_row("SELECT settings FROM worlds WHERE id = ?1", [world_id], |r| r.get(0))?;
    let mut stored: serde_json::Value = serde_json::from_str(&text).unwrap_or_else(|_| serde_json::json!({}));
    if !stored.is_object() {
        stored = serde_json::json!({});
    }
    stored["walk_mode"] = serde_json::to_value(settings.walk_mode).unwrap_or_default();
    stored["walk_speed"] = serde_json::json!(settings.speed_mms as f64 / 1000.0);
    stored["copies"] = serde_json::json!(settings.copies);
    conn.execute("UPDATE worlds SET settings = ?2 WHERE id = ?1", params![world_id, stored.to_string()])
        .map(|_| ())
}

pub fn event_answer(conn: &Connection, connection_id: i64, event_id: &str) -> Sql<Option<String>> {
    conn.query_row(
        "SELECT answer FROM hook_events WHERE connection_id = ?1 AND event_id = ?2",
        params![connection_id, event_id],
        |r| r.get(0),
    )
    .optional()
}

pub fn save_event(conn: &Connection, event_id: &str, connection_id: i64, tool: &str, answer: &str) -> Sql<()> {
    conn.execute(
        "INSERT OR IGNORE INTO hook_events (event_id, connection_id, tool, answer, received_at) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![event_id, connection_id, tool, answer, now_ms()],
    )
    .map(|_| ())
}

pub fn prune_events(conn: &Connection, before: i64) -> Sql<usize> {
    conn.execute("DELETE FROM hook_events WHERE received_at < ?1", [before])
}

pub fn add_conversation(conn: &Connection, world_id: i64, title: &str) -> Sql<i64> {
    let now = now_ms();
    conn.execute(
        "INSERT INTO conversations (world_id, title, title_fold, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4)",
        params![world_id, title, crate::search::fold(title), now],
    )?;
    Ok(conn.last_insert_rowid())
}

pub const CONVERSATION_COLUMNS: &str = "world_id, id, title, self_started, created_at, updated_at, speaker, speaker_source";

fn named(name: Option<String>, source: Option<String>) -> Option<(String, SpeakerSource)> {
    let name = name.filter(|n| !n.trim().is_empty())?;
    Some((name, source.as_deref().and_then(SpeakerSource::parse).unwrap_or(SpeakerSource::Agent)))
}

pub fn conversation_of(r: &Row) -> Sql<(i64, ConversationView)> {
    let speaker = named(r.get(6)?, r.get(7)?);
    Ok((
        r.get(0)?,
        ConversationView {
            conversation_id: r.get(1)?,
            title: r.get(2)?,
            self_started: r.get::<_, i64>(3)? == 1,
            created_at: r.get(4)?,
            updated_at: r.get(5)?,
            preview: None,
            unread: false,
            engram: false,
            speaker_source: speaker.as_ref().map(|s| s.1),
            speaker: speaker.map(|s| s.0),
        },
    ))
}

pub fn job_conversation(conn: &Connection, job: &JobRow) -> Sql<Option<i64>> {
    let mut current = Some(job.clone());
    for _ in 0..4 {
        let Some(row) = current else { return Ok(None) };
        if let Some(id) = row.conversation_id {
            return Ok(Some(id));
        }
        let found: Option<i64> = conn
            .query_row(
                "SELECT conversation_id FROM messages WHERE job_id = ?1 ORDER BY seq DESC LIMIT 1",
                [&row.id],
                |r| r.get(0),
            )
            .optional()?;
        if found.is_some() {
            return Ok(found);
        }
        current = match row.parent_job.as_deref() {
            Some(parent) => self::job(conn, parent)?,
            None => None,
        };
    }
    Ok(None)
}

pub const PREVIEW_CHARS: usize = 200;

pub fn preview_text(text: &str) -> String {
    let plain: String = text.replace(['*', '`', '#', '>', '|'], " ").split_whitespace().collect::<Vec<_>>().join(" ");
    plain.chars().take(PREVIEW_CHARS).collect()
}

pub fn decorate(conn: &Connection, view: &mut ConversationView) -> Sql<()> {
    let id = view.conversation_id;
    view.preview = conn
        .query_row(
            "SELECT role, text, status, (SELECT count(*) FROM attachments a WHERE a.message_id = m.id) + (SELECT count(*) FROM files f WHERE f.message_id = m.id) FROM messages m WHERE conversation_id = ?1 AND NOT (status = 'streaming' AND text = '') ORDER BY seq DESC LIMIT 1",
            [id],
            |r| {
                let role: String = r.get(0)?;
                let status: String = r.get(2)?;
                Ok(PreviewView {
                    role: role_of(&role),
                    text: preview_text(&read_text(r, 1)?),
                    status: status_of(&status),
                    files: r.get(3)?,
                })
            },
        )
        .optional()?;
    view.engram = conn.query_row("SELECT EXISTS (SELECT 1 FROM engram_chats WHERE conversation_id = ?1)", [id], |r| r.get(0))?;
    view.unread = conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE m.conversation_id = ?1 AND m.role = 'agent' AND m.seq > c.read_seq AND m.status IN ('done', 'silent', 'partial', 'error'))",
        [id],
        |r| r.get(0),
    )?;
    Ok(())
}

pub fn mark_read(conn: &Connection, id: i64) -> Sql<bool> {
    let changed = conn.execute(
        "UPDATE conversations SET read_seq = coalesce((SELECT max(seq) FROM messages WHERE conversation_id = ?1 AND status NOT IN ('queued', 'streaming')), read_seq) WHERE id = ?1 AND read_seq < coalesce((SELECT max(seq) FROM messages WHERE conversation_id = ?1 AND status NOT IN ('queued', 'streaming')), 0)",
        [id],
    )?;
    Ok(changed > 0)
}

pub fn unread_count(conn: &Connection, world_id: i64) -> Sql<i64> {
    conn.query_row(
        "SELECT count(*) FROM conversations c WHERE c.world_id = ?1 AND c.deleted_at IS NULL AND EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = c.id AND m.role = 'agent' AND m.seq > c.read_seq AND m.status IN ('done', 'silent', 'partial', 'error'))",
        [world_id],
        |r| r.get(0),
    )
}

pub fn conversation(conn: &Connection, id: i64) -> Sql<Option<(i64, ConversationView)>> {
    let found = conn
        .query_row(
            &format!("SELECT {CONVERSATION_COLUMNS} FROM conversations WHERE id = ?1 AND deleted_at IS NULL"),
            [id],
            conversation_of,
        )
        .optional()?;
    match found {
        Some((world, mut view)) => {
            decorate(conn, &mut view)?;
            Ok(Some((world, view)))
        }
        None => Ok(None),
    }
}

pub fn move_conversation(conn: &Connection, id: i64, world_id: i64) -> Sql<()> {
    conn.execute("UPDATE conversations SET world_id = ?2 WHERE id = ?1", params![id, world_id])?;
    conn.execute(
        "UPDATE attachments SET world_id = ?2 WHERE message_id IN (SELECT id FROM messages WHERE conversation_id = ?1)",
        params![id, world_id],
    )?;
    conn.execute(
        "UPDATE files SET world_id = ?2 WHERE message_id IN (SELECT id FROM messages WHERE conversation_id = ?1)",
        params![id, world_id],
    )
    .map(|_| ())
}

pub fn add_message(conn: &Connection, conversation_id: i64, role: Role, text: &str, status: MessageStatus, job_id: Option<&str>) -> Sql<i64> {
    let now = now_ms();
    let role = role_name(role);
    conn.execute(
        "INSERT INTO messages (conversation_id, seq, role, text, status, job_id, created_at) VALUES (?1, (SELECT coalesce(max(seq), 0) + 1 FROM messages WHERE conversation_id = ?1), ?2, ?3, ?4, ?5, ?6)",
        params![conversation_id, role, stored_text(text), status.as_str(), job_id, now],
    )?;
    let id = conn.last_insert_rowid();
    conn.execute("UPDATE conversations SET updated_at = ?2 WHERE id = ?1", params![conversation_id, now])?;
    crate::messages::index(conn, id, text)?;
    Ok(id)
}

pub fn role_name(role: Role) -> &'static str {
    match role {
        Role::Person => "person",
        Role::Agent => "agent",
        Role::Robots => "robots",
        Role::Engram => "engram",
        Role::Notice => "notice",
    }
}

pub fn role_of(text: &str) -> Role {
    match text {
        "person" => Role::Person,
        "robots" => Role::Robots,
        "engram" => Role::Engram,
        "notice" => Role::Notice,
        crate::rules::APP_PERSON_ROLE => Role::Person,
        _ => Role::Agent,
    }
}

pub fn finish_message(conn: &Connection, id: i64, text: &str, status: MessageStatus, usage: Option<&str>, took_ms: Option<i64>) -> Sql<()> {
    conn.execute(
        "UPDATE messages SET text = ?2, status = ?3, usage = ?4, ended_at = ?5, took_ms = ?6 WHERE id = ?1",
        params![id, stored_text(text), status.as_str(), usage, now_ms(), took_ms],
    )?;
    crate::messages::index(conn, id, text)
}

pub fn status_of(text: &str) -> MessageStatus {
    match text {
        "queued" => MessageStatus::Queued,
        "streaming" => MessageStatus::Streaming,
        "partial" => MessageStatus::Partial,
        "silent" => MessageStatus::Silent,
        "error" => MessageStatus::Error,
        _ => MessageStatus::Done,
    }
}

pub const MESSAGE_COLUMNS: &str = "id, conversation_id, role, text, status, created_at, seq, error, job_id, origin, usage, took_ms, robots";

pub fn usage_of(text: Option<&str>) -> Option<UsageView> {
    let v: serde_json::Value = serde_json::from_str(text?).ok()?;
    let n = |k: &str| v.get(k).and_then(serde_json::Value::as_i64);
    let prompt = n("prompt_tokens").unwrap_or(0);
    let completion = n("completion_tokens").unwrap_or(0);
    let total = n("total_tokens").unwrap_or(prompt + completion);
    (total > 0).then_some(UsageView { prompt, completion, total })
}

pub fn message_of(r: &Row) -> Sql<MessageView> {
    let role: String = r.get(2)?;
    let status: String = r.get(4)?;
    let error: Option<String> = r.get(7)?;
    let usage: Option<String> = r.get(10)?;
    let took: Option<i64> = r.get(11)?;
    let robots: Option<String> = r.get(12)?;
    let agent = role == "agent";
    let text = read_text(r, 3)?;
    Ok(MessageView {
        message_id: r.get(0)?,
        conversation_id: r.get(1)?,
        seq: r.get(6)?,
        role: role_of(&role),
        robots: (role == "robots").then(|| crate::robots::view_of(robots.as_deref(), &text)),
        text,
        status: status_of(&status),
        created_at: r.get(5)?,
        attachments: Vec::new(),
        files: Vec::new(),
        error: error.as_deref().and_then(crate::messages::error_of),
        job_id: r.get(8)?,
        origin: r.get(9)?,
        usage: if agent { usage_of(usage.as_deref()) } else { None },
        took_ms: took.filter(|_| agent).map(|t| t.max(0)),
        origin_title: None,
        collective: None,
    })
}

pub fn message(conn: &Connection, id: i64) -> Sql<Option<MessageView>> {
    let found = conn
        .query_row(&format!("SELECT {MESSAGE_COLUMNS} FROM messages WHERE id = ?1"), [id], message_of)
        .optional()?;
    match found {
        Some(mut view) => {
            crate::messages::fill(conn, std::slice::from_mut(&mut view))?;
            Ok(Some(view))
        }
        None => Ok(None),
    }
}

pub fn messages(conn: &Connection, conversation_id: i64) -> Sql<Vec<MessageView>> {
    let mut stmt = conn.prepare(&format!("SELECT {MESSAGE_COLUMNS} FROM messages WHERE conversation_id = ?1 ORDER BY seq"))?;
    let rows = stmt.query_map([conversation_id], message_of)?;
    let mut all = rows.collect::<Sql<Vec<_>>>()?;
    crate::messages::fill(conn, &mut all)?;
    Ok(all)
}

pub const QUIET_WAKE: &str = "wake";
pub const QUIET_ANSWER: &str = "answer";

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct QuietText {
    pub job_id: Option<String>,
    pub kind: String,
    pub text: String,
    pub created_at: i64,
}

pub fn keep_quiet(conn: &Connection, world_id: i64, job_id: Option<&str>, kind: &str, text: &str) -> Sql<()> {
    conn.execute(
        "INSERT INTO quiet_texts (world_id, job_id, kind, text, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![world_id, job_id, kind, crate::db::pack(text), crate::db::now_ms()],
    )?;
    Ok(())
}

pub fn quiet_texts(conn: &Connection, world_id: i64) -> Sql<Vec<QuietText>> {
    let mut stmt = conn.prepare("SELECT job_id, kind, text, created_at FROM quiet_texts WHERE world_id = ?1 ORDER BY created_at, id")?;
    let rows = stmt.query_map([world_id], |r| {
        Ok(QuietText {
            job_id: r.get(0)?,
            kind: r.get(1)?,
            text: crate::db::unpack(&r.get::<_, Vec<u8>>(2)?),
            created_at: r.get(3)?,
        })
    })?;
    rows.collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fresh() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::migrate(&conn, None, crate::db::MIGRATIONS).unwrap();
        conn
    }

    #[test]
    fn one_person_has_one_world_per_connection_and_only_one_world_shows_app_chats() {
        let conn = fresh();
        let a = add_connection(&conn, "a", "http://a", "ha").unwrap();
        let b = add_connection(&conn, "b", "http://b", "hb").unwrap();
        add_world(&conn, a, Some("p1")).unwrap();
        assert!(add_world(&conn, a, Some("p1")).is_err());
        add_world(&conn, b, Some("p1")).unwrap();
        let w1 = add_world(&conn, a, None).unwrap();
        let w2 = add_world(&conn, a, None).unwrap();
        set_show_app_chats(&conn, w1, true).unwrap();
        assert!(set_show_app_chats(&conn, w2, true).is_err());
        let other = world_by_person(&conn, b, "p1").unwrap().unwrap();
        set_show_app_chats(&conn, other, true).unwrap();
        assert_eq!(app_chats_world(&conn, a).unwrap(), Some(w1));
    }

    #[test]
    fn a_stored_walk_speed_above_the_max_reads_back_as_the_max() {
        let conn = fresh();
        let c = add_connection(&conn, "a", "http://a", "ha").unwrap();
        let w = add_world(&conn, c, None).unwrap();
        let rules = crate::rules::RULES;
        let read = |stored: serde_json::Value| {
            conn.execute("UPDATE worlds SET settings = ?2 WHERE id = ?1", params![w, stored.to_string()])
                .unwrap();
            body_settings(&conn, w, &rules).unwrap().speed_mms
        };
        assert_eq!(read(serde_json::json!({ "walk_speed": 5.0 })), rules.walk_speed_max_mms);
        assert_eq!(read(serde_json::json!({ "walk_speed": 9.0 })), rules.walk_speed_max_mms);
        assert_eq!(read(serde_json::json!({ "walk_speed": 1.5 })), 1500);
        assert_eq!(read(serde_json::json!({ "walk_speed": 0.2 })), rules.walk_speed_mms);
        assert_eq!(read(serde_json::json!({})), rules.walk_speed_mms);
    }

    #[test]
    fn a_job_is_inserted_once_and_its_tools_once_per_call() {
        let conn = fresh();
        let c = add_connection(&conn, "a", "http://a", "ha").unwrap();
        let w = add_world(&conn, c, None).unwrap();
        let job = NewJob {
            id: "j1",
            world_id: w,
            connection_id: c,
            blackshard_job_id: Some("b1"),
            kind: JobKind::Trigger,
            parent_job: None,
            run_id: None,
            helper_index: None,
            title: None,
            conversation_id: None,
        };
        assert!(insert_job(&conn, &job).unwrap());
        assert!(
            !insert_job(&conn, &NewJob { id: "j2", ..job }).unwrap(),
            "the same BlackShard job is not added twice"
        );
        let tool = NewActivity {
            world_id: w,
            job_id: "j1",
            call_id: "c1",
            name: "web_search",
            item: Some("hacker_station"),
            actor: "agent",
            source: "trigger",
            input: "{}",
            status: "running",
        };
        assert!(start_activity(&conn, &tool).unwrap());
        assert!(!start_activity(&conn, &tool).unwrap());
        assert!(end_activity(&conn, "j1", "c1", "done", "sonuç").unwrap());
        let row = &activity(&conn, w).unwrap()[0];
        assert_eq!(row.result.as_deref(), Some("sonuç"));
        assert_eq!(row.item.as_deref(), Some("hacker_station"));
        assert!(row.ended_at.unwrap() >= row.started_at);
        let raw: Vec<u8> = conn.query_row("SELECT result FROM activity_log", [], |r| r.get(0)).unwrap();
        assert_ne!(raw, "sonuç".as_bytes(), "results are packed with zstd");
    }
}
