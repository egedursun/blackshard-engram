use std::sync::Arc;
use std::time::Duration;

use serde_json::json;
use tokio::sync::Notify;

use super::answered;
use super::body::{paced, scene};
use crate::protocol::{Body, JobKind, MessageStatus};
use crate::rules::{AGENT, MCP_PATH};
use crate::store::{self, NewJob};
use crate::testkit::{eventually, start_on, start_on_with, Fake, FakeTool, OwnedRuntime, Relay, Turn, WAIT};

fn runtime() -> tokio::runtime::Runtime {
    tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().unwrap()
}

#[tokio::test(flavor = "multi_thread")]
async fn a_restart_closes_the_worlds_own_running_jobs_so_later_chats_take_the_body_and_wakes_are_not_blocked() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("world.db");
    let rules = paced(100);
    let first = runtime();
    let w = start_on(rules, path.clone(), &first).await;
    let fake = Fake::start().await;
    let (c, token) = w.app.add_connection("ev", &fake.base_url).unwrap();
    fake.connect(&w.mcp(), &token).await.unwrap();
    let key = fake.key("k1", Some("p1"));
    let (cookie, world) = w.signed_in(c, &key).await;
    let mut s = w.screen(&cookie).await;
    answered(&mut s, "tanış").await;
    eventually("the person is learned", || w.world(world).unwrap().person_id.as_deref() == Some("p1")).await;
    fake.turn(Turn {
        answer: "yarım kalacak".into(),
        tools: vec![FakeTool {
            name: "web_search".into(),
            input: json!({ "query": "uzak" }),
            result: String::new(),
        }],
        ..Turn::default()
    });
    s.say(json!({ "type": "send", "text": "araştır" })).await;
    s.until("the walk", |v| v["event"]["type"] == "actor_move" && v["event"]["actor"] == AGENT)
        .await;
    let zombie = w
        .jobs(world)
        .into_iter()
        .find(|j| j.kind == JobKind::Chat && j.status == "running")
        .expect("the chat runs");
    assert_eq!(zombie.embodied, Body::Agent);
    assert!(w
        .activity(world)
        .iter()
        .any(|a| a.job_id.as_deref() == Some(zombie.id.as_str()) && a.status == "running"));
    tokio::task::spawn_blocking(move || first.shutdown_timeout(Duration::from_millis(100)))
        .await
        .unwrap();
    drop(w);
    let second = runtime();
    let w = start_on(rules, path.clone(), &second).await;
    let old = store::job(&w.app.db(), &zombie.id).unwrap().unwrap();
    assert_eq!(
        (old.status.as_str(), old.embodied),
        ("error", Body::None),
        "the world's own job ends with the server"
    );
    assert!(old.ended_at.is_some());
    assert!(w
        .activity(world)
        .iter()
        .filter(|a| a.job_id.as_deref() == Some(zombie.id.as_str()))
        .all(|a| a.status == "cancelled"));
    let answer = store::messages(&w.app.db(), zombie.conversation_id.unwrap())
        .unwrap()
        .into_iter()
        .rfind(|m| m.role == crate::protocol::Role::Agent)
        .unwrap();
    assert!(matches!(answer.status, MessageStatus::Partial | MessageStatus::Error), "{:?}", answer.status);
    assert!(w.logs.all().contains("jobs_closed_at_start"));
    fake.connect(&w.mcp(), &token).await.unwrap();
    let (cookie, again) = w.signed_in(c, &key).await;
    assert_eq!(again, world);
    let mut s = w.screen(&cookie).await;
    let second_answer = answered(&mut s, "ikinci").await;
    assert_eq!(second_answer["event"]["status"], "done");
    assert!(
        w.jobs(world).iter().all(|j| j.status != "running" || j.embodied != Body::Agent),
        "nobody holds the body once the second chat is over"
    );
    assert_ne!(w.app.wake_blocker(world, crate::db::now_ms()), Some("embodied"));
    let started = Arc::new(Notify::new());
    let hold = Arc::new(Notify::new());
    fake.turn(Turn {
        answer: "üçüncü cevap".into(),
        started: Some(started.clone()),
        hold: Some(hold.clone()),
        ..Turn::default()
    });
    s.say(json!({ "type": "send", "text": "üçüncü" })).await;
    tokio::time::timeout(WAIT, started.notified()).await.unwrap();
    eventually("the third chat takes the body", || {
        w.jobs(world)
            .iter()
            .any(|j| j.kind == JobKind::Chat && j.status == "running" && j.embodied == Body::Agent)
    })
    .await;
    hold.notify_one();
    s.until("the third answer", |v| {
        v["event"]["type"] == "message" && v["event"]["role"] == "agent" && v["event"]["text"] == "üçüncü cevap"
    })
    .await;
    assert_eq!(store::job(&w.app.db(), &zombie.id).unwrap().unwrap().status, "error");
    second.shutdown_background();
}

#[tokio::test(flavor = "multi_thread")]
async fn the_body_never_passes_to_a_world_job_that_nothing_here_is_answering() {
    let mut sc = scene(paced(20)).await;
    let c = store::add_conversation(&sc.w.app.db(), sc.world, "eski").unwrap();
    store::insert_job(
        &sc.w.app.db(),
        &NewJob {
            id: "orphan-chat",
            world_id: sc.world,
            connection_id: sc.c,
            blackshard_job_id: None,
            kind: JobKind::Chat,
            parent_job: None,
            run_id: None,
            helper_index: None,
            title: None,
            conversation_id: Some(c),
        },
    )
    .unwrap();
    let done = answered(&mut sc.s, "bir daha").await;
    assert_eq!(done["event"]["status"], "done");
    let orphan = store::job(&sc.w.app.db(), "orphan-chat").unwrap().unwrap();
    assert_eq!(orphan.embodied, Body::None, "a world job with no answer in flight is not handed the body");
    assert_eq!(sc.w.app.pass_body(&sc.w.app.db(), sc.world).unwrap(), None);
}

#[derive(Clone, Default)]
struct Ear(Arc<std::sync::atomic::AtomicUsize>);

impl rmcp::ClientHandler for Ear {
    async fn on_tool_list_changed(&self, _context: rmcp::service::NotificationContext<rmcp::service::RoleClient>) {
        self.0.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
    }
}

impl Ear {
    fn heard(&self) -> usize {
        self.0.load(std::sync::atomic::Ordering::SeqCst)
    }
}

fn pastimes(tools: &[rmcp::model::Tool]) -> Vec<String> {
    let live = tools.iter().find(|t| t.name == crate::living::LIVE).expect("live is offered");
    let kinds = &live.input_schema["properties"]["activities"]["items"]["properties"]["type"]["enum"];
    kinds.as_array().unwrap().iter().filter_map(|k| k.as_str().map(str::to_string)).collect()
}

fn bounded<T>(what: &str, answer: Result<T, tokio::time::error::Elapsed>) -> T {
    answer.unwrap_or_else(|_| panic!("{what} did not answer within {WAIT:?}"))
}

fn ear_client(url: String, token: &str) -> rmcp::transport::StreamableHttpClientTransport<reqwest::Client> {
    use rmcp::transport::streamable_http_client::{StreamableHttpClientTransport, StreamableHttpClientTransportConfig};
    let mut config = StreamableHttpClientTransportConfig::with_uri(url);
    config.custom_headers = std::collections::HashMap::from([(http::header::AUTHORIZATION, http::HeaderValue::from_str(&format!("Bearer {token}")).unwrap())]);
    StreamableHttpClientTransport::from_config(config)
}

#[tokio::test(flavor = "multi_thread")]
async fn a_restarted_world_tells_a_client_that_kept_its_session_to_list_the_tools_again() {
    use rmcp::ServiceExt;
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("world.db");
    let master = crate::vault::Memory::fresh().0;
    let first = OwnedRuntime::default();
    let w = start_on_with(paced(100), path.clone(), first.get(), Box::new(crate::vault::Memory(master.clone()))).await;
    let relay = Relay::to(w.addr).await;
    let fake = Fake::start().await;
    let (_, token) = w.app.add_connection("ev", &fake.base_url).unwrap();
    let ear = Ear::default();
    let client = bounded(
        "the first session",
        tokio::time::timeout(WAIT, ear.clone().serve(ear_client(relay.url(MCP_PATH), &token))).await,
    )
    .unwrap();
    let before = pastimes(&bounded("the first list", tokio::time::timeout(WAIT, client.list_all_tools()).await).unwrap());
    assert!(
        before.iter().any(|k| k == crate::life::TV) && before.iter().any(|k| k == crate::life::NAP),
        "{before:?}"
    );
    eventually("a new session is told the tool list", || ear.heard() >= 1).await;
    let told = ear.heard();
    drop(first);
    drop(w);
    let second = OwnedRuntime::default();
    let w = start_on_with(paced(100), path, second.get(), Box::new(crate::vault::Memory(master))).await;
    relay.point(w.addr);
    let params: rmcp::model::CallToolRequestParams =
        serde_json::from_value(json!({ "name": crate::living::LIVE, "arguments": { "activities": [{ "type": crate::life::TV }] } })).unwrap();
    bounded("the call after the restart", tokio::time::timeout(WAIT, client.peer().call_tool(params)).await).unwrap();
    eventually("the re-initialized session is told the tool list changed", || ear.heard() > told).await;
    let after = pastimes(&bounded("the second list", tokio::time::timeout(WAIT, client.list_all_tools()).await).unwrap());
    assert_eq!(after, before);
    drop(client);
    drop(relay);
    drop(second);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_new_profile_language_tells_the_client_to_list_the_tools_again_in_that_language() {
    use rmcp::ServiceExt;
    let w = crate::testkit::start().await;
    let fake = Fake::start().await;
    let (c, token) = w.app.add_connection("ev", &fake.base_url).unwrap();
    let key = fake.key("k1", Some("p1"));
    bounded("the profile", tokio::time::timeout(WAIT, w.app.refresh_profile(c, &key)).await).unwrap();
    let ear = Ear::default();
    let client = bounded("the session", tokio::time::timeout(WAIT, ear.clone().serve(ear_client(w.mcp(), &token))).await).unwrap();
    eventually("a new session is told the tool list", || ear.heard() >= 1).await;
    let told = ear.heard();
    let described = |tools: &[rmcp::model::Tool]| {
        tools
            .iter()
            .find(|t| t.name == crate::living::LIVE)
            .and_then(|t| t.description.as_deref().map(str::to_string))
            .unwrap()
    };
    let turkish = described(&bounded("the list", tokio::time::timeout(WAIT, client.list_all_tools()).await).unwrap());
    assert_eq!(turkish, crate::text::say(crate::text::Code::LiveDescription, crate::text::Lang::Tr));
    fake.set_profile(json!({ "name": "Deniz", "birthDate": "1990-04-02", "gender": "female", "language": "en", "textIndex": "deniz-text" }));
    bounded("the new profile", tokio::time::timeout(WAIT, w.app.refresh_profile(c, &key)).await).unwrap();
    eventually("the new language is told", || ear.heard() > told).await;
    let english = described(&bounded("the new list", tokio::time::timeout(WAIT, client.list_all_tools()).await).unwrap());
    assert_eq!(english, crate::text::say(crate::text::Code::LiveDescription, crate::text::Lang::En));
    drop(client);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_late_job_end_from_blackshard_never_rewrites_the_status_the_world_already_closed_the_job_with() {
    let sc = scene(paced(20)).await;
    let job = Fake::job("trigger", super::body::owner());
    sc.fake.job_start(&job).await.unwrap();
    let id = store::job_by_blackshard(&sc.w.app.db(), sc.c, job["id"].as_str().unwrap()).unwrap().unwrap().id;
    assert!(sc.w.app.finish_job(sc.world, &id, "error", None, true).unwrap());
    sc.fake.job_end(&job, "stopped", "son söz").await.unwrap();
    let row = store::job(&sc.w.app.db(), &id).unwrap().unwrap();
    assert_eq!(row.status, "error", "the world's own close stands");
    assert_eq!(row.embodied, Body::None);
    let running = Fake::job("trigger", super::body::owner());
    sc.fake.job_start(&running).await.unwrap();
    sc.fake.job_end(&running, "stopped", "").await.unwrap();
    let id = store::job_by_blackshard(&sc.w.app.db(), sc.c, running["id"].as_str().unwrap())
        .unwrap()
        .unwrap()
        .id;
    assert_eq!(
        store::job(&sc.w.app.db(), &id).unwrap().unwrap().status,
        "stopped",
        "a running job takes BlackShard's status"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_server_shutdown_stops_its_loops_before_the_runtime_ends_and_still_flushes() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join(crate::rules::DB_FILE);
    let first = tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().unwrap();
    let w = crate::testkit::start_on(crate::testkit::quick(), path.clone(), &first).await;
    let (fake, c) = w.profile("ev").await;
    let key = fake.key("k1", Some("p1"));
    let (_cookie, _world) = w.signed_in(c, &key).await;
    let app = std::sync::Arc::clone(&w.app);
    crate::testkit::eventually("the background loops run", || app.loops_running() >= 8).await;
    let stopped = tokio::task::spawn_blocking(move || {
        app.stop_background();
        app.life_shutdown();
        let settled = first.block_on(app.settle_background(std::time::Duration::from_millis(crate::rules::LOOP_SETTLE_MS)));
        let left = app.loops_running();
        first.shutdown_timeout(std::time::Duration::from_millis(500));
        (settled, left)
    })
    .await
    .unwrap();
    assert_eq!(
        stopped,
        (true, 0),
        "every loop ends before the runtime shuts down, so none makes a timer while it does"
    );
    drop(w);
    drop(fake);
    let conn = rusqlite::Connection::open(&path).unwrap();
    conn.busy_timeout(std::time::Duration::from_secs(2)).unwrap();
    let busy: i64 = conn.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |r| r.get(0)).unwrap();
    assert_eq!(busy, 0, "the database still flushes");
}
