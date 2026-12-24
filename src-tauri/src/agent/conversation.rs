use std::sync::Arc;

use rmcp::model::{CallToolResult, ContentBlock as Content, JsonObject, Tool, ToolAnnotations};
use serde_json::{json, Value};
use tauri::Manager;

use super::Caller;
use crate::state::AppState;
use crate::tools::question::{Choice, Item, Question};

pub const ASK: &str = "ask_user";
pub const SILENT: &str = "stay_silent";
pub const PROACTIVE: &str = "proactive_update";
pub const REACH: &str = "reach_out";
pub const SENT: &str = "reach_out_list";
pub const REACH_LANE: &str = "proactive";
const MAX_OPTIONS: usize = crate::rules::LOCAL.question_options as usize;
const MAX_QUESTIONS: usize = crate::rules::LOCAL.questions_at_once as usize;

fn schema(value: Value) -> Arc<JsonObject> {
    Arc::new(value.as_object().cloned().unwrap_or_default())
}

fn annotations() -> ToolAnnotations {
    let mut a = ToolAnnotations::new();
    a.read_only_hint = Some(true);
    a.destructive_hint = Some(false);
    a.open_world_hint = Some(false);
    a
}

pub fn tools() -> Vec<Tool> {
    vec![
        Tool::new(
            ASK,
            "Asks the person you are talking with one to five questions, each with two to five fixed choices, and waits for their answers. Use it only when an answer is one of a few clear options, such as choosing between alternatives you can name, picking a day or time, or telling you which one they meant; not in ordinary conversation or for open questions. The person can always write their own answer instead: an \"other\" choice is added for them, so don't add one. For a single-choice question you can give an option a preview (Markdown) to show next to it, such as a draft or a layout to compare.",
            schema(json!({ "type": "object", "properties": {
                "questions": { "type": "array", "minItems": 1, "maxItems": MAX_QUESTIONS, "items": { "type": "object", "properties": {
                    "question": { "type": "string", "description": "The question, as you would ask it." },
                    "header": { "type": "string", "description": "A very short label for the question, a word or two, shown on its tab." },
                    "options": { "type": "array", "minItems": 2, "maxItems": MAX_OPTIONS, "items": { "type": "object", "properties": {
                        "label": { "type": "string", "description": "The choice in a few words." },
                        "description": { "type": "string", "description": "Optional: what choosing it means." },
                        "preview": { "type": "string", "description": "Optional, single-choice questions only: Markdown shown beside the options when this one is focused." }
                    }, "required": ["label"] } },
                    "multi_select": { "type": "boolean", "description": "Let them pick more than one. Default false." }
                }, "required": ["question", "options"] } }
            }, "required": ["questions"] })),
        )
        .with_title(crate::t!("core.conversation.tools.ask"))
        .with_annotations(annotations()),
        Tool::new(
            SILENT,
            "Doesn't answer the last message at all: no reply is sent, as when a person chooses to say nothing. Whether and when to do this is yours to decide as yourself, the way you would really respond to this person and this message. It also ends a moment you set aside to reach out when there is nothing you want to say. After calling it, write nothing more this turn.",
            schema(json!({ "type": "object", "properties": {
                "reason": { "type": "string", "description": "In one sentence, why you say nothing. A private note for the person who set you up; nobody you are talking to receives it." }
            }, "required": ["reason"] })),
        )
        .with_title(crate::t!("core.conversation.tools.silent"))
        .with_annotations(annotations()),
        Tool::new(
            REACH,
            "Sends a message to the person on your own: in a moment you set aside to think of them, or whenever something you are doing (a task, a trigger, a watch, a helper's work) is worth telling them about right away. The text is delivered exactly as you write it, as your message, in your conversation with that person, and they get a notification. In a conversation you are already having with them, just answer instead.",
            schema(json!({ "type": "object", "properties": {
                "message": { "type": "string", "description": "The message, exactly as they will read it." }
            }, "required": ["message"] })),
        )
        .with_title(crate::t!("core.conversation.tools.reach"))
        .with_annotations({
            let mut a = annotations();
            a.read_only_hint = Some(false);
            a
        }),
        Tool::new(
            SENT,
            "Lists the messages you sent on your own (with reach_out or when you wrote first), newest first: when, in which conversation, to whom and what you wrote, so you know what you already told them.",
            schema(json!({ "type": "object", "properties": {
                "from": { "type": "string", "description": "Only from this day on (YYYY-MM-DD)." },
                "to": { "type": "string", "description": "Only up to this day (YYYY-MM-DD)." },
                "limit": { "type": "integer", "description": "How many, 1 to 50. Default 20." },
                "offset": { "type": "integer", "description": crate::tools::pages::OFFSET }
            } })),
        )
        .with_title(crate::t!("core.conversation.tools.sent"))
        .with_annotations(annotations()),
        Tool::new(
            PROACTIVE,
            "Changes whether and how often you write to the person on your own, when they ask for it: more or less often, not at certain hours, or only when they write first. Fields you leave out stay as they are.",
            schema(json!({ "type": "object", "properties": {
                "enabled": { "type": "boolean", "description": "false: write only when they write to you." },
                "every": { "type": "integer", "minimum": 1, "maximum": crate::agent::proactive::MAX_EVERY, "description": "How many units pass between the times you think it over; with unit, for example 3 and hour for every 3 hours." },
                "unit": { "type": "string", "enum": ["minute", "hour", "day", "week", "month"], "description": "The unit of every." },
                "quiet_from": { "type": "integer", "description": "Hour 0-23 when quiet hours begin." },
                "quiet_to": { "type": "integer", "description": "Hour 0-23 when quiet hours end." }
            } })),
        )
        .with_title(crate::t!("core.conversation.tools.proactive"))
        .with_annotations({
            let mut a = annotations();
            a.read_only_hint = Some(false);
            a
        }),
    ]
}

pub fn allowed(caller: &Caller, name: &str) -> bool {
    match name {
        SENT => true,
        ASK => match caller {
            Caller::Chat(_) => true,
            Caller::Api(cell) => cell.asks(),
            _ => false,
        },
        SILENT => true,
        PROACTIVE => !matches!(caller, Caller::Agent(..)),
        REACH => true,
        _ => false,
    }
}

fn fail(message: impl Into<String>) -> CallToolResult {
    CallToolResult::error(vec![Content::text(message.into())])
}

fn flat(value: Option<&Value>) -> String {
    value.and_then(Value::as_str).unwrap_or("").split_whitespace().collect::<Vec<_>>().join(" ")
}

fn item_of(raw: &Value) -> Result<Item, String> {
    let question = flat(raw.get("question"));
    if question.is_empty() {
        return Err("Each question needs its question text.".into());
    }
    let multi_select = raw.get("multi_select").and_then(Value::as_bool).unwrap_or(false);
    let mut options: Vec<Choice> = Vec::new();
    for option in raw.get("options").and_then(Value::as_array).cloned().unwrap_or_default() {
        let label = if option.is_string() { flat(Some(&option)) } else { flat(option.get("label")) };
        if label.is_empty() || options.iter().any(|o| o.label.eq_ignore_ascii_case(&label)) {
            continue;
        }
        let description = option.get("description").and_then(Value::as_str).map(|d| d.trim().to_string()).filter(|d| !d.is_empty());
        let preview = option.get("preview").and_then(Value::as_str).map(|p| p.trim().to_string()).filter(|p| !p.is_empty() && !multi_select);
        options.push(Choice { label, description, preview });
    }
    if options.len() < 2 || options.len() > MAX_OPTIONS {
        return Err(format!("Each question needs 2 to {MAX_OPTIONS} distinct choices; for an open question, ask in your own words instead."));
    }
    let header = Some(flat(raw.get("header"))).filter(|h| !h.is_empty());
    Ok(Item { question, header, options, multi_select })
}

fn question_of(session: &str, args: &Value) -> Result<Question, String> {
    let raw: Vec<Value> = match args.get("questions").and_then(Value::as_array) {
        Some(list) => list.clone(),
        None if args.get("question").is_some() => vec![args.clone()],
        None => Vec::new(),
    };
    if raw.is_empty() || raw.len() > MAX_QUESTIONS {
        return Err(format!("questions needs 1 to {MAX_QUESTIONS} questions."));
    }
    let questions = raw.iter().map(item_of).collect::<Result<Vec<_>, _>>()?;
    Ok(Question { id: crate::chat::store::new_id(), session_id: session.to_string(), questions, created_at: crate::commands::now_ms(), status: "pending" })
}

pub async fn call<R: tauri::Runtime>(ctx: &super::tools::Ctx<'_, R>, name: &str, args: &Value) -> CallToolResult {
    match name {
        SILENT => CallToolResult::success(vec![Content::text("You stay silent: no reply is sent. End your turn now without writing anything.")]),
        REACH => {
            let message = args.get("message").and_then(Value::as_str).unwrap_or("").trim();
            if message.is_empty() {
                return fail("message is required.");
            }
            if matches!(ctx.caller, Caller::Agent(_, lane) if lane == REACH_LANE) {
                return CallToolResult::success(vec![Content::text("Sent. End your turn now without writing anything else.")]);
            }
            let Some(app) = ctx.app else { return fail("Messages can only be sent from the app.") };
            if let Some(session) = ctx.caller.session() {
                if let Some(done) = match crate::alerts::wry(app) { Some(wry) => crate::collective::incoming::extra(wry, ctx.data, session, message).await, None => None } {
                    return match done {
                        Ok(()) => CallToolResult::success(vec![Content::text(crate::t!("ai.chat.collective_extra_sent"))]),
                        Err(e) => fail(e.to_string()),
                    };
                }
            }
            let person = ctx.data.conn().ok().and_then(|c| ctx.caller.viewer(&c).ok()).and_then(|v| v.speaker);
            let bound = ctx.data.conn().ok().and_then(|c| crate::agent::person::of_caller(&c, ctx.caller).ok().flatten());
            match crate::agent::proactive::reach(app, ctx.data, person.as_deref(), bound.as_deref(), message).await {
                Ok(conversation) => {
                    let note = if matches!(ctx.caller, Caller::Api(_) | Caller::Mcp(_)) {
                        "Delivered to them in BlackShard as your message, with a notification. Your reply here is still read: answer what was asked and say in a few words that you sent it."
                    } else {
                        "Delivered to them as your message, with a notification. Don't repeat it in your reply."
                    };
                    CallToolResult::success(vec![Content::text(json!({ "sent": true, "conversation": conversation, "note": note }).to_string())])
                }
                Err(e) => fail(e.to_string()),
            }
        }
        SENT => {
            let viewer = match ctx.data.conn().map_err(|e| e.to_string()).and_then(|c| ctx.caller.viewer(&c).map_err(|e| e.to_string())) {
                Ok(v) => v,
                Err(e) => return fail(e),
            };
            let day = |k: &str, end: bool| args.get(k).and_then(Value::as_str).and_then(crate::chat::day_bounds).map(|(a, b)| if end { b } else { a });
            let limit = args.get("limit").and_then(Value::as_u64).unwrap_or(20).clamp(1, 50) as usize;
            let skip = crate::tools::pages::offset(args);
            match ctx.data.conn().map_err(|e| e.to_string()).and_then(|c| crate::agent::proactive::sent(&c, &viewer, day("from", false), day("to", true), skip + limit + 1).map_err(|e| e.to_string())) {
                Ok(list) if list.len() <= skip => CallToolResult::success(vec![Content::text("You haven't sent anyone a message on your own in this period.")]),
                Ok(list) => {
                    let (page, next) = crate::tools::pages::slice(list, skip, limit);
                    CallToolResult::success(vec![Content::text(json!({ "count": page.len(), "messages": page, "next_offset": next }).to_string())])
                }
                Err(e) => fail(e),
            }
        }
        PROACTIVE => {
            let Ok(stored) = crate::agent::proactive::load(ctx.data) else { return fail("The setting can't be read right now.") };
            let mut settings = stored.settings;
            if let Some(on) = args.get("enabled").and_then(Value::as_bool) {
                settings.enabled = on;
            }
            if let Some(n) = args.get("every").and_then(Value::as_u64) {
                settings.every = n.min(u32::MAX as u64) as u32;
            }
            if let Some(raw) = args.get("unit").and_then(Value::as_str) {
                match crate::agent::proactive::Unit::parse(raw) {
                    Some(unit) => settings.unit = unit,
                    None => return fail("unit must be one of minute, hour, day, week, month."),
                }
            }
            if let Some(h) = args.get("quiet_from").and_then(Value::as_u64) {
                settings.quiet_from = h as u32;
            }
            if let Some(h) = args.get("quiet_to").and_then(Value::as_u64) {
                settings.quiet_to = h as u32;
            }
            match crate::agent::proactive::save(ctx.data, settings, crate::commands::now_ms()) {
                Ok(saved) => {
                    if let Some(app) = ctx.app {
                        crate::alerts::emit_for(app, &ctx.data.profile_id, crate::agent::proactive::CHANGED_EVENT, ());
                    }
                    CallToolResult::success(vec![Content::text(json!({ "enabled": saved.settings.enabled, "every": saved.settings.every, "unit": saved.settings.unit.key(), "quiet_hours": format!("{:02}:00-{:02}:00", saved.settings.quiet_from, saved.settings.quiet_to) }).to_string())])
                }
                Err(e) => fail(format!("{e} every must be 1-{}; hours 0-23.", crate::agent::proactive::MAX_EVERY)),
            }
        }
        ASK => {
            let session = match ctx.caller {
                Caller::Chat(session) => Some(session.clone()),
                Caller::Api(cell) if cell.asks() => cell.work(),
                _ => None,
            };
            let (Some(app), Some(session)) = (ctx.app, session) else { return fail("You can only ask with choices in a conversation in the app; ask in your own words.") };
            let question = match question_of(&session, args) {
                Ok(q) => q,
                Err(e) => return fail(e),
            };
            let state = app.state::<AppState>();
            let cancel = crate::tools::running::token_for(ctx.caller);
            let asked: Vec<String> = question.questions.iter().map(|q| q.question.clone()).collect();
            let Ok(hub) = state.tools_for(&ctx.data.profile_id) else { return fail("The profile is locked.") };
            match hub.questions().ask(app, question, cancel).await {
                Some(answer) => {
                    let answers: Vec<Value> = asked
                        .iter()
                        .zip(answer.answers.iter())
                        .map(|(q, r)| {
                            let mut said = r.choices.clone();
                            if let Some(other) = &r.other {
                                said.push(other.clone());
                            }
                            json!({ "question": q, "choices": r.choices, "other": r.other, "answer": said.join(", ") })
                        })
                        .collect();
                    CallToolResult::success(vec![Content::text(json!({ "answers": answers }).to_string())])
                }
                None => fail("The person didn't answer; the turn was stopped."),
            }
        }
        _ => fail(format!("Unknown tool: {name}")),
    }
}

pub fn is_silence(name: &str) -> bool {
    name.rsplit("__").next() == Some(SILENT)
}
