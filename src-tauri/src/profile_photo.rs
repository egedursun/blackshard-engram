use std::fs::{self, File};
use std::io::BufWriter;
use std::path::{Path, PathBuf};

use image::codecs::jpeg::JpegEncoder;
use image::{DynamicImage, GenericImageView};
use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};
use crate::user_data::UserData;

const SETTING: &str = "profile_photo";
const FILE: &str = "photo.jpg";
const STAGING: &str = "photo.next.jpg";
const CARD: &str = "photo.card.json";
pub const MAX_BYTES: usize = 40 * 1024 * 1024;
pub const MIN_EDGE: u32 = 512;
const MAX_EDGE: u32 = 2048;
const MIN_CROP: f64 = 64.0;
const JPEG_QUALITY: u8 = 92;
const TALK_EDGE: u32 = 384;
const TALK_MAX_EDGE: u32 = 1920;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Crop {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Quality {
    pub brightness: f64,
    pub contrast: f64,
    pub sharpness: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Meta {
    pub width: u32,
    pub height: u32,
    pub crop: Crop,
    pub quality: Option<Quality>,
    pub source: String,
    pub updated_at: i64,
}

pub fn path(data: &UserData) -> PathBuf {
    data.profile_dir.join(FILE)
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Card {
    pub crop: Crop,
    pub updated_at: i64,
}

fn write_card(dir: &Path, meta: &Meta) -> AppResult<()> {
    let text = serde_json::to_string(&Card { crop: meta.crop, updated_at: meta.updated_at }).map_err(|e| AppError::Internal(e.to_string()))?;
    let staging = dir.join(format!("{CARD}.next"));
    fs::write(&staging, text)?;
    fs::rename(&staging, dir.join(CARD))?;
    Ok(())
}

pub fn card(user_root: &Path) -> Option<(PathBuf, Card)> {
    let dir = user_root.join("profile");
    let photo = dir.join(FILE);
    if !photo.is_file() {
        return None;
    }
    if let Some(card) = fs::read_to_string(dir.join(CARD)).ok().and_then(|raw| serde_json::from_str::<Card>(&raw).ok()) {
        return Some((photo, card));
    }
    let (width, height) = image::image_dimensions(&photo).ok()?;
    let (w, h) = (width as f64, height as f64);
    let side = w.min(h);
    let updated_at = fs::metadata(&photo).and_then(|m| m.modified()).ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis() as i64).unwrap_or(0);
    Some((photo, Card { crop: Crop { x: (w - side) / 2.0 / w, y: (h - side) / 2.0 / h, width: side / w, height: side / h }, updated_at }))
}

fn invalid_crop() -> AppError {
    AppError::Validation(crate::t!("core.profile_photo.invalid_crop"))
}

pub fn fit(crop: Crop, width: u32, height: u32) -> AppResult<Crop> {
    let values = [crop.x, crop.y, crop.width, crop.height];
    if values.iter().any(|v| !v.is_finite()) || crop.width <= 0.0 || crop.height <= 0.0 {
        return Err(invalid_crop());
    }
    let (w, h) = (width as f64, height as f64);
    let short = w.min(h);
    let side = (crop.width * w).min(crop.height * h).clamp(MIN_CROP.min(short), short);
    let x = (crop.x * w).clamp(0.0, w - side);
    let y = (crop.y * h).clamp(0.0, h - side);
    Ok(Crop { x: x / w, y: y / h, width: side / w, height: side / h })
}

fn clean_quality(quality: Option<Quality>) -> Option<Quality> {
    quality.filter(|q| [q.brightness, q.contrast, q.sharpness].iter().all(|v| v.is_finite() && *v >= 0.0))
}

fn store(data: &UserData, meta: &Meta) -> AppResult<()> {
    let text = serde_json::to_string(meta).map_err(|e| AppError::Internal(e.to_string()))?;
    crate::db::set_setting(&*data.conn()?, SETTING, &text)?;
    write_card(&data.profile_dir, meta)
}

pub fn get(data: &UserData) -> AppResult<Option<Meta>> {
    if !path(data).is_file() {
        return Ok(None);
    }
    let raw = crate::db::get_setting(&*data.conn()?, SETTING)?;
    let Ok((width, height)) = image::image_dimensions(path(data)) else {
        return Ok(raw.and_then(|r| serde_json::from_str::<Meta>(&r).ok()));
    };
    let side = width.min(height) as f64;
    let (w, h) = (width as f64, height as f64);
    let base = Meta {
        width,
        height,
        crop: Crop { x: (w - side) / 2.0 / w, y: (h - side) / 2.0 / h, width: side / w, height: side / h },
        quality: None,
        source: "upload".into(),
        updated_at: 0,
    };
    let meta = crate::lenient::over(base, raw.as_deref(), |m: &Meta| m.width == width && m.height == height && fit(m.crop, width, height).is_ok());
    if !data.profile_dir.join(CARD).is_file() {
        write_card(&data.profile_dir, &meta)?;
    }
    Ok(Some(meta))
}

pub fn prepare(bytes: &[u8]) -> AppResult<DynamicImage> {
    if bytes.len() > MAX_BYTES {
        return Err(AppError::Validation(crate::t!("core.profile_photo.too_large")));
    }
    if !crate::photo::is_supported(bytes) {
        return Err(AppError::Validation(crate::t!("core.profile_photo.unsupported")));
    }
    let (decoded, _) = crate::photo::decode_oriented(bytes).map_err(|_| AppError::Validation(crate::t!("core.profile_photo.unreadable")))?;
    let (w, h) = decoded.dimensions();
    if w.min(h) < MIN_EDGE {
        return Err(AppError::Validation(crate::t!("core.profile_photo.too_small", width = w, height = h, min = MIN_EDGE)));
    }
    Ok(if w.max(h) > MAX_EDGE { decoded.resize(MAX_EDGE, MAX_EDGE, image::imageops::FilterType::Lanczos3) } else { decoded })
}

pub fn save(data: &UserData, bytes: &[u8], crop: Crop, quality: Option<Quality>, source: Option<&str>, now: i64) -> AppResult<Meta> {
    let image = prepare(bytes)?;
    let rgb = crate::photo::flatten_on_white(&image);
    let meta = Meta {
        width: rgb.width(),
        height: rgb.height(),
        crop: fit(crop, rgb.width(), rgb.height())?,
        quality: clean_quality(quality),
        source: if source == Some("camera") { "camera" } else { "upload" }.into(),
        updated_at: now,
    };
    fs::create_dir_all(&data.profile_dir)?;
    let staging = data.profile_dir.join(STAGING);
    let written = (|| -> AppResult<()> {
        let mut file = BufWriter::new(File::create(&staging)?);
        JpegEncoder::new_with_quality(&mut file, JPEG_QUALITY)
            .encode_image(&rgb)
            .map_err(|_| AppError::Internal(crate::t!("core.profile_photo.save_failed")))?;
        file.into_inner().map_err(|e| AppError::Internal(e.to_string()))?.sync_all()?;
        Ok(())
    })();
    if let Err(err) = written {
        let _ = fs::remove_file(&staging);
        return Err(err);
    }
    fs::rename(&staging, path(data))?;
    store(data, &meta)?;
    Ok(meta)
}

pub fn set_crop(data: &UserData, crop: Crop, now: i64) -> AppResult<Meta> {
    let mut meta = get(data)?.ok_or_else(|| AppError::Validation(crate::t!("core.profile_photo.missing")))?;
    meta.crop = fit(crop, meta.width, meta.height)?;
    meta.updated_at = now;
    store(data, &meta)?;
    Ok(meta)
}

pub fn talk_dir(data: &UserData) -> PathBuf {
    data.profile_dir.join("talk")
}

fn crop_side(meta: &Meta, crop: Crop) -> u32 {
    let (w, h) = (meta.width as f64, meta.height as f64);
    let (x, y) = ((crop.x * w).round() as u32, (crop.y * h).round() as u32);
    ((crop.width * w).round() as u32).min(meta.width - x).min(meta.height - y).max(1)
}

fn cropped(data: &UserData, meta: &Meta, crop: Crop, edge: u32) -> AppResult<image::RgbImage> {
    let image = image::open(path(data)).map_err(|_| AppError::Validation(crate::t!("core.talk.photo_unreadable")))?;
    let (w, h) = (meta.width as f64, meta.height as f64);
    let (x, y) = ((crop.x * w).round() as u32, (crop.y * h).round() as u32);
    let side = crop_side(meta, crop);
    Ok(image.crop_imm(x, y, side, side).resize(edge, edge, image::imageops::FilterType::Lanczos3).to_rgb8())
}

pub const AVATAR_EDGE: u32 = 256;
pub const FULL_EDGE: u32 = 1024;

pub fn avatar_jpeg(data: &UserData) -> AppResult<Option<Vec<u8>>> {
    square_jpeg(data, |_| AVATAR_EDGE)
}

pub fn full_jpeg(data: &UserData) -> AppResult<Option<Vec<u8>>> {
    square_jpeg(data, |side| side.min(FULL_EDGE))
}

fn square_jpeg(data: &UserData, edge: impl Fn(u32) -> u32) -> AppResult<Option<Vec<u8>>> {
    let Some(meta) = get(data)? else { return Ok(None) };
    let crop = fit(meta.crop, meta.width, meta.height)?;
    let square = cropped(data, &meta, crop, edge(crop_side(&meta, crop)))?;
    let mut bytes = Vec::new();
    JpegEncoder::new_with_quality(&mut bytes, JPEG_QUALITY).encode_image(&square).map_err(|_| AppError::Internal(crate::t!("core.profile_photo.save_failed")))?;
    Ok(Some(bytes))
}

pub fn talk_face(data: &UserData) -> AppResult<Option<(PathBuf, String)>> {
    talk_face_at(data, |_| TALK_EDGE)
}

pub fn talk_face_full(data: &UserData) -> AppResult<Option<(PathBuf, String)>> {
    talk_face_at(data, |side| side.min(TALK_MAX_EDGE))
}

fn talk_face_at(data: &UserData, edge: impl Fn(u32) -> u32) -> AppResult<Option<(PathBuf, String)>> {
    let Some(meta) = get(data)? else { return Ok(None) };
    let crop = fit(meta.crop, meta.width, meta.height)?;
    let edge = edge(crop_side(&meta, crop));
    let key = format!("{}-{:.0}-{:.0}-{:.0}-{:.0}", meta.updated_at, crop.x * 1e6, crop.y * 1e6, crop.width * 1e6, crop.height * 1e6);
    let stamp = format!("{key}-{edge}");
    let dir = talk_dir(data);
    let face = dir.join(format!("face-{stamp}.jpg"));
    if face.is_file() {
        return Ok(Some((face, stamp)));
    }
    fs::create_dir_all(&dir)?;
    for entry in fs::read_dir(&dir)?.flatten() {
        if !entry.file_name().to_string_lossy().contains(&key) {
            let path = entry.path();
            let _ = if path.is_dir() { fs::remove_dir_all(&path) } else { fs::remove_file(&path) };
        }
    }
    let square = cropped(data, &meta, crop, edge)?;
    let staging = dir.join(format!("face-{stamp}.next.jpg"));
    let mut file = BufWriter::new(File::create(&staging)?);
    JpegEncoder::new_with_quality(&mut file, JPEG_QUALITY).encode_image(&square).map_err(|_| AppError::Internal(crate::t!("core.profile_photo.save_failed")))?;
    file.into_inner().map_err(|e| AppError::Internal(e.to_string()))?.sync_all()?;
    fs::rename(&staging, &face)?;
    Ok(Some((face, stamp)))
}

pub fn remove(data: &UserData) -> AppResult<()> {
    let _ = fs::remove_dir_all(talk_dir(data));
    match fs::remove_file(path(data)) {
        Ok(()) => {}
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => return Err(e.into()),
    }
    let _ = fs::remove_file(data.profile_dir.join(CARD));
    data.conn()?.execute("DELETE FROM settings WHERE key = ?1", [SETTING])?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn jpeg(width: u32, height: u32) -> Vec<u8> {
        let img = image::RgbImage::from_fn(width, height, |x, y| image::Rgb([(x % 251) as u8, (y % 241) as u8, 90]));
        let mut out = Vec::new();
        JpegEncoder::new_with_quality(&mut out, 80).encode_image(&img).unwrap();
        out
    }

    fn rotated_by_exif(plain: &[u8]) -> Vec<u8> {
        let tiff: &[u8] = &[b'M', b'M', 0, 0x2A, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0];
        let mut app1 = vec![0xFF, 0xE1];
        let len = (2 + 6 + tiff.len()) as u16;
        app1.extend_from_slice(&len.to_be_bytes());
        app1.extend_from_slice(b"Exif\0\0");
        app1.extend_from_slice(tiff);
        let mut out = plain[..2].to_vec();
        out.extend(app1);
        out.extend_from_slice(&plain[2..]);
        out
    }

    mod integration {
        use super::*;

        #[test]
        fn a_saved_photo_is_upright_stripped_of_metadata_bounded_and_its_crop_stays_square_and_inside() {
            let root = std::env::temp_dir().join(format!("bs-profile-photo-{}", std::process::id()));
            let _ = fs::remove_dir_all(&root);
            let profile = "0123456789abcdef0123456789abcdef";
            let data = UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap();
            assert!(get(&data).unwrap().is_none());

            let crop = Crop { x: 0.9, y: -0.2, width: 0.5, height: 0.9 };
            let meta = save(&data, &rotated_by_exif(&jpeg(600, 800)), crop, None, Some("camera"), 7).unwrap();
            assert_eq!((meta.width, meta.height, meta.source.as_str()), (800, 600, "camera"), "the photo is turned the way the camera held it");
            let stored = fs::read(path(&data)).unwrap();
            assert!(!stored.windows(4).any(|w| w == b"Exif"), "no metadata such as the place survives");
            let side = (meta.crop.width * 800.0, meta.crop.height * 600.0);
            assert!((side.0 - side.1).abs() < 1e-6 && side.0 <= 600.0, "{side:?}");
            assert!(meta.crop.x >= 0.0 && meta.crop.y >= 0.0 && meta.crop.x + meta.crop.width <= 1.0 + 1e-9 && meta.crop.y + meta.crop.height <= 1.0 + 1e-9);
            assert_eq!(get(&data).unwrap(), Some(meta.clone()));

            let big = save(&data, &jpeg(3000, 1000), Crop { x: 0.0, y: 0.0, width: 1.0 / 3.0, height: 1.0 }, None, None, 8).unwrap();
            assert_eq!((big.width, big.height, big.source.as_str()), (2048, 683, "upload"));
            assert!(save(&data, &jpeg(500, 900), crop, None, None, 9).is_err(), "a short side under 512 pixels is refused");
            assert!(save(&data, b"\0\0\0\x18ftypheic", crop, None, None, 9).is_err(), "only JPEG, PNG and WebP are taken");
            assert!(set_crop(&data, Crop { x: f64::NAN, ..crop }, 9).is_err());
            assert_eq!(get(&data).unwrap().map(|m| m.updated_at), Some(8), "a refused photo leaves the saved one alone");

            let moved = set_crop(&data, Crop { x: 0.5, y: 0.0, width: 0.4, height: 1.0 }, 10).unwrap();
            assert_eq!(moved.updated_at, 10);
            assert!((moved.crop.width * 2048.0 - moved.crop.height * 683.0).abs() < 1e-6);

            remove(&data).unwrap();
            assert!(get(&data).unwrap().is_none() && !path(&data).exists());
            assert!(set_crop(&data, crop, 11).is_err());
            drop(data);
            let _ = fs::remove_dir_all(&root);
        }
    }
}
