use base64::Engine as _;
use serde_json::{json, Value};

use crate::chat::engine::TurnEvent;

pub const MODEL_ID: &str = "blackshard";
pub const MAX_IMAGES: usize = crate::rules::LOCAL.api_max_images as usize;
pub const AUDIO_FORMATS: [&str; 8] = ["wav", "mp3", "m4a", "aac", "flac", "ogg", "opus", "webm"];
pub const MAX_FILES: usize = crate::rules::LOCAL.max_message_files as usize;
const STREAM_AFTER_CHARS: usize = crate::rules::LOCAL.api_stream_after_chars as usize;

#[derive(Debug, Clone, PartialEq)]
pub struct RequestError {
    pub status: u16,
    pub kind: &'static str,
    pub code: &'static str,
    pub message: String,
    pub retry_after: Option<u64>,
}

impl RequestError {
    pub fn new(status: u16, kind: &'static str, code: &'static str, message: String) -> Self {
        Self { status, kind, code, message, retry_after: None }
    }

    pub fn retry_after(mut self, seconds: u64) -> Self {
        self.retry_after = Some(seconds);
        self
    }

    pub fn invalid(code: &'static str, message: String) -> Self {
        Self::new(400, "invalid_request_error", code, message)
    }

    pub fn body(&self) -> Value {
        json!({ "error": { "message": self.message, "type": self.kind, "param": Value::Null, "code": self.code } })
    }
}

#[derive(Debug, Clone)]
pub struct Image {
    pub bytes: Vec<u8>,
    pub mime: String,
}

#[derive(Debug, Clone)]
pub struct File {
    pub name: String,
    pub mime: String,
    pub bytes: Vec<u8>,
}

#[derive(Debug, Clone, Default)]
struct Sent {
    images: Vec<Image>,
    links: Vec<String>,
    audios: Vec<Audio>,
    files: Vec<File>,
}

#[derive(Debug, Clone)]
pub struct Audio {
    pub bytes: Vec<u8>,
    pub format: String,
}

#[derive(Debug, Default)]
pub struct Options {
    pub tools_off: bool,
    pub effort: Option<String>,
    pub max_tokens: Option<u32>,
    pub sampling: serde_json::Map<String, Value>,
}

#[derive(Debug)]
pub struct Parsed {
    pub stream: bool,
    pub include_usage: bool,
    pub options: Options,
    pub text: String,
    pub images: Vec<Image>,
    pub links: Vec<String>,
    pub audios: Vec<Audio>,
    pub files: Vec<File>,
    pub history: Vec<(String, String)>,
    pub user: Option<String>,
    pub metadata: Option<Value>,
}

fn content_text(content: &Value) -> Option<String> {
    match content {
        Value::String(s) => Some(s.clone()),
        Value::Array(parts) => Some(
            parts
                .iter()
                .filter(|p| p.get("type").and_then(Value::as_str) == Some("text"))
                .filter_map(|p| p.get("text").and_then(Value::as_str))
                .collect::<Vec<_>>()
                .join("\n"),
        ),
        Value::Null => Some(String::new()),
        _ => None,
    }
}

fn decode_image(url: &str) -> Result<Image, RequestError> {
    let rest = url.strip_prefix("data:").ok_or_else(|| RequestError::invalid("unsupported_image_url", crate::t!("core.serve.image_data_url")))?;
    let (meta, payload) = rest.split_once(',').ok_or_else(|| RequestError::invalid("invalid_image_url", crate::t!("core.serve.image_unreadable")))?;
    let mime = meta.strip_suffix(";base64").ok_or_else(|| RequestError::invalid("invalid_image_url", crate::t!("core.serve.image_unreadable")))?;
    if !["image/jpeg", "image/png", "image/webp", "image/gif"].contains(&mime) {
        return Err(RequestError::invalid("unsupported_image_type", crate::t!("core.serve.image_type")));
    }
    let bytes = base64::engine::general_purpose::STANDARD.decode(payload.trim()).map_err(|_| RequestError::invalid("invalid_image_url", crate::t!("core.serve.image_unreadable")))?;
    Ok(Image { bytes, mime: mime.to_string() })
}

fn content_images(content: &Value) -> Result<(Vec<Image>, Vec<String>), RequestError> {
    let Value::Array(parts) = content else { return Ok((Vec::new(), Vec::new())) };
    let mut images = Vec::new();
    let mut links = Vec::new();
    for part in parts.iter().filter(|p| p.get("type").and_then(Value::as_str) == Some("image_url")) {
        let url = part.get("image_url").and_then(|u| u.get("url").or(Some(u))).and_then(Value::as_str).unwrap_or("").trim();
        if url.starts_with("https://") || url.starts_with("http://") {
            links.push(url.to_string());
        } else {
            images.push(decode_image(url)?);
        }
    }
    Ok((images, links))
}

fn image_mime(declared: &str, bytes: &[u8]) -> Option<&'static str> {
    let declared = declared.split(';').next().unwrap_or("").trim();
    let known = ["image/jpeg", "image/png", "image/webp", "image/gif"];
    if let Some(found) = known.iter().find(|m| **m == declared) {
        return Some(found);
    }
    match image::guess_format(bytes).ok()? {
        image::ImageFormat::Jpeg => Some("image/jpeg"),
        image::ImageFormat::Png => Some("image/png"),
        image::ImageFormat::WebP => Some("image/webp"),
        image::ImageFormat::Gif => Some("image/gif"),
        _ => None,
    }
}

pub async fn fetch_images(parsed: &mut Parsed) -> Result<(), RequestError> {
    for link in std::mem::take(&mut parsed.links) {
        let unreachable = |e: String| RequestError::invalid("image_url_unreachable", crate::t!("core.serve.image_url_unreachable", url = link, detail = e));
        let saved = crate::tools::web::download(&link).await.map_err(unreachable)?;
        let mime = image_mime(&saved.kind, &saved.head()).ok_or_else(|| RequestError::invalid("unsupported_image_type", crate::t!("core.serve.image_type")))?;
        let bytes = saved.bytes().map_err(unreachable)?;
        parsed.images.push(Image { bytes, mime: mime.to_string() });
    }
    Ok(())
}

fn content_audios(content: &Value) -> Result<Vec<Audio>, RequestError> {
    let Value::Array(parts) = content else { return Ok(Vec::new()) };
    parts
        .iter()
        .filter(|p| p.get("type").and_then(Value::as_str) == Some("input_audio"))
        .map(|p| {
            let audio = p.get("input_audio").unwrap_or(&Value::Null);
            let format = audio.get("format").and_then(Value::as_str).unwrap_or("").trim().to_ascii_lowercase();
            if !AUDIO_FORMATS.contains(&format.as_str()) {
                return Err(RequestError::invalid("unsupported_audio_format", crate::t!("core.serve.audio_format")));
            }
            let data = audio.get("data").and_then(Value::as_str).unwrap_or("");
            let bytes = base64::engine::general_purpose::STANDARD.decode(data.trim()).ok().filter(|b| !b.is_empty()).ok_or_else(|| RequestError::invalid("invalid_input_audio", crate::t!("core.serve.audio_unreadable")))?;
            Ok(Audio { bytes, format })
        })
        .collect()
}

fn content_files(content: &Value) -> Result<Vec<File>, RequestError> {
    let Value::Array(parts) = content else { return Ok(Vec::new()) };
    parts
        .iter()
        .filter(|p| p.get("type").and_then(Value::as_str) == Some("file"))
        .map(|p| {
            let file = p.get("file").unwrap_or(&Value::Null);
            if file.get("file_id").is_some_and(|v| !v.is_null()) && file.get("file_data").is_none_or(Value::is_null) {
                return Err(RequestError::invalid("unsupported_file_id", crate::t!("core.serve.file_id")));
            }
            let raw = file.get("file_data").and_then(Value::as_str).unwrap_or("").trim();
            let (mime, payload) = match raw.strip_prefix("data:").and_then(|r| r.split_once(',')) {
                Some((meta, payload)) => (meta.strip_suffix(";base64").unwrap_or(meta).trim().to_string(), payload),
                None => (String::new(), raw),
            };
            let bytes = base64::engine::general_purpose::STANDARD.decode(payload.trim()).ok().filter(|b| !b.is_empty()).ok_or_else(|| RequestError::invalid("invalid_file", crate::t!("core.serve.file_unreadable")))?;
            let name = file.get("filename").and_then(Value::as_str).map(str::trim).filter(|n| !n.is_empty()).map(str::to_string).unwrap_or_else(|| crate::t!("core.serve.file_name"));
            Ok(File { name, mime, bytes })
        })
        .collect()
}

fn sent(content: &Value) -> Result<Sent, RequestError> {
    let (images, links) = content_images(content)?;
    Ok(Sent { images, links, audios: content_audios(content)?, files: content_files(content)? })
}

fn invalid_param(name: &str) -> RequestError {
    RequestError::invalid("invalid_parameter", crate::t!("core.serve.param_invalid", param = name))
}

fn unsupported_param(name: &str) -> RequestError {
    RequestError::invalid("unsupported_parameter", crate::t!("core.serve.param_unsupported", param = name))
}

fn number_in(body: &Value, name: &str, min: f64, max: f64) -> Result<Option<Value>, RequestError> {
    match body.get(name) {
        None | Some(Value::Null) => Ok(None),
        Some(v) => match v.as_f64() {
            Some(n) if n >= min && n <= max => Ok(Some(v.clone())),
            _ => Err(invalid_param(name)),
        },
    }
}

fn options(body: &Value) -> Result<Options, RequestError> {
    let mut out = Options::default();
    match body.get("tool_choice") {
        None | Some(Value::Null) => {}
        Some(Value::String(s)) if s == "none" => out.tools_off = true,
        Some(Value::String(s)) if s == "auto" || s == "required" => {}
        Some(Value::Object(_)) => {}
        Some(_) => return Err(invalid_param("tool_choice")),
    }
    match body.get("reasoning_effort") {
        None | Some(Value::Null) => {}
        Some(Value::String(s)) => {
            out.effort = Some(match s.as_str() {
                "minimal" | "low" => "low".to_string(),
                "medium" | "high" | "xhigh" | "max" => s.clone(),
                _ => return Err(invalid_param("reasoning_effort")),
            })
        }
        Some(_) => return Err(invalid_param("reasoning_effort")),
    }
    for name in ["max_completion_tokens", "max_tokens"] {
        match body.get(name) {
            None | Some(Value::Null) => {}
            Some(v) => match v.as_u64() {
                Some(n) if (1..=1_000_000).contains(&n) => {
                    out.max_tokens.get_or_insert(n as u32);
                }
                _ => return Err(invalid_param(name)),
            },
        }
    }
    for (name, min, max) in [("temperature", 0.0, 2.0), ("top_p", 0.0, 1.0), ("presence_penalty", -2.0, 2.0), ("frequency_penalty", -2.0, 2.0)] {
        if let Some(v) = number_in(body, name, min, max)? {
            out.sampling.insert(name.to_string(), v);
        }
    }
    match body.get("seed") {
        None | Some(Value::Null) => {}
        Some(v) if v.is_i64() || v.is_u64() => {
            out.sampling.insert("seed".into(), v.clone());
        }
        Some(_) => return Err(invalid_param("seed")),
    }
    match body.get("stop") {
        None | Some(Value::Null) => {}
        Some(Value::String(s)) if !s.is_empty() => {
            out.sampling.insert("stop".into(), json!([s]));
        }
        Some(Value::Array(items)) if !items.is_empty() && items.len() <= 4 && items.iter().all(|i| i.as_str().is_some_and(|s| !s.is_empty())) => {
            out.sampling.insert("stop".into(), Value::Array(items.clone()));
        }
        Some(_) => return Err(invalid_param("stop")),
    }
    match body.get("logit_bias") {
        None | Some(Value::Null) => {}
        Some(Value::Object(map)) if map.values().all(|v| v.as_f64().is_some_and(|n| (-100.0..=100.0).contains(&n))) => {
            out.sampling.insert("logit_bias".into(), Value::Object(map.clone()));
        }
        Some(_) => return Err(invalid_param("logit_bias")),
    }
    if body.get("n").is_some_and(|n| !n.is_null() && n.as_u64() != Some(1)) {
        return Err(unsupported_param("n"));
    }
    if body.get("logprobs").and_then(Value::as_bool).unwrap_or(false) || body.get("top_logprobs").is_some_and(|v| !v.is_null()) {
        return Err(unsupported_param("logprobs"));
    }
    if let Some(format) = body.get("response_format").filter(|v| !v.is_null()) {
        if format.get("type").and_then(Value::as_str) != Some("text") {
            return Err(unsupported_param("response_format"));
        }
    }
    Ok(out)
}

pub fn parse(body: &Value) -> Result<Parsed, RequestError> {
    let messages = body.get("messages").and_then(Value::as_array).ok_or_else(|| RequestError::invalid("missing_messages", crate::t!("core.serve.messages_required")))?;
    if let Some(model) = body.get("model") {
        if !model.is_string() {
            return Err(RequestError::invalid("invalid_model", crate::t!("core.serve.model_invalid")));
        }
    }
    let stream = body.get("stream").and_then(Value::as_bool).unwrap_or(false);
    let include_usage = body.get("stream_options").and_then(|o| o.get("include_usage")).and_then(Value::as_bool).unwrap_or(false);
    let options = options(body)?;
    let mut turns: Vec<(String, String, Sent)> = Vec::new();
    for message in messages {
        let role = message.get("role").and_then(Value::as_str).ok_or_else(|| RequestError::invalid("invalid_message", crate::t!("core.serve.message_invalid")))?;
        let content = message.get("content").unwrap_or(&Value::Null);
        let text = content_text(content).ok_or_else(|| RequestError::invalid("invalid_message", crate::t!("core.serve.message_invalid")))?;
        match role {
            "system" | "developer" | "tool" => continue,
            "user" => turns.push(("user".into(), text, sent(content)?)),
            "assistant" => {
                let calls = message.get("tool_calls").and_then(Value::as_array).is_some_and(|c| !c.is_empty());
                let text = if text.trim().is_empty() && !calls { crate::t!("ai.chat.silent") } else { text };
                turns.push(("assistant".into(), text, Sent::default()))
            }
            _ => return Err(RequestError::invalid("invalid_role", crate::t!("core.serve.message_invalid"))),
        }
    }
    let (role, text, Sent { images, links, audios, files }) = turns.pop().ok_or_else(|| RequestError::invalid("missing_messages", crate::t!("core.serve.messages_required")))?;
    if role != "user" {
        return Err(RequestError::invalid("last_message_not_user", crate::t!("core.serve.last_not_user")));
    }
    let text = text.trim().to_string();
    if text.is_empty() && images.is_empty() && links.is_empty() && audios.is_empty() && files.is_empty() {
        return Err(RequestError::invalid("empty_message", crate::t!("core.serve.empty_message")));
    }
    if images.len() + links.len() > MAX_IMAGES {
        return Err(RequestError::invalid("too_many_images", crate::t!("core.serve.too_many_images")));
    }
    if files.len() + audios.len() > MAX_FILES {
        return Err(RequestError::invalid("too_many_files", crate::t!("core.serve.too_many_files", max = MAX_FILES)));
    }
    let history = turns.into_iter().filter(|(_, t, _)| !t.trim().is_empty()).map(|(r, t, _)| (r, t)).collect();
    let user = match body.get("user") {
        None | Some(Value::Null) => None,
        Some(Value::String(s)) => crate::agent::clean_speaker(s),
        Some(_) => return Err(invalid_param("user")),
    };
    let metadata = body.get("metadata").filter(|m| m.is_object()).cloned();
    Ok(Parsed { stream, include_usage, options, text, images, links, audios, files, history, user, metadata })
}

pub fn usage(outcome: Option<&Value>) -> Value {
    let input = outcome.and_then(|u| u.get("inputTokens")).and_then(Value::as_u64).unwrap_or(0);
    let output = outcome.and_then(|u| u.get("outputTokens")).and_then(Value::as_u64).unwrap_or(0);
    json!({ "prompt_tokens": input, "completion_tokens": output, "total_tokens": input + output })
}

pub fn completion(id: &str, created: i64, text: &str, usage: Value) -> Value {
    json!({
        "id": id,
        "object": "chat.completion",
        "created": created,
        "model": MODEL_ID,
        "choices": [{ "index": 0, "message": { "role": "assistant", "content": text }, "logprobs": Value::Null, "finish_reason": "stop" }],
        "usage": usage,
    })
}

pub fn chunk(id: &str, created: i64, delta: Value, finish: Option<&str>) -> Value {
    json!({
        "id": id,
        "object": "chat.completion.chunk",
        "created": created,
        "model": MODEL_ID,
        "choices": [{ "index": 0, "delta": delta, "logprobs": Value::Null, "finish_reason": finish }],
    })
}

pub fn usage_chunk(id: &str, created: i64, usage: Value) -> Value {
    json!({ "id": id, "object": "chat.completion.chunk", "created": created, "model": MODEL_ID, "choices": [], "usage": usage })
}

pub fn models(created: i64) -> Value {
    json!({ "object": "list", "data": [{ "id": MODEL_ID, "object": "model", "created": created, "owned_by": "blackshard" }] })
}

#[derive(Default)]
pub struct Answer {
    silent: bool,
    researched: bool,
    step: String,
    streaming: bool,
    finished_step: Option<String>,
}

impl Answer {
    pub fn push(&mut self, event: TurnEvent) -> Option<String> {
        if self.silent {
            return None;
        }
        match event {
            TurnEvent::TextDelta(piece) => {
                if self.finished_step.take().is_some() {
                    self.step.clear();
                    self.streaming = false;
                }
                self.step.push_str(&piece);
                if self.streaming {
                    return Some(piece);
                }
                if self.researched && self.step.chars().count() >= STREAM_AFTER_CHARS {
                    self.streaming = true;
                    return Some(self.step.clone());
                }
                None
            }
            TurnEvent::TextBlock(text) => {
                let sent = if self.streaming { self.step.clone() } else { String::new() };
                self.finished_step = Some(text.clone());
                self.step = text.clone();
                text.strip_prefix(sent.as_str()).filter(|rest| self.streaming && !rest.is_empty()).map(str::to_string)
            }
            TurnEvent::ToolUse { name, .. } => {
                self.silent = crate::agent::conversation::is_silence(&name);
                self.finished_step = None;
                self.step.clear();
                self.streaming = false;
                None
            }
            TurnEvent::ToolResult { .. } => {
                self.researched = true;
                None
            }
            TurnEvent::ToolStart { .. } | TurnEvent::ToolInput { .. } | TurnEvent::Retry { .. } => None,
        }
    }

    pub fn finish(&mut self) -> (String, Option<String>) {
        if self.silent {
            return (String::new(), None);
        }
        let full = self.finished_step.clone().unwrap_or_else(|| self.step.clone());
        let unsent = if self.streaming { None } else { Some(full.clone()).filter(|t| !t.is_empty()) };
        (full, unsent)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_openai_messages_and_ignores_client_system_prompts() {
        let png = base64::engine::general_purpose::STANDARD.encode([137u8, 80, 78, 71]);
        let body = json!({
            "model": "blackshard",
            "stream": true,
            "messages": [
                { "role": "system", "content": "You are a helpful assistant." },
                { "role": "user", "content": "Merhaba" },
                { "role": "assistant", "content": "Selam!" },
                { "role": "user", "content": [{ "type": "text", "text": "Bu fotoğraf ne?" }, { "type": "image_url", "image_url": { "url": format!("data:image/png;base64,{png}") } }] }
            ]
        });
        let parsed = parse(&body).unwrap();
        assert!(parsed.stream);
        assert_eq!(parsed.text, "Bu fotoğraf ne?");
        assert_eq!(parsed.images.len(), 1);
        assert_eq!(parsed.history, vec![("user".to_string(), "Merhaba".to_string()), ("assistant".to_string(), "Selam!".to_string())]);

        assert_eq!(parse(&json!({ "messages": [{ "role": "assistant", "content": "x" }] })).unwrap_err().code, "last_message_not_user");
        let replayed = parse(&json!({ "messages": [{ "role": "user", "content": "Bir şey sorayım" }, { "role": "assistant", "content": "" }, { "role": "user", "content": "Cevap yok mu?" }] })).unwrap();
        assert_eq!(replayed.history[1], ("assistant".to_string(), crate::t!("ai.chat.silent")), "a silence sent back keeps its place in the conversation");
        let tooled = parse(&json!({ "messages": [{ "role": "user", "content": "a" }, { "role": "assistant", "content": null, "tool_calls": [{ "id": "c", "type": "function", "function": { "name": "f", "arguments": "{}" } }] }, { "role": "tool", "tool_call_id": "c", "content": "ok" }, { "role": "user", "content": "b" }] })).unwrap();
        assert_eq!(tooled.history.len(), 1, "a client's own tool steps are not silences");
        assert_eq!(parse(&json!({ "messages": [] })).unwrap_err().code, "missing_messages");
        assert_eq!(parse(&json!({ "messages": [{ "role": "user", "content": [{ "type": "image_url", "image_url": { "url": "https://x.test/a.png" } }] }] })).unwrap().links, vec!["https://x.test/a.png".to_string()], "a web link to an image is fetched by the app");
        assert_eq!(parse(&json!({ "messages": [{ "role": "user", "content": [{ "type": "image_url", "image_url": { "url": "ftp://x.test/a.png" } }] }] })).unwrap_err().code, "unsupported_image_url");

        let wav = base64::engine::general_purpose::STANDARD.encode(b"RIFF....WAVE");
        let heard = parse(&json!({ "messages": [{ "role": "user", "content": [{ "type": "input_audio", "input_audio": { "data": wav, "format": "WAV" } }] }] })).unwrap();
        assert_eq!((heard.audios.len(), heard.audios[0].format.as_str(), heard.text.as_str()), (1, "wav", ""), "a recording alone is a message");
        assert_eq!(parse(&json!({ "messages": [{ "role": "user", "content": [{ "type": "input_audio", "input_audio": { "data": wav, "format": "midi" } }] }] })).unwrap_err().code, "unsupported_audio_format");
        assert_eq!(parse(&json!({ "messages": [{ "role": "user", "content": [{ "type": "input_audio", "input_audio": { "data": "", "format": "mp3" } }] }] })).unwrap_err().code, "invalid_input_audio");

        let pdf = base64::engine::general_purpose::STANDARD.encode(b"%PDF-1.4");
        let filed = parse(&json!({ "messages": [{ "role": "user", "content": [{ "type": "text", "text": "Şuna bak" }, { "type": "file", "file": { "filename": "kira.pdf", "file_data": format!("data:application/pdf;base64,{pdf}") } }, { "type": "file", "file": { "file_data": pdf } }] }] })).unwrap();
        assert_eq!((filed.files.len(), filed.files[0].name.as_str(), filed.files[0].mime.as_str(), filed.files[1].mime.as_str()), (2, "kira.pdf", "application/pdf", ""), "any file comes along, with or without a data URL");
        assert_eq!(parse(&json!({ "messages": [{ "role": "user", "content": [{ "type": "file", "file": { "file_id": "file-abc" } }] }] })).unwrap_err().code, "unsupported_file_id");
        assert_eq!(parse(&json!({ "messages": [{ "role": "user", "content": [{ "type": "file", "file": { "file_data": "%%%" } }] }] })).unwrap_err().code, "invalid_file");
    }

    #[test]
    fn honours_the_openai_parameters_it_can_and_rejects_the_rest() {
        let base = || json!({ "messages": [{ "role": "user", "content": "Merhaba" }] });
        let with = |key: &str, value: Value| {
            let mut body = base();
            body[key] = value;
            parse(&body)
        };
        let o = with("tool_choice", json!("none")).unwrap().options;
        assert!(o.tools_off);
        assert!(!with("tool_choice", json!("auto")).unwrap().options.tools_off);
        assert_eq!(with("reasoning_effort", json!("minimal")).unwrap().options.effort.as_deref(), Some("low"));
        assert_eq!(with("reasoning_effort", json!("ultra")).unwrap_err().code, "invalid_parameter");
        assert_eq!(with("max_tokens", json!(300)).unwrap().options.max_tokens, Some(300));
        assert_eq!(with("max_tokens", json!(0)).unwrap_err().code, "invalid_parameter");
        let mut both = base();
        both["max_tokens"] = json!(900);
        both["max_completion_tokens"] = json!(200);
        assert_eq!(parse(&both).unwrap().options.max_tokens, Some(200));
        assert_eq!(with("temperature", json!(0.4)).unwrap().options.sampling["temperature"], json!(0.4));
        assert_eq!(with("temperature", json!(3)).unwrap_err().code, "invalid_parameter");
        assert_eq!(with("stop", json!("###")).unwrap().options.sampling["stop"], json!(["###"]));
        assert_eq!(with("stop", json!(["a", "b", "c", "d", "e"])).unwrap_err().code, "invalid_parameter");
        assert_eq!(with("n", json!(2)).unwrap_err().code, "unsupported_parameter");
        assert!(with("n", json!(1)).is_ok());
        assert_eq!(with("logprobs", json!(true)).unwrap_err().code, "unsupported_parameter");
        assert_eq!(with("response_format", json!({ "type": "json_object" })).unwrap_err().code, "unsupported_parameter");
        assert!(with("response_format", json!({ "type": "text" })).is_ok());
        assert!(with("tools", json!([{ "type": "function", "function": { "name": "x" } }])).is_ok());
        assert_eq!(with("user", json!("  Ayşe   Yılmaz ")).unwrap().user.as_deref(), Some("Ayşe Yılmaz"));
        assert_eq!(with("user", json!("   ")).unwrap().user, None);
        assert_eq!(with("user", json!(42)).unwrap_err().code, "invalid_parameter");
    }

    #[test]
    fn only_the_final_answer_reaches_the_client() {
        let mut answer = Answer::default();
        assert_eq!(answer.push(TurnEvent::TextDelta("Bir bakayım.".into())), None);
        answer.push(TurnEvent::TextBlock("Bir bakayım.".into()));
        answer.push(TurnEvent::ToolUse { id: "1".into(), name: "MsearchTool".into(), input: json!({}) });
        answer.push(TurnEvent::ToolResult { id: "1".into(), text: "...".into(), is_error: false });
        let long = "Annem Bursa'da büyüdü. ".repeat(10);
        let first = answer.push(TurnEvent::TextDelta(long.clone())).expect("streams once the answer is long enough");
        assert!(!first.contains("Bir bakayım"));
        assert_eq!(answer.push(TurnEvent::TextDelta(" Sonra".into())).as_deref(), Some(" Sonra"));
        assert_eq!(answer.push(TurnEvent::TextBlock(format!("{long} Sonra İstanbul'a taşındı."))).as_deref(), Some(" İstanbul'a taşındı."));
        let (full, unsent) = answer.finish();
        let mut quiet = Answer::default();
        quiet.push(TurnEvent::TextDelta("Hmm.".into()));
        quiet.push(TurnEvent::ToolUse { id: "2".into(), name: "mcp__tools__stay_silent".into(), input: json!({}) });
        assert_eq!(quiet.push(TurnEvent::TextBlock("Bunu cevaplamayacağım.".into())), None);
        assert_eq!(quiet.finish(), (String::new(), None), "silence sends nothing");
        assert_eq!(full, format!("{long} Sonra İstanbul'a taşındı."));
        assert_eq!(unsent, None);

        let mut short = Answer::default();
        short.push(TurnEvent::TextDelta("Kısa cevap.".into()));
        short.push(TurnEvent::TextBlock("Kısa cevap.".into()));
        assert_eq!(short.finish(), ("Kısa cevap.".to_string(), Some("Kısa cevap.".to_string())));
    }
}
