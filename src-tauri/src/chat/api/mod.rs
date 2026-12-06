mod gateway;
mod turn;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::error::{AppError, AppResult};
use crate::user_data::UserData;

pub use gateway::{ApiModel, Endpoint, Gateway, GatewayStatus};
pub use turn::{map_effort, quick_complete, quick_title, run_turn, TurnOptions, TurnSpec};

const CONNECTIONS_KEY: &str = "chat.api.connections";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Auth {
    Key,
    Url,
    UrlKey,
}

pub struct ProviderSpec {
    pub kind: &'static str,
    pub label: &'static str,
    pub auth: Auth,
    pub key_url: Option<&'static str>,
    pub default_url: Option<&'static str>,
    pub example: &'static str,
    pub local: bool,
}

const fn cloud(kind: &'static str, label: &'static str, key_url: &'static str, example: &'static str) -> ProviderSpec {
    ProviderSpec { kind, label, auth: Auth::Key, key_url: Some(key_url), default_url: None, example, local: false }
}

pub const PROVIDERS: &[ProviderSpec] = &[
    cloud("openrouter", "OpenRouter", "https://openrouter.ai/settings/keys", "x-ai/grok-4.7"),
    cloud("openai", "OpenAI", "https://platform.openai.com/api-keys", "gpt-5.5"),
    cloud("anthropic", "Anthropic", "https://console.anthropic.com/settings/keys", "claude-sonnet-5-5"),
    cloud("gemini", "Google Gemini", "https://aistudio.google.com/apikey", "gemini-3.5-pro"),
    cloud("xai", "xAI", "https://console.x.ai", "grok-4.7"),
    cloud("mistral", "Mistral", "https://console.mistral.ai/api-keys", "mistral-large-latest"),
    cloud("deepseek", "DeepSeek", "https://platform.deepseek.com/api_keys", "deepseek-chat"),
    cloud("groq", "Groq", "https://console.groq.com/keys", "llama-4-maverick"),
    cloud("cerebras", "Cerebras", "https://cloud.cerebras.ai", "llama-4-scout"),
    cloud("fireworks", "Fireworks", "https://fireworks.ai/account/api-keys", "accounts/fireworks/models/kimi-k3"),
    cloud("cohere", "Cohere", "https://dashboard.cohere.com/api-keys", "command-a"),
    cloud("perplexity", "Perplexity", "https://www.perplexity.ai/account/api/keys", "sonar-pro"),
    cloud("huggingface", "Hugging Face", "https://huggingface.co/settings/tokens", "meta-llama/Llama-4-Scout-17B-16E-Instruct"),
    cloud("nebius", "Nebius", "https://studio.nebius.com/settings/api-keys", "Qwen/Qwen3-235B-A22B"),
    cloud("parasail", "Parasail", "https://www.saas.parasail.io/keys", "parasail-qwen3-235b"),
    cloud("minimax", "MiniMax", "https://platform.minimax.io/user-center/basic-information/interface-key", "MiniMax-M2"),
    ProviderSpec { kind: "ollama", label: "Ollama", auth: Auth::Url, key_url: None, default_url: Some("http://localhost:11434"), example: "qwen3:14b", local: true },
    ProviderSpec { kind: "vllm", label: "vLLM", auth: Auth::UrlKey, key_url: None, default_url: Some("http://localhost:8000"), example: "Qwen/Qwen3-14B", local: true },
    ProviderSpec { kind: "sgl", label: "SGLang", auth: Auth::UrlKey, key_url: None, default_url: Some("http://localhost:30000"), example: "Qwen/Qwen3-14B", local: true },
    ProviderSpec { kind: "compatible", label: "", auth: Auth::UrlKey, key_url: None, default_url: Some("http://localhost:1234/v1"), example: "local-model", local: true },
];

impl ProviderSpec {
    pub fn label(&self) -> String {
        if self.label.is_empty() {
            crate::i18n::t(&format!("core.chat.api.provider.{}", self.kind))
        } else {
            self.label.to_string()
        }
    }
}

pub fn spec(kind: &str) -> Option<&'static ProviderSpec> {
    PROVIDERS.iter().find(|p| p.kind == kind)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderInfo {
    pub kind: &'static str,
    pub label: String,
    pub auth: Auth,
    pub key_url: Option<&'static str>,
    pub default_url: Option<&'static str>,
    pub example: &'static str,
    pub local: bool,
}

pub fn providers() -> Vec<ProviderInfo> {
    PROVIDERS
        .iter()
        .map(|p| ProviderInfo { kind: p.kind, label: p.label(), auth: p.auth, key_url: p.key_url, default_url: p.default_url, example: p.example, local: p.local })
        .collect()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Record {
    pub(super) kind: String,
    pub(super) base_url: Option<String>,
    pub(super) created_at: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Connection {
    pub kind: String,
    pub label: String,
    pub base_url: Option<String>,
    pub has_key: bool,
    pub key_hint: Option<String>,
    pub local: bool,
    pub created_at: i64,
}

fn secret_name(kind: &str) -> String {
    format!("api-key:{kind}")
}

fn records(data: &UserData) -> AppResult<Vec<Record>> {
    let raw = crate::db::get_setting(&*data.conn()?, CONNECTIONS_KEY)?;
    Ok(raw.and_then(|r| serde_json::from_str::<Vec<Record>>(&r).ok()).unwrap_or_default().into_iter().filter(|r| spec(&r.kind).is_some()).collect())
}

fn store_records(data: &UserData, list: &[Record]) -> AppResult<()> {
    crate::db::set_setting(&*data.conn()?, CONNECTIONS_KEY, &serde_json::to_string(list).map_err(|e| AppError::Internal(e.to_string()))?)
}

fn hint(key: &str) -> String {
    let chars: Vec<char> = key.chars().collect();
    if chars.len() < 16 {
        return format!("••••{}", chars[chars.len().saturating_sub(2)..].iter().collect::<String>());
    }
    format!("{}••••{}", chars[..4].iter().collect::<String>(), chars[chars.len() - 4..].iter().collect::<String>())
}

pub fn list_connections(data: &UserData) -> AppResult<Vec<Connection>> {
    let conn = data.conn()?;
    let raw = crate::db::get_setting(&conn, CONNECTIONS_KEY)?;
    drop(conn);
    let list: Vec<Record> = raw.and_then(|r| serde_json::from_str(&r).ok()).unwrap_or_default();
    let mut out = Vec::new();
    for r in list {
        let Some(spec) = spec(&r.kind) else { continue };
        let key = data.vault.get(&*data.conn()?, &secret_name(&r.kind)).ok().flatten();
        out.push(Connection {
            kind: r.kind.clone(),
            label: spec.label(),
            base_url: r.base_url.clone(),
            has_key: key.is_some(),
            key_hint: key.as_ref().map(|k| hint(k)),
            local: spec.local,
            created_at: r.created_at,
        });
    }
    Ok(out)
}

fn normalize_url(raw: &str) -> AppResult<String> {
    let trimmed = raw.trim().trim_end_matches('/');
    let url = reqwest::Url::parse(trimmed).map_err(|_| AppError::Validation(crate::t!("core.chat.api.url_invalid")))?;
    if !matches!(url.scheme(), "http" | "https") || url.host_str().is_none() {
        return Err(AppError::Validation(crate::t!("core.chat.api.url_scheme")));
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err(AppError::Validation(crate::t!("core.chat.api.url_credentials")));
    }
    Ok(trimmed.to_string())
}

fn validate_key(key: &str) -> AppResult<String> {
    let key = key.trim();
    if key.chars().count() < 8 || key.len() > 512 {
        return Err(AppError::Validation(crate::t!("core.chat.api.key_length")));
    }
    if key.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err(AppError::Validation(crate::t!("core.chat.api.key_chars")));
    }
    Ok(key.to_string())
}

pub fn save_connection(data: &UserData, kind: &str, key: Option<&str>, base_url: Option<&str>, now: i64) -> AppResult<()> {
    let spec = spec(kind).ok_or_else(|| AppError::Validation(crate::t!("core.chat.api.unknown_provider")))?;
    let mut list = records(data)?;
    let existing = list.iter().position(|r| r.kind == kind);
    let has_key = data.vault.get(&*data.conn()?, &secret_name(kind))?.is_some();
    let key = key.map(str::trim).filter(|k| !k.is_empty()).map(validate_key).transpose()?;
    if spec.auth == Auth::Key && key.is_none() && !has_key {
        return Err(AppError::Validation(crate::t!("core.chat.api.key_required", provider = spec.label())));
    }
    let base_url = match spec.auth {
        Auth::Key => None,
        Auth::Url | Auth::UrlKey => Some(normalize_url(base_url.filter(|u| !u.trim().is_empty()).or(spec.default_url).unwrap_or(""))?),
    };
    if spec.auth == Auth::Url && key.is_some() {
        return Err(AppError::Validation(crate::t!("core.chat.api.key_unused", provider = spec.label())));
    }
    if let Some(k) = &key {
        data.vault.put(&*data.conn()?, &secret_name(kind), k)?;
    }
    let record = Record { kind: kind.to_string(), base_url, created_at: existing.map(|i| list[i].created_at).unwrap_or(now) };
    match existing {
        Some(i) => list[i] = record,
        None => list.push(record),
    }
    store_records(data, &list)
}

pub fn clear_key(data: &UserData, kind: &str) -> AppResult<()> {
    let spec = spec(kind).ok_or_else(|| AppError::Validation(crate::t!("core.chat.api.unknown_provider")))?;
    if spec.auth == Auth::Key {
        return Err(AppError::Validation(crate::t!("core.chat.api.key_mandatory")));
    }
    crate::vault::Vault::remove(&*data.conn()?, &secret_name(kind))
}

pub fn delete_connection(data: &UserData, kind: &str) -> AppResult<()> {
    let mut list = records(data)?;
    list.retain(|r| r.kind != kind);
    store_records(data, &list)?;
    crate::vault::Vault::remove(&*data.conn()?, &secret_name(kind))
}

fn error_message(body: &Value) -> Option<String> {
    body.pointer("/error/message").and_then(Value::as_str).or_else(|| body.get("message").and_then(Value::as_str)).map(str::to_string)
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;
    use std::time::{Duration, Instant};

    use serde_json::json;
    use tokio_util::sync::CancellationToken;

    use super::*;
    use crate::chat::engine::{TurnEvent, TurnInput};

    struct NoMemory;

    impl crate::search::photo_mcp::PhotoBackend for NoMemory {
        fn active_data(&self) -> Option<std::sync::Arc<UserData>> {
            None
        }
        fn client(&self) -> Option<crate::search::indexer::Client> {
            None
        }
        fn ready_embedder(&self) -> std::pin::Pin<Box<dyn std::future::Future<Output = Result<std::sync::Arc<crate::vision::Embedder>, String>> + Send + '_>> {
            Box::pin(async { Err("no image model in tests".to_string()) })
        }
        fn bridge(&self) -> Option<std::sync::Arc<crate::search::bridge::Bridge>> {
            None
        }
    }


    #[tokio::test(flavor = "multi_thread")]
    #[ignore]
    async fn live_openrouter_gateway() {
        let key = std::fs::read_to_string(std::env::var("BS_OPENROUTER_KEY_FILE").expect("BS_OPENROUTER_KEY_FILE")).unwrap();
        let models_root = PathBuf::from(std::env::var("BS_MODELS_ROOT").expect("BS_MODELS_ROOT"));
        let root = std::env::temp_dir().join(format!("bs-api-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let profile = "0123456789abcdef0123456789abcdef";
        let data = UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap();
        save_connection(&data, "openrouter", Some(key.trim()), None, 1).unwrap();
        let listed = list_connections(&data).unwrap();
        assert!(listed[0].has_key && listed[0].key_hint.as_deref().unwrap().contains("••••"));
        let raw = std::fs::read(root.join(profile).join("blackshard.db")).unwrap();
        assert!(!raw.windows(key.trim().len()).any(|w| w == key.trim().as_bytes()), "anahtar düz metin olarak saklanmamalı");
        let gateway = Gateway::default();
        let started = Instant::now();
        let endpoint = gateway.ensure(&data, &models_root).await.unwrap();
        eprintln!("gateway ready in {:?}", started.elapsed());
        let unauthorized = reqwest::Client::new().post(format!("{}/v1/chat/completions", endpoint.base)).json(&json!({ "model": "openrouter/deepseek/deepseek-v4.1-flash-1017", "messages": [{ "role": "user", "content": "selam" }], "max_tokens": 5 })).send().await.unwrap();
        assert_eq!(unauthorized.status().as_u16(), 401, "sanal anahtarsız istek reddedilmeli");
        let models = gateway.models(&data, &models_root, false).await.unwrap();
        let grok = models.iter().find(|m| m.id == "openrouter/deepseek/deepseek-v4.1-flash-1017").cloned().expect("deepseek flash listede olmalı");
        eprintln!("{} models; grok efforts {:?} vision {}", models.len(), grok.efforts, grok.vision);
        let tools = std::sync::Arc::new(crate::tools::Toolbox::memory_only(crate::search::photo_mcp::PhotoTools::new(std::sync::Arc::new(NoMemory))));
        let spec = |text: &str, history: Vec<(String, String)>| TurnSpec {
            endpoint: endpoint.clone(),
            model: grok.id.clone(),
            model_info: Some(grok.clone()),
            effort: "low".into(),
            system_prompt: "Sen Elif Aksoy adında bir insansın. Kısa ve doğal konuş. Fotoğraflarınla ilgili sorularda search_photos aracını kullan.".into(),
            history,
            input: TurnInput { text: text.into(), images: vec![], history: None },
            reminder: String::new(),
            tools: tools.clone(),
            max_turns: 6,
            context_tokens: 200_000,
            options: Default::default(),
        };
        let mut events = Vec::new();
        let first = run_turn(spec("Adın ne? Tek cümle.", vec![]), CancellationToken::new(), |e| events.push(e)).await;
        assert!(first.ok, "{:?}", first.error);
        let text: String = events.iter().filter_map(|e| if let TurnEvent::TextBlock(t) = e { Some(t.clone()) } else { None }).collect();
        assert!(text.contains("Elif"), "{text}");
        let deltas = events.iter().filter(|e| matches!(e, TurnEvent::TextDelta(_))).count();
        eprintln!("first: {text} ({deltas} deltas) usage {:?}", first.usage);
        let mut events = Vec::new();
        let second = run_turn(spec("Denizde çekilmiş bir fotoğrafın var mı? Bak bakalım.", vec![("user".into(), "Adın ne?".into()), ("assistant".into(), text.clone())]), CancellationToken::new(), |e| events.push(e)).await;
        assert!(second.ok, "{:?}", second.error);
        let used: Vec<String> = events.iter().filter_map(|e| if let TurnEvent::ToolUse { name, .. } = e { Some(name.clone()) } else { None }).collect();
        let results = events.iter().filter(|e| matches!(e, TurnEvent::ToolResult { .. })).count();
        let answer: String = events.iter().filter_map(|e| if let TurnEvent::TextBlock(t) = e { Some(t.clone()) } else { None }).collect::<Vec<_>>().join(" ");
        eprintln!("tools {used:?} results {results} answer: {answer}");
        assert!(used.iter().any(|n| n == "search_photos"), "araç çağrılmalı");
        assert_eq!(used.len(), results);
        let title = quick_title(&endpoint, &grok.id, Some(&grok), "Babamla ilgili anılarını anlatır mısın?").await;
        eprintln!("title {title:?}");
        assert!(title.is_some());
        let cancel = CancellationToken::new();
        let c = cancel.clone();
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(300)).await;
            c.cancel();
        });
        let stopped = run_turn(spec("Bana çocukluğunu çok uzun, en az on paragraf anlat.", vec![]), cancel, |_| {}).await;
        assert!(stopped.stopped, "{:?}", stopped.error);
        let mut missing = spec("Merhaba", vec![]);
        missing.model = "openrouter/blackshard/olmayan-model".into();
        missing.model_info = None;
        let missing = run_turn(missing, CancellationToken::new(), |_| {}).await;
        eprintln!("missing model: {:?}", missing.error);
        assert!(!missing.ok && missing.error.as_deref().unwrap_or("").contains("model"), "{:?}", missing.error);
        save_connection(&data, "openrouter", Some("sk-or-v1-gecersiz-anahtar-0000000000"), None, 2).unwrap();
        let bad_endpoint = gateway.ensure(&data, &models_root).await.unwrap();
        let mut bad = spec("Merhaba", vec![]);
        bad.endpoint = bad_endpoint;
        let bad = run_turn(bad, CancellationToken::new(), |_| {}).await;
        eprintln!("bad key: {:?} login={}", bad.error, bad.needs_login);
        assert!(!bad.ok && bad.needs_login, "{:?}", bad.error);
        gateway.stop().await;
        let _ = std::fs::remove_dir_all(&root);
    }
}
