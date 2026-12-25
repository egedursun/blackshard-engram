use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};

use tokio_util::sync::CancellationToken;

use crate::agent::Caller;

struct Entry {
    id: u64,
    profile: String,
    token: CancellationToken,
    lease: Option<std::sync::Arc<crate::serve::slots::Lease>>,
    quiet: bool,
    held: bool,
}

fn all() -> &'static Mutex<HashMap<String, Entry>> {
    static ALL: OnceLock<Mutex<HashMap<String, Entry>>> = OnceLock::new();
    ALL.get_or_init(Default::default)
}

fn next() -> u64 {
    static NEXT: AtomicU64 = AtomicU64::new(1);
    NEXT.fetch_add(1, Ordering::SeqCst)
}

pub fn chat_scope(session: &str) -> String {
    format!("chat:{session}")
}

pub fn agent_scope(session: &str, lane: &str) -> String {
    format!("agent:{session}:{lane}")
}

pub fn wake_scope(session: &str) -> String {
    agent_scope(session, crate::agent::conversation::REACH_LANE)
}

pub struct Run {
    scope: String,
    id: u64,
    token: CancellationToken,
}

impl Run {
    pub fn new(profile: &str, scope: String, token: CancellationToken) -> Run {
        let id = next();
        crate::state::lock(all()).insert(scope.clone(), Entry { id, profile: profile.to_string(), token: token.clone(), lease: None, quiet: false, held: false });
        Run { scope, id, token }
    }

    pub fn token(&self) -> CancellationToken {
        self.token.clone()
    }
}

impl Drop for Run {
    fn drop(&mut self) {
        self.token.cancel();
        let mut all = crate::state::lock(all());
        if all.get(&self.scope).is_some_and(|e| e.id == self.id) {
            all.remove(&self.scope);
        }
    }
}

pub fn scope_of(caller: &Caller) -> Option<String> {
    match caller {
        Caller::Chat(session) => Some(chat_scope(session)),
        Caller::Agent(session, lane) => Some(agent_scope(session, lane)),
        Caller::Api(cell) | Caller::Mcp(cell) => cell.job(),
    }
}

pub fn set_lease(scope: &str, lease: Option<std::sync::Arc<crate::serve::slots::Lease>>) {
    if let Some(entry) = crate::state::lock(all()).get_mut(scope) {
        entry.lease = lease;
    }
}

pub fn set_quiet(scope: &str) {
    if let Some(entry) = crate::state::lock(all()).get_mut(scope) {
        entry.quiet = true;
    }
}

pub fn is_quiet(scope: &str) -> bool {
    crate::state::lock(all()).get(scope).is_some_and(|e| e.quiet)
}

pub fn hold(scope: &str) {
    if let Some(entry) = crate::state::lock(all()).get_mut(scope) {
        entry.held = true;
    }
}

pub fn is_held(scope: &str) -> bool {
    crate::state::lock(all()).get(scope).is_some_and(|e| e.held)
}

pub fn quiet_caller(caller: &Caller) -> bool {
    matches!(caller, Caller::Mcp(_)) || scope_of(caller).is_some_and(|s| is_quiet(&s))
}

pub fn lease(scope: &str) -> Option<std::sync::Arc<crate::serve::slots::Lease>> {
    crate::state::lock(all()).get(scope).and_then(|e| e.lease.clone())
}

pub fn token(scope: &str) -> Option<CancellationToken> {
    crate::state::lock(all()).get(scope).map(|e| e.token.clone())
}

pub fn token_for(caller: &Caller) -> CancellationToken {
    scope_of(caller).and_then(|s| token(&s)).or_else(|| caller.stop_token()).unwrap_or_default()
}

#[cfg(test)]
pub fn is_running(scope: &str) -> bool {
    crate::state::lock(all()).contains_key(scope)
}

pub fn cancel(scope: &str) -> bool {
    match crate::state::lock(all()).get(scope) {
        Some(e) => {
            e.token.cancel();
            true
        }
        None => false,
    }
}

pub fn cancel_profile(profile: &str) {
    for entry in crate::state::lock(all()).values().filter(|e| e.profile == profile) {
        entry.token.cancel();
    }
}

pub fn cancel_all() {
    for entry in crate::state::lock(all()).values() {
        entry.token.cancel();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_run_is_found_by_its_scope_stopped_with_its_profile_and_cancelled_when_it_ends() {
        let (a, b) = ("a".repeat(32), "b".repeat(32));
        let chat = Run::new("profil-1", chat_scope(&a), CancellationToken::new());
        let wake = Run::new("profil-1", wake_scope(&a), CancellationToken::new());
        let other = Run::new("profil-2", chat_scope(&b), CancellationToken::new());
        assert!(!token_for(&Caller::Chat(a.clone())).is_cancelled() && is_running(&wake_scope(&a)));
        assert!(cancel(&chat_scope(&a)));
        assert!(chat.token().is_cancelled() && !wake.token().is_cancelled(), "stopping the person's turn leaves the wake-up running");
        cancel_profile("profil-1");
        assert!(wake.token().is_cancelled() && !other.token().is_cancelled(), "closing a profile stops only its own runs");
        let kept = other.token();
        drop(other);
        assert!(kept.is_cancelled() && !is_running(&chat_scope(&b)), "a run that ends cancels its token and leaves the registry");
        assert!(!token_for(&Caller::Chat(b.clone())).is_cancelled(), "a caller with no run gets a token nothing cancels");
        let first = Run::new("profil-3", chat_scope(&b), CancellationToken::new());
        let second = Run::new("profil-3", chat_scope(&b), CancellationToken::new());
        drop(first);
        assert!(is_running(&chat_scope(&b)), "an older run ending never removes a newer one");
        drop(second);
        drop((chat, wake));
    }
}
