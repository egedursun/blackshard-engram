use tauri::Url;

pub const LOOPBACK: [&str; 3] = ["127.0.0.1", "localhost", "[::1]"];

pub fn port_of(base_url: &str) -> Option<u16> {
    let url = Url::parse(base_url.trim()).ok()?;
    let host = url.host_str()?;
    LOOPBACK.contains(&host).then_some(())?;
    url.port_or_known_default()
}

pub fn listener_pid(port: u16) -> Option<i32> {
    let own = std::process::id() as i32;
    mac::pids().into_iter().filter(|pid| *pid != own).find(|pid| mac::listens(*pid, port))
}

pub fn supported() -> bool {
    cfg!(target_os = "macos")
}

pub fn bring(base_url: &str) -> bool {
    supported() && port_of(base_url).and_then(listener_pid).is_some_and(mac::activate)
}

#[cfg(target_os = "macos")]
mod mac {
    use std::ffi::c_void;

    const SOCKET_INFO: usize = 792;
    const PSI: usize = 24;
    const KIND: usize = PSI + 232;
    const PROTO: usize = PSI + 240;
    const LOCAL_PORT: usize = PROTO + 4;
    const STATE: usize = PROTO + 80;
    const SOCKINFO_TCP: i32 = 2;
    const TSI_S_LISTEN: i32 = 1;
    const PROC_PIDFDSOCKETINFO: i32 = 3;
    const SPARE_PIDS: usize = 128;
    const SPARE_FDS: usize = 32;

    pub fn pids() -> Vec<i32> {
        let count = unsafe { libc::proc_listallpids(std::ptr::null_mut(), 0) };
        if count <= 0 {
            return Vec::new();
        }
        let mut buf = vec![0i32; count as usize + SPARE_PIDS];
        let got = unsafe { libc::proc_listallpids(buf.as_mut_ptr() as *mut c_void, (buf.len() * std::mem::size_of::<i32>()) as i32) };
        buf.truncate(got.clamp(0, buf.len() as i32) as usize);
        buf.into_iter().filter(|p| *p > 0).collect()
    }

    fn int(buf: &[u8], at: usize) -> i32 {
        i32::from_ne_bytes([buf[at], buf[at + 1], buf[at + 2], buf[at + 3]])
    }

    pub fn listening_port(buf: &[u8; SOCKET_INFO]) -> Option<u16> {
        (int(buf, KIND) == SOCKINFO_TCP && int(buf, STATE) == TSI_S_LISTEN).then(|| u16::from_be(int(buf, LOCAL_PORT) as u16))
    }

    pub fn listens(pid: i32, port: u16) -> bool {
        let entry = std::mem::size_of::<libc::proc_fdinfo>();
        let size = unsafe { libc::proc_pidinfo(pid, libc::PROC_PIDLISTFDS, 0, std::ptr::null_mut(), 0) };
        if size <= 0 {
            return false;
        }
        let room = size as usize / entry + SPARE_FDS;
        let mut fds = vec![libc::proc_fdinfo { proc_fd: 0, proc_fdtype: 0 }; room];
        let got = unsafe { libc::proc_pidinfo(pid, libc::PROC_PIDLISTFDS, 0, fds.as_mut_ptr() as *mut c_void, (room * entry) as i32) };
        fds.truncate((got.max(0) as usize / entry).min(room));
        fds.iter().filter(|f| f.proc_fdtype == libc::PROX_FDTYPE_SOCKET as u32).any(|f| {
            let mut buf = [0u8; SOCKET_INFO];
            let got = unsafe { libc::proc_pidfdinfo(pid, f.proc_fd, PROC_PIDFDSOCKETINFO, buf.as_mut_ptr() as *mut c_void, SOCKET_INFO as i32) };
            got as usize == SOCKET_INFO && listening_port(&buf) == Some(port)
        })
    }

    pub fn activate(pid: i32) -> bool {
        use objc2_app_kit::{NSApplicationActivationOptions, NSRunningApplication};
        NSRunningApplication::runningApplicationWithProcessIdentifier(pid)
            .is_some_and(|app| app.activateWithOptions(NSApplicationActivationOptions::ActivateAllWindows))
    }
}

#[cfg(not(target_os = "macos"))]
mod mac {
    pub fn pids() -> Vec<i32> {
        Vec::new()
    }

    pub fn listens(_pid: i32, _port: u16) -> bool {
        false
    }

    pub fn activate(_pid: i32) -> bool {
        false
    }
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
    fn the_listening_socket_is_found_in_process_and_this_process_is_never_the_one_brought_forward() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let own = std::process::id() as i32;
        assert!(mac::listens(own, port), "the port is read from this process's own sockets");
        assert!(!mac::listens(own, port.wrapping_add(1)));
        assert_eq!(listener_pid(port), None, "the only listener is this process itself");
        drop(listener);
        assert!(!mac::listens(own, port));
        assert!(!bring(&format!("http://127.0.0.1:{port}")));
    }
}
