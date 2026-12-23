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
    Unreachable,
}

#[derive(Debug, PartialEq)]
pub enum Streamed {
    Done { text: String, usage: Option<Value> },
    Broken { text: String },
    ModelError { text: String },
    Refused { status: StatusCode },
    Unreachable,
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

pub async fn check_key(http: &reqwest::Client, base_url: &str, key: &str, wait: Duration) -> Check {
    match models(http, base_url, Some(key), wait).await {
        Probe::Answered(StatusCode::OK) => Check::Valid,
        Probe::Answered(StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN) => Check::Invalid,
        _ => Check::Unreachable,
    }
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
    if value.get("error").is_some() {
        return Some(Streamed::ModelError { text: std::mem::take(text) });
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

pub async fn stream_chat(http: &reqwest::Client, base_url: &str, key: &str, body: &Value, mut on: impl FnMut(Piece<'_>)) -> Streamed {
    let response = match http.post(url(base_url, "/v1/chat/completions")).bearer_auth(key).json(body).send().await {
        Ok(response) => response,
        Err(_) => return Streamed::Unreachable,
    };
    if !response.status().is_success() {
        return Streamed::Refused { status: response.status() };
    }
    let mut stream = response.bytes_stream();
    let mut buffer: Vec<u8> = Vec::new();
    let mut text = String::new();
    let mut usage = None;
    let mut first = true;
    while let Some(chunk) = stream.next().await {
        let Ok(chunk) = chunk else { return Streamed::Broken { text } };
        buffer.extend_from_slice(&chunk);
        while let Some(end) = buffer.iter().position(|b| *b == b'\n') {
            let raw: Vec<u8> = buffer.drain(..=end).collect();
            let line = String::from_utf8_lossy(&raw).trim_end_matches(['\r', '\n']).to_string();
            if first && line.starts_with("data:") {
                first = false;
                on(Piece::First);
            }
            if let Some(end) = read_line(&line, &mut text, &mut usage, &mut on) {
                return end;
            }
        }
    }
    Streamed::Broken { text }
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
    fn an_error_event_ends_the_stream_as_a_model_error() {
        let mut text = "yarım".to_string();
        let mut usage = None;
        let end = read_line("data: {\"error\":{\"code\":\"model_error\"}}", &mut text, &mut usage, &mut |_| {}).unwrap();
        assert_eq!(end, Streamed::ModelError { text: "yarım".into() });
    }
}
