use std::process::Command;
use std::sync::mpsc;
use std::time::{Duration, Instant};

use tauri::test::{mock_builder, mock_context, noop_assets, MockRuntime};
use tauri::{App, AppHandle};

const ROLE: &str = "ENGRAM_WORLD_SINGLE_ROLE";
const MARK: &str = "engram-world-second";

fn app_with(identifier: &str, seen: impl Fn(&AppHandle<MockRuntime>, Vec<String>) + Send + Sync + 'static) -> App<MockRuntime> {
    let mut context = mock_context(noop_assets());
    context.config_mut().identifier = identifier.to_string();
    mock_builder()
        .plugin(tauri_plugin_single_instance::init(move |app, args, _| seen(app, args)))
        .build(context)
        .unwrap()
}

#[test]
fn second_instance_role() {
    let Ok(identifier) = std::env::var(ROLE) else { return };
    let app = app_with(&identifier, |_, _| {});
    tauri_plugin_single_instance::destroy(&app);
    std::process::exit(3);
}

#[test]
fn a_second_instance_hands_over_to_the_first_and_exits() {
    let identifier = format!("com.blackshard.world.test.{}", std::process::id());
    let (tx, rx) = mpsc::channel::<Vec<String>>();
    let tx = std::sync::Mutex::new(tx);
    let first = app_with(&identifier, move |app, args| {
        engram_world_desktop::shell::reveal(app);
        let _ = tx.lock().unwrap().send(args);
    });
    let started = Instant::now();
    let status = loop {
        let status = Command::new(std::env::current_exe().unwrap())
            .args(["second_instance_role", MARK, "--exact", "--test-threads=1"])
            .env(ROLE, &identifier)
            .status()
            .unwrap();
        if status.code() == Some(0) || started.elapsed() > Duration::from_secs(10) {
            break status;
        }
        std::thread::sleep(Duration::from_millis(100));
    };
    assert_eq!(status.code(), Some(0));
    let args = rx.recv_timeout(Duration::from_secs(10)).unwrap();
    assert!(args.iter().any(|a| a == MARK), "{args:?}");
    tauri_plugin_single_instance::destroy(&first);
    let after = Command::new(std::env::current_exe().unwrap())
        .args(["second_instance_role", MARK, "--exact", "--test-threads=1"])
        .env(ROLE, &identifier)
        .status()
        .unwrap();
    assert_eq!(after.code(), Some(3));
    if cfg!(target_os = "macos") {
        let _ = std::fs::remove_file(format!("/tmp/{}_si.sock", identifier.replace(['.', '-'], "_")));
    }
}
