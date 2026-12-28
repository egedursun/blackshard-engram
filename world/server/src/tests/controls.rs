use reqwest::Method;
use serde_json::{json, Value};

use super::body::{paced, scene, Scene};
use crate::testkit::{FakeApproval, FakeTool, Turn};

struct Other {
    cookie: String,
}

async fn call_as(sc: &Scene, cookie: &str, method: Method, path: &str, body: Option<Value>) -> (u16, Value) {
    let mut request = sc.w.http.request(method, sc.w.url(path)).header("cookie", format!("engram_world={cookie}"));
    if let Some(body) = body {
        request = request.json(&body);
    }
    let response = request.send().await.unwrap();
    let status = response.status().as_u16();
    (status, response.json().await.unwrap_or(Value::Null))
}

async fn call(sc: &Scene, method: Method, path: &str, body: Option<Value>) -> (u16, Value) {
    call_as(sc, &sc.cookie.clone(), method, path, body).await
}

async fn other(sc: &Scene) -> Other {
    let key = sc.fake.key("k2", Some("p2"));
    let (cookie, world) = sc.w.signed_in(sc.c, &key).await;
    assert_ne!(world, sc.world, "the second key opens its own world");
    Other { cookie }
}

fn job(id: &str, status: &str) -> Value {
    json!({ "id": id, "sessionId": "is-gizli", "command": "npm run build\nikinci satır", "cwd": "/Users/deniz/proje", "status": status, "exitCode": null, "startedAt": 1_000, "finishedAt": null, "bytes": 12 })
}

fn helper(run: &str, status: &str) -> Value {
    json!({ "runId": run, "index": 0, "sessionId": "is-gizli", "title": "Kaynakları tara", "prompt": "Deniz fenerleri hakkında yaz", "status": status, "steps": 3, "tool": "web_search", "report": null, "startedAt": 2_000, "finishedAt": null })
}

#[tokio::test(flavor = "multi_thread")]
async fn background_commands_and_helpers_of_this_world_are_read_steered_and_stopped_and_others_answer_not_found() {
    let sc = scene(paced(20)).await;
    sc.fake.add_job(job("j-mine", "running"), "derleniyor\nbitti\n", "k1");
    sc.fake.add_job(job("j-app", "running"), "uygulama", "");
    sc.fake.add_run(
        helper("r-mine", "running"),
        json!([{ "type": "text", "text": "Buldum" }, { "type": "tool", "name": "web_search", "status": "done", "input": { "query": "fener\nayrıntı" } }]),
        "k1",
    );
    sc.fake.add_run(helper("r-app", "running"), json!([]), "");

    let (status, out) = call(&sc, Method::GET, "/api/shells/j-mine/output?since=0", None).await;
    assert_eq!(status, 200, "{out}");
    assert_eq!(out["output"], "derleniyor\nbitti\n");
    assert_eq!(out["job"]["command"], "npm run build\nikinci satır");
    assert_eq!(
        call(&sc, Method::GET, "/api/shells/j-app/output", None).await.0,
        404,
        "a command the app ran is not this world's"
    );
    assert_eq!(call(&sc, Method::GET, "/api/shells/..%2Fx/output", None).await.0, 400);

    let (status, t) = call(&sc, Method::GET, "/api/helpers/r-mine/0", None).await;
    assert_eq!(status, 200, "{t}");
    assert_eq!(t["helper"]["title"], "Kaynakları tara");
    assert_eq!(
        (t["blocks"][1]["kind"].clone(), t["blocks"][1]["summary"].clone()),
        (json!("tool"), json!("fener"))
    );
    assert_eq!(call(&sc, Method::GET, "/api/helpers/r-app/0", None).await.0, 404);
    assert_eq!(call(&sc, Method::GET, "/api/helpers/r-mine/bir", None).await.0, 400);

    assert_eq!(
        call(&sc, Method::POST, "/api/helpers/r-mine/0/message", Some(json!({ "text": "   " }))).await.0,
        400
    );
    let (status, sent) = call(&sc, Method::POST, "/api/helpers/r-mine/0/message", Some(json!({ "text": "Kısa tut" }))).await;
    assert_eq!((status, sent["state"].clone()), (200, json!("running")));
    assert!(sc
        .fake
        .controls_asked()
        .iter()
        .any(|(m, p, b)| m == "POST" && p == "/v1/helpers/r-mine/0/message" && b["text"] == "Kısa tut"));

    let o = other(&sc).await;
    assert_eq!(call_as(&sc, &o.cookie, Method::GET, "/api/shells/j-mine/output", None).await.0, 404);
    let (status, refused) = call_as(&sc, &o.cookie, Method::POST, "/api/shells/j-mine/stop", None).await;
    assert_eq!((status, refused["error"]["code"].clone()), (404, json!("not_this_worlds")));
    assert_eq!(call_as(&sc, &o.cookie, Method::POST, "/api/helpers/r-mine/0/stop", None).await.0, 404);
    assert_eq!(call_as(&sc, &o.cookie, Method::GET, "/api/helpers/r-mine/0", None).await.0, 404);
    assert_eq!(sc.fake.job_now("j-mine").unwrap()["status"], "running", "another world can't stop it");

    let (status, stopped) = call(&sc, Method::POST, "/api/shells/j-mine/stop", None).await;
    assert_eq!((status, stopped["stopped"].clone()), (200, json!(true)));
    assert_eq!(sc.fake.job_now("j-mine").unwrap()["status"], "stopped");
    assert_eq!(call(&sc, Method::POST, "/api/helpers/r-mine/0/stop", None).await.1["stopped"], 1);
    let anonymous = sc.w.http.get(sc.w.url("/api/shells/j-mine/output")).send().await.unwrap();
    assert_eq!(anonymous.status(), 401);
}

#[tokio::test(flavor = "multi_thread")]
async fn the_background_waits_for_shell_helper_and_task_changes() {
    let sc = scene(paced(20)).await;
    let (status, first) = call(&sc, Method::GET, "/api/background/wait", None).await;
    assert_eq!(status, 200, "{first}");
    assert_eq!((first["changed"].clone(), first["tasks"].clone()), (json!(false), json!(false)));
    let cursor = first["cursor"].as_str().unwrap().to_string();
    sc.fake.feed("shell.started", Some("is"), json!({ "id": "j1" }));
    let (_, woke) = call(&sc, Method::GET, &format!("/api/background/wait?after={cursor}"), None).await;
    assert_eq!((woke["changed"].clone(), woke["tasks"].clone()), (json!(true), json!(false)));
    let cursor = woke["cursor"].as_str().unwrap().to_string();
    sc.fake.feed("resource.changed", None, json!({ "resource": "tasks", "id": "" }));
    let (_, tasks) = call(&sc, Method::GET, &format!("/api/background/wait?after={cursor}"), None).await;
    assert_eq!((tasks["changed"].clone(), tasks["tasks"].clone()), (json!(false), json!(true)));
    assert!(sc
        .fake
        .feed_asks()
        .iter()
        .any(|q| q.get("kinds").map(String::as_str) == Some("shell,helper,resource.changed")));
    assert_eq!(call(&sc, Method::GET, "/api/background/wait?after=abc", None).await.1["changed"], false);
}

fn task(id: &str) -> FakeTool {
    FakeTool {
        name: "task_create".into(),
        input: json!({ "title": "Faturayı öde", "details": "Ay sonuna kadar" }),
        result: json!({ "task": { "id": id } }).to_string(),
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_task_of_this_world_changes_status_and_others_stay_read_only() {
    let mut sc = scene(paced(20)).await;
    sc.fake.turn(Turn {
        answer: "Not aldım".into(),
        tools: vec![task("t1")],
        ..Turn::default()
    });
    super::answered(&mut sc.s, "hatırlat").await;
    sc.fake.add_made(
        "tasks",
        json!({ "id": "t-app", "title": "Uygulamanın", "details": "", "status": "open", "createdAt": 1, "updatedAt": 1, "ownerKey": "" }),
    );
    let (_, page) = call(&sc, Method::GET, "/api/made?kind=tasks", None).await;
    let own = |id: &str| page["items"].as_array().unwrap().iter().find(|t| t["id"] == id).map(|t| t["own"].clone());
    assert_eq!((own("t1"), own("t-app")), (Some(json!(true)), Some(json!(false))), "{page}");

    let (status, done) = call(&sc, Method::POST, "/api/tasks/t1/status", Some(json!({ "status": "done" }))).await;
    assert_eq!(status, 200, "{done}");
    assert_eq!((done["task"]["status"].clone(), done["task"]["own"].clone()), (json!("done"), json!(true)));
    assert_eq!(call(&sc, Method::POST, "/api/tasks/t1/status", Some(json!({ "status": "bitti" }))).await.0, 400);
    assert_eq!(
        call(&sc, Method::POST, "/api/tasks/t-app/status", Some(json!({ "status": "done" }))).await.0,
        404
    );
    let o = other(&sc).await;
    assert_eq!(
        call_as(&sc, &o.cookie, Method::POST, "/api/tasks/t1/status", Some(json!({ "status": "open" })))
            .await
            .0,
        404
    );
    assert_eq!(sc.fake.made_now("tasks").iter().find(|t| t["id"] == "t1").unwrap()["status"], "done");
}

#[tokio::test(flavor = "multi_thread")]
async fn going_back_from_a_message_drops_the_chat_after_it_and_puts_back_the_files_since() {
    let mut sc = scene(paced(20)).await;
    let asked = super::answered(&mut sc.s, "Notu değiştir").await;
    let conversation = asked["event"]["conversation_id"].as_i64().unwrap();
    sc.s.say(json!({ "type": "send", "text": "Bir de başlık koy", "conversation_id": conversation }))
        .await;
    sc.s.until("the second answer", |v| {
        v["event"]["type"] == "message"
            && v["event"]["role"] == "agent"
            && v["event"]["conversation_id"] == conversation
            && v["event"]["status"] != "streaming"
            && v["event"]["seq"].as_i64().unwrap_or(0) > 2
    })
    .await;
    let messages = crate::store::messages(&sc.w.app.db(), conversation).unwrap();
    let person = messages.iter().find(|m| m.text == "Notu değiştir").unwrap().clone();
    let later = messages.iter().find(|m| m.text == "Bir de başlık koy").unwrap().clone();
    sc.fake.changed_file(person.created_at + 1, "/Users/deniz/notlar/fener.md");
    sc.fake.changed_file(person.created_at - 10_000, "/Users/deniz/eski.md");

    let (status, preview) = call(&sc, Method::GET, &format!("/api/rewind?message={}", later.message_id), None).await;
    assert_eq!(status, 200, "{preview}");
    assert_eq!(preview["messages"], 2);
    let (_, preview) = call(&sc, Method::GET, &format!("/api/rewind?message={}", person.message_id), None).await;
    assert_eq!(
        (preview["files"].clone(), preview["messages"].clone()),
        (json!(["/Users/deniz/notlar/fener.md"]), json!(4))
    );
    let agent = messages.iter().find(|m| m.role == crate::protocol::Role::Agent).unwrap();
    assert_eq!(
        call(&sc, Method::POST, "/api/rewind", Some(json!({ "message": agent.message_id, "mode": "chat" })))
            .await
            .0,
        400,
        "only the person's own messages are a place to go back to"
    );
    let o = other(&sc).await;
    assert_eq!(
        call_as(&sc, &o.cookie, Method::GET, &format!("/api/rewind?message={}", person.message_id), None)
            .await
            .0,
        404
    );
    assert_eq!(
        call_as(
            &sc,
            &o.cookie,
            Method::POST,
            "/api/rewind",
            Some(json!({ "message": person.message_id, "mode": "both" }))
        )
        .await
        .0,
        404
    );

    let (status, chat) = call(&sc, Method::POST, "/api/rewind", Some(json!({ "message": later.message_id, "mode": "chat" }))).await;
    assert_eq!(status, 200, "{chat}");
    assert_eq!((chat["text"].clone(), chat["restored"].clone()), (json!("Bir de başlık koy"), json!([])));
    assert!(
        !sc.fake.controls_asked().iter().any(|(_, p, _)| p == "/v1/rewind"),
        "going back in the chat alone never touches files"
    );
    assert_eq!(crate::store::messages(&sc.w.app.db(), conversation).unwrap().len(), 2);
    let removed =
        sc.s.until("every open screen hears which messages went", |v| v["event"]["type"] == "messages_removed")
            .await;
    assert_eq!(
        (removed["event"]["conversation_id"].as_i64(), removed["event"]["from_seq"].as_i64()),
        (Some(conversation), Some(later.seq))
    );

    let (status, both) = call(&sc, Method::POST, "/api/rewind", Some(json!({ "message": person.message_id, "mode": "both" }))).await;
    assert_eq!(status, 200, "{both}");
    assert_eq!(both["restored"], json!(["/Users/deniz/notlar/fener.md"]));
    let asked = sc.fake.controls_asked().into_iter().find(|(_, p, _)| p == "/v1/rewind").unwrap().2;
    assert_eq!(asked, json!({ "since": person.created_at, "mode": "files" }));
    assert!(crate::store::messages(&sc.w.app.db(), conversation).unwrap().is_empty());
    assert_eq!(
        call(&sc, Method::POST, "/api/rewind", Some(json!({ "message": person.message_id, "mode": "files" })))
            .await
            .0,
        404,
        "a message that is gone can't be gone back to"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn the_specters_book_and_the_permission_rules_come_read_only_in_worlds_shape() {
    let sc = scene(paced(20)).await;
    sc.fake.set_specters(json!({ "engraved": true, "workspace_supported": true, "specters": [{ "id": "expert", "kind": "expert", "name": null, "description": "İş için", "on": true, "ready": true, "workspace": false, "people": ["gizli"] }] }));
    sc.fake
        .set_rules(json!({ "rules": [{ "id": "r1", "kind": "shell", "pattern": "git status", "createdAt": 5 }], "blocked_apps": ["1Password", 3] }));
    let (status, book) = call(&sc, Method::GET, "/api/specters", None).await;
    assert_eq!(status, 200, "{book}");
    assert_eq!(
        book["specters"][0],
        json!({ "id": "expert", "kind": "expert", "name": null, "description": "İş için", "on": true, "ready": true, "workspace": false })
    );
    let (status, rules) = call(&sc, Method::GET, "/api/permissions", None).await;
    assert_eq!(status, 200, "{rules}");
    assert_eq!(
        rules,
        json!({ "rules": [{ "id": "r1", "kind": "shell", "pattern": "git status", "created_at": 5 }], "blocked_apps": ["1Password"] })
    );
    assert_eq!(
        call(&sc, Method::POST, "/api/permissions", Some(json!({}))).await.0,
        405,
        "rules are only read here"
    );
}

fn piece(id: &str) -> FakeTool {
    FakeTool {
        name: "artifact_create".into(),
        input: json!({ "title": "Bütçe", "kind": "sheet", "content": "Kalem,Tutar\nKira,100" }),
        result: json!({ "artifact": { "id": id, "title": "Bütçe", "kind": "sheet", "version": 1 } }).to_string(),
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn writing_this_world_made_is_edited_filled_and_deleted_and_others_answer_not_found() {
    let mut sc = scene(paced(20)).await;
    sc.fake.turn(Turn {
        answer: "Tablo hazır".into(),
        tools: vec![piece("a1")],
        ..Turn::default()
    });
    super::answered(&mut sc.s, "tablo yap").await;
    sc.fake.add_made(
        "artifacts",
        json!({ "id": "a-app", "title": "Uygulamanın", "kind": "document", "version": 1, "createdAt": 1, "updatedAt": 1, "ownerKey": "" }),
    );
    sc.fake.add_file("a-app.md", "# Uygulama");
    let (status, read) = call(&sc, Method::GET, "/api/artifacts/a-app?format=md", None).await;
    assert_eq!((status, read), (200, Value::Null), "what the key may see stays readable, only not changeable");
    let (_, page) = call(&sc, Method::GET, "/api/made?kind=artifacts", None).await;
    let own: Vec<(Value, Value)> = page["items"].as_array().unwrap().iter().map(|a| (a["id"].clone(), a["own"].clone())).collect();
    assert!(
        own.contains(&(json!("a1"), json!(true))) && own.contains(&(json!("a-app"), json!(false))),
        "{page}"
    );

    let (status, saved) = call(&sc, Method::POST, "/api/artifacts/a1", Some(json!({ "content": "Kalem,Tutar\nKira,200" }))).await;
    assert_eq!(status, 200, "{saved}");
    assert_eq!((saved["version"].clone(), saved["content"].clone()), (json!(2), json!("Kalem,Tutar\nKira,200")));
    let (status, cell) = call(&sc, Method::POST, "/api/artifacts/a1/cell", Some(json!({ "row": 1, "col": 1, "value": "250" }))).await;
    assert_eq!(status, 200, "{cell}");
    assert_eq!(cell["content"], "Kalem,Tutar\nKira,250");
    assert_eq!(
        call(&sc, Method::POST, "/api/artifacts/a1/cell", Some(json!({ "row": -1, "col": 0, "value": "x" })))
            .await
            .0,
        400
    );
    let (status, first) = call(&sc, Method::GET, "/api/artifacts/a1/versions?version=1", None).await;
    assert_eq!(status, 200, "{first}");
    assert_eq!(
        (first["version"].clone(), first["latest"].clone(), first["versions"].as_array().unwrap().len()),
        (json!(1), json!(3), 3),
        "{first}"
    );
    let (status, latest) = call(&sc, Method::GET, "/api/artifacts/a1/versions", None).await;
    assert_eq!(status, 200, "{latest}");
    assert_eq!(
        (latest["version"].clone(), latest["content"].clone()),
        (json!(3), json!("Kalem,Tutar\nKira,250"))
    );
    assert_eq!(
        latest["versions"][2],
        json!({ "version": 3, "op": "edit", "created_at": 3 }),
        "only the fields the viewer needs reach the screen"
    );
    assert_eq!(call(&sc, Method::GET, "/api/artifacts/a1/versions?version=0", None).await.0, 400);
    assert_eq!(call(&sc, Method::POST, "/api/artifacts/a1/restore", Some(json!({ "version": 0 }))).await.0, 400);
    let (status, restored) = call(&sc, Method::POST, "/api/artifacts/a1/restore", Some(json!({ "version": 1 }))).await;
    assert_eq!(status, 200, "{restored}");
    assert_eq!(
        (restored["version"].clone(), restored["latest"].clone(), restored["content"].clone()),
        (json!(4), json!(4), first["content"].clone()),
        "restoring writes the first text again as a new version"
    );
    assert_eq!(
        call(&sc, Method::POST, "/api/artifacts/a-app/restore", Some(json!({ "version": 1 }))).await.0,
        404
    );
    assert_eq!(call(&sc, Method::POST, "/api/artifacts/a-app", Some(json!({ "content": "x" }))).await.0, 404);
    let o = other(&sc).await;
    assert_eq!(
        call_as(&sc, &o.cookie, Method::POST, "/api/artifacts/a1/restore", Some(json!({ "version": 1 })))
            .await
            .0,
        404
    );
    assert_eq!(
        call_as(&sc, &o.cookie, Method::POST, "/api/artifacts/a1", Some(json!({ "content": "x" })))
            .await
            .0,
        404
    );
    assert_eq!(call_as(&sc, &o.cookie, Method::DELETE, "/api/artifacts/a1", None).await.0, 404);
    let (status, gone) = call(&sc, Method::DELETE, "/api/artifacts/a1", None).await;
    assert_eq!((status, gone["deleted"].clone()), (200, json!(true)));
    assert!(sc.fake.made_now("artifacts").iter().all(|a| a["id"] != "a1"));
    assert!(sc.fake.made_now("artifacts").iter().any(|a| a["id"] == "a-app"));
}

#[tokio::test(flavor = "multi_thread")]
async fn files_this_world_wrote_are_listed_and_forgotten() {
    let sc = scene(paced(20)).await;
    let file = |id: &str, owner: &str| json!({ "id": id, "title": "rapor.md", "path": "/Users/deniz/proje/rapor.md", "how": "file", "folder": false, "missing": false, "bytes": 2048, "mime": "text/markdown", "createdAt": 10, "updatedAt": 20, "ownerKey": owner });
    sc.fake.add_made("written", file("w1", "k1"));
    sc.fake.add_made("written", file("w-app", ""));
    let (status, page) = call(&sc, Method::GET, "/api/made?kind=written", None).await;
    assert_eq!(status, 200, "{page}");
    assert_eq!(page["total"], 1);
    assert_eq!(
        page["items"][0],
        json!({ "id": "w1", "title": "rapor.md", "path": "/Users/deniz/proje/rapor.md", "folder": false, "missing": false, "bytes": 2048, "mime": "text/markdown", "created_at": 10, "updated_at": 20 })
    );
    assert_eq!(call(&sc, Method::GET, "/api/made?kind=written&query=rapor", None).await.1["total"], 1);
    assert_eq!(call(&sc, Method::POST, "/api/made/w-app/forget", None).await.0, 404);
    let o = other(&sc).await;
    assert_eq!(call_as(&sc, &o.cookie, Method::POST, "/api/made/w1/forget", None).await.0, 404);
    let (status, forgot) = call(&sc, Method::POST, "/api/made/w1/forget", None).await;
    assert_eq!((status, forgot["forgotten"].clone()), (200, json!(true)));
    assert_eq!(call(&sc, Method::GET, "/api/made?kind=written", None).await.1["total"], 0);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_worlds_chat_settings_ride_on_every_request_and_only_when_chosen() {
    let mut sc = scene(paced(20)).await;
    let body = sc.fake.chats().last().cloned().unwrap().0;
    assert_eq!(
        body["blackshard"],
        json!({ "context_tokens": 1_000_000, "speaker": null }),
        "the context is the world's own; the rest stays BlackShard's, and before the world knows whose key it is nobody is named"
    );
    let (status, prefs) = call(&sc, Method::GET, "/api/answering", None).await;
    assert_eq!(status, 200);
    assert_eq!((prefs["chat"].clone(), prefs["specter"].clone()), (Value::Null, Value::Null));
    assert_eq!(
        prefs["chat_defaults"],
        json!({ "max_turns": 24, "query_count": 5, "retrieval_size": 10, "association": true, "association_size": 5 })
    );
    assert_eq!(prefs["chat_limits"]["max_turns_max"], 100);
    let (_, screen) = call(&sc, Method::GET, "/api/preferences", None).await;
    assert!(
        screen.get("chat").is_none() && screen.get("specter").is_none(),
        "the screen's own choices stay apart from BlackShard's chat settings"
    );
    let tuned = json!({ "max_turns": 12, "query_count": 3, "retrieval_size": 20, "association": false, "association_size": 2 });
    assert_eq!(
        call(
            &sc,
            Method::PATCH,
            "/api/answering",
            Some(json!({ "chat": { "max_turns": 0, "query_count": 3, "retrieval_size": 20, "association": false, "association_size": 2 } }))
        )
        .await
        .0,
        400
    );
    assert_eq!(call(&sc, Method::PATCH, "/api/answering", Some(json!({ "specter": "../kitap" }))).await.0, 400);
    let (status, changed) = call(&sc, Method::PATCH, "/api/answering", Some(json!({ "chat": tuned, "specter": "expert" }))).await;
    assert_eq!(status, 200, "{changed}");
    assert_eq!((changed["chat"].clone(), changed["specter"].clone()), (tuned.clone(), json!("expert")));
    super::answered(&mut sc.s, "nasılsın").await;
    let body = sc.fake.chats().last().cloned().unwrap().0;
    assert_eq!(
        body["blackshard"],
        json!({ "context_tokens": 1_000_000, "max_turns": 12, "query_count": 3, "retrieval_size": 20, "association": false, "association_size": 2, "specter": "expert" })
    );
    let (_, cleared) = call(&sc, Method::PATCH, "/api/answering", Some(json!({ "chat": null, "specter": null }))).await;
    assert_eq!((cleared["chat"].clone(), cleared["specter"].clone()), (Value::Null, Value::Null));
    super::answered(&mut sc.s, "tekrar").await;
    assert_eq!(sc.fake.chats().last().cloned().unwrap().0["blackshard"], json!({ "context_tokens": 1_000_000 }));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_waiting_approval_is_answered_from_the_world_with_blackshards_choices_and_blackshard_settles_it() {
    let mut sc = scene(paced(20)).await;
    let gate = std::sync::Arc::new(tokio::sync::Notify::new());
    sc.fake.turn(Turn {
        answer: "Testler geçti".into(),
        tools: vec![FakeTool {
            name: "shell_run".into(),
            input: json!({ "command": "npm test -- --run", "cwd": "/Users/deniz/proje" }),
            result: json!({ "output": "ok", "exit_code": 0 }).to_string(),
        }],
        approvals: vec![FakeApproval {
            tool: 0,
            state: "denied",
            gate: Some(gate.clone()),
            suggestion: Some("npm test *".into()),
        }],
        ..Turn::default()
    });
    sc.s.say(json!({ "type": "send", "text": "testleri çalıştır" })).await;
    let waiting =
        sc.s.until("the approval", |v| v["event"]["type"] == "approval" && v["event"]["state"] == "waiting")
            .await;
    let id = waiting["event"]["approval_id"]
        .as_str()
        .expect("the approval carries BlackShard's id")
        .to_string();
    assert_eq!(waiting["event"]["suggestion"], "npm test *", "and the rule Always would save");
    assert_eq!(
        waiting["event"]["scope"], "shell",
        "BlackShard's scope travels so the card names the same thing"
    );
    assert_eq!(waiting["event"]["cwd"], "/Users/deniz/proje", "and the folder the command runs in");
    assert_eq!(waiting["event"]["lang"], "tr", "and the language BlackShard wrote the request in");
    let decide = |id: Value, choice: &str| json!({ "id": id, "choice": choice });
    let path = "/api/approvals/decide";
    assert_eq!(call(&sc, Method::POST, path, Some(decide(json!(id), "sometimes"))).await.0, 400);
    assert_eq!(call(&sc, Method::POST, path, Some(decide(json!("../x"), "once"))).await.0, 400);
    let (status, old) = call(&sc, Method::POST, path, Some(decide(Value::Null, "once"))).await;
    assert_eq!(
        (status, old["error"]["code"].as_str()),
        (409, Some("approvals_unsupported")),
        "a BlackShard that sent no approval id can't be answered from here: {old}"
    );
    sc.fake.set_approvals_old(true);
    let (_, old) = call(&sc, Method::POST, path, Some(decide(json!(id), "once"))).await;
    assert_eq!(
        old["error"]["code"], "approvals_unsupported",
        "a BlackShard without the decide route says to update it, never hangs: {old}"
    );
    assert!(old["error"]["en"].as_str().unwrap().contains("Update BlackShard"), "{old}");
    sc.fake.set_approvals_old(false);
    let (status, gone) = call(&sc, Method::POST, path, Some(decide(json!("ap-baska"), "once"))).await;
    assert_eq!(
        (status, gone["error"]["code"].as_str()),
        (404, Some("not_this_worlds")),
        "an approval this world's key does not own is not found: {gone}"
    );
    let (status, done) = call(&sc, Method::POST, path, Some(decide(json!(id), "session"))).await;
    assert_eq!(status, 200, "{done}");
    assert_eq!(done["decided"], true);
    sc.s.until("BlackShard settles it and the world follows", |v| {
        v["event"]["type"] == "approval" && v["event"]["state"] == "allowed"
    })
    .await;
    let decided = sc.fake.decided();
    assert_eq!(decided.len(), 1);
    assert_eq!((decided[0].1.as_str(), decided[0].2.as_str()), (id.as_str(), "session"));
    assert_eq!(
        call(&sc, Method::POST, path, Some(decide(json!(id), "once"))).await.0,
        404,
        "an answered approval is gone"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn an_approval_held_past_the_stream_deadlines_keeps_the_turn_and_it_finishes_once_answered() {
    let mut sc = scene(crate::rules::Rules {
        stream_open_ms: 400,
        stream_idle_ms: 400,
        ..paced(20)
    })
    .await;
    sc.fake.set_keep_alive(std::time::Duration::from_millis(100));
    let gate = std::sync::Arc::new(tokio::sync::Notify::new());
    sc.fake.turn(Turn {
        answer: "Bitti".into(),
        tools: vec![FakeTool {
            name: "shell_run".into(),
            input: json!({ "command": "ls" }),
            result: json!({ "output": "x", "exit_code": 0 }).to_string(),
        }],
        approvals: vec![FakeApproval {
            tool: 0,
            state: "denied",
            gate: Some(gate.clone()),
            suggestion: None,
        }],
        ..Turn::default()
    });
    sc.s.say(json!({ "type": "send", "text": "çalıştır" })).await;
    let waiting =
        sc.s.until("the approval", |v| v["event"]["type"] == "approval" && v["event"]["state"] == "waiting")
            .await;
    let id = waiting["event"]["approval_id"].as_str().unwrap().to_string();
    tokio::time::sleep(std::time::Duration::from_millis(1_500)).await;
    let (status, done) = call(&sc, Method::POST, "/api/approvals/decide", Some(json!({ "id": id, "choice": "once" }))).await;
    assert_eq!(
        status, 200,
        "the person answered after the open and idle deadlines had passed several times: {done}"
    );
    let answer =
        sc.s.until("the answer to this turn", |v| {
            v["event"]["type"] == "message" && v["event"]["role"] == "agent" && v["event"]["status"] != "streaming" && v["event"]["text"] != "Merhaba"
        })
        .await;
    assert_eq!(
        answer["event"]["status"], "done",
        "BlackShard's keep-alives hold the turn while the approval waits: {answer}"
    );
    assert_eq!(answer["event"]["text"], "Bitti");
}

#[tokio::test(flavor = "multi_thread")]
async fn what_you_do_in_the_panel_is_logged_once_as_yours_like_the_engrams_own_tool_steps() {
    let sc = scene(paced(20)).await;
    sc.fake.add_job(job("j-mine", "running"), "derleniyor\n", "k1");
    sc.fake.add_run(helper("r-mine", "running"), json!([]), "k1");
    assert_eq!(call(&sc, Method::POST, "/api/shells/j-mine/stop", None).await.0, 200);
    assert_eq!(
        call(&sc, Method::POST, "/api/helpers/r-mine/0/message", Some(json!({ "text": "acele etme" })))
            .await
            .0,
        200
    );
    assert_eq!(call(&sc, Method::POST, "/api/helpers/r-mine/0/stop", None).await.0, 200);
    assert_eq!(
        call(&sc, Method::POST, "/api/game", Some(json!({ "kind": "chess", "color": "white" }))).await.0,
        200
    );
    assert_eq!(call(&sc, Method::POST, "/api/game/move", Some(json!({ "from": 12, "to": 28 }))).await.0, 200);
    let (status, _) = call(&sc, Method::POST, "/api/game/resume", None).await;
    assert_ne!(status, 200, "resuming a game that is not paused is refused");
    let rows: Vec<_> = sc.w.activity(sc.world).into_iter().filter(|a| a.actor == crate::rules::PERSON).collect();
    let seen: Vec<(String, String, String)> = rows.iter().map(|a| (a.name.clone(), a.source.clone(), a.status.clone())).collect();
    let panel = crate::rules::PANEL_SOURCE.to_string();
    assert_eq!(
        seen,
        vec![
            ("shell_stop".to_string(), panel.clone(), "done".to_string()),
            ("agent_message".to_string(), panel.clone(), "done".to_string()),
            ("agent_stop".to_string(), panel.clone(), "done".to_string()),
            ("game".to_string(), panel.clone(), "done".to_string()),
            ("game".to_string(), panel.clone(), "done".to_string()),
            ("game".to_string(), panel.clone(), "error".to_string()),
        ],
        "one row per action, yours, from the panel, done or error"
    );
    let input = |n: usize| serde_json::from_str::<Value>(&rows[n].input).unwrap();
    assert_eq!(input(1)["message"], "acele etme");
    assert_eq!((input(3)["action"].clone(), input(3)["game"].clone()), (json!("start"), json!("chess")));
    assert_eq!((input(4)["action"].clone(), input(4)["game"].clone()), (json!("move"), json!("chess")));
    assert_eq!(input(5)["action"], "resume");
    let (_, page) = call(&sc, Method::GET, "/api/activity?actor=person", None).await;
    assert_eq!(page["total"], 6, "the log filters your own actions: {page}");
    let (_, panel_page) = call(&sc, Method::GET, "/api/activity?source=panel", None).await;
    assert_eq!(panel_page["total"], 6);
}
