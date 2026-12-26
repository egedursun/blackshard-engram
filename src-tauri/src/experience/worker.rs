use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;

use rusqlite::params;
use serde::Serialize;
use tauri::{AppHandle, Runtime};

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
    pub fn busy(&self) -> bool {
        self.running.load(Ordering::SeqCst)
    }

    pub fn progress(&self) -> Vec<Progress> {
        self.progress.lock().map(|p| p.values().cloned().collect()).unwrap_or_default()
    }

    pub fn stop(&self, profile: &str) {
        let working_for_it = self.current.lock().map(|c| c.as_deref() == Some(profile)).unwrap_or(false);
        if working_for_it {
            self.generation.fetch_add(1, Ordering::SeqCst);
        }
    }

    fn report<R: Runtime>(&self, app: &AppHandle<R>, profile: &str, progress: Progress) {
        crate::alerts::emit_shown(app, profile, PROGRESS_EVENT, &progress);
        if let Ok(mut map) = self.progress.lock() {
            map.insert(progress.id.clone(), progress);
        }
    }

    fn done<R: Runtime>(&self, app: &AppHandle<R>, profile: &str, id: &str) {
        if let Ok(mut map) = self.progress.lock() {
            map.remove(id);
        }
        crate::alerts::emit_shown(app, profile, CHANGED_EVENT, id);
    }

    async fn ensure_models<R: Runtime>(&self, app: &AppHandle<R>, profile: &str, models_dir: &Path, id: &str) -> AppResult<Arc<Models>> {
        if !models_ready(models_dir) {
            let client = crate::fetch::client()?;
            let total: u64 = crate::model::SPEECH_ASSETS.iter().map(|a| a.bytes).sum();
            let report = |done: u64| {
                crate::alerts::emit_shown(app, profile, PROGRESS_EVENT, &Progress { id: id.to_string(), stage: "models".into(), downloaded: done.min(total), total, ..Default::default() });
            };
            crate::model::download_speech(&client, models_dir, &report, None).await?;
        }
        let dir = models_dir.to_path_buf();
        tauri::async_runtime::spawn_blocking(move || Models::shared(&dir)).await.map_err(|e| AppError::Internal(e.to_string()))?
    }

    pub fn kick<R: Runtime>(state: AppState, app: AppHandle<R>) {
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
                let outcome = crate::kept::run("experience_import", &data.profile_id, crate::i18n::scope(runtime.lang(), process(&state, &app, &data, &id, generation))).await;
                if let Ok(mut current) = state.experiences.current.lock() {
                    *current = None;
                }
                let still_current = state.experiences.generation.load(Ordering::SeqCst) == generation;
                if let Err(e) = outcome {
                    if still_current {
                        if let Ok(conn) = data.conn() {
                            if store::row(&conn, &id).ok().flatten().is_some() {
                                crate::noted::kept("experience_failed", store::set_status(&conn, &id, "failed", None, Some(&e.to_string()), now_ms()));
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

async fn process<R: Runtime>(state: &AppState, app: &AppHandle<R>, data: &Arc<UserData>, id: &str, generation: u64) -> AppResult<()> {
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
            let eta_ms = (rate > 0.0 && left > 0.0 && done > (RATE * 30) as f64).then_some((left / rate * 1000.0) as i64);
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
    diarize_with(data, models.embedder.dim, || self_voice(data, models), id)
}

fn diarize_with(data: &UserData, dim: usize, own_voice: impl FnOnce() -> AppResult<Option<Vec<f32>>>, id: &str) -> AppResult<()> {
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
    let mut centroids: Vec<Vec<f32>> = vec![vec![0.0; dim]; count];
    let mut weights = vec![0f32; count];
    for (i, v) in &with {
        if let Some(l) = labels[*i] {
            let w = (rows[*i].2.max(500) as f32 / 1000.0).min(15.0);
            centroids[l].iter_mut().zip(v).for_each(|(c, x)| *c += x * w);
            weights[l] += w;
        }
    }
    let centroids: Vec<Option<Vec<f32>>> = centroids.into_iter().zip(&weights).map(|(c, w)| (*w > 0.0).then(|| normalize(c))).collect();
    let me = own_voice()?;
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
    let mut stmt = conn.prepare("SELECT experience_id, speaker, centroid FROM experience_speakers WHERE automatic = 1 AND is_self = 0 AND person_id IS NULL AND centroid IS NOT NULL AND NOT (experience_id = ?1 AND speaker = ?2)")?;
    let candidates: Vec<(String, String, Vec<u8>)> = stmt.query_map(params![id, key], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?.collect::<Result<_, _>>()?;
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn speech_is_cut_into_windows_that_never_pass_the_cut_and_close_gaps_are_joined() {
        let second = RATE;
        assert!(windows(&[], 10 * second).is_empty());
        let joined = windows(&[(0, 5 * second), (6 * second, 10 * second)], 60 * second);
        assert_eq!(joined, vec![(0, 10 * second)], "a short pause joins two pieces into one window");
        let apart = windows(&[(0, 5 * second), (9 * second, 12 * second)], 60 * second);
        assert_eq!(apart.len(), 2, "a long pause keeps them apart");
        let long = windows(&[(0, 70 * second)], 60 * second);
        assert!(long.iter().all(|(a, b)| b - a <= WINDOW && *b <= 60 * second), "{long:?}");
        assert_eq!(long.last().unwrap().1, 60 * second);
        assert!(windows(&[(61 * second, 62 * second)], 60 * second).is_empty(), "speech after the cut waits for the next block");
    }

    #[test]
    fn a_tiny_cluster_joins_the_nearest_big_one_and_labels_stay_dense() {
        let a = speech::normalize(vec![1.0, 0.0, 0.0]);
        let b = speech::normalize(vec![0.0, 1.0, 0.0]);
        let near_a = speech::normalize(vec![0.9, 0.1, 0.0]);
        let with = vec![(0, a.clone()), (1, a.clone()), (2, a.clone()), (3, b.clone()), (4, b.clone()), (5, b), (6, near_a)];
        let rows: Vec<(i64, Option<Vec<u8>>, i64)> = (0..7).map(|i| (i, None, 1000)).collect();
        let mut labels = vec![Some(0), Some(0), Some(0), Some(2), Some(2), Some(2), Some(3)];
        absorb_small(&mut labels, &with, &rows);
        assert_eq!(labels, vec![Some(0), Some(0), Some(0), Some(1), Some(1), Some(1), Some(0)]);
        let mut single = vec![Some(0), Some(0)];
        absorb_small(&mut single, &with[..2], &rows[..2]);
        assert_eq!(single, vec![Some(0), Some(0)], "one speaker is left alone");
    }

    mod integration {
        use super::*;
        use crate::testdir::TempDir;

        const PROFILE: &str = "0123456789abcdef0123456789abcdef";

        fn voice(x: f32, y: f32) -> Vec<f32> {
            speech::normalize(vec![x, y, 0.05])
        }

        #[test]
        fn speakers_are_told_apart_the_owner_is_recognised_and_known_people_are_matched() {
            let dir = TempDir::new("diarize");
            let data = UserData::open(dir.path(), PROFILE, crate::vault::Vault::for_tests(PROFILE)).unwrap();
            let id = "e".repeat(32);
            let mom = {
                let conn = data.conn().unwrap();
                store::insert(&conn, &id, "2026-11-20", None, "audio", None, Some("a.wav"), 0, "processing", 1).unwrap();
                let mom = store::ensure_person(&conn, "Annem", 1).unwrap();
                conn.execute("UPDATE people SET voiceprint = ?2, voice_model = ?3, samples = 1 WHERE id = ?1", params![mom, speech::to_blob(&voice(0.0, 1.0)), VOICE_MODEL]).unwrap();
                for (i, (embedding, text)) in [(Some(voice(1.0, 0.0)), "Anne, nasılsın?"), (Some(voice(0.0, 1.0)), "İyiyim kızım."), (None, "Hı hı."), (Some(voice(0.98, 0.02)), "Börek yapalım."), (Some(voice(0.02, 0.98)), "Olur.")].into_iter().enumerate() {
                    let at = i as i64 * 5_000;
                    store::add_segment(&conn, &id, Some(at), Some(at + 4_500), None, text, embedding.as_ref().map(|e| speech::to_blob(e)).as_deref()).unwrap();
                }
                mom
            };
            diarize_with(&data, 3, || Ok(Some(voice(1.0, 0.0))), &id).unwrap();
            let conn = data.conn().unwrap();
            let speakers: Vec<(String, Option<i64>, Option<String>)> = conn
                .prepare("SELECT s.speaker, s.is_self, s.person_id FROM experience_speakers s WHERE s.experience_id = ?1 ORDER BY s.speaker")
                .unwrap()
                .query_map(params![id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
                .unwrap()
                .collect::<Result<_, _>>()
                .unwrap();
            assert_eq!(speakers, vec![("S1".to_string(), Some(0), Some(mom.clone())), ("self".to_string(), Some(1), None)]);
            let said: Vec<Option<String>> = conn.prepare("SELECT speaker FROM experience_segments WHERE experience_id = ?1 ORDER BY seq").unwrap().query_map(params![id], |r| r.get(0)).unwrap().collect::<Result<_, _>>().unwrap();
            assert_eq!(said, [Some("self"), Some("S1"), Some("S1"), Some("self"), Some("S1")].map(|s| s.map(str::to_string)), "a line without a voice print takes its neighbour's speaker");
            drop(conn);
            diarize_with(&data, 3, || Ok(None), &id).unwrap();
            let again: i64 = data.conn().unwrap().query_row("SELECT COUNT(*) FROM experience_speakers WHERE experience_id = ?1 AND is_self = 1", params![id], |r| r.get(0)).unwrap();
            assert_eq!(again, 0, "without the owner's voice nobody is marked as them");
            let empty = "f".repeat(32);
            store::insert(&data.conn().unwrap(), &empty, "2026-11-20", None, "audio", None, Some("b.wav"), 0, "processing", 1).unwrap();
            diarize_with(&data, 3, || panic!("an empty recording needs no voice"), &empty).unwrap();
        }

        #[test]
        fn naming_a_speaker_teaches_the_voice_and_finds_it_in_other_conversations() {
            let dir = TempDir::new("remember");
            let data = UserData::open(dir.path(), PROFILE, crate::vault::Vault::for_tests(PROFILE)).unwrap();
            let conn = data.conn().unwrap();
            let (first, second) = ("a".repeat(32), "b".repeat(32));
            for id in [&first, &second] {
                store::insert(&conn, id, "2026-11-20", None, "audio", None, None, 0, "ready", 1).unwrap();
            }
            store::upsert_speaker(&conn, &first, "S1", None, None, false, true, Some(&speech::to_blob(&voice(1.0, 0.0)))).unwrap();
            store::upsert_speaker(&conn, &second, "S2", None, None, false, true, Some(&speech::to_blob(&voice(0.97, 0.03)))).unwrap();
            store::upsert_speaker(&conn, &second, "S3", None, None, false, true, Some(&speech::to_blob(&voice(0.0, 1.0)))).unwrap();
            let dad = store::ensure_person(&conn, "Babam", 1).unwrap();
            assert_eq!(remember(&conn, &first, "missing", &dad, 2).unwrap(), 0, "an unknown speaker teaches nothing");
            assert_eq!(remember(&conn, &first, "S1", &dad, 2).unwrap(), 1, "the same voice elsewhere is recognised");
            assert_eq!(people_prints(&conn).unwrap().len(), 1);
            let matched: Option<String> = conn.query_row("SELECT person_id FROM experience_speakers WHERE experience_id = ?1 AND speaker = 'S2'", params![second], |r| r.get(0)).unwrap();
            assert_eq!(matched.as_deref(), Some(dad.as_str()));
            let other: Option<String> = conn.query_row("SELECT person_id FROM experience_speakers WHERE experience_id = ?1 AND speaker = 'S3'", params![second], |r| r.get(0)).unwrap();
            assert_eq!(other, None, "a different voice stays unnamed");
            mark_self(&conn, &second, "S3", 3).unwrap();
            mark_self(&conn, &second, "S3", 4).unwrap();
            let (print, sources): (Vec<u8>, i64) = conn.query_row("SELECT voiceprint, sources FROM self_voice WHERE id = 1", [], |r| Ok((r.get(0)?, r.get(1)?))).unwrap();
            assert_eq!(sources, 4);
            assert!(speech::cosine(&speech::from_blob(&print), &voice(0.0, 1.0)) > 0.99);
            mark_self(&conn, &second, "S9", 5).unwrap();
        }

        #[test]
        fn the_worker_finishes_typed_conversations_and_takes_the_next_item_from_each_open_profile_in_turn() {
            let signed = crate::testdir::Signed::new("worker-queue");
            let other = signed.another("Mert", "mertin-sifresi-1");
            signed.state.open_in_background(&other, "mertin-sifresi-1", 5).unwrap();
            let mine = signed.data();
            let theirs = std::sync::Arc::clone(&signed.state.runtime(&other).unwrap().data);
            let (first, second) = ("a".repeat(32), "b".repeat(32));
            store::insert(&mine.conn().unwrap(), &first, "2026-01-01", None, "text", None, None, 0, "queued", 1).unwrap();
            store::insert(&theirs.conn().unwrap(), &second, "2026-01-02", None, "text", None, None, 0, "queued", 1).unwrap();
            let (start, _) = next_item(&signed.state, None).unwrap();
            let (after, _) = next_item(&signed.state, Some(&start.data.profile_id)).unwrap();
            assert_ne!(start.data.profile_id, after.data.profile_id, "profiles take turns");
            let ipc = crate::testdir::Ipc::new(&signed.state, tauri::generate_handler![]);
            let app = ipc.app.handle().clone();
            tauri::async_runtime::block_on(process(&signed.state, &app, &mine, &first, 0)).unwrap();
            assert_eq!(store::row(&mine.conn().unwrap(), &first).unwrap().unwrap().status, "ready");
            assert!(tauri::async_runtime::block_on(process(&signed.state, &app, &mine, &"c".repeat(32), 0)).is_err(), "an item that is gone is reported");
            signed.state.experiences.report(&app, &mine.profile_id, Progress { id: second.clone(), stage: "models".into(), ..Default::default() });
            assert_eq!(signed.state.experiences.progress().len(), 1);
            signed.state.experiences.done(&app, &mine.profile_id, &second);
            assert!(signed.state.experiences.progress().is_empty());
            *signed.state.experiences.current.lock().unwrap() = Some(other.clone());
            let before = signed.state.experiences.generation.load(Ordering::SeqCst);
            signed.state.experiences.stop(&mine.profile_id);
            assert_eq!(signed.state.experiences.generation.load(Ordering::SeqCst), before, "stopping another profile leaves the running item alone");
            signed.state.experiences.stop(&other);
            assert_eq!(signed.state.experiences.generation.load(Ordering::SeqCst), before + 1, "stopping its own profile interrupts it");
            assert!(audio_dir(&mine).ends_with("experiences"));
            assert!(!models_ready(&signed.state.models_dir));
        }

        #[test]
        fn a_kicked_worker_works_through_the_queue_and_announces_each_finished_item() {
            use tauri::Listener;
            let signed = crate::testdir::Signed::new("worker-kick");
            let data = signed.data();
            let ids = ["a".repeat(32), "b".repeat(32)];
            for id in &ids {
                store::insert(&data.conn().unwrap(), id, "2026-01-01", None, "text", None, None, 0, "queued", 1).unwrap();
            }
            let ipc = crate::testdir::Ipc::new(&signed.state, tauri::generate_handler![]);
            let (tx, rx) = std::sync::mpsc::channel::<String>();
            ipc.app.listen_any(CHANGED_EVENT, move |event| {
                let _ = tx.send(event.payload().trim_matches('"').to_string());
            });
            Worker::kick(signed.state.clone(), ipc.app.handle().clone());
            Worker::kick(signed.state.clone(), ipc.app.handle().clone());
            let mut done: Vec<String> = (0..2).map(|_| rx.recv_timeout(std::time::Duration::from_secs(30)).expect("each item is announced")).collect();
            done.sort();
            assert_eq!(done, ids.to_vec());
            for id in &ids {
                assert_eq!(store::row(&data.conn().unwrap(), id).unwrap().unwrap().status, "ready");
            }
            assert!(next_item(&signed.state, None).is_none(), "the queue is empty");
        }
    }
}
