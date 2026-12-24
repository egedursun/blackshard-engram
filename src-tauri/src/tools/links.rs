use std::collections::HashMap;
use std::sync::{Arc, MutexGuard};
use std::time::{Duration, Instant};

use tokio::sync::watch;

use super::registry::{self, ServerEntry, Transport};
use super::remote::{self, Remote};
use super::{Hub, Live, State, RETRY_AFTER};
use crate::user_data::UserData;

#[derive(Clone)]
pub enum Readiness {
    Off,
    Linking,
    Retrying,
    Linked(Arc<Remote>),
    Down(Down),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Down {
    Server,
    Stopped,
}

impl Readiness {
    pub fn pending(&self) -> bool {
        matches!(self, Readiness::Linking | Readiness::Retrying)
    }
}

impl std::fmt::Debug for Readiness {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Readiness::Off => write!(f, "Off"),
            Readiness::Linking => write!(f, "Linking"),
            Readiness::Retrying => write!(f, "Retrying"),
            Readiness::Linked(link) => write!(f, "Linked({:?}, alive {})", link.protocol(), link.alive()),
            Readiness::Down(why) => write!(f, "Down({why:?})"),
        }
    }
}

pub(super) struct Slot {
    epoch: u64,
    ready: watch::Sender<Readiness>,
    relinking: bool,
    again: bool,
}

impl Default for Slot {
    fn default() -> Self {
        Self { epoch: 0, ready: watch::channel(Readiness::Off).0, relinking: false, again: false }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(super) enum Tried {
    Done,
    Failed,
}

enum Link {
    Made,
    Failed,
    Stale,
}

pub(super) struct Book<'a> {
    hub: &'a Hub,
    all: Option<MutexGuard<'a, HashMap<String, Slot>>>,
    gone: Vec<Readiness>,
    mains: Vec<Arc<Remote>>,
    auths: Vec<remote::AuthSlot>,
    live: bool,
    shown: bool,
}

impl Drop for Book<'_> {
    fn drop(&mut self) {
        drop(self.all.take());
        drop(std::mem::take(&mut self.gone));
        drop(std::mem::take(&mut self.mains));
        drop(std::mem::take(&mut self.auths));
        if self.live {
            self.hub.0.live_changed.notify_waiters();
        }
        if self.live || self.shown {
            self.hub.changed();
        }
    }
}

impl Book<'_> {
    fn map(&mut self) -> &mut HashMap<String, Slot> {
        self.all.as_mut().expect("the book is open")
    }

    fn slot(&mut self, id: &str) -> &mut Slot {
        self.map().entry(id.to_string()).or_default()
    }

    pub(super) fn state(&self, id: &str) -> Readiness {
        self.all.as_ref().and_then(|all| all.get(id)).map(|s| s.ready.borrow().clone()).unwrap_or(Readiness::Off)
    }

    pub(super) fn epoch(&self, id: &str) -> u64 {
        self.all.as_ref().and_then(|all| all.get(id)).map(|s| s.epoch).unwrap_or(0)
    }

    pub(super) fn set(&mut self, id: &str, next: Readiness) {
        let old = self.slot(id).ready.send_replace(next);
        self.gone.push(old);
        self.shown = true;
    }

    fn touch(&mut self, id: &str) {
        self.slot(id).ready.send_modify(|_| {});
        self.shown = true;
    }

    pub(super) fn bump(&mut self, id: &str) -> u64 {
        let slot = self.slot(id);
        slot.epoch += 1;
        slot.epoch
    }

    pub(super) fn take_main(&mut self, id: &str) {
        if let Some(main) = crate::state::lock(&self.hub.0.remotes).remove(id) {
            self.mains.push(main);
        }
    }

    pub(super) fn put_main(&mut self, id: &str, main: Arc<Remote>) {
        if let Some(old) = crate::state::lock(&self.hub.0.remotes).insert(id.to_string(), main) {
            self.mains.push(old);
        }
    }

    pub(super) fn take_auth(&mut self, id: &str) {
        if let Some(auth) = crate::state::lock(&self.hub.0.auths).remove(id) {
            self.auths.push(auth);
        }
    }

    pub(super) fn forget(&mut self, id: &str, ready: Readiness) {
        self.bump(id);
        self.take_main(id);
        self.take_auth(id);
        self.set(id, ready);
    }

    pub(super) fn held(&self, id: &str) -> Readiness {
        match self.state(id) {
            Readiness::Off => Readiness::Off,
            _ => Readiness::Down(Down::Server),
        }
    }

    pub(super) fn remove_live(&mut self, id: &str) {
        crate::state::lock(&self.hub.0.live).remove(id);
        self.live = true;
    }

    pub(super) fn put_live(&mut self, id: &str, live: Live) {
        let state = live.state;
        crate::state::lock(&self.hub.0.live).insert(id.to_string(), live);
        self.live = true;
        if matches!(state, State::Ready | State::Connecting) {
            return;
        }
        match self.state(id) {
            Readiness::Off => {}
            Readiness::Linked(link) if !link.is_command() && link.alive() && state != State::Authorizing => {}
            Readiness::Down(Down::Server) => {}
            _ => self.set(id, Readiness::Down(Down::Server)),
        }
    }

    pub(super) fn connecting(&mut self, data: &UserData, entry: &ServerEntry) -> Option<u64> {
        let fresh = registry::find(data, &entry.id).ok().filter(|e| e.enabled && !e.builtin() && e.transport == entry.transport)?;
        self.put_live(&entry.id, Live::new(State::Connecting));
        let command = !matches!(fresh.transport, Transport::Http { .. });
        match self.state(&entry.id) {
            _ if !fresh.hook => self.set(&entry.id, Readiness::Off),
            Readiness::Linked(link) if !command && link.alive() => {}
            _ => self.set(&entry.id, Readiness::Linking),
        }
        Some(self.epoch(&entry.id))
    }

    fn lose_main(&mut self, id: &str, dead: &Arc<Remote>) {
        let current = self.hub.remote(id).is_some_and(|r| Arc::ptr_eq(&r, dead));
        if !current {
            if matches!(self.state(id), Readiness::Linked(link) if Arc::ptr_eq(&link, dead)) {
                let next = if self.hub.live(id).state == State::Connecting { Readiness::Linking } else { Readiness::Down(Down::Server) };
                self.set(id, next);
            }
            return;
        }
        self.take_main(id);
        if self.hub.live(id).state == State::Connecting {
            if matches!(self.state(id), Readiness::Linked(link) if Arc::ptr_eq(&link, dead)) {
                self.set(id, Readiness::Linking);
            }
            return;
        }
        self.put_live(id, Live { state: State::Error, error: Some(crate::t!("core.tools.reconnecting")), tools: Vec::new(), at: Instant::now().checked_sub(RETRY_AFTER).unwrap_or_else(Instant::now) });
    }
}

#[cfg(test)]
pub struct Gate {
    hit: std::sync::atomic::AtomicBool,
    reached: tokio::sync::Notify,
    open: tokio::sync::Semaphore,
}

#[cfg(test)]
impl Gate {
    pub async fn reached(&self) {
        loop {
            let notified = self.reached.notified();
            tokio::pin!(notified);
            notified.as_mut().enable();
            if self.hit.load(std::sync::atomic::Ordering::SeqCst) {
                return;
            }
            notified.await;
        }
    }

    pub fn open(&self) {
        self.open.add_permits(1);
    }
}

#[cfg(test)]
pub const CONNECT_INSERT: &str = "connect-insert";
#[cfg(test)]
pub const CONNECT_READY: &str = "connect-ready";
#[cfg(test)]
pub const LINK_INSERT: &str = "link-insert";
#[cfg(test)]
pub const LINK_AUTH: &str = "link-auth";

impl Hub {
    pub(super) fn book(&self) -> Book<'_> {
        Book { hub: self, all: Some(crate::state::lock(&self.0.hooks)), gone: Vec::new(), mains: Vec::new(), auths: Vec::new(), live: false, shown: false }
    }

    pub(crate) fn readiness(&self, id: &str) -> Readiness {
        crate::state::lock(&self.0.hooks).get(id).map(|s| s.ready.borrow().clone()).unwrap_or(Readiness::Off)
    }

    pub(crate) fn hook_link(&self, id: &str) -> Option<Arc<Remote>> {
        match self.readiness(id) {
            Readiness::Linked(link) => Some(link),
            _ => None,
        }
    }

    pub(crate) fn watch_ready(&self, id: &str) -> watch::Receiver<Readiness> {
        crate::state::lock(&self.0.hooks).entry(id.to_string()).or_default().ready.subscribe()
    }

    pub(super) fn epoch(&self, id: &str) -> u64 {
        crate::state::lock(&self.0.hooks).get(id).map(|s| s.epoch).unwrap_or(0)
    }

    pub(super) fn auth_slot(&self, id: &str, epoch: u64) -> Option<remote::AuthSlot> {
        let book = self.book();
        if book.epoch(id) != epoch {
            return None;
        }
        Some(Arc::clone(crate::state::lock(&self.0.auths).entry(id.to_string()).or_default()))
    }

    #[cfg(test)]
    pub(crate) fn gate(&self, point: &'static str, id: &str) -> Arc<Gate> {
        let gate = Arc::new(Gate { hit: Default::default(), reached: Default::default(), open: tokio::sync::Semaphore::new(0) });
        crate::state::lock(&self.0.gates).insert((point, id.to_string()), Arc::clone(&gate));
        gate
    }

    #[cfg(test)]
    pub(super) async fn pause(&self, point: &'static str, id: &str) {
        let gate = crate::state::lock(&self.0.gates).remove(&(point, id.to_string()));
        if let Some(gate) = gate {
            gate.hit.store(true, std::sync::atomic::Ordering::SeqCst);
            gate.reached.notify_waiters();
            let _ = gate.open.acquire().await.map(|p| p.forget());
        }
    }

    #[cfg(test)]
    pub(crate) fn relinking(&self, id: &str) -> bool {
        crate::state::lock(&self.0.hooks).get(id).is_some_and(|s| s.relinking)
    }

    pub(crate) fn rebuild(&self, id: &str, broken: &Arc<Remote>) {
        let relink = {
            let mut book = self.book();
            let Readiness::Linked(link) = book.state(id) else { return };
            if !Arc::ptr_eq(&link, broken) {
                return;
            }
            if broken.is_command() {
                if !broken.alive() {
                    book.lose_main(id, broken);
                }
                false
            } else {
                book.set(id, Readiness::Linking);
                true
            }
        };
        if relink {
            self.relink(id);
        }
    }

    pub(super) fn main_lost(&self, id: &str, dead: &Arc<Remote>) {
        self.book().lose_main(id, dead);
    }

    pub(crate) fn relink(&self, id: &str) {
        {
            let mut book = self.book();
            let slot = book.slot(id);
            if slot.relinking {
                slot.again = true;
                return;
            }
            slot.relinking = true;
        }
        let (hub, id) = (self.clone(), id.to_string());
        tauri::async_runtime::spawn(async move {
            let most = Duration::from_millis(crate::rules::LOCAL.hook_retry_max_ms as u64);
            loop {
                let deadline = Instant::now() + hub.relink_window();
                let mut wait = Duration::from_millis(crate::rules::LOCAL.hook_retry_first_ms as u64);
                loop {
                    if hub.try_link(&id).await == Tried::Done {
                        break;
                    }
                    if Instant::now() + wait > deadline {
                        hub.gave_up(&id);
                        break;
                    }
                    tokio::time::sleep(wait).await;
                    wait = (wait * 2).min(most);
                }
                let again = {
                    let mut book = hub.book();
                    let slot = book.slot(&id);
                    let again = slot.again;
                    slot.again = false;
                    slot.relinking = again;
                    again
                };
                if !again {
                    break;
                }
            }
        });
    }

    pub(super) fn link_once(&self, data: &Arc<UserData>, entry: &ServerEntry) {
        let epoch = {
            let mut book = self.book();
            if !matches!(book.state(&entry.id), Readiness::Down(Down::Stopped)) || !self.remote(&entry.id).is_some_and(|r| r.alive()) {
                return;
            }
            book.set(&entry.id, Readiness::Linking);
            book.epoch(&entry.id)
        };
        let deadline = tokio::time::Instant::now() + super::hook::job_start_time();
        let (hub, data, entry) = (self.clone(), Arc::clone(data), entry.clone());
        tauri::async_runtime::spawn(async move {
            let tried = tokio::time::timeout_at(deadline, hub.link_hooks(&data, &entry, epoch)).await;
            if !matches!(tried, Ok(Link::Made)) {
                let mut book = hub.book();
                if book.epoch(&entry.id) == epoch && matches!(book.state(&entry.id), Readiness::Linking) {
                    book.set(&entry.id, Readiness::Down(Down::Stopped));
                }
            }
        });
    }

    fn gave_up(&self, id: &str) {
        let mut book = self.book();
        if matches!(book.state(id), Readiness::Retrying) {
            book.set(id, Readiness::Down(Down::Stopped));
        }
    }

    pub(super) async fn try_link(&self, id: &str) -> Tried {
        let Some(data) = self.bound() else { return Tried::Done };
        if self.closed(&data.profile_id) {
            return Tried::Done;
        }
        let epoch = self.epoch(id);
        let Some(entry) = registry::find(&data, id).ok().filter(|e| e.enabled && e.hook && !e.builtin()) else { return Tried::Done };
        {
            let mut book = self.book();
            if book.epoch(id) != epoch {
                return Tried::Done;
            }
            match book.state(id) {
                Readiness::Off => return Tried::Done,
                Readiness::Linked(link) if link.alive() => return Tried::Done,
                _ => {}
            }
            let live = self.live(id).state;
            if matches!(live, State::Authorizing | State::Auth) {
                book.set(id, Readiness::Down(Down::Server));
                return Tried::Done;
            }
            if !matches!(entry.transport, Transport::Http { .. }) && !self.remote(id).is_some_and(|r| r.alive()) {
                if live != State::Connecting {
                    book.set(id, Readiness::Down(Down::Server));
                }
                return Tried::Done;
            }
        }
        match self.link_hooks(&data, &entry, epoch).await {
            Link::Made | Link::Stale => Tried::Done,
            Link::Failed => {
                let mut book = self.book();
                let open = match book.state(id) {
                    Readiness::Off => false,
                    Readiness::Linked(link) => !link.alive(),
                    _ => true,
                };
                if book.epoch(id) != epoch || !open {
                    return Tried::Done;
                }
                book.set(id, Readiness::Retrying);
                Tried::Failed
            }
        }
    }

    async fn link_hooks(&self, data: &Arc<UserData>, entry: &ServerEntry, epoch: u64) -> Link {
        let link = match &entry.transport {
            Transport::Http { url } => {
                if remote::refused(url).await {
                    return Link::Failed;
                }
                let Ok(secrets) = registry::secrets(data, &entry.id) else { return Link::Failed };
                #[cfg(test)]
                self.pause(LINK_AUTH, &entry.id).await;
                let Some(slot) = self.auth_slot(&entry.id, epoch) else { return Link::Stale };
                match remote::connect_hooks(entry, &secrets, Some(Arc::clone(data)), &Self::log_path(data, &entry.id), Some(slot)).await {
                    Ok(link) => Arc::new(link),
                    Err(_) => return Link::Failed,
                }
            }
            _ => match self.remote(&entry.id).filter(|r| r.alive()) {
                Some(main) => main,
                None => return Link::Stale,
            },
        };
        if !link.check_protocol().await {
            return Link::Failed;
        }
        #[cfg(test)]
        self.pause(LINK_INSERT, &entry.id).await;
        let mut book = self.book();
        if book.epoch(&entry.id) != epoch || matches!(book.state(&entry.id), Readiness::Off) {
            return Link::Stale;
        }
        if link.is_command() && !self.remote(&entry.id).is_some_and(|r| Arc::ptr_eq(&r, &link)) {
            return Link::Stale;
        }
        book.set(&entry.id, Readiness::Linked(link));
        Link::Made
    }

    pub(super) fn recheck(&self, id: &str) {
        let Some(link) = self.hook_link(id) else { return };
        let epoch = self.epoch(id);
        let (hub, id) = (self.clone(), id.to_string());
        tauri::async_runtime::spawn(async move {
            let deadline = Instant::now() + hub.relink_window();
            let most = Duration::from_millis(crate::rules::LOCAL.hook_retry_max_ms as u64);
            let mut wait = Duration::from_millis(crate::rules::LOCAL.hook_retry_first_ms as u64);
            loop {
                if hub.epoch(&id) != epoch || !hub.hook_link(&id).is_some_and(|l| Arc::ptr_eq(&l, &link)) {
                    return;
                }
                if link.check_protocol().await || Instant::now() + wait > deadline {
                    break;
                }
                tokio::time::sleep(wait).await;
                wait = (wait * 2).min(most);
            }
            let mut book = hub.book();
            if book.epoch(&id) == epoch && matches!(book.state(&id), Readiness::Linked(l) if Arc::ptr_eq(&l, &link)) {
                book.touch(&id);
            }
        });
    }

    pub(super) fn hook_issue(&self, entry: &ServerEntry) -> Option<String> {
        if !entry.hook || !entry.enabled || entry.builtin() {
            return None;
        }
        let ready = self.readiness(&entry.id);
        if matches!(ready, Readiness::Down(Down::Server)) {
            return Some(crate::t!("core.tools.hook.server_down"));
        }
        self.remote(&entry.id)?;
        match ready {
            Readiness::Linked(link) => super::hook::protocol_issue(Some(&link)),
            Readiness::Retrying => Some(crate::t!("core.tools.hook.link_down")),
            Readiness::Down(Down::Stopped) => Some(crate::t!("core.tools.hook.link_stopped")),
            _ => None,
        }
    }

    pub(super) fn hook_connecting(&self, entry: &ServerEntry) -> bool {
        entry.hook && entry.enabled && !entry.builtin() && matches!(self.readiness(&entry.id), Readiness::Linking)
    }

    pub(super) fn hook_linked(&self, entry: &ServerEntry) -> bool {
        if !entry.hook || !entry.enabled || entry.builtin() || self.remote(&entry.id).is_none() {
            return false;
        }
        matches!(self.readiness(&entry.id), Readiness::Linked(link) if link.alive() && link.protocol() == Some(super::hook::PROTOCOL))
    }

    pub(super) fn clear_links(&self, profile: Option<&str>) -> Vec<(String, Arc<Remote>)> {
        let mut book = self.book();
        let ids: Vec<String> = book.map().keys().cloned().collect();
        let mut links = Vec::new();
        for id in &ids {
            if let Readiness::Linked(link) = book.state(id) {
                links.push((id.clone(), link));
            }
        }
        if let Some(profile) = profile {
            super::hook::keep_retired(profile, &links);
        }
        for id in ids {
            book.bump(&id);
            book.set(&id, Readiness::Off);
            book.slot(&id).again = false;
        }
        book.shown = false;
        links
    }
}
