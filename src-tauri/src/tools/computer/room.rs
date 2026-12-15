use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};
use crate::user_data::UserData;

pub const DIR: &str = "specter-work";
pub const LIMITS: &str = "specters.limits";
pub const RELAY_PORT: u16 = 3128;
const GB: u64 = 1024 * 1024 * 1024;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct Limits {
    pub work_disk_gb: u32,
}

impl Default for Limits {
    fn default() -> Self {
        Self { work_disk_gb: 20 }
    }
}

impl Limits {
    pub fn validate(self) -> AppResult<Self> {
        if !(1..=2000).contains(&self.work_disk_gb) {
            return Err(AppError::Validation(crate::t!("core.specters.limits.work_disk")));
        }
        Ok(self)
    }
}

pub fn limits(conn: &rusqlite::Connection) -> AppResult<Limits> {
    let raw = crate::db::get_setting(conn, LIMITS)?;
    Ok(crate::lenient::settings(raw.as_deref(), |l: &Limits| l.validate().is_ok()))
}

pub fn save_limits(conn: &rusqlite::Connection, limits: Limits) -> AppResult<Limits> {
    let limits = limits.validate()?;
    crate::db::set_setting(conn, LIMITS, &serde_json::to_string(&limits).map_err(|e| AppError::Internal(e.to_string()))?)?;
    Ok(limits)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Room {
    pub work: PathBuf,
    pub tmp: PathBuf,
    pub proxy: u16,
    pub socket: Option<PathBuf>,
    pub full: bool,
    pub limit_gb: u32,
}

pub fn root(data: &UserData) -> PathBuf {
    data.profile_dir.join(DIR)
}

fn valid(session: &str) -> bool {
    !session.is_empty() && session.len() <= 64 && session.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

pub fn folder(data: &UserData, session: &str) -> Option<PathBuf> {
    valid(session).then(|| root(data).join(session))
}

pub async fn open(data: &UserData, session: &str) -> Result<Room, String> {
    let base = folder(data, session).ok_or("This conversation has no work folder.")?;
    let work = base.join("files");
    let tmp = base.join("tmp");
    for dir in [&work, &tmp] {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    if !available() {
        return Err(crate::i18n::t("ai.workspace.unavailable"));
    }
    #[cfg(target_os = "linux")]
    let (proxy, socket) = (RELAY_PORT, Some(super::proxy::socket().await?));
    #[cfg(not(target_os = "linux"))]
    let (proxy, socket) = (super::proxy::port().await?, None);
    let limit_gb = data.conn().ok().and_then(|c| limits(&c).ok()).unwrap_or_default().work_disk_gb;
    let root = root(data);
    let full = tokio::task::spawn_blocking(move || size(&root)).await.unwrap_or(0) >= limit_gb as u64 * GB;
    Ok(Room { work: super::real_path(&work), tmp: super::real_path(&tmp), proxy, socket, full, limit_gb })
}

pub fn holds(data: &UserData, caller: &crate::agent::Caller, path: &Path) -> bool {
    caller.work_session().and_then(|session| folder(data, &session)).is_some_and(|dir| dir.exists() && super::inside(&dir, path))
}

pub fn remove(data: &UserData, session: &str) {
    if let Some(dir) = folder(data, session) {
        let _ = std::fs::remove_dir_all(dir);
    }
}

pub fn size(dir: &Path) -> u64 {
    let mut total = 0u64;
    let mut stack = vec![dir.to_path_buf()];
    while let Some(next) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&next) else { continue };
        for entry in entries.flatten() {
            let Ok(meta) = entry.metadata() else { continue };
            if meta.is_dir() {
                stack.push(entry.path());
            } else {
                total = total.saturating_add(meta.len());
            }
        }
    }
    total
}

pub fn over(data: &UserData, limit_gb: u32) -> bool {
    size(&root(data)) >= limit_gb as u64 * GB
}

pub fn available() -> bool {
    if cfg!(target_os = "macos") {
        Path::new("/usr/bin/sandbox-exec").exists()
    } else if cfg!(target_os = "linux") {
        linux::ready()
    } else {
        false
    }
}

fn quote(path: &Path) -> String {
    format!("\"{}\"", path.to_string_lossy().replace('\\', "\\\\").replace('"', "\\\""))
}

fn ancestors(path: &Path) -> Vec<PathBuf> {
    path.ancestors().skip(1).filter(|p| p.parent().is_some()).map(Path::to_path_buf).collect()
}

const MAC_READ: [&str; 11] = ["/usr", "/bin", "/sbin", "/System", "/opt", "/private/etc", "/private/var/db/timezone", "/private/var/select", "/Library/Developer", "/Library/Frameworks", "/Applications/Xcode.app"];
const MAC_ROOTS: [&str; 7] = ["/", "/etc", "/var", "/tmp", "/private", "/private/var", "/Library"];

pub fn seatbelt(room: &Room) -> String {
    let writable = |p: &Path| if room.full { String::new() } else { format!(" (subpath {})", quote(p)) };
    let meta: String = ancestors(&room.work).iter().chain(ancestors(&room.tmp).iter()).map(|p| format!(" (literal {})", quote(p))).chain(MAC_ROOTS.iter().map(|p| format!(" (literal {})", quote(Path::new(p))))).collect();
    let system: String = MAC_READ.iter().map(|p| format!(" (subpath {})", quote(Path::new(p)))).collect();
    format!(
        "(version 1)\n(allow default)\n(deny file-read*)\n(allow file-read*{system} (literal \"/\") (subpath \"/dev\") (subpath {work}) (subpath {tmp}))\n(allow file-read-metadata{meta})\n(deny file-write*)\n(allow file-write*{w_work}{w_tmp} (literal \"/dev/null\") (literal \"/dev/zero\") (literal \"/dev/tty\") (literal \"/dev/dtracehelper\") (regex #\"^/dev/fd/\") (regex #\"^/dev/ttys\"))\n(allow file-read* file-write* (regex #\"^/private/var/folders/[^/]+/[^/]+/T/xcrun_db\"))\n(deny network-outbound)\n(allow network-outbound (remote ip \"localhost:{port}\"))\n(deny appleevent-send)\n(deny lsopen)\n",
        work = quote(&room.work),
        tmp = quote(&room.tmp),
        w_work = writable(&room.work),
        w_tmp = writable(&room.tmp),
        port = room.proxy,
    )
}

pub fn env(room: &Room) -> Vec<(&'static str, String)> {
    let mut out = super::proxy::env(room.proxy);
    let home = room.work.to_string_lossy().into_owned();
    let tmp = if cfg!(target_os = "linux") { "/tmp".to_string() } else { room.tmp.to_string_lossy().into_owned() };
    out.push(("HOME", home));
    for key in ["TMPDIR", "TMP", "TEMP"] {
        out.push((key, tmp.clone()));
    }
    out
}

pub mod linux {
    use std::path::{Path, PathBuf};

    pub const SOCKET_DIR_IN: &str = "/run/blackshard-proxy";
    pub const SOCKET_IN: &str = "/run/blackshard-proxy/proxy.sock";
    pub const RELAY_IN: &str = "/run/blackshard/relay";
    const SYSTEM: [&str; 7] = ["/usr", "/bin", "/sbin", "/lib", "/lib32", "/lib64", "/etc"];
    const OPTIONAL: [&str; 2] = ["/opt", "/nix/store"];

    pub fn bwrap() -> Option<PathBuf> {
        super::super::bundled_program("blackshard-bwrap").or_else(|| ["/usr/bin/bwrap", "/usr/local/bin/bwrap"].into_iter().map(PathBuf::from).find(|p| p.is_file()))
    }

    pub fn relay() -> Option<PathBuf> {
        super::super::bundled_program("blackshard-relay").or_else(|| std::env::var_os("PATH").and_then(|paths| std::env::split_paths(&paths).map(|p| p.join("blackshard-relay")).find(|p| p.is_file())))
    }

    static READY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

    fn works(bwrap: &Path) -> bool {
        std::process::Command::new(bwrap)
            .args(["--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", "--unshare-all", "--die-with-parent", "/bin/sh", "-c", "exit 0"])
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .status()
            .is_ok_and(|s| s.success())
    }

    static CHECKED: std::sync::Mutex<Option<std::time::Instant>> = std::sync::Mutex::new(None);

    pub fn ready() -> bool {
        if READY.load(std::sync::atomic::Ordering::Relaxed) {
            return true;
        }
        let mut checked = CHECKED.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if checked.is_some_and(|at| at.elapsed() < std::time::Duration::from_secs(60)) {
            return false;
        }
        *checked = Some(std::time::Instant::now());
        let ok = matches!((bwrap(), relay()), (Some(b), Some(_)) if works(&b));
        if ok {
            READY.store(true, std::sync::atomic::Ordering::Relaxed);
        }
        ok
    }

    pub fn recheck() {
        *CHECKED.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = None;
    }

    pub fn userns_restricted() -> bool {
        std::fs::read_to_string("/proc/sys/kernel/apparmor_restrict_unprivileged_userns").is_ok_and(|v| v.trim() == "1")
    }

    pub fn apparmor_profile(bwrap: &Path) -> String {
        format!(
            "abi <abi/4.0>,\ninclude <tunables/global>\n\nprofile blackshard-bwrap \"{}\" flags=(unconfined) {{\n  userns,\n  include if exists <local/blackshard-bwrap>\n}}\n",
            bwrap.display()
        )
    }

    pub fn allow_userns() -> Result<(), String> {
        use std::io::Write;
        let bwrap = bwrap().ok_or_else(|| crate::i18n::t("ai.workspace.unavailable"))?;
        let mut child = std::process::Command::new("pkexec")
            .args(["/bin/sh", "-c", "cat > /etc/apparmor.d/blackshard-bwrap && apparmor_parser -r /etc/apparmor.d/blackshard-bwrap"])
            .stdin(std::process::Stdio::piped())
            .spawn()
            .map_err(|e| e.to_string())?;
        if let Some(mut stdin) = child.stdin.take() {
            stdin.write_all(apparmor_profile(&bwrap).as_bytes()).map_err(|e| e.to_string())?;
        }
        let status = child.wait().map_err(|e| e.to_string())?;
        if !status.success() {
            return Err(crate::i18n::t("core.specters.workspace_denied"));
        }
        recheck();
        if !ready() {
            return Err(crate::i18n::t("core.specters.workspace_denied"));
        }
        Ok(())
    }

    pub fn args(room: &super::Room, socket: &Path, relay: &Path) -> Vec<std::ffi::OsString> {
        let mut out: Vec<std::ffi::OsString> = Vec::new();
        let mut push = |items: &[&std::ffi::OsStr]| out.extend(items.iter().map(|s| s.to_os_string()));
        for dir in super::linux::SYSTEM.iter().chain(super::linux::OPTIONAL.iter()) {
            push(&["--ro-bind-try".as_ref(), dir.as_ref(), dir.as_ref()]);
        }
        push(&["--dev".as_ref(), "/dev".as_ref(), "--proc".as_ref(), "/proc".as_ref()]);
        let mode = if room.full { "--ro-bind" } else { "--bind" };
        push(&[mode.as_ref(), room.work.as_os_str(), room.work.as_os_str()]);
        push(&[mode.as_ref(), room.tmp.as_os_str(), "/tmp".as_ref()]);
        if let Some(dir) = socket.parent() {
            push(&["--bind".as_ref(), dir.as_os_str(), SOCKET_DIR_IN.as_ref()]);
        }
        push(&["--ro-bind".as_ref(), relay.as_os_str(), RELAY_IN.as_ref()]);
        push(&["--unshare-all".as_ref(), "--die-with-parent".as_ref(), "--new-session".as_ref(), "--chdir".as_ref(), room.work.as_os_str()]);
        push(&[RELAY_IN.as_ref(), SOCKET_IN.as_ref(), super::RELAY_PORT.to_string().as_ref(), "--".as_ref()]);
        out
    }
}
