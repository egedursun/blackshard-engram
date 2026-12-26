mod common;

use std::path::Path;

use common::{place, Fixed};
use engram_world_desktop::bridge::{self, Bridge};
use engram_world_desktop::server::Running;
use engram_world_desktop::shell;
use engram_world_server::rules::DB_FILE;
use tauri::test::mock_builder;
use tauri::Manager;

fn wal(data: &Path) -> u64 {
    std::fs::metadata(data.join(format!("{DB_FILE}-wal"))).map(|m| m.len()).unwrap_or(0)
}

#[test]
fn quitting_writes_the_whole_database_back_even_while_the_screen_keys_hold_the_server() {
    let dir = tempfile::tempdir().unwrap();
    let app = mock_builder().build(shell::context()).unwrap();
    let handle = app.handle().clone();
    shell::launch(&handle, &place(dir.path(), 0, None), &Fixed).unwrap();
    let (keys, kept) = bridge::system_keys(handle.state::<Running>().app(), dir.path());
    assert!(kept);
    shell::connect(&handle, Bridge::new(keys, Box::new(bridge::System(handle.clone())), dir.path())).unwrap();
    let server = handle.state::<Running>().app().unwrap();
    server
        .db()
        .execute_batch("CREATE TABLE shutdown_probe (v TEXT); INSERT INTO shutdown_probe VALUES ('kept');")
        .unwrap();
    drop(server);
    assert!(wal(dir.path()) > 0, "the running server writes ahead");
    shell::stop(&handle);
    assert_eq!(wal(dir.path()), 0, "nothing is left only in the write-ahead log");
    let alone = tempfile::tempdir().unwrap();
    std::fs::copy(dir.path().join(DB_FILE), alone.path().join(DB_FILE)).unwrap();
    let copy = rusqlite::Connection::open(alone.path().join(DB_FILE)).unwrap();
    let v: String = copy.query_row("SELECT v FROM shutdown_probe", [], |r| r.get(0)).unwrap();
    assert_eq!(v, "kept", "world.db alone holds every record after quitting");
    let log = std::fs::read_to_string(dir.path().join("logs").join(engram_world_desktop::logs::FILE)).unwrap();
    assert!(log.lines().any(|l| l.contains("\"server_stopped\"") && l.contains("\"flushed\":true")), "{log}");
}
