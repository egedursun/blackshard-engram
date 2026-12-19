use serde_json::{json, Value};

use super::*;
use crate::testing::{TempData, TempDir};

pub(super) struct Bed {
    pub data: TempData,
    pub hub: Hub,
    pub session: String,
    pub caller: Caller,
    pub ws: TempDir,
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
        let (ok, text) = self.call(name, args).await;
        assert!(ok, "{name} failed: {text}");
        serde_json::from_str(&text).unwrap_or(Value::String(text))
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
        assert!(bed.err(REPLACE, json!({ "path": "notlar/plan.md", "old_str": "", "new_str": "x" })).await.contains("must not be empty"));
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
        computer::rules::add(&bed.data, computer::rules::Kind::Write, &format!("{}/**", computer::real_path(outside.path()).display()), 1).unwrap();
        bed.ok(CREATE, json!({ "path": target, "file_text": "kurala göre" })).await;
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
}
