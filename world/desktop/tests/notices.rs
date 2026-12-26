mod common;

use std::sync::{Arc, Mutex};

use common::{place, start, Fixed};
use engram_world_desktop::bridge::{self, Bridge, Memory, Notifier};
use engram_world_desktop::notices::{permission, Permission, Watch};
use engram_world_desktop::plain::{plain, LIMIT};
use engram_world_desktop::server::Running;
use engram_world_desktop::shell::{self, open_script, page_for, MAIN};
use engram_world_desktop::words::Lang;
use engram_world_server::app::App;
use tauri::test::mock_builder;
use tauri::{Manager, Url};

fn seed(app: &App) -> (i64, i64) {
    let db = app.db();
    db.execute(
        "INSERT INTO connections (name, base_url, mcp_token_hash, created_at) VALUES ('Ev', 'http://127.0.0.1:9', 'h', 0)",
        [],
    )
    .unwrap();
    let connection = db.last_insert_rowid();
    db.execute("INSERT INTO worlds (connection_id, created_at) VALUES (?1, 0)", [connection])
        .unwrap();
    let mine = db.last_insert_rowid();
    db.execute(
        "INSERT INTO worlds (connection_id, person_id, created_at) VALUES (?1, 'other', 0)",
        [connection],
    )
    .unwrap();
    let other = db.last_insert_rowid();
    (mine, other)
}

fn conversation(app: &App, world: i64, deleted: bool) -> i64 {
    let db = app.db();
    db.execute(
        "INSERT INTO conversations (world_id, title, self_started, created_at, updated_at, deleted_at) VALUES (?1, 't', 1, 0, 0, ?2)",
        rusqlite_params(world, deleted),
    )
    .unwrap();
    db.last_insert_rowid()
}

fn rusqlite_params(world: i64, deleted: bool) -> [Option<i64>; 2] {
    [Some(world), if deleted { Some(1) } else { None }]
}

fn message(app: &App, conversation: i64, role: &str, status: &str, origin: Option<&str>, text: &str) {
    let db = app.db();
    db.execute(
        &format!(
            "INSERT INTO messages (conversation_id, seq, role, text, status, origin, created_at) VALUES ({conversation}, 1, '{role}', '{text}', '{status}', {}, 0)",
            origin.map(|o| format!("'{o}'")).unwrap_or_else(|| "NULL".into())
        ),
        [],
    )
    .unwrap();
}

#[test]
fn permission_states_map_from_the_system() {
    assert_eq!(Permission::from_status(0), Permission::Default);
    assert_eq!(Permission::from_status(1), Permission::Denied);
    for granted in [2, 3, 4] {
        assert_eq!(Permission::from_status(granted), Permission::Granted);
    }
    assert_eq!(Permission::from_status(9), Permission::Unknown);
    assert!(!Permission::Denied.may_send());
    assert!(Permission::Unknown.may_send() && Permission::Default.may_send());
    let names: Vec<&str> = [Permission::Granted, Permission::Denied, Permission::Default, Permission::Unknown]
        .iter()
        .map(|p| p.name())
        .collect();
    assert_eq!(names, ["granted", "denied", "default", "unknown"]);
    if cfg!(target_os = "macos") {
        assert_eq!(
            permission(),
            Permission::Unknown,
            "an unbundled test binary has no notification settings to read"
        );
    }
}

#[test]
fn notification_text_is_plain_and_short() {
    assert_eq!(
        plain("# Başlık\n\n**Kalın** ve _eğik_ [bağlantı](https://x.y) `kod`\n\n- bir\n- iki\n1. üç\n```\nx\n```\n> alıntı\n---"),
        "Başlık Kalın ve eğik bağlantı kod bir iki üç x alıntı"
    );
    assert_eq!(plain("![resim](a.png) <b>html</b>"), "resim html");
    assert_eq!(
        plain("shell_run ve __kalın__ ile _eğik_ web_search_tool"),
        "shell_run ve kalın ile eğik web_search_tool"
    );
    let long = plain(&"söz ".repeat(200));
    assert_eq!(long.chars().count(), LIMIT);
    assert!(long.ends_with('\u{2026}'));
}

#[test]
fn only_new_messages_the_agent_started_in_this_screen_s_world_are_noticed() {
    let dir = tempfile::tempdir().unwrap();
    let server = start(&place(dir.path(), 0, None)).unwrap();
    let running = Running::new(server);
    let app = running.app().unwrap();
    let (mine, other) = seed(&app);
    let here = conversation(&app, mine, false);
    message(&app, here, "agent", "done", Some("wake"), "eski");
    let watch = Watch::default();
    watch.start(&app);
    assert!(watch.take(&app, true).is_empty(), "nothing before the start");
    let there = conversation(&app, other, false);
    let gone = conversation(&app, mine, true);
    message(&app, here, "agent", "done", Some("wake"), "**yeni**");
    message(&app, here, "agent", "streaming", Some("wake"), "yarım");
    message(&app, here, "agent", "done", None, "sohbet");
    message(&app, here, "user", "done", Some("wake"), "kişi");
    message(&app, there, "agent", "done", Some("wake"), "öteki");
    message(&app, gone, "agent", "done", Some("trigger"), "silinmiş");
    assert!(watch.take(&app, true).is_empty(), "no world told yet");
    message(&app, here, "agent", "done", Some("trigger"), "tetik");
    watch.set_world(Some(mine));
    let found = watch.take(&app, true);
    assert_eq!(
        found
            .iter()
            .map(|n| (n.text.as_str(), n.origin.as_deref().unwrap_or(""), n.conversation))
            .collect::<Vec<_>>(),
        vec![("tetik", "trigger", here)]
    );
    message(&app, here, "agent", "done", Some("wake"), "görünür");
    assert!(watch.take(&app, false).is_empty(), "a loaded page notifies by itself");
    assert!(watch.take(&app, true).is_empty(), "what was seen while loaded is not repeated");
    running.stop();
}

#[derive(Clone, Default)]
struct Bell(Arc<Mutex<Vec<(String, String)>>>);

impl Notifier for Bell {
    fn show(&self, title: &str, body: &str, _: Option<bridge::Click>) -> Result<(), String> {
        self.0.lock().unwrap().push((title.into(), body.into()));
        Ok(())
    }
    fn permission(&self) -> Permission {
        Permission::Granted
    }
    fn request(&self) -> Permission {
        Permission::Granted
    }
}

#[test]
fn with_the_window_closed_the_shell_notifies_and_points_at_the_conversation() {
    let dir = tempfile::tempdir().unwrap();
    let app = mock_builder().build(shell::context()).unwrap();
    let handle = app.handle().clone();
    shell::launch(&handle, &place(dir.path(), 0, None), &Fixed).unwrap();
    let bell = Bell::default();
    shell::connect(&handle, Bridge::new(Box::new(Memory::default()), Box::new(bell.clone()), dir.path())).unwrap();
    let server = handle.state::<Running>().app().unwrap();
    let (mine, _) = seed(&server);
    tauri::async_runtime::block_on(async { server.reload_links() });
    let here = conversation(&server, mine, false);
    handle.state::<engram_world_desktop::notices::Watch>().set_world(Some(mine));
    message(&server, here, "agent", "done", Some("wake"), "Merhaba, **sen**");
    assert!(handle.get_webview_window(MAIN).is_none());
    assert!(shell::resting(&handle));
    assert_eq!(shell::notify_closed(&handle, Lang::Tr), 1);
    assert_eq!(
        *bell.0.lock().unwrap(),
        vec![("Ev".to_string(), "Merhaba, sen".to_string())],
        "titled with the engram's name"
    );
    assert_eq!(shell::notify_closed(&handle, Lang::Tr), 0);
    let page: Url = "http://127.0.0.1:7740/".parse().unwrap();
    assert_eq!(page_for(&page, Some(12)).as_str(), "http://127.0.0.1:7740/?conversation=12");
    assert_eq!(page_for(&page, None), page);
    assert!(open_script(12).contains("'engram-open'") && open_script(12).contains("conversation: 12"));
    use engram_world_desktop::notices::Kind;
    assert_eq!(Lang::En.notice_title("", Kind::Wrote), "Your engram wrote");
    assert_eq!(Lang::Tr.notice_title("", Kind::Wrote), "Engram yazdı");
    assert_eq!(Lang::Tr.notice_title(" ", Kind::Trigger), "Engram World");
    assert_eq!(Lang::Tr.notice_title("Deniz", Kind::Robots), "Deniz");
    shell::stop(&handle);
}

#[test]
fn a_waiting_approval_with_the_window_closed_is_notified_once_and_points_at_its_conversation() {
    let dir = tempfile::tempdir().unwrap();
    let app = mock_builder().build(shell::context()).unwrap();
    let handle = app.handle().clone();
    shell::launch(&handle, &place(dir.path(), 0, None), &Fixed).unwrap();
    let bell = Bell::default();
    shell::connect(&handle, Bridge::new(Box::new(Memory::default()), Box::new(bell.clone()), dir.path())).unwrap();
    let server = handle.state::<Running>().app().unwrap();
    let (mine, other) = seed(&server);
    tauri::async_runtime::block_on(async { server.reload_links() });
    let here = conversation(&server, mine, false);
    use engram_world_server::protocol::ApprovalState;
    server.waiting.note(mine, "job-1", Some("c1"), "shell_run", ApprovalState::Waiting, Some(here));
    server.waiting.note(other, "job-2", Some("c2"), "shell_run", ApprovalState::Waiting, None);
    assert_eq!(shell::notify_closed(&handle, Lang::En), 0, "no world told yet");
    let watch = handle.state::<Watch>();
    watch.set_world(Some(mine));
    server.waiting.note(mine, "job-1", Some("c1"), "shell_run", ApprovalState::Allowed, Some(here));
    server.waiting.note(mine, "job-1", Some("c1"), "shell_run", ApprovalState::Waiting, Some(here));
    assert_eq!(shell::notify_closed(&handle, Lang::En), 1);
    assert_eq!(
        *bell.0.lock().unwrap(),
        vec![("Ev".to_string(), "Waiting for approval: Run a command".to_string())]
    );
    assert_eq!(shell::notify_closed(&handle, Lang::En), 0, "an approval still waiting is told once");
    let listed = watch.approvals(&server, true);
    assert!(listed.is_empty());
    server.waiting.note(mine, "job-1", Some("c1"), "shell_run", ApprovalState::Allowed, Some(here));
    assert!(watch.approvals(&server, true).is_empty());
    server.waiting.note(mine, "job-1", Some("c1"), "shell_run", ApprovalState::Waiting, Some(here));
    let again = watch.approvals(&server, true);
    assert_eq!(again.len(), 1, "a new wait after an answer is told again");
    assert_eq!(again[0].conversation_id, Some(here));
    server.waiting.note(mine, "job-3", None, "file_write", ApprovalState::Waiting, None);
    assert!(watch.approvals(&server, false).is_empty(), "a loaded page tells approvals itself");
    assert!(watch.approvals(&server, true).is_empty(), "and what it saw is not repeated");
    shell::stop(&handle);
}

#[test]
fn closed_window_notifications_follow_the_persons_alerts_and_name_each_kind() {
    use engram_world_desktop::notices::{allowed, kind_of, Kind};
    use engram_world_server::prefs::Alerts;
    assert_eq!(kind_of("agent", Some("wake")), Kind::Wrote);
    assert_eq!(
        kind_of("agent", Some("reach_out")),
        Kind::Wrote,
        "a reach-out is the agent writing, not a trigger"
    );
    assert_eq!(kind_of("agent", Some("trigger")), Kind::Trigger);
    assert_eq!(kind_of("robots", None), Kind::Robots);
    let quiet = Alerts {
        waiting: false,
        triggers: false,
        proactive: true,
        robots: false,
    };
    assert!(allowed(Kind::Wrote, &quiet) && !allowed(Kind::Trigger, &quiet) && !allowed(Kind::Robots, &quiet) && !allowed(Kind::Approval, &quiet));
    assert_eq!(
        Lang::Tr.notice_body(Kind::Trigger, Some("Sabah"), "hazır"),
        "\u{201c}Sabah\u{201d} tetikleyicisi: hazır"
    );
    assert_eq!(Lang::En.notice_body(Kind::Trigger, None, "ready"), "Trigger: ready");
    assert_eq!(Lang::En.notice_body(Kind::Robots, None, "done"), "The robots reported: done");
    assert_eq!(Lang::En.notice_body(Kind::Wrote, Some("x"), "hi"), "hi");
    assert_eq!(engram_world_desktop::human::tool("shell_run", Lang::En), "Run a command");
    assert_eq!(engram_world_desktop::human::tool("shell_run", Lang::Tr), "Komut çalıştırma");
    assert_eq!(engram_world_desktop::human::tool("mcp__x__y", Lang::En), "An outside service");
    assert_eq!(engram_world_desktop::human::tool("made_up", Lang::Tr), "Bir araç", "never a raw tool id");

    let dir = tempfile::tempdir().unwrap();
    let app = mock_builder().build(shell::context()).unwrap();
    let handle = app.handle().clone();
    shell::launch(&handle, &place(dir.path(), 0, None), &Fixed).unwrap();
    let bell = Bell::default();
    shell::connect(&handle, Bridge::new(Box::new(Memory::default()), Box::new(bell.clone()), dir.path())).unwrap();
    let server = handle.state::<Running>().app().unwrap();
    let (mine, _) = seed(&server);
    tauri::async_runtime::block_on(async { server.reload_links() });
    let here = conversation(&server, mine, false);
    handle.state::<Watch>().set_world(Some(mine));
    let mut stored = engram_world_server::prefs::DEFAULTS;
    stored.alerts = quiet;
    engram_world_server::prefs::save(&server.db(), mine, &stored).unwrap();
    message(&server, here, "agent", "done", Some("trigger"), "tetik");
    message(&server, here, "robots", "done", None, "rapor");
    message(&server, here, "agent", "done", Some("reach_out"), "Seni düşündüm");
    use engram_world_server::protocol::ApprovalState;
    server.waiting.note(mine, "job-9", Some("c9"), "shell_run", ApprovalState::Waiting, Some(here));
    assert_eq!(shell::notify_closed(&handle, Lang::En), 1, "only the kinds the person keeps on");
    assert_eq!(*bell.0.lock().unwrap(), vec![("Ev".to_string(), "Seni düşündüm".to_string())]);
    stored.alerts = engram_world_server::prefs::ALL_ALERTS;
    engram_world_server::prefs::save(&server.db(), mine, &stored).unwrap();
    message(&server, here, "robots", "done", None, "ikinci rapor");
    assert_eq!(shell::notify_closed(&handle, Lang::En), 1);
    assert_eq!(bell.0.lock().unwrap().last().unwrap().1, "The robots reported: ikinci rapor");
    shell::stop(&handle);
}

#[test]
fn windows_notification_permission_and_app_id_follow_the_system() {
    use engram_world_desktop::bridge::{waits_for_click, windows_app_id, MAX_WAITING};
    use engram_world_desktop::notices::windows_permission;
    assert_eq!(windows_permission(None, None), Permission::Granted);
    assert_eq!(windows_permission(Some(1), Some(1)), Permission::Granted);
    assert_eq!(windows_permission(Some(0), None), Permission::Denied, "all toasts are off");
    assert_eq!(windows_permission(Some(1), Some(0)), Permission::Denied, "this app's toasts are off");
    assert_eq!(
        windows_app_id(r"C:\Program Files\Engram World", "com.blackshard.world", "PS"),
        "com.blackshard.world"
    );
    assert_eq!(windows_app_id(r"C:\src\world\desktop\target\debug", "com.blackshard.world", "PS"), "PS");
    assert!(waits_for_click(0) && waits_for_click(MAX_WAITING - 1));
    assert!(!waits_for_click(MAX_WAITING), "past the limit a notification is shown without a parked thread");
}
