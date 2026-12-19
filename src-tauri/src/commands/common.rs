use std::fs;
use std::future::Future;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use rusqlite::Connection;
use tauri::ipc::{InvokeBody, Request};

use crate::audio;
use crate::error::{AppError, AppResult};
use crate::state::{AppState, Inner};
use crate::user_data::UserData;

pub const MAX_EDIT_CHARS: usize = 1_000_000;
pub const PEAK_BINS: std::ops::RangeInclusive<u32> = 16..=400;

pub async fn save_target(app: &tauri::AppHandle, name: String, filter: Option<(String, Vec<&'static str>)>) -> AppResult<Option<PathBuf>> {
    use tauri::Manager;
    if let Some(profile) = crate::caller::profile() {
        let state = app.state::<AppState>();
        return crate::mobile::outgoing(&state, &profile, &name).map(Some);
    }
    use tauri_plugin_dialog::DialogExt;
    let app = app.clone();
    let picked = tauri::async_runtime::spawn_blocking(move || {
        let dialog = app.dialog().file().set_file_name(&name);
        match &filter {
            Some((label, exts)) => dialog.add_filter(label, exts).blocking_save_file(),
            None => dialog.blocking_save_file(),
        }
    })
    .await
    .map_err(|e| AppError::Internal(e.to_string()))?;
    Ok(picked.and_then(|p| p.into_path().ok()))
}

pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

pub fn unique_stamp() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0)
}

pub fn new_id() -> String {
    uuid::Uuid::new_v4().simple().to_string()
}

pub async fn blocking<T, F>(f: F) -> AppResult<T>
where
    T: Send + 'static,
    F: FnOnce() -> AppResult<T> + Send + 'static,
{
    let caller = crate::caller::Caller::current();
    tauri::async_runtime::spawn_blocking(move || crate::caller::sync_scope(caller, f))
        .await
        .map_err(|e| AppError::Internal(crate::t!("core.commands.common.thread_failed", error = e)))?
}

pub async fn off_worker<T, F>(f: F) -> AppResult<T>
where
    T: Send + 'static,
    F: FnOnce() -> T + Send + 'static,
{
    let lang = crate::i18n::current();
    blocking(move || Ok(crate::i18n::within(lang, f))).await
}

pub async fn poking<T>(state: &AppState, work: impl Future<Output = AppResult<T>>) -> AppResult<T> {
    let result = work.await;
    state.search.poke();
    result
}

pub struct Busy<'a>(&'a AtomicBool);

impl<'a> Busy<'a> {
    pub fn acquire(flag: &'a AtomicBool, busy: impl FnOnce() -> AppError) -> AppResult<Self> {
        if flag.swap(true, Ordering::SeqCst) {
            return Err(busy());
        }
        Ok(Busy(flag))
    }
}

impl Drop for Busy<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

pub fn already_downloading() -> AppError {
    AppError::Model(crate::t!("core.commands.model.already_downloading"))
}

pub fn header(request: &Request<'_>, name: &str) -> Option<String> {
    request.headers().get(name).and_then(|v| v.to_str().ok()).map(str::to_string)
}

pub fn decoded_header(request: &Request<'_>, name: &str) -> Option<String> {
    request.headers().get(name).and_then(|v| v.to_str().ok()).map(percent_decode)
}

pub fn raw_body(request: &Request<'_>, refused: impl FnOnce() -> String) -> AppResult<Vec<u8>> {
    match request.body() {
        InvokeBody::Raw(bytes) => Ok(bytes.clone()),
        InvokeBody::Json(_) => Err(AppError::Validation(refused())),
    }
}

pub fn audio_body(request: &Request<'_>) -> AppResult<Vec<u8>> {
    raw_body(request, || crate::t!("core.commands.common.audio_raw_body"))
}

pub fn percent_decode(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            if let Some(byte) = bytes.get(i + 1..i + 3).filter(|h| h.iter().all(u8::is_ascii_hexdigit)).and_then(|h| std::str::from_utf8(h).ok()).and_then(|h| u8::from_str_radix(h, 16).ok()) {
                out.push(byte);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

pub fn is_plain_name(name: &str) -> bool {
    !name.is_empty() && name != "." && name != ".." && !name.contains(['/', '\\', '\0']) && !name.contains("..") && !name.contains(':')
}

pub fn file_in(dir: &Path, name: &str) -> AppResult<PathBuf> {
    if is_plain_name(name) {
        Ok(dir.join(name))
    } else {
        Err(AppError::Validation(crate::t!("core.commands.common.invalid_file_name")))
    }
}

pub fn remove_files_in(dir: &Path, names: impl IntoIterator<Item = String>) {
    for name in names {
        if let Ok(path) = file_in(dir, &name) {
            let _ = fs::remove_dir_all(path.with_extension("talk"));
            let _ = fs::remove_file(path);
        }
    }
}

pub fn validate_question_id(id: &str) -> AppResult<()> {
    let b = id.as_bytes();
    let ok = b.len() == 7
        && b[0] == b'C'
        && b[1..3].iter().all(u8::is_ascii_digit)
        && b[3] == b'-'
        && b[4..7].iter().all(u8::is_ascii_digit);
    if ok {
        Ok(())
    } else {
        Err(AppError::Validation(crate::t!("core.commands.common.invalid_question_id", id = id)))
    }
}

pub fn validate_id(id: &str, invalid: impl FnOnce() -> String) -> AppResult<()> {
    if crate::profiles::is_valid_id(id) {
        Ok(())
    } else {
        Err(AppError::Validation(invalid()))
    }
}

pub fn clean_text(text: &str) -> AppResult<String> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return Err(AppError::Validation(crate::t!("core.commands.text.empty")));
    }
    if trimmed.chars().count() > MAX_EDIT_CHARS {
        return Err(AppError::Validation(crate::t!("core.commands.text.too_long")));
    }
    Ok(trimmed.to_string())
}

pub fn word_count(text: &str) -> i64 {
    text.split_whitespace().count() as i64
}

pub fn peak_bins(bins: u32) -> usize {
    bins.clamp(*PEAK_BINS.start(), *PEAK_BINS.end()) as usize
}

pub fn path_string(path: &Path) -> String {
    path.to_string_lossy().into_owned()
}

pub fn with_whisper<T>(inner: &Inner, work: impl FnOnce(&whisper_rs::WhisperContext) -> AppResult<T>) -> AppResult<T> {
    let _gate = inner.transcribe_lock();
    let ctx = inner.whisper_context()?;
    work(&ctx)
}

pub struct Transcript {
    pub text: String,
    pub elapsed_ms: i64,
    pub words: i64,
}

pub fn transcribe_recording(inner: &Inner, recording: &Path, progress: impl FnMut(i32) + 'static) -> AppResult<Transcript> {
    with_whisper(inner, |ctx| {
        let samples = audio::read_wav(recording)?;
        if audio::is_effectively_silent(&samples) {
            return Err(AppError::Transcription(crate::t!("core.commands.recording.no_speech_retry")));
        }
        let started = Instant::now();
        let text = crate::transcribe::run(ctx, &samples, progress)?;
        if text.trim().is_empty() {
            return Err(AppError::Transcription(crate::t!("core.commands.recording.no_text")));
        }
        Ok(Transcript { words: word_count(&text), elapsed_ms: started.elapsed().as_millis() as i64, text })
    })
}

pub fn recording_of(tenant: &UserData, audio_file: Option<&str>) -> AppResult<PathBuf> {
    let name = audio_file.ok_or_else(|| AppError::Validation(crate::t!("core.commands.recording.no_audio_add")))?;
    file_in(&tenant.recordings_dir, name)
}

pub fn store_recording(
    tenant: &UserData,
    file_name: &str,
    samples: &[f32],
    upsert: impl FnOnce(&Connection, i64) -> AppResult<Option<String>>,
) -> AppResult<()> {
    let final_path = file_in(&tenant.recordings_dir, file_name)?;
    let tmp_path = file_in(&tenant.recordings_dir, &format!("{file_name}.tmp"))?;
    if let Err(err) = audio::write_wav(&tmp_path, samples).and_then(|_| Ok(fs::rename(&tmp_path, &final_path)?)) {
        let _ = fs::remove_file(&tmp_path);
        return Err(err);
    }
    let previous = {
        let conn = tenant.conn()?;
        upsert(&conn, audio::duration_ms(samples.len()))
    };
    match previous {
        Ok(previous) => {
            remove_files_in(&tenant.recordings_dir, previous.filter(|old| old != file_name));
            Ok(())
        }
        Err(err) => {
            let _ = fs::remove_file(&final_path);
            Err(err)
        }
    }
}

pub fn remove_entry_files(tenant: &UserData, recording: Option<String>, photos: Vec<String>, media: Vec<String>) {
    remove_files_in(&tenant.recordings_dir, recording);
    remove_files_in(&tenant.photos_dir, photos);
    crate::media::remove_files(tenant, media);
}

pub fn persona(state: &AppState) -> AppResult<crate::chat::Persona> {
    let id = state.active_profile_id()?.ok_or_else(|| AppError::Validation(crate::t!("core.profile.select_user")))?;
    persona_of(state, &id)
}

pub fn persona_of(state: &AppState, profile_id: &str) -> AppResult<crate::chat::Persona> {
    let conn = state.registry_conn()?;
    let profile = crate::profiles::get(&conn, profile_id)?.ok_or_else(|| AppError::Validation(crate::t!("core.profile.not_found")))?;
    Ok(crate::chat::Persona { name: profile.display_name, birth_date: profile.birth_date, gender: profile.gender })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn file_names_from_storage_cannot_escape_their_folder() {
        let dir = Path::new("/data/photos");
        assert_eq!(file_in(dir, "a1b2.jpg").unwrap(), dir.join("a1b2.jpg"));
        for bad in ["", ".", "..", "../x.jpg", "a/b.jpg", "a\\b.jpg", "/etc/passwd", "C:x", "x..y"] {
            assert!(file_in(dir, bad).is_err(), "{bad}");
        }
        assert!(validate_question_id("C01-001").is_ok());
        assert!(validate_question_id("C01-0011").is_err());
        assert_eq!(percent_decode("Fo%C4%9Fraf%2"), "Foğraf%2");
        assert_eq!(percent_decode("a%+1b%-2c"), "a%+1b%-2c", "a sign is not a hex digit");
        assert_eq!(percent_decode("%zz%"), "%zz%");
        assert_eq!(percent_decode("%2F..%2Fetc"), "/../etc", "decoding never judges a name; file_in does");
        assert!(file_in(dir, &percent_decode("..%2F..%2Fetc")).is_err());
        assert!(clean_text("   ").is_err() && clean_text(&"x".repeat(MAX_EDIT_CHARS + 1)).is_err());
        assert_eq!(clean_text("  merhaba  ").unwrap(), "merhaba");
        assert_eq!((word_count("bir  iki\nüç"), peak_bins(0), peak_bins(10_000)), (3, 16, 400));
        assert!(validate_id(&"a".repeat(32), String::new).is_ok() && validate_id("A", String::new).is_err());
    }

    mod integration {
        use super::*;
        use crate::testdir::{Signed, TempDir};

        #[test]
        fn a_recording_is_written_whole_and_its_old_file_goes_only_after_the_row_is_saved() {
            let dir = TempDir::new("store-recording");
            let profile = "0123456789abcdef0123456789abcdef";
            let tenant = UserData::open(dir.path(), profile, crate::vault::Vault::for_tests(profile)).unwrap();
            std::fs::write(tenant.recordings_dir.join("old.wav"), b"RIFF").unwrap();
            let samples = vec![0.2f32; 8_000];
            store_recording(&tenant, "new.wav", &samples, |_, duration| {
                assert_eq!(duration, 500);
                Ok(Some("old.wav".into()))
            })
            .unwrap();
            assert!(tenant.recordings_dir.join("new.wav").is_file() && !tenant.recordings_dir.join("old.wav").exists());
            let failed = store_recording(&tenant, "other.wav", &samples, |_, _| Err(AppError::Validation("no".into())));
            assert!(failed.is_err() && !tenant.recordings_dir.join("other.wav").exists(), "a refused save leaves no file");
            assert!(!tenant.recordings_dir.join("other.wav.tmp").exists());
            store_recording(&tenant, "new.wav", &samples, |_, _| Ok(Some("new.wav".into()))).unwrap();
            assert!(tenant.recordings_dir.join("new.wav").is_file(), "a file is never removed as its own predecessor");
            assert!(store_recording(&tenant, "../escape.wav", &samples, |_, _| Ok(None)).is_err());
            assert!(recording_of(&tenant, None).is_err() && recording_of(&tenant, Some("../x")).is_err());
            std::fs::create_dir_all(tenant.recordings_dir.join("talk.talk")).unwrap();
            std::fs::write(tenant.recordings_dir.join("talk.wav"), b"x").unwrap();
            remove_files_in(&tenant.recordings_dir, ["talk.wav".to_string(), "../../x".to_string()]);
            assert!(!tenant.recordings_dir.join("talk.wav").exists() && !tenant.recordings_dir.join("talk.talk").exists(), "a recording's talking-face video goes with it");
        }

        #[test]
        fn transcription_needs_the_model_and_the_persona_comes_from_the_registry() {
            let signed = Signed::new("common-persona");
            let wav = signed.dir.join("a.wav");
            crate::audio::write_wav(&wav, &vec![0.3f32; 16_000]).unwrap();
            assert!(transcribe_recording(&signed.state.clone_inner(), &wav, |_| {}).is_err(), "no speech model is installed");
            let me = persona(&signed.state).unwrap();
            assert_eq!((me.name.as_str(), me.birth_date.as_deref()), ("Elif", Some("1980-01-01")));
            assert!(persona_of(&signed.state, &"f".repeat(32)).is_err());
            signed.state.sign_out().unwrap();
            assert!(persona(&signed.state).is_err());
            let flag = AtomicBool::new(false);
            let held = Busy::acquire(&flag, already_downloading).unwrap();
            assert!(Busy::acquire(&flag, already_downloading).is_err());
            drop(held);
            assert!(Busy::acquire(&flag, already_downloading).is_ok());
            let id = new_id();
            assert!(crate::profiles::is_valid_id(&id) && unique_stamp() > 0 && now_ms() > 0);
        }
    }
}
