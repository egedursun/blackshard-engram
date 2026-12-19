use std::sync::Arc;

use serde_json::Value;
use tauri::{AppHandle, Runtime};

use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::user_data::UserData;

pub(crate) async fn send<R: Runtime>(app: &AppHandle<R>, state: &AppState, tenant: Arc<UserData>, session: String, text: String, files: Vec<String>, origin: Option<Value>) -> AppResult<String> {
    #[cfg(test)]
    if let Some(answer) = testing::answer(&tenant, &session, &text, &files, origin.as_ref()) {
        return answer;
    }
    let Some(desktop) = (app as &dyn std::any::Any).downcast_ref::<AppHandle<tauri::Wry>>() else {
        return Err(AppError::Internal(crate::t!("core.serve.not_ready")));
    };
    Ok(crate::commands::chat::send_as(desktop, state, tenant, session, text, files, None, origin).await?.assistant.id)
}

#[cfg(test)]
pub(crate) mod testing {
    use super::*;

    #[derive(Clone, Debug)]
    #[allow(dead_code)]
    pub struct Sent {
        pub session: String,
        pub text: String,
        pub files: Vec<String>,
        pub origin: Option<Value>,
        pub reply: String,
    }

    static SENT: std::sync::Mutex<Vec<Sent>> = std::sync::Mutex::new(Vec::new());
    static REFUSE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

    pub fn sent() -> Vec<Sent> {
        SENT.lock().unwrap().clone()
    }

    pub fn refuse(on: bool) {
        REFUSE.store(on, std::sync::atomic::Ordering::SeqCst);
    }

    pub(super) fn answer(tenant: &UserData, session: &str, text: &str, files: &[String], origin: Option<&Value>) -> Option<AppResult<String>> {
        if REFUSE.load(std::sync::atomic::Ordering::SeqCst) {
            return Some(Err(AppError::Validation("model unavailable".into())));
        }
        let conn = tenant.conn().ok()?;
        let now = crate::commands::now_ms();
        let user = serde_json::json!({ "blocks": [{ "type": "text", "text": text }], "origin": origin });
        crate::chat::store::insert_message(&conn, crate::chat::store::NewMessage { session_id: session, role: "user", content: &user, status: "done", parent_session: None, model: None, provider: None, now }).ok()?;
        let reply = serde_json::json!({ "blocks": [{ "type": "text", "text": format!("Cevap: {text}") }] });
        let stored = crate::chat::store::insert_message(&conn, crate::chat::store::NewMessage { session_id: session, role: "assistant", content: &reply, status: "done", parent_session: None, model: None, provider: None, now }).ok()?;
        SENT.lock().unwrap().push(Sent { session: session.to_string(), text: text.to_string(), files: files.to_vec(), origin: origin.cloned(), reply: stored.id.clone() });
        Some(Ok(stored.id))
    }
}
