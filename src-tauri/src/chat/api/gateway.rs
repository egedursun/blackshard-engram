use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use zeroize::Zeroizing;

use super::{error_message, records, secret_name, spec, Auth, ProviderSpec, Record};
use crate::error::{AppError, AppResult};
use crate::user_data::UserData;

const BIFROST_VERSION: &str = "v2.6.0";

struct Platform {
    path: &'static str,
    bytes: u64,
    sha256: &'static str,
}

fn platform() -> Option<Platform> {
    if cfg!(all(target_os = "macos", target_arch = "aarch64")) {
        Some(Platform { path: "darwin/arm64/bifrost-http", bytes: 169_401_890, sha256: "af443c9a13d1a990d1d588264b15f4a7888dfd8e1b9af103612593d9c6421253" })
    } else if cfg!(all(target_os = "macos", target_arch = "x86_64")) {
        Some(Platform { path: "darwin/amd64/bifrost-http", bytes: 182_505_368, sha256: "ed6b96e3487d0ead6f34770749e75db14218aa6e0969c41cd9d39947457553cb" })
    } else if cfg!(all(target_os = "linux", target_arch = "x86_64")) {
        Some(Platform { path: "linux/amd64/bifrost-http", bytes: 174_559_552, sha256: "bf2da45a4246605af199a21ba313992864835b16872cc62efbad4e62fe8645b3" })
    } else if cfg!(all(target_os = "linux", target_arch = "aarch64")) {
        Some(Platform { path: "linux/arm64/bifrost-http", bytes: 160_116_648, sha256: "ab0499c362123af3a881ee3ce92d64c0f82cdfec7282c085653dde7c927c0757" })
    } else if cfg!(target_os = "windows") {
        Some(Platform { path: "windows/amd64/bifrost-http.exe", bytes: 169_261_056, sha256: "c6e7c359fd77c74a7cfe710aa0b4038e25639242fa7d929ae812f2f2b898f2c0" })
    } else {
        None
    }
}

pub(crate) fn binary_path(root: &Path) -> PathBuf {
    root.join("bifrost").join(BIFROST_VERSION).join(if cfg!(windows) { "bifrost-http.exe" } else { "bifrost-http" })
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct GatewayStatus {
    pub installed: bool,
    pub downloading: bool,
    pub downloaded: u64,
    pub total: u64,
    pub running: bool,
    pub error: Option<String>,
    pub version: &'static str,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApiModel {
    pub id: String,
    pub name: String,
    pub provider: String,
    pub context_length: Option<u64>,
    pub vision: bool,
    pub tools: bool,
    pub efforts: Vec<String>,
    pub default_effort: Option<String>,
}

struct Running {
    signature: String,
    port: u16,
    vk: Zeroizing<String>,
    process: crate::procs::Managed,
    models: Option<(Instant, Vec<ApiModel>)>,
}

#[derive(Clone)]
pub struct Endpoint {
    pub base: String,
    pub vk: Zeroizing<String>,
}

#[derive(Default)]
pub struct Gateway {
    running: tokio::sync::Mutex<std::collections::HashMap<String, Running>>,
    status: Mutex<GatewayStatus>,
    install_lock: tokio::sync::Mutex<()>,
    start_lock: tokio::sync::Mutex<()>,
}

fn env_name(kind: &str) -> String {
    format!("BS_KEY_{}", kind.to_ascii_uppercase().replace('-', "_"))
}

fn free_port() -> AppResult<u16> {
    let listener = std::net::TcpListener::bind("127.0.0.1:0")?;
    Ok(listener.local_addr()?.port())
}

fn random_token() -> Zeroizing<String> {
    let mut bytes = [0u8; 32];
    use chacha20poly1305::aead::{rand_core::RngCore, OsRng};
    OsRng.fill_bytes(&mut bytes);
    Zeroizing::new(format!("sk-bf-{}", hex::encode(bytes)))
}

const KEYLESS_PLACEHOLDER: &str = "no-key";

fn provider_block(spec: &ProviderSpec, record: &Record, has_key: bool) -> Value {
    let key_value = if has_key {
        format!("env.{}", env_name(spec.kind))
    } else if spec.auth == Auth::UrlKey {
        KEYLESS_PLACEHOLDER.to_string()
    } else {
        String::new()
    };
    let mut block = json!({ "keys": [{ "name": spec.kind, "value": key_value, "models": ["*"], "weight": 1.0 }] });
    if let Some(url) = &record.base_url {
        let base = url.trim_end_matches('/');
        let base = base.strip_suffix("/v1").unwrap_or(base);
        block["network_config"] = json!({ "base_url": base, "stream_idle_timeout_in_seconds": crate::rules::LOCAL.gateway_stream_idle_seconds, "allow_private_network": spec.local });
        if let Some(field) = match spec.kind {
            "ollama" => Some("ollama_key_config"),
            "sgl" => Some("sgl_key_config"),
            "vllm" => Some("vllm_key_config"),
            _ => None,
        } {
            block["keys"][0][field] = json!({ "url": base });
        }
    }
    if spec.kind == "compatible" {
        block["custom_provider_config"] = json!({ "base_provider_type": "openai" });
    }
    block
}

impl Gateway {
    pub fn status(&self, models_root: &Path) -> GatewayStatus {
        let mut status = self.status.lock().map(|s| s.clone()).unwrap_or_default();
        status.installed = binary_path(models_root).is_file();
        status.version = BIFROST_VERSION;
        status
    }

    fn set_status(&self, f: impl FnOnce(&mut GatewayStatus)) {
        if let Ok(mut s) = self.status.lock() {
            f(&mut s);
        }
    }

    async fn install(&self, models_root: &Path) -> AppResult<PathBuf> {
        let target = binary_path(models_root);
        if target.is_file() {
            return Ok(target);
        }
        let _guard = self.install_lock.lock().await;
        if target.is_file() {
            return Ok(target);
        }
        let platform = platform().ok_or_else(|| AppError::Model(crate::t!("core.chat.api.unsupported_os")))?;
        let dir = target.parent().map(Path::to_path_buf).unwrap_or_else(|| models_root.to_path_buf());
        self.set_status(|s| {
            s.downloading = true;
            s.downloaded = 0;
            s.total = platform.bytes;
            s.error = None;
        });
        let client = crate::fetch::client()?;
        let url = format!("https://downloads.getmaxim.ai/bifrost/{BIFROST_VERSION}/{}", platform.path);
        let progress = |n: u64| self.set_status(|s| s.downloaded = n);
        let result = crate::fetch::download(&client, &url, platform.bytes, platform.sha256, &dir, "bifrost-download", &progress).await;
        self.set_status(|s| s.downloading = false);
        let downloaded = result.map_err(|e| {
            let message = crate::t!("core.chat.api.gateway_download_failed", detail = e);
            self.set_status(|s| s.error = Some(message.clone()));
            AppError::Model(message)
        })?;
        std::fs::rename(&downloaded, &target)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&target, std::fs::Permissions::from_mode(0o755))?;
        }
        Ok(target)
    }

    #[cfg(test)]
    pub async fn stop(&self) {
        let old: Vec<Running> = self.running.lock().await.drain().map(|(_, r)| r).collect();
        for r in old {
            let _ = tauri::async_runtime::spawn_blocking(move || r.process.stop(Duration::from_secs(crate::rules::LOCAL.gateway_stop_seconds as u64))).await;
        }
        self.set_status(|s| s.running = false);
    }

    pub async fn stop_profile(&self, profile: &str) {
        let (old, left) = {
            let mut running = self.running.lock().await;
            let old = running.remove(profile);
            (old, !running.is_empty())
        };
        if let Some(r) = old {
            let _ = tauri::async_runtime::spawn_blocking(move || r.process.stop(Duration::from_secs(crate::rules::LOCAL.gateway_stop_seconds as u64))).await;
        }
        self.set_status(|s| s.running = left);
    }

    pub async fn ensure(&self, data: &UserData, models_root: &Path) -> AppResult<Endpoint> {
        let _start = self.start_lock.lock().await;
        let list = records(data)?;
        if list.is_empty() {
            return Err(AppError::Validation(crate::t!("core.chat.api.no_connection")));
        }
        let mut keys: Vec<(String, Zeroizing<String>)> = Vec::new();
        for r in &list {
            if let Some(k) = data.vault.get(&*data.conn()?, &secret_name(&r.kind))? {
                keys.push((r.kind.clone(), k));
            }
        }
        let mut hasher = Sha256::new();
        hasher.update(data.profile_id.as_bytes());
        hasher.update(serde_json::to_vec(&list).unwrap_or_default());
        for (kind, key) in &keys {
            hasher.update(kind.as_bytes());
            hasher.update(Sha256::digest(key.as_bytes()));
        }
        let signature = hex::encode(hasher.finalize());
        {
            let mut guard = self.running.lock().await;
            if let Some(r) = guard.get_mut(&data.profile_id) {
                if r.signature == signature && r.process.alive() {
                    return Ok(Endpoint { base: format!("http://127.0.0.1:{}", r.port), vk: r.vk.clone() });
                }
            }
        }
        self.stop_profile(&data.profile_id).await;
        let exe = self.install(models_root).await?;
        let dir = data.recordings_dir.parent().map(|p| p.join("bifrost")).unwrap_or_else(|| PathBuf::from("bifrost"));
        std::fs::create_dir_all(&dir)?;
        for name in ["config.db", "config.db-shm", "config.db-wal"] {
            let _ = std::fs::remove_file(dir.join(name));
        }
        let mut providers = serde_json::Map::new();
        let mut provider_configs = Vec::new();
        for r in &list {
            let Some(spec) = spec(&r.kind) else { continue };
            let has_key = keys.iter().any(|(k, _)| k == &r.kind);
            providers.insert(r.kind.clone(), provider_block(spec, r, has_key));
            provider_configs.push(json!({ "provider": r.kind, "allowed_models": ["*"], "key_ids": ["*"], "weight": 1 }));
        }
        let db_path = dir.join("config.db");
        let config = json!({
            "providers": providers,
            "config_store": { "enabled": true, "type": "sqlite", "config": { "path": db_path.to_string_lossy() } },
            "source_of_truth": "config.json",
            "logs_store": { "enabled": false },
            "client": { "enable_logging": false, "disable_content_logging": true, "enforce_auth_on_inference": true, "allowed_origins": ["http://127.0.0.1"] },
            "governance": {
                "virtual_keys": [{ "id": "vk-blackshard", "name": "blackshard", "value": "env.BS_GATEWAY_KEY", "is_active": true, "provider_configs": provider_configs }],
                "auth_config": { "is_enabled": true, "admin_username": "env.BS_GATEWAY_ADMIN_USER", "admin_password": "env.BS_GATEWAY_ADMIN_PASS", "disable_auth_on_inference": true }
            }
        });
        std::fs::write(dir.join("config.json"), serde_json::to_vec_pretty(&config).map_err(|e| AppError::Internal(e.to_string()))?)?;
        let port = free_port()?;
        let vk = random_token();
        let admin = random_token();
        let log_path = dir.join("bifrost.log");
        let log = std::fs::File::create(&log_path)?;
        let pid_file = dir.join("bifrost.pid");
        if let Some(owner) = exe.parent() {
            crate::procs::reap_pid_file(&pid_file, owner);
        }
        let mut command = std::process::Command::new(crate::procs::short(&exe));
        command
            .arg("-app-dir")
            .arg(crate::procs::short(&dir))
            .args(["-host", "127.0.0.1", "-port", &port.to_string(), "-log-level", "warn", "-log-style", "json"])
            .current_dir(&dir)
            .env("BS_GATEWAY_KEY", vk.as_str())
            .env("BS_GATEWAY_ADMIN_USER", "blackshard")
            .env("BS_GATEWAY_ADMIN_PASS", admin.as_str())
            .stdin(Stdio::null())
            .stdout(Stdio::from(log.try_clone()?))
            .stderr(Stdio::from(log));
        for (kind, key) in &keys {
            command.env(env_name(kind), key.as_str());
        }
        let mut process = crate::procs::Managed::spawn(&mut command, Some(pid_file)).map_err(|e| AppError::Model(crate::t!("core.chat.api.gateway_start_failed", detail = e)))?;
        let base = format!("http://127.0.0.1:{port}");
        let client = reqwest::Client::builder().no_proxy().timeout(Duration::from_secs(crate::rules::LOCAL.gateway_probe_seconds as u64)).build()?;
        let deadline = Instant::now() + Duration::from_secs(crate::rules::LOCAL.gateway_start_seconds as u64);
        loop {
            if !process.alive() {
                let text = std::fs::read_to_string(&log_path).unwrap_or_default();
                let tail = text.lines().rfind(|l| l.contains("\"level\":\"error\"") || l.contains("fatal")).map(|l| serde_json::from_str::<Value>(l).ok().and_then(|v| v.get("message").and_then(Value::as_str).map(str::to_string)).unwrap_or_else(|| l.to_string())).unwrap_or_default();
                let message = crate::t!("core.chat.api.gateway_died", detail = tail);
                self.set_status(|s| s.error = Some(message.clone()));
                return Err(AppError::Model(message));
            }
            if client.get(format!("{base}/health")).send().await.map(|r| r.status().is_success()).unwrap_or(false) {
                break;
            }
            if Instant::now() > deadline {
                let _ = tauri::async_runtime::spawn_blocking(move || process.stop(Duration::from_secs(crate::rules::LOCAL.gateway_restart_stop_seconds as u64))).await;
                let message = crate::t!("core.chat.api.gateway_timeout");
                self.set_status(|s| s.error = Some(message.clone()));
                return Err(AppError::Model(message));
            }
            tokio::time::sleep(Duration::from_millis(crate::rules::LOCAL.gateway_poll_ms as u64)).await;
        }
        let wanted: Vec<String> = keys.iter().map(|(kind, _)| format!("{kind}/")).collect();
        let lister = reqwest::Client::builder().no_proxy().timeout(Duration::from_secs(crate::rules::LOCAL.gateway_list_seconds as u64)).build()?;
        let ready_by = Instant::now() + Duration::from_secs(crate::rules::LOCAL.gateway_ready_seconds as u64);
        while Instant::now() < ready_by {
            let listed = match lister.get(format!("{base}/v1/models")).header("x-bf-vk", vk.as_str()).send().await {
                Ok(r) if r.status().is_success() => r.json::<Value>().await.unwrap_or(Value::Null),
                _ => Value::Null,
            };
            let ids: Vec<&str> = listed.get("data").and_then(Value::as_array).map(|a| a.iter().filter_map(|m| m.get("id").and_then(Value::as_str)).collect()).unwrap_or_default();
            if wanted.iter().all(|w| ids.iter().any(|id| id.starts_with(w.as_str()))) {
                break;
            }
            tokio::time::sleep(Duration::from_millis(crate::rules::LOCAL.gateway_ready_poll_ms as u64)).await;
        }
        self.set_status(|s| {
            s.running = true;
            s.error = None;
        });
        let endpoint = Endpoint { base, vk: vk.clone() };
        self.running.lock().await.insert(data.profile_id.clone(), Running { signature, port, vk, process, models: None });
        Ok(endpoint)
    }

    pub async fn models(&self, data: &UserData, models_root: &Path, refresh: bool) -> AppResult<Vec<ApiModel>> {
        let endpoint = self.ensure(data, models_root).await?;
        {
            let guard = self.running.lock().await;
            if let Some((at, list)) = guard.get(&data.profile_id).and_then(|r| r.models.as_ref()) {
                if !refresh && at.elapsed() < Duration::from_secs(crate::rules::LOCAL.engine_catalog_seconds as u64) {
                    return Ok(list.clone());
                }
            }
        }
        let client = reqwest::Client::builder().no_proxy().connect_timeout(Duration::from_secs(crate::rules::LOCAL.gateway_connect_seconds as u64)).timeout(Duration::from_secs(crate::rules::LOCAL.gateway_request_seconds as u64)).build()?;
        let response = client.get(format!("{}/v1/models", endpoint.base)).header("x-bf-vk", endpoint.vk.as_str()).send().await.map_err(|e| AppError::Model(crate::t!("core.chat.api.models_failed", detail = e)))?;
        let status = response.status();
        let body: Value = response.json().await.unwrap_or(Value::Null);
        if !status.is_success() {
            return Err(AppError::Model(crate::t!("core.chat.api.models_failed", detail = error_message(&body).unwrap_or_else(|| status.to_string()))));
        }
        let list: Vec<ApiModel> = body.get("data").and_then(Value::as_array).cloned().unwrap_or_default().iter().filter_map(parse_model).collect();
        if let Some(r) = self.running.lock().await.get_mut(&data.profile_id) {
            r.models = Some((Instant::now(), list.clone()));
        }
        Ok(list)
    }
}

fn parse_model(m: &Value) -> Option<ApiModel> {
    let id = m.get("id").and_then(Value::as_str)?.to_string();
    let provider = id.split('/').next().unwrap_or_default().to_string();
    let outputs = m.pointer("/architecture/output_modalities").and_then(Value::as_array);
    if let Some(out) = outputs {
        if !out.iter().any(|o| o.as_str() == Some("text")) {
            return None;
        }
    }
    if id.ends_with(":batch") {
        return None;
    }
    let inputs: Vec<&str> = m.pointer("/architecture/input_modalities").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_str).collect()).unwrap_or_default();
    let params: Option<Vec<&str>> = m.get("supported_parameters").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_str).collect());
    let efforts: Vec<String> = m
        .pointer("/reasoning/supported_efforts")
        .and_then(Value::as_array)
        .map(|a| a.iter().filter_map(Value::as_str).map(str::to_string).collect())
        .unwrap_or_default();
    let name = m.get("normalized_name").or_else(|| m.get("name")).and_then(Value::as_str).unwrap_or(&id).to_string();
    Some(ApiModel {
        name,
        provider,
        context_length: m.get("context_length").and_then(Value::as_u64),
        vision: inputs.contains(&"image"),
        tools: params.map(|p| p.contains(&"tools")).unwrap_or(true),
        default_effort: m.pointer("/reasoning/default_effort").and_then(Value::as_str).map(str::to_string),
        efforts,
        id,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keyless_compatible_servers_get_a_placeholder_key() {
        let record = |kind: &str| Record { kind: kind.into(), base_url: Some("http://127.0.0.1:1234/v1".into()), created_at: 0 };
        let compatible = provider_block(spec("compatible").unwrap(), &record("compatible"), false);
        assert_eq!(compatible["keys"][0]["value"], KEYLESS_PLACEHOLDER);
        assert_eq!(compatible["network_config"]["base_url"], "http://127.0.0.1:1234", "the gateway adds /v1 itself, so an address ending in /v1 is not doubled");
        assert_eq!(compatible["network_config"]["allow_private_network"], true, "a server on another computer at home is reachable");
        let ollama = provider_block(spec("ollama").unwrap(), &Record { kind: "ollama".into(), base_url: Some("http://192.168.1.20:11434/".into()), created_at: 0 }, false);
        assert_eq!(ollama["keys"][0]["ollama_key_config"]["url"], "http://192.168.1.20:11434", "self-hosted servers take their address on the key");
        let plain = provider_block(spec("vllm").unwrap(), &Record { kind: "vllm".into(), base_url: Some("http://127.0.0.1:8000".into()), created_at: 0 }, false);
        assert_eq!(plain["network_config"]["base_url"], "http://127.0.0.1:8000");
        let keyed = provider_block(spec("compatible").unwrap(), &record("compatible"), true);
        assert_eq!(keyed["keys"][0]["value"], "env.BS_KEY_COMPATIBLE");
        let ollama = provider_block(spec("ollama").unwrap(), &record("ollama"), false);
        assert_eq!(ollama["keys"][0]["value"], "");
    }

    #[cfg(unix)]
    mod integration {
        use super::*;

        const FAKE: &str = "#!/usr/bin/env python3\nimport json, os, socketserver, sys\nfrom http.server import BaseHTTPRequestHandler, ThreadingHTTPServer\nclass S(ThreadingHTTPServer):\n    def server_bind(self):\n        socketserver.TCPServer.server_bind(self)\n        self.server_name, self.server_port = self.server_address[:2]\nargs = sys.argv[1:]\nport = int(args[args.index('-port') + 1])\nif os.path.exists(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'die')):\n    print(json.dumps({'level': 'error', 'message': 'kotu yapilandirma'}, separators=(',', ':')), flush=True)\n    sys.exit(1)\nclass H(BaseHTTPRequestHandler):\n    timeout = 10\n    def log_message(self, *a):\n        pass\n    def send(self, code, body):\n        data = json.dumps(body).encode()\n        self.send_response(code)\n        self.send_header('Content-Type', 'application/json')\n        self.send_header('Content-Length', str(len(data)))\n        self.end_headers()\n        self.wfile.write(data)\n    def do_GET(self):\n        if self.path == '/health':\n            return self.send(200, {'status': 'ok'})\n        if self.headers.get('x-bf-vk') != os.environ.get('BS_GATEWAY_KEY'):\n            return self.send(401, {'error': {'message': 'virtual key required'}})\n        has = 'yes' if os.environ.get('BS_KEY_OPENROUTER') else 'no'\n        models = [{'id': 'openrouter/x-ai/grok', 'name': 'Grok ' + has, 'context_length': 256000, 'architecture': {'input_modalities': ['text', 'image'], 'output_modalities': ['text']}, 'supported_parameters': ['tools'], 'reasoning': {'supported_efforts': ['low', 'high'], 'default_effort': 'low'}}, {'id': 'openrouter/img/only', 'architecture': {'output_modalities': ['image']}}, {'id': 'openrouter/x:batch'}]\n        self.send(200, {'data': models})\nS(('127.0.0.1', port), H).serve_forever()\n";

        fn install_fake(root: &Path) {
            use std::os::unix::fs::PermissionsExt;
            let exe = binary_path(root);
            std::fs::create_dir_all(exe.parent().unwrap()).unwrap();
            std::fs::write(&exe, FAKE).unwrap();
            std::fs::set_permissions(&exe, std::fs::Permissions::from_mode(0o755)).unwrap();
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn the_gateway_starts_with_keys_only_in_its_environment_and_lists_usable_models() {
            let data = crate::testing::temp_data("gateway");
            let models = crate::testing::TempDir::new("gateway-models");
            let gateway = Gateway::default();
            assert!(gateway.ensure(&data, &models).await.is_err(), "without a connection there is nothing to start");
            install_fake(&models);
            let key = "sk-or-v1-gizli-anahtar-0123456789";
            crate::chat::api::save_connection(&data, "openrouter", Some(key), None, 1).unwrap();
            let endpoint = gateway.ensure(&data, &models).await.unwrap();
            assert!(endpoint.base.starts_with("http://127.0.0.1:"));
            let config = std::fs::read_to_string(data.recordings_dir.parent().unwrap().join("bifrost/config.json")).unwrap();
            assert!(!config.contains(key) && config.contains("openrouter"), "the key goes to the gateway's environment, never into its config file");
            let listed = gateway.models(&data, &models, false).await.unwrap();
            assert_eq!(listed.len(), 1, "image-only and batch models are left out");
            let grok = &listed[0];
            assert!(grok.vision && grok.tools && grok.name == "Grok yes" && grok.efforts == vec!["low".to_string(), "high".to_string()] && grok.context_length == Some(256000));
            let again = gateway.ensure(&data, &models).await.unwrap();
            assert_eq!(again.base, endpoint.base, "an unchanged connection reuses the running gateway");
            assert_eq!(gateway.models(&data, &models, false).await.unwrap().len(), 1);
            assert!(gateway.status(&models).running);
            crate::chat::api::save_connection(&data, "openrouter", Some("sk-or-v1-yeni-anahtar-0123456789"), None, 2).unwrap();
            let changed = gateway.ensure(&data, &models).await.unwrap();
            assert_ne!(changed.base, endpoint.base, "a new key restarts the gateway");
            gateway.stop_profile(&data.profile_id).await;
            gateway.stop().await;
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn a_gateway_that_dies_at_start_reports_its_last_error() {
            let data = crate::testing::temp_data("gateway-dies");
            let models = crate::testing::TempDir::new("gateway-dies-models");
            install_fake(&models);
            std::fs::write(binary_path(&models).parent().unwrap().join("die"), "").unwrap();
            crate::chat::api::save_connection(&data, "openrouter", Some("sk-or-v1-gizli-anahtar-0123456789"), None, 1).unwrap();
            let error = match Gateway::default().ensure(&data, &models).await {
                Err(e) => e.to_string(),
                Ok(_) => panic!("a dying gateway is not ready"),
            };
            assert!(error.contains("kotu yapilandirma"), "{error}");
        }
    }
}
