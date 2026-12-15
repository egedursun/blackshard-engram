use std::io::{Read, Write};
use std::net::{Shutdown, TcpListener, TcpStream};
use std::process::{Command, ExitCode};
use std::thread;

#[cfg(unix)]
use std::os::unix::net::UnixStream;

fn pipe<R: Read, W: Write>(mut from: R, mut to: W, done: impl FnOnce(&mut W)) {
    let mut buf = [0u8; 16 * 1024];
    loop {
        match from.read(&mut buf) {
            Ok(0) | Err(_) => break,
            Ok(n) => {
                if to.write_all(&buf[..n]).is_err() {
                    break;
                }
            }
        }
    }
    done(&mut to);
}

#[cfg(unix)]
fn carry(client: TcpStream, socket: &str) {
    let Ok(server) = UnixStream::connect(socket) else { return };
    let (Ok(client_back), Ok(server_back)) = (client.try_clone(), server.try_clone()) else { return };
    thread::spawn(move || pipe(client, server, |s| drop(s.shutdown(Shutdown::Write))));
    thread::spawn(move || pipe(server_back, client_back, |c| drop(c.shutdown(Shutdown::Write))));
}

#[cfg(not(unix))]
fn carry(_client: TcpStream, _socket: &str) {}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let Some(split) = args.iter().position(|a| a == "--") else {
        eprintln!("usage: blackshard-relay <socket> <port> -- <command> [args...]");
        return ExitCode::from(2);
    };
    let (head, tail) = args.split_at(split);
    let (Some(socket), Some(port), Some(program)) = (head.first().cloned(), head.get(1).and_then(|p| p.parse::<u16>().ok()), tail.get(1).cloned()) else {
        eprintln!("usage: blackshard-relay <socket> <port> -- <command> [args...]");
        return ExitCode::from(2);
    };
    let listener = match TcpListener::bind(("127.0.0.1", port)) {
        Ok(l) => l,
        Err(e) => {
            eprintln!("blackshard-relay: can't listen on 127.0.0.1:{port}: {e}");
            return ExitCode::from(1);
        }
    };
    thread::spawn(move || {
        for client in listener.incoming().flatten() {
            carry(client, &socket);
        }
    });
    match Command::new(&program).args(&tail[2..]).status() {
        Ok(status) => ExitCode::from(status.code().unwrap_or(1).clamp(0, 255) as u8),
        Err(e) => {
            eprintln!("blackshard-relay: can't start {program}: {e}");
            ExitCode::from(127)
        }
    }
}
