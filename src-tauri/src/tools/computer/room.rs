use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};
use crate::user_data::UserData;

pub const DIR: &str = "specter-work";
pub const LIMITS: &str = "specters.limits";
#[cfg(not(windows))]
pub const RELAY_PORT: u16 = 3128;
const GB: u64 = 1024 * 1024 * 1024;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct Limits {
    pub work_disk_gb: u32,
}

impl Default for Limits {
    fn default() -> Self {
        Self { work_disk_gb: crate::rules::LOCAL.work_disk_gb as u32 }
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
    #[cfg(windows)]
    for dir in [tmp.join("AppData").join("Roaming"), tmp.join("AppData").join("Local")] {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "linux")]
    let (proxy, socket) = (RELAY_PORT, Some(super::proxy::socket().await?));
    #[cfg(target_os = "macos")]
    let (proxy, socket) = (super::proxy::room_port(&base)?, None);
    #[cfg(windows)]
    let (proxy, socket) = (super::proxy::port().await?, None);
    let limit_gb = data.conn().ok().and_then(|c| limits(&c).ok()).unwrap_or_default().work_disk_gb;
    let root = root(data);
    let full = tokio::task::spawn_blocking(move || size(&root)).await.unwrap_or(0) >= limit_gb as u64 * GB;
    Ok(Room { work: super::real_path(&work), tmp: super::real_path(&tmp), proxy, socket, full, limit_gb })
}

pub fn adopt(room: &Room, pid: u32) {
    #[cfg(target_os = "macos")]
    super::ports::adopt(room.proxy, pid);
    #[cfg(not(target_os = "macos"))]
    let _ = (room, pid);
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
    } else if cfg!(windows) {
        windows::ready()
    } else {
        false
    }
}

#[cfg(not(windows))]
fn quote(path: &Path) -> String {
    format!("\"{}\"", path.to_string_lossy().replace('\\', "\\\\").replace('"', "\\\""))
}

#[cfg(not(windows))]
fn ancestors(path: &Path) -> Vec<PathBuf> {
    path.ancestors().skip(1).filter(|p| p.parent().is_some()).map(Path::to_path_buf).collect()
}

#[cfg(not(windows))]
const MAC_READ: [&str; 11] = ["/usr", "/bin", "/sbin", "/System", "/opt", "/private/etc", "/private/var/db/timezone", "/private/var/select", "/Library/Developer", "/Library/Frameworks", "/Applications/Xcode.app"];
#[cfg(not(windows))]
const MAC_ROOTS: [&str; 7] = ["/", "/etc", "/var", "/tmp", "/private", "/private/var", "/Library"];

#[cfg(not(windows))]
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
    out.push(("HOME", home.clone()));
    for key in ["TMPDIR", "TMP", "TEMP"] {
        out.push((key, tmp.clone()));
    }
    if cfg!(windows) {
        out.push(("USERPROFILE", home));
        out.push(("APPDATA", room.tmp.join("AppData").join("Roaming").to_string_lossy().into_owned()));
        out.push(("LOCALAPPDATA", room.tmp.join("AppData").join("Local").to_string_lossy().into_owned()));
    }
    out
}

pub mod windows {
    use std::path::{Path, PathBuf};
    use std::sync::OnceLock;

    #[cfg(windows)]
    pub const POOL: usize = crate::rules::LOCAL.room_pool as usize;
    pub const BUSY: i32 = 75;
    #[cfg(windows)]
    pub const KEEP: [&str; 19] = [
        "PATH", "PATHEXT", "SystemRoot", "SystemDrive", "windir", "ComSpec", "OS", "PROCESSOR_ARCHITECTURE", "PROCESSOR_IDENTIFIER", "PROCESSOR_LEVEL", "NUMBER_OF_PROCESSORS", "ProgramFiles", "ProgramFiles(x86)", "ProgramW6432", "ProgramData", "CommonProgramFiles", "CommonProgramFiles(x86)", "CommonProgramW6432", "ALLUSERSPROFILE",
    ];
    static STORE: OnceLock<PathBuf> = OnceLock::new();
    static READY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    static CHECKED: std::sync::Mutex<Option<std::time::Instant>> = std::sync::Mutex::new(None);

    pub fn configure(data_dir: &Path) {
        let _ = STORE.set(data_dir.join("winbox"));
    }

    pub fn store() -> Option<PathBuf> {
        STORE.get().cloned()
    }

    pub fn winbox() -> Option<PathBuf> {
        super::super::bundled_program("blackshard-winbox")
    }

    #[cfg(windows)]
    pub fn port() -> Option<u16> {
        let text = std::fs::read_to_string(store()?.join("config")).ok()?;
        text.lines().find_map(|l| l.strip_prefix("port=")).and_then(|p| p.trim().parse().ok())
    }

    #[cfg(windows)]
    pub fn users() -> Vec<String> {
        let Some(text) = store().and_then(|s| std::fs::read_to_string(s.join("config")).ok()) else { return Vec::new() };
        text.lines().find_map(|l| l.strip_prefix("users=")).map(|u| u.split(',').map(str::trim).filter(|u| !u.is_empty()).map(str::to_string).collect()).unwrap_or_default()
    }

    #[cfg(windows)]
    pub fn granted(user: &str) -> Vec<PathBuf> {
        let Some(store) = store() else { return Vec::new() };
        std::fs::read_to_string(store.join("grants").join(user)).map(|t| t.lines().filter(|l| !l.trim().is_empty()).map(PathBuf::from).collect()).unwrap_or_default()
    }

    fn status() -> bool {
        let (Some(winbox), Some(store)) = (winbox(), store()) else { return false };
        let mut cmd = std::process::Command::new(winbox);
        cmd.arg("status").arg(store).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
        #[cfg(windows)]
        std::os::windows::process::CommandExt::creation_flags(&mut cmd, 0x0800_0000);
        cmd.status().is_ok_and(|s| s.success())
    }

    pub fn ready() -> bool {
        if READY.load(std::sync::atomic::Ordering::Relaxed) {
            return true;
        }
        let mut checked = CHECKED.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if checked.is_some_and(|at| at.elapsed() < std::time::Duration::from_secs(crate::rules::LOCAL.room_check_seconds as u64)) {
            return false;
        }
        *checked = Some(std::time::Instant::now());
        let ok = status();
        if ok {
            READY.store(true, std::sync::atomic::Ordering::Relaxed);
        }
        ok
    }

    #[cfg(windows)]
    pub fn recheck() {
        *CHECKED.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = None;
    }

    #[cfg(windows)]
    pub fn reads() -> Vec<PathBuf> {
        let Some(home) = std::env::var_os("USERPROFILE").map(PathBuf::from) else { return Vec::new() };
        let mut out: Vec<PathBuf> = std::env::var_os("PATH").map(|p| std::env::split_paths(&p).filter(|d| d.starts_with(&home) && d.is_dir()).collect()).unwrap_or_default();
        if out.iter().any(|d| d.ends_with(Path::new(".cargo").join("bin"))) {
            out.push(home.join(".rustup"));
        }
        out.retain(|d| d.exists());
        out.sort();
        out.dedup();
        out
    }

    #[cfg(windows)]
    pub fn command(room: &super::Room, shell: &[&str]) -> tokio::process::Command {
        let base = room.work.parent().map(Path::to_path_buf).unwrap_or_else(|| room.work.clone());
        let mut cmd = tokio::process::Command::new(winbox().unwrap_or_else(|| PathBuf::from("blackshard-winbox")));
        cmd.arg("run").arg(store().unwrap_or_default()).arg(base);
        for dir in reads() {
            cmd.arg("--read").arg(dir);
        }
        cmd.arg("--").args(shell);
        cmd.env_clear();
        for key in KEEP {
            if let Some(value) = std::env::var_os(key) {
                cmd.env(key, value);
            }
        }
        cmd.envs(super::env(room));
        cmd
    }

    #[cfg(windows)]
    pub fn setup() -> Result<(), String> {
        use windows_sys::Win32::Foundation::{CloseHandle, GetLastError};
        use windows_sys::Win32::System::Threading::{GetExitCodeProcess, WaitForSingleObject, INFINITE};
        use windows_sys::Win32::UI::Shell::{ShellExecuteExW, SEE_MASK_NOCLOSEPROCESS, SEE_MASK_NO_CONSOLE, SHELLEXECUTEINFOW};
        use windows_sys::Win32::UI::WindowsAndMessaging::SW_HIDE;
        let winbox = winbox().ok_or_else(|| crate::i18n::t("ai.workspace.unavailable"))?;
        let store = store().ok_or_else(|| crate::i18n::t("ai.workspace.unavailable"))?;
        let wide = |s: &std::ffi::OsStr| -> Vec<u16> {
            use std::os::windows::ffi::OsStrExt;
            s.encode_wide().chain(std::iter::once(0)).collect()
        };
        let verb = wide("runas".as_ref());
        let file = wide(winbox.as_os_str());
        let params = wide(format!("setup \"{}\" {POOL} 0", store.display()).as_ref());
        let mut info: SHELLEXECUTEINFOW = unsafe { std::mem::zeroed() };
        info.cbSize = std::mem::size_of::<SHELLEXECUTEINFOW>() as u32;
        info.fMask = SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NO_CONSOLE;
        info.lpVerb = verb.as_ptr();
        info.lpFile = file.as_ptr();
        info.lpParameters = params.as_ptr();
        info.nShow = SW_HIDE;
        if unsafe { ShellExecuteExW(&mut info) } == 0 || info.hProcess.is_null() {
            let code = unsafe { GetLastError() };
            return Err(if code == 1223 { crate::i18n::t("core.specters.workspace_denied") } else { std::io::Error::from_raw_os_error(code as i32).to_string() });
        }
        let mut code = 1u32;
        unsafe {
            WaitForSingleObject(info.hProcess, INFINITE);
            GetExitCodeProcess(info.hProcess, &mut code);
            CloseHandle(info.hProcess);
        }
        recheck();
        if code != 0 || !ready() {
            return Err(crate::i18n::t("core.specters.workspace_denied"));
        }
        Ok(())
    }

    #[cfg(not(windows))]
    pub fn setup() -> Result<(), String> {
        Err(crate::i18n::t("ai.workspace.unavailable"))
    }
}

pub mod linux {
    use std::path::{Path, PathBuf};

    #[cfg(not(windows))]
    pub const SOCKET_DIR_IN: &str = "/run/blackshard-proxy";
    #[cfg(not(windows))]
    pub const SOCKET_IN: &str = "/run/blackshard-proxy/proxy.sock";
    #[cfg(not(windows))]
    pub const RELAY_IN: &str = "/run/blackshard/relay";
    #[cfg(not(windows))]
    const SYSTEM: [&str; 7] = ["/usr", "/bin", "/sbin", "/lib", "/lib32", "/lib64", "/etc"];
    #[cfg(not(windows))]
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
        if checked.is_some_and(|at| at.elapsed() < std::time::Duration::from_secs(crate::rules::LOCAL.room_check_seconds as u64)) {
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

    #[cfg(not(windows))]
    pub fn args(room: &super::Room, socket: &Path, relay: &Path) -> Vec<std::ffi::OsString> {
        let mut out: Vec<std::ffi::OsString> = Vec::new();
        let mut push = |items: &[&std::ffi::OsStr]| out.extend(items.iter().map(|s| s.to_os_string()));
        for dir in super::linux::SYSTEM.iter().chain(super::linux::OPTIONAL.iter()) {
            push(&["--ro-bind-try".as_ref(), dir.as_ref(), dir.as_ref()]);
        }
        push(&["--dev".as_ref(), "/dev".as_ref(), "--proc".as_ref(), "/proc".as_ref()]);
        let mode = if room.full { "--ro-bind" } else { "--bind" };
        push(&[mode.as_ref(), room.tmp.as_os_str(), "/tmp".as_ref()]);
        push(&[mode.as_ref(), room.work.as_os_str(), room.work.as_os_str()]);
        if let Some(dir) = socket.parent() {
            push(&["--bind".as_ref(), dir.as_os_str(), SOCKET_DIR_IN.as_ref()]);
        }
        push(&["--ro-bind".as_ref(), relay.as_os_str(), RELAY_IN.as_ref()]);
        push(&["--unshare-all".as_ref(), "--die-with-parent".as_ref(), "--new-session".as_ref(), "--chdir".as_ref(), room.work.as_os_str()]);
        push(&[RELAY_IN.as_ref(), SOCKET_IN.as_ref(), super::RELAY_PORT.to_string().as_ref(), "--".as_ref()]);
        out
    }
}
