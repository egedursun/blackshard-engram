use std::path::PathBuf;
use std::sync::Arc;

use serde::Serialize;
use tauri::{AppHandle, State};

use super::audio_in::{self, AUDIO_EXTENSIONS};
use super::parse::{self, Transcript};
use super::store::{self, Experience, Person, Segment};
use super::worker::{self, Progress, Worker, CHANGED_EVENT};
use crate::commands::{blocking, now_ms, persona};
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::user_data::UserData;

const MAX_AUDIO_BYTES: u64 = 4 * 1024 * 1024 * 1024;
const MAX_AUDIO_MS: i64 = crate::rules::LOCAL.experience_audio_ms();

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExperienceList {
    pub items: Vec<Experience>,
    pub progress: Vec<Progress>,
    pub models_ready: bool,
    pub transcriber_ready: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExperienceDetail {
    pub experience: Experience,
    pub segments: Vec<Segment>,
    pub people: Vec<Person>,
    pub audio_path: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PickedFile {
    pub path: String,
    pub name: String,
    pub bytes: u64,
    pub kind: String,
    pub date: Option<String>,
    pub time: Option<String>,
    pub duration_ms: Option<i64>,
    pub conversations: usize,
    pub error: Option<String>,
}

fn valid_id(id: &str) -> AppResult<()> {
    if crate::chat::store::is_id(id) {
        Ok(())
    } else {
        Err(AppError::Validation(crate::t!("core.experience.invalid")))
    }
}

fn is_audio(path: &std::path::Path) -> bool {
    path.extension().and_then(|e| e.to_str()).map(|e| AUDIO_EXTENSIONS.contains(&e.to_ascii_lowercase().as_str()) || e.eq_ignore_ascii_case("opus")).unwrap_or(false)
}

fn modified(path: &std::path::Path) -> Option<chrono::DateTime<chrono::Local>> {
    path.metadata().ok()?.modified().ok().map(chrono::DateTime::<chrono::Local>::from)
}

fn detail(data: &UserData, id: &str) -> AppResult<ExperienceDetail> {
    let conn = data.conn()?;
    let experience = store::get(&conn, id)?.ok_or_else(|| AppError::Validation(crate::t!("core.experience.not_found")))?;
    let segments = store::segments(&conn, id)?;
    let people = store::people(&conn)?;
    let audio_path = store::row(&conn, id)?.and_then(|r| r.audio_file).map(|f| worker::audio_dir(data).join(f).to_string_lossy().into_owned());
    Ok(ExperienceDetail { experience, segments, people, audio_path })
}

fn editable(conn: &rusqlite::Connection, id: &str) -> AppResult<()> {
    match store::row(conn, id)? {
        Some(r) if r.status == "ready" => Ok(()),
        Some(_) => Err(AppError::Validation(crate::t!("core.experience.still_processing"))),
        None => Err(AppError::Validation(crate::t!("core.experience.not_found"))),
    }
}

fn changed<R: tauri::Runtime>(app: &AppHandle<R>, id: &str) {
    crate::alerts::emit_active(app, CHANGED_EVENT, id);
}

#[crate::command]
pub async fn experiences_list(state: State<'_, AppState>) -> AppResult<ExperienceList> {
    let tenant = state.active_data()?;
    let progress = state.experiences.progress();
    let models_ready = worker::models_ready(&state.models_dir);
    let transcriber_ready = crate::model::status(&state.models_dir).ready;
    let items = blocking(move || store::list(&*tenant.conn()?)).await?;
    Ok(ExperienceList { items, progress, models_ready, transcriber_ready })
}

#[crate::command]
pub async fn experience_get(state: State<'_, AppState>, id: String) -> AppResult<ExperienceDetail> {
    valid_id(&id)?;
    let tenant = state.active_data()?;
    blocking(move || detail(&tenant, &id)).await
}

#[crate::command]
pub async fn experience_pick_files(app: AppHandle, state: State<'_, AppState>) -> AppResult<Vec<PickedFile>> {
    use tauri_plugin_dialog::DialogExt;
    let owner = persona(&state)?.name;
    let audio: Vec<&str> = AUDIO_EXTENSIONS.to_vec();
    let picked = tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .set_title(crate::t!("core.experience.import_title"))
            .add_filter(crate::t!("core.experience.filter_all"), &[audio.as_slice(), &["opus", "json", "srt", "vtt", "txt", "md", "rtf", "docx", "doc", "odt", "pdf", "html", "htm"]].concat())
            .add_filter(crate::t!("core.experience.filter_audio"), &audio)
            .blocking_pick_files()
    })
    .await
    .map_err(|e| AppError::Internal(e.to_string()))?;
    let Some(files) = picked else { return Ok(Vec::new()) };
    let paths: Vec<PathBuf> = files.into_iter().filter_map(|f| f.into_path().ok()).collect();
    blocking(move || Ok(paths.into_iter().map(|p| inspect(&p, &owner)).collect())).await
}

#[crate::command]
pub async fn experience_inspect_files(state: State<'_, AppState>, paths: Vec<String>) -> AppResult<Vec<PickedFile>> {
    let owner = persona(&state)?.name;
    blocking(move || Ok(paths.into_iter().map(|p| inspect(std::path::Path::new(&p), &owner)).collect())).await
}

fn inspect(path: &std::path::Path, owner: &str) -> PickedFile {
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let bytes = path.metadata().map(|m| m.len()).unwrap_or(0);
    let mut picked = PickedFile { path: path.to_string_lossy().into_owned(), name, bytes, kind: if is_audio(path) { "audio".into() } else { "text".into() }, date: None, time: None, duration_ms: None, conversations: 1, error: None };
    let mtime = modified(path);
    if picked.kind == "audio" {
        if bytes > MAX_AUDIO_BYTES {
            picked.error = Some(crate::t!("core.experience.audio_too_large"));
            return picked;
        }
        match audio_in::open(path) {
            Ok(stream) => {
                picked.duration_ms = stream.duration_ms;
                if stream.duration_ms.map(|d| d > MAX_AUDIO_MS).unwrap_or(false) {
                    picked.error = Some(crate::t!("core.experience.audio_too_long"));
                }
                if let Some((date, time)) = stream.recorded.clone() {
                    picked.date = Some(date);
                    picked.time = time;
                } else {
                    let from_end = mtime.map(|end| end - chrono::Duration::milliseconds(stream.duration_ms.unwrap_or(0)));
                    let created = path.metadata().ok().and_then(|m| m.created().ok()).map(chrono::DateTime::<chrono::Local>::from);
                    if let Some(start) = [from_end, created].into_iter().flatten().min() {
                        picked.date = Some(start.format("%Y-%m-%d").to_string());
                        picked.time = Some(start.format("%H:%M").to_string());
                    }
                }
            }
            Err(e) => picked.error = Some(e.to_string()),
        }
        return picked;
    }
    if bytes as usize > parse::TEXT_LIMIT_BYTES {
        picked.error = Some(crate::t!("core.experience.text_too_large"));
        return picked;
    }
    match std::fs::read(path).map_err(AppError::from).and_then(|b| parse::file(&picked.name, &b, owner)) {
        Ok(found) => {
            picked.conversations = found.len();
            if let Some(first) = found.first() {
                picked.date = first.date.clone();
                picked.time = first.time.clone();
            }
        }
        Err(e) => picked.error = Some(e.to_string()),
    }
    if picked.date.is_none() {
        if let Some(m) = mtime {
            picked.date = Some(m.format("%Y-%m-%d").to_string());
        }
    }
    picked
}

fn save_transcript(data: &UserData, transcript: &Transcript, date: &str, time: Option<&str>, source_name: Option<&str>) -> AppResult<String> {
    let id = crate::chat::store::new_id();
    let now = now_ms();
    let conn = data.conn()?;
    let tx = conn.unchecked_transaction()?;
    store::insert(&tx, &id, date, time, "text", source_name, None, transcript.duration_ms, "ready", now)?;
    for voice in &transcript.voices {
        let person = match voice.label.as_deref() {
            Some(name) if !voice.is_self => store::person_by_name(&tx, name)?,
            _ => None,
        };
        store::upsert_speaker(&tx, &id, &voice.key, voice.label.as_deref(), person.as_deref(), voice.is_self, false, None)?;
    }
    for line in &transcript.lines {
        store::add_segment(&tx, &id, line.start_ms, line.end_ms, line.speaker.as_deref(), &line.text, None)?;
    }
    store::finish(&tx, &id, now)?;
    tx.commit()?;
    Ok(id)
}

#[crate::command]
pub async fn experience_import_file<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, path: String, date: String, time: Option<String>) -> AppResult<Vec<String>> {
    let tenant = state.active_data()?;
    let owner = persona(&state)?.name;
    store::valid_date(&date)?;
    let time = store::valid_time(&time)?;
    let source = PathBuf::from(&path);
    if !source.is_file() {
        return Err(AppError::Validation(crate::t!("core.experience.file_not_found")));
    }
    let name = source.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let ids = if is_audio(&source) {
        let bytes = source.metadata()?.len();
        if bytes > MAX_AUDIO_BYTES {
            return Err(AppError::Validation(crate::t!("core.experience.audio_too_large")));
        }
        let data = Arc::clone(&tenant);
        blocking(move || {
            let stream = audio_in::open(&source)?;
            let duration = stream.duration_ms.unwrap_or(0);
            if duration > MAX_AUDIO_MS {
                return Err(AppError::Validation(crate::t!("core.experience.audio_too_long")));
            }
            drop(stream);
            let id = crate::chat::store::new_id();
            let ext = source.extension().and_then(|e| e.to_str()).unwrap_or("audio").to_ascii_lowercase();
            let dir = worker::audio_dir(&data);
            std::fs::create_dir_all(&dir)?;
            let file = format!("{id}.{ext}");
            let partial = dir.join(format!("{file}.part"));
            std::fs::copy(&source, &partial)?;
            std::fs::rename(&partial, dir.join(&file))?;
            let result = store::insert(&*data.conn()?, &id, &date, time.as_deref(), "audio", Some(&name), Some(&file), duration, "queued", now_ms());
            if let Err(e) = result {
                let _ = std::fs::remove_file(dir.join(&file));
                return Err(e);
            }
            Ok(vec![id])
        })
        .await?
    } else {
        let data = Arc::clone(&tenant);
        blocking(move || {
            let bytes = std::fs::read(&source)?;
            let found = parse::file(&name, &bytes, &owner)?;
            let mut ids = Vec::new();
            for t in &found {
                let day = t.date.clone().filter(|d| store::valid_date(d).is_ok()).unwrap_or_else(|| date.clone());
                let at = t.time.clone().or_else(|| time.clone());
                ids.push(save_transcript(&data, t, &day, at.as_deref(), Some(&name))?);
            }
            Ok(ids)
        })
        .await?
    };
    for id in &ids {
        changed(&app, id);
    }
    state.search.poke();
    Worker::kick(state.inner().clone(), app.clone());
    Ok(ids)
}

#[crate::command]
pub async fn experience_import_text<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, text: String, date: String, time: Option<String>) -> AppResult<String> {
    let tenant = state.active_data()?;
    let owner = persona(&state)?.name;
    store::valid_date(&date)?;
    let time = store::valid_time(&time)?;
    if text.len() > parse::TEXT_LIMIT_BYTES {
        return Err(AppError::Validation(crate::t!("core.experience.text_limit")));
    }
    let id = blocking(move || {
        let transcript = parse::text(&text, &owner)?;
        save_transcript(&tenant, &transcript, &date, time.as_deref(), None)
    })
    .await?;
    changed(&app, &id);
    state.search.poke();
    Ok(id)
}

#[crate::command]
pub async fn experience_update_when<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, id: String, date: String, time: Option<String>) -> AppResult<ExperienceDetail> {
    valid_id(&id)?;
    store::valid_date(&date)?;
    let time = store::valid_time(&time)?;
    let tenant = state.active_data()?;
    let key = id.clone();
    let out = blocking(move || {
        store::update_when(&*tenant.conn()?, &key, &date, time.as_deref(), now_ms())?;
        detail(&tenant, &key)
    })
    .await?;
    changed(&app, &id);
    state.search.poke();
    Ok(out)
}

#[crate::command]
pub async fn experience_update_segment<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, id: String, seq: i64, text: Option<String>, speaker: Option<String>, clear_speaker: Option<bool>) -> AppResult<()> {
    valid_id(&id)?;
    if text.as_ref().map(|t| t.len() > 1_000_000).unwrap_or(false) {
        return Err(AppError::Validation(crate::t!("core.experience.line_too_long")));
    }
    let tenant = state.active_data()?;
    let key = id.clone();
    blocking(move || {
        let conn = tenant.conn()?;
        editable(&conn, &key)?;
        let target: Option<Option<String>> = if clear_speaker.unwrap_or(false) {
            Some(None)
        } else {
            match speaker.as_deref() {
                None => None,
                Some("self") => {
                    let existing: Option<String> = conn.query_row("SELECT speaker FROM experience_speakers WHERE experience_id = ?1 AND is_self = 1", rusqlite::params![key], |r| r.get(0)).ok();
                    match existing {
                        Some(found) => Some(Some(found)),
                        None => {
                            store::upsert_speaker(&conn, &key, "self", None, None, true, false, None)?;
                            Some(Some("self".to_string()))
                        }
                    }
                }
                Some(k) => {
                    let exists: bool = conn.query_row("SELECT EXISTS(SELECT 1 FROM experience_speakers WHERE experience_id = ?1 AND speaker = ?2)", rusqlite::params![key, k], |r| r.get(0))?;
                    if !exists {
                        return Err(AppError::Validation(crate::t!("core.experience.speaker_not_found")));
                    }
                    Some(Some(k.to_string()))
                }
            }
        };
        let speaker_change = target.as_ref().map(|t| t.as_deref());
        store::update_segment(&conn, &key, seq, text.as_deref(), speaker_change, now_ms())
    })
    .await?;
    changed(&app, &id);
    state.search.poke();
    Ok(())
}

#[crate::command]
pub async fn experience_new_speaker(state: State<'_, AppState>, id: String) -> AppResult<String> {
    valid_id(&id)?;
    let tenant = state.active_data()?;
    blocking(move || {
        let conn = tenant.conn()?;
        editable(&conn, &id)?;
        let mut n = 1;
        loop {
            let key = format!("S{n}");
            let exists: bool = conn.query_row("SELECT EXISTS(SELECT 1 FROM experience_speakers WHERE experience_id = ?1 AND speaker = ?2)", rusqlite::params![id, key], |r| r.get(0))?;
            if !exists {
                store::upsert_speaker(&conn, &id, &key, None, None, false, false, None)?;
                return Ok(key);
            }
            n += 1;
        }
    })
    .await
}

#[crate::command]
#[allow(clippy::too_many_arguments)]
pub async fn experience_set_speaker<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, id: String, key: String, name: Option<String>, person_id: Option<String>, is_self: bool, remember: bool) -> AppResult<ExperienceDetail> {
    valid_id(&id)?;
    let picked = match person_id.filter(|p| !p.is_empty()) {
        Some(pid) => {
            crate::commands::common::validate_id(&pid, || crate::t!("core.people.not_found"))?;
            let tenant = state.active_data()?;
            let lookup = pid.clone();
            let name = blocking(move || crate::people::name_of(&*tenant.conn()?, &lookup)).await?.ok_or_else(|| AppError::Validation(crate::t!("core.people.not_found")))?;
            Some((pid, name))
        }
        None => None,
    };
    let name = match &picked {
        Some((_, person_name)) => Some(person_name.chars().take(80).collect::<String>().trim().to_string()),
        None => name.map(|n| n.trim().to_string()).filter(|n| !n.is_empty()),
    };
    let owner = persona(&state)?.name;
    let means_self = name.as_deref().map(|n| {
        let lower = n.to_lowercase();
        store::is_self_label(&lower) || lower == owner.to_lowercase() || owner.to_lowercase().split_whitespace().next() == Some(lower.as_str())
    });
    let (name, is_self) = if means_self == Some(true) && picked.is_none() { (None, true) } else { (name, is_self) };
    if name.as_ref().map(|n| n.chars().count() > 80).unwrap_or(false) {
        return Err(AppError::Validation(crate::t!("core.experience.name_too_long")));
    }
    let tenant = state.active_data()?;
    let exp = id.clone();
    let out = blocking(move || {
        let now = now_ms();
        {
            let conn = tenant.conn()?;
            editable(&conn, &exp)?;
            let centroid: Option<Vec<u8>> = conn
                .query_row("SELECT centroid FROM experience_speakers WHERE experience_id = ?1 AND speaker = ?2", rusqlite::params![exp, key], |r| r.get(0))
                .map_err(|_| AppError::Validation(crate::t!("core.experience.speaker_not_found")))?;
            let merge_into = |target: &str| -> AppResult<()> {
                conn.execute("UPDATE experience_segments SET speaker = ?3 WHERE experience_id = ?1 AND speaker = ?2", rusqlite::params![exp, key, target])?;
                conn.execute("DELETE FROM experience_speakers WHERE experience_id = ?1 AND speaker = ?2", rusqlite::params![exp, key])?;
                Ok(())
            };
            if is_self {
                worker::mark_self(&conn, &exp, &key, now)?;
                let existing: Option<String> = conn.query_row("SELECT speaker FROM experience_speakers WHERE experience_id = ?1 AND is_self = 1 AND speaker <> ?2", rusqlite::params![exp, key], |r| r.get(0)).ok();
                match existing {
                    Some(target) => merge_into(&target)?,
                    None => store::upsert_speaker(&conn, &exp, &key, None, None, true, false, centroid.as_deref())?,
                }
            } else {
                let person = match (picked.as_ref(), name.as_deref()) {
                    (Some((pid, _)), _) => Some(pid.clone()),
                    (None, Some(n)) if remember => Some(store::ensure_person(&conn, n, now)?),
                    (None, Some(n)) => store::person_by_name(&conn, n)?,
                    (None, None) => None,
                };
                if let (Some(pid), true, true) = (person.as_deref(), remember, centroid.is_some()) {
                    worker::remember(&conn, &exp, &key, pid, now)?;
                }
                let same: Option<String> = match (person.as_deref(), name.as_deref()) {
                    (Some(pid), _) => conn.query_row("SELECT speaker FROM experience_speakers WHERE experience_id = ?1 AND person_id = ?2 AND speaker <> ?3", rusqlite::params![exp, pid, key], |r| r.get(0)).ok(),
                    (None, Some(n)) => conn.query_row("SELECT speaker FROM experience_speakers WHERE experience_id = ?1 AND label = ?2 COLLATE NOCASE AND person_id IS NULL AND speaker <> ?3", rusqlite::params![exp, n, key], |r| r.get(0)).ok(),
                    _ => None,
                };
                match same {
                    Some(target) => merge_into(&target)?,
                    None => store::upsert_speaker(&conn, &exp, &key, name.as_deref(), person.as_deref(), false, false, centroid.as_deref())?,
                }
            }
            conn.execute("UPDATE experiences SET updated_at = ?2 WHERE id = ?1", rusqlite::params![exp, now])?;
        }
        detail(&tenant, &exp)
    })
    .await?;
    changed(&app, &id);
    state.search.poke();
    Ok(out)
}

#[crate::command]
pub async fn experience_delete<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, id: String) -> AppResult<()> {
    valid_id(&id)?;
    let tenant = state.active_data()?;
    let key = id.clone();
    blocking(move || {
        let (audio, photos, media) = {
            let conn = tenant.conn()?;
            crate::db::atomically(&conn, || {
                let photos = crate::db::delete_photos_for_owner(&conn, "experience", &key)?;
                let media = crate::db::delete_media_for_owner(&conn, "experience", &key)?;
                Ok((store::delete(&conn, &key)?, photos, media))
            })?
        };
        crate::media::remove_files(&tenant, media);
        if let Some(file) = audio {
            let _ = std::fs::remove_file(worker::audio_dir(&tenant).join(file));
        }
        crate::commands::common::remove_files_in(&tenant.photos_dir, photos);
        Ok(())
    })
    .await?;
    changed(&app, &id);
    state.search.poke();
    Ok(())
}

#[crate::command]
pub async fn experience_retry<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, id: String) -> AppResult<()> {
    valid_id(&id)?;
    let tenant = state.active_data()?;
    let key = id.clone();
    blocking(move || {
        let conn = tenant.conn()?;
        let row = store::row(&conn, &key)?.ok_or_else(|| AppError::Validation(crate::t!("core.experience.not_found")))?;
        if row.source != "audio" || row.status != "failed" {
            return Err(AppError::Validation(crate::t!("core.experience.cannot_reprocess")));
        }
        store::set_status(&conn, &key, "queued", None, None, now_ms())
    })
    .await?;
    changed(&app, &id);
    Worker::kick(state.inner().clone(), app.clone());
    Ok(())
}

#[crate::command]
pub async fn experience_resume<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>) -> AppResult<()> {
    if state.active_data().is_ok() {
        Worker::kick(state.inner().clone(), app);
    }
    Ok(())
}

fn folded(text: &str) -> String {
    text.chars().map(crate::agent::fold).collect()
}

#[crate::command]
pub async fn experience_search(state: State<'_, AppState>, query: String) -> AppResult<Vec<String>> {
    let tenant = state.active_data()?;
    let terms: Vec<String> = query.split_whitespace().filter(|t| t.chars().count() >= 2).take(6).map(folded).collect();
    if terms.is_empty() {
        return Ok(Vec::new());
    }
    blocking(move || {
        let conn = tenant.conn()?;
        let mut stmt = conn.prepare("SELECT e.id, g.text FROM experiences e JOIN experience_segments g ON g.experience_id = e.id ORDER BY e.id")?;
        let mut found: Vec<(String, Vec<bool>)> = Vec::new();
        for row in stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))? {
            let (id, text) = row?;
            if found.last().map(|(last, _)| last != &id).unwrap_or(true) {
                found.push((id, vec![false; terms.len()]));
            }
            let text = folded(&text);
            if let Some((_, seen)) = found.last_mut() {
                for (hit, term) in seen.iter_mut().zip(&terms) {
                    *hit |= text.contains(term.as_str());
                }
            }
        }
        Ok(found.into_iter().filter(|(_, seen)| seen.iter().all(|s| *s)).map(|(id, _)| id).collect())
    })
    .await
}

#[crate::command]
pub async fn people_list(state: State<'_, AppState>) -> AppResult<Vec<Person>> {
    let tenant = state.active_data()?;
    blocking(move || store::people(&*tenant.conn()?)).await
}

#[cfg(test)]
mod tests {
    mod integration {
        use crate::testdir::{Ipc, Signed};
        use serde_json::json;

        fn ipc(signed: &Signed) -> Ipc {
            use super::super::*;
            Ipc::new(
                &signed.state,
                tauri::generate_handler![
                    experiences_list,
                    experience_get,
                    experience_inspect_files,
                    experience_import_file,
                    experience_import_text,
                    experience_update_when,
                    experience_update_segment,
                    experience_new_speaker,
                    experience_set_speaker,
                    experience_delete,
                    experience_retry,
                    experience_resume,
                    experience_search,
                    people_list
                ],
            )
        }

        const TALK: &str = "Ben: Anne, bu hafta sonu börek yapalım mı?\nAnnem: Olur kızım, ıspanaklı yaparız.\nBen: Harika!";

        #[test]
        fn a_conversation_is_imported_edited_relabelled_searched_and_deleted() {
            let signed = Signed::new("experience");
            let ipc = ipc(&signed);
            assert!(ipc.call("experience_import_text", json!({ "text": TALK, "date": "2026-13-01" })).is_err());
            assert!(ipc.call("experience_import_text", json!({ "text": TALK, "date": "2026-11-20", "time": "25:00" })).is_err());
            let id = ipc.call("experience_import_text", json!({ "text": TALK, "date": "2026-11-20", "time": "19:30" })).unwrap().as_str().unwrap().to_string();
            let detail = ipc.call("experience_get", json!({ "id": id })).unwrap();
            assert_eq!((detail["experience"]["status"].as_str(), detail["segments"].as_array().unwrap().len()), (Some("ready"), 3));
            let speakers = detail["experience"]["speakers"].as_array().unwrap();
            assert!(speakers.iter().any(|s| s["isSelf"] == true), "'Ben' is the person themself");
            let mom = speakers.iter().find(|s| s["isSelf"] == false).unwrap()["key"].as_str().unwrap().to_string();
            let listed = ipc.call("experiences_list", json!({})).unwrap();
            assert_eq!(listed["items"].as_array().unwrap().len(), 1);
            assert_eq!(ipc.call("experience_search", json!({ "query": "börek ıspanaklı" })).unwrap(), json!([id]));
            assert_eq!(ipc.call("experience_search", json!({ "query": "100%_" })).unwrap(), json!([]), "LIKE wildcards are matched literally");
            assert_eq!(ipc.call("experience_search", json!({ "query": "a" })).unwrap(), json!([]), "one-letter terms are ignored");
            assert_eq!(ipc.call("experience_search", json!({ "query": "BÖREK ISPANAKLI" })).unwrap(), json!([id]), "Turkish capitals match their small letters");
            assert_eq!(ipc.call("experience_search", json!({ "query": "borek ispanakli" })).unwrap(), json!([id]), "typing without Turkish letters still finds the words");
            assert_eq!(ipc.call("experience_search", json!({ "query": "börek pizza" })).unwrap(), json!([]), "every word must appear");
            let moved = ipc.call("experience_update_when", json!({ "id": id, "date": "2026-11-21", "time": null })).unwrap();
            assert_eq!((moved["experience"]["occurredOn"].as_str(), moved["experience"]["startTime"].as_str()), (Some("2026-11-21"), None));
            ipc.call("experience_update_segment", json!({ "id": id, "seq": 2, "text": "Olur kızım, peynirli yaparız." })).unwrap();
            assert_eq!(ipc.call("experience_search", json!({ "query": "peynirli" })).unwrap(), json!([id]));
            assert!(ipc.call("experience_update_segment", json!({ "id": id, "seq": 2, "speaker": "S9" })).is_err(), "an unknown speaker is refused");
            let extra = ipc.call("experience_new_speaker", json!({ "id": id })).unwrap().as_str().unwrap().to_string();
            ipc.call("experience_update_segment", json!({ "id": id, "seq": 3, "speaker": extra })).unwrap();
            ipc.call("experience_update_segment", json!({ "id": id, "seq": 3, "speaker": "self" })).unwrap();
            ipc.call("experience_update_segment", json!({ "id": id, "seq": 1, "clearSpeaker": true })).unwrap();
            let named = ipc.call("experience_set_speaker", json!({ "id": id, "key": mom, "name": "Annem", "isSelf": false, "remember": true })).unwrap();
            let person = named["people"].as_array().unwrap().iter().find(|p| p["name"] == "Annem").expect("remembering a name keeps the person");
            assert_eq!(ipc.call("people_list", json!({})).unwrap().as_array().unwrap().len(), 1);
            let person_id = person["id"].as_str().unwrap().to_string();
            let merged = ipc.call("experience_set_speaker", json!({ "id": id, "key": extra, "personId": person_id, "isSelf": false, "remember": false })).unwrap();
            assert_eq!(merged["experience"]["speakers"].as_array().unwrap().iter().filter(|s| s["personId"] == person_id.as_str()).count(), 1, "two labels for one person become one speaker");
            let twin = ipc.call("experience_new_speaker", json!({ "id": id })).unwrap().as_str().unwrap().to_string();
            ipc.call("experience_update_segment", json!({ "id": id, "seq": 1, "speaker": twin })).unwrap();
            let merged_self = ipc.call("experience_set_speaker", json!({ "id": id, "key": twin, "isSelf": true, "remember": false })).unwrap();
            assert_eq!(merged_self["experience"]["speakers"].as_array().unwrap().iter().filter(|s| s["isSelf"] == true).count(), 1, "a second voice marked as me joins the first");
            let a = ipc.call("experience_new_speaker", json!({ "id": id })).unwrap().as_str().unwrap().to_string();
            let b = ipc.call("experience_new_speaker", json!({ "id": id })).unwrap().as_str().unwrap().to_string();
            ipc.call("experience_update_segment", json!({ "id": id, "seq": 1, "speaker": a })).unwrap();
            ipc.call("experience_update_segment", json!({ "id": id, "seq": 2, "speaker": b })).unwrap();
            ipc.call("experience_set_speaker", json!({ "id": id, "key": a, "name": "Komşu", "isSelf": false, "remember": false })).unwrap();
            let one = ipc.call("experience_set_speaker", json!({ "id": id, "key": b, "name": "komşu", "isSelf": false, "remember": false })).unwrap();
            assert_eq!(one["experience"]["speakers"].as_array().unwrap().iter().filter(|s| s["label"].as_str().map(str::to_lowercase).as_deref() == Some("komşu")).count(), 1, "the same unsaved name in any case is one speaker");
            let me = ipc.call("experience_set_speaker", json!({ "id": id, "key": a, "name": "Ben", "isSelf": false, "remember": false })).unwrap();
            assert!(me["experience"]["speakers"].as_array().unwrap().iter().any(|s| s["isSelf"] == true), "calling a speaker 'Ben' marks them as me");
            assert!(ipc.call("experience_set_speaker", json!({ "id": id, "key": "S77", "isSelf": true, "remember": false })).is_err());
            assert!(ipc.call("experience_set_speaker", json!({ "id": id, "key": mom, "personId": "f".repeat(32), "isSelf": false, "remember": false })).is_err());
            assert!(ipc.call("experience_set_speaker", json!({ "id": id, "key": mom, "name": "x".repeat(81), "isSelf": false, "remember": false })).is_err());
            assert!(ipc.call("experience_retry", json!({ "id": id })).is_err(), "a typed conversation has nothing to reprocess");
            ipc.call("experience_resume", json!({})).unwrap();
            ipc.call("experience_delete", json!({ "id": id })).unwrap();
            assert!(ipc.call("experience_get", json!({ "id": id })).is_err());
            assert!(ipc.call("experience_delete", json!({ "id": "../x" })).is_err());
        }

        #[test]
        fn files_are_inspected_and_imported_without_touching_the_original() {
            let signed = Signed::new("experience-files");
            let ipc = ipc(&signed);
            let srt = signed.dir.join("konusma.srt");
            std::fs::write(&srt, "1\n00:00:01,000 --> 00:00:03,500\nElif: Nasılsın?\n\n2\n00:00:04,000 --> 00:00:06,000\nAhmet: İyiyim, sen?\n").unwrap();
            let wav = signed.dir.join("ses.wav");
            crate::audio::write_wav(&wav, &vec![0.1f32; 16_000]).unwrap();
            let broken = signed.dir.join("bozuk.mp3");
            std::fs::write(&broken, b"not audio").unwrap();
            let picked = ipc.call("experience_inspect_files", json!({ "paths": [srt, wav, broken, signed.dir.join("yok.txt")] })).unwrap();
            let picked = picked.as_array().unwrap();
            assert_eq!((picked[0]["kind"].as_str(), picked[0]["conversations"].as_u64(), picked[0]["error"].is_null()), (Some("text"), Some(1), true));
            assert_eq!((picked[1]["kind"].as_str(), picked[1]["durationMs"].as_i64()), (Some("audio"), Some(1000)));
            assert!(picked[2]["error"].is_string() && picked[3]["error"].is_string());
            let ids = ipc.call("experience_import_file", json!({ "path": srt, "date": "2026-01-02" })).unwrap();
            assert_eq!(ids.as_array().unwrap().len(), 1);
            assert!(srt.is_file(), "the original file stays where it was");
            assert!(ipc.call("experience_import_file", json!({ "path": signed.dir.join("yok.txt"), "date": "2026-01-02" })).is_err());
            let ahmet = ipc.call("experience_get", json!({ "id": ids[0] })).unwrap();
            assert!(ahmet["experience"]["speakers"].as_array().unwrap().iter().any(|s| s["name"] == "Ahmet"));
        }
    }
}
