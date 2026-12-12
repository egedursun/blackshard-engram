use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;

use rusqlite::params;
use serde::Serialize;
use tauri::AppHandle;

use super::audio_in::{self, RATE};
use super::speech::{self, cosine, normalize, Models};
use super::store;
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::user_data::UserData;

pub const PROGRESS_EVENT: &str = "experience://progress";
pub const CHANGED_EVENT: &str = "experience://changed";
pub const VOICE_MODEL: &str = "campplus-zh-en-advanced";
const BLOCK: usize = RATE * 600;
const WINDOW: usize = RATE * 28;
pub(crate) const CLUSTER_THRESHOLD: f32 = 0.55;
const MATCH_THRESHOLD: f32 = 0.5;

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    pub id: String,
    pub stage: String,
    pub processed_ms: i64,
    pub duration_ms: i64,
    pub eta_ms: Option<i64>,
    pub downloaded: u64,
    pub total: u64,
}

#[derive(Default)]
pub struct Worker {
    running: AtomicBool,
    generation: AtomicU64,
    current: Mutex<Option<String>>,
    models: Mutex<Option<Arc<Models>>>,
    progress: Mutex<HashMap<String, Progress>>,
}

pub fn models_ready(models_dir: &Path) -> bool {
    crate::model::speech_ready(models_dir)
}

pub fn audio_dir(data: &UserData) -> PathBuf {
    data.recordings_dir.parent().map(|p| p.join("experiences")).unwrap_or_else(|| PathBuf::from("experiences"))
}

fn now_ms() -> i64 {
    crate::commands::now_ms()
}

impl Worker {
    pub fn progress(&self) -> Vec<Progress> {
        self.progress.lock().map(|p| p.values().cloned().collect()).unwrap_or_default()
    }

    pub fn stop(&self, profile: &str) {
        let working_for_it = self.current.lock().map(|c| c.as_deref() == Some(profile)).unwrap_or(false);
        if working_for_it {
            self.generation.fetch_add(1, Ordering::SeqCst);
        }
    }

    fn report(&self, app: &AppHandle, profile: &str, progress: Progress) {
        crate::alerts::emit_shown(app, profile, PROGRESS_EVENT, &progress);
        if let Ok(mut map) = self.progress.lock() {
            map.insert(progress.id.clone(), progress);
        }
    }

    fn done(&self, app: &AppHandle, profile: &str, id: &str) {
        if let Ok(mut map) = self.progress.lock() {
            map.remove(id);
        }
        crate::alerts::emit_shown(app, profile, CHANGED_EVENT, id);
    }

    async fn ensure_models(&self, app: &AppHandle, profile: &str, models_dir: &Path, id: &str) -> AppResult<Arc<Models>> {
        if let Some(m) = self.models.lock().ok().and_then(|m| m.clone()) {
            return Ok(m);
        }
        let dir = crate::model::speech_dir(models_dir);
        if !models_ready(models_dir) {
            let client = crate::fetch::client()?;
            let total: u64 = crate::model::SPEECH_ASSETS.iter().map(|a| a.bytes).sum();
            let report = |done: u64| {
                crate::alerts::emit_shown(app, profile, PROGRESS_EVENT, &Progress { id: id.to_string(), stage: "models".into(), downloaded: done.min(total), total, ..Default::default() });
            };
            crate::model::download_speech(&client, models_dir, &report, None).await?;
        }
        let vad = dir.join(crate::model::SPEECH_ASSETS[0].file);
        let embedder = dir.join(crate::model::SPEECH_ASSETS[1].file);
        let models = Arc::new(tauri::async_runtime::spawn_blocking(move || Models::load(&vad, &embedder)).await.map_err(|e| AppError::Internal(e.to_string()))??);
        if let Ok(mut slot) = self.models.lock() {
            *slot = Some(Arc::clone(&models));
        }
        Ok(models)
    }

    pub fn kick(state: AppState, app: AppHandle) {
        if state.experiences.running.swap(true, Ordering::SeqCst) {
            return;
        }
        tauri::async_runtime::spawn(async move {
            let mut last: Option<String> = None;
            loop {
                let Some((runtime, id)) = next_item(&state, last.as_deref()) else { break };
                let data = Arc::clone(&runtime.data);
                last = Some(data.profile_id.clone());
                if let Ok(mut current) = state.experiences.current.lock() {
                    *current = Some(data.profile_id.clone());
                }
                let generation = state.experiences.generation.load(Ordering::SeqCst);
                let outcome = crate::i18n::scope(runtime.lang(), process(&state, &app, &data, &id, generation)).await;
                if let Ok(mut current) = state.experiences.current.lock() {
                    *current = None;
                }
                let still_current = state.experiences.generation.load(Ordering::SeqCst) == generation;
                if let Err(e) = outcome {
                    if still_current {
                        if let Ok(conn) = data.conn() {
                            if store::row(&conn, &id).ok().flatten().is_some() {
                                let _ = store::set_status(&conn, &id, "failed", None, Some(&e.to_string()), now_ms());
                            }
                        }
                    }
                }
                state.experiences.done(&app, &data.profile_id, &id);
                state.search.poke();
                if !still_current && state.runtime(&data.profile_id).is_some() {
                    break;
                }
            }
            state.experiences.running.store(false, Ordering::SeqCst);
            if next_item(&state, None).is_some() {
                Worker::kick(state.clone(), app.clone());
            }
        });
    }
}

fn windows(regions: &[(usize, usize)], cut: usize) -> Vec<(usize, usize)> {
    let mut out: Vec<(usize, usize)> = Vec::new();
    for &(a, b) in regions {
        if a >= cut {
            break;
        }
        let b = b.min(cut);
        let mut s = a;
        while s < b {
            let e = (s + WINDOW).min(b);
            match out.last_mut() {
                Some(last) if e - last.0 <= WINDOW && s.saturating_sub(last.1) < RATE * 2 => last.1 = e,
                _ => out.push((s, e)),
            }
            s = e;
        }
    }
    out
}

fn next_item(state: &AppState, after: Option<&str>) -> Option<(Arc<crate::state::Runtime>, String)> {
    let open = state.open_runtimes();
    let start = after.and_then(|a| open.iter().position(|r| r.data.profile_id == a)).map(|i| i + 1).unwrap_or(0);
    (0..open.len()).map(|step| &open[(start + step) % open.len()]).find_map(|runtime| {
        let id = runtime.data.conn().ok().and_then(|c| store::pending(&c).ok()).and_then(|ids| ids.into_iter().next())?;
        Some((Arc::clone(runtime), id))
    })
}

async fn process(state: &AppState, app: &AppHandle, data: &Arc<UserData>, id: &str, generation: u64) -> AppResult<()> {
    let row = store::row(&*data.conn()?, id)?.ok_or_else(|| AppError::Validation(crate::t!("core.experience.not_found")))?;
    if row.source != "audio" {
        store::finish(&*data.conn()?, id, now_ms())?;
        return Ok(());
    }
    let worker = &state.experiences;
    worker.report(app, &data.profile_id, Progress { id: id.into(), stage: "models".into(), duration_ms: row.duration_ms, ..Default::default() });
    let models = worker.ensure_models(app, &data.profile_id, &state.models_dir, id).await?;
    let whisper = state.whisper_context()?;
    let path = audio_dir(data).join(row.audio_file.clone().ok_or_else(|| AppError::Validation(crate::t!("core.experience.audio_missing")))?);
    let state2 = state.clone();
    let app2 = app.clone();
    let data2 = Arc::clone(data);
    let id2 = id.to_string();
    let shared = Arc::clone(&models);
    tauri::async_runtime::spawn_blocking(move || {
        let worker = &state2.experiences;
        let report = |p: Progress| worker.report(&app2, &data2.profile_id, p);
        transcribe(&state2, &report, &data2, &id2, &path, &shared, &whisper, generation)
    })
    .await
    .map_err(|e| AppError::Internal(e.to_string()))??;
    let data2 = Arc::clone(data);
    let id2 = id.to_string();
    let app2 = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        crate::alerts::emit_shown(&app2, &data2.profile_id, PROGRESS_EVENT, &Progress { id: id2.clone(), stage: "speakers".into(), ..Default::default() });
        diarize(&data2, &models, &id2)
    })
    .await
    .map_err(|e| AppError::Internal(e.to_string()))??;
    store::finish(&*data.conn()?, id, now_ms())?;
    Ok(())
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn transcribe(state: &AppState, report: &dyn Fn(Progress), data: &UserData, id: &str, path: &Path, models: &Models, whisper: &whisper_rs::WhisperContext, generation: u64) -> AppResult<()> {
    let worker = &state.experiences;
    let mut stream = audio_in::open(path)?;
    let mut row = store::row(&*data.conn()?, id)?.ok_or_else(|| AppError::Validation(crate::t!("core.experience.not_found")))?;
    if row.duration_ms == 0 {
        if let Some(d) = stream.duration_ms {
            store::set_duration(&*data.conn()?, id, d)?;
            row.duration_ms = d;
        }
    }
    let mut offset = (row.processed_ms.max(0) as usize) * (RATE / 1000);
    if offset > 0 {
        stream.skip(offset)?;
    }
    let started = Instant::now();
    let resumed_at = offset;
    let mut buffer: Vec<f32> = Vec::new();
    let alive = || -> AppResult<()> {
        if worker.generation.load(Ordering::SeqCst) != generation {
            return Err(AppError::Validation(crate::t!("core.experience.stopped")));
        }
        match store::row(&*data.conn()?, id)? {
            Some(r) if r.status == "queued" || r.status == "processing" => Ok(()),
            _ => Err(AppError::Validation(crate::t!("core.experience.stopped"))),
        }
    };
    loop {
        alive()?;
        let mut finished = false;
        while buffer.len() < BLOCK {
            match stream.read(BLOCK - buffer.len())? {
                Some(chunk) => buffer.extend(chunk),
                None => {
                    finished = true;
                    break;
                }
            }
        }
        if buffer.is_empty() {
            break;
        }
        let probs = models.vad.probabilities(&buffer)?;
        let regions = speech::speech_regions(&probs, buffer.len());
        let cut = if finished {
            buffer.len()
        } else {
            match regions.last() {
                Some(&(a, b)) if b + RATE >= buffer.len() && a > 0 => a,
                _ => buffer.len(),
            }
        };
        for (a, b) in windows(&regions, cut) {
            alive()?;
            let samples = &buffer[a..b];
            let segments = {
                let _gate = state.transcribe_gate.lock().map_err(|_| AppError::Internal(crate::t!("core.experience.lock_poisoned")))?;
                crate::transcribe::segments(whisper, samples)?
            };
            let mut rows = Vec::with_capacity(segments.len());
            for s in segments {
                let from = ((s.start_ms.max(0) as usize) * RATE / 1000).min(samples.len());
                let to = ((s.end_ms.max(0) as usize) * RATE / 1000).clamp(from, samples.len());
                let embedding = if to - from >= RATE { models.embedder.embed(&samples[from..to])?.map(|v| speech::to_blob(&v)) } else { None };
                let start_ms = ((offset + a) * 1000 / RATE) as i64 + s.start_ms.max(0);
                let end_ms = ((offset + a) * 1000 / RATE) as i64 + s.end_ms.max(s.start_ms).max(0);
                rows.push((start_ms, end_ms, s.text, embedding));
            }
            let processed_ms = ((offset + b) * 1000 / RATE) as i64;
            {
                let conn = data.conn()?;
                let tx = conn.unchecked_transaction()?;
                for (start_ms, end_ms, text, embedding) in &rows {
                    store::add_segment(&tx, id, Some(*start_ms), Some(*end_ms), None, text, embedding.as_deref())?;
                }
                store::set_progress(&tx, id, processed_ms, "transcribing")?;
                tx.commit()?;
            }
            let done = (offset + b).saturating_sub(resumed_at) as f64;
            let rate = done / started.elapsed().as_secs_f64().max(0.001);
            let left = (row.duration_ms * RATE as i64 / 1000) as f64 - (offset + b) as f64;
            let eta_ms = (rate > 0.0 && left > 0.0 && done > (RATE * 30) as f64).then(|| (left / rate * 1000.0) as i64);
            report(Progress { id: id.into(), stage: "transcribing".into(), processed_ms, duration_ms: row.duration_ms, eta_ms, downloaded: 0, total: 0 });
        }
        offset += cut;
        buffer.drain(..cut);
        let processed_ms = (offset * 1000 / RATE) as i64;
        store::set_progress(&*data.conn()?, id, processed_ms, "transcribing")?;
        report(Progress { id: id.into(), stage: "transcribing".into(), processed_ms, duration_ms: row.duration_ms.max(processed_ms), eta_ms: None, downloaded: 0, total: 0 });
        if finished && buffer.is_empty() {
            break;
        }
    }
    let total_ms = (offset * 1000 / RATE) as i64;
    if row.duration_ms == 0 || (row.duration_ms - total_ms).abs() > 2000 {
        store::set_duration(&*data.conn()?, id, total_ms)?;
    }
    Ok(())
}

fn self_voice(data: &UserData, models: &Models) -> AppResult<Option<Vec<f32>>> {
    let stored: Option<(String, Vec<u8>)> = data.conn()?.query_row("SELECT voice_model, voiceprint FROM self_voice WHERE id = 1", [], |r| Ok((r.get(0)?, r.get(1)?))).ok();
    if let Some((model, blob)) = &stored {
        if model == VOICE_MODEL {
            return Ok(Some(speech::from_blob(blob)));
        }
    }
    let own: std::collections::HashSet<String> = {
        let conn = data.conn()?;
        let mut stmt = conn.prepare("SELECT audio_file FROM answers WHERE audio_file IS NOT NULL UNION SELECT audio_file FROM memories WHERE audio_file IS NOT NULL")?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
        rows.collect::<Result<_, _>>()?
    };
    let mut files: Vec<(u64, PathBuf)> = Vec::new();
    if let Ok(entries) = std::fs::read_dir(&data.recordings_dir) {
        for e in entries.flatten() {
            let p = e.path();
            let mine = p.file_name().and_then(|n| n.to_str()).is_some_and(|n| own.contains(n));
            if mine && p.extension().map(|x| x == "wav").unwrap_or(false) {
                files.push((e.metadata().map(|m| m.len()).unwrap_or(0), p));
            }
        }
    }
    let reference = data.voice_dir.join("reference.wav");
    if reference.is_file() {
        files.push((u64::MAX, reference));
    }
    files.sort_by_key(|f| std::cmp::Reverse(f.0));
    let mut sum: Option<Vec<f32>> = None;
    let mut used = 0i64;
    for (_, path) in files.into_iter().take(30) {
        let Ok(samples) = audio_in::read_all(&path, RATE * 40) else { continue };
        if let Some(v) = models.embedder.embed_long(&samples)? {
            match sum.as_mut() {
                Some(s) => s.iter_mut().zip(&v).for_each(|(a, b)| *a += b),
                None => sum = Some(v),
            }
            used += 1;
        }
    }
    let Some(sum) = sum else { return Ok(None) };
    let print = normalize(sum);
    data.conn()?.execute(
        "INSERT INTO self_voice (id, voice_model, voiceprint, sources, updated_at) VALUES (1, ?1, ?2, ?3, ?4)
         ON CONFLICT(id) DO UPDATE SET voice_model = excluded.voice_model, voiceprint = excluded.voiceprint, sources = excluded.sources, updated_at = excluded.updated_at",
        params![VOICE_MODEL, speech::to_blob(&print), used, now_ms()],
    )?;
    Ok(Some(print))
}

pub(crate) fn absorb_small(labels: &mut [Option<usize>], with: &[(usize, Vec<f32>)], rows: &[(i64, Option<Vec<u8>>, i64)]) {
    let count = labels.iter().flatten().max().map(|m| m + 1).unwrap_or(0);
    if count < 2 {
        return;
    }
    let mut seconds = vec![0f32; count];
    let mut members = vec![0usize; count];
    for (i, l) in labels.iter().enumerate() {
        if let Some(l) = l {
            seconds[*l] += rows[i].2.max(0) as f32 / 1000.0;
            members[*l] += 1;
        }
    }
    let big: Vec<usize> = (0..count).filter(|l| seconds[*l] >= 4.0 || members[*l] >= 3).collect();
    if big.is_empty() || big.len() == count {
        return;
    }
    let mut centroids: Vec<Vec<f32>> = Vec::new();
    for l in &big {
        let mut sum: Option<Vec<f32>> = None;
        for (i, v) in with {
            if labels[*i] == Some(*l) {
                match sum.as_mut() {
                    Some(s) => s.iter_mut().zip(v).for_each(|(a, b)| *a += b),
                    None => sum = Some(v.clone()),
                }
            }
        }
        centroids.push(normalize(sum.unwrap_or_default()));
    }
    for (i, v) in with {
        if let Some(l) = labels[*i] {
            if !big.contains(&l) {
                let best = centroids.iter().enumerate().map(|(k, c)| (k, cosine(c, v))).max_by(|a, b| a.1.total_cmp(&b.1)).map(|(k, _)| big[k]);
                labels[*i] = best;
            }
        }
    }
    let mut remap: HashMap<usize, usize> = HashMap::new();
    for l in labels.iter_mut().flatten() {
        let next = remap.len();
        *l = *remap.entry(*l).or_insert(next);
    }
}

pub fn people_prints(conn: &rusqlite::Connection) -> AppResult<Vec<(String, Vec<f32>)>> {
    let mut stmt = conn.prepare("SELECT id, voiceprint FROM people WHERE voiceprint IS NOT NULL AND voice_model = ?1")?;
    let rows = stmt.query_map(params![VOICE_MODEL], |r| Ok((r.get::<_, String>(0)?, speech::from_blob(&r.get::<_, Vec<u8>>(1)?))))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub(crate) fn diarize(data: &UserData, models: &Models, id: &str) -> AppResult<()> {
    let rows: Vec<(i64, Option<Vec<u8>>, i64)> = {
        let conn = data.conn()?;
        let mut stmt = conn.prepare("SELECT seq, embedding, COALESCE(end_ms, 0) - COALESCE(start_ms, 0) FROM experience_segments WHERE experience_id = ?1 ORDER BY seq")?;
        let r = stmt.query_map(params![id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?.collect::<Result<_, _>>()?;
        r
    };
    if rows.is_empty() {
        return Ok(());
    }
    let with: Vec<(usize, Vec<f32>)> = rows.iter().enumerate().filter_map(|(i, (_, e, _))| e.as_ref().map(|b| (i, speech::from_blob(b)))).collect();
    let mut labels: Vec<Option<usize>> = vec![None; rows.len()];
    if !with.is_empty() {
        let assigned = speech::cluster(&with.iter().map(|(_, v)| v.clone()).collect::<Vec<_>>(), CLUSTER_THRESHOLD);
        for ((i, _), l) in with.iter().zip(assigned) {
            labels[*i] = Some(l);
        }
    }
    absorb_small(&mut labels, &with, &rows);
    for i in 0..labels.len() {
        if labels[i].is_none() {
            let before = (0..i).rev().find_map(|j| labels[j]);
            let after = (i + 1..labels.len()).find_map(|j| labels[j]);
            labels[i] = before.or(after).or(Some(0));
        }
    }
    let count = labels.iter().flatten().max().map(|m| m + 1).unwrap_or(1);
    let mut centroids: Vec<Vec<f32>> = vec![vec![0.0; models.embedder.dim]; count];
    let mut weights = vec![0f32; count];
    for (i, v) in &with {
        if let Some(l) = labels[*i] {
            let w = (rows[*i].2.max(500) as f32 / 1000.0).min(15.0);
            centroids[l].iter_mut().zip(v).for_each(|(c, x)| *c += x * w);
            weights[l] += w;
        }
    }
    let centroids: Vec<Option<Vec<f32>>> = centroids.into_iter().zip(&weights).map(|(c, w)| (*w > 0.0).then(|| normalize(c))).collect();
    let me = self_voice(data, models)?;
    let people = people_prints(&*data.conn()?)?;
    let mut self_label: Option<usize> = None;
    if let Some(me) = &me {
        self_label = centroids.iter().enumerate().filter_map(|(l, c)| c.as_ref().map(|c| (l, cosine(c, me)))).filter(|(_, s)| *s >= MATCH_THRESHOLD).max_by(|a, b| a.1.total_cmp(&b.1)).map(|(l, _)| l);
    }
    let mut person_for: HashMap<usize, String> = HashMap::new();
    let mut pairs: Vec<(usize, String, f32)> = Vec::new();
    for (l, c) in centroids.iter().enumerate() {
        if Some(l) == self_label {
            continue;
        }
        if let Some(c) = c {
            for (pid, print) in &people {
                let s = cosine(c, print);
                if s >= MATCH_THRESHOLD {
                    pairs.push((l, pid.clone(), s));
                }
            }
        }
    }
    pairs.sort_by(|a, b| b.2.total_cmp(&a.2));
    for (l, pid, _) in pairs {
        if !person_for.contains_key(&l) && !person_for.values().any(|p| p == &pid) {
            person_for.insert(l, pid);
        }
    }
    let mut order: Vec<usize> = Vec::new();
    for l in labels.iter().flatten() {
        if !order.contains(l) {
            order.push(*l);
        }
    }
    let mut keys: HashMap<usize, String> = HashMap::new();
    let mut n = 0;
    for l in &order {
        let key = if Some(*l) == self_label {
            "self".to_string()
        } else {
            n += 1;
            format!("S{n}")
        };
        keys.insert(*l, key);
    }
    let conn = data.conn()?;
    let tx = conn.unchecked_transaction()?;
    tx.execute("DELETE FROM experience_speakers WHERE experience_id = ?1", params![id])?;
    for l in &order {
        let key = &keys[l];
        let centroid = centroids.get(*l).cloned().flatten().map(|c| speech::to_blob(&c));
        store::upsert_speaker(&tx, id, key, None, person_for.get(l).map(String::as_str), Some(*l) == self_label, true, centroid.as_deref())?;
    }
    for (i, (seq, _, _)) in rows.iter().enumerate() {
        let key = labels[i].and_then(|l| keys.get(&l)).cloned();
        tx.execute("UPDATE experience_segments SET speaker = ?3 WHERE experience_id = ?1 AND seq = ?2", params![id, seq, key])?;
    }
    tx.commit()?;
    Ok(())
}

pub fn remember(conn: &rusqlite::Connection, id: &str, key: &str, person_id: &str, now: i64) -> AppResult<usize> {
    let centroid: Option<Vec<u8>> = conn.query_row("SELECT centroid FROM experience_speakers WHERE experience_id = ?1 AND speaker = ?2", params![id, key], |r| r.get(0)).ok().flatten();
    let Some(centroid) = centroid.map(|b| speech::from_blob(&b)) else { return Ok(0) };
    let (old, samples): (Option<Vec<u8>>, i64) = conn.query_row("SELECT voiceprint, samples FROM people WHERE id = ?1 AND (voice_model IS NULL OR voice_model = ?2)", params![person_id, VOICE_MODEL], |r| Ok((r.get(0)?, r.get(1)?))).unwrap_or((None, 0));
    let print = match old.map(|b| speech::from_blob(&b)) {
        Some(prev) if prev.len() == centroid.len() => normalize(prev.iter().zip(&centroid).map(|(p, c)| p * samples.max(1) as f32 + c).collect()),
        _ => centroid,
    };
    conn.execute("UPDATE people SET voiceprint = ?2, voice_model = ?3, samples = samples + 1, updated_at = ?4 WHERE id = ?1", params![person_id, speech::to_blob(&print), VOICE_MODEL, now])?;
    let mut stmt = conn.prepare("SELECT experience_id, speaker, centroid FROM experience_speakers WHERE automatic = 1 AND is_self = 0 AND person_id IS NULL AND centroid IS NOT NULL")?;
    let candidates: Vec<(String, String, Vec<u8>)> = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?.collect::<Result<_, _>>()?;
    let mut matched = 0;
    for (exp, spk, blob) in candidates {
        let taken: bool = conn.query_row("SELECT EXISTS(SELECT 1 FROM experience_speakers WHERE experience_id = ?1 AND person_id = ?2)", params![exp, person_id], |r| r.get(0))?;
        if !taken && cosine(&speech::from_blob(&blob), &print) >= MATCH_THRESHOLD {
            conn.execute("UPDATE experience_speakers SET person_id = ?3 WHERE experience_id = ?1 AND speaker = ?2", params![exp, spk, person_id])?;
            matched += 1;
        }
    }
    Ok(matched)
}

pub fn mark_self(conn: &rusqlite::Connection, id: &str, key: &str, now: i64) -> AppResult<()> {
    let centroid: Option<Vec<u8>> = conn.query_row("SELECT centroid FROM experience_speakers WHERE experience_id = ?1 AND speaker = ?2", params![id, key], |r| r.get(0)).ok().flatten();
    if let Some(c) = centroid.map(|b| speech::from_blob(&b)) {
        let stored: Option<(Vec<u8>, i64)> = conn.query_row("SELECT voiceprint, sources FROM self_voice WHERE id = 1 AND voice_model = ?1", params![VOICE_MODEL], |r| Ok((r.get(0)?, r.get(1)?))).ok();
        let print = match stored {
            Some((blob, n)) => normalize(speech::from_blob(&blob).iter().zip(&c).map(|(p, x)| p * n.max(1) as f32 + x * 3.0).collect()),
            None => c,
        };
        conn.execute(
            "INSERT INTO self_voice (id, voice_model, voiceprint, sources, updated_at) VALUES (1, ?1, ?2, 1, ?3)
             ON CONFLICT(id) DO UPDATE SET voiceprint = excluded.voiceprint, sources = self_voice.sources + 3, updated_at = excluded.updated_at",
            params![VOICE_MODEL, speech::to_blob(&print), now],
        )?;
    }
    Ok(())
}
