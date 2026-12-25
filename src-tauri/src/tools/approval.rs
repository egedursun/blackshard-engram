use std::collections::{HashMap, HashSet};
use std::sync::{Mutex, OnceLock};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Runtime};
use tokio::sync::oneshot;
use tokio_util::sync::CancellationToken;

pub const EVENT: &str = "tools://approval";

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "camelCase")]
pub enum Scope {
    Shell,
    Read,
    Write,
    Screen,
    App,
    Pay,
    Open,
}

#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Choice {
    Once,
    Session,
    Always,
    Deny,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Request {
    pub id: String,
    pub session_id: String,
    pub scope: Scope,
    pub tool: String,
    pub detail: String,
    pub cwd: Option<String>,
    pub agent: Option<String>,
    pub suggestion: Option<String>,
    pub created_at: i64,
    pub status: &'static str,
    #[serde(skip)]
    pub job: Option<String>,
}

#[derive(Debug, PartialEq, Eq)]
pub enum Outcome {
    Allowed,
    Denied,
    Held,
    Cancelled,
}

pub struct Asking<'a> {
    pub session: &'a str,
    pub scope: Scope,
    pub tool: &'a str,
    pub detail: &'a str,
    pub cwd: Option<String>,
    pub agent: Option<String>,
    pub suggestion: Option<String>,
    pub remote: bool,
    pub job: Option<String>,
}

#[derive(Default)]
pub struct Approvals {
    pending: Mutex<HashMap<String, (Request, oneshot::Sender<Choice>)>>,
    owner: Mutex<String>,
    grants: Mutex<HashSet<(String, Scope, String)>>,
}

struct Gone<'a> {
    pending: &'a Mutex<HashMap<String, (Request, oneshot::Sender<Choice>)>>,
    id: String,
}

impl Drop for Gone<'_> {
    fn drop(&mut self) {
        lock(self.pending).remove(&self.id);
    }
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

impl Approvals {
    pub fn set_owner(&self, profile: &str) {
        *lock(&self.owner) = profile.to_string();
    }

    #[cfg(test)]
    pub fn granted(&self, session: &str, scope: Scope) -> bool {
        self.granted_for(session, scope, "")
    }

    fn granted_for(&self, session: &str, scope: Scope, subject: &str) -> bool {
        lock(&self.grants).contains(&(session.to_string(), scope, subject.to_lowercase()))
    }

    pub async fn ask<R: Runtime>(&self, app: Option<&AppHandle<R>>, asking: Asking<'_>, cancel: Option<CancellationToken>) -> Outcome {
        let Asking { session, scope, tool, detail, cwd, agent, suggestion, remote, job } = asking;
        let subject = if matches!(scope, Scope::App | Scope::Open) { detail.to_string() } else { String::new() };
        if self.granted_for(session, scope, &subject) {
            return Outcome::Allowed;
        }
        if job.as_deref().is_some_and(super::running::is_held) {
            return Outcome::Held;
        }
        let Some(app) = app else { return Outcome::Denied };
        let turn = job.clone();
        let (tx, rx) = oneshot::channel();
        let request = Request { id: crate::chat::store::new_id(), session_id: session.to_string(), scope, tool: tool.to_string(), detail: detail.to_string(), cwd, agent, suggestion, created_at: crate::commands::now_ms(), status: "pending", job };
        let id = request.id.clone();
        lock(&self.pending).insert(id.clone(), (request.clone(), tx));
        let _gone = Gone { pending: &self.pending, id: id.clone() };
        let owner = lock(&self.owner).clone();
        let on_screen = owner.is_empty() || crate::alerts::shown(app, &owner);
        if owner.is_empty() {
            crate::alerts::emit_desktop(app, EVENT, &request);
        } else {
            crate::alerts::emit_shown(app, &owner, EVENT, &request);
            super::hook::approval(&owner, &request);
        }
        if remote || !on_screen || crate::alerts::unfocused(app) {
            crate::alerts::send(app, &owner, crate::alerts::Kind::Waiting, "BlackShard", &crate::t!("core.approvals.waiting"));
        }
        let cancel = cancel.unwrap_or_default();
        let choice = tokio::select! {
            c = rx => c.ok(),
            _ = cancel.cancelled() => None,
        };
        lock(&self.pending).remove(&id);
        let outcome = match choice {
            Some(Choice::Once | Choice::Always) => Outcome::Allowed,
            Some(Choice::Session) if scope == Scope::Pay => Outcome::Allowed,
            Some(Choice::Session) => {
                lock(&self.grants).insert((session.to_string(), scope, subject.to_lowercase()));
                Outcome::Allowed
            }
            Some(Choice::Deny) => {
                if let Some(turn) = turn.as_deref() {
                    super::running::hold(turn);
                }
                Outcome::Denied
            }
            None => Outcome::Cancelled,
        };
        let settled = Request { status: match outcome { Outcome::Allowed => "allowed", Outcome::Denied | Outcome::Held => "denied", Outcome::Cancelled => "cancelled" }, ..request };
        if owner.is_empty() {
            crate::alerts::emit_desktop(app, EVENT, settled);
        } else {
            super::hook::approval(&owner, &settled);
            crate::alerts::emit_shown(app, &owner, EVENT, settled);
        }
        outcome
    }

    pub fn decide(&self, id: &str, choice: Choice) -> bool {
        match lock(&self.pending).remove(id) {
            Some((_, tx)) => tx.send(choice).is_ok(),
            None => false,
        }
    }

    pub fn pending(&self) -> Vec<Request> {
        let mut list: Vec<Request> = lock(&self.pending).values().map(|(r, _)| r.clone()).collect();
        list.sort_by_key(|r| r.created_at);
        list
    }

    pub fn forget(&self, session: &str) {
        lock(&self.grants).retain(|(s, _, _)| s != session);
    }

    pub fn clear(&self) {
        lock(&self.grants).clear();
        lock(&self.pending).clear();
    }
}

fn active() -> &'static Mutex<HashMap<String, usize>> {
    static ACTIVE: OnceLock<Mutex<HashMap<String, usize>>> = OnceLock::new();
    ACTIVE.get_or_init(Default::default)
}

pub struct Busy(String);

impl Drop for Busy {
    fn drop(&mut self) {
        let mut map = lock(active());
        if let Some(n) = map.get_mut(&self.0) {
            *n -= 1;
            if *n == 0 {
                map.remove(&self.0);
            }
        }
    }
}

pub fn busy(session: &str) -> Busy {
    *lock(active()).entry(session.to_string()).or_default() += 1;
    Busy(session.to_string())
}

pub fn is_busy(session: &str) -> bool {
    lock(active()).contains_key(session)
}

pub fn busy_url(url: &str) -> bool {
    let mut parts = url.split('/');
    while let Some(part) = parts.next() {
        if part == "s" {
            return parts.next().map(is_busy).unwrap_or(false);
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test(flavor = "multi_thread")]
    async fn a_request_waits_for_the_person_remembers_this_chat_and_ends_with_the_turn() {
        use tauri::Listener;
        let app = tauri::test::mock_builder().plugin(tauri_plugin_notification::init()).build(tauri::test::mock_context(tauri::test::noop_assets())).unwrap();
        let approvals = std::sync::Arc::new(Approvals::default());
        let seen = std::sync::Arc::new(Mutex::new(Vec::<String>::new()));
        let asked = std::sync::Arc::new(tokio::sync::Notify::new());
        {
            let approvals = std::sync::Arc::clone(&approvals);
            let seen = std::sync::Arc::clone(&seen);
            let asked = std::sync::Arc::clone(&asked);
            app.listen_any(EVENT, move |event| {
                let request: serde_json::Value = serde_json::from_str(event.payload()).unwrap();
                seen.lock().unwrap().push(request["status"].as_str().unwrap_or("").to_string());
                if request["status"] == "pending" && request["detail"] == "/etc/hosts" {
                    asked.notify_one();
                }
                if request["status"] == "pending" && request["detail"] == "ls" {
                    approvals.decide(request["id"].as_str().unwrap(), if request["scope"] == "screen" { Choice::Deny } else { Choice::Session });
                }
            });
        }
        let session = "s".repeat(32);
        let handle = app.handle();
        assert_eq!(approvals.ask(Some(handle), Asking { session: &session, scope: Scope::Shell, tool: "shell_run", detail: "ls", cwd: None, agent: None, suggestion: None, remote: false, job: None }, None).await, Outcome::Allowed);
        assert!(approvals.granted(&session, Scope::Shell), "always allow in this chat is remembered");
        assert_eq!(approvals.ask(Some(handle), Asking { session: &session, scope: Scope::Shell, tool: "shell_run", detail: "rm x", cwd: None, agent: None, suggestion: None, remote: false, job: None }, None).await, Outcome::Allowed, "a granted chat doesn't ask again");
        assert_eq!(approvals.ask(Some(handle), Asking { session: &session, scope: Scope::Screen, tool: "computer", detail: "ls", cwd: None, agent: None, suggestion: None, remote: false, job: None }, None).await, Outcome::Denied);
        let cancel = CancellationToken::new();
        let waiting = {
            let approvals = std::sync::Arc::clone(&approvals);
            let cancel = cancel.clone();
            let handle = handle.clone();
            let session = session.clone();
            tokio::spawn(async move { approvals.ask(Some(&handle), Asking { session: &session, scope: Scope::Write, tool: "file_create", detail: "/etc/hosts", cwd: None, agent: None, suggestion: None, remote: false, job: None }, Some(cancel)).await })
        };
        asked.notified().await;
        assert_eq!(approvals.pending().len(), 1);
        cancel.cancel();
        assert_eq!(waiting.await.unwrap(), Outcome::Cancelled, "stopping the turn ends the wait");
        assert!(approvals.pending().is_empty());
        approvals.forget(&session);
        assert!(!approvals.granted(&session, Scope::Shell));
        assert_eq!(approvals.ask::<tauri::test::MockRuntime>(None, Asking { session: &session, scope: Scope::Shell, tool: "shell_run", detail: "ls", cwd: None, agent: None, suggestion: None, remote: false, job: None }, None).await, Outcome::Denied, "without a window nobody can allow it");
        assert!(seen.lock().unwrap().iter().filter(|s| *s == "pending").count() >= 3);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_denial_ends_every_later_call_of_its_turn_that_would_ask_without_asking_again() {
        use crate::tools::running::{agent_scope, chat_scope, Run};
        use tauri::Listener;
        let app = tauri::test::mock_builder().plugin(tauri_plugin_notification::init()).build(tauri::test::mock_context(tauri::test::noop_assets())).unwrap();
        let approvals = std::sync::Arc::new(Approvals::default());
        let asked = std::sync::Arc::new(Mutex::new(Vec::<String>::new()));
        {
            let approvals = std::sync::Arc::clone(&approvals);
            let asked = std::sync::Arc::clone(&asked);
            app.listen_any(EVENT, move |event| {
                let request: serde_json::Value = serde_json::from_str(event.payload()).unwrap();
                if request["status"] == "pending" {
                    asked.lock().unwrap().push(request["detail"].as_str().unwrap_or("").to_string());
                    let choice = if request["detail"] == "git status" { Choice::Session } else { Choice::Deny };
                    approvals.decide(request["id"].as_str().unwrap(), choice);
                }
            });
        }
        let session = "h".repeat(32);
        let handle = app.handle();
        let turn = chat_scope(&session);
        let helper = agent_scope(&session, "yardimci");
        let asking = |scope: Scope, detail: &'static str, job: &str| Asking { session: &session, scope, tool: "shell_run", detail, cwd: None, agent: None, suggestion: None, remote: false, job: Some(job.to_string()) };
        let first = Run::new("profil-held", turn.clone(), CancellationToken::new());
        let side = Run::new("profil-held", helper.clone(), CancellationToken::new());
        assert_eq!(approvals.ask(Some(handle), asking(Scope::Shell, "git status", &turn), None).await, Outcome::Allowed);
        assert_eq!(approvals.ask(Some(handle), asking(Scope::Write, "/etc/hosts", &turn), None).await, Outcome::Denied);
        assert_eq!(approvals.ask(Some(handle), asking(Scope::Write, "/etc/hosts.new", &turn), None).await, Outcome::Held, "another way to the same end is not asked about again in this turn");
        assert_eq!(approvals.ask(Some(handle), asking(Scope::Pay, "deniz", &turn), None).await, Outcome::Held, "nor is anything else that would wait for the person");
        assert_eq!(approvals.ask(Some(handle), asking(Scope::Shell, "rm x", &turn), None).await, Outcome::Allowed, "what the person already allowed in this chat still runs");
        assert_eq!(approvals.ask(Some(handle), asking(Scope::Write, "/etc/hosts", &helper), None).await, Outcome::Denied, "another run of the same chat still asks");
        drop((first, side));
        let next = Run::new("profil-held", turn.clone(), CancellationToken::new());
        assert_eq!(approvals.ask(Some(handle), asking(Scope::Write, "/etc/hosts", &turn), None).await, Outcome::Denied, "the next turn asks again");
        assert_eq!(*asked.lock().unwrap(), ["git status", "/etc/hosts", "/etc/hosts", "/etc/hosts"]);
        assert!(approvals.pending().is_empty());
        drop(next);
    }

    #[test]
    fn a_turn_with_a_tool_in_flight_is_not_idle() {
        let session = "a".repeat(32);
        let url = format!("http://127.0.0.1:1/secret/s/{session}/mcp");
        assert!(!busy_url(&url));
        let guard = busy(&session);
        assert!(busy_url(&url));
        drop(guard);
        assert!(!busy_url(&url));
    }
}
