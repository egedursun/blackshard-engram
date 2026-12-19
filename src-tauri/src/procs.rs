use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, ExitStatus};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use sysinfo::{Pid, ProcessesToUpdate, Signal, System};

static LIVE: LazyLock<Mutex<HashSet<u32>>> = LazyLock::new(|| Mutex::new(HashSet::new()));

pub struct Managed {
    child: Child,
    pid_file: Option<PathBuf>,
}

pub fn register(pid: u32) {
    if let Ok(mut live) = LIVE.lock() {
        live.insert(pid);
    }
}

pub(crate) fn adopt(pid: u32) {
    register(pid);
    watch(pid);
}

#[cfg(test)]
pub fn tracked(pid: u32) -> bool {
    LIVE.lock().map(|live| live.contains(&pid)).unwrap_or(false)
}

pub fn unregister(pid: u32) {
    if let Ok(mut live) = LIVE.lock() {
        live.remove(&pid);
    }
}

fn signal_term(pid: u32) -> bool {
    let Ok(mut system) = System::new() else { return false };
    let target = Pid::from_u32(pid);
    system.refresh_processes(ProcessesToUpdate::Some(&[target]), true);
    system.process(target).and_then(|p| p.kill_with(Signal::Term)).unwrap_or(false)
}

impl Managed {
    pub fn spawn(command: &mut Command, pid_file: Option<PathBuf>) -> std::io::Result<Self> {
        hide_window(command);
        let child = command.spawn()?;
        adopt(child.id());
        if let Some(path) = &pid_file {
            let _ = fs::write(path, child.id().to_string());
        }
        Ok(Self { child, pid_file })
    }

    #[cfg(test)]
    pub fn id(&self) -> u32 {
        self.child.id()
    }

    pub fn exited(&mut self) -> Option<ExitStatus> {
        self.child.try_wait().ok().flatten()
    }

    pub fn alive(&mut self) -> bool {
        matches!(self.child.try_wait(), Ok(None))
    }

    pub fn stop(mut self, grace: Duration) {
        if self.alive() && signal_term(self.child.id()) {
            let deadline = Instant::now() + grace;
            while Instant::now() < deadline {
                if !self.alive() {
                    break;
                }
                std::thread::sleep(Duration::from_millis(50));
            }
        }
    }
}

impl Drop for Managed {
    fn drop(&mut self) {
        if matches!(self.child.try_wait(), Ok(None)) {
            let _ = self.child.kill();
        }
        let _ = self.child.wait();
        unregister(self.child.id());
        if let Some(path) = &self.pid_file {
            let _ = fs::remove_file(path);
        }
    }
}

#[cfg(unix)]
pub(crate) fn watch(child: u32) {
    let parent = std::process::id();
    let script = format!(
        "while kill -0 {parent} 2>/dev/null && kill -0 {child} 2>/dev/null; do sleep 2; done; if kill -0 {child} 2>/dev/null; then kill -TERM {child}; sleep 8; kill -KILL {child} 2>/dev/null; fi"
    );
    let spawned = Command::new("/bin/sh")
        .arg("-c")
        .arg(script)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn();
    if let Ok(mut watcher) = spawned {
        std::thread::spawn(move || {
            let _ = watcher.wait();
        });
    }
}

#[cfg(windows)]
fn kill_on_close_job() -> Option<windows_sys::Win32::Foundation::HANDLE> {
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::JobObjects::{CreateJobObjectW, JobObjectExtendedLimitInformation, SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE};
    static JOB: std::sync::OnceLock<usize> = std::sync::OnceLock::new();
    let job = *JOB.get_or_init(|| unsafe {
        let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        if job.is_null() {
            return 0;
        }
        let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        let size = std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32;
        if SetInformationJobObject(job, JobObjectExtendedLimitInformation, &limits as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION as *const std::ffi::c_void, size) == 0 {
            CloseHandle(job);
            return 0;
        }
        job as usize
    });
    (job != 0).then_some(job as windows_sys::Win32::Foundation::HANDLE)
}

#[cfg(windows)]
pub(crate) fn watch(child: u32) {
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::JobObjects::AssignProcessToJobObject;
    use windows_sys::Win32::System::Threading::{OpenProcess, PROCESS_SET_QUOTA, PROCESS_TERMINATE};
    let Some(job) = kill_on_close_job() else { return };
    unsafe {
        let process = OpenProcess(PROCESS_SET_QUOTA | PROCESS_TERMINATE, 0, child);
        if process.is_null() {
            return;
        }
        AssignProcessToJobObject(job, process);
        CloseHandle(process);
    }
}

#[cfg(not(any(unix, windows)))]
pub(crate) fn watch(_child: u32) {}

pub fn kill_pid(pid: u32) {
    let Ok(mut system) = System::new() else { return };
    let target = Pid::from_u32(pid);
    system.refresh_processes(ProcessesToUpdate::Some(&[target]), true);
    if let Some(process) = system.process(target) {
        process.kill();
    }
}

pub fn kill_all() {
    let pids: Vec<u32> = LIVE.lock().map(|l| l.iter().copied().collect()).unwrap_or_default();
    if pids.is_empty() {
        return;
    }
    let Ok(mut system) = System::new() else { return };
    let targets: Vec<Pid> = pids.iter().map(|p| Pid::from_u32(*p)).collect();
    system.refresh_processes(ProcessesToUpdate::Some(&targets), true);
    for target in targets {
        if let Some(process) = system.process(target) {
            process.kill();
        }
    }
}

pub fn reap_pid_file(pid_file: &Path, owned_root: &Path) {
    let Some(pid) = fs::read_to_string(pid_file).ok().and_then(|v| v.trim().parse::<u32>().ok()) else { return };
    reap(pid, owned_root);
    let _ = fs::remove_file(pid_file);
}

pub fn reap(pid: u32, owned_root: &Path) {
    let Ok(mut system) = System::new() else { return };
    let target = Pid::from_u32(pid);
    system.refresh_processes(ProcessesToUpdate::Some(&[target]), true);
    let Some(process) = system.process(target) else { return };
    let ours = process.exe().map(|exe| exe.starts_with(owned_root) || short(exe).starts_with(short(owned_root))).unwrap_or(false);
    if !ours {
        return;
    }
    if process.kill_with(Signal::Term) != Some(true) {
        process.kill();
    }
    let deadline = Instant::now() + Duration::from_secs(10);
    while Instant::now() < deadline {
        std::thread::sleep(Duration::from_millis(100));
        system.refresh_processes(ProcessesToUpdate::Some(&[target]), true);
        if system.process(target).is_none() {
            return;
        }
    }
    if let Some(process) = system.process(target) {
        process.kill();
    }
}

pub fn hide_window(command: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    #[cfg(not(windows))]
    let _ = command;
}

#[cfg(windows)]
pub fn short(path: &Path) -> PathBuf {
    use std::os::windows::ffi::{OsStrExt, OsStringExt};
    use windows_sys::Win32::Storage::FileSystem::GetShortPathNameW;
    if path.as_os_str().to_string_lossy().is_ascii() {
        return path.to_path_buf();
    }
    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
    let mut buf = vec![0u16; 1024];
    let len = unsafe { GetShortPathNameW(wide.as_ptr(), buf.as_mut_ptr(), buf.len() as u32) } as usize;
    if len == 0 || len >= buf.len() {
        return path.to_path_buf();
    }
    let out = PathBuf::from(std::ffi::OsString::from_wide(&buf[..len]));
    if out.as_os_str().to_string_lossy().is_ascii() {
        out
    } else {
        path.to_path_buf()
    }
}

#[cfg(not(windows))]
pub fn short(path: &Path) -> PathBuf {
    path.to_path_buf()
}

pub fn relative(base: &Path, path: &Path) -> PathBuf {
    path.strip_prefix(base).map(Path::to_path_buf).unwrap_or_else(|_| short(path))
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    #[test]
    fn relative_paths_are_taken_from_the_base_or_left_whole() {
        assert_eq!(relative(Path::new("/a/b"), Path::new("/a/b/c/d")), PathBuf::from("c/d"));
        assert_eq!(relative(Path::new("/a/b"), Path::new("/x/y")), PathBuf::from("/x/y"));
        assert_eq!(short(Path::new("/ç/ş")), PathBuf::from("/ç/ş"));
    }

    mod integration {
        use super::*;

        fn sleeper() -> Command {
            let mut command = Command::new("/bin/sleep");
            command.arg("30");
            command
        }

        fn running(pid: u32) -> bool {
            let mut system = System::new().unwrap();
            system.refresh_processes(ProcessesToUpdate::Some(&[Pid::from_u32(pid)]), true);
            system.process(Pid::from_u32(pid)).is_some_and(|p| !matches!(p.status(), sysinfo::ProcessStatus::Zombie))
        }

        #[test]
        fn a_managed_process_writes_its_pid_stops_on_request_and_cleans_up() {
            let dir = crate::testing::TempDir::new("procs-managed");
            let pid_file = dir.join("engine.pid");
            let mut managed = Managed::spawn(&mut sleeper(), Some(pid_file.clone())).unwrap();
            let pid = managed.id();
            assert_eq!(fs::read_to_string(&pid_file).unwrap(), pid.to_string());
            assert!(managed.alive() && managed.exited().is_none());
            assert!(LIVE.lock().unwrap().contains(&pid), "it is known so it can be stopped when the app quits");
            managed.stop(Duration::from_secs(5));
            assert!(!running(pid));
            assert!(!pid_file.exists() && !LIVE.lock().unwrap().contains(&pid));
            let killed = Managed::spawn(&mut sleeper(), None).unwrap();
            let pid = killed.id();
            drop(killed);
            assert!(!running(pid), "dropping a process stops it");
        }

        #[test]
        fn a_leftover_engine_is_reaped_only_when_it_is_ours() {
            let dir = crate::testing::TempDir::new("procs-reap");
            let mut child = sleeper().spawn().unwrap();
            let pid_file = dir.join("old.pid");
            fs::write(&pid_file, child.id().to_string()).unwrap();
            reap_pid_file(&pid_file, &dir);
            assert!(matches!(child.try_wait(), Ok(None)), "a process outside the app's folder is never killed, even with a stale pid file");
            assert!(!pid_file.exists());
            reap(child.id(), Path::new("/bin"));
            let _ = child.wait();
            assert!(!running(child.id()));
            fs::write(&pid_file, "not a pid").unwrap();
            reap_pid_file(&pid_file, &dir);
            assert!(pid_file.exists(), "an unreadable pid file is left alone");
        }

        #[test]
        fn everything_registered_is_stopped_together() {
            let mut a = sleeper().spawn().unwrap();
            let mut b = sleeper().spawn().unwrap();
            register(a.id());
            register(b.id());
            kill_all();
            let (_, _) = (a.wait().unwrap(), b.wait().unwrap());
            unregister(a.id());
            unregister(b.id());
            let mut c = sleeper().spawn().unwrap();
            kill_pid(c.id());
            assert!(!c.wait().unwrap().success());
        }
    }
}
