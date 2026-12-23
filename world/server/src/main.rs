use std::path::PathBuf;
use std::sync::Arc;

use engram_world_server::app::App;
use engram_world_server::rules::{DATA_ENV, DB_FILE, MCP_PATH, RULES};
use engram_world_server::text::{text, Code};
use engram_world_server::{db, http, log, vault};

fn data_dir() -> PathBuf {
    if let Some(dir) = std::env::var_os(DATA_ENV) {
        return PathBuf::from(dir);
    }
    let home = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
        .unwrap_or_default();
    if cfg!(target_os = "macos") {
        home.join("Library").join("Application Support").join("engram-world")
    } else if cfg!(windows) {
        std::env::var_os("APPDATA").map(PathBuf::from).unwrap_or(home).join("engram-world")
    } else {
        std::env::var_os("XDG_DATA_HOME")
            .map(PathBuf::from)
            .unwrap_or_else(|| home.join(".local").join("share"))
            .join("engram-world")
    }
}

fn value_of(args: &[String], flag: &str) -> Option<String> {
    args.iter().position(|a| a == flag).and_then(|i| args.get(i + 1)).cloned()
}

fn stop(code: Code, detail: Option<String>) -> ! {
    let t = text(code);
    eprintln!("{} / {}", t.en, t.tr);
    if let Some(detail) = detail {
        eprintln!("{detail}");
    }
    std::process::exit(1)
}

fn open_app() -> Arc<App> {
    let path = data_dir().join(DB_FILE);
    let conn = db::open(&path).unwrap_or_else(|e| stop(Code::Storage, Some(e.to_string())));
    App::new(conn, &vault::Keychain, RULES, Arc::new(log::Stderr)).unwrap_or_else(|e| stop(Code::Keychain, Some(e)))
}

#[tokio::main]
async fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let host = value_of(&args, "--host").unwrap_or_else(|| RULES.listen_host.to_string());
    let port: u16 = value_of(&args, "--port").and_then(|p| p.parse().ok()).unwrap_or(RULES.listen_port);
    match args.first().map(String::as_str) {
        Some("connection-add") => {
            let name = args.get(1).cloned().unwrap_or_else(|| stop(Code::Usage, None));
            let base_url = args
                .get(2)
                .filter(|a| !a.starts_with("--"))
                .cloned()
                .unwrap_or_else(|| RULES.default_base_url.to_string());
            let app = open_app();
            match app.add_connection(&name, &base_url) {
                Ok((id, token)) => {
                    println!("connection {id}: {name} -> {base_url}");
                    println!("MCP: http://{host}:{port}{MCP_PATH}");
                    println!("Authorization: Bearer {token}");
                }
                Err(code) => stop(code, None),
            }
        }
        Some("connection-list") => {
            for link in open_app().links() {
                println!("{}\t{}\t{}", link.id, link.name, link.base_url);
            }
        }
        None | Some("serve") => {
            let loopback = host.parse::<std::net::IpAddr>().map(|ip| ip.is_loopback()).unwrap_or(host == "localhost");
            if !loopback {
                stop(Code::ListenNeedsTls, None);
            }
            let app = open_app();
            let listener = tokio::net::TcpListener::bind((host.as_str(), port))
                .await
                .unwrap_or_else(|e| stop(Code::Internal, Some(e.to_string())));
            let addr = http::serve(app, listener).await.unwrap_or_else(|e| stop(Code::Internal, Some(e.to_string())));
            println!("Engram World: http://{addr}");
            let _ = tokio::signal::ctrl_c().await;
        }
        Some(_) => stop(Code::Usage, None),
    }
}
