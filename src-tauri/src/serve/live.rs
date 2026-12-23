#![allow(deprecated)]

use std::sync::Arc;
use std::time::Duration;

use rmcp::model::{CallToolResult, ContentBlock as Content, JsonObject, LoggingLevel, Tool, ToolAnnotations};
use serde_json::{json, Value};
use tauri::AppHandle;

use super::feed::Item;
use super::surface::{self, Access, Refusal};

pub const EVENTS: &str = "events";
pub const CHATS: &str = "chats_list";
pub const READ: &str = "chat_read";
pub const SEND: &str = "chat_send";
pub const APPROVALS: &str = "approvals_list";
pub const QUESTIONS: &str = "questions_list";
pub const ANSWER: &str = "question_answer";
pub const PROACTIVE: &str = "proactive_status";
pub const STOP: &str = "chat_stop";
pub const NAMES: [&str; 9] = [EVENTS, CHATS, READ, SEND, STOP, APPROVALS, QUESTIONS, ANSWER, PROACTIVE];

pub const BASE: &str = "blackshard://";
pub const CHAT_URI: &str = "blackshard://chat/";
pub const EVENTS_URI: &str = "blackshard://events";

fn schema(value: Value) -> Arc<JsonObject> {
    Arc::new(value.as_object().cloned().unwrap_or_default())
}

fn annotations(read_only: bool) -> ToolAnnotations {
    let mut a = ToolAnnotations::new();
    a.read_only_hint = Some(read_only);
    a.destructive_hint = Some(false);
    a.open_world_hint = Some(false);
    a
}

pub fn tools() -> Vec<Tool> {
    let page = |extra: Value| {
        let mut base = json!({ "offset": { "type": "integer", "description": crate::tools::pages::OFFSET }, "limit": { "type": "integer", "description": format!("How many, 1 to {}.", surface::MAX_LIST) } });
        if let (Value::Object(b), Value::Object(e)) = (&mut base, extra) {
            b.extend(e);
        }
        base
    };
    vec![
        Tool::new(
            EVENTS,
            crate::t!("ai.mcp.live.events"),
            schema(json!({ "type": "object", "properties": {
                "after": { "type": "string", "description": "The next_cursor of the previous call; leave out to start from the oldest kept event." },
                "limit": { "type": "integer", "description": format!("How many events, 1 to {}. Default {}.", super::feed::MAX_PAGE, surface::PAGE) },
                "kinds": { "type": "array", "items": { "type": "string" }, "description": "Only these kinds or families, e.g. turn, tool, text, helper, trigger, proactive, shell, approval, question, resource, chat." },
                "conversation": { "type": "string", "description": "Only events of this conversation id." },
                "wait": { "type": "integer", "description": format!("Seconds to wait for a new event when there is none yet, 0 to {}. Default 0.", surface::MAX_WAIT) }
            } })),
        )
        .with_title(crate::t!("core.serve.live.events"))
        .with_annotations(annotations(true)),
        Tool::new(
            CHATS,
            crate::t!("ai.mcp.live.chats"),
            schema(json!({ "type": "object", "properties": page(json!({
                "tab": { "type": "string", "enum": ["own", "out", "in", "all"], "description": "own: your own chats; out: conversations you started with other people's Specters; in: other people talking to your Specters (read-only); all. Default own." },
                "query": { "type": "string", "description": "Words in the title, the last message or the person." }
            })) })),
        )
        .with_title(crate::t!("core.serve.live.chats"))
        .with_annotations(annotations(true)),
        Tool::new(
            READ,
            crate::t!("ai.mcp.live.read"),
            schema(json!({ "type": "object", "properties": page(json!({
                "conversation": { "type": "string" },
                "after_seq": { "type": "integer", "description": "Messages after this seq, oldest first (next_after_seq of the previous call)." },
                "before_seq": { "type": "integer", "description": "Messages before this seq, newest first (next_before_seq of the previous call). Leave both out for the newest messages." }
            })), "required": ["conversation"] })),
        )
        .with_title(crate::t!("core.serve.live.read"))
        .with_annotations(annotations(true)),
        Tool::new(
            SEND,
            crate::t!("ai.mcp.live.send"),
            schema(json!({ "type": "object", "properties": {
                "text": { "type": "string", "description": "The message, as the person would write it in the app." },
                "conversation": { "type": "string", "description": "The conversation to write in; leave out to start a new one." },
                "wait": { "type": "integer", "description": format!("Seconds to wait for the answer, 0 to {0}. Default {0}; 0 returns at once and the answer comes in the events.", surface::MAX_WAIT) }
            }, "required": ["text"] })),
        )
        .with_title(crate::t!("core.serve.live.send"))
        .with_annotations(annotations(false)),
        Tool::new(STOP, crate::t!("ai.mcp.live.stop"), schema(json!({ "type": "object", "properties": { "conversation": { "type": "string" } }, "required": ["conversation"] })))
            .with_title(crate::t!("core.serve.live.stop"))
            .with_annotations(annotations(false)),
        Tool::new(APPROVALS, crate::t!("ai.mcp.live.approvals"), schema(json!({ "type": "object", "properties": page(json!({})) })))
            .with_title(crate::t!("core.serve.live.approvals"))
            .with_annotations(annotations(true)),
        Tool::new(QUESTIONS, crate::t!("ai.mcp.live.questions"), schema(json!({ "type": "object", "properties": page(json!({})) })))
            .with_title(crate::t!("core.serve.live.questions"))
            .with_annotations(annotations(true)),
        Tool::new(
            ANSWER,
            crate::t!("ai.mcp.live.answer"),
            schema(json!({ "type": "object", "properties": {
                "id": { "type": "string", "description": "The question's id from questions_list or a question.asked event." },
                "answers": { "type": "array", "description": "One answer per question, in order.", "items": { "type": "object", "properties": {
                    "choices": { "type": "array", "items": { "type": "string" }, "description": "Labels of the chosen options." },
                    "other": { "type": "string", "description": "An answer in the person's own words instead." }
                } } }
            }, "required": ["id", "answers"] })),
        )
        .with_title(crate::t!("core.serve.live.answer"))
        .with_annotations(annotations(false)),
        Tool::new(PROACTIVE, crate::t!("ai.mcp.live.proactive"), schema(json!({ "type": "object", "properties": page(json!({})) })))
            .with_title(crate::t!("core.serve.live.proactive"))
            .with_annotations(annotations(true)),
    ]
}

fn ok(value: Value) -> CallToolResult {
    CallToolResult::success(vec![Content::text(value.to_string())])
}

fn refused(r: Refusal) -> CallToolResult {
    CallToolResult::error(vec![Content::text(json!({ "error": r.code, "message": r.message }).to_string())])
}

pub fn level_of(item: &Item) -> LoggingLevel {
    let failed = item.data.get("status").and_then(Value::as_str).is_some_and(|s| s == "error");
    match item.kind.as_str() {
        "trigger.failed" => LoggingLevel::Error,
        "turn.finished" | "helper.finished" | "tool.finished" if failed => LoggingLevel::Error,
        "approval.waiting" | "question.asked" => LoggingLevel::Notice,
        "text.delta" | "shell.output" | "tool.progress" | "helper.step" | "proactive.step" => LoggingLevel::Debug,
        _ => LoggingLevel::Info,
    }
}

pub fn rank(level: LoggingLevel) -> u8 {
    match level {
        LoggingLevel::Debug => 0,
        LoggingLevel::Info => 1,
        LoggingLevel::Notice => 2,
        LoggingLevel::Warning => 3,
        LoggingLevel::Error => 4,
        LoggingLevel::Critical => 5,
        LoggingLevel::Alert => 6,
        LoggingLevel::Emergency => 7,
    }
}

pub fn uris_of(item: &Item) -> Vec<String> {
    let mut out = vec![EVENTS_URI.to_string()];
    let id = item.data.get("id").and_then(Value::as_str).filter(|s| !s.is_empty());
    if item.kind == "resource.changed" {
        let resource = item.data.get("resource").and_then(Value::as_str).unwrap_or("");
        match resource {
            "chat" => out.extend(id.map(|i| format!("{CHAT_URI}{i}"))),
            "chats" => {
                out.push(format!("{BASE}chats"));
                out.extend(id.map(|i| format!("{CHAT_URI}{i}")));
            }
            "artifacts" => {
                out.push(format!("{BASE}artifacts"));
                out.extend(id.map(|i| format!("{}{i}", super::mcp::ARTIFACT_URI)));
            }
            "drawings" => {
                out.push(format!("{BASE}drawings"));
                out.extend(id.map(|i| format!("{}{i}", super::mcp::DRAWING_URI)));
            }
            "songs" => {
                out.push(format!("{BASE}songs"));
                out.extend(id.map(|i| format!("{}{i}", super::mcp::SONG_URI)));
            }
            other if surface::KINDS.contains(&other) => out.push(format!("{BASE}{other}")),
            _ => {}
        }
    }
    out
}

pub fn changes_list(item: &Item) -> bool {
    item.kind == "resource.changed" && item.data.get("resource").and_then(Value::as_str).is_some_and(|r| ["archive", "artifacts", "drawings", "songs", "chats"].contains(&r))
}

pub fn summary(item: &Item) -> String {
    item.summary()
}

pub struct Forward<'a> {
    pub send: &'a (dyn Fn(&Item, f64) + Send + Sync),
}

pub async fn call<R: tauri::Runtime>(app: &AppHandle<R>, access: &Access, name: &str, args: &Value, forward: &Forward<'_>, slots: &Arc<super::slots::Slots>) -> CallToolResult {
    match name {
        EVENTS => {
            let after = surface::cursor_of(args);
            let limit = args.get("limit").and_then(Value::as_u64).unwrap_or(surface::PAGE).clamp(1, super::feed::MAX_PAGE as u64) as usize;
            let kinds = surface::list_of(args, "kinds");
            let conversation = args.get("conversation").and_then(Value::as_str).map(str::to_string);
            let wait = Duration::from_secs(args.get("wait").and_then(Value::as_u64).unwrap_or(0).min(surface::MAX_WAIT));
            let visible = access.filter();
            let wanted = move |item: &Item| item.wanted(&kinds, conversation.as_deref()) && visible(item);
            let page = super::feed::of(access.profile()).wait(after, limit, &wanted, wait).await;
            for (i, item) in page.events.iter().enumerate() {
                (forward.send)(item, (i + 1) as f64);
            }
            ok(surface::page_json(&page))
        }
        CHATS => surface::chats(access, args).map(ok).unwrap_or_else(refused),
        READ => {
            let Some(id) = args.get("conversation").and_then(Value::as_str) else { return refused(Refusal { status: 400, code: "missing_conversation", message: crate::t!("core.serve.surface.conversation_missing") }) };
            let mut args = args.clone();
            if args.get("after_seq").is_none() && args.get("before_seq").is_none() {
                args["before_seq"] = json!(i64::MAX);
            }
            surface::messages(app, access, id, &args).map(ok).unwrap_or_else(refused)
        }
        SEND => {
            let text = args.get("text").and_then(Value::as_str).unwrap_or("");
            let conversation = args.get("conversation").and_then(Value::as_str).filter(|s| !s.trim().is_empty());
            let wait = Duration::from_secs(args.get("wait").and_then(Value::as_u64).unwrap_or(surface::MAX_WAIT).min(surface::MAX_WAIT));
            let mut rx = super::feed::of(access.profile()).subscribe();
            let sent = match surface::send(app, access, conversation, text, slots).await {
                Ok(s) => s,
                Err(r) => return refused(r),
            };
            let mut out = surface::sent_json(&sent);
            if wait.is_zero() {
                out["note"] = json!(crate::t!("ai.mcp.live.sent_note"));
                return ok(out);
            }
            let mut step = 0.0;
            let reply = surface::finished(access, &sent.conversation, &sent.assistant.id, &mut rx, wait, |item| {
                step += 1.0;
                (forward.send)(item, step);
            })
            .await;
            out["reply"] = reply.as_ref().map(surface::reply_json).unwrap_or(Value::Null);
            out["done"] = json!(reply.is_some());
            if reply.is_none() {
                out["note"] = json!(crate::t!("ai.mcp.live.still_working"));
            }
            ok(out)
        }
        STOP => {
            let id = args.get("conversation").and_then(Value::as_str).unwrap_or("");
            surface::stop(app, access, id).map(ok).unwrap_or_else(refused)
        }
        APPROVALS => surface::approvals(app, access, args).map(ok).unwrap_or_else(refused),
        QUESTIONS => surface::questions(app, access, args).map(ok).unwrap_or_else(refused),
        ANSWER => {
            let id = args.get("id").and_then(Value::as_str).unwrap_or("");
            surface::answer(app, access, id, args).map(ok).unwrap_or_else(refused)
        }
        PROACTIVE => surface::proactive(access, args).map(ok).unwrap_or_else(refused),
        _ => refused(Refusal { status: 404, code: "unknown_tool", message: crate::t!("core.serve.unknown_tool", name = name) }),
    }
}

pub fn split_uri(uri: &str) -> (&str, Value) {
    let (path, query) = uri.split_once('?').unwrap_or((uri, ""));
    let args: serde_json::Map<String, Value> = url::form_urlencoded::parse(query.as_bytes()).map(|(k, v)| (k.into_owned(), Value::String(v.into_owned()))).collect();
    (path, Value::Object(args))
}
