use std::sync::{Condvar, Mutex, OnceLock};
use std::time::Duration;

use tauri::{AppHandle, Manager, Runtime};

use crate::state::AppState;

const RECHECK: Duration = Duration::from_secs(30);

fn signal() -> &'static (Mutex<bool>, Condvar) {
    static SIGNAL: OnceLock<(Mutex<bool>, Condvar)> = OnceLock::new();
    SIGNAL.get_or_init(|| (Mutex::new(false), Condvar::new()))
}

pub fn nudge() {
    let (flag, condvar) = signal();
    if let Ok(mut nudged) = flag.lock() {
        *nudged = true;
    }
    condvar.notify_all();
}

pub fn wanted(state: &AppState) -> bool {
    crate::mobile::paired_any() || state.open_runtimes().iter().any(|runtime| runtime.data.conn().ok().and_then(|conn| crate::specters::load(&conn).ok()).is_some_and(|book| live(&book)))
}

pub fn live(book: &crate::specters::Book) -> bool {
    !book.paused && book.specters.iter().any(|specter| specter.on)
}

pub fn start<R: Runtime>(app: AppHandle<R>) {
    let _ = std::thread::Builder::new().name("awake".into()).spawn(move || {
        let mut held: Option<platform::Hold> = None;
        loop {
            let want = app.try_state::<AppState>().is_some_and(|state| wanted(&state));
            if want && held.is_none() {
                held = platform::hold(&crate::t!("core.desktop.awake_reason"));
            } else if !want {
                held = None;
            }
            let (flag, condvar) = signal();
            let Ok(guard) = flag.lock() else { return };
            let (mut nudged, _) = condvar.wait_timeout_while(guard, RECHECK, |nudged| !*nudged).unwrap_or_else(|e| e.into_inner());
            *nudged = false;
        }
    });
}

#[cfg(target_os = "macos")]
mod platform {
    use std::ffi::{c_char, c_void, CString};

    type CFStringRef = *const c_void;

    const UTF8: u32 = 0x0800_0100;
    const LEVEL_ON: u32 = 255;

    #[link(name = "CoreFoundation", kind = "framework")]
    unsafe extern "C" {
        fn CFStringCreateWithCString(allocator: *const c_void, text: *const c_char, encoding: u32) -> CFStringRef;
        fn CFRelease(value: *const c_void);
    }

    #[link(name = "IOKit", kind = "framework")]
    unsafe extern "C" {
        fn IOPMAssertionCreateWithName(kind: CFStringRef, level: u32, name: CFStringRef, id: *mut u32) -> i32;
        fn IOPMAssertionRelease(id: u32) -> i32;
    }

    pub struct Hold(u32);

    fn cf(text: &str) -> Option<CFStringRef> {
        let text = CString::new(text).ok()?;
        let made = unsafe { CFStringCreateWithCString(std::ptr::null(), text.as_ptr(), UTF8) };
        (!made.is_null()).then_some(made)
    }

    pub fn hold(reason: &str) -> Option<Hold> {
        let kind = cf("PreventUserIdleSystemSleep")?;
        let Some(name) = cf(reason) else {
            unsafe { CFRelease(kind) };
            return None;
        };
        let mut id = 0u32;
        let result = unsafe { IOPMAssertionCreateWithName(kind, LEVEL_ON, name, &mut id) };
        unsafe {
            CFRelease(kind);
            CFRelease(name);
        }
        (result == 0).then_some(Hold(id))
    }

    impl Drop for Hold {
        fn drop(&mut self) {
            unsafe { IOPMAssertionRelease(self.0) };
        }
    }
}

#[cfg(windows)]
mod platform {
    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::Power::{PowerClearRequest, PowerCreateRequest, PowerRequestSystemRequired, PowerSetRequest};
    use windows_sys::Win32::System::SystemServices::POWER_REQUEST_CONTEXT_VERSION;
    use windows_sys::Win32::System::Threading::{POWER_REQUEST_CONTEXT_SIMPLE_STRING, REASON_CONTEXT, REASON_CONTEXT_0};

    pub struct Hold {
        request: HANDLE,
        _reason: Vec<u16>,
    }

    pub fn hold(reason: &str) -> Option<Hold> {
        let mut text: Vec<u16> = reason.encode_utf16().chain(std::iter::once(0)).collect();
        let context = REASON_CONTEXT { Version: POWER_REQUEST_CONTEXT_VERSION, Flags: POWER_REQUEST_CONTEXT_SIMPLE_STRING, Reason: REASON_CONTEXT_0 { SimpleReasonString: text.as_mut_ptr() } };
        let request = unsafe { PowerCreateRequest(&context) };
        if request.is_null() || request == INVALID_HANDLE_VALUE {
            return None;
        }
        if unsafe { PowerSetRequest(request, PowerRequestSystemRequired) } == 0 {
            unsafe { CloseHandle(request) };
            return None;
        }
        Some(Hold { request, _reason: text })
    }

    impl Drop for Hold {
        fn drop(&mut self) {
            unsafe {
                PowerClearRequest(self.request, PowerRequestSystemRequired);
                CloseHandle(self.request);
            }
        }
    }

    unsafe impl Send for Hold {}
}

#[cfg(target_os = "linux")]
mod platform {
    use zbus::blocking::Connection;

    const APP: &str = "BlackShard";
    const GNOME_SUSPEND: u32 = 4;

    pub struct Hold {
        _session: Connection,
        _held: Vec<&'static str>,
    }

    pub fn hold(reason: &str) -> Option<Hold> {
        let session = Connection::session().ok()?;
        let mut held = Vec::new();
        let gnome: zbus::Result<u32> = session.call_method(Some("org.gnome.SessionManager"), "/org/gnome/SessionManager", Some("org.gnome.SessionManager"), "Inhibit", &(APP, 0u32, reason, GNOME_SUSPEND)).and_then(|reply| reply.body().deserialize());
        if gnome.is_ok() {
            held.push("org.gnome.SessionManager");
        }
        let freedesktop: zbus::Result<u32> = session.call_method(Some("org.freedesktop.PowerManagement"), "/org/freedesktop/PowerManagement/Inhibit", Some("org.freedesktop.PowerManagement.Inhibit"), "Inhibit", &(APP, reason)).and_then(|reply| reply.body().deserialize());
        if freedesktop.is_ok() {
            held.push("org.freedesktop.PowerManagement");
        }
        (!held.is_empty()).then_some(Hold { _session: session, _held: held })
    }
}

#[cfg(not(any(target_os = "macos", windows, target_os = "linux")))]
mod platform {
    pub struct Hold;

    pub fn hold(_reason: &str) -> Option<Hold> {
        None
    }
}
