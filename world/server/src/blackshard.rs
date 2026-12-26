use std::time::Duration;

use futures_util::StreamExt;
use reqwest::StatusCode;
use serde_json::Value;

pub enum Probe {
    Answered(StatusCode),
    Silent,
}

pub enum Check {
    Valid,
    Invalid,
    Expired,
    Limited(Option<u64>),
    SignedOut,
    ApiOff,
    Foreign,
    Unreachable,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Listed {
    pub status: u16,
    pub code: Option<String>,
    pub ours: bool,
    pub blocker: Option<String>,
    pub retry_after: Option<u64>,
}

#[derive(Debug, PartialEq)]
pub enum Streamed {
    Done {
        text: String,
        usage: Option<Value>,
    },
    Broken {
        text: String,
    },
    ModelError {
        text: String,
        message: Option<String>,
    },
    Refused {
        status: StatusCode,
        code: Option<String>,
        message: Option<String>,
        retry_after: Option<u64>,
    },
    Stopped {
        text: String,
    },
    Unreachable,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Service {
    On,
    Off,
    Unknown,
}

pub struct Fetched {
    pub bytes: Vec<u8>,
    pub mime: String,
    pub name: Option<String>,
}

#[derive(Clone, Copy, Debug)]
pub struct Pace {
    pub open: Duration,
    pub idle: Duration,
    pub line_bytes: usize,
    pub text_bytes: usize,
}

impl Pace {
    pub fn of(rules: &crate::rules::Rules) -> Pace {
        Pace {
            open: Duration::from_millis(rules.stream_open_ms),
            idle: Duration::from_millis(rules.stream_idle_ms),
            line_bytes: rules.stream_line_bytes,
            text_bytes: rules.stream_text_bytes,
        }
    }
}

pub fn client(rules: &crate::rules::Rules) -> reqwest::Client {
    reqwest::Client::builder()
        .user_agent(crate::rules::USER_AGENT)
        .connect_timeout(Duration::from_millis(rules.connect_ms))
        .build()
        .unwrap_or_default()
}

pub enum Piece<'a> {
    First,
    Text(&'a str),
}

fn url(base_url: &str, path: &str) -> String {
    format!("{}{path}", base_url.trim_end_matches('/'))
}

pub async fn models(http: &reqwest::Client, base_url: &str, key: Option<&str>, wait: Duration) -> Probe {
    let mut request = http.get(url(base_url, "/v1/models")).timeout(wait);
    if let Some(key) = key {
        request = request.bearer_auth(key);
    }
    match request.send().await {
        Ok(response) => Probe::Answered(response.status()),
        Err(_) => Probe::Silent,
    }
}

pub fn read_list(status: StatusCode, retry_after: Option<u64>, body: &[u8], model: &str) -> Listed {
    let value: Value = serde_json::from_slice(body).unwrap_or(Value::Null);
    let text = |pointer: &str| value.pointer(pointer).and_then(Value::as_str).map(str::to_string);
    let ours = value
        .get("data")
        .and_then(Value::as_array)
        .is_some_and(|all| all.iter().any(|m| m.get("id").and_then(Value::as_str) == Some(model)));
    Listed {
        status: status.as_u16(),
        code: text("/error/code"),
        ours,
        blocker: text("/blocker"),
        retry_after,
    }
}

pub async fn list(http: &reqwest::Client, base_url: &str, key: Option<&str>, wait: Duration, model: &str) -> Option<Listed> {
    ask(http, base_url, "/v1/models", key, wait, model).await
}

pub fn service(listed: Option<&Listed>) -> Service {
    let code = listed.and_then(|l| l.code.as_deref());
    match listed.map(|l| l.status) {
        Some(401 | 403) if matches!(code, Some(crate::rules::INVALID_KEY_CODE) | Some(crate::rules::EXPIRED_KEY_CODE)) => Service::On,
        Some(404) if code == Some(crate::rules::NOT_FOUND_CODE) => Service::Off,
        _ => Service::Unknown,
    }
}

pub async fn mcp_service(http: &reqwest::Client, base_url: &str, wait: Duration) -> Service {
    service(
        ask(http, base_url, crate::rules::MCP_PATH, None, wait, crate::rules::RULES.model)
            .await
            .as_ref(),
    )
}

async fn ask(http: &reqwest::Client, base_url: &str, path: &str, key: Option<&str>, wait: Duration, model: &str) -> Option<Listed> {
    let mut request = http.get(url(base_url, path)).timeout(wait);
    if let Some(key) = key {
        request = request.bearer_auth(key);
    }
    let response = request.send().await.ok()?;
    let status = response.status();
    let retry_after = response
        .headers()
        .get(reqwest::header::RETRY_AFTER)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.trim().parse::<u64>().ok());
    let body = response.bytes().await.map(|b| b.to_vec()).unwrap_or_default();
    Some(read_list(status, retry_after, &body, model))
}

pub fn judge(listed: Option<&Listed>) -> Check {
    let Some(listed) = listed else { return Check::Unreachable };
    match listed.status {
        200 => Check::Valid,
        401 | 403 if listed.code.as_deref() == Some(crate::rules::EXPIRED_KEY_CODE) => Check::Expired,
        401 | 403 => Check::Invalid,
        429 => Check::Limited(listed.retry_after),
        crate::rules::SIGNED_OUT_STATUS => Check::SignedOut,
        404 if listed.code.as_deref() == Some(crate::rules::NOT_FOUND_CODE) => Check::ApiOff,
        _ => Check::Foreign,
    }
}

pub fn signed_out(status: u16, body: &Value) -> bool {
    status == crate::rules::SIGNED_OUT_STATUS && body.pointer("/error/code").and_then(Value::as_str) == Some(crate::rules::SIGNED_OUT_CODE)
}

pub async fn check_key(http: &reqwest::Client, base_url: &str, key: &str, wait: Duration) -> Check {
    judge(list(http, base_url, Some(key), wait, crate::rules::RULES.model).await.as_ref())
}

fn read_line(line: &str, text: &mut String, usage: &mut Option<Value>, on: &mut impl FnMut(Piece<'_>)) -> Option<Streamed> {
    let data = line.strip_prefix("data:")?.trim_start();
    if data == "[DONE]" {
        return Some(Streamed::Done {
            text: std::mem::take(text),
            usage: usage.take(),
        });
    }
    let value: Value = serde_json::from_str(data).ok()?;
    if let Some(error) = value.get("error") {
        return Some(Streamed::ModelError {
            text: std::mem::take(text),
            message: error.get("message").and_then(Value::as_str).map(str::to_string),
        });
    }
    if let Some(found) = value.get("usage").filter(|u| u.is_object()) {
        *usage = Some(found.clone());
    }
    if let Some(piece) = value.pointer("/choices/0/delta/content").and_then(Value::as_str).filter(|p| !p.is_empty()) {
        text.push_str(piece);
        on(Piece::Text(piece));
    }
    None
}

fn refusal(status: StatusCode, headers: &reqwest::header::HeaderMap, body: &[u8]) -> Streamed {
    let value = serde_json::from_slice::<Value>(body).ok();
    let text = |pointer: &str| value.as_ref().and_then(|v| v.pointer(pointer).and_then(Value::as_str).map(str::to_string));
    let (code, message) = (text("/error/code"), text("/error/message"));
    let retry_after = headers
        .get(reqwest::header::RETRY_AFTER)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.trim().parse::<u64>().ok());
    Streamed::Refused {
        status,
        code,
        message,
        retry_after,
    }
}

pub async fn stream_chat(
    http: &reqwest::Client,
    base_url: &str,
    key: &str,
    body: &Value,
    mut stop: tokio::sync::watch::Receiver<bool>,
    pace: Pace,
    mut on: impl FnMut(Piece<'_>),
) -> Streamed {
    let text = String::new();
    let sending = http.post(url(base_url, "/v1/chat/completions")).bearer_auth(key).json(body).send();
    let response = tokio::select! {
        sent = tokio::time::timeout(pace.open, sending) => match sent {
            Ok(Ok(response)) => response,
            Ok(Err(_)) => return Streamed::Unreachable,
            Err(_) => return Streamed::Broken { text },
        },
        _ = stop.wait_for(|s| *s) => return Streamed::Stopped { text },
    };
    if !response.status().is_success() {
        let status = response.status();
        let headers = response.headers().clone();
        let body = tokio::select! {
            body = tokio::time::timeout(pace.idle, capped(response, pace.line_bytes)) => body.unwrap_or_default(),
            _ = stop.wait_for(|s| *s) => return Streamed::Stopped { text },
        };
        return refusal(status, &headers, &body);
    }
    let mut stream = response.bytes_stream();
    let mut reader = Reader::new(&pace, text);
    loop {
        let chunk = tokio::select! {
            chunk = tokio::time::timeout(pace.idle, stream.next()) => match chunk {
                Ok(chunk) => chunk,
                Err(_) => return reader.broken(),
            },
            _ = stop.wait_for(|s| *s) => return Streamed::Stopped { text: reader.text },
        };
        let Some(Ok(chunk)) = chunk else { return reader.broken() };
        if let Some(end) = reader.feed(&chunk, &mut on) {
            return end;
        }
    }
}

pub struct Reader {
    buffer: Vec<u8>,
    pub text: String,
    usage: Option<Value>,
    first: bool,
    line_bytes: usize,
    text_bytes: usize,
}

impl Reader {
    pub fn new(pace: &Pace, text: String) -> Reader {
        Reader {
            buffer: Vec::new(),
            text,
            usage: None,
            first: true,
            line_bytes: pace.line_bytes,
            text_bytes: pace.text_bytes,
        }
    }

    pub fn broken(&mut self) -> Streamed {
        Streamed::Broken {
            text: std::mem::take(&mut self.text),
        }
    }

    pub fn feed(&mut self, chunk: &[u8], on: &mut impl FnMut(Piece<'_>)) -> Option<Streamed> {
        self.buffer.extend_from_slice(chunk);
        let mut start = 0;
        while let Some(at) = self.buffer[start..].iter().position(|b| *b == b'\n') {
            let end = start + at;
            if end - start > self.line_bytes {
                return Some(self.broken());
            }
            let line = String::from_utf8_lossy(&self.buffer[start..end]).trim_end_matches('\r').to_string();
            start = end + 1;
            if self.first && line.starts_with("data:") {
                self.first = false;
                on(Piece::First);
            }
            if let Some(end) = read_line(&line, &mut self.text, &mut self.usage, on) {
                return Some(end);
            }
            if self.text.len() > self.text_bytes {
                return Some(self.broken());
            }
        }
        self.buffer.drain(..start);
        (self.buffer.len() > self.line_bytes).then(|| self.broken())
    }
}

async fn capped(response: reqwest::Response, most: usize) -> Vec<u8> {
    let mut stream = response.bytes_stream();
    let mut bytes = Vec::new();
    while let Some(Ok(chunk)) = stream.next().await {
        bytes.extend_from_slice(&chunk);
        if bytes.len() > most {
            bytes.truncate(most);
            break;
        }
    }
    bytes
}

pub async fn body_within(response: reqwest::Response, most: usize) -> Option<Vec<u8>> {
    let mut stream = response.bytes_stream();
    let mut bytes = Vec::new();
    while let Some(chunk) = stream.next().await {
        bytes.extend_from_slice(&chunk.ok()?);
        if bytes.len() > most {
            return None;
        }
    }
    Some(bytes)
}

pub async fn json_answer(response: reqwest::Response, most: usize) -> Result<Value, crate::text::Code> {
    let mut stream = response.bytes_stream();
    let mut bytes = Vec::new();
    while let Some(chunk) = stream.next().await {
        bytes.extend_from_slice(&chunk.map_err(|_| crate::text::Code::Unreachable)?);
        if bytes.len() > most {
            return Err(crate::text::Code::NotBlackshard);
        }
    }
    serde_json::from_slice(&bytes).map_err(|_| crate::text::Code::NotBlackshard)
}

pub async fn json_of(response: reqwest::Response, most: usize) -> Option<Value> {
    serde_json::from_slice(&body_within(response, most).await?).ok()
}

pub fn idle_bounded<S, E>(stream: S, idle: Duration) -> impl futures_util::Stream<Item = Result<axum::body::Bytes, std::io::Error>> + Send
where
    S: futures_util::Stream<Item = Result<axum::body::Bytes, E>> + Send + Unpin + 'static,
    E: std::error::Error + Send + Sync + 'static,
{
    futures_util::stream::unfold(Some(stream), move |state| async move {
        let mut stream = state?;
        match tokio::time::timeout(idle, stream.next()).await {
            Ok(Some(Ok(chunk))) => Some((Ok(chunk), Some(stream))),
            Ok(Some(Err(e))) => Some((Err(std::io::Error::other(e)), None)),
            Ok(None) => None,
            Err(_) => Some((Err(std::io::Error::new(std::io::ErrorKind::TimedOut, "upstream went quiet")), None)),
        }
    })
}

pub fn file_name(headers: &reqwest::header::HeaderMap) -> Option<String> {
    let value = headers.get(reqwest::header::CONTENT_DISPOSITION)?.to_str().ok()?;
    let start = value.find("filename=")? + "filename=".len();
    let name = value[start..].split(';').next()?.trim().trim_matches('"').to_string();
    (!name.is_empty()).then_some(name)
}

pub async fn open_file(http: &reqwest::Client, link: &str, key: &str, wait: Duration, range: Option<&str>, head: bool) -> Option<reqwest::Response> {
    let mut request = if head { http.head(link) } else { http.get(link) }.bearer_auth(key);
    if let Some(range) = range {
        request = request.header(reqwest::header::RANGE, range);
    }
    let response = tokio::time::timeout(wait, request.send()).await.ok()?.ok()?;
    let status = response.status();
    (status.is_success() || status == reqwest::StatusCode::RANGE_NOT_SATISFIABLE).then_some(response)
}

pub async fn fetch_file(http: &reqwest::Client, link: &str, key: &str, wait: Duration, most: usize) -> Option<Fetched> {
    let response = http.get(link).bearer_auth(key).timeout(wait).send().await.ok()?;
    if !response.status().is_success() {
        return None;
    }
    let mime = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(|v| v.split(';').next().unwrap_or("").trim().to_string())
        .filter(|v| !v.is_empty())
        .unwrap_or_else(|| "application/octet-stream".to_string());
    let name = file_name(response.headers());
    let mut stream = response.bytes_stream();
    let mut bytes = Vec::new();
    while let Some(chunk) = stream.next().await {
        bytes.extend_from_slice(&chunk.ok()?);
        if bytes.len() > most {
            return None;
        }
    }
    Some(Fetched { bytes, mime, name })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stream_lines_add_up_to_the_answer_and_keep_alives_are_skipped() {
        let mut text = String::new();
        let mut usage = None;
        let mut seen = Vec::new();
        let mut on = |p: Piece<'_>| {
            if let Piece::Text(t) = p {
                seen.push(t.to_string());
            }
        };
        assert!(read_line(": keep-alive", &mut text, &mut usage, &mut on).is_none());
        assert!(read_line(
            "data: {\"choices\":[{\"delta\":{\"role\":\"assistant\",\"content\":\"\"}}]}",
            &mut text,
            &mut usage,
            &mut on
        )
        .is_none());
        assert!(read_line("data: {\"choices\":[{\"delta\":{\"content\":\"Mer\"}}]}", &mut text, &mut usage, &mut on).is_none());
        assert!(read_line("data: {\"choices\":[{\"delta\":{\"content\":\"haba\"}}]}", &mut text, &mut usage, &mut on).is_none());
        assert!(read_line("data: {\"choices\":[],\"usage\":{\"prompt_tokens\":3}}", &mut text, &mut usage, &mut on).is_none());
        let end = read_line("data: [DONE]", &mut text, &mut usage, &mut on).unwrap();
        assert_eq!(
            end,
            Streamed::Done {
                text: "Merhaba".into(),
                usage: Some(serde_json::json!({ "prompt_tokens": 3 }))
            }
        );
        assert_eq!(seen, vec!["Mer", "haba"]);
    }

    #[test]
    fn the_model_list_tells_blackshard_from_any_other_server_and_an_expired_key_from_a_wrong_one() {
        let ready = read_list(
            StatusCode::OK,
            None,
            br#"{"object":"list","data":[{"id":"blackshard","object":"model"}]}"#,
            "blackshard",
        );
        assert!(ready.ours && ready.blocker.is_none());
        assert!(matches!(judge(Some(&ready)), Check::Valid));
        let blocked = read_list(
            StatusCode::OK,
            None,
            br#"{"object":"list","data":[{"id":"blackshard"}],"blocker":"no_api_model"}"#,
            "blackshard",
        );
        assert_eq!(blocked.blocker.as_deref(), Some("no_api_model"));
        let other = read_list(StatusCode::OK, None, br#"{"object":"list","data":[{"id":"gpt-4o"}]}"#, "blackshard");
        assert!(!other.ours);
        let expired = read_list(StatusCode::UNAUTHORIZED, None, br#"{"error":{"code":"expired_api_key"}}"#, "blackshard");
        assert!(matches!(judge(Some(&expired)), Check::Expired));
        let wrong = read_list(StatusCode::UNAUTHORIZED, None, br#"{"error":{"code":"invalid_api_key"}}"#, "blackshard");
        assert!(matches!(judge(Some(&wrong)), Check::Invalid));
        let limited = read_list(
            StatusCode::TOO_MANY_REQUESTS,
            Some(12),
            br#"{"error":{"code":"rate_limit_exceeded"}}"#,
            "blackshard",
        );
        assert!(matches!(judge(Some(&limited)), Check::Limited(Some(12))));
        let answered = |status: StatusCode, body: &[u8]| judge(Some(&read_list(status, None, body, "blackshard")));
        assert!(matches!(
            answered(StatusCode::SERVICE_UNAVAILABLE, br#"{"error":{"code":"signed_out"}}"#),
            Check::SignedOut
        ));
        assert!(
            matches!(
                answered(StatusCode::SERVICE_UNAVAILABLE, br#"{"error":{"code":"unavailable"}}"#),
                Check::SignedOut
            ),
            "an older BlackShard says a locked profile is unavailable"
        );
        assert!(matches!(answered(StatusCode::NOT_FOUND, br#"{"error":{"code":"not_found"}}"#), Check::ApiOff));
        assert!(matches!(answered(StatusCode::NOT_FOUND, b""), Check::Foreign));
        assert!(matches!(answered(StatusCode::INTERNAL_SERVER_ERROR, b"oops"), Check::Foreign));
        assert!(matches!(answered(StatusCode::BAD_GATEWAY, b""), Check::Foreign));
        assert!(
            matches!(judge(None), Check::Unreachable),
            "only a BlackShard that doesn't answer at all is unreachable"
        );
        assert!(signed_out(503, &serde_json::json!({ "error": { "code": "signed_out" } })));
        assert!(!signed_out(503, &serde_json::json!({ "error": { "code": "unavailable" } })));
        assert!(!signed_out(401, &serde_json::json!({ "error": { "code": "signed_out" } })));
    }

    #[test]
    fn an_error_event_ends_the_stream_as_a_model_error() {
        let mut text = "yarım".to_string();
        let mut usage = None;
        let end = read_line(
            "data: {\"error\":{\"message\":\"Model düştü\",\"type\":\"server_error\",\"param\":null,\"code\":\"model_error\"}}",
            &mut text,
            &mut usage,
            &mut |_| {},
        )
        .unwrap();
        assert_eq!(
            end,
            Streamed::ModelError {
                text: "yarım".into(),
                message: Some("Model düştü".into())
            }
        );
    }
}
