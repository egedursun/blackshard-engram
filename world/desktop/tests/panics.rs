use std::sync::Arc;

use engram_world_desktop::logs::{self, FileLog};

#[test]
fn a_panic_on_any_thread_leaves_a_line_in_the_log_without_its_message() {
    let dir = tempfile::tempdir().unwrap();
    let log = Arc::new(FileLog::with_limits(dir.path(), 1_000_000, 3, false));
    logs::catch_panics(Arc::clone(&log));
    let worker = std::thread::Builder::new()
        .name("notices".into())
        .spawn(|| panic!("key sk-secret-value"))
        .unwrap();
    assert!(worker.join().is_err());
    let text = std::fs::read_to_string(log.path()).unwrap();
    let line: serde_json::Value = serde_json::from_str(text.lines().last().unwrap()).unwrap();
    assert_eq!(line["event"], "panic");
    assert_eq!(line["thread"], "notices");
    assert!(line["where"].as_str().unwrap().contains("panics.rs"), "{line}");
    assert!(!text.contains("sk-secret-value"), "{text}");
}
