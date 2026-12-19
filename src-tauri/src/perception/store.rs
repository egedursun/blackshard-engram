use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;

use super::Caption;
use crate::db::IndexState;
use crate::error::AppResult;
use crate::user_data::UserData;

pub const MAX_FAILURES: i64 = 3;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Scope {
    Engram,
    Agent,
}

impl Scope {
    pub fn segments(self) -> &'static str {
        match self {
            Scope::Engram => "media_ai_segments",
            Scope::Agent => "agent_media_ai_segments",
        }
    }

    pub fn runs(self) -> &'static str {
        match self {
            Scope::Engram => "media_ai_runs",
            Scope::Agent => "agent_media_ai_runs",
        }
    }

    pub fn parent(self) -> &'static str {
        match self {
            Scope::Engram => "media_id",
            Scope::Agent => "memory_id",
        }
    }

    pub fn index_state(self) -> IndexState {
        match self {
            Scope::Engram => IndexState::Media,
            Scope::Agent => IndexState::AgentMedia,
        }
    }

    pub fn features_dir(self, data: &UserData) -> PathBuf {
        match self {
            Scope::Engram => data.media_dir.with_file_name("media-features"),
            Scope::Agent => crate::chat::chat_dir(data).join("memory-features"),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Modality {
    Visual,
    Audio,
}

impl Modality {
    pub fn as_str(self) -> &'static str {
        match self {
            Modality::Visual => "visual",
            Modality::Audio => "audio",
        }
    }

    fn parse(value: &str) -> Modality {
        if value == "visual" {
            Modality::Visual
        } else {
            Modality::Audio
        }
    }

    pub fn model(self) -> (&'static str, &'static str) {
        match self {
            Modality::Visual => (super::VISUAL_MODEL, super::VISUAL_REVISION),
            Modality::Audio => (super::AUDIO_MODEL, super::AUDIO_REVISION),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct Segment {
    pub id: String,
    pub parent_id: String,
    pub modality: Modality,
    pub window_start_ms: i64,
    pub window_end_ms: i64,
    pub caption: String,
    pub language: String,
    pub model: String,
    pub model_revision: String,
    pub indexed: bool,
    pub created_at: i64,
}

fn map_segment(r: &rusqlite::Row<'_>) -> rusqlite::Result<Segment> {
    Ok(Segment {
        id: r.get(0)?,
        parent_id: r.get(1)?,
        modality: Modality::parse(&r.get::<_, String>(2)?),
        window_start_ms: r.get(3)?,
        window_end_ms: r.get(4)?,
        caption: r.get(5)?,
        language: r.get(6)?,
        model: r.get(7)?,
        model_revision: r.get(8)?,
        indexed: r.get::<_, String>(9)? == "index",
        created_at: r.get(10)?,
    })
}

fn columns(scope: Scope) -> String {
    format!("id, {}, modality, window_start_ms, window_end_ms, caption, language, model, model_revision, source, created_at", scope.parent())
}

pub fn segments(conn: &Connection, scope: Scope, parent: &str, modality: Modality) -> AppResult<Vec<Segment>> {
    let sql = format!("SELECT {} FROM {} WHERE {} = ?1 AND modality = ?2 ORDER BY window_end_ms, window_start_ms", columns(scope), scope.segments(), scope.parent());
    let rows = conn.prepare(&sql)?.query_map(params![parent, modality.as_str()], map_segment)?.collect::<Result<_, _>>()?;
    Ok(rows)
}

pub fn indexed_segments(conn: &Connection, scope: Scope) -> AppResult<Vec<Segment>> {
    let sql = format!("SELECT {} FROM {} WHERE source = 'index' ORDER BY {}, modality, window_end_ms", columns(scope), scope.segments(), scope.parent());
    let rows = conn.prepare(&sql)?.query_map([], map_segment)?.collect::<Result<_, _>>()?;
    Ok(rows)
}

pub fn save_segments(conn: &Connection, scope: Scope, parent: &str, modality: Modality, captions: &[Caption], indexed: bool, now: i64) -> AppResult<()> {
    let (model, revision) = modality.model();
    let sql = format!(
        "INSERT INTO {} ({}) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
         ON CONFLICT({}, modality, window_start_ms, window_end_ms) DO UPDATE SET source = CASE WHEN excluded.source = 'index' THEN 'index' ELSE source END",
        scope.segments(),
        columns(scope),
        scope.parent()
    );
    let mut stmt = conn.prepare(&sql)?;
    for c in captions.iter().filter(|c| c.window_end_ms > c.window_start_ms && !c.caption.trim().is_empty()) {
        stmt.execute(params![
            crate::commands::common::new_id(),
            parent,
            modality.as_str(),
            c.window_start_ms.max(0),
            c.window_end_ms,
            c.caption.trim(),
            super::CAPTION_LANGUAGE,
            model,
            revision,
            if indexed { "index" } else { "request" },
            now
        ])?;
    }
    Ok(())
}

#[derive(Debug, Clone, Default)]
pub struct Run {
    pub status: String,
    pub file_name: Option<String>,
    pub failures: i64,
}

impl Run {
    pub fn finished(&self) -> bool {
        self.status == "done" || self.status == "absent"
    }

    pub fn blocked(&self) -> bool {
        self.status == "failed" && self.failures >= MAX_FAILURES
    }
}

pub fn runs(conn: &Connection, scope: Scope) -> AppResult<HashMap<(String, String), Run>> {
    let sql = format!("SELECT {}, stage, status, file_name, failures FROM {}", scope.parent(), scope.runs());
    let rows = conn
        .prepare(&sql)?
        .query_map([], |r| {
            Ok((
                (r.get::<_, String>(0)?, r.get::<_, String>(1)?),
                Run { status: r.get(2)?, file_name: r.get(3)?, failures: r.get(4)? },
            ))
        })?
        .collect::<Result<_, _>>()?;
    Ok(rows)
}

pub fn run(conn: &Connection, scope: Scope, parent: &str, stage: &str) -> AppResult<Option<Run>> {
    let sql = format!("SELECT status, file_name, failures FROM {} WHERE {} = ?1 AND stage = ?2", scope.runs(), scope.parent());
    Ok(conn.query_row(&sql, params![parent, stage], |r| Ok(Run { status: r.get(0)?, file_name: r.get(1)?, failures: r.get(2)? })).optional()?)
}

pub struct Finish<'a> {
    pub status: &'a str,
    pub duration_ms: Option<i64>,
    pub source_hash: Option<&'a str>,
    pub file_name: Option<&'a str>,
    pub encoder: Option<&'a str>,
    pub fingerprint: Option<&'a str>,
    pub clip_ms: Option<i64>,
    pub clips: Option<i64>,
}

pub fn finish(conn: &Connection, scope: Scope, parent: &str, stage: &str, f: &Finish<'_>, now: i64) -> AppResult<()> {
    let format = f.file_name.map(|_| super::FEATURE_FORMAT);
    let sql = format!(
        "INSERT INTO {runs} ({p}, stage, status, duration_ms, source_hash, file_name, encoder, fingerprint, format, clip_ms, clips, failures, last_error, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 0, NULL, ?12)
         ON CONFLICT({p}, stage) DO UPDATE SET status = excluded.status, duration_ms = excluded.duration_ms, source_hash = excluded.source_hash, file_name = excluded.file_name,
           encoder = excluded.encoder, fingerprint = excluded.fingerprint, format = excluded.format, clip_ms = excluded.clip_ms, clips = excluded.clips, failures = 0, last_error = NULL, updated_at = excluded.updated_at",
        runs = scope.runs(),
        p = scope.parent()
    );
    conn.execute(&sql, params![parent, stage, f.status, f.duration_ms, f.source_hash, f.file_name, f.encoder, f.fingerprint, format, f.clip_ms, f.clips, now])?;
    Ok(())
}

pub fn fail(conn: &Connection, scope: Scope, parent: &str, stage: &str, error: &str, now: i64) -> AppResult<()> {
    let sql = format!(
        "INSERT INTO {runs} ({p}, stage, status, failures, last_error, updated_at) VALUES (?1, ?2, 'failed', 1, ?3, ?4)
         ON CONFLICT({p}, stage) DO UPDATE SET status = 'failed', failures = failures + 1, last_error = excluded.last_error, updated_at = excluded.updated_at",
        runs = scope.runs(),
        p = scope.parent()
    );
    conn.execute(&sql, params![parent, stage, error, now])?;
    Ok(())
}

pub fn retry_failed(conn: &Connection, scope: Scope) -> AppResult<usize> {
    Ok(conn.execute(&format!("DELETE FROM {} WHERE status = 'failed'", scope.runs()), [])?)
}

pub fn forget_features(conn: &Connection, scope: Scope, parent: &str, stage: &str) -> AppResult<()> {
    conn.execute(&format!("DELETE FROM {} WHERE {} = ?1 AND stage = ?2", scope.runs(), scope.parent()), params![parent, stage])?;
    Ok(())
}

#[derive(Debug, Clone)]
pub struct Item {
    pub scope: Scope,
    pub id: String,
    pub video: bool,
    pub path: PathBuf,
    pub speaker: Option<String>,
    pub title: String,
    pub event_ms: i64,
}

pub fn items(data: &UserData, conn: &Connection, scope: Scope) -> AppResult<Vec<Item>> {
    match scope {
        Scope::Engram => Ok(crate::db::list_media(conn)?
            .into_iter()
            .map(|m| Item {
                scope,
                video: m.kind == "video",
                path: data.media_dir.join(&m.file_name),
                speaker: None,
                title: m.original_name,
                event_ms: m.created_at,
                id: m.id,
            })
            .collect()),
        Scope::Agent => Ok(crate::agent::all(conn, &[crate::agent::Kind::Audio, crate::agent::Kind::Video])?
            .into_iter()
            .filter_map(|r| {
                let path = crate::agent::file_path(data, &r)?;
                Some(Item { scope, video: r.kind == crate::agent::Kind::Video, path, speaker: r.speaker.clone(), title: r.title.clone().or(r.original_name.clone()).unwrap_or_default(), event_ms: r.when(), id: r.id })
            })
            .collect()),
    }
}

pub fn feature_path(data: &UserData, scope: Scope, parent: &str, mode: super::Mode) -> PathBuf {
    scope.features_dir(data).join(format!("{parent}.{}.safetensors", mode.as_str()))
}

pub fn sweep(data: &UserData, conn: &Connection, scope: Scope) -> AppResult<()> {
    let dir = scope.features_dir(data);
    let Ok(entries) = fs::read_dir(&dir) else { return Ok(()) };
    let known: HashSet<String> = conn
        .prepare(&format!("SELECT file_name FROM {} WHERE file_name IS NOT NULL", scope.runs()))?
        .query_map([], |r| r.get::<_, String>(0))?
        .collect::<Result<_, _>>()?;
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if entry.path().is_file() && !known.contains(&name) && !name.ends_with(".partial") {
            let _ = fs::remove_file(entry.path());
        }
    }
    Ok(())
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Owner {
    pub scope: Scope,
    pub id: String,
    pub speaker: Option<String>,
    pub anecdote: bool,
}

pub fn owner_of(data: &UserData, conn: &Connection, path: &Path) -> AppResult<Option<Owner>> {
    let Ok(real) = fs::canonicalize(path) else { return Ok(None) };
    let Some(parent) = real.parent() else { return Ok(None) };
    let name = real.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    if fs::canonicalize(&data.media_dir).ok().as_deref() == Some(parent) {
        let found: Option<(String, String)> = conn.query_row("SELECT id, owner_kind FROM media WHERE file_name = ?1", params![name], |r| Ok((r.get(0)?, r.get(1)?))).optional()?;
        return Ok(found.map(|(id, kind)| Owner { scope: Scope::Engram, id, speaker: None, anecdote: kind == "anecdote" }));
    }
    if fs::canonicalize(crate::agent::dir(data)).ok().as_deref() == Some(parent) {
        let found: Option<(String, Option<String>)> = conn
            .query_row("SELECT id, speaker FROM agent_memory WHERE (file_name = ?1 OR original_name = ?1) AND kind IN ('audio', 'video')", params![name], |r| Ok((r.get(0)?, r.get(1)?)))
            .optional()?;
        return Ok(found.map(|(id, speaker)| Owner { scope: Scope::Agent, id, speaker, anecdote: false }));
    }
    Ok(None)
}

pub fn inside_scope_dirs(data: &UserData, path: &Path) -> bool {
    let Ok(real) = fs::canonicalize(path) else { return false };
    [data.media_dir.clone(), crate::agent::dir(data), Scope::Engram.features_dir(data), Scope::Agent.features_dir(data)]
        .iter()
        .filter_map(|d| fs::canonicalize(d).ok())
        .any(|d| real.starts_with(d))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::perception::{Caption, Mode};

    fn tenant(tag: &str) -> (PathBuf, UserData) {
        let root = std::env::temp_dir().join(format!("bs-perception-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let profile = "0123456789abcdef0123456789abcdef";
        let data = UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap();
        (root, data)
    }

    fn recording(data: &UserData, conn: &Connection, id: &str, speaker: Option<&str>) -> PathBuf {
        fs::create_dir_all(crate::agent::dir(data)).unwrap();
        let path = crate::agent::dir(data).join(format!("{id}.mp4"));
        fs::write(&path, b"video").unwrap();
        let key = speaker.map(crate::agent::speaker_key);
        conn.execute(
            "INSERT INTO agent_memory (id, kind, source, content, file_name, speaker, speaker_key, created_at, updated_at, heard) VALUES (?1, 'video', 'chat', '', ?2, ?3, ?4, 1, 1, 'pending')",
            params![id, format!("{id}.mp4"), speaker, key],
        )
        .unwrap();
        path
    }

    mod integration {
        use super::*;

        #[test]
        fn each_file_belongs_to_one_scope_and_its_derived_data_goes_with_it() {
            let (root, data) = tenant("scopes");
            let source = root.join("tatil.mov");
            fs::write(&source, b"video").unwrap();
            let video = crate::media::import(&data, &source, "standalone", "", None, None, 1).unwrap();
            let conn = data.conn().unwrap();
            let sent = recording(&data, &conn, &"ab".repeat(16), Some("Ayşe"));

            assert_eq!(owner_of(&data, &conn, &data.media_dir.join(&video.file_name)).unwrap().map(|o| (o.scope, o.id, o.anecdote)), Some((Scope::Engram, video.id.clone(), false)));
            assert_eq!(owner_of(&data, &conn, &sent).unwrap().map(|o| (o.scope, o.speaker)), Some((Scope::Agent, Some("Ayşe".into()))));
            assert_eq!(owner_of(&data, &conn, &source).unwrap(), None, "a file outside the profile belongs to no scope");
            assert!(!inside_scope_dirs(&data, &source));
            let stray = data.media_dir.join("bilinmeyen.mp4");
            fs::write(&stray, b"x").unwrap();
            assert!(owner_of(&data, &conn, &stray).unwrap().is_none() && inside_scope_dirs(&data, &stray), "an unknown file inside the profile is refused, not treated as an outside file");

            let seen = Caption { window_start_ms: 0, window_end_ms: 16_000, caption: "Waves break on rocks.".into() };
            save_segments(&conn, Scope::Engram, &video.id, Modality::Visual, std::slice::from_ref(&seen), true, 2).unwrap();
            save_segments(&conn, Scope::Engram, &video.id, Modality::Visual, &[seen], false, 3).unwrap();
            assert_eq!(indexed_segments(&conn, Scope::Engram).unwrap().len(), 1, "asking again for an indexed window keeps it indexed and single");
            let asked = Caption { window_start_ms: 1_000, window_end_ms: 3_000, caption: "A gull lands.".into() };
            save_segments(&conn, Scope::Engram, &video.id, Modality::Visual, &[asked], false, 4).unwrap();
            assert_eq!(indexed_segments(&conn, Scope::Engram).unwrap().len(), 1, "a caption made on request is kept but not indexed");
            assert!(indexed_segments(&conn, Scope::Agent).unwrap().is_empty(), "engram captions never land in the agent's tables");

            fs::create_dir_all(Scope::Engram.features_dir(&data)).unwrap();
            let features = feature_path(&data, Scope::Engram, &video.id, Mode::Video);
            fs::write(&features, b"f").unwrap();
            let name = features.file_name().unwrap().to_string_lossy().into_owned();
            let done = Finish { status: "done", duration_ms: Some(16_000), source_hash: None, file_name: Some(&name), encoder: None, fingerprint: None, clip_ms: Some(2000), clips: Some(8) };
            finish(&conn, Scope::Engram, &video.id, "video_features", &done, 5).unwrap();
            sweep(&data, &conn, Scope::Engram).unwrap();
            assert!(features.exists(), "features a run points to survive the sweep");

            let file = crate::db::delete_media(&conn, &video.id).unwrap();
            crate::media::remove_files(&data, file);
            assert!(segments(&conn, Scope::Engram, &video.id, Modality::Visual).unwrap().is_empty() && run(&conn, Scope::Engram, &video.id, "video_features").unwrap().is_none(), "deleting the video deletes what was derived from it");
            sweep(&data, &conn, Scope::Engram).unwrap();
            assert!(!features.exists(), "and its features file");
            drop(conn);
            drop(data);
            let _ = fs::remove_dir_all(&root);
        }
    }
}
