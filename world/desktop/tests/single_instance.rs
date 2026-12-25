mod common;

use std::process::Command;
use std::time::{Duration, Instant};

use common::{place, Fixed};
use engram_world_desktop::shell::{self, Screen, BLANK, MAIN};
use tauri::test::{mock_builder, mock_context, noop_assets, MockRuntime};
use tauri::{App, Manager};

const ROLE: &str = "ENGRAM_WORLD_SINGLE_ROLE";
const MARK: &str = "engram-world-second";

fn context(identifier: &str) -> tauri::Context<MockRuntime> {
    let mut context = mock_context(noop_assets());
    context.config_mut().identifier = identifier.to_string();
    context
}

fn first(identifier: &str) -> App<MockRuntime> {
    mock_builder().plugin(shell::single_instance()).build(context(identifier)).unwrap()
}

#[cfg(windows)]
fn pump() {
    use windows_sys::Win32::UI::WindowsAndMessaging::{DispatchMessageW, PeekMessageW, TranslateMessage, MSG, PM_REMOVE};
    unsafe {
        let mut msg: MSG = std::mem::zeroed();
        while PeekMessageW(&mut msg, std::ptr::null_mut(), 0, 0, PM_REMOVE) != 0 {
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
    }
}

#[cfg(not(windows))]
fn pump() {}

fn second(identifier: &str) -> std::process::ExitStatus {
    let mut child = Command::new(std::env::current_exe().unwrap())
        .args(["second_instance_role", MARK, "--exact", "--test-threads=1"])
        .env(ROLE, identifier)
        .spawn()
        .unwrap();
    loop {
        if let Some(status) = child.try_wait().unwrap() {
            return status;
        }
        pump();
        std::thread::sleep(Duration::from_millis(10));
    }
}

fn until(what: impl Fn() -> bool) -> bool {
    let started = Instant::now();
    while started.elapsed() < Duration::from_secs(10) {
        pump();
        if what() {
            return true;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    pump();
    what()
}

fn handed_over(identifier: &str) -> bool {
    let started = Instant::now();
    loop {
        let status = second(identifier);
        if status.code() == Some(0) {
            return true;
        }
        if started.elapsed() > Duration::from_secs(10) {
            return false;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
}

fn cleanup(identifier: &str) {
    if cfg!(target_os = "macos") {
        let _ = std::fs::remove_file(format!("/tmp/{}_si.sock", identifier.replace(['.', '-'], "_")));
    }
}

#[test]
fn second_instance_role() {
    let Ok(identifier) = std::env::var(ROLE) else { return };
    let app = mock_builder()
        .plugin(tauri_plugin_single_instance::init(|_, _, _| {}))
        .build(context(&identifier))
        .unwrap();
    tauri_plugin_single_instance::destroy(&app);
    std::process::exit(3);
}

#[test]
fn a_second_instance_opens_the_closed_window_of_the_first_and_exits() {
    let identifier = format!("com.blackshard.world.test.p{}", std::process::id());
    let dir = tempfile::tempdir().unwrap();
    let app = first(&identifier);
    let handle = app.handle().clone();
    shell::launch(&handle, &place(dir.path(), 0, None), &Fixed).unwrap();
    assert!(handle.get_webview_window(MAIN).is_none());
    assert!(handed_over(&identifier));
    assert!(until(|| handle.get_webview_window(MAIN).is_some()), "the first instance opens its window");
    let window = handle.get_webview_window(MAIN).unwrap();
    shell::rest(&handle);
    assert_eq!(window.url().unwrap().as_str(), BLANK);
    assert!(handed_over(&identifier));
    let page = handle.state::<Screen>().page.clone();
    assert!(
        until(|| window.url().map(|u| u == page).unwrap_or(false)),
        "the resting window is brought back to the screen"
    );
    assert_eq!(handle.webview_windows().len(), 1);
    tauri_plugin_single_instance::destroy(&app);
    assert_eq!(second(&identifier).code(), Some(3), "without a first instance the next one runs on its own");
    shell::stop(&handle);
    cleanup(&identifier);
}
