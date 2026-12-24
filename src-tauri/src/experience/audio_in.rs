use std::fs::File;
use std::path::Path;

use rubato::{FftFixedIn, Resampler};
use symphonia::core::audio::SampleBuffer;
use symphonia::core::codecs::{Decoder as CodecDecoder, DecoderOptions, CODEC_TYPE_NULL};
use symphonia::core::errors::Error as SymError;
use symphonia::core::formats::{FormatOptions, FormatReader};
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::{MetadataOptions, MetadataRevision, StandardTagKey};
use symphonia::core::probe::Hint;

use crate::error::{AppError, AppResult};

pub const RATE: usize = 16_000;
const CHUNK: usize = 4096;

pub const AUDIO_EXTENSIONS: &[&str] = &["wav", "mp3", "m4a", "mp4", "aac", "flac", "ogg", "oga", "webm", "mka", "mkv", "caf", "aif", "aiff"];

pub struct Stream {
    format: Box<dyn FormatReader>,
    decoder: Box<dyn CodecDecoder>,
    track: u32,
    rate: usize,
    resampler: Option<FftFixedIn<f32>>,
    pending: Vec<f32>,
    output: Vec<f32>,
    finished: bool,
    pub duration_ms: Option<i64>,
    pub recorded: Option<(String, Option<String>)>,
}

fn parse_recorded(value: &str) -> Option<(String, Option<String>)> {
    let v = value.trim();
    if let Ok(dt) = chrono::DateTime::parse_from_rfc3339(v) {
        let local = dt.with_timezone(&chrono::Local);
        return Some((local.format("%Y-%m-%d").to_string(), Some(local.format("%H:%M").to_string())));
    }
    for pattern in ["%Y-%m-%d %H:%M:%S", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%dT%H:%M", "%Y:%m:%d %H:%M:%S"] {
        if let Ok(dt) = chrono::NaiveDateTime::parse_from_str(v.get(..19.min(v.len()))?, pattern).or_else(|_| chrono::NaiveDateTime::parse_from_str(v, pattern)) {
            return Some((dt.format("%Y-%m-%d").to_string(), Some(dt.format("%H:%M").to_string())));
        }
    }
    chrono::NaiveDate::parse_from_str(v.get(..10.min(v.len()))?, "%Y-%m-%d").ok().map(|d| (d.format("%Y-%m-%d").to_string(), None))
}

fn id3_parts(tags: &[symphonia::core::meta::Tag]) -> Option<(String, Option<String>)> {
    let value = |key: &str| tags.iter().find(|t| t.key.eq_ignore_ascii_case(key)).map(|t| t.value.to_string().trim().to_string());
    let year = value("TYER").filter(|y| y.len() == 4 && y.chars().all(|c| c.is_ascii_digit()))?;
    let day = value("TDAT").filter(|d| d.len() == 4 && d.chars().all(|c| c.is_ascii_digit()))?;
    let date = chrono::NaiveDate::from_ymd_opt(year.parse().ok()?, day[2..4].parse().ok()?, day[0..2].parse().ok()?)?;
    let time = value("TIME").filter(|t| t.len() == 4 && t.chars().all(|c| c.is_ascii_digit())).and_then(|t| chrono::NaiveTime::from_hms_opt(t[0..2].parse().ok()?, t[2..4].parse().ok()?, 0)).map(|t| t.format("%H:%M").to_string());
    Some((date.format("%Y-%m-%d").to_string(), time))
}

fn recorded_from(revision: Option<&MetadataRevision>) -> Option<(String, Option<String>)> {
    let tags = revision?.tags();
    if let Some(found) = id3_parts(tags) {
        return Some(found);
    }
    let preferred = tags.iter().filter(|t| matches!(t.std_key, Some(StandardTagKey::Date) | Some(StandardTagKey::OriginalDate)) || ["creation_time", "com.apple.quicktime.creationdate", "date", "tdrc", "icrd"].contains(&t.key.to_ascii_lowercase().as_str()));
    let mut best: Option<(String, Option<String>)> = None;
    for tag in preferred {
        if let Some(found) = parse_recorded(&tag.value.to_string()) {
            if found.1.is_some() {
                return Some(found);
            }
            best.get_or_insert(found);
        }
    }
    best
}

fn unreadable(e: impl std::fmt::Display) -> AppError {
    AppError::Validation(crate::t!("core.experience.audio_unreadable", detail = e))
}

pub fn open(path: &Path) -> AppResult<Stream> {
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or_default().to_ascii_lowercase();
    if ext == "opus" {
        return Err(AppError::Validation(crate::t!("core.experience.opus_unsupported")));
    }
    let file = File::open(path)?;
    let source = MediaSourceStream::new(Box::new(file), Default::default());
    let mut hint = Hint::new();
    if !ext.is_empty() {
        hint.with_extension(&ext);
    }
    let mut probed = symphonia::default::get_probe()
        .format(&hint, source, &FormatOptions { enable_gapless: true, ..Default::default() }, &MetadataOptions::default())
        .map_err(|_| AppError::Validation(crate::t!("core.experience.format_unknown")))?;
    let early = probed.metadata.get().and_then(|m| recorded_from(m.current()));
    let mut format = probed.format;
    let recorded = early.or_else(|| recorded_from(format.metadata().current()));
    let track = format
        .tracks()
        .iter()
        .find(|t| t.codec_params.codec != CODEC_TYPE_NULL && t.codec_params.sample_rate.is_some())
        .ok_or_else(|| AppError::Validation(crate::t!("core.experience.no_channel")))?;
    let params = track.codec_params.clone();
    let id = track.id;
    let decoder = symphonia::default::get_codecs()
        .make(&params, &DecoderOptions::default())
        .map_err(|_| AppError::Validation(crate::t!("core.experience.codec_unsupported")))?;
    let rate = params.sample_rate.ok_or_else(|| unreadable(crate::t!("core.experience.no_sample_rate")))? as usize;
    let duration_ms = params.n_frames.map(|n| (n as i64) * 1000 / rate as i64);
    let resampler = if rate == RATE { None } else { Some(FftFixedIn::<f32>::new(rate, RATE, CHUNK, 2, 1).map_err(unreadable)?) };
    Ok(Stream { format, decoder, track: id, rate, resampler, pending: Vec::new(), output: Vec::new(), finished: false, duration_ms, recorded })
}

impl Stream {
    fn decode_packet(&mut self) -> AppResult<bool> {
        loop {
            let packet = match self.format.next_packet() {
                Ok(p) => p,
                Err(SymError::IoError(e)) if e.kind() == std::io::ErrorKind::UnexpectedEof => return Ok(false),
                Err(SymError::ResetRequired) => return Ok(false),
                Err(e) => return Err(unreadable(e)),
            };
            if packet.track_id() != self.track {
                continue;
            }
            let decoded = match self.decoder.decode(&packet) {
                Ok(d) => d,
                Err(SymError::DecodeError(_)) => continue,
                Err(e) => return Err(unreadable(e)),
            };
            let spec = *decoded.spec();
            let mut buffer = SampleBuffer::<f32>::new(decoded.capacity() as u64, spec);
            buffer.copy_interleaved_ref(decoded);
            let stride = spec.channels.count().max(1);
            for frame in buffer.samples().chunks(stride) {
                self.pending.push(frame.iter().sum::<f32>() / frame.len() as f32);
            }
            return Ok(true);
        }
    }

    fn resample(&mut self, flush: bool) -> AppResult<()> {
        let Some(resampler) = self.resampler.as_mut() else {
            self.output.append(&mut self.pending);
            return Ok(());
        };
        loop {
            let need = resampler.input_frames_next();
            if self.pending.len() >= need {
                let chunk: Vec<f32> = self.pending.drain(..need).collect();
                let out = resampler.process(&[chunk], None).map_err(unreadable)?;
                self.output.extend_from_slice(&out[0]);
            } else if flush && !self.pending.is_empty() {
                let rest: Vec<f32> = std::mem::take(&mut self.pending);
                let expected = rest.len() * RATE / self.rate;
                let out = resampler.process_partial(Some(&[rest]), None).map_err(unreadable)?;
                let keep = out[0].len().min(expected.max(1));
                self.output.extend_from_slice(&out[0][..keep]);
                return Ok(());
            } else {
                return Ok(());
            }
        }
    }

    pub fn read(&mut self, want: usize) -> AppResult<Option<Vec<f32>>> {
        while self.output.len() < want && !self.finished {
            if !self.decode_packet()? {
                self.finished = true;
                self.resample(true)?;
                break;
            }
            if self.pending.len() >= CHUNK * 4 {
                self.resample(false)?;
            }
        }
        if !self.finished {
            self.resample(false)?;
        }
        if self.output.is_empty() {
            return Ok(None);
        }
        let take = want.min(self.output.len());
        Ok(Some(self.output.drain(..take).collect()))
    }

    pub fn skip(&mut self, samples: usize) -> AppResult<()> {
        let mut left = samples;
        while left > 0 {
            match self.read(left.min(RATE * 60))? {
                Some(chunk) => left -= chunk.len(),
                None => break,
            }
        }
        Ok(())
    }
}

pub fn read_all(path: &Path, limit_samples: usize) -> AppResult<Vec<f32>> {
    let mut stream = open(path)?;
    let mut out = Vec::new();
    while out.len() < limit_samples {
        match stream.read((limit_samples - out.len()).min(RATE * 30))? {
            Some(chunk) => out.extend(chunk),
            None => break,
        }
    }
    Ok(out)
}

pub fn with_upload<T>(bytes: &[u8], ext: &str, read: impl FnOnce(&Path) -> AppResult<T>) -> AppResult<T> {
    with_upload_in(&std::env::temp_dir(), bytes, ext, read)
}

fn with_upload_in<T>(scratch: &Path, bytes: &[u8], ext: &str, read: impl FnOnce(&Path) -> AppResult<T>) -> AppResult<T> {
    struct Upload(std::path::PathBuf);
    impl Drop for Upload {
        fn drop(&mut self) {
            let _ = std::fs::remove_file(&self.0);
        }
    }
    let name = format!("bs-audio-{}", crate::chat::store::new_id());
    let upload = Upload(scratch.join(if ext.is_empty() { name } else { format!("{name}.{ext}") }));
    {
        use std::io::Write;
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        options.open(&upload.0)?.write_all(bytes)?;
    }
    read(&upload.0)
}

pub fn decode_upload(bytes: &[u8], file_name: &str, max_ms: i64) -> AppResult<Vec<f32>> {
    decode_upload_in(&std::env::temp_dir(), bytes, file_name, max_ms)
}

fn decode_upload_in(scratch: &Path, bytes: &[u8], file_name: &str, max_ms: i64) -> AppResult<Vec<f32>> {
    let ext = Path::new(file_name).extension().and_then(|e| e.to_str()).unwrap_or_default().to_ascii_lowercase();
    if !AUDIO_EXTENSIONS.contains(&ext.as_str()) && ext != "opus" {
        return Err(AppError::Validation(crate::t!("core.experience.format_unknown")));
    }
    let limit = (max_ms as usize) * RATE / 1000;
    let samples = with_upload_in(scratch, bytes, &ext, |path| read_all(path, limit + RATE))?;
    if samples.len() > limit {
        return Err(AppError::Validation(crate::t!("core.commands.common.import_too_long", minutes = max_ms / 60_000)));
    }
    if samples.is_empty() || crate::audio::is_effectively_silent(&samples) {
        return Err(AppError::Validation(crate::t!("core.commands.common.import_silent")));
    }
    Ok(samples)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recording_dates_are_read_from_every_common_tag_shape() {
        assert_eq!(parse_recorded("2024-05-06 07:08:09"), Some(("2024-05-06".into(), Some("07:08".into()))));
        assert_eq!(parse_recorded("2024:05:06 07:08:09"), Some(("2024-05-06".into(), Some("07:08".into()))));
        assert_eq!(parse_recorded("2024-05-06T07:08"), Some(("2024-05-06".into(), Some("07:08".into()))));
        assert_eq!(parse_recorded(" 2024-05-06 "), Some(("2024-05-06".into(), None)));
        assert!(parse_recorded("2024-05-06T07:08:09Z").is_some_and(|(day, time)| day.len() == 10 && time.is_some()));
        assert_eq!(parse_recorded("dün akşam"), None);
        assert_eq!(parse_recorded(""), None);
        let tag = |key: &str, value: &str| symphonia::core::meta::Tag::new(None, key, symphonia::core::meta::Value::from(value));
        assert_eq!(id3_parts(&[tag("TYER", "2019"), tag("TDAT", "1408"), tag("TIME", "0930")]), Some(("2019-08-14".into(), Some("09:30".into()))));
        assert_eq!(id3_parts(&[tag("TYER", "2019"), tag("TDAT", "3102")]), None, "the 31st of February is not a day");
        assert_eq!(id3_parts(&[tag("TYER", "19"), tag("TDAT", "1408")]), None);
    }

    mod integration {
        use super::*;
        use crate::testdir::TempDir;

        fn tone(seconds: f32, rate: u32) -> Vec<f32> {
            (0..(seconds * rate as f32) as usize).map(|i| 0.4 * (i as f32 * 2.0 * std::f32::consts::PI * 220.0 / rate as f32).sin()).collect()
        }

        #[test]
        fn audio_at_any_rate_is_read_as_16_khz_mono_in_pieces() {
            let dir = TempDir::new("audio-in");
            let native = dir.join("native.wav");
            crate::audio::write_wav(&native, &tone(2.0, 16_000)).unwrap();
            let mut stream = open(&native).unwrap();
            assert_eq!(stream.duration_ms, Some(2000));
            stream.skip(RATE / 2).unwrap();
            let mut rest = 0;
            while let Some(chunk) = stream.read(RATE / 4).unwrap() {
                assert!(chunk.len() <= RATE / 4);
                rest += chunk.len();
            }
            assert_eq!(rest, RATE * 3 / 2, "skipping half a second leaves the rest");
            let cd = dir.join("cd.wav");
            crate::audio::write_wav_at(&cd, &tone(1.5, 44_100), 44_100).unwrap();
            let samples = read_all(&cd, RATE * 10).unwrap();
            assert!((samples.len() as i64 - (RATE as i64 * 3 / 2)).abs() < RATE as i64 / 20, "within the resampler's delay of the real length: {} samples", samples.len());
            assert_eq!(read_all(&cd, RATE / 2).unwrap().len(), RATE / 2, "the limit stops reading early");
            std::fs::write(dir.join("voice.opus"), b"OggS").unwrap();
            assert!(open(&dir.join("voice.opus")).is_err());
            std::fs::write(dir.join("broken.mp3"), b"not audio at all").unwrap();
            assert!(open(&dir.join("broken.mp3")).is_err());
            assert!(open(&dir.join("missing.wav")).is_err());
        }

        #[test]
        fn an_upload_is_decoded_from_a_private_temporary_file_that_is_always_removed() {
            let dir = TempDir::new("audio-upload");
            let file = dir.join("u.wav");
            crate::audio::write_wav(&file, &tone(1.0, 16_000)).unwrap();
            let bytes = std::fs::read(&file).unwrap();
            let scratch = TempDir::new("audio-scratch");
            assert_eq!(decode_upload_in(scratch.path(), &bytes, "Kayıt.WAV", 60_000).unwrap().len(), RATE);
            assert!(decode_upload_in(scratch.path(), &bytes, "kayit.wav", 500).is_err(), "longer than allowed");
            assert!(decode_upload_in(scratch.path(), &bytes, "kayit.exe", 60_000).is_err());
            crate::audio::write_wav(&file, &vec![0.0; 16_000]).unwrap();
            assert!(decode_upload_in(scratch.path(), &std::fs::read(&file).unwrap(), "sessiz.wav", 60_000).is_err(), "silence is refused");
            assert!(decode_upload_in(scratch.path(), b"garbage", "bozuk.mp3", 60_000).is_err());
            assert!(with_upload_in(scratch.path(), &bytes, "", |path| Ok(path.extension().is_none() && path.is_file())).unwrap(), "a clip without a known extension is kept without one");
            assert_eq!(std::fs::read_dir(scratch.path()).unwrap().count(), 0, "no upload copy is left behind, even after a failure");
            assert_eq!(decode_upload(&bytes, "kayit.wav", 60_000).unwrap().len(), RATE);
        }
    }
}
