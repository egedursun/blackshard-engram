use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use rusqlite::Connection;

use crate::rules::{DAILY_BACKUP, DATA_ENV, FILES_DIR, KEPT_BACKUPS, RULES, STEPS_TABLE};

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
CREATE TABLE hook_events_keyed (
    event_id TEXT NOT NULL,
    connection_id INTEGER NOT NULL,
    tool TEXT NOT NULL,
    answer TEXT NOT NULL,
    received_at INTEGER NOT NULL,
    PRIMARY KEY (connection_id, event_id)
);
INSERT INTO hook_events_keyed (event_id, connection_id, tool, answer, received_at) SELECT event_id, connection_id, tool, answer, received_at FROM hook_events;
DROP TABLE hook_events;
ALTER TABLE hook_events_keyed RENAME TO hook_events;
CREATE INDEX hook_events_age ON hook_events(received_at);
";

const SCHEMA_SPEAKER: &str = "
ALTER TABLE worlds ADD COLUMN speaker TEXT;
";

const SCHEMA_SPEAKERS: &str = "
ALTER TABLE conversations ADD COLUMN speaker TEXT;
ALTER TABLE conversations ADD COLUMN speaker_source TEXT;
UPDATE conversations SET speaker = (SELECT w.speaker FROM worlds w WHERE w.id = conversations.world_id), speaker_source = 'person'
WHERE id IN (
    SELECT (SELECT c.id FROM conversations c WHERE c.world_id = w.id AND c.deleted_at IS NULL ORDER BY c.updated_at DESC, c.id DESC LIMIT 1)
    FROM worlds w WHERE w.speaker IS NOT NULL AND trim(w.speaker) <> ''
);
ALTER TABLE worlds DROP COLUMN speaker;
";

const SCHEMA_LINKS: &str = "
ALTER TABLE connections ADD COLUMN hooks_linked INTEGER NOT NULL DEFAULT 0;
ALTER TABLE connections ADD COLUMN mcp_seen INTEGER NOT NULL DEFAULT 0;
ALTER TABLE connections ADD COLUMN hook_protocol INTEGER;
";

const SCHEMA_PARITY: &str = "
ALTER TABLE conversations ADD COLUMN read_seq INTEGER NOT NULL DEFAULT 0;
ALTER TABLE messages ADD COLUMN ended_at INTEGER;
UPDATE conversations SET read_seq = coalesce((SELECT max(seq) FROM messages WHERE messages.conversation_id = conversations.id), 0);
";

const SCHEMA_QUIET: &str = "
CREATE TABLE quiet_texts (
    id INTEGER PRIMARY KEY,
    world_id INTEGER NOT NULL REFERENCES worlds(id),
    job_id TEXT,
    kind TEXT NOT NULL,
    text BLOB NOT NULL,
    created_at INTEGER NOT NULL
);
CREATE INDEX quiet_texts_world ON quiet_texts(world_id, created_at);
";

const SCHEMA_REPORTS: &str = "
ALTER TABLE messages ADD COLUMN robots TEXT;
ALTER TABLE messages ADD COLUMN took_ms INTEGER;
";

const SCHEMA_ENGRAM: &str = "
CREATE TABLE engram_chats (
    world_id INTEGER NOT NULL REFERENCES worlds(id),
    chat_id TEXT NOT NULL,
    conversation_id INTEGER NOT NULL REFERENCES conversations(id),
    last_seq INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (world_id, chat_id)
);
CREATE INDEX engram_chats_conversation ON engram_chats(conversation_id);
CREATE INDEX engram_chats_chat ON engram_chats(chat_id);
CREATE TABLE engram_messages (
    message_id INTEGER PRIMARY KEY REFERENCES messages(id),
    conversation_id INTEGER NOT NULL REFERENCES conversations(id),
    chat_id TEXT NOT NULL,
    blackshard_id TEXT NOT NULL,
    data TEXT NOT NULL
);
CREATE UNIQUE INDEX engram_messages_seen ON engram_messages(conversation_id, blackshard_id);
";

const SCHEMA_ROOMS: &str = "
CREATE TABLE engram_rooms (
    world_id INTEGER NOT NULL REFERENCES worlds(id),
    room_id TEXT NOT NULL,
    chat_id TEXT NOT NULL,
    conversation_id INTEGER NOT NULL REFERENCES conversations(id),
    people TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (world_id, room_id)
);
CREATE INDEX engram_rooms_conversation ON engram_rooms(conversation_id, updated_at);
";

const SCHEMA_LOOKUPS: &str = "
CREATE INDEX activity_job ON activity_log(job_id);
CREATE INDEX messages_job ON messages(job_id);
CREATE INDEX jobs_running ON jobs(connection_id) WHERE status = 'running';
CREATE INDEX messages_streaming ON messages(conversation_id) WHERE status = 'streaming';
CREATE INDEX messages_queued ON messages(conversation_id) WHERE status = 'queued';
";

const SCHEMA_LOOKS: &str = "
CREATE TABLE world_looks (
    world_id INTEGER PRIMARY KEY REFERENCES worlds(id) ON DELETE CASCADE,
    look TEXT NOT NULL,
    updated_at INTEGER NOT NULL
);
";

const SCHEMA_DRY_LOOK: &str = "
ALTER TABLE world_looks ADD COLUMN dry TEXT;
";

const SCHEMA_PICTURES: &str = "
ALTER TABLE activity_log ADD COLUMN images TEXT;
";

const SCHEMA_BOOKS: &str = "
ALTER TABLE life_activities ADD COLUMN book TEXT;
CREATE TABLE books (
    world_id INTEGER NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
    book_key TEXT NOT NULL,
    title TEXT NOT NULL,
    title_en TEXT,
    author TEXT,
    genre TEXT,
    point INTEGER NOT NULL,
    started_at INTEGER NOT NULL,
    read_at INTEGER NOT NULL,
    PRIMARY KEY (world_id, book_key)
);
";

const SCHEMA_GREENHOUSE: &str = "
ALTER TABLE life_activities ADD COLUMN tended TEXT;
CREATE TABLE plants (
    world_id INTEGER NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
    plant TEXT NOT NULL,
    stage INTEGER NOT NULL,
    watered_at INTEGER NOT NULL,
    PRIMARY KEY (world_id, plant)
);
CREATE TABLE plant_picks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    world_id INTEGER NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
    place TEXT NOT NULL,
    plant TEXT NOT NULL,
    picked_at INTEGER NOT NULL
);
CREATE INDEX plant_picks_world ON plant_picks (world_id, place, id);
";

const SCHEMA_TV: &str = "
ALTER TABLE life_activities ADD COLUMN shown TEXT;
";

const SCHEMA_CHORES: &str = "
CREATE TABLE chores (
    world_id INTEGER NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
    chore TEXT NOT NULL,
    tally INTEGER NOT NULL DEFAULT 0,
    since INTEGER,
    done_at INTEGER NOT NULL,
    PRIMARY KEY (world_id, chore)
);
INSERT INTO chores (world_id, chore, tally, since, done_at)
SELECT w.id, c.chore, 0, NULL, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)
FROM worlds w, (SELECT 'sweep' AS chore UNION ALL SELECT 'dust' UNION ALL SELECT 'mop' UNION ALL SELECT 'clean_bathroom' UNION ALL SELECT 'windows') c;
";

const SCHEMA_HOBBY: &str = "
CREATE TABLE hobby_works (
    world_id INTEGER NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
    display TEXT NOT NULL,
    slot INTEGER NOT NULL,
    hobby TEXT NOT NULL,
    work TEXT NOT NULL,
    colour TEXT NOT NULL,
    made_at INTEGER NOT NULL,
    PRIMARY KEY (world_id, display, slot)
);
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
    Migration {
        version: 7,
        sql: SCHEMA_SPEAKER,
    },
    Migration { version: 8, sql: SCHEMA_LINKS },
    Migration {
        version: 9,
        sql: SCHEMA_PARITY,
    },
    Migration {
        version: 10,
        sql: SCHEMA_QUIET,
    },
    Migration {
        version: 11,
        sql: SCHEMA_REPORTS,
    },
    Migration {
        version: 12,
        sql: SCHEMA_ENGRAM,
    },
    Migration {
        version: 13,
        sql: SCHEMA_PICTURES,
    },
    Migration {
        version: 14,
        sql: SCHEMA_ROOMS,
    },
    Migration {
        version: 15,
        sql: SCHEMA_LOOKUPS,
    },
    Migration {
        version: 16,
        sql: SCHEMA_LOOKS,
    },
    Migration { version: 17, sql: SCHEMA_TV },
    Migration {
        version: 18,
        sql: SCHEMA_BOOKS,
    },
    Migration {
        version: 19,
        sql: SCHEMA_GREENHOUSE,
    },
    Migration {
        version: 20,
        sql: crate::minigames::store::SCHEMA,
    },
    Migration {
        version: 21,
        sql: crate::minigames::store::DISCARD_UNSTARTED,
    },
    Migration {
        version: 22,
        sql: SCHEMA_SPEAKERS,
    },
    Migration {
        version: 23,
        sql: SCHEMA_CHORES,
    },
    Migration {
        version: 24,
        sql: crate::chores::SCHEMA_WORK,
    },
    Migration {
        version: 25,
        sql: crate::chores::SCHEMA_BEGAN,
    },
    Migration {
        version: 26,
        sql: crate::cinema::SCHEMA,
    },
    Migration {
        version: 27,
        sql: SCHEMA_HOBBY,
    },
    Migration {
        version: 28,
        sql: crate::timers::SCHEMA,
    },
    Migration {
        version: 29,
        sql: SCHEMA_DRY_LOOK,
    },
    Migration {
        version: 30,
        sql: crate::chores::SCHEMA_AUTO,
    },
    Migration {
        version: 31,
        sql: SCHEMA_RENAMED_KINDS,
    },
];

/// Stored rows of the kinds `life::RENAMED` renamed take the new id: the life activities and the activity record.
pub const SCHEMA_RENAMED_KINDS: &str = "
UPDATE life_activities SET type = 'galeri_view_artwork' WHERE type = 'galeri_painting';
UPDATE life_activities SET type = 'galeri_view_own_drawing' WHERE type = 'galeri_drawing';
UPDATE life_activities SET type = 'galeri_view_sculpture' WHERE type = 'galeri_sculpture';
UPDATE life_activities SET type = 'galeri_sit_bench' WHERE type = 'galeri_bench';
UPDATE life_activities SET type = 'galeri_sit_pool' WHERE type = 'galeri_pool';
UPDATE life_activities SET type = 'park_listen_music' WHERE type = 'park_music';
UPDATE activity_log SET name = 'galeri_view_artwork' WHERE name = 'galeri_painting';
UPDATE activity_log SET name = 'galeri_view_own_drawing' WHERE name = 'galeri_drawing';
UPDATE activity_log SET name = 'galeri_view_sculpture' WHERE name = 'galeri_sculpture';
UPDATE activity_log SET name = 'galeri_sit_bench' WHERE name = 'galeri_bench';
UPDATE activity_log SET name = 'galeri_sit_pool' WHERE name = 'galeri_pool';
UPDATE activity_log SET name = 'park_listen_music' WHERE name = 'park_music';
UPDATE life_activities SET type = 'view_sculpture' WHERE type = 'sculpture';
UPDATE activity_log SET name = 'view_sculpture' WHERE name = 'sculpture';
UPDATE life_activities SET type = 'listen_music' WHERE type = 'music';
UPDATE activity_log SET name = 'listen_music' WHERE name = 'music';
UPDATE life_activities SET type = 'run_model_train' WHERE type = 'model_train';
UPDATE activity_log SET name = 'run_model_train' WHERE name = 'model_train';
UPDATE activity_log SET name = 'listen_music.record_shelf' WHERE name = 'music.record_shelf';
UPDATE activity_log SET name = 'listen_music.jukebox' WHERE name = 'music.jukebox';
";

#[derive(Debug)]
pub enum DbError {
    Io(std::io::Error),
    Sql(rusqlite::Error),
    Newer { found: i64, known: i64 },
    Steps { version: i64 },
}

impl std::fmt::Display for DbError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            DbError::Io(e) => write!(f, "{e}"),
            DbError::Sql(e) => write!(f, "{e}"),
            DbError::Newer { found, known } => {
                let t = crate::text::text(crate::text::Code::DatabaseNewer);
                let (found, known) = (found.to_string(), known.to_string());
                let values = [("found", found.as_str()), ("known", known.as_str())];
                write!(f, "{} / {}", crate::text::fill(&t.en, &values), crate::text::fill(&t.tr, &values))
            }
            DbError::Steps { version } => {
                let t = crate::text::text(crate::text::Code::DatabaseSteps);
                let version = version.to_string();
                let values = [("version", version.as_str())];
                write!(f, "{} / {}", crate::text::fill(&t.en, &values), crate::text::fill(&t.tr, &values))
            }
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

pub const WAL_SYNCHRONOUS: &str = "NORMAL";

pub fn open(path: &Path) -> Result<Connection, DbError> {
    if let Some(dir) = path.parent().filter(|d| !d.as_os_str().is_empty()) {
        private_dir(dir)?;
    }
    private_file(path)?;
    let conn = Connection::open(path)?;
    conn.busy_timeout(Duration::from_millis(RULES.db_busy_ms))?;
    conn.execute_batch(&format!(
        "PRAGMA journal_mode = WAL; PRAGMA synchronous = {WAL_SYNCHRONOUS}; PRAGMA foreign_keys = ON;"
    ))?;
    let done = migrate(&conn, Some(path), MIGRATIONS)?;
    for step in &done.ran {
        let order = if done.late.contains(step) { "late" } else { "in_order" };
        crate::log::write(
            &crate::log::Stderr,
            "migration_step",
            &[("version", crate::log::Field::Num(*step)), ("order", crate::log::Field::Word(order))],
        );
    }
    pack_messages(&conn)?;
    Ok(conn)
}

pub fn reader(path: &Path) -> Result<Connection, DbError> {
    let conn = Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX)?;
    conn.busy_timeout(Duration::from_millis(RULES.db_busy_ms))?;
    Ok(conn)
}

pub fn version(conn: &Connection) -> Result<i64, DbError> {
    Ok(conn.query_row("PRAGMA user_version", [], |r| r.get(0))?)
}

pub fn backup_path(path: &Path, from: i64) -> PathBuf {
    let name = path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    path.with_file_name(format!("{name}.v{from}-{}.bak", now_ms()))
}

pub fn backups(path: &Path) -> Vec<PathBuf> {
    let (Some(dir), Some(name)) = (path.parent(), path.file_name().map(|n| n.to_string_lossy().to_string())) else {
        return Vec::new();
    };
    let prefix = format!("{name}.v");
    let Ok(entries) = std::fs::read_dir(dir) else { return Vec::new() };
    let mut found: Vec<(i64, PathBuf)> = entries
        .filter_map(Result::ok)
        .filter_map(|e| {
            let file = e.file_name().to_string_lossy().to_string();
            let stamp = file.strip_prefix(&prefix)?.strip_suffix(".bak")?.rsplit('-').next()?.parse::<i64>().ok()?;
            Some((stamp, e.path()))
        })
        .collect();
    found.sort();
    found.into_iter().map(|(_, p)| p).collect()
}

pub fn prune_backups(path: &Path, keep: usize) {
    let all = backups(path);
    let extra = all.len().saturating_sub(keep);
    for old in &all[..extra] {
        let _ = std::fs::remove_file(old);
    }
}

#[derive(Debug, Default)]
pub struct Migrated {
    pub backup: Option<PathBuf>,
    pub ran: Vec<i64>,
    pub late: Vec<i64>,
}

pub fn no_twin_steps(migrations: &[Migration]) -> Result<(), DbError> {
    let mut seen = std::collections::BTreeSet::new();
    match migrations.iter().find(|m| !seen.insert(m.version)) {
        Some(m) => Err(DbError::Steps { version: m.version }),
        None => Ok(()),
    }
}

fn steps_table(conn: &Connection) -> Result<bool, DbError> {
    let found: i64 = conn.query_row("SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name = ?1", [STEPS_TABLE], |r| {
        r.get(0)
    })?;
    Ok(found > 0)
}

pub fn applied_steps(conn: &Connection, migrations: &[Migration]) -> Result<std::collections::BTreeSet<i64>, DbError> {
    if steps_table(conn)? {
        let mut stmt = conn.prepare(&format!("SELECT version FROM {STEPS_TABLE}"))?;
        let found = stmt.query_map([], |r| r.get::<_, i64>(0))?.collect::<rusqlite::Result<_>>()?;
        return Ok(found);
    }
    let current = version(conn)?;
    let known = migrations.iter().map(|m| m.version).max().unwrap_or(0);
    if current > known {
        return Ok((1..=current).collect());
    }
    Ok(migrations.iter().map(|m| m.version).filter(|v| *v <= current).collect())
}

pub fn migrate(conn: &Connection, path: Option<&Path>, migrations: &[Migration]) -> Result<Migrated, DbError> {
    no_twin_steps(migrations)?;
    let current = version(conn)?;
    let applied = applied_steps(conn, migrations)?;
    let known = migrations.iter().map(|m| m.version).max().unwrap_or(0);
    if let Some(found) = applied.iter().copied().filter(|v| !migrations.iter().any(|m| m.version == *v)).max() {
        return Err(DbError::Newer {
            found: found.max(current),
            known,
        });
    }
    if current > known {
        return Err(DbError::Newer { found: current, known });
    }
    let mut pending: Vec<&Migration> = migrations.iter().filter(|m| !applied.contains(&m.version)).collect();
    pending.sort_by_key(|m| m.version);
    let fresh = current == 0 && applied.is_empty();
    let backup = match path {
        Some(path) if !fresh && !pending.is_empty() => {
            let target = backup_path(path, current);
            private_file(&target)?;
            conn.execute("VACUUM INTO ?1", [target.to_string_lossy().to_string()])?;
            prune_backups(path, KEPT_BACKUPS);
            Some(target)
        }
        _ => None,
    };
    if !steps_table(conn)? {
        let seeded: Vec<String> = applied
            .iter()
            .map(|v| format!("INSERT INTO {STEPS_TABLE} (version, applied_at) VALUES ({v}, 0);"))
            .collect();
        in_one_step(
            conn,
            &format!(
                "CREATE TABLE {STEPS_TABLE} (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL); {}",
                seeded.join(" ")
            ),
        )?;
    }
    let mut done = Migrated { backup, ..Migrated::default() };
    let mut high = applied.iter().copied().max().unwrap_or(0);
    for migration in pending {
        if migration.version < high {
            done.late.push(migration.version);
        }
        high = high.max(migration.version);
        in_one_step(
            conn,
            &format!(
                "{} INSERT INTO {STEPS_TABLE} (version, applied_at) VALUES ({}, {}); PRAGMA user_version = {high};",
                migration.sql,
                migration.version,
                now_ms()
            ),
        )?;
        done.ran.push(migration.version);
    }
    Ok(done)
}

fn in_one_step(conn: &Connection, sql: &str) -> Result<(), DbError> {
    conn.execute_batch(&format!("BEGIN; {sql} COMMIT;")).map_err(|e| {
        let _ = conn.execute_batch("ROLLBACK;");
        DbError::from(e)
    })
}

pub fn pack(text: &str) -> Vec<u8> {
    zstd::encode_all(text.as_bytes(), RULES.zstd_level).unwrap_or_else(|_| text.as_bytes().to_vec())
}

static UNREADABLE: std::sync::atomic::AtomicI64 = std::sync::atomic::AtomicI64::new(0);

pub fn unreadable() -> i64 {
    UNREADABLE.load(std::sync::atomic::Ordering::SeqCst)
}

pub fn unpack(bytes: &[u8]) -> String {
    match zstd::decode_all(bytes) {
        Ok(b) => String::from_utf8_lossy(&b).to_string(),
        Err(_) => {
            UNREADABLE.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            String::new()
        }
    }
}

pub fn checked(conn: &Connection) -> bool {
    conn.query_row("PRAGMA quick_check", [], |r| r.get::<_, String>(0)).is_ok_and(|v| v == "ok")
}

pub fn backup_if_due(conn: &Connection, every_ms: i64) -> Result<Option<PathBuf>, DbError> {
    let Some(path) = conn.path().filter(|p| !p.is_empty()).map(PathBuf::from) else {
        return Ok(None);
    };
    let target = daily_backup(&path);
    let age = std::fs::metadata(&target)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.elapsed().ok())
        .map(|d| d.as_millis() as i64);
    if age.is_some_and(|ms| ms < every_ms) {
        return Ok(None);
    }
    let fresh = target.with_extension(format!("bak.new-{}", uuid::Uuid::new_v4().simple()));
    private_file(&fresh)?;
    let written = conn.execute("VACUUM INTO ?1", [fresh.to_string_lossy().to_string()]).map_err(DbError::from);
    let placed = written.and_then(|_| std::fs::rename(&fresh, &target).map_err(DbError::from));
    if placed.is_err() {
        let _ = std::fs::remove_file(&fresh);
    }
    placed.map(|_| Some(target))
}

pub fn daily_backup(path: &Path) -> PathBuf {
    let name = path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    path.with_file_name(format!("{name}.{DAILY_BACKUP}"))
}

fn bytes_in(path: &Path) -> i64 {
    match std::fs::symlink_metadata(path) {
        Ok(meta) if meta.is_dir() => std::fs::read_dir(path)
            .map(|entries| entries.filter_map(Result::ok).map(|e| bytes_in(&e.path())).sum())
            .unwrap_or(0),
        Ok(meta) if meta.is_file() => meta.len() as i64,
        _ => 0,
    }
}

pub fn size(conn: &Connection, data_dir: &Path) -> i64 {
    let pages: i64 = conn.query_row("PRAGMA page_count", [], |r| r.get(0)).unwrap_or(0);
    let page: i64 = conn.query_row("PRAGMA page_size", [], |r| r.get(0)).unwrap_or(0);
    let file = conn.path().filter(|p| !p.is_empty()).map(PathBuf::from);
    let (wal, kept) = match &file {
        Some(file) => (
            bytes_in(Path::new(&format!("{}-wal", file.display()))),
            backups(file).iter().map(|b| bytes_in(b)).sum::<i64>() + bytes_in(&daily_backup(file)),
        ),
        None => (0, 0),
    };
    pages * page + wal + kept + bytes_in(&data_dir.join(FILES_DIR))
}

pub fn stored_text(text: &str) -> rusqlite::types::Value {
    if text.is_empty() {
        rusqlite::types::Value::Text(String::new())
    } else {
        rusqlite::types::Value::Blob(pack(text))
    }
}

pub fn read_text(row: &rusqlite::Row, index: usize) -> rusqlite::Result<String> {
    Ok(match row.get_ref(index)? {
        rusqlite::types::ValueRef::Blob(bytes) => unpack(bytes),
        rusqlite::types::ValueRef::Text(text) => String::from_utf8_lossy(text).to_string(),
        _ => String::new(),
    })
}

pub fn pack_messages(conn: &Connection) -> rusqlite::Result<usize> {
    let plain: Vec<(i64, String)> = {
        let mut stmt = conn.prepare("SELECT id, text FROM messages WHERE typeof(text) = 'text' AND text != ''")?;
        let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?;
        rows.collect::<rusqlite::Result<_>>()?
    };
    if plain.is_empty() {
        return Ok(0);
    }
    conn.execute_batch("BEGIN")?;
    for (id, text) in &plain {
        if let Err(e) = conn.execute("UPDATE messages SET text = ?2 WHERE id = ?1", rusqlite::params![id, stored_text(text)]) {
            let _ = conn.execute_batch("ROLLBACK");
            return Err(e);
        }
    }
    conn.execute_batch("COMMIT")?;
    Ok(plain.len())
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
            "engram_chats",
            "engram_messages",
            "engram_rooms",
            "world_looks",
            "books",
            "screenings",
            "plants",
            "hobby_works",
            "plant_picks",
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
        let backup = migrate(&conn, Some(&path), &next).unwrap().backup.expect("a backup is taken");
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
        assert!(migrate(&conn, Some(&path), &next).unwrap().backup.is_none(), "nothing to do twice");
    }

    #[test]
    fn only_the_last_backups_are_kept_and_the_size_counts_them_with_the_files_folder() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("w.db");
        for stamp in 1..=5 {
            std::fs::write(dir.path().join(format!("w.db.v{stamp}-{stamp}000.bak")), vec![0u8; 100]).unwrap();
        }
        std::fs::write(dir.path().join("other.db.v1-1.bak"), b"x").unwrap();
        prune_backups(&path, KEPT_BACKUPS);
        let names: Vec<String> = backups(&path).iter().map(|p| p.file_name().unwrap().to_string_lossy().to_string()).collect();
        let newest: Vec<String> = (6 - KEPT_BACKUPS as i64..=5).map(|s| format!("w.db.v{s}-{s}000.bak")).collect();
        assert_eq!(names, newest, "the oldest backups go, the newest stay");
        assert!(dir.path().join("other.db.v1-1.bak").exists(), "only this database's backups are touched");
        let conn = open(&path).unwrap();
        let bare = size(&conn, dir.path());
        let files = dir.path().join(FILES_DIR).join("sub");
        std::fs::create_dir_all(&files).unwrap();
        std::fs::write(files.join("a.bin"), vec![0u8; 4096]).unwrap();
        std::fs::write(dir.path().join(FILES_DIR).join("b.bin"), vec![0u8; 1000]).unwrap();
        assert_eq!(size(&conn, dir.path()), bare + 5096, "downloaded files and attachments count");
        let pages: i64 = conn.query_row("PRAGMA page_count", [], |r| r.get(0)).unwrap();
        let page: i64 = conn.query_row("PRAGMA page_size", [], |r| r.get(0)).unwrap();
        assert!(bare >= pages * page + 100 * KEPT_BACKUPS as i64, "the kept backups count: {bare}");
    }

    #[test]
    fn a_migration_keeps_only_the_last_backups() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("w.db");
        private_file(&path).unwrap();
        let conn = Connection::open(&path).unwrap();
        migrate(&conn, Some(&path), &MIGRATIONS[..1]).unwrap();
        for stamp in 1..=KEPT_BACKUPS {
            std::fs::write(dir.path().join(format!("w.db.v0-{stamp}.bak")), b"old").unwrap();
        }
        let next = [
            Migration { version: 1, sql: SCHEMA_V1 },
            Migration {
                version: 2,
                sql: "ALTER TABLE connections ADD COLUMN note TEXT;",
            },
        ];
        let backup = migrate(&conn, Some(&path), &next).unwrap().backup.unwrap();
        let kept = backups(&path);
        assert_eq!(kept.len(), KEPT_BACKUPS);
        assert_eq!(kept.last(), Some(&backup), "the new backup is kept");
        assert!(!dir.path().join("w.db.v0-1.bak").exists(), "the oldest is pruned");
    }

    #[test]
    fn a_database_from_a_newer_world_is_refused_and_left_as_it_was() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("w.db");
        let latest = MIGRATIONS.last().unwrap().version;
        open(&path).unwrap().execute_batch(&format!("PRAGMA user_version = {}", latest + 3)).unwrap();
        let refused = open(&path).expect_err("a newer database is refused");
        assert!(matches!(refused, DbError::Newer { found, known } if found == latest + 3 && known == latest));
        let said = refused.to_string();
        assert!(
            said.contains(&format!("schema {}", latest + 3)) && said.contains("şema") && !said.contains('{'),
            "{said}"
        );
        assert_eq!(
            version(&Connection::open(&path).unwrap()).unwrap(),
            latest + 3,
            "the newer database is untouched"
        );
        assert!(backups(&path).is_empty(), "no backup is taken of a database we did not migrate");
    }

    #[test]
    fn a_failed_migration_leaves_the_version_where_it_was() {
        let conn = Connection::open_in_memory().unwrap();
        migrate(&conn, None, MIGRATIONS).unwrap();
        let latest = MIGRATIONS.last().unwrap().version;
        let mut broken: Vec<Migration> = MIGRATIONS
            .iter()
            .map(|m| Migration {
                version: m.version,
                sql: m.sql,
            })
            .collect();
        broken.push(Migration {
            version: latest + 1,
            sql: "CREATE TABLE x (a); CREATE TABLE x (a);",
        });
        assert!(matches!(migrate(&conn, None, &broken), Err(DbError::Sql(_))));
        assert_eq!(version(&conn).unwrap(), latest);
        let x: i64 = conn.query_row("SELECT count(*) FROM sqlite_master WHERE name = 'x'", [], |r| r.get(0)).unwrap();
        assert_eq!(x, 0);
    }

    #[test]
    fn the_shipped_migrations_are_numbered_one_by_one_from_one_with_no_gap_or_twin() {
        let versions: Vec<i64> = MIGRATIONS.iter().map(|m| m.version).collect();
        let expected: Vec<i64> = (1..=MIGRATIONS.len() as i64).collect();
        assert_eq!(versions, expected, "two migrations share a number or one is missing");
        assert!(no_twin_steps(MIGRATIONS).is_ok());
    }

    #[test]
    fn a_worlds_one_speaker_moves_to_its_latest_conversation_only_and_the_world_column_goes() {
        let conn = Connection::open_in_memory().unwrap();
        let before = MIGRATIONS.iter().position(|m| m.sql == SCHEMA_SPEAKERS).unwrap();
        migrate(&conn, None, &MIGRATIONS[..before]).unwrap();
        conn.execute_batch(
            "INSERT INTO connections (id, name, base_url, mcp_token_hash, created_at) VALUES (1, 'c', 'http://x', 'h', 1);
             INSERT INTO worlds (id, connection_id, name, created_at, speaker) VALUES (1, 1, '', 1, 'Kumsal'), (2, 1, '', 1, NULL);
             INSERT INTO conversations (id, world_id, title, created_at, updated_at) VALUES (1, 1, 'a', 1, 10), (2, 1, 'b', 2, 30), (3, 1, 'c', 3, 50), (4, 2, 'd', 4, 60);
             UPDATE conversations SET deleted_at = 70 WHERE id = 3;",
        )
        .unwrap();
        migrate(&conn, None, MIGRATIONS).unwrap();
        let speakers: Vec<(i64, Option<String>, Option<String>)> = conn
            .prepare("SELECT id, speaker, speaker_source FROM conversations ORDER BY id")
            .unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .unwrap()
            .map(Result::unwrap)
            .collect();
        assert_eq!(
            speakers,
            vec![
                (1, None, None),
                (2, Some("Kumsal".into()), Some("person".into())),
                (3, None, None),
                (4, None, None)
            ],
            "only the latest open conversation of that world gets the name"
        );
        let gone: i64 = conn
            .query_row("SELECT count(*) FROM pragma_table_info('worlds') WHERE name = 'speaker'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(gone, 0);
    }

    fn table_count(conn: &Connection, names: &[&str]) -> i64 {
        names
            .iter()
            .map(|n| {
                conn.query_row("SELECT count(*) FROM sqlite_master WHERE name = ?1", [n], |r| r.get::<_, i64>(0))
                    .unwrap()
            })
            .sum()
    }

    #[test]
    fn a_migration_list_with_two_steps_of_one_number_is_refused_before_the_database_is_touched() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("w.db");
        private_file(&path).unwrap();
        let conn = Connection::open(&path).unwrap();
        migrate(&conn, Some(&path), &MIGRATIONS[..1]).unwrap();
        let twin = [
            Migration { version: 1, sql: SCHEMA_V1 },
            Migration {
                version: 2,
                sql: "CREATE TABLE a (x);",
            },
            Migration {
                version: 2,
                sql: "CREATE TABLE b (x);",
            },
        ];
        let refused = migrate(&conn, Some(&path), &twin).expect_err("twin steps are refused");
        assert!(matches!(refused, DbError::Steps { version: 2 }), "{refused}");
        let said = refused.to_string();
        assert!(
            said.contains("same number (2)") && said.contains("numarayı taşıyor (2)") && !said.contains('{'),
            "{said}"
        );
        assert_eq!(version(&conn).unwrap(), 1, "the version stays");
        assert_eq!(table_count(&conn, &["a", "b"]), 0, "no step ran");
        assert!(backups(&path).is_empty(), "no backup is taken for a refused list");
    }

    #[test]
    fn a_lower_step_that_lands_after_a_higher_one_has_run_is_still_applied_and_reported_late() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("w.db");
        private_file(&path).unwrap();
        let conn = Connection::open(&path).unwrap();
        let first = [
            Migration { version: 1, sql: SCHEMA_V1 },
            Migration {
                version: 3,
                sql: "CREATE TABLE minigames (x);",
            },
        ];
        let done = migrate(&conn, Some(&path), &first).unwrap();
        assert_eq!((done.ran, done.late), (vec![1, 3], vec![]));
        assert_eq!(version(&conn).unwrap(), 3);
        let later = [
            Migration { version: 1, sql: SCHEMA_V1 },
            Migration {
                version: 2,
                sql: "CREATE TABLE greenhouse (x);",
            },
            Migration {
                version: 3,
                sql: "CREATE TABLE minigames (x);",
            },
        ];
        let done = migrate(&conn, Some(&path), &later).unwrap();
        assert_eq!((done.ran, done.late), (vec![2], vec![2]), "the skipped lower step runs, told as late");
        assert!(done.backup.is_some(), "a backup is taken before the late step");
        assert_eq!(table_count(&conn, &["greenhouse", "minigames"]), 2);
        assert_eq!(version(&conn).unwrap(), 3, "the version stays at the highest step");
        assert_eq!(applied_steps(&conn, &later).unwrap().into_iter().collect::<Vec<_>>(), [1, 2, 3]);
        let again = migrate(&conn, Some(&path), &later).unwrap();
        assert!(again.ran.is_empty() && again.backup.is_none(), "nothing to do twice");
    }

    #[test]
    fn a_database_that_knows_only_its_user_version_keeps_every_step_up_to_it_and_runs_only_the_new_ones() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("w.db");
        private_file(&path).unwrap();
        let conn = Connection::open(&path).unwrap();
        for m in &MIGRATIONS[..3] {
            conn.execute_batch(&format!("BEGIN; {} PRAGMA user_version = {}; COMMIT;", m.sql, m.version))
                .unwrap();
        }
        assert_eq!(table_count(&conn, &[STEPS_TABLE]), 0, "an old database has no step table");
        let done = migrate(&conn, Some(&path), &MIGRATIONS[..5]).unwrap();
        assert_eq!(
            (done.ran, done.late),
            (vec![4, 5], vec![]),
            "the steps the user version covers are not run again"
        );
        assert!(done.backup.is_some());
        assert_eq!(applied_steps(&conn, MIGRATIONS).unwrap().into_iter().collect::<Vec<_>>(), [1, 2, 3, 4, 5]);
        assert_eq!(version(&conn).unwrap(), 5);
        let up_to_date = Connection::open(dir.path().join("x.db")).unwrap();
        for m in &MIGRATIONS[..2] {
            up_to_date
                .execute_batch(&format!("BEGIN; {} PRAGMA user_version = {}; COMMIT;", m.sql, m.version))
                .unwrap();
        }
        let done = migrate(&up_to_date, None, &MIGRATIONS[..2]).unwrap();
        assert!(done.ran.is_empty());
        assert_eq!(
            applied_steps(&up_to_date, MIGRATIONS).unwrap().into_iter().collect::<Vec<_>>(),
            [1, 2],
            "the steps are recorded"
        );
    }

    #[test]
    fn a_database_with_a_step_this_build_does_not_know_is_refused_as_newer_and_left_as_it_was() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("w.db");
        private_file(&path).unwrap();
        let conn = Connection::open(&path).unwrap();
        let theirs = [
            Migration { version: 1, sql: SCHEMA_V1 },
            Migration {
                version: 2,
                sql: "CREATE TABLE a (x);",
            },
            Migration {
                version: 4,
                sql: "CREATE TABLE d (x);",
            },
        ];
        migrate(&conn, Some(&path), &theirs).unwrap();
        let before = backups(&path).len();
        let ours = [
            Migration { version: 1, sql: SCHEMA_V1 },
            Migration {
                version: 2,
                sql: "CREATE TABLE a (x);",
            },
            Migration {
                version: 3,
                sql: "CREATE TABLE c (x);",
            },
        ];
        let refused = migrate(&conn, Some(&path), &ours).expect_err("an unknown step is refused");
        assert!(matches!(refused, DbError::Newer { found: 4, known: 3 }), "{refused}");
        assert_eq!(table_count(&conn, &["c"]), 0);
        assert_eq!(backups(&path).len(), before, "no backup is taken of a database we did not migrate");
    }

    #[test]
    fn message_texts_are_kept_packed_old_plain_ones_are_packed_on_open_and_search_still_finds_them() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("w.db");
        let (conversation, old) = {
            let conn = open(&path).unwrap();
            let c = crate::store::add_connection(&conn, "a", "http://a", "h").unwrap();
            let w = crate::store::add_world(&conn, c, None).unwrap();
            let conversation = crate::store::add_conversation(&conn, w, "t").unwrap();
            conn.execute(
                "INSERT INTO messages (conversation_id, seq, role, text, status, created_at) VALUES (?1, 1, 'person', 'eski düz metin', 'done', 1)",
                [conversation],
            )
            .unwrap();
            let old = conn.last_insert_rowid();
            crate::messages::index(&conn, old, "eski düz metin").unwrap();
            (conversation, old)
        };
        let conn = open(&path).unwrap();
        let fresh = crate::store::add_message(
            &conn,
            conversation,
            crate::protocol::Role::Agent,
            "Kırmızı bir gemi",
            crate::protocol::MessageStatus::Done,
            None,
        )
        .unwrap();
        let empty = crate::store::add_message(
            &conn,
            conversation,
            crate::protocol::Role::Agent,
            "",
            crate::protocol::MessageStatus::Streaming,
            None,
        )
        .unwrap();
        for (id, text) in [(old, "eski düz metin"), (fresh, "Kırmızı bir gemi")] {
            let (kind, raw): (String, Vec<u8>) = conn
                .query_row("SELECT typeof(text), CAST(text AS BLOB) FROM messages WHERE id = ?1", [id], |r| {
                    Ok((r.get(0)?, r.get(1)?))
                })
                .unwrap();
            assert_eq!(kind, "blob", "{text}");
            assert!(raw.starts_with(&[0x28, 0xb5, 0x2f, 0xfd]), "{text} is kept as a zstd frame");
            assert_eq!(unpack(&raw), text);
        }
        let all = crate::store::messages(&conn, conversation).unwrap();
        assert_eq!(
            all.iter().map(|m| m.text.as_str()).collect::<Vec<_>>(),
            ["eski düz metin", "Kırmızı bir gemi", ""]
        );
        crate::messages::recover(&conn).unwrap();
        assert_eq!(
            crate::store::message(&conn, empty).unwrap().unwrap().status,
            crate::protocol::MessageStatus::Error
        );
        let found: Vec<i64> = {
            let mut stmt = conn
                .prepare("SELECT rowid FROM messages_fts WHERE messages_fts MATCH ?1 ORDER BY rowid")
                .unwrap();
            stmt.query_map([crate::search::fold("kırmızı")], |r| r.get(0))
                .unwrap()
                .map(Result::unwrap)
                .collect()
        };
        assert_eq!(found, vec![fresh]);
        assert_eq!(pack_messages(&conn).unwrap(), 0);
    }

    #[test]
    fn long_texts_are_packed_and_come_back_whole() {
        let text = "uzun bir sonuç ".repeat(500);
        let packed = pack(&text);
        assert!(packed.len() < text.len());
        assert_eq!(unpack(&packed), text);
    }

    fn user_tables(conn: &Connection) -> Vec<String> {
        let mut stmt = conn
            .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND sql NOT LIKE 'CREATE VIRTUAL%' ORDER BY name")
            .unwrap();
        let names: Vec<String> = stmt.query_map([], |r| r.get(0)).unwrap().map(Result::unwrap).collect();
        names
            .into_iter()
            .filter(|name| name != crate::rules::STEPS_TABLE && !names_shadow(conn, name))
            .collect()
    }

    fn names_shadow(conn: &Connection, name: &str) -> bool {
        let virtuals: Vec<String> = conn
            .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND sql LIKE 'CREATE VIRTUAL%'")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .map(Result::unwrap)
            .collect();
        virtuals.iter().any(|v| name.starts_with(&format!("{v}_")))
    }

    fn seed(conn: &Connection, rows: i64) -> Vec<(String, i64)> {
        conn.execute_batch("PRAGMA foreign_keys = OFF;").unwrap();
        let mut seeded = Vec::new();
        for table in user_tables(conn) {
            let columns: Vec<(String, String)> = conn
                .prepare(&format!("PRAGMA table_info(\"{table}\")"))
                .unwrap()
                .query_map([], |r| Ok((r.get::<_, String>(1)?, r.get::<_, String>(2)?)))
                .unwrap()
                .map(Result::unwrap)
                .collect();
            let names = columns.iter().map(|(n, _)| format!("\"{n}\"")).collect::<Vec<_>>().join(", ");
            let mut inserted = 0;
            for row in 1..=rows {
                let values = columns
                    .iter()
                    .map(|(name, kind)| {
                        let kind = kind.to_ascii_uppercase();
                        if kind.contains("INT") || kind.contains("REAL") {
                            row.to_string()
                        } else if kind.contains("BLOB") {
                            "zeroblob(4)".to_string()
                        } else if name.contains("json") || name.ends_with("_ids") || name == "data" || name == "args" {
                            "'{}'".to_string()
                        } else {
                            format!("'{name} {row}'")
                        }
                    })
                    .collect::<Vec<_>>()
                    .join(", ");
                if conn.execute(&format!("INSERT INTO \"{table}\" ({names}) VALUES ({values})"), []).is_ok() {
                    inserted += 1;
                }
            }
            if inserted > 0 {
                seeded.push((table, inserted));
            }
        }
        conn.execute_batch("PRAGMA foreign_keys = ON;").unwrap();
        seeded
    }

    fn count(conn: &Connection, table: &str) -> i64 {
        conn.query_row(&format!("SELECT count(*) FROM \"{table}\""), [], |r| r.get(0)).unwrap()
    }

    #[test]
    fn the_renamed_kinds_rows_take_their_new_ids_and_every_rename_is_migrated() {
        let conn = Connection::open_in_memory().unwrap();
        migrate(&conn, None, &MIGRATIONS[..MIGRATIONS.len() - 1]).unwrap();
        conn.execute_batch(
            "INSERT INTO connections (id, name, base_url, mcp_token_hash, created_at) VALUES (1, 'c', 'http://x', 'h', 1);
             INSERT INTO worlds (id, connection_id, created_at) VALUES (1, 1, 1);
             INSERT INTO life_activities (world_id, type, status) VALUES (1, 'galeri_painting', 'done'), (1, 'park_music', 'cut'), (1, 'coffee', 'done');
             INSERT INTO activity_log (world_id, kind, name, actor, source, status, started_at) VALUES (1, 'leisure', 'galeri_drawing', 'agent', 'engine', 'done', 1);",
        )
        .unwrap();
        migrate(&conn, None, MIGRATIONS).unwrap();
        let types: Vec<String> = conn
            .prepare("SELECT type FROM life_activities ORDER BY id")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .map(Result::unwrap)
            .collect();
        assert_eq!(types, ["galeri_view_artwork", "park_listen_music", "coffee"]);
        let name: String = conn.query_row("SELECT name FROM activity_log", [], |r| r.get(0)).unwrap();
        assert_eq!(name, "galeri_view_own_drawing");
        for (old, new) in crate::life::RENAMED {
            assert!(SCHEMA_RENAMED_KINDS.contains(&format!("type = '{new}' WHERE type = '{old}'")), "{old}");
            assert!(SCHEMA_RENAMED_KINDS.contains(&format!("name = '{new}' WHERE name = '{old}'")), "{old}");
        }
    }

    #[test]
    fn a_data_folder_from_every_older_world_opens_after_a_backup_and_keeps_its_rows() {
        let latest = MIGRATIONS.last().unwrap().version;
        for from in 1..latest {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join(crate::rules::DB_FILE);
            let seeded = {
                private_file(&path).unwrap();
                let conn = Connection::open(&path).unwrap();
                let upto: Vec<Migration> = MIGRATIONS
                    .iter()
                    .filter(|m| m.version <= from)
                    .map(|m| Migration {
                        version: m.version,
                        sql: m.sql,
                    })
                    .collect();
                migrate(&conn, None, &upto).unwrap();
                seed(&conn, 3)
            };
            assert!(
                seeded.len() * 2 >= user_tables(&Connection::open(&path).unwrap()).len(),
                "v{from}: most tables take seed rows: {seeded:?}"
            );
            let conn = open(&path).unwrap_or_else(|e| panic!("a v{from} world opens in this version: {e}"));
            assert_eq!(version(&conn).unwrap(), latest, "v{from} reaches the latest schema");
            let kept = backups(&path);
            assert_eq!(kept.len(), 1, "v{from}: one backup is taken before the upgrade");
            let old = Connection::open(&kept[0]).unwrap();
            assert_eq!(version(&old).unwrap(), from, "the backup is the v{from} database as it was");
            for (table, rows) in &seeded {
                assert_eq!(count(&old, table), *rows, "v{from}: the backup keeps {table}");
                assert_eq!(count(&conn, table), *rows, "v{from}: the upgrade keeps every row of {table}");
            }
        }
    }
}
