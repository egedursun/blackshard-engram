use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::db;
use crate::error::{AppError, AppResult};
use crate::user_data::UserData;

pub const SETTING: &str = "chat.tools";
pub const MEMORY: &str = "memory";
pub const PHOTOS: &str = "photos";
pub const PEOPLE: &str = "people";
pub const DOCUMENTS: &str = "documents";
pub const AUDIO: &str = "audio";
pub const PERCEPTION: &str = "perception";
pub const DNA: &str = "dna";
pub const DRAWINGS: &str = "drawings";
pub const SONGS: &str = "songs";
pub const ARTIFACTS: &str = "artifacts";
pub const SYSTEM: &str = "system";
pub const SCREEN: &str = "screen";
pub const TASKS: &str = "tasks";
pub const TRIGGERS: &str = "triggers";
pub const AGENTS: &str = "agents";
pub const WEB: &str = "web";
pub const CONVERSATION: &str = "conversation";
pub const COLLECTIVE: &str = "collective";
pub const BUILTINS: [&str; 18] = [MEMORY, PHOTOS, PEOPLE, DOCUMENTS, AUDIO, PERCEPTION, DNA, DRAWINGS, SONGS, ARTIFACTS, CONVERSATION, TASKS, TRIGGERS, AGENTS, SYSTEM, SCREEN, WEB, COLLECTIVE];
const MAX_SERVERS: usize = 40;
const MAX_PAIRS: usize = 32;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Transport {
    Builtin,
    Stdio {
        command: String,
        #[serde(default)]
        args: Vec<String>,
        #[serde(default)]
        cwd: Option<String>,
    },
    Http {
        url: String,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerEntry {
    pub id: String,
    pub name: String,
    pub enabled: bool,
    pub transport: Transport,
    #[serde(default)]
    pub disabled_tools: Vec<String>,
    #[serde(default)]
    pub env_keys: Vec<String>,
    #[serde(default)]
    pub header_keys: Vec<String>,
    #[serde(default)]
    pub created_at: i64,
    #[serde(default)]
    pub in_specters: bool,
}

impl ServerEntry {
    pub fn builtin(&self) -> bool {
        matches!(self.transport, Transport::Builtin)
    }

    pub fn tool_enabled(&self, tool: &str) -> bool {
        !self.disabled_tools.iter().any(|t| t == tool)
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct Secrets {
    #[serde(default)]
    pub env: BTreeMap<String, String>,
    #[serde(default)]
    pub headers: BTreeMap<String, String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SecretField {
    pub key: String,
    pub value: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerInput {
    pub id: Option<String>,
    pub name: String,
    pub transport: Transport,
    #[serde(default)]
    pub env: Vec<SecretField>,
    #[serde(default)]
    pub headers: Vec<SecretField>,
}

fn builtin_entry(id: &str) -> ServerEntry {
    ServerEntry {
        id: id.into(),
        name: match id {
            MEMORY => crate::t!("core.registry.memory_name"),
            PHOTOS => crate::t!("core.registry.photos_name"),
            DOCUMENTS => crate::t!("core.registry.documents_name"),
            AUDIO => crate::t!("core.registry.audio_name"),
            PERCEPTION => crate::t!("core.registry.perception_name"),
            DNA => crate::t!("core.registry.dna_name"),
            DRAWINGS => crate::t!("core.registry.drawings_name"),
            SONGS => crate::t!("core.registry.songs_name"),
            ARTIFACTS => crate::t!("core.registry.artifacts_name"),
            SYSTEM => crate::t!("core.registry.system_name"),
            SCREEN => crate::t!("core.registry.screen_name"),
            CONVERSATION => crate::t!("core.registry.conversation_name"),
            TASKS => crate::t!("core.registry.tasks_name"),
            TRIGGERS => crate::t!("core.registry.triggers_name"),
            AGENTS => crate::t!("core.registry.agents_name"),
            PEOPLE => crate::t!("core.registry.people_name"),
            WEB => "Web".into(),
            COLLECTIVE => crate::t!("core.registry.collective_name"),
            other => other.to_string(),
        },
        enabled: !matches!(id, SYSTEM | SCREEN),
        transport: Transport::Builtin,
        disabled_tools: Vec::new(),
        env_keys: Vec::new(),
        header_keys: Vec::new(),
        created_at: 0,
        in_specters: false,
    }
}

pub fn load(data: &UserData) -> AppResult<Vec<ServerEntry>> {
    let raw = db::get_setting(&*data.conn()?, SETTING)?;
    let mut entries: Vec<ServerEntry> = crate::lenient::list(raw.as_deref());
    entries.retain(|e| !e.builtin() || BUILTINS.contains(&e.id.as_str()));
    for (index, id) in BUILTINS.into_iter().enumerate() {
        match entries.iter().position(|e| e.id == id) {
            Some(pos) => {
                let mut entry = entries.remove(pos);
                let fresh = builtin_entry(id);
                entry.name = fresh.name;
                entry.transport = Transport::Builtin;
                entries.insert(index, entry);
            }
            None => entries.insert(index, builtin_entry(id)),
        }
    }
    Ok(entries)
}

pub fn save(data: &UserData, entries: &[ServerEntry]) -> AppResult<()> {
    let text = serde_json::to_string(entries).map_err(|e| AppError::Internal(e.to_string()))?;
    db::set_setting(&*data.conn()?, SETTING, &text)
}

pub fn find(data: &UserData, id: &str) -> AppResult<ServerEntry> {
    load(data)?.into_iter().find(|e| e.id == id).ok_or_else(|| AppError::Validation(crate::t!("core.registry.server_not_found")))
}

pub fn conversation_tool_on(data: &UserData, tool: &str) -> bool {
    builtin_tool_on(data, CONVERSATION, tool)
}

fn builtin_tool_on(data: &UserData, id: &str, tool: &str) -> bool {
    load(data).ok().and_then(|list| list.into_iter().find(|e| e.id == id)).map(|e| e.enabled && e.tool_enabled(tool)).unwrap_or(true)
}

pub fn photos_tool_on(data: &UserData, tool: &str) -> bool {
    builtin_tool_on(data, PHOTOS, tool)
}

pub fn photos_entry(data: &UserData) -> Option<ServerEntry> {
    load(data).ok()?.into_iter().find(|e| e.id == PHOTOS)
}

pub fn people_entry(data: &UserData) -> Option<ServerEntry> {
    load(data).ok()?.into_iter().find(|e| e.id == PEOPLE)
}

pub fn people_enabled_in(conn: &rusqlite::Connection) -> bool {
    let entries: Vec<serde_json::Value> = db::get_setting(conn, SETTING).ok().flatten().and_then(|r| serde_json::from_str(&r).ok()).unwrap_or_default();
    entries.iter().find(|e| e["id"] == PEOPLE).and_then(|e| e["enabled"].as_bool()).unwrap_or(true)
}

pub fn documents_enabled(data: &UserData) -> bool {
    builtin_tool_on(data, DOCUMENTS, "doc_read")
}

pub fn images_enabled(data: &UserData) -> bool {
    builtin_tool_on(data, DOCUMENTS, "image_view")
}

pub fn artifacts_enabled(data: &UserData) -> bool {
    builtin_tool_on(data, ARTIFACTS, "artifact_create")
}

pub fn drawings_enabled(data: &UserData) -> bool {
    builtin_tool_on(data, DRAWINGS, crate::tools::draw::VIEW)
}

pub fn songs_enabled(data: &UserData) -> bool {
    builtin_tool_on(data, SONGS, crate::tools::compose::OPEN)
}

pub fn enabled(data: &UserData, id: &str) -> bool {
    load(data).ok().and_then(|list| list.into_iter().find(|e| e.id == id)).map(|e| e.enabled).unwrap_or(false)
}

pub fn agent_memory_enabled(data: &UserData) -> bool {
    load(data).ok().and_then(|list| list.into_iter().find(|e| e.id == MEMORY)).map(|e| e.enabled).unwrap_or(true)
}

fn secret_name(id: &str) -> String {
    format!("mcp-secrets:{id}")
}

pub fn oauth_name(id: &str) -> String {
    format!("mcp-oauth:{id}")
}

pub fn secrets(data: &UserData, id: &str) -> AppResult<Secrets> {
    let raw = data.vault.get(&*data.conn()?, &secret_name(id))?;
    match raw {
        Some(r) => serde_json::from_str(&r).map_err(|e| AppError::Internal(e.to_string())),
        None => Ok(Secrets::default()),
    }
}

fn store_secrets(data: &UserData, id: &str, secrets: &Secrets) -> AppResult<()> {
    let conn = data.conn()?;
    if secrets.env.is_empty() && secrets.headers.is_empty() {
        return crate::vault::Vault::remove(&conn, &secret_name(id));
    }
    let text = zeroize::Zeroizing::new(serde_json::to_string(secrets).map_err(|e| AppError::Internal(e.to_string()))?);
    data.vault.put(&conn, &secret_name(id), &text)
}

pub fn has_oauth(data: &UserData, id: &str) -> bool {
    data.conn().ok().and_then(|c| data.vault.get(&c, &oauth_name(id)).ok().flatten()).is_some()
}

pub fn clear_oauth(data: &UserData, id: &str) -> AppResult<()> {
    crate::vault::Vault::remove(&*data.conn()?, &oauth_name(id))
}

fn valid_env_key(key: &str) -> bool {
    let mut chars = key.chars();
    matches!(chars.next(), Some(c) if c.is_ascii_alphabetic() || c == '_') && chars.all(|c| c.is_ascii_alphanumeric() || c == '_') && key.len() <= 128
}

fn valid_header(key: &str) -> bool {
    !key.is_empty() && key.len() <= 128 && http::HeaderName::from_bytes(key.as_bytes()).is_ok() && !["accept", "mcp-session-id", "mcp-protocol-version", "last-event-id", "host", "content-length", "content-type"].contains(&key.to_ascii_lowercase().as_str())
}

pub fn local_host(host: &str) -> bool {
    let host = host.trim_start_matches('[').trim_end_matches(']');
    host.eq_ignore_ascii_case("localhost") || host.ends_with(".localhost") || host.parse::<std::net::IpAddr>().map(|ip| ip.is_loopback()).unwrap_or(false)
}

pub fn validate_transport(transport: &Transport) -> AppResult<Transport> {
    match transport {
        Transport::Builtin => Err(AppError::Validation(crate::t!("core.registry.builtin_readonly"))),
        Transport::Stdio { command, args, cwd } => {
            let command = command.trim();
            if command.is_empty() {
                return Err(AppError::Validation(crate::t!("core.registry.command_required")));
            }
            if command.chars().count() > 1000 || command.chars().any(char::is_control) {
                return Err(AppError::Validation(crate::t!("core.registry.command_invalid")));
            }
            if args.len() > 64 || args.iter().any(|a| a.chars().count() > 4000 || a.contains('\0')) {
                return Err(AppError::Validation(crate::t!("core.registry.args_invalid")));
            }
            let cwd = cwd.as_deref().map(str::trim).filter(|c| !c.is_empty()).map(str::to_string);
            if let Some(dir) = &cwd {
                if !std::path::Path::new(dir).is_dir() {
                    return Err(AppError::Validation(crate::t!("core.registry.cwd_missing")));
                }
            }
            Ok(Transport::Stdio { command: command.to_string(), args: args.clone(), cwd })
        }
        Transport::Http { url } => {
            let url = url.trim();
            let parsed = url::Url::parse(url).map_err(|_| AppError::Validation(crate::t!("core.registry.url_invalid")))?;
            let host = parsed.host_str().unwrap_or_default();
            match parsed.scheme() {
                "https" => {}
                "http" if local_host(host) => {}
                "http" => return Err(AppError::Validation(crate::t!("core.registry.https_required"))),
                _ => return Err(AppError::Validation(crate::t!("core.registry.scheme_invalid"))),
            }
            if host.is_empty() || !parsed.username().is_empty() || parsed.password().is_some() {
                return Err(AppError::Validation(crate::t!("core.registry.url_credentials")));
            }
            Ok(Transport::Http { url: parsed.to_string() })
        }
    }
}

fn merge(fields: &[SecretField], existing: &BTreeMap<String, String>, valid: fn(&str) -> bool, header: bool) -> AppResult<BTreeMap<String, String>> {
    if fields.len() > MAX_PAIRS {
        return Err(AppError::Validation(if header { crate::t!("core.registry.too_many_headers", max = MAX_PAIRS) } else { crate::t!("core.registry.too_many_env", max = MAX_PAIRS) }));
    }
    let mut out = BTreeMap::new();
    for field in fields {
        let key = field.key.trim();
        if key.is_empty() {
            continue;
        }
        if !valid(key) {
            return Err(AppError::Validation(if header { crate::t!("core.registry.header_name_invalid", key = key) } else { crate::t!("core.registry.env_name_invalid", key = key) }));
        }
        let value = match &field.value {
            Some(v) => v.clone(),
            None => existing.get(key).cloned().unwrap_or_default(),
        };
        if value.len() > 16_384 || value.contains('\0') {
            return Err(AppError::Validation(crate::t!("core.registry.value_invalid", key = key)));
        }
        out.insert(key.to_string(), value);
    }
    Ok(out)
}

pub fn prepare(data: &UserData, input: &ServerInput) -> AppResult<(String, Transport, Secrets)> {
    let name: String = input.name.trim().chars().filter(|c| !c.is_control()).collect();
    if name.is_empty() || name.chars().count() > 60 {
        return Err(AppError::Validation(crate::t!("core.registry.name_length")));
    }
    let transport = validate_transport(&input.transport)?;
    let existing = match input.id.as_deref() {
        Some(id) => secrets(data, id)?,
        None => Secrets::default(),
    };
    let env = if matches!(transport, Transport::Stdio { .. }) { merge(&input.env, &existing.env, valid_env_key, false)? } else { BTreeMap::new() };
    let headers = if matches!(transport, Transport::Http { .. }) { merge(&input.headers, &existing.headers, valid_header, true)? } else { BTreeMap::new() };
    Ok((name, transport, Secrets { env, headers }))
}

pub fn upsert(data: &UserData, input: &ServerInput, now: i64) -> AppResult<(ServerEntry, bool)> {
    let (name, transport, secrets) = prepare(data, input)?;
    let mut entries = load(data)?;
    if entries.iter().any(|e| e.name.eq_ignore_ascii_case(&name) && Some(e.id.as_str()) != input.id.as_deref()) {
        return Err(AppError::Validation(crate::t!("core.registry.name_taken")));
    }
    let (entry, changed) = match input.id.as_deref() {
        Some(id) => {
            let entry = entries.iter_mut().find(|e| e.id == id).ok_or_else(|| AppError::Validation(crate::t!("core.registry.server_not_found")))?;
            if entry.builtin() {
                return Err(AppError::Validation(crate::t!("core.registry.builtin_readonly")));
            }
            let previous = secrets_snapshot(data, id);
            let changed = entry.transport != transport || previous.env != secrets.env || previous.headers != secrets.headers;
            if let (Transport::Http { url: old }, Transport::Http { url: new }) = (&entry.transport, &transport) {
                if old != new {
                    let _ = clear_oauth(data, id);
                }
            }
            entry.name = name;
            entry.transport = transport;
            entry.env_keys = secrets.env.keys().cloned().collect();
            entry.header_keys = secrets.headers.keys().cloned().collect();
            (entry.clone(), changed)
        }
        None => {
            if entries.len() >= MAX_SERVERS {
                return Err(AppError::Validation(crate::t!("core.registry.too_many_servers", max = MAX_SERVERS)));
            }
            let entry = ServerEntry {
                id: crate::chat::store::new_id(),
                name,
                enabled: true,
                transport,
                disabled_tools: Vec::new(),
                env_keys: secrets.env.keys().cloned().collect(),
                header_keys: secrets.headers.keys().cloned().collect(),
                created_at: now,
                in_specters: false,
            };
            entries.push(entry.clone());
            (entry, true)
        }
    };
    store_secrets(data, &entry.id, &secrets)?;
    save(data, &entries)?;
    Ok((entry, changed))
}

fn secrets_snapshot(data: &UserData, id: &str) -> Secrets {
    secrets(data, id).unwrap_or_default()
}

pub fn remove(data: &UserData, id: &str) -> AppResult<()> {
    let mut entries = load(data)?;
    let pos = entries.iter().position(|e| e.id == id).ok_or_else(|| AppError::Validation(crate::t!("core.registry.server_not_found")))?;
    if entries[pos].builtin() {
        return Err(AppError::Validation(crate::t!("core.registry.builtin_undeletable")));
    }
    entries.remove(pos);
    save(data, &entries)?;
    let conn = data.conn()?;
    crate::vault::Vault::remove(&conn, &secret_name(id))?;
    crate::vault::Vault::remove(&conn, &oauth_name(id))
}

pub fn set_enabled(data: &UserData, id: &str, enabled: bool) -> AppResult<ServerEntry> {
    let mut entries = load(data)?;
    let entry = entries.iter_mut().find(|e| e.id == id).ok_or_else(|| AppError::Validation(crate::t!("core.registry.server_not_found")))?;
    entry.enabled = enabled;
    let out = entry.clone();
    save(data, &entries)?;
    Ok(out)
}

pub fn set_in_specters(data: &UserData, id: &str, on: bool) -> AppResult<ServerEntry> {
    let mut entries = load(data)?;
    let entry = entries.iter_mut().find(|e| e.id == id && !e.builtin()).ok_or_else(|| AppError::Validation(crate::t!("core.registry.server_not_found")))?;
    entry.in_specters = on;
    let out = entry.clone();
    save(data, &entries)?;
    Ok(out)
}

pub fn set_tool(data: &UserData, id: &str, tool: &str, enabled: bool) -> AppResult<ServerEntry> {
    let mut entries = load(data)?;
    let entry = entries.iter_mut().find(|e| e.id == id).ok_or_else(|| AppError::Validation(crate::t!("core.registry.server_not_found")))?;
    entry.disabled_tools.retain(|t| t != tool);
    if !enabled {
        entry.disabled_tools.push(tool.to_string());
    }
    let out = entry.clone();
    save(data, &entries)?;
    Ok(out)
}

pub fn slug(name: &str, taken: &[String]) -> String {
    let mut base: String = name
        .chars()
        .map(|c| match c {
            'ç' | 'Ç' => 'c',
            'ğ' | 'Ğ' => 'g',
            'ı' | 'İ' | 'I' => 'i',
            'ö' | 'Ö' => 'o',
            'ş' | 'Ş' => 's',
            'ü' | 'Ü' => 'u',
            c if c.is_ascii_alphanumeric() => c.to_ascii_lowercase(),
            _ => '_',
        })
        .collect();
    while base.contains("__") {
        base = base.replace("__", "_");
    }
    let mut base: String = base.trim_matches('_').chars().take(18).collect();
    base = base.trim_end_matches('_').to_string();
    if base.is_empty() || base.chars().next().map(|c| c.is_ascii_digit()).unwrap_or(false) {
        base = format!("mcp{base}");
    }
    let mut candidate = base.clone();
    let mut n = 2;
    while taken.contains(&candidate) {
        candidate = format!("{base}{n}");
        n += 1;
    }
    candidate
}
