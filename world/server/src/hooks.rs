use std::sync::Arc;
use std::time::{Duration, Instant};

use rmcp::model::{
    CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock as Content, Implementation, ListToolsResult, PaginatedRequestParams,
    ServerCapabilities, ServerConfig, Tool,
};
use rmcp::service::{NotificationContext, Peer, RequestContext, RoleServer};
use rmcp::{ErrorData, ServerHandler};
use serde::Deserialize;
use serde_json::{json, Map, Value};

use crate::app::App;
use crate::body::{robot_actor, Reply};
use crate::log::Field;
use crate::mapping::{self, Who, WireJob};
use crate::protocol::{ApprovalScope, ApprovalState, Body, JobKind, ServerEvent};
use crate::rules::{AGENT, META_JOB, NOWHERE_KEPT};
use crate::store::{self, JobRow, NewActivity, NewJob};
use crate::text::{say, Code, Lang};
use crate::tools::{self, Rule};

pub const INFO: &str = "hook_info";
pub const JOB_START: &str = "hook_job_start";
pub const TOOL_START: &str = "hook_tool_start";
pub const APPROVAL: &str = "hook_approval";
pub const TOOL_END: &str = "hook_tool_end";
pub const JOB_END: &str = "hook_job_end";
pub const EVENTS: [&str; 5] = [JOB_START, TOOL_START, APPROVAL, TOOL_END, JOB_END];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ConnectionId(pub i64);

#[derive(Default)]
pub struct Listeners(std::sync::Mutex<Vec<(i64, Peer<RoleServer>)>>);

impl Listeners {
    fn open(&self, connection_id: Option<i64>) -> Vec<Peer<RoleServer>> {
        let mut all = self.0.lock().unwrap_or_else(|e| e.into_inner());
        all.retain(|(_, peer)| !peer.is_transport_closed());
        all.iter()
            .filter(|(c, _)| connection_id.is_none_or(|id| id == *c))
            .map(|(_, peer)| peer.clone())
            .collect()
    }

    fn add(&self, connection_id: i64, peer: Peer<RoleServer>) {
        self.open(None);
        self.0.lock().unwrap_or_else(|e| e.into_inner()).push((connection_id, peer));
    }

    pub fn tell(&self, connection_id: i64, wait: Duration) {
        for peer in self.open(Some(connection_id)) {
            told(peer, wait);
        }
    }
}

fn told(peer: Peer<RoleServer>, wait: Duration) {
    tokio::spawn(async move {
        let _ = tokio::time::timeout(wait, peer.notify_tool_list_changed()).await;
    });
}

#[derive(Default)]
pub struct Nowhere(std::sync::Mutex<std::collections::VecDeque<(i64, String)>>);

impl Nowhere {
    pub fn first(&self, connection_id: i64, job: &str) -> bool {
        let mut seen = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if seen.iter().any(|(c, j)| *c == connection_id && j == job) {
            return false;
        }
        seen.push_back((connection_id, job.to_string()));
        while seen.len() > NOWHERE_KEPT {
            seen.pop_front();
        }
        true
    }
}

fn owner_word(who: &Who) -> &'static str {
    match who {
        Who::Profile => "profile",
        Who::Person(_) => "person",
        Who::Key(_) => "key",
        Who::Nobody => "nobody",
        Who::Ours(_) | Who::Engram(_) => "world",
    }
}

struct Forget<'a> {
    app: &'a App,
    key: &'a str,
}

impl Drop for Forget<'_> {
    fn drop(&mut self) {
        self.app.forget_lock(self.key);
    }
}

#[derive(Deserialize)]
struct Envelope {
    event_id: String,
    #[serde(default)]
    at: Option<String>,
    job: WireJob,
}

pub fn event_ms(at: Option<&str>) -> i64 {
    let now = crate::db::now_ms();
    at.and_then(|t| chrono::DateTime::parse_from_rfc3339(t.trim()).ok())
        .map(|d| d.timestamp_millis().min(now))
        .unwrap_or(now)
}

#[derive(Deserialize)]
struct ToolPart {
    #[serde(default)]
    call_id: Option<String>,
    name: String,
    #[serde(default)]
    input: Value,
    #[serde(default)]
    status: Option<String>,
    #[serde(default)]
    result: Option<String>,
    #[serde(default)]
    images: Option<Value>,
}

fn word(tool: &str) -> &'static str {
    EVENTS.into_iter().chain([INFO]).find(|t| *t == tool).unwrap_or("other")
}

fn schema(value: Value) -> Arc<Map<String, Value>> {
    Arc::new(value.as_object().cloned().unwrap_or_default())
}

fn job_schema() -> Value {
    let text_or_null = json!({ "type": ["string", "null"] });
    json!({
        "type": "object",
        "properties": {
            "id": { "type": "string" },
            "source": { "type": "string", "enum": ["chat", "api", "wake", "trigger", "helper"] },
            "owner": {
                "type": "object",
                "properties": {
                    "type": { "type": "string", "enum": ["key", "person", "profile"] },
                    "key_id": text_or_null,
                    "person_id": text_or_null,
                    "name": text_or_null
                },
                "required": ["type"]
            },
            "conversation_id": text_or_null,
            "metadata": { "type": "object" },
            "trigger": { "type": "object", "properties": { "id": { "type": "string" }, "name": { "type": "string" } } },
            "helper": {
                "type": "object",
                "properties": { "run_id": { "type": "string" }, "index": { "type": "integer" }, "title": { "type": "string" }, "parent_job_id": { "type": "string" } }
            }
        },
        "required": ["id", "source", "owner"]
    })
}

fn event_schema(extra: Value, required: &[&str]) -> Value {
    let mut properties = json!({
        "event_id": { "type": "string" },
        "at": { "type": "string", "format": "date-time" },
        "job": job_schema()
    });
    if let (Some(p), Some(e)) = (properties.as_object_mut(), extra.as_object()) {
        p.extend(e.clone());
    }
    let mut all = vec!["event_id", "at", "job"];
    all.extend_from_slice(required);
    json!({ "type": "object", "properties": properties, "required": all })
}

pub fn tools() -> Vec<Tool> {
    let call = json!({ "type": "object", "properties": { "call_id": { "type": "string" }, "name": { "type": "string" }, "input": {} }, "required": ["call_id", "name", "input"] });
    let asked = json!({ "type": "object", "properties": { "call_id": { "type": ["string", "null"] }, "name": { "type": "string" }, "input": {} }, "required": ["name"] });
    let ended = json!({
        "type": "object",
        "properties": { "call_id": { "type": "string" }, "name": { "type": "string" }, "status": { "type": "string", "enum": ["done", "error", "cancelled"] }, "result": { "type": "string" } },
        "required": ["call_id", "name", "status", "result"]
    });
    vec![
        Tool::new(
            INFO,
            "Hook protocol version of this world.",
            schema(json!({ "type": "object", "properties": { "protocol": { "type": "integer" } } })),
        ),
        Tool::new(JOB_START, "A BlackShard job is starting.", schema(event_schema(json!({}), &[]))),
        Tool::new(
            TOOL_START,
            "A tool is about to run; answers run or deny.",
            schema(event_schema(json!({ "tool": call }), &["tool"])),
        ),
        Tool::new(
            APPROVAL,
            "An approval started waiting or was settled.",
            schema(event_schema(
                json!({ "tool": asked, "state": { "type": "string", "enum": ["waiting", "allowed", "denied", "cancelled"] } }),
                &["tool", "state"],
            )),
        ),
        Tool::new(
            TOOL_END,
            "A tool ended, failed or was cut off.",
            schema(event_schema(json!({ "tool": ended }), &["tool"])),
        ),
        Tool::new(
            JOB_END,
            "A BlackShard job ended, was stopped or failed.",
            schema(event_schema(
                json!({
                    "status": { "type": "string", "enum": ["done", "silent", "stopped", "error", "step_limit"] },
                    "final_text": { "type": "string" },
                    "error": { "type": ["string", "null"] }
                }),
                &["status"],
            )),
        ),
    ]
}

pub fn caller_job(meta: Option<&Value>) -> Option<WireJob> {
    serde_json::from_value(meta?.get(META_JOB)?.clone()).ok()
}

pub fn failed(code: Code, lang: Lang) -> CallToolResult {
    CallToolResult::error(vec![Content::text(say(code, lang))])
}

fn decision(reply: Reply, lang: Lang) -> Value {
    match reply {
        Reply::Run => json!({ "decision": "run" }),
        Reply::Deny(code) => json!({ "decision": "deny", "reason": say(code, lang) }),
    }
}

impl App {
    pub async fn call(self: &Arc<Self>, connection_id: i64, tool: &str, args: Value, meta: Option<Value>) -> CallToolResult {
        if (tool == INFO || EVENTS.contains(&tool)) && self.link(connection_id).is_some_and(|l| !l.linked) {
            self.hook_contact(connection_id, false);
            self.mirror_connection(connection_id);
        }
        if tool == INFO {
            self.hook_contact(connection_id, false);
            self.hook_version(connection_id, args.get("protocol").and_then(Value::as_u64));
            return CallToolResult::structured(json!({ "protocol": self.rules.hook_protocol }));
        }
        if let Some(answer) = self.robot_refusal(connection_id, tool, meta.as_ref()) {
            return answer;
        }
        if let Some(answer) = self.world_tool(connection_id, tool, &args, meta.as_ref()).await {
            return answer;
        }
        if !EVENTS.contains(&tool) {
            let job = caller_job(meta.as_ref());
            self.note(
                "unknown_tool",
                &[
                    ("connection", Field::Num(connection_id)),
                    ("job", Field::Id(job.as_ref().map(|j| j.id.as_str()).unwrap_or(""))),
                ],
            );
            return failed(Code::UnknownTool, self.lang(connection_id));
        }
        match self.hook(connection_id, tool, &args).await {
            Ok(answer) => CallToolResult::structured(answer),
            Err(code) => failed(code, self.lang(connection_id)),
        }
    }

    async fn hook(self: &Arc<Self>, connection_id: i64, tool: &str, args: &Value) -> Result<Value, Code> {
        let envelope: Envelope = serde_json::from_value(args.clone()).map_err(|_| Code::BadRequest)?;
        let key = format!("{connection_id}:{}", envelope.event_id);
        let _forget = Forget { app: self, key: &key };
        let held = self.event_lock(&key).lock_owned().await;
        let wait = if tool == JOB_START { self.rules.note_ms } else { self.rules.hook_ack_ms };
        let deadline = tokio::time::Instant::now() + Duration::from_millis(wait);
        if tool == TOOL_START {
            return self.answer_event(connection_id, tool, envelope, args, held, deadline).await;
        }
        let (tx, rx) = tokio::sync::oneshot::channel();
        let (app, owned, args, job) = (Arc::clone(self), tool.to_string(), args.clone(), envelope.job.id.clone());
        let forget = key.clone();
        crate::app::spawn_off(async move {
            let answer = app.answer_event(connection_id, &owned, envelope, &args, held, deadline).await;
            app.forget_lock(&forget);
            let _ = tx.send(answer);
        });
        match tokio::time::timeout_at(deadline + Duration::from_millis(self.rules.hook_ack_grace_ms), rx).await {
            Ok(Ok(answer)) => answer,
            Ok(Err(_)) => Err(Code::Internal),
            Err(_) => {
                self.note("hook_late", &[("tool", Field::Word(word(tool))), ("job", Field::Id(&job))]);
                Ok(if tool == JOB_START { json!({ "note": "" }) } else { json!({}) })
            }
        }
    }

    async fn answer_event(
        self: &Arc<Self>,
        connection_id: i64,
        tool: &str,
        envelope: Envelope,
        args: &Value,
        held: tokio::sync::OwnedMutexGuard<()>,
        deadline: tokio::time::Instant,
    ) -> Result<Value, Code> {
        self.hook_contact(connection_id, true);
        let started = Instant::now();
        let earlier = store::event_answer(&self.db(), connection_id, &envelope.event_id).map_err(|_| Code::Storage)?;
        if let Some(earlier) = earlier {
            drop(held);
            self.note(
                "hook_repeat",
                &[
                    ("tool", Field::Word(word(tool))),
                    ("job", Field::Id(&envelope.job.id)),
                    ("event_id", Field::Id(&envelope.event_id)),
                ],
            );
            return serde_json::from_str(&earlier).map_err(|_| Code::Internal);
        }
        let answer = if tool == JOB_START {
            self.job_start(connection_id, &envelope.job, deadline).await?
        } else {
            if tool != JOB_END {
                self.robot_revive(connection_id, &envelope.job).map_err(|_| Code::Storage)?;
            }
            if tool == TOOL_START {
                self.tool_start(connection_id, &envelope, args).await
            } else {
                self.process(connection_id, tool, &envelope, args)
            }
            .map_err(|_| Code::Storage)?
        };
        store::save_event(&self.db(), &envelope.event_id, connection_id, tool, &answer.to_string()).map_err(|_| Code::Storage)?;
        drop(held);
        self.note(
            "hook",
            &[
                ("tool", Field::Word(word(tool))),
                ("job", Field::Id(&envelope.job.id)),
                ("connection", Field::Num(connection_id)),
                ("ms", Field::Num(started.elapsed().as_millis() as i64)),
            ],
        );
        Ok(answer)
    }

    pub async fn job_start(self: &Arc<Self>, connection_id: i64, wire: &WireJob, deadline: tokio::time::Instant) -> Result<Value, Code> {
        let (app, owned) = (Arc::clone(self), wire.clone());
        let mut ready = tokio::task::spawn_blocking(move || {
            app.robot_revive(connection_id, &owned)?;
            app.ensure_job(connection_id, &owned)
        });
        let job = match tokio::time::timeout_at(deadline, &mut ready).await {
            Ok(Ok(found)) => found.map_err(|_| Code::Storage)?,
            Ok(Err(_)) => return Err(Code::Internal),
            Err(_) => {
                self.note("job_start_late", &[("job", Field::Id(&wire.id))]);
                None
            }
        };
        if let Some(conversation) = job.as_ref().and_then(|j| store::job_conversation(&self.db(), j).ok().flatten()) {
            self.mirror_conversation(conversation);
        }
        let note = match job {
            Some(job) => self.note_for(&job, deadline).await,
            None => String::new(),
        };
        Ok(json!({ "note": note }))
    }

    fn process(self: &Arc<Self>, connection_id: i64, tool: &str, envelope: &Envelope, args: &Value) -> rusqlite::Result<Value> {
        let job = self.ensure_job(connection_id, &envelope.job)?;
        let part: Option<ToolPart> = args.get("tool").and_then(|t| serde_json::from_value(t.clone()).ok());
        match tool {
            TOOL_END => {
                if let (Some(job), Some(part)) = (&job, &part) {
                    if let Some(call_id) = &part.call_id {
                        let status = part.status.as_deref().unwrap_or("done");
                        let result = part.result.as_deref().unwrap_or("");
                        let since = self.engram_since(job, call_id);
                        {
                            let db = self.db();
                            let db = db.unchecked_transaction()?;
                            store::end_activity(&db, &job.id, call_id, status, result)?;
                            db.commit()?;
                        }
                        self.contact_ended(job, &part.name, status, result, since);
                        self.learn_speaker(job, &part.name, status, result);
                        let images = crate::pictures::read(part.images.as_ref().or(args.get("images")));
                        crate::pictures::keep(&self.db(), &job.id, call_id, &images)?;
                        if crate::asking::is_ask(&part.name) {
                            self.question_call_ended(&job.id, call_id, status);
                        }
                        self.emit_step(&job.id, call_id);
                        self.body_tool_end(job.world_id, &job.id, call_id, &part.name, status, result);
                        self.route_reach(job, call_id, &part.name, status);
                        self.robot_tool_end(job, call_id, &part.name, status, event_ms(envelope.at.as_deref()))?;
                    }
                }
                Ok(json!({}))
            }
            APPROVAL => {
                let state = args.get("state").and_then(Value::as_str).and_then(ApprovalState::parse);
                if let (Some(job), Some(part), Some(state)) = (&job, &part, state) {
                    self.waiting
                        .note(job.world_id, &job.id, part.call_id.as_deref(), &part.name, state, job.conversation_id);
                    let asked = crate::body::Asked {
                        input: Some(&part.input)
                            .filter(|v| !v.is_null())
                            .map(|v| bounded(v, self.rules.approval_value_chars).to_string()),
                        conversation_id: store::job_conversation(&self.db(), job).ok().flatten(),
                        robot: (job.kind == JobKind::Helper).then(|| job.title.clone().unwrap_or_default()),
                        approval_id: args
                            .pointer("/approval/id")
                            .and_then(Value::as_str)
                            .filter(|id| crate::controls::plain(id))
                            .map(str::to_string),
                        suggestion: args
                            .pointer("/approval/suggestion")
                            .filter(|v| v.is_string())
                            .and_then(|v| bounded(v, self.rules.approval_value_chars).as_str().map(str::to_string)),
                        scope: args.pointer("/approval/scope").and_then(Value::as_str).and_then(ApprovalScope::parse),
                        cwd: args
                            .pointer("/approval/cwd")
                            .filter(|v| v.is_string())
                            .and_then(|v| bounded(v, self.rules.approval_value_chars).as_str().map(str::to_string)),
                        lang: self.lang(connection_id),
                    };
                    self.body_approval(job.world_id, &job.id, part.call_id.as_deref(), &part.name, state, asked);
                    if let (ApprovalState::Denied, Some(call_id)) = (state, part.call_id.as_deref()) {
                        if store::decline_activity(&self.db(), &job.id, call_id)? {
                            self.emit_step(&job.id, call_id);
                        }
                    }
                }
                Ok(json!({}))
            }
            JOB_END => {
                if let Some(job) = &job {
                    let status = args.get("status").and_then(Value::as_str).unwrap_or("done");
                    let final_text = args.get("final_text").and_then(Value::as_str);
                    self.waiting.end_job(&job.id);
                    self.questions_job_ended(&job.id);
                    let ended = self.finish_job(job.world_id, &job.id, status, final_text, false)?;
                    if ended && job.status == "running" {
                        self.route_trigger(job, status, final_text);
                        if job.kind == JobKind::BlackshardWake && matches!(status, "done" | "silent") && !self.spoke_on_its_own(job) {
                            self.kept_silent(job);
                        }
                    }
                    self.robot_ended(job, status, final_text, event_ms(envelope.at.as_deref()))?;
                    let conversation = store::job_conversation(&self.db(), job)?;
                    if let Some(conversation) = conversation {
                        self.mirror_conversation(conversation);
                    }
                }
                Ok(json!({}))
            }
            _ => Ok(json!({})),
        }
    }

    async fn tool_start(self: &Arc<Self>, connection_id: i64, envelope: &Envelope, args: &Value) -> rusqlite::Result<Value> {
        let job = self.ensure_job(connection_id, &envelope.job)?;
        let part: Option<ToolPart> = args.get("tool").and_then(|t| serde_json::from_value(t.clone()).ok());
        let lang = self.lang(connection_id);
        let (Some(job), Some(part)) = (job, part) else {
            return Ok(decision(Reply::Run, lang));
        };
        let call_id = part.call_id.clone().unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
        let artifacts = self.body_artifacts(job.world_id);
        let mapped = tools::map(&part.name, &part.input, job.kind, &artifacts);
        // A wake turn takes the body with its first tool that uses it (a room's item, a walk, an animation in place).
        let job = if tools::needs_body(&part.name, &mapped.rule) {
            self.claim_body(&job)?
        } else {
            job
        };
        let actor = if job.kind == JobKind::Helper { "robot" } else { AGENT };
        // Outside the house the engram's station tools are used on its tablet: the record names the tablet.
        let tablet = job.embodied == Body::Agent && mapped.item().is_some() && self.is_open(job.world_id) && self.tablet_here(job.world_id);
        let item = if tablet { Some(crate::body::tablet::TABLET) } else { mapped.item() };
        if self.late_call(&job) {
            store::start_activity(
                &self.db(),
                &NewActivity {
                    world_id: job.world_id,
                    job_id: &job.id,
                    call_id: &call_id,
                    name: &part.name,
                    item,
                    actor,
                    source: job.kind.as_str(),
                    input: &part.input.to_string(),
                    status: crate::rules::STOPPED_STEP,
                },
            )?;
            self.emit_step(&job.id, &call_id);
            return Ok(decision(Reply::Deny(Code::PersonStopped), lang));
        }
        if mapped.unknown {
            self.note("tool_unrecognized", &[("tool", Field::Id(&part.name)), ("job", Field::Id(&job.id))]);
        }
        let denied = match &mapped.rule {
            Rule::Deny(code) => Some(*code),
            _ => None,
        };
        store::start_activity(
            &self.db(),
            &NewActivity {
                world_id: job.world_id,
                job_id: &job.id,
                call_id: &call_id,
                name: &part.name,
                item,
                actor,
                source: job.kind.as_str(),
                input: &part.input.to_string(),
                status: if denied.is_some() { "denied" } else { "running" },
            },
        )?;
        self.emit_step(&job.id, &call_id);
        if let Some(code) = denied {
            self.body_shrug(job.world_id, &job.id);
            return Ok(decision(Reply::Deny(code), lang));
        }
        self.robot_tool_start(&job, &part.name, &part.input);
        if crate::asking::is_ask(&part.name) {
            self.watch_question(crate::asking::Watch {
                job: job.clone(),
                call_id: call_id.clone(),
                conversation: envelope.job.conversation_id.clone(),
                input: part.input.clone(),
            });
        }
        self.watch_progress(crate::progress::Watch {
            world: job.world_id,
            job_id: job.id.clone(),
            call_id: call_id.clone(),
            tool: part.name.clone(),
            conversation: envelope.job.conversation_id.clone(),
        });
        let actor = match job.embodied {
            Body::Agent => Some(AGENT.to_string()),
            Body::Robot => Some(robot_actor(&job.id)),
            Body::None => None,
        };
        let Some(actor) = actor.filter(|_| self.is_open(job.world_id)) else {
            return Ok(decision(Reply::Run, lang));
        };
        let stored = crate::mirror::room_id_of(&part.input).and_then(|id| crate::mirror::room(&self.db(), job.world_id, &id).ok().flatten());
        if let Some(seats) = crate::mirror::seats(stored.as_ref(), &part.name, &part.input) {
            self.body_seats(job.world_id, &call_id, seats);
        }
        let Some(waiting) = self.body_tool(job.world_id, &actor, &job.id, job.title.as_deref(), &call_id, &mapped.rule, false) else {
            return Ok(decision(Reply::Run, lang));
        };
        let started = Instant::now();
        let reply = waiting.await.unwrap_or(Reply::Run);
        self.metrics.held(started.elapsed().as_millis() as i64);
        self.note(
            "held",
            &[
                ("job", Field::Id(&job.id)),
                ("tool", Field::Id(&part.name)),
                ("ms", Field::Num(started.elapsed().as_millis() as i64)),
            ],
        );
        Ok(decision(reply, lang))
    }

    pub fn late_call(&self, job: &JobRow) -> bool {
        let late = self.chats.is_halted(&job.id);
        if late {
            self.note("late_call_denied", &[("job", Field::Id(&job.id))]);
        }
        late
    }

    pub fn emit_step(&self, job_id: &str, call_id: &str) {
        let found = crate::activity::call_record(&self.db(), job_id, call_id, self.rules.step_chars).ok().flatten();
        if let Some((world, record)) = found {
            self.emit(world, ServerEvent::Step(record));
        }
    }

    pub fn ensure_job(self: &Arc<Self>, connection_id: i64, wire: &WireJob) -> rusqlite::Result<Option<JobRow>> {
        if let Some(job) = store::job_by_blackshard(&self.db(), connection_id, &wire.id)? {
            return Ok(Some(job));
        }
        let engram = match (wire.source.as_str(), wire.conversation_id.as_deref()) {
            ("chat", Some(chat)) => crate::mirror::chat_on_connection(&self.db(), connection_id, chat)?,
            _ => None,
        };
        let plan = match &engram {
            Some(row) => mapping::Plan {
                kind: JobKind::EngramReply,
                who: Who::Engram(row.world_id),
                parent: None,
            },
            None => mapping::plan(wire, |world_job| self.pending_kind(connection_id, world_job)),
        };
        let ours = match &plan.who {
            Who::Ours(world_job) => self.pending(world_job).map(|p| (world_job.clone(), p)),
            _ => None,
        };
        let known_key = match &ours {
            Some((_, pending)) => Some(pending.key_row),
            None => match wire.owner.key_id.as_deref() {
                Some(key_id) => store::key_by_blackshard(&self.db(), connection_id, key_id)?.map(|k| k.id),
                None => None,
            },
        };
        if let (Some(key_row), Some(key_id)) = (known_key, wire.owner.key_id.as_deref()) {
            self.learn(connection_id, key_row, key_id, wire.owner.person_id.as_deref())?;
        }
        let db = self.db();
        let world = match &plan.who {
            Who::Ours(world_job) => self.pending(world_job).map(|p| p.world_id),
            Who::Person(person) => store::world_by_person(&db, connection_id, person)?,
            Who::Key(key_id) => store::key_by_blackshard(&db, connection_id, key_id)?.map(|k| k.world_id),
            Who::Profile => store::app_chats_world(&db, connection_id)?,
            Who::Engram(world) => Some(*world),
            Who::Nobody => None,
        };
        let Some(world_id) = world else {
            drop(db);
            if self.nowhere.first(connection_id, &wire.id) {
                self.note(
                    "job_nowhere",
                    &[
                        ("job", Field::Id(&wire.id)),
                        ("kind", Field::Word(plan.kind.as_str())),
                        ("owner", Field::Word(owner_word(&plan.who))),
                    ],
                );
            }
            return Ok(None);
        };
        if ours.is_none() && store::valid_keys(&db, world_id)? == 0 {
            drop(db);
            self.note("job_keyless", &[("job", Field::Id(&wire.id)), ("world", Field::Num(world_id))]);
            return Ok(None);
        }
        let id = match &ours {
            Some((world_job, _)) => {
                store::set_job_blackshard(&db, world_job, &wire.id)?;
                self.mark_matched(world_job);
                world_job.clone()
            }
            None => {
                let parent = match plan.parent.as_deref() {
                    Some(parent) => store::job_by_blackshard(&db, connection_id, parent)?.map(|j| j.id),
                    None => None,
                };
                let id = uuid::Uuid::new_v4().to_string();
                let helper = wire.helper.clone().unwrap_or_default();
                let title = wire.title();
                let inserted = store::insert_job(
                    &db,
                    &NewJob {
                        id: &id,
                        world_id,
                        connection_id,
                        blackshard_job_id: Some(&wire.id),
                        kind: plan.kind,
                        parent_job: parent.as_deref(),
                        run_id: helper.run_id.as_deref(),
                        helper_index: helper.index,
                        title: title.as_deref(),
                        conversation_id: engram.as_ref().map(|r| r.conversation_id),
                    },
                )?;
                if !inserted {
                    return store::job_by_blackshard(&db, connection_id, &wire.id);
                }
                id
            }
        };
        let (body, displaced) = self.embody(&db, world_id, &id)?;
        let job = store::job(&db, &id)?;
        drop(db);
        if body == Body::Agent {
            self.body_took(world_id, &id, displaced.as_deref());
        }
        if let Some(job) = job.as_ref().filter(|_| body == Body::Robot) {
            self.robot_started(job)?;
        }
        self.note(
            "job",
            &[
                ("job", Field::Id(&id)),
                ("kind", Field::Word(plan.kind.as_str())),
                ("world", Field::Num(world_id)),
                ("body", Field::Word(body.as_str())),
            ],
        );
        Ok(job)
    }
}

#[derive(Clone)]
pub struct Mcp {
    pub app: Arc<App>,
}

impl ServerHandler for Mcp {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(ServerCapabilities::builder().enable_tools().enable_tool_list_changed().build())
            .with_server_info(Implementation::new("engram-world", env!("CARGO_PKG_VERSION")))
    }

    async fn on_initialized(&self, context: NotificationContext<RoleServer>) {
        let Some(connection) = context
            .extensions
            .get::<axum::http::request::Parts>()
            .and_then(|p| p.extensions.get::<ConnectionId>())
            .copied()
        else {
            return;
        };
        self.app.listeners.add(connection.0, context.peer.clone());
        told(context.peer, Duration::from_millis(self.app.rules.mcp_notify_ms));
    }

    async fn list_tools(&self, _request: Option<PaginatedRequestParams>, context: RequestContext<RoleServer>) -> Result<ListToolsResult, ErrorData> {
        let lang = context
            .extensions
            .get::<axum::http::request::Parts>()
            .and_then(|p| p.extensions.get::<ConnectionId>())
            .map(|c| self.app.lang(c.0))
            .unwrap_or_default();
        let mut all = tools();
        all.extend(crate::living::tools(&self.app.rules, lang));
        all.push(crate::minigames::tool::tool(lang));
        Ok(ListToolsResult::with_all_items(all))
    }

    async fn call_tool(&self, request: CallToolRequestParams, context: RequestContext<RoleServer>) -> Result<CallToolResponse, ErrorData> {
        let Some(connection) = context
            .extensions
            .get::<axum::http::request::Parts>()
            .and_then(|p| p.extensions.get::<ConnectionId>())
            .copied()
        else {
            return Ok(failed(Code::McpUnauthorized, Lang::default()).into());
        };
        let args = Value::Object(request.arguments.clone().unwrap_or_default());
        let meta = request
            .meta
            .as_ref()
            .and_then(|m| serde_json::to_value(m).ok())
            .filter(|m| m.get(META_JOB).is_some())
            .or_else(|| serde_json::to_value(&context.meta).ok());
        let app = Arc::clone(&self.app);
        Ok(crate::app::off_worker(async move { app.call(connection.0, &request.name, args, meta).await })
            .await
            .into())
    }
}

pub fn bounded(value: &Value, chars: usize) -> Value {
    match value {
        Value::String(text) if text.chars().count() > chars => Value::String(format!("{}…", text.chars().take(chars).collect::<String>())),
        Value::Array(list) => Value::Array(list.iter().map(|v| bounded(v, chars)).collect()),
        Value::Object(map) => Value::Object(map.iter().map(|(k, v)| (k.clone(), bounded(v, chars))).collect()),
        other => other.clone(),
    }
}

#[cfg(test)]
mod bounded_tests {
    use serde_json::json;

    use super::bounded;

    #[test]
    fn an_approval_keeps_its_shape_but_long_values_are_cut() {
        let long = "x".repeat(5_000);
        let cut = bounded(&json!({ "command": "ls -la", "file_text": long, "list": [long.clone(), 3] }), 2_000);
        assert_eq!(cut["command"], "ls -la");
        assert_eq!(cut["file_text"].as_str().unwrap().chars().count(), 2_001);
        assert!(cut["file_text"].as_str().unwrap().ends_with('…'));
        assert_eq!(cut["list"][0].as_str().unwrap().chars().count(), 2_001);
        assert_eq!(cut["list"][1], 3);
    }
}
