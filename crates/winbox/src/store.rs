use std::collections::BTreeMap;
use std::os::windows::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};

pub struct Store {
    dir: PathBuf,
}

pub struct Config {
    pub port: u16,
    pub users: Vec<String>,
}

pub struct Lease {
    pub user: String,
    _lock: std::fs::File,
}

const DELETE_ON_CLOSE: u32 = 0x0400_0000;

impl Store {
    pub fn new(dir: PathBuf) -> Store {
        Store { dir }
    }

    fn config_path(&self) -> PathBuf {
        self.dir.join("config")
    }

    fn secrets_path(&self) -> PathBuf {
        self.dir.join("secrets")
    }

    fn grants(&self) -> PathBuf {
        self.dir.join("grants")
    }

    fn locks(&self) -> PathBuf {
        self.dir.join("locks")
    }

    pub fn config(&self) -> Option<Config> {
        let text = std::fs::read_to_string(self.config_path()).ok()?;
        let mut port = None;
        let mut users = Vec::new();
        for line in text.lines() {
            match line.split_once('=') {
                Some(("port", value)) => port = value.trim().parse().ok(),
                Some(("users", value)) => users = value.split(',').map(str::trim).filter(|u| !u.is_empty()).map(str::to_string).collect(),
                _ => {}
            }
        }
        Some(Config { port: port?, users }).filter(|c| !c.users.is_empty())
    }

    pub fn passwords(&self) -> Result<BTreeMap<String, String>, String> {
        let sealed = std::fs::read(self.secrets_path()).map_err(|e| format!("no sandbox passwords: {e}"))?;
        let plain = crate::secret::unprotect(&sealed)?;
        let text = String::from_utf8(plain).map_err(|e| e.to_string())?;
        Ok(text.lines().filter_map(|l| l.split_once('\t')).map(|(u, p)| (u.to_string(), p.to_string())).collect())
    }

    pub fn write(&self, config: &Config, passwords: &BTreeMap<String, String>) -> Result<(), String> {
        std::fs::create_dir_all(&self.dir).map_err(|e| e.to_string())?;
        let plain: String = passwords.iter().map(|(u, p)| format!("{u}\t{p}\n")).collect();
        let sealed = crate::secret::protect(plain.as_bytes())?;
        std::fs::write(self.secrets_path(), sealed).map_err(|e| e.to_string())?;
        std::fs::write(self.config_path(), format!("port={}\nusers={}\n", config.port, config.users.join(","))).map_err(|e| e.to_string())
    }

    pub fn clear(&self) {
        let _ = std::fs::remove_file(self.config_path());
        let _ = std::fs::remove_file(self.secrets_path());
        let _ = std::fs::remove_dir_all(self.grants());
        let _ = std::fs::remove_dir_all(self.locks());
    }

    pub fn granted(&self, user: &str) -> Vec<PathBuf> {
        std::fs::read_to_string(self.grants().join(user)).map(|t| t.lines().filter(|l| !l.trim().is_empty()).map(PathBuf::from).collect()).unwrap_or_default()
    }

    pub fn set_granted(&self, user: &str, paths: &[PathBuf]) -> Result<(), String> {
        std::fs::create_dir_all(self.grants()).map_err(|e| e.to_string())?;
        let text: String = paths.iter().map(|p| format!("{}\n", p.display())).collect();
        std::fs::write(self.grants().join(user), text).map_err(|e| e.to_string())
    }

    fn lock(&self, user: &str) -> Option<std::fs::File> {
        std::fs::create_dir_all(self.locks()).ok()?;
        std::fs::OpenOptions::new().write(true).create(true).truncate(true).share_mode(0).custom_flags(DELETE_ON_CLOSE).open(self.locks().join(format!("{user}.lock"))).ok()
    }

    pub fn lease(&self, users: &[String], room: &Path) -> Option<Lease> {
        let mut order: Vec<(u8, &String)> = users
            .iter()
            .map(|u| {
                let granted = self.granted(u);
                let rank = if granted.iter().any(|p| p == room) { 0 } else if granted.is_empty() { 1 } else { 2 };
                (rank, u)
            })
            .collect();
        order.sort_by_key(|(rank, _)| *rank);
        order.into_iter().find_map(|(_, user)| self.lock(user).map(|file| Lease { user: user.clone(), _lock: file }))
    }
}
