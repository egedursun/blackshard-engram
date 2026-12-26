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
const TOOL_IMAGES: &str = "tool-images";
pub const TOOL_PREFIX: &str = "tool-";
const TOOL_IMAGES_KEPT: usize = crate::rules::LOCAL.hook_images_kept as usize;
const IMAGE_KINDS: [(&str, &str); 4] = [("image/png", "png"), ("image/jpeg", "jpg"), ("image/webp", "webp"), ("image/gif", "gif")];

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

fn song_signature(key: &[u8], id: &str) -> String {
    hex::encode(&hmac(key, format!("song:{id}").as_bytes())[..16])
}

fn piece_signature(key: &[u8], id: &str) -> String {
    hex::encode(&hmac(key, format!("artifact:{id}").as_bytes())[..16])
}

fn content_type(format: &str) -> &'static str {
    match format {
        "png" => "image/png",
        "jpg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "mp3" => "audio/mpeg",
        "pptx" => "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "xlsx" => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "csv" => "text/csv; charset=utf-8",
        "md" => "text/markdown; charset=utf-8",
        _ => "text/plain; charset=utf-8",
    }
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

pub fn appended(data: &UserData, headers: &HeaderMap, port: u16, ids: &[String], written: &[String]) -> String {
    if ids.is_empty() && written.is_empty() {
        return String::new();
    }
    let drawn: Vec<crate::agent::drawings::Drawing> = {
        let Ok(conn) = data.conn() else { return String::new() };
        ids.iter().filter_map(|id| crate::agent::drawings::get_any(&conn, id).ok().flatten()).collect()
    };
    let sung: Vec<crate::agent::songs::Song> = {
        let Ok(conn) = data.conn() else { return String::new() };
        ids.iter().filter_map(|id| crate::agent::songs::get_any(&conn, id).ok().flatten()).collect()
    };
    let pieces: Vec<crate::agent::artifacts::Artifact> = {
        let Ok(conn) = data.conn() else { return String::new() };
        written.iter().filter_map(|id| crate::agent::artifacts::get_any(&conn, id).ok().flatten()).collect()
    };
    let Ok(key) = secret(data) else { return String::new() };
    let clean = |title: &str| title.chars().map(|c| if matches!(c, '[' | ']' | '\n' | '\r' | '*') { ' ' } else { c }).collect::<String>().trim().to_string();
    let mut out = String::new();
    for drawing in drawn {
        out.push_str(&format!("\n\n![{}]({})", clean(&drawing.title), link(&key, headers, port, &drawing.id)));
    }
    for song in sung {
        out.push_str(&format!("\n\n**{}**: [MP3]({}/v1/files/{}.mp3?sig={})", clean(&song.title), origin(headers, port), song.id, song_signature(&key, &song.id)));
    }
    for piece in pieces {
        let links: Vec<String> = crate::agent::artifacts::formats(&piece).iter().map(|f| format!("[{}]({}/v1/files/{}.{f}?sig={})", f.to_uppercase(), origin(headers, port), piece.id, piece_signature(&key, &piece.id))).collect();
        out.push_str(&format!("\n\n**{}**: {}", clean(&piece.title), links.join(" · ")));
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

enum Served {
    Drawing(String),
    Song(String),
    Piece(String, String),
    Kept(String),
    Image(String, String),
}

fn tool_images(data: &UserData) -> std::path::PathBuf {
    crate::chat::chat_dir(data).join(TOOL_IMAGES)
}

fn prune_images(dir: &std::path::Path) {
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    let mut notes: Vec<(std::time::SystemTime, std::path::PathBuf)> = entries.flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|x| x == "json")).filter_map(|p| Some((std::fs::metadata(&p).and_then(|m| m.modified()).ok()?, p))).collect();
    if notes.len() <= TOOL_IMAGES_KEPT {
        return;
    }
    notes.sort();
    let extra = notes.len() - TOOL_IMAGES_KEPT;
    for (_, note) in notes.into_iter().take(extra) {
        for (_, ext) in IMAGE_KINDS {
            let _ = std::fs::remove_file(note.with_extension(ext));
        }
        let _ = std::fs::remove_file(note);
    }
}

pub fn keep_tool_image(data: &UserData, conversation: Option<&str>, key: Option<&str>, encoded: &str, mime: &str) -> Option<serde_json::Value> {
    use base64::Engine as _;
    let mime = mime.trim().to_ascii_lowercase();
    let ext = IMAGE_KINDS.iter().find(|(m, _)| *m == mime).map(|(_, e)| *e)?;
    let bytes = base64::engine::general_purpose::STANDARD.decode(encoded.trim()).ok().filter(|b| !b.is_empty())?;
    let dir = tool_images(data);
    std::fs::create_dir_all(&dir).ok()?;
    let id = crate::chat::store::new_id();
    std::fs::write(dir.join(format!("{id}.{ext}")), &bytes).ok()?;
    let note = serde_json::json!({ "conversation": conversation, "key": key, "mime": mime });
    std::fs::write(dir.join(format!("{id}.json")), note.to_string()).ok()?;
    prune_images(&dir);
    let mut out = serde_json::json!({ "url": format!("/v1/files/{TOOL_PREFIX}{id}.{ext}"), "mime": mime });
    if let Ok((width, height)) = image::ImageReader::new(std::io::Cursor::new(&bytes)).with_guessed_format().map_err(image::ImageError::IoError).and_then(|r| r.into_dimensions()) {
        out["width"] = serde_json::json!(width);
        out["height"] = serde_json::json!(height);
    }
    Some(out)
}

fn image_note(data: &UserData, id: &str) -> Option<serde_json::Value> {
    std::fs::read(tool_images(data).join(format!("{id}.json"))).ok().and_then(|raw| serde_json::from_slice(&raw).ok())
}

fn sees_image(data: &Arc<UserData>, key: &str, id: &str) -> bool {
    let Some(note) = image_note(data, id) else { return false };
    if note["key"].as_str() == Some(key) {
        return true;
    }
    let Some(conversation) = note["conversation"].as_str() else { return false };
    super::surface::Access::of(Arc::clone(data), Some(key), true).is_ok_and(|access| access.sees_conversation(conversation))
}

fn served(name: &str) -> Option<Served> {
    let (id, ext) = name.rsplit_once('.')?;
    let id = id.to_ascii_lowercase();
    let ext = ext.to_ascii_lowercase();
    if let Some(rest) = id.strip_prefix(TOOL_PREFIX) {
        return (crate::chat::store::is_id(rest) && IMAGE_KINDS.iter().any(|(_, e)| *e == ext)).then(|| Served::Image(rest.to_string(), ext));
    }
    if !crate::chat::store::is_id(&id) {
        return None;
    }
    Some(match ext.as_str() {
        "png" => Served::Drawing(id),
        "mp3" => Served::Song(id),
        _ => Served::Piece(id, ext),
    })
}

pub async fn file<R: tauri::Runtime>(State(ctx): State<Ctx<R>>, Path(name): Path<String>, Query(signed): Query<Signed>, headers: HeaderMap) -> Response {
    let Some(mut target) = served(&name) else { return error_response(&not_found()) };
    let id = match &target {
        Served::Drawing(id) | Served::Song(id) | Served::Piece(id, _) | Served::Kept(id) | Served::Image(id, _) => id.clone(),
    };
    let data: Arc<UserData> = match signed.sig.as_deref() {
        Some(sig) => {
            let state = ctx.app.state::<AppState>();
            let Some(data) = state.runtime(&ctx.owner).map(|r| Arc::clone(&r.data)) else { return error_response(&not_found()) };
            let Ok(key) = secret(&data) else { return error_response(&not_found()) };
            let expected = match &target {
                Served::Drawing(_) => signature(&key, &id),
                Served::Song(_) => song_signature(&key, &id),
                Served::Piece(..) | Served::Kept(_) => piece_signature(&key, &id),
                Served::Image(..) => return error_response(&not_found()),
            };
            if !same(sig, &expected) {
                return error_response(&not_found());
            }
            data
        }
        None => match authorize(&ctx, &headers, 0).await {
            Ok((data, key)) => {
                let speaker = data.conn().ok().and_then(|c| super::store::bound_speaker(&c, &key).ok().flatten());
                let viewer = crate::agent::Viewer { session: None, speaker, present: false, replies: true, works: false, own_conversation: false, specters: None };
                let visible = data.conn().ok().is_some_and(|c| match &target {
                    Served::Drawing(_) => crate::agent::drawings::get(&c, &viewer, &id).ok().flatten().is_some(),
                    Served::Song(_) => crate::agent::songs::get(&c, &viewer, &id).ok().flatten().is_some(),
                    Served::Piece(..) => crate::agent::artifacts::get(&c, &viewer, &id).ok().flatten().is_some(),
                    Served::Kept(_) => false,
                    Served::Image(..) => true,
                }) && (!matches!(target, Served::Image(..)) || sees_image(&data, &key, &id));
                if !visible {
                    if matches!(target, Served::Image(..)) || !received(&data, &key, &id) {
                        return error_response(&not_found());
                    }
                    target = Served::Kept(id.clone());
                }
                data
            }
            Err(e) => return error_response(&e),
        },
    };
    let (bytes, format) = match target {
        Served::Kept(id) => {
            let found = data.conn().ok().and_then(|c| crate::agent::get_any(&c, &id).ok().flatten());
            let Some(record) = found else { return error_response(&not_found()) };
            let Some(path) = crate::agent::original_path(&data, &record) else { return error_response(&not_found()) };
            let Ok(bytes) = tokio::fs::read(&path).await else { return error_response(&not_found()) };
            let mut response = (StatusCode::OK, Body::from(bytes)).into_response();
            let mime = record.mime.clone().unwrap_or_else(|| "application/octet-stream".to_string());
            let headers = response.headers_mut();
            headers.insert(header::CONTENT_TYPE, HeaderValue::from_str(&mime).unwrap_or(HeaderValue::from_static("application/octet-stream")));
            headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("private, no-cache"));
            headers.insert("x-content-type-options", HeaderValue::from_static("nosniff"));
            return response;
        }
        Served::Image(id, format) => match tokio::fs::read(tool_images(&data).join(format!("{id}.{format}"))).await {
            Ok(bytes) => (bytes, format),
            Err(_) => return error_response(&not_found()),
        },
        Served::Drawing(id) => {
            let path = {
                let Ok(conn) = data.conn() else { return error_response(&not_found()) };
                let Ok(Some(drawing)) = crate::agent::drawings::get_any(&conn, &id) else { return error_response(&not_found()) };
                crate::agent::drawings::file_path(&data, &drawing)
            };
            match tokio::fs::read(&path).await {
                Ok(bytes) => (bytes, "png".to_string()),
                Err(_) => return error_response(&not_found()),
            }
        }
        Served::Song(id) => {
            let path = {
                let Ok(conn) = data.conn() else { return error_response(&not_found()) };
                let Ok(Some(song)) = crate::agent::songs::get_any(&conn, &id) else { return error_response(&not_found()) };
                crate::agent::songs::file_path(&data, &song)
            };
            match tokio::fs::read(&path).await {
                Ok(bytes) => (bytes, "mp3".to_string()),
                Err(_) => return error_response(&not_found()),
            }
        }
        Served::Piece(id, format) => {
            let made = data.conn().ok().and_then(|conn| {
                let artifact = crate::agent::artifacts::get_any(&conn, &id).ok().flatten()?;
                let content = crate::agent::artifacts::content(&conn, &artifact.id, None).ok()?;
                Some((artifact, content))
            });
            let Some((artifact, content)) = made else { return error_response(&not_found()) };
            match crate::agent::artifacts::export_bytes(&artifact, &content, &format) {
                Ok(bytes) => {
                    let mut response = (StatusCode::OK, Body::from(bytes)).into_response();
                    let file = format!("{}.{format}", crate::agent::artifacts::base_name(&artifact));
                    let ascii: String = file
                        .chars()
                        .map(|c| match c {
                            'ç' => 'c',
                            'Ç' => 'C',
                            'ğ' => 'g',
                            'Ğ' => 'G',
                            'ı' => 'i',
                            'İ' => 'I',
                            'ö' => 'o',
                            'Ö' => 'O',
                            'ş' => 's',
                            'Ş' => 'S',
                            'ü' => 'u',
                            'Ü' => 'U',
                            c if c.is_ascii_alphanumeric() || " .-_".contains(c) => c,
                            _ => '_',
                        })
                        .collect();
                    let encoded: String = file.bytes().map(|b| if b.is_ascii_alphanumeric() || b"._-".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect();
                    if let Ok(value) = HeaderValue::from_str(&format!("attachment; filename=\"{ascii}\"; filename*=UTF-8''{encoded}")) {
                        response.headers_mut().insert(header::CONTENT_DISPOSITION, value);
                    }
                    return finish(response, &format);
                }
                Err(_) => return error_response(&not_found()),
            }
        }
    };
    finish((StatusCode::OK, Body::from(bytes)).into_response(), &format)
}

pub fn received(data: &Arc<UserData>, key: &str, id: &str) -> bool {
    let Ok(conn) = data.conn() else { return false };
    let Some(session) = crate::agent::get_any(&conn, id).ok().flatten().and_then(|r| r.session_id) else { return false };
    drop(conn);
    let Ok(access) = super::surface::Access::of(Arc::clone(data), Some(key), true) else { return false };
    let Ok(conn) = data.conn() else { return false };
    access.owns_engram_chat(&conn, &session) && attached_in(&conn, &session, id)
}

fn attached_in(conn: &rusqlite::Connection, session: &str, id: &str) -> bool {
    conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM chat_messages m, json_each(m.content, '$.attachments') a WHERE m.session_id = ?1 AND json_extract(m.content, '$.origin.kind') = 'collective_reply' AND json_extract(a.value, '$.id') = ?2)",
        rusqlite::params![session, id],
        |r| r.get::<_, bool>(0),
    )
    .unwrap_or(false)
}

fn finish(mut response: Response, format: &str) -> Response {
    let headers = response.headers_mut();
    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static(content_type(format)));
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("private, no-cache"));
    headers.insert("x-content-type-options", HeaderValue::from_static("nosniff"));
    response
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
        assert_ne!(signature(&key, &a), song_signature(&key, &a), "a drawing's link never opens a song with the same id");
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

#[cfg(test)]
mod link_tests {
    use super::*;

    #[test]
    fn file_names_and_origins_are_parsed_strictly() {
        let id = "ab".repeat(16);
        assert!(matches!(served(&format!("{id}.PNG")), Some(Served::Drawing(found)) if found == id));
        assert!(matches!(served(&format!("{}.mp3", id.to_uppercase())), Some(Served::Song(found)) if found == id));
        assert!(matches!(served(&format!("{id}.csv")), Some(Served::Piece(_, ext)) if ext == "csv"));
        for bad in ["noext", "../etc.png", "short.png", ".png"] {
            assert!(served(bad).is_none(), "{bad}");
        }
        let mut headers = HeaderMap::new();
        assert_eq!(origin(&headers, 7911), "http://127.0.0.1:7911");
        headers.insert(header::HOST, HeaderValue::from_static("laptop.local:7911"));
        assert_eq!(origin(&headers, 7911), "http://laptop.local:7911");
        headers.insert("x-forwarded-host", HeaderValue::from_static("api.example.com, proxy"));
        headers.insert("x-forwarded-proto", HeaderValue::from_static("HTTPS"));
        assert_eq!(origin(&headers, 7911), "https://api.example.com");
        headers.insert("x-forwarded-host", HeaderValue::from_static("evil\"><script>"));
        assert_eq!(origin(&headers, 7911), "https://laptop.local:7911", "a host with markup is ignored");
        assert_eq!(content_type("png"), "image/png");
        assert_eq!(content_type("xlsx"), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        assert_eq!(content_type("other"), "text/plain; charset=utf-8");
        assert!(same("abc", "abc") && !same("abc", "abd") && !same("abc", "ab"));
        assert_ne!(signature(b"k", &id), song_signature(b"k", &id), "a drawing link doesn't open a song");
        assert_eq!(hmac(&[7u8; 100], b"m"), hmac(&Sha256::digest([7u8; 100]), b"m"), "long keys are hashed first, as HMAC says");
    }

    mod integration {
        use super::*;
        use crate::collective::testkit;

        #[test]
        fn a_written_piece_gets_signed_links_for_each_of_its_formats() {
            let p = testkit::profile("serve-files");
            let conn = p.data.conn().unwrap();
            let author = crate::agent::Author { source: crate::agent::Source::Api, session: None, speaker: None };
            let piece = crate::agent::artifacts::create(&conn, &author, &crate::agent::artifacts::NewArtifact { kind: "sheet", language: None, title: "Bütçe [özet]", content: "a,b\n1,2\n" }, None, 1).unwrap();
            drop(conn);
            assert_eq!(appended(&p.data, &HeaderMap::new(), 7911, &[], &[]), "");
            let text = appended(&p.data, &HeaderMap::new(), 7911, &["cd".repeat(16)], std::slice::from_ref(&piece.id));
            assert!(text.contains("**Bütçe  özet**"), "{text}");
            assert!(text.contains(&format!("http://127.0.0.1:7911/v1/files/{}.xlsx?sig=", piece.id)) && text.contains(".csv?sig="), "{text}");
            let key = secret(&p.data).unwrap();
            assert_eq!(secret(&p.data).unwrap(), key, "the signing secret is kept");
            assert!(text.contains(&piece_signature(&key, &piece.id)));
        }
    }
}
