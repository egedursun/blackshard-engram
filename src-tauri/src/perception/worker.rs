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

#[cfg(all(test, unix))]
pub mod tests {
    use super::*;
    use crate::media_harness::{engine_files, place_assets, ready_runtime, Desk, ManualClock, TempDir};
    use std::path::{Path, PathBuf};
    use std::sync::Arc;

    pub const PERCEPTION_WORKER: &str = r#"import json, os, sys
print(json.dumps({'event': 'ready'}), flush=True)
for line in sys.stdin:
    r = json.loads(line)
    op = r.get('op')
    if op == 'shutdown':
        break
    rid = r['id']
    def done(**kw):
        kw.update({'event': 'done', 'id': rid})
        print(json.dumps(kw), flush=True)
    path = r.get('path') or r.get('features') or ''
    if 'huge' in path:
        print(json.dumps({'event': 'error', 'id': rid, 'kind': 'memory'}), flush=True)
    elif 'garbled' in path:
        print(json.dumps({'event': 'error', 'id': rid, 'kind': 'unreadable', 'message': 'no stream'}), flush=True)
    elif op == 'probe':
        done(video='mute' not in path, audio='silent' not in path, duration_ms=40000)
    elif op == 'caption_video':
        print(json.dumps({'event': 'progress', 'id': rid, 'stage': 'caption', 'progress': 0.5}), flush=True)
        done(segments=[{'window_start_ms': (s) * 1000, 'window_end_ms': min((s + 1) * 1000, 40000), 'caption': 'a dog at %d' % s} for s in r['seconds']])
    elif op == 'caption_audio':
        done(segments=[{'window_start_ms': a, 'window_end_ms': b, 'caption': 'birdsong'} for a, b in r['windows']])
    elif op == 'encode':
        print(json.dumps({'event': 'progress', 'id': rid, 'stage': 'encode', 'progress': 0.7}), flush=True)
        os.makedirs(os.path.dirname(r['output']), exist_ok=True)
        open(r['output'], 'wb').write(b'features')
        done(clips=20, clip_ms=2000, duration_ms=40000, fingerprint='fp-' + r['mode'])
    elif op == 'search':
        if r['query'] == 'old':
            done(stale=True)
        else:
            done(matches=[{'window': 0, 'start_ms': 1000, 'end_ms': 5000, 'score': 0.8}])
    elif op == 'limits':
        done(audio_window_max_ms=30000)
    else:
        done()
"#;

    pub fn installed(desk: &Desk, resources: &Path) -> PathBuf {
        let engine = engine_files(resources, "perception-engine", PERCEPTION_WORKER, &["vendor/lighthouse/__init__.py"]);
        place_assets(&super::super::test_assets(&desk.models()));
        ready_runtime(&super::super::layout(&desk.models()), ".runtime.done", &engine.join("requirements.txt"));
        engine
    }

    fn runner(desk: &Desk, root: Option<PathBuf>) -> Runner {
        Runner { engine: crate::pyengine::Engine::with_clock(&super::super::SPEC, Arc::new(ManualClock::default())), models_dir: desk.models(), root }
    }

    fn item(data: &UserData, name: &str) -> Item {
        let path = data.media_dir.join(name);
        std::fs::write(&path, b"media bytes").unwrap();
        let id = crate::commands::common::new_id();
        crate::db::insert_media(&*data.conn().unwrap(), &crate::db::MediaFile { id: &id, kind: "video", file_name: name, original_name: name, mime: "video/mp4", byte_size: 11, caption: None, taken_on: None }, "standalone", "", 100, 1).unwrap();
        Item { scope: Scope::Engram, id, video: true, path, speaker: None, title: name.into(), event_ms: 1 }
    }

    mod integration {
        use super::*;

        #[test]
        fn the_runner_speaks_every_engine_operation_and_maps_its_errors() {
            let desk = Desk::open("perception-runner");
            let resources = TempDir::new("perception-res");
            let _seams = crate::media_harness::seams_for(resources.path(), None, None);
            let missing = runner(&desk, None);
            assert!(matches!(missing.probe(Path::new("/x.mp4")), Err(AppError::Validation(m)) if m == crate::t!("core.perception.not_installed")));
            missing.release();
            let root = installed(&desk, resources.path());
            let r = runner(&desk, Some(root));
            assert!(r.ready());
            let probe = r.probe(Path::new("/clip.mp4")).unwrap();
            assert!(probe.video && probe.audio && probe.duration_ms == 40_000);
            let mut seen = Vec::new();
            let captions = r.caption_video(Path::new("/clip.mp4"), &[15, 31], &mut |s, v| seen.push((s.to_string(), v))).unwrap();
            assert_eq!(captions.len(), 2);
            assert_eq!(seen, vec![("caption".to_string(), 0.5)]);
            assert_eq!(r.caption_audio(Path::new("/clip.mp4"), &[(0, 10_000)], &mut |_, _| {}).unwrap()[0].caption, "birdsong");
            let dir = TempDir::new("perception-out");
            let encoded = r.encode(Path::new("/clip.mp4"), super::super::super::Mode::Audio, &dir.join("f.safetensors"), &mut |_, _| {}).unwrap();
            assert_eq!((encoded.clips, encoded.fingerprint.as_str()), (20, "fp-audio"));
            assert_eq!(r.search(&dir.join("f"), super::super::super::Mode::Video, "dog", None, None).unwrap().unwrap()[0].score, 0.8);
            assert!(r.search(&dir.join("f"), super::super::super::Mode::Video, "old", Some(0), Some(10)).unwrap().is_none(), "features made by an older encoder are stale");
            assert_eq!(r.limits().unwrap().audio_window_max_ms, 30_000);
            assert_eq!(r.limits().unwrap().audio_window_max_ms, 30_000, "limits are asked once");
            assert!(matches!(r.probe(Path::new("/huge.mp4")), Err(AppError::Model(m)) if m == crate::t!("core.perception.memory")));
            assert!(matches!(r.probe(Path::new("/garbled.mp4")), Err(AppError::Validation(m)) if m == crate::t!("core.perception.bad_request", detail = "no stream")));
            r.release();
            r.engine.shutdown();
        }

        #[test]
        fn every_stage_of_a_file_is_described_once_and_counted() {
            let desk = Desk::open("perception-process");
            let resources = TempDir::new("perception-res");
            let _seams = crate::media_harness::seams_for(resources.path(), None, None);
            let r = runner(&desk, Some(installed(&desk, resources.path())));
            let data = desk.data();
            let clip = item(&data, "clip.mp4");
            let mute = item(&data, "mute.mp4");
            let conn = data.conn().unwrap();
            assert_eq!(pending(&data, &conn).unwrap().len(), 4, "every stage waits for both files");
            drop(conn);
            let go = || true;
            let gate = Gate { keep_going: &go, wait_turn: &go };
            for it in [&clip, &mute] {
                let probe = r.probe(&it.path).unwrap();
                for stage in Stage::ORDER {
                    let mut last = 0.0;
                    process(&r, &data, it, stage, &probe, &gate, &mut |p| last = p).unwrap();
                    if it.id == clip.id && matches!(stage, Stage::Visual | Stage::Audio) {
                        assert!((last - 1.0).abs() < 1e-9, "{stage:?} reports completion: {last}");
                    }
                }
            }
            let conn = data.conn().unwrap();
            assert!(pending(&data, &conn).unwrap().is_empty());
            let visual = store::segments(&conn, Scope::Engram, &clip.id, Modality::Visual).unwrap();
            assert_eq!(visual.len(), super::super::super::index_seconds(40_000).len());
            assert!(store::segments(&conn, Scope::Engram, &mute.id, Modality::Visual).unwrap().is_empty(), "a file without picture gets no picture captions");
            let run = store::run(&conn, Scope::Engram, &clip.id, "video_features").unwrap().unwrap();
            assert!(run.finished());
            assert!(store::feature_path(&data, Scope::Engram, &clip.id, super::super::super::Mode::Video).is_file());
            let stats = stats(&data, &conn).unwrap();
            assert_eq!((stats.files, stats.described, stats.failed), (2, 2, 0));
            assert!(stats.captions > 0);
            let stop = || false;
            let halted = Gate { keep_going: &stop, wait_turn: &go };
            store::forget_features(&conn, Scope::Engram, &clip.id, "audio_features").unwrap();
            drop(conn);
            let probe = r.probe(&clip.path).unwrap();
            assert!(matches!(process(&r, &data, &clip, Stage::AudioFeatures, &probe, &halted, &mut |_| {}), Err(AppError::Cancelled(_))), "a stopped queue does not start the next file");
            r.engine.shutdown();
        }

        #[test]
        fn the_switch_install_and_removal_follow_the_engine() {
            let desk = Desk::open("perception-cmds");
            let resources = TempDir::new("perception-res");
            let tools = TempDir::new("perception-uv");
            let server = crate::media_harness::FileServer::start();
            let _seams = crate::media_harness::seams_for(resources.path(), Some(tools.path()), Some(&server));
            let status: serde_json::Value = desk.call("perception_status", serde_json::json!({})).unwrap();
            assert_eq!((status["enabled"].as_bool(), status["engine"]["ready"].as_bool()), (Some(false), Some(false)));
            assert_eq!(desk.call::<serde_json::Value>("perception_set", serde_json::json!({ "enabled": true })).unwrap_err(), crate::t!("core.perception.not_installed"));
            engine_files(resources.path(), "perception-engine", PERCEPTION_WORKER, &["vendor/lighthouse/__init__.py"]);
            crate::media_harness::fake_uv(tools.path(), false);
            let status = crate::media_harness::install_rejects_tampering_then_succeeds(&desk, &server, "perception_install", &super::super::super::test_assets(&desk.models()), &crate::t!("core.perception.download_unverified"));
            assert_eq!((status["enabled"].as_bool(), status["engine"]["ready"].as_bool()), (Some(true), Some(true)), "{status}");
            let off: serde_json::Value = desk.call("perception_set", serde_json::json!({ "enabled": false })).unwrap();
            assert_eq!(off["enabled"], false);
            let on: serde_json::Value = desk.call("perception_set", serde_json::json!({ "enabled": true })).unwrap();
            assert_eq!(on["enabled"], true);
            let retried: serde_json::Value = desk.call("perception_retry", serde_json::json!({})).unwrap();
            assert_eq!(retried["enabled"], true);
            desk.state().perception_installing.store(true, std::sync::atomic::Ordering::SeqCst);
            assert_eq!(desk.call::<serde_json::Value>("perception_remove", serde_json::json!({})).unwrap_err(), crate::t!("core.perception.busy"));
            desk.state().perception_installing.store(false, std::sync::atomic::Ordering::SeqCst);
            let removed: serde_json::Value = desk.call("perception_remove", serde_json::json!({})).unwrap();
            assert_eq!((removed["enabled"].as_bool(), removed["engine"]["modelsReady"].as_bool()), (Some(false), Some(false)));
            assert!(!super::super::super::layout(&desk.models()).base.exists());
        }
    }
}
