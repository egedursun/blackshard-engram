use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::time::Duration;

use rmcp::model::{CallToolRequestParams, CallToolResult, ContentBlock as Content, Tool};
use rmcp::service::{NotificationContext, RoleClient, RunningService};
use rmcp::transport::auth::{AuthClient, AuthError, AuthorizationManager, AuthorizationRequest, CredentialStore, OAuthState, StoredCredentials};
use rmcp::transport::streamable_http_client::{StreamableHttpClient, StreamableHttpClientTransportConfig, StreamableHttpClientWorker, StreamableHttpError, StreamableHttpPostResponse, StreamableHttpResponseLimits};
use rmcp::transport::{TokioChildProcess, WorkerTransport};
use rmcp::ServiceExt;
use tokio::sync::OnceCell;
use tokio_util::sync::CancellationToken;

use super::registry::{oauth_name, Secrets, ServerEntry, Transport};
use crate::user_data::UserData;

const STDIO_START: Duration = Duration::from_secs(crate::rules::LOCAL.remote_stdio_start_seconds as u64);
const HTTP_START: Duration = Duration::from_secs(crate::rules::LOCAL.remote_http_start_seconds as u64);
const CALL_TIMEOUT: Duration = Duration::from_secs(crate::rules::LOCAL.remote_call_seconds as u64);
const LOGIN_TIMEOUT: Duration = Duration::from_secs(crate::rules::LOCAL.remote_login_seconds as u64);

fn text_of(result: &CallToolResult) -> String {
    result.content.iter().filter_map(|c| c.as_text().map(|t| t.text.clone())).collect::<Vec<_>>().join("\n")
}

#[derive(Debug)]
struct NoResume;

impl rmcp::transport::common::client_side_sse::SseRetryPolicy for NoResume {
    fn retry(&self, _times: usize) -> Option<Duration> {
        None
    }
}

pub fn crypto() {
    static ONCE: std::sync::Once = std::sync::Once::new();
    ONCE.call_once(|| {
        let _ = rustls::crypto::ring::default_provider().install_default();
    });
}

#[derive(Default)]
pub struct Relist {
    inits: std::sync::atomic::AtomicU64,
    stale: std::sync::atomic::AtomicBool,
    gone: std::sync::atomic::AtomicBool,
    wake: tokio::sync::Notify,
    running: tokio::sync::Mutex<()>,
}

impl Relist {
    fn initialized(&self) {
        if self.inits.fetch_add(1, std::sync::atomic::Ordering::SeqCst) > 0 {
            self.mark();
        }
    }

    fn mark(&self) {
        self.stale.store(true, std::sync::atomic::Ordering::SeqCst);
        self.wake.notify_one();
    }

    fn end(&self) {
        self.gone.store(true, std::sync::atomic::Ordering::SeqCst);
        self.wake.notify_one();
    }

    pub async fn woken(&self) -> bool {
        self.wake.notified().await;
        !self.gone.load(std::sync::atomic::Ordering::SeqCst)
    }
}

#[derive(Clone, Default)]
pub struct Ear(Arc<Relist>);

impl rmcp::ClientHandler for Ear {
    async fn on_tool_list_changed(&self, _context: NotificationContext<RoleClient>) {
        self.0.mark();
    }
}

fn opens_session(message: &rmcp::model::ClientJsonRpcMessage) -> bool {
    matches!(message, rmcp::model::ClientJsonRpcMessage::Request(r) if matches!(r.request, rmcp::model::ClientRequest::InitializeRequest(_)))
}

#[derive(Clone)]
struct Stoppable<C> {
    inner: C,
    stop: CancellationToken,
    relist: Arc<Relist>,
}

impl<C: StreamableHttpClient + Sync> Stoppable<C> {
    async fn unless_stopped<T>(&self, work: impl std::future::Future<Output = Result<T, StreamableHttpError<C::Error>>>) -> Result<T, StreamableHttpError<C::Error>> {
        tokio::select! {
            _ = self.stop.cancelled() => Err(StreamableHttpError::TransportChannelClosed),
            done = work => done,
        }
    }

    fn bounded<S: futures_util::Stream + Send + 'static>(&self, stream: S) -> futures_util::stream::BoxStream<'static, S::Item> {
        use futures_util::StreamExt;
        stream.take_until(self.stop.clone().cancelled_owned()).boxed()
    }

    async fn posted(&self, opens: bool, work: impl std::future::Future<Output = Result<StreamableHttpPostResponse, StreamableHttpError<C::Error>>>) -> Result<StreamableHttpPostResponse, StreamableHttpError<C::Error>> {
        let answer = self.unless_stopped(work).await?;
        if opens {
            self.relist.initialized();
        }
        match answer {
            StreamableHttpPostResponse::Sse(stream, session) => Ok(StreamableHttpPostResponse::Sse(self.bounded(stream), session)),
            other => Ok(other),
        }
    }
}

impl<C: StreamableHttpClient + Sync> StreamableHttpClient for Stoppable<C> {
    type Error = C::Error;

    fn post_message(&self, uri: Arc<str>, message: rmcp::model::ClientJsonRpcMessage, session_id: Option<Arc<str>>, auth_header: Option<String>, custom_headers: HashMap<http::HeaderName, http::HeaderValue>) -> impl std::future::Future<Output = Result<StreamableHttpPostResponse, StreamableHttpError<Self::Error>>> + Send + '_ {
        self.posted(opens_session(&message), self.inner.post_message(uri, message, session_id, auth_header, custom_headers))
    }

    fn post_message_with_max_sse_event_size(&self, uri: Arc<str>, message: rmcp::model::ClientJsonRpcMessage, session_id: Option<Arc<str>>, auth_header: Option<String>, custom_headers: HashMap<http::HeaderName, http::HeaderValue>, max_sse_event_size: usize) -> impl std::future::Future<Output = Result<StreamableHttpPostResponse, StreamableHttpError<Self::Error>>> + Send + '_ {
        self.posted(opens_session(&message), self.inner.post_message_with_max_sse_event_size(uri, message, session_id, auth_header, custom_headers, max_sse_event_size))
    }

    fn post_message_with_response_limits(&self, uri: Arc<str>, message: rmcp::model::ClientJsonRpcMessage, session_id: Option<Arc<str>>, auth_header: Option<String>, custom_headers: HashMap<http::HeaderName, http::HeaderValue>, limits: StreamableHttpResponseLimits) -> impl std::future::Future<Output = Result<StreamableHttpPostResponse, StreamableHttpError<Self::Error>>> + Send + '_ {
        self.posted(opens_session(&message), self.inner.post_message_with_response_limits(uri, message, session_id, auth_header, custom_headers, limits))
    }

    fn delete_session(&self, uri: Arc<str>, session_id: Arc<str>, auth_header: Option<String>, custom_headers: HashMap<http::HeaderName, http::HeaderValue>) -> impl std::future::Future<Output = Result<(), StreamableHttpError<Self::Error>>> + Send + '_ {
        self.unless_stopped(self.inner.delete_session(uri, session_id, auth_header, custom_headers))
    }

    async fn get_stream(&self, uri: Arc<str>, session_id: Option<Arc<str>>, last_event_id: Option<String>, auth_header: Option<String>, custom_headers: HashMap<http::HeaderName, http::HeaderValue>) -> Result<futures_util::stream::BoxStream<'static, Result<sse_stream::Sse, sse_stream::Error>>, StreamableHttpError<Self::Error>> {
        self.unless_stopped(self.inner.get_stream(uri, session_id, last_event_id, auth_header, custom_headers)).await.map(|stream| self.bounded(stream))
    }

    async fn get_stream_with_max_sse_event_size(&self, uri: Arc<str>, session_id: Option<Arc<str>>, last_event_id: Option<String>, auth_header: Option<String>, custom_headers: HashMap<http::HeaderName, http::HeaderValue>, max_sse_event_size: usize) -> Result<futures_util::stream::BoxStream<'static, Result<sse_stream::Sse, sse_stream::Error>>, StreamableHttpError<Self::Error>> {
        self.unless_stopped(self.inner.get_stream_with_max_sse_event_size(uri, session_id, last_event_id, auth_header, custom_headers, max_sse_event_size)).await.map(|stream| self.bounded(stream))
    }
}

fn http_transport<C: StreamableHttpClient + Sync>(client: C, config: StreamableHttpClientTransportConfig, relist: &Arc<Relist>) -> WorkerTransport<StreamableHttpClientWorker<Stoppable<C>>> {
    let stop = CancellationToken::new();
    WorkerTransport::spawn_with_ct(StreamableHttpClientWorker::new(Stoppable { inner: client, stop: stop.clone(), relist: Arc::clone(relist) }, config), stop)
}

pub async fn refused(url: &str) -> bool {
    let Ok(parsed) = url::Url::parse(url) else { return false };
    let (Some(host), Some(port)) = (parsed.host_str(), parsed.port_or_known_default()) else { return false };
    let host = host.trim_start_matches('[').trim_end_matches(']');
    let Ok(found) = tokio::net::lookup_host((host, port)).await else { return false };
    let addrs: Vec<std::net::SocketAddr> = found.collect();
    if addrs.is_empty() || !addrs.iter().all(|a| a.ip().is_loopback()) {
        return false;
    }
    for addr in addrs {
        if !refuses(addr).await {
            return false;
        }
    }
    true
}

async fn refuses(addr: std::net::SocketAddr) -> bool {
    let socket = if addr.is_ipv4() { tokio::net::TcpSocket::new_v4() } else { tokio::net::TcpSocket::new_v6() };
    let Ok(socket) = socket else { return false };
    #[cfg(windows)]
    no_syn_retries(&socket);
    matches!(socket.connect(addr).await, Err(e) if e.kind() == std::io::ErrorKind::ConnectionRefused)
}

#[cfg(windows)]
fn no_syn_retries(socket: &tokio::net::TcpSocket) {
    use std::os::windows::io::AsRawSocket;
    use windows_sys::Win32::Networking::WinSock::{WSAIoctl, SIO_TCP_INITIAL_RTO, TCP_INITIAL_RTO_NO_SYN_RETRANSMISSIONS, TCP_INITIAL_RTO_PARAMETERS};
    let params = TCP_INITIAL_RTO_PARAMETERS { Rtt: u16::MAX, MaxSynRetransmissions: TCP_INITIAL_RTO_NO_SYN_RETRANSMISSIONS as u8 };
    let mut returned = 0u32;
    unsafe {
        WSAIoctl(socket.as_raw_socket() as usize, SIO_TCP_INITIAL_RTO, (&params as *const TCP_INITIAL_RTO_PARAMETERS).cast(), std::mem::size_of::<TCP_INITIAL_RTO_PARAMETERS>() as u32, std::ptr::null_mut(), 0, &mut returned, std::ptr::null_mut(), None);
    }
}

pub type SharedAuth = AuthClient<reqwest13::Client>;
pub type AuthSlot = Arc<tokio::sync::Mutex<Option<SharedAuth>>>;

pub struct Remote {
    client: RunningService<RoleClient, Ear>,
    closed: std::sync::atomic::AtomicBool,
    #[cfg_attr(not(test), allow(dead_code))]
    auth: Option<SharedAuth>,
    tools: std::sync::Mutex<Arc<Vec<Tool>>>,
    relist: Arc<Relist>,
    protocol: std::sync::Mutex<Option<u64>>,
    pid: Option<u32>,
    #[cfg_attr(not(test), allow(dead_code))]
    resumes: bool,
}

async fn protocol_of(client: &RunningService<RoleClient, Ear>, tools: &[Tool]) -> Result<Option<u64>, ()> {
    if !tools.iter().any(|t| t.name == super::hook::INFO) {
        return Ok(None);
    }
    let params: CallToolRequestParams = serde_json::from_value(serde_json::json!({ "name": super::hook::INFO, "arguments": { "protocol": super::hook::PROTOCOL } })).map_err(|_| ())?;
    let answer = tokio::time::timeout(HTTP_START, client.peer().call_tool(params)).await.map_err(|_| ())?.map_err(|_| ())?;
    if answer.is_error == Some(true) {
        return Err(());
    }
    let text: String = answer.content.iter().filter_map(|c| c.as_text().map(|t| t.text.clone())).collect();
    let Some(value) = serde_json::from_str::<serde_json::Value>(text.trim()).ok().or(answer.structured_content) else { return Ok(None) };
    Ok(value.get("protocol").and_then(|p| p.as_u64().or_else(|| p.as_f64().map(|f| f.trunc() as u64)).or_else(|| p.as_str().and_then(|s| s.split('.').next()).and_then(|m| m.trim().parse().ok()))))
}

#[derive(Debug, Clone)]
pub struct Miss {
    pub sent: bool,
    pub text: String,
}

#[derive(Debug, Clone)]
pub enum Failure {
    NeedsAuth,
    AuthUnreadable,
    Failed(String),
}

impl Remote {
    pub fn is_command(&self) -> bool {
        self.pid.is_some()
    }

    #[cfg(test)]
    pub fn auth(&self) -> Option<SharedAuth> {
        self.auth.clone()
    }

    pub fn protocol(&self) -> Option<u64> {
        *self.protocol.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    pub async fn check_protocol(&self) -> bool {
        let Ok(found) = protocol_of(&self.client, &self.tools()).await else { return false };
        *self.protocol.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = found;
        true
    }

    #[cfg(test)]
    pub fn pid(&self) -> Option<u32> {
        self.pid
    }

    #[cfg(test)]
    pub fn resumes(&self) -> bool {
        self.resumes
    }

    fn made(client: RunningService<RoleClient, Ear>, tools: Vec<Tool>, auth: Option<SharedAuth>, pid: Option<u32>, resumes: bool) -> Remote {
        let relist = Arc::clone(&client.service().0);
        Remote { client, closed: Default::default(), auth, tools: std::sync::Mutex::new(Arc::new(tools)), relist, protocol: Default::default(), pid, resumes }
    }

    pub fn tools(&self) -> Arc<Vec<Tool>> {
        Arc::clone(&self.tools.lock().unwrap_or_else(std::sync::PoisonError::into_inner))
    }

    pub fn relisting(&self) -> Arc<Relist> {
        Arc::clone(&self.relist)
    }

    pub async fn relist(&self) -> bool {
        let _running = self.relist.running.lock().await;
        if !self.relist.stale.swap(false, std::sync::atomic::Ordering::SeqCst) {
            return false;
        }
        match tokio::time::timeout(HTTP_START, self.client.list_all_tools()).await {
            Ok(Ok(tools)) => {
                *self.tools.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = Arc::new(tools);
                true
            }
            _ => {
                self.relist.stale.store(true, std::sync::atomic::Ordering::SeqCst);
                false
            }
        }
    }

    pub fn alive(&self) -> bool {
        !self.client.is_closed() && !self.closed.load(std::sync::atomic::Ordering::SeqCst)
    }

    fn seen<T>(&self, answer: Result<T, rmcp::ServiceError>) -> Result<T, rmcp::ServiceError> {
        if self.is_command() && matches!(answer, Err(rmcp::ServiceError::TransportClosed)) {
            self.closed.store(true, std::sync::atomic::Ordering::SeqCst);
        }
        answer
    }

    fn params(name: &str, arguments: serde_json::Value, meta: Option<serde_json::Map<String, serde_json::Value>>) -> Result<CallToolRequestParams, Box<CallToolResult>> {
        let mut body = serde_json::json!({ "name": name, "arguments": if arguments.is_object() { arguments } else { serde_json::json!({}) } });
        if let Some(meta) = meta {
            body["_meta"] = serde_json::Value::Object(meta);
        }
        serde_json::from_value(body).map_err(|e| Box::new(CallToolResult::error(vec![Content::text(format!("Invalid arguments: {e}"))])))
    }

    pub async fn call_hook(&self, name: &str, arguments: serde_json::Value) -> Result<CallToolResult, Miss> {
        let params = Self::params(name, arguments, None).map_err(|e| Miss { sent: false, text: text_of(&e) })?;
        if self.client.is_closed() {
            return Err(Miss { sent: false, text: rmcp::ServiceError::TransportClosed.to_string() });
        }
        self.seen(self.client.peer().call_tool(params).await).map_err(|e| Miss { sent: !matches!(e, rmcp::ServiceError::TransportSend(_)), text: e.to_string() })
    }

    pub async fn call_waiting(&self, name: &str, arguments: serde_json::Value) -> Result<CallToolResult, String> {
        self.call_hook(name, arguments).await.map_err(|m| m.text)
    }

    pub async fn try_call(&self, name: &str, arguments: serde_json::Value) -> Result<CallToolResult, String> {
        match tokio::time::timeout(CALL_TIMEOUT, self.call_waiting(name, arguments)).await {
            Ok(answer) => answer,
            Err(_) => Err("timed out".into()),
        }
    }

    pub async fn call_with(&self, name: &str, arguments: serde_json::Value, meta: Option<serde_json::Map<String, serde_json::Value>>) -> CallToolResult {
        let params = match Self::params(name, arguments, meta) {
            Ok(p) => p,
            Err(e) => return *e,
        };
        match tokio::time::timeout(CALL_TIMEOUT, self.client.peer().call_tool(params)).await.map(|answer| self.seen(answer)) {
            Ok(Ok(result)) => result,
            Ok(Err(e)) => CallToolResult::error(vec![Content::text(format!("The tool failed: {e}"))]),
            Err(_) => CallToolResult::error(vec![Content::text("The tool did not answer within two minutes.")]),
        }
    }
}

impl Drop for Remote {
    fn drop(&mut self) {
        self.relist.end();
        if let Some(pid) = self.pid {
            crate::procs::unregister(pid);
        }
    }
}

pub struct VaultStore {
    data: Arc<UserData>,
    name: String,
}

impl VaultStore {
    pub fn new(data: Arc<UserData>, id: &str) -> Self {
        Self { data, name: oauth_name(id) }
    }
}

fn credentials_readable(data: &UserData, id: &str) -> bool {
    let Ok(conn) = data.conn() else { return true };
    match data.vault.get(&conn, &oauth_name(id)) {
        Ok(Some(raw)) => serde_json::from_str::<StoredCredentials>(&raw).is_ok(),
        Ok(None) => true,
        Err(_) => false,
    }
}

#[async_trait::async_trait]
impl CredentialStore for VaultStore {
    async fn load(&self) -> Result<Option<StoredCredentials>, AuthError> {
        let conn = self.data.conn().map_err(|e| AuthError::CredentialStoreError(e.to_string()))?;
        let raw = self.data.vault.get(&conn, &self.name).map_err(|e| AuthError::CredentialStoreError(e.to_string()))?;
        Ok(raw.and_then(|r| serde_json::from_str(&r).ok()))
    }

    async fn save(&self, credentials: StoredCredentials) -> Result<(), AuthError> {
        let text = zeroize::Zeroizing::new(serde_json::to_string(&credentials).map_err(|e| AuthError::CredentialStoreError(e.to_string()))?);
        let conn = self.data.conn().map_err(|e| AuthError::CredentialStoreError(e.to_string()))?;
        self.data.vault.put(&conn, &self.name, &text).map_err(|e| AuthError::CredentialStoreError(e.to_string()))
    }

    async fn clear(&self) -> Result<(), AuthError> {
        let conn = self.data.conn().map_err(|e| AuthError::CredentialStoreError(e.to_string()))?;
        crate::vault::Vault::remove(&conn, &self.name).map_err(|e| AuthError::CredentialStoreError(e.to_string()))
    }
}

static LOGIN_PATH: OnceCell<Option<std::ffi::OsString>> = OnceCell::const_new();

async fn search_path() -> Option<std::ffi::OsString> {
    LOGIN_PATH
        .get_or_init(|| async {
            let inherited = std::env::var_os("PATH");
            if cfg!(windows) {
                return inherited;
            }
            let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
            let mut command = tokio::process::Command::new(shell);
            command.args(["-lc", "printf %s \"$PATH\""]).stdin(Stdio::null()).stderr(Stdio::null()).kill_on_drop(true);
            let login = tokio::time::timeout(Duration::from_secs(crate::rules::LOCAL.login_shell_seconds as u64), command.output()).await.ok().and_then(|o| o.ok()).map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string()).filter(|p| !p.is_empty());
            let mut dirs: Vec<PathBuf> = login.map(|p| std::env::split_paths(&p).collect()).unwrap_or_default();
            if let Some(p) = &inherited {
                dirs.extend(std::env::split_paths(p));
            }
            if let Some(home) = crate::chat::engine::home() {
                for sub in [".local/bin", ".cargo/bin", ".bun/bin", ".volta/bin", ".deno/bin", ".npm-global/bin"] {
                    dirs.push(home.join(sub));
                }
            }
            for dir in ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"] {
                dirs.push(PathBuf::from(dir));
            }
            let mut unique: Vec<PathBuf> = Vec::new();
            for d in dirs {
                if !unique.contains(&d) {
                    unique.push(d);
                }
            }
            std::env::join_paths(unique).ok()
        })
        .await
        .clone()
}

fn resolve_command(command: &str, path: Option<&std::ffi::OsStr>) -> Option<PathBuf> {
    let direct = Path::new(command);
    if direct.components().count() > 1 || direct.is_absolute() {
        return direct.is_file().then(|| direct.to_path_buf());
    }
    let exts: Vec<String> = if cfg!(windows) {
        let mut list = vec![String::new()];
        list.extend(std::env::var("PATHEXT").unwrap_or_else(|_| ".EXE;.CMD;.BAT;.COM".into()).split(';').map(|e| e.to_ascii_lowercase()));
        list
    } else {
        vec![String::new()]
    };
    for dir in std::env::split_paths(path?) {
        for ext in &exts {
            let candidate = dir.join(format!("{command}{ext}"));
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

const KEPT_ENV: &[&str] = &[
    "PATH", "HOME", "USER", "LOGNAME", "SHELL", "LANG", "LANGUAGE", "TZ", "TMPDIR", "TMP", "TEMP",
    "USERPROFILE", "HOMEDRIVE", "HOMEPATH", "USERNAME", "APPDATA", "LOCALAPPDATA", "PROGRAMDATA", "SYSTEMROOT", "SYSTEMDRIVE", "WINDIR", "COMSPEC", "PATHEXT",
    "PROGRAMFILES", "PROGRAMFILES(X86)", "COMMONPROGRAMFILES", "PROCESSOR_ARCHITECTURE", "NUMBER_OF_PROCESSORS",
];

fn kept_env(key: &str) -> bool {
    let upper = key.to_ascii_uppercase();
    KEPT_ENV.contains(&upper.as_str()) || upper.starts_with("LC_")
}

fn base_env() -> Vec<(std::ffi::OsString, std::ffi::OsString)> {
    std::env::vars_os().filter(|(k, _)| k.to_str().is_some_and(kept_env)).collect()
}

fn tail(log: &Path) -> String {
    let text = std::fs::read_to_string(log).unwrap_or_default();
    let lines: Vec<&str> = text.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
    lines[lines.len().saturating_sub(4)..].join("\n").chars().take(600).collect()
}

async fn connect_stdio(command: &str, args: &[String], cwd: Option<&str>, secrets: &Secrets, log: &Path) -> Result<Remote, Failure> {
    let path = search_path().await;
    let exe = resolve_command(command, path.as_deref()).ok_or_else(|| Failure::Failed(crate::t!("core.remote.command_missing", command = command)))?;
    let mut cmd = tokio::process::Command::new(&exe);
    cmd.args(args).stdin(Stdio::piped()).stdout(Stdio::piped()).env_clear().envs(base_env());
    if let Some(p) = &path {
        cmd.env("PATH", p);
    }
    for (key, value) in &secrets.env {
        cmd.env(key, value);
    }
    match cwd {
        Some(dir) => {
            cmd.current_dir(dir);
        }
        None => {
            if let Some(home) = crate::chat::engine::home() {
                cmd.current_dir(home);
            }
        }
    }
    let mut wrap = process_wrap::tokio::CommandWrap::from(cmd);
    #[cfg(unix)]
    wrap.wrap(process_wrap::tokio::ProcessGroup::leader());
    #[cfg(windows)]
    {
        wrap.wrap(process_wrap::tokio::CreationFlags(0x0800_0000));
        wrap.wrap(process_wrap::tokio::JobObject);
    }
    wrap.wrap(process_wrap::tokio::KillOnDrop);
    if let Some(parent) = log.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let log_file = std::fs::File::create(log).map_err(|e| Failure::Failed(e.to_string()))?;
    let (transport, _) = TokioChildProcess::builder(wrap).stderr(Stdio::from(log_file)).spawn().map_err(|e| Failure::Failed(crate::t!("core.remote.spawn_failed", error = e)))?;
    let pid = transport.id();
    if let Some(pid) = pid {
        crate::procs::register(pid);
    }
    let started = tokio::time::timeout(STDIO_START, async {
        let client = Ear::default().serve(transport).await.map_err(|e| e.to_string())?;
        let tools = client.list_all_tools().await.map_err(|e| e.to_string())?;
        Ok::<_, String>((client, tools))
    })
    .await;
    match started {
        Ok(Ok((client, tools))) => Ok(Remote::made(client, tools, None, pid, true)),
        Ok(Err(e)) => {
            if let Some(pid) = pid {
                crate::procs::unregister(pid);
            }
            let detail = tail(log);
            Err(Failure::Failed(if detail.is_empty() { crate::t!("core.remote.closed_before_handshake", error = e) } else { crate::t!("core.remote.start_failed", detail = detail) }))
        }
        Err(_) => {
            if let Some(pid) = pid {
                crate::procs::unregister(pid);
            }
            Err(Failure::Failed(crate::t!("core.remote.start_timeout")))
        }
    }
}

fn http_config(url: &str, secrets: &Secrets) -> Result<StreamableHttpClientTransportConfig, Failure> {
    let mut config = StreamableHttpClientTransportConfig::with_uri(url.to_string());
    let mut headers = HashMap::new();
    for (key, value) in &secrets.headers {
        let name = http::HeaderName::from_bytes(key.as_bytes()).map_err(|_| Failure::Failed(crate::t!("core.remote.header_invalid", key = key)))?;
        let value = http::HeaderValue::from_str(value).map_err(|_| Failure::Failed(crate::t!("core.remote.header_value_invalid", key = key)))?;
        headers.insert(name, value);
    }
    config.custom_headers = headers;
    Ok(config)
}

fn answered(lower: &str, code: u16, reason: &str) -> bool {
    lower.contains(&format!("http {code}")) || lower.contains(&format!("{code} {reason}"))
}

fn http_failure(url: &str, error: &str, headers: bool) -> Failure {
    let lower = error.to_lowercase();
    if lower.contains("auth required") || lower.contains("authorization required") || lower.contains("insufficient scope") {
        return Failure::NeedsAuth;
    }
    if answered(&lower, 401, "unauthorized") {
        return if headers { Failure::Failed(crate::t!("core.remote.header_refused")) } else { Failure::NeedsAuth };
    }
    if url.trim_end_matches('/').ends_with("/sse") {
        return Failure::Failed(crate::t!("core.remote.legacy_sse"));
    }
    if answered(&lower, 403, "forbidden") {
        return Failure::Failed(crate::t!("core.remote.forbidden"));
    }
    if answered(&lower, 404, "not found") {
        return Failure::Failed(crate::t!("core.remote.not_found"));
    }
    if lower.contains("dns") || lower.contains("connect") || lower.contains("error sending request") {
        return Failure::Failed(crate::t!("core.remote.unreachable"));
    }
    Failure::Failed(crate::t!("core.remote.connect_failed", error = error.chars().take(300).collect::<String>()))
}

async fn finish_http<T>(transport: T, ear: Ear, url: &str, resumes: bool, auth: Option<SharedAuth>, headers: bool) -> Result<Remote, Failure>
where
    T: rmcp::transport::Transport<RoleClient> + Send + 'static,
{
    let started = tokio::time::timeout(HTTP_START, async {
        let client = ear.serve(transport).await.map_err(|e| format!("{e:?} {e}"))?;
        let tools = client.list_all_tools().await.map_err(|e| format!("{e:?} {e}"))?;
        Ok::<_, String>((client, tools))
    })
    .await;
    match started {
        Ok(Ok((client, tools))) => Ok(Remote::made(client, tools, auth, None, resumes)),
        Ok(Err(e)) => Err(http_failure(url, &e, headers)),
        Err(_) => Err(Failure::Failed(crate::t!("core.remote.handshake_timeout"))),
    }
}

async fn oauth_manager(url: &str, store: VaultStore) -> Option<AuthorizationManager> {
    tokio::time::timeout(HTTP_START, async {
        let mut manager = AuthorizationManager::new(url).await.ok()?;
        manager.set_credential_store(store);
        manager.initialize_from_store().await.ok().filter(|ok| *ok)?;
        Some(manager)
    })
    .await
    .ok()
    .flatten()
}

pub async fn connect(entry: &ServerEntry, secrets: &Secrets, data: Option<Arc<UserData>>, log: &Path, shared: Option<AuthSlot>) -> Result<Remote, Failure> {
    connect_as(entry, secrets, data, log, true, shared).await
}

pub async fn connect_hooks(entry: &ServerEntry, secrets: &Secrets, data: Option<Arc<UserData>>, log: &Path, shared: Option<AuthSlot>) -> Result<Remote, Failure> {
    connect_as(entry, secrets, data, log, false, shared).await
}

async fn connect_as(entry: &ServerEntry, secrets: &Secrets, data: Option<Arc<UserData>>, log: &Path, resumes: bool, shared: Option<AuthSlot>) -> Result<Remote, Failure> {
    crypto();
    match &entry.transport {
        Transport::Builtin => Err(Failure::Failed(crate::t!("core.remote.builtin"))),
        Transport::Stdio { command, args, cwd } => connect_stdio(command, args, cwd.as_deref(), secrets, log).await,
        Transport::Http { url } => {
            let mut config = http_config(url, secrets)?;
            if !resumes {
                config.retry_config = Arc::new(NoResume);
            }
            let has_oauth = data.as_ref().map(|d| super::registry::has_oauth(d, &entry.id)).unwrap_or(false);
            if let (true, Some(data)) = (has_oauth, data) {
                if !credentials_readable(&data, &entry.id) {
                    return Err(Failure::AuthUnreadable);
                }
                let client = match shared {
                    Some(slot) => {
                        let mut held = slot.lock().await;
                        match held.as_ref() {
                            Some(client) => client.clone(),
                            None => {
                                let Some(manager) = oauth_manager(url, VaultStore::new(data, &entry.id)).await else { return Err(Failure::NeedsAuth) };
                                let client = AuthClient::new(reqwest13::Client::new(), manager);
                                *held = Some(client.clone());
                                client
                            }
                        }
                    }
                    None => match oauth_manager(url, VaultStore::new(data, &entry.id)).await {
                        Some(manager) => AuthClient::new(reqwest13::Client::new(), manager),
                        None => return Err(Failure::NeedsAuth),
                    },
                };
                let ear = Ear::default();
                return finish_http(http_transport(client.clone(), config, &ear.0), ear, url, resumes, Some(client), false).await;
            }
            let ear = Ear::default();
            finish_http(http_transport(reqwest13::Client::new(), config, &ear.0), ear, url, resumes, None, !secrets.headers.is_empty()).await
        }
    }
}

const DONE_PAGE: &str = "<!doctype html><html lang=\"{lang}\"><head><meta charset=\"utf-8\"><title>BlackShard</title><style>body{margin:0;height:100vh;display:grid;place-items:center;background:#0b0b12;color:#e8e6f3;font:15px/1.6 -apple-system,Segoe UI,sans-serif}main{text-align:center;max-width:360px;padding:24px}h1{font-size:18px;margin:0 0 6px}p{margin:0;color:#a6a3b8}</style></head><body><main><h1>{title}</h1><p>{body}</p></main></body></html>";

fn escape(text: &str) -> String {
    text.chars().take(500).fold(String::new(), |mut out, c| {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            c => out.push(c),
        }
        out
    })
}

fn page(title: &str, body: &str) -> axum::response::Html<String> {
    axum::response::Html(DONE_PAGE.replace("{lang}", crate::i18n::current().code()).replace("{title}", &escape(title)).replace("{body}", &escape(body)))
}

pub struct LoginStart {
    pub url: String,
    pub done: tokio::task::JoinHandle<Result<(), String>>,
}

pub async fn login(url: &str, data: Arc<UserData>, id: &str, cancel: CancellationToken) -> Result<LoginStart, String> {
    crypto();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.map_err(|e| e.to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let redirect = format!("http://127.0.0.1:{port}/callback");
    let (state, auth_url) = tokio::time::timeout(HTTP_START, async {
        let mut manager = AuthorizationManager::new(url).await.map_err(|e| crate::t!("core.remote.oauth_metadata_failed", error = e))?;
        manager.set_credential_store(VaultStore::new(Arc::clone(&data), id));
        let mut state = OAuthState::Unauthorized(manager);
        state
            .start_authorization(AuthorizationRequest::new(redirect.clone()).with_client_name("BlackShard"))
            .await
            .map_err(|e| crate::t!("core.remote.login_start_failed", error = e))?;
        let auth_url = state.get_authorization_url().await.map_err(|e| crate::t!("core.remote.login_url_failed", error = e))?;
        Ok::<_, String>((state, auth_url))
    })
    .await
    .map_err(|_| crate::t!("core.remote.handshake_timeout"))??;
    let (tx, rx) = tokio::sync::oneshot::channel::<(String, String)>();
    let tx = Arc::new(std::sync::Mutex::new(Some(tx)));
    let stop = CancellationToken::new();
    let router = axum::Router::new().route(
        "/callback",
        axum::routing::get(move |axum::extract::Query(query): axum::extract::Query<HashMap<String, String>>| {
            let tx = Arc::clone(&tx);
            async move {
                match (query.get("code"), query.get("state")) {
                    (Some(code), Some(state)) => {
                        if let Some(sender) = tx.lock().ok().and_then(|mut s| s.take()) {
                            let _ = sender.send((code.clone(), state.clone()));
                        }
                        page(&crate::t!("core.remote.page_done_title"), &crate::t!("core.remote.page_done_body"))
                    }
                    _ => page(&crate::t!("core.remote.page_failed_title"), &query.get("error_description").or_else(|| query.get("error")).cloned().unwrap_or_else(|| crate::t!("core.remote.page_failed_body"))),
                }
            }
        }),
    );
    let server_stop = stop.clone();
    tokio::spawn(async move {
        let _ = axum::serve(listener, router).with_graceful_shutdown(async move { server_stop.cancelled().await }).await;
    });
    let done = tokio::spawn(async move {
        let outcome = tokio::select! {
            r = rx => r.map_err(|_| crate::t!("core.remote.login_interrupted")),
            _ = cancel.cancelled() => Err(crate::t!("core.remote.login_cancelled")),
            _ = tokio::time::sleep(LOGIN_TIMEOUT) => Err(crate::t!("core.remote.login_timeout")),
        };
        tokio::time::sleep(Duration::from_millis(crate::rules::LOCAL.remote_login_close_ms as u64)).await;
        stop.cancel();
        let (code, csrf) = outcome?;
        let mut state = state;
        tokio::time::timeout(HTTP_START, state.handle_callback(&code, &csrf))
            .await
            .map_err(|_| crate::t!("core.remote.handshake_timeout"))?
            .map_err(|e| crate::t!("core.remote.login_verify_failed", error = e))?;
        Ok(())
    });
    Ok(LoginStart { url: auth_url, done })
}

#[cfg(test)]
mod env_tests {
    #[test]
    fn a_command_server_gets_only_the_basic_environment() {
        for key in ["PATH", "HOME", "LANG", "LC_ALL", "TMPDIR", "SystemRoot", "Path", "USERPROFILE", "TEMP"] {
            assert!(super::kept_env(key), "{key}");
        }
        for key in ["OPENAI_API_KEY", "ANTHROPIC_API_KEY", "AWS_SECRET_ACCESS_KEY", "GITHUB_TOKEN", "BLACKSHARD_COLLECTIVE_URL", "SSH_AUTH_SOCK"] {
            assert!(!super::kept_env(key), "{key}");
        }
    }
}

#[cfg(test)]
mod failure_tests {
    use std::collections::BTreeMap;

    use axum::http::{header, StatusCode};
    use axum::response::IntoResponse;

    use super::{connect, Failure};
    use crate::tools::registry::{Secrets, ServerEntry};

    async fn answering(challenge: Option<&'static str>) -> String {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let app = axum::Router::new().fallback(move || async move {
            match challenge {
                Some(value) => (StatusCode::UNAUTHORIZED, [(header::WWW_AUTHENTICATE, value)], "").into_response(),
                None => (StatusCode::UNAUTHORIZED, "{}").into_response(),
            }
        });
        tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });
        format!("http://{addr}/mcp")
    }

    async fn tried(url: &str, with_header: bool) -> Failure {
        let dir = crate::testing::TempDir::new("remote-refused");
        let entry: ServerEntry = serde_json::from_value(serde_json::json!({ "id": "f".repeat(32), "name": "Oyun", "enabled": true, "transport": { "type": "http", "url": url } })).unwrap();
        let headers = if with_header { BTreeMap::from([("Authorization".to_string(), "Bearer yanlis".to_string())]) } else { BTreeMap::new() };
        match connect(&entry, &Secrets { env: BTreeMap::new(), headers }, None, &dir.join("remote.log"), None).await {
            Ok(_) => panic!("{url} was never meant to connect"),
            Err(failure) => failure,
        }
    }

    fn says(failure: &Failure, key: &str) -> bool {
        matches!(failure, Failure::Failed(text) if *text == crate::i18n::t(key))
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_real_plain_401_on_a_server_with_headers_says_the_header_was_refused_and_a_challenge_still_asks_to_sign_in() {
        let plain = answering(None).await;
        let refused = tried(&plain, true).await;
        assert!(says(&refused, "core.remote.header_refused"), "{refused:?}");
        assert!(matches!(tried(&plain, false).await, Failure::NeedsAuth), "without headers a 401 still means signing in");
        let challenged = answering(Some("Bearer realm=\"oyun\", resource_metadata=\"http://127.0.0.1:1/.well-known/oauth-protected-resource\"")).await;
        assert!(matches!(tried(&challenged, true).await, Failure::NeedsAuth), "a Bearer challenge is OAuth even with headers");
        assert!(matches!(tried(&challenged, false).await, Failure::NeedsAuth));
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_port_or_path_holding_401_is_never_taken_for_a_refused_header() {
        let closed = {
            let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            listener.local_addr().unwrap()
        };
        let unreachable = tried(&format!("http://{closed}/7401/mcp?port=7401"), true).await;
        assert!(says(&unreachable, "core.remote.unreachable"), "{unreachable:?}");
    }
}

#[cfg(test)]
mod refused_tests {
    #[tokio::test]
    async fn a_closed_loopback_port_is_refused_at_once_and_an_open_or_remote_one_is_not() {
        let open = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let open_at = open.local_addr().unwrap();
        loop {
            let closed_at = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap().local_addr().unwrap();
            let started = std::time::Instant::now();
            let refused = super::refused(&format!("http://{closed_at}/mcp")).await;
            let elapsed = started.elapsed();
            if !refused && tokio::net::TcpListener::bind(closed_at).await.is_err() {
                continue;
            }
            assert!(refused, "nothing listens there");
            assert!(elapsed < std::time::Duration::from_secs(1), "the refusal comes at once, without the system's SYN retries: {elapsed:?}");
            break;
        }
        assert!(!super::refused(&format!("http://{open_at}/mcp")).await, "a listening server is not refused");
        assert!(!super::refused("http://192.0.2.1:9/mcp").await, "only loopback addresses are probed");
        assert!(!super::refused("not a url").await);
    }
}
