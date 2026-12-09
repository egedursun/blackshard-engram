use std::collections::HashSet;

use rusqlite::Connection;
use serde::Serialize;

use super::store::{self, Finish, Item, Modality, Scope};
use super::{Mode, Probe, Runner};
use crate::error::{AppError, AppResult};
use crate::user_data::UserData;

const CAPTIONS_PER_CALL: usize = 4;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Stage {
    Visual,
    Audio,
    VideoFeatures,
    AudioFeatures,
}

impl Stage {
    pub const ORDER: [Stage; 4] = [Stage::Visual, Stage::Audio, Stage::VideoFeatures, Stage::AudioFeatures];

    pub fn as_str(self) -> &'static str {
        match self {
            Stage::Visual => "visual",
            Stage::Audio => "audio",
            Stage::VideoFeatures => "video_features",
            Stage::AudioFeatures => "audio_features",
        }
    }

    fn needs_video(self) -> bool {
        matches!(self, Stage::Visual | Stage::VideoFeatures)
    }
}

#[derive(Debug, Clone, Default, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Stats {
    pub files: usize,
    pub described: usize,
    pub failed: usize,
    pub captions: usize,
}

pub fn stats(data: &UserData, conn: &Connection) -> AppResult<Stats> {
    let mut out = Stats::default();
    for scope in [Scope::Engram, Scope::Agent] {
        let items = store::items(data, conn, scope)?;
        let runs = store::runs(conn, scope)?;
        out.files += items.len();
        let run = |i: &Item, s: &Stage| runs.get(&(i.id.clone(), s.as_str().to_string()));
        out.described += items.iter().filter(|i| Stage::ORDER.iter().all(|s| run(i, s).is_some_and(|r| r.finished()))).count();
        out.failed += items.iter().filter(|i| Stage::ORDER.iter().any(|s| run(i, s).is_some_and(|r| r.blocked()))).count();
        out.captions += conn.query_row(&format!("SELECT COUNT(*) FROM {} WHERE source = 'index'", scope.segments()), [], |r| r.get::<_, i64>(0))? as usize;
    }
    Ok(out)
}

pub fn pending(data: &UserData, conn: &Connection) -> AppResult<Vec<(Stage, Vec<Item>)>> {
    let mut out = Vec::new();
    let mut lists = Vec::new();
    for scope in [Scope::Engram, Scope::Agent] {
        lists.push((store::items(data, conn, scope)?, store::runs(conn, scope)?));
    }
    for stage in Stage::ORDER {
        let mut items = Vec::new();
        for (list, runs) in &lists {
            for item in list {
                let run = runs.get(&(item.id.clone(), stage.as_str().to_string()));
                if !run.is_some_and(|r| r.finished() || r.blocked()) && item.path.is_file() {
                    items.push(item.clone());
                }
            }
        }
        if !items.is_empty() {
            out.push((stage, items));
        }
    }
    Ok(out)
}

pub struct Gate<'a> {
    pub keep_going: &'a dyn Fn() -> bool,
    pub wait_turn: &'a dyn Fn() -> bool,
}

fn absent(data: &UserData, item: &Item, stage: Stage, probe: &Probe) -> AppResult<()> {
    let finish = Finish { status: "absent", duration_ms: Some(probe.duration_ms), source_hash: None, file_name: None, encoder: None, fingerprint: None, clip_ms: None, clips: None };
    store::finish(&*data.conn()?, item.scope, &item.id, stage.as_str(), &finish, crate::commands::now_ms())
}

pub fn process(runner: &Runner, data: &UserData, item: &Item, stage: Stage, probe: &Probe, gate: &Gate<'_>, progress: &mut dyn FnMut(f64)) -> AppResult<()> {
    let present = if stage.needs_video() { probe.video } else { probe.audio };
    if !present {
        return absent(data, item, stage, probe);
    }
    match stage {
        Stage::Visual => {
            let done: HashSet<i64> = store::segments(&*data.conn()?, item.scope, &item.id, Modality::Visual)?.into_iter().filter(|s| s.indexed).map(|s| s.window_end_ms).collect();
            let all = super::index_seconds(probe.duration_ms);
            let left: Vec<u32> = all.iter().copied().filter(|t| !done.contains(&(((*t as i64) + 1) * 1000).min(probe.duration_ms))).collect();
            captions(runner, data, item, Modality::Visual, probe, gate, progress, all.len(), &left, |runner, part, p| runner.caption_video(&item.path, part, p))
        }
        Stage::Audio => {
            let done: HashSet<(i64, i64)> = store::segments(&*data.conn()?, item.scope, &item.id, Modality::Audio)?.into_iter().map(|s| (s.window_start_ms, s.window_end_ms)).collect();
            let all = super::audio_windows(probe.duration_ms, 0, probe.duration_ms, super::AUDIO_WINDOW_MS);
            let left: Vec<(i64, i64)> = all.iter().copied().filter(|w| !done.contains(w)).collect();
            captions(runner, data, item, Modality::Audio, probe, gate, progress, all.len(), &left, |runner, part, p| runner.caption_audio(&item.path, part, p))
        }
        Stage::VideoFeatures => features(runner, data, item, Mode::Video, gate, progress),
        Stage::AudioFeatures => features(runner, data, item, Mode::Audio, gate, progress),
    }
}

#[allow(clippy::too_many_arguments)]
fn captions<T: Clone>(
    runner: &Runner,
    data: &UserData,
    item: &Item,
    modality: Modality,
    probe: &Probe,
    gate: &Gate<'_>,
    progress: &mut dyn FnMut(f64),
    total: usize,
    left: &[T],
    call: impl Fn(&Runner, &[T], &mut dyn FnMut(&str, f64)) -> AppResult<Vec<super::Caption>>,
) -> AppResult<()> {
    let mut finished = total - left.len();
    for part in left.chunks(CAPTIONS_PER_CALL) {
        if !(gate.wait_turn)() || !(gate.keep_going)() {
            return Err(AppError::Cancelled(String::new()));
        }
        let base = finished;
        let made = call(runner, part, &mut |stage, value| {
            if stage == "caption" {
                progress((base as f64 + value * part.len() as f64) / total.max(1) as f64);
            }
        })?;
        store::save_segments(&*data.conn()?, item.scope, &item.id, modality, &made, true, crate::commands::now_ms())?;
        finished += part.len();
        progress(finished as f64 / total.max(1) as f64);
    }
    let stage = if modality == Modality::Visual { Stage::Visual } else { Stage::Audio };
    let finish = Finish { status: "done", duration_ms: Some(probe.duration_ms), source_hash: None, file_name: None, encoder: None, fingerprint: None, clip_ms: None, clips: None };
    store::finish(&*data.conn()?, item.scope, &item.id, stage.as_str(), &finish, crate::commands::now_ms())
}

fn features(runner: &Runner, data: &UserData, item: &Item, mode: Mode, gate: &Gate<'_>, progress: &mut dyn FnMut(f64)) -> AppResult<()> {
    if !(gate.wait_turn)() || !(gate.keep_going)() {
        return Err(AppError::Cancelled(String::new()));
    }
    let output = store::feature_path(data, item.scope, &item.id, mode);
    let source_hash = super::file_hash(&item.path)?;
    let encoded = runner.encode(&item.path, mode, &output, &mut |stage, value| {
        if stage == "encode" {
            progress(value);
        }
    })?;
    let name = output.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let finish = Finish {
        status: "done",
        duration_ms: Some(encoded.duration_ms),
        source_hash: Some(&source_hash),
        file_name: Some(&name),
        encoder: Some(mode.encoder()),
        fingerprint: Some(&encoded.fingerprint),
        clip_ms: Some(encoded.clip_ms),
        clips: Some(encoded.clips),
    };
    store::finish(&*data.conn()?, item.scope, &item.id, mode.stage(), &finish, crate::commands::now_ms())
}
