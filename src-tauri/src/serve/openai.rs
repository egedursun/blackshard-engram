use base64::Engine as _;
use serde_json::{json, Value};

use crate::chat::engine::TurnEvent;

pub const MODEL_ID: &str = "blackshard";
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

#[derive(Debug, Clone, Default, PartialEq)]
pub enum Choice {
    #[default]
    Auto,
    Required,
    Named(String),
}

#[derive(Debug, Clone, Default, PartialEq)]
pub enum Format {
    #[default]
    Text,
    Json,
    Schema(Value),
}

#[derive(Debug, Default, Clone, PartialEq)]
pub struct Overrides {
    pub context_tokens: Option<u32>,
    pub max_turns: Option<u32>,
    pub query_count: Option<u32>,
    pub retrieval_size: Option<u32>,
    pub association: Option<bool>,
    pub association_size: Option<u32>,
    pub specter: Option<String>,
}

impl Overrides {
    pub fn apply(&self, mut settings: crate::chat::ChatSettings) -> crate::chat::ChatSettings {
        if let Some(v) = self.context_tokens {
            settings.context_tokens = v;
        }
        if let Some(v) = self.max_turns {
            settings.max_turns = v;
        }
        if let Some(v) = self.query_count {
            settings.query_count = v;
        }
        if let Some(v) = self.retrieval_size {
            settings.retrieval_size = v;
        }
        if let Some(v) = self.association {
            settings.association = v;
        }
        if let Some(v) = self.association_size {
            settings.association_size = v;
        }
        if let Some(v) = &self.specter {
            settings.specter = v.clone();
        }
        settings
    }
}

fn overrides(body: &Value) -> Result<Overrides, RequestError> {
    let map = match body.get("blackshard") {
        None | Some(Value::Null) => return Ok(Overrides::default()),
        Some(Value::Object(map)) => map,
        Some(_) => return Err(invalid_param("blackshard")),
    };
    let mut out = Overrides::default();
    for (name, value) in map {
        let field = format!("blackshard.{name}");
        if value.is_null() {
            continue;
        }
        let whole = || value.as_u64().and_then(|n| u32::try_from(n).ok()).ok_or_else(|| invalid_param(&field));
        match name.as_str() {
            "context_tokens" => out.context_tokens = Some(whole()?),
            "max_turns" => out.max_turns = Some(whole()?),
            "query_count" => out.query_count = Some(whole()?),
            "retrieval_size" => out.retrieval_size = Some(whole()?),
            "association_size" => out.association_size = Some(whole()?),
            "association" => out.association = Some(value.as_bool().ok_or_else(|| invalid_param(&field))?),
            "specter" => out.specter = Some(value.as_str().ok_or_else(|| invalid_param(&field))?.trim().to_string()),
            "speaker" if value.is_string() => {}
            "speaker" => return Err(invalid_param(&field)),
            _ => return Err(unsupported_param(&field)),
        }
    }
    Ok(out)
}

#[derive(Debug, Default)]
pub struct Options {
    pub tools_off: bool,
    pub effort: Option<String>,
    pub max_tokens: Option<u32>,
    pub sampling: serde_json::Map<String, Value>,
    pub functions: Vec<super::functions::Function>,
    pub choice: Choice,
    pub parallel: bool,
    pub legacy: bool,
    pub format: Format,
    pub overrides: Overrides,
    pub questions: bool,
}

#[derive(Debug)]
pub struct Parsed {
    pub stream: bool,
    pub include_usage: bool,
    pub options: Options,
    pub text: String,
    pub asked: String,
    pub images: Vec<Image>,
    pub links: Vec<String>,
    pub audios: Vec<Audio>,
    pub files: Vec<File>,
    pub history: Vec<(String, String)>,
    pub user: Option<String>,
    pub learned: Option<Option<String>>,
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

pub(super) fn message_too_long() -> RequestError {
    RequestError::new(413, "invalid_request_error", "message_too_long", crate::t!("core.serve.message_too_long"))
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

fn function_named<'a>(item: &'a Value, kind: &str) -> Option<&'a str> {
    (item.get("type").and_then(Value::as_str) == Some(kind)).then(|| item.get("function").and_then(|f| f.get("name")).and_then(Value::as_str)).flatten()
}

fn functions(body: &Value) -> Result<Vec<super::functions::Function>, RequestError> {
    let given = |name: &str| body.get(name).filter(|v| !v.is_null());
    let items: Vec<Value> = match (given("tools"), given("functions")) {
        (Some(_), Some(_)) => return Err(invalid_param("functions")),
        (Some(Value::Array(items)), None) => items.clone(),
        (Some(_), None) => return Err(invalid_param("tools")),
        (None, Some(Value::Array(old))) => old.iter().map(|f| json!({ "type": "function", "function": f })).collect(),
        (None, Some(_)) => return Err(invalid_param("functions")),
        (None, None) => return Ok(Vec::new()),
    };
    if items.len() > super::functions::MAX {
        return Err(RequestError::invalid("too_many_functions", crate::t!("core.serve.too_many_functions", max = super::functions::MAX)));
    }
    let mut out: Vec<super::functions::Function> = Vec::new();
    for item in &items {
        if item.get("type").and_then(Value::as_str) != Some("function") {
            return Err(RequestError::invalid("unsupported_tool_type", crate::t!("core.serve.function_type")));
        }
        let function = item.get("function").filter(|f| f.is_object()).ok_or_else(|| invalid_param("tools"))?;
        let name = function.get("name").and_then(Value::as_str).unwrap_or_default();
        if !super::functions::valid_name(name) {
            return Err(RequestError::invalid("invalid_function_name", crate::t!("core.serve.function_name", max = crate::rules::LOCAL.tool_name_chars, name = name)));
        }
        if out.iter().any(|f| f.name == name) {
            return Err(invalid_param("tools"));
        }
        let description = match function.get("description") {
            None | Some(Value::Null) => None,
            Some(Value::String(d)) => Some(d.clone()),
            Some(_) => return Err(invalid_param("tools")),
        };
        let parameters = match function.get("parameters") {
            None | Some(Value::Null) => serde_json::Map::new(),
            Some(Value::Object(p)) => p.clone(),
            Some(_) => return Err(invalid_param("tools")),
        };
        out.push(super::functions::Function { name: name.to_string(), description, parameters });
    }
    Ok(out)
}

fn legacy_choice(body: &Value) -> Result<Option<Value>, RequestError> {
    match body.get("function_call") {
        None | Some(Value::Null) => Ok(None),
        Some(_) if body.get("tool_choice").is_some_and(|v| !v.is_null()) => Err(invalid_param("function_call")),
        Some(Value::String(s)) if s == "none" || s == "auto" => Ok(Some(json!(s))),
        Some(Value::Object(f)) if f.get("name").and_then(Value::as_str).is_some() => Ok(Some(json!({ "type": "function", "function": { "name": f["name"] } }))),
        Some(_) => Err(invalid_param("function_call")),
    }
}

fn options(body: &Value) -> Result<Options, RequestError> {
    let legacy = body.get("functions").is_some_and(|v| !v.is_null()) || body.get("function_call").is_some_and(|v| !v.is_null());
    let mut out = Options { functions: functions(body)?, parallel: !legacy, legacy, overrides: overrides(body)?, ..Options::default() };
    let unknown = |name: &str| RequestError::invalid("unknown_function", crate::t!("core.serve.function_unknown", name = name));
    let mapped = legacy_choice(body)?;
    match mapped.as_ref().or(body.get("tool_choice")) {
        None | Some(Value::Null) => {}
        Some(Value::String(s)) if s == "none" => out.tools_off = true,
        Some(Value::String(s)) if s == "auto" => {}
        Some(Value::String(s)) if s == "required" => {
            if !out.functions.is_empty() {
                out.choice = Choice::Required;
            }
        }
        Some(choice @ Value::Object(_)) => match choice.get("type").and_then(Value::as_str) {
            Some("function") => {
                let name = function_named(choice, "function").ok_or_else(|| invalid_param("tool_choice"))?;
                if !out.functions.iter().any(|f| f.name == name) {
                    return Err(unknown(name));
                }
                out.choice = Choice::Named(name.to_string());
            }
            Some("allowed_tools") => {
                let allowed = choice.get("allowed_tools").ok_or_else(|| invalid_param("tool_choice"))?;
                let mode = allowed.get("mode").and_then(Value::as_str).unwrap_or("auto");
                let listed = allowed.get("tools").and_then(Value::as_array).ok_or_else(|| invalid_param("tool_choice"))?;
                let mut names: Vec<&str> = Vec::new();
                for item in listed {
                    let name = function_named(item, "function").ok_or_else(|| invalid_param("tool_choice"))?;
                    if !out.functions.iter().any(|f| f.name == name) {
                        return Err(unknown(name));
                    }
                    names.push(name);
                }
                out.functions.retain(|f| names.contains(&f.name.as_str()));
                match mode {
                    "auto" => {}
                    "required" if !out.functions.is_empty() => out.choice = Choice::Required,
                    "required" => {}
                    _ => return Err(invalid_param("tool_choice")),
                }
            }
            _ => return Err(invalid_param("tool_choice")),
        },
        Some(_) => return Err(invalid_param("tool_choice")),
    }
    match body.get("questions") {
        None | Some(Value::Null) => {}
        Some(Value::Bool(b)) => out.questions = *b,
        Some(_) => return Err(invalid_param("questions")),
    }
    match body.get("parallel_tool_calls") {
        None | Some(Value::Null) => {}
        Some(Value::Bool(b)) => out.parallel = *b && !legacy,
        Some(_) => return Err(invalid_param("parallel_tool_calls")),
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
        out.format = match format.get("type").and_then(Value::as_str) {
            Some("text") => Format::Text,
            Some("json_object") => Format::Json,
            Some("json_schema") => match format.get("json_schema") {
                Some(Value::Object(spec)) => match spec.get("schema") {
                    None | Some(Value::Null) => Format::Json,
                    Some(schema @ Value::Object(_)) => Format::Schema(schema.clone()),
                    Some(_) => return Err(invalid_param("response_format")),
                },
                _ => return Err(invalid_param("response_format")),
            },
            _ => return Err(unsupported_param("response_format")),
        };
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
    let mut called: std::collections::HashMap<String, String> = std::collections::HashMap::new();
    let mut chars = 0usize;
    for message in messages {
        let role = message.get("role").and_then(Value::as_str).ok_or_else(|| RequestError::invalid("invalid_message", crate::t!("core.serve.message_invalid")))?;
        let content = message.get("content").unwrap_or(&Value::Null);
        let text = content_text(content).ok_or_else(|| RequestError::invalid("invalid_message", crate::t!("core.serve.message_invalid")))?;
        chars = chars.saturating_add(text.chars().count());
        if chars > crate::rules::LOCAL.message_chars as usize {
            return Err(message_too_long());
        }
        match role {
            "system" | "developer" => continue,
            "user" => turns.push(("user".into(), text, sent(content)?)),
            "assistant" => {
                let mut notes: Vec<String> = Vec::new();
                let calls = message.get("tool_calls").and_then(Value::as_array).map(|c| c.iter().map(|call| (call.get("id").and_then(Value::as_str), call.get("function"))).collect::<Vec<_>>()).unwrap_or_default();
                let legacy = message.get("function_call").filter(|f| f.is_object()).map(|f| (None, Some(f)));
                for (id, function) in calls.into_iter().chain(legacy) {
                    let name = function.and_then(|f| f.get("name")).and_then(Value::as_str).unwrap_or_default().to_string();
                    let arguments = match function.and_then(|f| f.get("arguments")) {
                        Some(Value::String(a)) if !a.trim().is_empty() => a.trim().to_string(),
                        Some(v) if v.is_object() => v.to_string(),
                        _ => "{}".to_string(),
                    };
                    if let Some(id) = id {
                        called.insert(id.to_string(), name.clone());
                    }
                    notes.push(crate::t!("ai.api.called", name = name, arguments = arguments));
                }
                let text = if notes.is_empty() {
                    if text.trim().is_empty() { crate::t!("ai.chat.silent") } else { text }
                } else {
                    std::iter::once(text.trim().to_string()).filter(|t| !t.is_empty()).chain(notes).collect::<Vec<_>>().join("\n")
                };
                turns.push(("assistant".into(), text, Sent::default()))
            }
            "tool" | "function" => {
                let name = message.get("tool_call_id").and_then(Value::as_str).and_then(|id| called.get(id).cloned()).or_else(|| message.get("name").and_then(Value::as_str).map(str::to_string)).unwrap_or_default();
                turns.push(("tool".into(), crate::t!("ai.api.result", name = name, result = text.trim()), Sent::default()))
            }
            _ => return Err(RequestError::invalid("invalid_role", crate::t!("core.serve.message_invalid"))),
        }
    }
    let mut results: Vec<String> = Vec::new();
    while let Some((_, result, _)) = turns.pop_if(|t| t.0 == "tool") {
        results.push(result);
    }
    results.reverse();
    let (text, asked, Sent { images, links, audios, files }) = if results.is_empty() {
        let (role, text, sent) = turns.pop().ok_or_else(|| RequestError::invalid("missing_messages", crate::t!("core.serve.messages_required")))?;
        if role != "user" {
            return Err(RequestError::invalid("last_message_not_user", crate::t!("core.serve.last_not_user")));
        }
        let text = text.trim().to_string();
        (text.clone(), text, sent)
    } else {
        let asked = turns.iter().rev().find(|t| t.0 == "user").map(|t| t.1.trim().to_string()).unwrap_or_default();
        (crate::t!("ai.api.results", results = results.join("\n\n")), asked, Sent::default())
    };
    if text.is_empty() && images.is_empty() && links.is_empty() && audios.is_empty() && files.is_empty() {
        return Err(RequestError::invalid("empty_message", crate::t!("core.serve.empty_message")));
    }
    if images.len() + links.len() > MAX_FILES {
        return Err(RequestError::invalid("too_many_images", crate::t!("core.serve.too_many_images")));
    }
    if files.len() + audios.len() > MAX_FILES {
        return Err(RequestError::invalid("too_many_files", crate::t!("core.serve.too_many_files", max = MAX_FILES)));
    }
    let mut history: Vec<(String, String)> = Vec::new();
    for (role, text, _) in turns {
        if role == "tool" {
            match history.last_mut() {
                Some((last, said)) if last == "assistant" => {
                    said.push('\n');
                    said.push_str(&text);
                }
                _ => history.push(("user".into(), text)),
            }
        } else if !text.trim().is_empty() {
            history.push((role, text));
        }
    }
    let user = match body.get("user") {
        None | Some(Value::Null) => None,
        Some(Value::String(s)) => crate::agent::clean_speaker(s),
        Some(_) => return Err(invalid_param("user")),
    };
    let learned = body.get("blackshard").and_then(Value::as_object).and_then(|m| m.get("speaker")).map(|v| v.as_str().and_then(crate::agent::clean_speaker));
    let metadata = body.get("metadata").filter(|m| m.is_object()).cloned();
    Ok(Parsed { stream, include_usage, options, text, asked, images, links, audios, files, history, user, learned, metadata })
}

pub fn usage(outcome: Option<&Value>) -> Value {
    let input = outcome.and_then(|u| u.get("inputTokens")).and_then(Value::as_u64).unwrap_or(0);
    let output = outcome.and_then(|u| u.get("outputTokens")).and_then(Value::as_u64).unwrap_or(0);
    json!({ "prompt_tokens": input, "completion_tokens": output, "total_tokens": input + output })
}

pub fn handed_reason(legacy: bool) -> &'static str {
    if legacy {
        "function_call"
    } else {
        "tool_calls"
    }
}

pub fn handed(id: &str, created: i64, text: &str, calls: &[super::functions::Call], legacy: bool, usage: Value) -> Value {
    let content = if text.is_empty() { Value::Null } else { json!(text) };
    let mut message = json!({ "role": "assistant", "content": content });
    match (legacy, calls.first()) {
        (true, Some(call)) => message["function_call"] = json!({ "name": call.name, "arguments": call.arguments }),
        _ => message["tool_calls"] = json!(calls.iter().map(super::functions::Call::json).collect::<Vec<_>>()),
    }
    json!({
        "id": id,
        "object": "chat.completion",
        "created": created,
        "model": MODEL_ID,
        "choices": [{ "index": 0, "message": message, "logprobs": Value::Null, "finish_reason": handed_reason(legacy) }],
        "usage": usage,
    })
}

pub fn call_deltas(calls: &[super::functions::Call], legacy: bool) -> Value {
    match (legacy, calls.first()) {
        (true, Some(call)) => json!({ "function_call": { "name": call.name, "arguments": call.arguments } }),
        _ => json!({ "tool_calls": calls.iter().enumerate().map(|(i, c)| { let mut call = c.json(); call["index"] = json!(i); call }).collect::<Vec<_>>() }),
    }
}

pub fn unfence(text: &str) -> String {
    let trimmed = text.trim();
    let Some(inner) = trimmed.strip_prefix("```").and_then(|rest| rest.strip_suffix("```")) else { return text.to_string() };
    match inner.split_once('\n') {
        Some((tag, body)) if tag.trim().chars().all(|c| c.is_ascii_alphanumeric()) => body.trim().to_string(),
        _ => text.to_string(),
    }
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

pub fn models(created: i64, blocker: Option<super::Blocker>) -> Value {
    let mut list = json!({ "object": "list", "data": [{ "id": MODEL_ID, "object": "model", "created": created, "owned_by": "blackshard" }] });
    if let Some(blocker) = blocker {
        list["blocker"] = json!(blocker);
    }
    list
}

#[derive(Default)]
pub struct Answer {
    hold: bool,
    silent: bool,
    researched: bool,
    step: String,
    streaming: bool,
    finished_step: Option<String>,
}

impl Answer {
    pub fn holding(hold: bool) -> Self {
        Self { hold, ..Self::default() }
    }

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
                if self.researched && !self.hold && self.step.chars().count() >= STREAM_AFTER_CHARS {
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

    pub fn said(&self) -> String {
        if self.silent {
            return String::new();
        }
        self.finished_step.clone().unwrap_or_else(|| self.step.clone())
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
        assert_eq!(tooled.history.len(), 2, "a client's own tool steps are not silences");
        assert!(tooled.history[1].1.contains("`f`") && tooled.history[1].1.contains("ok") && tooled.history[1].1 != crate::t!("ai.chat.silent"), "{:?}", tooled.history);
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
        let asked = with("blackshard", json!({ "max_turns": 7, "query_count": 3, "retrieval_size": 20, "association": false, "association_size": 2, "context_tokens": 400_000, "specter": " expert " })).unwrap().options.overrides;
        assert_eq!(asked, Overrides { context_tokens: Some(400_000), max_turns: Some(7), query_count: Some(3), retrieval_size: Some(20), association: Some(false), association_size: Some(2), specter: Some("expert".into()) });
        let applied = asked.apply(crate::chat::ChatSettings::default());
        assert_eq!((applied.max_turns, applied.query_count, applied.retrieval_size, applied.association, applied.association_size, applied.context_tokens, applied.specter.as_str()), (7, 3, 20, false, 2, 400_000, "expert"));
        assert_eq!(with("blackshard", json!({})).unwrap().options.overrides, Overrides::default(), "an empty object keeps every setting");
        assert_eq!(with("blackshard", json!({})).unwrap().learned, None, "without a speaker the request is the key's");
        assert_eq!(with("blackshard", json!({ "speaker": null })).unwrap().learned, Some(None), "a conversation nobody has named yet");
        assert_eq!(with("blackshard", json!({ "speaker": "  Kumsal   Deniz " })).unwrap().learned, Some(Some("Kumsal Deniz".into())));
        assert_eq!(with("blackshard", json!({ "speaker": "   " })).unwrap().learned, Some(None));
        assert_eq!(with("blackshard", json!({ "speaker": 7 })).unwrap_err().code, "invalid_parameter");
        assert_eq!(with("blackshard", json!({ "max_turns": null })).unwrap().options.overrides, Overrides::default());
        assert_eq!(with("blackshard", json!({ "max_turns": "7" })).unwrap_err().code, "invalid_parameter");
        assert_eq!(with("blackshard", json!({ "max_turns": -1 })).unwrap_err().code, "invalid_parameter");
        assert_eq!(with("blackshard", json!({ "association": 1 })).unwrap_err().code, "invalid_parameter");
        assert_eq!(with("blackshard", json!({ "summary_every": 3 })).unwrap_err().code, "unsupported_parameter", "a setting a request can't change is named, not ignored");
        assert_eq!(with("blackshard", json!("x")).unwrap_err().code, "invalid_parameter");
        assert_eq!(with("stop", json!(["a", "b", "c", "d", "e"])).unwrap_err().code, "invalid_parameter");
        assert_eq!(with("n", json!(2)).unwrap_err().code, "unsupported_parameter");
        assert!(with("n", json!(1)).is_ok());
        assert_eq!(with("logprobs", json!(true)).unwrap_err().code, "unsupported_parameter");
        assert_eq!(with("response_format", json!({ "type": "json_object" })).unwrap().options.format, Format::Json);
        assert_eq!(with("response_format", json!({ "type": "json_schema", "json_schema": { "name": "k", "schema": { "type": "object" } } })).unwrap().options.format, Format::Schema(json!({ "type": "object" })));
        assert_eq!(with("response_format", json!({ "type": "json_schema" })).unwrap_err().code, "invalid_parameter");
        assert_eq!(with("response_format", json!({ "type": "json_schema", "json_schema": { "name": "k" } })).unwrap().options.format, Format::Json, "a schema is optional in OpenAI's json_schema");
        assert_eq!(with("response_format", json!({ "type": "json_schema", "json_schema": { "name": "k", "schema": "yok" } })).unwrap_err().code, "invalid_parameter");
        assert_eq!(with("response_format", json!({ "type": "grammar" })).unwrap_err().code, "unsupported_parameter");
        assert_eq!(with("response_format", json!({ "type": "text" })).unwrap().options.format, Format::Text);
        assert_eq!(with("tools", json!([{ "type": "function", "function": { "name": "x" } }])).unwrap().options.functions.len(), 1);
        assert_eq!(with("user", json!("  Ayşe   Yılmaz ")).unwrap().user.as_deref(), Some("Ayşe Yılmaz"));
        assert_eq!(with("user", json!("   ")).unwrap().user, None);
        assert_eq!(with("user", json!(42)).unwrap_err().code, "invalid_parameter");
    }

    #[test]
    fn client_functions_are_read_checked_and_chosen() {
        let weather = json!({ "type": "function", "function": { "name": "get_weather", "description": "Hava", "parameters": { "type": "object", "properties": { "city": { "type": "string" } } } } });
        let clock = json!({ "type": "function", "function": { "name": "clock" } });
        let base = |extra: Value| {
            let mut body = json!({ "messages": [{ "role": "user", "content": "Hava nasıl?" }], "tools": [weather.clone(), clock.clone()] });
            for (k, v) in extra.as_object().unwrap() {
                body[k] = v.clone();
            }
            parse(&body)
        };
        let o = base(json!({})).unwrap().options;
        assert_eq!((o.functions.len(), o.choice.clone(), o.parallel), (2, Choice::Auto, true));
        assert_eq!(o.functions[0].parameters["properties"]["city"]["type"], "string");
        assert_eq!(base(json!({ "tool_choice": "required" })).unwrap().options.choice, Choice::Required);
        assert_eq!(base(json!({ "tool_choice": { "type": "function", "function": { "name": "clock" } } })).unwrap().options.choice, Choice::Named("clock".into()));
        assert_eq!(base(json!({ "tool_choice": { "type": "function", "function": { "name": "yok" } } })).unwrap_err().code, "unknown_function");
        let allowed = base(json!({ "tool_choice": { "type": "allowed_tools", "allowed_tools": { "mode": "required", "tools": [{ "type": "function", "function": { "name": "clock" } }] } } })).unwrap().options;
        assert_eq!((allowed.functions.iter().map(|f| f.name.as_str()).collect::<Vec<_>>(), allowed.choice), (vec!["clock"], Choice::Required));
        assert_eq!(base(json!({ "tool_choice": { "type": "custom" } })).unwrap_err().code, "invalid_parameter");
        assert!(base(json!({ "tool_choice": "none" })).unwrap().options.tools_off);
        assert!(!base(json!({ "parallel_tool_calls": false })).unwrap().options.parallel);
        assert_eq!(base(json!({ "parallel_tool_calls": "evet" })).unwrap_err().code, "invalid_parameter");
        let only = |tools: Value| parse(&json!({ "messages": [{ "role": "user", "content": "a" }], "tools": tools }));
        assert_eq!(only(json!([{ "type": "custom", "custom": { "name": "x" } }])).unwrap_err().code, "unsupported_tool_type");
        assert_eq!(only(json!([{ "type": "function", "function": { "name": "hava durumu" } }])).unwrap_err().code, "invalid_function_name");
        assert_eq!(only(json!([clock.clone(), clock.clone()])).unwrap_err().code, "invalid_parameter");
        assert_eq!(only(json!([{ "type": "function", "function": { "name": "x", "parameters": "yok" } }])).unwrap_err().code, "invalid_parameter");
        assert_eq!(only(Value::Array(vec![clock.clone(); super::super::functions::MAX + 1])).unwrap_err().code, "too_many_functions");
        let old = parse(&json!({ "messages": [{ "role": "user", "content": "a" }], "functions": [{ "name": "clock", "parameters": { "type": "object", "properties": {} } }], "function_call": { "name": "clock" } })).unwrap().options;
        assert_eq!((old.functions.len(), old.functions[0].name.as_str(), old.choice.clone(), old.legacy, old.parallel), (1, "clock", Choice::Named("clock".into()), true, false), "the older functions map onto tools, one call at a time");
        assert!(parse(&json!({ "messages": [{ "role": "user", "content": "a" }], "functions": [{ "name": "clock" }], "function_call": "none" })).unwrap().options.tools_off);
        assert_eq!(parse(&json!({ "messages": [{ "role": "user", "content": "a" }], "functions": [{ "name": "clock" }], "function_call": { "name": "yok" } })).unwrap_err().code, "unknown_function");
        assert_eq!(parse(&json!({ "messages": [{ "role": "user", "content": "a" }], "functions": [{ "name": "clock" }], "tools": [clock.clone()] })).unwrap_err().code, "invalid_parameter");
        assert_eq!(parse(&json!({ "messages": [{ "role": "user", "content": "a" }], "functions": [{ "name": "clock" }], "function_call": "auto", "tool_choice": "auto" })).unwrap_err().code, "invalid_parameter");
        assert_eq!(parse(&json!({ "messages": [{ "role": "user", "content": "a" }], "functions": "x" })).unwrap_err().code, "invalid_parameter");
        assert!(parse(&json!({ "messages": [{ "role": "user", "content": "a" }], "tool_choice": "required" })).unwrap().options.choice == Choice::Auto, "required without functions of the client changes nothing");
    }

    #[test]
    fn function_results_at_the_end_continue_the_turn_that_called_them() {
        let body = json!({ "messages": [
            { "role": "system", "content": "x" },
            { "role": "user", "content": "İzmir'de hava nasıl?" },
            { "role": "assistant", "content": null, "tool_calls": [{ "id": "c1", "type": "function", "function": { "name": "get_weather", "arguments": "{\"city\":\"İzmir\"}" } }, { "id": "c2", "type": "function", "function": { "name": "clock", "arguments": "" } }] },
            { "role": "tool", "tool_call_id": "c1", "content": "24 derece, güneşli" },
            { "role": "tool", "tool_call_id": "c2", "content": [{ "type": "text", "text": "14:05" }] }
        ] });
        let parsed = parse(&body).unwrap();
        assert_eq!(parsed.asked, "İzmir'de hava nasıl?", "the person's question stays what was asked");
        assert!(parsed.text.contains("24 derece, güneşli") && parsed.text.contains("14:05") && parsed.text.contains("`get_weather`") && parsed.text.contains("`clock`"), "{}", parsed.text);
        assert_eq!(parsed.history.len(), 2);
        assert_eq!(parsed.history[1].0, "assistant");
        assert!(parsed.history[1].1.contains("{\"city\":\"İzmir\"}") && parsed.history[1].1.contains("`clock`") && parsed.history[1].1.contains("{}"), "{:?}", parsed.history);
        let legacy = parse(&json!({ "messages": [{ "role": "user", "content": "a" }, { "role": "assistant", "content": "", "function_call": { "name": "f", "arguments": "{}" } }, { "role": "function", "name": "f", "content": "sonuç" }] })).unwrap();
        assert!(legacy.text.contains("sonuç") && legacy.text.contains("`f`"), "{}", legacy.text);
        assert_eq!(parse(&json!({ "messages": [{ "role": "user", "content": "a" }, { "role": "assistant", "content": "b" }] })).unwrap_err().code, "last_message_not_user");
    }

    #[test]
    fn a_fenced_json_answer_is_unwrapped_and_other_text_is_left_alone() {
        assert_eq!(unfence("```json\n{\"a\": 1}\n```"), "{\"a\": 1}");
        assert_eq!(unfence("  ```\n[1, 2]\n```  "), "[1, 2]");
        assert_eq!(unfence("{\"a\": 1}"), "{\"a\": 1}");
        assert_eq!(unfence("Önce ```kod``` sonra"), "Önce ```kod``` sonra");
        let mut held = Answer::holding(true);
        held.push(TurnEvent::ToolResult { id: "1".into(), text: "...".into(), is_error: false });
        assert_eq!(held.push(TurnEvent::TextDelta("x".repeat(400))), None, "a JSON answer is sent whole");
        assert_eq!(held.finish().1.map(|t| t.len()), Some(400));
        let calls = vec![super::super::functions::Call { id: "call_1".into(), name: "clock".into(), arguments: "{}".into() }];
        let done = handed("chatcmpl-1", 1, "", &calls, false, usage(None));
        assert_eq!((done["choices"][0]["finish_reason"].as_str(), done["choices"][0]["message"]["content"].is_null(), done["choices"][0]["message"]["tool_calls"][0]["function"]["name"].as_str()), (Some("tool_calls"), true, Some("clock")));
        assert_eq!(call_deltas(&calls, false)["tool_calls"][0]["index"], 0);
        let old = handed("chatcmpl-1", 1, "Bakıyorum.", &calls, true, usage(None));
        assert_eq!((old["choices"][0]["finish_reason"].as_str(), old["choices"][0]["message"]["content"].as_str(), old["choices"][0]["message"]["function_call"]["name"].as_str(), old["choices"][0]["message"].get("tool_calls").is_none()), (Some("function_call"), Some("Bakıyorum."), Some("clock"), true));
        assert_eq!(call_deltas(&calls, true)["function_call"]["arguments"], "{}");
        let mut before = Answer::default();
        before.push(TurnEvent::TextDelta("Hemen bakıyorum.".into()));
        before.push(TurnEvent::TextBlock("Hemen bakıyorum.".into()));
        assert_eq!(before.said(), "Hemen bakıyorum.", "what the engine wrote before a call");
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
