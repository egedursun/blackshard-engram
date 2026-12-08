use std::sync::Arc;

use axum::body::Body;
use axum::extract::{Path, Query, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use tauri::Manager;

use super::{authorize, error_response, Ctx, RequestError};
use crate::state::AppState;
use crate::user_data::UserData;

const SECRET_SETTING: &str = "serve.file_secret";
const BLOCK: usize = 64;

fn hmac(key: &[u8], message: &[u8]) -> [u8; 32] {
    let mut block = [0u8; BLOCK];
    if key.len() > BLOCK {
        block[..32].copy_from_slice(&Sha256::digest(key));
    } else {
        block[..key.len()].copy_from_slice(key);
    }
    let inner: Vec<u8> = block.iter().map(|b| b ^ 0x36).collect();
    let outer: Vec<u8> = block.iter().map(|b| b ^ 0x5c).collect();
    let mut first = Sha256::new();
    first.update(&inner);
    first.update(message);
    let mut second = Sha256::new();
    second.update(&outer);
    second.update(first.finalize());
    second.finalize().into()
}

fn secret(data: &UserData) -> crate::error::AppResult<Vec<u8>> {
    let conn = data.conn()?;
    if let Some(existing) = crate::db::get_setting(&conn, SECRET_SETTING)?.and_then(|v| hex::decode(v).ok()).filter(|v| v.len() == 32) {
        return Ok(existing);
    }
    let fresh: Vec<u8> = (0..2).flat_map(|_| *uuid::Uuid::new_v4().as_bytes()).collect();
    crate::db::set_setting(&conn, SECRET_SETTING, &hex::encode(&fresh))?;
    Ok(fresh)
}

fn signature(key: &[u8], id: &str) -> String {
    hex::encode(&hmac(key, format!("drawing:{id}").as_bytes())[..16])
}

fn same(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

fn clean(value: Option<&HeaderValue>) -> Option<&str> {
    value
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.split(',').next())
        .map(str::trim)
        .filter(|h| !h.is_empty() && h.len() <= 255 && h.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | ':' | '-' | '[' | ']')))
}

fn origin(headers: &HeaderMap, port: u16) -> String {
    let fallback = format!("127.0.0.1:{port}");
    let forwarded = clean(headers.get("x-forwarded-host"));
    let host = forwarded.or_else(|| clean(headers.get(header::HOST))).unwrap_or(&fallback);
    let scheme = match headers.get("x-forwarded-proto").and_then(|v| v.to_str().ok()).and_then(|v| v.split(',').next()).map(|v| v.trim().to_ascii_lowercase()) {
        Some(p) if p == "https" => "https",
        _ => "http",
    };
    format!("{scheme}://{host}")
}

fn link(key: &[u8], headers: &HeaderMap, port: u16, id: &str) -> String {
    format!("{}/v1/files/{id}.png?sig={}", origin(headers, port), signature(key, id))
}

pub fn appended(data: &UserData, headers: &HeaderMap, port: u16, ids: &[String]) -> String {
    if ids.is_empty() {
        return String::new();
    }
    let drawn: Vec<crate::agent::drawings::Drawing> = {
        let Ok(conn) = data.conn() else { return String::new() };
        ids.iter().filter_map(|id| crate::agent::drawings::get_any(&conn, id).ok().flatten()).collect()
    };
    let Ok(key) = secret(data) else { return String::new() };
    let mut out = String::new();
    for drawing in drawn {
        let alt: String = drawing.title.chars().map(|c| if matches!(c, '[' | ']' | '\n' | '\r') { ' ' } else { c }).collect();
        out.push_str(&format!("\n\n![{}]({})", alt.trim(), link(&key, headers, port, &drawing.id)));
    }
    out
}

#[derive(Deserialize)]
pub struct Signed {
    sig: Option<String>,
}

fn not_found() -> RequestError {
    RequestError::new(404, "invalid_request_error", "file_not_found", crate::t!("core.serve.file_not_found"))
}

pub async fn file(State(ctx): State<Ctx>, Path(name): Path<String>, Query(signed): Query<Signed>, headers: HeaderMap) -> Response {
    let Some(id) = name.strip_suffix(".png").map(str::to_ascii_lowercase).filter(|id| crate::chat::store::is_id(id)) else {
        return error_response(&not_found());
    };
    let data: Arc<UserData> = match signed.sig.as_deref() {
        Some(sig) => {
            let state = ctx.app.state::<AppState>();
            let Ok(data) = state.active_data() else { return error_response(&not_found()) };
            if data.profile_id != ctx.owner {
                return error_response(&not_found());
            }
            let Ok(key) = secret(&data) else { return error_response(&not_found()) };
            if !same(sig, &signature(&key, &id)) {
                return error_response(&not_found());
            }
            data
        }
        None => match authorize(&ctx, &headers, 0).await {
            Ok((data, key)) => {
                let speaker = data.conn().ok().and_then(|c| super::store::key_speaker(&c, &key).ok().flatten());
                let viewer = crate::agent::Viewer { session: None, speaker, present: false, replies: true };
                let visible = data.conn().ok().and_then(|c| crate::agent::drawings::get(&c, &viewer, &id).ok().flatten()).is_some();
                if !visible {
                    return error_response(&not_found());
                }
                data
            }
            Err(e) => return error_response(&e),
        },
    };
    let path = {
        let Ok(conn) = data.conn() else { return error_response(&not_found()) };
        let Ok(Some(drawing)) = crate::agent::drawings::get_any(&conn, &id) else { return error_response(&not_found()) };
        crate::agent::drawings::file_path(&data, &drawing)
    };
    match tokio::fs::read(&path).await {
        Ok(bytes) => {
            let mut response = (StatusCode::OK, Body::from(bytes)).into_response();
            let headers = response.headers_mut();
            headers.insert(header::CONTENT_TYPE, HeaderValue::from_static("image/png"));
            headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("private, max-age=3600"));
            headers.insert("x-content-type-options", HeaderValue::from_static("nosniff"));
            response
        }
        Err(_) => error_response(&not_found()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hmac_matches_the_standard_and_signatures_are_tied_to_one_drawing() {
        let mac = hmac(b"key", b"The quick brown fox jumps over the lazy dog");
        assert_eq!(hex::encode(mac), "f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8", "RFC 2104 HMAC-SHA256 reference value");
        let key = [7u8; 32];
        let (a, b) = ("a".repeat(32), "b".repeat(32));
        assert_eq!(signature(&key, &a), signature(&key, &a));
        assert_ne!(signature(&key, &a), signature(&key, &b));
        assert_ne!(signature(&key, &a), signature(&[8u8; 32], &a));
        assert!(same(&signature(&key, &a), &signature(&key, &a)) && !same(&signature(&key, &a), &signature(&key, &b)));
        let mut headers = HeaderMap::new();
        headers.insert(header::HOST, HeaderValue::from_static("192.168.1.20:7731"));
        assert_eq!(origin(&headers, 7731), "http://192.168.1.20:7731");
        headers.insert(header::HOST, HeaderValue::from_static("evil.test/x?y"));
        assert_eq!(origin(&headers, 7731), "http://127.0.0.1:7731", "a host that could bend the link is replaced by this server's own address");
        headers.insert("x-forwarded-host", HeaderValue::from_static("twin.example.com"));
        headers.insert("x-forwarded-proto", HeaderValue::from_static("https"));
        assert_eq!(origin(&headers, 7731), "https://twin.example.com", "behind a proxy the link uses the address the client called");
    }
}
