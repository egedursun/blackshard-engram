#![cfg(windows)]

use std::io::Write;
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

const BIN: &str = env!("CARGO_BIN_EXE_blackshard-winbox");

const LIMIT: std::time::Duration = std::time::Duration::from_secs(300);

const KEEP: [&str; 19] = [
    "PATH", "PATHEXT", "SystemRoot", "SystemDrive", "windir", "ComSpec", "OS", "PROCESSOR_ARCHITECTURE", "PROCESSOR_IDENTIFIER", "PROCESSOR_LEVEL", "NUMBER_OF_PROCESSORS", "ProgramFiles", "ProgramFiles(x86)", "ProgramW6432", "ProgramData", "CommonProgramFiles", "CommonProgramFiles(x86)", "CommonProgramW6432", "ALLUSERSPROFILE",
];

fn step(what: &str) {
    eprintln!("[winbox test] {what}");
}

fn winbox(args: &[&str]) -> std::process::Output {
    step(&format!("winbox {}", args.first().unwrap_or(&"")));
    Command::new(BIN).args(args).output().unwrap()
}

fn sandboxed(store: &Path, room: &Path, script: &str) -> (i32, String) {
    step(&format!("run in {}: {}", room.file_name().unwrap().to_string_lossy(), script.chars().take(90).collect::<String>()));
    let started = std::time::Instant::now();
    let mut command = Command::new(BIN);
    command
        .args([store.to_str().unwrap(), room.to_str().unwrap()].iter().fold(vec!["run"], |mut v, a| {
            v.push(a);
            v
        }))
        .args(["--", "powershell.exe", "-NoLogo", "-NoProfile", "-NonInteractive", "-Command", "-"])
        .current_dir(room.join("files"))
        .env_clear();
    for key in KEEP {
        if let Some(value) = std::env::var_os(key) {
            command.env(key, value);
        }
    }
    let mut child = command
        .env("TEMP", room.join("tmp"))
        .env("TMP", room.join("tmp"))
        .env("USERPROFILE", room.join("files"))
        .env("APPDATA", room.join("tmp").join("AppData").join("Roaming"))
        .env("LOCALAPPDATA", room.join("tmp").join("AppData").join("Local"))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    child.stdin.take().unwrap().write_all(format!("{script}\nexit $LASTEXITCODE\n").as_bytes()).unwrap();
    let (mut stdout, mut stderr) = (child.stdout.take().unwrap(), child.stderr.take().unwrap());
    let out = std::thread::spawn(move || {
        let mut text = String::new();
        let _ = std::io::Read::read_to_string(&mut stdout, &mut text);
        text
    });
    let err = std::thread::spawn(move || {
        let mut text = String::new();
        let _ = std::io::Read::read_to_string(&mut stderr, &mut text);
        text
    });
    let status = loop {
        if let Some(status) = child.try_wait().unwrap() {
            break status;
        }
        if started.elapsed() > LIMIT {
            let _ = child.kill();
            let _ = child.wait();
            panic!("stopped after {}s: {script}\n{}{}", LIMIT.as_secs(), out.join().unwrap_or_default(), err.join().unwrap_or_default());
        }
        std::thread::sleep(std::time::Duration::from_millis(100));
    };
    let text = format!("{}{}", out.join().unwrap_or_default(), err.join().unwrap_or_default());
    step(&format!("  exit {:?} after {:.1}s", status.code(), started.elapsed().as_secs_f32()));
    (status.code().unwrap_or(-1), text)
}

fn tcp(host: &str, port: u16) -> String {
    format!("try {{ $c = [System.Net.Sockets.TcpClient]::new(); $t = $c.ConnectAsync('{host}', {port}); if ($t.Wait(4000) -and $c.Connected) {{ 'open' }} else {{ 'closed' }} }} catch {{ 'blocked' }}")
}

fn room(root: &Path, name: &str) -> PathBuf {
    let dir = root.join(name);
    std::fs::create_dir_all(dir.join("files")).unwrap();
    std::fs::create_dir_all(dir.join("tmp")).unwrap();
    dir
}

#[test]
#[ignore = "creates Windows users and firewall filters; run as administrator on a test machine"]
fn a_conversation_runs_as_its_own_user_sees_only_its_room_and_reaches_only_the_proxy() {
    let home = PathBuf::from(std::env::var("LOCALAPPDATA").unwrap()).join(format!("bs-winbox-test-{}", std::process::id()));
    let store = home.join("store");
    let rooms = home.join("rooms");
    let (a, b) = (room(&rooms, "a"), room(&rooms, "b"));
    std::fs::write(b.join("files").join("secret.txt"), "gizli").unwrap();
    let mine = PathBuf::from(std::env::var("USERPROFILE").unwrap()).join(format!("bs-owner-{}.txt", std::process::id()));
    std::fs::write(&mine, "sahibin").unwrap();

    let set = winbox(&["setup", store.to_str().unwrap(), "2", "0"]);
    assert!(set.status.success(), "setup: {}", String::from_utf8_lossy(&set.stderr));
    let port: u16 = String::from_utf8_lossy(&set.stdout).trim().trim_start_matches("ready ").parse().unwrap();
    assert!(winbox(&["status", store.to_str().unwrap()]).status.success());
    let proxy = TcpListener::bind(("127.0.0.1", port)).unwrap();
    let other = TcpListener::bind(("127.0.0.1", 0)).unwrap();
    let other_port = other.local_addr().unwrap().port();

    let (code, out) = sandboxed(&store, &a, "whoami; 'merhaba' | Set-Content mine.txt; Get-Content mine.txt; $env:TEMP | Out-Null");
    assert_eq!(code, 0, "{out}");
    assert!(out.contains("bs-sandbox-") && out.contains("merhaba"), "it runs as a sandbox user and writes its own room: {out}");

    let secret = b.join("files").join("secret.txt");
    let (_, out) = sandboxed(&store, &a, &format!("try {{ Get-Content -ErrorAction Stop '{}' }} catch {{ 'denied' }}", secret.display()));
    assert_eq!(out.trim(), "denied", "another conversation's room is closed");
    let (_, out) = sandboxed(&store, &a, &format!("try {{ Get-Content -ErrorAction Stop '{}' }} catch {{ 'denied' }}", mine.display()));
    assert_eq!(out.trim(), "denied", "the owner's files are closed");
    let (_, out) = sandboxed(&store, &a, &format!("try {{ Get-ChildItem -ErrorAction Stop '{}' | Out-Null; 'listed' }} catch {{ 'denied' }}", std::env::var("USERPROFILE").unwrap()));
    assert_eq!(out.trim(), "denied", "the owner's home can't be listed");
    let escape = b.join("files").join("written.txt");
    let _ = sandboxed(&store, &a, &format!("'x' | Set-Content '{}'", escape.display()));
    assert!(!escape.exists(), "nothing is written into another room");

    let (_, out) = sandboxed(&store, &a, &tcp("127.0.0.1", port));
    assert_eq!(out.trim(), "open", "the proxy port is reachable");
    let (_, out) = sandboxed(&store, &a, &tcp("127.0.0.1", other_port));
    assert_ne!(out.trim(), "open", "other localhost services are closed");
    let (_, out) = sandboxed(&store, &a, &tcp("::1", other_port));
    assert_ne!(out.trim(), "open", "IPv6 localhost is closed");
    let (_, out) = sandboxed(&store, &a, &format!("$l = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0); $l.Start(); $own = $l.LocalEndpoint.Port; {}", tcp("127.0.0.1", 0).replace(", 0)", ", $own)")));
    assert_ne!(out.trim(), "open", "even the room's own listener is closed to direct connections; the app's proxy carries those after checking who listens");
    let (_, out) = sandboxed(&store, &a, &tcp("1.1.1.1", 443));
    assert_ne!(out.trim(), "open", "nothing goes out except through the proxy");
    let (_, out) = sandboxed(&store, &a, &tcp("192.168.64.1", 22));
    assert_ne!(out.trim(), "open", "the home network is closed");

    let (code, out) = sandboxed(&store, &b, "Get-Content secret.txt");
    assert_eq!((code, out.trim()), (0, "gizli"), "room b reads its own files");
    let (_, out) = sandboxed(&store, &b, &format!("try {{ Get-Content -ErrorAction Stop '{}' }} catch {{ 'denied' }}", a.join("files").join("mine.txt").display()));
    assert_eq!(out.trim(), "denied", "and room a stays closed to it, whichever user it got");

    let one = home.join("one");
    let small = winbox(&["setup", one.to_str().unwrap(), "1", &port.to_string()]);
    assert!(small.status.success(), "{}", String::from_utf8_lossy(&small.stderr));
    let (_, first) = sandboxed(&one, &a, "whoami");
    let (code, out) = sandboxed(&one, &b, &format!("whoami; try {{ Get-Content -ErrorAction Stop '{}' }} catch {{ 'denied' }}", a.join("files").join("mine.txt").display()));
    assert_eq!(code, 0, "{out}");
    assert!(out.contains(first.trim()) && out.trim().ends_with("denied"), "a user moved to another room loses the old one: {out}");

    drop(proxy);
    drop(other);
    assert!(winbox(&["remove", store.to_str().unwrap()]).status.success());
    let gone = winbox(&["status", store.to_str().unwrap()]);
    assert!(!gone.status.success(), "remove takes the users away");
    let _ = std::fs::remove_file(&mine);
    let _ = std::fs::remove_dir_all(&home);
}
