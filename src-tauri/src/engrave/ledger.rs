use std::collections::BTreeMap;

use rusqlite::Connection;
use sha2::{Digest, Sha256};

use crate::error::AppResult;

pub type Ledger = BTreeMap<String, String>;

pub const MIN_THRESHOLD: usize = 20;

fn print(parts: &[&str]) -> String {
    let mut hasher = Sha256::new();
    for part in parts {
        hasher.update(part.as_bytes());
        hasher.update([0u8]);
    }
    hex::encode(&hasher.finalize()[..12])
}

fn text(edited: Option<&str>, raw: Option<&str>) -> String {
    edited.or(raw).unwrap_or("").trim().to_string()
}

pub fn collect(conn: &Connection) -> AppResult<Vec<(String, Vec<String>)>> {
    let mut out: Vec<(String, Vec<String>)> = Vec::new();
    for row in crate::db::list_answers(conn)? {
        let body = text(row.edited_text.as_deref(), row.raw_text.as_deref());
        if !body.is_empty() {
            out.push((format!("answer:{}", row.question_id), vec![body]));
        }
    }
    for row in crate::memory::list_entries(conn, crate::memory::Book::Memories)? {
        let body = text(row.edited_text.as_deref(), row.raw_text.as_deref());
        if !body.is_empty() {
            out.push((format!("memory:{}", row.id), vec![row.date_spec.clone(), body]));
        }
    }
    for row in crate::writing::list(conn)? {
        if row.body.trim().is_empty() {
            continue;
        }
        out.push((
            format!("writing:{}", row.id),
            vec![row.title.clone().unwrap_or_default(), row.category.clone(), row.platform.clone().unwrap_or_default(), row.written_on.clone().unwrap_or_default(), row.body.trim().to_string()],
        ));
    }
    let mut stmt = conn.prepare(
        "SELECT e.id, e.occurred_on, COALESCE(e.start_time, ''), e.updated_at, COALESCE(e.word_count, 0),
                COALESCE((SELECT group_concat(sig, '|') FROM (
                    SELECT s.speaker || ':' || COALESCE(s.label, '') || ':' || COALESCE(p.name, '') || ':' || s.is_self AS sig
                    FROM experience_speakers s LEFT JOIN people p ON p.id = s.person_id
                    WHERE s.experience_id = e.id ORDER BY s.speaker)), '')
         FROM experiences e WHERE e.status = 'ready' AND COALESCE(e.word_count, 0) > 0",
    )?;
    let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, i64>(3)?, r.get::<_, i64>(4)?, r.get::<_, String>(5)?)))?;
    for row in rows {
        let (id, occurred_on, start, updated, words, speakers) = row?;
        out.push((format!("experience:{id}"), vec![occurred_on, start, updated.to_string(), words.to_string(), speakers]));
    }
    let people_on = crate::tools::registry::people_enabled_in(conn);
    let tellers = crate::people::tellers(conn)?;
    for row in crate::memory::list_entries(conn, crate::memory::Book::Anecdotes)?.into_iter().filter(|_| people_on) {
        let body = text(row.edited_text.as_deref(), row.raw_text.as_deref());
        if !body.is_empty() {
            let teller = tellers.get(&row.id).map(|t| t.name.clone()).unwrap_or_default();
            out.push((format!("anecdote:{}", row.id), vec![row.date_spec.clone(), teller, body]));
        }
    }
    let blank = |v: &Option<String>| v.as_deref().is_none_or(|t| t.trim().is_empty());
    for p in crate::people::list(conn)?.into_iter().filter(|_| people_on).filter(|p| !(blank(&p.relation) && blank(&p.description) && blank(&p.nickname) && p.anecdotes == 0 && p.experiences == 0)) {
        let dates = p.dates.iter().map(crate::search::people_index::date_text).collect::<Vec<_>>().join("|");
        out.push((
            format!("person:{}", p.id),
            vec![p.name.clone(), p.nickname.clone().unwrap_or_default(), p.relation.clone().unwrap_or_default(), p.title.clone().unwrap_or_default(), p.organization.clone().unwrap_or_default(), p.description.clone().unwrap_or_default(), dates],
        ));
    }
    for row in crate::db::list_photos(conn)? {
        out.push((format!("photo:{}", row.id), vec![row.owner_kind.clone(), row.owner_key.clone(), row.caption.as_deref().unwrap_or("").trim().to_string(), row.taken_on.clone().unwrap_or_default()]));
    }
    Ok(out)
}

pub fn digest(rows: Vec<(String, Vec<String>)>) -> Ledger {
    rows.into_iter()
        .map(|(key, parts)| {
            let parts: Vec<&str> = parts.iter().map(String::as_str).collect();
            (key, print(&parts))
        })
        .collect()
}

pub fn snapshot(conn: &Connection) -> AppResult<Ledger> {
    Ok(digest(collect(conn)?))
}

pub fn changes(before: &Ledger, now: &Ledger) -> usize {
    let changed_or_removed = before.iter().filter(|(key, print)| now.get(*key) != Some(*print)).count();
    let added = now.keys().filter(|key| !before.contains_key(*key)).count();
    changed_or_removed + added
}

pub fn threshold(records: usize) -> usize {
    records.div_ceil(10).max(MIN_THRESHOLD)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ledger(items: &[(&str, &str)]) -> Ledger {
        items.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect()
    }

    #[test]
    fn every_added_edited_or_removed_record_counts_once() {
        let before = ledger(&[("answer:C01-001", "a"), ("memory:x", "b"), ("photo:p", "c"), ("writing:w", "d")]);
        assert_eq!(changes(&before, &before), 0);
        let now = ledger(&[("answer:C01-001", "a2"), ("memory:x", "b"), ("photo:q", "c"), ("writing:w", "d"), ("experience:e", "e")]);
        assert_eq!(changes(&before, &now), 4, "one edit, one removal, two additions");
    }

    #[test]
    fn the_threshold_is_ten_percent_of_the_records_with_a_floor() {
        assert_eq!(threshold(0), 20);
        assert_eq!(threshold(40), 20);
        assert_eq!(threshold(500), 50);
        assert_eq!(threshold(2968), 297);
        assert_eq!(threshold(201), 21);
    }

    mod integration {
        use super::*;

        #[test]
        fn naming_a_speaker_or_a_person_changes_a_conversation_without_reading_its_transcript() {
            let dir = std::env::temp_dir().join(format!("bs-ledger-{}", uuid::Uuid::new_v4().simple()));
            std::fs::create_dir_all(&dir).unwrap();
            let conn = crate::db::open(&dir.join("t.db")).unwrap();
            let id = "a".repeat(32);
            let person = "b".repeat(32);
            conn.execute_batch(&format!(
                "INSERT INTO experiences (id, occurred_on, source, status, word_count, created_at, updated_at) VALUES ('{id}', '2026-11-02', 'text', 'ready', 40, 1, 1);
             INSERT INTO experiences (id, occurred_on, source, status, word_count, created_at, updated_at) VALUES ('{}', '2026-11-03', 'text', 'processing', 0, 1, 1);
             INSERT INTO experience_speakers (experience_id, speaker, is_self) VALUES ('{id}', 'S1', 1), ('{id}', 'S2', 0);",
                "c".repeat(32)
            ))
            .unwrap();
            conn.execute_batch(&format!(
                "INSERT INTO people (id, name, relation, source, created_at, updated_at) VALUES ('{person}', 'Cem', 'arkadaşım', 'manual', 1, 1);
             INSERT INTO people (id, name, source, created_at, updated_at) VALUES ('{}', 'Rehberdeki biri', 'vcard', 1, 1);",
                "d".repeat(32)
            ))
            .unwrap();
            let first = snapshot(&conn).unwrap();
            assert_eq!(first.keys().filter(|k| k.starts_with("person:")).count(), 1, "a bare contact says nothing about the person and does not make the identity card stale");
            let entries = serde_json::json!([{ "id": "people", "enabled": false }]);
            crate::db::set_setting(&conn, crate::tools::registry::SETTING, &entries.to_string()).unwrap();
            assert!(collect(&conn).unwrap().iter().all(|(k, _)| !k.starts_with("person:")), "with People off the identity card does not count people it cannot see");
            conn.execute("DELETE FROM settings WHERE key = ?1", [crate::tools::registry::SETTING]).unwrap();
            assert_eq!(first.keys().filter(|k| k.starts_with("experience:")).count(), 1, "only finished conversations count");
            conn.execute_batch(&format!("UPDATE experience_speakers SET person_id = '{person}' WHERE speaker = 'S2';")).unwrap();
            let named = snapshot(&conn).unwrap();
            assert_eq!(changes(&first, &named), 1);
            conn.execute("UPDATE people SET name = 'Cem Baran' WHERE id = ?1", [&person]).unwrap();
            assert_eq!(changes(&named, &snapshot(&conn).unwrap()), 2, "the person's card and the conversation that names them");
            drop(conn);
            let _ = std::fs::remove_dir_all(dir);
        }
    }
}
