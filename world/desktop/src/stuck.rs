use std::sync::Mutex;
use std::time::{Duration, Instant};

pub const STUCK_EVERY: Duration = Duration::from_secs(2);
pub const STUCK_CHECKS: u32 = 3;
pub const AUDIBLE_FRESH: Duration = Duration::from_secs(5);
pub const RECYCLE_AWAY: Duration = Duration::from_secs(30);
pub const RECYCLE_GAP: Duration = Duration::from_secs(15);
pub const RECYCLE_SETTLE: Duration = Duration::from_millis(300);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Why {
    Return,
    Wake,
    Unlock,
    Stuck,
}

impl Why {
    pub fn word(self) -> &'static str {
        match self {
            Why::Return => "return",
            Why::Wake => "wake",
            Why::Unlock => "unlock",
            Why::Stuck => "stuck",
        }
    }
}

#[derive(Default)]
pub struct Recycler {
    away: Mutex<Option<Instant>>,
    last: Mutex<Option<Instant>>,
}

impl Recycler {
    pub fn left(&self, now: Instant) {
        self.away.lock().unwrap_or_else(|e| e.into_inner()).get_or_insert(now);
    }

    pub fn returned(&self, now: Instant) -> bool {
        let away = self.away.lock().unwrap_or_else(|e| e.into_inner()).take();
        away.is_some_and(|at| now.duration_since(at) >= RECYCLE_AWAY)
    }

    pub fn allow(&self, now: Instant) -> bool {
        let mut last = self.last.lock().unwrap_or_else(|e| e.into_inner());
        if last.is_some_and(|at| now.duration_since(at) < RECYCLE_GAP) {
            return false;
        }
        *last = Some(now);
        true
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Step {
    Resume,
    Reload,
    Gpu,
}

pub const STEPS: [Step; 3] = [Step::Resume, Step::Gpu, Step::Reload];

impl Step {
    pub fn word(self) -> &'static str {
        match self {
            Step::Resume => "resume",
            Step::Reload => "reload",
            Step::Gpu => "gpu",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Verdict {
    Fine,
    Waiting,
    Stuck(Step),
    Recovered(Step),
    GaveUp,
}

#[derive(Debug, Default)]
pub struct Watchdog {
    stuck_for: u32,
    tried: Option<usize>,
    gave_up: bool,
}

impl Watchdog {
    pub fn observe(&mut self, audible: bool, running: Option<bool>) -> Verdict {
        if !(audible && running == Some(false)) {
            self.stuck_for = 0;
            if audible && running == Some(true) {
                if let Some(i) = self.tried.take() {
                    self.gave_up = false;
                    return Verdict::Recovered(STEPS[i]);
                }
            }
            return Verdict::Fine;
        }
        self.stuck_for += 1;
        if self.stuck_for < STUCK_CHECKS {
            return Verdict::Waiting;
        }
        self.stuck_for = 0;
        let next = self.tried.map_or(0, |i| i + 1);
        if next >= STEPS.len() {
            if self.gave_up {
                return Verdict::Waiting;
            }
            self.gave_up = true;
            return Verdict::GaveUp;
        }
        self.tried = Some(next);
        Verdict::Stuck(STEPS[next])
    }
}

pub fn running(outputs: &[Option<bool>]) -> Option<bool> {
    if outputs.contains(&Some(true)) {
        Some(true)
    } else if outputs.contains(&Some(false)) {
        Some(false)
    } else {
        None
    }
}

#[derive(Default)]
pub struct Heard {
    pub audible: bool,
    pub at: Option<Instant>,
}

impl Heard {
    pub fn fresh(&self, now: Instant) -> bool {
        self.audible && self.at.is_some_and(|at| now.duration_since(at) <= AUDIBLE_FRESH)
    }
}

#[derive(Default)]
pub struct AudioWatch {
    pub heard: Mutex<Heard>,
    pub dog: Mutex<Watchdog>,
}

impl AudioWatch {
    pub fn hear(&self, audible: bool, now: Instant) {
        let mut heard = self.heard.lock().unwrap_or_else(|e| e.into_inner());
        heard.audible = audible;
        heard.at = Some(now);
    }

    pub fn audible(&self, now: Instant) -> bool {
        self.heard.lock().unwrap_or_else(|e| e.into_inner()).fresh(now)
    }

    pub fn observe(&self, audible: bool, running: Option<bool>) -> Verdict {
        self.dog.lock().unwrap_or_else(|e| e.into_inner()).observe(audible, running)
    }
}

#[cfg(target_os = "macos")]
mod imp {
    use std::ffi::c_void;

    use objc2::runtime::{AnyObject, Bool};
    use objc2::{msg_send, sel};

    #[repr(C)]
    struct Address {
        selector: u32,
        scope: u32,
        element: u32,
    }

    const SYSTEM_OBJECT: u32 = 1;
    const GLOBAL: u32 = u32::from_be_bytes(*b"glob");
    const PID_TO_PROCESS: u32 = u32::from_be_bytes(*b"id2p");
    const RUNNING_OUTPUT: u32 = u32::from_be_bytes(*b"piro");
    const DEFAULT_OUTPUT: u32 = u32::from_be_bytes(*b"dOut");
    const RUNNING_SOMEWHERE: u32 = u32::from_be_bytes(*b"gone");
    const MUTED_AUDIO: usize = 1;
    const UNMUTED: usize = 0;

    #[link(name = "CoreAudio", kind = "framework")]
    extern "C" {
        fn AudioObjectGetPropertyData(
            object: u32,
            address: *const Address,
            qualifier_size: u32,
            qualifier: *const c_void,
            size: *mut u32,
            data: *mut c_void,
        ) -> i32;
    }

    fn read_u32(object: u32, selector: u32, qualifier: Option<&i32>) -> Option<u32> {
        let at = Address {
            selector,
            scope: GLOBAL,
            element: 0,
        };
        let mut out = 0u32;
        let mut size = std::mem::size_of::<u32>() as u32;
        let (qsize, q) = match qualifier {
            Some(pid) => (std::mem::size_of::<i32>() as u32, (pid as *const i32).cast::<c_void>()),
            None => (0, std::ptr::null()),
        };
        let status = unsafe { AudioObjectGetPropertyData(object, &at, qsize, q, &mut size, (&mut out as *mut u32).cast()) };
        (status == 0).then_some(out)
    }

    pub fn process_output(pid: i32) -> Option<bool> {
        if pid <= 0 {
            return None;
        }
        let object = read_u32(SYSTEM_OBJECT, PID_TO_PROCESS, Some(&pid))?;
        if object == 0 {
            return Some(false);
        }
        read_u32(object, RUNNING_OUTPUT, None).map(|v| v != 0)
    }

    pub fn device_output() -> Option<bool> {
        let device = read_u32(SYSTEM_OBJECT, DEFAULT_OUTPUT, None).filter(|d| *d != 0)?;
        read_u32(device, RUNNING_SOMEWHERE, None).map(|v| v != 0)
    }

    fn view<'a>(ptr: *mut c_void) -> Option<&'a AnyObject> {
        (!ptr.is_null()).then(|| unsafe { &*(ptr as *const AnyObject) })
    }

    fn answers(obj: &AnyObject, selector: objc2::runtime::Sel) -> bool {
        let yes: Bool = unsafe { msg_send![obj, respondsToSelector: selector] };
        yes.as_bool()
    }

    pub fn pids(webview: *mut c_void) -> [i32; 2] {
        let Some(obj) = view(webview) else { return [0, 0] };
        let gpu: i32 = if answers(obj, sel!(_gpuProcessIdentifier)) {
            unsafe { msg_send![obj, _gpuProcessIdentifier] }
        } else {
            0
        };
        let web: i32 = if answers(obj, sel!(_webProcessIdentifier)) {
            unsafe { msg_send![obj, _webProcessIdentifier] }
        } else {
            0
        };
        [gpu, web]
    }

    pub fn nudge(webview: *mut c_void) -> bool {
        let Some(obj) = view(webview) else { return false };
        let mut done = false;
        if answers(obj, sel!(setAllMediaPlaybackSuspended:completionHandler:)) {
            let none: Option<&block2::DynBlock<dyn Fn()>> = None;
            unsafe {
                let _: () = msg_send![obj, setAllMediaPlaybackSuspended: Bool::YES, completionHandler: none];
                let _: () = msg_send![obj, setAllMediaPlaybackSuspended: Bool::NO, completionHandler: none];
            }
            done = true;
        }
        if answers(obj, sel!(_setPageMuted:)) {
            unsafe {
                let _: () = msg_send![obj, _setPageMuted: MUTED_AUDIO];
                let _: () = msg_send![obj, _setPageMuted: UNMUTED];
            }
            done = true;
        }
        done
    }

    pub fn end_gpu(gpu: i32) -> bool {
        gpu > 0 && gpu != std::process::id() as i32 && unsafe { libc::kill(gpu, libc::SIGKILL) } == 0
    }
}

#[cfg(not(target_os = "macos"))]
mod imp {
    use std::ffi::c_void;

    pub fn process_output(_pid: i32) -> Option<bool> {
        None
    }

    pub fn device_output() -> Option<bool> {
        None
    }

    pub fn pids(_webview: *mut c_void) -> [i32; 2] {
        [0, 0]
    }

    pub fn nudge(_webview: *mut c_void) -> bool {
        false
    }

    pub fn end_gpu(_gpu: i32) -> bool {
        false
    }
}

pub use imp::{device_output, end_gpu, nudge, pids, process_output};

pub fn output_of(pids: [i32; 2]) -> Option<bool> {
    let by_process = running(&pids.map(process_output));
    by_process.or_else(device_output)
}
