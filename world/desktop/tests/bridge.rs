mod common;

use std::sync::{Arc, Mutex};

use common::{place, Fixed};
use engram_world_desktop::bridge::{self, Admin, Bridge, Memory, Notifier, ADMIN_FILE, ADMIN_HEADER};
use engram_world_desktop::shell::{self, Screen, MAIN};
use serde_json::{json, Value};
use tauri::ipc::{CallbackFn, InvokeBody, InvokeResponseBody};
use tauri::test::{get_ipc_response, mock_builder, MockRuntime, INVOKE_KEY};
use tauri::webview::InvokeRequest;
use tauri::{App, Manager, Url, WebviewUrl, WebviewWindow};

#[derive(Clone, Default)]
struct Bell {
    shown: Arc<Mutex<Vec<(String, String)>>>,
    asked: Arc<Mutex<u32>>,
}

impl Notifier for Bell {
    fn show(&self, title: &str, body: &str) -> Result<(), String> {
        self.shown.lock().unwrap().push((title.to_string(), body.to_string()));
        Ok(())
    }

    fn permit(&self) -> bool {
        *self.asked.lock().unwrap() += 1;
        true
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
fn notifications_go_through_the_system_and_permission_is_asked_once() {
    let rig = rig();
    let page = rig.server.as_str();
    assert_eq!(call(&rig, page, "screen_notify_permission", json!({})), Ok(json!(true)));
    assert_eq!(
        call(&rig, page, "screen_notify", json!({ "title": "Ajan yazdı", "body": "Merhaba" })),
        Ok(Value::Null)
    );
    assert_eq!(
        call(&rig, page, "screen_notify", json!({ "title": "Engram World", "body": "Onay bekliyor" })),
        Ok(Value::Null)
    );
    assert_eq!(call(&rig, page, "screen_notify_permission", json!({})), Ok(json!(true)));
    assert_eq!(*rig.bell.asked.lock().unwrap(), 1);
    assert_eq!(
        *rig.bell.shown.lock().unwrap(),
        vec![
            ("Ajan yazdı".to_string(), "Merhaba".to_string()),
            ("Engram World".to_string(), "Onay bekliyor".to_string())
        ]
    );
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
