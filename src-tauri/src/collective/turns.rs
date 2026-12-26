use std::collections::HashSet;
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
    id: i64,
    text: String,
    files: Vec<String>,
    origin: Option<Value>,
}

fn lines() -> &'static Mutex<HashSet<String>> {
    static LINES: OnceLock<Mutex<HashSet<String>>> = OnceLock::new();
    LINES.get_or_init(Default::default)
}

fn line_of(profile: &str, session: &str) -> String {
    format!("{profile}:{session}")
}

fn keep(conn: &rusqlite::Connection, session: &str, text: &str, files: &[String], origin: Option<&Value>) -> AppResult<()> {
    let files = serde_json::to_string(files).map_err(|e| crate::error::AppError::Internal(e.to_string()))?;
    conn.execute("INSERT INTO collective_deliveries (session_id, text, files, origin, created_at) VALUES (?1, ?2, ?3, ?4, ?5)", rusqlite::params![session, text, files, origin.map(Value::to_string), crate::commands::now_ms()])?;
    Ok(())
}

fn next_of(conn: &rusqlite::Connection, session: &str) -> Option<Waiting> {
    conn.query_row("SELECT id, text, files, origin FROM collective_deliveries WHERE session_id = ?1 ORDER BY id LIMIT 1", [session], |r| {
        let files: String = r.get(2)?;
        let origin: Option<String> = r.get(3)?;
        Ok(Waiting { id: r.get(0)?, text: r.get(1)?, files: serde_json::from_str(&files).unwrap_or_default(), origin: origin.and_then(|o| serde_json::from_str(&o).ok()) })
    })
    .ok()
}

fn waiting_in(conn: &rusqlite::Connection, session: &str) -> bool {
    conn.query_row("SELECT EXISTS (SELECT 1 FROM collective_deliveries WHERE session_id = ?1)", [session], |r| r.get::<_, bool>(0)).unwrap_or(false)
}

fn forget(conn: &rusqlite::Connection, id: i64) {
    crate::noted::kept("collective_delivery_forget", conn.execute("DELETE FROM collective_deliveries WHERE id = ?1", [id]));
}

#[cfg(test)]
pub(crate) fn queued(tenant: &UserData, session: &str) -> usize {
    tenant.conn().ok().and_then(|c| c.query_row("SELECT COUNT(*) FROM collective_deliveries WHERE session_id = ?1", [session], |r| r.get::<_, i64>(0)).ok()).unwrap_or(0) as usize
}

#[cfg(test)]
pub(crate) fn hold(tenant: &UserData, session: &str, text: &str, origin: Value) {
    keep(&tenant.conn().unwrap(), session, text, &[], Some(&origin)).unwrap();
}

pub(crate) async fn deliver<R: Runtime>(app: &AppHandle<R>, state: &AppState, tenant: Arc<UserData>, session: String, text: String, files: Vec<String>, origin: Option<Value>) -> AppResult<()> {
    let line = line_of(&tenant.profile_id, &session);
    {
        let mut running = crate::state::lock(lines());
        let conn = tenant.conn()?;
        if running.contains(&line) || waiting_in(&conn, &session) || state.chat.is_running(&session) {
            keep(&conn, &session, &text, &files, origin.as_ref())?;
            drop(conn);
            if running.insert(line) {
                spawn_line(app, tenant, session);
            }
            return Ok(());
        }
    }
    match send(app, state, Arc::clone(&tenant), session.clone(), text.clone(), files.clone(), origin.clone()).await {
        Err(_) if state.chat.is_running(&session) => {
            let mut running = crate::state::lock(lines());
            keep(&*tenant.conn()?, &session, &text, &files, origin.as_ref())?;
            if running.insert(line) {
                spawn_line(app, tenant, session);
            }
            Ok(())
        }
        other => other.map(|_| ()),
    }
}

pub fn resume<R: Runtime>(app: &AppHandle<R>, tenant: &Arc<UserData>) {
    let sessions: Vec<String> = tenant
        .conn()
        .ok()
        .and_then(|c| {
            let mut stmt = c.prepare("SELECT session_id FROM collective_deliveries GROUP BY session_id ORDER BY MIN(id)").ok()?;
            let rows = stmt.query_map([], |r| r.get::<_, String>(0)).ok()?;
            Some(rows.filter_map(Result::ok).collect())
        })
        .unwrap_or_default();
    for session in sessions {
        if crate::state::lock(lines()).insert(line_of(&tenant.profile_id, &session)) {
            spawn_line(app, Arc::clone(tenant), session);
        }
    }
}

fn spawn_line<R: Runtime>(app: &AppHandle<R>, tenant: Arc<UserData>, session: String) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let line = line_of(&tenant.profile_id, &session);
        let poll = std::time::Duration::from_millis(crate::rules::LOCAL.busy_poll_ms as u64);
        loop {
            let Some(state) = app.try_state::<AppState>() else {
                crate::state::lock(lines()).remove(&line);
                break;
            };
            if state.chat.is_running(&session) {
                tokio::time::sleep(poll).await;
                continue;
            }
            let next = {
                let mut running = crate::state::lock(lines());
                match tenant.conn().ok().and_then(|c| next_of(&c, &session)) {
                    Some(next) => next,
                    None => {
                        running.remove(&line);
                        break;
                    }
                }
            };
            match send(&app, &state, Arc::clone(&tenant), session.clone(), next.text.clone(), next.files.clone(), next.origin.clone()).await {
                Err(_) if state.chat.is_running(&session) => {}
                Err(e) => {
                    crate::logs::line("collective_delivery_failed", &[("kind", crate::noted::Kind::kind(&e).into())]);
                    if let Ok(conn) = tenant.conn() {
                        forget(&conn, next.id);
                    }
                }
                Ok(_) => {
                    if let Ok(conn) = tenant.conn() {
                        forget(&conn, next.id);
                    }
                    tokio::time::sleep(poll).await;
                }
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
