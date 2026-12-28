use std::collections::{HashMap, HashSet};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::Duration;

use chrono::{Datelike, Local, TimeZone};
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};
use tiktoken_rs::CoreBPE;

use crate::app::{lock, App, Pending};
use crate::blackshard::{self, Piece, Streamed};
use crate::db::{now_ms, pack, unpack};
use crate::log::Field;
use crate::protocol::{JobKind, MessageStatus, MessageView, Role};
use crate::store::{self, NewJob, Sql};
use crate::text::{fill, long_date, memory_words, say, Code, Lang, MemoryWords};

static BPE: LazyLock<CoreBPE> = LazyLock::new(|| tiktoken_rs::o200k_base().expect("o200k_base tokenizer"));

pub const PART: &str = "part";
pub const COMPACT: &str = "compact";

pub fn tokens(text: &str) -> usize {
    BPE.encode_ordinary(text).len()
}

#[derive(Default)]
pub struct Memory {
    running: Mutex<HashSet<i64>>,
    compacting: Mutex<HashMap<i64, Arc<tokio::sync::Mutex<()>>>>,
    counts: Mutex<HashMap<i64, usize>>,
}

pub struct Claim<'a> {
    owner: &'a Memory,
    conversation: i64,
}

impl Drop for Claim<'_> {
    fn drop(&mut self) {
        lock(&self.owner.running).remove(&self.conversation);
    }
}

impl Memory {
    pub fn claim(&self, conversation: i64) -> Option<Claim<'_>> {
        if !lock(&self.running).insert(conversation) {
            return None;
        }
        Some(Claim { owner: self, conversation })
    }

    pub fn busy(&self, conversation: i64) -> bool {
        lock(&self.running).contains(&conversation)
    }

    fn hold(&self, conversation: i64) -> Option<tokio::sync::OwnedMutexGuard<()>> {
        let gate = Arc::clone(lock(&self.compacting).entry(conversation).or_default());
        gate.try_lock_owned().ok()
    }

    pub fn compacting(&self, conversation: i64) -> bool {
        lock(&self.compacting).get(&conversation).is_some_and(|g| g.try_lock().is_err())
    }

    pub async fn wait(&self, conversation: i64) -> bool {
        let gate = lock(&self.compacting).get(&conversation).cloned();
        let Some(gate) = gate else { return false };
        if gate.try_lock().is_ok() {
            return false;
        }
        drop(gate.lock().await);
        true
    }

    fn message_tokens(&self, m: &MessageView, lang: Lang) -> usize {
        if let Some(known) = lock(&self.counts).get(&m.message_id) {
            return *known;
        }
        let counted = tokens(&sent_text(m, lang));
        lock(&self.counts).insert(m.message_id, counted);
        counted
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Part {
    pub id: i64,
    pub conversation_id: i64,
    pub kind: String,
    pub from_seq: i64,
    pub to_seq: i64,
    pub text: String,
    pub created_at: i64,
}

fn part_of(r: &rusqlite::Row) -> Sql<Part> {
    let packed: Vec<u8> = r.get(5)?;
    Ok(Part {
        id: r.get(0)?,
        conversation_id: r.get(1)?,
        kind: r.get(2)?,
        from_seq: r.get(3)?,
        to_seq: r.get(4)?,
        text: unpack(&packed),
        created_at: r.get(6)?,
    })
}

pub const PART_COLUMNS: &str = "s.id, s.conversation_id, s.kind, s.from_seq, s.to_seq, s.text, s.created_at";

pub fn parts(conn: &Connection, conversation: i64) -> Sql<Vec<Part>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {PART_COLUMNS} FROM summary_parts s WHERE s.conversation_id = ?1 ORDER BY s.to_seq, s.kind DESC, s.id"
    ))?;
    let rows = stmt.query_map([conversation], part_of)?;
    rows.collect()
}

pub fn latest_compact(parts: &[Part]) -> Option<&Part> {
    parts.iter().filter(|p| p.kind == COMPACT).max_by_key(|p| (p.to_seq, p.id))
}

pub fn memory_text(parts: &[Part]) -> String {
    let compact = latest_compact(parts);
    let after = compact.map(|c| c.to_seq).unwrap_or(i64::MIN);
    compact
        .into_iter()
        .chain(parts.iter().filter(|p| p.kind == PART && p.to_seq > after))
        .map(|p| p.text.trim())
        .filter(|t| !t.is_empty())
        .collect::<Vec<_>>()
        .join("\n\n")
}

pub fn covered(conn: &Connection, conversation: i64) -> Sql<i64> {
    conn.query_row(
        "SELECT coalesce(max(to_seq), 0) FROM summary_parts WHERE conversation_id = ?1",
        [conversation],
        |r| r.get(0),
    )
}

pub fn add_part(conn: &Connection, conversation: i64, kind: &str, from_seq: i64, to_seq: i64, text: &str) -> Sql<i64> {
    conn.execute(
        "INSERT INTO summary_parts (conversation_id, kind, from_seq, to_seq, text, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![conversation, kind, from_seq, to_seq, pack(text), now_ms()],
    )?;
    Ok(conn.last_insert_rowid())
}

const FINISHED: &str = "role = 'agent' AND status IN ('done', 'silent', 'partial')";

pub fn finished_since(conn: &Connection, conversation: i64, after: i64) -> Sql<i64> {
    conn.query_row(
        &format!("SELECT count(*) FROM messages WHERE conversation_id = ?1 AND {FINISHED} AND seq > ?2"),
        params![conversation, after],
        |r| r.get(0),
    )
}

pub fn last_finished(conn: &Connection, conversation: i64) -> Sql<Option<i64>> {
    conn.query_row(
        &format!("SELECT max(seq) FROM messages WHERE conversation_id = ?1 AND {FINISHED}"),
        [conversation],
        |r| r.get(0),
    )
}

pub fn due_after_turn(conn: &Connection, conversation: i64, every: u32) -> Sql<bool> {
    Ok(finished_since(conn, conversation, covered(conn, conversation)?)? >= i64::from(every.max(1)))
}

pub fn idle(conn: &Connection, world: i64, cutoff: i64, limit: usize) -> Sql<Vec<i64>> {
    let mut stmt = conn.prepare(
        "SELECT c.id FROM conversations c
         WHERE c.world_id = ?1 AND c.deleted_at IS NULL
           AND EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = c.id AND m.role = 'agent' AND m.status IN ('done', 'silent', 'partial')
               AND m.seq > (SELECT coalesce(max(p.to_seq), 0) FROM summary_parts p WHERE p.conversation_id = c.id))
           AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = c.id AND m.status IN ('streaming', 'queued'))
           AND (SELECT max(m.created_at) FROM messages m WHERE m.conversation_id = c.id) <= ?2
         ORDER BY c.updated_at DESC LIMIT ?3",
    )?;
    let rows = stmt.query_map(params![world, cutoff, limit as i64], |r| r.get(0))?;
    rows.collect()
}

const ROBOTS: (&str, &str) = ("Robotlar", "Robots");
const COLLECTIVE: &str = "Obsidian Collective";

pub fn kept(m: &MessageView) -> bool {
    match (m.role, m.status) {
        (Role::Person | Role::Robots | Role::Engram | Role::Notice, MessageStatus::Done) => true,
        (Role::Agent, MessageStatus::Done | MessageStatus::Silent) => true,
        (Role::Agent, MessageStatus::Partial) => !m.text.trim().is_empty(),
        _ => false,
    }
}

fn turn_end(m: &MessageView) -> bool {
    m.role == Role::Agent && matches!(m.status, MessageStatus::Done | MessageStatus::Silent | MessageStatus::Partial)
}

pub fn sent_text(m: &MessageView, lang: Lang) -> String {
    let showed = say(Code::Showed, lang);
    let mut text = m.text.clone();
    for a in &m.attachments {
        text.push_str(&format!("\n({showed}: {})", a.name));
    }
    text
}

pub fn plan(memory: &Memory, messages: &[MessageView], parts: &[Part], share: usize, window: usize, rules: &crate::rules::Rules, lang: Lang) -> Option<i64> {
    let messages: Vec<&MessageView> = messages.iter().filter(|m| kept(m)).collect();
    let first = messages.first()?;
    let compact = latest_compact(parts);
    let compact_to = compact.map(|c| c.to_seq).unwrap_or(0);
    let compact_tokens = compact.map(|c| tokens(&c.text)).unwrap_or(0);
    let tail: Vec<(&MessageView, usize)> = messages
        .iter()
        .skip(1)
        .filter(|m| m.seq > compact_to)
        .map(|m| (*m, memory.message_tokens(m, lang)))
        .collect();
    let middle = compact_tokens + tail.iter().map(|(_, t)| t).sum::<usize>();
    let head = share + memory.message_tokens(first, lang);
    if (head + middle) * 100 <= window * rules.compaction_percent {
        return None;
    }
    let target = middle * rules.compact_percent / 100;
    let last_end = tail.iter().rev().find(|(m, _)| turn_end(m)).map(|(m, _)| m.seq).unwrap_or(i64::MAX);
    let bounds: HashSet<i64> = parts.iter().filter(|p| p.kind == PART).map(|p| p.to_seq).collect();
    let mut sum = compact_tokens;
    let mut candidates: Vec<(i64, usize, bool)> = Vec::new();
    for (m, t) in &tail {
        sum += t;
        if turn_end(m) && m.seq < last_end {
            candidates.push((m.seq, sum, bounds.contains(&m.seq)));
        }
    }
    let aligned: Vec<&(i64, usize, bool)> = candidates.iter().filter(|c| c.2).collect();
    let pool: Vec<&(i64, usize, bool)> = if aligned.is_empty() { candidates.iter().collect() } else { aligned };
    if compact.is_some() && compact_tokens >= target {
        return Some(compact_to);
    }
    pool.into_iter().min_by_key(|c| c.1.abs_diff(target)).map(|c| c.0)
}

pub fn local_minute(ms: i64) -> String {
    Local
        .timestamp_millis_opt(ms)
        .single()
        .map(|d| d.format("%Y-%m-%d %H:%M").to_string())
        .unwrap_or_default()
}

pub fn day_label(ms: i64, lang: Lang) -> String {
    match Local.timestamp_millis_opt(ms).single() {
        Some(d) => long_date(lang, d.day(), d.month(), d.year()),
        None => String::new(),
    }
}

pub fn message_body(m: &MessageView, lang: Lang) -> Option<String> {
    match m.role {
        Role::Robots => (!m.text.trim().is_empty()).then(|| m.text.trim().to_string()),
        Role::Engram | Role::Notice => {
            let text = crate::mirror::model_text(m, lang);
            (!text.trim().is_empty()).then(|| text.trim().to_string())
        }
        Role::Person => {
            let names: Vec<&str> = m.attachments.iter().map(|a| a.name.as_str()).collect();
            let shown = if names.is_empty() {
                String::new()
            } else {
                fill(lang.pick(memory_words(MemoryWords::Shown)), &[("names", &names.join(", "))])
            };
            let body = [m.text.trim().to_string(), shown]
                .into_iter()
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>()
                .join(" ");
            (!body.is_empty()).then_some(body)
        }
        Role::Agent => match m.status {
            MessageStatus::Silent => Some(lang.pick(memory_words(MemoryWords::Silent)).to_string()),
            MessageStatus::Done | MessageStatus::Partial => {
                let text = m.text.trim();
                (!text.is_empty()).then(|| text.to_string())
            }
            _ => None,
        },
    }
}

pub fn transcript(messages: &[MessageView], person: &str, persona: &str, after: i64, upto: i64, lang: Lang) -> String {
    messages
        .iter()
        .filter(|m| m.seq > after && m.seq <= upto)
        .filter_map(|m| {
            let who = match m.role {
                Role::Person => person,
                Role::Robots => lang.pick(ROBOTS),
                Role::Engram => m
                    .collective
                    .as_ref()
                    .and_then(|c| c.name.as_deref())
                    .filter(|n| !n.trim().is_empty())
                    .unwrap_or(COLLECTIVE),
                Role::Notice => COLLECTIVE,
                Role::Agent => persona,
            };
            message_body(m, lang).map(|body| format!("[{}] {who}: {body}", local_minute(m.created_at)))
        })
        .collect::<Vec<_>>()
        .join("\n\n")
}

pub fn clean(raw: &str) -> Option<String> {
    let mut text = raw.trim();
    if let Some(rest) = text.strip_prefix("```") {
        text = rest.split_once('\n').map(|(_, body)| body).unwrap_or(rest);
        text = text.trim_end().trim_end_matches("```").trim();
    }
    let lines: Vec<&str> = text.lines().map(|l| l.trim_end()).filter(|l| !l.trim_start().starts_with('#')).collect();
    let joined = lines.join("\n").trim().to_string();
    (!joined.is_empty()).then_some(joined)
}

pub fn count_sent(messages: &Value) -> usize {
    let mut total = 0;
    for m in messages.as_array().into_iter().flatten() {
        match &m["content"] {
            Value::String(text) => total += tokens(text),
            Value::Array(parts) => {
                for p in parts {
                    if let Some(text) = p["text"].as_str() {
                        total += tokens(text);
                    }
                }
            }
            _ => {}
        }
    }
    total
}

pub fn has_tools(conn: &Connection, job: &str) -> Sql<bool> {
    conn.query_row("SELECT EXISTS (SELECT 1 FROM activity_log WHERE job_id = ?1 AND kind = 'tool')", [job], |r| {
        r.get(0)
    })
}

pub fn conversation_world(conn: &Connection, conversation: i64) -> Sql<Option<(i64, i64)>> {
    conn.query_row(
        "SELECT world_id, created_at FROM conversations WHERE id = ?1 AND deleted_at IS NULL",
        [conversation],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )
    .optional()
}

pub struct Asked {
    pub job: String,
    pub streamed: Streamed,
    pub key_row: i64,
}

struct Writer {
    system: String,
    name: String,
    with: String,
    person: String,
    started: String,
}

impl App {
    pub fn share_of(&self, world: i64) -> usize {
        crate::continuity::load(&self.db(), world, &self.rules)
            .ok()
            .and_then(|c| c.persona_tokens)
            .unwrap_or(self.rules.persona_tokens)
    }

    pub fn measure_share(&self, world: i64, job: &str, sent: &Value, usage: Option<&Value>) {
        let Some(prompt) = usage.and_then(|u| u.get("prompt_tokens")).and_then(Value::as_u64).map(|p| p as usize) else {
            return;
        };
        let db = self.db();
        let Ok(mut c) = crate::continuity::load(&db, world, &self.rules) else {
            return;
        };
        if c.persona_tokens.is_some() || has_tools(&db, job).unwrap_or(true) {
            return;
        }
        let counted = count_sent(sent);
        if prompt <= counted {
            return;
        }
        c.persona_tokens = Some(prompt - counted);
        if crate::continuity::save(&db, world, &c).is_ok() {
            drop(db);
            self.note(
                "persona_share",
                &[("world", Field::Num(world)), ("tokens", Field::Num((prompt - counted) as i64))],
            );
        }
    }

    pub fn person_label(&self, world: i64, lang: Lang) -> (String, String) {
        let name = store::world(&self.db(), world).ok().flatten().map(|w| w.name).filter(|n| !n.trim().is_empty());
        match name {
            Some(n) => (n.clone(), n),
            None => (
                lang.pick(memory_words(MemoryWords::UnknownSpeaker)).to_string(),
                lang.pick(memory_words(MemoryWords::UnknownWith)).to_string(),
            ),
        }
    }

    pub fn speaker_in(&self, conversation: Option<i64>) -> Option<String> {
        let db = self.db();
        conversation
            .and_then(|c| store::conversation_speaker(&db, c).ok().flatten())
            .map(|(name, _)| name)
    }

    pub fn person_label_in(&self, world: i64, conversation: Option<i64>, lang: Lang) -> (String, String) {
        match self.speaker_in(conversation) {
            Some(name) => (name.clone(), name),
            None => self.person_label(world, lang),
        }
    }

    fn writer(&self, world: i64, conversation: i64, created_at: i64, lang: Lang) -> Writer {
        let name = self.persona_name(world);
        let (person, with) = self.person_label_in(world, Some(conversation), lang);
        let system = fill(lang.pick(memory_words(MemoryWords::System)), &[("name", &name), ("language", lang.native())]);
        Writer {
            system,
            name,
            with,
            person,
            started: day_label(created_at, lang),
        }
    }

    pub async fn ask_blackshard(
        self: &Arc<Self>,
        world: i64,
        kind: JobKind,
        conversation: Option<i64>,
        messages: Vec<Value>,
        quiet_tools: bool,
    ) -> Option<Asked> {
        let (key_row, connection_id) = {
            let db = self.db();
            let key_row = crate::messages::world_key(&db, world).ok().flatten()?;
            (key_row, store::world(&db, world).ok().flatten()?.connection_id)
        };
        let key = self.key_of(key_row)?;
        let link = self.link(connection_id)?;
        let world_job = uuid::Uuid::new_v4().to_string();
        store::insert_job(
            &self.db(),
            &NewJob {
                id: &world_job,
                world_id: world,
                connection_id,
                blackshard_job_id: None,
                kind,
                parent_job: None,
                run_id: None,
                helper_index: None,
                title: None,
                conversation_id: conversation,
            },
        )
        .ok()?;
        self.add_pending(
            &world_job,
            Pending {
                world_id: world,
                key_row,
                connection_id,
                kind,
                conversation_id: conversation,
                fresh_conversation: false,
                matched: false,
            },
        );
        let mut body = json!({
            "model": self.rules.model,
            "stream": true,
            "stream_options": { "include_usage": true },
            "metadata": { "world_job": world_job, "world_kind": kind.as_str() },
            "messages": messages,
        });
        if quiet_tools {
            body["tool_choice"] = json!("none");
        }
        self.speak_as(world, conversation, &mut body);
        self.think_as(world, &mut body);
        self.note("asked", &[("job", Field::Id(&world_job)), ("kind", Field::Word(kind.as_str()))]);
        let (_never, stop) = tokio::sync::watch::channel(false);
        let app = Arc::clone(self);
        let job = world_job.clone();
        let streamed = blackshard::stream_chat(&self.http, &link.base_url, &key, &body, stop, blackshard::Pace::of(&self.rules), move |piece| {
            if let Piece::First = piece {
                app.check_hooks(&job);
            }
        })
        .await;
        if let Streamed::Done { usage, .. } = &streamed {
            self.check_hooks(&world_job);
            self.note_tokens(world, &world_job, usage.as_ref());
        }
        let status = if matches!(streamed, Streamed::Done { .. }) { "done" } else { "error" };
        if kind != JobKind::Summary {
            self.settle(Some(world), &world_job).await;
        }
        let world_now = self.world_of_job(&world_job).unwrap_or(world);
        self.kept("job_end", self.finish_job(world_now, &world_job, status, None, true));
        self.take_pending(&world_job);
        if let Streamed::Refused { status, code, .. } = &streamed {
            if *status == reqwest::StatusCode::UNAUTHORIZED {
                let reason = self.key_refused(connection_id, &key, code.as_deref()).await;
                self.invalidate_key_for(key_row, reason);
            }
        }
        self.note("answered", &[("job", Field::Id(&world_job)), ("status", Field::Word(status))]);
        Some(Asked {
            job: world_job,
            streamed,
            key_row,
        })
    }

    async fn write_memory(self: &Arc<Self>, world: i64, conversation: i64, w: &Writer, input: &str, lang: Lang) -> Option<String> {
        let content = format!("{}\n\n{}\n\n{input}", w.system, say(Code::SummaryNoTools, lang));
        let asked = self
            .ask_blackshard(
                world,
                JobKind::Summary,
                Some(conversation),
                vec![json!({ "role": "user", "content": content })],
                true,
            )
            .await?;
        match asked.streamed {
            Streamed::Done { text, .. } => clean(&text),
            _ => None,
        }
    }

    pub async fn summarize(self: &Arc<Self>, conversation: i64) -> bool {
        let Some(_claim) = self.memory.claim(conversation) else { return false };
        let Some((world, created)) = conversation_world(&self.db(), conversation).ok().flatten() else {
            return false;
        };
        let lang = self.lang_of_world(world);
        let (after, upto, previous, messages) = {
            let db = self.db();
            let found = (|| -> Sql<_> {
                Ok((
                    covered(&db, conversation)?,
                    last_finished(&db, conversation)?,
                    memory_text(&parts(&db, conversation)?),
                    store::messages(&db, conversation)?,
                ))
            })();
            match found {
                Ok((after, Some(upto), previous, messages)) if upto > after => (after, upto, previous, messages),
                _ => return false,
            }
        };
        let w = self.writer(world, conversation, created, lang);
        let text = transcript(&messages, &w.person, &w.name, after, upto, lang);
        if text.is_empty() {
            return false;
        }
        let input = if previous.is_empty() {
            fill(
                lang.pick(memory_words(MemoryWords::Input)),
                &[("name", &w.name), ("with", &w.with), ("started", &w.started), ("transcript", &text)],
            )
        } else {
            fill(
                lang.pick(memory_words(MemoryWords::PartInput)),
                &[
                    ("name", &w.name),
                    ("with", &w.with),
                    ("started", &w.started),
                    ("previous", &previous),
                    ("transcript", &text),
                ],
            )
        };
        let Some(written) = self.write_memory(world, conversation, &w, &input, lang).await else {
            self.note("summary_failed", &[("conversation", Field::Num(conversation))]);
            return false;
        };
        let db = self.db();
        if conversation_world(&db, conversation).ok().flatten().is_none() || covered(&db, conversation).ok() != Some(after) {
            return false;
        }
        let wrote = add_part(&db, conversation, PART, after, upto, &written).is_ok();
        drop(db);
        if wrote {
            self.note("summary_written", &[("conversation", Field::Num(conversation)), ("to", Field::Num(upto))]);
        }
        wrote
    }

    pub async fn compact(self: &Arc<Self>, conversation: i64, cut: i64) -> bool {
        let Some(_claim) = self.memory.claim(conversation) else { return false };
        let Some((world, created)) = conversation_world(&self.db(), conversation).ok().flatten() else {
            return false;
        };
        let lang = self.lang_of_world(world);
        let (previous, messages) = {
            let db = self.db();
            let previous = parts(&db, conversation).ok().and_then(|all| latest_compact(&all).cloned());
            (previous, store::messages(&db, conversation).unwrap_or_default())
        };
        let after = previous.as_ref().map(|p| p.to_seq).unwrap_or(0);
        if cut < after || (cut == after && previous.is_none()) {
            return false;
        }
        let w = self.writer(world, conversation, created, lang);
        let text = transcript(&messages, &w.person, &w.name, after, cut, lang);
        let input = match &previous {
            Some(p) => fill(
                lang.pick(memory_words(MemoryWords::CompactInput)),
                &[
                    ("name", &w.name),
                    ("with", &w.with),
                    ("started", &w.started),
                    ("previous", &p.text),
                    ("transcript", &text),
                ],
            ),
            None if !text.is_empty() => fill(
                lang.pick(memory_words(MemoryWords::Input)),
                &[("name", &w.name), ("with", &w.with), ("started", &w.started), ("transcript", &text)],
            ),
            None => return false,
        };
        let Some(written) = self.write_memory(world, conversation, &w, &input, lang).await else {
            self.note("compact_failed", &[("conversation", Field::Num(conversation))]);
            return false;
        };
        let db = self.db();
        let now = parts(&db, conversation)
            .ok()
            .and_then(|all| latest_compact(&all).map(|p| p.to_seq))
            .unwrap_or(0);
        if conversation_world(&db, conversation).ok().flatten().is_none() || now != after {
            return false;
        }
        let first = store::messages(&db, conversation)
            .ok()
            .and_then(|all| all.into_iter().find(kept).map(|m| m.seq))
            .unwrap_or(0);
        let wrote = add_part(&db, conversation, COMPACT, after.max(first), cut, &written).is_ok();
        drop(db);
        if wrote {
            self.note("compacted", &[("conversation", Field::Num(conversation)), ("to", Field::Num(cut))]);
        }
        wrote
    }

    pub fn compaction_cut(&self, conversation: i64) -> Option<i64> {
        let (world, _) = conversation_world(&self.db(), conversation).ok().flatten()?;
        let lang = self.lang_of_world(world);
        let share = self.share_of(world);
        let window = crate::continuity::load(&self.db(), world, &self.rules).ok()?.context_tokens as usize;
        let (messages, all) = {
            let db = self.db();
            (store::messages(&db, conversation).ok()?, parts(&db, conversation).ok()?)
        };
        plan(&self.memory, &messages, &all, share, window, &self.rules, lang)
    }

    pub async fn keep_memory(self: &Arc<Self>, conversation: i64) {
        if let Some(cut) = self.compaction_cut(conversation) {
            if let Some(hold) = self.memory.hold(conversation) {
                self.compact(conversation, cut).await;
                drop(hold);
            }
        }
        let Some((world, _)) = conversation_world(&self.db(), conversation).ok().flatten() else {
            return;
        };
        let every = crate::continuity::load(&self.db(), world, &self.rules)
            .map(|c| c.summary_every)
            .unwrap_or(self.rules.summary_every);
        if due_after_turn(&self.db(), conversation, every).unwrap_or(false) {
            self.summarize(conversation).await;
        }
    }

    pub fn after_turn(self: &Arc<Self>, conversation: i64) {
        let app = Arc::clone(self);
        crate::app::spawn_off(async move { app.keep_memory(conversation).await });
    }

    pub async fn memory_sweep(self: &Arc<Self>) {
        let worlds: Vec<i64> = {
            let db = self.db();
            let mut stmt = match db.prepare("SELECT DISTINCT world_id FROM world_keys WHERE invalid_at IS NULL ORDER BY world_id") {
                Ok(stmt) => stmt,
                Err(_) => return,
            };
            let rows = stmt.query_map([], |r| r.get(0)).map(|rows| rows.filter_map(Result::ok).collect());
            rows.unwrap_or_default()
        };
        let cutoff = now_ms() - self.rules.summary_idle_ms;
        for world in worlds {
            let idle = idle(&self.db(), world, cutoff, self.rules.summary_batch).unwrap_or_default();
            for conversation in idle {
                if self.answering_in(world, conversation) {
                    continue;
                }
                self.summarize(conversation).await;
            }
        }
    }
}

pub fn sweep(app: Arc<App>) {
    crate::app::spawn_off(async move {
        let _looping = app.looping();
        let every = Duration::from_millis(app.rules.summary_sweep_ms);
        while app.rest_for(every).await {
            app.memory_sweep().await;
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::rules::RULES;

    fn message(id: i64, seq: i64, role: Role, status: MessageStatus, text: &str) -> MessageView {
        MessageView {
            message_id: id,
            conversation_id: 1,
            seq,
            role,
            text: text.into(),
            status,
            created_at: 0,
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
        }
    }

    fn talk(turns: usize, words: usize) -> Vec<MessageView> {
        let mut all = Vec::new();
        for n in 0..turns as i64 {
            let text = "kelime ".repeat(words);
            all.push(message(n * 2 + 1, n * 2 + 1, Role::Person, MessageStatus::Done, &text));
            all.push(message(n * 2 + 2, n * 2 + 2, Role::Agent, MessageStatus::Done, &text));
        }
        all
    }

    fn part(kind: &str, from: i64, to: i64, text: &str) -> Part {
        Part {
            id: to,
            conversation_id: 1,
            kind: kind.into(),
            from_seq: from,
            to_seq: to,
            text: text.into(),
            created_at: 0,
        }
    }

    #[test]
    fn tokens_are_counted_with_o200k() {
        assert_eq!(tokens(""), 0);
        assert_eq!(tokens("hello world"), 2);
        assert!(tokens(&"kelime ".repeat(100)) >= 100);
    }

    #[test]
    fn nothing_is_compacted_until_the_payload_passes_eighty_percent_of_the_context() {
        let memory = Memory::default();
        let chat = talk(10, 100);
        let each = tokens(&"kelime ".repeat(100));
        let total = each * 20;
        let window = 200_000;
        let below = window * 80 / 100 - total;
        assert_eq!(plan(&memory, &chat, &[], below, window, &RULES, Lang::Tr), None);
        assert!(plan(&memory, &chat, &[], below + 1, window, &RULES, Lang::Tr).is_some());
    }

    #[test]
    fn the_cut_folds_about_thirty_five_percent_at_the_end_of_an_answer_and_never_the_last_answer() {
        let memory = Memory::default();
        let chat = talk(20, 50);
        let cut = plan(&memory, &chat, &[], 200_000, 200_000, &RULES, Lang::Tr).unwrap();
        assert_eq!(cut % 2, 0, "the cut is the end of an answer: {cut}");
        let each = tokens(&"kelime ".repeat(50));
        let middle = each * 39;
        let folded = each * (cut as usize - 1);
        let share = folded * 100 / middle;
        assert!((30..=40).contains(&share), "{share}%");
        assert!(cut < 40, "the newest answer is never folded");
    }

    #[test]
    fn a_cut_prefers_the_end_of_an_existing_summary_part_and_a_large_compact_is_only_rewritten() {
        let memory = Memory::default();
        let chat = talk(20, 50);
        let parts = vec![part(PART, 0, 10, "ilk on"), part(PART, 10, 20, "sonraki on")];
        let cut = plan(&memory, &chat, &parts, 200_000, 200_000, &RULES, Lang::Tr).unwrap();
        assert!(cut == 10 || cut == 20, "{cut}");
        let big = vec![part(COMPACT, 1, 30, &"özet ".repeat(5_000))];
        assert_eq!(plan(&memory, &chat, &big, 200_000, 200_000, &RULES, Lang::Tr), Some(30));
    }

    #[test]
    fn the_memory_text_is_the_latest_compact_then_the_parts_after_it() {
        assert_eq!(memory_text(&[part(PART, 0, 4, "a"), part(PART, 4, 8, "b")]), "a\n\nb");
        assert_eq!(
            memory_text(&[
                part(PART, 0, 4, "a"),
                part(COMPACT, 1, 6, "eski"),
                part(PART, 4, 8, "b"),
                part(COMPACT, 1, 4, "daha eski")
            ]),
            "eski\n\nb"
        );
        assert_eq!(memory_text(&[part(PART, 1, 2, "  ")]), "");
    }

    #[test]
    fn a_transcript_names_the_speakers_and_tells_files_and_silences() {
        let mut person = message(1, 1, Role::Person, MessageStatus::Done, "bak");
        person.attachments.push(crate::protocol::AttachmentView {
            attachment_id: 1,
            name: "deniz.png".into(),
            mime: "image/png".into(),
            size: 1,
            chars: None,
        });
        let quiet = message(2, 2, Role::Agent, MessageStatus::Silent, "");
        let gone = message(3, 3, Role::Agent, MessageStatus::Error, "x");
        let text = transcript(&[person, quiet, gone], "Ali", "Deniz", 0, 9, Lang::Tr);
        let lines: Vec<&str> = text.split("\n\n").collect();
        assert_eq!(lines.len(), 2, "{text}");
        assert!(lines[0].ends_with("Ali: bak (gösterdi: deniz.png)"), "{text}");
        assert!(lines[1].ends_with("Deniz: (sessiz kaldı, cevap vermedi)"), "{text}");
        assert_eq!(transcript(&talk(2, 1), "A", "B", 2, 3, Lang::En).matches("A:").count(), 1);
    }

    #[test]
    fn a_summary_is_cleaned_of_fences_and_headings() {
        assert_eq!(clean("```markdown\n# Özet\nDeniz'den konuştuk.\n```").as_deref(), Some("Deniz'den konuştuk."));
        assert_eq!(clean("  düz metin  ").as_deref(), Some("düz metin"));
        assert_eq!(clean("# yalnız başlık"), None);
    }
}
