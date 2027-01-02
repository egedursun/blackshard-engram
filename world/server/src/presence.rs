//! The person's own body in the world (DUNYAYA-GIRIS.md): where the screen says it stands, since when, which item
//! it is at and what it does there (the engram never takes that item: body.rs `owner_holds`). Kept in memory only,
//! one per world: it is gone when the person leaves ("Çık"), when the screen that brought it in closes, or when no
//! report came for a while.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use crate::app::{lock, App};
use crate::db::now_ms;
use crate::log::Field;
use crate::protocol::Point;

/// A presence with no report for this long is gone (the screen beats every few seconds while in).
pub const STALE_MS: i64 = 90_000;
/// The longest item or activity name kept.
pub const NAME_MAX: usize = 64;

#[derive(Clone, Debug, PartialEq)]
pub struct Owner {
    pub screen: u64,
    pub at: Point,
    pub yaw: f64,
    pub item: Option<String>,
    pub activity: Option<String>,
    /// When the body came in (ms).
    pub since: i64,
    /// The last report (ms).
    pub seen: i64,
}

#[derive(Default)]
pub struct Presence {
    owners: Mutex<HashMap<i64, Owner>>,
}

fn clip(s: Option<String>) -> Option<String> {
    s.map(|t| t.trim().chars().take(NAME_MAX).collect::<String>()).filter(|t| !t.is_empty())
}

impl App {
    pub fn presence_in(self: &Arc<Self>, world: i64, screen: u64, at: Point, yaw: f64, item: Option<String>, activity: Option<String>) {
        if !(at.x.is_finite() && at.y.is_finite() && yaw.is_finite()) {
            return;
        }
        let now = now_ms();
        let held = clip(item.clone());
        let fresh = {
            let mut all = lock(&self.presence.owners);
            let kept = all.get(&world).filter(|o| now - o.seen < STALE_MS).map(|o| o.since);
            all.insert(
                world,
                Owner {
                    screen,
                    at,
                    yaw,
                    item: clip(item),
                    activity: clip(activity),
                    since: kept.unwrap_or(now),
                    seen: now,
                },
            );
            kept.is_none()
        };
        if fresh {
            self.note("presence_in", &[("world", Field::Num(world))]);
        }
        if let Some(st) = self.body.guard().get_mut(&world) {
            st.owner = Some(at);
            st.owner_item = held;
        }
    }

    /// The person left: from that screen only when `screen` is given (a closed screen does not end another's).
    pub fn presence_gone(&self, world: i64, screen: Option<u64>) {
        let gone = {
            let mut all = lock(&self.presence.owners);
            match all.get(&world) {
                Some(o) if screen.is_none_or(|s| s == o.screen) => all.remove(&world).is_some(),
                _ => false,
            }
        };
        if gone {
            self.note("presence_gone", &[("world", Field::Num(world))]);
            if let Some(st) = self.body.guard().get_mut(&world) {
                st.owner = None;
                st.owner_item = None;
            }
        }
    }

    pub fn presence_of(&self, world: i64) -> Option<Owner> {
        let now = now_ms();
        lock(&self.presence.owners).get(&world).filter(|o| now - o.seen < STALE_MS).cloned()
    }
}
