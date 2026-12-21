use std::collections::BTreeMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use futures_util::StreamExt;
use rusqlite::{params, Connection};
use tauri::Runtime;
use tokio_util::sync::CancellationToken;

use super::{agent, concurrency, emit, ready_backend, Launch};
use crate::chat::{Backend, ChatSettings, RunContext, TurnInput};
use crate::error::AppResult;
use crate::i18n::Lang;
use crate::style::label::{self, Flaw};
use crate::style::store;
use crate::style::units::Unit;

const KIND_BATCH: usize = 5;
const MAX_TURNS: u32 = 4;

struct Labeller<'a, R: Runtime> {
    launch: &'a Launch<R>,
    settings: &'a ChatSettings,
    token: &'a CancellationToken,
    backend: &'a Backend,
    lang: Lang,
    generation: u64,
    system: String,
    model: String,
    workdir: std::path::PathBuf,
    halt: AtomicBool,
    failure: Mutex<Option<String>>,
}

impl<R: Runtime> Labeller<'_, R> {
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

    async fn ask(&self, system: &str, tag: &str, text: String) -> (crate::chat::TurnOutcome, String) {
        let prompt_path = self.workdir.join(format!("engrave-{}-style-{tag}.md", self.generation));
        let rc = RunContext { settings: self.settings, prompt: system, prompt_path: &prompt_path, workdir: &self.workdir, token: self.token.child_token(), max_turns: MAX_TURNS, reminder: String::new() };
        let mut answer = agent::Answer::default();
        let outcome = crate::chat::run_backend(self.backend, &rc, None, TurnInput { text, images: Vec::new(), history: None }, Vec::new(), &mut |event| answer.apply(event)).await;
        let _ = std::fs::remove_file(&prompt_path);
        if let Some(session) = outcome.session.clone() {
            tauri::async_runtime::spawn(crate::chat::engine::forget(vec![(self.backend.provider().as_str().to_string(), session)], vec![self.workdir.clone()], crate::chat::engine::Home::of(&self.launch.data)));
        }
        (outcome, answer.text())
    }

    fn unreachable(&self, detail: String) {
        let section = crate::i18n::t_in(self.lang, "core.engrave.style_section");
        self.fail(crate::t!("core.engrave.section_failed", section = section, detail = detail));
    }

    async fn batch(&self, units: Vec<Unit>) {
        let tag = units.first().map(|u| crate::style::units::hash(&format!("{}:{}", u.record_key, u.ord))[..12].to_string()).unwrap_or_default();
        let mut open = units;
        let mut flaws: BTreeMap<usize, Flaw> = BTreeMap::new();
        let mut answered = false;
        let mut last_error = String::new();
        for attempt in 0..=label::RETRIES {
            if self.stopped() {
                return;
            }
            let refs: Vec<&Unit> = open.iter().collect();
            let mut text = label::task(self.lang, &refs);
            if !flaws.is_empty() {
                text = format!("{}\n\n{text}", label::retry_note(self.lang, &flaws));
            }
            let (outcome, answer) = self.ask(&self.system, &format!("{tag}-{attempt}"), text).await;
            if outcome.stopped || self.stopped() {
                return;
            }
            if outcome.needs_login() {
                self.fail(outcome.error.unwrap_or_else(|| crate::t!("core.engrave.model_unavailable")));
                return;
            }
            if !outcome.ok {
                last_error = outcome.error.unwrap_or_else(|| crate::t!("core.engrave.no_answer"));
                flaws.clear();
                continue;
            }
            answered = true;
            let read = label::read(&answer, open.len());
            let mut next = Vec::new();
            let mut next_flaws = BTreeMap::new();
            let now = crate::commands::now_ms();
            let written = self.launch.data.conn().and_then(|conn| {
                crate::db::atomically(&conn, || {
                    for (unit, result) in open.drain(..).zip(read) {
                        match result {
                            Ok(ids) => store::label(&conn, &unit, Some(&ids), &self.model, now)?,
                            Err(flaw) => {
                                next_flaws.insert(next.len() + 1, flaw);
                                next.push(unit);
                            }
                        }
                    }
                    store::rebuild(&conn)
                })
            });
            if let Err(err) = written {
                self.fail(err.to_string());
                return;
            }
            emit(&self.launch.app, &self.launch.data);
            open = next;
            flaws = next_flaws;
            if open.is_empty() {
                return;
            }
        }
        if !answered {
            self.unreachable(last_error);
            return;
        }
        let now = crate::commands::now_ms();
        let skipped = self.launch.data.conn().and_then(|conn| crate::db::atomically(&conn, || open.iter().try_for_each(|unit| store::label(&conn, unit, None, &self.model, now))));
        if let Err(err) = skipped {
            self.fail(err.to_string());
            return;
        }
        emit(&self.launch.app, &self.launch.data);
    }

    async fn kinds(&self, items: Vec<Untyped>) {
        let system = crate::i18n::t_in(self.lang, "ai.style.kind.system");
        let listed: Vec<(String, String, String)> = items.iter().map(|w| (w.title.clone(), w.platform.clone(), w.body.clone())).collect();
        let mut last_error = String::new();
        for attempt in 0..=label::RETRIES {
            if self.stopped() {
                return;
            }
            let (outcome, answer) = self.ask(&system, &format!("kind-{}-{attempt}", &items[0].id[..8]), label::kind_task(self.lang, &listed)).await;
            if outcome.stopped || self.stopped() {
                return;
            }
            if outcome.needs_login() {
                self.fail(outcome.error.unwrap_or_else(|| crate::t!("core.engrave.model_unavailable")));
                return;
            }
            if !outcome.ok {
                last_error = outcome.error.unwrap_or_else(|| crate::t!("core.engrave.no_answer"));
                continue;
            }
            let read = label::read_kinds(&answer, items.len());
            if read.iter().all(Option::is_none) {
                continue;
            }
            let applied = self.launch.data.conn().and_then(|conn| {
                for (item, kind) in items.iter().zip(read) {
                    if let Some((channel, target)) = kind {
                        conn.execute("UPDATE writings SET style_channel = ?2, style_target = ?3, style_by = 'engrave' WHERE id = ?1 AND style_by IS NULL", params![item.id, channel.key(), target])?;
                    }
                }
                Ok(())
            });
            if let Err(err) = applied {
                self.fail(err.to_string());
            }
            return;
        }
        if !last_error.is_empty() {
            self.unreachable(last_error);
        }
    }
}

pub struct Untyped {
    pub id: String,
    pub title: String,
    pub platform: String,
    pub body: String,
}

pub fn untyped(conn: &Connection) -> AppResult<Vec<Untyped>> {
    let mut stmt = conn.prepare("SELECT id, COALESCE(title, ''), COALESCE(platform, ''), body FROM writings WHERE category = 'diger' AND style_by IS NULL ORDER BY created_at, id")?;
    let rows = stmt.query_map([], |r| Ok(Untyped { id: r.get(0)?, title: r.get(1)?, platform: r.get(2)?, body: r.get(3)? }))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub(super) async fn run<R: Runtime>(launch: &Launch<R>, settings: &ChatSettings, token: &CancellationToken, lang: Lang, generation: u64) -> Option<String> {
    let data = &launch.data;
    let now = crate::commands::now_ms();
    let (synced, waiting) = match data.conn().and_then(|c| Ok((store::sync(&c, now)?, untyped(&c)?))) {
        Ok(found) => found,
        Err(err) => return Some(err.to_string()),
    };
    if synced.is_empty() && waiting.is_empty() {
        return None;
    }
    let backend = match ready_backend(launch, settings, token).await {
        Ok(b) => b,
        Err(message) => return message,
    };
    if token.is_cancelled() || !launch.state.engrave.current(&data.profile_id, generation) {
        return None;
    }
    let workdir = crate::chat::chat_dir(data).join("workspace");
    let _ = std::fs::create_dir_all(&workdir);
    let labeller = Labeller {
        launch,
        settings,
        token,
        backend: &backend,
        lang,
        generation,
        system: label::system(lang),
        model: backend.model_label(settings),
        workdir,
        halt: AtomicBool::new(false),
        failure: Mutex::new(None),
    };
    let lanes = concurrency(backend.provider());
    let mut groups: Vec<Vec<Untyped>> = Vec::new();
    for item in waiting {
        match groups.last_mut() {
            Some(group) if group.len() < KIND_BATCH => group.push(item),
            _ => groups.push(vec![item]),
        }
    }
    futures_util::stream::iter(groups).for_each_concurrent(lanes, |group| labeller.kinds(group)).await;
    if let Some(message) = crate::state::lock(&labeller.failure).take() {
        return Some(message);
    }
    let pending = match data.conn().and_then(|c| store::sync(&c, crate::commands::now_ms())) {
        Ok(s) => s,
        Err(err) => return Some(err.to_string()),
    };
    let batches: Vec<Vec<Unit>> = pending.chunks(store::BATCH).map(<[Unit]>::to_vec).collect();
    futures_util::stream::iter(batches).for_each_concurrent(lanes, |batch| labeller.batch(batch)).await;
    let failure = crate::state::lock(&labeller.failure).take();
    if let Err(err) = data.conn().and_then(|c| store::sync(&c, crate::commands::now_ms())) {
        return Some(failure.unwrap_or_else(|| err.to_string()));
    }
    emit(&launch.app, data);
    failure
}
