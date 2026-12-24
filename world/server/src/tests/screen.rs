use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use axum::http::{header, StatusCode, Uri};
use axum::response::IntoResponse;
use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use tokio_tungstenite::tungstenite::Message;

use crate::rules::{Rules, AGENT};
use crate::testkit::{quick, start_serving, FakeRobot, FakeRun, FakeTool, Turn};

const ROBOT_TITLE: &str = "Deniz feneri araştırması";
const RUN_ID: &str = "r-screen";

fn dist() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join("dist")
}

fn chrome() -> Option<PathBuf> {
    let asked = std::env::var_os("ENGRAM_WORLD_CHROME").map(PathBuf::from);
    let known = [
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
        "/usr/bin/google-chrome",
        "/usr/bin/chromium",
    ];
    asked.or_else(|| known.iter().map(PathBuf::from).find(|p| p.exists()))
}

fn mime(path: &Path) -> &'static str {
    match path.extension().and_then(|e| e.to_str()).unwrap_or("") {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" => "application/json",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "woff2" => "font/woff2",
        _ => "application/octet-stream",
    }
}

fn screen_router(root: PathBuf) -> axum::Router {
    axum::Router::new().fallback(move |uri: Uri| {
        let root = root.clone();
        async move {
            let rel = uri.path().trim_start_matches('/');
            let rel = if rel.is_empty() { "index.html" } else { rel };
            if rel.split('/').any(|p| p == "..") {
                return StatusCode::NOT_FOUND.into_response();
            }
            let file = root.join(rel);
            match tokio::fs::read(&file).await {
                Ok(bytes) => ([(header::CONTENT_TYPE, mime(&file)), (header::CACHE_CONTROL, "no-cache")], bytes).into_response(),
                Err(_) => StatusCode::NOT_FOUND.into_response(),
            }
        }
    })
}

struct Cdp {
    ws: tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>,
    next: u64,
}

impl Cdp {
    async fn call(&mut self, method: &str, params: Value) -> Value {
        self.next += 1;
        let id = self.next;
        let ask = json!({ "id": id, "method": method, "params": params });
        self.ws.send(Message::Text(ask.to_string().into())).await.unwrap();
        loop {
            let msg = tokio::time::timeout(Duration::from_secs(30), self.ws.next())
                .await
                .expect("the browser answers")
                .unwrap()
                .unwrap();
            if let Message::Text(text) = msg {
                let v: Value = serde_json::from_str(text.as_str()).unwrap();
                if v["id"] == id {
                    assert!(v.get("error").is_none(), "{method}: {v}");
                    return v["result"].clone();
                }
            }
        }
    }

    async fn eval(&mut self, script: &str) -> Value {
        let r = self
            .call("Runtime.evaluate", json!({ "expression": script, "returnByValue": true, "awaitPromise": true }))
            .await;
        assert!(r.get("exceptionDetails").is_none(), "{script}: {r}");
        r["result"]["value"].clone()
    }

    async fn until(&mut self, what: &str, script: &str) -> Value {
        let deadline = Instant::now() + Duration::from_secs(60);
        loop {
            let v = self.eval(script).await;
            if !v.is_null() && v != json!(false) {
                return v;
            }
            if Instant::now() >= deadline {
                let seen = self.eval("JSON.stringify({ live: window.__world && window.__world.live, frames: window.__world && window.__world.frames, text: (document.querySelector('#panel') || document.body).innerText.slice(0, 300), res: performance.getEntriesByType('resource').filter((r) => !r.name.includes('/assets/index')).slice(0, 12).map((r) => r.name.split('/').pop() + ':' + r.responseStatus) })").await;
                panic!("the screen never showed {what}: {seen}");
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
    }
}

struct Browser {
    child: std::process::Child,
    _dir: tempfile::TempDir,
    cdp: Cdp,
}

impl Drop for Browser {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

async fn browser(binary: &Path) -> Browser {
    let dir = tempfile::tempdir().unwrap();
    let gl: &[&str] = if std::env::var("ENGRAM_WORLD_GL").as_deref() == Ok("soft") {
        &["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
    } else {
        &["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
    };
    let child = std::process::Command::new(binary)
        .args([
            "--headless=new",
            "--remote-debugging-port=0",
            "--no-first-run",
            "--no-default-browser-check",
            "--disable-background-timer-throttling",
            "--disable-renderer-backgrounding",
            "--disable-backgrounding-occluded-windows",
            "--window-size=1280,800",
        ])
        .args(gl)
        .arg(format!("--user-data-dir={}", dir.path().display()))
        .arg("about:blank")
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
        .expect("chrome starts");
    let port_file = dir.path().join("DevToolsActivePort");
    let deadline = Instant::now() + Duration::from_secs(20);
    let port = loop {
        if let Some(p) = std::fs::read_to_string(&port_file)
            .ok()
            .and_then(|t| t.lines().next().and_then(|l| l.trim().parse::<u16>().ok()))
        {
            break p;
        }
        assert!(Instant::now() < deadline, "chrome never opened its debugging port");
        tokio::time::sleep(Duration::from_millis(50)).await;
    };
    let pages: Value = reqwest::get(format!("http://127.0.0.1:{port}/json/list")).await.unwrap().json().await.unwrap();
    let url = pages
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["type"] == "page")
        .and_then(|p| p["webSocketDebuggerUrl"].as_str())
        .unwrap()
        .to_string();
    let (ws, _) = tokio_tungstenite::connect_async(url).await.unwrap();
    let mut cdp = Cdp { ws, next: 0 };
    cdp.call("Page.enable", json!({})).await;
    cdp.call("Runtime.enable", json!({})).await;
    Browser { child, _dir: dir, cdp }
}

fn tool(name: &str, input: Value) -> FakeTool {
    FakeTool {
        name: name.into(),
        input,
        result: "{}".into(),
    }
}

fn distance(a: &Value, b: (f64, f64)) -> f64 {
    (a["x"].as_f64().unwrap() - b.0).hypot(a["y"].as_f64().unwrap() - b.1)
}

const SAMPLE: &str = "(() => { const w = window.__world; return w && w.live ? { t: w.live.serverTime, actors: w.actors, socket: w.live.socket, snapshots: w.live.snapshots } : null; })()";

#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs Chrome and a built screen: npm run build, then cargo test --locked -- --ignored screen"]
async fn the_built_screen_follows_the_server_a_chat_with_two_tools_and_a_robot() {
    let Some(binary) = chrome() else {
        eprintln!("no Chrome found, set ENGRAM_WORLD_CHROME");
        return;
    };
    assert!(dist().join("index.html").exists(), "build the screen first: npm run build in world/");
    let pace = std::env::var("ENGRAM_WORLD_PACE").ok().and_then(|p| p.parse().ok()).unwrap_or(1000);
    let rules = Rules {
        pace_permille: pace,
        ..quick()
    };
    let w = start_serving(rules, screen_router(dist())).await;
    let (fake, c) = w.profile("ekran").await;
    let key = fake.key("k1", Some("p1"));
    let mut b = browser(&binary).await;
    let origin = format!("http://{}", w.addr);
    b.cdp.call("Page.navigate", json!({ "url": format!("{origin}/?quality=low") })).await;
    b.cdp
        .until("the first frame", "!!(window.__world && window.__world.ready && window.__world.actors)")
        .await;
    let before = b.cdp.eval("window.__world.actors").await;
    let names: Vec<String> = before.as_object().unwrap().keys().cloned().collect();
    assert!(
        names.iter().all(|n| n == "agent" || n.starts_with("dock:")),
        "only the agent and docked robots before sign in: {names:?}"
    );
    assert_eq!(before["agent"]["move"], json!("cryo_in"), "with no world the agent sleeps in the cryo capsule");
    b.cdp.until("the sign in form", "!!document.querySelector('form[data-login] #login-key')").await;
    b.cdp
        .eval(&format!(
            "(() => {{ const i = document.querySelector('#login-key'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, '{key}'); i.dispatchEvent(new Event('input', {{ bubbles: true }})); document.querySelector('form[data-login] button[type=submit]').click(); return true; }})()"
        ))
        .await;
    b.cdp
        .until(
            "the snapshot",
            "!!(window.__world && window.__world.live && window.__world.live.snapshots > 0 && window.__world.live.socket === 'open')",
        )
        .await;
    let (cookie, world) = w.signed_in(c, &key).await;
    let mut rec = w.screen(&cookie).await;
    rec.say(json!({ "type": "visibility", "visible": false })).await;
    let shown = b.cdp.eval("document.visibilityState").await;
    assert_eq!(shown, json!("visible"));

    fake.turn(Turn {
        answer: "Feneri araştırdım.".into(),
        tools: vec![
            tool("web_search", json!({ "query": "deniz feneri" })),
            tool("SearchIndexTool", json!({ "query": "fener" })),
        ],
        run: Some(FakeRun {
            run_id: RUN_ID.into(),
            robots: vec![FakeRobot {
                title: ROBOT_TITLE.into(),
                tools: vec![tool("web_search", json!({ "query": "fener tarihi" }))],
                report: "Fener 1890'da yapıldı.".into(),
                ..FakeRobot::default()
            }],
            wait: false,
        }),
        ..Turn::default()
    });
    b.cdp.eval("window.__engram.bus.send({ type: 'send', text: 'Deniz fenerini araştır' })").await;

    let started = Instant::now();
    let mut samples: Vec<Value> = Vec::new();
    let mut robot: Option<String> = None;
    let mut quiet_since: Option<Instant> = None;
    loop {
        let s = b.cdp.eval(SAMPLE).await;
        let server_agent = w.app.actor_position(world, AGENT);
        let server_robot = robot.as_deref().and_then(|r| w.app.actor_position(world, r));
        if robot.is_none() {
            robot = s["actors"].as_object().and_then(|a| a.keys().find(|k| k.starts_with("robot:")).cloned());
        }
        samples.push(json!({
            "at_ms": started.elapsed().as_millis() as u64,
            "server_time": s["t"],
            "agent": s["actors"]["agent"],
            "server_agent": server_agent,
            "robot": robot.as_deref().map(|r| s["actors"][r].clone()),
            "server_robot": server_robot,
        }));
        let answered = fake.robots_running(RUN_ID) == 0 && !fake.chats().is_empty() && robot.is_some();
        let home = w.app.body_view(world).3.iter().all(|d| d.robots.is_empty());
        if answered && home {
            let since = *quiet_since.get_or_insert_with(Instant::now);
            if since.elapsed() > Duration::from_secs(5) {
                break;
            }
        }
        assert!(started.elapsed() < Duration::from_secs(150), "the chat and the robot never settled");
        tokio::time::sleep(Duration::from_millis(100)).await;
    }

    while rec.next_before(tokio::time::Instant::now() + Duration::from_millis(200)).await.is_some() {}
    let stream = serde_json::to_string_pretty(&rec.seen).unwrap();
    if let Some(path) = std::env::var_os("ENGRAM_WORLD_RECORD") {
        std::fs::write(path, &stream).unwrap();
    }
    let out = PathBuf::from(std::env::var("CARGO_TARGET_DIR").unwrap_or_else(|_| env!("CARGO_MANIFEST_DIR").to_string() + "/target")).join("screen-e2e.json");
    std::fs::write(&out, serde_json::to_string_pretty(&samples).unwrap()).unwrap();
    std::fs::write(out.with_file_name("screen-e2e-stream.json"), &stream).unwrap();
    eprintln!("samples: {}", out.display());

    let moves_of = |who: &str| -> Vec<String> {
        let mut seen: Vec<String> = Vec::new();
        for s in &samples {
            if let Some(m) = s[who]["move"].as_str() {
                if seen.last().map(String::as_str) != Some(m) {
                    seen.push(m.to_string());
                }
            }
        }
        seen
    };
    let agent_moves = moves_of("agent");
    let order = ["agent_run", "web_search", "SearchIndexTool"];
    let mut at = 0;
    for m in &agent_moves {
        if at < order.len() && m == order[at] {
            at += 1;
        }
    }
    assert_eq!(at, order.len(), "the agent plays agent_run and both tools in order: {agent_moves:?}");

    let near_item = |kind: &str, s: &Value| -> f64 {
        crate::layout::house()
            .copies_of(kind)
            .map(|i| distance(&s["agent"], (i.stand[0], i.stand[1])))
            .fold(f64::INFINITY, f64::min)
    };
    for (anim, kind) in [
        ("agent_run", "robot_station"),
        ("web_search", "hacker_station"),
        ("SearchIndexTool", "orb_cabinet"),
    ] {
        let during: Vec<&Value> = samples.iter().filter(|s| s["agent"]["move"] == anim && s["agent"]["phase"] == "loop").collect();
        assert!(!during.is_empty(), "the agent plays {anim}");
        for s in during {
            assert!(near_item(kind, s) < 1.0, "the agent is at the {kind} while it plays {anim}: {s}");
        }
    }

    let walking: Vec<&Value> = samples
        .iter()
        .filter(|s| s["agent"]["phase"] == "walking" && s["server_agent"].is_object())
        .collect();
    assert!(walking.len() > 10, "the agent walks between the items");
    let worst = walking
        .iter()
        .map(|s| {
            distance(
                &s["agent"],
                (s["server_agent"]["x"].as_f64().unwrap(), s["server_agent"]["y"].as_f64().unwrap()),
            )
        })
        .fold(0.0, f64::max);
    assert!(worst < 1.2, "the walking agent stays on the server's path, worst gap {worst:.2} m");

    let robot_moves = moves_of("robot");
    for m in ["robot_dock_out", "web_search", "robot_dock_in"] {
        assert!(robot_moves.iter().any(|x| x == m), "the robot plays {m}: {robot_moves:?}");
    }
    let with_robot: Vec<&Value> = samples.iter().filter(|s| s["robot"].is_object()).collect();
    let first = &with_robot.first().expect("the robot shows")["robot"];
    let dock = (first["x"].as_f64().unwrap(), first["y"].as_f64().unwrap());
    let farthest = with_robot.iter().map(|s| distance(&s["robot"], dock)).fold(0.0, f64::max);
    assert!(farthest > 3.0, "the robot leaves its dock, {farthest:.2} m away at most");
    let last = &with_robot.last().unwrap()["robot"];
    assert!(distance(last, dock) < 0.25, "the robot comes back to its dock: {last} vs {dock:?}");
    let title = b.cdp.eval("window.__engram.view.get().robots.map(r => r.title)").await;
    assert!(title.as_array().is_some(), "{title}");
}
