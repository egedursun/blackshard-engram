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

async fn running(data_dir: &Path, port: u16) -> Option<(reqwest::Client, String, String)> {
    let admin = read_admin(data_dir)?;
    let http = reqwest::Client::new();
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
    if let Some((http, base, admin)) = running(data_dir, port).await {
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
    if let Some((http, base, admin)) = running(data_dir, port).await {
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
    let loopback = host.parse::<std::net::IpAddr>().map(|ip| ip.is_loopback()).unwrap_or(host == "localhost");
    if loopback || tls {
        Ok(())
    } else {
        Err(Code::ListenNeedsTls)
    }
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
    let conn = crate::db::open(&data_dir.join(DB_FILE)).map_err(|e| (Code::Storage, e.to_string()))?;
    let app = crate::app::App::new(conn, vault, rules, log).map_err(|e| (Code::Keychain, e))?;
    Ok((listener, app))
}
