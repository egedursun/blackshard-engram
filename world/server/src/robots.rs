use std::sync::Arc;

use rmcp::model::{CallToolResult, ContentBlock as Content};
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::Value;

use crate::app::App;
use crate::body::robot_actor;
use crate::chat::Queued;
use crate::db::{now_ms, pack, unpack};
use crate::hooks::caller_job;
use crate::log::Field;
use crate::mapping::WireJob;
use crate::protocol::{Body, Capsule, CapsuleColor, JobKind, MessageStatus, RobotItemView, RobotsView, Role, ServerEvent};
use crate::rules::{AGENT, ROBOT_REFUSED};
use crate::store::{self, JobRow, Sql};
use crate::text::{say, Code, Lang};
use crate::tools::PARENT_MESSAGE;

pub const AGENT_RUN: &str = "agent_run";
pub const ORIGIN_MESSAGE: &str = "robot_message";
pub const ORIGIN_REPORT: &str = "robot_report";
pub const AGENT_WAIT: &str = "agent_wait";
pub const AGENT_STATUS: &str = "agent_status";
pub const AGENT_MESSAGE: &str = "agent_message";
pub const REPORT: &str = "report";
pub const MESSAGE: &str = "message";

#[derive(Clone, Debug, PartialEq)]
pub struct Waiting {
    pub row: i64,
    pub job_id: String,
    pub run_id: String,
    pub index: Option<i64>,
    pub kind: String,
    pub title: String,
    pub status: String,
    pub text: String,
    pub parent_job: Option<String>,
    pub conversation_id: Option<i64>,
}

pub fn report_status(status: &str) -> &'static str {
    match status {
        "done" | "silent" => "done",
        "stopped" => "stopped",
        _ => "error",
    }
}

pub fn reports_text(reports: &[&Waiting], lang: Lang) -> String {
    let body = reports
        .iter()
        .map(|r| format!("### {} ({})\n{}", r.title, r.status, r.text))
        .collect::<Vec<_>>()
        .join("\n\n");
    format!("{}\n\n{body}", say(Code::HelpersDone, lang))
}

pub fn robots_of(messages: &[&Waiting], reports: &[&Waiting], quiet: bool) -> RobotsView {
    let item = |w: &&Waiting, status: Option<String>| RobotItemView {
        title: w.title.clone(),
        status,
        text: w.text.trim().to_string(),
    };
    RobotsView {
        quiet,
        items: messages
            .iter()
            .map(|m| item(m, None))
            .chain(reports.iter().map(|r| item(r, Some(r.status.clone()))))
            .collect(),
    }
}

const STATUSES: [&str; 3] = ["done", "stopped", "error"];

const OLD_FREE: [&str; 2] = [
    "Bu robotları kendiliğinden uyandığında başlattın. Ona yazmak istersen cevabın olduğu gibi ona gider; istemezsen stay_silent çağır.",
    "You started these robots when you woke up on your own. If you want to write to the person, your answer reaches them as it is; if you don't, call stay_silent.",
];

const OLD_QUIET: [&str; 2] = [
    "Bu robotları kendiliğinden uyandığında başlattın. Şu an sessiz saatler: kişiye yazamazsın. İşin bitince stay_silent çağır.",
    "You started these robots when you woke up on your own. These are quiet hours: you can't write to the person now. When you are done, call stay_silent.",
];

pub fn view_of(stored: Option<&str>, text: &str) -> RobotsView {
    if let Some(view) = stored.and_then(|s| serde_json::from_str::<RobotsView>(s).ok()) {
        return view;
    }
    let quiets: Vec<String> = [Lang::Tr, Lang::En]
        .into_iter()
        .map(|l| say(Code::ReportWriteQuiet, l))
        .chain(OLD_QUIET.map(String::from))
        .collect();
    let notes: Vec<String> = [Lang::Tr, Lang::En]
        .into_iter()
        .map(|l| say(Code::ReportWriteFree, l))
        .chain(OLD_FREE.map(String::from))
        .chain(quiets.iter().cloned())
        .collect();
    let quiet = quiets.iter().any(|q| text.contains(q.as_str()));
    let mut items: Vec<RobotItemView> = Vec::new();
    for line in text.lines() {
        if let Some(head) = line.strip_prefix("### ") {
            let (title, status) = match head.rsplit_once(" (") {
                Some((t, s)) if STATUSES.contains(&s.trim_end_matches(')')) && s.ends_with(')') => (t.to_string(), Some(s.trim_end_matches(')').to_string())),
                _ => (head.to_string(), None),
            };
            items.push(RobotItemView {
                title,
                status,
                text: String::new(),
            });
        } else if let Some(last) = items.last_mut() {
            if !notes.iter().any(|n| line.trim() == n) {
                last.text.push_str(line);
                last.text.push('\n');
            }
        }
    }
    for item in &mut items {
        item.text = item.text.trim().to_string();
    }
    RobotsView { quiet, items }
}

pub fn messages_text(messages: &[&Waiting], lang: Lang) -> String {
    let body = messages.iter().map(|m| format!("### {}\n{}", m.title, m.text)).collect::<Vec<_>>().join("\n\n");
    format!("{}\n\n{body}", say(Code::HelperMessages, lang))
}

pub fn blocking(inputs: &[Value], index: Option<i64>, title: Option<&str>, chars: usize) -> bool {
    let (Some(index), Some(title)) = (index, title) else { return false };
    inputs.iter().any(|input| {
        input.get("background").and_then(Value::as_bool) == Some(false)
            && input
                .get("tasks")
                .and_then(Value::as_array)
                .and_then(|tasks| tasks.get(index as usize))
                .and_then(|t| t.get("title"))
                .and_then(Value::as_str)
                .is_some_and(|t| t.trim().chars().take(chars).collect::<String>() == title)
    })
}

pub fn add_report(conn: &Connection, job: &JobRow, conversation_id: Option<i64>, read: bool) -> Sql<()> {
    let now = now_ms();
    conn.execute(
        "INSERT INTO robot_reports (job_id, run_id, helper_index, conversation_id, read_at, world_id, parent_job, kind, title, created_at)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10 WHERE NOT EXISTS (SELECT 1 FROM robot_reports WHERE job_id = ?1 AND kind = ?8)",
        params![
            job.id,
            job.run_id,
            job.helper_index,
            conversation_id,
            read.then_some(now),
            job.world_id,
            job.parent_job,
            REPORT,
            job.title,
            now
        ],
    )
    .map(|_| ())
}

pub fn report_open(conn: &Connection, job_id: &str) -> Sql<bool> {
    conn.query_row(
        "SELECT count(*) FROM robot_reports WHERE job_id = ?1 AND kind = ?2 AND ended_at IS NULL",
        params![job_id, REPORT],
        |r| r.get::<_, i64>(0),
    )
    .map(|n| n > 0)
}

pub fn end_report(conn: &Connection, job_id: &str, status: &str, report: &str, at: i64) -> Sql<bool> {
    let changed = conn.execute(
        "UPDATE robot_reports SET report = ?2, status = ?3, ended_at = ?4, end_at = ?6 WHERE job_id = ?1 AND kind = ?5 AND ended_at IS NULL",
        params![job_id, pack(report), status, now_ms(), REPORT, at],
    )?;
    if changed > 0 {
        conn.execute(
            "UPDATE robot_reports SET read_at = ?3 WHERE job_id = ?1 AND kind = ?2 AND read_at IS NULL AND delivered_at IS NULL
             AND EXISTS (SELECT 1 FROM robot_reads r WHERE r.world_id = robot_reports.world_id AND r.run_id = robot_reports.run_id
                 AND (r.helper_index IS NULL OR r.helper_index = robot_reports.helper_index) AND r.read_at >= ?4)",
            params![job_id, REPORT, now_ms(), at],
        )?;
    }
    Ok(changed > 0)
}

pub fn prune_reads(conn: &Connection, before: i64) -> Sql<usize> {
    conn.execute("DELETE FROM robot_reads WHERE read_at < ?1", [before])
}

pub fn add_message(conn: &Connection, job: &JobRow, conversation_id: Option<i64>, message: &str) -> Sql<()> {
    let now = now_ms();
    conn.execute(
        "INSERT INTO robot_reports (job_id, run_id, helper_index, conversation_id, report, world_id, parent_job, kind, title, status, created_at, ended_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'running', ?10, ?10)",
        params![
            job.id,
            job.run_id,
            job.helper_index,
            conversation_id,
            pack(message),
            job.world_id,
            job.parent_job,
            MESSAGE,
            job.title,
            now
        ],
    )
    .map(|_| ())
}

pub fn mark_read(conn: &Connection, world: i64, run_id: &str, index: Option<i64>, at: i64) -> Sql<usize> {
    let now = now_ms();
    conn.execute(
        "INSERT INTO robot_reads (world_id, run_id, helper_index, read_at) VALUES (?1, ?2, ?3, ?4)",
        params![world, run_id, index, at],
    )?;
    let reports = conn.execute(
        "UPDATE robot_reports SET read_at = ?4 WHERE world_id = ?1 AND run_id = ?2 AND kind = ?5 AND ended_at IS NOT NULL AND coalesce(end_at, ended_at) <= ?6 AND read_at IS NULL AND delivered_at IS NULL AND (?3 IS NULL OR helper_index = ?3)",
        params![world, run_id, index, now, REPORT, at],
    )?;
    let messages = conn.execute(
        "UPDATE robot_reports SET read_at = ?3 WHERE world_id = ?1 AND run_id = ?2 AND kind = ?4 AND read_at IS NULL AND delivered_at IS NULL",
        params![world, run_id, now, MESSAGE],
    )?;
    Ok(reports + messages)
}

pub fn waiting(conn: &Connection, world: i64) -> Sql<Vec<Waiting>> {
    let mut stmt = conn.prepare(
        "SELECT rowid, job_id, coalesce(run_id, ''), helper_index, kind, coalesce(title, ''), coalesce(status, ''), report, parent_job, conversation_id FROM robot_reports
         WHERE world_id = ?1 AND ended_at IS NOT NULL AND read_at IS NULL AND delivered_at IS NULL ORDER BY ended_at, rowid",
    )?;
    let rows = stmt.query_map([world], |r| {
        let packed: Option<Vec<u8>> = r.get(7)?;
        Ok(Waiting {
            row: r.get(0)?,
            job_id: r.get(1)?,
            run_id: r.get(2)?,
            index: r.get(3)?,
            kind: r.get(4)?,
            title: r.get(5)?,
            status: r.get(6)?,
            text: packed.map(|b| unpack(&b)).unwrap_or_default(),
            parent_job: r.get(8)?,
            conversation_id: r.get(9)?,
        })
    })?;
    rows.collect()
}

pub fn running_in(conn: &Connection, world: i64, run_id: &str) -> Sql<i64> {
    conn.query_row(
        "SELECT count(*) FROM jobs WHERE world_id = ?1 AND kind = 'helper' AND run_id = ?2 AND status = 'running'",
        params![world, run_id],
        |r| r.get(0),
    )
}

pub fn mark_delivered(conn: &Connection, rows: &[i64]) -> Sql<()> {
    let now = now_ms();
    for row in rows {
        conn.execute("UPDATE robot_reports SET delivered_at = ?2 WHERE rowid = ?1", params![row, now])?;
    }
    Ok(())
}

pub fn runs_asked(conn: &Connection, parent_job: &str) -> Sql<Vec<Value>> {
    let mut stmt = conn.prepare("SELECT input FROM activity_log WHERE job_id = ?1 AND name = ?2 AND status = 'running' ORDER BY id DESC")?;
    let rows = stmt.query_map(params![parent_job, AGENT_RUN], |r| r.get::<_, Option<Vec<u8>>>(0))?;
    Ok(rows
        .filter_map(Result::ok)
        .flatten()
        .filter_map(|b| serde_json::from_str(&unpack(&b)).ok())
        .collect())
}

pub fn call_input(conn: &Connection, job_id: &str, call_id: &str) -> Sql<Option<Value>> {
    let packed: Option<Option<Vec<u8>>> = conn
        .query_row(
            "SELECT input FROM activity_log WHERE job_id = ?1 AND call_id = ?2",
            params![job_id, call_id],
            |r| r.get(0),
        )
        .optional()?;
    Ok(packed.flatten().and_then(|b| serde_json::from_str(&unpack(&b)).ok()))
}

pub fn robot_job(conn: &Connection, world: i64, run_id: &str, index: i64) -> Sql<Option<String>> {
    conn.query_row(
        "SELECT id FROM jobs WHERE world_id = ?1 AND kind = 'helper' AND run_id = ?2 AND helper_index = ?3 AND status = 'running' ORDER BY started_at DESC LIMIT 1",
        params![world, run_id, index],
        |r| r.get(0),
    )
    .optional()
}

pub fn reopen(conn: &Connection, job_id: &str) -> Sql<()> {
    conn.execute(
        "UPDATE jobs SET status = 'running', ended_at = NULL, embodied = ?2 WHERE id = ?1",
        params![job_id, Body::Robot.as_str()],
    )
    .map(|_| ())
}

fn world_parent(kind: JobKind) -> bool {
    matches!(kind, JobKind::Chat | JobKind::RobotReport | JobKind::Wake)
}

impl App {
    fn robot_body(self: &Arc<Self>, job: &JobRow) {
        if !self.is_open(job.world_id) {
            return;
        }
        let hold = self.holding(job.world_id);
        let aid = robot_actor(&job.id);
        self.with_stage(job.world_id, |st, out| {
            st.robot_out(&aid, &job.id, job.title.as_deref(), now_ms(), hold, out);
        });
    }

    pub fn robot_started(self: &Arc<Self>, job: &JobRow) -> rusqlite::Result<()> {
        if job.kind != JobKind::Helper {
            return Ok(());
        }
        {
            let db = self.db();
            let parent = match job.parent_job.as_deref() {
                Some(p) => store::job(&db, p)?,
                None => None,
            };
            let asked = match &parent {
                Some(p) => runs_asked(&db, &p.id)?,
                None => Vec::new(),
            };
            let waited = blocking(&asked, job.helper_index, job.title.as_deref(), self.rules.helper_title_chars);
            add_report(&db, job, parent.and_then(|p| p.conversation_id), waited)?;
        }
        self.robot_body(job);
        Ok(())
    }

    pub fn robot_revive(self: &Arc<Self>, connection_id: i64, wire: &WireJob) -> rusqlite::Result<()> {
        let job = {
            let db = self.db();
            let Some(job) = store::job_by_blackshard(&db, connection_id, &wire.id)? else {
                return Ok(());
            };
            if job.kind != JobKind::Helper || job.status == "running" || !report_open(&db, &job.id)? {
                return Ok(());
            }
            reopen(&db, &job.id)?;
            store::job(&db, &job.id)?
        };
        let Some(job) = job else { return Ok(()) };
        self.note("robot_back", &[("job", Field::Id(&job.id))]);
        self.robot_body(&job);
        Ok(())
    }

    pub fn robot_ended(self: &Arc<Self>, job: &JobRow, status: &str, final_text: Option<&str>, at: i64) -> rusqlite::Result<()> {
        if job.kind != JobKind::Helper {
            return Ok(());
        }
        let ended = end_report(&self.db(), &job.id, report_status(status), final_text.unwrap_or(""), at)?;
        if !ended {
            return Ok(());
        }
        self.capsule(job.world_id, CapsuleColor::Green, &robot_actor(&job.id), AGENT);
        self.pump(job.world_id);
        Ok(())
    }

    pub fn capsule(&self, world: i64, color: CapsuleColor, from: &str, to: &str) {
        if !self.is_open(world) {
            return;
        }
        let (seen, tube) = {
            let stages = self.body.guard();
            match stages.get(&world) {
                Some(st) => (st.has(from) && st.has(to), st.at_station(AGENT)),
                None => (false, false),
            }
        };
        if seen {
            self.emit(
                world,
                ServerEvent::Capsule(Capsule {
                    color,
                    from: from.to_string(),
                    to: to.to_string(),
                    start: now_ms(),
                    tube,
                }),
            );
        }
    }

    pub fn robot_tool_start(self: &Arc<Self>, job: &JobRow, name: &str, input: &Value) {
        if name == AGENT_MESSAGE && job.embodied == Body::Agent {
            let run = input.get("run_id").and_then(Value::as_str).map(str::trim).unwrap_or("");
            let Some(index) = input.get("index").and_then(Value::as_i64) else { return };
            let target = robot_job(&self.db(), job.world_id, run, index).ok().flatten();
            if let Some(target) = target {
                self.capsule(job.world_id, CapsuleColor::Blue, AGENT, &robot_actor(&target));
            }
        }
        if name == PARENT_MESSAGE && job.kind == JobKind::Helper {
            self.capsule(job.world_id, CapsuleColor::Green, &robot_actor(&job.id), AGENT);
        }
    }

    pub fn robot_tool_end(self: &Arc<Self>, job: &JobRow, call_id: &str, name: &str, status: &str, at: i64) -> rusqlite::Result<()> {
        if status != "done" || ![AGENT_WAIT, AGENT_STATUS, PARENT_MESSAGE].contains(&name) {
            return Ok(());
        }
        let Some(input) = call_input(&self.db(), &job.id, call_id)? else {
            return Ok(());
        };
        if name == PARENT_MESSAGE {
            let message = input.get("message").and_then(Value::as_str).unwrap_or("").trim().to_string();
            if job.kind != JobKind::Helper || message.is_empty() {
                return Ok(());
            }
            {
                let db = self.db();
                let conversation = match job.parent_job.as_deref() {
                    Some(p) => store::job(&db, p)?.and_then(|p| p.conversation_id),
                    None => None,
                };
                add_message(&db, job, conversation, &message)?;
            }
            self.pump(job.world_id);
            return Ok(());
        }
        let run = input.get("run_id").and_then(Value::as_str).map(str::trim).unwrap_or("").to_string();
        if run.is_empty() {
            return Ok(());
        }
        let index = if name == AGENT_STATUS {
            input.get("index").and_then(Value::as_i64)
        } else {
            None
        };
        mark_read(&self.db(), job.world_id, &run, index, at)?;
        Ok(())
    }

    pub fn robot_refusal(self: &Arc<Self>, connection_id: i64, tool: &str, meta: Option<&Value>) -> Option<CallToolResult> {
        if !ROBOT_REFUSED.contains(&tool) {
            return None;
        }
        let wire = caller_job(meta)?;
        let job = self.ensure_job(connection_id, &wire).ok().flatten()?;
        (job.kind == JobKind::Helper).then(|| CallToolResult::error(vec![Content::text(say(Code::WakeSettingsRobot, self.lang_of_world(job.world_id)))]))
    }

    pub fn robots_due(self: &Arc<Self>, world: i64) -> Option<Queued> {
        let lang = self.lang_of_world(world);
        let quiet_now = self.is_quiet_now(world);
        let (queued, views) = {
            let db = self.db();
            let all = waiting(&db, world).ok()?;
            let mut groups: Vec<(String, i64)> = Vec::new();
            for w in &all {
                if let Some(c) = w.conversation_id {
                    if !groups.contains(&(w.run_id.clone(), c)) {
                        groups.push((w.run_id.clone(), c));
                    }
                }
            }
            let mut found = None;
            for (run, conversation) in groups {
                let rows: Vec<&Waiting> = all.iter().filter(|w| w.run_id == run && w.conversation_id == Some(conversation)).collect();
                let parents: Vec<JobKind> = rows
                    .iter()
                    .filter_map(|w| w.parent_job.as_deref())
                    .filter_map(|p| store::job(&db, p).ok().flatten())
                    .map(|p| p.kind)
                    .filter(|k| world_parent(*k))
                    .collect();
                if parents.is_empty() || !store::conversation(&db, conversation).ok().flatten().is_some_and(|(w, _)| w == world) {
                    continue;
                }
                let idle = running_in(&db, world, &run).ok()? == 0;
                let messages: Vec<&Waiting> = rows.iter().copied().filter(|w| w.kind == MESSAGE).collect();
                let reports: Vec<&Waiting> = rows.iter().copied().filter(|w| w.kind == REPORT && idle).collect();
                if messages.is_empty() && reports.is_empty() {
                    continue;
                }
                let mut parts = Vec::new();
                if !messages.is_empty() {
                    parts.push(messages_text(&messages, lang));
                }
                if !reports.is_empty() {
                    parts.push(reports_text(&reports, lang));
                }
                let woke = parents.contains(&JobKind::Wake);
                let quiet = woke && quiet_now;
                if woke {
                    parts.push(say(if quiet { Code::ReportWriteQuiet } else { Code::ReportWriteFree }, lang));
                }
                let taken: Vec<i64> = messages.iter().chain(reports.iter()).map(|w| w.row).collect();
                mark_delivered(&db, &taken).ok()?;
                let person = store::add_message(&db, conversation, Role::Robots, &parts.join("\n\n"), MessageStatus::Queued, None).ok()?;
                let origin = if reports.is_empty() { ORIGIN_MESSAGE } else { ORIGIN_REPORT };
                let shown = serde_json::to_string(&robots_of(&messages, &reports, quiet)).ok();
                db.execute("UPDATE messages SET origin = ?2, robots = ?3 WHERE id = ?1", params![person, origin, shown])
                    .ok()?;
                found = Some((
                    Queued {
                        person,
                        conversation_id: conversation,
                        reuse: None,
                        kind: JobKind::RobotReport,
                        hidden: quiet,
                    },
                    (
                        store::conversation(&db, conversation).ok().flatten().map(|(_, v)| v),
                        store::message(&db, person).ok().flatten(),
                        taken.len(),
                    ),
                ));
                break;
            }
            found?
        };
        let (conversation, message, count) = views;
        if let Some(view) = conversation {
            self.emit(world, ServerEvent::Conversation(view));
        }
        if let Some(view) = message {
            self.emit(world, ServerEvent::Message(view));
        }
        self.note("robots_reported", &[("world", Field::Num(world)), ("count", Field::Num(count as i64))]);
        Some(queued)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn row(title: &str, status: &str, text: &str) -> Waiting {
        Waiting {
            row: 1,
            job_id: "j".into(),
            run_id: "r".into(),
            index: Some(0),
            kind: REPORT.into(),
            title: title.into(),
            status: status.into(),
            text: text.into(),
            parent_job: None,
            conversation_id: Some(1),
        }
    }

    #[test]
    fn an_older_robots_line_shows_the_person_the_reports_and_never_the_agents_instructions() {
        let a = row("Deniz", "done", "Deniz mavidir.");
        let b = row("Dağ", "error", "Bulamadım.");
        for lang in [Lang::Tr, Lang::En] {
            let text = [reports_text(&[&a, &b], lang), say(Code::ReportWriteQuiet, lang)].join("\n\n");
            let view = view_of(None, &text);
            assert!(view.quiet);
            assert_eq!(
                view.items
                    .iter()
                    .map(|i| (i.title.as_str(), i.status.as_deref(), i.text.as_str()))
                    .collect::<Vec<_>>(),
                vec![("Deniz", Some("done"), "Deniz mavidir."), ("Dağ", Some("error"), "Bulamadım.")]
            );
        }
        for (old, quiet) in OLD_FREE.iter().map(|o| (o, false)).chain(OLD_QUIET.iter().map(|o| (o, true))) {
            let text = format!("### Deniz (done)\nDeniz mavidir.\n\n{old}");
            let view = view_of(None, &text);
            assert_eq!((view.quiet, view.items[0].text.as_str()), (quiet, "Deniz mavidir."), "{old}");
        }
        let stored = serde_json::to_string(&robots_of(&[], &[&a], false)).unwrap();
        assert_eq!(view_of(Some(&stored), "ignored").items[0].text, "Deniz mavidir.");
    }

    #[test]
    fn the_report_and_the_interim_message_follow_blackshards_templates() {
        let a = row("Deniz", "done", "Deniz mavidir.");
        let b = row("Dağ", "error", "Bulamadım.");
        let text = reports_text(&[&a, &b], Lang::En);
        assert!(text.starts_with("(Your helpers have finished; this message carries their reports, not words from the person.)\n\n### Deniz (done)"));
        assert!(text.ends_with("\n\n### Deniz (done)\nDeniz mavidir.\n\n### Dağ (error)\nBulamadım."));
        assert!(reports_text(&[&a], Lang::Tr)
            .starts_with("(Yardımcıların işini bitirdi; bu mesaj kişinin sözleri değil, onların raporlarını taşıyor.)\n\n### Deniz (done)"));
        let told = messages_text(&[&row("Deniz", "running", "Yarısını buldum.")], Lang::En);
        assert!(told.contains("(One of your helpers sent you a message while it works; this is not from the person. Its report still comes when it finishes.)"));
        assert!(told.ends_with("\n\n### Deniz\nYarısını buldum."));
    }

    #[test]
    fn only_a_waiting_agent_run_with_background_false_and_the_same_title_counts_as_read() {
        let asked = vec![json!({ "tasks": [{ "title": "Deniz", "prompt": "p" }, { "title": "Dağ", "prompt": "p" }], "background": false })];
        let chars = crate::rules::RULES.helper_title_chars;
        assert!(blocking(&asked, Some(1), Some("Dağ"), chars));
        assert!(!blocking(&asked, Some(0), Some("Dağ"), chars));
        assert!(!blocking(&asked, Some(5), Some("Dağ"), chars));
        assert!(!blocking(&asked, Some(1), Some("Da"), chars), "a shorter title is another robot");
        let long = "x".repeat(chars + 30);
        let cut: String = long.chars().take(chars).collect();
        assert!(
            blocking(&[json!({ "tasks": [{ "title": long }], "background": false })], Some(0), Some(&cut), chars),
            "blackshard cuts long titles"
        );
        let background = vec![json!({ "tasks": [{ "title": "Dağ", "prompt": "p" }] })];
        assert!(!blocking(&background, Some(0), Some("Dağ"), chars), "background is true unless it says false");
        assert!(!blocking(&[], Some(0), Some("Dağ"), chars));
    }

    #[test]
    fn a_helper_status_maps_to_the_report_heading() {
        assert_eq!(
            ["done", "silent", "stopped", "error", "step_limit"].map(report_status),
            ["done", "done", "stopped", "error", "error"]
        );
    }
}
