use std::fs;
use std::net::{IpAddr, Ipv4Addr};
use std::path::Path;

use rcgen::{BasicConstraints, CertificateParams, DistinguishedName, DnType, ExtendedKeyUsagePurpose, IsCa, Issuer, KeyPair, KeyUsagePurpose, SanType};
use serde::{Deserialize, Serialize};

use super::Paths;
use crate::error::{AppError, AppResult};

pub const USER: &str = "blackshard";
pub const NODE_DN: &str = "CN=blackshard-node";
const CREDENTIALS: &str = "credentials.json";

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Credentials {
    pub user: String,
    pub password: String,
}

fn cert_error(e: impl std::fmt::Display) -> AppError {
    AppError::Internal(crate::t!("core.secure.cert_failed", error = e))
}

fn restrict(path: &Path) {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o600));
    }
    #[cfg(not(unix))]
    let _ = path;
}

fn write_private(path: &Path, contents: &[u8]) -> AppResult<()> {
    fs::write(path, contents)?;
    restrict(path);
    Ok(())
}

pub(super) fn generate_password() -> String {
    format!("{}{}", uuid::Uuid::new_v4().simple(), uuid::Uuid::new_v4().simple())
}

pub const REBUILT: &str = "rebuilt";

pub fn rebuilt_at(paths: &Paths) -> Option<i64> {
    fs::read_to_string(paths.state.join(REBUILT)).ok()?.trim().parse().ok()
}

pub fn rebuilt_done(paths: &Paths) {
    let _ = fs::remove_file(paths.state.join(REBUILT));
}

pub fn credentials(paths: &Paths) -> AppResult<Credentials> {
    let file = paths.state.join(CREDENTIALS);
    if let Some(existing) = fs::read(&file).ok().and_then(|b| serde_json::from_slice::<Credentials>(&b).ok()) {
        if existing.user == USER && existing.password.len() >= 32 {
            return Ok(existing);
        }
    }
    if file.is_file() && paths.data.is_dir() {
        fs::create_dir_all(&paths.state)?;
        fs::write(paths.state.join(REBUILT), crate::commands::common::now_ms().to_string())?;
    }
    let _ = fs::remove_dir_all(&paths.data);
    fs::create_dir_all(&paths.data)?;
    let created = Credentials { user: USER.into(), password: generate_password() };
    fs::create_dir_all(&paths.state)?;
    write_private(&file, &serde_json::to_vec(&created).map_err(|e| AppError::Internal(e.to_string()))?)?;
    Ok(created)
}

fn certificates(conf: &Path) -> AppResult<()> {
    let ca_path = conf.join("root-ca.pem");
    let cert_path = conf.join("node.pem");
    let key_path = conf.join("node-key.pem");
    if ca_path.is_file() && cert_path.is_file() && key_path.is_file() {
        return Ok(());
    }
    let ca_key = KeyPair::generate().map_err(cert_error)?;
    let mut ca_params = CertificateParams::new(Vec::<String>::new()).map_err(cert_error)?;
    let mut ca_dn = DistinguishedName::new();
    ca_dn.push(DnType::CommonName, "blackshard-local-ca");
    ca_params.distinguished_name = ca_dn;
    ca_params.is_ca = IsCa::Ca(BasicConstraints::Unconstrained);
    ca_params.key_usages = vec![KeyUsagePurpose::KeyCertSign, KeyUsagePurpose::CrlSign, KeyUsagePurpose::DigitalSignature];
    ca_params.not_after = rcgen::date_time_ymd(2125, 1, 1);
    let ca_cert = ca_params.self_signed(&ca_key).map_err(cert_error)?;
    let issuer = Issuer::new(ca_params, ca_key);

    let node_key = KeyPair::generate().map_err(cert_error)?;
    let mut params = CertificateParams::new(vec!["localhost".to_string()]).map_err(cert_error)?;
    params.subject_alt_names.push(SanType::IpAddress(IpAddr::V4(Ipv4Addr::LOCALHOST)));
    let mut dn = DistinguishedName::new();
    dn.push(DnType::CommonName, "blackshard-node");
    params.distinguished_name = dn;
    params.is_ca = IsCa::ExplicitNoCa;
    params.key_usages = vec![KeyUsagePurpose::DigitalSignature, KeyUsagePurpose::KeyEncipherment];
    params.extended_key_usages = vec![ExtendedKeyUsagePurpose::ServerAuth, ExtendedKeyUsagePurpose::ClientAuth];
    params.not_after = rcgen::date_time_ymd(2125, 1, 1);
    let node_cert = params.signed_by(&node_key, &issuer).map_err(cert_error)?;

    fs::write(&ca_path, ca_cert.pem())?;
    fs::write(&cert_path, node_cert.pem())?;
    write_private(&key_path, node_key.serialize_pem().as_bytes())?;
    Ok(())
}

fn security_files(home: &Path, conf: &Path, creds: &Credentials) -> AppResult<()> {
    let source = home.join("plugins").join("opensearch-security").join("config");
    let target = conf.join("opensearch-security");
    fs::create_dir_all(&target)?;
    for entry in fs::read_dir(&source)? {
        let entry = entry?;
        let name = entry.file_name().to_string_lossy().to_string();
        if !name.ends_with(".yml") || name == "internal_users.yml" {
            continue;
        }
        fs::copy(entry.path(), target.join(&name))?;
    }
    let hash = bcrypt::hash(&creds.password, 10).map_err(|e| AppError::Internal(e.to_string()))?;
    let users = format!(
        "_meta:\n  type: \"internalusers\"\n  config_version: 2\n{USER}:\n  hash: \"{hash}\"\n  reserved: true\n  backend_roles: [\"admin\"]\n  description: \"BlackShard\"\n"
    );
    write_private(&target.join("internal_users.yml"), users.as_bytes())?;
    Ok(())
}

pub fn opensearch_yml() -> String {
    [
        "cluster.name: blackshard",
        "node.name: blackshard",
        "discovery.type: single-node",
        "network.host: 127.0.0.1",
        "bootstrap.memory_lock: false",
        "action.auto_create_index: false",
        "action.destructive_requires_name: true",
        "cluster.routing.allocation.disk.threshold_enabled: false",
        "plugins.security.ssl.transport.pemcert_filepath: node.pem",
        "plugins.security.ssl.transport.pemkey_filepath: node-key.pem",
        "plugins.security.ssl.transport.pemtrustedcas_filepath: root-ca.pem",
        "plugins.security.ssl.transport.enforce_hostname_verification: false",
        "plugins.security.ssl.http.enabled: false",
        "plugins.security.allow_default_init_securityindex: true",
        "plugins.security.authcz.admin_dn: [\"CN=blackshard-admin\"]",
        &format!("plugins.security.nodes_dn: [\"{NODE_DN}\"]"),
        "plugins.security.audit.type: noop",
        "plugins.security.restapi.roles_enabled: [\"all_access\"]",
        "plugins.security.system_indices.enabled: true",
        "",
    ]
    .join("\n")
}

pub fn prepare(paths: &Paths, home: &Path, conf: &Path) -> AppResult<Credentials> {
    let creds = credentials(paths)?;
    certificates(conf)?;
    let users_file = conf.join("opensearch-security").join("internal_users.yml");
    let stale = fs::read_to_string(&users_file)
        .ok()
        .and_then(|text| text.lines().find_map(|l| l.trim().strip_prefix("hash: ").map(|h| h.trim_matches('"').to_string())))
        .map(|hash| !bcrypt::verify(&creds.password, &hash).unwrap_or(false))
        .unwrap_or(true);
    if stale {
        security_files(home, conf, &creds)?;
    }
    Ok(creds)
}
