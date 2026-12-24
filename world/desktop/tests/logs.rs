use engram_world_desktop::logs::{line, FileLog, DIR, FILE, KEEP, MAX_BYTES};
use engram_world_server::log::Sink;

#[test]
fn the_log_lives_in_the_data_folder_and_rotates() {
    let dir = tempfile::tempdir().unwrap();
    let main = FileLog::new(dir.path());
    assert_eq!(main.path(), dir.path().join(DIR).join(FILE));
    const { assert!(MAX_BYTES >= 100_000 && KEEP >= 2) };
    let log = FileLog::with_limits(&dir.path().join("small"), 100, 2, false);
    for n in 0..20 {
        log.line(format!("{{\"event\":\"tick\",\"n\":{n:02}}}"));
    }
    let current = std::fs::read_to_string(log.path()).unwrap();
    assert!(current.len() <= 100, "{current}");
    assert!(current.contains("\"n\":19"));
    assert!(log.older(1).exists() && log.older(2).exists());
    assert!(!log.older(3).exists(), "only the newest files are kept");
    let all = [log.older(2), log.older(1), log.path().to_path_buf()]
        .iter()
        .map(|p| std::fs::read_to_string(p).unwrap())
        .collect::<String>();
    assert!(!all.contains("\"n\":00"), "the oldest lines are dropped");
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(std::fs::metadata(log.path()).unwrap().permissions().mode() & 0o777, 0o600);
    }
}

#[test]
fn desktop_lines_carry_only_an_event_and_a_time() {
    let text = line("tray_failed");
    let value: serde_json::Value = serde_json::from_str(&text).unwrap();
    assert_eq!(value["event"], "tray_failed");
    assert_eq!(value["source"], "desktop");
    assert!(value["at"].as_i64().unwrap() > 0);
    assert_eq!(value.as_object().unwrap().len(), 3);
}
