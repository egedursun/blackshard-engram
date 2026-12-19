use image::codecs::jpeg::JpegEncoder;
use image::metadata::Orientation;
use image::{DynamicImage, GenericImageView, ImageDecoder, ImageReader, Rgba, RgbaImage};
use std::io::Cursor;

pub const MAX_PHOTO_BYTES: usize = 100 * 1024 * 1024;
pub const MAX_PHOTOS_PER_ANSWER: i64 = 5;
pub const MAX_PHOTOS_PER_EXPERIENCE: i64 = 10;

pub const MAX_PHOTOS_PER_PERSON: i64 = 1;

pub fn max_photos(owner_kind: &str) -> i64 {
    match owner_kind {
        "experience" => MAX_PHOTOS_PER_EXPERIENCE,
        "person" => MAX_PHOTOS_PER_PERSON,
        _ => MAX_PHOTOS_PER_ANSWER,
    }
}
pub const MAX_CAPTION_CHARS: usize = 32_000;
pub const MAX_EDGE_PX: u32 = 1024;
pub const JPEG_QUALITY: u8 = 80;

pub fn is_supported(bytes: &[u8]) -> bool {
    (bytes.len() >= 3 && bytes[0..3] == [0xFF, 0xD8, 0xFF])
        || (bytes.len() >= 8 && bytes[0..8] == [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A])
        || (bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP")
}

pub struct Normalized {
    pub jpeg: Vec<u8>,
    pub taken_on: Option<String>,
}

fn exif_date(raw: &[u8]) -> Option<String> {
    let parsed = exif::Reader::new().read_raw(raw.to_vec()).ok()?;
    for tag in [exif::Tag::DateTimeOriginal, exif::Tag::DateTimeDigitized, exif::Tag::DateTime] {
        let Some(field) = parsed.get_field(tag, exif::In::PRIMARY) else { continue };
        let exif::Value::Ascii(ref parts) = field.value else { continue };
        let Some(first) = parts.first() else { continue };
        let text = String::from_utf8_lossy(first);
        let Some(day) = text.get(..10) else { continue };
        let date = day.replace(':', "-");
        if crate::memory::is_valid_date(&date) && date.as_str() >= "1900-01-01" && date <= crate::memory::latest_allowed_day() {
            return Some(date);
        }
    }
    None
}

pub fn normalize(bytes: &[u8]) -> crate::error::AppResult<Vec<u8>> {
    normalize_with_metadata(bytes).map(|n| n.jpeg)
}

pub fn decode_oriented(bytes: &[u8]) -> crate::error::AppResult<(DynamicImage, Option<Vec<u8>>)> {
    let invalid = || crate::error::AppError::Validation(crate::t!("core.photo.unreadable"));
    let mut decoder = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|_| invalid())?
        .into_decoder()
        .map_err(|_| invalid())?;
    let orientation = decoder.orientation().unwrap_or(Orientation::NoTransforms);
    let exif = decoder.exif_metadata().ok().flatten();
    let mut decoded = DynamicImage::from_decoder(decoder).map_err(|_| invalid())?;
    decoded.apply_orientation(orientation);
    Ok((decoded, exif))
}

pub fn normalize_with_metadata(bytes: &[u8]) -> crate::error::AppResult<Normalized> {
    let (decoded, exif) = decode_oriented(bytes)?;
    let taken_on = exif.and_then(|raw| exif_date(&raw));

    let (w, h) = decoded.dimensions();
    let resized = if w.max(h) > MAX_EDGE_PX {
        decoded.resize(MAX_EDGE_PX, MAX_EDGE_PX, image::imageops::FilterType::Lanczos3)
    } else {
        decoded
    };

    let rgb = flatten_on_white(&resized);
    let mut out = Vec::new();
    JpegEncoder::new_with_quality(&mut out, JPEG_QUALITY)
        .encode_image(&DynamicImage::ImageRgb8(rgb))
        .map_err(|_| crate::error::AppError::Internal(crate::t!("core.photo.compress_failed")))?;
    Ok(Normalized { jpeg: out, taken_on })
}

pub fn validate_taken_on(raw: Option<String>) -> crate::error::AppResult<Option<String>> {
    let Some(value) = raw.map(|v| v.trim().to_string()).filter(|v| !v.is_empty()) else { return Ok(None) };
    if !crate::memory::is_valid_date(&value) || value.as_str() < "1900-01-01" {
        return Err(crate::error::AppError::Validation(crate::t!("core.photo.invalid_date")));
    }
    if value > crate::memory::latest_allowed_day() {
        return Err(crate::error::AppError::Validation(crate::t!("core.photo.future_date")));
    }
    Ok(Some(value))
}

pub fn flatten_on_white(img: &DynamicImage) -> image::RgbImage {
    let rgba: RgbaImage = img.to_rgba8();
    let (w, h) = rgba.dimensions();
    let mut out = image::RgbImage::new(w, h);
    for (x, y, Rgba([r, g, b, a])) in rgba.enumerate_pixels() {
        let alpha = *a as u32;
        let blend = |c: u8| ((c as u32 * alpha + 255 * (255 - alpha)) / 255) as u8;
        out.put_pixel(x, y, image::Rgb([blend(*r), blend(*g), blend(*b)]));
    }
    out
}

pub fn normalize_caption(raw: Option<String>) -> crate::error::AppResult<Option<String>> {
    let Some(text) = raw else { return Ok(None) };
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    if trimmed.chars().count() > MAX_CAPTION_CHARS {
        return Err(crate::error::AppError::Validation(crate::t!("core.photo.caption_too_long", max = MAX_CAPTION_CHARS)));
    }
    Ok(Some(trimmed.to_string()))
}

pub fn thumbnail_data_url(bytes: &[u8], edge: u32) -> Option<String> {
    use base64::Engine;
    let (decoded, _) = decode_oriented(bytes).ok()?;
    let (w, h) = decoded.dimensions();
    let side = w.min(h);
    let square = decoded.crop_imm((w - side) / 2, (h - side) / 2, side, side).thumbnail(edge, edge);
    let rgb = flatten_on_white(&square);
    let mut out = Vec::new();
    JpegEncoder::new_with_quality(&mut out, 78).encode_image(&rgb).ok()?;
    Some(format!("data:image/jpeg;base64,{}", base64::engine::general_purpose::STANDARD.encode(out)))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn png(width: u32, height: u32, alpha: u8) -> Vec<u8> {
        let image = RgbaImage::from_pixel(width, height, Rgba([200, 30, 30, alpha]));
        let mut out = Cursor::new(Vec::new());
        image.write_to(&mut out, image::ImageFormat::Png).unwrap();
        out.into_inner()
    }

    #[test]
    fn images_are_recognised_flattened_on_white_and_shrunk_to_a_square_thumbnail() {
        assert!(is_supported(&png(2, 2, 255)) && is_supported(&[0xFF, 0xD8, 0xFF, 0]) && is_supported(b"RIFF0000WEBPVP8 "));
        assert!(!is_supported(b"GIF89a") && !is_supported(&[]));
        let clear = DynamicImage::ImageRgba8(RgbaImage::from_pixel(1, 1, Rgba([0, 0, 0, 0])));
        assert_eq!(flatten_on_white(&clear).get_pixel(0, 0).0, [255, 255, 255], "a transparent pixel turns white, not black");
        let thumb = thumbnail_data_url(&png(300, 100, 255), 48).unwrap();
        let bytes = base64::Engine::decode(&base64::engine::general_purpose::STANDARD, thumb.strip_prefix("data:image/jpeg;base64,").unwrap()).unwrap();
        let shown = image::load_from_memory(&bytes).unwrap();
        assert_eq!((shown.width(), shown.height()), (48, 48), "the centre square is kept");
        assert!(thumbnail_data_url(b"not an image", 48).is_none());
        let small = normalize_with_metadata(&png(10, 10, 128)).unwrap();
        assert!(small.taken_on.is_none() && image::load_from_memory(&small.jpeg).unwrap().width() == 10, "small images keep their size");
        assert_eq!((max_photos("experience"), max_photos("person"), max_photos("answer")), (MAX_PHOTOS_PER_EXPERIENCE, MAX_PHOTOS_PER_PERSON, MAX_PHOTOS_PER_ANSWER));
        assert!(normalize_caption(Some("x".repeat(MAX_CAPTION_CHARS + 1))).is_err());
        assert_eq!(validate_taken_on(Some("  ".into())).unwrap(), None);
        assert!(validate_taken_on(Some("2999-01-01".into())).is_err());
    }
}
