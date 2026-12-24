use std::sync::Arc;
use std::time::Duration;

use axum::extract::rejection::QueryRejection;
use axum::extract::{Path, Query, State};
use axum::http::header::{CACHE_CONTROL, CONTENT_DISPOSITION, CONTENT_SECURITY_POLICY, CONTENT_TYPE, X_CONTENT_TYPE_OPTIONS};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use serde::Deserialize;

use crate::app::{App, Session};
use crate::blackshard;
use crate::conversations::encoded;
use crate::http::{failure, signed_in};
use crate::messages;
use crate::rules::BLACKSHARD_FILES;
use crate::text::Code;

#[derive(Debug, Default, Deserialize)]
pub struct ExportQuery {
    #[serde(default)]
    pub format: Option<String>,
    #[serde(default)]
    pub download: Option<u8>,
}

pub fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 80 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

pub fn valid_format(format: &str) -> bool {
    !format.is_empty() && format.len() <= 8 && format.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
}

pub fn binary(format: &str) -> bool {
    matches!(format, "xlsx" | "pptx")
}

fn mime_of(format: &str) -> &'static str {
    match format {
        "xlsx" => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "pptx" => "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        _ => "text/plain; charset=utf-8",
    }
}

pub struct Reach {
    pub base_url: String,
    pub key: String,
}

impl App {
    pub fn reach(&self, session: &Session) -> Option<Reach> {
        let key_row = messages::world_key(&self.db(), session.world_id).ok().flatten()?;
        let key = self.key_of(key_row)?;
        let link = self.link(session.connection_id)?;
        Some(Reach { base_url: link.base_url, key })
    }
}

pub async fn artifact(State(app): State<Arc<App>>, headers: HeaderMap, Path(id): Path<String>, query: Result<Query<ExportQuery>, QueryRejection>) -> Response {
    let session = match signed_in(&app, &headers) {
        Ok((_, s)) => s,
        Err(refused) => return refused,
    };
    let Ok(Query(asked)) = query else { return failure(Code::BadRequest) };
    let format = asked.format.unwrap_or_else(|| "md".to_string()).to_ascii_lowercase();
    if !valid_id(&id) || !valid_format(&format) {
        return failure(Code::BadRequest);
    }
    let Some(reach) = app.reach(&session) else { return failure(Code::Unreachable) };
    let url = format!("{}{BLACKSHARD_FILES}{id}.{format}", reach.base_url.trim_end_matches('/'));
    let Some(fetched) = blackshard::fetch_file(&app.http, &url, &reach.key, Duration::from_millis(app.rules.file_fetch_ms), app.rules.file_fetch_bytes).await else {
        return failure(Code::UnknownFile);
    };
    let download = asked.download == Some(1) || binary(&format);
    let name = fetched.name.unwrap_or_else(|| format!("{id}.{format}"));
    let disposition = format!("{}; filename*=UTF-8''{}", if download { "attachment" } else { "inline" }, encoded(&name));
    let mime = if download { mime_of(&format).to_string() } else { "text/plain; charset=utf-8".to_string() };
    (
        StatusCode::OK,
        [
            (CONTENT_TYPE, mime),
            (CONTENT_DISPOSITION, disposition),
            (X_CONTENT_TYPE_OPTIONS, "nosniff".to_string()),
            (CONTENT_SECURITY_POLICY, "default-src 'none'; sandbox".to_string()),
            (CACHE_CONTROL, "no-store".to_string()),
        ],
        fetched.bytes,
    )
        .into_response()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_plain_ids_and_short_formats_reach_blackshard() {
        assert!(valid_id("a1-B_2"));
        assert!(!valid_id("../x"));
        assert!(!valid_id(""));
        assert!(valid_format("xlsx"));
        assert!(valid_format("md"));
        assert!(!valid_format("x/y"));
        assert!(!valid_format("MD"));
        assert!(binary("pptx") && binary("xlsx") && !binary("csv"));
    }
}
