use std::collections::BTreeMap;
use std::path::Path;

use rusqlite::{params, Connection};

use crate::error::AppResult;

const MAX_BYTES: u64 = 20 * 1024 * 1024;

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

pub fn changed_since(conn: &Connection, session: &str, since: i64) -> AppResult<Vec<String>> {
    let mut stmt = conn.prepare("SELECT DISTINCT path FROM agent_file_checkpoints WHERE session_id = ?1 AND created_at >= ?2 ORDER BY path")?;
    let rows = stmt.query_map(params![session, since], |r| r.get::<_, String>(0))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn restore(conn: &Connection, session: &str, since: i64) -> AppResult<Vec<String>> {
    let mut stmt = conn.prepare("SELECT path, existed, content FROM agent_file_checkpoints WHERE session_id = ?1 AND created_at >= ?2 ORDER BY created_at, id")?;
    let rows = stmt.query_map(params![session, since], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)? != 0, r.get::<_, Option<Vec<u8>>>(2)?)))?;
    let mut first: BTreeMap<String, (bool, Option<Vec<u8>>)> = BTreeMap::new();
    for row in rows {
        let (path, existed, content) = row?;
        first.entry(path).or_insert((existed, content));
    }
    drop(stmt);
    let mut restored = Vec::new();
    for (path, (existed, content)) in first {
        let target = Path::new(&path);
        let done = if existed {
            let temp = target.with_file_name(format!(".{}.blackshard-restore", target.file_name().map(|n| n.to_string_lossy()).unwrap_or_default()));
            std::fs::write(&temp, content.unwrap_or_default()).and_then(|_| std::fs::rename(&temp, target)).is_ok()
        } else {
            !target.exists() || std::fs::remove_file(target).is_ok()
        };
        if done {
            restored.push(path);
        }
    }
    discard(conn, session, since)?;
    Ok(restored)
}

pub fn discard(conn: &Connection, session: &str, since: i64) -> AppResult<()> {
    conn.execute("DELETE FROM agent_file_checkpoints WHERE session_id = ?1 AND created_at >= ?2", params![session, since])?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rewinding_puts_files_back_as_they_were() {
        let root = std::env::temp_dir().join(format!("bs-ckpt-{}", std::process::id()));
        std::fs::create_dir_all(&root).unwrap();
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("CREATE TABLE agent_file_checkpoints (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT, path TEXT, existed INTEGER, content BLOB, created_at INTEGER);").unwrap();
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
}
