use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager};

use crate::state::AppState;
use crate::user_data::UserData;

pub const EVENT: &str = "data://external";
const EVERY: Duration = Duration::from_millis(1500);

pub fn version(data: &UserData) -> Option<i64> {
    data.conn().ok()?.query_row("PRAGMA data_version", [], |r| r.get(0)).ok()
}

pub fn watch(app: AppHandle) {
    std::thread::spawn(move || {
        let mut seen: Option<(String, i64)> = None;
        loop {
            std::thread::sleep(EVERY);
            let Some(state) = app.try_state::<AppState>() else { continue };
            let Ok(data) = state.active_data() else {
                seen = None;
                continue;
            };
            let Some(now) = version(&data) else { continue };
            if let Some((profile, before)) = &seen {
                if *profile == data.profile_id && *before != now {
                    state.search.poke();
                    let _ = app.emit(EVENT, ());
                    let _ = app.emit("brain://changed", ());
                    let _ = app.emit("experience://changed", String::new());
                }
            }
            seen = Some((data.profile_id.clone(), now));
        }
    });
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_write_from_another_process_changes_the_version_but_our_own_writes_do_not() {
        let root = std::env::temp_dir().join(format!("bs-external-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let profile = "0123456789abcdef0123456789abcdef";
        let data = crate::user_data::UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap();
        let start = super::version(&data).unwrap();
        crate::people::create(&data.conn().unwrap(), &crate::people::PersonInput { name: "Ayşe".into(), ..Default::default() }, "manual", 1).unwrap();
        assert_eq!(super::version(&data).unwrap(), start, "the app's own writes do not count as outside changes");
        let other = crate::user_data::UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap();
        crate::people::create(&other.conn().unwrap(), &crate::people::PersonInput { name: "Cem".into(), ..Default::default() }, "manual", 2).unwrap();
        assert_ne!(super::version(&data).unwrap(), start, "a seed or another process writing the same database is noticed");
        let begun = std::time::Instant::now();
        for _ in 0..1000 {
            super::version(&data).unwrap();
        }
        assert!(begun.elapsed() < std::time::Duration::from_millis(500), "checking costs well under a millisecond: {:?} for 1000", begun.elapsed());
        let held = other.conn().unwrap();
        held.execute_batch("BEGIN IMMEDIATE; INSERT INTO settings (key, value) VALUES ('probe', '1');").unwrap();
        let during = std::time::Instant::now();
        assert!(super::version(&data).is_some());
        assert!(during.elapsed() < std::time::Duration::from_millis(100), "an open write elsewhere does not make the check wait");
        held.execute_batch("COMMIT").unwrap();
        drop(held);
        drop(other);
        drop(data);
        let _ = std::fs::remove_dir_all(&root);
    }
}
