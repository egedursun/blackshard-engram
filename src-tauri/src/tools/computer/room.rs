use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};
use crate::user_data::UserData;

pub const DIR: &str = "specter-work";
pub const LIMITS: &str = "specters.limits";
#[cfg(target_os = "linux")]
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
    close(data, session);
    if let Some(dir) = folder(data, session) {
        let _ = std::fs::remove_dir_all(dir);
    }
}

pub fn close(data: &UserData, session: &str) {
    #[cfg(target_os = "linux")]
    if let Some(dir) = folder(data, session) {
        linux::release(&super::real_path(&dir.join("files")));
    }
    #[cfg(not(target_os = "linux"))]
    let _ = (data, session);
}

pub fn close_all(data: &UserData) {
    #[cfg(target_os = "linux")]
    linux::release_under(&super::real_path(&root(data)));
    #[cfg(not(target_os = "linux"))]
    let _ = data;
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

#[cfg(target_os = "macos")]
fn quote(path: &Path) -> String {
    format!("\"{}\"", path.to_string_lossy().replace('\\', "\\\\").replace('"', "\\\""))
}

#[cfg(target_os = "macos")]
fn ancestors(path: &Path) -> Vec<PathBuf> {
    path.ancestors().skip(1).filter(|p| p.parent().is_some()).map(Path::to_path_buf).collect()
}

#[cfg(target_os = "macos")]
const MAC_READ: [&str; 11] = ["/usr", "/bin", "/sbin", "/System", "/opt", "/private/etc", "/private/var/db/timezone", "/private/var/select", "/Library/Developer", "/Library/Frameworks", "/Applications/Xcode.app"];
#[cfg(target_os = "macos")]
const MAC_ROOTS: [&str; 7] = ["/", "/etc", "/var", "/tmp", "/private", "/private/var", "/Library"];

#[cfg(target_os = "macos")]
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

    #[cfg(target_os = "linux")]
    pub const SOCKET_DIR_IN: &str = "/run/blackshard-proxy";
    #[cfg(target_os = "linux")]
    pub const SOCKET_IN: &str = "/run/blackshard-proxy/proxy.sock";
    #[cfg(target_os = "linux")]
    pub const RELAY_IN: &str = "/run/blackshard/relay";
    #[cfg(target_os = "linux")]
    const SYSTEM: [&str; 7] = ["/usr", "/bin", "/sbin", "/lib", "/lib32", "/lib64", "/etc"];
    #[cfg(target_os = "linux")]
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
        let ok = matches!((bwrap(), relay()), (Some(b), Some(_)) if works(&b) && joins(&b));
        if ok {
            READY.store(true, std::sync::atomic::Ordering::Relaxed);
        }
        ok
    }

    #[cfg(target_os = "linux")]
    fn joins(bwrap: &Path) -> bool {
        net::joins(bwrap)
    }

    #[cfg(not(target_os = "linux"))]
    fn joins(_bwrap: &Path) -> bool {
        false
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

    #[cfg(target_os = "linux")]
    const JOINED: [&str; 5] = ["--unshare-user", "--unshare-ipc", "--unshare-pid", "--unshare-uts", "--unshare-cgroup-try"];
    #[cfg(target_os = "linux")]
    const FRESH: [&str; 6] = ["--unshare-user", "--unshare-ipc", "--unshare-pid", "--unshare-net", "--unshare-uts", "--unshare-cgroup-try"];
    #[cfg(target_os = "linux")]
    const HOLD: [&str; 3] = ["/bin/sh", "-c", "echo ready; read -r _"];

    #[cfg(target_os = "linux")]
    fn system() -> Vec<std::ffi::OsString> {
        let mut out: Vec<std::ffi::OsString> = Vec::new();
        for dir in SYSTEM.iter().chain(OPTIONAL.iter()) {
            out.extend(["--ro-bind-try", dir, dir].map(std::ffi::OsString::from));
        }
        out.extend(["--dev", "/dev", "--proc", "/proc"].map(std::ffi::OsString::from));
        out
    }

    #[cfg(target_os = "linux")]
    pub fn args(room: &super::Room) -> Vec<std::ffi::OsString> {
        let mut out = system();
        let mode = if room.full { "--ro-bind" } else { "--bind" };
        out.extend([mode.into(), room.tmp.clone().into(), "/tmp".into()]);
        out.extend([mode.into(), room.work.clone().into(), room.work.clone().into()]);
        out.extend(JOINED.map(std::ffi::OsString::from));
        out.extend(["--die-with-parent".into(), "--new-session".into(), "--chdir".into(), room.work.clone().into()]);
        out
    }

    #[cfg(target_os = "linux")]
    pub fn holder_args(carry: Option<(&Path, &Path)>, fresh: bool) -> Vec<std::ffi::OsString> {
        let mut out = system();
        if let Some((socket, relay)) = carry {
            if let Some(dir) = socket.parent() {
                out.extend(["--bind".into(), dir.into(), SOCKET_DIR_IN.into()]);
            }
            out.extend(["--ro-bind".into(), relay.into(), RELAY_IN.into()]);
        }
        if fresh {
            out.extend(FRESH.map(std::ffi::OsString::from));
            out.extend(["--info-fd", "3"].map(std::ffi::OsString::from));
        } else {
            out.extend(JOINED.map(std::ffi::OsString::from));
        }
        out.extend(["--die-with-parent", "--new-session", "--chdir", "/"].map(std::ffi::OsString::from));
        if carry.is_some() {
            out.extend([RELAY_IN.into(), SOCKET_IN.into(), super::RELAY_PORT.to_string().into(), "--".into()]);
        }
        out.extend(HOLD.map(std::ffi::OsString::from));
        out
    }

    #[cfg(target_os = "linux")]
    pub use net::{command, release, release_under};
    #[cfg(all(test, target_os = "linux"))]
    pub use net::holder_pid;

    #[cfg(target_os = "linux")]
    mod net {
        use std::collections::HashMap;
        use std::fs::File;
        use std::io::{BufRead, Read};
        use std::os::fd::{AsRawFd, FromRawFd};
        use std::os::unix::fs::MetadataExt;
        use std::os::unix::process::CommandExt;
        use std::path::{Path, PathBuf};
        use std::sync::{Arc, LazyLock, Mutex};
        use std::time::Duration;

        const NS_GET_USERNS: libc::Ioctl = 0xb701;
        const START_WAIT: Duration = Duration::from_secs(crate::rules::LOCAL.room_start_seconds as u64);
        const RETRIES: u32 = crate::rules::LOCAL.room_retries as u32;
        const WATCH_EVERY: Duration = Duration::from_secs(crate::rules::LOCAL.room_watch_seconds as u64);

        pub struct Namespaces {
            owner: File,
            net: File,
            inner: Option<File>,
        }

        fn ino(file: &File) -> Option<u64> {
            file.metadata().ok().map(|m| m.ino())
        }

        fn own(kind: &str) -> Option<u64> {
            std::fs::metadata(format!("/proc/self/ns/{kind}")).ok().map(|m| m.ino())
        }

        impl Namespaces {
            fn of(pid: u32, net_id: Option<u64>) -> Result<Self, String> {
                let open = |kind: &str| File::open(format!("/proc/{pid}/ns/{kind}")).map_err(|e| e.to_string());
                let (user, net) = (open("user")?, open("net")?);
                let raw = unsafe { libc::ioctl(net.as_raw_fd(), NS_GET_USERNS) };
                if raw < 0 {
                    return Err(std::io::Error::last_os_error().to_string());
                }
                let owner = unsafe { File::from_raw_fd(raw) };
                let (net_ino, owner_ino, user_ino) = (ino(&net), ino(&owner), ino(&user));
                if net_ino.is_none() || net_ino == own("net") || owner_ino.is_none() || owner_ino == own("user") || net_id.is_some_and(|id| Some(id) != net_ino) {
                    return Err("the room's network namespace is not its own".into());
                }
                let inner = (user_ino != owner_ino).then_some(user);
                Ok(Self { owner, net, inner })
            }

            fn enter(&self) -> std::io::Result<()> {
                let steps = [(Some(&self.owner), libc::CLONE_NEWUSER), (Some(&self.net), libc::CLONE_NEWNET), (self.inner.as_ref(), libc::CLONE_NEWUSER)];
                for (file, kind) in steps {
                    if let Some(file) = file {
                        if unsafe { libc::setns(file.as_raw_fd(), kind) } != 0 {
                            return Err(std::io::Error::last_os_error());
                        }
                    }
                }
                Ok(())
            }
        }

        struct Keeper {
            child: std::process::Child,
            hold: Option<std::process::ChildStdin>,
        }

        impl Keeper {
            fn alive(&mut self) -> bool {
                matches!(self.child.try_wait(), Ok(None))
            }
        }

        impl Drop for Keeper {
            fn drop(&mut self) {
                drop(self.hold.take());
                let _ = self.child.kill();
                let _ = self.child.wait();
                crate::procs::unregister(self.child.id());
            }
        }

        type Spawn = (std::process::Command, std::sync::mpsc::Sender<std::io::Result<std::process::Child>>);

        static SPAWNER: LazyLock<Mutex<Option<std::sync::mpsc::Sender<Spawn>>>> = LazyLock::new(|| {
            let (tx, rx) = std::sync::mpsc::channel::<Spawn>();
            let started = std::thread::Builder::new().name("blackshard-rooms".into()).spawn(move || {
                for (mut cmd, back) in rx {
                    let _ = back.send(cmd.spawn());
                }
            });
            Mutex::new(started.ok().map(|_| tx))
        });

        fn spawn(cmd: std::process::Command) -> std::io::Result<std::process::Child> {
            let (back, answer) = std::sync::mpsc::channel();
            let sent = SPAWNER.lock().unwrap_or_else(std::sync::PoisonError::into_inner).as_ref().map(|tx| tx.send((cmd, back)).is_ok());
            if sent != Some(true) {
                return Err(std::io::Error::other("the room's network can't be started"));
            }
            answer.recv().map_err(|_| std::io::Error::other("the room's network can't be started"))?
        }

        fn start(bwrap: &Path, args: Vec<std::ffi::OsString>, join: Option<Arc<Namespaces>>) -> Result<(Keeper, Option<serde_json::Value>), String> {
            let mut cmd = std::process::Command::new(bwrap);
            cmd.args(args).env_clear().env("PATH", "/usr/bin:/bin").stdin(std::process::Stdio::piped()).stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::piped());
            let info = match join {
                Some(ns) => {
                    unsafe { cmd.pre_exec(move || ns.enter()) };
                    None
                }
                None => {
                    let (reader, writer) = std::io::pipe().map_err(|e| e.to_string())?;
                    let fd = writer.as_raw_fd();
                    unsafe {
                        cmd.pre_exec(move || {
                            let done = if fd == 3 { libc::fcntl(3, libc::F_SETFD, 0) } else { libc::dup2(fd, 3) };
                            if done < 0 {
                                return Err(std::io::Error::last_os_error());
                            }
                            Ok(())
                        })
                    };
                    Some((reader, writer))
                }
            };
            let spawned = spawn(cmd);
            let (reader, writer) = info.map(|(r, w)| (Some(r), Some(w))).unwrap_or((None, None));
            drop(writer);
            let mut child = spawned.map_err(|e| e.to_string())?;
            crate::procs::register(child.id());
            let hold = child.stdin.take();
            let (stdout, mut stderr) = (child.stdout.take(), child.stderr.take());
            let mut keeper = Keeper { child, hold };
            let (tx, rx) = std::sync::mpsc::channel();
            std::thread::spawn(move || {
                let mut text = Vec::new();
                if let Some(mut reader) = reader {
                    let _ = reader.read_to_end(&mut text);
                }
                let mut line = String::new();
                if let Some(stdout) = stdout {
                    let _ = std::io::BufReader::new(stdout).read_line(&mut line);
                }
                let _ = tx.send((text, line));
            });
            let broke = |keeper: Keeper, stderr: &mut Option<std::process::ChildStderr>, why: &str| {
                drop(keeper);
                let mut said = String::new();
                if let Some(stderr) = stderr {
                    let _ = stderr.read_to_string(&mut said);
                }
                let said = said.trim();
                Err(if said.is_empty() { why.to_string() } else { said.to_string() })
            };
            let Ok((text, line)) = rx.recv_timeout(START_WAIT) else { return broke(keeper, &mut stderr, "the room's network did not start in time") };
            if line.trim() != "ready" || !keeper.alive() {
                return broke(keeper, &mut stderr, "the room's network stopped while starting");
            }
            let info = if text.is_empty() { None } else { serde_json::from_slice(&text).ok() };
            Ok((keeper, info))
        }

        fn fresh(bwrap: &Path, args: Vec<std::ffi::OsString>) -> Result<(Keeper, Namespaces), String> {
            let (keeper, info) = start(bwrap, args, None)?;
            let info = info.ok_or("bubblewrap did not say which process holds the room's network")?;
            let pid = info.get("child-pid").and_then(serde_json::Value::as_u64).and_then(|p| u32::try_from(p).ok()).ok_or("bubblewrap did not say which process holds the room's network")?;
            let ns = Namespaces::of(pid, info.get("net-namespace").and_then(serde_json::Value::as_u64))?;
            Ok((keeper, ns))
        }

        struct Holder {
            ns: Arc<Namespaces>,
            keeper: Keeper,
            bwrap: PathBuf,
            socket: PathBuf,
            relay: PathBuf,
        }

        impl Holder {
            fn revive(&mut self, tries: u32) -> Result<(), String> {
                let mut left = tries;
                while !self.keeper.alive() {
                    match start(&self.bwrap, super::holder_args(Some((&self.socket, &self.relay)), false), Some(Arc::clone(&self.ns))) {
                        Ok((keeper, _)) => self.keeper = keeper,
                        Err(_) if left > 0 => {
                            left -= 1;
                            std::thread::sleep(Duration::from_millis(crate::rules::LOCAL.room_poll_ms as u64));
                        }
                        Err(e) => return Err(e),
                    }
                }
                Ok(())
            }
        }

        static HOLDERS: LazyLock<Mutex<HashMap<PathBuf, Holder>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

        fn holders() -> std::sync::MutexGuard<'static, HashMap<PathBuf, Holder>> {
            HOLDERS.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
        }

        static WATCH: std::sync::Once = std::sync::Once::new();

        fn watch() {
            WATCH.call_once(|| {
                let _ = std::thread::Builder::new().name("blackshard-room-nets".into()).spawn(|| loop {
                    std::thread::sleep(WATCH_EVERY);
                    for holder in holders().values_mut() {
                        let _ = holder.revive(0);
                    }
                });
            });
        }

        fn failed(detail: impl std::fmt::Display) -> String {
            crate::t!("ai.workspace.network_failed", detail = detail.to_string())
        }

        fn namespaces(room: &super::super::Room) -> Result<Arc<Namespaces>, String> {
            let (Some(bwrap), Some(relay), Some(socket)) = (super::bwrap(), super::relay(), room.socket.clone()) else { return Err(crate::i18n::t("ai.workspace.unavailable")) };
            let mut all = holders();
            if let Some(holder) = all.get_mut(&room.work) {
                holder.revive(RETRIES).map_err(failed)?;
                return Ok(Arc::clone(&holder.ns));
            }
            let (keeper, ns) = fresh(&bwrap, super::holder_args(Some((&socket, &relay)), true)).map_err(failed)?;
            let ns = Arc::new(ns);
            all.insert(room.work.clone(), Holder { ns: Arc::clone(&ns), keeper, bwrap, socket, relay });
            drop(all);
            watch();
            Ok(ns)
        }

        pub fn command(room: &super::super::Room, shell: &[&str]) -> Result<tokio::process::Command, String> {
            let bwrap = super::bwrap().ok_or_else(|| crate::i18n::t("ai.workspace.unavailable"))?;
            let ns = namespaces(room)?;
            let mut cmd = tokio::process::Command::new(bwrap);
            cmd.args(super::args(room)).args(shell);
            unsafe { cmd.pre_exec(move || ns.enter()) };
            Ok(cmd)
        }

        pub fn joins(bwrap: &Path) -> bool {
            let Ok((keeper, ns)) = fresh(bwrap, super::holder_args(None, true)) else { return false };
            let ns = Arc::new(ns);
            let mut probe = std::process::Command::new(bwrap);
            probe.args(super::system()).args(super::JOINED).args(["--die-with-parent", "/bin/sh", "-c", "exit 0"]).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
            unsafe { probe.pre_exec(move || ns.enter()) };
            let ok = probe.status().is_ok_and(|s| s.success());
            drop(keeper);
            ok
        }

        pub fn release(work: &Path) {
            let gone = holders().remove(work);
            drop(gone);
        }

        pub fn release_under(root: &Path) {
            let mut all = holders();
            let gone: Vec<PathBuf> = all.keys().filter(|k| k.starts_with(root)).cloned().collect();
            let gone: Vec<Holder> = gone.iter().filter_map(|k| all.remove(k)).collect();
            drop(all);
            drop(gone);
        }

        #[cfg(test)]
        pub fn holder_pid(work: &Path) -> Option<u32> {
            holders().get(work).map(|h| h.keeper.child.id())
        }
    }
}
