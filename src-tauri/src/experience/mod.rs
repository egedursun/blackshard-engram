pub mod audio_in;
pub mod commands;
pub mod parse;
pub mod speech;
pub mod store;
pub mod worker;

pub use worker::Worker;

#[cfg(all(test, unix))]
mod probe {
    #[test]
    #[ignore]
    fn probe_worker() {
        let dir = std::path::PathBuf::from(std::env::var("BS_YASANTI").unwrap());
        let root = std::env::temp_dir().join(format!("bs-worker-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join("models")).unwrap();
        let model = std::path::PathBuf::from(std::env::var("BS_WHISPER").unwrap());
        std::os::unix::fs::symlink(&model, root.join("models").join(model.file_name().unwrap())).unwrap();
        let state = crate::state::AppState::open(root.clone()).unwrap();
        let profile = "0123456789abcdef0123456789abcdef";
        let data = std::sync::Arc::new(crate::user_data::UserData::open(&root.join("users"), profile, crate::vault::Vault::for_tests(profile)).unwrap());
        let id = crate::chat::store::new_id();
        let audio = super::worker::audio_dir(&data);
        std::fs::create_dir_all(&audio).unwrap();
        let source = std::env::var("BS_WAV").unwrap_or_else(|_| "two3.wav".into());
        let ext = std::path::Path::new(&source).extension().unwrap().to_string_lossy().to_string();
        let file = format!("{id}.{ext}");
        std::fs::copy(dir.join(&source), audio.join(&file)).unwrap();
        super::store::insert(&data.conn().unwrap(), &id, "2020-10-14", Some("13:00"), "audio", Some(&source), Some(&file), 0, "queued", 1).unwrap();
        let skip_ms: i64 = std::env::var("BS_SKIP_MS").ok().and_then(|v| v.parse().ok()).unwrap_or(0);
        if skip_ms > 0 {
            data.conn().unwrap().execute("UPDATE experiences SET processed_ms = ?2 WHERE id = ?1", rusqlite::params![id, skip_ms]).unwrap();
        }
        if let Ok(print) = std::env::var("BS_SELF_PRINT") {
            let blob = std::fs::read(print).unwrap();
            data.conn().unwrap().execute("INSERT INTO self_voice (id, voice_model, voiceprint, sources, updated_at) VALUES (1, ?1, ?2, 1, 1)", rusqlite::params![super::worker::VOICE_MODEL, blob]).unwrap();
        }
        let models = super::speech::Models::load(&dir.join("silero.onnx"), &dir.join("campplus.onnx")).unwrap();
        let whisper = state.whisper_context().unwrap();
        let seen = std::sync::Mutex::new(0usize);
        let report = |p: super::worker::Progress| {
            *seen.lock().unwrap() += 1;
            assert!(p.processed_ms >= 0);
        };
        let t = std::time::Instant::now();
        super::worker::transcribe(&state, &report, &data, &id, &audio.join(&file), &models, &whisper, 0).unwrap();
        super::worker::diarize(&data, &models, &id).unwrap();
        super::store::finish(&data.conn().unwrap(), &id, 2).unwrap();
        let conn = data.conn().unwrap();
        let e = super::store::get(&conn, &id).unwrap().unwrap();
        println!("status={} duration={} words={} reports={} took {:?}", e.status, e.duration_ms, e.word_count, seen.lock().unwrap(), t.elapsed());
        for s in &e.speakers {
            println!("speaker {} {} segments={} ms={}", s.key, s.name, s.segments, s.speak_ms);
        }
        let rendered = super::store::rendered(&conn).unwrap();
        let out = std::env::var("BS_OUT").ok();
        if let Some(out) = &out {
            std::fs::write(out, &rendered[0].text).unwrap();
            if let Ok(until) = std::env::var("BS_PRINT_UNTIL_MS").map(|v| v.parse::<i64>().unwrap()) {
                let top = e.speakers.iter().max_by_key(|s| s.speak_ms).unwrap().key.clone();
                let mut stmt = conn.prepare("SELECT embedding FROM experience_segments WHERE experience_id = ?1 AND speaker = ?2 AND embedding IS NOT NULL AND start_ms < ?3").unwrap();
                let embs: Vec<Vec<f32>> = stmt.query_map(rusqlite::params![id, top, until], |r| r.get::<_, Vec<u8>>(0)).unwrap().map(|b| super::speech::from_blob(&b.unwrap())).collect();
                let mut sum = vec![0f32; embs[0].len()];
                for v in &embs {
                    sum.iter_mut().zip(v).for_each(|(a, b)| *a += b);
                }
                std::fs::write(format!("{out}.print"), super::speech::to_blob(&super::speech::normalize(sum))).unwrap();
                println!("ses izi: {top} konuşmacısının ilk {} sn içindeki {} parçasından", until / 1000, embs.len());
            }
        } else {
            println!("{}", &rendered[0].text[..rendered[0].text.len().min(900)]);
        }
        assert_eq!(e.status, "ready");
    }
}
