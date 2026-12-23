use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use rusqlite::Connection;

use crate::rules::{DATA_ENV, RULES};

pub struct Migration {
    pub version: i64,
    pub sql: &'static str,
}

const SCHEMA_V1: &str = "
CREATE TABLE connections (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    base_url TEXT NOT NULL,
    mcp_token_hash TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL
);
CREATE TABLE worlds (
    id INTEGER PRIMARY KEY,
    connection_id INTEGER NOT NULL REFERENCES connections(id),
    person_id TEXT,
    name TEXT NOT NULL DEFAULT '',
    show_app_chats INTEGER NOT NULL DEFAULT 0,
    settings TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX worlds_person ON worlds(connection_id, person_id) WHERE person_id IS NOT NULL;
CREATE UNIQUE INDEX worlds_app_chats ON worlds(connection_id) WHERE show_app_chats = 1;
CREATE TABLE world_keys (
    id INTEGER PRIMARY KEY,
    world_id INTEGER NOT NULL REFERENCES worlds(id),
    blackshard_key_id TEXT,
    key_hash TEXT NOT NULL,
    api_key BLOB NOT NULL,
    added_at INTEGER NOT NULL,
    invalid_at INTEGER
);
CREATE INDEX world_keys_hash ON world_keys(key_hash);
CREATE INDEX world_keys_blackshard ON world_keys(blackshard_key_id);
CREATE TABLE needs (
    world_id INTEGER NOT NULL REFERENCES worlds(id),
    need TEXT NOT NULL,
    value REAL NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (world_id, need)
);
CREATE TABLE life_activities (
    id INTEGER PRIMARY KEY,
    world_id INTEGER NOT NULL REFERENCES worlds(id),
    type TEXT NOT NULL,
    variant TEXT,
    planned_ms INTEGER,
    status TEXT NOT NULL,
    forced INTEGER NOT NULL DEFAULT 0,
    by_job TEXT,
    started_at INTEGER,
    ended_at INTEGER,
    gained REAL
);
CREATE TABLE leftovers (
    world_id INTEGER NOT NULL REFERENCES worlds(id),
    activity_id INTEGER NOT NULL REFERENCES life_activities(id),
    reason TEXT NOT NULL,
    told_at INTEGER
);
CREATE TABLE jobs (
    id TEXT PRIMARY KEY,
    world_id INTEGER NOT NULL REFERENCES worlds(id),
    connection_id INTEGER NOT NULL REFERENCES connections(id),
    blackshard_job_id TEXT,
    kind TEXT NOT NULL,
    parent_job TEXT,
    run_id TEXT,
    helper_index INTEGER,
    title TEXT,
    conversation_id INTEGER,
    embodied TEXT NOT NULL DEFAULT 'none',
    status TEXT NOT NULL,
    final_text BLOB,
    started_at INTEGER NOT NULL,
    ended_at INTEGER
);
CREATE UNIQUE INDEX jobs_blackshard ON jobs(connection_id, blackshard_job_id) WHERE blackshard_job_id IS NOT NULL;
CREATE INDEX jobs_world ON jobs(world_id, status);
CREATE TABLE activity_log (
    id INTEGER PRIMARY KEY,
    world_id INTEGER NOT NULL REFERENCES worlds(id),
    job_id TEXT REFERENCES jobs(id),
    call_id TEXT,
    kind TEXT NOT NULL,
    name TEXT NOT NULL,
    item TEXT,
    actor TEXT NOT NULL,
    source TEXT NOT NULL,
    input BLOB,
    result BLOB,
    status TEXT NOT NULL,
    forced INTEGER NOT NULL DEFAULT 0,
    started_at INTEGER NOT NULL,
    ended_at INTEGER
);
CREATE UNIQUE INDEX activity_call ON activity_log(job_id, call_id) WHERE call_id IS NOT NULL;
CREATE INDEX activity_world ON activity_log(world_id, started_at);
CREATE VIRTUAL TABLE activity_fts USING fts5(name, input, result, content='', tokenize='unicode61 remove_diacritics 2');
CREATE TABLE conversations (
    id INTEGER PRIMARY KEY,
    world_id INTEGER NOT NULL REFERENCES worlds(id),
    title TEXT NOT NULL,
    self_started INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER
);
CREATE TABLE messages (
    id INTEGER PRIMARY KEY,
    conversation_id INTEGER NOT NULL REFERENCES conversations(id),
    seq INTEGER NOT NULL,
    role TEXT NOT NULL,
    text TEXT NOT NULL,
    status TEXT NOT NULL,
    job_id TEXT,
    usage TEXT,
    created_at INTEGER NOT NULL
);
CREATE INDEX messages_conversation ON messages(conversation_id, seq);
CREATE VIRTUAL TABLE messages_fts USING fts5(text, content='', tokenize='unicode61 remove_diacritics 2');
CREATE TABLE attachments (
    id INTEGER PRIMARY KEY,
    message_id INTEGER REFERENCES messages(id),
    name TEXT NOT NULL,
    mime TEXT NOT NULL,
    size INTEGER NOT NULL,
    path TEXT NOT NULL
);
CREATE TABLE summary_parts (
    id INTEGER PRIMARY KEY,
    conversation_id INTEGER NOT NULL REFERENCES conversations(id),
    kind TEXT NOT NULL,
    from_seq INTEGER NOT NULL,
    to_seq INTEGER NOT NULL,
    text BLOB NOT NULL,
    created_at INTEGER NOT NULL
);
CREATE TABLE robot_reports (
    job_id TEXT NOT NULL REFERENCES jobs(id),
    run_id TEXT,
    helper_index INTEGER,
    conversation_id INTEGER,
    report BLOB,
    read_at INTEGER,
    delivered_at INTEGER
);
CREATE TABLE hook_events (
    event_id TEXT PRIMARY KEY,
    connection_id INTEGER NOT NULL,
    tool TEXT NOT NULL,
    answer TEXT NOT NULL,
    received_at INTEGER NOT NULL
);
CREATE INDEX hook_events_age ON hook_events(received_at);
";

const SCHEMA_CHAT: &str = "
ALTER TABLE conversations ADD COLUMN title_fold TEXT NOT NULL DEFAULT '';
CREATE INDEX conversations_world ON conversations(world_id, updated_at);
ALTER TABLE messages ADD COLUMN error TEXT;
ALTER TABLE attachments ADD COLUMN world_id INTEGER REFERENCES worlds(id);
ALTER TABLE attachments ADD COLUMN created_at INTEGER NOT NULL DEFAULT 0;
CREATE INDEX attachments_message ON attachments(message_id);
CREATE TABLE files (
    id TEXT PRIMARY KEY,
    world_id INTEGER NOT NULL REFERENCES worlds(id),
    message_id INTEGER REFERENCES messages(id),
    kind TEXT NOT NULL,
    name TEXT NOT NULL,
    mime TEXT NOT NULL,
    size INTEGER NOT NULL,
    path TEXT NOT NULL,
    created_at INTEGER NOT NULL
);
CREATE INDEX files_message ON files(message_id);
DROP TABLE messages_fts;
CREATE VIRTUAL TABLE messages_fts USING fts5(text, content='', contentless_delete=1, tokenize='unicode61 remove_diacritics 2');
";

const SCHEMA_LIFE: &str = "
ALTER TABLE life_activities ADD COLUMN kind TEXT NOT NULL DEFAULT 'life';
ALTER TABLE life_activities ADD COLUMN item TEXT;
ALTER TABLE life_activities ADD COLUMN copy TEXT;
ALTER TABLE life_activities ADD COLUMN source TEXT NOT NULL DEFAULT 'self';
ALTER TABLE life_activities ADD COLUMN engine INTEGER NOT NULL DEFAULT 0;
ALTER TABLE life_activities ADD COLUMN cut_by TEXT;
ALTER TABLE life_activities ADD COLUMN requested_at INTEGER;
ALTER TABLE life_activities ADD COLUMN noted_at INTEGER;
ALTER TABLE life_activities ADD COLUMN input TEXT;
CREATE INDEX life_world ON life_activities(world_id, status);
CREATE INDEX leftovers_world ON leftovers(world_id, told_at);
ALTER TABLE activity_log ADD COLUMN life_id INTEGER;
CREATE UNIQUE INDEX activity_life ON activity_log(life_id) WHERE life_id IS NOT NULL;
CREATE INDEX activity_kind ON activity_log(world_id, kind, source);
DROP TABLE activity_fts;
CREATE VIRTUAL TABLE activity_fts USING fts5(name, input, result, content='', contentless_delete=1, tokenize='unicode61 remove_diacritics 2');
";

const SCHEMA_CONTINUITY: &str = "
CREATE TABLE profiles (
    connection_id INTEGER PRIMARY KEY REFERENCES connections(id),
    name TEXT NOT NULL DEFAULT '',
    birth_date TEXT,
    gender TEXT NOT NULL DEFAULT 'other',
    language TEXT NOT NULL DEFAULT 'tr',
    read_at INTEGER NOT NULL
);
ALTER TABLE messages ADD COLUMN origin TEXT;
CREATE INDEX summary_parts_conversation ON summary_parts(conversation_id, to_seq);
CREATE INDEX conversations_self ON conversations(world_id, self_started);
";

const SCHEMA_ROBOTS: &str = "
ALTER TABLE robot_reports ADD COLUMN world_id INTEGER REFERENCES worlds(id);
ALTER TABLE robot_reports ADD COLUMN parent_job TEXT;
ALTER TABLE robot_reports ADD COLUMN kind TEXT NOT NULL DEFAULT 'report';
ALTER TABLE robot_reports ADD COLUMN title TEXT;
ALTER TABLE robot_reports ADD COLUMN status TEXT;
ALTER TABLE robot_reports ADD COLUMN created_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE robot_reports ADD COLUMN ended_at INTEGER;
CREATE INDEX robot_reports_run ON robot_reports(world_id, run_id);
CREATE INDEX robot_reports_job ON robot_reports(job_id, kind);
CREATE INDEX robot_reports_waiting ON robot_reports(world_id, delivered_at, read_at);
CREATE INDEX jobs_run ON jobs(world_id, run_id) WHERE run_id IS NOT NULL;
";

const SCHEMA_AUDIT: &str = "
ALTER TABLE robot_reports ADD COLUMN end_at INTEGER;
CREATE TABLE robot_reads (
    world_id INTEGER NOT NULL REFERENCES worlds(id),
    run_id TEXT NOT NULL,
    helper_index INTEGER,
    read_at INTEGER NOT NULL
);
CREATE INDEX robot_reads_run ON robot_reads(world_id, run_id, read_at);
";

pub const MIGRATIONS: &[Migration] = &[
    Migration { version: 1, sql: SCHEMA_V1 },
    Migration { version: 2, sql: SCHEMA_CHAT },
    Migration { version: 3, sql: SCHEMA_LIFE },
    Migration {
        version: 4,
        sql: SCHEMA_CONTINUITY,
    },
    Migration {
        version: 5,
        sql: SCHEMA_ROBOTS,
    },
    Migration { version: 6, sql: SCHEMA_AUDIT },
];

#[derive(Debug)]
pub enum DbError {
    Io(std::io::Error),
    Sql(rusqlite::Error),
}

impl std::fmt::Display for DbError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            DbError::Io(e) => write!(f, "{e}"),
            DbError::Sql(e) => write!(f, "{e}"),
        }
    }
}

impl From<std::io::Error> for DbError {
    fn from(e: std::io::Error) -> Self {
        DbError::Io(e)
    }
}

impl From<rusqlite::Error> for DbError {
    fn from(e: rusqlite::Error) -> Self {
        DbError::Sql(e)
    }
}

pub fn now_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

pub fn private_dir(dir: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(dir)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(dir, std::fs::Permissions::from_mode(crate::rules::PRIVATE_DIR_MODE))?;
    }
    Ok(())
}

pub fn private_file(path: &Path) -> std::io::Result<()> {
    if path.exists() {
        return Ok(());
    }
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(crate::rules::PRIVATE_FILE_MODE);
    }
    options.open(path).map(|_| ())
}

pub fn data_dir() -> PathBuf {
    if let Some(dir) = std::env::var_os(DATA_ENV) {
        return PathBuf::from(dir);
    }
    let home = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
        .unwrap_or_default();
    if cfg!(target_os = "macos") {
        home.join("Library").join("Application Support").join("engram-world")
    } else if cfg!(windows) {
        std::env::var_os("APPDATA").map(PathBuf::from).unwrap_or(home).join("engram-world")
    } else {
        std::env::var_os("XDG_DATA_HOME")
            .map(PathBuf::from)
            .unwrap_or_else(|| home.join(".local").join("share"))
            .join("engram-world")
    }
}

pub fn open(path: &Path) -> Result<Connection, DbError> {
    if let Some(dir) = path.parent().filter(|d| !d.as_os_str().is_empty()) {
        private_dir(dir)?;
    }
    private_file(path)?;
    let conn = Connection::open(path)?;
    conn.busy_timeout(Duration::from_millis(RULES.db_busy_ms))?;
    conn.execute_batch("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;")?;
    migrate(&conn, Some(path), MIGRATIONS)?;
    Ok(conn)
}

pub fn version(conn: &Connection) -> Result<i64, DbError> {
    Ok(conn.query_row("PRAGMA user_version", [], |r| r.get(0))?)
}

pub fn backup_path(path: &Path, from: i64) -> PathBuf {
    let name = path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    path.with_file_name(format!("{name}.v{from}-{}.bak", now_ms()))
}

pub fn migrate(conn: &Connection, path: Option<&Path>, migrations: &[Migration]) -> Result<Option<PathBuf>, DbError> {
    let current = version(conn)?;
    let pending: Vec<&Migration> = migrations.iter().filter(|m| m.version > current).collect();
    if pending.is_empty() {
        return Ok(None);
    }
    let backup = match path {
        Some(path) if current > 0 => {
            let target = backup_path(path, current);
            private_file(&target)?;
            conn.execute("VACUUM INTO ?1", [target.to_string_lossy().to_string()])?;
            Some(target)
        }
        _ => None,
    };
    for migration in pending {
        conn.execute_batch(&format!("BEGIN; {} PRAGMA user_version = {}; COMMIT;", migration.sql, migration.version))
            .inspect_err(|_| {
                let _ = conn.execute_batch("ROLLBACK;");
            })?;
    }
    Ok(backup)
}

pub fn pack(text: &str) -> Vec<u8> {
    zstd::encode_all(text.as_bytes(), RULES.zstd_level).unwrap_or_else(|_| text.as_bytes().to_vec())
}

pub fn unpack(bytes: &[u8]) -> String {
    zstd::decode_all(bytes).map(|b| String::from_utf8_lossy(&b).to_string()).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_new_database_gets_every_table_and_the_latest_version() {
        let dir = tempfile::tempdir().unwrap();
        let conn = open(&dir.path().join("w.db")).unwrap();
        assert_eq!(version(&conn).unwrap(), MIGRATIONS.last().unwrap().version);
        for table in [
            "connections",
            "worlds",
            "world_keys",
            "needs",
            "life_activities",
            "leftovers",
            "jobs",
            "activity_log",
            "activity_fts",
            "conversations",
            "messages",
            "messages_fts",
            "attachments",
            "summary_parts",
            "robot_reports",
            "hook_events",
            "files",
            "profiles",
            "robot_reads",
        ] {
            let found: i64 = conn
                .query_row("SELECT count(*) FROM sqlite_master WHERE name = ?1", [table], |r| r.get(0))
                .unwrap();
            assert_eq!(found, 1, "{table}");
        }
    }

    #[cfg(unix)]
    #[test]
    fn the_database_file_and_its_folder_are_open_only_to_the_user() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("data");
        let path = folder.join("w.db");
        let conn = open(&path).unwrap();
        conn.execute(
            "INSERT INTO connections (name, base_url, mcp_token_hash, created_at) VALUES ('a', 'b', 'c', 1)",
            [],
        )
        .unwrap();
        assert_eq!(std::fs::metadata(&path).unwrap().permissions().mode() & 0o777, 0o600);
        assert_eq!(std::fs::metadata(&folder).unwrap().permissions().mode() & 0o777, 0o700);
        for side in ["w.db-wal", "w.db-shm"] {
            if let Ok(meta) = std::fs::metadata(folder.join(side)) {
                assert_eq!(meta.permissions().mode() & 0o077, 0, "{side}");
            }
        }
    }

    #[test]
    fn a_migration_backs_the_old_database_up_first_and_runs_in_order() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("w.db");
        private_file(&path).unwrap();
        let conn = Connection::open(&path).unwrap();
        migrate(&conn, Some(&path), &MIGRATIONS[..1]).unwrap();
        conn.execute(
            "INSERT INTO connections (name, base_url, mcp_token_hash, created_at) VALUES ('kept', 'b', 'c', 1)",
            [],
        )
        .unwrap();
        let next = [
            Migration { version: 1, sql: SCHEMA_V1 },
            Migration {
                version: 2,
                sql: "ALTER TABLE connections ADD COLUMN note TEXT;",
            },
            Migration {
                version: 3,
                sql: "UPDATE connections SET note = 'after two';",
            },
        ];
        let backup = migrate(&conn, Some(&path), &next).unwrap().expect("a backup is taken");
        assert_eq!(version(&conn).unwrap(), 3);
        let note: String = conn.query_row("SELECT note FROM connections", [], |r| r.get(0)).unwrap();
        assert_eq!(note, "after two");
        let old = Connection::open(&backup).unwrap();
        assert_eq!(version(&old).unwrap(), 1);
        let name: String = old.query_row("SELECT name FROM connections", [], |r| r.get(0)).unwrap();
        assert_eq!(name, "kept");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(std::fs::metadata(&backup).unwrap().permissions().mode() & 0o777, 0o600);
        }
        assert!(migrate(&conn, Some(&path), &next).unwrap().is_none(), "nothing to do twice");
    }

    #[test]
    fn a_failed_migration_leaves_the_version_where_it_was() {
        let conn = Connection::open_in_memory().unwrap();
        migrate(&conn, None, MIGRATIONS).unwrap();
        let latest = MIGRATIONS.last().unwrap().version;
        let broken = [
            Migration { version: 1, sql: SCHEMA_V1 },
            Migration {
                version: latest + 1,
                sql: "CREATE TABLE x (a); CREATE TABLE x (a);",
            },
        ];
        assert!(migrate(&conn, None, &broken).is_err());
        assert_eq!(version(&conn).unwrap(), latest);
        let x: i64 = conn.query_row("SELECT count(*) FROM sqlite_master WHERE name = 'x'", [], |r| r.get(0)).unwrap();
        assert_eq!(x, 0);
    }

    #[test]
    fn long_texts_are_packed_and_come_back_whole() {
        let text = "uzun bir sonuç ".repeat(500);
        let packed = pack(&text);
        assert!(packed.len() < text.len());
        assert_eq!(unpack(&packed), text);
    }
}
