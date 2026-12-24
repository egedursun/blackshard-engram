use std::path::{Path, PathBuf};

use collective_protocol::conversations::MAX_MESSAGE_BYTES;
use serde_json::Value;

use super::letters::{FileHead, Letter};
use crate::agent::{artifacts, drawings, songs};
use crate::error::AppResult;
use crate::user_data::UserData;

pub const MAX_FILES: usize = crate::rules::LOCAL.max_message_files as usize;
const ROOM: u64 = MAX_MESSAGE_BYTES - 1024 * 1024;
const FILE_OVERHEAD: u64 = 512;
const ARTIFACT_WRITES: [&str; 3] = ["artifact_create", "artifact_str_replace", "artifact_insert"];

struct Source {
    name: String,
    mime: String,
    kind: Option<&'static str>,
    path: PathBuf,
}

fn titled(title: &str, path: &Path, fallback: &str) -> String {
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("");
    let title = artifacts::without_extension(title, &[ext]);
    let clean: String = title.chars().map(|c| if c.is_alphanumeric() || " -_".contains(c) { c } else { ' ' }).collect();
    let clean = clean.split_whitespace().collect::<Vec<_>>().join(" ");
    let base: String = if clean.is_empty() { fallback.to_string() } else { clean.chars().take(80).collect() };
    match path.extension().and_then(|e| e.to_str()) {
        Some(ext) => format!("{base}.{ext}"),
        None => base,
    }
}

fn source(data: &UserData, session: &str, id: &str) -> AppResult<Option<Source>> {
    {
        let conn = data.conn()?;
        if let Some(drawing) = drawings::get_any(&conn, id)? {
            let path = drawings::file_path(data, &drawing);
            let name = titled(&drawing.title, &path, "drawing");
            return Ok(Some(Source { mime: crate::chat::files::mime_of(&name).into(), name, kind: Some("drawing"), path }));
        }
        if let Some(song) = songs::get_any(&conn, id)? {
            let path = songs::file_path(data, &song);
            let name = titled(&song.title, &path, "song");
            return Ok(Some(Source { mime: crate::chat::files::mime_of(&name).into(), name, kind: Some("song"), path }));
        }
        if let Some(artifact) = artifacts::get_any(&conn, id)? {
            artifacts::mirror(data, &conn, id)?;
            let path = artifacts::file_of(data, &artifact);
            let name = format!("{}.{}", artifacts::base_name(&artifact), artifacts::extension(&artifact));
            return Ok(Some(Source { mime: crate::chat::files::mime_of(&name).into(), name, kind: Some("artifact"), path }));
        }
    }
    if let Some(rel) = id.strip_prefix(IN_ROOM) {
        return Ok(room_file(data, session, rel).map(|path| {
            let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| rel.to_string());
            Source { mime: crate::chat::files::mime_of(&name).into(), name, kind: None, path }
        }));
    }
    Ok(crate::chat::source_of(data, session, id).ok().map(|(name, mime, path)| Source { name, mime, kind: None, path }))
}

pub const IN_ROOM: &str = "room:";

pub fn visible_to(data: &UserData, viewer: &crate::agent::Viewer, id: &str) -> AppResult<bool> {
    if id.starts_with(IN_ROOM) {
        return Ok(true);
    }
    let conn = data.conn()?;
    if let Some(drawing) = drawings::get_any(&conn, id)? {
        return Ok(drawings::sees(viewer, &drawing));
    }
    if let Some(song) = songs::get_any(&conn, id)? {
        return Ok(songs::sees(viewer, &song));
    }
    if let Some(artifact) = artifacts::get_any(&conn, id)? {
        return Ok(viewer.sees_speaker(artifact.speaker.as_deref()));
    }
    if let Some(record) = crate::agent::get_any(&conn, id)? {
        return Ok(viewer.sees(&record));
    }
    Ok(true)
}

pub fn room_file(data: &UserData, session: &str, rel: &str) -> Option<PathBuf> {
    let base = crate::tools::computer::room::folder(data, session)?.join("files").canonicalize().ok()?;
    let given = Path::new(rel);
    let full = if given.is_absolute() { given.to_path_buf() } else { base.join(given) };
    let full = full.canonicalize().ok()?;
    (full.starts_with(&base) && full.is_file()).then_some(full)
}

fn results(block: &Value) -> Vec<Value> {
    let Some(text) = block.get("result").and_then(Value::as_str) else { return Vec::new() };
    if let Ok(whole) = serde_json::from_str::<Value>(text) {
        return vec![whole];
    }
    text.lines().filter_map(|line| serde_json::from_str::<Value>(line.trim()).ok()).collect()
}

pub fn made_in(content: &Value) -> Vec<String> {
    let mut ids: Vec<String> = Vec::new();
    for block in content.get("blocks").and_then(Value::as_array).into_iter().flatten() {
        if block.get("type").and_then(Value::as_str) != Some("tool") || block.get("status").and_then(Value::as_str) != Some("done") {
            continue;
        }
        let name = block.get("name").and_then(Value::as_str).unwrap_or("");
        for result in results(block) {
            let id = match name {
                "draw" => result.get("drawing_id").and_then(Value::as_str),
                "compose" => result.get("song_id").and_then(Value::as_str),
                n if n.ends_with(crate::tools::documents::FILE_SEND) => result.get("attach").and_then(Value::as_str).filter(|a| a.starts_with(IN_ROOM)),
                n if ARTIFACT_WRITES.iter().any(|w| n.ends_with(w)) => result.get("artifact").and_then(|a| a.get("id")).and_then(Value::as_str),
                _ => None,
            };
            if let Some(id) = id.filter(|id| !ids.iter().any(|known| known == id)) {
                ids.push(id.to_string());
            }
        }
    }
    ids
}

fn used(letter: &Letter) -> u64 {
    letter.head.text.len() as u64 + FILE_OVERHEAD + letter.files.iter().map(|f| f.len() as u64 + FILE_OVERHEAD).sum::<u64>()
}

pub fn load(data: &UserData, session: &str, id: &str) -> AppResult<Option<(FileHead, Vec<u8>)>> {
    let Some(found) = source(data, session, id)? else { return Ok(None) };
    let bytes = match std::fs::read(&found.path) {
        Ok(bytes) if !bytes.is_empty() => bytes,
        _ => return Ok(None),
    };
    Ok(Some((FileHead { name: found.name, mime: found.mime, size: bytes.len() as u64, kind: found.kind.map(str::to_string) }, bytes)))
}

fn put(letter: &mut Letter, found: Source) -> AppResult<Result<(), String>> {
    let size = std::fs::metadata(&found.path).map(|m| m.len()).unwrap_or(0);
    if size == 0 {
        return Ok(Ok(()));
    }
    if letter.files.len() >= MAX_FILES || used(letter) + size + FILE_OVERHEAD > ROOM {
        return Ok(Err(found.name));
    }
    let bytes = std::fs::read(&found.path)?;
    letter.head.files.push(FileHead { name: found.name, mime: found.mime, size: bytes.len() as u64, kind: found.kind.map(str::to_string) });
    letter.files.push(bytes);
    Ok(Ok(()))
}

pub fn pack(data: &UserData, session: &str, ids: &[String], letter: &mut Letter) -> AppResult<Vec<String>> {
    let mut left_out = Vec::new();
    for id in ids {
        let Some(found) = source(data, session, id)? else { continue };
        if let Err(name) = put(letter, found)? {
            left_out.push(name);
        }
    }
    Ok(left_out)
}

pub fn pack_clip(letter: &mut Letter, clip: &Clip) -> AppResult<Vec<String>> {
    let found = Source { name: clip.name.clone(), mime: clip.mime.into(), kind: Some(clip.kind), path: clip.path.clone() };
    Ok(put(letter, found)?.err().into_iter().collect())
}

const CLIP_WORDS: usize = 48;

pub fn clip_name(owner: &str, text: &str, now: i64) -> String {
    let clean = |s: &str| s.chars().map(|c| if c.is_control() || "/\\:*?\"<>|".contains(c) { ' ' } else { c }).collect::<String>().split_whitespace().collect::<Vec<_>>().join(" ");
    let mut opening = String::new();
    for word in clean(text).split(' ') {
        if !opening.is_empty() && opening.chars().count() + 1 + word.chars().count() > CLIP_WORDS {
            break;
        }
        if !opening.is_empty() {
            opening.push(' ');
        }
        opening.extend(word.chars().take(CLIP_WORDS));
    }
    let opening = opening.trim_end_matches(|c: char| c.is_ascii_punctuation() || c == '…').to_string();
    let when = crate::chat::iso_time(now).replace(':', ".");
    [clean(owner), opening, when].into_iter().filter(|p| !p.is_empty()).collect::<Vec<_>>().join(" · ")
}

pub struct Clip {
    pub name: String,
    pub mime: &'static str,
    pub kind: &'static str,
    pub path: PathBuf,
}

fn joined(models_dir: &Path, parts: &[PathBuf], out: &Path) -> Option<PathBuf> {
    if parts.len() == 1 {
        return parts.first().cloned();
    }
    let ffmpeg = crate::talk::ffmpeg(models_dir)?;
    let list = out.with_extension("txt");
    let lines: String = parts.iter().map(|p| format!("file '{}'\n", p.to_string_lossy().replace('\'', "'\\''"))).collect();
    std::fs::write(&list, lines).ok()?;
    let done = std::process::Command::new(ffmpeg)
        .args(["-v", "error", "-nostdin", "-y", "-f", "concat", "-safe", "0", "-i"])
        .arg(&list)
        .args(["-c", "copy"])
        .arg(out)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status()
        .ok()?;
    let _ = std::fs::remove_file(&list);
    (done.success() && out.is_file()).then(|| out.to_path_buf())
}

pub fn clip<R: tauri::Runtime>(app: &tauri::AppHandle<R>, data: &std::sync::Arc<UserData>, message: &str, name: &str, voice: bool, face: bool) -> Option<Clip> {
    use tauri::Manager;
    if !voice && !face {
        return None;
    }
    let state = app.try_state::<crate::state::AppState>()?;
    let inner = state.clone_inner();
    let settings = crate::chat::load_settings(data).ok()?;
    if face {
        let status = crate::talk::status(app, &inner.models_dir);
        if status.ready && settings.talking_face.unwrap_or(status.recommended.unwrap_or(false)) {
            let run = inner.talk_run.load(std::sync::atomic::Ordering::SeqCst);
            if let Ok(talk) = crate::commands::chat::talk_reply(app, &inner, data, message, run) {
                let parts: Vec<PathBuf> = talk.parts.iter().map(|p| PathBuf::from(&p.path)).collect();
                let out = parts.first().and_then(|p| p.parent()).map(|d| d.join(format!("{message}.face.mp4")));
                if let Some(path) = out.and_then(|out| joined(&inner.models_dir, &parts, &out)) {
                    return Some(Clip { name: format!("{name}.mp4"), mime: "video/mp4", kind: "face", path });
                }
            }
        }
    }
    let speech = crate::commands::chat::speak_reply(app, &inner, data, message).ok()?;
    Some(Clip { name: format!("{name}.wav"), mime: "audio/wav", kind: "voice", path: PathBuf::from(speech.path) })
}

pub async fn stage(data: &std::sync::Arc<UserData>, session: &str, letter: &Letter) -> Vec<String> {
    let (data, session) = (std::sync::Arc::clone(data), session.to_string());
    let files: Vec<(FileHead, Vec<u8>)> = letter.head.files.iter().cloned().zip(letter.files.iter().cloned()).take(MAX_FILES).collect();
    crate::commands::off_worker(move || files.iter().filter_map(|(head, bytes)| crate::chat::attach(&data, &session, &head.name, &head.mime, bytes).ok().map(|a| a.id)).collect()).await.unwrap_or_default()
}

#[cfg(test)]
mod letter_tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn made_files_are_found_once_and_clip_names_are_safe_and_short() {
        let content = json!({ "blocks": [
            { "type": "tool", "name": "draw", "status": "done", "result": json!({ "drawing_id": "d1" }).to_string() },
            { "type": "tool", "name": "compose", "status": "done", "result": format!("{}\n{}", json!({ "song_id": "s1" }), json!({ "song_id": "s1" })) },
            { "type": "tool", "name": "draw", "status": "error", "result": json!({ "drawing_id": "d2" }).to_string() },
            { "type": "text", "text": "x" },
        ] });
        assert_eq!(made_in(&content), ["d1", "s1"]);
        assert!(made_in(&json!({})).is_empty());
        let name = clip_name("Deniz/Aksu", "Merhaba: bu çok uzun bir cevabın ilk kelimeleridir ve kırk sekiz karakterden fazladır...", 0);
        assert!(name.starts_with("Deniz Aksu · Merhaba  bu") || name.starts_with("Deniz Aksu · Merhaba bu"), "{name}");
        assert!(!name.contains('/') && !name.contains(':'), "{name}");
        assert_eq!(titled("Bütçe: 2026!.pdf", Path::new("x.pdf"), "doc"), "Bütçe 2026.pdf");
        assert_eq!(titled("???", Path::new("x"), "drawing"), "drawing");
    }

    mod integration {
        use super::*;
        use crate::collective::testkit;

        #[tokio::test(flavor = "multi_thread")]
        async fn a_piece_goes_into_the_letter_and_a_letter_file_lands_in_the_chat() {
            let p = testkit::profile("cards");
            let conn = p.data.conn().unwrap();
            let session = crate::chat::store::create_session(&conn, "s", 1).unwrap().id;
            let author = crate::agent::Author { source: crate::agent::Source::Chat, session: Some(session.clone()), speaker: None };
            let piece = artifacts::create(&conn, &author, &artifacts::NewArtifact { kind: "document", language: None, title: "Not", content: "# Başlık\nmetin" }, None, 1).unwrap();
            drop(conn);
            assert!(visible_to(&p.data, &crate::agent::Viewer::default(), &piece.id).unwrap());
            assert!(visible_to(&p.data, &crate::agent::Viewer::default(), "room:any").unwrap());
            assert!(visible_to(&p.data, &crate::agent::Viewer::default(), "nothing").unwrap());
            let mut letter = Letter::text("Ekte not var");
            let left = pack(&p.data, &session, &[piece.id.clone(), "missing".into()], &mut letter).unwrap();
            assert!(left.is_empty());
            assert_eq!(letter.head.files.len(), 1);
            assert!(letter.head.files[0].name.ends_with(".md") && letter.head.files[0].kind.as_deref() == Some("artifact"));
            let staged = stage(&p.data, &session, &letter).await;
            assert_eq!(staged.len(), 1, "the received file is attached in the chat");
            assert!(room_file(&p.data, &session, "../../etc/passwd").is_none());
        }
    }
}
