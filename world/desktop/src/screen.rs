use std::collections::HashSet;
use std::io::{Read, Seek, SeekFrom};
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use axum::http::header::{ACCEPT_RANGES, CACHE_CONTROL, CONTENT_RANGE, CONTENT_SECURITY_POLICY, CONTENT_TYPE, RANGE, X_CONTENT_TYPE_OPTIONS};
use axum::http::{HeaderMap, Method, StatusCode, Uri};
use axum::response::{IntoResponse, Response};
use axum::Router;

use crate::pack::Pack;
use crate::rules::MUSIC_STATE;

const RESERVED: [&str; 4] = ["/api/", "/ws", "/mcp", "/health"];
pub const PAGE: &str = "/index.html";
pub const MUSIC: &str = "/music/";
pub const SFX: &str = "/sfx/";
pub const MUSIC_MIME: &str = "audio/ogg";
pub const MUSIC_NAME_MAX: usize = 96;
pub const MUSIC_CACHE: &str = "public, max-age=86400";

pub struct Asset {
    pub bytes: Vec<u8>,
    pub mime: String,
}

pub trait Assets: Send + Sync + 'static {
    fn asset(&self, path: &str) -> Option<Asset>;
}

pub struct Bundle<R: tauri::Runtime> {
    resolver: tauri::AssetResolver<R>,
    keys: HashSet<String>,
}

impl<R: tauri::Runtime> Bundle<R> {
    pub fn new(resolver: tauri::AssetResolver<R>) -> Bundle<R> {
        let keys = resolver.iter().map(|(key, _)| format!("/{}", key.trim_start_matches('/'))).collect();
        Bundle { resolver, keys }
    }
}

impl<R: tauri::Runtime> Assets for Bundle<R> {
    fn asset(&self, path: &str) -> Option<Asset> {
        if !self.keys.contains(path) {
            return None;
        }
        self.resolver.get(path.to_string()).map(|a| Asset {
            bytes: a.bytes,
            mime: a.mime_type,
        })
    }
}

pub fn is_asset(path: &str) -> bool {
    path.rsplit('/').next().is_some_and(|last| last.contains('.'))
}

pub fn policy(addr: SocketAddr) -> String {
    let port = addr.port();
    [
        "default-src 'self'".to_string(),
        "script-src 'self'".to_string(),
        "style-src 'self' 'unsafe-inline'".to_string(),
        "img-src 'self' data: blob:".to_string(),
        "media-src 'self' data: blob:".to_string(),
        "font-src 'self' data:".to_string(),
        format!("connect-src 'self' ws://127.0.0.1:{port} ws://localhost:{port} ipc: http://ipc.localhost"),
        "worker-src 'self' blob:".to_string(),
        "object-src 'none'".to_string(),
        "base-uri 'self'".to_string(),
        "form-action 'self'".to_string(),
        "frame-ancestors 'none'".to_string(),
    ]
    .join("; ")
}

#[derive(Clone, Default)]
pub struct Media {
    pub music: Option<Arc<Pack>>,
    pub sfx: Option<PathBuf>,
}

impl Media {
    fn file(&self, path: &str) -> Option<Option<PathBuf>> {
        if path.starts_with(MUSIC) {
            Some(self.music.as_deref().and_then(|p| music_file(p, path)))
        } else if path.starts_with(SFX) {
            Some(self.sfx.as_deref().and_then(|d| sfx_file(d, path)))
        } else {
            None
        }
    }
}

pub fn router(assets: impl Assets, addr: SocketAddr, media: Media) -> Router {
    let assets: Arc<dyn Assets> = Arc::new(assets);
    let policy: Arc<str> = policy(addr).into();
    let media: Arc<Media> = Arc::new(media);
    Router::new().fallback(move |method: Method, uri: Uri, headers: HeaderMap| {
        let assets = Arc::clone(&assets);
        let policy = Arc::clone(&policy);
        let media = Arc::clone(&media);
        async move {
            if let (Some(pack), MUSIC_STATE) = (media.music.as_ref(), uri.path()) {
                return ([(CONTENT_TYPE, "application/json"), (CACHE_CONTROL, "no-store")], pack.state()).into_response();
            }
            if let Some(file) = media.file(uri.path()) {
                let range = headers.get(RANGE).and_then(|v| v.to_str().ok());
                return media_answer(file, &method, range);
            }
            serve(assets.as_ref(), &policy, &method, uri.path())
        }
    })
}

fn media_stem<'a>(prefix: &str, path: &'a str) -> Option<&'a str> {
    let name = path.strip_prefix(prefix)?;
    let stem = name.strip_suffix(".opus")?;
    let plain = !stem.is_empty()
        && name.len() <= MUSIC_NAME_MAX
        && !stem.starts_with('-')
        && stem.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
    plain.then_some(stem)
}

pub fn music_file(pack: &Pack, path: &str) -> Option<PathBuf> {
    media_stem(MUSIC, path).and_then(|stem| pack.file(stem))
}

pub fn sfx_file(dir: &Path, path: &str) -> Option<PathBuf> {
    media_stem(SFX, path).map(|stem| dir.join(format!("{stem}.opus"))).filter(|p| p.is_file())
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Ranged {
    Whole,
    Part(u64, u64),
    Bad,
}

pub fn byte_range(header: Option<&str>, len: u64) -> Ranged {
    let Some(spec) = header.map(str::trim).and_then(|h| h.strip_prefix("bytes=")) else {
        return Ranged::Whole;
    };
    if spec.contains(',') || len == 0 {
        return Ranged::Bad;
    }
    let Some((a, b)) = spec.split_once('-') else {
        return Ranged::Bad;
    };
    let number = |t: &str| t.trim().parse::<u64>().ok();
    let span = match (a.trim(), b.trim()) {
        ("", n) => number(n).filter(|n| *n > 0).map(|n| (len.saturating_sub(n), len - 1)),
        (s, "") => number(s).map(|s| (s, len - 1)),
        (s, e) => number(s).zip(number(e)).map(|(s, e)| (s, e.min(len - 1))),
    };
    match span {
        Some((start, end)) if start <= end && start < len => Ranged::Part(start, end),
        _ => Ranged::Bad,
    }
}

fn media_answer(file: Option<PathBuf>, method: &Method, range: Option<&str>) -> Response {
    if method != Method::GET && method != Method::HEAD {
        return StatusCode::METHOD_NOT_ALLOWED.into_response();
    }
    let Some(file) = file else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let Ok(mut f) = std::fs::File::open(&file) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let len = f.metadata().map(|m| m.len()).unwrap_or(0);
    let (status, start, end) = match byte_range(range, len) {
        Ranged::Part(s, e) => (StatusCode::PARTIAL_CONTENT, s, e),
        Ranged::Whole => (StatusCode::OK, 0, len.saturating_sub(1)),
        Ranged::Bad => {
            return (StatusCode::RANGE_NOT_SATISFIABLE, [(CONTENT_RANGE, format!("bytes */{len}"))]).into_response();
        }
    };
    let size = if len == 0 { 0 } else { end - start + 1 };
    let mut body = Vec::with_capacity(size as usize);
    if *method == Method::GET && size > 0 && (f.seek(SeekFrom::Start(start)).is_err() || f.take(size).read_to_end(&mut body).is_err()) {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    }
    let mut headers = vec![
        (CONTENT_TYPE, MUSIC_MIME.to_string()),
        (ACCEPT_RANGES, "bytes".to_string()),
        (X_CONTENT_TYPE_OPTIONS, "nosniff".to_string()),
        (CACHE_CONTROL, MUSIC_CACHE.to_string()),
    ];
    if status == StatusCode::PARTIAL_CONTENT {
        headers.push((CONTENT_RANGE, format!("bytes {start}-{end}/{len}")));
    }
    let mut answer = (status, body).into_response();
    for (k, v) in headers {
        if let Ok(v) = v.parse() {
            answer.headers_mut().insert(k, v);
        }
    }
    answer
}

fn serve(assets: &dyn Assets, policy: &str, method: &Method, path: &str) -> Response {
    if RESERVED.iter().any(|r| path.starts_with(r)) {
        return StatusCode::NOT_FOUND.into_response();
    }
    if method != Method::GET && method != Method::HEAD {
        return StatusCode::METHOD_NOT_ALLOWED.into_response();
    }
    let found = if is_asset(path) { assets.asset(path) } else { assets.asset(PAGE) };
    match found {
        Some(asset) => (
            [
                (CONTENT_TYPE, asset.mime),
                (CONTENT_SECURITY_POLICY, policy.to_string()),
                (X_CONTENT_TYPE_OPTIONS, "nosniff".to_string()),
                (CACHE_CONTROL, "no-cache".to_string()),
            ],
            asset.bytes,
        )
            .into_response(),
        None => StatusCode::NOT_FOUND.into_response(),
    }
}
