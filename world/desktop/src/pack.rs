use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use engram_world_server::log::Sink;
use reqwest::{header::RANGE, StatusCode};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use tauri::Url;

use crate::logs;
use crate::rules::{MUSIC_CONNECT_WAIT, MUSIC_DIR, MUSIC_READ_WAIT, MUSIC_RETRY, MUSIC_TAG};

#[derive(Clone, Debug, Deserialize)]
pub struct Track {
    pub id: String,
    pub bytes: u64,
    pub sha256: String,
}

#[derive(Deserialize)]
struct Listed {
    tracks: Vec<Track>,
}

pub struct Pack {
    dir: PathBuf,
    tracks: Vec<Track>,
}

#[derive(Debug, PartialEq, Eq)]
pub enum Miss {
    Offline,
    Refused(u16),
    Corrupt,
    Disk,
}

impl Pack {
    pub fn new(dir: PathBuf, manifest: &str) -> Pack {
        let tracks = serde_json::from_str::<Listed>(manifest).map(|l| l.tracks).unwrap_or_default();
        Pack { dir, tracks }
    }

    pub fn shipped(dir: PathBuf) -> Pack {
        Pack::new(dir, engram_world_server::music::SOURCE)
    }

    fn have(&self, t: &Track) -> PathBuf {
        self.dir.join(format!("{}.opus", t.sha256))
    }

    fn part(&self, t: &Track) -> PathBuf {
        self.dir.join(format!("{}.part", t.sha256))
    }

    pub fn file(&self, id: &str) -> Option<PathBuf> {
        self.tracks.iter().find(|t| t.id == id).map(|t| self.have(t)).filter(|p| p.is_file())
    }

    pub fn ready(&self) -> bool {
        self.tracks.iter().all(|t| self.have(t).is_file())
    }

    pub fn total(&self) -> u64 {
        self.tracks.iter().map(|t| t.bytes).sum()
    }

    pub fn got(&self) -> u64 {
        let part = |t: &Track| std::fs::metadata(self.part(t)).map(|m| m.len().min(t.bytes)).unwrap_or(0);
        self.tracks.iter().map(|t| if self.have(t).is_file() { t.bytes } else { part(t) }).sum()
    }

    pub fn percent(&self) -> u64 {
        if self.ready() {
            return 100;
        }
        (self.got() * 100 / self.total().max(1)).min(99)
    }

    pub fn state(&self) -> String {
        let ready = self.ready();
        let total = self.total();
        serde_json::json!({ "ready": ready, "percent": self.percent(), "bytes": if ready { total } else { self.got() }, "total": total }).to_string()
    }

    pub fn seed(&self, from: &Path) -> usize {
        if !from.is_dir() || std::fs::create_dir_all(&self.dir).is_err() {
            return 0;
        }
        let mut added = 0;
        for t in &self.tracks {
            if self.have(t).is_file() {
                continue;
            }
            let source = from.join(format!("{}.opus", t.id));
            if digest(&source).as_deref() != Some(t.sha256.as_str()) {
                continue;
            }
            let part = self.part(t);
            let _ = std::fs::remove_file(&part);
            if std::fs::hard_link(&source, &part).is_err() && std::fs::copy(&source, &part).is_err() {
                continue;
            }
            if std::fs::rename(&part, self.have(t)).is_ok() {
                added += 1;
            }
        }
        added
    }

    pub async fn fetch(&self, http: &reqwest::Client, base: &Url) -> Result<(), Miss> {
        std::fs::create_dir_all(&self.dir).map_err(|_| Miss::Disk)?;
        for t in &self.tracks {
            if !self.have(t).is_file() {
                self.fetch_one(http, base, t).await?;
            }
        }
        self.prune();
        Ok(())
    }

    async fn fetch_one(&self, http: &reqwest::Client, base: &Url, t: &Track) -> Result<(), Miss> {
        let part = self.part(t);
        let mut from = std::fs::metadata(&part).map(|m| m.len()).unwrap_or(0);
        if from > t.bytes {
            std::fs::remove_file(&part).map_err(|_| Miss::Disk)?;
            from = 0;
        }
        if from < t.bytes {
            let url = base.join(&format!("{}.opus", t.sha256)).map_err(|_| Miss::Refused(0))?;
            let mut ask = http.get(url);
            if from > 0 {
                ask = ask.header(RANGE, format!("bytes={from}-"));
            }
            let mut answer = ask.send().await.map_err(|_| Miss::Offline)?;
            let append = match answer.status() {
                StatusCode::PARTIAL_CONTENT => true,
                StatusCode::OK => false,
                other => return Err(Miss::Refused(other.as_u16())),
            };
            let mut out = std::fs::OpenOptions::new()
                .create(true)
                .append(append)
                .write(true)
                .truncate(!append)
                .open(&part)
                .map_err(|_| Miss::Disk)?;
            while let Some(chunk) = answer.chunk().await.map_err(|_| Miss::Offline)? {
                out.write_all(&chunk).map_err(|_| Miss::Disk)?;
            }
            out.sync_all().map_err(|_| Miss::Disk)?;
        }
        if digest(&part).as_deref() != Some(t.sha256.as_str()) {
            let _ = std::fs::remove_file(&part);
            return Err(Miss::Corrupt);
        }
        std::fs::rename(&part, self.have(t)).map_err(|_| Miss::Disk)
    }

    fn prune(&self) {
        let Ok(entries) = std::fs::read_dir(&self.dir) else { return };
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let kept = self.tracks.iter().any(|t| name == format!("{}.opus", t.sha256));
            if !kept && (name.ends_with(".opus") || name.ends_with(".part")) {
                let _ = std::fs::remove_file(entry.path());
            }
        }
    }
}

fn digest(path: &Path) -> Option<String> {
    let mut hash = Sha256::new();
    std::io::copy(&mut std::fs::File::open(path).ok()?, &mut hash).ok()?;
    Some(hex::encode(hash.finalize()))
}

pub fn local_source() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("..").join("assets").join(MUSIC_DIR)
}

pub fn base_from(endpoint: &Url) -> Option<Url> {
    endpoint.join(&format!("../{MUSIC_TAG}/")).ok()
}

pub fn client() -> Option<reqwest::Client> {
    crate::server::tls();
    reqwest::Client::builder()
        .connect_timeout(MUSIC_CONNECT_WAIT)
        .read_timeout(MUSIC_READ_WAIT)
        .build()
        .ok()
}

pub async fn keep_fetching(pack: Arc<Pack>, http: reqwest::Client, base: Url, log: Arc<dyn Sink>) {
    if pack.ready() {
        return;
    }
    let mut told = false;
    loop {
        match pack.fetch(&http, &base).await {
            Ok(()) => {
                log.line(logs::line("music_ready"));
                return;
            }
            Err(miss) => {
                if !told {
                    log.line(logs::line_with("music_waiting", &[("why", format!("{miss:?}").into())]));
                    told = true;
                }
                tokio::time::sleep(MUSIC_RETRY).await;
            }
        }
    }
}
