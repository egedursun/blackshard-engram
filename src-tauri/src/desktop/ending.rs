use std::sync::atomic::{AtomicBool, Ordering};

use tauri::{AppHandle, Runtime};

static ENDING: AtomicBool = AtomicBool::new(false);

pub fn ending() -> bool {
    ENDING.load(Ordering::SeqCst)
}

fn mark() -> bool {
    !ENDING.swap(true, Ordering::SeqCst)
}

#[cfg(unix)]
fn leave<R: Runtime>(app: &AppHandle<R>) {
    if mark() {
        crate::tray::quit_now(app);
    }
}

pub fn install<R: Runtime>(app: &AppHandle<R>) {
    #[cfg(unix)]
    {
        let handle = app.clone();
        tauri::async_runtime::spawn(async move {
            let Ok(mut term) = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) else { return };
            if term.recv().await.is_some() {
                leave(&handle);
            }
        });
    }
    #[cfg(target_os = "macos")]
    macos::watch();
    #[cfg(target_os = "linux")]
    linux::watch(app.clone());
    #[cfg(windows)]
    windows::watch(app);
}

#[cfg(target_os = "macos")]
mod macos {
    use std::ptr::NonNull;

    use block2::RcBlock;
    use objc2_app_kit::{NSWorkspace, NSWorkspaceWillPowerOffNotification};
    use objc2_foundation::NSNotification;

    pub fn watch() {
        let center = NSWorkspace::sharedWorkspace().notificationCenter();
        let block = RcBlock::new(|_: NonNull<NSNotification>| {
            super::mark();
        });
        let token = unsafe { center.addObserverForName_object_queue_usingBlock(Some(NSWorkspaceWillPowerOffNotification), None, None, &block) };
        std::mem::forget(token);
    }
}

#[cfg(target_os = "linux")]
mod linux {
    use tauri::{AppHandle, Runtime};
    use zbus::blocking::{Connection, Proxy};

    pub fn watch<R: Runtime>(app: AppHandle<R>) {
        let _ = std::thread::Builder::new().name("ending".into()).spawn(move || {
            let Ok(system) = Connection::system() else { return };
            let Ok(manager) = Proxy::new(&system, "org.freedesktop.login1", "/org/freedesktop/login1", "org.freedesktop.login1.Manager") else { return };
            let reason = crate::t!("core.desktop.ending_reason");
            let _delay: Option<zbus::zvariant::OwnedFd> = manager.call("Inhibit", &("shutdown", "BlackShard", reason.as_str(), "delay")).ok();
            let Ok(signals) = manager.receive_signal("PrepareForShutdown") else { return };
            for signal in signals {
                if signal.body().deserialize::<bool>().unwrap_or(false) {
                    super::leave(&app);
                    return;
                }
            }
        });
    }
}

#[cfg(windows)]
mod windows {
    use std::sync::OnceLock;

    use tauri::{AppHandle, Manager, Runtime};
    use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows_sys::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
    use windows_sys::Win32::UI::WindowsAndMessaging::{WM_ENDSESSION, WM_QUERYENDSESSION};

    type Release = Box<dyn Fn() + Send + Sync>;

    static RELEASE: OnceLock<Release> = OnceLock::new();

    unsafe extern "system" fn proc(hwnd: HWND, message: u32, wparam: WPARAM, lparam: LPARAM, _id: usize, _data: usize) -> LRESULT {
        match message {
            WM_QUERYENDSESSION => {
                super::mark();
                1
            }
            WM_ENDSESSION if wparam != 0 => {
                super::mark();
                if let Some(release) = RELEASE.get() {
                    release();
                }
                0
            }
            _ => unsafe { DefSubclassProc(hwnd, message, wparam, lparam) },
        }
    }

    pub fn watch<R: Runtime>(app: &AppHandle<R>) {
        let handle = app.clone();
        let _ = RELEASE.set(Box::new(move || crate::release(&handle)));
        let Some(window) = app.get_webview_window("main") else { return };
        let Ok(hwnd) = window.hwnd() else { return };
        unsafe { SetWindowSubclass(hwnd.0 as HWND, Some(proc), 1, 0) };
    }
}
