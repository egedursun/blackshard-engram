
use std::fs::File;
use std::io::{BufReader, BufWriter, Read, Write};
use std::path::Path;

use crate::error::{AppError, AppResult};

pub const SAMPLE_RATE: u32 = 16_000;
pub const MAX_DURATION_MS: i64 = crate::rules::LOCAL.recording_ms();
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
