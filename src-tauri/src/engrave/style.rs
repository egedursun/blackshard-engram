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
use crate::style::sample;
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
        let rc = RunContext { settings: self.settings, prompt: system, prompt_path: &prompt_path, workdir: &self.workdir, token: self.token.child_token(), max_turns: MAX_TURNS, reminder: String::new(), observe: None, busy: None };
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
        let mut unanswered = false;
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
            if outcome.stopped || self.token.is_cancelled() {
                return;
            }
            if outcome.needs_login() {
                self.fail(outcome.error.unwrap_or_else(|| crate::t!("core.engrave.model_unavailable")));
                return;
            }
            if !outcome.ok {
                last_error = outcome.error.unwrap_or_else(|| crate::t!("core.engrave.no_answer"));
                unanswered = true;
                continue;
            }
            answered = true;
            unanswered = false;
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
        if !answered || unanswered {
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

fn plan(conn: &Connection, lanes: usize) -> AppResult<(Vec<Unit>, Vec<sample::Batch>)> {
    let (units, _) = store::sync_all(conn, crate::commands::now_ms())?;
    let batches = sample::plan(conn, &units, lanes)?;
    Ok((units, batches))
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
    let lanes_hint = concurrency(settings.provider);
    let (planned, waiting) = match data.conn().and_then(|c| Ok((plan(&c, lanes_hint)?.1, untyped(&c)?))) {
        Ok(found) => found,
        Err(err) => return Some(err.to_string()),
    };
    if planned.is_empty() && waiting.is_empty() {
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
    loop {
        if labeller.stopped() {
            break;
        }
        let (units, batches) = match data.conn().and_then(|c| plan(&c, lanes)) {
            Ok(round) => round,
            Err(err) => return Some(err.to_string()),
        };
        if batches.is_empty() {
            break;
        }
        futures_util::stream::iter(batches.iter().map(|b| b.units.clone())).for_each_concurrent(lanes, |batch| labeller.batch(batch)).await;
        if token.is_cancelled() || !launch.state.engrave.current(&data.profile_id, generation) {
            break;
        }
        if let Err(err) = data.conn().and_then(|c| sample::checkpoint(&c, &units, &batches)) {
            labeller.fail(err.to_string());
        }
    }
    let failure = crate::state::lock(&labeller.failure).take();
    if let Err(err) = data.conn().and_then(|c| store::sync(&c, crate::commands::now_ms())) {
        return Some(failure.unwrap_or_else(|| err.to_string()));
    }
    emit(&launch.app, data);
    failure
}

#[cfg(test)]
pub(super) mod tests {
    use std::sync::atomic::AtomicUsize;
    use std::sync::Arc;

    use serde_json::{json, Value};

    use super::super::{begin, store as card_store, Engraver};
    use super::*;
    use crate::style::units;

    type Reply = Arc<dyn Fn(&str, usize) -> Option<String> + Send + Sync>;

    struct Gateway {
        base: String,
        served: Arc<AtomicUsize>,
        bodies: Arc<Mutex<Vec<String>>>,
    }

    fn gateway(reply: Reply) -> Gateway {
        use axum::http::{header, StatusCode};
        use axum::response::IntoResponse;
        let served = Arc::new(AtomicUsize::new(0));
        let bodies = Arc::new(Mutex::new(Vec::new()));
        let (count, seen) = (Arc::clone(&served), Arc::clone(&bodies));
        let app = axum::Router::new().route(
            "/v1/chat/completions",
            axum::routing::post(move |body: String| {
                let n = count.fetch_add(1, Ordering::SeqCst);
                crate::state::lock(&seen).push(body.clone());
                let answer = reply(&body, n);
                async move {
                    match answer {
                        None => (StatusCode::BAD_REQUEST, "{\"error\":{\"message\":\"bad request\"}}").into_response(),
                        Some(text) => {
                            let stream = format!("data: {}\n\ndata: {}\n\ndata: [DONE]\n\n", json!({ "choices": [{ "delta": { "content": text } }] }), json!({ "choices": [{ "delta": {}, "finish_reason": "stop" }] }));
                            ([(header::CONTENT_TYPE, "text/event-stream")], stream).into_response()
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
        Gateway { base, served, bodies }
    }

    fn all_valid(ids: &'static [&'static str]) -> Reply {
        Arc::new(move |body: &str, _| {
            let count = (1..=5).take_while(|n| body.contains(&format!("\\\"{n}\\\": [\\\"…\\\"]"))).count();
            let map: serde_json::Map<String, Value> = (1..=count.max(1)).map(|n| (n.to_string(), json!(ids))).collect();
            Some(Value::Object(map).to_string())
        })
    }

    struct Rig {
        data: Arc<crate::user_data::UserData>,
        ipc: crate::testdir::Ipc,
        signed: crate::testdir::Signed,
    }

    impl Rig {
        fn new(tag: &str) -> Rig {
            let signed = crate::testdir::Signed::new(tag);
            let ipc = crate::testdir::Ipc::new(&signed.state, tauri::generate_handler![]);
            let data = signed.data();
            Rig { data, ipc, signed }
        }

        fn launch(&self, base: &str) -> Launch<crate::testdir::Mock> {
            *crate::state::lock(&self.signed.state.engrave.gateway) = Some(base.to_string());
            Launch { app: self.ipc.app.handle().clone(), state: self.signed.state.clone(), data: self.signed.data(), persona: crate::chat::Persona { name: "Elif".into(), birth_date: Some("1980-01-01".into()), gender: Default::default() } }
        }

        fn run(&self, base: &str, generation: u64) -> Option<String> {
            let launch = self.launch(base);
            let engraver: &Engraver = &launch.state.engrave;
            crate::state::lock(&engraver.latest).insert(launch.data.profile_id.clone(), generation);
            tauri::async_runtime::block_on(run(&launch, &ChatSettings::default(), &CancellationToken::new(), Lang::Tr, generation))
        }

        fn conn(&self) -> crate::user_data::Conn<'_> {
            self.data.conn().unwrap()
        }

        fn memory(&self, text: &str) -> String {
            let id = crate::commands::common::new_id();
            let when = crate::memory::resolve("2015", Some("1980-01-01")).unwrap();
            crate::memory::set_manual_text(&self.conn(), crate::memory::Book::Memories, &id, &when, text, 3, 1).unwrap();
            id
        }

        fn progress(&self) -> store::Progress {
            store::progress(&self.conn(), crate::commands::now_ms()).unwrap()
        }
    }

    fn paragraphs(n: usize) -> String {
        (0..n).map(|i| format!("Paragraf numarası {i}.")).collect::<Vec<_>>().join("\n\n")
    }

    #[test]
    fn engrave_labels_five_paragraphs_a_call_with_the_same_prefix_and_asks_nothing_when_all_are_labelled() {
        let rig = Rig::new("style-engrave");
        rig.memory(&paragraphs(7));
        let gate = gateway(all_valid(&["ENI-01.1"]));
        assert_eq!(rig.run(&gate.base, 1), None);
        assert_eq!(gate.served.load(Ordering::SeqCst), 2, "seven paragraphs, two calls");
        assert_eq!(rig.progress(), store::Progress { labelled: 7, total: 7, skipped: 0, pending: 0, calls: 0, needed: 7, sampled: 0, forms: 1 });
        let bodies = crate::state::lock(&gate.bodies).clone();
        let system = |b: &str| serde_json::from_str::<Value>(b).unwrap()["messages"][0]["content"].as_str().unwrap_or_default().to_string();
        assert_eq!(system(&bodies[0]), system(&bodies[1]), "every call starts with the same rules and schema");
        assert!(system(&bodies[0]).contains("## Şema"), "the app language");
        let model: String = rig.conn().query_row("SELECT DISTINCT model FROM style_labels", [], |r| r.get(0)).unwrap();
        assert_eq!(model, "test/model");
        assert_eq!(store::profile(&rig.conn(), "long:self").unwrap(), vec![("ENI-01.1".into(), 7, 7)]);
        assert_eq!(rig.run(&gate.base, 2), None);
        assert_eq!(gate.served.load(Ordering::SeqCst), 2, "nothing new, nothing asked");
    }

    #[test]
    fn an_invalid_paragraph_is_asked_again_alone_and_skipped_after_three_retries() {
        let rig = Rig::new("style-retry");
        rig.memory(&paragraphs(2));
        let gate = gateway(Arc::new(|body: &str, n| {
            Some(match n {
                0 => json!({ "1": ["ENI-01.1"], "2": ["TNM-03.1", "TNM-03.3"] }).to_string(),
                _ => {
                    assert!(body.contains("TNM-03.3") && !body.contains("\\\"2\\\": [\\\"…\\\"]"), "only the invalid paragraph comes back, with the reason");
                    json!({ "1": ["TNM-03.1"] }).to_string()
                }
            })
        }));
        assert_eq!(rig.run(&gate.base, 1), None);
        assert_eq!(gate.served.load(Ordering::SeqCst), 2);
        assert_eq!(rig.progress().labelled, 2);

        let rig = Rig::new("style-skip");
        rig.memory(&paragraphs(3));
        let gate = gateway(Arc::new(|_: &str, _| Some("{\"1\": [\"YOK-1.1\"], \"2\": \"x\", \"3\": []}".into())));
        assert_eq!(rig.run(&gate.base, 1), None, "skipping is not a failure");
        assert_eq!(gate.served.load(Ordering::SeqCst), 1 + label::RETRIES, "one try and three retries");
        assert_eq!(rig.progress(), store::Progress { labelled: 1, total: 3, skipped: 2, pending: 0, calls: 0, needed: 1, sampled: 0, forms: 1 });
        assert_eq!(rig.run(&gate.base, 2), None);
        assert_eq!(gate.served.load(Ordering::SeqCst), 1 + label::RETRIES, "skipped paragraphs wait for a change, not for the next run");
    }

    #[test]
    fn a_model_that_never_answers_stops_the_labelling_with_a_reason_and_the_labels_already_made_survive_a_cancel() {
        let rig = Rig::new("style-pause");
        rig.memory(&paragraphs(6));
        let half = gateway(Arc::new(|body: &str, _| body.contains("\\\"5\\\": [\\\"…\\\"]").then(|| json!({ "1": [], "2": [], "3": [], "4": [], "5": [] }).to_string())));
        let failure = rig.run(&half.base, 1).expect("the labelling stops with a reason");
        assert!(failure.contains(&crate::i18n::t_in(Lang::Tr, "core.engrave.style_section")), "{failure}");
        assert_eq!(half.served.load(Ordering::SeqCst), 2 + label::RETRIES, "the batch that got no answer was tried four times");
        assert_eq!(rig.progress(), store::Progress { labelled: 5, total: 6, skipped: 0, pending: 1, calls: 1, needed: 6, sampled: 0, forms: 1 });
        let data = rig.signed.data();
        begin(&data, 3).unwrap();
        rig.signed.state.engrave.cancel(&data).unwrap();
        assert!(card_store::job(&rig.conn()).unwrap().is_none());
        assert_eq!(rig.progress().labelled, 5, "cancelling Engrave keeps the labels");
        let good = gateway(all_valid(&[]));
        assert_eq!(rig.run(&good.base, 4), None);
        assert_eq!(good.served.load(Ordering::SeqCst), 1, "the next run continues from the remaining paragraph");
        assert_eq!(rig.progress().pending, 0);
    }

    #[test]
    fn a_model_that_stops_answering_after_an_invalid_reply_leaves_the_paragraph_pending_not_skipped() {
        let rig = Rig::new("style-transport");
        rig.memory(&paragraphs(2));
        let gate = gateway(Arc::new(|_: &str, n| (n == 0).then(|| json!({ "1": ["ENI-01.1"], "2": ["TNM-03.1", "TNM-03.3"] }).to_string())));
        let failure = rig.run(&gate.base, 1).expect("the labelling stops with a reason");
        assert!(failure.contains(&crate::i18n::t_in(Lang::Tr, "core.engrave.style_section")), "{failure}");
        assert_eq!(gate.served.load(Ordering::SeqCst), 1 + label::RETRIES);
        assert_eq!(rig.progress(), store::Progress { labelled: 1, total: 2, skipped: 0, pending: 1, calls: 1, needed: 2, sampled: 0, forms: 1 }, "a missing answer is not an invalid one");
        let good = gateway(all_valid(&[]));
        assert_eq!(rig.run(&good.base, 2), None);
        assert_eq!(good.served.load(Ordering::SeqCst), 1, "the next run labels the paragraph");
        assert_eq!(rig.progress().pending, 0);
    }

    #[test]
    fn engrave_types_a_diger_piece_but_never_overrides_the_owner() {
        let rig = Rig::new("style-kinds");
        let conn = rig.conn();
        let piece = |body: &str| {
            let input = crate::writing::WritingInput { category: "diger".into(), title: Some("Başlık".into()), platform: None, written_on: None, body: body.into(), source_name: None, source_kind: None, source_format: None, links: Vec::new() };
            let id = crate::commands::common::new_id();
            crate::writing::insert(&conn, &id, &crate::writing::clean(input, None).unwrap(), 1).unwrap();
            id
        };
        let mine = piece("Benim seçtiğim.");
        let theirs = piece("Engrave seçsin.");
        crate::writing::set_style(&conn, &mine, None, Some("public"), "owner").unwrap();
        let labels = all_valid(&["ENI-01.1"]);
        let gate = gateway(Arc::new(move |body: &str, n| {
            if body.contains("\\\"channel\\\"") {
                assert!(body.contains("Engrave seçsin.") && !body.contains("Benim seçtiğim."), "the owner's choice is never asked again");
                return Some(json!({ "1": { "channel": "chat", "target": "self" } }).to_string());
            }
            labels(body, n)
        }));
        assert_eq!(rig.run(&gate.base, 1), None);
        let row = |id: &str| crate::writing::get(&conn, id).unwrap().unwrap();
        assert_eq!((row(&theirs).style_channel, row(&theirs).style_target, row(&theirs).style_by), (Some("long".into()), Some("self".into()), Some("engrave".into())));
        assert_eq!((row(&mine).style_target, row(&mine).style_by), (Some("public".into()), Some("owner".into())));
        let mut people = units::People::new(&conn);
        assert_eq!(units::of_record(&conn, &format!("writing:{theirs}"), &mut people).unwrap()[0].form, Some(units::Form::Own));
        let forms: Vec<Option<String>> = conn.prepare("SELECT form FROM style_labels ORDER BY form").unwrap().query_map([], |r| r.get(0)).unwrap().map(Result::unwrap).collect();
        assert_eq!(forms, vec![Some("long:public".into()), Some("long:self".into())]);
        assert!(untyped(&conn).unwrap().is_empty());
    }

    #[test]
    fn the_engrave_status_reports_the_style_progress() {
        let rig = Rig::new("style-status");
        rig.memory(&paragraphs(11));
        let status = super::super::status(&rig.signed.data()).unwrap();
        assert_eq!(status.style, store::Progress { labelled: 0, total: 11, skipped: 0, pending: 11, calls: 3, needed: 11, sampled: 0, forms: 1 });
        let value = serde_json::to_value(&status).unwrap();
        assert_eq!(value["style"], json!({ "labelled": 0, "total": 11, "skipped": 0, "pending": 11, "calls": 3, "needed": 11, "sampled": 0, "forms": 1 }));
    }

    pub(crate) fn asked(body: &str) -> Vec<String> {
        let Some(text) = serde_json::from_str::<Value>(body).ok().and_then(|v| v["messages"].as_array().and_then(|m| m.iter().rev().find_map(|m| m["content"].as_str().filter(|c| c.contains("<<<")).map(str::to_string)))) else { return Vec::new() };
        text.split("<<<\n").skip(1).map(|part| part.split("\n>>>").next().unwrap_or_default().to_string()).collect()
    }

    pub(crate) fn marks(paragraph: &str) -> Vec<String> {
        paragraph.split('[').nth(1).and_then(|r| r.split(']').next()).unwrap_or_default().split_whitespace().map(str::to_string).collect()
    }

    pub(crate) fn truthful(body: &str) -> Option<String> {
        let map: serde_json::Map<String, Value> = asked(body).iter().enumerate().map(|(i, p)| ((i + 1).to_string(), json!(marks(p)))).collect();
        (!map.is_empty()).then(|| Value::Object(map).to_string())
    }

    pub(crate) fn marked(count: usize, seed: u64) -> Vec<String> {
        let rates = [("ENI-01.1", 0.5), ("ENI-04.1", 0.3), ("ENI-06.1", 0.15), ("SNI-10.1", 0.7), ("TNM-01.3", 0.9)];
        let mut rng = <rand::rngs::StdRng as rand::SeedableRng>::seed_from_u64(seed);
        (0..count)
            .map(|i| {
                let set: Vec<&str> = rates.iter().filter(|(_, r)| rand::RngExt::random_bool(&mut rng, *r)).map(|(id, _)| *id).collect();
                format!("Birim {i} [{}].", set.join(" "))
            })
            .collect()
    }

    fn texts(gate: &Gateway) -> Vec<String> {
        crate::state::lock(&gate.bodies).iter().flat_map(|b| asked(b)).collect()
    }

    #[test]
    fn a_big_form_is_sampled_with_a_fraction_of_the_calls_and_the_next_run_asks_nothing() {
        let rig = Rig::new("style-sampled");
        for chunk in marked(2_000, 5).chunks(200) {
            rig.memory(&chunk.join("\n\n"));
        }
        let before = rig.progress();
        assert_eq!(before.total, 2_000);
        assert!(before.needed < 1_000 && before.calls == before.needed.div_ceil(store::BATCH), "the start estimate is the sample: {before:?}");
        let gate = gateway(Arc::new(|body: &str, _| truthful(body)));
        assert_eq!(rig.run(&gate.base, 1), None);
        let after = rig.progress();
        let served = gate.served.load(Ordering::SeqCst);
        println!("style sampling through Engrave, 2,000 paragraphs: {served} calls, {} labelled", after.labelled);
        assert_eq!(served * store::BATCH, after.labelled, "every call labels five paragraphs");
        assert!(after.labelled < 1_000 && served < 2_000 / store::BATCH / 2, "{served} calls instead of {}", 2_000 / store::BATCH);
        assert_eq!((after.sampled, after.needed, after.pending, after.calls), (1, after.labelled, 0, 0));
        let asked = texts(&gate);
        assert_eq!(asked.len(), asked.iter().collect::<std::collections::BTreeSet<_>>().len(), "no paragraph is asked twice");
        assert_eq!(rig.run(&gate.base, 2), None);
        assert_eq!(gate.served.load(Ordering::SeqCst), served, "a sampled form asks nothing on the next run");
    }

    #[test]
    fn a_sampling_run_that_loses_its_model_stops_with_a_reason_and_the_next_one_goes_on_without_asking_again() {
        let rig = Rig::new("style-sampled-resume");
        for chunk in marked(2_000, 6).chunks(200) {
            rig.memory(&chunk.join("\n\n"));
        }
        let flaky = gateway(Arc::new(|body: &str, n| if n < 30 { truthful(body) } else { None }));
        let failure = rig.run(&flaky.base, 1).expect("the labelling stops with a reason");
        assert!(failure.contains(&crate::i18n::t_in(Lang::Tr, "core.engrave.style_section")), "{failure}");
        let kept = rig.progress().labelled;
        assert!(kept > 0 && kept <= 30 * store::BATCH, "{kept}");
        let first: std::collections::BTreeSet<String> = crate::state::lock(&flaky.bodies).iter().take(30).flat_map(|b| asked(b)).collect();
        let good = gateway(Arc::new(|body: &str, _| truthful(body)));
        assert_eq!(rig.run(&good.base, 2), None);
        let second = texts(&good);
        assert!(second.iter().all(|p| !first.contains(p)), "the second run never asks again what the first one labelled");
        assert_eq!(second.len(), second.iter().collect::<std::collections::BTreeSet<_>>().len());
        assert_eq!(first.len() + second.len(), rig.progress().labelled);
        assert!(rig.progress().sampled == 1 && rig.progress().pending == 0);
    }
}
