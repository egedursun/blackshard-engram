#[cfg(not(target_os = "linux"))]
use std::net::{IpAddr, SocketAddr};

#[cfg(not(target_os = "linux"))]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct Tcp {
    pub local: SocketAddr,
    pub remote: SocketAddr,
    pub listening: bool,
}

#[cfg(not(target_os = "linux"))]
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub enum Tenant {
    #[cfg(target_os = "macos")]
    Port(u16),
    #[cfg(windows)]
    Base(std::path::PathBuf),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Origin {
    #[cfg(not(target_os = "macos"))]
    Anonymous,
    #[cfg(target_os = "macos")]
    Room(Tenant),
    #[cfg(windows)]
    Peer { peer: SocketAddr, local: SocketAddr },
}

#[cfg(not(target_os = "linux"))]
impl Origin {
    pub fn tenant(&self) -> Option<Tenant> {
        match self {
            #[cfg(not(target_os = "macos"))]
            Origin::Anonymous => None,
            #[cfg(target_os = "macos")]
            Origin::Room(tenant) => Some(tenant.clone()),
            #[cfg(windows)]
            Origin::Peer { peer, local } => win::tenant(*peer, *local),
        }
    }
}

#[cfg(not(target_os = "linux"))]
pub fn canonical(addr: SocketAddr) -> SocketAddr {
    SocketAddr::new(addr.ip().to_canonical(), addr.port())
}

#[cfg(not(target_os = "linux"))]
pub fn serves(listener: IpAddr, dst: IpAddr) -> bool {
    let (listener, dst) = (listener.to_canonical(), dst.to_canonical());
    listener == dst || (listener.is_unspecified() && (listener.is_ipv6() || dst.is_ipv4()))
}

#[cfg(not(target_os = "linux"))]
pub fn sockets(tenant: &Tenant) -> Vec<Tcp> {
    match *tenant {
        #[cfg(target_os = "macos")]
        Tenant::Port(port) => mac::sockets(port),
        #[cfg(windows)]
        Tenant::Base(ref base) => win::sockets(base),
    }
}

#[cfg(not(target_os = "linux"))]
pub fn listens(held: &[Tcp], port: u16, dst: IpAddr) -> bool {
    held.iter().any(|s| s.listening && s.local.port() == port && serves(s.local.ip(), dst))
}

#[cfg(not(target_os = "linux"))]
pub fn accepted(tenant: &Tenant, server: SocketAddr, ours: SocketAddr) -> bool {
    let (server, ours) = (canonical(server), canonical(ours));
    sockets(tenant).iter().any(|s| !s.listening && canonical(s.local) == server && canonical(s.remote) == ours)
}

#[cfg(target_os = "macos")]
pub use mac::adopt;

#[cfg(target_os = "macos")]
mod mac {
    use std::collections::{HashMap, HashSet};
    use std::ffi::c_void;
    use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
    use std::sync::{LazyLock, Mutex};

    use super::Tcp;

    type Start = (u64, u64);
    type Roots = HashMap<u16, HashSet<(u32, Start)>>;

    static ROOTS: LazyLock<Mutex<Roots>> = LazyLock::new(|| Mutex::new(HashMap::new()));

    const SOCKET_INFO: usize = 792;
    const PSI: usize = 24;
    const KIND: usize = PSI + 232;
    const PROTO: usize = PSI + 240;
    const SOCKINFO_TCP: i32 = 2;
    const TSI_S_LISTEN: i32 = 1;
    const INI_IPV6: u8 = 2;
    const PROC_PIDFDSOCKETINFO: i32 = 3;

    fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
        m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    fn info(pid: u32) -> Option<(u32, Start)> {
        let mut out: libc::proc_bsdinfo = unsafe { std::mem::zeroed() };
        let size = std::mem::size_of::<libc::proc_bsdinfo>() as i32;
        let got = unsafe { libc::proc_pidinfo(pid as i32, libc::PROC_PIDTBSDINFO, 0, &mut out as *mut _ as *mut c_void, size) };
        (got == size && out.pbi_pid == pid).then_some((out.pbi_ppid, (out.pbi_start_tvsec, out.pbi_start_tvusec)))
    }

    fn alive(pid: u32, start: Start) -> bool {
        info(pid).is_some_and(|(_, now)| now == start)
    }

    pub fn adopt(port: u16, pid: u32) {
        let Some((_, start)) = info(pid) else { return };
        let mut roots = lock(&ROOTS);
        for set in roots.values_mut() {
            set.retain(|(p, s)| alive(*p, *s));
        }
        roots.retain(|_, set| !set.is_empty());
        roots.entry(port).or_default().insert((pid, start));
    }

    fn pids() -> Vec<u32> {
        let count = unsafe { libc::proc_listallpids(std::ptr::null_mut(), 0) };
        if count <= 0 {
            return Vec::new();
        }
        let mut buf = vec![0i32; count as usize + 128];
        let got = unsafe { libc::proc_listallpids(buf.as_mut_ptr() as *mut c_void, (buf.len() * std::mem::size_of::<i32>()) as i32) };
        buf.truncate(got.clamp(0, buf.len() as i32) as usize);
        buf.into_iter().filter(|p| *p > 0).map(|p| p as u32).collect()
    }

    fn member(pid: u32, table: &HashMap<u32, (u32, Start)>, roots: &HashSet<(u32, Start)>, known: &mut HashMap<u32, bool>) -> bool {
        let mut chain = Vec::new();
        let mut at = pid;
        let verdict = loop {
            if let Some(&seen) = known.get(&at) {
                break seen;
            }
            let Some(&(parent, start)) = table.get(&at) else { break false };
            chain.push(at);
            if roots.contains(&(at, start)) {
                break true;
            }
            if parent <= 1 || parent == at || chain.len() > 512 {
                break false;
            }
            match table.get(&parent) {
                Some(&(_, born)) if born <= start => at = parent,
                _ => break false,
            }
        };
        for p in chain {
            known.insert(p, verdict);
        }
        verdict
    }

    fn members(port: u16) -> Vec<(u32, Start)> {
        let roots = lock(&ROOTS).get(&port).cloned().unwrap_or_default();
        if roots.is_empty() {
            return Vec::new();
        }
        let table: HashMap<u32, (u32, Start)> = pids().into_iter().filter_map(|p| info(p).map(|i| (p, i))).collect();
        let mut known = HashMap::new();
        table.iter().filter(|(pid, _)| member(**pid, &table, &roots, &mut known)).map(|(pid, (_, start))| (*pid, *start)).collect()
    }

    pub fn sockets(port: u16) -> Vec<Tcp> {
        let mut out = Vec::new();
        for (pid, start) in members(port) {
            let found = held(pid);
            if alive(pid, start) {
                out.extend(found);
            }
        }
        out
    }

    fn held(pid: u32) -> Vec<Tcp> {
        let entry = std::mem::size_of::<libc::proc_fdinfo>();
        let size = unsafe { libc::proc_pidinfo(pid as i32, libc::PROC_PIDLISTFDS, 0, std::ptr::null_mut(), 0) };
        if size <= 0 {
            return Vec::new();
        }
        let room = size as usize / entry + 32;
        let mut fds: Vec<libc::proc_fdinfo> = vec![libc::proc_fdinfo { proc_fd: 0, proc_fdtype: 0 }; room];
        let got = unsafe { libc::proc_pidinfo(pid as i32, libc::PROC_PIDLISTFDS, 0, fds.as_mut_ptr() as *mut c_void, (room * entry) as i32) };
        fds.truncate((got.max(0) as usize / entry).min(room));
        fds.iter().filter(|f| f.proc_fdtype == libc::PROX_FDTYPE_SOCKET as u32).filter_map(|f| socket(pid, f.proc_fd)).collect()
    }

    fn socket(pid: u32, fd: i32) -> Option<Tcp> {
        let mut buf = [0u8; SOCKET_INFO];
        let got = unsafe { libc::proc_pidfdinfo(pid as i32, fd, PROC_PIDFDSOCKETINFO, buf.as_mut_ptr() as *mut c_void, SOCKET_INFO as i32) };
        (got as usize == SOCKET_INFO).then(|| parse(&buf)).flatten()
    }

    fn int(buf: &[u8], at: usize) -> i32 {
        i32::from_ne_bytes([buf[at], buf[at + 1], buf[at + 2], buf[at + 3]])
    }

    pub(super) fn parse(buf: &[u8; SOCKET_INFO]) -> Option<Tcp> {
        if int(buf, KIND) != SOCKINFO_TCP {
            return None;
        }
        let v6 = buf[PROTO + 24] & INI_IPV6 != 0;
        let ip = |at: usize| -> IpAddr {
            if v6 {
                let mut bytes = [0u8; 16];
                bytes.copy_from_slice(&buf[at..at + 16]);
                IpAddr::V6(Ipv6Addr::from(bytes))
            } else {
                IpAddr::V4(Ipv4Addr::new(buf[at + 12], buf[at + 13], buf[at + 14], buf[at + 15]))
            }
        };
        let port = |at: usize| u16::from_be(int(buf, at) as u16);
        Some(Tcp { local: SocketAddr::new(ip(PROTO + 48), port(PROTO + 4)), remote: SocketAddr::new(ip(PROTO + 32), port(PROTO)), listening: int(buf, PROTO + 80) == TSI_S_LISTEN })
    }
}

#[cfg(windows)]
mod win {
    use std::collections::{HashMap, HashSet};
    use std::ffi::c_void;
    use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
    use std::path::{Path, PathBuf};

    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::NetworkManagement::IpHelper::{GetExtendedTcpTable, MIB_TCP6ROW_OWNER_PID, MIB_TCPROW_OWNER_PID, MIB_TCP_STATE_LISTEN, TCP_TABLE_OWNER_PID_ALL};
    use windows_sys::Win32::Networking::WinSock::{AF_INET, AF_INET6};
    use windows_sys::Win32::Security::Authorization::ConvertSidToStringSidW;
    use windows_sys::Win32::Security::{LookupAccountNameW, PSID, SID_NAME_USE};
    use windows_sys::Win32::System::RemoteDesktop::{WTSEnumerateProcessesW, WTSFreeMemory, WTS_CURRENT_SERVER_HANDLE, WTS_PROCESS_INFOW};

    use super::{canonical, Tcp};

    const INSUFFICIENT: u32 = 122;

    #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
    pub(super) struct Row {
        pub tcp: Tcp,
        pub pid: u32,
    }

    fn table(family: u16) -> Vec<u8> {
        let mut size = 0u32;
        for _ in 0..8 {
            let mut buf = vec![0u8; size as usize + 4096];
            size = buf.len() as u32;
            let code = unsafe { GetExtendedTcpTable(buf.as_mut_ptr() as *mut c_void, &mut size, 0, family as u32, TCP_TABLE_OWNER_PID_ALL, 0) };
            if code == 0 {
                buf.truncate(size as usize);
                return buf;
            }
            if code != INSUFFICIENT {
                return Vec::new();
            }
        }
        Vec::new()
    }

    fn entries<T: Copy>(buf: &[u8]) -> Vec<T> {
        if buf.len() < 4 {
            return Vec::new();
        }
        let count = u32::from_ne_bytes([buf[0], buf[1], buf[2], buf[3]]) as usize;
        let size = std::mem::size_of::<T>();
        let offset = std::mem::align_of::<T>().max(4);
        (0..count).take_while(|i| offset + (i + 1) * size <= buf.len()).map(|i| unsafe { std::ptr::read_unaligned(buf.as_ptr().add(offset + i * size) as *const T) }).collect()
    }

    fn port(raw: u32) -> u16 {
        u16::from_be(raw as u16)
    }

    pub(super) fn rows() -> Vec<Row> {
        let listen = MIB_TCP_STATE_LISTEN as u32;
        let v4 = entries::<MIB_TCPROW_OWNER_PID>(&table(AF_INET)).into_iter().map(|r| Row {
            tcp: Tcp { local: SocketAddr::new(IpAddr::V4(Ipv4Addr::from(r.dwLocalAddr.to_ne_bytes())), port(r.dwLocalPort)), remote: SocketAddr::new(IpAddr::V4(Ipv4Addr::from(r.dwRemoteAddr.to_ne_bytes())), port(r.dwRemotePort)), listening: r.dwState == listen },
            pid: r.dwOwningPid,
        });
        let v6 = entries::<MIB_TCP6ROW_OWNER_PID>(&table(AF_INET6)).into_iter().map(|r| Row {
            tcp: Tcp { local: SocketAddr::new(IpAddr::V6(Ipv6Addr::from(r.ucLocalAddr)), port(r.dwLocalPort)), remote: SocketAddr::new(IpAddr::V6(Ipv6Addr::from(r.ucRemoteAddr)), port(r.dwRemotePort)), listening: r.dwState == listen },
            pid: r.dwOwningPid,
        });
        v4.chain(v6).collect()
    }

    fn sid_text(sid: PSID) -> Option<String> {
        if sid.is_null() {
            return None;
        }
        let mut text: *mut u16 = std::ptr::null_mut();
        if unsafe { ConvertSidToStringSidW(sid, &mut text) } == 0 || text.is_null() {
            return None;
        }
        let len = (0..).take_while(|i| unsafe { *text.add(*i) } != 0).count();
        let out = String::from_utf16_lossy(unsafe { std::slice::from_raw_parts(text, len) });
        unsafe { LocalFree(text as *mut c_void) };
        Some(out)
    }

    pub(super) fn owners() -> HashMap<u32, String> {
        let mut list: *mut WTS_PROCESS_INFOW = std::ptr::null_mut();
        let mut count = 0u32;
        if unsafe { WTSEnumerateProcessesW(WTS_CURRENT_SERVER_HANDLE, 0, 1, &mut list, &mut count) } == 0 || list.is_null() {
            return HashMap::new();
        }
        let out = unsafe { std::slice::from_raw_parts(list, count as usize) }.iter().filter_map(|p| sid_text(p.pUserSid).map(|s| (p.ProcessId, s))).collect();
        unsafe { WTSFreeMemory(list as *mut c_void) };
        out
    }

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    pub(super) fn sid_of(user: &str) -> Option<String> {
        let name = wide(user);
        let (mut sid_len, mut domain_len, mut kind) = (0u32, 0u32, 0 as SID_NAME_USE);
        unsafe { LookupAccountNameW(std::ptr::null(), name.as_ptr(), std::ptr::null_mut(), &mut sid_len, std::ptr::null_mut(), &mut domain_len, &mut kind) };
        if sid_len == 0 {
            return None;
        }
        let mut sid = vec![0u8; sid_len as usize];
        let mut domain = vec![0u16; domain_len.max(1) as usize];
        if unsafe { LookupAccountNameW(std::ptr::null(), name.as_ptr(), sid.as_mut_ptr() as PSID, &mut sid_len, domain.as_mut_ptr(), &mut domain_len, &mut kind) } == 0 {
            return None;
        }
        sid_text(sid.as_mut_ptr() as PSID)
    }

    fn held(sids: &HashSet<String>) -> Vec<Row> {
        if sids.is_empty() {
            return Vec::new();
        }
        let before = rows();
        let owners = owners();
        let after: HashSet<Row> = rows().into_iter().collect();
        before.into_iter().filter(|r| after.contains(r) && owners.get(&r.pid).is_some_and(|s| sids.contains(s))).collect()
    }

    pub fn sockets(base: &Path) -> Vec<Tcp> {
        let users = crate::tools::computer::room::windows::users();
        let sids: HashSet<String> = users.iter().filter(|u| crate::tools::computer::room::windows::granted(u).iter().any(|p| p == base)).filter_map(|u| sid_of(u)).collect();
        held(&sids).into_iter().map(|r| r.tcp).collect()
    }

    pub fn tenant(peer: SocketAddr, local: SocketAddr) -> Option<super::Tenant> {
        let users = crate::tools::computer::room::windows::users();
        let by_sid: HashMap<String, String> = users.iter().filter_map(|u| sid_of(u).map(|s| (s, u.clone()))).collect();
        let sids: HashSet<String> = by_sid.keys().cloned().collect();
        let (peer, local) = (canonical(peer), canonical(local));
        let row = held(&sids).into_iter().find(|r| canonical(r.tcp.local) == peer && canonical(r.tcp.remote) == local)?;
        let owners = owners();
        let user = by_sid.get(owners.get(&row.pid)?)?;
        let rooms: Vec<PathBuf> = crate::tools::computer::room::windows::granted(user);
        rooms.into_iter().next().map(super::Tenant::Base)
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn the_tcp_tables_name_the_process_and_user_that_hold_each_socket() {
            let listener = std::net::TcpListener::bind(("127.0.0.1", 0)).unwrap();
            let client = std::net::TcpStream::connect(listener.local_addr().unwrap()).unwrap();
            let (_server, _) = listener.accept().unwrap();
            let me = std::process::id();
            let all = rows();
            assert!(all.iter().any(|r| r.pid == me && r.tcp.listening && r.tcp.local == listener.local_addr().unwrap()), "the listener is ours");
            assert!(all.iter().any(|r| r.pid == me && !r.tcp.listening && r.tcp.local == listener.local_addr().unwrap() && r.tcp.remote == client.local_addr().unwrap()), "the accepted end is ours");
            let sid = owners().get(&me).cloned().unwrap();
            assert!(sid.starts_with("S-1-5-"), "{sid}");
            let name = std::env::var("USERNAME").unwrap();
            assert_eq!(sid_of(&name).as_deref(), Some(sid.as_str()), "a user's SID is looked up by name");
            assert!(held(&HashSet::from([sid.clone()])).iter().any(|r| r.pid == me), "sockets are found by their user");
            assert!(held(&HashSet::from(["S-1-5-18-0".to_string()])).iter().all(|r| r.pid != me), "and not under someone else");
            assert_eq!(tenant(client.local_addr().unwrap(), listener.local_addr().unwrap()), None, "the owner's own process belongs to no room");
        }
    }
}

#[cfg(all(test, not(target_os = "linux")))]
mod tests {
    use super::*;

    #[test]
    fn a_listener_serves_its_own_address_and_wildcards_serve_their_family() {
        let (v4, v6) = (IpAddr::from([127, 0, 0, 1]), IpAddr::from(std::net::Ipv6Addr::LOCALHOST));
        assert!(serves(v4, v4) && serves(v6, v6));
        assert!(serves(IpAddr::from([0, 0, 0, 0]), v4) && !serves(IpAddr::from([0, 0, 0, 0]), v6));
        assert!(serves(IpAddr::from(std::net::Ipv6Addr::UNSPECIFIED), v4) && serves(IpAddr::from(std::net::Ipv6Addr::UNSPECIFIED), v6));
        assert!(!serves(v4, IpAddr::from([127, 0, 0, 2])) && !serves(v4, v6));
        assert!(serves("::ffff:127.0.0.1".parse().unwrap(), v4));
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn the_sockets_of_a_rooms_processes_are_read_with_their_ports_and_state() {
        let port = 1;
        let listener = std::net::TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let wide = std::net::TcpListener::bind(("::", 0)).unwrap();
        let client = std::net::TcpStream::connect(listener.local_addr().unwrap()).unwrap();
        let (_server, _) = listener.accept().unwrap();
        let tenant = Tenant::Port(port);
        assert!(sockets(&tenant).is_empty(), "nothing belongs to a room before its processes are adopted");
        adopt(port, std::process::id());
        let found = sockets(&tenant);
        assert!(found.iter().any(|s| s.listening && s.local == listener.local_addr().unwrap()), "{found:?}");
        assert!(found.iter().any(|s| s.listening && s.local.port() == wide.local_addr().unwrap().port() && s.local.ip().is_unspecified()), "{found:?}");
        assert!(listens(&found, listener.local_addr().unwrap().port(), IpAddr::from([127, 0, 0, 1])));
        assert!(listens(&found, wide.local_addr().unwrap().port(), IpAddr::from([127, 0, 0, 1])), "a dual-stack wildcard serves 127.0.0.1");
        assert!(!listens(&found, client.local_addr().unwrap().port(), IpAddr::from([127, 0, 0, 1])), "a client socket isn't a listener");
        assert!(accepted(&tenant, listener.local_addr().unwrap(), client.local_addr().unwrap()), "the accepted end of a connection is found by its addresses");
        assert!(!accepted(&tenant, listener.local_addr().unwrap(), listener.local_addr().unwrap()));
        assert!(sockets(&Tenant::Port(2)).is_empty(), "another room sees none of them");
    }
}
