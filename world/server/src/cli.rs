use std::path::Path;
use std::time::Duration;

use serde_json::{json, Value};

use crate::rules::{ADMIN_FILE, ADMIN_HEADER, DB_FILE, MCP_PATH, RULES};
use crate::text::Code;
use crate::vault::{digest, secret};

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Through {
    Server,
    Database,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Added {
    pub id: i64,
    pub name: String,
    pub base_url: String,
    pub token: String,
    pub through: Through,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Listed {
    pub id: i64,
    pub name: String,
    pub base_url: String,
}

fn read_admin(data_dir: &Path) -> Option<String> {
    let found = std::fs::read_to_string(data_dir.join(ADMIN_FILE)).ok()?;
    let found = found.trim().to_string();
    (!found.is_empty()).then_some(found)
}

fn base(port: u16) -> String {
    format!("http://{}:{port}", RULES.listen_host)
}

fn client(wait: Duration) -> reqwest::Client {
    reqwest::Client::builder().timeout(wait).build().unwrap_or_default()
}

async fn running(data_dir: &Path, port: u16, wait: Duration) -> Option<(reqwest::Client, String, String)> {
    let admin = read_admin(data_dir)?;
    let http = client(wait);
    let answered = http
        .get(format!("{}/health", base(port)))
        .timeout(Duration::from_millis(RULES.cli_probe_ms))
        .send()
        .await
        .ok()?;
    answered.headers().get("content-type")?;
    Some((http, base(port), admin))
}

fn refused(answer: &Value) -> Code {
    match answer["error"]["code"].as_str() {
        Some("name_taken") | Some("name_missing") | Some("bad_address") => Code::BadRequest,
        _ => Code::Internal,
    }
}

pub async fn add(data_dir: &Path, port: u16, name: &str, base_url: &str) -> Result<Added, Code> {
    add_within(data_dir, port, name, base_url, Duration::from_millis(RULES.cli_call_ms)).await
}

pub async fn add_within(data_dir: &Path, port: u16, name: &str, base_url: &str, wait: Duration) -> Result<Added, Code> {
    if let Some((http, base, admin)) = running(data_dir, port, wait).await {
        let response = http
            .post(format!("{base}/api/setup/connections"))
            .header("origin", &base)
            .header(ADMIN_HEADER, admin)
            .json(&json!({ "name": name, "base_url": base_url }))
            .send()
            .await
            .map_err(|_| Code::Unreachable)?;
        let ok = response.status().is_success();
        let answer: Value = response.json().await.map_err(|_| Code::Internal)?;
        if !ok {
            return Err(refused(&answer));
        }
        let token = answer["header_value"].as_str().and_then(|v| v.strip_prefix("Bearer ")).ok_or(Code::Internal)?;
        return Ok(Added {
            id: answer["connection"]["connection_id"].as_i64().ok_or(Code::Internal)?,
            name: answer["connection"]["name"].as_str().unwrap_or(name).to_string(),
            base_url: answer["connection"]["base_url"].as_str().unwrap_or(base_url).to_string(),
            token: token.to_string(),
            through: Through::Server,
        });
    }
    let base_url = crate::setup::clean_address(Some(base_url), RULES.default_base_url).map_err(|_| Code::BadRequest)?;
    let name = name.split_whitespace().collect::<Vec<_>>().join(" ");
    if name.is_empty() {
        return Err(Code::Usage);
    }
    let conn = crate::db::open(&data_dir.join(DB_FILE)).map_err(|_| Code::Storage)?;
    let token = secret();
    let id = crate::store::add_connection(&conn, &name, &base_url, &digest(&token)).map_err(|_| Code::Storage)?;
    Ok(Added {
        id,
        name,
        base_url,
        token,
        through: Through::Database,
    })
}

pub async fn list(data_dir: &Path, port: u16) -> Result<Vec<Listed>, Code> {
    if let Some((http, base, admin)) = running(data_dir, port, Duration::from_millis(RULES.cli_call_ms)).await {
        let answer: Value = http
            .get(format!("{base}/api/setup"))
            .header("origin", &base)
            .header(ADMIN_HEADER, admin)
            .send()
            .await
            .map_err(|_| Code::Unreachable)?
            .json()
            .await
            .map_err(|_| Code::Internal)?;
        let all = answer["connections"].as_array().ok_or(Code::Internal)?;
        return Ok(all
            .iter()
            .map(|c| Listed {
                id: c["connection_id"].as_i64().unwrap_or_default(),
                name: c["name"].as_str().unwrap_or("").to_string(),
                base_url: c["base_url"].as_str().unwrap_or("").to_string(),
            })
            .collect());
    }
    let conn = crate::db::open(&data_dir.join(DB_FILE)).map_err(|_| Code::Storage)?;
    Ok(crate::store::connections(&conn)
        .map_err(|_| Code::Storage)?
        .into_iter()
        .map(|c| Listed {
            id: c.id,
            name: c.name,
            base_url: c.base_url,
        })
        .collect())
}

pub fn may_listen(host: &str, tls: bool) -> Result<(), Code> {
    let loopback = host.parse::<std::net::IpAddr>().is_ok_and(|ip| ip.is_loopback());
    if loopback || tls {
        Ok(())
    } else {
        Err(Code::ListenNeedsTls)
    }
}

fn said(text: &crate::setup::SetupText) -> String {
    format!("{} / {}", text.en, text.tr)
}

fn setup_said(code: crate::setup::SetupCode) -> String {
    said(&crate::setup::setup_text(code))
}

pub fn move_key(args: &[String], env: Option<String>, stdin: &mut dyn std::io::BufRead) -> Result<Option<String>, Code> {
    if args.iter().any(|a| a == "--key" || a.starts_with("--key=")) {
        return Err(Code::Usage);
    }
    if let Some(key) = env.map(|k| k.trim().to_string()).filter(|k| !k.is_empty()) {
        return Ok(Some(key));
    }
    if !args.iter().any(|a| a == "--key-stdin") {
        return Ok(None);
    }
    let mut line = String::new();
    stdin.read_line(&mut line).map_err(|_| Code::Usage)?;
    Ok(Some(line.trim().to_string()).filter(|k| !k.is_empty()))
}

pub async fn move_to(data_dir: &Path, port: u16, id: i64, base_url: &str, key: Option<&str>) -> Result<Listed, String> {
    let fallback = || {
        let t = crate::text::text(Code::Internal);
        format!("{} / {}", t.en, t.tr)
    };
    if let Some((http, base, admin)) = running(data_dir, port, Duration::from_millis(RULES.cli_call_ms)).await {
        let response = http
            .patch(format!("{base}/api/setup/connections/{id}"))
            .header("origin", &base)
            .header(ADMIN_HEADER, admin)
            .json(&json!({ "base_url": base_url, "api_key": key }))
            .send()
            .await
            .map_err(|_| fallback())?;
        let ok = response.status().is_success();
        let answer: Value = response.json().await.map_err(|_| fallback())?;
        if !ok {
            let text: Option<crate::setup::SetupText> = serde_json::from_value(answer["error"].clone()).ok();
            return Err(text.map(|t| said(&t)).unwrap_or_else(fallback));
        }
        return Ok(Listed {
            id,
            name: answer["name"].as_str().unwrap_or("").to_string(),
            base_url: answer["base_url"].as_str().unwrap_or(base_url).to_string(),
        });
    }
    let conn = crate::db::open(&data_dir.join(DB_FILE)).map_err(|_| setup_said(crate::setup::SetupCode::Storage))?;
    let found = crate::store::connections(&conn)
        .map_err(|_| setup_said(crate::setup::SetupCode::Storage))?
        .into_iter()
        .find(|c| c.id == id)
        .ok_or_else(|| setup_said(crate::setup::SetupCode::UnknownConnection))?;
    let base_url = crate::setup::clean_address(Some(base_url), &found.base_url).map_err(setup_said)?;
    let worlds: i64 = conn
        .query_row("SELECT COUNT(*) FROM worlds WHERE connection_id = ?1", [id], |r| r.get(0))
        .map_err(|_| setup_said(crate::setup::SetupCode::Storage))?;
    if base_url != found.base_url && worlds > 0 {
        let key = key
            .map(str::trim)
            .filter(|k| !k.is_empty())
            .ok_or_else(|| setup_said(crate::setup::SetupCode::KeyNeeded))?;
        let known = crate::store::key_by_hash(&conn, id, &digest(key)).map_err(|_| setup_said(crate::setup::SetupCode::Storage))?;
        let row = crate::setup::prove(
            &client(Duration::from_millis(RULES.cli_call_ms)),
            known,
            &base_url,
            key,
            Duration::from_millis(RULES.login_check_ms),
        )
        .await
        .map_err(setup_said)?;
        crate::store::revive_key(&conn, row).map_err(|_| setup_said(crate::setup::SetupCode::Storage))?;
    }
    conn.execute("UPDATE connections SET base_url = ?2 WHERE id = ?1", rusqlite::params![id, base_url])
        .map_err(|_| setup_said(crate::setup::SetupCode::Storage))?;
    Ok(Listed {
        id,
        name: found.name,
        base_url,
    })
}

pub fn mcp_line(host: &str, port: u16, tls: bool) -> String {
    let scheme = if tls { "https" } else { "http" };
    format!("{scheme}://{host}:{port}{MCP_PATH}")
}

pub async fn open_server(
    host: &str,
    port: u16,
    data_dir: &Path,
    vault: &dyn crate::vault::Vault,
    rules: crate::rules::Rules,
    log: std::sync::Arc<dyn crate::log::Sink>,
) -> Result<(tokio::net::TcpListener, std::sync::Arc<crate::app::App>), (Code, String)> {
    let listener = tokio::net::TcpListener::bind((host, port)).await.map_err(|e| (Code::Internal, e.to_string()))?;
    crate::startup::mark(crate::startup::Mark::Bind);
    let conn = crate::startup::span(crate::startup::Span::DbOpen, || crate::db::open(&data_dir.join(DB_FILE))).map_err(|e| (Code::Storage, e.to_string()))?;
    let app = crate::app::App::new(conn, vault, rules, log).map_err(|e| (Code::Keychain, e))?;
    crate::startup::mark(crate::startup::Mark::App);
    Ok((listener, app))
}
