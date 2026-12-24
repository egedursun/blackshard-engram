use std::collections::{HashMap, VecDeque};
use std::sync::{Arc, Mutex, OnceLock};

use serde_json::Value;
use tauri::{AppHandle, Manager, Runtime};

use crate::error::AppResult;
use crate::state::AppState;
use crate::user_data::UserData;

pub(crate) async fn send<R: Runtime>(app: &AppHandle<R>, state: &AppState, tenant: Arc<UserData>, session: String, text: String, files: Vec<String>, origin: Option<Value>) -> AppResult<String> {
    #[cfg(test)]
    if let Some(answer) = testing::answer(&tenant, &session, &text, &files, origin.as_ref()) {
        return answer;
    }
    Ok(crate::commands::chat::send_as(app, state, tenant, session, text, files, None, origin).await?.assistant.id)
}

struct Waiting {
    text: String,
    files: Vec<String>,
    origin: Option<Value>,
}

fn waiting() -> &'static Mutex<HashMap<String, VecDeque<Waiting>>> {
    static WAITING: OnceLock<Mutex<HashMap<String, VecDeque<Waiting>>>> = OnceLock::new();
    WAITING.get_or_init(Default::default)
}

fn line_of(profile: &str, session: &str) -> String {
    format!("{profile}:{session}")
}

#[cfg(test)]
pub(crate) fn queued(profile: &str, session: &str) -> usize {
    crate::state::lock(waiting()).get(&line_of(profile, session)).map_or(0, VecDeque::len)
}

pub(crate) async fn deliver<R: Runtime>(app: &AppHandle<R>, state: &AppState, tenant: Arc<UserData>, session: String, text: String, files: Vec<String>, origin: Option<Value>) -> AppResult<()> {
    let line = line_of(&tenant.profile_id, &session);
    let item = Waiting { text, files, origin };
    let item = {
        let mut lines = crate::state::lock(waiting());
        match lines.get_mut(&line) {
            Some(queue) => {
                queue.push_back(item);
                return Ok(());
            }
            None if state.chat.is_running(&session) => {
                lines.insert(line, VecDeque::from([item]));
                drop(lines);
                spawn_line(app, tenant, session);
                return Ok(());
            }
            None => item,
        }
    };
    match send(app, state, Arc::clone(&tenant), session.clone(), item.text.clone(), item.files.clone(), item.origin.clone()).await {
        Err(_) if state.chat.is_running(&session) => {
            let fresh = {
                let mut lines = crate::state::lock(waiting());
                let fresh = !lines.contains_key(&line);
                lines.entry(line).or_default().push_front(item);
                fresh
            };
            if fresh {
                spawn_line(app, tenant, session);
            }
            Ok(())
        }
        other => other.map(|_| ()),
    }
}

fn spawn_line<R: Runtime>(app: &AppHandle<R>, tenant: Arc<UserData>, session: String) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let line = line_of(&tenant.profile_id, &session);
        let poll = std::time::Duration::from_millis(crate::rules::LOCAL.busy_poll_ms as u64);
        loop {
            let Some(state) = app.try_state::<AppState>() else { break };
            if state.chat.is_running(&session) {
                tokio::time::sleep(poll).await;
                continue;
            }
            let next = {
                let mut lines = crate::state::lock(waiting());
                match lines.get_mut(&line).and_then(VecDeque::pop_front) {
                    Some(next) => next,
                    None => {
                        lines.remove(&line);
                        break;
                    }
                }
            };
            match send(&app, &state, Arc::clone(&tenant), session.clone(), next.text.clone(), next.files.clone(), next.origin.clone()).await {
                Err(_) if state.chat.is_running(&session) => crate::state::lock(waiting()).entry(line.clone()).or_default().push_front(next),
                Err(e) => eprintln!("collective delivery {session}: {e}"),
                Ok(_) => tokio::time::sleep(poll).await,
            }
        }
    });
}

#[cfg(test)]
pub(crate) mod testing {
    use super::*;
    use crate::error::AppError;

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
