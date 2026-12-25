use tauri::Url;

pub const LSOF: &str = "/usr/sbin/lsof";
pub const LOOPBACK: [&str; 3] = ["127.0.0.1", "localhost", "[::1]"];

pub fn port_of(base_url: &str) -> Option<u16> {
    let url = Url::parse(base_url.trim()).ok()?;
    let host = url.host_str()?;
    LOOPBACK.contains(&host).then_some(())?;
    url.port_or_known_default()
}

pub fn listener_pid(port: u16) -> Option<i32> {
    let out = std::process::Command::new(LSOF)
        .args(["-nP", &format!("-iTCP:{port}"), "-sTCP:LISTEN", "-t"])
        .output()
        .ok()?;
    let own = std::process::id() as i32;
    String::from_utf8_lossy(&out.stdout)
        .lines()
        .filter_map(|line| line.trim().parse::<i32>().ok())
        .find(|pid| *pid != own)
}

#[cfg(target_os = "macos")]
pub fn activate(pid: i32) -> bool {
    use objc2_app_kit::{NSApplicationActivationOptions, NSRunningApplication};
    NSRunningApplication::runningApplicationWithProcessIdentifier(pid)
        .is_some_and(|app| app.activateWithOptions(NSApplicationActivationOptions::ActivateAllWindows))
}

#[cfg(not(target_os = "macos"))]
pub fn activate(_pid: i32) -> bool {
    false
}

pub fn bring(base_url: &str) -> bool {
    cfg!(target_os = "macos") && port_of(base_url).and_then(listener_pid).is_some_and(activate)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_blackshard_on_this_computer_is_brought_forward() {
        assert_eq!(port_of("http://127.0.0.1:7731"), Some(7731));
        assert_eq!(port_of("http://localhost:7732/"), Some(7732));
        assert_eq!(port_of("http://[::1]:7733"), Some(7733));
        assert_eq!(port_of("http://127.0.0.1"), Some(80));
        assert_eq!(port_of("http://192.168.1.4:7731"), None);
        assert_eq!(port_of("https://example.com:7731"), None);
        assert_eq!(port_of("not a url"), None);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn the_process_listening_on_the_port_is_found_and_this_one_is_never_it() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        assert_eq!(listener_pid(port), None, "the only listener is this process itself");
        drop(listener);
        assert!(!bring(&format!("http://127.0.0.1:{port}")));
    }
}
