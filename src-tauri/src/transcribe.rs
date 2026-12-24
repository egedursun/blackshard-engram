
use std::path::Path;

use whisper_rs::{FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters};

use crate::error::{AppError, AppResult};

const BEAM_SIZE: i32 = 5;

const KNOWN_HALLUCINATIONS: &[&str] = &[
    "altyazı mk",
    "altyazı m k",
    "altyazılar amaraorg topluluğu tarafından sağlanmıştır",
    "izlediğiniz için teşekkürler",
    "izlediğiniz için teşekkür ederim",
    "izlediğiniz için teşekkür ederiz",
    "abone olmayı unutmayın",
    "kanalıma abone olmayı unutmayın",
    "beğenmeyi ve abone olmayı unutmayın",
    "bir sonraki videoda görüşmek üzere",
    "thank you for watching",
    "thanks for watching",
];

fn normalize(text: &str) -> String {
    text.to_lowercase()
        .chars()
        .filter(|c| c.is_alphanumeric() || c.is_whitespace())
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

pub fn assemble(pieces: impl IntoIterator<Item = String>) -> String {
    let hallucinations: Vec<String> = KNOWN_HALLUCINATIONS.iter().map(|h| normalize(h)).collect();
    let mut text = String::new();
    let mut previous = String::new();
    for piece in pieces {
        let piece = piece.trim();
        let key = normalize(piece);
        if key.is_empty() || hallucinations.contains(&key) || key == previous {
            continue;
        }
        if !text.is_empty() {
            text.push(' ');
        }
        text.push_str(piece);
        previous = key;
    }
    text
}

pub fn load(model_path: &Path) -> AppResult<WhisperContext> {
    let path = model_path
        .to_str()
        .ok_or_else(|| AppError::Model(crate::t!("core.transcribe.path_not_utf8")))?;
    WhisperContext::new_with_params(path, WhisperContextParameters::default())
        .map_err(|e| AppError::Model(crate::t!("core.transcribe.load_failed", detail = e)))
}

fn thread_count() -> i32 {
    std::thread::available_parallelism()
        .map(|n| n.get().min(8) as i32)
        .unwrap_or(4)
}

pub struct Segment {
    pub start_ms: i64,
    pub end_ms: i64,
    pub text: String,
}

fn full<F>(ctx: &WhisperContext, samples: &[f32], language: Option<&str>, on_progress: F) -> AppResult<whisper_rs::WhisperState>
where
    F: FnMut(i32) + 'static,
{
    let mut state = ctx
        .create_state()
        .map_err(|e| AppError::Transcription(crate::t!("core.transcribe.start_failed", detail = e)))?;

    let mut params = FullParams::new(SamplingStrategy::BeamSearch {
        beam_size: BEAM_SIZE,
        patience: -1.0,
    });
    params.set_language(language);
    params.set_translate(false);
    params.set_no_timestamps(false);
    params.set_suppress_blank(true);
    params.set_suppress_nst(true);
    params.set_print_special(false);
    params.set_print_progress(false);
    params.set_print_realtime(false);
    params.set_print_timestamps(false);
    params.set_n_threads(thread_count());
    params.set_progress_callback_safe(on_progress);

    state
        .full(params, samples)
        .map_err(|e| AppError::Transcription(crate::t!("core.transcribe.failed", detail = e)))?;
    Ok(state)
}

fn segment_count(state: &whisper_rs::WhisperState) -> AppResult<i32> {
    state
        .full_n_segments()
        .map_err(|e| AppError::Transcription(crate::t!("core.transcribe.segments_unreadable", detail = e)))
}

fn segment_text(state: &whisper_rs::WhisperState, i: i32) -> AppResult<String> {
    state
        .full_get_segment_text(i)
        .map_err(|e| AppError::Transcription(crate::t!("core.transcribe.segment_unreadable", detail = e)))
}

pub fn run<F>(ctx: &WhisperContext, samples: &[f32], on_progress: F) -> AppResult<String>
where
    F: FnMut(i32) + 'static,
{
    run_in(ctx, samples, crate::i18n::current().code(), on_progress)
}

pub fn knows(language: &str) -> bool {
    !language.is_empty() && language.chars().all(|c| c.is_ascii_lowercase()) && whisper_rs::get_lang_id(language).is_some()
}

pub fn run_in<F>(ctx: &WhisperContext, samples: &[f32], language: &str, on_progress: F) -> AppResult<String>
where
    F: FnMut(i32) + 'static,
{
    let state = full(ctx, samples, Some(language), on_progress)?;
    let segments = segment_count(&state)?;
    let mut pieces = Vec::with_capacity(segments.max(0) as usize);
    for i in 0..segments {
        pieces.push(segment_text(&state, i)?);
    }
    Ok(assemble(pieces))
}

pub fn segments(ctx: &WhisperContext, samples: &[f32]) -> AppResult<Vec<Segment>> {
    let state = full(ctx, samples, Some(crate::i18n::current().code()), |_| {})?;
    collect(&state)
}

pub fn heard(ctx: &WhisperContext, samples: &[f32]) -> AppResult<(Vec<Segment>, Option<String>)> {
    let state = full(ctx, samples, None, |_| {})?;
    let language = state.full_lang_id_from_state().ok().and_then(whisper_rs::get_lang_str).map(str::to_string);
    Ok((collect(&state)?, language))
}

fn collect(state: &whisper_rs::WhisperState) -> AppResult<Vec<Segment>> {
    let hallucinations: Vec<String> = KNOWN_HALLUCINATIONS.iter().map(|h| normalize(h)).collect();
    let mut out = Vec::new();
    for i in 0..segment_count(state)? {
        let text = segment_text(state, i)?.trim().to_string();
        let key = normalize(&text);
        if key.is_empty() || hallucinations.contains(&key) {
            continue;
        }
        let t0 = state.full_get_segment_t0(i).map_err(|e| AppError::Transcription(crate::t!("core.transcribe.segment_unreadable", detail = e)))?;
        let t1 = state.full_get_segment_t1(i).map_err(|e| AppError::Transcription(crate::t!("core.transcribe.segment_unreadable", detail = e)))?;
        out.push(Segment { start_ms: t0 * 10, end_ms: t1 * 10, text });
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn subtitle_credits_and_repeats_are_dropped_from_a_transcript() {
        let pieces = ["  Merhaba, ben Deniz. ", "merhaba ben deniz", "Altyazı M.K.", "", "Thanks for watching!", "Bugün denize gittik."].map(String::from);
        assert_eq!(assemble(pieces), "Merhaba, ben Deniz. Bugün denize gittik.");
        assert_eq!(normalize("  İzlediğiniz   için, TEŞEKKÜRLER! "), normalize("izlediğiniz için teşekkürler"));
        assert!((1..=8).contains(&thread_count()));
        assert!(knows("tr") && knows("en"));
        assert!(!knows("") && !knows("TR") && !knows("xx") && !knows("t\0r"));
    }

    mod integration {
        use super::*;

        #[test]
        fn a_missing_or_corrupt_model_file_is_a_model_error() {
            let dir = crate::media_harness::TempDir::new("whisper");
            assert!(matches!(load(&dir.join("missing.bin")), Err(AppError::Model(_))));
            std::fs::write(dir.join("broken.bin"), b"not a whisper model").unwrap();
            assert!(matches!(load(&dir.join("broken.bin")), Err(AppError::Model(_))));
        }
    }
}
