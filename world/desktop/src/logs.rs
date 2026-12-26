use std::fs::OpenOptions;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use engram_world_server::log::Sink;

pub const DIR: &str = "logs";
pub const FILE: &str = "engram-world.log";
pub const MAX_BYTES: u64 = 1_000_000;
pub const KEEP: usize = 3;

pub struct FileLog {
    path: PathBuf,
    max: u64,
    keep: usize,
    echo: bool,
    lock: Mutex<()>,
}

impl FileLog {
    pub fn new(data: &Path) -> FileLog {
        FileLog::with_limits(&data.join(DIR), MAX_BYTES, KEEP, true)
    }

    pub fn with_limits(dir: &Path, max: u64, keep: usize, echo: bool) -> FileLog {
        let _ = std::fs::create_dir_all(dir);
        FileLog {
            path: dir.join(FILE),
            max,
            keep: keep.max(1),
            echo,
            lock: Mutex::new(()),
        }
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
}

pub fn line(event: &str) -> String {
    line_with(event, &[])
}

pub fn line_with(event: &str, fields: &[(&str, serde_json::Value)]) -> String {
    let mut out = serde_json::json!({ "at": engram_world_server::db::now_ms(), "event": event, "source": "desktop" });
    for (key, value) in fields {
        if !matches!(*key, "at" | "event" | "source") {
            out[*key] = value.clone();
        }
    }
    out.to_string()
}

impl Sink for FileLog {
    fn line(&self, text: String) {
        let _guard = self.lock.lock().unwrap_or_else(|e| e.into_inner());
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
        if self.echo {
            eprintln!("{text}");
        }
    }
}

pub fn panic_line(place: Option<&std::panic::Location<'_>>, thread: Option<&str>) -> String {
    let at = place.map(|p| format!("{}:{}", p.file(), p.line())).unwrap_or_default();
    line_with("panic", &[("where", at.into()), ("thread", thread.unwrap_or("unnamed").into())])
}

pub fn catch_panics(log: std::sync::Arc<FileLog>) {
    let earlier = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        log.line(panic_line(info.location(), std::thread::current().name()));
        earlier(info);
    }));
}
