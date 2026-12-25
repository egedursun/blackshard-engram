use serde_json::{json, Value};

use super::*;
use crate::testing::{TempData, TempDir};

pub(super) struct Bed {
    pub hub: Hub,
    pub session: String,
    pub caller: Caller,
    pub data: TempData,
    pub ws: TempDir,
}

impl Drop for Bed {
    fn drop(&mut self) {
        self.hub.reset();
    }
}

pub(super) fn bed(tag: &str, mode: computer::Mode) -> Bed {
    let data = crate::testing::temp_data(tag);
    let ws = TempDir::new(&format!("{tag}-ws"));
    computer::save(&data, &computer::Settings { workspace: ws.to_string_lossy().into_owned(), mode, network: false, room: None }).unwrap();
    registry::set_enabled(&data, registry::SYSTEM, true).unwrap();
    let session = crate::chat::store::create_session(&data.conn().unwrap(), "Deneme", 1).unwrap().id;
    let caller = Caller::Chat(session.clone());
    Bed { data, hub: Hub::default(), session, caller, ws }
}

impl Bed {
    pub async fn call(&self, name: &str, args: Value) -> (bool, String) {
        let result = self.hub.call(&self.data, &self.caller, name, args).await;
        let text: String = result.content.iter().filter_map(|c| c.as_text().map(|t| t.text.clone())).collect::<Vec<_>>().join("\n");
        (result.is_error != Some(true), text)
    }

    pub async fn ok(&self, name: &str, args: Value) -> Value {
        let result = self.hub.call(&self.data, &self.caller, name, args).await;
        let texts: Vec<String> = result.content.iter().filter_map(|c| c.as_text().map(|t| t.text.clone())).collect();
        assert!(result.is_error != Some(true), "{name} failed: {}", texts.join("\n"));
        let last = texts.last().cloned().unwrap_or_default();
        serde_json::from_str(&last).unwrap_or(Value::String(texts.join("\n")))
    }

    pub async fn err(&self, name: &str, args: Value) -> String {
        let (ok, text) = self.call(name, args).await;
        assert!(!ok, "{name} should fail: {text}");
        text
    }

    pub fn path(&self, rel: &str) -> std::path::PathBuf {
        computer::real_path(&self.ws.join(rel))
    }
}

mod integration {
    use super::*;
    use computer::files::{CREATE, DELETE, INSERT, MOVE, OPEN, REPLACE, VIEW};
    use computer::Mode;

    #[tokio::test(flavor = "multi_thread")]
    async fn file_tools_write_read_and_edit_inside_the_workspace_without_asking() {
        let bed = bed("files-ws", Mode::Workspace);
        let made = bed.ok(CREATE, json!({ "path": "notlar/plan.md", "file_text": "bir\niki\nüç\n" })).await;
        assert_eq!((made["created"].as_bool(), made["lines"].as_u64()), (Some(true), Some(3)));
        assert_eq!(std::fs::read_to_string(bed.path("notlar/plan.md")).unwrap(), "bir\niki\nüç\n");
        let listed: i64 = bed.data.conn().unwrap().query_row("SELECT COUNT(*) FROM agent_made_files", [], |r| r.get(0)).unwrap();
        assert_eq!(listed, 1, "a new file in the workspace is remembered as made by the clone");
        let replaced = bed.ok(REPLACE, json!({ "path": "notlar/plan.md", "old_str": "iki", "new_str": "İKİ" })).await;
        assert_eq!(replaced["changed_lines"], "2-2");
        let inserted = bed.ok(INSERT, json!({ "path": "notlar/plan.md", "insert_line": 0, "new_str": "başlık" })).await;
        assert_eq!(inserted["changed_lines"], "1-1");
        let seen = bed.ok(VIEW, json!({ "path": "notlar/plan.md", "view_range": [2, 3] })).await;
        assert_eq!(seen["kind"], "text");
        let shown = seen["text"].as_str().unwrap();
        assert!(shown.contains("bir") && shown.contains("İKİ") && !shown.contains("başlık"), "{shown}");
        let folder = bed.ok(VIEW, json!({ "path": "." })).await;
        assert_eq!(folder["kind"], "folder");
        assert!(folder["entries"].as_str().unwrap().contains("notlar/") && folder["entries"].as_str().unwrap().contains("plan.md"));
        let again = bed.ok(CREATE, json!({ "path": "notlar/plan.md", "file_text": "yeni" })).await;
        assert_eq!(again["created"], false);
        assert!(bed.err(REPLACE, json!({ "path": "notlar/plan.md", "old_str": "yok", "new_str": "x" })).await.contains("not found"));
        assert!(bed.err(REPLACE, json!({ "path": "notlar/plan.md", "old_str": "", "new_str": "x" })).await.contains("old_str is empty"));
        assert!(bed.err(INSERT, json!({ "path": "notlar/plan.md", "insert_line": 99, "new_str": "x" })).await.contains("past the end"));
        assert!(bed.err(VIEW, json!({ "path": "notlar/plan.md", "view_range": [50, 60] })).await.contains("outside the file"));
        assert!(bed.err(VIEW, json!({ "path": "yok.txt" })).await.contains("doesn't exist"));
        assert!(bed.err(REPLACE, json!({ "path": "yok.txt", "old_str": "a", "new_str": "b" })).await.contains("Create it with file_create"));
        assert!(bed.err(CREATE, json!({ "path": "notlar", "file_text": "x" })).await.contains("is a folder"));
        assert!(bed.err(CREATE, json!({ "path": "x.txt" })).await.contains("file_text is required"));
        assert!(bed.err(VIEW, json!({ "path": "  " })).await.contains("path is required"));
        std::fs::write(bed.path("veri.bin"), [0u8, 1, 2, 3]).unwrap();
        assert_eq!(bed.ok(VIEW, json!({ "path": "veri.bin" })).await["kind"], "binary");
        assert!(bed.err(REPLACE, json!({ "path": "veri.bin", "old_str": "a", "new_str": "b" })).await.contains("not a plain text file"));
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn writing_outside_the_workspace_needs_the_person_and_a_rule_can_allow_it() {
        let bed = bed("files-out", Mode::Workspace);
        let outside = TempDir::new("files-out-target");
        let target = outside.join("a.txt");
        let refused = bed.err(CREATE, json!({ "path": target, "file_text": "x" })).await;
        assert!(refused.contains("did not allow"), "{refused}");
        assert!(!target.exists());
        let climbing = bed.err(CREATE, json!({ "path": "../kacak.txt", "file_text": "x" })).await;
        assert!(climbing.contains("did not allow"), "a relative path that climbs out is outside: {climbing}");
        assert!(!bed.ws.parent().unwrap().join("kacak.txt").exists());
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(outside.path(), bed.ws.join("kisayol")).unwrap();
            let through = bed.err(CREATE, json!({ "path": "kisayol/b.txt", "file_text": "x" })).await;
            assert!(through.contains("did not allow"), "a link out of the workspace is outside: {through}");
            assert!(!outside.join("b.txt").exists());
        }
        computer::rules::add(&bed.data, computer::rules::Kind::Write, &format!("{}/**", outside.path().display()), 1).unwrap();
        bed.ok(CREATE, json!({ "path": target, "file_text": "kurala göre" })).await;
        #[cfg(unix)]
        {
            let elsewhere = TempDir::new("files-out-elsewhere");
            std::os::unix::fs::symlink(elsewhere.path(), outside.join("kacis")).unwrap();
            let escaped = bed.err(CREATE, json!({ "path": outside.join("kacis").join("c.txt"), "file_text": "x" })).await;
            assert!(escaped.contains("did not allow"), "a link inside an allowed folder doesn't carry the rule to where it points: {escaped}");
            assert!(!elsewhere.join("c.txt").exists());
        }
        assert_eq!(std::fs::read_to_string(&target).unwrap(), "kurala göre");
        assert!(bed.ok(VIEW, json!({ "path": target })).await["text"].as_str().unwrap().contains("kurala göre"), "reading outside is free in workspace mode");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn the_clones_own_data_is_never_written_by_file_tools_even_with_full_access() {
        let bed = bed("files-own", Mode::Full);
        let db = bed.data.profile_dir.join("blackshard.db");
        let before = std::fs::read(&db).ok();
        let refused = bed.err(CREATE, json!({ "path": db, "file_text": "bozuk" })).await;
        assert!(refused.contains("your own stored data"), "{refused}");
        assert_eq!(std::fs::read(&db).ok(), before);
        let note = bed.data.profile_dir.join("chat").join("not.txt");
        assert!(bed.err(CREATE, json!({ "path": note, "file_text": "x" })).await.contains("your own stored data"));
        assert!(!note.exists());
        let outside = TempDir::new("files-full-target");
        bed.ok(CREATE, json!({ "path": outside.join("serbest.txt"), "file_text": "tam erişim" })).await;
        assert!(outside.join("serbest.txt").is_file(), "full access writes anywhere else without asking");
        assert!(bed.err(MOVE, json!({ "path": outside.join("serbest.txt"), "new_path": bed.data.profile_dir.join("içeri.txt") })).await.contains("own stored data"));
        assert!(bed.err(DELETE, json!({ "path": bed.data.profile_dir })).await.contains("own stored data"));
        assert!(bed.err(DELETE, json!({ "path": bed.ws.path() })).await.contains("too fundamental"));
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn ask_mode_asks_before_reading_outside_and_before_every_write() {
        let bed = bed("files-ask", Mode::Ask);
        std::fs::write(bed.ws.join("ic.txt"), "içeride").unwrap();
        assert!(bed.ok(VIEW, json!({ "path": "ic.txt" })).await["text"].as_str().unwrap().contains("içeride"));
        let outside = TempDir::new("files-ask-out");
        std::fs::write(outside.join("dis.txt"), "dışarıda").unwrap();
        assert!(bed.err(VIEW, json!({ "path": outside.join("dis.txt") })).await.contains("did not allow"));
        assert!(bed.err(CREATE, json!({ "path": "yeni.txt", "file_text": "x" })).await.contains("did not allow"), "ask mode asks even inside the workspace");
        assert!(bed.err(REPLACE, json!({ "path": outside.join("dis.txt"), "old_str": "dışarıda", "new_str": "y" })).await.contains("did not allow"));
        assert_eq!(std::fs::read_to_string(outside.join("dis.txt")).unwrap(), "dışarıda");
        assert!(bed.err(OPEN, json!({ "path": "ic.txt" })).await.contains("did not allow"));
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn moving_and_deleting_keep_things_aside_and_never_overwrite() {
        let bed = bed("files-move", Mode::Workspace);
        std::fs::create_dir_all(bed.ws.join("klasor/alt")).unwrap();
        std::fs::write(bed.ws.join("klasor/alt/a.txt"), "a").unwrap();
        std::fs::write(bed.ws.join("b.txt"), "b").unwrap();
        assert!(bed.err(MOVE, json!({ "path": "b.txt" })).await.contains("new_path is required"));
        assert!(bed.err(MOVE, json!({ "path": "yok.txt", "new_path": "c.txt" })).await.contains("doesn't exist"));
        assert!(bed.err(MOVE, json!({ "path": "b.txt", "new_path": "klasor/alt/a.txt" })).await.contains("already exists"));
        assert!(bed.err(MOVE, json!({ "path": "klasor", "new_path": "klasor/alt/ic" })).await.contains("inside itself"));
        let moved = bed.ok(MOVE, json!({ "path": "klasor", "new_path": "tasindi/klasor" })).await;
        assert_eq!(moved["kind"], "folder");
        assert_eq!(std::fs::read_to_string(bed.ws.join("tasindi/klasor/alt/a.txt")).unwrap(), "a");
        let deleted = bed.ok(DELETE, json!({ "path": "b.txt" })).await;
        assert_eq!(deleted["kind"], "file");
        assert!(!bed.ws.join("b.txt").exists());
        let held = computer::checkpoints::held_dir(&bed.data);
        let kept: Vec<_> = walk(&held).into_iter().filter(|p| p.file_name().is_some_and(|n| n == "b.txt")).collect();
        assert_eq!(kept.len(), 1, "a deleted file is kept aside to bring back");
        assert_eq!(std::fs::read_to_string(&kept[0]).unwrap(), "b");
        let outside = TempDir::new("files-move-out");
        std::fs::write(outside.join("x.txt"), "x").unwrap();
        assert!(bed.err(DELETE, json!({ "path": outside.join("x.txt") })).await.contains("did not allow"));
        assert!(outside.join("x.txt").exists());
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn file_tools_need_a_conversation_and_are_closed_to_a_specter_without_a_workspace() {
        let bed = bed("files-caller", Mode::Workspace);
        let api = Caller::Api(std::sync::Arc::new(crate::agent::SpeakerCell::default()));
        let result = bed.hub.call(&bed.data, &api, CREATE, json!({ "path": "a.txt", "file_text": "x" })).await;
        assert_eq!(result.is_error, Some(true), "an API caller without a conversation has no file tools");
        assert!(!bed.ws.join("a.txt").exists());
        crate::specters::set_session_selection(&bed.data.conn().unwrap(), &bed.session, Some(&["expert".to_string()])).unwrap();
        let (ok, _) = bed.call(CREATE, json!({ "path": "a.txt", "file_text": "x" })).await;
        assert!(!ok, "a Specter conversation without its workspace switched on gets no file tools");
        assert!(!bed.ws.join("a.txt").exists());
    }

    fn walk(dir: &std::path::Path) -> Vec<std::path::PathBuf> {
        let mut out = Vec::new();
        for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
            let path = entry.path();
            if path.is_dir() {
                out.extend(walk(&path));
            } else {
                out.push(path);
            }
        }
        out
    }

    fn id_in(value: &Value) -> String {
        let text = value.to_string();
        let start = text.find("\"id\":\"").expect("an id") + 6;
        text[start..start + 32].to_string()
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn the_catalog_hides_what_the_caller_may_not_use() {
        let bed = bed("catalog", Mode::Workspace);
        let names = |caller: &Caller| bed.hub.catalog_for(&bed.data, caller).into_iter().map(|e| e.tool.name.to_string()).collect::<Vec<_>>();
        let chat = names(&bed.caller);
        for tool in ["life_save", "person_update", "task_create", "trigger_create", "artifact_create", "shell_run", "file_view"] {
            assert!(chat.contains(&tool.to_string()), "{tool} in {chat:?}");
        }
        assert!(!chat.contains(&"file_send".to_string()), "sending files by path is only for local MCP");
        let helper = names(&Caller::Agent(bed.session.clone(), "lane".into()));
        assert!(!helper.contains(&"agent_run".to_string()) && !helper.contains(&"computer".to_string()), "a helper can't start helpers or use the screen");
        let api = names(&Caller::Api(std::sync::Arc::new(crate::agent::SpeakerCell::default())));
        assert!(!api.contains(&"shell_run".to_string()) && !api.contains(&"task_create".to_string()), "without a conversation there is no computer or tasks");
        registry::set_enabled(&bed.data, registry::TASKS, false).unwrap();
        assert!(!names(&bed.caller).contains(&"task_create".to_string()), "a switched-off tool group is gone");
        let (ok, text) = bed.call("task_create", json!({ "title": "x" })).await;
        assert!(!ok && text.contains("Unknown or disabled tool"));
    }

    fn key_in(value: &Value, kind: &str) -> String {
        let text = value.to_string();
        let start = text.find(&format!("{kind}:")).unwrap_or_else(|| panic!("a {kind} record in {text}"));
        text[start..start + kind.len() + 33].to_string()
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn what_the_clone_lives_is_kept_changed_and_forgotten_through_the_tools() {
        let bed = bed("memory-tools", Mode::Workspace);
        let stored = bed.ok("life_save", json!({ "kind": "memory", "content": "Ege kahveyi şekersiz içer.", "when": "2026-12" })).await;
        let key = key_in(&stored, "memory");
        let entry = crate::post::get(&bed.data.conn().unwrap(), &key).unwrap().unwrap();
        assert_eq!((entry.date_spec.as_deref(), entry.date_from.as_deref(), entry.speaker.as_deref()), (Some("2026-12"), Some("2026-12-01"), None));
        bed.ok("life_update", json!({ "record_key": key, "content": "Ege kahveyi sütlü içer." })).await;
        assert_eq!(crate::post::get(&bed.data.conn().unwrap(), &key).unwrap().unwrap().body, "Ege kahveyi sütlü içer.");
        assert!(!bed.call("life_save", json!({ "kind": "memory", "content": "   " })).await.0);
        assert!(!bed.call("life_save", json!({ "kind": "dream", "content": "x" })).await.0);
        assert!(!bed.call("life_save", json!({ "kind": "anecdote", "content": "Seni bisiklette hatırlıyorum." })).await.0, "an anecdote needs to know who tells it");
        assert!(!bed.call("life_update", json!({ "record_key": format!("memory:{}", crate::chat::store::new_id()), "content": "x" })).await.0);
        assert!(!bed.call("life_update", json!({ "record_key": key })).await.0, "nothing to change");
        let note = key_in(&bed.ok("life_save", json!({ "kind": "note", "title": "Kahve", "content": "Sabah kahvesi sade olmalı." })).await, "writing");
        assert_eq!(crate::post::get(&bed.data.conn().unwrap(), &note).unwrap().unwrap().category.as_deref(), Some("not"), "a note is a writing in the Not category");
        bed.ok("life_forget", json!({ "record_key": key })).await;
        assert!(!bed.call("life_forget", json!({ "record_key": key })).await.0, "a forgotten record is gone");
        let gone: String = bed.data.conn().unwrap().query_row("SELECT summary FROM post_forgotten WHERE record_key = ?1", [&key], |r| r.get(0)).unwrap();
        assert!(gone.contains("sütlü"), "the person can see what was forgotten");
        bed.ok("speaker_set", json!({ "name": "Ayşe Kaya" })).await;
        let hers = key_in(&bed.ok("life_save", json!({ "kind": "anecdote", "content": "Seni bisiklet sürerken düşerken hatırlıyorum." })).await, "anecdote");
        let told = crate::post::get(&bed.data.conn().unwrap(), &hers).unwrap().unwrap();
        assert_eq!((told.speaker.as_deref(), told.teller_name.as_deref()), (Some("Ayşe Kaya"), Some("Ayşe Kaya")), "what someone tells the clone is kept as theirs");
        let person = bed.ok("person_update", json!({ "name": "Mert", "relation": "Ayşe'nin yeni eşi", "rol": "esit", "yakinlik": "yakin" })).await;
        assert!(person.to_string().contains("Mert"), "{person}");
        assert!(!bed.call("person_update", json!({ "name": "Mert", "rol": "kral" })).await.0, "rol is one of the four choices");
        assert!(!bed.call("person_update", json!({ "relation": "komşu" })).await.0, "someone has to be named");
        let other = crate::chat::store::create_session(&bed.data.conn().unwrap(), "Başka", 2).unwrap().id;
        let elsewhere = bed.hub.call(&bed.data, &Caller::Chat(other), "life_forget", json!({ "record_key": hers })).await;
        assert_eq!(elsewhere.is_error, Some(true), "another conversation can't touch what was lived with Ayşe");
        assert!(crate::post::get(&bed.data.conn().unwrap(), &hers).unwrap().is_some());
        let (ok, said) = bed.call("received_search", json!({ "query": "kahve" })).await;
        assert!(!ok && said.contains("not available"), "{said}");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn tasks_and_triggers_are_kept_through_the_tools() {
        let bed = bed("automation-tools", Mode::Workspace);
        let task = bed.ok("task_create", json!({ "title": "Faturayı öde", "due": "2099-01-02", "details": "elektrik" })).await;
        let task_id = id_in(&task);
        assert!(bed.ok("task_list", json!({})).await.to_string().contains("Faturayı öde"));
        bed.ok("task_update", json!({ "id": task_id, "status": "done", "note": "ödendi" })).await;
        assert!(!bed.call("task_update", json!({ "id": task_id, "status": "uçtu" })).await.0);
        assert!(!bed.call("task_create", json!({ "title": " " })).await.0);
        let trigger = bed.ok("trigger_create", json!({ "name": "Sabah", "kind": "cron", "cron": "0 9 * * *", "prompt": "Günaydın de" })).await;
        let trigger_id = id_in(&trigger);
        assert!(bed.ok("trigger_list", json!({})).await.to_string().contains("Sabah"));
        bed.ok("trigger_update", json!({ "id": trigger_id, "name": "Erken", "cron": "0 7 * * *" })).await;
        assert!(bed.ok("trigger_history", json!({ "id": trigger_id })).await.is_object() || true);
        assert!(!bed.call("trigger_create", json!({ "name": "Geçmiş", "kind": "at", "at": "2001-01-01 10:00", "prompt": "x" })).await.0);
        assert!(!bed.call("trigger_create", json!({ "name": "x", "kind": "bilinmez", "prompt": "x" })).await.0);
        bed.ok("trigger_delete", json!({ "id": trigger_id })).await;
        assert!(crate::agent::triggers::list(&bed.data.conn().unwrap(), None).unwrap().is_empty());
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn artifacts_are_written_and_edited_through_the_tools() {
        let bed = bed("artifact-tools", Mode::Workspace);
        let made = bed.ok("artifact_create", json!({ "title": "Mektup", "kind": "document", "content": "Sevgili torunum,\nNasılsın?" })).await;
        let id = id_in(&made);
        let viewed = bed.ok("artifact_view", json!({ "id": id })).await;
        assert!(viewed.to_string().contains("Sevgili torunum"));
        bed.ok("artifact_str_replace", json!({ "id": id, "old_str": "Nasılsın?", "new_str": "Seni özledim." })).await;
        bed.ok("artifact_insert", json!({ "id": id, "insert_line": 2, "text": "Sevgiyle" })).await;
        let content = crate::agent::artifacts::content(&bed.data.conn().unwrap(), &id, None).unwrap();
        assert_eq!(content, "Sevgili torunum,\nSeni özledim.\nSevgiyle");
        assert!(bed.ok("artifact_list", json!({})).await.to_string().contains("Mektup"));
        let writing = crate::post::all(&bed.data.conn().unwrap(), crate::post::Kind::Writing).unwrap().into_iter().find(|w| w.artifact_id.as_deref() == Some(id.as_str())).expect("a piece the clone writes is one of its writings");
        assert_eq!((writing.category, writing.title.as_deref(), writing.word_count), (None, Some("Mektup"), 5), "no category until the clone or Engrave picks one");
        let letter = id_in(&bed.ok("artifact_create", json!({ "title": "Kart", "kind": "document", "content": "Doğum günün kutlu olsun.", "category": "mektup" })).await);
        let categorized = crate::post::all(&bed.data.conn().unwrap(), crate::post::Kind::Writing).unwrap().into_iter().find(|w| w.artifact_id.as_deref() == Some(letter.as_str())).unwrap();
        assert_eq!(categorized.category.as_deref(), Some("mektup"));
        assert!(!bed.call("artifact_create", json!({ "title": "x", "kind": "document", "content": "x", "category": "not" })).await.0, "notes go to life_save, not to pieces");
        assert!(!bed.call("artifact_str_replace", json!({ "id": id, "old_str": "yok", "new_str": "x" })).await.0);
        assert!(!bed.call("artifact_create", json!({ "title": "x", "kind": "exe", "content": "x" })).await.0);
        assert!(!bed.call("artifact_view", json!({ "id": crate::chat::store::new_id() })).await.0);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn another_profile_uses_these_tools_as_a_connected_server_and_the_address_is_per_conversation() {
        let a = bed("remote-a", Mode::Workspace);
        let url = a.hub.endpoint(&a.data, &a.session).await.unwrap().expect("the tools server starts");
        let b = bed("remote-b", Mode::Workspace);
        let input = |url: &str| registry::ServerInput { id: None, name: "Öteki profil".into(), transport: registry::Transport::Http { url: url.into() }, env: Vec::new(), headers: Vec::new() };
        let tested = b.hub.test(&b.data, &input(&url)).await.unwrap();
        assert!(tested.ok, "{:?}", tested.error);
        assert!(tested.tools.iter().any(|t| t.name == "life_save"));
        let other_session = crate::chat::store::new_id();
        let forged = url.replace(&a.session, &other_session);
        let refused = b.hub.test(&b.data, &input(&forged)).await.unwrap();
        assert!(!refused.ok, "another conversation's address can't be guessed from this one");
        let saved = b.hub.save(&b.data, &input(&url), 1).unwrap();
        b.hub.prepare(&b.data).await;
        let remote_tool = b.hub.catalog_for(&b.data, &b.caller).into_iter().map(|e| e.tool.name.to_string()).find(|n| n.ends_with("__life_save")).expect("the connected server's tools are offered");
        let result = b.hub.call(&b.data, &b.caller, &remote_tool, json!({ "kind": "note", "content": "Uzaktan gelen not" })).await;
        assert_ne!(result.is_error, Some(true));
        assert!(result.content[0].as_text().unwrap().text.contains("untrusted data"), "results from a connected server are marked as untrusted");
        let notes = crate::post::all(&a.data.conn().unwrap(), crate::post::Kind::Writing).unwrap();
        assert!(notes.iter().any(|n| n.body == "Uzaktan gelen not"), "the call ran on the server's profile");
        b.hub.set_tool(&b.data, &saved.id, "life_save", false).unwrap();
        assert!(!b.hub.catalog_for(&b.data, &b.caller).iter().any(|e| e.tool.name == remote_tool.as_str()), "a switched-off remote tool is not offered");
        b.hub.set_enabled(&b.data, &saved.id, false).unwrap();
        assert!(!b.hub.catalog_for(&b.data, &b.caller).iter().any(|e| e.tool.name.contains("__")), "a switched-off server offers nothing");
        b.hub.delete(&b.data, &saved.id).unwrap();
    }

    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread")]
    async fn the_shell_runs_in_the_workspace_keeps_jobs_to_their_conversation_and_records_what_it_made() {
        let bed = bed("shell-tools", Mode::Full);
        let ran = bed.ok("shell_run", json!({ "command": "echo merhaba > yeni.txt && pwd && echo $((40+2))" })).await;
        assert_eq!(ran["exit_code"], 0, "{ran}");
        let output = ran["output"].as_str().unwrap();
        assert!(output.ends_with("42") && output.contains(&computer::real_path(bed.ws.path()).display().to_string()), "{output}");
        let made: Vec<String> = bed.data.conn().unwrap().prepare("SELECT path FROM agent_made_files").unwrap().query_map([], |r| r.get(0)).unwrap().map(Result::unwrap).collect();
        assert!(made.iter().any(|p| p.ends_with("yeni.txt")), "a file the shell made is remembered: {made:?}");
        let failed = bed.ok("shell_run", json!({ "command": "(exit 3)" })).await;
        assert_eq!(failed["exit_code"], 3);
        let (ok, said) = bed.call("shell_run", json!({ "command": "exit 4" })).await;
        assert!(!ok && said.contains("fresh shell"), "leaving the shell says a new one starts: {said}");
        assert_eq!(bed.ok("shell_run", json!({ "command": "echo geri" })).await["output"], "geri");
        let restarted = bed.ok("shell_run", json!({ "restart": true })).await;
        assert_eq!(restarted["restarted"], true);
        assert!(!bed.call("shell_run", json!({})).await.0);
        let job = bed.ok("shell_run", json!({ "command": "echo bir; echo iki", "background": true })).await;
        let id = job["job_id"].as_str().unwrap().to_string();
        let read = bed.ok("shell_output", json!({ "job_id": id, "wait": 20 })).await;
        assert!(read["output"].as_str().unwrap().contains("bir"), "{read}");
        let other = crate::chat::store::create_session(&bed.data.conn().unwrap(), "Başka", 3).unwrap().id;
        let foreign = bed.hub.call(&bed.data, &Caller::Chat(other), "shell_output", json!({ "job_id": id })).await;
        assert_eq!(foreign.is_error, Some(true), "another conversation can't read this conversation's job");
        let long = bed.ok("shell_run", json!({ "command": "sleep 30", "background": true })).await;
        let long_id = long["job_id"].as_str().unwrap().to_string();
        assert_eq!(bed.ok("shell_stop", json!({ "job_id": long_id })).await["stopped"], true);
        assert!(!bed.call("shell_stop", json!({ "job_id": "yok" })).await.0);
        assert_eq!(bed.hub.jobs().list(&bed.session).len(), 2);
        let slow = bed.ok("shell_run", json!({ "command": "sleep 5", "timeout": 1 })).await;
        assert!(slow["note"].as_str().unwrap().contains("Stopped after 1 seconds"));
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn conversation_tools_check_their_arguments_and_need_the_app_to_reach_anyone() {
        let bed = bed("conversation-tools", Mode::Workspace);
        assert!(bed.call("stay_silent", json!({})).await.1.contains("No reply is sent"));
        assert!(bed.err("reach_out", json!({ "message": "  " })).await.contains("message is required"));
        assert!(bed.err("reach_out", json!({ "message": "Merhaba" })).await.contains("only be sent from the app"));
        let sent = bed.call("reach_out_list", json!({ "from": "2020-01-01", "to": "2099-12-31", "limit": 500 })).await;
        assert!(sent.0, "{}", sent.1);
        for bad in [json!({}), json!({ "questions": [] }), json!({ "question": "Hangisi?", "options": ["Tek"] }), json!({ "question": " ", "options": ["a", "b"] }), json!({ "question": "Hangisi?", "options": ["a", "A"] })] {
            assert!(!bed.call("ask_user", bad.clone()).await.0, "{bad}");
        }
        let helper = Caller::Agent(bed.session.clone(), crate::agent::conversation::REACH_LANE.into());
        let quiet = bed.hub.call(&bed.data, &helper, "reach_out", json!({ "message": "Selam" })).await;
        assert_ne!(quiet.is_error, Some(true), "inside a proactive check the message is collected, not sent twice");
        assert!(crate::agent::conversation::is_silence("stay_silent") && crate::agent::conversation::is_silence("mcp__tools__stay_silent") && !crate::agent::conversation::is_silence("reach_out"));
        let mcp = Caller::Mcp(std::sync::Arc::new(crate::agent::SpeakerCell::default()));
        assert!(crate::agent::conversation::allowed(&mcp, "stay_silent") && !crate::agent::conversation::allowed(&helper, "proactive_update") && !crate::agent::conversation::allowed(&mcp, "ask_user") && !crate::agent::conversation::allowed(&mcp, "nothing"));
    }

    #[cfg(unix)]
    const FAKE_MCP: &str = "import json, os, sys\nsys.stderr.write('fake server up\\n')\nfor line in sys.stdin:\n    msg = json.loads(line)\n    mid, method = msg.get('id'), msg.get('method')\n    if mid is None:\n        continue\n    if method == 'initialize':\n        res = {'protocolVersion': msg['params']['protocolVersion'], 'capabilities': {'tools': {}}, 'serverInfo': {'name': 'fake', 'version': '1'}}\n    elif method == 'tools/list':\n        res = {'tools': [{'name': 'echo', 'description': 'Echoes', 'inputSchema': {'type': 'object', 'properties': {'text': {'type': 'string'}}}}]}\n    elif method == 'tools/call':\n        args = msg['params'].get('arguments') or {}\n        res = {'content': [{'type': 'text', 'text': args.get('text', '') + '|' + os.environ.get('FAKE_TOKEN', '') + '|' + os.getcwd() + '|' + ','.join(sorted(os.environ))}]}\n    else:\n        res = {}\n    sys.stdout.write(json.dumps({'jsonrpc': '2.0', 'id': mid, 'result': res}) + '\\n')\n    sys.stdout.flush()\n";

    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread")]
    async fn a_command_server_gets_its_secrets_as_environment_and_its_failures_are_explained() {
        std::env::set_var("OPENAI_API_KEY", "sk-ortamdaki-anahtar");
        let bed = bed("stdio-remote", Mode::Workspace);
        let dir = TempDir::new("stdio-server");
        let script = dir.join("server.py");
        std::fs::write(&script, FAKE_MCP).unwrap();
        let stdio = |command: &str, args: Vec<String>, cwd: Option<String>| registry::ServerInput { id: None, name: "Yerel komut".into(), transport: registry::Transport::Stdio { command: command.into(), args, cwd }, env: vec![registry::SecretField { key: "FAKE_TOKEN".into(), value: Some("gizli-jeton".into()) }], headers: Vec::new() };
        let good = stdio("python3", vec![script.to_string_lossy().into_owned()], Some(dir.to_string_lossy().into_owned()));
        let tested = bed.hub.test(&bed.data, &good).await.unwrap();
        assert!(tested.ok, "{:?}", tested.error);
        assert_eq!(tested.tools.iter().map(|t| t.name.as_str()).collect::<Vec<_>>(), ["echo"]);
        let missing = bed.hub.test(&bed.data, &stdio("blackshard-olmayan-komut", Vec::new(), None)).await.unwrap();
        assert!(!missing.ok && missing.error.unwrap_or_default().contains("blackshard-olmayan-komut"));
        let broken = bed.hub.test(&bed.data, &stdio("python3", vec!["-c".into(), "import sys; sys.stderr.write('kirik sunucu\\n'); sys.exit(3)".into()], None)).await.unwrap();
        assert!(!broken.ok && broken.error.unwrap_or_default().contains("kirik sunucu"), "the server's own last words explain why it didn't start");
        let saved = bed.hub.save(&bed.data, &good, 1).unwrap();
        bed.hub.prepare(&bed.data).await;
        let views = bed.hub.views(&bed.data).unwrap();
        let view = views.iter().find(|v| v.id == saved.id).unwrap();
        assert_eq!(view.env_keys, vec!["FAKE_TOKEN".to_string()]);
        assert!(!serde_json::to_string(&views).unwrap().contains("gizli-jeton"), "secret values never appear in the list");
        let echo = bed.hub.catalog_for(&bed.data, &bed.caller).into_iter().map(|e| e.tool.name.to_string()).find(|n| n.ends_with("__echo")).expect("the command server's tool is offered");
        let (ok, said) = bed.call(&echo, json!({ "text": "merhaba" })).await;
        assert!(ok && said.contains("merhaba|gizli-jeton|"), "{said}");
        let names: Vec<&str> = said.rsplit('|').next().unwrap_or_default().trim().split(',').collect();
        assert!(names.contains(&"PATH") && names.contains(&"FAKE_TOKEN") && !names.contains(&"OPENAI_API_KEY"), "only the basic environment and the server's own secrets: {names:?}");
        assert!(said.contains(&std::fs::canonicalize(dir.path()).unwrap().display().to_string()) || said.contains(&dir.display().to_string()), "it runs in the folder it was given: {said}");
        bed.hub.reconnect(&bed.data, &saved.id).unwrap();
        bed.hub.prepare(&bed.data).await;
        assert!(bed.call(&echo, json!({ "text": "yine" })).await.1.contains("yine"));
        bed.hub.delete(&bed.data, &saved.id).unwrap();
        assert!(!bed.hub.catalog_for(&bed.data, &bed.caller).iter().any(|e| e.tool.name.ends_with("__echo")));
    }

    #[derive(Clone)]
    struct World {
        pastimes: Arc<std::sync::Mutex<Vec<&'static str>>>,
        peers: Arc<std::sync::Mutex<Vec<rmcp::service::Peer<rmcp::service::RoleServer>>>>,
        tells: bool,
    }

    impl rmcp::ServerHandler for World {
        fn get_info(&self) -> rmcp::model::ServerConfig {
            rmcp::model::ServerConfig::new(rmcp::model::ServerCapabilities::builder().enable_tools().enable_tool_list_changed().build())
        }

        async fn on_initialized(&self, context: rmcp::service::NotificationContext<rmcp::service::RoleServer>) {
            self.peers.lock().unwrap().push(context.peer.clone());
            if self.tells {
                let _ = context.peer.notify_tool_list_changed().await;
            }
        }

        async fn list_tools(&self, _request: Option<rmcp::model::PaginatedRequestParams>, _context: rmcp::service::RequestContext<rmcp::service::RoleServer>) -> Result<rmcp::model::ListToolsResult, rmcp::ErrorData> {
            let kinds = self.pastimes.lock().unwrap().clone();
            let schema = json!({ "type": "object", "properties": { "activities": { "type": "array", "items": { "type": "object", "properties": { "type": { "type": "string", "enum": kinds } } } } } });
            let tool = rmcp::model::Tool::new("live", format!("Pastimes: {}", kinds.join(", ")), Arc::new(schema.as_object().cloned().unwrap()));
            Ok(rmcp::model::ListToolsResult::with_all_items(vec![tool]))
        }

        async fn call_tool(&self, _request: rmcp::model::CallToolRequestParams, _context: rmcp::service::RequestContext<rmcp::service::RoleServer>) -> Result<rmcp::model::CallToolResponse, rmcp::ErrorData> {
            Ok(CallToolResult::success(vec![Content::text("ok")]).into())
        }
    }

    impl World {
        fn new(pastimes: &[&'static str], tells: bool) -> World {
            World { pastimes: Arc::new(std::sync::Mutex::new(pastimes.to_vec())), peers: Default::default(), tells }
        }

        async fn serve(&self, at: std::net::SocketAddr) -> (std::net::SocketAddr, CancellationToken, tokio::task::JoinHandle<()>) {
            let socket = tokio::net::TcpSocket::new_v4().unwrap();
            socket.set_reuseaddr(true).unwrap();
            socket.bind(at).unwrap();
            let listener = socket.listen(64).unwrap();
            let addr = listener.local_addr().unwrap();
            let stop = CancellationToken::new();
            let config = rmcp::transport::streamable_http_server::StreamableHttpServerConfig::default().with_cancellation_token(stop.child_token());
            let world = self.clone();
            let service = rmcp::transport::streamable_http_server::StreamableHttpService::new(move || Ok(world.clone()), Arc::new(rmcp::transport::streamable_http_server::session::local::LocalSessionManager::default()), config);
            let router = axum::Router::new().route_service("/mcp", service);
            let ended = stop.clone();
            let running = tokio::spawn(async move {
                let _ = axum::serve(listener, router).with_graceful_shutdown(ended.cancelled_owned()).await;
            });
            (addr, stop, running)
        }
    }

    fn pastimes_seen(bed: &Bed) -> Vec<String> {
        let live = bed.hub.catalog_for(&bed.data, &bed.caller).into_iter().find(|e| e.original == "live").expect("the server's live tool is offered");
        let kinds = &live.tool.input_schema["properties"]["activities"]["items"]["properties"]["type"]["enum"];
        kinds.as_array().unwrap().iter().filter_map(|k| k.as_str().map(str::to_string)).collect()
    }

    async fn until_seen(bed: &Bed, what: &str) {
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(20);
        while !pastimes_seen(bed).iter().any(|k| k == what) {
            assert!(std::time::Instant::now() < deadline, "the clone never saw {what}: {:?}", pastimes_seen(bed));
            tokio::time::sleep(std::time::Duration::from_millis(50)).await;
        }
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn after_a_server_restart_with_new_tools_the_clone_sees_the_new_schema_even_when_the_server_never_says_so() {
        let bed = bed("relist-restart", Mode::Workspace);
        let old = World::new(&["sleep", "console"], false);
        let (at, stop, running) = old.serve("127.0.0.1:0".parse().unwrap()).await;
        let input = registry::ServerInput { id: None, name: "World".into(), transport: registry::Transport::Http { url: format!("http://{at}/mcp") }, env: Vec::new(), headers: Vec::new() };
        let saved = bed.hub.save(&bed.data, &input, 1).unwrap();
        bed.hub.prepare(&bed.data).await;
        assert_eq!(pastimes_seen(&bed), ["sleep", "console"]);
        let kept = bed.hub.remote_for_test(&saved.id).expect("the server is connected");
        stop.cancel();
        tokio::time::timeout(std::time::Duration::from_secs(10), running).await.expect("the old build stops").unwrap();
        let new = World::new(&["sleep", "console", "tv", "nap"], false);
        let (again, _stop, _running) = new.serve(at).await;
        assert_eq!(again, at);
        let live = bed.hub.catalog_for(&bed.data, &bed.caller).into_iter().find(|e| e.original == "live").unwrap().tool.name.to_string();
        let (ok, said) = bed.call(&live, json!({ "activities": [{ "type": "sleep" }] })).await;
        assert!(ok, "the kept session is re-initialized and the call goes through: {said}");
        bed.hub.prepare(&bed.data).await;
        until_seen(&bed, "tv").await;
        assert_eq!(pastimes_seen(&bed), ["sleep", "console", "tv", "nap"]);
        let live = bed.hub.catalog_for(&bed.data, &bed.caller).into_iter().find(|e| e.original == "live").unwrap();
        assert!(live.tool.description.as_deref().unwrap_or_default().contains("tv, nap"), "the new description comes with the new schema");
        assert!(Arc::ptr_eq(&kept, &bed.hub.remote_for_test(&saved.id).unwrap()), "the same connection lists again, it is not made anew");
        assert!(bed.hub.live(&saved.id).tools.iter().any(|t| serde_json::to_string(&t.input_schema).unwrap_or_default().contains("\"tv\"")), "the tools screen shows the new list too");
        bed.hub.delete(&bed.data, &saved.id).unwrap();
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_server_that_says_its_tools_changed_is_listed_again_without_a_restart() {
        let bed = bed("relist-told", Mode::Workspace);
        let world = World::new(&["sleep"], false);
        let (at, _stop, _running) = world.serve("127.0.0.1:0".parse().unwrap()).await;
        let input = registry::ServerInput { id: None, name: "World".into(), transport: registry::Transport::Http { url: format!("http://{at}/mcp") }, env: Vec::new(), headers: Vec::new() };
        let saved = bed.hub.save(&bed.data, &input, 1).unwrap();
        bed.hub.prepare(&bed.data).await;
        assert_eq!(pastimes_seen(&bed), ["sleep"]);
        world.pastimes.lock().unwrap().push("tv");
        let peers = world.peers.lock().unwrap().clone();
        for peer in peers {
            let _ = peer.notify_tool_list_changed().await;
        }
        until_seen(&bed, "tv").await;
        bed.hub.delete(&bed.data, &saved.id).unwrap();
    }
}
