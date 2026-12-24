use std::sync::atomic::{AtomicI64, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use engram_world_server::app::App;
use engram_world_server::waiting::WaitingApproval;

pub const POLL: Duration = Duration::from_secs(4);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Permission {
    Granted,
    Denied,
    Default,
    Unknown,
}

impl Permission {
    pub fn name(self) -> &'static str {
        match self {
            Permission::Granted => "granted",
            Permission::Denied => "denied",
            Permission::Default => "default",
            Permission::Unknown => "unknown",
        }
    }

    pub fn from_status(status: isize) -> Permission {
        match status {
            0 => Permission::Default,
            1 => Permission::Denied,
            2..=4 => Permission::Granted,
            _ => Permission::Unknown,
        }
    }

    pub fn may_send(self) -> bool {
        !matches!(self, Permission::Denied)
    }
}

#[cfg(target_os = "macos")]
mod mac {
    use std::ptr::NonNull;
    use std::sync::mpsc;
    use std::time::Duration;

    use block2::RcBlock;
    use objc2::runtime::Bool;
    use objc2_foundation::{NSBundle, NSError};
    use objc2_user_notifications::{UNAuthorizationOptions, UNNotificationSettings, UNUserNotificationCenter};

    const WAIT: Duration = Duration::from_secs(3);

    pub fn bundled() -> bool {
        NSBundle::mainBundle().bundleIdentifier().is_some()
    }

    pub fn status() -> Option<isize> {
        if !bundled() {
            return None;
        }
        let (tx, rx) = mpsc::channel();
        let block = RcBlock::new(move |settings: NonNull<UNNotificationSettings>| {
            let _ = tx.send(unsafe { settings.as_ref() }.authorizationStatus().0);
        });
        UNUserNotificationCenter::currentNotificationCenter().getNotificationSettingsWithCompletionHandler(&block);
        rx.recv_timeout(WAIT).ok()
    }

    pub fn request() -> Option<bool> {
        if !bundled() {
            return None;
        }
        let (tx, rx) = mpsc::channel();
        let block = RcBlock::new(move |granted: Bool, _error: *mut NSError| {
            let _ = tx.send(granted.as_bool());
        });
        UNUserNotificationCenter::currentNotificationCenter()
            .requestAuthorizationWithOptions_completionHandler(UNAuthorizationOptions::Alert | UNAuthorizationOptions::Sound, &block);
        rx.recv_timeout(Duration::from_secs(120)).ok()
    }
}

pub fn permission() -> Permission {
    #[cfg(target_os = "macos")]
    return mac::status().map(Permission::from_status).unwrap_or(Permission::Unknown);
    #[cfg(target_os = "linux")]
    return if notify_rust::get_server_information().is_ok() {
        Permission::Granted
    } else {
        Permission::Unknown
    };
    #[cfg(not(any(target_os = "macos", target_os = "linux")))]
    Permission::Granted
}

pub fn windows_permission(all_toasts: Option<u32>, this_app: Option<u32>) -> Permission {
    if all_toasts == Some(0) || this_app == Some(0) {
        Permission::Denied
    } else {
        Permission::Granted
    }
}

#[cfg(windows)]
pub mod win {
    const PUSH: &str = r"Software\Microsoft\Windows\CurrentVersion\PushNotifications";
    const SETTINGS: &str = r"Software\Microsoft\Windows\CurrentVersion\Notifications\Settings";

    pub fn toasts() -> Option<u32> {
        windows_registry::CURRENT_USER.open(PUSH).ok()?.get_u32("ToastEnabled").ok()
    }

    pub fn app(id: &str) -> Option<u32> {
        windows_registry::CURRENT_USER.open(format!(r"{SETTINGS}\{id}")).ok()?.get_u32("Enabled").ok()
    }
}

pub fn request() -> Permission {
    #[cfg(target_os = "macos")]
    if permission() == Permission::Default {
        let _ = mac::request();
    }
    permission()
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Notice {
    pub conversation: i64,
    pub world: i64,
    pub role: String,
    pub origin: Option<String>,
    pub title: Option<String>,
    pub text: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Wrote,
    Trigger,
    Robots,
    Approval,
}

pub fn kind_of(role: &str, origin: Option<&str>) -> Kind {
    match (role, origin) {
        ("robots", _) => Kind::Robots,
        (_, Some("trigger")) => Kind::Trigger,
        _ => Kind::Wrote,
    }
}

pub fn allowed(kind: Kind, alerts: &engram_world_server::prefs::Alerts) -> bool {
    match kind {
        Kind::Wrote => alerts.proactive,
        Kind::Trigger => alerts.triggers,
        Kind::Robots => alerts.robots,
        Kind::Approval => alerts.waiting,
    }
}

#[derive(Default)]
pub struct Watch {
    last: AtomicI64,
    world: Mutex<Option<i64>>,
    asked: Mutex<std::collections::HashSet<String>>,
}

pub fn approval_key(a: &WaitingApproval) -> String {
    format!("{}/{}", a.job_id, a.call_id.as_deref().unwrap_or(&a.tool))
}

impl Watch {
    pub fn set_world(&self, world: Option<i64>) {
        *self.world.lock().unwrap_or_else(|e| e.into_inner()) = world;
    }

    pub fn world(&self) -> Option<i64> {
        *self.world.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn start(&self, app: &App) {
        let top = app
            .db()
            .query_row("SELECT COALESCE(MAX(id), 0) FROM messages", [], |r| r.get::<_, i64>(0))
            .unwrap_or(0);
        self.last.store(top, Ordering::SeqCst);
    }

    pub fn approvals(&self, app: &App, resting: bool) -> Vec<WaitingApproval> {
        let Some(world) = self.world() else { return Vec::new() };
        let now = app.waiting_approvals(world);
        let mut asked = self.asked.lock().unwrap_or_else(|e| e.into_inner());
        let fresh: Vec<WaitingApproval> = now.iter().filter(|a| !asked.contains(&approval_key(a))).cloned().collect();
        *asked = now.iter().map(approval_key).collect();
        if resting {
            fresh
        } else {
            Vec::new()
        }
    }

    pub fn take(&self, app: &App, resting: bool) -> Vec<Notice> {
        let last = self.last.load(Ordering::SeqCst);
        let found: Vec<(i64, Notice)> = {
            let db = app.db();
            let Ok(mut stmt) = db.prepare(
                "SELECT m.id, m.conversation_id, c.world_id, m.role, m.origin, (SELECT j.title FROM jobs j WHERE j.id = m.job_id), m.text \
                 FROM messages m JOIN conversations c ON c.id = m.conversation_id \
                 WHERE m.id > ?1 AND m.status = 'done' AND ((m.role = 'agent' AND m.origin IS NOT NULL) OR m.role = 'robots') AND c.deleted_at IS NULL ORDER BY m.id LIMIT 50",
            ) else {
                return Vec::new();
            };
            let rows = stmt.query_map([last], |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    Notice {
                        conversation: r.get(1)?,
                        world: r.get(2)?,
                        role: r.get(3)?,
                        origin: r.get(4)?,
                        title: r.get(5)?,
                        text: r.get(6)?,
                    },
                ))
            });
            match rows {
                Ok(rows) => rows.filter_map(Result::ok).collect(),
                Err(_) => Vec::new(),
            }
        };
        if let Some((top, _)) = found.last() {
            self.last.fetch_max(*top, Ordering::SeqCst);
        }
        if !resting {
            return Vec::new();
        }
        let world = self.world();
        found.into_iter().map(|(_, n)| n).filter(|n| Some(n.world) == world).collect()
    }
}
