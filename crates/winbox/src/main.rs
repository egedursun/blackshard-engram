#[cfg(windows)]
mod acl;
#[cfg(windows)]
mod launch;
#[cfg(windows)]
mod secret;
#[cfg(windows)]
mod store;
#[cfg(windows)]
mod users;
#[cfg(windows)]
mod wfp;
#[cfg(windows)]
mod win;

use std::process::ExitCode;

pub const BUSY: u8 = 75;
pub const NOT_READY: u8 = 76;
pub const NEEDS_ADMIN: u8 = 77;
pub const USAGE: u8 = 2;

const HELP: &str = "usage:
  blackshard-winbox setup <store> <pool> <port>
  blackshard-winbox remove <store>
  blackshard-winbox status <store>
  blackshard-winbox run <store> <room> [--read <dir>]... -- <program> [args...]";

#[cfg(not(windows))]
fn main() -> ExitCode {
    eprintln!("blackshard-winbox runs only on Windows.\n{HELP}");
    ExitCode::from(USAGE)
}

#[cfg(windows)]
fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let code = match args.first().map(String::as_str) {
        Some("setup") => cli::setup(&args[1..]),
        Some("remove") => cli::remove(&args[1..]),
        Some("status") => cli::status(&args[1..]),
        Some("run") => cli::run(&args[1..]),
        _ => Err((USAGE, HELP.to_string())),
    };
    match code {
        Ok(code) => ExitCode::from(code),
        Err((code, message)) => {
            eprintln!("blackshard-winbox: {message}");
            ExitCode::from(code)
        }
    }
}

#[cfg(windows)]
mod cli {
    use std::path::PathBuf;

    use super::{acl, launch, store::Store, users, wfp, win, BUSY, HELP, NEEDS_ADMIN, NOT_READY, USAGE};

    type Outcome = Result<u8, (u8, String)>;

    fn usage() -> (u8, String) {
        (USAGE, HELP.to_string())
    }

    fn fail(e: impl std::fmt::Display) -> (u8, String) {
        (1, e.to_string())
    }

    pub fn setup(args: &[String]) -> Outcome {
        let (Some(dir), Some(pool), Some(port)) = (args.first(), args.get(1).and_then(|p| p.parse::<usize>().ok()), args.get(2).and_then(|p| p.parse::<u16>().ok())) else { return Err(usage()) };
        if !win::elevated() {
            return Err((NEEDS_ADMIN, "setup needs administrator rights".into()));
        }
        let store = Store::new(PathBuf::from(dir));
        let port = if port == 0 { win::free_port().map_err(fail)? } else { port };
        let names: Vec<String> = (1..=pool.clamp(1, 32)).map(|i| format!("{}{i}", users::PREFIX)).collect();
        let mut passwords = std::collections::BTreeMap::new();
        let mut sids = Vec::new();
        for name in &names {
            let password = win::password();
            users::create(name, &password).map_err(fail)?;
            sids.push(users::sid_of(name).map_err(fail)?);
            passwords.insert(name.clone(), password);
        }
        wfp::install(&sids, port).map_err(fail)?;
        store.write(&super::store::Config { port, users: names }, &passwords).map_err(fail)?;
        println!("ready {port}");
        Ok(0)
    }

    pub fn remove(args: &[String]) -> Outcome {
        let Some(dir) = args.first() else { return Err(usage()) };
        if !win::elevated() {
            return Err((NEEDS_ADMIN, "remove needs administrator rights".into()));
        }
        let store = Store::new(PathBuf::from(dir));
        wfp::remove().map_err(fail)?;
        let names = store.config().map(|c| c.users).unwrap_or_else(|| (1..=32).map(|i| format!("{}{i}", users::PREFIX)).collect());
        for name in &names {
            let _ = users::delete(name);
        }
        store.clear();
        println!("removed");
        Ok(0)
    }

    pub fn status(args: &[String]) -> Outcome {
        let Some(dir) = args.first() else { return Err(usage()) };
        let store = Store::new(PathBuf::from(dir));
        let Some(config) = store.config() else { return Err((NOT_READY, "not set up".into())) };
        let passwords = store.passwords().map_err(|e| (NOT_READY, e))?;
        for name in &config.users {
            if !passwords.contains_key(name) || users::sid_of(name).is_err() {
                return Err((NOT_READY, format!("{name} is missing")));
            }
        }
        println!("ready {}", config.port);
        Ok(0)
    }

    pub fn run(args: &[String]) -> Outcome {
        let Some(split) = args.iter().position(|a| a == "--") else { return Err(usage()) };
        let (head, tail) = args.split_at(split);
        let program = &tail[1..];
        let (Some(dir), Some(room)) = (head.first(), head.get(1)) else { return Err(usage()) };
        if program.is_empty() {
            return Err(usage());
        }
        let mut reads = Vec::new();
        let mut rest = head[2..].iter();
        while let Some(flag) = rest.next() {
            match (flag.as_str(), rest.next()) {
                ("--read", Some(path)) => reads.push(PathBuf::from(path)),
                _ => return Err(usage()),
            }
        }
        let store = Store::new(PathBuf::from(dir));
        let config = store.config().ok_or((NOT_READY, "not set up".to_string()))?;
        let passwords = store.passwords().map_err(|e| (NOT_READY, e))?;
        let room = PathBuf::from(room);
        let lease = store.lease(&config.users, &room).ok_or((BUSY, "every sandbox user is busy".to_string()))?;
        let password = passwords.get(&lease.user).ok_or((NOT_READY, format!("{} has no password", lease.user)))?;
        let sid = users::sid_of(&lease.user).map_err(|e| (NOT_READY, e))?;
        for stale in store.granted(&lease.user).into_iter().filter(|p| *p != room) {
            if stale.exists() {
                acl::revoke(&stale, &sid).map_err(fail)?;
            }
        }
        store.set_granted(&lease.user, &[room.clone()]).map_err(fail)?;
        acl::grant(&room, &sid, acl::FULL, true).map_err(fail)?;
        for parent in room.ancestors().skip(1) {
            let _ = acl::grant(parent, &sid, acl::ATTRIBUTES, false);
        }
        for read in &reads {
            if read.exists() {
                let _ = acl::grant(read, &sid, acl::READ, true);
                for parent in read.ancestors().skip(1) {
                    let _ = acl::grant(parent, &sid, acl::ATTRIBUTES, false);
                }
            }
        }
        let cwd = std::env::current_dir().map_err(fail)?;
        let code = launch::run(&lease.user, password, program, &cwd).map_err(fail)?;
        drop(lease);
        Ok(code)
    }
}
