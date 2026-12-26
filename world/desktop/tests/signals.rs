#![cfg(unix)]

use std::time::Duration;

use engram_world_desktop::shell;

#[test]
fn a_terminate_signal_reaches_the_shell_instead_of_killing_the_app() {
    let pid = std::process::id().to_string();
    let waiting = tauri::async_runtime::spawn(shell::next_signal());
    std::thread::sleep(Duration::from_millis(800));
    std::process::Command::new("kill").args(["-TERM", &pid]).status().unwrap();
    let got = tauri::async_runtime::block_on(async { tokio::time::timeout(Duration::from_secs(5), waiting).await });
    assert_eq!(
        got.ok().and_then(Result::ok).flatten(),
        Some("terminate"),
        "the shell quits through its own path, which stops the server and writes the database back"
    );
}
