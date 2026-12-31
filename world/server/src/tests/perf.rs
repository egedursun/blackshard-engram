use std::collections::HashMap;
use std::sync::Mutex;

use rusqlite::{params, Connection};

use super::answered;
use crate::db::pack;
use crate::rules::{QueryBudget, Rules, QUERY_BUDGETS, QUERY_HISTORY, QUERY_LARGE_TABLES, QUERY_QUIET_MS, QUERY_QUIET_STEP_MS, QUERY_QUIET_TRIES};
use crate::testkit::{eventually, of_type, quick, start_with, Fake, TestWorld};

static SEEN: Mutex<Vec<String>> = Mutex::new(Vec::new());

fn seen(sql: &str) {
    SEEN.lock().unwrap().push(sql.to_string());
}

fn taken() -> Vec<String> {
    std::mem::take(&mut *SEEN.lock().unwrap())
}

#[derive(Debug, Default)]
struct Cost {
    statements: usize,
    rows: i64,
    scans: Vec<String>,
}

const NOT_ALIAS: [&str; 12] = [
    "where", "on", "order", "group", "limit", "join", "left", "inner", "using", "set", "values", "union",
];

fn aliases(sql: &str) -> HashMap<String, String> {
    let words: Vec<String> = sql
        .split(|ch: char| !(ch.is_ascii_alphanumeric() || ch == '_'))
        .filter(|w| !w.is_empty())
        .map(str::to_ascii_lowercase)
        .collect();
    let mut out = HashMap::new();
    for (i, word) in words.iter().enumerate() {
        if word != "from" && word != "join" {
            continue;
        }
        let Some(table) = words.get(i + 1) else { continue };
        out.insert(table.clone(), table.clone());
        let mut next = i + 2;
        if words.get(next).is_some_and(|w| w == "as") {
            next += 1;
        }
        if let Some(alias) = words.get(next).filter(|a| !NOT_ALIAS.contains(&a.as_str())) {
            out.insert(alias.clone(), table.clone());
        }
    }
    out
}

fn cost_of(db: &Connection, statements: &[String]) -> Cost {
    let mut cost = Cost::default();
    for sql in statements.iter().filter(|s| !s.trim_start().starts_with("--")) {
        cost.statements += 1;
        let lowered = sql.trim_start().to_ascii_lowercase();
        let reads = lowered.starts_with("select") || lowered.starts_with("with");
        if !(reads || lowered.starts_with("update") || lowered.starts_with("delete")) {
            continue;
        }
        if reads {
            if let Ok(n) = db.query_row(&format!("SELECT count(*) FROM ({sql})"), [], |r| r.get::<_, i64>(0)) {
                cost.rows += n;
            }
        }
        let names = aliases(sql);
        let Ok(mut plan) = db.prepare(&format!("EXPLAIN QUERY PLAN {sql}")) else {
            continue;
        };
        let details: Vec<String> = plan.query_map([], |r| r.get::<_, String>(3)).unwrap().filter_map(Result::ok).collect();
        for detail in details {
            let Some(name) = detail.strip_prefix("SCAN ").and_then(|rest| rest.split_whitespace().next()) else {
                continue;
            };
            let name = name.to_ascii_lowercase();
            let table = names.get(&name).cloned().unwrap_or(name);
            if QUERY_LARGE_TABLES.contains(&table.as_str()) {
                cost.scans.push(format!("{detail} in {sql}"));
            }
        }
    }
    cost
}

fn seed(w: &TestWorld, world: i64, connection: i64) -> i64 {
    let db = w.app.db();
    let answer = pack(&"istasyon hafıza deniz kod liste cevap ".repeat(40));
    let input = pack(r#"{"query":"deniz"}"#);
    let result = pack(&"bulundu ".repeat(60));
    let base: i64 = db.query_row("SELECT coalesce(max(id), 0) FROM conversations", [], |r| r.get(0)).unwrap();
    let conversations = QUERY_HISTORY.conversations as i64;
    db.execute(
        "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?2) INSERT INTO conversations (world_id, title, title_fold, created_at, updated_at) SELECT ?1, 'Sohbet ' || i, 'sohbet ' || i, 1000 + i, 2000 + i FROM n",
        params![world, conversations],
    )
    .unwrap();
    db.execute(
        "WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < ?3 - 1) INSERT INTO jobs (id, world_id, connection_id, kind, conversation_id, status, final_text, started_at, ended_at) SELECT 'old-' || i, ?1, ?2, 'chat', ?5 + 1 + i % ?4, 'done', ?6, 10000 + i, 10001 + i FROM n",
        params![world, connection, QUERY_HISTORY.jobs as i64, conversations, base, answer],
    )
    .unwrap();
    db.execute(
        "INSERT INTO messages (conversation_id, seq, role, text, status, job_id, created_at) SELECT conversation_id, 2 * (CAST(substr(id, 5) AS INTEGER) / ?1) + 1, 'person', ?2, 'done', id, started_at FROM jobs WHERE id LIKE 'old-%'",
        params![conversations, pack("soru")],
    )
    .unwrap();
    db.execute(
        "INSERT INTO messages (conversation_id, seq, role, text, status, job_id, created_at) SELECT conversation_id, 2 * (CAST(substr(id, 5) AS INTEGER) / ?1) + 2, 'agent', final_text, 'done', id, started_at FROM jobs WHERE id LIKE 'old-%'",
        params![conversations],
    )
    .unwrap();
    db.execute(
        "INSERT INTO activity_log (world_id, job_id, call_id, kind, name, actor, source, input, result, status, started_at, ended_at) SELECT ?1, id, 'c-' || id, 'tool', 'web_search', 'agent', 'chat', ?2, ?3, 'done', started_at, ended_at FROM jobs WHERE id LIKE 'old-%'",
        params![world, input, result],
    )
    .unwrap();
    base + conversations
}

async fn measure(w: &TestWorld, path: &str, run: impl std::future::Future<Output = ()>) -> (QueryBudget, Cost) {
    let budget = *QUERY_BUDGETS
        .iter()
        .find(|b| b.path == path)
        .unwrap_or_else(|| panic!("no query budget for {path}"));
    w.app.db().trace(Some(seen));
    for _ in 0..QUERY_QUIET_TRIES {
        taken();
        tokio::time::sleep(std::time::Duration::from_millis(QUERY_QUIET_STEP_MS)).await;
        if SEEN.lock().unwrap().is_empty() {
            break;
        }
    }
    taken();
    run.await;
    // What the path spawns counts too: a job's end leaves the turn's memory check to a task of its own, which may run
    // before or after the answer. The window closes once the connection has been quiet for a step, so that work is
    // always in it and the count never depends on which came first.
    let mut statements = taken();
    for _ in 0..QUERY_QUIET_TRIES {
        tokio::time::sleep(std::time::Duration::from_millis(QUERY_QUIET_STEP_MS)).await;
        let late = taken();
        if late.is_empty() {
            break;
        }
        statements.extend(late);
    }
    w.app.db().trace(None);
    let cost = cost_of(&w.app.db(), &statements);
    (budget, cost)
}

#[tokio::test(flavor = "multi_thread")]
async fn hot_paths_stay_within_their_query_budget_with_a_long_history() {
    let w = start_with(Rules {
        life_tick_ms: QUERY_QUIET_MS,
        wake_tick_ms: QUERY_QUIET_MS,
        liveness_every_ms: QUERY_QUIET_MS,
        liveness_dead_ms: QUERY_QUIET_MS * 2,
        ..quick()
    })
    .await;
    let (fake, c) = w.profile("ev").await;
    let key = fake.key("k1", Some("p1"));
    let (cookie, world) = w.signed_in(c, &key).await;
    let mut screen = w.screen(&cookie).await;
    screen.until("the snapshot", of_type("snapshot")).await;
    answered(&mut screen, "tanış").await;
    eventually("the person is learned", || w.world(world).unwrap().person_id.as_deref() == Some("p1")).await;
    let conversation = seed(&w, world, c);
    // Only a path's own statements count: the background loops (the games tick, liveness, the sweeps) share the
    // connection and land in a window whenever the path runs slowly, so they stop before anything is measured.
    w.app.stop_background();
    eventually("the background loops stop", || w.app.loops_running() == 0).await;
    let get = |route: String| {
        let (http, url, cookie) = (w.http.clone(), w.url(&route), cookie.clone());
        async move {
            let r = http
                .get(url)
                .header("cookie", format!("{}={cookie}", crate::rules::COOKIE))
                .send()
                .await
                .unwrap();
            assert!(r.status().is_success(), "{route}: {}", r.status());
            let _ = r.bytes().await;
        }
    };
    let mut report = Vec::new();
    report.push(("life_tick", measure(&w, "life_tick", async { w.app.life_tick_world(world) }).await));
    report.push(("wake_tick", measure(&w, "wake_tick", async { w.app.wake_tick() }).await));
    for (name, route) in [
        ("session", "/api/session".to_string()),
        ("settings", "/api/settings".to_string()),
        ("conversations", "/api/conversations?limit=50".to_string()),
        ("messages", format!("/api/conversations/{conversation}/messages?limit=50")),
        ("activity", "/api/activity".to_string()),
        ("made", "/api/made".to_string()),
    ] {
        report.push((name, measure(&w, name, get(route)).await));
    }
    let job = Fake::job("trigger", Fake::owner("k1", Some("p1")));
    report.push((
        "hook_job",
        measure(&w, "hook_job", async {
            fake.job_start(&job).await.unwrap();
            fake.tool_start(&job, "c1", "web_search", serde_json::json!({ "query": "deniz" }))
                .await
                .unwrap();
            fake.tool_end(&job, "c1", "web_search", "done", "{}").await.unwrap();
            fake.job_end(&job, "done", "tamam").await.unwrap();
        })
        .await,
    ));
    assert!(
        report.iter().all(|(name, (_, cost))| *name == "session" || cost.statements > 0),
        "every hot path is traced"
    );
    let mut over = Vec::new();
    for (name, (budget, cost)) in &report {
        if cost.statements > budget.statements || cost.rows > budget.rows as i64 || !cost.scans.is_empty() {
            over.push(format!(
                "{name}: {} statements (budget {}), {} rows (budget {}), scans {:?}",
                cost.statements, budget.statements, cost.rows, budget.rows, cost.scans
            ));
        }
    }
    assert!(over.is_empty(), "over budget:\n{}", over.join("\n"));
}

static KEY_READS: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);

fn key_read(sql: &str) {
    if sql.contains("FROM world_keys") {
        KEY_READS.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
    }
}

/// The body asks whether the world is held on every step of every moving actor, so how often it asks depends on how
/// its tasks wake. The answer's database part is read once per change of the world's rows or keys: the statements a
/// path costs never depend on wake timing, and a change is still seen at the very next check.
#[tokio::test(flavor = "multi_thread")]
async fn the_hold_check_reads_the_database_once_per_change_not_once_per_wake() {
    let sc = super::body::scene(quick()).await;
    let (app, world) = (std::sync::Arc::clone(&sc.w.app), sc.world);
    app.stop_background();
    eventually("the background loops stop", || app.loops_running() == 0).await;
    let reads = || KEY_READS.load(std::sync::atomic::Ordering::SeqCst);
    app.db().trace(Some(key_read));
    assert!(app.holding(world), "a visible screen holds the open world");
    let warm = reads();
    assert!(warm <= 1, "the first check reads the keys at most once: {warm}");
    for _ in 0..200 {
        assert!(app.holding(world));
    }
    assert_eq!(reads(), warm, "two hundred more checks read nothing");
    app.db().execute("UPDATE world_keys SET invalid_at = 1 WHERE world_id = ?1", [world]).unwrap();
    assert!(!app.holding(world), "a key made invalid ends the hold at the next check");
    assert!(!app.is_open(world));
    for _ in 0..200 {
        assert!(!app.holding(world));
    }
    app.db()
        .execute("UPDATE world_keys SET invalid_at = NULL WHERE world_id = ?1", [world])
        .unwrap();
    assert!(app.holding(world), "and the key made valid again brings it back");
    app.db().trace(None);
    let after = reads();
    assert!(
        after - warm <= 3,
        "one read after each change, whatever the number of checks: {} reads for 401 checks",
        after - warm
    );
}
