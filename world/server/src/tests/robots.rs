use std::collections::HashSet;
use std::sync::Arc;
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use tokio::sync::Notify;

use super::body::{events, owner, paced, scene, Scene};
use crate::body::robot_actor;
use crate::protocol::{Body, JobKind, MessageStatus, Role};
use crate::robots::{AGENT_MESSAGE, AGENT_STATUS, AGENT_WAIT};
use crate::rules::AGENT;
use crate::store;
use crate::testkit::{eventually, hold_screens, Fake, FakeRobot, FakeRun, FakeTool, Screen, Turn, SOON, WAIT};
use crate::text::{text, Code};

fn robot(title: &str, report: &str) -> FakeRobot {
    FakeRobot {
        title: title.into(),
        report: report.into(),
        ..FakeRobot::default()
    }
}

fn tool(name: &str, input: Value) -> FakeTool {
    FakeTool {
        name: name.into(),
        input,
        result: "{}".into(),
    }
}

fn run(run_id: &str, robots: Vec<FakeRobot>) -> Option<FakeRun> {
    Some(FakeRun {
        run_id: run_id.into(),
        robots,
        wait: false,
    })
}

fn reports(fake: &Fake) -> Vec<Value> {
    fake.chats()
        .into_iter()
        .filter(|(b, _)| b["metadata"]["world_kind"] == "robot_report")
        .map(|(b, _)| b)
        .collect()
}

fn told(body: &Value) -> String {
    body["messages"].as_array().unwrap().last().unwrap()["content"].as_str().unwrap().to_string()
}

fn say(code: Code) -> String {
    crate::text::say(code, crate::text::Lang::Tr)
}

fn header(code: Code) -> String {
    say(code)
}

fn quiet_hours(sc: &Scene, from: u32, to: u32) {
    let patch = crate::protocol::WakePatch {
        quiet_from: Some(from),
        quiet_to: Some(to),
        ..Default::default()
    };
    sc.w.app.set_wake(sc.world, &patch).unwrap();
}

async fn later(s: &mut Screen, from: usize, what: &str, check: impl Fn(&Value) -> bool) -> Value {
    if let Some(found) = s.seen.iter().skip(from).find(|v| check(v)).cloned() {
        return found;
    }
    let deadline = tokio::time::Instant::now() + crate::testkit::LONG;
    loop {
        match s.next_before(deadline).await {
            Some(v) if check(&v) => return v,
            Some(_) => {}
            None => panic!("the screen went quiet before {what}"),
        }
    }
}

async fn talk(sc: &mut Scene, words: &str, conversation: Option<i64>) -> Value {
    let from = sc.s.seen.len();
    let mut asked = json!({ "type": "send", "text": words });
    if let Some(c) = conversation {
        asked["conversation_id"] = json!(c);
    }
    sc.s.say(asked).await;
    let person = later(&mut sc.s, from, "the person's message", |v| {
        v["event"]["type"] == "message" && v["event"]["role"] == "person" && v["event"]["text"] == words
    })
    .await;
    let c = person["event"]["conversation_id"].clone();
    later(&mut sc.s, from, "the answer", |v| answered_in(v, &c)).await
}

fn answered_in(v: &Value, conversation: &Value) -> bool {
    v["event"]["type"] == "message"
        && v["event"]["role"] == "agent"
        && v["event"]["conversation_id"] == *conversation
        && !["streaming", "queued"].contains(&v["event"]["status"].as_str().unwrap_or(""))
}

async fn answer_to_report(sc: &mut Scene, from: usize, words: &str) -> Value {
    later(&mut sc.s, from, "the answer to the report", |v| {
        v["event"]["type"] == "message" && v["event"]["role"] == "agent" && v["event"]["text"] == words && v["event"]["status"] == "done"
    })
    .await
}

async fn calm(sc: &Scene, run_id: &str) {
    sc.fake.until_robots_done(run_id, Duration::from_secs(5)).await;
    tokio::time::sleep(Duration::from_millis(400)).await;
}

type Row = (String, String, Option<i64>, Option<i64>, usize);

fn rows(sc: &Scene) -> Vec<Row> {
    let db = sc.w.app.db();
    let mut stmt = db
        .prepare("SELECT kind, coalesce(run_id, ''), read_at, delivered_at, length(coalesce(report, '')) FROM robot_reports WHERE world_id = ?1 ORDER BY rowid")
        .unwrap();
    stmt.query_map([sc.world], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get::<_, i64>(4)? as usize)))
        .unwrap()
        .map(Result::unwrap)
        .collect()
}

fn robot_of(sc: &Scene, wire: &Value) -> String {
    robot_actor(
        &store::job_by_blackshard(&sc.w.app.db(), sc.c, wire["id"].as_str().unwrap())
            .unwrap()
            .unwrap()
            .id,
    )
}

fn dock_moves(s: &Screen, kind: &str) -> Vec<Value> {
    dock_moves_in(&s.seen, kind)
}

fn dock_moves_in(stream: &[Value], kind: &str) -> Vec<Value> {
    let mut seen = HashSet::new();
    let mut all = Vec::new();
    for v in stream.iter().filter(|v| v["event"]["type"] == "robot_state") {
        for m in v["event"]["moves"].as_array().unwrap() {
            if m["kind"] == kind && seen.insert((v["event"]["index"].as_i64(), m["actor"].clone(), m["start"].as_i64())) {
                let mut m = m.clone();
                m["dock"] = v["event"]["index"].clone();
                all.push(m);
            }
        }
    }
    all
}

fn stand_of(dock: &str) -> Value {
    let item = crate::layout::house().item(dock).unwrap();
    json!({ "x": item.stand[0], "y": item.stand[1] })
}

fn near(a: &Value, b: &Value) -> bool {
    (a["x"].as_f64().unwrap() - b["x"].as_f64().unwrap()).abs() < 1e-6 && (a["y"].as_f64().unwrap() - b["y"].as_f64().unwrap()).abs() < 1e-6
}

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_19_a_report_read_with_agent_wait_is_not_sent_again_an_unread_one_once_and_a_resumed_robot_reports_again() {
    let mut sc = scene(paced(20)).await;
    sc.fake.turn(Turn {
        answer: "Okudum".into(),
        run: run("r-read", vec![robot("Deniz", "Deniz mavidir.")]),
        tools: vec![tool(AGENT_WAIT, json!({ "run_id": "r-read" }))],
        ..Turn::default()
    });
    assert_eq!(talk(&mut sc, "denizi araştır", None).await["event"]["text"], "Okudum");
    calm(&sc, "r-read").await;
    assert!(reports(&sc.fake).is_empty(), "a report read with agent_wait is not sent again");
    let go = Arc::new(Notify::new());
    sc.fake.turn(Turn {
        answer: "Robot çalışıyor".into(),
        run: run(
            "r-new",
            vec![FakeRobot {
                go: Some(Arc::clone(&go)),
                ..robot("Dağ", "Dağ yüksektir.")
            }],
        ),
        ..Turn::default()
    });
    let started = talk(&mut sc, "dağı araştır", None).await;
    let conversation = started["event"]["conversation_id"].as_i64().unwrap();
    let again = Arc::new(Notify::new());
    sc.fake.turn(Turn {
        answer: "Dağ yüksekmiş, zirveye de baktırıyorum".into(),
        tools: vec![tool(AGENT_MESSAGE, json!({ "run_id": "r-new", "index": 0, "message": "zirveye bak" }))],
        resume: vec![FakeRobot {
            go: Some(Arc::clone(&again)),
            ..robot("Dağ", "Zirve karlıdır.")
        }],
        ..Turn::default()
    });
    let from = sc.s.seen.len();
    go.notify_one();
    eventually("the unread report goes out", || reports(&sc.fake).len() == 1).await;
    let first = reports(&sc.fake).remove(0);
    let said = told(&first);
    assert!(said.starts_with(&header(Code::HelpersDone)), "{said}");
    assert!(said.ends_with("\n\n### Dağ (done)\nDağ yüksektir."), "{said}");
    assert!(!said.contains("Deniz"), "the read report stays out");
    let history: Vec<String> = first["messages"].as_array().unwrap().iter().map(|m| m["content"].to_string()).collect();
    assert!(history.iter().any(|m| m.contains("dağı araştır")) && history.iter().any(|m| m.contains("Robot çalışıyor")));
    assert!(!history.iter().any(|m| m.contains("denizi araştır")), "the history is the starting chat's");
    let line = later(&mut sc.s, from, "the robots line", |v| {
        v["event"]["type"] == "message" && v["event"]["role"] == "robots"
    })
    .await;
    assert_eq!(line["event"]["conversation_id"], json!(conversation));
    answer_to_report(&mut sc, from, "Dağ yüksekmiş, zirveye de baktırıyorum").await;
    let report_job = sc.w.jobs(sc.world).into_iter().find(|j| j.kind == JobKind::RobotReport).unwrap();
    assert_eq!(report_job.conversation_id, Some(conversation));
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert_eq!(reports(&sc.fake).len(), 1, "a report goes out once");
    again.notify_one();
    eventually("the resumed robot's new report goes out", || reports(&sc.fake).len() == 2).await;
    let second = told(&reports(&sc.fake)[1]);
    assert!(second.ends_with("\n\n### Dağ (done)\nZirve karlıdır."), "{second}");
    assert!(!second.contains("Dağ yüksektir."), "the first report is not sent twice");
    calm(&sc, "r-new").await;
    assert_eq!(reports(&sc.fake).len(), 2);
    let saved = store::messages(&sc.w.app.db(), conversation).unwrap();
    assert_eq!(
        saved.iter().filter(|m| m.role == Role::Robots).count(),
        2,
        "both report messages stay in the history"
    );
    let resumed =
        sc.w.jobs(sc.world)
            .into_iter()
            .filter(|j| j.kind == JobKind::Helper && j.run_id.as_deref() == Some("r-new"))
            .count();
    assert_eq!(resumed, 2, "messaging a finished robot starts a new job");
}

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_39_a_robot_started_with_background_false_is_not_reported_again_even_past_twenty_thousand_tokens() {
    let mut sc = scene(paced(20)).await;
    let long = "uzun bir rapor kelimesi ".repeat(20_000);
    assert!(long.len() / 4 > 20_000, "the report is over twenty thousand tokens");
    sc.fake.turn(Turn {
        answer: "Hepsi geldi".into(),
        run: Some(FakeRun {
            run_id: "r-wait".into(),
            robots: vec![robot("Uzun", &long), robot("Kısa", "kısa rapor")],
            wait: true,
        }),
        ..Turn::default()
    });
    assert_eq!(talk(&mut sc, "bekleyerek araştır", None).await["event"]["text"], "Hepsi geldi");
    calm(&sc, "r-wait").await;
    assert!(reports(&sc.fake).is_empty(), "the agent read them in agent_run's own result");
    let kept = rows(&sc);
    assert_eq!(kept.len(), 2);
    assert!(kept
        .iter()
        .all(|(kind, _, read, delivered, _)| kind == "report" && read.is_some() && delivered.is_none()));
    assert!(kept.iter().any(|r| r.4 > 0), "the long report is kept whole, packed");
    let run_tool = sc.w.activity(sc.world).into_iter().find(|a| a.name == "agent_run").unwrap();
    assert_eq!((run_tool.item.as_deref(), run_tool.actor.as_str()), (Some("robot_station"), "agent"));
}

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_38_a_parent_message_reaches_an_idle_chat_once_and_not_at_all_when_agent_wait_read_it() {
    let mut sc = scene(paced(20)).await;
    let (go, hold) = (Arc::new(Notify::new()), Arc::new(Notify::new()));
    sc.fake.turn(Turn {
        answer: "Başladı".into(),
        run: run(
            "r-tell",
            vec![FakeRobot {
                tell: Some("Yarısını buldum.".into()),
                go: Some(Arc::clone(&go)),
                hold: Some(Arc::clone(&hold)),
                ..robot("Kaynak", "Hepsini buldum.")
            }],
        ),
        ..Turn::default()
    });
    talk(&mut sc, "kaynakları bul", None).await;
    go.notify_one();
    eventually("the message goes to the idle chat", || reports(&sc.fake).len() == 1).await;
    let said = told(&reports(&sc.fake)[0]);
    assert!(
        said.starts_with(&header(Code::HelperMessages)) && said.ends_with("\n\n### Kaynak\nYarısını buldum."),
        "{said}"
    );
    assert!(!said.contains(&header(Code::HelpersDone)), "the robot is still working");
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert_eq!(reports(&sc.fake).len(), 1, "the message goes once");
    hold.notify_one();
    eventually("the report follows on its own", || reports(&sc.fake).len() == 2).await;
    let report = told(&reports(&sc.fake)[1]);
    assert!(
        report.ends_with("### Kaynak (done)\nHepsini buldum.") && !report.contains("Yarısını"),
        "{report}"
    );
    calm(&sc, "r-tell").await;
    let hold = Arc::new(Notify::new());
    sc.fake.turn(Turn {
        answer: "Mesajı okudum".into(),
        run: run(
            "r-read",
            vec![FakeRobot {
                tell: Some("Bir ipucu var.".into()),
                hold: Some(Arc::clone(&hold)),
                ..robot("İpucu", "Son rapor.")
            }],
        ),
        tools: vec![tool(AGENT_WAIT, json!({ "run_id": "r-read", "timeout": 1 }))],
        ..Turn::default()
    });
    talk(&mut sc, "ipucu ara", None).await;
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert_eq!(reports(&sc.fake).len(), 2, "agent_wait read the message");
    hold.notify_one();
    eventually("only the report goes", || reports(&sc.fake).len() == 3).await;
    let last = told(&reports(&sc.fake)[2]);
    assert!(last.ends_with("### İpucu (done)\nSon rapor.") && !last.contains("Bir ipucu var."), "{last}");
    calm(&sc, "r-read").await;
    let pause = Arc::new(Notify::new());
    sc.fake.turn(Turn {
        answer: "İkisi birden".into(),
        run: run(
            "r-both",
            vec![FakeRobot {
                tell: Some("Az kaldı.".into()),
                ..robot("Birlikte", "Bitti.")
            }],
        ),
        pause: Some(Arc::clone(&pause)),
        ..Turn::default()
    });
    sc.s.say(json!({ "type": "send", "text": "ikisini de getir" })).await;
    eventually("the robot to start", || sc.fake.robot_job("r-both", 0).is_some()).await;
    sc.fake.until_robots_done("r-both", Duration::from_secs(5)).await;
    tokio::time::sleep(Duration::from_millis(200)).await;
    assert_eq!(reports(&sc.fake).len(), 3, "nothing goes while an answer is being made");
    pause.notify_one();
    eventually("the message and the report in one request", || reports(&sc.fake).len() == 4).await;
    let both = told(&reports(&sc.fake)[3]);
    let (m, r) = (
        both.find(&header(Code::HelperMessages)).unwrap(),
        both.find(&header(Code::HelpersDone)).unwrap(),
    );
    assert!(
        m < r && both.contains("### Birlikte\nAz kaldı.") && both.ends_with("### Birlikte (done)\nBitti."),
        "{both}"
    );
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert_eq!(reports(&sc.fake).len(), 4);
    let origins: Vec<Option<String>> =
        sc.w.app
            .db()
            .prepare("SELECT origin FROM messages WHERE role = 'robots' ORDER BY id")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .map(Result::unwrap)
            .collect();
    let message = Some(crate::robots::ORIGIN_MESSAGE.to_string());
    let report = Some(crate::robots::ORIGIN_REPORT.to_string());
    assert_eq!(
        origins,
        vec![message, report.clone(), report.clone(), report],
        "only the lines that carry a report say the robots reported"
    );
    let last = {
        let db = sc.w.app.db();
        let id: i64 = db.query_row("SELECT max(id) FROM messages WHERE role = 'robots'", [], |r| r.get(0)).unwrap();
        crate::store::message(&db, id).unwrap().unwrap()
    };
    let shown = last.robots.expect("a robots line carries a report for the person");
    assert_eq!(
        shown
            .items
            .iter()
            .map(|i| (i.title.as_str(), i.status.as_deref(), i.text.as_str()))
            .collect::<Vec<_>>(),
        vec![("Birlikte", None, "Az kaldı."), ("Birlikte", Some("done"), "Bitti.")]
    );
    assert!(!shown.quiet);
    let leaked = serde_json::to_string(&shown).unwrap();
    assert!(!leaked.contains(&header(Code::HelpersDone)) && !leaked.contains("stay_silent"), "{leaked}");
}

#[tokio::test(flavor = "multi_thread")]
async fn acceptance_29_twenty_five_robots_leave_ten_docks_and_fifteen_lifts_and_all_go_back_to_a_dock_or_storage() {
    let mut sc = scene(crate::rules::Rules {
        liveness_every_ms: 60_000,
        liveness_dead_ms: 24 * 60 * 60 * 1000,
        screen_queue: 1 << 16,
        ..paced(20)
    })
    .await;
    let patient = Duration::from_secs(600);
    let mut bots = Vec::new();
    for i in 0..25 {
        let bot = Fake::helper(owner(), "parent", i);
        sc.fake.job_start(&bot).await.unwrap();
        bots.push(bot);
    }
    let ids: Vec<String> = bots.iter().map(|b| robot_of(&sc, b)).collect();
    let runs = futures_util::future::join_all(bots.iter().enumerate().map(|(i, bot)| {
        let fake = sc.fake.clone();
        let bot = bot.clone();
        async move {
            let call = format!("r{i}");
            assert_eq!(
                fake.tool_start(&bot, &call, "SearchIndexTool", json!({})).await.unwrap(),
                json!({ "decision": "run" })
            );
            fake.tool_end(&bot, &call, "SearchIndexTool", "done", "").await.unwrap();
            fake.job_end(&bot, "done", "").await.unwrap();
        }
    }));
    tokio::time::timeout(patient, runs).await.expect("all finish");
    let deadline = Instant::now() + patient;
    loop {
        let home = sc.w.app.body_view(sc.world).0.iter().all(|a| !a.robot);
        let counted = [("exit", 25), ("fetch", 15), ("settle", 25), ("store", 15)]
            .iter()
            .all(|(kind, n)| dock_moves(&sc.s, kind).len() >= *n);
        if home && counted {
            break;
        }
        assert!(Instant::now() < deadline, "the robots never all came home");
        let _ = tokio::time::timeout(Duration::from_millis(200), sc.s.next()).await;
    }
    let exits = dock_moves(&sc.s, "exit");
    let fetched = dock_moves(&sc.s, "fetch");
    assert_eq!(exits.len(), 25);
    assert_eq!(fetched.len(), 15, "fifteen come up the lift");
    let lifted: HashSet<String> = fetched.iter().map(|m| m["actor"].as_str().unwrap().to_string()).collect();
    for (n, id) in ids.iter().enumerate() {
        assert_eq!(lifted.contains(id), n >= 10, "robot {n}");
    }
    for id in &ids {
        let exit = exits.iter().find(|m| m["actor"] == id.as_str()).unwrap();
        let dock = format!("robot_bay_{}", exit["dock"].as_i64().unwrap() + 1);
        if let Some(lift) = fetched.iter().find(|m| m["actor"] == id.as_str()) {
            assert_eq!(lift["dock"], exit["dock"]);
            assert!(lift["start"].as_i64().unwrap() + lift["duration_ms"].as_i64().unwrap() <= exit["start"].as_i64().unwrap());
        }
        let first =
            sc.s.seen
                .iter()
                .find(|v| ["actor_move", "actor_teleport"].contains(&v["event"]["type"].as_str().unwrap_or("")) && v["event"]["actor"] == id.as_str())
                .unwrap();
        let from = if first["event"]["type"] == "actor_move" {
            &first["event"]["path"][0]
        } else {
            &first["event"]["from"]
        };
        assert!(near(from, &stand_of(&dock)), "{id} appears out of nowhere: {first}");
    }
    let settled = dock_moves(&sc.s, "settle");
    let stored = dock_moves(&sc.s, "store");
    assert_eq!(settled.len(), 25, "every robot settles into a dock");
    assert_eq!(stored.len(), 15, "and the ones it replaces go down to storage");
    let docks = sc.w.app.body_view(sc.world).3;
    assert!(docks
        .iter()
        .all(|d| d.occupied && d.robots.is_empty() && d.light == crate::protocol::DockLight::Docked));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_robot_thinks_on_the_middle_path_and_its_dock_exit_is_added_to_the_first_walk() {
    let rules = paced(100);
    let mut sc = scene(rules).await;
    let bot = Fake::helper(owner(), "parent", 0);
    let asked = Instant::now();
    sc.fake.job_start(&bot).await.unwrap();
    let id = robot_of(&sc, &bot);
    let paused = hold_screens(&sc.w.app);
    let (answer, held) = {
        let started = Instant::now();
        let a = sc.fake.tool_start(&bot, "w1", "web_search", json!({})).await.unwrap();
        (a, started.elapsed().as_millis() as i64)
    };
    assert_eq!(answer, json!({ "decision": "run" }));
    paused.release_in(300);
    let mine = |v: &&Value| v["event"]["actor"] == id.as_str();
    sc.s.until_seen(0, "the exit, the first walk and the think", |seen| {
        seen.iter().filter(|v| v["event"]["type"] == "actor_move").filter(mine).count() >= 2
            && seen
                .iter()
                .filter(|v| v["event"]["type"] == "animation_start" && v["event"]["animation"] == "think")
                .any(|v| mine(&v))
    })
    .await;
    let moves: Vec<Value> = events(&sc.s, "actor_move").filter(|v| v["event"]["actor"] == id.as_str()).cloned().collect();
    let (exit, walk) = (&moves[0]["event"], &moves[1]["event"]);
    let out = crate::anims::whole_ms(crate::anims::DOCK_OUT);
    let metres = (exit["path"][1]["y"].as_f64().unwrap() - exit["path"][0]["y"].as_f64().unwrap()).abs();
    let stride = crate::rules::stride_ms(metres, rules.walk_speed_mms);
    let exit_ms = (out + stride) * 100 / 1000;
    let dock_out = crate::anims::get(crate::anims::DOCK_OUT).unwrap();
    assert_eq!(
        out,
        ((dock_out.cycle.unwrap_or(0.0) + dock_out.exit.unwrap_or(0.0)) * 1000.0).round() as i64,
        "robot_dock_out plays its loop and steps off"
    );
    assert!(
        (exit["duration_ms"].as_i64().unwrap() - exit_ms).abs() <= 1,
        "the exit is the dock animation and the walk to the middle path"
    );
    assert_eq!(exit["path"].as_array().unwrap().len(), 2);
    let leave = exit["start"].as_i64().unwrap() + exit["duration_ms"].as_i64().unwrap();
    assert_eq!(walk["start"].as_i64().unwrap(), leave, "the first walk sets off when the exit ends");
    assert!(near(&walk["path"][0], &exit["path"][1]), "from the middle path");
    let walk_ms = walk["duration_ms"].as_i64().unwrap();
    let cut = crate::anims::cut_ms("think", rules.exit_cut_ms as i64) * 100 / 1000;
    let stride = crate::path::length(&serde_json::from_value::<Vec<crate::protocol::Point>>(walk["path"].clone()).unwrap());
    let natural = crate::rules::stride_ms(stride, rules.walk_speed_mms) * 100 / 1000;
    assert!(
        (walk_ms - cut - natural).abs() <= 1,
        "the cut think holds the walk: {walk_ms} ms = {cut} + {natural}"
    );
    let server_held = sc.w.holds(sc.c, &bot)[0];
    assert!(
        held >= walk_ms && server_held >= walk_ms,
        "held {held} ms for a {walk_ms} ms walk after the exit"
    );
    assert!(server_held < 200 + walk_ms + SOON.as_millis() as i64, "held {server_held} ms");
    assert!(asked.elapsed() < WAIT);
    let think = events(&sc.s, "animation_start")
        .find(|v| v["event"]["actor"] == id.as_str() && v["event"]["animation"] == "think")
        .unwrap();
    assert_eq!(think["event"]["start"].as_i64().unwrap(), leave, "it thinks on the middle path");
    let view = sc.w.app.body_view(sc.world);
    assert_eq!(
        view.0.iter().find(|a| a.actor == id).unwrap().title.as_deref(),
        Some("robot 0"),
        "the robot shows its job title"
    );
    assert_eq!(view.3[0].light, crate::protocol::DockLight::OnDuty);
    let idle = Fake::helper(owner(), "parent", 1);
    sc.fake.job_start(&idle).await.unwrap();
    let idle_id = robot_of(&sc, &idle);
    sc.fake.job_end(&idle, "stopped", "").await.unwrap();
    let back =
        sc.s.until("the toolless robot walks home", |v| {
            v["event"]["type"] == "actor_move" && v["event"]["actor"] == idle_id.as_str() && v["event"]["path"].as_array().unwrap().len() > 2
        })
        .await;
    let dock = stand_of("robot_bay_2");
    assert!(
        near(back["event"]["path"].as_array().unwrap().last().unwrap(), &dock),
        "it goes back to the dock it left"
    );
    sc.s.until("the stopped light", |v| {
        v["event"]["type"] == "robot_state" && v["event"]["index"] == 1 && v["event"]["light"] == "stopped"
    })
    .await;
}

#[tokio::test(flavor = "multi_thread")]
async fn robots_and_the_agent_share_one_queue_and_a_robot_thinking_between_tools_gives_its_copy_up() {
    let mut sc = scene(paced(20)).await;
    let patch =
        sc.w.http
            .patch(sc.w.url("/api/settings"))
            .header("cookie", format!("engram_world={}", sc.cookie))
            .json(&json!({ "copies": 1 }))
            .send()
            .await
            .unwrap();
    assert_eq!(patch.status(), 200);
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    sc.fake.tool_start(&job, "a1", "SearchIndexTool", json!({})).await.unwrap();
    let bot = Fake::helper(owner(), "parent", 0);
    sc.fake.job_start(&bot).await.unwrap();
    let id = robot_of(&sc, &bot);
    let fake = sc.fake.clone();
    let wire = bot.clone();
    let waiting = tokio::spawn(async move { fake.tool_start(&wire, "r1", "SearchIndexTool", json!({})).await.unwrap() });
    sc.s.until("the robot queues behind the agent", |v| {
        v["event"]["type"] == "item_state" && v["event"]["kind"] == "orb_cabinet" && v["event"]["queue"] == json!([id.as_str()])
    })
    .await;
    tokio::time::sleep(Duration::from_millis(150)).await;
    assert!(!waiting.is_finished(), "the robot waits like anyone else");
    sc.fake.tool_end(&job, "a1", "SearchIndexTool", "done", "").await.unwrap();
    assert_eq!(
        waiting.await.unwrap(),
        json!({ "decision": "run" }),
        "the agent thinking between tools gives the copy up"
    );
    assert_eq!(
        sc.w.app.owners(sc.world, "orb_cabinet").into_iter().flatten().collect::<Vec<_>>(),
        vec![id.clone()]
    );
    let fake = sc.fake.clone();
    let agent = job.clone();
    let queued = tokio::spawn(async move { fake.tool_start(&agent, "a2", "SearchIndexTool", json!({})).await.unwrap() });
    sc.s.until("the agent queues behind the robot", |v| {
        v["event"]["type"] == "item_state" && v["event"]["kind"] == "orb_cabinet" && v["event"]["queue"] == json!([AGENT])
    })
    .await;
    sc.fake.tool_end(&bot, "r1", "SearchIndexTool", "done", "").await.unwrap();
    assert_eq!(
        queued.await.unwrap(),
        json!({ "decision": "run" }),
        "the robot thinking between tools gives it back"
    );
    assert_eq!(
        sc.w.app.owners(sc.world, "orb_cabinet").into_iter().flatten().collect::<Vec<_>>(),
        vec![AGENT.to_string()]
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn when_blackshard_drops_the_robots_go_home_and_come_out_again_with_their_first_event() {
    let mut sc = scene(paced(20)).await;
    let bot = Fake::helper(owner(), "parent", 0);
    sc.fake.job_start(&bot).await.unwrap();
    let id = robot_of(&sc, &bot);
    sc.fake.tool_start(&bot, "d1", "SearchIndexTool", json!({})).await.unwrap();
    sc.fake.tool_end(&bot, "d1", "SearchIndexTool", "done", "").await.unwrap();
    sc.fake.silence_models(true);
    sc.s.until("the robot settles back in its dock", |v| {
        v["event"]["type"] == "robot_state"
            && v["event"]["moves"]
                .as_array()
                .unwrap()
                .iter()
                .any(|m| m["kind"] == "settle" && m["actor"] == id.as_str())
    })
    .await;
    eventually("the robot is home", || sc.w.app.actor_position(sc.world, &id).is_none()).await;
    let row = store::job_by_blackshard(&sc.w.app.db(), sc.c, bot["id"].as_str().unwrap()).unwrap().unwrap();
    assert_eq!(row.status, "error");
    sc.fake.silence_models(false);
    eventually("blackshard is back", || sc.w.app.is_open(sc.world)).await;
    let exits_before = dock_moves(&sc.s, "exit").iter().filter(|m| m["actor"] == id.as_str()).count();
    let paused = hold_screens(&sc.w.app);
    assert_eq!(
        sc.fake.tool_start(&bot, "d2", "SearchIndexTool", json!({})).await.unwrap(),
        json!({ "decision": "run" })
    );
    let row = store::job(&sc.w.app.db(), &row.id).unwrap().unwrap();
    assert_eq!(
        (row.status.as_str(), row.embodied),
        ("running", Body::Robot),
        "the running robot is picked up again"
    );
    paused.release_in(300);
    let exits_of = |seen: &[Value]| dock_moves_in(seen, "exit").iter().filter(|m| m["actor"] == id.as_str()).count();
    sc.s.until_seen(0, "the second exit", |seen| exits_of(seen) >= 2).await;
    sc.s.caught_up().await;
    let exits = dock_moves(&sc.s, "exit").iter().filter(|m| m["actor"] == id.as_str()).count();
    assert_eq!((exits_before, exits), (1, 2), "it leaves its dock again");
    assert!(sc.w.logs.all().contains("robot_back"));
    sc.fake.tool_end(&bot, "d2", "SearchIndexTool", "done", "").await.unwrap();
    sc.fake.job_end(&bot, "done", "döndüm").await.unwrap();
    assert!(rows(&sc).iter().any(|r| r.0 == "report" && r.4 > 0), "the real end brings the report");
}

#[tokio::test(flavor = "multi_thread")]
async fn capsules_fly_blue_from_the_tube_to_a_robot_and_green_back_for_messages_and_reports() {
    let mut sc = scene(paced(20)).await;
    let (go, hold) = (Arc::new(Notify::new()), Arc::new(Notify::new()));
    sc.fake.turn(Turn {
        answer: "Yön verdim".into(),
        run: run(
            "r-cap",
            vec![FakeRobot {
                go: Some(Arc::clone(&go)),
                hold: Some(Arc::clone(&hold)),
                tell: Some("Anladım.".into()),
                ..robot("Kapsül", "Tamam.")
            }],
        ),
        tools: vec![
            tool(AGENT_MESSAGE, json!({ "run_id": "r-cap", "index": 0, "message": "yalnızca 2026" })),
            tool(AGENT_STATUS, json!({ "run_id": "r-cap", "index": 0 })),
        ],
        ..Turn::default()
    });
    talk(&mut sc, "robot gönder", None).await;
    let id = robot_of(&sc, &sc.fake.robot_job("r-cap", 0).unwrap());
    let blue =
        sc.s.until("a blue capsule", |v| v["event"]["type"] == "capsule" && v["event"]["color"] == "blue")
            .await;
    assert_eq!((blue["event"]["from"].as_str(), blue["event"]["to"].as_str()), (Some(AGENT), Some(id.as_str())));
    assert_eq!(blue["event"]["tube"], true, "the agent at the station sends it from the tube");
    let walked = events(&sc.s, "actor_move").filter(|v| v["event"]["actor"] == AGENT).count();
    go.notify_one();
    let green =
        sc.s.until("a green capsule", |v| v["event"]["type"] == "capsule" && v["event"]["color"] == "green")
            .await;
    assert_eq!(
        (green["event"]["from"].as_str(), green["event"]["to"].as_str()),
        (Some(id.as_str()), Some(AGENT))
    );
    let paused = hold_screens(&sc.w.app);
    hold.notify_one();
    sc.fake.until_robots_done("r-cap", Duration::from_secs(5)).await;
    paused.release_in(300);
    let green_count = |seen: &[Value]| {
        seen.iter()
            .filter(|v| v["event"]["type"] == "capsule" && v["event"]["color"] == "green")
            .count()
    };
    sc.s.until_seen(0, "the report's green capsule", |seen| green_count(seen) >= 2).await;
    sc.s.caught_up().await;
    let greens = events(&sc.s, "capsule").filter(|v| v["event"]["color"] == "green").count();
    assert_eq!(greens, 2, "one for the message and one for the report");
    let tools: Vec<String> = sc.w.activity(sc.world).into_iter().filter(|a| a.actor == "agent").map(|a| a.name).collect();
    assert!(tools.contains(&AGENT_MESSAGE.to_string()) && tools.contains(&AGENT_STATUS.to_string()));
    let item_walks: Vec<Value> = events(&sc.s, "actor_move").filter(|v| v["event"]["actor"] == AGENT).cloned().collect();
    assert_eq!(item_walks.len(), walked, "the agent walks to the station only for agent_run");
}

#[tokio::test(flavor = "multi_thread")]
async fn robots_a_wake_started_follow_its_writing_rule_and_in_quiet_hours_the_answer_stays_hidden() {
    use chrono::Timelike;
    let mut sc = scene(paced(20)).await;
    assert_eq!(crate::wake::self_started(&sc.w.app.db(), sc.world).unwrap(), None, "no wake has written yet");
    let hour = chrono::Local::now().hour();
    let none = (hour + 2) % 24;
    quiet_hours(&sc, none, none);
    sc.fake.wake_turn(Turn {
        run: run("r-free", vec![robot("Gece", "Yıldızlar parlak.")]),
        ..Turn::default()
    });
    sc.fake.turn(Turn {
        answer: "Uyanınca robot gönderdim, işte sonuç".into(),
        ..Turn::default()
    });
    let from = sc.s.seen.len();
    sc.w.app.run_wake(sc.world).await;
    let conversation = crate::wake::self_started(&sc.w.app.db(), sc.world)
        .unwrap()
        .expect("the first wake opens the self-started conversation before it asks");
    let wake = sc.w.jobs(sc.world).into_iter().find(|j| j.kind == JobKind::Wake).unwrap();
    assert_eq!(wake.conversation_id, Some(conversation));
    eventually("the report of the wake's robot", || reports(&sc.fake).len() == 1).await;
    let free = told(&reports(&sc.fake)[0]);
    assert!(
        free.contains("### Gece (done)\nYıldızlar parlak.") && free.ends_with(&say(Code::ReportWriteFree)),
        "{free}"
    );
    let shown = answer_to_report(&mut sc, from, "Uyanınca robot gönderdim, işte sonuç").await;
    assert_eq!(shown["event"]["conversation_id"], json!(conversation));
    calm(&sc, "r-free").await;
    quiet_hours(&sc, hour, (hour + 1) % 24);
    assert!(sc.w.app.is_quiet_now(sc.world));
    sc.fake.wake_turn(Turn {
        run: run("r-quiet", vec![robot("Sessiz", "Sabah olmadı.")]),
        ..Turn::default()
    });
    sc.fake.turn(Turn {
        answer: "Bunu kimse görmemeli".into(),
        ..Turn::default()
    });
    let from = sc.s.seen.len();
    sc.w.app.run_wake(sc.world).await;
    eventually("the quiet report", || reports(&sc.fake).len() == 2).await;
    let quiet = told(&reports(&sc.fake)[1]);
    assert!(quiet.ends_with(&say(Code::ReportWriteQuiet)), "{quiet}");
    let hidden = later(&mut sc.s, from, "the hidden answer", |v| {
        v["event"]["type"] == "message"
            && v["event"]["role"] == "agent"
            && v["event"]["conversation_id"] == json!(conversation)
            && v["event"]["status"] == "silent"
    })
    .await;
    assert_eq!(hidden["event"]["text"], "");
    assert!(
        !sc.s.seen[from..].iter().any(|v| v.to_string().contains("kimse görmemeli")),
        "the person never sees it"
    );
    eventually("the quiet answer is kept in the database like a quiet wake's", || {
        store::quiet_texts(&sc.w.app.db(), sc.world)
            .unwrap()
            .iter()
            .any(|q| q.kind == store::QUIET_ANSWER && q.text.contains("Bunu kimse görmemeli"))
    })
    .await;
    assert!(sc.w.logs.all().contains("\"quiet_answer\""), "the event is logged");
    assert!(!sc.w.logs.all().contains("kimse görmemeli"), "the log never holds the text");
    let saved = store::messages(&sc.w.app.db(), conversation).unwrap();
    assert!(saved.iter().all(|m| !m.text.contains("kimse görmemeli")));
    assert_eq!(saved.iter().filter(|m| m.role == Role::Robots && m.status == MessageStatus::Done).count(), 2);
    assert_eq!(
        crate::wake::self_started(&sc.w.app.db(), sc.world).unwrap(),
        Some(conversation),
        "one self-started conversation"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_report_waits_for_the_answer_being_made_and_its_line_stays_in_the_history() {
    let mut sc = scene(paced(20)).await;
    let go = Arc::new(Notify::new());
    sc.fake.turn(Turn {
        answer: "Gönderdim".into(),
        run: run(
            "r-later",
            vec![FakeRobot {
                go: Some(Arc::clone(&go)),
                ..robot("Arşiv", "Arşivde üç kayıt var.")
            }],
        ),
        ..Turn::default()
    });
    let first = talk(&mut sc, "arşive bak", None).await;
    let conversation = first["event"]["conversation_id"].as_i64().unwrap();
    let hold = Arc::new(Notify::new());
    let started = Arc::new(Notify::new());
    sc.fake.turn(Turn {
        answer: "Bu arada başka bir şey".into(),
        started: Some(Arc::clone(&started)),
        hold: Some(Arc::clone(&hold)),
        ..Turn::default()
    });
    sc.fake.turn(Turn {
        answer: "Arşivde üç kayıt varmış".into(),
        ..Turn::default()
    });
    sc.s.say(json!({ "type": "send", "text": "bu arada", "conversation_id": conversation })).await;
    started.notified().await;
    go.notify_one();
    sc.fake.until_robots_done("r-later", Duration::from_secs(5)).await;
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert!(reports(&sc.fake).is_empty(), "the report waits for the answer being made");
    let from = sc.s.seen.len();
    hold.notify_one();
    eventually("the report after the answer", || reports(&sc.fake).len() == 1).await;
    answer_to_report(&mut sc, from, "Arşivde üç kayıt varmış").await;
    sc.fake.turn(Turn {
        answer: "Hatırlıyorum".into(),
        ..Turn::default()
    });
    talk(&mut sc, "neler vardı", Some(conversation)).await;
    let last = sc.fake.chats().last().cloned().unwrap().0;
    let turns: Vec<(String, String)> = last["messages"]
        .as_array()
        .unwrap()
        .iter()
        .map(|m| (m["role"].as_str().unwrap().to_string(), m["content"].as_str().unwrap_or("").to_string()))
        .collect();
    assert!(
        turns
            .iter()
            .any(|(role, said)| role == "user" && said.contains("### Arşiv (done)\nArşivde üç kayıt var.")),
        "the report stays in the history: {turns:?}"
    );
    let panel = store::messages(&sc.w.app.db(), conversation).unwrap();
    assert_eq!(panel.iter().filter(|m| m.role == Role::Robots).count(), 1);
    assert_eq!(
        sc.w.jobs(sc.world)
            .iter()
            .filter(|j| j.kind == JobKind::RobotReport && j.embodied != Body::Robot)
            .count(),
        1
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn robots_keep_running_when_the_chat_that_started_them_stops_and_report_afterwards() {
    let mut sc = scene(paced(20)).await;
    let (go, pause) = (Arc::new(Notify::new()), Arc::new(Notify::new()));
    sc.fake.turn(Turn {
        answer: "Yarım kalacak cevap".into(),
        run: run(
            "r-stop",
            vec![FakeRobot {
                go: Some(Arc::clone(&go)),
                ..robot("Sürer", "Durmadım.")
            }],
        ),
        pause: Some(Arc::clone(&pause)),
        ..Turn::default()
    });
    sc.s.say(json!({ "type": "send", "text": "başlat ve dur" })).await;
    eventually("the robot is out", || sc.fake.robot_job("r-stop", 0).is_some()).await;
    let wire = sc.fake.robot_job("r-stop", 0).unwrap();
    eventually("its body", || {
        store::job_by_blackshard(&sc.w.app.db(), sc.c, wire["id"].as_str().unwrap()).unwrap().is_some()
    })
    .await;
    let id = robot_of(&sc, &wire);
    tokio::time::sleep(Duration::from_millis(100)).await;
    sc.s.say(json!({ "type": "stop" })).await;
    sc.s.until("the stopped answer", |v| {
        v["event"]["type"] == "message" && v["event"]["role"] == "agent" && v["event"]["status"] == "partial"
    })
    .await;
    assert!(sc.w.app.actor_position(sc.world, &id).is_some(), "the robot is still out");
    go.notify_one();
    eventually("its report still comes", || reports(&sc.fake).len() == 1).await;
    pause.notify_one();
}

#[tokio::test(flavor = "multi_thread")]
async fn robots_are_refused_wake_settings_and_live_with_the_world_reason() {
    let sc = scene(paced(20)).await;
    let bot = Fake::helper(owner(), "parent", 0);
    sc.fake.job_start(&bot).await.unwrap();
    let (failed, shown) = sc.fake.world_tool("wake_settings", json!({}), &bot).await;
    assert!(failed);
    assert_eq!(sc.w.app.lang_of_world(sc.world), crate::text::Lang::Tr);
    assert!(shown.as_str().unwrap().contains(&say(Code::WakeSettingsRobot)));
    let (failed, shown) = sc.fake.world_tool("live", json!({ "activities": [{ "type": "eat" }] }), &bot).await;
    let live = text(Code::LiveRobot);
    let shown = shown.as_str().unwrap();
    assert!(failed && (shown.contains(&live.tr) || shown.contains(&live.en)), "{shown}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_closed_world_takes_no_robot_body_and_the_robot_comes_out_when_a_screen_returns() {
    let sc = scene(paced(20)).await;
    let bot = Fake::helper(owner(), "parent", 0);
    sc.fake.job_start(&bot).await.unwrap();
    let id = robot_of(&sc, &bot);
    assert!(sc.w.app.actor_position(sc.world, &id).is_some());
    drop(sc.s);
    eventually("the world closes", || !sc.w.app.is_open(sc.world)).await;
    sc.w.app.life_tick_all();
    eventually("the robot is put away", || sc.w.app.actor_position(sc.world, &id).is_none()).await;
    assert_eq!(
        sc.fake.tool_start(&bot, "c1", "SearchIndexTool", json!({})).await.unwrap(),
        json!({ "decision": "run" }),
        "a closed world never holds"
    );
    assert!(sc.w.app.actor_position(sc.world, &id).is_none(), "it runs bodiless");
    sc.fake.tool_end(&bot, "c1", "SearchIndexTool", "done", "").await.unwrap();
    let mut s = sc.w.screen(&sc.cookie).await;
    s.until("a snapshot", |v| v["event"]["type"] == "snapshot").await;
    eventually("the world opens", || sc.w.app.is_open(sc.world)).await;
    let fake = sc.fake.clone();
    let wire = bot.clone();
    let held = tokio::spawn(async move { fake.tool_start(&wire, "c2", "SearchIndexTool", json!({})).await.unwrap() });
    s.until("the robot comes out of a dock", |v| {
        v["event"]["type"] == "robot_state"
            && v["event"]["moves"]
                .as_array()
                .unwrap()
                .iter()
                .any(|m| m["kind"] == "exit" && m["actor"] == id.as_str())
    })
    .await;
    assert_eq!(held.await.unwrap(), json!({ "decision": "run" }));
}

fn helper_of(parent: &Value, run_id: &str, title: &str) -> Value {
    let mut job = json!({
        "id": uuid::Uuid::new_v4().to_string(),
        "source": "helper",
        "owner": parent["owner"],
        "conversation_id": parent["conversation_id"],
        "helper": { "run_id": run_id, "index": 0, "title": title, "parent_job_id": parent["id"] }
    });
    if let Some(metadata) = parent.get("metadata") {
        job["metadata"] = metadata.clone();
    }
    job
}

async fn ended_at(fake: &Fake, helper: &Value, at: &str, report: &str) {
    let mut end = crate::testkit::fake::event(helper, json!({ "status": "done", "final_text": report, "error": null }));
    end["at"] = json!(at);
    fake.send(crate::hooks::JOB_END, end).await.unwrap();
}

async fn waited(fake: &Fake, parent: &Value, call: &str, name: &str, input: Value) {
    fake.tool_start(parent, call, name, input).await.unwrap();
    fake.tool_end(parent, call, name, "done", "{}").await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_report_agent_wait_already_returned_is_never_sent_whichever_hook_arrives_first_and_the_event_times_decide() {
    let mut sc = scene(paced(20)).await;
    let started = Arc::new(Notify::new());
    let hold = Arc::new(Notify::new());
    sc.fake.turn(Turn {
        answer: "Hepsine baktım".into(),
        started: Some(started.clone()),
        hold: Some(hold.clone()),
        ..Turn::default()
    });
    sc.fake.turn(Turn {
        answer: "Cem'in raporu geldi".into(),
        ..Turn::default()
    });
    sc.s.say(json!({ "type": "send", "text": "üç robot" })).await;
    started.notified().await;
    let (_, chat) = sc.fake.chats().last().cloned().unwrap();
    let tasks = |title: &str| json!({ "tasks": [{ "title": title, "prompt": "p" }], "background": true });
    let a = helper_of(&chat, "r-a", "Ada");
    waited(&sc.fake, &chat, "run-a", crate::robots::AGENT_RUN, tasks("Ada")).await;
    sc.fake.job_start(&a).await.unwrap();
    let a_end = crate::testkit::fake::now_iso();
    tokio::time::sleep(Duration::from_millis(30)).await;
    waited(&sc.fake, &chat, "wait-a", AGENT_WAIT, json!({ "run_id": "r-a" })).await;
    ended_at(&sc.fake, &a, &a_end, "Ada'nın raporu").await;
    let b = helper_of(&chat, "r-b", "Bora");
    waited(&sc.fake, &chat, "run-b", crate::robots::AGENT_RUN, tasks("Bora")).await;
    sc.fake.job_start(&b).await.unwrap();
    ended_at(&sc.fake, &b, &crate::testkit::fake::now_iso(), "Bora'nın raporu").await;
    tokio::time::sleep(Duration::from_millis(30)).await;
    waited(&sc.fake, &chat, "wait-b", AGENT_WAIT, json!({ "run_id": "r-b" })).await;
    let c = helper_of(&chat, "r-c", "Cem");
    waited(&sc.fake, &chat, "run-c", crate::robots::AGENT_RUN, tasks("Cem")).await;
    sc.fake.job_start(&c).await.unwrap();
    waited(&sc.fake, &chat, "status-c", AGENT_STATUS, json!({ "run_id": "r-c", "index": 0 })).await;
    tokio::time::sleep(Duration::from_millis(30)).await;
    ended_at(&sc.fake, &c, &crate::testkit::fake::now_iso(), "Cem'in raporu").await;
    let read: Vec<(String, Option<i64>)> = {
        let db = sc.w.app.db();
        let mut stmt = db
            .prepare("SELECT run_id, read_at FROM robot_reports WHERE world_id = ?1 AND kind = 'report' ORDER BY rowid")
            .unwrap();
        stmt.query_map([sc.world], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap()
            .map(Result::unwrap)
            .collect()
    };
    assert!(read[0].1.is_some(), "agent_wait ended after Ada had: read, though its end came later");
    assert!(read[1].1.is_some(), "Bora ended first: read");
    assert!(read[2].1.is_none(), "agent_status saw Cem still running: not read");
    hold.notify_one();
    eventually("the unread report goes out", || reports(&sc.fake).len() == 1).await;
    tokio::time::sleep(Duration::from_millis(400)).await;
    assert_eq!(reports(&sc.fake).len(), 1, "only Cem's report is sent, once");
    let said = told(&reports(&sc.fake)[0]);
    assert!(said.contains("### Cem (done)\nCem'in raporu"), "{said}");
    assert!(!said.contains("Ada") && !said.contains("Bora"), "{said}");
}

fn done_at(sc: &Scene, chore: &str) -> i64 {
    sc.w.app
        .db()
        .query_row(
            "SELECT done_at FROM chores WHERE world_id = ?1 AND chore = ?2",
            rusqlite::params![sc.world, chore],
            |r| r.get(0),
        )
        .unwrap_or(0)
}

#[tokio::test(flavor = "multi_thread")]
async fn every_chore_handed_over_with_robot_true_sends_a_robot_from_its_bay_to_the_item_where_it_plays_the_move_and_goes_home() {
    let mut sc = scene(crate::rules::Rules {
        life_pace_permille: 10,
        life_tick_ms: 20,
        body_sweep_every_ms: 50,
        ..paced(10)
    })
    .await;
    let quiet =
        sc.w.http
            .patch(sc.w.url("/api/settings"))
            .header("cookie", format!("engram_world={}", sc.cookie))
            .json(&json!({ "leisure": false, "forced_below": 0 }))
            .send()
            .await
            .unwrap();
    assert_eq!(quiet.status(), 200);
    let house = crate::layout::house();
    let mut rooms = HashSet::new();
    for chore in crate::rules::chores::CHORES.iter().map(|c| c.id) {
        let before = done_at(&sc, chore);
        let from = sc.s.seen.len();
        let job = Fake::job("trigger", owner());
        sc.fake.job_start(&job).await.unwrap();
        let (failed, answer) = sc
            .fake
            .world_tool("live", json!({ "activities": [{ "type": chore, "robot": true }] }), &job)
            .await;
        assert!(!failed, "{chore}: {answer}");
        assert_eq!(answer["activities"][0]["robot"], true, "{chore}: {answer}");
        let anim = crate::life::anim_of(chore, None);
        let played = later(&mut sc.s, from, chore, |v| {
            v["event"]["type"] == "animation_start"
                && v["event"]["animation"] == anim.as_str()
                && v["event"]["actor"].as_str().is_some_and(|a| a.starts_with(crate::rules::ROBOT_PREFIX))
        })
        .await;
        let aid = played["event"]["actor"].as_str().unwrap().to_string();
        let item = house.item(played["event"]["item"].as_str().unwrap()).unwrap();
        assert_eq!(Some(item.item.as_str()), crate::life::item_of(chore, None), "{chore} plays at its own item");
        let stand = crate::life::stops(chore, item)[0];
        let walked = sc.s.seen[from..]
            .iter()
            .take_while(|v| v["event"]["type"] != "animation_start" || v["event"]["animation"] != anim.as_str())
            .filter(|v| v["event"]["type"] == "actor_move" && v["event"]["actor"] == aid.as_str())
            .last();
        let path = walked.unwrap_or_else(|| panic!("{chore}: the robot never left its bay"))["event"]["path"].clone();
        let end = path.as_array().unwrap().last().unwrap().clone();
        assert!(
            near(&end, &json!({ "x": stand.x, "y": stand.y })),
            "{chore}: the walk ends at the {} ({end})",
            item.id
        );
        rooms.insert(crate::here::region(stand));
        later(&mut sc.s, from, "the robot settles in its bay", |v| {
            v["event"]["type"] == "robot_state"
                && v["event"]["moves"]
                    .as_array()
                    .is_some_and(|m| m.iter().any(|m| m["kind"] == "settle" && m["actor"] == aid.as_str()))
        })
        .await;
        eventually("the chore is done", || done_at(&sc, chore) > before).await;
        sc.fake.job_end(&job, "done", "").await.unwrap();
    }
    assert!(rooms.len() >= 3, "the chores span the house: {rooms:?}");
}

async fn activity_page(sc: &Scene, query: &str) -> Value {
    sc.w.http
        .get(sc.w.url(&format!("/api/activity{query}")))
        .header("cookie", format!("engram_world={}", sc.cookie))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap()
}

type ChoreRow = (String, String, String, String, String, Option<String>, Option<i64>);

fn robot_chores(sc: &Scene) -> Vec<ChoreRow> {
    let db = sc.w.app.db();
    let mut stmt = db
        .prepare("SELECT name, coalesce(item, ''), source, status, coalesce(job_id, ''), result, ended_at FROM activity_log WHERE world_id = ?1 AND kind = 'chore' AND actor = 'robot'")
        .unwrap();
    stmt.query_map([sc.world], |r| {
        let result: Option<Vec<u8>> = r.get(5)?;
        Ok((
            r.get(0)?,
            r.get(1)?,
            r.get(2)?,
            r.get(3)?,
            r.get(4)?,
            result.map(|b| crate::db::unpack(&b)),
            r.get(6)?,
        ))
    })
    .unwrap()
    .map(Result::unwrap)
    .collect()
}

#[tokio::test(flavor = "multi_thread")]
async fn a_chore_handed_to_a_robot_is_one_robot_row_linked_to_the_engrams_job_running_then_done() {
    let sc = scene(crate::rules::Rules {
        life_pace_permille: 10,
        life_tick_ms: 20,
        body_sweep_every_ms: 50,
        ..paced(10)
    })
    .await;
    let job = Fake::job("trigger", owner());
    sc.fake.job_start(&job).await.unwrap();
    let engram = store::job_by_blackshard(&sc.w.app.db(), sc.c, job["id"].as_str().unwrap()).unwrap().unwrap().id;
    let (failed, answer) = sc
        .fake
        .world_tool("live", json!({ "activities": [{ "type": "dishes", "robot": true }] }), &job)
        .await;
    assert!(!failed, "{answer}");
    let rows = robot_chores(&sc);
    assert_eq!(rows.len(), 1, "the hand-off is recorded at once: {rows:?}");
    let (name, item, source, status, by, result, ended) = rows[0].clone();
    assert_eq!(
        (name.as_str(), item.as_str(), source.as_str(), status.as_str()),
        ("dishes", "kitchen_sink", "trigger", "running")
    );
    assert_eq!(by, engram, "the row links back to the engram's request");
    assert_eq!((result, ended), (None, None));
    sc.fake.job_end(&job, "done", "").await.unwrap();
    eventually("the robot finishes the dishes", || robot_chores(&sc).first().is_some_and(|r| r.3 == "done")).await;
    let (_, _, _, status, _, result, ended) = robot_chores(&sc).remove(0);
    assert_eq!(status, "done", "the engram's job ending does not cancel the robot's work");
    let result: Value = serde_json::from_str(&result.unwrap()).unwrap();
    assert_eq!((result["status"].as_str(), result["robot"].as_bool()), (Some("done"), Some(true)));
    assert!(result["bay"].as_u64().is_some_and(|b| b < 10), "{result}");
    assert!(ended.is_some());
    let own: i64 =
        sc.w.app
            .db()
            .query_row(
                "SELECT count(*) FROM activity_log WHERE world_id = ?1 AND kind = 'chore' AND actor = 'agent'",
                [sc.world],
                |r| r.get(0),
            )
            .unwrap();
    assert_eq!(own, 0, "the robot's chore is not the engram's own");
    let all = activity_page(&sc, "").await;
    let shown: Vec<&Value> = all["records"].as_array().unwrap().iter().filter(|r| r["kind"] == "chore").collect();
    assert_eq!(shown.len(), 1, "one row, shown without filters: {all}");
    assert_eq!(
        (shown[0]["actor"].as_str(), shown[0]["job_id"].as_str()),
        (Some("robot"), Some(engram.as_str()))
    );
    let robots = activity_page(&sc, "?actor=robot&kind=chore").await;
    assert_eq!(robots["total"], 1, "{robots}");
    let mine = activity_page(&sc, "?actor=agent&kind=chore").await;
    assert_eq!(mine["total"], 0, "{mine}");
}

#[tokio::test(flavor = "multi_thread")]
async fn chores_handed_over_the_mcp_tool_alone_walk_the_engram_to_the_robot_station_and_no_robot_leaves_before_the_order() {
    let mut sc = scene(crate::rules::Rules {
        life_pace_permille: 10,
        life_tick_ms: 20,
        body_sweep_every_ms: 50,
        ..paced(10)
    })
    .await;
    let job = Fake::job("chat", owner());
    sc.fake.job_start(&job).await.unwrap();
    // At this pace the idle engram strolls every few hundred milliseconds: a stroll it began before the job took the
    // body is read here, so the walk looked for is the one the hand-off makes.
    sc.s.caught_up().await;
    let from = sc.s.mark();
    let seven = ["trash", "dishes", "wipe_table", "dust", "mop", "sweep", "laundry"];
    let first = json!({ "activities": seven.map(|c| json!({ "type": c, "robot": true })) });
    let second = json!({ "activities": [{ "type": "make_bed", "robot": true }] });
    let (fake, again) = (sc.fake.clone(), job.clone());
    let later_call = tokio::spawn(async move {
        tokio::time::sleep(Duration::from_millis(100)).await;
        fake.world_tool("live", second, &again).await
    });
    let (failed, answer) = sc.fake.world_tool("live", first, &job).await;
    assert!(!failed, "{answer}");
    let (failed, answer) = later_call.await.unwrap();
    assert!(!failed, "{answer}");
    let walked = later(&mut sc.s, from, "the engram's walk", |v| {
        v["event"]["type"] == "actor_move" && v["event"]["actor"] == AGENT
    })
    .await;
    let ordered = later(&mut sc.s, from, "the order at the station", |v| {
        v["event"]["type"] == "animation_start" && v["event"]["actor"] == AGENT && v["event"]["animation"] == crate::robots::AGENT_RUN
    })
    .await;
    assert_eq!(ordered["event"]["item"], "robot_station_1");
    let to = walked["event"]["path"].as_array().unwrap().last().cloned().unwrap();
    let station = crate::layout::house().item("robot_station_1").unwrap();
    let stand = crate::layout::point(station.stand);
    assert!(
        (to["x"].as_f64().unwrap() - stand.x).abs() < 0.5 && (to["y"].as_f64().unwrap() - stand.y).abs() < 0.5,
        "the engram walks to the station first: {walked}"
    );
    let given = ordered["event"]["start"].as_i64().unwrap();
    for chore in seven.iter().chain(["make_bed"].iter()) {
        later(&mut sc.s, from, chore, |v| {
            v["event"]["type"] == "animation_start"
                && v["event"]["animation"] == *chore
                && v["event"]["actor"].as_str().is_some_and(|a| a.starts_with(crate::rules::ROBOT_PREFIX))
        })
        .await;
    }
    let exits = dock_moves(&sc.s, "exit");
    assert_eq!(exits.len(), 8, "eight robots for eight chores: {exits:?}");
    for m in &exits {
        assert!(m["start"].as_i64().unwrap() >= given, "a robot leaves only after the order: {m} {given}");
    }
    sc.fake.job_end(&job, "done", "").await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn with_no_screen_watching_a_hand_off_still_walks_to_the_station_in_its_real_time_and_orders_there() {
    let mut sc = scene(crate::rules::Rules {
        life_pace_permille: 10,
        life_tick_ms: 20,
        body_sweep_every_ms: 50,
        ..paced(200)
    })
    .await;
    sc.s.say(json!({ "type": "visibility", "visible": false })).await;
    let (app, world) = (sc.w.app.clone(), sc.world);
    crate::testkit::eventually("nobody watches", || !app.holding(world)).await;
    let from = sc.s.seen.len();
    let job = Fake::job("chat", owner());
    sc.fake.job_start(&job).await.unwrap();
    let asked = std::time::Instant::now();
    let (failed, answer) = sc
        .fake
        .world_tool("live", json!({ "activities": [{ "type": "trash", "robot": true }] }), &job)
        .await;
    assert!(!failed, "{answer}");
    let answered = asked.elapsed().as_millis() as i64;
    let walked = later(&mut sc.s, from, "the engram's walk", |v| {
        v["event"]["type"] == "actor_move" && v["event"]["actor"] == AGENT
    })
    .await;
    let ordered = later(&mut sc.s, from, "the order at the station", |v| {
        v["event"]["type"] == "animation_start" && v["event"]["actor"] == AGENT && v["event"]["animation"] == crate::robots::AGENT_RUN
    })
    .await;
    assert_eq!(ordered["event"]["item"], "robot_station_1");
    let to = walked["event"]["path"].as_array().unwrap().last().cloned().unwrap();
    let stand = crate::layout::point(crate::layout::house().item("robot_station_1").unwrap().stand);
    assert!(
        (to["x"].as_f64().unwrap() - stand.x).abs() < 0.5 && (to["y"].as_f64().unwrap() - stand.y).abs() < 0.5,
        "{walked}"
    );
    let duration = walked["event"]["duration_ms"].as_i64().unwrap();
    assert!(duration > 0, "a real walk, never a jump: {walked}");
    let arrival = walked["event"]["start"].as_i64().unwrap() + duration;
    assert!(
        ordered["event"]["start"].as_i64().unwrap() >= arrival - 5,
        "the order comes after the arrival: {ordered} {walked}"
    );
    assert!(
        answered >= duration - 50,
        "the call waits for the walk as when someone watches: {answered} ms for a {duration} ms walk"
    );
    sc.fake.job_end(&job, "done", "").await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn finishing_the_filter_swap_sends_the_restored_oxygen_in_the_same_batch_as_the_chore_coming_off() {
    let mut sc = scene(crate::rules::Rules {
        life_pace_permille: 10,
        life_tick_ms: 20,
        body_sweep_every_ms: 50,
        ..paced(10)
    })
    .await;
    let overdue = sc.w.app.chores_now() - 5 * 86_400_000;
    sc.w.app
        .db()
        .execute(
            "UPDATE chores SET done_at = ?2 WHERE world_id = ?1 AND chore = 'scrubber_filter'",
            rusqlite::params![sc.world, overdue],
        )
        .unwrap();
    let before = sc.w.app.calendar_of(sc.world).station;
    let loss = crate::rules::station::STATION.oxygen_loss[3];
    assert!(
        (before.oxygen_normal - before.oxygen - loss).abs() < 0.11,
        "the neglected filter shows: {before:?}"
    );
    let from = sc.s.seen.len();
    let job = Fake::job("chat", owner());
    sc.fake.job_start(&job).await.unwrap();
    let (failed, answer) = sc.fake.world_tool("live", json!({ "activities": [{ "type": "scrubber_filter" }] }), &job).await;
    assert!(!failed, "{answer}");
    let done = later(&mut sc.s, from, "the filter swap done", |v| {
        v["event"]["type"] == "activity_state" && v["event"]["activity"] == "scrubber_filter" && v["event"]["status"] == "done"
    })
    .await;
    let seq = |v: &Value| v["seq"].as_i64().unwrap();
    let cleared =
        sc.s.seen
            .iter()
            .skip(from)
            .find(|v| {
                v["event"]["type"] == "chores"
                    && v["event"]["chores"]
                        .as_array()
                        .unwrap()
                        .iter()
                        .any(|c| c["chore"] == "scrubber_filter" && c["since"].as_i64().unwrap() > sc.w.app.chores_now())
            })
            .cloned()
            .expect("the chores view without the filter swap");
    let station =
        sc.s.seen
            .iter()
            .find(|v| seq(v) == seq(&cleared) + 1)
            .cloned()
            .expect("an event right after the chores view");
    assert_eq!(
        station["event"]["type"], "station",
        "the station view follows the chores view at once: {station}"
    );
    assert_eq!(
        station["event"]["oxygen"], station["event"]["oxygen_normal"],
        "the oxygen is back to normal: {station}"
    );
    assert!(
        (seq(&done) - seq(&cleared)).abs() <= 8 && (done["server_time"].as_i64().unwrap() - station["server_time"].as_i64().unwrap()).abs() <= 5,
        "one tick carries the chore done, the chores view and the station view: {done} {cleared} {station}"
    );
    let after = sc.w.app.calendar_of(sc.world).station;
    assert_eq!(after.oxygen, after.oxygen_normal, "the next calendar agrees: {after:?}");
    sc.fake.job_end(&job, "done", "").await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn maintenance_is_a_chore_the_engram_does_itself_or_hands_to_the_robots_at_the_station_and_both_are_logged() {
    let mut sc = scene(crate::rules::Rules {
        life_pace_permille: 10,
        life_tick_ms: 20,
        body_sweep_every_ms: 50,
        ..paced(10)
    })
    .await;
    let from = sc.s.seen.len();
    let job = Fake::job("chat", owner());
    sc.fake.job_start(&job).await.unwrap();
    let three = json!({ "activities": crate::rules::chores::PLANT_CHORES.map(|c| json!({ "type": c, "robot": true })) });
    let (failed, answer) = sc.fake.world_tool("live", three, &job).await;
    assert!(!failed, "{answer}");
    let ordered = later(&mut sc.s, from, "the order at the station", |v| {
        v["event"]["type"] == "animation_start" && v["event"]["actor"] == AGENT && v["event"]["animation"] == crate::robots::AGENT_RUN
    })
    .await;
    assert_eq!(ordered["event"]["item"], "robot_station_1");
    let given = ordered["event"]["start"].as_i64().unwrap();
    let plant = || crate::rules::chores::CHORE_ITEMS.iter().filter(|(c, _)| crate::rules::chores::plant_chore(c));
    for (chore, item) in plant() {
        let started = later(&mut sc.s, from, chore, |v| {
            v["event"]["type"] == "animation_start"
                && v["event"]["animation"] == *chore
                && v["event"]["actor"].as_str().is_some_and(|a| a.starts_with(crate::rules::ROBOT_PREFIX))
        })
        .await;
        assert_eq!(started["event"]["item"], format!("{item}_1"), "{chore} is done at its machine");
        assert!(started["event"]["start"].as_i64().unwrap() >= given, "{chore} starts after the order");
    }
    eventually("three robot rows in the activity log", || {
        let rows = sc.w.activity(sc.world);
        crate::rules::chores::PLANT_CHORES
            .iter()
            .all(|c| rows.iter().any(|a| a.name == *c && a.actor.starts_with("robot")))
    })
    .await;
    let mine = sc.s.seen.len();
    let own = json!({ "activities": crate::rules::chores::PLANT_CHORES.map(|c| json!({ "type": c })) });
    let (failed, answer) = sc.fake.world_tool("live", own, &job).await;
    assert!(!failed, "the engram may do the maintenance itself: {answer}");
    for (chore, item) in plant() {
        let started = later(&mut sc.s, mine, chore, |v| {
            v["event"]["type"] == "animation_start" && v["event"]["animation"] == *chore && v["event"]["actor"] == AGENT
        })
        .await;
        assert_eq!(started["event"]["item"], format!("{item}_1"), "the engram does {chore} at its machine");
    }
    eventually("three rows of the engram's own in the activity log", || {
        let rows = sc.w.activity(sc.world);
        crate::rules::chores::PLANT_CHORES
            .iter()
            .all(|c| rows.iter().any(|a| a.name == *c && !a.actor.starts_with("robot")))
    })
    .await;
    sc.fake.job_end(&job, "done", "").await.unwrap();
}
