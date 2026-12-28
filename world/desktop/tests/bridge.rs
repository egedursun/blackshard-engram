mod common;

use std::sync::{Arc, Mutex};

use common::{place, Fixed};
use engram_world_desktop::bridge::{self, Admin, Bridge, Memory, Notifier, ADMIN_FILE, ADMIN_HEADER};
use engram_world_desktop::notices::{Permission, Watch};
use engram_world_desktop::shell::{self, Screen, MAIN};
use serde_json::{json, Value};
use tauri::ipc::{CallbackFn, InvokeBody, InvokeResponseBody};
use tauri::test::{get_ipc_response, mock_builder, MockRuntime, INVOKE_KEY};
use tauri::webview::InvokeRequest;
use tauri::{App, Manager, Url, WebviewUrl, WebviewWindow};

#[derive(Clone)]
struct Bell {
    shown: Arc<Mutex<Vec<(String, String)>>>,
    clicks: Arc<Mutex<Vec<bridge::Click>>>,
    asked: Arc<Mutex<u32>>,
    state: Arc<Mutex<Permission>>,
}

impl Default for Bell {
    fn default() -> Self {
        Bell {
            shown: Default::default(),
            clicks: Default::default(),
            asked: Default::default(),
            state: Arc::new(Mutex::new(Permission::Granted)),
        }
    }
}

impl Notifier for Bell {
    fn show(&self, title: &str, body: &str, click: Option<bridge::Click>) -> Result<(), String> {
        self.shown.lock().unwrap().push((title.to_string(), body.to_string()));
        if let Some(click) = click {
            self.clicks.lock().unwrap().push(click);
        }
        Ok(())
    }

    fn permission(&self) -> Permission {
        *self.state.lock().unwrap()
    }

    fn request(&self) -> Permission {
        *self.asked.lock().unwrap() += 1;
        *self.state.lock().unwrap()
    }
}

struct Rig {
    app: App<MockRuntime>,
    window: WebviewWindow<MockRuntime>,
    keys: Arc<Memory>,
    bell: Bell,
    server: Url,
    _dir: tempfile::TempDir,
}

impl Drop for Rig {
    fn drop(&mut self) {
        shell::stop(self.app.handle());
    }
}

fn rig() -> Rig {
    let dir = tempfile::tempdir().unwrap();
    let app = mock_builder().invoke_handler(bridge::handler()).build(shell::context()).unwrap();
    let handle = app.handle().clone();
    shell::launch(&handle, &place(dir.path(), 0, None), &Fixed).unwrap();
    let keys = Arc::new(Memory::default());
    let bell = Bell::default();
    shell::connect(&handle, Bridge::new(Box::new(Arc::clone(&keys)), Box::new(bell.clone()), dir.path())).unwrap();
    let server = handle.state::<Screen>().server.clone();
    let window = shell::open_window(&handle, WebviewUrl::External(server.clone())).unwrap();
    Rig {
        app,
        window,
        keys,
        bell,
        server,
        _dir: dir,
    }
}

fn call(rig: &Rig, from: &str, cmd: &str, args: Value) -> Result<Value, Value> {
    get_ipc_response(
        &rig.window,
        InvokeRequest {
            cmd: cmd.into(),
            callback: CallbackFn(0),
            error: CallbackFn(1),
            url: from.parse().unwrap(),
            body: InvokeBody::Json(args),
            headers: Default::default(),
            invoke_key: INVOKE_KEY.to_string(),
        },
    )
    .map(|b| match b {
        InvokeResponseBody::Json(j) => serde_json::from_str(&j).unwrap(),
        InvokeResponseBody::Raw(r) => Value::String(String::from_utf8_lossy(&r).into_owned()),
    })
}

#[test]
fn the_screen_keeps_the_key_of_each_connection_in_the_keychain() {
    let rig = rig();
    let page = format!("{}?panel=1", rig.server);
    assert_eq!(call(&rig, &page, "screen_key_read", json!({ "connection": 1 })), Ok(Value::Null));
    assert_eq!(
        call(&rig, &page, "screen_key_store", json!({ "connection": 1, "key": " bsk_one " })),
        Ok(Value::Null)
    );
    assert_eq!(
        call(&rig, &page, "screen_key_store", json!({ "connection": 2, "key": "bsk_two" })),
        Ok(Value::Null)
    );
    assert_eq!(call(&rig, &page, "screen_key_read", json!({ "connection": 1 })), Ok(json!("bsk_one")));
    assert_eq!(call(&rig, &page, "screen_key_read", json!({ "connection": 2 })), Ok(json!("bsk_two")));
    assert!(call(&rig, &page, "screen_key_store", json!({ "connection": 3, "key": "  " })).is_err());
    assert_eq!(call(&rig, &page, "screen_key_clear", json!({ "connection": 1 })), Ok(Value::Null));
    assert_eq!(call(&rig, &page, "screen_key_read", json!({ "connection": 1 })), Ok(Value::Null));
    assert_eq!(call(&rig, &page, "screen_key_clear", json!({ "connection": 1 })), Ok(Value::Null));
    let accounts = rig.keys.accounts();
    assert_eq!(accounts.len(), 1);
    assert!(accounts[0].starts_with("screen-key ") && accounts[0].ends_with(" 2"), "{accounts:?}");
    assert!(!accounts[0].contains("bsk_"));
}

#[test]
fn keys_of_different_data_folders_do_not_mix() {
    let a = tempfile::tempdir().unwrap();
    let b = tempfile::tempdir().unwrap();
    let one = Bridge::new(Box::new(Memory::default()), Box::new(Bell::default()), a.path());
    let two = Bridge::new(Box::new(Memory::default()), Box::new(Bell::default()), b.path());
    assert_ne!(one.account(1), two.account(1));
    assert_ne!(one.account(1), one.account(2));
    assert_eq!(
        one.account(1),
        Bridge::new(Box::new(Memory::default()), Box::new(Bell::default()), a.path()).account(1)
    );
}

#[test]
fn only_this_app_s_screen_may_call_the_bridge() {
    let rig = rig();
    let other_port = format!("http://127.0.0.1:{}/", rig.server.port().unwrap().wrapping_add(1).max(1));
    for foreign in ["https://example.com/", "http://192.168.1.5/", other_port.as_str()] {
        assert!(call(&rig, foreign, "screen_key_read", json!({ "connection": 1 })).is_err(), "{foreign}");
        assert!(call(&rig, foreign, "screen_admin", json!({})).is_err(), "{foreign}");
        assert!(call(&rig, foreign, "screen_notify", json!({ "title": "t", "body": "b" })).is_err(), "{foreign}");
    }
    assert!(rig.bell.shown.lock().unwrap().is_empty());
    assert!(call(&rig, rig.server.as_str(), "screen_key_read", json!({ "connection": 1 })).is_ok());
    assert!(call(&rig, "http://127.0.0.1:5400/", "screen_key_read", json!({ "connection": 1 })).is_ok());
}

#[test]
fn notifications_go_through_the_system_in_plain_text_and_permission_is_asked_once() {
    let rig = rig();
    let page = rig.server.as_str();
    assert_eq!(call(&rig, page, "screen_notify_permission", json!({})), Ok(json!("granted")));
    assert_eq!(
        call(
            &rig,
            page,
            "screen_notify",
            json!({ "title": "Engram yazdı", "body": "**Merhaba** [bak](https://x.y)", "conversation": 4 })
        ),
        Ok(Value::Null)
    );
    assert_eq!(
        call(
            &rig,
            page,
            "screen_notify",
            json!({ "title": "Engram World", "body": "Onay bekliyor", "conversation": null })
        ),
        Ok(Value::Null)
    );
    assert_eq!(call(&rig, page, "screen_notify_permission", json!({})), Ok(json!("granted")));
    assert_eq!(*rig.bell.asked.lock().unwrap(), 1);
    assert_eq!(
        *rig.bell.shown.lock().unwrap(),
        vec![
            ("Engram yazdı".to_string(), "Merhaba bak".to_string()),
            ("Engram World".to_string(), "Onay bekliyor".to_string())
        ]
    );
    assert_eq!(rig.bell.clicks.lock().unwrap().len(), 2, "every notification can be clicked");
}

#[test]
fn a_denied_permission_is_reported_and_nothing_is_shown() {
    let rig = rig();
    *rig.bell.state.lock().unwrap() = Permission::Denied;
    let page = rig.server.as_str();
    assert_eq!(call(&rig, page, "screen_notify_permission", json!({})), Ok(json!("denied")));
    assert_eq!(call(&rig, page, "screen_notify", json!({ "title": "t", "body": "b" })), Ok(Value::Null));
    assert!(rig.bell.shown.lock().unwrap().is_empty());
    *rig.bell.state.lock().unwrap() = Permission::Granted;
    assert_eq!(
        call(&rig, page, "screen_notify_permission", json!({})),
        Ok(json!("granted")),
        "the state is read again, not remembered"
    );
}

#[test]
fn the_screen_tells_which_world_it_shows() {
    let rig = rig();
    let page = rig.server.as_str();
    let handle = rig.app.handle();
    assert_eq!(handle.state::<Watch>().world(), None);
    assert_eq!(call(&rig, page, "screen_world", json!({ "world": 3 })), Ok(Value::Null));
    assert_eq!(handle.state::<Watch>().world(), Some(3));
    assert_eq!(call(&rig, page, "screen_world", json!({ "world": null })), Ok(Value::Null));
    assert_eq!(handle.state::<Watch>().world(), None);
    assert!(call(&rig, "https://example.com/", "screen_world", json!({ "world": 1 })).is_err());
}

#[test]
fn the_screen_reads_the_autostart_state_and_a_development_build_never_registers() {
    let rig = rig();
    let page = rig.server.as_str();
    assert_eq!(call(&rig, page, "screen_autostart", json!({})), Ok(json!({ "state": "not_in_dev" })));
    assert_eq!(
        call(&rig, page, "screen_autostart", json!({ "retry": true })),
        Ok(json!({ "state": "not_in_dev" }))
    );
    assert!(call(&rig, "https://example.com/", "screen_autostart", json!({})).is_err());
}

#[test]
fn the_screen_asks_to_bring_blackshard_forward_only_for_a_connection_it_knows() {
    let rig = rig();
    let page = rig.server.as_str();
    assert_eq!(call(&rig, page, "screen_blackshard_front", json!({ "connection": 999 })), Ok(json!(false)));
    assert!(call(&rig, "https://example.com/", "screen_blackshard_front", json!({ "connection": 999 })).is_err());
}

#[test]
fn the_screen_tells_the_shell_its_language() {
    use engram_world_desktop::words::Lang;
    let rig = rig();
    let page = rig.server.as_str();
    assert_eq!(call(&rig, page, "screen_language", json!({ "lang": "tr" })), Ok(Value::Null));
    assert_eq!(Lang::chosen(), Some(Lang::Tr));
    assert_eq!(Lang::current(), Lang::Tr, "menus, dialogs and notifications follow the screen");
    assert_eq!(call(&rig, page, "screen_language", json!({ "lang": "de" })), Err(json!("unknown language")));
    assert_eq!(Lang::chosen(), Some(Lang::Tr));
    assert!(call(&rig, "https://example.com/", "screen_language", json!({ "lang": "en" })).is_err());
    assert_eq!(call(&rig, page, "screen_language", json!({ "lang": "en" })), Ok(Value::Null));
    assert_eq!(Lang::current(), Lang::En);
    assert_eq!(
        Lang::remembered(rig._dir.path()),
        Some(Lang::En),
        "the next start opens in the screen's language"
    );
    Lang::choose(None);
}

#[test]
fn a_notification_never_raises_the_permission_prompt_on_its_own() {
    let rig = rig();
    let page = rig.server.as_str();
    *rig.bell.state.lock().unwrap() = Permission::Default;
    assert_eq!(
        call(&rig, page, "screen_notify", json!({ "title": "Engram", "body": "Merhaba", "conversation": 3 })),
        Ok(Value::Null)
    );
    rig.app.state::<Bridge>().tell("Engram World", "İndirme tamamlandı", None);
    assert_eq!(*rig.bell.asked.lock().unwrap(), 0, "only the screen's own request after a send may ask");
    assert_eq!(rig.bell.shown.lock().unwrap().len(), 2);
    assert_eq!(call(&rig, page, "screen_notify_permission", json!({})), Ok(json!("default")));
    assert_eq!(*rig.bell.asked.lock().unwrap(), 1);
}

#[test]
fn the_bridge_refuses_what_is_not_a_connection_a_key_or_a_world() {
    let rig = rig();
    let page = rig.server.as_str();
    for connection in [0, -4] {
        assert!(call(&rig, page, "screen_key_read", json!({ "connection": connection })).is_err());
        assert!(call(&rig, page, "screen_key_store", json!({ "connection": connection, "key": "k" })).is_err());
        assert!(call(&rig, page, "screen_key_clear", json!({ "connection": connection })).is_err());
    }
    let long = "k".repeat(engram_world_desktop::rules::KEY_MAX_CHARS + 1);
    for key in [long.as_str(), "a\nb", "   "] {
        assert!(call(&rig, page, "screen_key_store", json!({ "connection": 1, "key": key })).is_err(), "{key:?}");
    }
    assert!(rig.keys.accounts().is_empty());
    assert!(call(&rig, page, "screen_world", json!({ "world": 0 })).is_err());
    assert_eq!(call(&rig, page, "screen_world", json!({ "world": null })), Ok(Value::Null));
    let title = "t".repeat(500);
    let body = "b".repeat(100_000);
    assert_eq!(
        call(&rig, page, "screen_notify", json!({ "title": title, "body": body, "conversation": -1 })),
        Ok(Value::Null)
    );
    let shown = rig.bell.shown.lock().unwrap();
    assert!(
        shown[0].0.chars().count() <= engram_world_desktop::rules::NOTICE_TITLE_CHARS,
        "{}",
        shown[0].0.len()
    );
    assert!(shown[0].1.chars().count() <= engram_world_desktop::plain::LIMIT);
}

#[test]
fn the_screen_learns_whether_keys_are_kept() {
    let rig = rig();
    assert_eq!(call(&rig, rig.server.as_str(), "screen_key_status", json!({})), Ok(json!("keychain")));
    let dir = tempfile::tempdir().unwrap();
    let only = Bridge::new(Box::new(Memory::default()), Box::new(Bell::default()), dir.path()).session_only();
    assert!(!only.kept());
}

#[test]
fn the_key_scope_is_the_canonical_data_folder() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::create_dir_all(dir.path().join("a")).unwrap();
    let plain_path = dir.path().join("a");
    let winding = dir.path().join("a").join("..").join("a");
    assert_eq!(bridge::scope_of(&plain_path), bridge::scope_of(&winding));
    let one = Bridge::new(Box::new(Memory::default()), Box::new(Bell::default()), &plain_path);
    let two = Bridge::new(Box::new(Memory::default()), Box::new(Bell::default()), &winding);
    assert_eq!(one.account(1), two.account(1));
}

#[test]
fn the_admin_token_reaches_only_this_app_s_screen() {
    let rig = rig();
    let page = rig.server.as_str();
    let data = rig._dir.path();
    let made = std::fs::read_to_string(data.join(ADMIN_FILE)).expect("the server makes its admin token at start");
    assert_eq!(
        call(&rig, page, "screen_admin", json!({})),
        Ok(json!({ "header": ADMIN_HEADER, "token": made.trim() }))
    );
    std::fs::remove_file(data.join(ADMIN_FILE)).unwrap();
    assert_eq!(call(&rig, page, "screen_admin", json!({})), Ok(Value::Null));
    std::fs::write(data.join(ADMIN_FILE), "  \n").unwrap();
    assert_eq!(call(&rig, page, "screen_admin", json!({})), Ok(Value::Null));
    std::fs::write(data.join(ADMIN_FILE), "secret-admin-token\n").unwrap();
    assert_eq!(
        call(&rig, page, "screen_admin", json!({})),
        Ok(json!({ "header": ADMIN_HEADER, "token": "secret-admin-token" }))
    );
    let direct = Bridge::new(Box::new(Memory::default()), Box::new(Bell::default()), data).admin();
    assert_eq!(
        direct,
        Some(Admin {
            header: ADMIN_HEADER.to_string(),
            token: "secret-admin-token".to_string()
        })
    );
    assert!(call(&rig, "https://example.com/", "screen_admin", json!({})).is_err());
}

#[test]
fn the_bridge_is_granted_to_the_main_window_only() {
    let rig = rig();
    let handle = rig.app.handle();
    assert_eq!(rig.window.label(), MAIN);
    let other = tauri::WebviewWindowBuilder::new(handle, "other", WebviewUrl::External(rig.server.clone()))
        .build()
        .unwrap();
    let answer = get_ipc_response(
        &other,
        InvokeRequest {
            cmd: "screen_key_read".into(),
            callback: CallbackFn(0),
            error: CallbackFn(1),
            url: rig.server.clone(),
            body: InvokeBody::Json(json!({ "connection": 1 })),
            headers: Default::default(),
            invoke_key: INVOKE_KEY.to_string(),
        },
    );
    assert!(answer.is_err());
}

#[test]
fn the_screen_can_open_only_web_and_mail_links_through_the_desktop() {
    let rig = rig();
    let page = rig.server.as_str();
    for bad in ["file:///etc/passwd", "javascript:alert(1)", "not a url", "tauri://localhost/x"] {
        assert_eq!(call(&rig, page, "screen_open_link", json!({ "url": bad })), Err(json!("refused")), "{bad}");
    }
    assert!(bridge::openable("https://example.com/a").is_some());
    assert!(bridge::openable("mailto:a@example.com").is_some());
    assert!(call(&rig, "https://example.com/", "screen_open_link", json!({ "url": "https://example.com/" })).is_err());
}

#[test]
fn the_screen_tells_the_shell_whether_it_is_producing_sound() {
    use engram_world_desktop::stuck::AudioWatch;
    let rig = rig();
    let page = rig.server.as_str();
    let handle = rig.app.handle().clone();
    assert!(shell::watch_stuck(&handle));
    assert!(!shell::watch_stuck(&handle));
    assert_eq!(call(&rig, page, "screen_audio", json!({ "audible": true })), Ok(Value::Null));
    assert!(handle.state::<AudioWatch>().audible(std::time::Instant::now()));
    assert_eq!(call(&rig, page, "screen_audio", json!({ "audible": false })), Ok(Value::Null));
    assert!(!handle.state::<AudioWatch>().audible(std::time::Instant::now()));
    assert!(call(&rig, "https://example.com/", "screen_audio", json!({ "audible": true })).is_err());
    assert!(!handle.state::<AudioWatch>().audible(std::time::Instant::now()));
}
