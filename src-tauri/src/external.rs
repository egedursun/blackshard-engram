use std::time::Duration;

use tauri::{AppHandle, Manager};

use crate::state::AppState;
use crate::user_data::UserData;

pub const EVENT: &str = "data://external";
const EVERY: Duration = Duration::from_millis(1500);

pub fn version(data: &UserData) -> Option<i64> {
    data.conn().ok()?.query_row("PRAGMA data_version", [], |r| r.get(0)).ok()
}

pub fn watch(app: AppHandle) {
    std::thread::spawn(move || {
        let mut seen: std::collections::HashMap<String, i64> = std::collections::HashMap::new();
        loop {
            std::thread::sleep(EVERY);
            let Some(state) = app.try_state::<AppState>() else { continue };
            let open = state.open_runtimes();
            seen.retain(|profile, _| open.iter().any(|r| r.data.profile_id == *profile));
            let on_screen = state.active_profile_id().ok().flatten();
            for runtime in open {
                let data = &runtime.data;
                crate::kept::step_blocking("external_watch", &data.profile_id, || {
                    let Some(now) = version(data) else { return };
                    let before = seen.insert(data.profile_id.clone(), now);
                    if before.is_none_or(|before| before == now) {
                        return;
                    }
                    state.search.poke();
                    if on_screen.as_deref() == Some(data.profile_id.as_str()) {
                        crate::alerts::emit_for(&app, &data.profile_id, EVENT, ());
                        crate::alerts::emit_for(&app, &data.profile_id, "brain://changed", ());
                        crate::alerts::emit_for(&app, &data.profile_id, "experience://changed", String::new());
                    }
                });
            }
        }
    });
}

#[cfg(test)]
mod tests {

    mod integration {
        #[test]
        fn a_write_from_another_process_changes_the_version_but_our_own_writes_do_not() {
            let root = std::env::temp_dir().join(format!("bs-external-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&root);
            let profile = "0123456789abcdef0123456789abcdef";
            let data = crate::user_data::UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap();
            let start = super::super::version(&data).unwrap();
            crate::people::create(&data.conn().unwrap(), &crate::people::PersonInput { name: "Ayşe".into(), ..Default::default() }, "manual", 1).unwrap();
            assert_eq!(super::super::version(&data).unwrap(), start, "the app's own writes do not count as outside changes");
            let other = crate::user_data::UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap();
            crate::people::create(&other.conn().unwrap(), &crate::people::PersonInput { name: "Cem".into(), ..Default::default() }, "manual", 2).unwrap();
            assert_ne!(super::super::version(&data).unwrap(), start, "a seed or another process writing the same database is noticed");
            let begun = std::time::Instant::now();
            for _ in 0..1000 {
                super::super::version(&data).unwrap();
            }
            assert!(begun.elapsed() < std::time::Duration::from_millis(500), "checking costs well under a millisecond: {:?} for 1000", begun.elapsed());
            let held = other.conn().unwrap();
            held.execute_batch("BEGIN IMMEDIATE; INSERT INTO settings (key, value) VALUES ('probe', '1');").unwrap();
            let during = std::time::Instant::now();
            assert!(super::super::version(&data).is_some());
            assert!(during.elapsed() < std::time::Duration::from_millis(100), "an open write elsewhere does not make the check wait");
            held.execute_batch("COMMIT").unwrap();
            drop(held);
            drop(other);
            drop(data);
            let _ = std::fs::remove_dir_all(&root);
        }
    }
}
