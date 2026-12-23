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
const MAX_SERVERS: usize = crate::rules::LOCAL.max_tool_servers as usize;
const MAX_PAIRS: usize = crate::rules::LOCAL.max_server_secrets as usize;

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
    #[serde(default)]
    pub hook: bool,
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
        hook: false,
    }
}

#[cfg(test)]
fn read_counts() -> &'static std::sync::Mutex<std::collections::HashMap<String, usize>> {
    static READS: std::sync::OnceLock<std::sync::Mutex<std::collections::HashMap<String, usize>>> = std::sync::OnceLock::new();
    READS.get_or_init(Default::default)
}

#[cfg(test)]
pub fn reads(profile: &str) -> usize {
    crate::state::lock(read_counts()).get(profile).copied().unwrap_or(0)
}

pub fn load(data: &UserData) -> AppResult<Vec<ServerEntry>> {
    #[cfg(test)]
    {
        *crate::state::lock(read_counts()).entry(data.profile_id.clone()).or_default() += 1;
    }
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
    let mut existing = match input.id.as_deref() {
        Some(id) => secrets(data, id)?,
        None => Secrets::default(),
    };
    let previous = input.id.as_deref().and_then(|id| load(data).ok()?.into_iter().find(|e| e.id == id)).map(|e| e.transport);
    let moved = matches!((&previous, &transport), (Some(Transport::Http { url: old }), Transport::Http { url: new }) if old != new);
    let header_fields: Vec<SecretField> = if moved {
        existing.headers.clear();
        input.headers.iter().filter(|f| f.value.is_some()).cloned().collect()
    } else {
        input.headers.clone()
    };
    let env = if matches!(transport, Transport::Stdio { .. }) { merge(&input.env, &existing.env, valid_env_key, false)? } else { BTreeMap::new() };
    let headers = if matches!(transport, Transport::Http { .. }) { merge(&header_fields, &existing.headers, valid_header, true)? } else { BTreeMap::new() };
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
            if entry.transport != transport {
                entry.hook = false;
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
                hook: false,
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

pub fn set_hook(data: &UserData, id: &str, on: bool) -> AppResult<ServerEntry> {
    let mut entries = load(data)?;
    let entry = entries.iter_mut().find(|e| e.id == id && !e.builtin()).ok_or_else(|| AppError::Validation(crate::t!("core.registry.server_not_found")))?;
    entry.hook = on;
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_new_address_or_command_turns_the_hook_permission_off_until_it_is_given_again() {
        let data = crate::testing::temp_data("registry-hook-reset");
        let input = |id: Option<&str>, name: &str, transport: Transport| ServerInput { id: id.map(str::to_string), name: name.into(), transport, env: Vec::new(), headers: Vec::new() };
        let (web, _) = upsert(&data, &input(None, "Evren", Transport::Http { url: "http://127.0.0.1:4100/mcp".into() }), 1).unwrap();
        set_hook(&data, &web.id, true).unwrap();
        let (renamed, _) = upsert(&data, &input(Some(&web.id), "Evren Dünyası", Transport::Http { url: "http://127.0.0.1:4100/mcp".into() }), 2).unwrap();
        assert!(renamed.hook, "a new name keeps the permission");
        let (moved, _) = upsert(&data, &input(Some(&web.id), "Evren Dünyası", Transport::Http { url: "http://127.0.0.1:4200/mcp".into() }), 3).unwrap();
        assert!(!moved.hook && !load(&data).unwrap().iter().any(|e| e.id == web.id && e.hook), "a new address needs fresh consent");
        let (local, _) = upsert(&data, &input(None, "Yerel", stdio("npx", &["evren"], None)), 4).unwrap();
        set_hook(&data, &local.id, true).unwrap();
        let (same, _) = upsert(&data, &input(Some(&local.id), "Yerel", stdio("npx", &["evren"], None)), 5).unwrap();
        assert!(same.hook);
        let (other_args, _) = upsert(&data, &input(Some(&local.id), "Yerel", stdio("npx", &["evren", "--port", "9"], None)), 6).unwrap();
        assert!(!other_args.hook, "new arguments need fresh consent");
        set_hook(&data, &local.id, true).unwrap();
        let (other_command, _) = upsert(&data, &input(Some(&local.id), "Yerel", stdio("node", &["evren", "--port", "9"], None)), 7).unwrap();
        assert!(!other_command.hook, "a new command needs fresh consent");
    }

    fn stdio(command: &str, args: &[&str], cwd: Option<&str>) -> Transport {
        Transport::Stdio { command: command.into(), args: args.iter().map(|a| a.to_string()).collect(), cwd: cwd.map(str::to_string) }
    }

    #[test]
    fn transports_are_checked_before_anything_is_started() {
        assert!(validate_transport(&Transport::Builtin).is_err());
        assert!(validate_transport(&stdio("  ", &[], None)).is_err());
        assert!(validate_transport(&stdio("npx\nrm -rf ~", &[], None)).is_err(), "a command can't smuggle a second line");
        assert!(validate_transport(&stdio("npx", &["a\0b"], None)).is_err());
        assert!(validate_transport(&stdio("npx", &vec!["x"; 65], None)).is_err());
        assert!(validate_transport(&stdio("npx", &[], Some("/yok/böyle/klasör"))).is_err());
        assert_eq!(validate_transport(&stdio("  npx ", &["-y", "server"], Some("  "))).unwrap(), stdio("npx", &["-y", "server"], None));
        let http = |url: &str| validate_transport(&Transport::Http { url: url.into() });
        assert!(http("https://mcp.example.com/mcp").is_ok());
        assert!(http("http://127.0.0.1:3000/mcp").is_ok() && http("http://[::1]:3000/mcp").is_ok() && http("http://tools.localhost/mcp").is_ok());
        assert!(http("http://mcp.example.com/mcp").is_err(), "plain http only on this computer");
        assert!(http("ws://mcp.example.com").is_err() && http("not a url").is_err());
        assert!(http("https://a:b@mcp.example.com/").is_err());
    }

    #[test]
    fn secret_names_are_checked_and_kept_values_reused() {
        assert!(valid_env_key("API_KEY") && valid_env_key("_x1") && !valid_env_key("1X") && !valid_env_key("A-B") && !valid_env_key(&"A".repeat(129)));
        assert!(valid_header("Authorization") && valid_header("X-Api-Key"));
        for reserved in ["Host", "content-length", "Mcp-Session-Id", "bad header", ""] {
            assert!(!valid_header(reserved), "{reserved}");
        }
        let existing: BTreeMap<String, String> = [("TOKEN".to_string(), "eski".to_string())].into();
        let fields = vec![SecretField { key: " TOKEN ".into(), value: None }, SecretField { key: "".into(), value: Some("x".into()) }, SecretField { key: "NEW".into(), value: Some("yeni".into()) }];
        let merged = merge(&fields, &existing, valid_env_key, false).unwrap();
        assert_eq!(merged.get("TOKEN").map(String::as_str), Some("eski"), "an unchanged secret keeps its stored value");
        assert_eq!(merged.len(), 2);
        assert!(merge(&[SecretField { key: "BAD-KEY".into(), value: Some("x".into()) }], &existing, valid_env_key, false).is_err());
        assert!(merge(&[SecretField { key: "K".into(), value: Some("a\0b".into()) }], &existing, valid_env_key, false).is_err());
        let many: Vec<SecretField> = (0..=MAX_PAIRS).map(|i| SecretField { key: format!("K{i}"), value: Some("v".into()) }).collect();
        assert!(merge(&many, &existing, valid_env_key, false).is_err());
    }

    #[test]
    fn slugs_are_short_ascii_and_unique() {
        assert_eq!(slug("Gmail Çalışma", &[]), "gmail_calisma");
        assert_eq!(slug("Gmail Çalışma", &["gmail_calisma".into()]), "gmail_calisma2");
        assert_eq!(slug("123 araç", &[]), "mcp123_arac");
        assert_eq!(slug("!!!", &[]), "mcp");
        assert!(slug("çok uzun bir sunucu adı burada", &[]).len() <= 18);
    }

    mod integration {
        use super::*;

        #[test]
        fn a_new_address_never_receives_the_old_servers_header_secrets() {
            let data = crate::testing::temp_data("registry-moved");
            let field = |key: &str, value: Option<&str>| SecretField { key: key.into(), value: value.map(str::to_string) };
            let http = |id: Option<String>, url: &str, headers: Vec<SecretField>| ServerInput { id, name: "Uzak".into(), transport: Transport::Http { url: url.into() }, env: Vec::new(), headers };
            let (entry, _) = upsert(&data, &http(None, "https://mcp.example.com/mcp", vec![field("Authorization", Some("Bearer eski-gizli")), field("X-Team", Some("ekip"))]), 1).unwrap();
            let (same, changed) = upsert(&data, &http(Some(entry.id.clone()), "https://mcp.example.com/mcp", vec![field("Authorization", None), field("X-Team", None)]), 2).unwrap();
            assert!(!changed && same.header_keys.len() == 2);
            assert_eq!(secrets(&data, &entry.id).unwrap().headers.get("Authorization").map(String::as_str), Some("Bearer eski-gizli"), "the same address keeps its stored secrets");
            let (moved, changed) = upsert(&data, &http(Some(entry.id.clone()), "https://baska.example.org/mcp", vec![field("Authorization", None), field("X-Team", Some("yeni-ekip"))]), 3).unwrap();
            assert!(changed);
            let kept = secrets(&data, &entry.id).unwrap().headers;
            assert!(!kept.contains_key("Authorization") && !kept.values().any(|v| v.contains("eski-gizli")), "a header left unchanged is dropped when the address moves: {kept:?}");
            assert_eq!(kept.get("X-Team").map(String::as_str), Some("yeni-ekip"), "a header typed again for the new address is kept");
            assert_eq!(moved.header_keys, vec!["X-Team".to_string()]);
        }

        #[test]
        fn entries_keep_built_ins_in_order_and_secrets_in_the_vault() {
            let data = crate::testing::temp_data("registry");
            let entries = load(&data).unwrap();
            assert_eq!(entries.iter().map(|e| e.id.as_str()).collect::<Vec<_>>(), BUILTINS.to_vec());
            assert!(!enabled(&data, SYSTEM) && enabled(&data, MEMORY) && agent_memory_enabled(&data));
            let input = ServerInput { id: None, name: "Takvim".into(), transport: stdio("npx", &["-y", "takvim"], None), env: vec![SecretField { key: "TOKEN".into(), value: Some("gizli-deger".into()) }], headers: vec![SecretField { key: "X-Ignored".into(), value: Some("x".into()) }] };
            let (entry, changed) = upsert(&data, &input, 5).unwrap();
            assert!(changed && entry.env_keys == vec!["TOKEN".to_string()] && entry.header_keys.is_empty(), "a command server takes no headers");
            assert_eq!(secrets(&data, &entry.id).unwrap().env.get("TOKEN").map(String::as_str), Some("gizli-deger"));
            let raw = crate::db::get_setting(&data.conn().unwrap(), SETTING).unwrap().unwrap();
            assert!(!raw.contains("gizli-deger"), "secrets are not stored with the list");
            let same = ServerInput { id: Some(entry.id.clone()), env: vec![SecretField { key: "TOKEN".into(), value: None }], ..input.clone() };
            assert!(!upsert(&data, &same, 6).unwrap().1, "saving without changes doesn't restart the server");
            assert!(upsert(&data, &ServerInput { id: Some(MEMORY.into()), ..input.clone() }, 7).is_err(), "built-ins can't be edited");
            assert!(upsert(&data, &ServerInput { name: " ".into(), ..input.clone() }, 7).is_err());
            assert!(upsert(&data, &ServerInput { id: Some(crate::chat::store::new_id()), ..input.clone() }, 7).is_err());
            set_tool(&data, &entry.id, "sil", false).unwrap();
            set_tool(&data, &entry.id, "sil", false).unwrap();
            assert_eq!(find(&data, &entry.id).unwrap().disabled_tools, vec!["sil".to_string()]);
            set_tool(&data, MEMORY, "life_save", false).unwrap();
            assert!(!builtin_tool_on(&data, MEMORY, "life_save") && builtin_tool_on(&data, MEMORY, "received_list"));
            set_enabled(&data, PEOPLE, false).unwrap();
            assert!(!people_enabled_in(&data.conn().unwrap()) && people_entry(&data).is_some_and(|e| !e.enabled));
            assert!(set_enabled(&data, "yok", true).is_err() && set_in_specters(&data, MEMORY, true).is_err());
            assert!(remove(&data, MEMORY).is_err());
            remove(&data, &entry.id).unwrap();
            assert!(secrets(&data, &entry.id).unwrap().env.is_empty());
            assert!(remove(&data, &entry.id).is_err());
        }
    }
}
