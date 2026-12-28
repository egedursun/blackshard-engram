use std::collections::HashMap;
use std::time::{Duration, Instant};

use base64::Engine as _;
use futures_util::StreamExt;
use serde_json::{json, Value};
use tokio_util::sync::CancellationToken;

use super::{error_message, ApiModel, Endpoint};
use crate::chat::engine::{Issue, TurnEvent, TurnInput, TurnOutcome};

const MAX_OUTPUT_TOKENS: u32 = crate::rules::LOCAL.api_max_output_tokens as u32;
const MAX_PENDING_BYTES: usize = crate::rules::LOCAL.api_pending_mb as usize * 1024 * 1024;
pub const RETRY_WAITS: [u64; 3] = [crate::rules::LOCAL.api_retry_first_seconds as u64, crate::rules::LOCAL.api_retry_second_seconds as u64, crate::rules::LOCAL.api_retry_third_seconds as u64];

pub fn transient(status: u16) -> bool {
    matches!(status, 408 | 429 | 500 | 502 | 503 | 504 | 529)
}

fn log_failure(model: &str, status: Option<u16>, attempt: usize, message: &str) {
    let status = status.map(|s| s.to_string()).unwrap_or_else(|| "-".into());
    crate::logs::line("model_call_failed", &[("model", model.into()), ("status", status.into()), ("attempt", (attempt + 1).into()), ("attempts", (RETRY_WAITS.len() + 1).into()), ("error_chars", message.trim().chars().count().into())]);
}

const EFFORT_ORDER: [&str; 7] = ["none", "minimal", "low", "medium", "high", "xhigh", "max"];

pub fn map_effort(requested: &str, supported: &[String]) -> Option<String> {
    let standard: Vec<String> = supported.iter().filter(|s| crate::chat::EFFORTS.contains(&s.as_str())).cloned().collect();
    let supported: &[String] = if standard.is_empty() { supported } else { &standard };
    if supported.is_empty() {
        return None;
    }
    if supported.iter().any(|s| s == requested) {
        return Some(requested.to_string());
    }
    let rank = |e: &str| EFFORT_ORDER.iter().position(|x| *x == e).unwrap_or(3);
    let want = rank(requested);
    supported.iter().filter(|s| rank(s) <= want).max_by_key(|s| rank(s)).or_else(|| supported.iter().min_by_key(|s| rank(s))).cloned()
}

fn friendly(status: u16, message: &str) -> (String, Option<Issue>) {
    let lower = message.to_lowercase();
    if status == 401 || lower.contains("invalid api key") || lower.contains("incorrect api key") || lower.contains("unauthorized") || lower.contains("authentication") {
        return (crate::t!("core.chat.api.key_rejected", detail = message.trim()), Some(Issue::Connection));
    }
    if status == 402 || lower.contains("insufficient") || lower.contains("credit") || lower.contains("balance") {
        return (crate::t!("core.chat.api.no_balance", detail = message.trim()), None);
    }
    if status == 429 || lower.contains("rate limit") {
        return (crate::t!("core.chat.api.rate_limit", detail = message.trim()), Some(Issue::Limit));
    }
    if status == 404 || lower.contains("model not found") || lower.contains("no endpoints found") || lower.contains("does not exist") || lower.contains("is not allowed for virtual key") {
        return (crate::t!("core.chat.api.model_not_found", detail = message.trim()), Some(Issue::Model));
    }
    if lower.contains("tool") && (lower.contains("not support") || lower.contains("unsupported")) {
        return (crate::t!("core.chat.api.no_tools"), Some(Issue::Model));
    }
    if lower.contains("connection refused") || lower.contains("error sending request") || lower.contains("dial tcp") {
        return (crate::t!("core.chat.api.unreachable", detail = message.trim()), Some(Issue::Connection));
    }
    (message.trim().to_string(), None)
}

#[derive(Debug, Clone, Default)]
pub struct TurnOptions {
    pub max_output_tokens: Option<u32>,
    pub sampling: serde_json::Map<String, Value>,
}

#[derive(Clone)]
pub struct TurnSpec {
    pub endpoint: Endpoint,
    pub model: String,
    pub model_info: Option<ApiModel>,
    pub effort: String,
    pub system_prompt: String,
    pub history: Vec<(String, String)>,
    pub input: TurnInput,
    pub reminder: String,
    pub tools: std::sync::Arc<crate::tools::Toolbox>,
    pub max_turns: u32,
    pub context_tokens: u32,
    pub options: TurnOptions,
}

struct ToolCall {
    id: String,
    name: String,
    arguments: String,
    announced: bool,
}

fn image_part(bytes: &[u8], mime: &str) -> Value {
    json!({ "type": "image_url", "image_url": { "url": format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)) } })
}

fn measure(messages: &[Value], count: impl Fn(&str) -> usize) -> usize {
    messages
        .iter()
        .map(|m| match m.get("content") {
            Some(Value::String(s)) => count(s),
            Some(Value::Array(parts)) => parts.iter().map(|p| if p.get("type").and_then(Value::as_str) == Some("image_url") { 1200 } else { p.get("text").and_then(Value::as_str).map(&count).unwrap_or(0) }).sum(),
            _ => 0,
        } + m.get("tool_calls").map(|t| count(&t.to_string())).unwrap_or(0))
        .sum()
}

fn estimate(messages: &[Value]) -> usize {
    measure(messages, |s| s.len() / 3)
}

fn role(m: &Value) -> &str {
    m.get("role").and_then(Value::as_str).unwrap_or_default()
}

fn fit(messages: &mut Vec<Value>, budget: usize, prompt_index: &mut usize, pinned: usize, pages: Option<&std::path::Path>) {
    if estimate(messages) <= budget {
        return;
    }
    let last_step = messages.iter().rposition(|m| role(m) == "assistant" && m.get("tool_calls").is_some()).unwrap_or(messages.len());
    for i in (*prompt_index + 1)..last_step.min(messages.len()) {
        if estimate(messages) <= budget {
            return;
        }
        match role(&messages[i]) {
            "tool" if messages[i].get("content").and_then(Value::as_str).map(|c| c.len() > 200).unwrap_or(false) => {
                messages[i]["content"] = json!(crate::t!("ai.chat.api.old_result_trimmed"));
            }
            "user" if messages[i].get("content").map(Value::is_array).unwrap_or(false) => {
                messages[i]["content"] = json!(crate::t!("ai.chat.api.old_photos_removed"));
            }
            _ => {}
        }
    }
    let keep = 1 + pinned;
    while estimate(messages) > budget && *prompt_index > keep {
        messages.remove(keep);
        *prompt_index -= 1;
    }
    for i in (*prompt_index + 1)..messages.len() {
        if estimate(messages) <= budget {
            return;
        }
        if role(&messages[i]) == "tool" {
            if let Some(content) = messages[i].get("content").and_then(Value::as_str).map(str::to_string) {
                let over = estimate(messages).saturating_sub(budget);
                let room = (content.len() / 3).saturating_sub(over).max(1_000);
                let Some(pages) = pages else { continue };
                let paged = crate::tools::pages::first_page(&content, room, pages);
                if paged.len() < content.len() {
                    messages[i]["content"] = json!(paged);
                }
            }
        }
    }
}

struct Step {
    text: String,
    calls: HashMap<usize, ToolCall>,
    error: Option<String>,
    retryable: bool,
    finished: bool,
    cut: bool,
    reason: String,
    input_tokens: u64,
    cached_tokens: u64,
    output_tokens: u64,
}

fn take_lines(buffer: &mut Vec<u8>) -> Vec<String> {
    let mut lines = Vec::new();
    while let Some(pos) = buffer.iter().position(|b| *b == b'\n') {
        let raw: Vec<u8> = buffer.drain(..=pos).collect();
        lines.push(String::from_utf8_lossy(&raw[..raw.len() - 1]).trim_end_matches('\r').to_string());
    }
    lines
}

impl Step {
    fn handle(&mut self, line: &str, on_event: &mut dyn FnMut(TurnEvent)) -> bool {
        let Some(data) = line.strip_prefix("data:").map(str::trim) else { return false };
        if data == "[DONE]" {
            self.finished = true;
            return true;
        }
        let Ok(event) = serde_json::from_str::<Value>(data) else { return false };
        if let Some(message) = error_message(&event).filter(|_| event.get("error").is_some()) {
            self.error = Some(message);
            self.retryable = true;
            return true;
        }
        if let Some(usage) = event.get("usage").filter(|u| !u.is_null()) {
            self.input_tokens += usage.get("prompt_tokens").and_then(Value::as_u64).unwrap_or(0);
            self.cached_tokens += usage.pointer("/prompt_tokens_details/cached_tokens").and_then(Value::as_u64).unwrap_or(0);
            self.output_tokens += usage.get("completion_tokens").and_then(Value::as_u64).unwrap_or(0);
        }
        if let Some(reason) = event.pointer("/choices/0/finish_reason").filter(|f| !f.is_null()) {
            self.finished = true;
            let native = event.pointer("/choices/0/native_finish_reason").and_then(Value::as_str).filter(|n| !n.is_empty());
            self.reason = match (reason.as_str(), native) {
                (Some(r), Some(n)) if r != n => format!("{r} / {n}"),
                (Some(r), _) => r.to_string(),
                (None, Some(n)) => n.to_string(),
                (None, None) => reason.to_string(),
            };
            if reason.as_str() == Some("length") {
                self.cut = true;
            }
        }
        let Some(delta) = event.pointer("/choices/0/delta") else { return false };
        if let Some(piece) = delta.get("content").and_then(Value::as_str) {
            if !piece.is_empty() {
                self.text.push_str(piece);
                on_event(TurnEvent::TextDelta(piece.to_string()));
            }
        }
        for call in delta.get("tool_calls").and_then(Value::as_array).cloned().unwrap_or_default() {
            let index = call.get("index").and_then(Value::as_u64).unwrap_or(0) as usize;
            let entry = self.calls.entry(index).or_insert_with(|| ToolCall { id: String::new(), name: String::new(), arguments: String::new(), announced: false });
            if let Some(id) = call.get("id").and_then(Value::as_str).filter(|s| !s.is_empty()) {
                entry.id = id.to_string();
            }
            if let Some(name) = call.pointer("/function/name").and_then(Value::as_str) {
                entry.name.push_str(name);
            }
            let args = call.pointer("/function/arguments").and_then(Value::as_str).unwrap_or("");
            entry.arguments.push_str(args);
            if !entry.announced && !entry.id.is_empty() && !entry.name.is_empty() {
                entry.announced = true;
                on_event(TurnEvent::ToolStart { id: entry.id.clone(), name: entry.name.clone() });
                if !entry.arguments.is_empty() {
                    on_event(TurnEvent::ToolInput { id: entry.id.clone(), delta: entry.arguments.clone() });
                }
            } else if entry.announced && !args.is_empty() {
                on_event(TurnEvent::ToolInput { id: entry.id.clone(), delta: args.to_string() });
            }
        }
        false
    }
}

async fn invoke_tool(tools: &crate::tools::Toolbox, name: &str, arguments: &str) -> (String, bool, Vec<(Vec<u8>, String)>) {
    let parsed: Value = match serde_json::from_str(if arguments.trim().is_empty() { "{}" } else { arguments }) {
        Ok(v) => v,
        Err(e) => return (format!("Tool arguments are not valid JSON: {e}"), true, Vec::new()),
    };
    let result = tools.invoke(name, parsed).await;
    let value = serde_json::to_value(&result).unwrap_or(Value::Null);
    let is_error = value.get("isError").and_then(Value::as_bool).unwrap_or(false);
    let mut texts = Vec::new();
    let mut images = Vec::new();
    for item in value.get("content").and_then(Value::as_array).cloned().unwrap_or_default() {
        match item.get("type").and_then(Value::as_str) {
            Some("text") => texts.push(item.get("text").and_then(Value::as_str).unwrap_or_default().to_string()),
            Some("image") => {
                let data = item.get("data").and_then(Value::as_str).unwrap_or_default();
                let mime = item.get("mimeType").and_then(Value::as_str).unwrap_or("image/jpeg").to_string();
                if let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(data) {
                    images.push((bytes, mime));
                }
            }
            _ => {}
        }
    }
    (texts.join("\n"), is_error, images)
}

fn turn_client() -> Result<reqwest::Client, String> {
    static CLIENT: std::sync::LazyLock<Result<reqwest::Client, String>> = std::sync::LazyLock::new(|| reqwest::Client::builder().no_proxy().connect_timeout(Duration::from_secs(crate::rules::LOCAL.api_connect_seconds as u64)).build().map_err(|e| e.to_string()));
    CLIENT.clone()
}

pub async fn run_turn(spec: TurnSpec, cancel: CancellationToken, mut on_event: impl FnMut(TurnEvent)) -> TurnOutcome {
    let mut outcome = TurnOutcome::default();
    let started = Instant::now();
    let vision = spec.model_info.as_ref().map(|m| m.vision).unwrap_or(false);
    let effort = spec.model_info.as_ref().and_then(|m| map_effort(&spec.effort, &m.efforts));
    let tool_defs: Vec<Value> = spec
        .tools
        .tool_list()
        .into_iter()
        .filter_map(|t| serde_json::to_value(&t).ok())
        .map(|t| json!({ "type": "function", "function": { "name": t.get("name"), "description": t.get("description").cloned().unwrap_or(json!("")), "parameters": t.get("inputSchema").cloned().unwrap_or(json!({ "type": "object", "properties": {} })) } }))
        .collect();
    let mut messages = vec![json!({ "role": "system", "content": spec.system_prompt })];
    let mut pinned = 0;
    for (role, text) in &spec.history {
        if !text.trim().is_empty() {
            messages.push(json!({ "role": if role == "assistant" { "assistant" } else { "user" }, "content": text }));
            if role == crate::chat::SUMMARY_ROLE || messages.len() == 2 {
                pinned = messages.len() - 1;
            }
        }
    }
    let prompt = spec.input.prompt_text(&spec.reminder);
    if vision && !spec.input.images.is_empty() {
        let mut parts = vec![json!({ "type": "text", "text": prompt })];
        for path in &spec.input.images {
            if let Ok(bytes) = std::fs::read(path) {
                parts.push(image_part(&bytes, "image/jpeg"));
            }
        }
        messages.push(json!({ "role": "user", "content": parts }));
    } else {
        let note = if spec.input.images.is_empty() { String::new() } else { crate::t!("ai.chat.api.no_vision_note") };
        messages.push(json!({ "role": "user", "content": format!("{prompt}{note}") }));
    }
    let mut prompt_index = messages.len() - 1;
    let pages_dir = spec.tools.pages_dir();
    let window = spec.model_info.as_ref().and_then(|m| m.context_length).map(|c| (c as usize).saturating_sub(MAX_OUTPUT_TOKENS as usize + 2_000)).unwrap_or(usize::MAX);
    let budget = ((spec.context_tokens as usize).saturating_mul(9) / 10).min(window).max(8_000);
    let client = match turn_client() {
        Ok(c) => c,
        Err(e) => {
            outcome.error = Some(e);
            return outcome;
        }
    };
    let (mut input_tokens, mut cached_tokens, mut output_tokens) = (0u64, 0u64, 0u64);
    let mut context_tokens: Option<u64> = None;
    let tool_json = serde_json::to_string(&tool_defs).unwrap_or_default();
    let tool_estimate = tool_json.len() / 3;
    let counted = crate::search::chunk::token_count(&tool_json) + measure(&messages, crate::search::chunk::token_count);
    let mut scale = (counted as f64 / (estimate(&messages) + tool_estimate).max(1) as f64).max(1.0);
    let mut steps = 0u32;
    let mut warmups = 0u32;
    let mut retries = 0usize;
    let mut carried = String::new();
    let mut acted = false;
    let ours = spec.options.max_output_tokens.is_none_or(|m| m > MAX_OUTPUT_TOKENS);
    loop {
        if steps >= spec.max_turns {
            outcome.step_limit(spec.max_turns);
            break;
        }
        steps += 1;
        let room = ((budget as f64 / scale) as usize).saturating_sub(tool_estimate);
        fit(&mut messages, room, &mut prompt_index, pinned, pages_dir.as_deref());
        let sent = estimate(&messages) + tool_estimate;
        let max_tokens = spec.options.max_output_tokens.map(|m| m.min(MAX_OUTPUT_TOKENS)).unwrap_or(MAX_OUTPUT_TOKENS);
        let mut body = json!({ "model": spec.model, "messages": messages, "stream": true, "stream_options": { "include_usage": true }, "max_tokens": max_tokens });
        for (key, value) in &spec.options.sampling {
            body[key] = value.clone();
        }
        if !tool_defs.is_empty() {
            body["tools"] = json!(tool_defs);
            body["tool_choice"] = json!("auto");
        }
        if let Some(e) = &effort {
            body["reasoning_effort"] = json!(e);
        }
        let request = client.post(format!("{}/v1/chat/completions", spec.endpoint.base)).header("x-bf-vk", spec.endpoint.vk.as_str()).json(&body).send();
        let response = tokio::select! {
            _ = cancel.cancelled() => { outcome.stop(); break; }
            r = request => r,
        };
        let failed = match response {
            Ok(r) if r.status().is_success() => Ok(r),
            Ok(r) => {
                let status = r.status();
                let body: Value = r.json().await.unwrap_or(Value::Null);
                Err((Some(status.as_u16()), error_message(&body).unwrap_or_else(|| status.to_string())))
            }
            Err(e) => Err((None, e.to_string())),
        };
        let response = match failed {
            Ok(r) => r,
            Err((status, message)) => {
                if message.contains("failed to get config for provider") && warmups < 15 {
                    warmups += 1;
                    steps -= 1;
                    tokio::time::sleep(Duration::from_secs(crate::rules::LOCAL.api_warmup_pause_seconds as u64)).await;
                    continue;
                }
                log_failure(&spec.model, status, retries, &message);
                if status.is_none_or(transient) && retries < RETRY_WAITS.len() {
                    if !pause(&cancel, retries, &mut on_event).await {
                        outcome.stop();
                        break;
                    }
                    retries += 1;
                    steps -= 1;
                    continue;
                }
                let (text, login) = friendly(status.unwrap_or(0), &message);
                outcome.error = Some(gave_up(text, retries));
                outcome.issue = login;
                break;
            }
        };
        let mut stream = response.bytes_stream();
        let mut buffer: Vec<u8> = Vec::new();
        let mut step = Step { text: String::new(), calls: HashMap::new(), error: None, retryable: false, finished: false, cut: false, reason: String::new(), input_tokens: 0, cached_tokens: 0, output_tokens: 0 };
        'read: loop {
            let chunk = tokio::select! {
                _ = cancel.cancelled() => { outcome.stop(); break 'read; }
                c = tokio::time::timeout(Duration::from_secs(crate::rules::LOCAL.api_stream_idle_seconds as u64), stream.next()) => c,
            };
            match chunk {
                Err(_) => {
                    step.error = Some(crate::t!("core.chat.api.idle_timeout"));
                    break;
                }
                Ok(None) => {
                    if !buffer.is_empty() {
                        buffer.push(b'\n');
                        for line in take_lines(&mut buffer) {
                            if step.handle(&line, &mut on_event) {
                                break;
                            }
                        }
                    }
                    break;
                }
                Ok(Some(Err(e))) => {
                    step.error = Some(crate::t!("core.chat.api.response_unreadable", detail = e));
                    step.retryable = true;
                    break;
                }
                Ok(Some(Ok(bytes))) => {
                    buffer.extend_from_slice(&bytes);
                    for line in take_lines(&mut buffer) {
                        if step.handle(&line, &mut on_event) {
                            break 'read;
                        }
                    }
                    if buffer.len() > MAX_PENDING_BYTES {
                        step.error = Some(crate::t!("core.chat.api.runaway"));
                        break;
                    }
                }
            }
        }
        input_tokens += step.input_tokens;
        cached_tokens += step.cached_tokens;
        output_tokens += step.output_tokens;
        if step.input_tokens > 0 {
            context_tokens.get_or_insert(step.input_tokens);
            if sent > 0 {
                scale = (step.input_tokens as f64 / sent as f64).max(1.0);
            }
        }
        if !outcome.stopped && step.error.is_none() && !step.finished {
            step.error = Some(crate::t!("core.chat.api.response_cut"));
            step.retryable = true;
        }
        if !acted && carried.is_empty() && !spec.tools.may_stay_quiet() && !outcome.stopped && step.error.is_none() && step.finished && !step.cut && step.text.trim().is_empty() && step.calls.values().all(|c| c.name.is_empty()) {
            step.error = Some(crate::t!("core.chat.api.empty_reply", reason = if step.reason.is_empty() { "-" } else { step.reason.as_str() }));
            step.retryable = true;
        }
        if let Some(message) = step.error.as_deref().filter(|_| !outcome.stopped) {
            log_failure(&spec.model, None, retries, message);
            if step.retryable && step.text.is_empty() && step.calls.is_empty() && retries < RETRY_WAITS.len() {
                if !pause(&cancel, retries, &mut on_event).await {
                    outcome.stop();
                    if !carried.is_empty() {
                        on_event(TurnEvent::TextBlock(std::mem::take(&mut carried)));
                    }
                    break;
                }
                retries += 1;
                steps -= 1;
                continue;
            }
        } else if !outcome.stopped {
            retries = 0;
        }
        let step_cut = step.cut;
        let cut = step_cut && ours;
        let piece = step.text;
        let calls = step.calls;
        let stream_error = step.error;
        let text = format!("{carried}{piece}");
        if outcome.stopped {
            if !text.is_empty() {
                on_event(TurnEvent::TextBlock(text));
            }
            break;
        }
        if let Some(message) = stream_error {
            if !text.is_empty() {
                on_event(TurnEvent::TextBlock(text));
            }
            let (t, issue) = friendly(0, &message);
            outcome.error = Some(gave_up(t, retries));
            outcome.issue = if message == crate::t!("core.chat.api.runaway") { Some(Issue::Model) } else { issue };
            break;
        }
        let mut ordered: Vec<(usize, ToolCall)> = calls.into_iter().filter(|(_, c)| !c.name.is_empty()).collect();
        ordered.sort_by_key(|(i, _)| *i);
        if cut && ordered.is_empty() {
            carried = text;
            messages.push(json!({ "role": "assistant", "content": piece }));
            messages.push(json!({ "role": "user", "content": crate::t!("ai.chat.api.continue") }));
            continue;
        }
        carried.clear();
        if !text.trim().is_empty() {
            on_event(TurnEvent::TextBlock(text.clone()));
        }
        if ordered.is_empty() {
            outcome.complete();
            break;
        }
        for (i, (_, call)) in ordered.iter_mut().enumerate() {
            if call.id.is_empty() {
                call.id = format!("call_{steps}_{i}");
            }
        }
        messages.push(json!({
            "role": "assistant",
            "content": if piece.is_empty() { Value::Null } else { json!(piece) },
            "tool_calls": ordered.iter().map(|(_, c)| json!({ "id": c.id, "type": "function", "function": { "name": c.name, "arguments": if c.arguments.trim().is_empty() { "{}".to_string() } else { c.arguments.clone() } } })).collect::<Vec<_>>(),
        }));
        acted = true;
        let mut seen_images: Vec<(Vec<u8>, String)> = Vec::new();
        let mut silenced = false;
        for (_, call) in &ordered {
            let input = serde_json::from_str::<Value>(&call.arguments).unwrap_or(json!({}));
            on_event(TurnEvent::ToolUse { id: call.id.clone(), name: call.name.clone(), input });
            let unfinished = step_cut && !call.arguments.trim().is_empty() && serde_json::from_str::<Value>(&call.arguments).is_err();
            let result = if unfinished {
                (crate::t!("ai.chat.api.call_cut"), true, Vec::new())
            } else {
                tokio::select! {
                    _ = cancel.cancelled() => { outcome.stop(); break; }
                    r = invoke_tool(&spec.tools, &call.name, &call.arguments) => r,
                }
            };
            let (result_text, is_error, images) = result;
            on_event(TurnEvent::ToolResult { id: call.id.clone(), text: result_text.clone(), is_error });
            if !is_error && crate::agent::conversation::is_silence(&call.name) {
                silenced = true;
            }
            let mut content = result_text;
            if !images.is_empty() {
                content.push_str(&if vision { crate::t!("ai.chat.api.photos_next") } else { crate::t!("ai.chat.api.photos_text_only") });
                seen_images.extend(images);
            }
            messages.push(json!({ "role": "tool", "tool_call_id": call.id, "content": content }));
        }
        if outcome.stopped {
            break;
        }
        if silenced {
            outcome.complete();
            break;
        }
        if vision && !seen_images.is_empty() {
            let mut parts = vec![json!({ "type": "text", "text": crate::t!("ai.chat.api.viewed_photos") })];
            for (bytes, mime) in seen_images.iter().take(6) {
                parts.push(image_part(bytes, mime));
            }
            messages.push(json!({ "role": "user", "content": parts }));
        }
    }
    outcome.usage = Some(json!({ "inputTokens": input_tokens, "cachedTokens": cached_tokens, "outputTokens": output_tokens, "contextTokens": context_tokens, "turns": steps, "durationMs": started.elapsed().as_millis() as u64 }));
    outcome
}

async fn pause(cancel: &CancellationToken, retries: usize, on_event: &mut impl FnMut(TurnEvent)) -> bool {
    let seconds = RETRY_WAITS[retries];
    on_event(TurnEvent::Retry { attempt: retries as u32 + 1, of: RETRY_WAITS.len() as u32, seconds });
    tokio::select! {
        _ = cancel.cancelled() => false,
        _ = crate::clock::sleep(Duration::from_secs(seconds)) => true,
    }
}

fn gave_up(text: String, retries: usize) -> String {
    if retries == 0 {
        text
    } else {
        crate::t!("core.chat.api.retried", detail = text, count = retries)
    }
}

pub async fn quick_complete(endpoint: &Endpoint, model: &str, model_info: Option<&ApiModel>, system: &str, input: &str, max_tokens: Option<u32>, timeout: Duration) -> Option<crate::chat::Completed> {
    let mut body = json!({
        "model": model,
        "messages": [{ "role": "system", "content": system }, { "role": "user", "content": input }],
    });
    if let Some(max) = max_tokens {
        body["max_tokens"] = json!(max);
    }
    if let Some(effort) = model_info.and_then(|m| map_effort("low", &m.efforts)) {
        body["reasoning_effort"] = json!(effort);
    }
    let client = reqwest::Client::builder().no_proxy().timeout(timeout).build().ok()?;
    let mut attempt = 0;
    let value: Value = loop {
        let (status, message) = match client.post(format!("{}/v1/chat/completions", endpoint.base)).header("x-bf-vk", endpoint.vk.as_str()).json(&body).send().await {
            Ok(r) if r.status().is_success() => break r.json().await.ok()?,
            Ok(r) => {
                let status = r.status();
                let body: Value = r.json().await.unwrap_or(Value::Null);
                (Some(status.as_u16()), error_message(&body).unwrap_or_else(|| status.to_string()))
            }
            Err(e) if e.is_timeout() => return None,
            Err(e) => (None, e.to_string()),
        };
        log_failure(model, status, attempt, &message);
        if !status.is_none_or(transient) || attempt >= RETRY_WAITS.len() {
            return None;
        }
        tokio::time::sleep(Duration::from_secs(RETRY_WAITS[attempt])).await;
        attempt += 1;
    };
    let n = |k: &str| value.pointer(&format!("/usage/{k}")).and_then(Value::as_i64).unwrap_or(0);
    let tokens = crate::chat::counted(n("prompt_tokens"), n("prompt_tokens_details/cached_tokens"), n("completion_tokens"));
    value.pointer("/choices/0/message/content").and_then(Value::as_str).map(|text| crate::chat::Completed { text: text.to_string(), tokens })
}

pub async fn quick_title(endpoint: &Endpoint, model: &str, model_info: Option<&ApiModel>, first_message: &str) -> Option<String> {
    let raw = quick_complete(endpoint, model, model_info, &crate::chat::claude::title_prompt(), &crate::chat::claude::title_input(first_message), Some(crate::rules::LOCAL.title_max_tokens as u32), Duration::from_secs(crate::rules::LOCAL.title_seconds as u64)).await?;
    crate::chat::claude::clean_title(&raw.text)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sse_lines_keep_utf8_across_chunks() {
        let text = "data: {\"choices\":[{\"delta\":{\"content\":\"ş\"}}]}\n";
        let bytes = text.as_bytes();
        let split = bytes.iter().position(|b| *b == 0xC5).unwrap() + 1;
        let mut buffer = bytes[..split].to_vec();
        assert!(take_lines(&mut buffer).is_empty());
        buffer.extend_from_slice(&bytes[split..]);
        let lines = take_lines(&mut buffer);
        let mut step = Step { text: String::new(), calls: HashMap::new(), error: None, retryable: false, finished: false, cut: false, reason: String::new(), input_tokens: 0, cached_tokens: 0, output_tokens: 0 };
        let mut noop = |_e: TurnEvent| {};
        step.handle(&lines[0], &mut noop);
        assert_eq!(step.text, "ş");
    }

    struct NoMemory;

    impl crate::search::photo_mcp::PhotoBackend for NoMemory {
        fn active_data(&self) -> Option<std::sync::Arc<crate::user_data::UserData>> {
            None
        }
        fn client(&self) -> Option<crate::search::indexer::Client> {
            None
        }
        fn ready_embedder(&self) -> std::pin::Pin<Box<dyn std::future::Future<Output = Result<std::sync::Arc<crate::vision::Embedder>, String>> + Send + '_>> {
            Box::pin(async { Err("no image model in tests".to_string()) })
        }
        fn bridge(&self) -> Option<std::sync::Arc<crate::search::bridge::Bridge>> {
            None
        }
    }

    async fn gateway(replies: Vec<String>) -> (String, std::sync::Arc<std::sync::atomic::AtomicUsize>) {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let served = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let count = std::sync::Arc::clone(&served);
        tokio::spawn(async move {
            for reply in replies {
                let Ok((mut socket, _)) = listener.accept().await else { return };
                let mut seen = Vec::new();
                let mut chunk = [0u8; 8192];
                loop {
                    let n = socket.read(&mut chunk).await.unwrap_or(0);
                    seen.extend_from_slice(&chunk[..n]);
                    let text = String::from_utf8_lossy(&seen).to_string();
                    if let Some(end) = text.find("\r\n\r\n") {
                        let length = text[..end].lines().find_map(|l| l.to_ascii_lowercase().strip_prefix("content-length:").map(|v| v.trim().parse::<usize>().unwrap_or(0))).unwrap_or(0);
                        if seen.len() >= end + 4 + length {
                            break;
                        }
                    }
                    if n == 0 {
                        break;
                    }
                }
                count.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                let _ = socket.write_all(reply.as_bytes()).await;
                let _ = socket.shutdown().await;
            }
        });
        (base, served)
    }

    fn status(code: u16, message: &str) -> String {
        let body = json!({ "error": { "message": message } }).to_string();
        format!("HTTP/1.1 {code} Error\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len())
    }

    fn stream(events: &[Value], done: bool) -> String {
        let mut body: String = events.iter().map(|e| format!("data: {e}\n\n")).collect();
        if done {
            body.push_str("data: [DONE]\n\n");
        }
        format!("HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\n{body}")
    }

    async fn run(base: String) -> (TurnOutcome, Vec<TurnEvent>) {
        let spec = TurnSpec {
            endpoint: Endpoint { base, vk: zeroize::Zeroizing::new("vk".to_string()) },
            model: "test/model".into(),
            model_info: None,
            effort: "low".into(),
            system_prompt: "s".into(),
            history: Vec::new(),
            input: TurnInput { text: "selam".into(), images: Vec::new(), history: None },
            reminder: String::new(),
            tools: std::sync::Arc::new(crate::tools::Toolbox::memory_only(crate::search::photo_mcp::PhotoTools::new(std::sync::Arc::new(NoMemory)))),
            max_turns: 5,
            context_tokens: 200_000,
            options: TurnOptions::default(),
        };
        let mut events = Vec::new();
        let outcome = run_turn(spec, CancellationToken::new(), |e| events.push(e)).await;
        (outcome, events)
    }

    mod integration {
        use super::*;

        #[test]
        fn context_fit_keeps_structure() {
            let mut messages = vec![
                json!({ "role": "system", "content": "s" }),
                json!({ "role": "user", "content": "eski soru ".repeat(2_000) }),
                json!({ "role": "assistant", "content": "eski cevap ".repeat(2_000) }),
                json!({ "role": "user", "content": "son soru" }),
                json!({ "role": "assistant", "content": null, "tool_calls": [{ "id": "a" }] }),
                json!({ "role": "tool", "tool_call_id": "a", "content": "x".repeat(30_000) }),
                json!({ "role": "assistant", "content": null, "tool_calls": [{ "id": "b" }] }),
                json!({ "role": "tool", "tool_call_id": "b", "content": "y".repeat(30_000) }),
            ];
            let mut pinned = messages.clone();
            let mut prompt = 3;
            let dir = crate::testing::TempDir::new("fit");
            let dir = dir.path();
            fit(&mut messages, 3_000, &mut prompt, 0, Some(dir));
            assert_eq!(prompt, 1);
            assert_eq!(messages[1]["content"], "son soru");
            let mut at = 3;
            fit(&mut pinned, 3_000, &mut at, 1, Some(dir));
            assert!(pinned[1]["content"].as_str().unwrap().starts_with("eski soru"), "the first message survives trimming");
            assert!(messages[3]["content"].as_str().unwrap().len() < 200, "eski araç sonucu kısaltılmalı");
            let last = messages[5]["content"].as_str().unwrap();
            assert!(last.contains("result_page") && last.len() < 30_000, "a result that doesn't fit comes in pages, nothing is cut away");
            let id = last.split("id \"").nth(1).unwrap().split('"').next().unwrap();
            let second = crate::tools::pages::call(&json!({ "id": id, "page": 2 }), Some(dir));
            assert!(second.content[0].as_text().unwrap().text.starts_with('y'), "the rest can be read");
            assert_eq!(messages.iter().filter(|m| m["role"] == "tool").count(), 2, "araç mesajları silinmemeli");
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn a_tool_call_streams_in_pieces_runs_and_its_result_goes_back_to_the_model() {
            let call = [
                json!({ "choices": [{ "delta": { "content": "Bakıyorum" } }] }),
                json!({ "choices": [{ "delta": { "tool_calls": [{ "index": 0, "id": "c1", "function": { "name": "search_photos", "arguments": "{\"query\":" } }] } }] }),
                json!({ "choices": [{ "delta": { "tool_calls": [{ "index": 0, "function": { "arguments": "\"deniz\"}" } }] } }] }),
                json!({ "choices": [{ "delta": { "tool_calls": [{ "index": 1, "id": "c2", "function": { "name": "search_photos", "arguments": "{bozuk" } }] } }] }),
                json!({ "choices": [{ "delta": {}, "finish_reason": "tool_calls" }], "usage": { "prompt_tokens": 100, "completion_tokens": 10, "prompt_tokens_details": { "cached_tokens": 40 } } }),
            ];
            let answer = [json!({ "choices": [{ "delta": { "content": "Bulamadım." } }] }), json!({ "choices": [{ "delta": {}, "finish_reason": "stop" }], "usage": { "prompt_tokens": 150, "completion_tokens": 5 } })];
            let (base, served) = gateway(vec![stream(&call, true), stream(&answer, true)]).await;
            let (outcome, events) = run(base).await;
            assert!(outcome.ok, "{:?}", outcome.error);
            assert_eq!(served.load(std::sync::atomic::Ordering::SeqCst), 2);
            assert!(events.iter().any(|e| matches!(e, TurnEvent::ToolStart { id, name } if id == "c1" && name == "search_photos")));
            assert!(events.iter().any(|e| matches!(e, TurnEvent::ToolInput { id, delta } if id == "c1" && delta.contains("deniz"))));
            assert!(events.iter().any(|e| matches!(e, TurnEvent::ToolUse { id, input, .. } if id == "c1" && input["query"] == "deniz")));
            assert!(events.iter().any(|e| matches!(e, TurnEvent::ToolResult { id, is_error: true, text } if id == "c2" && text.contains("not valid JSON"))), "broken arguments are told back to the model");
            assert!(events.iter().any(|e| matches!(e, TurnEvent::TextBlock(t) if t == "Bulamadım.")));
            let usage = outcome.usage.unwrap();
            assert_eq!((usage["inputTokens"].as_u64(), usage["cachedTokens"].as_u64(), usage["outputTokens"].as_u64(), usage["turns"].as_u64()), (Some(250), Some(40), Some(15), Some(2)));
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn a_passing_gateway_failure_is_retried_but_a_real_error_or_a_half_written_answer_is_not() {
            let answer = [json!({ "choices": [{ "delta": { "content": "Merhaba" } }] }), json!({ "choices": [{ "delta": {}, "finish_reason": "stop" }] })];
            let retries = |events: &[TurnEvent]| events.iter().filter_map(|e| if let TurnEvent::Retry { attempt, of, seconds } = e { Some((*attempt, *of, *seconds)) } else { None }).collect::<Vec<_>>();

            let (base, served) = gateway(vec![status(502, "upstream failed"), stream(&answer, true)]).await;
            let clock = crate::clock::Fake::new();
            let (outcome, events) = clock.run(run(base)).await;
            assert!(outcome.ok, "{:?}", outcome.error);
            assert_eq!(retries(&events), vec![(1, 3, RETRY_WAITS[0])]);
            assert_eq!(served.load(std::sync::atomic::Ordering::SeqCst), 2);
            assert_eq!(clock.asked(), vec![Duration::from_secs(RETRY_WAITS[0])], "the retry waits the announced time");
            assert!(events.iter().any(|e| matches!(e, TurnEvent::TextBlock(t) if t == "Merhaba")));

            let (base, served) = gateway(vec![status(400, "bad request")]).await;
            let (outcome, events) = run(base).await;
            assert!(!outcome.ok && retries(&events).is_empty() && served.load(std::sync::atomic::Ordering::SeqCst) == 1);
            assert!(outcome.error.unwrap_or_default().contains("bad request"));

            let half = [json!({ "choices": [{ "delta": { "content": "Yarım" } }] }), json!({ "error": { "message": "overloaded" } })];
            let (base, served) = gateway(vec![stream(&half, false), stream(&answer, true)]).await;
            let (outcome, events) = run(base).await;
            assert!(!outcome.ok && retries(&events).is_empty() && served.load(std::sync::atomic::Ordering::SeqCst) == 1, "text already shown is never sent twice");

            let (base, served) = gateway(vec![status(502, "a"), status(503, "b"), status(529, "c"), status(502, "son hata")]).await;
            let clock = crate::clock::Fake::new();
            let (outcome, events) = clock.run(run(base)).await;
            assert!(!outcome.ok && served.load(std::sync::atomic::Ordering::SeqCst) == 4, "every retry is used before giving up");
            assert_eq!(retries(&events).len(), 3);
            assert_eq!(clock.asked(), RETRY_WAITS.iter().map(|s| Duration::from_secs(*s)).collect::<Vec<_>>());
            assert!(outcome.error.unwrap_or_default().contains("son hata"));
            assert_eq!(RETRY_WAITS.iter().scan(0, |total, w| { *total += w; Some(*total) }).collect::<Vec<_>>(), vec![2, 6, 18]);
            assert!(transient(502) && transient(529) && transient(429) && !transient(400) && !transient(401) && !transient(404));
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn an_empty_reply_is_tried_again_and_then_named_instead_of_saved_blank() {
            let empty = [json!({ "choices": [{ "delta": {}, "finish_reason": "stop", "native_finish_reason": "content_filter" }], "usage": { "prompt_tokens": 74806, "completion_tokens": 0 } })];
            let answer = [json!({ "choices": [{ "delta": { "content": "Buradayım." } }] }), json!({ "choices": [{ "delta": {}, "finish_reason": "stop" }] })];
            let (base, served) = gateway(vec![stream(&empty, true), stream(&answer, true)]).await;
            let clock = crate::clock::Fake::new();
            let (outcome, events) = clock.run(run(base)).await;
            assert!(outcome.ok && served.load(std::sync::atomic::Ordering::SeqCst) == 2, "{:?}", outcome.error);
            assert!(events.iter().any(|e| matches!(e, TurnEvent::TextBlock(t) if t == "Buradayım.")));

            let (base, served) = gateway(vec![stream(&empty, true), stream(&empty, true), stream(&empty, true), stream(&empty, true)]).await;
            let clock = crate::clock::Fake::new();
            let (outcome, _) = clock.run(run(base)).await;
            assert!(!outcome.ok && served.load(std::sync::atomic::Ordering::SeqCst) == 4);
            assert!(outcome.error.unwrap_or_default().contains("stop / content_filter"), "the reason the model gave is shown");
        }
    }
}

