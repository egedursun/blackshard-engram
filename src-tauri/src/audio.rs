
use std::fs::File;
use std::io::{BufReader, BufWriter, Read, Write};
use std::path::Path;

use crate::error::{AppError, AppResult};

pub const SAMPLE_RATE: u32 = 16_000;
pub const MAX_DURATION_MS: i64 = crate::rules::LOCAL.recording_ms();
pub const MIN_CLIP_MS: i64 = 300;
const DURATION_TOLERANCE_MS: i64 = 2_000;
const WAV_HEADER_LEN: usize = 44;

pub fn duration_ms(sample_count: usize) -> i64 {
    (sample_count as i64) * 1000 / SAMPLE_RATE as i64
}

pub fn decode_f32_le(bytes: &[u8]) -> AppResult<Vec<f32>> {
    let max_bytes = ((MAX_DURATION_MS + DURATION_TOLERANCE_MS) as usize) * (SAMPLE_RATE as usize / 1000) * 4;
    if bytes.len() > max_bytes {
        return Err(AppError::Validation(crate::t!("core.audio.too_long")));
    }
    if !bytes.len().is_multiple_of(4) {
        return Err(AppError::Validation(crate::t!("core.audio.misaligned")));
    }
    let samples: Vec<f32> = bytes
        .as_chunks::<4>()
        .0
        .iter()
        .map(|c| {
            let v = f32::from_le_bytes(*c);
            if v.is_finite() {
                v.clamp(-1.0, 1.0)
            } else {
                0.0
            }
        })
        .collect();

    let duration = duration_ms(samples.len());
    if samples.is_empty() {
        return Err(AppError::Validation(crate::t!("core.audio.empty")));
    }
    if duration > MAX_DURATION_MS + DURATION_TOLERANCE_MS {
        return Err(AppError::Validation(crate::t!("core.audio.too_long")));
    }
    Ok(samples)
}

pub fn write_wav(path: &Path, samples: &[f32]) -> AppResult<()> {
    write_wav_at(path, samples, SAMPLE_RATE)
}

pub fn write_wav_at(path: &Path, samples: &[f32], rate: u32) -> AppResult<()> {
    let data_len = (samples.len() * 2) as u32;
    let mut writer = BufWriter::new(File::create(path)?);

    writer.write_all(b"RIFF")?;
    writer.write_all(&(36 + data_len).to_le_bytes())?;
    writer.write_all(b"WAVE")?;
    writer.write_all(b"fmt ")?;
    writer.write_all(&16u32.to_le_bytes())?;
    writer.write_all(&1u16.to_le_bytes())?;
    writer.write_all(&1u16.to_le_bytes())?;
    writer.write_all(&rate.to_le_bytes())?;
    writer.write_all(&(rate * 2).to_le_bytes())?;
    writer.write_all(&2u16.to_le_bytes())?;
    writer.write_all(&16u16.to_le_bytes())?;
    writer.write_all(b"data")?;
    writer.write_all(&data_len.to_le_bytes())?;

    for &s in samples {
        let v = (s.clamp(-1.0, 1.0) * i16::MAX as f32).round() as i16;
        writer.write_all(&v.to_le_bytes())?;
    }
    writer.flush()?;
    writer.get_ref().sync_all()?;
    Ok(())
}

pub fn read_wav(path: &Path) -> AppResult<Vec<f32>> {
    let file = File::open(path)?;
    let file_len = file.metadata()?.len();
    let mut reader = BufReader::new(file);
    let mut header = [0u8; WAV_HEADER_LEN];
    reader.read_exact(&mut header)?;
    let data_len = u32::from_le_bytes([header[40], header[41], header[42], header[43]]) as u64;
    if &header[0..4] != b"RIFF" || &header[8..12] != b"WAVE" || &header[36..40] != b"data" || data_len > file_len.saturating_sub(WAV_HEADER_LEN as u64) {
        return Err(AppError::Internal(crate::t!("core.audio.recording_unrecognized")));
    }
    let mut raw = vec![0u8; data_len as usize];
    reader.read_exact(&mut raw)?;
    Ok(raw.as_chunks::<2>().0.iter().map(|c| i16::from_le_bytes(*c) as f32 / i16::MAX as f32).collect())
}

pub struct WavWriter {
    writer: BufWriter<File>,
    samples: usize,
}

impl WavWriter {
    pub fn create(path: &Path, rate: u32) -> AppResult<Self> {
        let mut writer = BufWriter::new(File::create(path)?);
        writer.write_all(b"RIFF")?;
        writer.write_all(&0u32.to_le_bytes())?;
        writer.write_all(b"WAVEfmt ")?;
        writer.write_all(&16u32.to_le_bytes())?;
        writer.write_all(&1u16.to_le_bytes())?;
        writer.write_all(&1u16.to_le_bytes())?;
        writer.write_all(&rate.to_le_bytes())?;
        writer.write_all(&(rate * 2).to_le_bytes())?;
        writer.write_all(&2u16.to_le_bytes())?;
        writer.write_all(&16u16.to_le_bytes())?;
        writer.write_all(b"data")?;
        writer.write_all(&0u32.to_le_bytes())?;
        Ok(WavWriter { writer, samples: 0 })
    }

    pub fn write(&mut self, samples: &[f32]) -> AppResult<()> {
        if (self.samples + samples.len()) * 2 + 36 > u32::MAX as usize {
            return Err(AppError::Validation(crate::t!("core.audio.file_too_large")));
        }
        for &s in samples {
            let v = (s.clamp(-1.0, 1.0) * i16::MAX as f32).round() as i16;
            self.writer.write_all(&v.to_le_bytes())?;
        }
        self.samples += samples.len();
        Ok(())
    }

    pub fn finish(self) -> AppResult<usize> {
        use std::io::{Seek, SeekFrom};
        let samples = self.samples;
        let data_len = (samples * 2) as u32;
        let mut file = self.writer.into_inner().map_err(|e| AppError::Io(e.into_error()))?;
        file.seek(SeekFrom::Start(4))?;
        file.write_all(&(36 + data_len).to_le_bytes())?;
        file.seek(SeekFrom::Start(40))?;
        file.write_all(&data_len.to_le_bytes())?;
        file.sync_all()?;
        Ok(samples)
    }
}

pub fn read_wav_any(path: &Path) -> AppResult<(Vec<f32>, u32)> {
    let bytes = std::fs::read(path)?;
    if bytes.len() < 12 || &bytes[0..4] != b"RIFF" || &bytes[8..12] != b"WAVE" {
        return Err(AppError::Internal(crate::t!("core.audio.file_unrecognized")));
    }
    let mut pos = 12;
    let mut format: Option<(u16, u16, u32, u16)> = None;
    let mut data: Option<&[u8]> = None;
    while pos + 8 <= bytes.len() {
        let id = &bytes[pos..pos + 4];
        let size = u32::from_le_bytes([bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]]) as usize;
        let start = pos + 8;
        let end = start.saturating_add(size).min(bytes.len());
        if id == b"fmt " && end - start >= 16 {
            let b = &bytes[start..end];
            format = Some((
                u16::from_le_bytes([b[0], b[1]]),
                u16::from_le_bytes([b[2], b[3]]),
                u32::from_le_bytes([b[4], b[5], b[6], b[7]]),
                u16::from_le_bytes([b[14], b[15]]),
            ));
        } else if id == b"data" {
            data = Some(&bytes[start..end]);
        }
        pos = start + size + (size & 1);
    }
    let (tag, channels, rate, bits) = format.ok_or_else(|| AppError::Internal(crate::t!("core.audio.format_unreadable")))?;
    let data = data.ok_or_else(|| AppError::Internal(crate::t!("core.audio.no_data")))?;
    let channels = channels.max(1) as usize;
    let interleaved: Vec<f32> = match (tag, bits) {
        (3, 32) => data.as_chunks::<4>().0.iter().map(|c| f32::from_le_bytes(*c)).collect(),
        (1, 16) => data.as_chunks::<2>().0.iter().map(|c| i16::from_le_bytes(*c) as f32 / i16::MAX as f32).collect(),
        _ => return Err(AppError::Internal(crate::t!("core.audio.unsupported_format"))),
    };
    let mono = interleaved
        .chunks(channels)
        .map(|frame| frame.iter().sum::<f32>() / frame.len() as f32)
        .collect();
    Ok((mono, rate))
}

pub fn is_effectively_silent(samples: &[f32]) -> bool {
    let peak = samples.iter().fold(0.0f32, |acc, s| acc.max(s.abs()));
    let mean_sq = samples.iter().map(|s| s * s).sum::<f32>() / samples.len().max(1) as f32;
    peak < 0.01 || mean_sq.sqrt() < 0.002
}

pub fn peaks(samples: &[f32], bins: usize) -> Vec<f32> {
    if samples.is_empty() || bins == 0 {
        return vec![0.0; bins];
    }
    let per_bin = (samples.len() as f64 / bins as f64).ceil() as usize;
    let mut out: Vec<f32> = samples
        .chunks(per_bin.max(1))
        .map(|chunk| chunk.iter().fold(0.0f32, |acc, s| acc.max(s.abs())))
        .collect();
    out.resize(bins, 0.0);
    let max = out.iter().fold(0.0f32, |acc, v| acc.max(*v));
    if max > 0.0 {
        for v in out.iter_mut() {
            *v /= max;
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn le(samples: &[f32]) -> Vec<u8> {
        samples.iter().flat_map(|s| s.to_le_bytes()).collect()
    }

    fn chunk(id: &[u8], body: &[u8]) -> Vec<u8> {
        let mut out = id.to_vec();
        out.extend((body.len() as u32).to_le_bytes());
        out.extend(body);
        if body.len() % 2 == 1 {
            out.push(0);
        }
        out
    }

    fn fmt(tag: u16, channels: u16, rate: u32, bits: u16) -> Vec<u8> {
        let mut b = Vec::new();
        b.extend(tag.to_le_bytes());
        b.extend(channels.to_le_bytes());
        b.extend(rate.to_le_bytes());
        b.extend((rate * channels as u32 * bits as u32 / 8).to_le_bytes());
        b.extend((channels * bits / 8).to_le_bytes());
        b.extend(bits.to_le_bytes());
        b
    }

    fn riff(chunks: &[Vec<u8>]) -> Vec<u8> {
        let body: Vec<u8> = chunks.concat();
        let mut out = b"RIFF".to_vec();
        out.extend((4 + body.len() as u32).to_le_bytes());
        out.extend(b"WAVE");
        out.extend(body);
        out
    }

    #[test]
    fn raw_audio_is_clamped_and_its_size_checked() {
        assert_eq!(decode_f32_le(&le(&[0.5, 2.0, -3.0, f32::NAN, f32::INFINITY])).unwrap(), vec![0.5, 1.0, -1.0, 0.0, 0.0]);
        assert!(matches!(decode_f32_le(&[]), Err(AppError::Validation(m)) if m == crate::t!("core.audio.empty")));
        assert!(matches!(decode_f32_le(&[0u8; 6]), Err(AppError::Validation(m)) if m == crate::t!("core.audio.misaligned")));
        let too_long = vec![0u8; ((MAX_DURATION_MS + DURATION_TOLERANCE_MS) as usize * 16 + 1) * 4];
        assert!(matches!(decode_f32_le(&too_long), Err(AppError::Validation(m)) if m == crate::t!("core.audio.too_long")));
        assert_eq!(duration_ms(16_000), 1_000);
    }

    #[test]
    fn silence_and_peaks_are_measured_on_the_loudest_moments() {
        assert!(is_effectively_silent(&[]));
        assert!(is_effectively_silent(&vec![0.005; 1000]));
        assert!(!is_effectively_silent(&vec![0.2; 1000]));
        let mut mostly_quiet = vec![0.0f32; 100_000];
        mostly_quiet[0] = 0.5;
        assert!(is_effectively_silent(&mostly_quiet), "one click is not speech");
        assert_eq!(peaks(&[], 4), vec![0.0; 4]);
        assert!(peaks(&[0.1], 0).is_empty());
        assert_eq!(peaks(&[0.1, -0.4, 0.2, 0.0], 2), vec![1.0, 0.5]);
        assert_eq!(peaks(&[0.2, 0.2], 4), vec![1.0, 1.0, 0.0, 0.0], "short audio pads the remaining bins");
        assert_eq!(peaks(&[0.0; 4], 2), vec![0.0, 0.0]);
    }

    #[test]
    fn wav_files_of_every_supported_shape_are_read_as_mono() {
        let stereo16: Vec<u8> = [16_384i16, -16_384, 32_767, 32_767].iter().flat_map(|s| s.to_le_bytes()).collect();
        let file = riff(&[chunk(b"LIST", b"odd"), chunk(b"fmt ", &fmt(1, 2, 22_050, 16)), chunk(b"data", &stereo16)]);
        let dir = crate::media_harness::TempDir::new("wav");
        let path = dir.join("a.wav");
        std::fs::write(&path, &file).unwrap();
        let (mono, rate) = read_wav_any(&path).unwrap();
        assert_eq!(rate, 22_050);
        assert_eq!(mono.len(), 2);
        assert!(mono[0].abs() < 1e-3 && (mono[1] - 1.0).abs() < 1e-3);
        std::fs::write(&path, riff(&[chunk(b"fmt ", &fmt(3, 1, 48_000, 32)), chunk(b"data", &le(&[0.25, -0.5]))])).unwrap();
        assert_eq!(read_wav_any(&path).unwrap(), (vec![0.25, -0.5], 48_000));
        for (bytes, key) in [
            (b"nope".to_vec(), "core.audio.file_unrecognized"),
            (riff(&[chunk(b"data", &[0, 0])]), "core.audio.format_unreadable"),
            (riff(&[chunk(b"fmt ", &fmt(1, 1, 8_000, 16))]), "core.audio.no_data"),
            (riff(&[chunk(b"fmt ", &fmt(1, 1, 8_000, 8)), chunk(b"data", &[0, 0])]), "core.audio.unsupported_format"),
        ] {
            std::fs::write(&path, bytes).unwrap();
            assert!(matches!(read_wav_any(&path), Err(AppError::Internal(m)) if m == crate::i18n::t(key)), "{key}");
        }
    }

    #[test]
    fn written_recordings_read_back_and_a_lying_header_is_refused() {
        let dir = crate::media_harness::TempDir::new("wav-rw");
        let path = dir.join("r.wav");
        let samples = vec![0.5f32, -0.25, 1.5, 0.0];
        write_wav(&path, &samples).unwrap();
        let back = read_wav(&path).unwrap();
        assert_eq!(back.len(), 4);
        assert!((back[0] - 0.5).abs() < 1e-3 && (back[2] - 1.0).abs() < 1e-3, "values beyond full scale are clipped");
        assert_eq!(read_wav_any(&path).unwrap().1, SAMPLE_RATE);
        let mut bytes = std::fs::read(&path).unwrap();
        bytes[40..44].copy_from_slice(&1_000u32.to_le_bytes());
        std::fs::write(&path, &bytes).unwrap();
        assert!(matches!(read_wav(&path), Err(AppError::Internal(_))), "a data size larger than the file is refused");
        let streamed = dir.join("s.wav");
        let mut writer = WavWriter::create(&streamed, 24_000).unwrap();
        writer.write(&[0.1, 0.2]).unwrap();
        writer.write(&[0.3]).unwrap();
        assert_eq!(writer.finish().unwrap(), 3);
        let (read, rate) = read_wav_any(&streamed).unwrap();
        assert_eq!((read.len(), rate), (3, 24_000));
    }
}
