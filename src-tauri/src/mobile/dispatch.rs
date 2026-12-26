use tauri::ipc::{CallbackFn, InvokeBody, InvokeResponse, InvokeResponseBody};
use tauri::webview::InvokeRequest;
use tauri::{AppHandle, Manager, Runtime};

pub enum Body {
    Json(serde_json::Value),
    Raw(Vec<u8>),
}

pub enum Answer {
    Json(String),
    Raw(Vec<u8>),
    Error(serde_json::Value),
}

const HIDDEN: &[&str] = &["archive_reveal", "archive_entry_reveal", "engram_reveal", "logs_reveal"];

const DESKTOP_DIALOGS: &[&str] = &["dna_pick", "media_pick", "experience_pick_files", "engram_pick_open", "pick_folder"];

const DESKTOP_SESSION: &[&str] = &["sign_in", "sign_out", "create_profile", "list_profiles", "dev_sign_in", "quit_app", "quit_now", "updates_install", "updates_later"];

const DESKTOP_DEVICES: &[&str] = &["mobile_invite", "mobile_cancel_invite", "mobile_set_mode", "mobile_unpair", "mobile_firewall", "mobile_firewall_allow", "mobile_firewall_settings"];

pub fn refused(cmd: &str) -> bool {
    cmd.starts_with("plugin:") || HIDDEN.contains(&cmd) || DESKTOP_DIALOGS.contains(&cmd) || DESKTOP_SESSION.contains(&cmd) || DESKTOP_DEVICES.contains(&cmd)
}

pub async fn invoke<R: Runtime>(app: &AppHandle<R>, profile: &str, cmd: &str, body: Body, headers: &serde_json::Map<String, serde_json::Value>) -> Answer {
    if refused(cmd) {
        return Answer::Error(serde_json::json!({ "code": "validation", "message": crate::t!("core.mobile.desktop_only") }));
    }
    let Some(webview) = app.get_webview_window("main").map(|window| AsRef::<tauri::Webview<R>>::as_ref(&window).clone()) else {
        return Answer::Error(serde_json::json!({ "code": "internal", "message": crate::t!("core.mobile.no_window") }));
    };
    let Ok(url) = webview.url() else {
        return Answer::Error(serde_json::json!({ "code": "internal", "message": crate::t!("core.mobile.no_window") }));
    };
    let mut map = http::HeaderMap::new();
    for (name, value) in headers {
        let (Ok(name), Some(Ok(value))) = (http::HeaderName::from_bytes(name.as_bytes()), value.as_str().map(http::HeaderValue::from_str)) else { continue };
        if name.as_str() != crate::caller::HEADER {
            map.insert(name, value);
        }
    }
    if let Ok(value) = http::HeaderValue::from_str(profile) {
        map.insert(crate::caller::HEADER, value);
    }
    let body = match body {
        Body::Json(value) => InvokeBody::Json(value),
        Body::Raw(bytes) => InvokeBody::Raw(bytes),
    };
    let (send, receive) = tokio::sync::oneshot::channel();
    let request = InvokeRequest { cmd: cmd.to_string(), callback: CallbackFn(0), error: CallbackFn(1), url, body, headers: map, invoke_key: app.invoke_key().to_string() };
    webview.on_message(
        request,
        Box::new(move |_webview, _cmd, response, _callback, _error| {
            let answer = match response {
                InvokeResponse::Ok(InvokeResponseBody::Json(text)) => Answer::Json(text),
                InvokeResponse::Ok(InvokeResponseBody::Raw(bytes)) => Answer::Raw(bytes),
                InvokeResponse::Err(error) => Answer::Error(error.0),
            };
            let _ = send.send(answer);
        }),
    );
    receive.await.unwrap_or_else(|_| Answer::Error(serde_json::json!({ "code": "internal", "message": crate::t!("core.mobile.dropped") })))
}
