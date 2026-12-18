use collective_protocol::{content_digest, ErrorBody, ErrorCode, Request, SigningKey, PROTOCOL};
use reqwest::Method;
use serde::de::DeserializeOwned;
use serde::Serialize;

use crate::error::AppError;

#[derive(Debug)]
pub enum Fail {
    Api(ErrorBody),
    App(AppError),
}

pub type Result<T> = std::result::Result<T, Fail>;

impl From<AppError> for Fail {
    fn from(error: AppError) -> Self {
        Self::App(error)
    }
}

impl From<rusqlite::Error> for Fail {
    fn from(error: rusqlite::Error) -> Self {
        Self::App(AppError::Db(error))
    }
}

impl From<std::io::Error> for Fail {
    fn from(error: std::io::Error) -> Self {
        Self::App(AppError::Io(error))
    }
}

impl From<reqwest::Error> for Fail {
    fn from(_: reqwest::Error) -> Self {
        Self::App(AppError::Validation(crate::t!("core.collective.unreachable")))
    }
}

impl From<Fail> for AppError {
    fn from(fail: Fail) -> Self {
        match fail {
            Fail::App(error) => error,
            Fail::Api(body) => AppError::Validation(message(body)),
        }
    }
}

pub fn message(body: ErrorBody) -> String {
    let wait = body.retry_after_secs.unwrap_or(0);
    match body.code {
        ErrorCode::WrongPassword => crate::t!("core.collective.errors.wrong_password"),
        ErrorCode::Locked if wait >= 60 => crate::t!("core.collective.errors.locked_minutes", minutes = wait.div_ceil(60)),
        ErrorCode::Locked => crate::t!("core.collective.errors.locked_seconds", seconds = wait),
        ErrorCode::UnknownId => crate::t!("core.collective.errors.unknown_id"),
        ErrorCode::CopyDeleted => crate::t!("core.collective.errors.copy_deleted"),
        ErrorCode::CopyRemoved => crate::t!("core.collective.errors.copy_removed"),
        ErrorCode::InsufficientBalance => crate::t!("core.collective.errors.insufficient_balance"),
        ErrorCode::CreditKeyUnknown => crate::t!("core.collective.errors.credit_key_unknown"),
        ErrorCode::CreditKeyUnverified => crate::t!("core.collective.errors.credit_key_unverified"),
        ErrorCode::WrongCode => crate::t!("core.collective.errors.wrong_code"),
        ErrorCode::UnsupportedProtocol => crate::t!("core.collective.errors.update_app"),
        ErrorCode::StaleRequest => crate::t!("core.collective.errors.clock"),
        ErrorCode::TokenExpired => crate::t!("core.collective.errors.token_expired"),
        ErrorCode::NotPermitted => crate::t!("core.collective.errors.not_permitted"),
        ErrorCode::PaymentsUnavailable => crate::t!("core.collective.errors.payments_unavailable"),
        ErrorCode::UnknownPackage => crate::t!("core.collective.errors.unknown_package"),
        ErrorCode::WithdrawalNotWaived => crate::t!("core.collective.errors.withdrawal_not_waived"),
        ErrorCode::CreditKeyRotated => crate::t!("core.collective.errors.credit_key_rotated"),
        ErrorCode::LineageDeleted => crate::t!("core.collective.errors.lineage_deleted"),
        ErrorCode::Maintenance => maintenance(body.maintenance.as_ref()),
        _ => crate::t!("core.collective.errors.unexpected"),
    }
}

fn maintenance(notice: Option<&collective_protocol::Maintenance>) -> String {
    let lang = if crate::i18n::current() == crate::i18n::Lang::Tr { "tr" } else { "en" };
    let text = notice.map(|m| m.message.pick(lang).trim().to_string()).filter(|m| !m.is_empty());
    let until = notice.and_then(|m| m.until).and_then(chrono::DateTime::from_timestamp_millis).map(|at| when(at.with_timezone(&chrono::Local).naive_local(), chrono::Local::now().naive_local()));
    match (text, until) {
        (Some(text), Some(until)) => crate::t!("core.collective.errors.maintenance_until", message = text, until = until),
        (Some(text), None) => crate::t!("core.collective.errors.maintenance_message", message = text),
        (None, Some(until)) => crate::t!("core.collective.errors.maintenance_only_until", until = until),
        (None, None) => crate::t!("core.collective.errors.maintenance"),
    }
}

fn when(at: chrono::NaiveDateTime, now: chrono::NaiveDateTime) -> String {
    use chrono::Datelike;
    let tr = crate::i18n::current() == crate::i18n::Lang::Tr;
    let time = if tr { at.format("%H:%M").to_string() } else { at.format("%-I:%M %p").to_string() };
    let days = (at.date() - now.date()).num_days();
    if days == 0 {
        return crate::t!("core.collective.when.today", time = time);
    }
    if days == 1 {
        return crate::t!("core.collective.when.tomorrow", time = time);
    }
    let month = crate::i18n::t(&format!("core.collective.when.months.m{}", at.month()));
    if at.year() == now.year() {
        crate::t!("core.collective.when.date", day = at.day(), month = month, time = time)
    } else {
        crate::t!("core.collective.when.date_year", day = at.day(), month = month, year = at.year(), time = time)
    }
}

const TLS_ONLY: bool = !cfg!(debug_assertions);

const DEFAULT_URL: Option<&str> = option_env!("BLACKSHARD_DEFAULT_COLLECTIVE_URL");

const DEBUG_URL: &str = "http://127.0.0.1:7900";

fn acceptable(url: &str, tls_only: bool) -> bool {
    url.starts_with("https://") || (!tls_only && url.starts_with("http://"))
}

#[derive(Debug, PartialEq, Eq)]
enum Address {
    Found(String),
    Insecure,
    Missing,
}

fn pick(locked: Option<&str>, default: Option<&str>, tls_only: bool, debug: bool) -> Address {
    let clean = |raw: Option<&str>| raw.map(|url| url.trim().trim_end_matches('/').to_string()).filter(|url| !url.is_empty());
    match clean(locked).or_else(|| clean(default)) {
        Some(url) if acceptable(&url, tls_only) => Address::Found(url),
        Some(_) => Address::Insecure,
        None if debug => Address::Found(DEBUG_URL.to_string()),
        None => Address::Missing,
    }
}

pub fn server_url() -> std::result::Result<String, AppError> {
    let locked = std::env::var("BLACKSHARD_COLLECTIVE_URL").ok();
    match pick(locked.as_deref(), DEFAULT_URL, TLS_ONLY, cfg!(debug_assertions)) {
        Address::Found(url) => Ok(url),
        Address::Insecure => Err(AppError::Validation(crate::t!("core.collective.insecure_url"))),
        Address::Missing => Err(AppError::Validation(crate::t!("core.collective.not_configured"))),
    }
}

#[derive(Clone)]
pub struct Client {
    http: reqwest::Client,
    base: String,
}

pub struct Signer<'a> {
    pub id: &'a str,
    pub key: &'a SigningKey,
}

impl Client {
    pub fn new() -> Result<Self> {
        let http = reqwest::Client::builder().https_only(TLS_ONLY).connect_timeout(std::time::Duration::from_secs(15)).timeout(std::time::Duration::from_secs(300)).build().map_err(AppError::Network)?;
        Ok(Self { http, base: server_url()? })
    }

    #[cfg(test)]
    pub fn at(base: &str) -> Self {
        Self { http: reqwest::Client::new(), base: base.trim_end_matches('/').to_string() }
    }

    async fn read(response: reqwest::Response) -> Result<Vec<u8>> {
        let status = response.status();
        let bytes = response.bytes().await?.to_vec();
        if status.is_success() {
            return Ok(bytes);
        }
        let body = serde_json::from_slice::<ErrorBody>(&bytes).unwrap_or(ErrorBody::new(ErrorCode::Unknown));
        Err(Fail::Api(body))
    }

    fn decode<R: DeserializeOwned>(bytes: &[u8]) -> Result<R> {
        serde_json::from_slice(bytes).map_err(|_| Fail::App(AppError::Validation(crate::t!("core.collective.errors.unexpected"))))
    }

    pub async fn signed_raw(&self, signer: &Signer<'_>, method: Method, path: &str, body: Vec<u8>, json: bool) -> Result<Vec<u8>> {
        let request = Request {
            method: method.as_str().into(),
            path: path.into(),
            id: signer.id.into(),
            protocol: PROTOCOL,
            app_version: crate::VERSION.into(),
            unix_seconds: chrono::Utc::now().timestamp(),
            nonce: hex::encode(super::random::<16>()),
            content_sha256: content_digest(&body),
        };
        let signed = request.sign(signer.key).map_err(|_| Fail::App(AppError::Internal(crate::t!("core.collective.errors.unexpected"))))?;
        let mut builder = self.http.request(method, format!("{}{path}", self.base));
        for (name, value) in signed.sent_headers() {
            builder = builder.header(name, value);
        }
        if json {
            builder = builder.header(reqwest::header::CONTENT_TYPE, "application/json");
        }
        Self::read(builder.body(body).send().await?).await
    }

    pub async fn signed<B: Serialize, R: DeserializeOwned>(&self, signer: &Signer<'_>, method: Method, path: &str, body: Option<&B>) -> Result<R> {
        let bytes = match body {
            Some(body) => serde_json::to_vec(body).map_err(|e| Fail::App(AppError::Internal(e.to_string())))?,
            None => Vec::new(),
        };
        let json = body.is_some();
        let answer = self.signed_raw(signer, method, path, bytes, json).await?;
        Self::decode(if answer.is_empty() { b"null" } else { &answer })
    }

    fn unsigned(&self, method: Method, path: &str) -> reqwest::RequestBuilder {
        self.http.request(method, format!("{}{path}", self.base)).header(collective_protocol::headers::PROTOCOL, PROTOCOL.to_string()).header(collective_protocol::headers::APP_VERSION, crate::VERSION).header(collective_protocol::headers::RULES, collective_protocol::rules::fingerprint())
    }

    pub async fn json<B: Serialize, R: DeserializeOwned>(&self, method: Method, path: &str, headers: &[(&str, &str)], body: Option<&B>) -> Result<R> {
        let mut builder = self.unsigned(method, path);
        for (name, value) in headers {
            builder = builder.header(*name, *value);
        }
        if let Some(body) = body {
            builder = builder.json(body);
        }
        let bytes = Self::read(builder.send().await?).await?;
        if bytes.is_empty() {
            return Self::decode(b"null");
        }
        Self::decode(&bytes)
    }

    pub async fn with_token_json<B: Serialize, R: DeserializeOwned>(&self, method: Method, path: &str, token: &str, body: &B) -> Result<R> {
        let bytes = Self::read(self.unsigned(method, path).bearer_auth(token).json(body).send().await?).await?;
        Self::decode(if bytes.is_empty() { b"null" } else { &bytes })
    }

    pub async fn with_token(&self, method: Method, path: &str, token: &str) -> Result<Vec<u8>> {
        Self::read(self.unsigned(method, path).bearer_auth(token).send().await?).await
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_maintenance_end_reads_as_today_tomorrow_or_a_date_in_the_users_language() {
        let at = |s: &str| chrono::NaiveDateTime::parse_from_str(s, "%Y-%m-%d %H:%M").unwrap();
        let now = at("2026-12-19 10:00");
        crate::i18n::within(crate::i18n::Lang::Tr, || {
            assert_eq!(super::when(at("2026-12-19 14:30"), now), "bugün 14:30");
            assert_eq!(super::when(at("2026-12-20 09:05"), now), "yarın 09:05");
            assert_eq!(super::when(at("2026-12-24 22:00"), now), "24 Aralık 22:00");
            assert_eq!(super::when(at("2027-01-02 08:00"), now), "2 Ocak 2027 08:00");
        });
        crate::i18n::within(crate::i18n::Lang::En, || {
            assert_eq!(super::when(at("2026-12-19 14:30"), now), "today at 2:30 PM");
            assert_eq!(super::when(at("2026-12-24 22:00"), now), "December 24 at 10:00 PM");
        });
    }

    #[test]
    fn a_release_build_only_talks_to_collective_over_tls() {
        assert!(super::acceptable("https://collective.example", true));
        assert!(!super::acceptable("http://collective.example", true));
        assert!(super::acceptable("http://127.0.0.1:7900", false));
        assert!(!super::acceptable("ftp://collective.example", false));
    }

    #[test]
    fn the_run_time_address_locks_over_the_built_in_default_and_release_needs_https() {
        use super::{pick, Address};
        let found = |url: &str| Address::Found(url.to_string());
        assert_eq!(pick(Some("https://kurum.example/collective/"), Some("https://collective.blackshard.example"), true, false), found("https://kurum.example/collective"));
        assert_eq!(pick(Some("  "), Some("https://collective.blackshard.example/"), true, false), found("https://collective.blackshard.example"));
        assert_eq!(pick(None, Some("http://collective.blackshard.example"), true, false), Address::Insecure);
        assert_eq!(pick(Some("http://kurum.example"), None, true, false), Address::Insecure);
        assert_eq!(pick(None, None, true, false), Address::Missing);
        assert_eq!(pick(None, None, false, true), found(super::DEBUG_URL));
        assert_eq!(pick(None, Some("http://127.0.0.1:7911"), false, true), found("http://127.0.0.1:7911"));
    }
}
