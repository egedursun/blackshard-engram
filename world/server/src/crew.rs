use std::collections::HashMap;
use std::sync::Arc;

use axum::extract::rejection::QueryRejection;
use axum::extract::{Query, State};
use axum::http::HeaderMap;
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use rusqlite::{params, Connection, Params};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use ts_rs::TS;

use crate::app::App;
use crate::db::{now_ms, unpack};
use crate::http::{failure, signed_in};
use crate::robots::AGENT_RUN;
use crate::store::Sql;
use crate::text::Code;

pub const RECENT_MS: i64 = 10 * 60_000;
pub const STALE_RUNNING_MS: i64 = 60 * 60_000;
pub const OUTPUT_KEPT: usize = 200_000;
const SHELL_RUN: &str = "shell_run";
const SHELL_OUTPUT: &str = "shell_output";
const SHELL_STOP: &str = "shell_stop";
const TASK_CREATE: &str = "task_create";

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct CrewView {
    pub job_id: String,
    pub title: String,
    pub index: Option<i64>,
    pub status: String,
    pub started_at: i64,
    pub ended_at: Option<i64>,
    pub report: Option<String>,
    pub run_id: Option<String>,
    pub prompt: Option<String>,
    pub steps: i64,
    pub tool: Option<String>,
    pub background: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct ShellJobView {
    pub id: String,
    pub command: String,
    pub cwd: Option<String>,
    pub status: String,
    pub exit_code: Option<i64>,
    pub started_at: i64,
    pub ended_at: Option<i64>,
    pub output: String,
    pub seen_at: i64,
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct BackgroundView {
    pub robots: Vec<CrewView>,
    pub jobs: Vec<ShellJobView>,
    pub tasks: Vec<String>,
}

#[derive(Debug, Default, Deserialize)]
pub struct CrewQuery {
    #[serde(default)]
    pub job: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
pub struct BackgroundQuery {
    #[serde(default)]
    pub conversation: Option<i64>,
}

#[derive(Debug, Default)]
struct Run {
    run_id: Option<String>,
    tasks: Vec<(String, String)>,
    background: bool,
}

pub fn json_in(text: &str) -> Option<Value> {
    let at = text.find('{')?;
    serde_json::from_str::<Value>(&text[at..]).ok().filter(Value::is_object)
}

fn text_of(v: &Value, key: &str) -> Option<String> {
    v.get(key).and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()).map(str::to_string)
}

fn runs_of(conn: &Connection, parent: &str) -> Sql<Vec<Run>> {
    let mut stmt = conn.prepare("SELECT input, result FROM activity_log WHERE job_id = ?1 AND name = ?2 ORDER BY started_at, id")?;
    let rows = stmt.query_map(params![parent, AGENT_RUN], |r| {
        Ok((r.get::<_, Option<Vec<u8>>>(0)?, r.get::<_, Option<Vec<u8>>>(1)?))
    })?;
    let mut runs = Vec::new();
    for row in rows {
        let (input, result) = row?;
        let input = input.and_then(|b| json_in(&unpack(&b))).unwrap_or(Value::Null);
        let result = result.and_then(|b| json_in(&unpack(&b))).unwrap_or(Value::Null);
        let tasks = input
            .get("tasks")
            .and_then(Value::as_array)
            .map(|list| {
                list.iter()
                    .map(|t| (text_of(t, "title").unwrap_or_default(), text_of(t, "prompt").unwrap_or_default()))
                    .collect()
            })
            .unwrap_or_default();
        let background = result
            .get("background")
            .and_then(Value::as_bool)
            .or_else(|| input.get("background").and_then(Value::as_bool))
            .unwrap_or(false);
        runs.push(Run {
            run_id: text_of(&result, "run_id"),
            tasks,
            background,
        });
    }
    Ok(runs)
}

fn place(view: &mut CrewView, runs: &[Run]) {
    let titled = |r: &&Run| r.tasks.iter().any(|(t, _)| t == &view.title);
    let run = runs
        .iter()
        .find(|r| r.run_id.is_some() && r.run_id == view.run_id)
        .or_else(|| runs.iter().rev().filter(|r| r.run_id.is_none()).find(titled))
        .or_else(|| runs.iter().rev().find(titled));
    let Some(run) = run else { return };
    view.background = run.background;
    let by_index = view
        .index
        .and_then(|i| usize::try_from(i).ok())
        .and_then(|i| run.tasks.get(i))
        .filter(|(t, _)| t == &view.title || view.title.is_empty());
    let by_title = run.tasks.iter().find(|(t, _)| t == &view.title);
    view.prompt = by_index.or(by_title).map(|(_, p)| p.clone()).filter(|p| !p.is_empty());
}

const VIEW: &str = "SELECT j.id, coalesce(j.title, ''), j.helper_index, j.status, j.started_at, j.ended_at,
        (SELECT r.report FROM robot_reports r WHERE r.job_id = j.id AND r.kind = 'report' AND r.report IS NOT NULL ORDER BY r.created_at DESC LIMIT 1),
        j.final_text, j.run_id, j.parent_job,
        (SELECT count(*) FROM activity_log a WHERE a.job_id = j.id AND a.kind = 'tool'),
        (SELECT a.name FROM activity_log a WHERE a.job_id = j.id AND a.kind = 'tool' AND a.status = 'running' ORDER BY a.started_at DESC, a.id DESC LIMIT 1)
     FROM jobs j";

fn views<P: Params>(conn: &Connection, filter: &str, args: P) -> Sql<Vec<CrewView>> {
    let mut stmt = conn.prepare(&format!("{VIEW} {filter}"))?;
    let rows = stmt.query_map(args, |r| {
        let report: Option<Vec<u8>> = r.get(6)?;
        let last: Option<Vec<u8>> = r.get(7)?;
        let report = report.or(last).map(|b| unpack(&b)).filter(|t| !t.trim().is_empty());
        let parent: Option<String> = r.get(9)?;
        Ok((
            CrewView {
                job_id: r.get(0)?,
                title: r.get(1)?,
                index: r.get(2)?,
                status: r.get(3)?,
                started_at: r.get(4)?,
                ended_at: r.get(5)?,
                report,
                run_id: r.get(8)?,
                prompt: None,
                steps: r.get(10)?,
                tool: r.get(11)?,
                background: false,
            },
            parent,
        ))
    })?;
    let mut runs: HashMap<String, Vec<Run>> = HashMap::new();
    let mut out = Vec::new();
    for row in rows {
        let (mut view, parent) = row?;
        if let Some(parent) = parent {
            if !runs.contains_key(&parent) {
                let found = runs_of(conn, &parent)?;
                runs.insert(parent.clone(), found);
            }
            place(&mut view, &runs[&parent]);
        }
        out.push(view);
    }
    Ok(out)
}

pub fn crew(conn: &Connection, world_id: i64, parent: &str) -> Sql<Vec<CrewView>> {
    views(
        conn,
        "WHERE j.world_id = ?1 AND j.parent_job = ?2 AND j.kind = 'helper' ORDER BY coalesce(j.helper_index, 0), j.started_at",
        params![world_id, parent],
    )
}

const TURNS: &str = "SELECT id FROM jobs WHERE world_id = ?1 AND conversation_id = ?2 UNION SELECT m.job_id FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.world_id = ?1 AND m.conversation_id = ?2 AND m.job_id IS NOT NULL";

pub fn recent_crew(conn: &Connection, world_id: i64, conversation: i64, now: i64) -> Sql<Vec<CrewView>> {
    views(
        conn,
        &format!("WHERE j.world_id = ?1 AND j.kind = 'helper' AND j.parent_job IN ({TURNS}) AND (j.status = 'running' OR coalesce(j.ended_at, 0) > ?3) ORDER BY (SELECT min(x.started_at) FROM jobs x WHERE x.world_id = j.world_id AND x.run_id = j.run_id), coalesce(j.helper_index, 0), j.started_at"),
        params![world_id, conversation, now - RECENT_MS],
    )
}

fn keep_tail(text: &mut String) {
    if text.len() <= OUTPUT_KEPT {
        return;
    }
    let mut cut = text.len() - OUTPUT_KEPT;
    while !text.is_char_boundary(cut) {
        cut += 1;
    }
    text.drain(..cut);
}

pub fn shell_jobs(conn: &Connection, world_id: i64, conversation: i64, now: i64) -> Sql<Vec<ShellJobView>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT a.name, a.input, a.result, a.started_at, a.ended_at FROM activity_log a
         WHERE a.world_id = ?1 AND a.kind = 'tool' AND a.name IN (?3, ?4, ?5) AND a.job_id IN ({TURNS})
         ORDER BY a.started_at, a.id"
    ))?;
    let rows = stmt.query_map(params![world_id, conversation, SHELL_RUN, SHELL_OUTPUT, SHELL_STOP], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, Option<Vec<u8>>>(1)?,
            r.get::<_, Option<Vec<u8>>>(2)?,
            r.get::<_, i64>(3)?,
            r.get::<_, Option<i64>>(4)?,
        ))
    })?;
    let mut jobs: Vec<ShellJobView> = Vec::new();
    for row in rows {
        let (name, input, result, started_at, ended_at) = row?;
        let input = input.and_then(|b| json_in(&unpack(&b))).unwrap_or(Value::Null);
        let Some(result) = result.and_then(|b| json_in(&unpack(&b))) else { continue };
        let Some(id) = text_of(&result, "job_id") else { continue };
        let seen = ended_at.unwrap_or(started_at);
        if name == SHELL_RUN {
            if input.get("background").and_then(Value::as_bool) != Some(true) {
                continue;
            }
            jobs.retain(|j| j.id != id);
            jobs.push(ShellJobView {
                id,
                command: text_of(&input, "command").unwrap_or_default(),
                cwd: text_of(&result, "cwd"),
                status: text_of(&result, "status").unwrap_or_else(|| "running".to_string()),
                exit_code: None,
                started_at,
                ended_at: None,
                output: String::new(),
                seen_at: seen,
            });
            continue;
        }
        let Some(job) = jobs.iter_mut().find(|j| j.id == id) else { continue };
        job.seen_at = seen;
        if name == SHELL_STOP {
            if result.get("stopped").and_then(Value::as_bool) == Some(true) && job.status == "running" {
                job.status = "stopped".to_string();
                job.ended_at = Some(seen);
            }
            continue;
        }
        if let Some(text) = result.get("output").and_then(Value::as_str) {
            job.output.push_str(text);
            keep_tail(&mut job.output);
        }
        if let Some(status) = text_of(&result, "status") {
            job.status = status;
        }
        job.exit_code = result.get("exit_code").and_then(Value::as_i64).or(job.exit_code);
        if job.status != "running" && job.ended_at.is_none() {
            job.ended_at = Some(seen);
        }
    }
    jobs.retain(|j| {
        if j.status == "running" {
            j.seen_at > now - STALE_RUNNING_MS
        } else {
            j.ended_at.unwrap_or(0) > now - RECENT_MS
        }
    });
    Ok(jobs)
}

pub fn chat_tasks(conn: &Connection, world_id: i64, conversation: i64) -> Sql<Vec<String>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT a.result FROM activity_log a
         WHERE a.world_id = ?1 AND a.kind = 'tool' AND a.name = ?3
           AND (a.job_id IN ({TURNS}) OR a.job_id IN (SELECT h.id FROM jobs h WHERE h.world_id = ?1 AND h.kind = 'helper' AND h.parent_job IN ({TURNS})))
         ORDER BY a.started_at, a.id"
    ))?;
    let rows = stmt.query_map(params![world_id, conversation, TASK_CREATE], |r| r.get::<_, Option<Vec<u8>>>(0))?;
    let mut ids: Vec<String> = Vec::new();
    for row in rows {
        let Some(result) = row?.and_then(|b| json_in(&unpack(&b))) else { continue };
        let Some(id) = result.get("task").and_then(|t| text_of(t, "id")) else {
            continue;
        };
        if !ids.contains(&id) {
            ids.push(id);
        }
    }
    Ok(ids)
}

pub fn background(conn: &Connection, world_id: i64, conversation: i64, now: i64) -> Sql<BackgroundView> {
    Ok(BackgroundView {
        robots: recent_crew(conn, world_id, conversation, now)?,
        jobs: shell_jobs(conn, world_id, conversation, now)?,
        tasks: chat_tasks(conn, world_id, conversation)?,
    })
}

async fn list(State(app): State<Arc<App>>, headers: HeaderMap, query: Result<Query<CrewQuery>, QueryRejection>) -> Response {
    let session = match signed_in(&app, &headers) {
        Ok((_, s)) => s,
        Err(refused) => return refused,
    };
    let Ok(Query(asked)) = query else { return failure(Code::BadRequest) };
    let Some(job) = asked.job.filter(|j| !j.is_empty() && j.len() <= 80) else {
        return failure(Code::BadRequest);
    };
    match crew(&app.db(), session.world_id, &job) {
        Ok(found) => Json(found).into_response(),
        Err(_) => failure(Code::Storage),
    }
}

async fn in_background(State(app): State<Arc<App>>, headers: HeaderMap, query: Result<Query<BackgroundQuery>, QueryRejection>) -> Response {
    let session = match signed_in(&app, &headers) {
        Ok((_, s)) => s,
        Err(refused) => return refused,
    };
    let Ok(Query(asked)) = query else { return failure(Code::BadRequest) };
    let Some(conversation) = asked.conversation.filter(|c| *c > 0) else {
        return failure(Code::BadRequest);
    };
    match background(&app.db(), session.world_id, conversation, now_ms()) {
        Ok(found) => Json(found).into_response(),
        Err(_) => failure(Code::Storage),
    }
}

pub fn router(app: Arc<App>) -> Router {
    Router::new()
        .route("/api/robots", get(list))
        .route("/api/background", get(in_background))
        .with_state(app)
}

pub fn export(config: &ts_rs::Config) -> Result<(), String> {
    CrewView::export_all(config).map_err(|e| e.to_string())?;
    BackgroundView::export_all(config).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::pack;

    fn db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::migrate(&conn, None, crate::db::MIGRATIONS).unwrap();
        conn.execute_batch(
            "INSERT INTO connections (id, name, base_url, mcp_token_hash, created_at) VALUES (1, 'c', 'http://x', 'h', 1);
             INSERT INTO worlds (id, connection_id, name, created_at) VALUES (1, 1, 'w', 1);
             INSERT INTO conversations (id, world_id, title, created_at, updated_at) VALUES (5, 1, 't', 1, 1);",
        )
        .unwrap();
        conn
    }

    fn job(conn: &Connection, id: &str, robot: Option<(&str, &str, i64)>, title: &str, status: &str, ended: Option<i64>) {
        let kind = if robot.is_some() { "helper" } else { "chat" };
        conn.execute(
            "INSERT INTO jobs (id, world_id, connection_id, kind, parent_job, run_id, helper_index, title, status, started_at, ended_at) VALUES (?1, 1, 1, ?2, ?3, ?4, ?5, ?6, ?7, 10, ?8)",
            params![id, kind, robot.map(|r| r.0), robot.map(|r| r.1), robot.map(|r| r.2), title, status, ended],
        )
        .unwrap();
    }

    fn tool(conn: &Connection, job: &str, name: &str, input: &str, result: Option<&str>, status: &str, at: i64) {
        conn.execute(
            "INSERT INTO activity_log (world_id, job_id, kind, name, actor, source, input, result, status, started_at, ended_at) VALUES (1, ?1, 'tool', ?2, 'agent', 'chat', ?3, ?4, ?5, ?6, ?7)",
            params![job, name, pack(input), result.map(pack), status, at, (status != "running").then_some(at + 1)],
        )
        .unwrap();
    }

    #[test]
    fn a_robot_carries_its_brief_steps_current_tool_and_whether_it_runs_in_the_background() {
        let conn = db();
        job(&conn, "p", None, "", "done", Some(20));
        conn.execute(
            "INSERT INTO messages (conversation_id, seq, role, text, status, job_id, created_at) VALUES (5, 1, 'agent', '', 'done', 'p', 1)",
            [],
        )
        .unwrap();
        tool(
            &conn,
            "p",
            AGENT_RUN,
            r#"{"tasks":[{"title":"Kaynak bul","prompt":"Üç kaynak bul"},{"title":"Özetle","prompt":"Kısaca özetle"}]}"#,
            Some(r#"{"run_id":"r1","background":true}"#),
            "done",
            11,
        );
        job(&conn, "h0", Some(("p", "r1", 0)), "Kaynak bul", "running", None);
        job(&conn, "h1", Some(("p", "r1", 1)), "Özetle", "done", Some(now_ms()));
        tool(&conn, "h0", "web_search", r#"{"query":"fener"}"#, Some("{}"), "done", 12);
        tool(&conn, "h0", "web_fetch", r#"{"url":"https://example.org"}"#, None, "running", 13);
        let found = crew(&conn, 1, "p").unwrap();
        assert_eq!(found.len(), 2);
        assert_eq!(
            (
                found[0].prompt.as_deref(),
                found[0].steps,
                found[0].tool.as_deref(),
                found[0].background,
                found[0].run_id.as_deref()
            ),
            (Some("Üç kaynak bul"), 2, Some("web_fetch"), true, Some("r1"))
        );
        assert_eq!(
            (found[1].prompt.as_deref(), found[1].steps, found[1].tool.as_deref()),
            (Some("Kısaca özetle"), 0, None)
        );
        conn.execute("UPDATE jobs SET started_at = 9 WHERE id = 'h1'", []).unwrap();
        let recent = recent_crew(&conn, 1, 5, now_ms()).unwrap();
        assert_eq!(recent.iter().map(|r| r.title.as_str()).collect::<Vec<_>>(), ["Kaynak bul", "Özetle"]);
        assert!(recent_crew(&conn, 1, 6, now_ms()).unwrap().is_empty());
        assert!(recent_crew(&conn, 2, 5, now_ms()).unwrap().is_empty());
    }

    #[test]
    fn a_running_agent_run_without_a_result_still_finds_each_robots_brief_by_title() {
        let conn = db();
        job(&conn, "p", None, "", "running", None);
        tool(
            &conn,
            "p",
            AGENT_RUN,
            r#"{"tasks":[{"title":"Dağ","prompt":"Dağı anlat"}]}"#,
            None,
            "running",
            11,
        );
        job(&conn, "h0", Some(("p", "r9", 0)), "Dağ", "running", None);
        let found = crew(&conn, 1, "p").unwrap();
        assert_eq!((found[0].prompt.as_deref(), found[0].background), (Some("Dağı anlat"), false));
    }

    #[test]
    fn background_commands_are_followed_through_their_output_and_stop_records() {
        let conn = db();
        let now = now_ms();
        job(&conn, "p", None, "", "done", Some(now));
        conn.execute("UPDATE jobs SET conversation_id = 5 WHERE id = 'p'", []).unwrap();
        tool(
            &conn,
            "p",
            SHELL_RUN,
            r#"{"command":"npm run dev","background":true}"#,
            Some(r#"{"job_id":"s1","status":"running","cwd":"/work"}"#),
            "done",
            now - 5_000,
        );
        tool(
            &conn,
            "p",
            SHELL_RUN,
            r#"{"command":"ls"}"#,
            Some(r#"{"exit_code":0,"output":"a"}"#),
            "done",
            now - 4_900,
        );
        tool(
            &conn,
            "p",
            SHELL_OUTPUT,
            r#"{"job_id":"s1"}"#,
            Some(r#"{"job_id":"s1","status":"running","exit_code":null,"output":"ready on 5173\n","since":14}"#),
            "done",
            now - 4_000,
        );
        tool(
            &conn,
            "p",
            SHELL_RUN,
            r#"{"command":"cargo test","background":true}"#,
            Some(r#"{"job_id":"s2","status":"running","cwd":"/work"}"#),
            "done",
            now - 3_000,
        );
        tool(
            &conn,
            "p",
            SHELL_OUTPUT,
            r#"{"job_id":"s2"}"#,
            Some(r#"{"job_id":"s2","status":"exited","exit_code":0,"output":"ok\n"}"#),
            "done",
            now - 2_000,
        );
        tool(
            &conn,
            "p",
            SHELL_RUN,
            r#"{"command":"sleep 99","background":true}"#,
            Some(r#"{"job_id":"s3","status":"running"}"#),
            "done",
            now - 1_500,
        );
        tool(
            &conn,
            "p",
            SHELL_STOP,
            r#"{"job_id":"s3"}"#,
            Some(r#"{"job_id":"s3","stopped":true}"#),
            "done",
            now - 1_000,
        );
        tool(
            &conn,
            "p",
            SHELL_RUN,
            r#"{"command":"old","background":true}"#,
            Some(r#"{"job_id":"s4","status":"running"}"#),
            "done",
            now - STALE_RUNNING_MS - 10,
        );
        let jobs = shell_jobs(&conn, 1, 5, now).unwrap();
        let shown: Vec<(&str, &str, Option<i64>, &str)> = jobs
            .iter()
            .map(|j| (j.command.as_str(), j.status.as_str(), j.exit_code, j.output.as_str()))
            .collect();
        assert_eq!(
            shown,
            vec![
                ("npm run dev", "running", None, "ready on 5173\n"),
                ("cargo test", "exited", Some(0), "ok\n"),
                ("sleep 99", "stopped", None, "")
            ]
        );
        assert_eq!(jobs[0].cwd.as_deref(), Some("/work"));
        assert!(jobs[1].ended_at.is_some() && jobs[0].ended_at.is_none());
        assert!(shell_jobs(&conn, 1, 5, now + RECENT_MS + 5_000).unwrap().iter().all(|j| j.status == "running"));
    }

    #[test]
    fn the_tasks_of_a_chat_are_the_ones_its_turns_and_robots_created() {
        let conn = db();
        job(&conn, "p", None, "", "done", Some(20));
        job(&conn, "other", None, "", "done", Some(20));
        job(&conn, "r1", Some(("p", "run", 0)), "Robot", "done", Some(20));
        conn.execute("UPDATE jobs SET conversation_id = 5 WHERE id = 'p'", []).unwrap();
        conn.execute_batch("INSERT INTO conversations (id, world_id, title, created_at, updated_at) VALUES (6, 1, 'b', 1, 1); UPDATE jobs SET conversation_id = 6 WHERE id = 'other';").unwrap();
        tool(
            &conn,
            "p",
            TASK_CREATE,
            r#"{"title":"Raporu bitir"}"#,
            Some(r#"{"task":{"id":"t1","title":"Raporu bitir"},"hint":"x"}"#),
            "done",
            11,
        );
        tool(
            &conn,
            "r1",
            TASK_CREATE,
            r#"{"title":"Kaynak"}"#,
            Some(r#"{"task":{"id":"t2","title":"Kaynak"}}"#),
            "done",
            12,
        );
        tool(&conn, "p", "task_update", r#"{"id":"t9"}"#, Some(r#"{"task":{"id":"t9"}}"#), "done", 13);
        tool(&conn, "p", TASK_CREATE, r#"{"title":"Yarım"}"#, None, "running", 14);
        tool(&conn, "p", TASK_CREATE, r#"{"title":"Hata"}"#, Some("title is required."), "error", 15);
        tool(&conn, "other", TASK_CREATE, r#"{"title":"Başka"}"#, Some(r#"{"task":{"id":"t3"}}"#), "done", 16);
        assert_eq!(chat_tasks(&conn, 1, 5).unwrap(), vec!["t1".to_string(), "t2".to_string()]);
        assert_eq!(chat_tasks(&conn, 1, 6).unwrap(), vec!["t3".to_string()]);
        assert_eq!(background(&conn, 1, 5, 100).unwrap().tasks, vec!["t1".to_string(), "t2".to_string()]);
    }

    #[test]
    fn kept_output_is_cut_on_a_character_boundary() {
        let mut text = "ş".repeat(OUTPUT_KEPT);
        keep_tail(&mut text);
        assert!(text.len() <= OUTPUT_KEPT && text.chars().all(|c| c == 'ş'));
    }
}
