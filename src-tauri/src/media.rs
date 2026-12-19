use std::collections::HashSet;
use std::fs;
use std::path::Path;
use std::sync::{LazyLock, Mutex};

use crate::db::{self, MediaFile, MediaRow};
use crate::error::{AppError, AppResult};
use crate::user_data::UserData;

pub const VIDEO_EXTENSIONS: [&str; 4] = ["mp4", "mov", "m4v", "webm"];
pub const AUDIO_EXTENSIONS: [&str; 11] = ["mp3", "m4a", "aac", "wav", "flac", "ogg", "oga", "opus", "aif", "aiff", "caf"];
pub const IMAGE_EXTENSIONS: [&str; 4] = ["jpg", "jpeg", "png", "webp"];
pub const MAX_PER_KIND: i64 = 5;
pub const MAX_BYTES: u64 = 8 * 1024 * 1024 * 1024;
const SPARE_BYTES: u64 = 512 * 1024 * 1024;
const MAX_NAME_CHARS: usize = 255;

static IMPORTING: LazyLock<Mutex<HashSet<String>>> = LazyLock::new(Mutex::default);

struct Importing(String);

impl Importing {
    fn start(file_name: &str) -> Self {
        crate::state::lock(&IMPORTING).insert(file_name.to_string());
        Importing(file_name.to_string())
    }
}

impl Drop for Importing {
    fn drop(&mut self) {
        crate::state::lock(&IMPORTING).remove(&self.0);
    }
}

pub fn is_importing(name: &str) -> bool {
    let base = name.strip_suffix(".part").unwrap_or(name);
    crate::state::lock(&IMPORTING).contains(base)
}

pub fn extension(path: &Path) -> String {
    path.extension().and_then(|e| e.to_str()).unwrap_or_default().to_ascii_lowercase()
}

pub fn kind_of(path: &Path) -> Option<&'static str> {
    let ext = extension(path);
    if VIDEO_EXTENSIONS.contains(&ext.as_str()) {
        Some("video")
    } else if AUDIO_EXTENSIONS.contains(&ext.as_str()) {
        Some("audio")
    } else {
        None
    }
}

pub fn is_image(path: &Path) -> bool {
    IMAGE_EXTENSIONS.contains(&extension(path).as_str())
}

fn mime_of(ext: &str) -> &'static str {
    match ext {
        "mp4" | "m4v" => "video/mp4",
        "mov" => "video/quicktime",
        "webm" => "video/webm",
        "mp3" => "audio/mpeg",
        "m4a" => "audio/mp4",
        "aac" => "audio/aac",
        "wav" => "audio/wav",
        "flac" => "audio/flac",
        "ogg" | "oga" => "audio/ogg",
        "opus" => "audio/opus",
        "aif" | "aiff" => "audio/aiff",
        "caf" => "audio/x-caf",
        _ => "application/octet-stream",
    }
}

pub fn owner_allowed(kind: &str) -> bool {
    matches!(kind, "answer" | "memory" | "anecdote" | "writing" | "experience" | "standalone")
}

pub fn display_name(path: &Path) -> String {
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let name: String = name.chars().take(MAX_NAME_CHARS).collect();
    if name.trim().is_empty() {
        "file".into()
    } else {
        name
    }
}

pub fn check_file(path: &Path) -> AppResult<(&'static str, u64)> {
    let kind = kind_of(path).ok_or_else(|| AppError::Validation(crate::t!("core.media.unsupported")))?;
    let size = fs::metadata(path).map_err(|_| AppError::Validation(crate::t!("core.media.unreadable_source")))?.len();
    if size == 0 {
        return Err(AppError::Validation(crate::t!("core.media.empty")));
    }
    if size > MAX_BYTES {
        return Err(AppError::Validation(crate::t!("core.media.too_large", gb = MAX_BYTES / (1024 * 1024 * 1024))));
    }
    Ok((kind, size))
}

pub fn import(tenant: &UserData, source: &Path, owner_kind: &str, owner_key: &str, caption: Option<&str>, taken_on: Option<&str>, now_ms: i64) -> AppResult<MediaRow> {
    if !owner_allowed(owner_kind) {
        return Err(AppError::Validation(crate::t!("core.commands.photo.invalid_owner")));
    }
    let (kind, size) = check_file(source)?;
    if let Some(free) = crate::fetch::free_space(&tenant.media_dir) {
        if free < size + SPARE_BYTES {
            return Err(AppError::Validation(crate::t!("core.media.no_space")));
        }
    }
    {
        let conn = tenant.conn()?;
        if owner_kind != "standalone" && db::media_count(&conn, owner_kind, owner_key, kind)? >= MAX_PER_KIND {
            return Err(AppError::Validation(db::too_many_media(kind, MAX_PER_KIND)));
        }
    }
    let id = crate::commands::common::new_id();
    let ext = extension(source);
    let file_name = format!("{id}.{ext}");
    let final_path = tenant.media_dir.join(&file_name);
    let partial = tenant.media_dir.join(format!("{file_name}.part"));
    let _importing = Importing::start(&file_name);
    if let Err(err) = fs::copy(source, &partial).and_then(|_| fs::rename(&partial, &final_path)) {
        let _ = fs::remove_file(&partial);
        return Err(err.into());
    }
    let original = display_name(source);
    let file = MediaFile { id: &id, kind, file_name: &file_name, original_name: &original, mime: mime_of(&ext), byte_size: size as i64, caption, taken_on };
    let inserted = {
        let conn = tenant.conn()?;
        db::insert_media(&conn, &file, owner_kind, owner_key, MAX_PER_KIND, now_ms)
    };
    if inserted.is_err() {
        let _ = fs::remove_file(&final_path);
    }
    inserted
}

pub fn remove_files(tenant: &UserData, files: impl IntoIterator<Item = String>) {
    crate::commands::common::remove_files_in(&tenant.media_dir, files);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tenant(tag: &str) -> (std::path::PathBuf, UserData) {
        let root = std::env::temp_dir().join(format!("bs-media-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let profile = "0123456789abcdef0123456789abcdef";
        let data = UserData::open(&root, profile, crate::vault::Vault::for_tests(profile)).unwrap();
        (root, data)
    }

    mod integration {
        use super::*;

        #[test]
        fn media_is_copied_kept_with_its_owner_and_removed_with_it() {
            let (root, data) = tenant("owner");
            let source_dir = root.join("source");
            fs::create_dir_all(&source_dir).unwrap();
            let song = source_dir.join("Doğum günü şarkısı.m4a");
            let clip = source_dir.join("dans.mov");
            fs::write(&song, b"audio-bytes").unwrap();
            fs::write(&clip, b"video-bytes").unwrap();
            let id = "a".repeat(32);
            let when = crate::memory::resolve("2019-09-21", Some("1988-11-17")).unwrap();
            crate::memory::set_manual_text(&data.conn().unwrap(), crate::memory::Book::Memories, &id, &when, "Düğün", 1, 1).unwrap();

            let audio = import(&data, &song, "memory", &id, Some("Annemin söylediği şarkı"), None, 2).unwrap();
            let video = import(&data, &clip, "memory", &id, None, None, 3).unwrap();
            assert_eq!((audio.kind.as_str(), video.kind.as_str()), ("audio", "video"));
            assert_eq!(audio.original_name, "Doğum günü şarkısı.m4a");
            assert_eq!(audio.caption.as_deref(), Some("Annemin söylediği şarkı"));
            assert_eq!(fs::read(data.media_dir.join(&audio.file_name)).unwrap(), b"audio-bytes", "the file is copied, not moved");
            assert!(song.exists());
            assert_eq!((audio.position, video.position), (0, 1));

            fs::write(data.media_dir.join("leftover.mov"), b"x").unwrap();
            fs::write(data.media_dir.join("copying.mov.part"), b"x").unwrap();
            let copying = Importing::start("copying.mov");
            data.sweep_orphan_media().unwrap();
            assert!(data.media_dir.join(&audio.file_name).exists() && data.media_dir.join(&video.file_name).exists(), "the startup sweep keeps every file a record points to");
            assert!(!data.media_dir.join("leftover.mov").exists());
            assert!(data.media_dir.join("copying.mov.part").exists(), "a copy still in progress survives the sweep");
            drop(copying);

            assert!(import(&data, &source_dir.join("notlar.txt"), "memory", &id, None, None, 4).is_err(), "only video and audio are accepted");
            for i in 0..4 {
                import(&data, &song, "memory", &id, None, None, 10 + i).unwrap();
            }
            let sixth = import(&data, &song, "memory", &id, None, None, 20).unwrap_err().to_string();
            assert!(sixth.contains('5'), "a record holds five recordings: {sixth}");
            assert!(import(&data, &clip, "memory", &id, None, None, 21).is_ok(), "videos have their own five");
            let gone = import(&data, &song, "memory", &"b".repeat(32), None, None, 5).unwrap_err().to_string();
            assert_eq!(gone, crate::t!("core.media.owner_missing"), "a missing record is not reported as full");
            assert!(import(&data, &song, "person", &id, None, None, 6).is_err());

            let files = db::delete_media_for_owner(&data.conn().unwrap(), "memory", &id).unwrap();
            remove_files(&data, files);
            assert!(db::list_media(&data.conn().unwrap()).unwrap().is_empty());
            assert!(!data.media_dir.join(&audio.file_name).exists());
            drop(data);
            let _ = fs::remove_dir_all(&root);
        }

        #[test]
        fn a_standalone_recording_is_its_own_owner_and_keeps_its_date() {
            let (root, data) = tenant("standalone");
            let song = root.join("sarki.mp3");
            fs::write(&song, b"audio").unwrap();
            let row = import(&data, &song, "standalone", "", Some("Bir yaz akşamı"), Some("2010-07-14"), 1).unwrap();
            assert_eq!(row.owner_key, row.id);
            assert_eq!(row.taken_on.as_deref(), Some("2010-07-14"));
            let changed = db::update_media_date(&data.conn().unwrap(), &row.id, Some("2011-07-14"), 2).unwrap().unwrap();
            assert_eq!(changed.taken_on.as_deref(), Some("2011-07-14"));
            drop(data);
            let _ = fs::remove_dir_all(&root);
        }
    }
}
