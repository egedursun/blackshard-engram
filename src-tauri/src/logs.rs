use std::fs::OpenOptions;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

use serde_json::{json, Value};

pub const DIR: &str = "logs";
pub const FILE: &str = "blackshard.log";
const MAX_BYTES: u64 = crate::rules::LOCAL.log_file_kb as u64 * 1_000;
const KEEP: usize = crate::rules::LOCAL.log_files_kept as usize;

static SINK: OnceLock<FileLog> = OnceLock::new();

pub struct FileLog {
    path: PathBuf,
    max: u64,
    keep: usize,
    lock: Mutex<()>,
}

impl FileLog {
    pub fn at(dir: &Path, max: u64, keep: usize) -> FileLog {
        let _ = std::fs::create_dir_all(dir);
        FileLog { path: dir.join(FILE), max, keep: keep.max(1), lock: Mutex::new(()) }
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    pub fn older(&self, n: usize) -> PathBuf {
        let mut name = self.path.as_os_str().to_os_string();
        name.push(format!(".{n}"));
        PathBuf::from(name)
    }

    fn rotate(&self) {
        let _ = std::fs::remove_file(self.older(self.keep));
        for n in (1..self.keep).rev() {
            let _ = std::fs::rename(self.older(n), self.older(n + 1));
        }
        let _ = std::fs::rename(&self.path, self.older(1));
    }

    pub fn write(&self, text: &str) {
        let _guard = crate::state::lock(&self.lock);
        let size = std::fs::metadata(&self.path).map(|m| m.len()).unwrap_or(0);
        if size > 0 && size + text.len() as u64 + 1 > self.max {
            self.rotate();
        }
        let mut options = OpenOptions::new();
        options.create(true).append(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        if let Ok(mut file) = options.open(&self.path) {
            let _ = writeln!(file, "{text}");
        }
    }
}

pub fn init(data_dir: &Path) {
    if SINK.set(FileLog::at(&data_dir.join(DIR), MAX_BYTES, KEEP)).is_ok() {
        catch_panics();
    }
}

pub fn file() -> Option<PathBuf> {
    SINK.get().map(|s| s.path().to_path_buf())
}

pub fn text(event: &str, fields: &[(&str, Value)]) -> String {
    let mut out = json!({ "at": crate::commands::now_ms(), "event": event, "source": "blackshard" });
    for (key, value) in fields {
        if !matches!(*key, "at" | "event" | "source") {
            out[*key] = value.clone();
        }
    }
    out.to_string()
}

pub fn line(event: &str, fields: &[(&str, Value)]) {
    let text = text(event, fields);
    if let Some(sink) = SINK.get() {
        sink.write(&text);
    }
    eprintln!("{text}");
}

fn catch_panics() {
    let earlier = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let at = info.location().map(|p| format!("{}:{}", p.file(), p.line())).unwrap_or_default();
        line("panic", &[("where", at.into()), ("thread", std::thread::current().name().unwrap_or("unnamed").into())]);
        earlier(info);
    }));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_log_rotates_at_its_size_keeps_its_files_and_only_its_owner_reads_it() {
        let dir = crate::testing::TempDir::new("logs-rotate");
        let log = FileLog::at(&dir.join(DIR), 200, 3);
        let one = text("store_failed", &[("site", "x".into()), ("kind", "db".into())]);
        for _ in 0..40 {
            log.write(&one);
        }
        for n in 1..=3 {
            assert!(log.older(n).is_file(), "file .{n} is kept");
        }
        assert!(!log.older(4).exists(), "no more than three older files");
        for path in [log.path().to_path_buf(), log.older(1), log.older(3)] {
            let size = std::fs::metadata(&path).unwrap().len();
            assert!(size <= 200, "{} is {size} bytes", path.display());
            #[cfg(unix)]
            assert_eq!(std::os::unix::fs::PermissionsExt::mode(&std::fs::metadata(&path).unwrap().permissions()) & 0o777, 0o600);
        }
        let read: Value = serde_json::from_str(std::fs::read_to_string(log.path()).unwrap().lines().last().unwrap()).unwrap();
        assert_eq!((read["event"].as_str(), read["site"].as_str(), read["source"].as_str()), (Some("store_failed"), Some("x"), Some("blackshard")));
        assert!(read["at"].is_i64());
        let kept: Value = serde_json::from_str(&text("x", &[("event", "spoofed".into()), ("at", 1.into())])).unwrap();
        assert_eq!(kept["event"], "x", "a field never overwrites the line's own keys");
    }
}
