use std::collections::{HashMap, HashSet};
use std::path::PathBuf;

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use super::{clean_speaker, speaker_key, Viewer};
use crate::db::{self, IndexState};
use crate::error::AppResult;
use crate::i18n::Lang;
use crate::search::indexer::Client;
use crate::search::schema;
use crate::user_data::UserData;

pub const CHANGED_EVENT: &str = "song://changed";
pub const VERSION: u32 = 1;
const INDEX_SETTING: &str = "search.song_index";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Song {
    pub id: String,
    pub session_id: Option<String>,
    pub speaker: Option<String>,
    pub source: String,
    pub reason: String,
    pub title: String,
    pub style: String,
    pub lyrics: Option<String>,
    pub language: Option<String>,
    pub voice: String,
    pub about: Option<String>,
    pub bpm: Option<i64>,
    pub keyscale: Option<String>,
    pub timesignature: Option<String>,
    pub duration_ms: i64,
    pub seed: i64,
    pub model: String,
    pub revision: String,
    #[serde(skip)]
    pub file_name: String,
    pub byte_size: i64,
    pub message_id: Option<String>,
    pub created_at: i64,
    pub recorded: Option<bool>,
    pub lines: Option<Vec<LyricLine>>,
}

pub use crate::musicgen::LyricLine;

const COLUMNS: &str = "id, session_id, speaker, source, reason, title, style, lyrics, language, voice, about, bpm, keyscale, timesignature, duration_ms, seed, model, revision, file_name, byte_size, message_id, created_at, recorded, lines";

fn map(r: &rusqlite::Row<'_>) -> rusqlite::Result<Song> {
    Ok(Song {
        id: r.get(0)?,
        session_id: r.get(1)?,
        speaker: r.get(2)?,
        source: r.get(3)?,
        reason: r.get(4)?,
        title: r.get(5)?,
        style: r.get(6)?,
        lyrics: r.get(7)?,
        language: r.get(8)?,
        voice: r.get(9)?,
        about: r.get(10)?,
        bpm: r.get(11)?,
        keyscale: r.get(12)?,
        timesignature: r.get(13)?,
        duration_ms: r.get(14)?,
        seed: r.get(15)?,
        model: r.get(16)?,
        revision: r.get(17)?,
        file_name: r.get(18)?,
        byte_size: r.get(19)?,
        message_id: r.get(20)?,
        created_at: r.get(21)?,
        recorded: r.get(22)?,
        lines: r.get::<_, Option<String>>(23)?.and_then(|t| serde_json::from_str(&t).ok()),
    })
}

pub fn dir(data: &UserData) -> PathBuf {
    crate::chat::chat_dir(data).join("songs")
}

pub fn file_path(data: &UserData, song: &Song) -> PathBuf {
    super::stored_file(&dir(data), &song.file_name)
}

pub fn sees(viewer: &Viewer, song: &Song) -> bool {
    viewer.sees_speaker(song.speaker.as_deref())
}

pub struct NewSong<'a> {
    pub id: &'a str,
    pub session: Option<&'a str>,
    pub speaker: Option<&'a str>,
    pub source: &'a str,
    pub reason: &'a str,
    pub title: &'a str,
    pub style: &'a str,
    pub lyrics: Option<&'a str>,
    pub language: Option<&'a str>,
    pub voice: &'a str,
    pub about: Option<&'a str>,
    pub bpm: Option<i64>,
    pub keyscale: Option<&'a str>,
    pub timesignature: Option<&'a str>,
    pub duration_ms: i64,
    pub seed: i64,
    pub model: &'a str,
    pub revision: &'a str,
    pub file_name: &'a str,
    pub byte_size: i64,
    pub message_id: Option<&'a str>,
    pub recorded: Option<bool>,
    pub lines: &'a [LyricLine],
}

fn filled(value: Option<&str>) -> Option<String> {
    value.map(str::trim).filter(|v| !v.is_empty()).map(str::to_string)
}

pub fn insert(conn: &Connection, new: &NewSong<'_>, now: i64) -> AppResult<Song> {
    let speaker = new.speaker.and_then(clean_speaker);
    let key = speaker.as_deref().map(speaker_key);
    let session = match new.session {
        Some(s) if crate::chat::store::get_session(conn, s)?.is_some() => Some(s.to_string()),
        _ => None,
    };
    conn.execute(
        "INSERT INTO songs (id, session_id, speaker, speaker_key, source, reason, title, style, lyrics, language, voice, about, bpm, keyscale, timesignature, duration_ms, seed, model, revision, file_name, byte_size, message_id, created_at, recorded, lines)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25)",
        params![
            new.id,
            session,
            speaker,
            key,
            new.source,
            new.reason,
            new.title.trim(),
            new.style.trim(),
            filled(new.lyrics),
            filled(new.language),
            new.voice,
            filled(new.about),
            new.bpm,
            filled(new.keyscale),
            filled(new.timesignature),
            new.duration_ms,
            new.seed,
            new.model,
            new.revision,
            new.file_name,
            new.byte_size,
            new.message_id,
            now,
            new.recorded,
            (!new.lines.is_empty()).then(|| serde_json::to_string(new.lines).ok()).flatten()
        ],
    )?;
    get_any(conn, new.id)?.ok_or_else(|| crate::error::AppError::Internal(crate::t!("core.agent.not_saved")))
}

pub fn get_any(conn: &Connection, id: &str) -> AppResult<Option<Song>> {
    Ok(conn.query_row(&format!("SELECT {COLUMNS} FROM songs WHERE id = ?1"), params![id], map).optional()?)
}

pub fn get(conn: &Connection, viewer: &Viewer, id: &str) -> AppResult<Option<Song>> {
    Ok(get_any(conn, &id.trim().to_ascii_lowercase())?.filter(|s| sees(viewer, s)))
}

pub fn all(conn: &Connection) -> AppResult<Vec<Song>> {
    let mut stmt = conn.prepare(&format!("SELECT {COLUMNS} FROM songs ORDER BY created_at DESC, id"))?;
    let rows = stmt.query_map([], map)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn visible(conn: &Connection, viewer: &Viewer) -> AppResult<Vec<Song>> {
    Ok(all(conn)?.into_iter().filter(|s| sees(viewer, s)).collect())
}

pub fn unattached(conn: &Connection, session: &str, since: i64) -> AppResult<Vec<Song>> {
    let mut stmt = conn.prepare(&format!("SELECT {COLUMNS} FROM songs WHERE session_id = ?1 AND message_id IS NULL AND created_at >= ?2 ORDER BY created_at"))?;
    let rows = stmt.query_map(params![session, since], map)?.collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn attach(conn: &Connection, ids: &[String], message: &str) -> AppResult<()> {
    for id in ids {
        conn.execute("UPDATE songs SET message_id = ?2 WHERE id = ?1", params![id, message])?;
    }
    Ok(())
}

pub fn rollback_messages(data: &UserData, conn: &Connection, messages: &[String]) -> AppResult<Vec<Song>> {
    let mut removed = Vec::new();
    for message in messages {
        let mut stmt = conn.prepare(&format!("SELECT {COLUMNS} FROM songs WHERE message_id = ?1"))?;
        let found = stmt.query_map(params![message], map)?.collect::<Result<Vec<_>, _>>()?;
        for song in found {
            if let Some(gone) = remove(data, conn, &song.id)? {
                removed.push(gone);
            }
        }
    }
    Ok(removed)
}

pub fn count(conn: &Connection) -> AppResult<i64> {
    Ok(conn.query_row("SELECT COUNT(*) FROM songs", [], |r| r.get(0))?)
}

pub fn claim(conn: &Connection, ids: &[String], speaker: &str) -> AppResult<usize> {
    let Some(name) = clean_speaker(speaker) else { return Ok(0) };
    let key = speaker_key(&name);
    let mut changed = 0;
    for id in ids {
        changed += conn.execute("UPDATE songs SET speaker = ?2, speaker_key = ?3 WHERE id = ?1 AND speaker IS NULL", params![id, name, key])?;
    }
    Ok(changed)
}

pub fn retag(conn: &Connection, session: &str, speaker: Option<&str>) -> AppResult<()> {
    let key = speaker.map(speaker_key);
    conn.execute("UPDATE songs SET speaker = ?2, speaker_key = ?3 WHERE session_id = ?1", params![session, speaker, key])?;
    Ok(())
}

pub fn remove(data: &UserData, conn: &Connection, id: &str) -> AppResult<Option<Song>> {
    let Some(song) = get_any(conn, id)? else { return Ok(None) };
    conn.execute("DELETE FROM songs WHERE id = ?1", params![song.id])?;
    let _ = std::fs::remove_file(file_path(data, &song));
    Ok(Some(song))
}

pub fn remove_all(data: &UserData, conn: &Connection) -> AppResult<usize> {
    let removed = conn.execute("DELETE FROM songs", [])?;
    let _ = std::fs::remove_dir_all(dir(data));
    Ok(removed)
}

pub fn sweep_orphan_files(data: &UserData, conn: &Connection) -> AppResult<()> {
    let Ok(entries) = std::fs::read_dir(dir(data)) else { return Ok(()) };
    let known: HashSet<String> = all(conn)?.into_iter().map(|s| s.file_name).collect();
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if entry.path().is_file() && !known.contains(&name) {
            let _ = std::fs::remove_file(entry.path());
        }
    }
    Ok(())
}

pub fn alias(profile_id: &str) -> String {
    format!("bs-songs-{profile_id}")
}

pub fn index(profile_id: &str, lang: Lang) -> String {
    format!("bs-songs-{profile_id}-v{VERSION}-{}", lang.code())
}

fn prefix(profile_id: &str) -> String {
    format!("bs-songs-{profile_id}-v")
}

fn body(lang: Lang, alias_name: Option<&str>) -> Value {
    let mut body = json!({
        "settings": {
            "index": { "number_of_shards": 1, "number_of_replicas": 0, "max_ngram_diff": 16 },
            "analysis": schema::analysis(lang)
        },
        "mappings": {
            "dynamic": "strict",
            "_meta": { "schema_version": VERSION, "language": lang.code(), "purpose": "Songs composed in conversations after the person's memory was put together. Never recordings of real events." },
            "properties": {
                "song_id": { "type": "keyword" },
                "title": schema::language_text(),
                "about": schema::language_text(),
                "lyrics": schema::language_text(),
                "style": { "type": "text", "analyzer": "english", "fields": { "exact": { "type": "text", "analyzer": "standard" } } },
                "voice": { "type": "keyword" },
                "reason": { "type": "keyword" },
                "speaker": { "type": "keyword" },
                "speaker_name": { "type": "keyword", "index": false },
                "session_id": { "type": "keyword" },
                "when": { "type": "date", "format": "epoch_millis" }
            }
        }
    });
    if let Some(a) = alias_name {
        body["aliases"] = json!({ a: {} });
    }
    body
}

fn key_of(id: &str) -> String {
    format!("song:{id}")
}

fn song_doc(song: &Song, lang: Lang) -> (Value, String) {
    let mut doc = serde_json::Map::new();
    doc.insert("song_id".into(), json!(song.id));
    doc.insert("title".into(), json!(song.title));
    doc.insert("style".into(), json!(song.style));
    doc.insert("voice".into(), json!(song.voice));
    doc.insert("reason".into(), json!(song.reason));
    if let Some(lyrics) = song.lyrics.as_deref() {
        doc.insert("lyrics".into(), json!(lyrics));
    }
    if let Some(about) = song.about.as_deref() {
        doc.insert("about".into(), json!(about));
    }
    if let Some(speaker) = song.speaker.as_deref() {
        doc.insert("speaker".into(), json!(speaker_key(speaker)));
        doc.insert("speaker_name".into(), json!(speaker));
    }
    if let Some(session) = song.session_id.as_deref() {
        doc.insert("session_id".into(), json!(session));
    }
    doc.insert("when".into(), json!(song.created_at));
    let mut hasher = Sha256::new();
    hasher.update(VERSION.to_le_bytes());
    hasher.update(lang.code().as_bytes());
    hasher.update(serde_json::to_vec(&doc).unwrap_or_default());
    (Value::Object(doc), hex::encode(hasher.finalize()))
}

async fn ensure_index(client: &Client, data: &UserData, lang: Lang) -> AppResult<String> {
    let profile = &data.profile_id;
    let target = index(profile, lang);
    let alias_name = alias(profile);
    let existing: HashMap<String, String> = client.indices(&format!("{}*", prefix(profile))).await?.into_iter().collect();
    let remembered = db::get_setting(&*data.conn()?, INDEX_SETTING)?;
    if let Some(status) = existing.get(&target) {
        if remembered.as_deref() == Some(target.as_str()) {
            if status == "close" {
                client.open_index(&target).await?;
            }
            return Ok(target);
        }
        client.delete_index(&target).await?;
    }
    let free = client.alias_targets(&alias_name).await?.into_iter().all(|t| t == target);
    client.create_raw(&target, body(lang, free.then_some(alias_name.as_str()))).await?;
    let conn = data.conn()?;
    db::clear_index_state(&conn, IndexState::Songs, true)?;
    db::set_setting(&conn, INDEX_SETTING, &target)?;
    Ok(target)
}

pub async fn sync(client: &Client, data: &UserData) -> AppResult<()> {
    let lang = crate::i18n::current();
    let target = ensure_index(client, data, lang).await?;
    let (songs, state) = {
        let conn = data.conn()?;
        (all(&conn)?, db::load_index_state(&conn, IndexState::Songs)?)
    };
    let live: HashSet<String> = songs.iter().map(|s| key_of(&s.id)).collect();
    let mut lines = String::new();
    let mut pending: Vec<(String, String)> = Vec::new();
    for song in &songs {
        let key = key_of(&song.id);
        let (doc, hash) = song_doc(song, lang);
        if state.get(&key).map(|s| s.content_hash == hash).unwrap_or(false) {
            continue;
        }
        lines.push_str(&json!({ "index": { "_index": target, "_id": song.id } }).to_string());
        lines.push('\n');
        lines.push_str(&doc.to_string());
        lines.push('\n');
        pending.push((key, hash));
    }
    let removed: Vec<String> = state.keys().filter(|k| !live.contains(*k)).cloned().collect();
    for key in &removed {
        lines.push_str(&json!({ "delete": { "_index": target, "_id": key.trim_start_matches("song:") } }).to_string());
        lines.push('\n');
    }
    if !lines.is_empty() {
        let failed = client.bulk_checked(&lines).await?;
        {
            let conn = data.conn()?;
            let now = crate::commands::now_ms();
            for (key, hash) in pending {
                if !failed.contains(key.trim_start_matches("song:")) {
                    db::record_indexed(&conn, IndexState::Songs, &key, &hash, 1, now)?;
                }
            }
            for key in &removed {
                if !failed.contains(key.trim_start_matches("song:")) {
                    db::forget_indexed(&conn, IndexState::Songs, key)?;
                }
            }
        }
        client.refresh(&target).await?;
    }
    let alias_name = alias(&data.profile_id);
    let pointed = client.alias_targets(&alias_name).await?;
    if !pointed.iter().any(|p| p == &target) || pointed.len() > 1 {
        let stale: Vec<String> = pointed.into_iter().filter(|p| p != &target).collect();
        client.swap_alias(&alias_name, &target, &stale).await?;
    }
    for (old, _) in client.indices(&format!("{}*", prefix(&data.profile_id))).await? {
        if old != target {
            client.delete_index(&old).await?;
        }
    }
    Ok(())
}

#[derive(Debug, Clone, Serialize)]
pub struct SongHit {
    pub song_id: String,
    pub score: f64,
    pub title: Option<String>,
    pub about: Option<String>,
    pub style: Option<String>,
    pub sung_by: Option<String>,
    pub made_for: Option<String>,
    pub made_on: Option<String>,
    pub reason: Option<String>,
}

fn visibility(viewer: &Viewer) -> Value {
    viewer.index_filter()
}

pub async fn search(client: &Client, profile_id: &str, viewer: &Viewer, text: &str, limit: usize, skip: usize) -> AppResult<(Vec<SongHit>, usize)> {
    let k = limit.clamp(1, 24);
    let query = json!({ "bool": {
        "must": [{ "multi_match": { "query": text, "fields": ["title^3", "title.exact^2", "title.prefix", "about^2", "about.prefix", "lyrics", "lyrics.exact", "lyrics.prefix", "style", "style.exact"], "type": "most_fields" } }],
        "filter": [visibility(viewer)]
    } });
    let body = json!({ "size": k, "from": skip, "track_total_hits": true, "query": query, "_source": { "excludes": ["lyrics"] } });
    let value = client.search(&alias(profile_id), body).await?;
    let total = value.pointer("/hits/total/value").and_then(Value::as_u64).unwrap_or(0) as usize;
    let hits = value
        .pointer("/hits/hits")
        .and_then(Value::as_array)
        .map(|hits| {
            hits.iter()
                .filter_map(|h| {
                    let src = h.get("_source")?;
                    let text = |k: &str| src.get(k).and_then(Value::as_str).map(str::to_string);
                    Some(SongHit {
                        song_id: text("song_id")?,
                        score: h.get("_score").and_then(Value::as_f64).unwrap_or(0.0),
                        title: text("title"),
                        about: text("about"),
                        style: text("style"),
                        sung_by: text("voice"),
                        made_for: text("speaker_name"),
                        made_on: src.get("when").and_then(Value::as_i64).map(crate::chat::iso_day),
                        reason: text("reason"),
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    Ok((hits, total))
}

#[cfg(test)]
mod tests {
    use super::*;

    mod integration {
        use super::*;

        #[test]
        fn a_song_for_one_person_stays_hidden_from_others_and_leaves_with_its_reply() {
            let data = crate::testing::temp_data("songs");
            let conn = data.conn().unwrap();
            let add = |id: &str, speaker: Option<&str>, lyrics: Option<&str>| {
                let file_name = format!("{id}.mp3");
                std::fs::create_dir_all(dir(&data)).unwrap();
                std::fs::write(dir(&data).join(&file_name), b"mp3").unwrap();
                let voice = if lyrics.is_some() { "own" } else { "none" };
                insert(&conn, &NewSong { id, session: None, speaker, source: "api", reason: "request", title: "Çay", style: "warm folk ballad", lyrics, language: Some("tr"), voice, about: None, bpm: Some(90), keyscale: Some("A minor"), timesignature: Some("4"), duration_ms: 120_000, seed: 7, model: "m", revision: "r", file_name: &file_name, byte_size: 3, message_id: None, recorded: None, lines: &[] }, 1).unwrap()
            };
            let (deniz, open) = ("a".repeat(32), "b".repeat(32));
            add(&deniz, Some("Deniz"), Some("[Verse]\nSabah çayı"));
            let free = add(&open, None, None);
            assert!(free.lyrics.is_none() && free.voice == "none");
            let ali = Viewer { session: None, speaker: Some("Ali".into()), present: false, replies: true, works: false, own_conversation: false, specters: None };
            assert!(get(&conn, &ali, &deniz).unwrap().is_some(), "what was made for Deniz is known in Ali's chat too");
            assert!(get(&conn, &ali, &open).unwrap().is_some());
            assert_eq!(claim(&conn, &[deniz.clone(), open.clone()], "Ali").unwrap(), 1);
            conn.execute("UPDATE songs SET message_id = 'm' WHERE id = ?1", params![deniz]).unwrap();
            let rolled = rollback_messages(&data, &conn, &["m".to_string()]).unwrap();
            assert!(rolled.len() == 1 && get_any(&conn, &deniz).unwrap().is_none() && !dir(&data).join(format!("{deniz}.mp3")).exists());
            drop(conn);
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn songs_are_found_by_what_they_are_about_and_only_by_who_may_hear_them() {
            let data = crate::testing::TempData::unique("songs-index");
            let _indices = crate::testing::Indices::of_profile(&data.profile_id);
            let Some(client) = crate::testing::search_client() else { return };
            let (mine, hers) = ("c".repeat(32), "d".repeat(32));
            {
                let conn = data.conn().unwrap();
                let add = |id: &str, speaker: Option<&str>, title: &str, style: &str| insert(&conn, &NewSong { id, session: None, speaker, source: "chat", reason: "request", title, style, lyrics: Some("[Verse]\nDeniz kenarı"), language: Some("tr"), voice: "own", about: Some("deniz kıyısında bir yaz"), bpm: Some(100), keyscale: None, timesignature: None, duration_ms: 60_000, seed: 1, model: "m", revision: "r", file_name: &format!("{id}.mp3"), byte_size: 3, message_id: None, recorded: None, lines: &[] }, 5).unwrap();
                add(&mine, None, "Yaz Şarkısı", "summer pop");
                add(&hers, Some("Ayşe"), "Ayşe için ninni", "lullaby");
            }
            sync(&client, &data).await.unwrap();
            let owner = Viewer::default();
            let (found, total) = search(&client, &data.profile_id, &owner, "yaz", 10, 0).await.unwrap();
            let mut both: Vec<String> = found.iter().map(|h| h.song_id.clone()).collect();
            both.sort();
            assert_eq!((both, total), (vec![mine.clone(), hers.clone()], 2), "outside the Collective the owner's chat hears every song the clone made");
            let ayse = Viewer { speaker: Some("Ayşe".into()), specters: Some(vec!["s".into()]), ..Viewer::default() };
            let (theirs, _) = search(&client, &data.profile_id, &ayse, "ninni", 10, 0).await.unwrap();
            assert_eq!(theirs.iter().map(|h| h.song_id.clone()).collect::<Vec<_>>(), vec![hers.clone()]);
            assert!(search(&client, &data.profile_id, &ayse, "yaz", 10, 0).await.unwrap().0.iter().all(|h| h.song_id == hers), "a Specter caller never finds the owner's songs");
            remove(&data, &data.conn().unwrap(), &mine).unwrap();
            sync(&client, &data).await.unwrap();
            assert!(search(&client, &data.profile_id, &owner, "yaz", 10, 0).await.unwrap().0.iter().all(|h| h.song_id != mine), "a deleted song leaves the index");
        }
    }
}
