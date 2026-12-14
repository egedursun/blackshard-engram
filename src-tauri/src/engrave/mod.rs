pub mod agent;
pub mod card;
pub mod ledger;
pub mod schema;
pub mod store;

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use futures_util::StreamExt;
use serde::Serialize;
use tauri::AppHandle;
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
}

pub fn status(data: &UserData) -> AppResult<Status> {
    let conn = data.conn()?;
    let total = schema::total();
    let card = store::meta(&conn)?;
    let mut status = Status { phase: Phase::Idle, done: 0, total, error: None, started_at: None, card: card.clone(), pending: 0, threshold: 0, stale: false, language_changed: false, tagging_ready: false };
    if let Some(job) = store::job(&conn)? {
        status.phase = match job.state {
            store::JobState::Running => Phase::Running,
            store::JobState::Paused => Phase::Paused,
        };
        status.done = store::staged(&conn)?.len().min(total);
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

pub fn emit(app: &AppHandle, data: &UserData) {
    if let Ok(mut status) = status(data) {
        status.tagging_ready = tauri::Manager::try_state::<AppState>(app).map(|s| crate::tagging::ready(&s.models_dir)).unwrap_or(false);
        crate::alerts::emit_shown(app, &data.profile_id, STATUS_EVENT, status);
    }
}

#[derive(Default)]
pub struct Engraver {
    generation: AtomicU64,
    latest: Mutex<HashMap<String, u64>>,
    runs: Mutex<HashMap<String, (u64, CancellationToken)>>,
    commit: Mutex<()>,
}

pub struct Launch {
    pub app: AppHandle,
    pub state: AppState,
    pub data: Arc<UserData>,
    pub persona: Persona,
}

impl Engraver {
    pub fn running(&self, profile: &str) -> bool {
        crate::state::lock(&self.runs).contains_key(profile)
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

    pub fn spawn(&self, launch: Launch) {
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
        let lang = crate::state::lang_of(&launch.app, &profile);
        tauri::async_runtime::spawn(crate::i18n::scope(lang, async move {
            let engraver = &launch.state.engrave;
            run(&launch, generation, token).await;
            {
                let mut runs = crate::state::lock(&engraver.runs);
                if runs.get(&profile).is_some_and(|(g, _)| *g == generation) {
                    runs.remove(&profile);
                }
            }
            if engraver.current(&profile, generation) {
                emit(&launch.app, &launch.data);
            }
        }));
    }

    fn stage(&self, generation: u64, data: &UserData, section: &str, values: &card::Values) -> AppResult<bool> {
        let _commit = crate::state::lock(&self.commit);
        if !self.current(&data.profile_id, generation) {
            return Ok(false);
        }
        store::stage(&*data.conn()?, section, values)?;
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
                let _ = store::set_job(&conn, &job);
            }
        }
    }

    fn publish(&self, generation: u64, data: &UserData, provider: &str, model: &str) -> AppResult<bool> {
        let _commit = crate::state::lock(&self.commit);
        if !self.current(&data.profile_id, generation) {
            return Ok(false);
        }
        store::publish(&*data.conn()?, store::Publish { provider, model, now: crate::commands::now_ms() })?;
        Ok(true)
    }
}

pub fn concurrency(provider: Provider) -> usize {
    match provider {
        Provider::Claude | Provider::Codex => 4,
        Provider::Api => 8,
    }
}

async fn sleep_or_cancel(token: &CancellationToken, duration: Duration) -> bool {
    tokio::select! {
        _ = token.cancelled() => false,
        _ = tokio::time::sleep(duration) => true,
    }
}

async fn ready_backend(launch: &Launch, settings: &ChatSettings, token: &CancellationToken) -> Result<Backend, Option<String>> {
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

struct Shared<'a> {
    launch: &'a Launch,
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

impl Shared<'_> {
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

async fn run_once(shared: &Shared<'_>, workdir: &std::path::Path, tag: &str, text: String) -> (crate::chat::TurnOutcome, String) {
    let prompt_path = workdir.join(format!("engrave-{}-{tag}.md", shared.generation));
    let rc = RunContext {
        settings: shared.settings,
        prompt: shared.system,
        prompt_path: &prompt_path,
        workdir,
        token: shared.token.child_token(),
        max_turns: MAX_TURNS,
        reminder: crate::i18n::t_in(shared.lang, "ai.engrave.reminder"),
    };
    let mut answer = agent::Answer::default();
    let outcome = crate::chat::run_backend(shared.backend, &rc, None, TurnInput { text, images: Vec::new(), history: None }, Vec::new(), &mut |event| answer.apply(event)).await;
    let _ = std::fs::remove_file(&prompt_path);
    if let Some(session) = outcome.session.clone() {
        tauri::async_runtime::spawn(crate::chat::engine::forget(vec![(shared.backend.provider().as_str().to_string(), session)], vec![workdir.to_path_buf()], crate::chat::engine::Home::of(&shared.launch.data)));
    }
    (outcome, answer.text())
}

async fn shorten(shared: &Shared<'_>, section: &schema::Section, workdir: &std::path::Path, values: card::Values) -> card::Values {
    let long = card::overflow(section, &values);
    if long.is_empty() || shared.stopped() {
        return values;
    }
    let (outcome, text) = run_once(shared, workdir, &format!("{}-short", section.key), agent::shorten_task(section, &values, &long, shared.lang)).await;
    if !outcome.ok || shared.stopped() {
        return values;
    }
    match card::parse(&text, section, true) {
        Ok(shorter) if card::keeps_every_field(&values, &shorter) => shorter,
        _ => values,
    }
}

async fn run_section(shared: &Shared<'_>, section: &schema::Section) {
    let workdir = crate::chat::chat_dir(&shared.launch.data).join("workspace");
    let _ = std::fs::create_dir_all(&workdir);
    let mut problem: Option<card::ParseError> = None;
    let mut last_error = String::new();
    for attempt in 0..ATTEMPTS {
        if shared.stopped() {
            return;
        }
        if attempt > 0 && !sleep_or_cancel(shared.token, Duration::from_secs(5 * attempt as u64)).await {
            return;
        }
        let mut text = agent::task(section, shared.answers, shared.lang);
        if let Some(p) = &problem {
            text.push_str("\n\n");
            text.push_str(&agent::retry_note(shared.lang, p));
        }
        let (outcome, answer) = run_once(shared, &workdir, &format!("{}-{attempt}", section.key), text).await;
        if outcome.stopped || shared.stopped() {
            return;
        }
        if outcome.needs_login {
            shared.fail(outcome.error.unwrap_or_else(|| crate::t!("core.engrave.model_unavailable")));
            return;
        }
        if !outcome.ok {
            last_error = outcome.error.unwrap_or_else(|| crate::t!("core.engrave.no_answer"));
            problem = None;
            continue;
        }
        match card::parse(&answer, section, attempt + 1 < ATTEMPTS) {
            Ok(values) => {
                let values = shorten(shared, section, &workdir, values).await;
                if shared.stopped() {
                    return;
                }
                match shared.launch.state.engrave.stage(shared.generation, &shared.launch.data, &section.key, &values) {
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

async fn run(launch: &Launch, generation: u64, token: CancellationToken) {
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
    let backend = match ready_backend(launch, &settings, &token).await {
        Ok(b) => b,
        Err(Some(message)) => return engraver.pause(generation, data, message),
        Err(None) => return,
    };
    if !engraver.current(&data.profile_id, generation) {
        return;
    }
    sweep_prompts(&crate::chat::chat_dir(data).join("workspace"));
    let lang = crate::i18n::parse_or_default(&job.lang);
    let prepared = data.conn().and_then(|conn| Ok((agent::answers(&conn)?, store::staged(&conn)?)));
    let (answers, staged) = match prepared {
        Ok(p) => p,
        Err(err) => return engraver.pause(generation, data, err.to_string()),
    };
    let system = match crate::chat::render_engrave_prompt(data, &launch.persona, &settings, lang) {
        Ok(s) => s,
        Err(err) => return engraver.pause(generation, data, err.to_string()),
    };
    let provider = backend.provider();
    let model = backend.model_label(&settings);
    let shared = Shared { launch, generation, token: &token, backend: &backend, settings: &settings, system: &system, lang, answers: &answers, halt: AtomicBool::new(false), failure: Mutex::new(None) };
    let pending: Vec<&schema::Section> = schema::sections().iter().filter(|g| !staged.contains(&g.key)).collect();
    futures_util::stream::iter(pending).for_each_concurrent(concurrency(provider), |section| run_section(&shared, section)).await;
    if token.is_cancelled() || !engraver.current(&data.profile_id, generation) {
        return;
    }
    if let Some(message) = crate::state::lock(&shared.failure).take() {
        return engraver.pause(generation, data, message);
    }
    let complete = data.conn().and_then(|c| store::staged(&c)).map(|s| s.len() == schema::total()).unwrap_or(false);
    if !complete {
        return engraver.pause(generation, data, crate::t!("core.engrave.incomplete"));
    }
    if let Err(err) = retag(launch, lang).await {
        return engraver.pause(generation, data, err.to_string());
    }
    if token.is_cancelled() || !engraver.current(&data.profile_id, generation) {
        return;
    }
    if let Err(err) = engraver.publish(generation, data, provider.as_str(), &model) {
        engraver.pause(generation, data, err.to_string());
    }
}

async fn retag(launch: &Launch, lang: Lang) -> AppResult<()> {
    let tagger = crate::tagging::shared(&launch.state.models_dir)?.ok_or_else(|| AppError::Validation(crate::t!("core.engrave.tagging_missing")))?;
    let client = launch.state.search.client().ok_or_else(|| AppError::Model(crate::t!("core.engrave.search_unavailable")))?;
    crate::i18n::scope(lang, crate::search::tags::retag_records(&client, &launch.data, &tagger)).await?;
    launch.state.search.poke();
    Ok(())
}

pub fn begin(data: &UserData, now: i64) -> AppResult<()> {
    let conn = data.conn()?;
    if store::job(&conn)?.is_some() {
        return Err(AppError::Validation(crate::t!("core.engrave.already_running")));
    }
    let snapshot = ledger::snapshot(&conn)?;
    let job = store::Job { id: crate::chat::store::new_id(), started_at: now, lang: crate::i18n::current().code().to_string(), state: store::JobState::Running, error: None };
    store::begin(&conn, &job, &snapshot)
}

pub fn reopen(data: &UserData) -> AppResult<()> {
    let conn = data.conn()?;
    let mut job = store::job(&conn)?.ok_or_else(|| AppError::Validation(crate::t!("core.engrave.nothing_to_resume")))?;
    job.state = store::JobState::Running;
    job.error = None;
    store::set_job(&conn, &job)
}

pub fn resume_pending(app: &AppHandle, state: &AppState, data: Arc<UserData>) {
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

    fn temp_data(tag: &str) -> Arc<UserData> {
        let root = std::env::temp_dir().join(format!("bs-engrave-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let profile = "0123456789abcdef0123456789abcdef";
        Arc::new(UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap())
    }

    fn persona() -> Persona {
        Persona { name: "Deniz Leyla Aksu".into(), birth_date: Some("1988-11-17".into()), gender: Default::default() }
    }

    fn finish_all(data: &UserData) {
        let conn = data.conn().unwrap();
        for section in schema::sections() {
            let mut values = vec![Value::Null; section.fields.len()];
            if section.key == "C01.01" {
                values[0] = json!("Deniz Leyla Aksu; gündelikte Deniz.");
            }
            store::stage(&conn, &section.key, &values).unwrap();
        }
        store::publish(&conn, store::Publish { provider: "claude", model: "claude-haiku-5-5", now: 2 }).unwrap();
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
        assert_eq!((running.phase, running.done, running.total), (Phase::Running, 1, schema::total()));
        let building = crate::chat::render_prompt(&data, &persona(), &settings, &crate::agent::Viewer::anonymous()).unwrap();
        assert!(!building.contains(&heading) && building.contains(&t_in(lang, "ai.engrave.prompt.recall_plain")), "a card being built never reaches the prompt");

        finish_all(&data);
        let engraved = crate::chat::render_prompt(&data, &persona(), &settings, &crate::agent::Viewer::anonymous()).unwrap();
        assert!(!engraved.contains("{{"));
        let at = engraved.find(&heading).expect("the card section is in the prompt");
        assert!(engraved[..at].contains(&t_in(lang, "ai.mcp.who_heading")) && engraved[at..].contains("Deniz Leyla Aksu; gündelikte Deniz."));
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
}
