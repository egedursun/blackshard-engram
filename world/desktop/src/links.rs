use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use tauri::Url;

const FALLBACK_NAME: &str = "download";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Route {
    InApp,
    Browser,
    Refuse,
}

fn same_place(a: &Url, b: &Url) -> bool {
    a.scheme() == b.scheme() && a.host_str() == b.host_str() && a.port_or_known_default() == b.port_or_known_default()
}

pub fn route(url: &Url, own: &[Url]) -> Route {
    if own.iter().any(|o| same_place(o, url)) {
        return Route::InApp;
    }
    match url.scheme() {
        "about" | "blob" => Route::InApp,
        "http" | "https" if url.host_str().is_some() => Route::Browser,
        "mailto" => Route::Browser,
        _ => Route::Refuse,
    }
}

fn clean_name(proposed: &Path) -> String {
    let name: String = proposed
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default()
        .chars()
        .map(|c| if c.is_control() || matches!(c, '/' | '\\' | ':') { '_' } else { c })
        .collect();
    let name = name.trim().trim_start_matches('.').to_string();
    if name.is_empty() {
        FALLBACK_NAME.to_string()
    } else {
        name
    }
}

pub fn destination(downloads: &Path, proposed: &Path, taken: &HashSet<PathBuf>) -> PathBuf {
    let name = clean_name(proposed);
    let first = downloads.join(&name);
    let free = |p: &PathBuf| !p.exists() && !taken.contains(p);
    if free(&first) {
        return first;
    }
    let (stem, ext) = match name.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() => (stem.to_string(), format!(".{ext}")),
        _ => (name.clone(), String::new()),
    };
    (1..).map(|n| downloads.join(format!("{stem} ({n}){ext}"))).find(free).unwrap_or(first)
}

#[derive(Default)]
pub struct Downloads(Mutex<HashMap<String, PathBuf>>);

impl Downloads {
    pub fn reserve(&self, url: &Url, downloads: &Path, proposed: &Path) -> PathBuf {
        let mut all = self.lock();
        let taken: HashSet<PathBuf> = all.values().cloned().collect();
        let path = destination(downloads, proposed, &taken);
        all.insert(url.to_string(), path.clone());
        path
    }

    pub fn begin(&self, url: &Url, path: PathBuf) {
        self.lock().insert(url.to_string(), path);
    }

    pub fn finish(&self, url: &Url) -> Option<PathBuf> {
        self.lock().remove(url.as_str())
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<String, PathBuf>> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
}
