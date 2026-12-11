use std::collections::BTreeMap;

use serde::Serialize;

use crate::error::AppResult;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrainStats {
    pub answered: BTreeMap<String, i64>,
    pub experience_words: i64,
    pub writing_words: i64,
    pub memories: i64,
    pub photos: i64,
    pub videos: i64,
    pub audios: i64,
    pub people: i64,
    pub anecdotes: i64,
    pub voice: bool,
    pub face: bool,
    pub body: bool,
    pub dna: bool,
    pub last_export: Option<i64>,
}

pub fn stats(conn: &rusqlite::Connection) -> AppResult<BrainStats> {
    let mut answered = BTreeMap::new();
    let mut stmt = conn.prepare("SELECT substr(question_id, 1, 3), COUNT(*) FROM answers GROUP BY 1")?;
    for row in stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))? {
        let (section, n) = row?;
        answered.insert(section, n);
    }
    let one = |sql: &str| -> AppResult<i64> { Ok(conn.query_row(sql, [], |r| r.get::<_, i64>(0))?) };
    Ok(BrainStats {
        answered,
        experience_words: one("SELECT COALESCE(SUM(word_count), 0) FROM experiences WHERE status = 'ready'")?,
        writing_words: one("SELECT COALESCE(SUM(word_count), 0) FROM writings")?,
        memories: one("SELECT COUNT(*) FROM memories")?,
        photos: one("SELECT COUNT(*) FROM photos WHERE owner_kind NOT IN ('person', 'anecdote')")?,
        videos: one("SELECT COUNT(*) FROM media WHERE kind = 'video'")?,
        audios: one("SELECT COUNT(*) FROM media WHERE kind = 'audio'")?,
        people: one(
            "SELECT COUNT(*) FROM people p WHERE p.relation IS NOT NULL OR p.description IS NOT NULL
                OR EXISTS (SELECT 1 FROM anecdote_tellers t WHERE t.person_id = p.id)
                OR EXISTS (SELECT 1 FROM experience_speakers s WHERE s.person_id = p.id)",
        )?,
        anecdotes: one("SELECT COUNT(*) FROM anecdotes")?,
        voice: one("SELECT COUNT(*) FROM voice_clone")? > 0,
        face: one("SELECT COUNT(*) FROM face_clone")? > 0,
        body: one("SELECT COUNT(*) FROM body_clone")? > 0,
        dna: one("SELECT COUNT(*) FROM dna_files WHERE analyzed_at IS NOT NULL")? > 0,
        last_export: crate::db::get_setting(conn, "engram.last_export")?.and_then(|v| v.parse().ok()),
    })
}
