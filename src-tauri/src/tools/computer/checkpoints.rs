use std::path::{Path, PathBuf};

use rusqlite::{params, Connection};

use crate::error::AppResult;

const MAX_BYTES: u64 = crate::rules::LOCAL.checkpoint_mb as u64 * 1024 * 1024;

type Row = (String, bool, Option<Vec<u8>>, Option<String>);

pub fn save(conn: &Connection, session: &str, path: &Path, now: i64) -> AppResult<()> {
    let real = super::real_path(path);
    let existed = real.is_file();
    if existed && std::fs::metadata(&real).map(|m| m.len()).unwrap_or(u64::MAX) > MAX_BYTES {
        return Ok(());
    }
    let content = if existed { Some(std::fs::read(&real)?) } else { None };
    conn.execute(
        "INSERT INTO agent_file_checkpoints (session_id, path, existed, content, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![session, real.to_string_lossy(), existed as i64, content, now],
    )?;
    Ok(())
}

pub fn moved(conn: &Connection, session: &str, from: &Path, to: &Path, now: i64) -> AppResult<()> {
    conn.execute(
        "INSERT INTO agent_file_checkpoints (session_id, path, existed, content, moved_to, created_at) VALUES (?1, ?2, 1, NULL, ?3, ?4)",
        params![session, from.to_string_lossy(), to.to_string_lossy(), now],
    )?;
    Ok(())
}

pub fn changed_since(conn: &Connection, session: &str, since: i64) -> AppResult<Vec<String>> {
    let mut stmt = conn.prepare("SELECT DISTINCT path FROM agent_file_checkpoints WHERE session_id = ?1 AND created_at >= ?2 ORDER BY path")?;
    let rows = stmt.query_map(params![session, since], |r| r.get::<_, String>(0))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn relocate(from: &Path, to: &Path) -> std::io::Result<()> {
    if let Some(parent) = to.parent() {
        std::fs::create_dir_all(parent)?;
    }
    if std::fs::rename(from, to).is_ok() {
        return Ok(());
    }
    copy_all(from, to)?;
    if from.is_dir() {
        std::fs::remove_dir_all(from)
    } else {
        std::fs::remove_file(from)
    }
}

fn copy_all(from: &Path, to: &Path) -> std::io::Result<()> {
    if from.is_dir() {
        std::fs::create_dir_all(to)?;
        for entry in std::fs::read_dir(from)? {
            let entry = entry?;
            copy_all(&entry.path(), &to.join(entry.file_name()))?;
        }
        Ok(())
    } else {
        std::fs::copy(from, to).map(|_| ())
    }
}

pub fn restore(conn: &Connection, session: &str, since: i64) -> AppResult<Vec<String>> {
    let mut stmt = conn.prepare("SELECT path, existed, content, moved_to FROM agent_file_checkpoints WHERE session_id = ?1 AND created_at >= ?2 ORDER BY created_at DESC, id DESC")?;
    let rows: Vec<Row> = stmt.query_map(params![session, since], |r| Ok((r.get(0)?, r.get::<_, i64>(1)? != 0, r.get(2)?, r.get(3)?)))?.collect::<Result<_, _>>()?;
    drop(stmt);
    let mut restored: Vec<String> = Vec::new();
    for (path, existed, content, moved_to) in rows {
        let target = Path::new(&path);
        let done = match moved_to {
            Some(to) => {
                let away = PathBuf::from(&to);
                !away.exists() && target.exists() || (away.exists() && !target.exists() && relocate(&away, target).is_ok())
            }
            None if existed => {
                let temp = target.with_file_name(format!(".{}.blackshard-restore", target.file_name().map(|n| n.to_string_lossy()).unwrap_or_default()));
                target.parent().is_none_or(|p| std::fs::create_dir_all(p).is_ok()) && std::fs::write(&temp, content.unwrap_or_default()).and_then(|_| std::fs::rename(&temp, target)).is_ok()
            }
            None => !target.exists() || std::fs::remove_file(target).is_ok(),
        };
        if done && !restored.contains(&path) {
            restored.push(path);
        }
    }
    restored.sort();
    discard(conn, session, since)?;
    Ok(restored)
}

pub fn discard(conn: &Connection, session: &str, since: i64) -> AppResult<()> {
    let mut stmt = conn.prepare("SELECT moved_to FROM agent_file_checkpoints WHERE session_id = ?1 AND created_at >= ?2 AND moved_to IS NOT NULL")?;
    let away: Vec<String> = stmt.query_map(params![session, since], |r| r.get(0))?.collect::<Result<_, _>>()?;
    drop(stmt);
    conn.execute("DELETE FROM agent_file_checkpoints WHERE session_id = ?1 AND created_at >= ?2", params![session, since])?;
    for path in away {
        forget_held(Path::new(&path));
    }
    Ok(())
}

pub fn held_dir(data: &crate::user_data::UserData) -> PathBuf {
    crate::chat::chat_dir(data).join("deleted")
}

fn forget_held(path: &Path) {
    let Some(holder) = path.parent().filter(|p| p.parent().and_then(Path::file_name).is_some_and(|n| n == "deleted")) else { return };
    let _ = std::fs::remove_dir_all(holder);
}

pub fn sweep_held(data: &crate::user_data::UserData, conn: &Connection) -> AppResult<()> {
    let Ok(entries) = std::fs::read_dir(held_dir(data)) else { return Ok(()) };
    let mut stmt = conn.prepare("SELECT moved_to FROM agent_file_checkpoints WHERE moved_to IS NOT NULL")?;
    let kept: Vec<String> = stmt.query_map([], |r| r.get(0))?.collect::<Result<_, _>>()?;
    for entry in entries.flatten() {
        let holder = entry.path();
        if !kept.iter().any(|k| Path::new(k).starts_with(&holder)) {
            let _ = std::fs::remove_dir_all(&holder);
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn table() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("CREATE TABLE agent_file_checkpoints (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT, path TEXT, existed INTEGER, content BLOB, moved_to TEXT, created_at INTEGER);").unwrap();
        conn
    }

    mod integration {
        use super::*;

        #[test]
        fn rewinding_puts_files_back_as_they_were() {
            let root = std::env::temp_dir().join(format!("bs-ckpt-{}", std::process::id()));
            std::fs::create_dir_all(&root).unwrap();
            let conn = table();
            let kept = root.join("liste.md");
            let made = root.join("yeni.md");
            std::fs::write(&kept, "süt\r\n").unwrap();
            save(&conn, "s", &kept, 10).unwrap();
            std::fs::write(&kept, "süt\r\nekmek\r\n").unwrap();
            save(&conn, "s", &kept, 20).unwrap();
            std::fs::write(&kept, "süt\r\nekmek\r\nerik\r\n").unwrap();
            save(&conn, "s", &made, 20).unwrap();
            std::fs::write(&made, "x").unwrap();
            assert_eq!(changed_since(&conn, "s", 15).unwrap().len(), 2);
            let restored = restore(&conn, "s", 15).unwrap();
            assert_eq!(restored.len(), 2);
            assert_eq!(std::fs::read_to_string(&kept).unwrap(), "süt\r\nekmek\r\n", "back to how it was before that point, bytes intact");
            assert!(!made.exists(), "a file made after that point is removed");
            assert_eq!(changed_since(&conn, "s", 0).unwrap().len(), 1, "earlier checkpoints stay");
            let _ = std::fs::remove_dir_all(&root);
        }

        #[test]
        fn rewinding_brings_back_moved_and_deleted_folders_in_the_right_order() {
            let root = std::env::temp_dir().join(format!("bs-ckpt-move-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&root);
            std::fs::create_dir_all(root.join("proje/alt")).unwrap();
            std::fs::write(root.join("proje/alt/not.txt"), "ilk").unwrap();
            let conn = table();
            let (a, b) = (root.join("proje"), root.join("arsiv/proje"));
            relocate(&a, &b).unwrap();
            moved(&conn, "s", &a, &b, 10).unwrap();
            save(&conn, "s", &b.join("alt/not.txt"), 11).unwrap();
            std::fs::write(b.join("alt/not.txt"), "değişti").unwrap();
            let held = root.join("deleted/x/proje");
            relocate(&b, &held).unwrap();
            moved(&conn, "s", &b, &held, 12).unwrap();
            assert!(!a.exists() && !b.exists());
            restore(&conn, "s", 0).unwrap();
            assert_eq!(std::fs::read_to_string(a.join("alt/not.txt")).unwrap(), "ilk", "deleted, edited and moved: all undone, newest first");
            assert!(!b.exists() && !held.exists());
            let _ = std::fs::remove_dir_all(&root);
        }
    }
}
