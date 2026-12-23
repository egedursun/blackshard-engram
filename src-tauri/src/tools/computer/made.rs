use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::collections::HashSet;

use rusqlite::{params, Connection, OptionalExtension};
use tauri::AppHandle;

use crate::agent::Caller;
use crate::error::AppResult;
use crate::user_data::UserData;

pub const CHANGED_EVENT: &str = "made-file://changed";

#[derive(Debug, Clone)]
pub struct MadeFile {
    pub id: String,
    pub path: String,
    pub how: String,
    pub session_id: Option<String>,
    pub speaker: Option<String>,
    pub source: String,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone)]
pub struct Origin {
    pub session: Option<String>,
    pub speaker: Option<String>,
    pub source: String,
}

impl Origin {
    pub fn of(caller: &Caller, conn: &Connection) -> Self {
        Origin { session: caller.work_session(), speaker: caller.viewer(conn).ok().and_then(|v| v.speaker), source: caller.source().as_str().to_string() }
    }
}

fn row(r: &rusqlite::Row<'_>) -> rusqlite::Result<MadeFile> {
    Ok(MadeFile { id: r.get(0)?, path: r.get(1)?, how: r.get(2)?, session_id: r.get(3)?, speaker: r.get(4)?, source: r.get(5)?, created_at: r.get(6)?, updated_at: r.get(7)? })
}

const COLUMNS: &str = "id, path, how, session_id, speaker, source, created_at, updated_at";

pub fn key(path: &Path) -> String {
    path.components().collect::<PathBuf>().to_string_lossy().into_owned()
}

pub fn record(conn: &Connection, path: &Path, how: &str, origin: &Origin, now: i64) -> AppResult<()> {
    conn.execute(
        "INSERT INTO agent_made_files (id, path, how, session_id, speaker, source, created_at, updated_at)
         VALUES (?1, ?2, ?3, (SELECT id FROM chat_sessions WHERE id = ?4), ?5, ?6, ?7, ?7)
         ON CONFLICT(path) DO UPDATE SET how = excluded.how, session_id = COALESCE(excluded.session_id, agent_made_files.session_id),
         speaker = COALESCE(excluded.speaker, agent_made_files.speaker), source = excluded.source, updated_at = excluded.updated_at",
        params![crate::chat::store::new_id(), key(path), how, origin.session, origin.speaker, origin.source, now],
    )?;
    Ok(())
}

pub fn moved(conn: &Connection, from: &Path, to: &Path, now: i64) -> AppResult<()> {
    let from_text = key(from);
    let to_text = key(to);
    let mut stmt = conn.prepare(&format!("SELECT {COLUMNS} FROM agent_made_files"))?;
    let rows: Vec<MadeFile> = stmt.query_map([], row)?.collect::<Result<_, _>>()?;
    for file in rows {
        let Ok(rest) = Path::new(&file.path).strip_prefix(&from_text) else { continue };
        let target = if rest.as_os_str().is_empty() { PathBuf::from(&to_text) } else { Path::new(&to_text).join(rest) };
        let target = key(&target);
        conn.execute("DELETE FROM agent_made_files WHERE path = ?1 AND id != ?2", params![target, file.id])?;
        conn.execute("UPDATE agent_made_files SET path = ?1, updated_at = ?2 WHERE id = ?3", params![target, now, file.id])?;
    }
    Ok(())
}

pub fn all(conn: &Connection) -> AppResult<Vec<MadeFile>> {
    let mut stmt = conn.prepare(&format!("SELECT {COLUMNS} FROM agent_made_files ORDER BY updated_at DESC"))?;
    let rows = stmt.query_map([], row)?.collect::<Result<_, _>>()?;
    Ok(rows)
}

pub fn get(conn: &Connection, id: &str) -> AppResult<Option<MadeFile>> {
    Ok(conn.query_row(&format!("SELECT {COLUMNS} FROM agent_made_files WHERE id = ?1"), params![id], row).optional()?)
}

pub fn touch(conn: &Connection, path: &Path, now: i64) -> AppResult<bool> {
    Ok(conn.execute("UPDATE agent_made_files SET updated_at = ?1 WHERE path = ?2", params![now, key(path)])? > 0)
}

pub fn forget(conn: &Connection, id: &str) -> AppResult<bool> {
    Ok(conn.execute("DELETE FROM agent_made_files WHERE id = ?1", params![id])? > 0)
}

pub fn note<R: tauri::Runtime>(data: &Arc<UserData>, app: Option<&AppHandle<R>>, origin: &Origin, paths: &[PathBuf], how: &str) {
    if paths.is_empty() {
        return;
    }
    let Ok(conn) = data.conn() else { return };
    let now = crate::commands::now_ms();
    let mut any = false;
    for path in paths {
        any |= record(&conn, path, how, origin, now).is_ok();
    }
    if let (true, Some(app)) = (any, app) {
        crate::alerts::emit_for(app, &data.profile_id, CHANGED_EVENT, ());
    }
}

pub fn edited<R: tauri::Runtime>(data: &Arc<UserData>, app: Option<&AppHandle<R>>, path: &Path) {
    let Ok(conn) = data.conn() else { return };
    let any = touch(&conn, path, crate::commands::now_ms()).unwrap_or(false);
    if let (true, Some(app)) = (any, app) {
        crate::alerts::emit_for(app, &data.profile_id, CHANGED_EVENT, ());
    }
}

pub fn snapshot(root: &Path) -> HashSet<PathBuf> {
    let mut seen = HashSet::new();
    walk(root, &mut |path, _| {
        seen.insert(path.to_path_buf());
        true
    });
    seen
}

pub fn created(root: &Path, before: &HashSet<PathBuf>) -> Vec<PathBuf> {
    let mut out = Vec::new();
    walk(root, &mut |path, _| {
        if before.contains(path) {
            true
        } else {
            out.push(path.to_path_buf());
            false
        }
    });
    out.sort();
    out
}

fn walk(dir: &Path, visit: &mut dyn FnMut(&Path, bool) -> bool) {
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        if entry.file_name().to_string_lossy().starts_with('.') {
            continue;
        }
        let path = entry.path();
        let Ok(kind) = entry.file_type() else { continue };
        if kind.is_symlink() {
            continue;
        }
        let descend = visit(&path, kind.is_dir());
        if kind.is_dir() && descend {
            walk(&path, visit);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    mod integration {
        use super::*;

        #[test]
        fn written_files_are_kept_followed_when_moved_and_only_new_ones_count_after_a_command() {
            let conn = Connection::open_in_memory().unwrap();
            conn.execute_batch(
                "CREATE TABLE chat_sessions (id TEXT PRIMARY KEY);
             CREATE TABLE agent_made_files (id TEXT PRIMARY KEY, path TEXT NOT NULL UNIQUE, how TEXT NOT NULL, session_id TEXT REFERENCES chat_sessions(id), speaker TEXT, source TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);",
            )
            .unwrap();
            let origin = Origin { session: Some("gone".into()), speaker: Some("Ali".into()), source: "chat".into() };
            let base = std::env::temp_dir().join(format!("made-{}", crate::chat::store::new_id()));
            record(&conn, &base.join("a/plan.md"), "file", &origin, 1).unwrap();
            record(&conn, &base.join("b.txt"), "export", &origin, 2).unwrap();
            assert!(touch(&conn, &base.join("a/plan.md"), 5).unwrap() && !touch(&conn, &base.join("other.md"), 5).unwrap(), "editing counts only for a file it made");
            let kept = all(&conn).unwrap();
            let plan = kept.iter().find(|f| f.path.ends_with("plan.md")).unwrap();
            assert_eq!((kept.len(), plan.created_at, plan.updated_at, plan.session_id.as_deref()), (2, 1, 5, None));
            moved(&conn, &base.join("a"), &base.join("c"), 9).unwrap();
            assert!(all(&conn).unwrap().iter().any(|f| Path::new(&f.path) == base.join("c").join("plan.md")), "moving a folder carries the files made in it");

            let root = base.join("work");
            std::fs::create_dir_all(root.join("repo/src")).unwrap();
            std::fs::write(root.join("repo/src/main.rs"), "x").unwrap();
            let before = snapshot(&root);
            std::fs::write(root.join("repo/src/main.rs"), "changed").unwrap();
            std::fs::write(root.join("repo/video.mp4"), "x").unwrap();
            std::fs::create_dir_all(root.join("site/assets")).unwrap();
            std::fs::write(root.join("site/assets/a.css"), "x").unwrap();
            std::fs::write(root.join(".DS_Store"), "x").unwrap();
            assert_eq!(created(&root, &before), vec![root.join("repo/video.mp4"), root.join("site")], "a changed file is not new, a new folder is one entry, hidden files don't count");
            let _ = std::fs::remove_dir_all(&base);
        }
    }
}
