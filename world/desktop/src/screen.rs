use std::collections::HashSet;
use std::net::SocketAddr;
use std::sync::Arc;

use axum::http::header::{CACHE_CONTROL, CONTENT_SECURITY_POLICY, CONTENT_TYPE, X_CONTENT_TYPE_OPTIONS};
use axum::http::{Method, StatusCode, Uri};
use axum::response::{IntoResponse, Response};
use axum::Router;

const RESERVED: [&str; 4] = ["/api/", "/ws", "/mcp", "/health"];
pub const PAGE: &str = "/index.html";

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

pub fn router(assets: impl Assets, addr: SocketAddr) -> Router {
    let assets: Arc<dyn Assets> = Arc::new(assets);
    let policy: Arc<str> = policy(addr).into();
    Router::new().fallback(move |method: Method, uri: Uri| {
        let assets = Arc::clone(&assets);
        let policy = Arc::clone(&policy);
        async move { serve(assets.as_ref(), &policy, &method, uri.path()) }
    })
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
