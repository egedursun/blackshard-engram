#![cfg(unix)]

mod common;

use std::io::{BufRead, BufReader, Write};
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant};

use common::{deadline, Helper};
use engram_world_desktop::shell::Signals;

const ROLE: &str = "ENGRAM_WORLD_SIGNAL_ROLE";
const READY: &str = "signals-ready";
const LISTEN: Duration = Duration::from_secs(20);
const STEP: Duration = Duration::from_secs(20);

#[test]
fn signal_listener_role() {
    if std::env::var_os(ROLE).is_none() {
        return;
    }
    let got = tauri::async_runtime::block_on(async {
        let mut signals = Signals::listen().expect("the signals can be watched");
        println!("\n{READY}");
        let _ = std::io::stdout().flush();
        tokio::time::timeout(LISTEN, signals.next()).await.ok()
    });
    println!("\nsignal-{}", got.unwrap_or("none"));
    let _ = std::io::stdout().flush();
    std::process::exit(if got.is_some() { 0 } else { 2 });
}

fn line_until(lines: &mpsc::Receiver<String>, wanted: impl Fn(&str) -> bool, what: &str) -> String {
    let started = Instant::now();
    loop {
        let left = STEP.checked_sub(started.elapsed()).unwrap_or_default();
        match lines.recv_timeout(left) {
            Ok(line) if wanted(&line) => return line,
            Ok(_) => continue,
            Err(e) => panic!("the signal helper never said {what} within {STEP:?}: {e}"),
        }
    }
}

#[test]
fn a_terminate_signal_reaches_the_shell_instead_of_killing_the_app() {
    let _bound = deadline("the terminate signal test", Duration::from_secs(90));
    let child = Command::new(std::env::current_exe().unwrap())
        .args(["signal_listener_role", "--exact", "--test-threads=1", "--nocapture"])
        .env(ROLE, "1")
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut helper = Helper(child);
    let out = helper.0.stdout.take().unwrap();
    let (tx, lines) = mpsc::channel::<String>();
    std::thread::spawn(move || {
        for line in BufReader::new(out).lines().map_while(Result::ok) {
            if tx.send(line).is_err() {
                break;
            }
        }
    });
    line_until(&lines, |l| l.trim() == READY, "that it listens");
    let sent = Command::new("kill").args(["-TERM", &helper.0.id().to_string()]).status().unwrap();
    assert!(sent.success());
    let said = line_until(&lines, |l| l.starts_with("signal-"), "which signal came");
    assert_eq!(
        said, "signal-terminate",
        "the shell quits through its own path, which stops the server and writes the database back"
    );
    assert!(helper.finish(STEP, || {}).success());
}
