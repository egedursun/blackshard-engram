use std::collections::{HashMap, HashSet, VecDeque};
use std::net::IpAddr;
use std::sync::atomic::{AtomicBool, AtomicI64, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use rusqlite::Connection;
use tokio::sync::mpsc::error::TrySendError;
use tokio::sync::mpsc::Sender;

use crate::db::now_ms;
use crate::log::{self, Field, Sink};
use crate::protocol::{BlackShardState, Body, ConnectionView, HookState, JobKind, JobView, ServerEnvelope, ServerEvent, Snapshot, WorldView};
use crate::rules::Rules;
use crate::store;
use crate::text::{text, Code};
use crate::vault::{digest, same, secret, Sealer, Vault};

pub fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

pub struct Db<'a> {
    guard: MutexGuard<'a, Connection>,
}

impl std::ops::Deref for Db<'_> {
    type Target = Connection;

    fn deref(&self) -> &Connection {
        &self.guard
    }
}

impl std::ops::DerefMut for Db<'_> {
    fn deref_mut(&mut self) -> &mut Connection {
        &mut self.guard
    }
}

impl Drop for Db<'_> {
    fn drop(&mut self) {
        order::left_db();
    }
}

pub mod order {
    #[cfg(test)]
    thread_local! {
        static DB_HELD: std::cell::Cell<u32> = const { std::cell::Cell::new(0) };
    }

    pub fn took_db() {
        #[cfg(test)]
        DB_HELD.with(|held| {
            assert_eq!(held.get(), 0, "the database lock is taken again on a thread that holds it");
            held.set(held.get() + 1);
        });
    }

    pub fn left_db() {
        #[cfg(test)]
        DB_HELD.with(|held| held.set(held.get().saturating_sub(1)));
    }

    pub fn took_stages() {
        #[cfg(test)]
        DB_HELD.with(|held| assert_eq!(held.get(), 0, "the stages lock is taken while the database lock is held"));
    }
}

pub use crate::offwork::{off_worker, spawn_off};

pub fn spawn_kept<F, A>(app: &Arc<App>, task: &'static str, work: F, after: A)
where
    F: std::future::Future<Output = ()> + Send + 'static,
    A: FnOnce(&Arc<App>) + Send + 'static,
{
    use futures_util::FutureExt;
    let app = Arc::clone(app);
    spawn_off(async move {
        if std::panic::AssertUnwindSafe(work).catch_unwind().await.is_err() {
            app.metrics.panicked(task);
            app.note("task_panicked", &[("task", Field::Word(task))]);
            after(&app);
        }
    });
}

struct Facts {
    row: Option<store::WorldRow>,
    keys: i64,
    alive: bool,
    state: BlackShardState,
}

struct Parts {
    calendar: crate::protocol::CalendarView,
    chores: crate::protocol::ChoresView,
    facts: Facts,
    connection: ConnectionView,
    jobs: Vec<store::JobRow>,
    chat: crate::protocol::ChatState,
    greenhouse: crate::protocol::GreenhouseView,
}

fn recover(conn: &Connection, rules: &Rules) -> rusqlite::Result<Vec<String>> {
    conn.execute_batch("BEGIN")?;
    let done = (|| {
        store::unbody_running(conn)?;
        let closed = store::close_world_jobs(conn)?;
        crate::messages::recover(conn)?;
        crate::activity::recover(conn, rules)?;
        Ok(closed)
    })();
    match done {
        Ok(closed) => conn.execute_batch("COMMIT").map(|_| closed),
        Err(e) => {
            let _ = conn.execute_batch("ROLLBACK");
            Err(e)
        }
    }
}

pub fn version_warning(theirs: Option<u64>, ours: u64) -> Option<Code> {
    theirs.filter(|p| *p != ours).map(|_| Code::HooksVersion)
}

pub fn origins_for(port: u16, dev_port: u16, dev: bool) -> Vec<String> {
    let mut ports = vec![port];
    if dev && dev_port != port {
        ports.push(dev_port);
    }
    ports
        .into_iter()
        .flat_map(|p| [format!("http://127.0.0.1:{p}"), format!("http://localhost:{p}")])
        .collect()
}

#[derive(Clone, Debug)]
pub struct Link {
    pub id: i64,
    pub name: String,
    pub base_url: String,
    pub token_hash: String,
    pub alive: bool,
    pub last_answer: Instant,
    pub linked: bool,
    pub seen: bool,
    pub warning: Option<Code>,
    pub their_protocol: Option<u64>,
    pub reach: crate::liveness::Reach,
}

#[derive(Clone, Debug)]
pub struct Pending {
    pub world_id: i64,
    pub key_row: i64,
    pub connection_id: i64,
    pub kind: JobKind,
    pub conversation_id: Option<i64>,
    pub fresh_conversation: bool,
    pub matched: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Session {
    pub world_id: i64,
    pub key_row: i64,
    pub connection_id: i64,
}

struct Screen {
    id: u64,
    session: String,
    tx: Sender<String>,
    visible: bool,
    behind: bool,
}

impl Screen {
    fn push(&mut self, line: &str) -> bool {
        if self.behind {
            return !self.tx.is_closed();
        }
        match self.tx.try_send(line.to_string()) {
            Ok(()) => true,
            Err(TrySendError::Full(_)) => {
                self.behind = true;
                true
            }
            Err(TrySendError::Closed(_)) => false,
        }
    }
}

#[derive(Default)]
struct Live {
    seq: u64,
    screens: Vec<Screen>,
    last_left: Option<Instant>,
}

pub type SendSeen = (Instant, Option<(i64, i64)>);

/// What `App::world_keyed` read for a world: the `facts_seq` it was read at, and the world's connection with whether a
/// key of it is valid (`None` for a world that is gone).
type Keyed = (u64, Option<(i64, bool)>);

pub struct App {
    pub rules: Rules,
    db: Mutex<Connection>,
    /// Bumped by the connection's update hook whenever a row of `worlds` or `world_keys` changes, so `keyed` knows
    /// when what it read is old.
    facts_seq: Arc<AtomicU64>,
    /// Per world, what `holding` needs from the database (the world's connection and whether a key is valid), with
    /// the `facts_seq` it was read at.
    keyed: Mutex<HashMap<i64, Keyed>>,
    db_path: Option<std::path::PathBuf>,
    pub sealer: Sealer,
    pub http: reqwest::Client,
    pub log: Arc<dyn Sink>,
    links: Mutex<HashMap<i64, Link>>,
    pending: Mutex<HashMap<String, Pending>>,
    sessions: Mutex<HashMap<String, Session>>,
    seen: Mutex<HashMap<String, Instant>>,
    ended: Mutex<HashMap<String, (Code, Instant)>>,
    live: Mutex<HashMap<i64, Live>>,
    locks: Mutex<HashMap<String, Arc<tokio::sync::Mutex<()>>>>,
    failures: Mutex<HashMap<IpAddr, VecDeque<Instant>>>,
    origins: Mutex<Vec<String>>,
    next_screen: AtomicU64,
    watching: AtomicBool,
    pub body: crate::body::Bodies,
    pub chats: crate::chat::Chats,
    pub data_dir: std::path::PathBuf,
    pub life_ids: Arc<AtomicI64>,
    pub clock_skew: AtomicI64,
    stopping: std::sync::atomic::AtomicBool,
    halt: tokio::sync::Notify,
    loops: Arc<std::sync::atomic::AtomicUsize>,
    pub life_clock_held: Mutex<Option<i64>>,
    #[cfg(test)]
    pub fail_ticks: Mutex<Option<(&'static str, usize)>>,
    #[cfg(test)]
    pub snapshot_gap: Mutex<Option<Box<dyn FnOnce() + Send>>>,
    /// The screen writer sends no line before this moment, as a loaded machine delays it.
    #[cfg(test)]
    pub screen_gap: Mutex<Option<Instant>>,
    pub sends: Mutex<HashMap<(i64, String), SendSeen>>,
    boot: String,
    pub profiles: crate::profile::Profiles,
    pub memory: crate::memory::Memory,
    pub wakes: crate::wake::Wakes,
    admin: String,
    reloaded: Mutex<Option<Instant>>,
    tls: AtomicBool,
    pub setup: crate::setup::SetupState,
    pub nowhere: crate::hooks::Nowhere,
    pub listeners: crate::hooks::Listeners,
    pub metrics: crate::metrics::Metrics,
    pub waiting: crate::waiting::Waiting,
    pub mirror: crate::mirror::Mirror,
    pub asking: crate::asking::Asking,
    pub games: crate::minigames::Games,
    /// The person's own body in the world, per world (presence.rs).
    pub presence: crate::presence::Presence,
    /// The wake turns running without the body yet (`mapping::defers_body`): a wake leaves the pastime going and
    /// takes the body only when it calls something that needs it (`claim_body`), so a wake that stays silent cuts
    /// nothing.
    deferred: Mutex<HashSet<String>>,
}

pub struct Looping(Arc<std::sync::atomic::AtomicUsize>);

impl Drop for Looping {
    fn drop(&mut self) {
        self.0.fetch_sub(1, std::sync::atomic::Ordering::SeqCst);
    }
}

impl App {
    pub fn looping(&self) -> Looping {
        self.loops.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        Looping(Arc::clone(&self.loops))
    }

    pub fn loops_running(&self) -> usize {
        self.loops.load(std::sync::atomic::Ordering::SeqCst)
    }

    pub fn stopping(&self) -> bool {
        self.stopping.load(std::sync::atomic::Ordering::SeqCst)
    }

    pub fn stop_background(&self) {
        self.stopping.store(true, std::sync::atomic::Ordering::SeqCst);
        self.halt.notify_waiters();
    }

    pub async fn settle_background(&self, wait: std::time::Duration) -> bool {
        let deadline = tokio::time::Instant::now() + wait;
        while self.loops_running() > 0 && tokio::time::Instant::now() < deadline {
            tokio::time::sleep(std::time::Duration::from_millis(crate::rules::LOOP_SETTLE_STEP_MS)).await;
        }
        self.loops_running() == 0
    }

    pub async fn rest_for(&self, wait: std::time::Duration) -> bool {
        let halted = self.halt.notified();
        tokio::pin!(halted);
        halted.as_mut().enable();
        if self.stopping() {
            return false;
        }
        tokio::select! {
            _ = tokio::time::sleep(wait) => !self.stopping(),
            _ = halted => false,
        }
    }
}

impl App {
    pub fn new(conn: Connection, vault: &dyn Vault, rules: Rules, log: Arc<dyn Sink>) -> Result<Arc<App>, String> {
        let now = Instant::now();
        // The house's layout and its walk grid (over a million cells, about half a second) are built on their own
        // thread, so the server listens and the desktop window opens without waiting for them; the first caller of
        // layout::house() waits for that build to finish.
        let _ = std::thread::Builder::new().name("engram-world-layout".into()).spawn(|| {
            crate::startup::span(crate::startup::Span::Layout, || {
                let _ = crate::layout::house();
                let _ = crate::anims::all();
            })
        });
        let db_path = conn.path().filter(|p| !p.is_empty()).map(std::path::PathBuf::from);
        let data_dir = conn
            .path()
            .filter(|p| !p.is_empty())
            .and_then(|p| std::path::Path::new(p).parent().map(std::path::Path::to_path_buf))
            .unwrap_or_else(|| std::env::temp_dir().join(format!("engram-world-{}", uuid::Uuid::new_v4().simple())));
        let sealed = store::any_sealed(&conn).map_err(|e| e.to_string())?;
        let master = crate::startup::span(crate::startup::Span::Vault, || vault.master_for(&data_dir, sealed.as_deref()))?;
        let sealer = Sealer::from_master(&master)?;
        let healthy = crate::startup::span(crate::startup::Span::DbCheck, || crate::db::checked(&conn));
        log::write(log.as_ref(), "database_checked", &[("ok", Field::Num(i64::from(healthy)))]);
        let closed = recover(&conn, &rules).map_err(|e| e.to_string())?;
        let admin = crate::setup::admin_secret(&data_dir).map(|t| digest(&t)).unwrap_or_else(|_| digest(&secret()));
        crate::activity::reindex_missing(&conn).map_err(|e| e.to_string())?;
        let life_ids = crate::activity::next_life_id(&conn).map_err(|e| e.to_string())?;
        let profiles = crate::profile::Profiles::default();
        profiles.fill(crate::profile::load(&conn).map_err(|e| e.to_string())?);
        let links = store::connections(&conn)
            .map_err(|e| e.to_string())?
            .into_iter()
            .map(|c| {
                (
                    c.id,
                    Link {
                        id: c.id,
                        name: c.name,
                        base_url: c.base_url,
                        token_hash: c.token_hash,
                        alive: true,
                        last_answer: now,
                        linked: c.linked,
                        seen: c.seen,
                        warning: version_warning(c.their_protocol, rules.hook_protocol),
                        their_protocol: c.their_protocol,
                        reach: crate::liveness::Reach::default(),
                    },
                )
            })
            .collect();
        if !closed.is_empty() {
            log::write(log.as_ref(), "jobs_closed_at_start", &[("count", Field::Num(closed.len() as i64))]);
        }
        let facts_seq = Arc::new(AtomicU64::new(0));
        let bumped = Arc::clone(&facts_seq);
        conn.update_hook(Some(move |_: rusqlite::hooks::Action, _: &str, table: &str, _: i64| {
            if table == "worlds" || table == "world_keys" {
                bumped.fetch_add(1, Ordering::SeqCst);
            }
        }));
        Ok(Arc::new(App {
            rules,
            db: Mutex::new(conn),
            facts_seq,
            keyed: Mutex::new(HashMap::new()),
            db_path,
            sealer,
            http: crate::blackshard::client(&rules),
            log,
            links: Mutex::new(links),
            pending: Mutex::new(HashMap::new()),
            sessions: Mutex::new(HashMap::new()),
            seen: Mutex::new(HashMap::new()),
            ended: Mutex::new(HashMap::new()),
            live: Mutex::new(HashMap::new()),
            locks: Mutex::new(HashMap::new()),
            failures: Mutex::new(HashMap::new()),
            origins: Mutex::new(Vec::new()),
            next_screen: AtomicU64::new(1),
            watching: AtomicBool::new(false),
            body: crate::body::Bodies::default(),
            chats: crate::chat::Chats::default(),
            data_dir,
            life_ids: Arc::new(AtomicI64::new(life_ids)),
            clock_skew: AtomicI64::new(0),
            stopping: std::sync::atomic::AtomicBool::new(false),
            halt: tokio::sync::Notify::new(),
            loops: Arc::new(std::sync::atomic::AtomicUsize::new(0)),
            life_clock_held: Mutex::new(None),
            #[cfg(test)]
            fail_ticks: Mutex::new(None),
            #[cfg(test)]
            snapshot_gap: Mutex::new(None),
            #[cfg(test)]
            screen_gap: Mutex::new(None),
            sends: Mutex::new(HashMap::new()),
            boot: secret(),
            profiles,
            memory: crate::memory::Memory::default(),
            wakes: crate::wake::Wakes::default(),
            admin,
            reloaded: Mutex::new(None),
            tls: AtomicBool::new(false),
            setup: crate::setup::SetupState::default(),
            nowhere: crate::hooks::Nowhere::default(),
            listeners: crate::hooks::Listeners::default(),
            metrics: crate::metrics::Metrics::default(),
            waiting: crate::waiting::Waiting::default(),
            mirror: crate::mirror::Mirror::default(),
            asking: crate::asking::Asking::default(),
            games: crate::minigames::Games::default(),
            presence: crate::presence::Presence::default(),
            deferred: Mutex::new(HashSet::new()),
        }))
    }

    pub fn tls(&self) -> bool {
        self.tls.load(Ordering::SeqCst)
    }

    pub fn waiting_approvals(&self, world_id: i64) -> Vec<crate::waiting::WaitingApproval> {
        self.waiting.of(world_id)
    }

    pub fn admin_hash(&self) -> &str {
        &self.admin
    }

    pub fn db(&self) -> Db<'_> {
        order::took_db();
        Db { guard: lock(&self.db) }
    }

    pub async fn blocking<T: Send + 'static>(self: &Arc<Self>, work: impl FnOnce(&Arc<App>) -> T + Send + 'static) -> T {
        let app = Arc::clone(self);
        match tokio::task::spawn_blocking(move || work(&app)).await {
            Ok(done) => done,
            Err(failed) if failed.is_panic() => std::panic::resume_unwind(failed.into_panic()),
            Err(_) => std::future::pending().await,
        }
    }

    pub async fn db_async<T: Send + 'static>(self: &Arc<Self>, work: impl FnOnce(&Connection) -> T + Send + 'static) -> T {
        self.blocking(move |app| work(&app.db())).await
    }

    pub fn note(&self, event: &'static str, fields: &[(&'static str, Field)]) {
        log::write(self.log.as_ref(), event, fields);
    }

    pub fn kept<T, E>(&self, site: &'static str, done: Result<T, E>) -> Option<T> {
        if done.is_err() {
            self.metrics.store_failed(site);
            self.note("store_failed", &[("site", Field::Word(site))]);
        }
        done.ok()
    }

    pub fn steady<T>(&self, task: &'static str, step: impl FnOnce() -> T) -> Option<T> {
        #[cfg(test)]
        let step = || {
            let failing = {
                let mut fail = lock(&self.fail_ticks);
                let hit = fail.as_mut().filter(|(t, n)| *t == task && *n > 0).map(|(_, n)| *n -= 1).is_some();
                hit
            };
            assert!(!failing, "a tick made to fail");
            step()
        };
        let done = std::panic::catch_unwind(std::panic::AssertUnwindSafe(step));
        if done.is_err() {
            self.metrics.panicked(task);
            self.note("task_panicked", &[("task", Field::Word(task))]);
        }
        done.ok()
    }

    pub fn add_connection(self: &Arc<Self>, name: &str, base_url: &str) -> Result<(i64, String), Code> {
        let token = secret();
        let hash = digest(&token);
        let id = store::add_connection(&self.db(), name, base_url.trim_end_matches('/'), &hash).map_err(|_| Code::Storage)?;
        lock(&self.links).insert(
            id,
            Link {
                id,
                name: name.to_string(),
                base_url: base_url.trim_end_matches('/').to_string(),
                token_hash: hash,
                alive: true,
                last_answer: Instant::now(),
                linked: false,
                seen: false,
                warning: None,
                their_protocol: None,
                reach: crate::liveness::Reach::default(),
            },
        );
        if self.watching.load(Ordering::SeqCst) {
            crate::liveness::watch(Arc::clone(self), id);
        }
        Ok((id, token))
    }

    pub fn links(&self) -> Vec<Link> {
        let mut all: Vec<Link> = lock(&self.links).values().cloned().collect();
        all.sort_by_key(|l| l.id);
        all
    }

    pub fn link(&self, id: i64) -> Option<Link> {
        lock(&self.links).get(&id).cloned()
    }

    #[cfg(test)]
    pub fn relink(&self, id: i64, base_url: &str) {
        if let Some(link) = lock(&self.links).get_mut(&id) {
            link.base_url = base_url.to_string();
        }
    }

    pub fn connection_for_token(self: &Arc<Self>, token: &str) -> Option<i64> {
        let presented = digest(token);
        let find = |app: &App| {
            let mut found = None;
            for link in lock(&app.links).values() {
                if same(&presented, &link.token_hash) {
                    found = Some(link.id);
                }
            }
            found
        };
        find(self).or_else(|| {
            self.reload_links();
            find(self)
        })
    }

    pub fn reload_links(self: &Arc<Self>) -> bool {
        {
            let mut last = lock(&self.reloaded);
            let gap = Duration::from_millis(self.rules.links_reload_ms);
            if last.is_some_and(|t| t.elapsed() < gap) {
                return false;
            }
            *last = Some(Instant::now());
        }
        let Ok(stored) = store::connections(&self.db()) else { return false };
        let mut added = Vec::new();
        let mut changed = Vec::new();
        {
            let mut links = lock(&self.links);
            links.retain(|id, _| stored.iter().any(|c| c.id == *id));
            for c in stored {
                match links.get_mut(&c.id) {
                    Some(link) => {
                        if link.token_hash != c.token_hash {
                            link.linked = c.linked;
                            link.seen = c.seen;
                            link.their_protocol = c.their_protocol;
                            link.warning = version_warning(c.their_protocol, self.rules.hook_protocol);
                        }
                        if (link.name.as_str(), link.base_url.as_str(), link.token_hash.as_str())
                            != (c.name.as_str(), c.base_url.as_str(), c.token_hash.as_str())
                        {
                            changed.push(c.id);
                        }
                        link.name = c.name;
                        link.base_url = c.base_url;
                        link.token_hash = c.token_hash;
                    }
                    None => {
                        added.push(c.id);
                        links.insert(
                            c.id,
                            Link {
                                id: c.id,
                                name: c.name,
                                base_url: c.base_url,
                                token_hash: c.token_hash,
                                alive: true,
                                last_answer: Instant::now(),
                                linked: c.linked,
                                seen: c.seen,
                                warning: version_warning(c.their_protocol, self.rules.hook_protocol),
                                their_protocol: c.their_protocol,
                                reach: crate::liveness::Reach::default(),
                            },
                        );
                    }
                }
            }
        }
        if self.watching.load(Ordering::SeqCst) {
            for id in &added {
                crate::liveness::watch(Arc::clone(self), *id);
            }
        }
        for id in &changed {
            self.broadcast_connection(*id);
        }
        if !added.is_empty() || !changed.is_empty() {
            self.note(
                "connections_reloaded",
                &[("added", Field::Num(added.len() as i64)), ("changed", Field::Num(changed.len() as i64))],
            );
        }
        true
    }

    pub fn start_watching(self: &Arc<Self>) {
        if self.watching.swap(true, Ordering::SeqCst) {
            return;
        }
        for link in self.links() {
            crate::liveness::watch(Arc::clone(self), link.id);
        }
    }

    pub fn set_origins(&self, port: u16) {
        self.set_origins_on(port, false);
    }

    pub fn set_origins_on(&self, port: u16, tls: bool) {
        let mut all = origins_for(port, self.rules.dev_screen_port, cfg!(debug_assertions));
        if tls {
            all = all.into_iter().map(|o| o.replacen("http://", "https://", 1)).collect();
        }
        self.tls.store(tls, Ordering::SeqCst);
        *lock(&self.origins) = all;
    }

    pub fn origin_fits(&self, origin: Option<&str>, host: Option<&str>) -> bool {
        if self.origin_allowed(origin) {
            return true;
        }
        match (origin, host) {
            (Some(origin), Some(host)) if self.tls.load(Ordering::SeqCst) => origin.trim_end_matches('/') == format!("https://{host}"),
            _ => false,
        }
    }

    pub fn host_fits(&self, host: Option<&str>) -> bool {
        let Some(host) = host.map(str::trim).filter(|h| !h.is_empty()) else {
            return true;
        };
        if self.tls.load(Ordering::SeqCst) {
            return true;
        }
        let origins = lock(&self.origins);
        let Some(port) = origins.first().and_then(|o| o.rsplit(':').next()).and_then(|p| p.parse::<u16>().ok()) else {
            return true;
        };
        let named = origins.iter().any(|o| o.strip_prefix("http://").is_some_and(|h| h.eq_ignore_ascii_case(host)));
        named || host.parse::<std::net::SocketAddr>().is_ok_and(|a| a.ip().is_loopback() && a.port() == port)
    }

    pub fn origin_allowed(&self, origin: Option<&str>) -> bool {
        match origin {
            None => true,
            Some(origin) => lock(&self.origins).iter().any(|o| o == origin.trim_end_matches('/')),
        }
    }

    pub fn limited(&self, ip: IpAddr) -> bool {
        let window = Duration::from_millis(self.rules.login_window_ms);
        let mut all = lock(&self.failures);
        all.retain(|_, seen| {
            while seen.front().is_some_and(|t| t.elapsed() >= window) {
                seen.pop_front();
            }
            !seen.is_empty()
        });
        all.get(&ip).is_some_and(|seen| seen.len() >= self.rules.login_failures)
    }

    pub fn failing_peers(&self) -> usize {
        lock(&self.failures).len()
    }

    pub fn failed(&self, ip: IpAddr) {
        lock(&self.failures).entry(ip).or_default().push_back(Instant::now());
    }

    pub fn new_session(&self, session: Session) -> String {
        let token = format!("{}.{}", self.boot, secret());
        self.prune_sessions();
        let mut sessions = lock(&self.sessions);
        let mut seen = lock(&self.seen);
        sessions.insert(token.clone(), session);
        seen.insert(token.clone(), Instant::now());
        token
    }

    pub fn prune_sessions(&self) -> usize {
        let idle = Duration::from_millis(self.rules.session_idle_ms);
        let mut sessions = lock(&self.sessions);
        let mut seen = lock(&self.seen);
        let gone: Vec<String> = seen.iter().filter(|(_, t)| t.elapsed() >= idle).map(|(k, _)| k.clone()).collect();
        for token in &gone {
            seen.remove(token);
            sessions.remove(token);
        }
        seen.retain(|token, _| sessions.contains_key(token));
        sessions.retain(|token, _| seen.contains_key(token));
        drop(seen);
        drop(sessions);
        self.remember_ended(&gone, Code::SessionExpired);
        gone.len()
    }

    pub fn session(&self, token: &str) -> Option<Session> {
        let idle = Duration::from_millis(self.rules.session_idle_ms);
        {
            let mut seen = lock(&self.seen);
            match seen.get_mut(token) {
                Some(at) if at.elapsed() < idle => *at = Instant::now(),
                Some(_) => {
                    seen.remove(token);
                    drop(seen);
                    lock(&self.sessions).remove(token);
                    self.remember_ended(&[token.to_string()], Code::SessionExpired);
                    self.note("session_expired", &[]);
                    return None;
                }
                None => return None,
            }
        }
        lock(&self.sessions).get(token).cloned()
    }

    pub fn lost_reason(&self, token: &str) -> Option<Code> {
        self.ended_reason(token)
            .or_else(|| token.split_once('.').filter(|(boot, _)| *boot != self.boot).map(|_| Code::SessionRestarted))
    }

    pub fn ended_reason(&self, token: &str) -> Option<Code> {
        let keep = Duration::from_millis(self.rules.ended_reason_ms);
        lock(&self.ended)
            .get(&digest(token))
            .filter(|(_, at)| at.elapsed() < keep)
            .map(|(code, _)| *code)
    }

    pub fn remember_ended(&self, tokens: &[String], reason: Code) {
        if tokens.is_empty() {
            return;
        }
        let keep = Duration::from_millis(self.rules.ended_reason_ms);
        let most = self.rules.ended_reasons_max;
        let now = Instant::now();
        let mut ended = lock(&self.ended);
        ended.retain(|_, (_, at)| at.elapsed() < keep);
        for token in tokens {
            ended.insert(digest(token), (reason, now));
        }
        while ended.len() > most {
            let Some(oldest) = ended.iter().min_by_key(|(_, (_, at))| *at).map(|(k, _)| k.clone()) else {
                break;
            };
            ended.remove(&oldest);
        }
    }

    pub fn session_count(&self) -> usize {
        lock(&self.sessions).len()
    }

    /// Moves the last use of a session (every session, with `None`) `by` into the past, as idle time a test does not
    /// have to sleep through.
    #[cfg(test)]
    pub fn age_sessions(&self, token: Option<&str>, by: Duration) {
        for (t, at) in lock(&self.seen).iter_mut() {
            if token.is_none_or(|token| token == t) {
                *at = at.checked_sub(by).expect("the clock reaches back that far");
            }
        }
    }

    pub fn end_session(&self, token: &str) -> Option<i64> {
        lock(&self.seen).remove(token);
        let session = lock(&self.sessions).remove(token)?;
        let mut live = lock(&self.live);
        if let Some(entry) = live.get_mut(&session.world_id) {
            let before = entry.screens.len();
            entry.screens.retain(|s| s.session != token);
            if before > 0 && entry.screens.is_empty() {
                entry.last_left = Some(Instant::now());
            }
        }
        drop(live);
        self.note("signed_out", &[("world", Field::Num(session.world_id))]);
        Some(session.world_id)
    }

    pub fn sessions_of_world(&self, world_id: i64) -> usize {
        lock(&self.sessions).values().filter(|s| s.world_id == world_id).count()
    }

    pub fn add_pending(&self, world_job: &str, pending: Pending) {
        lock(&self.pending).insert(world_job.to_string(), pending);
    }

    pub fn pending(&self, world_job: &str) -> Option<Pending> {
        lock(&self.pending).get(world_job).cloned()
    }

    pub fn pending_kind(&self, connection_id: i64, world_job: &str) -> Option<JobKind> {
        lock(&self.pending).get(world_job).filter(|p| p.connection_id == connection_id).map(|p| p.kind)
    }

    pub fn mark_matched(&self, world_job: &str) {
        if let Some(p) = lock(&self.pending).get_mut(world_job) {
            p.matched = true;
        }
    }

    pub fn take_pending(&self, world_job: &str) -> Option<Pending> {
        lock(&self.pending).remove(world_job)
    }

    pub fn repoint_pending(&self, key_row: i64, to: i64) -> Vec<(String, Pending)> {
        let mut all = lock(&self.pending);
        let mut moved = Vec::new();
        for (world_job, p) in all.iter_mut().filter(|(_, p)| p.key_row == key_row && p.world_id != to) {
            moved.push((world_job.clone(), p.clone()));
            p.world_id = to;
        }
        moved
    }

    pub fn event_lock(&self, event_id: &str) -> Arc<tokio::sync::Mutex<()>> {
        Arc::clone(lock(&self.locks).entry(event_id.to_string()).or_default())
    }

    pub fn forget_lock(&self, event_id: &str) {
        let mut all = lock(&self.locks);
        if all.get(event_id).is_some_and(|gate| Arc::strong_count(gate) == 1) {
            all.remove(event_id);
        }
    }

    pub fn lock_count(&self) -> usize {
        lock(&self.locks).len()
    }

    pub fn hook_state(link: &Link) -> HookState {
        match link.warning {
            Some(Code::HooksSetup | Code::HooksVersion) => HookState::Setup,
            Some(_) => HookState::Reconnect,
            None if link.linked => HookState::Linked,
            None => HookState::Unknown,
        }
    }

    pub fn blackshard_state(&self, link: &Link) -> BlackShardState {
        crate::liveness::state_at(&link.reach, link.warning, Duration::from_millis(self.rules.restart_grace_ms), Instant::now())
    }

    pub fn connection_view(&self, connection_id: i64) -> ConnectionView {
        match self.link(connection_id) {
            Some(link) => ConnectionView {
                connection_id,
                name: link.name.clone(),
                alive: link.alive,
                blackshard: self.blackshard_state(&link),
                hooks: Self::hook_state(&link),
                warning: link.warning.map(|code| self.warning_text(code, &link)),
                engram: self.engram_view(connection_id),
            },
            None => ConnectionView {
                connection_id,
                name: String::new(),
                alive: false,
                blackshard: BlackShardState::Unreachable,
                hooks: HookState::Unknown,
                warning: None,
                engram: None,
            },
        }
    }

    fn world_facts(&self, world_id: i64) -> Facts {
        let (row, keys) = {
            let db = self.db();
            (store::world(&db, world_id).ok().flatten(), store::valid_keys(&db, world_id).unwrap_or(0))
        };
        let link = row.as_ref().and_then(|r| self.link(r.connection_id));
        let alive = link.as_ref().is_some_and(|l| l.alive);
        let state = link.as_ref().map(|l| self.blackshard_state(l)).unwrap_or(BlackShardState::Unreachable);
        Facts { row, keys, alive, state }
    }

    fn world_view(&self, world_id: i64, facts: Facts, live: Option<&Live>) -> WorldView {
        let Facts { row, keys, alive, state } = facts;
        let Some(row) = row else {
            return WorldView {
                world_id,
                name: String::new(),
                open: false,
                reason: None,
                key_person: false,
            };
        };
        let grace = Duration::from_millis(self.rules.screen_grace_ms);
        let screened = live.is_some_and(|l| !l.screens.is_empty() || l.last_left.is_some_and(|t| t.elapsed() < grace));
        let reason = if !alive {
            Some(match state {
                BlackShardState::Locked => Code::WorldClosedLocked,
                BlackShardState::Restarting => Code::WorldClosedRestarting,
                _ => Code::WorldClosedUnreachable,
            })
        } else if keys == 0 {
            Some(Code::WorldClosedNoKey)
        } else if !screened {
            Some(Code::WorldClosedNoScreen)
        } else {
            None
        };
        WorldView {
            world_id,
            key_person: row.person_id.is_some(),
            name: row.name,
            open: reason.is_none(),
            reason: reason.map(text),
        }
    }

    pub fn world_state(&self, world_id: i64) -> WorldView {
        let facts = self.world_facts(world_id);
        let live = lock(&self.live);
        self.world_view(world_id, facts, live.get(&world_id))
    }

    pub fn is_open(&self, world_id: i64) -> bool {
        self.world_state(world_id).open
    }

    /// The world's connection and whether it has a valid key, read from the database only when a row of `worlds` or
    /// `world_keys` changed since the last read (or the life tick asked for a fresh read). A failed read is not kept.
    pub(crate) fn world_keyed(&self, world_id: i64) -> Option<(i64, bool)> {
        let seq = self.facts_seq.load(Ordering::SeqCst);
        if let Some((at, found)) = lock(&self.keyed).get(&world_id).copied() {
            if at == seq {
                return found;
            }
        }
        let read = {
            let db = self.db();
            store::world(&db, world_id).and_then(|row| match row {
                Some(row) => store::valid_keys(&db, world_id).map(|keys| Some((row.connection_id, keys > 0))),
                None => Ok(None),
            })
        };
        let found = read.ok()?;
        lock(&self.keyed).insert(world_id, (seq, found));
        found
    }

    /// Forgets what `world_keyed` read for the world, so its next call reads the database again (a change made by
    /// another process fires no update hook here).
    pub(crate) fn forget_keyed(&self, world_id: i64) {
        lock(&self.keyed).remove(&world_id);
    }

    fn snapshot_parts(&self, world_id: i64) -> Parts {
        let facts = self.world_facts(world_id);
        let connection_id = facts.row.as_ref().map(|w| w.connection_id).unwrap_or_default();
        let jobs = store::running_jobs(&self.db(), world_id).unwrap_or_default();
        Parts {
            calendar: self.calendar_of(world_id),
            chores: self.chores_of(world_id),
            connection: self.connection_view(connection_id),
            chat: self.chat_state(world_id),
            greenhouse: crate::greenhouse::load(&self.db(), world_id, self.chores_now()).unwrap_or_default().view(),
            facts,
            jobs,
        }
    }

    fn snapshot(&self, world_id: i64, parts: Parts, live: Option<&Live>, body: crate::body::View, life: crate::body::LifeView) -> ServerEvent {
        let (actors, items, approvals, docks) = body;
        let (needs, activity, hobby, garden, mops, drones, plaj, camp) = life;
        let Parts {
            calendar,
            chores,
            facts,
            connection,
            jobs,
            chat,
            greenhouse: stored,
        } = parts;
        let greenhouse = Some(garden.unwrap_or(stored));
        ServerEvent::Snapshot(Box::new(Snapshot {
            world: self.world_view(world_id, facts, live),
            connection,
            jobs: jobs
                .into_iter()
                .map(|j| JobView {
                    job_id: j.id,
                    kind: j.kind,
                    embodied: j.embodied,
                    title: j.title,
                    started_at: j.started_at,
                })
                .collect(),
            actors,
            items,
            approvals,
            questions: Some(self.asking.of(world_id)),
            docks,
            chat,
            limits: crate::protocol::Limits {
                attachments_max: self.rules.attachments_max,
                attachments_total_bytes: self.rules.attachments_total_bytes,
            },
            needs,
            activity: activity.map(Box::new),
            calendar,
            chores,
            greenhouse,
            hobby,
            mops,
            drones: Some(drones.unwrap_or_else(crate::body::drones::docked_view)),
            plaj,
            camp,
        }))
    }

    fn envelope(seq: u64, event: ServerEvent) -> String {
        serde_json::to_string(&ServerEnvelope {
            seq,
            server_time: now_ms(),
            event,
        })
        .unwrap_or_default()
    }

    pub fn emit(&self, world_id: i64, event: ServerEvent) {
        let mut live = lock(&self.live);
        let entry = live.entry(world_id).or_default();
        entry.seq += 1;
        let line = Self::envelope(entry.seq, event);
        entry.screens.retain_mut(|s| s.push(&line));
    }

    pub fn tell(&self, screen_id: u64, event: ServerEvent) {
        let live = lock(&self.live);
        for entry in live.values() {
            if let Some(screen) = entry.screens.iter().find(|s| s.id == screen_id) {
                let _ = screen.tx.try_send(Self::envelope(entry.seq, event.clone()));
            }
        }
    }

    pub fn emit_state(&self, world_id: i64) {
        let facts = self.world_facts(world_id);
        let mut live = lock(&self.live);
        let view = self.world_view(world_id, facts, live.get(&world_id));
        let entry = live.entry(world_id).or_default();
        entry.seq += 1;
        let line = Self::envelope(entry.seq, ServerEvent::WorldState(view));
        entry.screens.retain_mut(|s| s.push(&line));
    }

    pub fn announce_connection(&self, connection_id: i64) {
        let worlds = store::worlds_of(&self.db(), connection_id).unwrap_or_default();
        let view = self.connection_view(connection_id);
        for world in worlds {
            self.emit(world, ServerEvent::Connection(view.clone()));
        }
    }

    pub fn broadcast_connection(&self, connection_id: i64) {
        let worlds = store::worlds_of(&self.db(), connection_id).unwrap_or_default();
        let view = self.connection_view(connection_id);
        for world in worlds {
            self.emit(world, ServerEvent::Connection(view.clone()));
            self.emit_state(world);
        }
    }

    fn seq_of(&self, world_id: i64) -> u64 {
        lock(&self.live).get(&world_id).map_or(0, |e| e.seq)
    }

    fn read_parts(&self, world_id: i64) -> (u64, Parts) {
        let seen = self.seq_of(world_id);
        let parts = self.snapshot_parts(world_id);
        #[cfg(test)]
        {
            let gap = lock(&self.snapshot_gap).take();
            if let Some(gap) = gap {
                gap();
            }
        }
        (seen, parts)
    }

    pub fn attach(self: &Arc<Self>, token: &str, tx: Sender<String>) -> Option<u64> {
        let session = self.session(token)?;
        let world_id = session.world_id;
        self.life_ensure(world_id);
        self.mirror_world(world_id);
        let id = self.next_screen.fetch_add(1, Ordering::SeqCst);
        for tried in 1.. {
            let (seen, parts) = self.read_parts(world_id);
            let stages = self.body.guard();
            let body = crate::body::view_in(&stages, world_id);
            let life = crate::body::life_in(&stages, world_id);
            let mut live = lock(&self.live);
            let entry = live.entry(world_id).or_default();
            let moved = entry.seq != seen;
            if moved && tried < self.rules.snapshot_tries {
                continue;
            }
            entry.screens.push(Screen {
                id,
                session: token.to_string(),
                tx,
                visible: true,
                behind: moved,
            });
            entry.last_left = None;
            let line = Self::envelope(entry.seq, self.snapshot(world_id, parts, Some(entry), body, life));
            if let Some(screen) = entry.screens.last() {
                let _ = screen.tx.try_send(line);
            }
            break;
        }
        Some(id)
    }

    pub fn resend_snapshot(&self, screen_id: u64) {
        let found = lock(&self.live)
            .iter()
            .find(|(_, l)| l.screens.iter().any(|s| s.id == screen_id))
            .map(|(w, _)| *w);
        let Some(world_id) = found else { return };
        for tried in 1.. {
            let (seen, parts) = self.read_parts(world_id);
            let stages = self.body.guard();
            let mut live = lock(&self.live);
            let Some(entry) = live.get_mut(&world_id) else { return };
            let moved = entry.seq != seen;
            if moved && tried < self.rules.snapshot_tries {
                continue;
            }
            let line = Self::envelope(
                entry.seq,
                self.snapshot(
                    world_id,
                    parts,
                    Some(entry),
                    crate::body::view_in(&stages, world_id),
                    crate::body::life_in(&stages, world_id),
                ),
            );
            if let Some(screen) = entry.screens.iter_mut().find(|s| s.id == screen_id) {
                screen.behind = screen.tx.try_send(line).is_err() || moved;
            }
            return;
        }
    }

    pub fn catch_up(&self, screen_id: u64) -> bool {
        let behind = self.is_behind(screen_id);
        if behind {
            self.note("screen_caught_up", &[]);
            self.resend_snapshot(screen_id);
        }
        behind
    }

    pub fn is_behind(&self, screen_id: u64) -> bool {
        lock(&self.live).values().any(|e| e.screens.iter().any(|s| s.id == screen_id && s.behind))
    }

    pub fn detach(&self, screen_id: u64) -> Option<i64> {
        let mut live = lock(&self.live);
        let mut world = None;
        for (id, entry) in live.iter_mut() {
            let before = entry.screens.len();
            entry.screens.retain(|s| s.id != screen_id);
            if before != entry.screens.len() {
                world = Some(*id);
                if entry.screens.is_empty() {
                    entry.last_left = Some(Instant::now());
                }
            }
        }
        world
    }

    pub fn set_visible(&self, screen_id: u64, visible: bool) -> Option<i64> {
        let mut live = lock(&self.live);
        let mut world = None;
        for (id, entry) in live.iter_mut() {
            for screen in entry.screens.iter_mut().filter(|s| s.id == screen_id) {
                screen.visible = visible;
                world = Some(*id);
            }
        }
        world
    }

    pub fn screened_worlds(&self) -> Vec<i64> {
        lock(&self.live).keys().copied().collect()
    }

    pub fn watched_worlds(&self) -> Vec<i64> {
        let live = lock(&self.live);
        live.iter().filter(|(_, l)| !l.screens.is_empty()).map(|(w, _)| *w).collect()
    }

    pub fn screens(&self, world_id: i64) -> (usize, usize) {
        let live = lock(&self.live);
        live.get(&world_id)
            .map(|l| (l.screens.len(), l.screens.iter().filter(|s| s.visible).count()))
            .unwrap_or((0, 0))
    }

    pub fn rebind_key(&self, key_row: i64, to: i64) {
        let tokens: Vec<String> = {
            let mut sessions = lock(&self.sessions);
            sessions
                .iter_mut()
                .filter(|(_, s)| s.key_row == key_row && s.world_id != to)
                .map(|(t, s)| {
                    s.world_id = to;
                    t.clone()
                })
                .collect()
        };
        if tokens.is_empty() {
            return;
        }
        let (stages, mut live, parts, moved) = {
            let mut tried = 1;
            loop {
                let (seen, parts) = self.read_parts(to);
                let stages = self.body.guard();
                let live = lock(&self.live);
                let moved = live.get(&to).map_or(0, |e| e.seq) != seen;
                if !moved || tried >= self.rules.snapshot_tries {
                    break (stages, live, parts, moved);
                }
                drop(live);
                drop(stages);
                tried += 1;
            }
        };
        let body = crate::body::view_in(&stages, to);
        let life = crate::body::life_in(&stages, to);
        let mut moving = Vec::new();
        for (world, entry) in live.iter_mut().filter(|(w, _)| **w != to) {
            let before = entry.screens.len();
            let (go, stay): (Vec<Screen>, Vec<Screen>) = std::mem::take(&mut entry.screens).into_iter().partition(|s| tokens.contains(&s.session));
            entry.screens = stay;
            if before > 0 && entry.screens.is_empty() {
                entry.last_left = Some(Instant::now());
            }
            if !go.is_empty() {
                self.note("screen_moved", &[("from", Field::Num(*world)), ("to", Field::Num(to))]);
            }
            moving.extend(go);
        }
        let entry = live.entry(to).or_default();
        entry.screens.extend(moving);
        entry.last_left = None;
        let line = Self::envelope(entry.seq, self.snapshot(to, parts, Some(entry), body, life));
        for screen in entry.screens.iter_mut().filter(|s| tokens.contains(&s.session)) {
            screen.behind = screen.tx.try_send(line.clone()).is_err() || moved;
        }
    }

    pub fn end_key_sessions(&self, key_row: i64, reason: Code) -> Vec<i64> {
        let ended: Vec<(String, i64)> = {
            let mut sessions = lock(&self.sessions);
            let gone: Vec<(String, i64)> = sessions
                .iter()
                .filter(|(_, s)| s.key_row == key_row)
                .map(|(t, s)| (t.clone(), s.world_id))
                .collect();
            for (token, _) in &gone {
                sessions.remove(token);
            }
            gone
        };
        self.remember_ended(&ended.iter().map(|(t, _)| t.clone()).collect::<Vec<_>>(), reason);
        let mut worlds: Vec<i64> = ended.iter().map(|(_, w)| *w).collect();
        worlds.sort();
        worlds.dedup();
        let names: HashMap<i64, String> = {
            let db = self.db();
            worlds
                .iter()
                .filter_map(|w| store::world(&db, *w).ok().flatten().map(|r| (*w, r.name)))
                .collect()
        };
        let mut live = lock(&self.live);
        for world in &worlds {
            if let Some(entry) = live.get_mut(world) {
                entry.seq += 1;
                let view = WorldView {
                    world_id: *world,
                    name: names.get(world).cloned().unwrap_or_default(),
                    open: false,
                    reason: Some(text(reason)),
                    key_person: false,
                };
                let line = Self::envelope(entry.seq, ServerEvent::WorldState(view));
                let before = entry.screens.len();
                entry.screens.retain(|s| {
                    let leaving = ended.iter().any(|(t, _)| *t == s.session);
                    if leaving {
                        let _ = s.tx.try_send(line.clone());
                    }
                    !leaving
                });
                if before > 0 && entry.screens.is_empty() {
                    entry.last_left = Some(Instant::now());
                }
            }
        }
        worlds
    }

    pub fn invalidate_key(&self, key_row: i64) {
        self.invalidate_key_for(key_row, Code::KeyInvalidated);
    }

    pub fn invalidate_key_for(&self, key_row: i64, reason: Code) {
        let world = {
            let db = self.db();
            self.kept("key_invalidate", store::invalidate_key(&db, key_row));
            store::key(&db, key_row).ok().flatten().map(|k| k.world_id)
        };
        self.note("key_invalid", &[("key_row", Field::Num(key_row))]);
        self.end_key_sessions(key_row, reason);
        if let Some(world) = world {
            self.emit_state(world);
        }
    }

    pub fn hook_contact(&self, connection_id: i64, event: bool) {
        let changed = {
            let mut links = lock(&self.links);
            let Some(link) = links.get_mut(&connection_id) else { return };
            let was = (link.linked, link.warning);
            let first = !link.linked;
            link.linked = true;
            if event {
                link.warning = None;
            }
            if first {
                link.seen = true;
            }
            (was != (link.linked, link.warning), first)
        };
        if changed.1 {
            self.save_link(connection_id);
        }
        if changed.0 {
            self.broadcast_connection(connection_id);
        }
    }

    fn save_link(&self, connection_id: i64) {
        let Some(link) = self.link(connection_id) else { return };
        if store::save_link_state(&self.db(), connection_id, link.linked, link.seen, link.their_protocol).is_err() {
            self.note("link_unsaved", &[("connection", Field::Num(connection_id))]);
        }
    }

    pub fn mcp_seen(&self, connection_id: i64) {
        let first = {
            let mut links = lock(&self.links);
            let Some(link) = links.get_mut(&connection_id) else { return };
            let first = !link.seen;
            link.seen = true;
            first
        };
        if first {
            self.save_link(connection_id);
        }
    }

    fn warning_text(&self, code: Code, link: &Link) -> crate::text::Text {
        let mut t = text(code);
        if code == Code::HooksVersion {
            let theirs = link.their_protocol.map(|p| p.to_string()).unwrap_or_default();
            let ours = self.rules.hook_protocol.to_string();
            let values = [("theirs", theirs.as_str()), ("ours", ours.as_str())];
            t.tr = crate::text::fill(&t.tr, &values);
            t.en = crate::text::fill(&t.en, &values);
        }
        t
    }

    pub fn hook_version(&self, connection_id: i64, theirs: Option<u64>) {
        let changed = {
            let mut links = lock(&self.links);
            let Some(link) = links.get_mut(&connection_id) else { return };
            let was = (link.their_protocol, link.warning);
            link.their_protocol = theirs;
            match version_warning(theirs, self.rules.hook_protocol) {
                Some(code) => link.warning = Some(code),
                None if link.warning == Some(Code::HooksVersion) => link.warning = None,
                None => {}
            }
            was != (link.their_protocol, link.warning)
        };
        if changed {
            self.save_link(connection_id);
            self.note(
                "hook_version",
                &[("connection", Field::Num(connection_id)), ("theirs", Field::Num(theirs.unwrap_or(0) as i64))],
            );
            self.broadcast_connection(connection_id);
        }
    }

    pub fn missed_hooks(&self, connection_id: i64) {
        let changed = {
            let mut links = lock(&self.links);
            let Some(link) = links.get_mut(&connection_id) else { return };
            if link.warning == Some(Code::HooksVersion) {
                return;
            }
            let next = if link.linked { Code::HooksReconnect } else { Code::HooksSetup };
            let changed = link.warning != Some(next);
            link.warning = Some(next);
            changed
        };
        self.note("hooks_missed", &[("connection", Field::Num(connection_id))]);
        if changed {
            self.broadcast_connection(connection_id);
        }
    }

    pub fn answered(self: &Arc<Self>, connection_id: i64, status: u16) {
        let (revived, locked) = {
            let mut links = lock(&self.links);
            let Some(link) = links.get_mut(&connection_id) else { return };
            link.last_answer = Instant::now();
            link.reach.heard(status);
            let was = link.alive;
            link.alive = !link.reach.locked;
            (!was && link.alive, was && !link.alive)
        };
        if locked {
            self.note("blackshard_locked", &[("connection", Field::Num(connection_id))]);
            self.went_down(connection_id);
        }
        if revived {
            self.note("blackshard_back", &[("connection", Field::Num(connection_id))]);
            self.broadcast_connection(connection_id);
            self.mirror_connection(connection_id);
            let app = Arc::clone(self);
            spawn_off(async move {
                app.refresh_any(connection_id).await;
            });
        }
    }

    pub fn missed(&self, connection_id: i64) {
        if let Some(link) = lock(&self.links).get_mut(&connection_id) {
            link.reach.missed(Instant::now());
        }
    }

    pub fn blackshard_moved(&self, connection_id: i64, from: BlackShardState, to: BlackShardState) {
        let word = |s: BlackShardState| match s {
            BlackShardState::Ready => "ready",
            BlackShardState::Restarting => "restarting",
            BlackShardState::Unreachable => "unreachable",
            BlackShardState::Locked => "locked",
            BlackShardState::Setup => "setup",
        };
        self.note(
            "blackshard_state",
            &[
                ("connection", Field::Num(connection_id)),
                ("from", Field::Word(word(from))),
                ("to", Field::Word(word(to))),
            ],
        );
        match self.link(connection_id) {
            Some(link) if !link.alive => self.broadcast_connection(connection_id),
            _ => self.announce_connection(connection_id),
        }
    }

    fn went_down(self: &Arc<Self>, connection_id: i64) {
        self.close_orphans(connection_id);
        self.broadcast_connection(connection_id);
        let worlds = store::worlds_of(&self.db(), connection_id).unwrap_or_default();
        for world in worlds {
            self.body_visibility(world);
        }
    }

    pub fn check_alive(self: &Arc<Self>, connection_id: i64) {
        let dead = Duration::from_millis(self.rules.liveness_dead_ms);
        let died = {
            let mut links = lock(&self.links);
            let Some(link) = links.get_mut(&connection_id) else { return };
            let died = link.alive && link.last_answer.elapsed() >= dead;
            if died {
                link.alive = false;
            }
            died
        };
        if died {
            self.note("blackshard_gone", &[("connection", Field::Num(connection_id))]);
            self.went_down(connection_id);
        }
    }

    pub fn embody(&self, db: &Connection, world_id: i64, job_id: &str) -> rusqlite::Result<(Body, Option<String>)> {
        let show = store::world(db, world_id)?.is_some_and(|w| w.show_app_chats);
        let Some(job) = store::job(db, job_id)? else { return Ok((Body::None, None)) };
        if self.chats.is_halted(job_id) {
            return Ok((Body::None, None));
        }
        match crate::mapping::body_of(job.kind, show) {
            Body::Robot => {
                store::set_embodied(db, job_id, Body::Robot)?;
                Ok((Body::Robot, None))
            }
            Body::None => Ok((Body::None, None)),
            Body::Agent if crate::mapping::defers_body(job.kind) => {
                lock(&self.deferred).insert(job_id.to_string());
                Ok((Body::None, None))
            }
            Body::Agent => self.take_body(db, world_id, &job),
        }
    }

    /// The agent's body for `job`, when nothing above it holds it: the holder it displaces, if any, loses it.
    fn take_body(&self, db: &Connection, world_id: i64, job: &store::JobRow) -> rusqlite::Result<(Body, Option<String>)> {
        let holder = store::running_jobs(db, world_id)?
            .into_iter()
            .find(|j| j.embodied == Body::Agent && j.id != job.id);
        if !crate::mapping::takes_body(&self.rules, holder.as_ref().map(|h| h.kind), job.kind) {
            return Ok((Body::None, None));
        }
        if let Some(holder) = &holder {
            store::set_embodied(db, &holder.id, Body::None)?;
        }
        store::set_embodied(db, &job.id, Body::Agent)?;
        Ok((Body::Agent, holder.map(|h| h.id)))
    }

    /// Whether `job` is a wake turn that has not taken the body yet.
    pub fn unclaimed(&self, job: &str) -> bool {
        lock(&self.deferred).contains(job)
    }

    /// A wake turn takes the body when it first calls something that needs it (a room tool, a walk, `live`): the
    /// pastime it finds is cut then, as a chat cuts it at once. Any other job comes back as it is.
    pub fn claim_body(self: &Arc<Self>, job: &store::JobRow) -> rusqlite::Result<store::JobRow> {
        if !lock(&self.deferred).remove(&job.id) {
            return Ok(job.clone());
        }
        let (body, displaced, row) = {
            let db = self.db();
            if job.status != "running" || self.chats.is_halted(&job.id) {
                return Ok(job.clone());
            }
            let (body, displaced) = self.take_body(&db, job.world_id, job)?;
            (body, displaced, store::job(&db, &job.id)?)
        };
        if body == Body::Agent {
            self.body_took(job.world_id, &job.id, displaced.as_deref());
        }
        self.note("body_claimed", &[("job", Field::Id(&job.id)), ("body", Field::Word(body.as_str()))]);
        Ok(row.unwrap_or_else(|| job.clone()))
    }

    pub fn finish_job(self: &Arc<Self>, world_id: i64, job_id: &str, status: &str, final_text: Option<&str>, only_running: bool) -> rusqlite::Result<bool> {
        let (closed, next, cancelled) = {
            let db = self.db();
            let closed = if only_running {
                store::close_job_if_running(&db, job_id, status)?
            } else {
                store::end_job(&db, job_id, status, final_text)?
            };
            let cancelled = if closed { store::cancel_open_activity(&db, job_id)? } else { Vec::new() };
            lock(&self.deferred).remove(job_id);
            (closed, self.pass_body(&db, world_id)?, cancelled)
        };
        for call in &cancelled {
            self.emit_step(job_id, call);
        }
        self.chats.closed(job_id);
        if closed {
            self.body_job_ended(world_id, job_id, status);
        }
        if let Some(next) = next {
            self.body_took(world_id, &next, None);
        }
        Ok(closed)
    }

    pub fn close_orphans(self: &Arc<Self>, connection_id: i64) {
        let orphans = store::running_on(&self.db(), connection_id).unwrap_or_default();
        for job in orphans.into_iter().filter(|j| self.pending(&j.id).is_none()) {
            self.kept("job_end", self.finish_job(job.world_id, &job.id, "error", None, true));
            self.note("job_orphaned", &[("job", Field::Id(&job.id))]);
        }
    }

    pub fn pass_body(&self, db: &Connection, world_id: i64) -> rusqlite::Result<Option<String>> {
        let show = store::world(db, world_id)?.is_some_and(|w| w.show_app_chats);
        let running = store::running_jobs(db, world_id)?;
        if running.iter().any(|j| j.embodied == Body::Agent) {
            return Ok(None);
        }
        let waiting: Vec<(String, JobKind, i64)> = running
            .into_iter()
            .filter(|j| crate::mapping::body_of(j.kind, show) == Body::Agent && !self.chats.is_halted(&j.id) && !self.unclaimed(&j.id))
            .filter(|j| !store::WORLD_KINDS.contains(&j.kind) || self.pending(&j.id).is_some())
            .map(|j| (j.id, j.kind, j.started_at))
            .collect();
        let Some(next) = crate::mapping::successor(&self.rules, &waiting).map(str::to_string) else {
            return Ok(None);
        };
        store::set_embodied(db, &next, Body::Agent)?;
        Ok(Some(next))
    }

    pub fn prune_leaks(&self) {
        let deferred: Vec<String> = lock(&self.deferred).iter().cloned().collect();
        if !deferred.is_empty() {
            let db = self.db();
            let gone: Vec<String> = deferred
                .into_iter()
                .filter(|id| store::job(&db, id).ok().flatten().is_none_or(|j| j.status != "running"))
                .collect();
            let mut set = lock(&self.deferred);
            for id in &gone {
                set.remove(id);
            }
        }
        let sessions = self.prune_sessions();
        let halted = self.chats.prune_halted(Duration::from_millis(self.rules.halted_keep_ms));
        let paths = crate::messages::stale_uploads(&self.db(), now_ms() - self.rules.upload_keep_ms).unwrap_or_default();
        for path in &paths {
            let _ = std::fs::remove_file(path);
        }
        if sessions + halted + paths.len() > 0 {
            self.note(
                "pruned",
                &[
                    ("sessions", Field::Num(sessions as i64)),
                    ("halted", Field::Num(halted as i64)),
                    ("uploads", Field::Num(paths.len() as i64)),
                ],
            );
        }
    }

    pub fn backup_daily(&self) -> bool {
        let Some(path) = self.db_path.as_deref() else { return false };
        match crate::db::reader(path).and_then(|conn| crate::db::backup_if_due(&conn, self.rules.backup_every_ms)) {
            Ok(Some(_)) => {
                self.note("database_backed_up", &[]);
                true
            }
            Ok(None) => false,
            Err(_) => {
                self.note("database_backup_failed", &[]);
                false
            }
        }
    }

    pub fn close_silent_jobs(self: &Arc<Self>) -> usize {
        let silent = store::silent_jobs(&self.db(), now_ms() - self.rules.hook_job_silent_ms).unwrap_or_default();
        let mut closed = 0;
        for job in silent.into_iter().filter(|j| self.pending(&j.id).is_none()) {
            if self.finish_job(job.world_id, &job.id, "error", None, true).unwrap_or(false) {
                closed += 1;
                self.note("job_silent", &[("job", Field::Id(&job.id))]);
            }
        }
        closed
    }

    pub fn prune_events(&self) -> usize {
        let before = now_ms() - self.rules.hook_events_keep_ms;
        let db = self.db();
        self.kept("prune_reads", crate::robots::prune_reads(&db, before));
        self.kept("prune_events", store::prune_events(&db, before)).unwrap_or(0)
    }
}

impl App {
    pub fn update_link(&self, id: i64, name: &str, base_url: &str) {
        if let Some(link) = lock(&self.links).get_mut(&id) {
            link.name = name.to_string();
            link.base_url = base_url.to_string();
        }
        self.broadcast_connection(id);
    }

    pub fn drop_link(&self, id: i64) {
        lock(&self.links).remove(&id);
    }

    pub fn retoken_link(&self, id: i64, token_hash: &str) {
        if let Some(link) = lock(&self.links).get_mut(&id) {
            link.token_hash = token_hash.to_string();
            link.linked = false;
            link.seen = false;
            link.their_protocol = None;
            link.warning = None;
        }
        self.save_link(id);
        self.broadcast_connection(id);
    }
}

#[cfg(test)]
mod tests {
    use super::origins_for;

    #[test]
    fn the_dev_screen_port_is_an_origin_only_in_dev_builds() {
        assert_eq!(origins_for(7000, 5390, false), vec!["http://127.0.0.1:7000", "http://localhost:7000"]);
        assert_eq!(
            origins_for(7000, 5390, true),
            vec![
                "http://127.0.0.1:7000",
                "http://localhost:7000",
                "http://127.0.0.1:5390",
                "http://localhost:5390"
            ]
        );
        assert_eq!(origins_for(7000, 7000, true).len(), 2);
    }
}
