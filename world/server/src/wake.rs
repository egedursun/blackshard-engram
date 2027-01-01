use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use chrono::{Local, Months, TimeZone};
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};

use crate::app::{lock, App};
use crate::blackshard::Streamed;
use crate::continuity::{self, quiet};
use crate::db::now_ms;
use crate::life::iso;
use crate::log::Field;
use crate::memory::{covered, local_minute, memory_text, parts, transcript};
use crate::protocol::{Body, JobKind, MessageStatus, MessageView, Role, ServerEvent, WakePatch, WakeSettings, WakeUnit};
use crate::request::{self, Sent};
use crate::rules::{Rules, WAKE_UNITS};
use crate::store::{self, Sql};
use crate::text::{fill, say, wake_words, Code, Lang, WakeWords};

pub const ORIGIN_WAKE: &str = "wake";
pub const ORIGIN_REACH: &str = "reach_out";
pub const ORIGIN_TRIGGER: &str = "trigger";
pub const REACH_TOOL: &str = "reach_out";
pub const SILENCE_TOOL: &str = "stay_silent";
pub const REACH_ANIM: &str = "reach_out";

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct WakeState {
    pub next_at: Option<i64>,
    pub running: bool,
    pub errors: u32,
}

#[derive(Default)]
pub struct Wakes {
    state: Mutex<HashMap<i64, WakeState>>,
}

impl Wakes {
    pub fn of(&self, world: i64) -> WakeState {
        lock(&self.state).get(&world).copied().unwrap_or_default()
    }

    fn worlds(&self) -> Vec<i64> {
        lock(&self.state).keys().copied().collect()
    }

    fn with<R>(&self, world: i64, f: impl FnOnce(&mut WakeState) -> R) -> R {
        f(lock(&self.state).entry(world).or_default())
    }
}

pub fn after(w: &WakeSettings, from: i64, rules: &Rules) -> i64 {
    let n = i64::from(w.every.clamp(1, rules.wake_every_max));
    let unit = WAKE_UNITS.iter().find(|(u, _)| *u == w.unit.as_str()).map(|(_, ms)| *ms as i64).unwrap_or(0);
    if w.unit == WakeUnit::Month {
        return Local
            .timestamp_millis_opt(from)
            .single()
            .and_then(|s| s.checked_add_months(Months::new(n as u32)))
            .map(|t| t.timestamp_millis())
            .unwrap_or(from + n * unit);
    }
    from + n * unit
}

pub fn gap_ms(w: &WakeSettings, from: i64, errors: u32, rules: &Rules) -> i64 {
    let usual = after(w, from, rules) - from;
    let real = if errors >= rules.wake_errors {
        usual.max(rules.wake_backoff_ms as i64)
    } else {
        usual
    };
    (real.saturating_mul(rules.wake_pace_permille as i64) / 1000).max(1)
}

pub fn written_call(text: &str) -> Option<&str> {
    let text = text.trim();
    let text = text
        .strip_prefix("<function_calls>")
        .and_then(|t| t.trim_end().strip_suffix("</function_calls>"))
        .map(str::trim)
        .unwrap_or(text);
    let (name, rest) = text.strip_prefix("<invoke name=\"")?.split_once('"')?;
    let body = rest.trim_start().strip_prefix('>')?.trim_end().strip_suffix("</invoke>")?;
    (!name.is_empty() && !body.contains("<invoke") && !body.contains("</invoke>")).then_some(name)
}

pub fn spoken(text: &str) -> String {
    let joined = text.trim();
    match written_call(joined) {
        Some(_) => String::new(),
        None => joined.to_string(),
    }
}

pub fn own_conversation(conn: &Connection, world: i64, lang: Lang) -> Sql<i64> {
    if let Some(id) = self_started(conn, world)? {
        return Ok(id);
    }
    let id = store::add_conversation(conn, world, &say(Code::SelfStartedTitle, lang))?;
    conn.execute("UPDATE conversations SET self_started = 1 WHERE id = ?1", [id])?;
    Ok(id)
}

pub fn self_started(conn: &Connection, world: i64) -> Sql<Option<i64>> {
    conn.query_row(
        "SELECT id FROM conversations WHERE world_id = ?1 AND self_started = 1 AND deleted_at IS NULL ORDER BY id LIMIT 1",
        [world],
        |r| r.get(0),
    )
    .optional()
}

pub fn recent_person(conn: &Connection, world: i64, since: i64) -> Sql<bool> {
    conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.world_id = ?1 AND m.role = 'person' AND m.status != 'queued' AND m.created_at > ?2)",
        params![world, since],
        |r| r.get(0),
    )
}

fn last_talk(conn: &Connection, world: i64) -> Sql<Option<(i64, bool)>> {
    conn.query_row(
        "SELECT m.created_at, m.role FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.world_id = ?1 AND c.deleted_at IS NULL AND m.status IN ('done', 'partial') ORDER BY m.created_at DESC, m.id DESC LIMIT 1",
        [world],
        |r| Ok((r.get(0)?, r.get::<_, String>(1)? == "person")),
    )
    .optional()
}

fn talks_of(conn: &Connection, world: i64) -> Sql<Vec<(i64, i64)>> {
    let mut stmt = conn.prepare(
        "SELECT c.id, max(m.created_at) AS at FROM conversations c JOIN messages m ON m.conversation_id = c.id WHERE c.world_id = ?1 AND c.deleted_at IS NULL AND c.self_started = 0 GROUP BY c.id ORDER BY at DESC, c.id DESC",
    )?;
    let rows = stmt.query_map([world], |r| Ok((r.get(0)?, r.get(1)?)))?;
    rows.collect()
}

fn told_before(conn: &Connection, conversation: i64) -> Sql<Vec<(i64, String)>> {
    let mut stmt = conn.prepare(
        "SELECT created_at, text FROM messages WHERE conversation_id = ?1 AND role = 'agent' AND origin IS NOT NULL AND status = 'done' ORDER BY seq",
    )?;
    let rows = stmt.query_map([conversation], |r| Ok((r.get(0)?, crate::db::read_text(r, 1)?)))?;
    rows.collect()
}

pub fn clock(app: Arc<App>) {
    crate::app::spawn_off(async move {
        let _looping = app.looping();
        let every = Duration::from_millis(app.rules.wake_tick_ms);
        while app.rest_for(every).await {
            app.steady(crate::rules::TASK_WAKE, || app.wake_tick());
        }
    });
}

impl App {
    pub fn wake_settings_of(&self, world: i64) -> WakeSettings {
        continuity::load(&self.db(), world, &self.rules)
            .map(|c| c.wake)
            .unwrap_or_else(|_| continuity::wake_defaults(&self.rules))
    }

    pub fn wake_blocker(&self, world: i64, now: i64) -> Option<&'static str> {
        if !self.is_open(world) {
            return Some("closed");
        }
        if self.wakes.of(world).running {
            return Some("running");
        }
        let (recent, embodied) = {
            let db = self.db();
            let recent = recent_person(&db, world, now - self.rules.wake_recent_ms).unwrap_or(false);
            // A wake turn still without the body (App::claim_body) holds the next wake back as one holding it does.
            let embodied = store::running_jobs(&db, world)
                .unwrap_or_default()
                .iter()
                .any(|j| j.embodied == Body::Agent || self.unclaimed(&j.id));
            (recent, embodied)
        };
        if !recent {
            return Some("quiet_person");
        }
        if embodied {
            return Some("embodied");
        }
        if !self.life_wake_allowed(world) {
            return Some("activity");
        }
        None
    }

    pub fn wake_tick(self: &Arc<Self>) {
        let now = now_ms();
        let mut worlds = self.screened_worlds();
        worlds.extend(self.wakes.worlds());
        worlds.sort();
        worlds.dedup();
        for world in worlds {
            let open = self.is_open(world);
            let settings = self.wake_settings_of(world);
            let due = self.wakes.with(world, |st| {
                if !open || !settings.enabled {
                    st.next_at = None;
                    return false;
                }
                let gap = gap_ms(&settings, now, st.errors, &self.rules);
                match st.next_at {
                    None => {
                        st.next_at = Some(now + gap);
                        false
                    }
                    Some(at) if now < at => false,
                    Some(_) => {
                        st.next_at = Some(now + gap);
                        true
                    }
                }
            });
            if !due {
                continue;
            }
            if let Some(why) = self.wake_blocker(world, now) {
                self.note("wake_skipped", &[("world", Field::Num(world)), ("reason", Field::Word(why))]);
                continue;
            }
            let claimed = self.wakes.with(world, |st| !std::mem::replace(&mut st.running, true));
            if claimed {
                let app = Arc::clone(self);
                crate::app::spawn_kept(self, crate::rules::TASK_WAKE_RUN, async move { app.run_wake(world).await }, move |app| {
                    app.wakes.with(world, |st| st.running = false)
                });
            }
        }
    }

    pub fn wake_prompt(&self, world: i64, quiet_now: bool, lang: Lang, now: i64) -> String {
        let w = |k: WakeWords| lang.pick(wake_words(k));
        let zone = self.zone_of(world);
        let local_long = |ms: i64| crate::calendar::long_words(ms, zone, lang);
        let (person, last, talks, latest, said) = {
            let db = self.db();
            let person = store::world(&db, world).ok().flatten().map(|r| r.name).filter(|n| !n.trim().is_empty());
            let last = last_talk(&db, world).ok().flatten();
            let talks = talks_of(&db, world).unwrap_or_default();
            let latest = talks.first().map(|(id, at)| {
                (
                    *id,
                    *at,
                    memory_text(&parts(&db, *id).unwrap_or_default()),
                    store::messages(&db, *id).unwrap_or_default(),
                    covered(&db, *id).unwrap_or(0),
                )
            });
            let said: Vec<(i64, String)> = match self_started(&db, world).ok().flatten() {
                Some(c) => told_before(&db, c).unwrap_or_default(),
                None => Vec::new(),
            };
            (person, last, talks.len(), latest, said)
        };
        let person = match person {
            Some(name) => fill(w(WakeWords::Person), &[("name", &name)]),
            None => w(WakeWords::PersonAnonymous).to_string(),
        };
        let last = match last {
            None => w(WakeWords::LastNever).to_string(),
            Some((at, theirs)) => fill(
                w(if theirs { WakeWords::LastTheirs } else { WakeWords::LastYours }),
                &[("when", &local_long(at))],
            ),
        };
        let talks = match latest {
            None => String::new(),
            Some((talk, at, kept, messages, from)) => {
                let mut out = fill(w(WakeWords::TalksLatest), &[("when", &local_long(at))]);
                if !kept.trim().is_empty() {
                    out.push_str(&fill(w(WakeWords::TalksMemory), &[("memory", kept.trim())]));
                }
                let (label, _) = self.person_label_in(world, Some(talk), lang);
                let tail = transcript(&messages, &label, &self.persona_name(world), from, i64::MAX, lang);
                if !tail.trim().is_empty() {
                    out.push_str(&fill(w(WakeWords::TalksTail), &[("tail", tail.trim())]));
                }
                if talks > 1 {
                    out.push_str(&fill(w(WakeWords::TalksMore), &[("count", &(talks - 1).to_string())]));
                }
                format!("\n\n{out}")
            }
        };
        let said: Vec<String> = said.into_iter().map(|(at, text)| format!("- [{}] {}", local_minute(at), text.trim())).collect();
        let earlier = if said.is_empty() {
            w(WakeWords::NothingYet).to_string()
        } else {
            said.join("\n")
        };
        let rule = if quiet_now { w(WakeWords::QuietRule) } else { w(WakeWords::Rule) };
        let chores = crate::chores::load(&self.db(), world)
            .map(|s| crate::chores::wake_line(&crate::chores::due(&s, self.chores_now()), lang))
            .unwrap_or_default();
        fill(
            w(WakeWords::Prompt),
            &[
                ("now", &crate::calendar::now_words(&crate::calendar::calendar_at(now, zone), lang)),
                ("person", &person),
                ("last", &last),
                ("talks", &talks),
                ("question", w(WakeWords::Question)),
                ("rule", rule),
                ("chores", &chores),
                ("earlier", &earlier),
            ],
        )
    }

    pub fn wake_messages(&self, conversation: Option<i64>, prompt: &str, lang: Lang) -> Vec<Value> {
        let (earlier, compact) = match conversation {
            Some(c) => {
                let db = self.db();
                (store::messages(&db, c).unwrap_or_default(), crate::messages::compact(&db, c).ok().flatten())
            }
            None => (Vec::new(), None),
        };
        let asked = MessageView {
            message_id: 0,
            conversation_id: conversation.unwrap_or(0),
            seq: i64::MAX,
            role: Role::Person,
            text: prompt.to_string(),
            status: MessageStatus::Done,
            created_at: now_ms(),
            attachments: Vec::new(),
            files: Vec::new(),
            error: None,
            job_id: None,
            origin: None,
            usage: None,
            took_ms: None,
            origin_title: None,
            collective: None,
            robots: None,
        };
        request::messages(
            &earlier,
            compact.as_ref(),
            &Sent {
                message: &asked,
                attachments: Vec::new(),
            },
            lang,
        )
    }

    pub fn is_quiet_now(&self, world: i64) -> bool {
        let zone = continuity::time_zone(&self.db(), world).ok().flatten();
        quiet(&self.wake_settings_of(world), continuity::hour_in(zone, chrono::Utc::now()), &self.rules)
    }

    pub async fn run_wake(self: &Arc<Self>, world: i64) {
        let lang = self.lang_of_world(world);
        let now = now_ms();
        let quiet_now = self.is_quiet_now(world);
        let (conversation, fresh) = {
            let db = self.db();
            let before = self_started(&db, world).ok().flatten();
            let conversation = own_conversation(&db, world, lang).ok();
            let fresh = conversation
                .filter(|_| before.is_none())
                .and_then(|c| store::conversation(&db, c).ok().flatten())
                .map(|(_, v)| v);
            (conversation, fresh)
        };
        if let Some(view) = fresh {
            self.emit(world, ServerEvent::Conversation(view));
        }
        let prompt = self.wake_prompt(world, quiet_now, lang, now);
        let messages = self.wake_messages(conversation, &prompt, lang);
        if !self.is_open(world) {
            self.note("wake_skipped", &[("world", Field::Num(world)), ("reason", Field::Word("closed"))]);
            self.wakes.with(world, |st| st.running = false);
            return;
        }
        self.note("wake", &[("world", Field::Num(world)), ("quiet", Field::Num(i64::from(quiet_now)))]);
        let asked = self.ask_blackshard(world, JobKind::Wake, conversation, messages, false).await;
        let ok = match &asked {
            Some(asked) => match &asked.streamed {
                Streamed::Done { text, .. } => {
                    let text = spoken(text);
                    self.metrics.wake(if text.is_empty() {
                        "silent"
                    } else if quiet_now {
                        "quiet"
                    } else {
                        "written"
                    });
                    if text.is_empty() {
                        self.note("wake_silent", &[("world", Field::Num(world)), ("job", Field::Id(&asked.job))]);
                        let found = store::job(&self.db(), &asked.job);
                        if let Some(job) = self.kept("wake_job", found).flatten() {
                            self.kept_silent(&job);
                        }
                    } else if quiet_now {
                        self.note(
                            "wake_quiet_text",
                            &[
                                ("world", Field::Num(world)),
                                ("job", Field::Id(&asked.job)),
                                ("chars", Field::Num(text.chars().count() as i64)),
                            ],
                        );
                        self.kept(
                            "quiet_wake",
                            crate::store::keep_quiet(&self.db(), world, Some(&asked.job), crate::store::QUIET_WAKE, &text),
                        );
                    } else {
                        self.deliver(world, &text, ORIGIN_WAKE, Some(&asked.job));
                    }
                    true
                }
                _ => false,
            },
            None => false,
        };
        let settings = self.wake_settings_of(world);
        let errors = self.wakes.with(world, |st| {
            st.running = false;
            let was = st.errors >= self.rules.wake_errors;
            st.errors = if ok { 0 } else { st.errors + 1 };
            if was != (st.errors >= self.rules.wake_errors) && st.next_at.is_some() {
                st.next_at = Some(now_ms() + gap_ms(&settings, now_ms(), st.errors, &self.rules));
            }
            st.errors
        });
        if !ok {
            self.metrics.wake("error");
            self.note("wake_error", &[("world", Field::Num(world)), ("errors", Field::Num(i64::from(errors)))]);
        }
    }

    pub fn deliver(self: &Arc<Self>, world: i64, text: &str, origin: &'static str, job: Option<&str>) -> Option<i64> {
        let text = text.trim();
        if text.is_empty() {
            return None;
        }
        let lang = self.lang_of_world(world);
        let (conversation, message, views) = {
            let db = self.db();
            let conversation = own_conversation(&db, world, lang).ok()?;
            let message = store::add_message(&db, conversation, Role::Agent, text, MessageStatus::Done, job).ok()?;
            db.execute("UPDATE messages SET origin = ?2 WHERE id = ?1", params![message, origin]).ok()?;
            let views = (
                store::conversation(&db, conversation).ok().flatten().map(|(_, v)| v),
                store::message(&db, message).ok().flatten(),
            );
            (conversation, message, views)
        };
        if let Some(view) = views.0 {
            self.emit(world, ServerEvent::Conversation(view));
        }
        if let Some(view) = views.1 {
            self.emit(world, ServerEvent::Message(view));
        }
        if let Some(job) = job.filter(|_| origin == ORIGIN_WAKE) {
            self.body_reach(world, job, REACH_ANIM);
        }
        self.note("delivered", &[("world", Field::Num(world)), ("origin", Field::Word(origin))]);
        self.after_turn(conversation);
        Some(message)
    }

    pub fn kept_silent(self: &Arc<Self>, job: &store::JobRow) {
        let recorded: bool = self
            .db()
            .query_row(
                "SELECT EXISTS (SELECT 1 FROM activity_log WHERE job_id = ?1 AND (name = ?2 OR substr(name, -length(?3 || ?2)) = ?3 || ?2) AND status = 'done')",
                params![job.id, SILENCE_TOOL, crate::rules::EXTERNAL_MARK],
                |r| r.get(0),
            )
            .unwrap_or(true);
        if recorded {
            return;
        }
        let call_id = format!("{SILENCE_TOOL}-{}", job.id);
        let written = store::start_activity(
            &self.db(),
            &store::NewActivity {
                world_id: job.world_id,
                job_id: &job.id,
                call_id: &call_id,
                name: SILENCE_TOOL,
                item: None,
                actor: crate::rules::AGENT,
                source: job.kind.as_str(),
                input: "{}",
                status: "done",
            },
        );
        if self.kept("silent_row", written).unwrap_or(false) {
            self.emit_step(&job.id, &call_id);
        }
    }

    pub fn spoke_on_its_own(&self, job: &store::JobRow) -> bool {
        self.db()
            .query_row(
                "SELECT EXISTS (SELECT 1 FROM activity_log WHERE job_id = ?1 AND (name = ?2 OR substr(name, -length(?3 || ?2)) = ?3 || ?2) AND status = 'done')",
                params![job.id, REACH_TOOL, crate::rules::EXTERNAL_MARK],
                |r| r.get(0),
            )
            .unwrap_or(true)
    }

    pub fn route_reach(self: &Arc<Self>, job: &store::JobRow, call_id: &str, name: &str, status: &str) {
        let bare = name.rsplit(crate::rules::EXTERNAL_MARK).next().unwrap_or(name);
        if bare != REACH_TOOL || status != "done" || !matches!(job.kind, JobKind::BlackshardWake | JobKind::Trigger | JobKind::Helper) {
            return;
        }
        let input: Option<String> = self
            .db()
            .query_row(
                "SELECT input FROM activity_log WHERE job_id = ?1 AND call_id = ?2",
                params![job.id, call_id],
                |r| r.get::<_, Option<Vec<u8>>>(0),
            )
            .ok()
            .flatten()
            .map(|b| crate::db::unpack(&b));
        let message = input
            .and_then(|i| serde_json::from_str::<Value>(&i).ok())
            .and_then(|v| v.get("message").and_then(Value::as_str).map(str::to_string));
        if let Some(message) = message {
            self.deliver(job.world_id, &message, ORIGIN_REACH, Some(&job.id));
        }
    }

    pub fn route_trigger(self: &Arc<Self>, job: &store::JobRow, status: &str, final_text: Option<&str>) {
        if job.kind != JobKind::Trigger || !matches!(status, "done") {
            return;
        }
        if let Some(text) = final_text.map(spoken).filter(|t| !t.is_empty()) {
            self.deliver(job.world_id, &text, ORIGIN_TRIGGER, Some(&job.id));
        }
    }

    pub fn wake_reset(&self, world: i64) {
        self.wakes.with(world, |st| st.next_at = None);
    }

    pub fn wake_view(&self, world: i64) -> Value {
        let w = self.wake_settings_of(world);
        let next = self.wakes.of(world).next_at;
        json!({
            "enabled": w.enabled,
            "every": w.every,
            "unit": w.unit,
            "quiet_from": w.quiet_from,
            "quiet_to": w.quiet_to,
            "next_at": next.map(iso),
        })
    }

    pub fn set_wake(&self, world: i64, patch: &WakePatch) -> Result<WakeSettings, Code> {
        let db = self.db();
        let mut c = continuity::load(&db, world, &self.rules).map_err(|_| Code::Storage)?;
        let next = continuity::patch_wake(c.wake, patch, &self.rules).ok_or(Code::WakeSettingsBadInput)?;
        let changed = next != c.wake;
        c.wake = next;
        continuity::save(&db, world, &c).map_err(|_| Code::Storage)?;
        drop(db);
        if changed {
            self.wake_reset(world);
        }
        Ok(next)
    }

    pub async fn wake_settings_call(self: &Arc<Self>, connection_id: i64, args: &Value, meta: Option<&Value>) -> Result<rmcp::model::CallToolResult, Code> {
        let job = self.caller(connection_id, meta).await?;
        if !matches!(job.kind, JobKind::Chat | JobKind::RobotReport) {
            return Err(Code::WakeSettingsNotHere);
        }
        if !self.is_open(job.world_id) {
            return Err(Code::WorldNotOpen);
        }
        let patch = parse_patch(args)?;
        self.set_wake(job.world_id, &patch)?;
        if let Some(anim) = crate::tools::phone_of(crate::living::WAKE_SETTINGS) {
            self.body_phone(job.world_id, &job.id, anim);
        }
        Ok(rmcp::model::CallToolResult::structured(self.wake_view(job.world_id)))
    }
}

pub fn parse_patch(args: &Value) -> Result<WakePatch, Code> {
    let bad = Code::WakeSettingsBadInput;
    let map = match args {
        Value::Object(map) => map,
        Value::Null => return Ok(WakePatch::default()),
        _ => return Err(bad),
    };
    let number = |k: &str| -> Result<Option<u32>, Code> {
        match map.get(k) {
            None | Some(Value::Null) => Ok(None),
            Some(v) => v.as_u64().and_then(|n| u32::try_from(n).ok()).map(Some).ok_or(bad),
        }
    };
    let enabled = match map.get("enabled") {
        None | Some(Value::Null) => None,
        Some(Value::Bool(b)) => Some(*b),
        Some(_) => return Err(bad),
    };
    let unit = match map.get("unit") {
        None | Some(Value::Null) => None,
        Some(v) => Some(v.as_str().and_then(WakeUnit::parse).ok_or(bad)?),
    };
    Ok(WakePatch {
        enabled,
        every: number("every")?,
        unit,
        quiet_from: number("quiet_from")?,
        quiet_to: number("quiet_to")?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::rules::RULES;

    fn every(n: u32, unit: WakeUnit) -> WakeSettings {
        WakeSettings {
            enabled: true,
            every: n,
            unit,
            quiet_from: 22,
            quiet_to: 9,
        }
    }

    #[test]
    fn the_rhythm_is_any_number_of_minutes_hours_days_weeks_or_months() {
        let at = |y: i32, mo: u32, d: u32, h: u32| Local.with_ymd_and_hms(y, mo, d, h, 0, 0).single().unwrap().timestamp_millis();
        let from = at(2027, 1, 31, 10);
        assert_eq!(after(&every(45, WakeUnit::Minute), from, &RULES) - from, 45 * 60_000);
        assert_eq!(after(&every(3, WakeUnit::Hour), from, &RULES) - from, 3 * 3_600_000);
        assert_eq!(after(&every(2, WakeUnit::Day), from, &RULES), at(2027, 2, 2, 10));
        assert_eq!(after(&every(1, WakeUnit::Week), from, &RULES), at(2027, 2, 7, 10));
        assert_eq!(
            after(&every(1, WakeUnit::Month), from, &RULES),
            at(2027, 2, 28, 10),
            "a month follows the calendar"
        );
    }

    #[test]
    fn three_errors_in_a_row_stretch_the_gap_to_thirty_minutes_until_a_success() {
        let w = every(5, WakeUnit::Minute);
        assert_eq!(gap_ms(&w, 0, 0, &RULES), 5 * 60_000);
        assert_eq!(gap_ms(&w, 0, 2, &RULES), 5 * 60_000);
        assert_eq!(gap_ms(&w, 0, 3, &RULES), 30 * 60_000);
        assert_eq!(gap_ms(&w, 0, 9, &RULES), 30 * 60_000);
        assert_eq!(RULES.wake_backoff_ms, 30 * 60_000);
        let daily = every(1, WakeUnit::Day);
        assert_eq!(gap_ms(&daily, 0, 3, &RULES), 24 * 60 * 60_000, "errors never bring a daily wake closer");
        let hourly = every(2, WakeUnit::Hour);
        assert_eq!(gap_ms(&hourly, 0, 5, &RULES), 2 * 60 * 60_000);
        let weekly = every(1, WakeUnit::Week);
        assert_eq!(gap_ms(&weekly, 0, 3, &RULES), 7 * 24 * 60 * 60_000);
        let half_hour = every(30, WakeUnit::Minute);
        assert_eq!(gap_ms(&half_hour, 0, 3, &RULES), 30 * 60_000);
        let paced = Rules {
            wake_pace_permille: 1,
            ..RULES
        };
        assert_eq!(gap_ms(&w, 0, 0, &paced), 300);
    }

    #[test]
    fn a_tool_call_written_as_text_is_never_sent_as_a_message() {
        assert_eq!(written_call("<invoke name=\"stay_silent\">\n</invoke>"), Some("stay_silent"));
        assert_eq!(
            written_call("<function_calls>\n<invoke name=\"reach_out\">\n<parameter name=\"message\">Selam</parameter>\n</invoke>\n</function_calls>"),
            Some("reach_out")
        );
        assert_eq!(written_call("Selam Ali, nasılsın?"), None);
        assert_eq!(written_call("Selam Ali <invoke name=\"stay_silent\"></invoke>"), None);
        assert_eq!(spoken("  <invoke name=\"stay_silent\"></invoke> "), "");
        assert_eq!(spoken(" Merhaba "), "Merhaba");
    }

    #[test]
    fn a_wake_settings_patch_takes_only_what_it_names() {
        assert_eq!(parse_patch(&json!({})).unwrap(), WakePatch::default());
        assert_eq!(
            parse_patch(&json!({ "every": 2, "unit": "hours", "enabled": false })).unwrap(),
            WakePatch {
                enabled: Some(false),
                every: Some(2),
                unit: Some(WakeUnit::Hour),
                ..WakePatch::default()
            }
        );
        for bad in [
            json!({ "every": -1 }),
            json!({ "every": "iki" }),
            json!({ "unit": "year" }),
            json!({ "enabled": "yes" }),
            json!([1]),
        ] {
            assert_eq!(parse_patch(&bad).err(), Some(Code::WakeSettingsBadInput), "{bad}");
        }
    }
}
