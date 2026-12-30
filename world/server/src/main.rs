use std::sync::Arc;

use engram_world_server::rules::{MOVE_KEY_ENV, RULES};
use engram_world_server::text::{text, Code};
use engram_world_server::{cli, db, http, log, vault};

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

#[tokio::main]
async fn main() {
    engram_world_server::startup::begin();
    let args: Vec<String> = std::env::args().skip(1).collect();
    let host = value_of(&args, "--host").unwrap_or_else(|| RULES.listen_host.to_string());
    let port: u16 = value_of(&args, "--port").and_then(|p| p.parse().ok()).unwrap_or(RULES.listen_port);
    let tls = match (value_of(&args, "--tls-cert"), value_of(&args, "--tls-key")) {
        (Some(cert), Some(key)) => Some((cert, key)),
        (None, None) => None,
        _ => stop(Code::Usage, None),
    };
    let data = db::data_dir();
    match args.first().map(String::as_str) {
        Some("connection-add") => {
            let name = args.get(1).cloned().unwrap_or_else(|| stop(Code::Usage, None));
            let base_url = args
                .get(2)
                .filter(|a| !a.starts_with("--"))
                .cloned()
                .unwrap_or_else(|| RULES.default_base_url.to_string());
            match cli::add(&data, port, &name, &base_url).await {
                Ok(added) => {
                    println!("connection {}: {} -> {}", added.id, added.name, added.base_url);
                    println!("MCP: {}", cli::mcp_line(&host, port, tls.is_some()));
                    println!("Authorization: Bearer {}", added.token);
                }
                Err(code) => stop(code, None),
            }
        }
        Some("connection-move") => {
            let id: i64 = args.get(1).and_then(|a| a.parse().ok()).unwrap_or_else(|| stop(Code::Usage, None));
            let base_url = args.get(2).filter(|a| !a.starts_with("--")).cloned().unwrap_or_else(|| stop(Code::Usage, None));
            let key = cli::move_key(&args, std::env::var(MOVE_KEY_ENV).ok(), &mut std::io::stdin().lock()).unwrap_or_else(|code| stop(code, None));
            match cli::move_to(&data, port, id, &base_url, key.as_deref()).await {
                Ok(moved) => println!("connection {}: {} -> {}", moved.id, moved.name, moved.base_url),
                Err(said) => {
                    eprintln!("{said}");
                    std::process::exit(1)
                }
            }
        }
        Some("connection-list") => match cli::list(&data, port).await {
            Ok(all) => {
                for link in all {
                    println!("{}\t{}\t{}", link.id, link.name, link.base_url);
                }
            }
            Err(code) => stop(code, None),
        },
        None | Some("serve") => {
            if let Err(code) = cli::may_listen(&host, tls.is_some()) {
                stop(code, None);
            }
            let acceptor = tls
                .as_ref()
                .map(|(cert, key)| http::tls_acceptor(std::path::Path::new(cert), std::path::Path::new(key)).unwrap_or_else(|e| stop(Code::TlsFiles, Some(e))));
            let (listener, app) = cli::open_server(&host, port, &data, vault::system().as_ref(), RULES, Arc::new(log::Stderr))
                .await
                .unwrap_or_else(|(code, detail)| stop(code, Some(detail)));
            let kept = Arc::clone(&app);
            let served = match acceptor {
                Some(acceptor) => http::serve_tls(app, listener, acceptor).await,
                None => http::serve(app, listener).await,
            };
            let addr = served.unwrap_or_else(|e| stop(Code::Internal, Some(e.to_string())));
            let scheme = if tls.is_some() { "https" } else { "http" };
            println!("Engram World: {scheme}://{addr}");
            let _ = tokio::signal::ctrl_c().await;
            kept.stop_background();
            kept.life_shutdown();
            kept.settle_background(std::time::Duration::from_millis(engram_world_server::rules::LOOP_SETTLE_MS))
                .await;
        }
        Some(_) => stop(Code::Usage, None),
    }
}
