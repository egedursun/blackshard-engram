use std::sync::Arc;
use std::time::Duration;

use axum::extract::{Path, State};
use axum::http::header::{CACHE_CONTROL, CONTENT_SECURITY_POLICY, CONTENT_TYPE, X_CONTENT_TYPE_OPTIONS};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::app::App;
use crate::blackshard;
use crate::http::{failure, signed_in};
use crate::protocol::ToolImage;
use crate::request::is_image;
use crate::rules::BLACKSHARD_FILES;
use crate::store::Sql;
use crate::text::Code;

pub const IMAGES_MAX: usize = 24;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Kept {
    pub url: String,
    pub mime: String,
    #[serde(default)]
    pub width: Option<i64>,
    #[serde(default)]
    pub height: Option<i64>,
}

pub fn file_name(url: &str) -> Option<&str> {
    let name = url.strip_prefix(BLACKSHARD_FILES)?;
    let plain =
        !name.is_empty() && name.len() <= 160 && !name.starts_with('.') && name.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'));
    (plain && !name.contains("..")).then_some(name)
}

fn size(value: Option<&Value>) -> Option<i64> {
    value.and_then(Value::as_i64).filter(|n| *n > 0 && *n <= 100_000)
}

pub fn read(list: Option<&Value>) -> Vec<Kept> {
    list.and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|v| {
            let url = v.get("url").and_then(Value::as_str)?;
            let mime = v.get("mime").and_then(Value::as_str)?.trim().to_ascii_lowercase();
            (file_name(url).is_some() && is_image(&mime)).then(|| Kept {
                url: url.to_string(),
                mime,
                width: size(v.get("width")),
                height: size(v.get("height")),
            })
        })
        .take(IMAGES_MAX)
        .collect()
}

pub fn shown(stored: Option<&str>) -> Option<Vec<ToolImage>> {
    let kept: Vec<Kept> = serde_json::from_str(stored?).ok()?;
    let list: Vec<ToolImage> = kept
        .into_iter()
        .map(|k| ToolImage {
            mime: k.mime,
            width: k.width,
            height: k.height,
        })
        .collect();
    (!list.is_empty()).then_some(list)
}

pub fn keep(conn: &Connection, job_id: &str, call_id: &str, images: &[Kept]) -> Sql<()> {
    if images.is_empty() {
        return Ok(());
    }
    let text = serde_json::to_string(images).unwrap_or_default();
    conn.execute(
        "UPDATE activity_log SET images = ?3 WHERE job_id = ?1 AND call_id = ?2",
        params![job_id, call_id, text],
    )
    .map(|_| ())
}

pub fn kept(conn: &Connection, world_id: i64, record: i64, n: usize) -> Sql<Option<Kept>> {
    let stored: Option<Option<String>> = conn
        .query_row(
            "SELECT images FROM activity_log WHERE world_id = ?1 AND id = ?2",
            params![world_id, record],
            |r| r.get(0),
        )
        .optional()?;
    let list: Vec<Kept> = stored.flatten().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
    Ok(list.into_iter().nth(n))
}

pub async fn tool_image(State(app): State<Arc<App>>, headers: HeaderMap, Path((record, n)): Path<(i64, usize)>) -> Response {
    let session = match signed_in(&app, &headers) {
        Ok((_, s)) => s,
        Err(refused) => return refused,
    };
    let world = session.world_id;
    let found = app.db_async(move |conn| kept(conn, world, record, n)).await;
    let image = match found {
        Ok(Some(image)) => image,
        Ok(None) => return failure(Code::UnknownFile),
        Err(_) => return failure(Code::Storage),
    };
    let Some(name) = file_name(&image.url) else {
        return failure(Code::UnknownFile);
    };
    let Some(reach) = app.blocking(move |app| app.reach(&session)).await else {
        return failure(Code::WorldClosedNoKey);
    };
    let url = format!("{}{BLACKSHARD_FILES}{name}", reach.base_url.trim_end_matches('/'));
    let Some(fetched) = blackshard::fetch_file(
        &app.http,
        &url,
        &reach.key,
        Duration::from_millis(app.rules.file_fetch_ms),
        app.rules.file_fetch_bytes,
    )
    .await
    else {
        return failure(Code::UnknownFile);
    };
    let mime = if is_image(&fetched.mime) { fetched.mime } else { image.mime };
    (
        StatusCode::OK,
        [
            (CONTENT_TYPE, mime),
            (X_CONTENT_TYPE_OPTIONS, "nosniff".to_string()),
            (CONTENT_SECURITY_POLICY, "default-src 'none'; sandbox".to_string()),
            (CACHE_CONTROL, "private, max-age=600".to_string()),
        ],
        fetched.bytes,
    )
        .into_response()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_plain_blackshard_file_paths_with_image_types_are_kept() {
        let list = json!([
            { "url": "/v1/files/a1.png", "mime": "image/png", "width": 640, "height": 480 },
            { "url": "/v1/files/../secret", "mime": "image/png" },
            { "url": "https://elsewhere.example/x.png", "mime": "image/png" },
            { "url": "/v1/files/b2.jpg", "mime": "IMAGE/JPEG", "width": -3 },
            { "url": "/v1/files/c3.svg", "mime": "image/svg+xml" },
            { "url": "/v1/files/d4.txt" }
        ]);
        let kept = read(Some(&list));
        assert_eq!(kept.len(), 2);
        assert_eq!(
            kept[0],
            Kept {
                url: "/v1/files/a1.png".into(),
                mime: "image/png".into(),
                width: Some(640),
                height: Some(480)
            }
        );
        assert_eq!(kept[1].mime, "image/jpeg");
        assert_eq!(kept[1].width, None);
        assert!(read(None).is_empty() && read(Some(&json!("x"))).is_empty());
        let many: Vec<Value> = (0..40).map(|i| json!({ "url": format!("/v1/files/p{i}.png"), "mime": "image/png" })).collect();
        assert_eq!(read(Some(&Value::Array(many))).len(), IMAGES_MAX);
        let stored = serde_json::to_string(&kept).unwrap();
        let shown = shown(Some(&stored)).unwrap();
        assert_eq!(
            shown[0],
            ToolImage {
                mime: "image/png".into(),
                width: Some(640),
                height: Some(480)
            }
        );
        assert!(
            !serde_json::to_string(&shown).unwrap().contains("/v1/files"),
            "the screen never sees BlackShard's paths"
        );
        assert_eq!(super::shown(Some("[]")), None);
        assert_eq!(super::shown(None), None);
    }
}
