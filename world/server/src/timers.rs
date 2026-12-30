use rusqlite::{params, Connection, OptionalExtension};

type Sql<T> = rusqlite::Result<T>;

pub const SCHEMA: &str = "
CREATE TABLE life_timers (
    world_id INTEGER NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
    timer TEXT NOT NULL,
    value INTEGER NOT NULL,
    at INTEGER NOT NULL,
    PRIMARY KEY (world_id, timer)
);
";

pub fn get(conn: &Connection, world: i64, timer: &str) -> Sql<Option<(i64, i64)>> {
    conn.query_row(
        "SELECT value, at FROM life_timers WHERE world_id = ?1 AND timer = ?2",
        params![world, timer],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )
    .optional()
}

pub fn set(conn: &Connection, world: i64, timer: &str, value: i64, at: i64) -> Sql<()> {
    conn.execute(
        "INSERT INTO life_timers (world_id, timer, value, at) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(world_id, timer) DO UPDATE SET value = excluded.value, at = excluded.at",
        params![world, timer, value, at],
    )
    .map(|_| ())
}

pub fn freeze(conn: &Connection, world: i64, ms: i64) -> Sql<bool> {
    if ms <= 0 {
        return Ok(false);
    }
    conn.execute("UPDATE plants SET watered_at = watered_at + ?2 WHERE world_id = ?1", params![world, ms])?;
    conn.execute("UPDATE life_timers SET at = at + ?2 WHERE world_id = ?1", params![world, ms])?;
    crate::chores::freeze(conn, world, ms)
}

#[cfg(test)]
mod tests {
    use super::*;

    const FROZEN: [(&str, &str); 7] = [
        ("chores", "since"),
        ("chores", "done_at"),
        ("chores", "late_since"),
        ("chores", "worst_since"),
        ("plants", "watered_at"),
        ("life_timers", "at"),
        ("needs", "updated_at"),
    ];

    const RECORDS: [(&str, &str); 42] = [
        ("activity_log", "ended_at"),
        ("activity_log", "started_at"),
        ("attachments", "created_at"),
        ("books", "read_at"),
        ("books", "started_at"),
        ("connections", "created_at"),
        ("conversations", "created_at"),
        ("conversations", "deleted_at"),
        ("conversations", "updated_at"),
        ("engram_chats", "created_at"),
        ("engram_rooms", "updated_at"),
        ("files", "created_at"),
        ("games", "created_at"),
        ("games", "ended_at"),
        ("games", "updated_at"),
        ("hobby_works", "made_at"),
        ("hook_events", "received_at"),
        ("jobs", "ended_at"),
        ("jobs", "started_at"),
        ("leftovers", "told_at"),
        ("life_activities", "ended_at"),
        ("life_activities", "noted_at"),
        ("life_activities", "requested_at"),
        ("life_activities", "started_at"),
        ("messages", "created_at"),
        ("messages", "ended_at"),
        ("plant_picks", "picked_at"),
        ("profiles", "read_at"),
        ("quiet_texts", "created_at"),
        ("robot_reads", "read_at"),
        ("robot_reports", "created_at"),
        ("robot_reports", "delivered_at"),
        ("robot_reports", "end_at"),
        ("robot_reports", "ended_at"),
        ("robot_reports", "read_at"),
        ("schema_steps", "applied_at"),
        ("screenings", "watched_at"),
        ("summary_parts", "created_at"),
        ("world_keys", "added_at"),
        ("world_keys", "invalid_at"),
        ("world_looks", "updated_at"),
        ("worlds", "created_at"),
    ];

    fn timed(column: &str) -> bool {
        column == "at" || column.ends_with("_at") || column.contains("since") || column.ends_with("_until")
    }

    fn time_columns(conn: &Connection) -> Vec<(String, String)> {
        let mut tables = conn.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").unwrap();
        let tables: Vec<String> = tables.query_map([], |r| r.get(0)).unwrap().map(Result::unwrap).collect();
        let mut found = Vec::new();
        for t in tables {
            let mut cols = conn.prepare(&format!("SELECT name FROM pragma_table_info('{t}')")).unwrap();
            let cols: Vec<String> = cols.query_map([], |r| r.get(0)).unwrap().map(Result::unwrap).collect();
            found.extend(cols.into_iter().filter(|c| timed(c)).map(|c| (t.clone(), c)));
        }
        found
    }

    #[test]
    fn every_stored_time_is_either_frozen_with_the_needs_or_a_record_of_when_something_happened() {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::migrate(&conn, None, crate::db::MIGRATIONS).unwrap();
        for (t, c) in time_columns(&conn) {
            let listed = |l: &[(&str, &str)]| l.iter().any(|(lt, lc)| *lt == t && *lc == c);
            assert!(
                listed(&FROZEN) != listed(&RECORDS),
                "{t}.{c} is a new stored time: a timer that ages the life must move in timers::freeze and be listed in FROZEN, a record of when something happened goes in RECORDS"
            );
        }
        for (t, c) in FROZEN.iter().chain(RECORDS.iter()) {
            assert!(time_columns(&conn).iter().any(|(ft, fc)| ft == t && fc == c), "{t}.{c} is listed but gone");
        }
    }

    #[test]
    fn a_freeze_moves_every_frozen_time_of_that_home_by_the_span_and_nothing_of_another_home() {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::migrate(&conn, None, crate::db::MIGRATIONS).unwrap();
        let c = crate::store::add_connection(&conn, "a", "http://a", "h").unwrap();
        let home = crate::store::add_world(&conn, c, Some("p")).unwrap();
        let other = crate::store::add_world(&conn, c, Some("q")).unwrap();
        for w in [home, other] {
            crate::greenhouse::load(&conn, w, 1_000).unwrap();
            set(&conn, w, "drunk", 3, 2_000).unwrap();
            crate::activity::save_needs(&conn, w, &crate::needs::KEYS, &[50.0; crate::needs::COUNT], 3_000).unwrap();
            // A piled chore, so every time anchor of a chore is set and has to move through the store.
            let mut piled = crate::chores::load(&conn, w).unwrap();
            piled[0].since = Some(3_000);
            piled[0].late_since = Some(3_500);
            piled[0].worst_since = Some(4_000);
            crate::chores::save(&conn, w, &piled, &[0]).unwrap();
        }
        let chores_before = crate::chores::load(&conn, home).unwrap();
        let elsewhere = crate::chores::load(&conn, other).unwrap();
        let watered = |w: i64| -> Vec<i64> {
            let mut stmt = conn.prepare("SELECT watered_at FROM plants WHERE world_id = ?1 ORDER BY plant").unwrap();
            stmt.query_map([w], |r| r.get(0)).unwrap().map(Result::unwrap).collect()
        };
        assert!(!freeze(&conn, home, 0).unwrap());
        assert!(freeze(&conn, home, 500).unwrap());
        assert!(watered(home).iter().all(|at| *at == 1_500), "{:?}", watered(home));
        assert_eq!(get(&conn, home, "drunk").unwrap(), Some((3, 2_500)));
        assert_eq!(crate::chores::load(&conn, home).unwrap(), chores_before.map(|s| s.shifted(500)));
        let piled = &crate::chores::load(&conn, home).unwrap()[0];
        assert_eq!(
            (piled.since, piled.late_since, piled.worst_since),
            (Some(3_500), Some(4_000), Some(4_500)),
            "the takeover clock of a piled chore moves with the closed span"
        );
        assert!(watered(other).iter().all(|at| *at == 1_000));
        assert_eq!(get(&conn, other, "drunk").unwrap(), Some((3, 2_000)));
        assert_eq!(crate::chores::load(&conn, other).unwrap(), elsewhere);
        assert_eq!(crate::chores::load(&conn, other).unwrap()[0].worst_since, Some(4_000));
    }
}
