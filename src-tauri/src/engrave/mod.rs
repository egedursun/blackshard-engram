pub mod agent;
pub mod card;
pub mod ledger;
pub mod schema;
pub mod sort;
pub mod store;
pub mod style;

use std::collections::{BTreeSet, HashMap};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use futures_util::StreamExt;
use serde::Serialize;
use tauri::{AppHandle, Runtime};
use tokio_util::sync::CancellationToken;

use crate::chat::{Backend, ChatSettings, Persona, Provider, RunContext, TurnInput};
use crate::error::{AppError, AppResult};
use crate::i18n::Lang;
use crate::state::AppState;
use crate::user_data::UserData;

pub const STATUS_EVENT: &str = "engrave://status";
const ATTEMPTS: usize = 3;
const MAX_TURNS: u32 = 40;
const READY_WAIT: Duration = Duration::from_secs(600);
const READY_POLL: Duration = Duration::from_secs(3);
const RETRY_STEP: Duration = Duration::from_secs(if cfg!(test) { 0 } else { 5 });

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Phase {
    Idle,
    Running,
    Paused,
    Done,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub phase: Phase,
    pub done: usize,
    pub total: usize,
    pub error: Option<String>,
    pub started_at: Option<i64>,
    pub card: Option<store::Meta>,
    pub pending: usize,
    pub threshold: usize,
    pub stale: bool,
    pub language_changed: bool,
    pub tagging_ready: bool,
    pub main: bool,
    pub specters: Vec<SpecterProgress>,
    pub missing_cards: Vec<String>,
    pub style: crate::style::store::Progress,
    pub styling: bool,
    pub style_error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpecterProgress {
    pub id: String,
    pub done: usize,
    pub total: usize,
}

fn field_set(specter: &crate::specters::Specter) -> BTreeSet<u16> {
    specter.fields().into_iter().collect()
}

pub fn status(data: &UserData) -> AppResult<Status> {
    let conn = data.conn()?;
    let total = schema::total();
    let card = store::meta(&conn)?;
    let book = crate::specters::load(&conn)?;
    let mut missing_cards = Vec::new();
    for specter in book.specters.iter().filter(|s| !s.is_legacy()) {
        if !store::has_card(&conn, specter)? {
            missing_cards.push(specter.id.clone());
        }
    }
    let style = crate::style::store::progress(&conn, crate::commands::now_ms())?;
    let style_error = store::style_error(&conn)?;
    let mut status = Status { phase: Phase::Idle, done: 0, total, error: None, started_at: None, card: card.clone(), pending: 0, threshold: 0, stale: false, language_changed: false, tagging_ready: false, main: false, specters: Vec::new(), missing_cards, style, styling: false, style_error };
    if let Some(job) = store::job(&conn)? {
        status.phase = match job.state {
            store::JobState::Running => Phase::Running,
            store::JobState::Paused => Phase::Paused,
        };
        status.main = job.main;
        let (mut done, mut all) = if job.main { (store::staged(&conn)?.len().min(total), total) } else { (0, 0) };
        for id in &job.specters {
            let Some(specter) = book.get(id) else { continue };
            let sections = store::sections_for(&field_set(specter)).len();
            let staged = store::spectral_staged(&conn, id)?.len().min(sections);
            done += staged;
            all += sections;
            status.specters.push(SpecterProgress { id: id.clone(), done: staged, total: sections });
        }
        status.done = done;
        status.total = all;
        status.error = job.error;
        status.started_at = Some(job.started_at);
        return Ok(status);
    }
    let Some(meta) = card else { return Ok(status) };
    status.phase = Phase::Done;
    status.done = total;
    let before = store::ledger(&conn)?.unwrap_or_default();
    let rows = ledger::collect(&conn)?;
    drop(conn);
    status.pending = ledger::changes(&before, &ledger::digest(rows));
    status.threshold = ledger::threshold(meta.records);
    status.language_changed = meta.lang != crate::i18n::current().code();
    status.stale = status.language_changed || meta.version != schema::version() || status.pending >= status.threshold;
    Ok(status)
}

pub fn emit<R: Runtime>(app: &AppHandle<R>, data: &UserData) {
    if let Ok(mut status) = status(data) {
        let state = tauri::Manager::try_state::<AppState>(app);
        status.tagging_ready = state.as_ref().map(|s| crate::tagging::ready(&s.models_dir)).unwrap_or(false);
        status.styling = state.is_some_and(|s| s.engrave.styling(&data.profile_id));
        crate::alerts::emit_shown(app, &data.profile_id, STATUS_EVENT, status);
    }
}

#[derive(Default)]
pub struct Engraver {
    #[cfg(test)]
    pub(crate) gateway: Mutex<Option<String>>,
    generation: AtomicU64,
    latest: Mutex<HashMap<String, u64>>,
    runs: Mutex<HashMap<String, (u64, CancellationToken)>>,
    styling: Mutex<HashMap<String, (u64, CancellationToken)>>,
    commit: Mutex<()>,
}

pub struct Launch<R: Runtime = tauri::Wry> {
    pub app: AppHandle<R>,
    pub state: AppState,
    pub data: Arc<UserData>,
    pub persona: Persona,
}

impl Engraver {
    pub fn running(&self, profile: &str) -> bool {
        crate::state::lock(&self.runs).contains_key(profile)
    }

    pub fn styling(&self, profile: &str) -> bool {
        crate::state::lock(&self.styling).contains_key(profile)
    }

    pub fn any_running(&self) -> bool {
        !crate::state::lock(&self.runs).is_empty()
    }

    fn current(&self, profile: &str, generation: u64) -> bool {
        crate::state::lock(&self.latest).get(profile) == Some(&generation)
    }

    fn halt(&self, profile: &str) {
        let next = self.generation.fetch_add(1, Ordering::SeqCst) + 1;
        crate::state::lock(&self.latest).insert(profile.to_string(), next);
        if let Some((_, token)) = crate::state::lock(&self.runs).remove(profile) {
            token.cancel();
        }
        if let Some((_, token)) = crate::state::lock(&self.styling).remove(profile) {
            token.cancel();
        }
    }

    pub fn stop(&self, profile: &str) {
        let _commit = crate::state::lock(&self.commit);
        self.halt(profile);
    }

    pub fn stop_all(&self) {
        let _commit = crate::state::lock(&self.commit);
        let profiles: Vec<String> = crate::state::lock(&self.runs).keys().cloned().collect();
        for profile in profiles {
            self.halt(&profile);
        }
    }

    pub fn cancel(&self, data: &UserData) -> AppResult<()> {
        let _commit = crate::state::lock(&self.commit);
        self.halt(&data.profile_id);
        store::discard(&*data.conn()?)
    }

    pub fn spawn<R: Runtime>(&self, launch: Launch<R>) {
        let profile = launch.data.profile_id.clone();
        let mut runs = crate::state::lock(&self.runs);
        if runs.contains_key(&profile) {
            return;
        }
        let generation = self.generation.fetch_add(1, Ordering::SeqCst) + 1;
        crate::state::lock(&self.latest).insert(profile.clone(), generation);
        let token = CancellationToken::new();
        runs.insert(profile.clone(), (generation, token.clone()));
        drop(runs);
        if let Some((_, styling)) = crate::state::lock(&self.styling).remove(&profile) {
            styling.cancel();
        }
        let lang = crate::state::lang_of(&launch.app, &profile);
        tauri::async_runtime::spawn(crate::i18n::scope(lang, async move {
            let engraver = &launch.state.engrave;
            if crate::kept::step("engrave", &profile, run(&launch, generation, token)).await.is_none() {
                engraver.pause(generation, &launch.data, crate::kept::text());
            }
            engraver.release(&profile, generation);
            if engraver.current(&profile, generation) {
                emit(&launch.app, &launch.data);
            }
        }));
    }

    fn release(&self, profile: &str, generation: u64) {
        let mut runs = crate::state::lock(&self.runs);
        if runs.get(profile).is_some_and(|(g, _)| *g == generation) {
            runs.remove(profile);
        }
    }

    async fn style<R: Runtime>(&self, launch: &Launch<R>, generation: u64, settings: &ChatSettings, lang: Lang) {
        let profile = &launch.data.profile_id;
        let token = CancellationToken::new();
        {
            let _commit = crate::state::lock(&self.commit);
            if !self.current(profile, generation) {
                return;
            }
            crate::state::lock(&self.styling).insert(profile.clone(), (generation, token.clone()));
        }
        self.release(profile, generation);
        emit(&launch.app, &launch.data);
        let failure = crate::kept::step("engrave_style", profile, style::run(launch, settings, &token, lang, generation)).await.unwrap_or_else(|| Some(crate::kept::text()));
        let _commit = crate::state::lock(&self.commit);
        if !token.is_cancelled() && self.current(profile, generation) {
            if let Ok(conn) = launch.data.conn() {
                crate::noted::kept("engrave_style_error", store::set_style_error(&conn, failure.as_deref()));
            }
        }
        let mut styling = crate::state::lock(&self.styling);
        if styling.get(profile).is_some_and(|(g, _)| *g == generation) {
            styling.remove(profile);
        }
    }

    fn stage(&self, generation: u64, data: &UserData, section: &str, values: &card::Values) -> AppResult<bool> {
        let _commit = crate::state::lock(&self.commit);
        if !self.current(&data.profile_id, generation) {
            return Ok(false);
        }
        store::stage(&*data.conn()?, section, values)?;
        Ok(true)
    }

    fn stage_spectral(&self, generation: u64, data: &UserData, id: &str, section: &str, values: &card::Values) -> AppResult<bool> {
        let _commit = crate::state::lock(&self.commit);
        if !self.current(&data.profile_id, generation) {
            return Ok(false);
        }
        store::spectral_stage(&*data.conn()?, id, section, values)?;
        Ok(true)
    }

    fn update_job(&self, generation: u64, data: &UserData, change: impl FnOnce(&mut store::Job)) -> AppResult<bool> {
        let _commit = crate::state::lock(&self.commit);
        if !self.current(&data.profile_id, generation) {
            return Ok(false);
        }
        let conn = data.conn()?;
        let Some(mut job) = store::job(&conn)? else { return Ok(false) };
        change(&mut job);
        store::set_job(&conn, &job)?;
        Ok(true)
    }

    fn pause(&self, generation: u64, data: &UserData, error: String) {
        let _commit = crate::state::lock(&self.commit);
        if !self.current(&data.profile_id, generation) {
            return;
        }
        if let Ok(conn) = data.conn() {
            if let Ok(Some(mut job)) = store::job(&conn) {
                job.state = store::JobState::Paused;
                job.error = Some(error);
                crate::noted::kept("engrave_pause", store::set_job(&conn, &job));
            }
        }
    }

    fn publish(&self, generation: u64, data: &UserData, provider: &str, model: &str) -> AppResult<Published> {
        let _commit = crate::state::lock(&self.commit);
        if !self.current(&data.profile_id, generation) {
            return Ok(Published::Stopped);
        }
        let conn = data.conn()?;
        if specters_missing(&conn)? {
            return Ok(Published::Missing);
        }
        store::publish(&conn, store::Publish { provider, model, now: crate::commands::now_ms() })?;
        Ok(Published::Done)
    }

    pub fn add_custom(&self, data: &UserData, id: &str, now: i64) -> AppResult<()> {
        let _commit = crate::state::lock(&self.commit);
        begin_custom(data, id, now)
    }
}

enum Published {
    Done,
    Stopped,
    Missing,
}

fn specters_missing(conn: &rusqlite::Connection) -> AppResult<bool> {
    let Some(job) = store::job(conn)? else { return Ok(false) };
    let book = crate::specters::load(conn)?;
    for id in &job.specters {
        let Some(specter) = book.get(id).filter(|s| !s.is_legacy()) else { continue };
        let staged = store::spectral_staged(conn, id)?;
        if store::sections_for(&field_set(specter)).iter().any(|g| !staged.contains(&g.key)) {
            return Ok(true);
        }
    }
    Ok(false)
}

pub fn concurrency(provider: Provider) -> usize {
    match provider {
        Provider::Claude | Provider::Codex | Provider::Grok => 4,
        Provider::Api => 8,
    }
}

async fn sleep_or_cancel(token: &CancellationToken, duration: Duration) -> bool {
    tokio::select! {
        _ = token.cancelled() => false,
        _ = tokio::time::sleep(duration) => true,
    }
}

async fn ready_backend<R: Runtime>(launch: &Launch<R>, settings: &ChatSettings, token: &CancellationToken) -> Result<Backend, Option<String>> {
    #[cfg(test)]
    if let Some(base) = crate::state::lock(&launch.state.engrave.gateway).clone() {
        return Ok(test_backend(base));
    }
    let started = Instant::now();
    loop {
        match crate::commands::chat::memory_backend(&launch.state, &launch.data, settings).await {
            Ok(backend) => return Ok(backend),
            Err(err) if started.elapsed() >= READY_WAIT => return Err(Some(err.to_string())),
            Err(_) => {
                if !sleep_or_cancel(token, READY_POLL).await {
                    return Err(None);
                }
            }
        }
    }
}

#[cfg(test)]
fn test_backend(base: String) -> Backend {
    struct NoMemory;
    impl crate::search::photo_mcp::PhotoBackend for NoMemory {
        fn active_data(&self) -> Option<Arc<UserData>> {
            None
        }
        fn client(&self) -> Option<crate::search::indexer::Client> {
            None
        }
        fn ready_embedder(&self) -> std::pin::Pin<Box<dyn std::future::Future<Output = Result<Arc<crate::vision::Embedder>, String>> + Send + '_>> {
            Box::pin(async { Err("none".to_string()) })
        }
        fn bridge(&self) -> Option<Arc<crate::search::bridge::Bridge>> {
            None
        }
    }
    let tools = Arc::new(crate::tools::Toolbox::memory_only(crate::search::photo_mcp::PhotoTools::new(Arc::new(NoMemory))));
    Backend::Api { endpoint: crate::chat::api::Endpoint { base, vk: zeroize::Zeroizing::new("vk".into()) }, model: "test/model".into(), info: None, tools, _keep: None }
}

#[derive(Clone)]
enum Target {
    Main,
    Specter { id: String, mask: BTreeSet<u16> },
}

impl Target {
    fn mask(&self) -> Option<&BTreeSet<u16>> {
        match self {
            Target::Main => None,
            Target::Specter { mask, .. } => Some(mask),
        }
    }

    fn tag(&self) -> String {
        match self {
            Target::Main => String::new(),
            Target::Specter { id, .. } => format!("{id}-"),
        }
    }
}

struct Shared<'a, R: Runtime> {
    launch: &'a Launch<R>,
    target: Target,
    generation: u64,
    token: &'a CancellationToken,
    backend: &'a Backend,
    settings: &'a ChatSettings,
    system: &'a str,
    lang: Lang,
    answers: &'a HashMap<String, String>,
    halt: AtomicBool,
    failure: Mutex<Option<String>>,
}

impl<R: Runtime> Shared<'_, R> {
    fn stopped(&self) -> bool {
        self.token.is_cancelled() || self.halt.load(Ordering::SeqCst) || !self.launch.state.engrave.current(&self.launch.data.profile_id, self.generation)
    }

    fn fail(&self, message: String) {
        self.halt.store(true, Ordering::SeqCst);
        let mut slot = crate::state::lock(&self.failure);
        if slot.is_none() {
            *slot = Some(message);
        }
    }
}

async fn run_once<R: Runtime>(shared: &Shared<'_, R>, workdir: &std::path::Path, tag: &str, text: String) -> (crate::chat::TurnOutcome, String) {
    let prompt_path = workdir.join(format!("engrave-{}-{tag}.md", shared.generation));
    let rc = RunContext {
        settings: shared.settings,
        prompt: shared.system,
        prompt_path: &prompt_path,
        workdir,
        token: shared.token.child_token(),
        max_turns: MAX_TURNS,
        reminder: crate::i18n::t_in(shared.lang, "ai.engrave.reminder"),
        observe: None,
        busy: None,
    };
    let mut answer = agent::Answer::default();
    let outcome = crate::chat::run_backend(shared.backend, &rc, None, TurnInput { text, images: Vec::new(), history: None }, Vec::new(), &mut |event| answer.apply(event)).await;
    let _ = std::fs::remove_file(&prompt_path);
    if let Some(session) = outcome.session.clone() {
        tauri::async_runtime::spawn(crate::chat::engine::forget(vec![(shared.backend.provider().as_str().to_string(), session)], vec![workdir.to_path_buf()], crate::chat::engine::Home::of(&shared.launch.data)));
    }
    (outcome, answer.text())
}

async fn shorten<R: Runtime>(shared: &Shared<'_, R>, section: &schema::Section, workdir: &std::path::Path, values: card::Values) -> card::Values {
    let long = card::overflow(section, &values);
    if long.is_empty() || shared.stopped() {
        return values;
    }
    let (outcome, text) = run_once(shared, workdir, &format!("{}{}-short", shared.target.tag(), section.key), agent::shorten_task_for(section, &values, &long, shared.lang, shared.target.mask())).await;
    if !outcome.ok || shared.stopped() {
        return values;
    }
    let parsed = match shared.target.mask() {
        Some(mask) => card::parse_for(&text, section, true, mask),
        None => card::parse(&text, section, true),
    };
    match parsed {
        Ok(shorter) if card::keeps_every_field(&values, &shorter) => shorter,
        _ => values,
    }
}

async fn run_section<R: Runtime>(shared: &Shared<'_, R>, section: &schema::Section) {
    let workdir = crate::chat::chat_dir(&shared.launch.data).join("workspace");
    let _ = std::fs::create_dir_all(&workdir);
    let mut problem: Option<card::ParseError> = None;
    let mut last_error = String::new();
    for attempt in 0..ATTEMPTS {
        if shared.stopped() {
            return;
        }
        if attempt > 0 && !sleep_or_cancel(shared.token, RETRY_STEP * attempt as u32).await {
            return;
        }
        let mut text = agent::task_for(section, shared.answers, shared.lang, shared.target.mask());
        if let Some(p) = &problem {
            text.push_str("\n\n");
            text.push_str(&agent::retry_note(shared.lang, p));
        }
        let (outcome, answer) = run_once(shared, &workdir, &format!("{}{}-{attempt}", shared.target.tag(), section.key), text).await;
        if outcome.stopped || shared.stopped() {
            return;
        }
        if outcome.needs_login() {
            shared.fail(outcome.error.unwrap_or_else(|| crate::t!("core.engrave.model_unavailable")));
            return;
        }
        if !outcome.ok {
            last_error = outcome.error.unwrap_or_else(|| crate::t!("core.engrave.no_answer"));
            problem = None;
            continue;
        }
        let parsed = match shared.target.mask() {
            Some(mask) => card::parse_for(&answer, section, attempt + 1 < ATTEMPTS, mask),
            None => card::parse(&answer, section, attempt + 1 < ATTEMPTS),
        };
        match parsed {
            Ok(values) => {
                let values = shorten(shared, section, &workdir, values).await;
                if shared.stopped() {
                    return;
                }
                let engraver = &shared.launch.state.engrave;
                let staged = match &shared.target {
                    Target::Main => engraver.stage(shared.generation, &shared.launch.data, &section.key, &values),
                    Target::Specter { id, .. } => engraver.stage_spectral(shared.generation, &shared.launch.data, id, &section.key, &values),
                };
                match staged {
                    Ok(true) => emit(&shared.launch.app, &shared.launch.data),
                    Ok(false) => {}
                    Err(err) => shared.fail(err.to_string()),
                }
                return;
            }
            Err(err) => {
                last_error = crate::t!("core.engrave.unreadable_answer");
                problem = Some(err);
            }
        }
    }
    shared.fail(crate::t!("core.engrave.section_failed", section = section.title(crate::i18n::current()), detail = last_error));
}

fn sweep_prompts(workdir: &std::path::Path) {
    let Ok(entries) = std::fs::read_dir(workdir) else { return };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with("engrave-") && name.ends_with(".md") {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

struct Context<'a, R: Runtime> {
    launch: &'a Launch<R>,
    generation: u64,
    token: &'a CancellationToken,
    settings: &'a ChatSettings,
    lang: Lang,
    answers: &'a HashMap<String, String>,
}

async fn run_target<R: Runtime>(ctx: &Context<'_, R>, backend: &Backend, system: &str, target: Target, pending: Vec<&'static schema::Section>) -> Option<String> {
    let shared = Shared { launch: ctx.launch, target, generation: ctx.generation, token: ctx.token, backend, settings: ctx.settings, system, lang: ctx.lang, answers: ctx.answers, halt: AtomicBool::new(false), failure: Mutex::new(None) };
    futures_util::stream::iter(pending).for_each_concurrent(concurrency(backend.provider()), |section| run_section(&shared, section)).await;
    let failure = crate::state::lock(&shared.failure).take();
    failure
}

const SORT_ROUNDS: usize = 40;

async fn sort_life<R: Runtime>(launch: &Launch<R>, settings: &ChatSettings, token: &CancellationToken, lang: Lang, generation: u64) {
    let data = &launch.data;
    let people_on = data.conn().map(|c| crate::tools::registry::people_enabled_in(&c)).unwrap_or(false);
    if data.conn().and_then(|c| sort::pending(&c, people_on)).map(|b| b.is_empty()).unwrap_or(true) {
        return;
    }
    let Ok(backend) = ready_backend(launch, settings, token).await else { return };
    let workdir = crate::chat::chat_dir(data).join("workspace");
    let _ = std::fs::create_dir_all(&workdir);
    let system = crate::i18n::t_in(lang, "ai.engrave.sort.system");
    for round in 0..SORT_ROUNDS {
        if token.is_cancelled() || !launch.state.engrave.current(&data.profile_id, generation) {
            return;
        }
        let Ok(batch) = data.conn().and_then(|c| sort::pending(&c, people_on)) else { return };
        if batch.is_empty() {
            return;
        }
        let prompt_path = workdir.join(format!("engrave-{generation}-sort-{round}.md"));
        let rc = RunContext { settings, prompt: &system, prompt_path: &prompt_path, workdir: &workdir, token: token.child_token(), max_turns: 6, reminder: String::new(), observe: None, busy: None };
        let mut answer = agent::Answer::default();
        let outcome = crate::chat::run_backend(&backend, &rc, None, TurnInput { text: sort::task(&batch, lang), images: Vec::new(), history: None }, Vec::new(), &mut |event| answer.apply(event)).await;
        let _ = std::fs::remove_file(&prompt_path);
        if let Some(session) = outcome.session.clone() {
            tauri::async_runtime::spawn(crate::chat::engine::forget(vec![(backend.provider().as_str().to_string(), session)], vec![workdir.clone()], crate::chat::engine::Home::of(data)));
        }
        if !outcome.ok {
            return;
        }
        let sorted = data.conn().and_then(|c| sort::apply(&c, &batch, &answer.text(), launch.persona.birth_date.as_deref(), crate::commands::now_ms()));
        match sorted {
            Ok(done) if done.notes + done.pieces + done.people > 0 => launch.state.search.agent_changed(),
            _ => return,
        }
    }
}

fn specter_label(specter: &crate::specters::Specter) -> String {
    match specter.kind {
        crate::specters::Kind::Custom => specter.name.clone().unwrap_or_default(),
        kind => crate::i18n::t(&format!("ai.specter.kinds.{}", serde_json::to_value(kind).ok().and_then(|v| v.as_str().map(str::to_string)).unwrap_or_default())),
    }
}

async fn run<R: Runtime>(launch: &Launch<R>, generation: u64, token: CancellationToken) {
    let engraver = &launch.state.engrave;
    let data = &launch.data;
    emit(&launch.app, data);
    let job = match data.conn().and_then(|c| store::job(&c)) {
        Ok(Some(job)) if job.state == store::JobState::Running => job,
        _ => return,
    };
    let settings = match crate::chat::load_settings(data) {
        Ok(s) => s,
        Err(err) => return engraver.pause(generation, data, err.to_string()),
    };
    let lang = crate::i18n::parse_or_default(&job.lang);
    let (answers, open_answers) = match data.conn().and_then(|conn| Ok((agent::answers(&conn)?, agent::open_answers(&conn)?))) {
        Ok(a) => a,
        Err(err) => return engraver.pause(generation, data, err.to_string()),
    };
    sweep_prompts(&crate::chat::chat_dir(data).join("workspace"));
    let mut provider = None;
    let mut model = String::new();
    if job.main {
        let staged = match data.conn().and_then(|c| store::staged(&c)) {
            Ok(s) => s,
            Err(err) => return engraver.pause(generation, data, err.to_string()),
        };
        let pending: Vec<&'static schema::Section> = schema::sections().iter().filter(|g| !staged.contains(&g.key)).collect();
        if !pending.is_empty() {
            let backend = match ready_backend(launch, &settings, &token).await {
                Ok(b) => b,
                Err(Some(message)) => return engraver.pause(generation, data, message),
                Err(None) => return,
            };
            if !engraver.current(&data.profile_id, generation) {
                return;
            }
            let system = match crate::chat::render_engrave_prompt(data, &launch.persona, &settings, lang) {
                Ok(s) => s,
                Err(err) => return engraver.pause(generation, data, err.to_string()),
            };
            provider = Some(backend.provider());
            model = backend.model_label(&settings);
            let ctx = Context { launch, generation, token: &token, settings: &settings, lang, answers: &answers };
            if let Some(message) = run_target(&ctx, &backend, &system, Target::Main, pending).await {
                return engraver.pause(generation, data, message);
            }
            if token.is_cancelled() || !engraver.current(&data.profile_id, generation) {
                return;
            }
        }
        let complete = data.conn().and_then(|c| store::staged(&c)).map(|s| s.len() == schema::total()).unwrap_or(false);
        if !complete {
            return engraver.pause(generation, data, crate::t!("core.engrave.incomplete"));
        }
        let retagged = data.conn().ok().and_then(|c| store::job(&c).ok().flatten()).is_some_and(|j| j.retagged);
        if !retagged {
            if let Err(err) = retag(launch, lang).await {
                return engraver.pause(generation, data, err.to_string());
            }
            if !matches!(engraver.update_job(generation, data, |j| j.retagged = true), Ok(true)) {
                return;
            }
        }
        sort_life(launch, &settings, &token, lang, generation).await;
        if token.is_cancelled() || !engraver.current(&data.profile_id, generation) {
            return;
        }
    }
    'publish: loop {
        loop {
            if token.is_cancelled() || !engraver.current(&data.profile_id, generation) {
                return;
            }
            let next = data.conn().and_then(|conn| {
                let job = store::job(&conn)?;
                let book = crate::specters::load(&conn)?;
                for id in job.map(|j| j.specters).unwrap_or_default() {
                    let Some(specter) = book.get(&id).filter(|s| !s.is_legacy()) else { continue };
                    let staged = store::spectral_staged(&conn, &id)?;
                    let pending: Vec<&'static schema::Section> = store::sections_for(&field_set(specter)).into_iter().filter(|g| !staged.contains(&g.key)).collect();
                    if !pending.is_empty() {
                        return Ok(Some((specter.clone(), pending)));
                    }
                }
                Ok(None)
            });
            let (specter, pending) = match next {
                Ok(Some(found)) => found,
                Ok(None) => break,
                Err(err) => return engraver.pause(generation, data, err.to_string()),
            };
            let search = &launch.state.search;
            if let Err(err) = search.grant_specters_now(&data.profile_id).await {
                return engraver.pause(generation, data, err.to_string());
            }
            let selection = vec![specter.id.clone()];
            let scope = match search.specter_scope(&data.profile_id, &selection).await {
                Ok(s) => s,
                Err(err) => return engraver.pause(generation, data, err.to_string()),
            };
            let outcome = async {
                let backend = crate::commands::chat::specter_memory_backend(&launch.state, data, &settings, &scope).await?;
                let projection = crate::specters::projection(&launch.state, data, &selection, lang).await?;
                let system = crate::chat::render_spectral_prompt(data, &launch.persona, &settings, lang, &specter_label(&specter), &projection)?;
                if provider.is_none() {
                    provider = Some(backend.provider());
                    model = backend.model_label(&settings);
                }
                let ctx = Context { launch, generation, token: &token, settings: &settings, lang, answers: &open_answers };
                Ok::<_, AppError>(run_target(&ctx, &backend, &system, Target::Specter { id: specter.id.clone(), mask: field_set(&specter) }, pending).await)
            }
            .await;
            drop(scope);
            search.release_specter_scope(&data.profile_id, &selection).await;
            match outcome {
                Err(err) => return engraver.pause(generation, data, err.to_string()),
                Ok(Some(message)) => return engraver.pause(generation, data, message),
                Ok(None) => {}
            }
        }
        if token.is_cancelled() || !engraver.current(&data.profile_id, generation) {
            return;
        }
        let (label, model_label) = match provider {
            Some(p) => (p.as_str().to_string(), model.clone()),
            None => (settings.provider.as_str().to_string(), String::new()),
        };
        match engraver.publish(generation, data, &label, &model_label) {
            Ok(Published::Done) => return engraver.style(launch, generation, &settings, lang).await,
            Ok(Published::Stopped) => return,
            Ok(Published::Missing) => continue 'publish,
            Err(err) => return engraver.pause(generation, data, err.to_string()),
        }
    }
}

async fn retag<R: Runtime>(launch: &Launch<R>, lang: Lang) -> AppResult<()> {
    let tagger = crate::tagging::shared(&launch.state.models_dir)?.ok_or_else(|| AppError::Validation(crate::t!("core.engrave.tagging_missing")))?;
    let client = launch.state.search.client().ok_or_else(|| AppError::Model(crate::t!("core.engrave.search_unavailable")))?;
    crate::i18n::scope(lang, crate::search::tags::retag_records(&client, &launch.data, &tagger)).await?;
    launch.state.search.poke();
    Ok(())
}

fn every_specter(conn: &rusqlite::Connection) -> AppResult<Vec<String>> {
    Ok(crate::specters::load(conn)?.specters.into_iter().filter(|s| !s.is_legacy()).map(|s| s.id).collect())
}

pub fn begin(data: &UserData, now: i64) -> AppResult<()> {
    let conn = data.conn()?;
    if store::job(&conn)?.is_some() {
        return Err(AppError::Validation(crate::t!("core.engrave.already_running")));
    }
    let snapshot = ledger::snapshot(&conn)?;
    let job = store::Job { id: crate::chat::store::new_id(), started_at: now, lang: crate::i18n::current().code().to_string(), state: store::JobState::Running, error: None, main: true, specters: every_specter(&conn)?, retagged: false };
    store::begin(&conn, &job, &snapshot)
}

pub fn begin_custom(data: &UserData, id: &str, now: i64) -> AppResult<()> {
    let conn = data.conn()?;
    if let Some(mut job) = store::job(&conn)? {
        if !job.specters.iter().any(|s| s == id) {
            job.specters.push(id.to_string());
            store::set_job(&conn, &job)?;
        }
        return Ok(());
    }
    drop(conn);
    let fresh = status(data)?;
    if fresh.card.is_none() || fresh.stale {
        return begin(data, now);
    }
    let conn = data.conn()?;
    let job = store::Job { id: crate::chat::store::new_id(), started_at: now, lang: crate::i18n::current().code().to_string(), state: store::JobState::Running, error: None, main: false, specters: vec![id.to_string()], retagged: false };
    store::begin(&conn, &job, &ledger::Ledger::new())
}

pub fn reopen(data: &UserData) -> AppResult<()> {
    let conn = data.conn()?;
    let mut job = store::job(&conn)?.ok_or_else(|| AppError::Validation(crate::t!("core.engrave.nothing_to_resume")))?;
    job.state = store::JobState::Running;
    job.error = None;
    store::set_job(&conn, &job)
}

pub fn resume_pending<R: Runtime>(app: &AppHandle<R>, state: &AppState, data: Arc<UserData>) {
    let running = data.conn().ok().and_then(|c| store::job(&c).ok().flatten()).map(|j| j.state == store::JobState::Running).unwrap_or(false);
    if !running || state.engrave.running(&data.profile_id) {
        return;
    }
    let Ok(persona) = crate::commands::common::persona_of(state, &data.profile_id) else { return };
    state.engrave.spawn(Launch { app: app.clone(), state: state.clone(), data, persona });
}

#[cfg(test)]
mod tests {
    use serde_json::{json, Value};

    use super::*;
    use crate::chat::ChatSettings;
    use crate::i18n::t_in;

    fn temp_data(tag: &str) -> crate::testing::TempData {
        crate::testing::temp_data(tag)
    }

    fn persona() -> Persona {
        Persona { name: "Deniz Leyla Aksu".into(), birth_date: Some("1988-11-17".into()), gender: Default::default() }
    }

    fn finish_all(data: &UserData) {
        stage_everything(data);
        store::publish(&data.conn().unwrap(), store::Publish { provider: "claude", model: "claude-haiku-5-5", now: 2 }).unwrap();
    }

    fn stage_everything(data: &UserData) {
        let conn = data.conn().unwrap();
        for section in schema::sections() {
            let mut values = vec![Value::Null; section.fields.len()];
            if section.key == "C01.01" {
                values[0] = json!("Deniz Leyla Aksu; gündelikte Deniz.");
            }
            store::stage(&conn, &section.key, &values).unwrap();
        }
        let book = crate::specters::load(&conn).unwrap();
        for specter in book.specters.iter().filter(|s| !s.is_legacy()) {
            let mask = field_set(specter);
            for section in store::sections_for(&mask) {
                let values: Vec<Value> = section.fields.iter().map(|f| if mask.contains(&f.id) { json!(format!("{} {}", specter.id, f.id)) } else { Value::Null }).collect();
                store::spectral_stage(&conn, &specter.id, &section.key, &values).unwrap();
            }
        }
    }

    mod integration {
        use super::*;

        #[test]
        fn a_record_kept_out_of_specters_never_reaches_a_specter_card_and_a_custom_joining_late_holds_back_publishing() {
            let data = temp_data("spectral-hidden");
            {
                let conn = data.conn().unwrap();
                crate::db::set_manual_text(&conn, "C01-001", "Gizli cevabım.", 3, 1).unwrap();
                crate::db::set_manual_text(&conn, "C01-002", "Açık cevabım.", 3, 1).unwrap();
                crate::specters::set_hidden(&conn, "answer:C01-001", true).unwrap();
                let all = agent::answers(&conn).unwrap();
                let open = agent::open_answers(&conn).unwrap();
                assert!(all.contains_key("C01-001"), "the main card still reads every answer");
                assert!(!open.contains_key("C01-001") && open.contains_key("C01-002"), "Specter cards never get an answer kept out of Specters");
            }
            begin(&data, 1).unwrap();
            let conn = data.conn().unwrap();
            for section in schema::sections() {
                store::stage(&conn, &section.key, &vec![Value::Null; section.fields.len()]).unwrap();
            }
            let book = crate::specters::load(&conn).unwrap();
            for specter in book.specters.iter().filter(|s| !s.is_legacy()) {
                for section in store::sections_for(&field_set(specter)) {
                    store::spectral_stage(&conn, &specter.id, &section.key, &vec![Value::Null; section.fields.len()]).unwrap();
                }
            }
            assert!(!specters_missing(&conn).unwrap());
            let custom = crate::specters::create(&conn, crate::specters::Draft { description: crate::specters::TEST_DESCRIPTION.into(), name: "Geç gelen".into(), fields: vec![104], mode: crate::specters::Mode::Soft }, 5).unwrap();
            drop(conn);
            begin_custom(&data, &custom.id, 6).unwrap();
            let conn = data.conn().unwrap();
            assert!(specters_missing(&conn).unwrap(), "a Custom joining the running job holds back publishing until its card is written");
        }

        #[test]
        fn the_main_engrave_writes_every_specter_card_together_and_a_new_custom_gets_its_own() {
            let data = temp_data("spectral");
            {
                let conn = data.conn().unwrap();
                begin(&data, 1).unwrap();
                for section in schema::sections() {
                    store::stage(&conn, &section.key, &vec![Value::Null; section.fields.len()]).unwrap();
                }
                assert!(store::publish(&conn, store::Publish { provider: "claude", model: "m", now: 2 }).is_err(), "the main card is never published without the Specter cards");
                assert!(store::meta(&conn).unwrap().is_none());
                store::discard(&conn).unwrap();
            }
            begin(&data, 3).unwrap();
            finish_all(&data);
            let conn = data.conn().unwrap();
            let book = crate::specters::load(&conn).unwrap();
            for specter in &book.specters {
                let card = store::specter_card(&conn, specter).unwrap().expect("every Specter has a card once the main Engrave is written");
                if specter.is_legacy() {
                    assert_eq!(Some(card), store::body(&conn).unwrap().map(|(_, b)| b), "Legacy's card is the main card");
                } else {
                    assert!(card.contains(&specter.id), "{card}");
                }
            }
            let expert = book.get("expert").unwrap();
            let card = store::specter_card(&conn, expert).unwrap().unwrap();
            assert!(!card.contains("bond "), "a Specter's card holds only its own fields");
            drop(conn);

            let custom = {
                let conn = data.conn().unwrap();
                crate::specters::create(&conn, crate::specters::Draft { description: crate::specters::TEST_DESCRIPTION.into(), name: "Kod mentoru".into(), fields: vec![104, 105], mode: crate::specters::Mode::Hard }, 5).unwrap()
            };
            begin_custom(&data, &custom.id, 6).unwrap();
            let fresh = status(&data).unwrap();
            assert!(!fresh.main && fresh.specters.iter().map(|p| p.id.as_str()).eq([custom.id.as_str()]), "with an up-to-date main card only the new Custom's card is written");
            assert!(fresh.missing_cards.contains(&custom.id));
            let conn = data.conn().unwrap();
            let before = store::body(&conn).unwrap();
            for section in store::sections_for(&field_set(&custom)) {
                let values: Vec<Value> = section.fields.iter().map(|f| if [104, 105].contains(&f.id) { json!("mentor") } else { Value::Null }).collect();
                store::spectral_stage(&conn, &custom.id, &section.key, &values).unwrap();
            }
            assert!(store::publish(&conn, store::Publish { provider: "claude", model: "m", now: 7 }).unwrap().is_none(), "a Custom's card leaves the main card as it is");
            assert_eq!(store::body(&conn).unwrap(), before);
            assert!(store::specter_card(&conn, &custom).unwrap().unwrap().contains("mentor"));
            drop(conn);
            assert!(status(&data).unwrap().missing_cards.is_empty());
        }

        #[test]
        fn a_specter_prompt_carries_only_what_its_fields_open() {
            let data = temp_data("specter-prompt");
            let settings = ChatSettings::default();
            let lang = crate::i18n::current();
            let person = Persona { gender: crate::profiles::Gender::Female, ..persona() };
            let gender = format!("**{}", t_in(lang, "ai.specter.basics_gender").split("**").nth(1).unwrap());
            let viewer = crate::agent::Viewer { specters: Some(vec!["x".into()]), ..crate::agent::Viewer::anonymous() };
            let projection = |legacy: bool, fields: &[u16]| crate::chat::Projection { legacy, fields: fields.iter().copied().collect(), cards: vec!["SPECTER-KARTI".into(), "IKINCI-KART".into()], archive: "SPECTER-ARSIVI".into() };
            let render = |p: &crate::chat::Projection| crate::chat::render_specter_prompt(&data, &person, &settings, true, &viewer, p).unwrap();

            let closed = render(&projection(false, &[38]));
            assert!(!closed.contains("{{"));
            assert!(!closed.contains(&person.name) && !closed.contains(&gender), "name, birth and gender stay out when their fields are closed");
            assert!(closed.contains(&t_in(lang, "ai.specter.basics_hidden").trim().to_string()));
            assert_eq!(closed.matches(&t_in(lang, "ai.specter.basics_heading")).count(), 1);
            assert!(closed.contains("SPECTER-ARSIVI") && closed.contains("SPECTER-KARTI") && closed.contains("IKINCI-KART"), "the archive comes from the role and the cards are given together");

            let open = render(&projection(false, &[1, 3]));
            assert!(open.contains(&person.name) && open.contains(&gender));
            assert!(!open.contains(&t_in(lang, "ai.specter.basics_hidden").trim().to_string()));

            let legacy = render(&projection(true, &[]));
            assert!(legacy.contains(&person.name) && legacy.contains(&gender));
        }

        #[test]
        fn every_specter_turn_keeps_the_account_details_private_and_the_own_chat_is_left_as_it_was() {
            let data = temp_data("specter-private");
            let settings = ChatSettings::default();
            let viewer = crate::agent::Viewer { specters: Some(vec!["x".into()]), ..crate::agent::Viewer::anonymous() };
            let own = crate::agent::Viewer { session: Some("s".into()), present: true, replies: true, works: true, ..crate::agent::Viewer::anonymous() };
            for (lang, word) in [(crate::i18n::Lang::Tr, "e-posta"), (crate::i18n::Lang::En, "e-mail")] {
                let sentence = t_in(lang, "ai.specter.basics_private").trim().to_string();
                assert!(sentence.contains(word), "the {} sentence names the account e-mail", lang.code());
                crate::i18n::within(lang, || {
                    for (legacy, fields) in [(false, vec![38]), (false, vec![1, 3]), (true, vec![])] {
                        let projection = crate::chat::Projection { legacy, fields: fields.into_iter().collect(), cards: vec!["SPECTER-KARTI".into()], archive: "SPECTER-ARSIVI".into() };
                        for extra in [true, false] {
                            let prompt = crate::chat::render_specter_prompt(&data, &persona(), &settings, extra, &viewer, &projection).unwrap();
                            assert_eq!(prompt.matches(&sentence).count(), 1, "every Specter turn carries the sentence once ({})", lang.code());
                            assert_eq!(prompt, crate::chat::render_specter_prompt(&data, &persona(), &settings, extra, &viewer, &projection).unwrap(), "the Specter prompt stays byte-stable");
                        }
                    }
                    for viewer in [&own, &crate::agent::Viewer::anonymous()] {
                        for extra in [true, false] {
                            let prompt = crate::chat::render_prompt_with(&data, &persona(), &settings, extra, viewer).unwrap();
                            assert!(!prompt.contains(&sentence), "the owner's own chat has no Specter sentence ({})", lang.code());
                        }
                    }
                });
            }
        }

        #[test]
        fn the_card_enters_every_prompt_only_once_published_and_the_status_follows_the_job() {
            let data = temp_data("prompt");
            let settings = ChatSettings::default();
            let lang = crate::i18n::current();
            let heading = t_in(lang, "ai.engrave.prompt.section").lines().nth(1).unwrap().to_string();

            let plain = crate::chat::render_prompt(&data, &persona(), &settings, &crate::agent::Viewer::anonymous()).unwrap();
            assert!(!plain.contains("{{") && !plain.contains(&heading));
            assert!(plain.contains(&t_in(lang, "ai.engrave.prompt.recall_plain")));
            assert_eq!(status(&data).unwrap().phase, Phase::Idle);

            {
                let conn = data.conn().unwrap();
                crate::db::set_manual_text(&conn, "C01-001", "Benim adım Deniz.", 3, 1).unwrap();
            }
            begin(&data, 1).unwrap();
            assert!(begin(&data, 1).is_err(), "only one job at a time");
            {
                let conn = data.conn().unwrap();
                store::stage(&conn, "C01.01", &vec![Value::Null; schema::find("C01.01").unwrap().fields.len()]).unwrap();
            }
            let running = status(&data).unwrap();
            let specter_sections: usize = crate::specters::load(&data.conn().unwrap()).unwrap().specters.iter().filter(|s| !s.is_legacy()).map(|s| store::sections_for(&field_set(s)).len()).sum();
            assert_eq!((running.phase, running.done, running.total), (Phase::Running, 1, schema::total() + specter_sections), "the job writes the main card and every Specter card but Legacy's");
            assert!(running.main && running.specters.iter().map(|p| p.id.as_str()).eq(["bond", "expert", "probe"]));
            let building = crate::chat::render_prompt(&data, &persona(), &settings, &crate::agent::Viewer::anonymous()).unwrap();
            assert!(!building.contains(&heading) && building.contains(&t_in(lang, "ai.engrave.prompt.recall_plain")), "a card being built never reaches the prompt");

            finish_all(&data);
            let engraved = crate::chat::render_prompt(&data, &persona(), &settings, &crate::agent::Viewer::anonymous()).unwrap();
            assert!(!engraved.contains("{{"));
            let at = engraved.find(&heading).expect("the card section is in the prompt");
            assert!(engraved[..at].contains(&t_in(lang, "ai.specter.who_heading")) && engraved[at..].contains("Deniz Leyla Aksu; gündelikte Deniz."));
            assert!(engraved.contains(&t_in(lang, "ai.engrave.prompt.recall_card")) && !engraved.contains(&t_in(lang, "ai.engrave.prompt.recall_plain")));
            assert_eq!(engraved.matches(&heading).count(), 1);

            let narrator = crate::chat::render_mcp_instructions(&data, &persona(), &settings, true).unwrap();
            assert!(!narrator.contains("{{") && narrator.contains("Deniz Leyla Aksu; gündelikte Deniz.") && !narrator.contains(&heading));
            let persona_mode = crate::chat::render_mcp_instructions(&data, &persona(), &settings, false).unwrap();
            assert!(!persona_mode.contains("{{") && persona_mode.contains(&heading));
            let become_text = crate::chat::render_mcp_persona(&data, &persona(), &settings).unwrap();
            assert!(!become_text.contains("{{") && become_text.contains(&heading) && become_text.contains("Deniz Leyla Aksu; gündelikte Deniz."));
            for extra in [true, false] {
                let api = crate::chat::render_prompt_with(&data, &persona(), &settings, extra, &crate::agent::Viewer::anonymous()).unwrap();
                assert!(!api.contains("{{") && api.matches(&heading).count() == 1 && api.contains("Deniz Leyla Aksu; gündelikte Deniz."), "the API server prompt carries the card");
            }

            let research = crate::chat::render_engrave_prompt(&data, &persona(), &settings, lang).unwrap();
            assert!(!research.contains("{{") && !research.contains(&heading) && research.contains("Deniz Leyla Aksu"));

            let done = status(&data).unwrap();
            assert_eq!((done.phase, done.pending, done.threshold, done.stale, done.language_changed), (Phase::Done, 0, 20, false, false));
            assert_eq!(done.card.as_ref().map(|c| (c.records, c.filled)), Some((1, 1)));
            {
                let conn = data.conn().unwrap();
                crate::db::set_manual_text(&conn, "C01-001", "Benim adım Deniz Leyla.", 4, 3).unwrap();
                crate::db::set_manual_text(&conn, "C01-002", "Nüfusta Deniz Leyla Aksu.", 4, 3).unwrap();
            }
            let later = status(&data).unwrap();
            assert_eq!((later.pending, later.stale), (2, false));
        }

        fn gateway(reply: String) -> (String, Arc<std::sync::atomic::AtomicUsize>) {
            gateway_with(move |_| Some(reply.clone()))
        }

        fn gateway_with(reply: impl Fn(&str) -> Option<String> + Clone + Send + Sync + 'static) -> (String, Arc<std::sync::atomic::AtomicUsize>) {
            use axum::http::{header, StatusCode};
            use axum::response::IntoResponse;
            let served = Arc::new(std::sync::atomic::AtomicUsize::new(0));
            let count = Arc::clone(&served);
            let app = axum::Router::new().route(
                "/v1/chat/completions",
                axum::routing::post(move |request: String| {
                    count.fetch_add(1, Ordering::SeqCst);
                    let answer = reply(&request);
                    async move {
                        match answer {
                            None => (StatusCode::BAD_REQUEST, "{\"error\":{\"message\":\"bad request\"}}").into_response(),
                            Some(reply) => {
                                let body = format!("data: {}\n\ndata: {}\n\ndata: [DONE]\n\n", json!({ "choices": [{ "delta": { "content": reply } }] }), json!({ "choices": [{ "delta": {}, "finish_reason": "stop" }] }));
                                ([(header::CONTENT_TYPE, "text/event-stream")], body).into_response()
                            }
                        }
                    }
                }),
            );
            let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            listener.set_nonblocking(true).unwrap();
            let base = format!("http://{}", listener.local_addr().unwrap());
            tauri::async_runtime::spawn(async move {
                let listener = tokio::net::TcpListener::from_std(listener).unwrap();
                let _ = axum::serve(listener, app).await;
            });
            (base, served)
        }

        fn api(base: String) -> Backend {
            test_backend(base)
        }

        fn every_field_answered() -> String {
            let mut all = serde_json::Map::new();
            for section in schema::sections() {
                for field in &section.fields {
                    all.insert(card::key(field), Value::Null);
                }
            }
            all.insert(card::key(&schema::sections()[0].fields[0]), json!("Deniz"));
            Value::Object(all).to_string()
        }

        #[test]
        fn every_section_is_asked_once_and_staged_and_a_model_that_never_answers_in_form_pauses_the_work() {
            let signed = crate::testdir::Signed::new("engrave-run");
            let data = signed.data();
            crate::db::set_manual_text(&data.conn().unwrap(), "C01-001", "Adım Deniz.", 2, 1).unwrap();
            begin(&data, 1).unwrap();
            let ipc = crate::testdir::Ipc::new(&signed.state, tauri::generate_handler![]);
            let launch = Launch { app: ipc.app.handle().clone(), state: signed.state.clone(), data: Arc::clone(&data), persona: persona() };
            crate::state::lock(&signed.state.engrave.latest).insert(data.profile_id.clone(), 7);
            let token = CancellationToken::new();
            let answers = agent::answers(&data.conn().unwrap()).unwrap();
            let settings = ChatSettings::default();
            let ctx = Context { launch: &launch, generation: 7, token: &token, settings: &settings, lang: Lang::Tr, answers: &answers };
            let (base, served) = gateway(every_field_answered());
            let all: Vec<&'static schema::Section> = schema::sections().iter().collect();
            let failure = tauri::async_runtime::block_on(run_target(&ctx, &api(base), "system", Target::Main, all.clone()));
            assert_eq!(failure, None);
            assert_eq!(served.load(Ordering::SeqCst), schema::total(), "one request per section");
            assert_eq!(store::staged(&data.conn().unwrap()).unwrap().len(), schema::total(), "every section is staged");
            assert!(!crate::chat::chat_dir(&data).join("workspace").read_dir().unwrap().any(|e| e.unwrap().file_name().to_string_lossy().starts_with("engrave-")), "no prompt file is left behind");
            let (garbage, tried) = gateway("bu bir kart değil".into());
            let failure = tauri::async_runtime::block_on(run_target(&ctx, &api(garbage), "system", Target::Main, all[..1].to_vec()));
            assert!(failure.is_some_and(|m| !m.is_empty()), "the work stops with a reason");
            assert_eq!(tried.load(Ordering::SeqCst), ATTEMPTS, "an unreadable answer is retried a few times, then given up");
            crate::state::lock(&signed.state.engrave.latest).insert(data.profile_id.clone(), 8);
            let (late, asked) = gateway(every_field_answered());
            assert_eq!(tauri::async_runtime::block_on(run_target(&ctx, &api(late), "system", Target::Main, all[..3].to_vec())), None);
            assert_eq!(asked.load(Ordering::SeqCst), 0, "a run that was replaced asks nothing more");
            signed.state.engrave.pause(8, &data, "durdu".into());
            assert_eq!(store::job(&data.conn().unwrap()).unwrap().unwrap().state, store::JobState::Paused);
            reopen(&data).unwrap();
            assert_eq!(store::job(&data.conn().unwrap()).unwrap().unwrap().state, store::JobState::Running);
            assert!(matches!(signed.state.engrave.publish(7, &data, "api", "test/model"), Ok(Published::Stopped)), "an old run cannot publish");
            assert!(matches!(signed.state.engrave.publish(8, &data, "api", "test/model"), Ok(Published::Missing | Published::Done)));
            signed.state.engrave.cancel(&data).unwrap();
            assert!(store::job(&data.conn().unwrap()).unwrap().is_none());
        }

        fn launched(signed: &crate::testdir::Signed, ipc: &crate::testdir::Ipc, base: Option<String>) -> Launch<crate::testdir::Mock> {
            *crate::state::lock(&signed.state.engrave.gateway) = base;
            Launch { app: ipc.app.handle().clone(), state: signed.state.clone(), data: signed.data(), persona: persona() }
        }

        fn job_with(data: &UserData, change: impl FnOnce(&mut store::Job)) {
            let conn = data.conn().unwrap();
            let mut job = store::job(&conn).unwrap().unwrap();
            change(&mut job);
            store::set_job(&conn, &job).unwrap();
        }

        fn run_now(launch: &Launch<crate::testdir::Mock>, generation: u64) {
            crate::state::lock(&launch.state.engrave.latest).insert(launch.data.profile_id.clone(), generation);
            tauri::async_runtime::block_on(run(launch, generation, CancellationToken::new()));
        }

        #[test]
        fn a_whole_engrave_asks_every_section_publishes_the_card_and_stops_at_what_it_cannot_do_yet() {
            let signed = crate::testdir::Signed::new("engrave-whole");
            let data = signed.data();
            crate::db::set_manual_text(&data.conn().unwrap(), "C01-001", "Adım Deniz.", 2, 1).unwrap();
            let ipc = crate::testdir::Ipc::new(&signed.state, tauri::generate_handler![]);
            let (base, served) = gateway(every_field_answered());
            let launch = launched(&signed, &ipc, Some(base));
            begin(&data, 1).unwrap();
            run_now(&launch, 1);
            let job = store::job(&data.conn().unwrap()).unwrap().unwrap();
            assert_eq!(job.state, store::JobState::Paused, "without a tagging model the run stops after the sections");
            assert_eq!(job.error.as_deref(), Some(crate::i18n::t_in(Lang::Tr, "core.engrave.tagging_missing").as_str()));
            assert_eq!(served.load(Ordering::SeqCst), schema::total());
            assert_eq!(store::staged(&data.conn().unwrap()).unwrap().len(), schema::total());
            let custom = crate::specters::create(&data.conn().unwrap(), crate::specters::Draft { description: crate::specters::TEST_DESCRIPTION.into(), name: "Okul".into(), fields: vec![104], mode: crate::specters::Mode::Soft }, 5).unwrap();
            job_with(&data, |j| {
                j.state = store::JobState::Running;
                j.retagged = true;
                j.specters = vec![custom.id.clone(), "s-missing".into()];
            });
            run_now(&launch, 2);
            assert_eq!(served.load(Ordering::SeqCst), schema::total(), "staged sections are never asked again and the Specter cards come before any Style labelling");
            assert_eq!(crate::style::store::progress(&data.conn().unwrap(), 9).unwrap().pending, 1);
            let paused = store::job(&data.conn().unwrap()).unwrap().unwrap();
            assert_eq!((paused.state, paused.error.as_deref()), (store::JobState::Paused, Some(crate::i18n::t_in(Lang::Tr, "core.engrave.search_unavailable").as_str())), "a Specter card waits for the search node");
            job_with(&data, |j| {
                j.state = store::JobState::Running;
                j.specters.clear();
            });
            run_now(&launch, 3);
            assert!(store::job(&data.conn().unwrap()).unwrap().is_none(), "a finished run leaves no job behind");
            let shown = status(&data).unwrap();
            assert!(shown.card.is_some(), "the card is published");
            assert!(crate::chat::render_engrave_prompt(&data, &persona(), &ChatSettings::default(), Lang::Tr).is_ok());
            let style = 1 + crate::style::label::RETRIES;
            assert_eq!(served.load(Ordering::SeqCst), schema::total() + style, "after publishing, the Style section asks about the one answer paragraph and skips it when the answer is no label set");
            assert_eq!(crate::style::store::progress(&data.conn().unwrap(), 9).unwrap().skipped, 1);
            run_now(&launch, 4);
            assert_eq!(served.load(Ordering::SeqCst), schema::total() + style, "without a running job nothing is asked");
        }

        #[test]
        fn every_specter_card_is_published_before_style_labelling_whose_failure_never_pauses_engrave_and_resumes_next_run() {
            let signed = crate::testdir::Signed::new("engrave-style-after");
            let data = signed.data();
            crate::db::set_manual_text(&data.conn().unwrap(), "C01-001", "Adım Deniz.\n\nİstanbul'da büyüdüm.", 2, 1).unwrap();
            let ipc = crate::testdir::Ipc::new(&signed.state, tauri::generate_handler![]);
            begin(&data, 1).unwrap();
            stage_everything(&data);
            job_with(&data, |j| j.retagged = true);
            let published: Arc<Mutex<Vec<bool>>> = Arc::default();
            let (seen, watched) = (Arc::clone(&published), Arc::downgrade(&data));
            let (failing, _) = gateway_with(move |_| {
                let data = watched.upgrade()?;
                let conn = data.conn().unwrap();
                let cards = crate::specters::load(&conn).unwrap().specters.iter().all(|s| store::specter_card(&conn, s).unwrap().is_some());
                crate::state::lock(&seen).push(cards && store::job(&conn).unwrap().is_none() && store::meta(&conn).unwrap().is_some());
                None
            });
            run_now(&launched(&signed, &ipc, Some(failing)), 1);
            let asked = crate::state::lock(&published).clone();
            assert!(!asked.is_empty() && asked.iter().all(|p| *p), "the Style section asks nothing before the main card and every Specter card are published: {asked:?}");
            assert!(store::job(&data.conn().unwrap()).unwrap().is_none(), "a failing Style section never pauses Engrave");
            let shown = status(&data).unwrap();
            assert_eq!(shown.phase, Phase::Done);
            assert!(shown.card.is_some() && shown.missing_cards.is_empty(), "every Specter card is written");
            assert!(shown.style_error.as_deref().is_some_and(|e| e.contains(&t_in(Lang::Tr, "core.engrave.style_section"))), "{:?}", shown.style_error);
            assert!(shown.style.pending > 0);
            assert!(!signed.state.engrave.styling(&data.profile_id) && !signed.state.engrave.running(&data.profile_id));

            begin(&data, 2).unwrap();
            stage_everything(&data);
            job_with(&data, |j| j.retagged = true);
            let (good, served) = gateway_with(|body| Some(Value::Object((1..=5).take_while(|n| body.contains(&format!("\\\"{n}\\\": [\\\"…\\\"]"))).map(|n| (n.to_string(), json!([]))).collect()).to_string()));
            run_now(&launched(&signed, &ipc, Some(good)), 2);
            let resumed = status(&data).unwrap();
            assert_eq!(served.load(Ordering::SeqCst), 1, "the next run labels the remaining paragraphs in one call");
            assert_eq!((resumed.phase, resumed.style.pending, resumed.style_error), (Phase::Done, 0, None));
        }

        #[test]
        fn sampling_a_big_form_never_pauses_engrave_and_the_next_run_finishes_the_sample() {
            let signed = crate::testdir::Signed::new("engrave-style-sampling");
            let data = signed.data();
            for chunk in super::super::style::tests::marked(1_500, 9).chunks(150) {
                let id = crate::commands::common::new_id();
                let when = crate::memory::resolve("2015", Some("1980-01-01")).unwrap();
                crate::memory::set_manual_text(&data.conn().unwrap(), crate::memory::Book::Memories, &id, &when, &chunk.join("\n\n"), 3, 1).unwrap();
            }
            let ipc = crate::testdir::Ipc::new(&signed.state, tauri::generate_handler![]);
            begin(&data, 1).unwrap();
            stage_everything(&data);
            job_with(&data, |j| j.retagged = true);
            let calls = Arc::new(std::sync::atomic::AtomicUsize::new(0));
            let counted = Arc::clone(&calls);
            let (flaky, _) = gateway_with(move |body| if counted.fetch_add(1, Ordering::SeqCst) < 20 { super::super::style::tests::truthful(body) } else { None });
            run_now(&launched(&signed, &ipc, Some(flaky)), 1);
            let shown = status(&data).unwrap();
            assert!(store::job(&data.conn().unwrap()).unwrap().is_none() && shown.phase == Phase::Done && shown.card.is_some() && shown.missing_cards.is_empty(), "the cards are published and Engrave is not paused");
            assert!(shown.style_error.is_some() && shown.style.sampled == 0 && shown.style.labelled > 0 && shown.style.pending > 0, "{:?}", shown.style);
            let first = shown.style.labelled;

            begin(&data, 2).unwrap();
            stage_everything(&data);
            job_with(&data, |j| j.retagged = true);
            let (good, served) = gateway_with(super::super::style::tests::truthful);
            run_now(&launched(&signed, &ipc, Some(good)), 2);
            let done = status(&data).unwrap();
            assert_eq!((done.phase, done.style_error.clone(), done.style.sampled, done.style.pending), (Phase::Done, None, 1, 0));
            assert_eq!(first + served.load(Ordering::SeqCst) * crate::style::store::BATCH, done.style.labelled, "the next run labels only what was missing");
            assert!(done.style.labelled < 1_500 && done.style.needed == done.style.labelled, "{:?}", done.style);
        }

        #[test]
        fn an_engrave_that_cannot_reach_its_model_pauses_with_the_reason() {
            let signed = crate::testdir::Signed::new("engrave-unreachable");
            let data = signed.data();
            let ipc = crate::testdir::Ipc::new(&signed.state, tauri::generate_handler![]);
            let (garbage, tried) = gateway("kart değil".into());
            let launch = launched(&signed, &ipc, Some(garbage));
            begin(&data, 1).unwrap();
            run_now(&launch, 1);
            let job = store::job(&data.conn().unwrap()).unwrap().unwrap();
            assert_eq!(job.state, store::JobState::Paused);
            assert!(job.error.is_some_and(|e| !e.is_empty()));
            assert!(tried.load(Ordering::SeqCst) >= ATTEMPTS);
            assert!(begin(&data, 2).is_err(), "a second engrave never starts over a paused one");
            reopen(&data).unwrap();
            crate::state::lock(&signed.state.engrave.latest).insert(data.profile_id.clone(), 5);
            signed.state.engrave.stop(&data.profile_id);
            signed.state.engrave.stop_all();
            assert!(!signed.state.engrave.running(&data.profile_id));
            resume_pending(ipc.app.handle(), &signed.state, Arc::clone(&data));
            signed.state.engrave.cancel(&data).unwrap();
            assert!(reopen(&data).is_err(), "nothing to resume after a cancel");
        }
    }
}
