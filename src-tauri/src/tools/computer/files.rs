use std::io::Cursor;
use std::path::{Path, PathBuf};

use base64::Engine;
use rmcp::model::{CallToolResult, ContentBlock as Content, Tool};
use serde_json::{json, Value};

use super::{annotations, expand, fail, inside, ok, schema, Ctx, Mode, Settings};
use crate::tools::approval::Scope;
use crate::tools::text::{self, EditError};

pub const VIEW: &str = "file_view";
pub const CREATE: &str = "file_create";
pub const REPLACE: &str = "file_str_replace";
pub const INSERT: &str = "file_insert";
pub const MOVE: &str = "file_move";
pub const DELETE: &str = "file_delete";
pub const OPEN: &str = "file_open";
const LIST_DEPTH: usize = crate::rules::LOCAL.file_list_depth as usize;
const IMAGE_EDGE: u32 = crate::rules::LOCAL.image_edge_px as u32;
const IMAGE_EXTS: [&str; 7] = ["png", "jpg", "jpeg", "webp", "gif", "bmp", "tiff"];

pub fn tools() -> Vec<Tool> {
    let path = json!({ "type": "string", "description": "Path to the file. Relative paths start in your workspace folder; ~ is the home folder." });
    vec![
        Tool::new(
            VIEW,
            "Reads a file on the person's computer with line numbers, or lists a folder two levels deep. Pictures are shown to you as images, and PDFs, Word, Excel and other documents as their text. view_range [start, end] limits it to those lines (-1 as end reads to the end); long files come in parts, and the result names the lines that come next.",
            schema(json!({ "type": "object", "properties": { "path": path, "view_range": { "type": "array", "items": { "type": "integer" }, "description": "[start, end] line numbers, 1-based." } }, "required": ["path"] })),
        )
        .with_title(crate::t!("core.computer.tools.file_view"))
        .with_annotations(annotations(true, false)),
        Tool::new(
            CREATE,
            "Writes a text file with the given content, replacing it if it exists and creating missing folders. Use it for new files or to rewrite a file entirely; change part of a file with file_str_replace.",
            schema(json!({ "type": "object", "properties": { "path": path, "file_text": { "type": "string", "description": "The whole content." } }, "required": ["path", "file_text"] })),
        )
        .with_title(crate::t!("core.computer.tools.file_create"))
        .with_annotations(annotations(false, true)),
        Tool::new(
            REPLACE,
            "Changes part of a text file by replacing old_str with new_str. old_str matches only the file's exact text, including spaces and line breaks, and only when it appears once; file_view shows the lines as they are.",
            schema(json!({ "type": "object", "properties": { "path": path, "old_str": { "type": "string", "description": "The exact text to replace." }, "new_str": { "type": "string", "description": "The text to put in its place; empty removes it." } }, "required": ["path", "old_str", "new_str"] })),
        )
        .with_title(crate::t!("core.computer.tools.file_str_replace"))
        .with_annotations(annotations(false, true)),
        Tool::new(
            INSERT,
            "Adds text to a text file after the given line (0 adds it at the beginning, the last line number at the end).",
            schema(json!({ "type": "object", "properties": { "path": path, "insert_line": { "type": "integer", "description": "The line after which the text goes." }, "new_str": { "type": "string", "description": "The text to add." } }, "required": ["path", "insert_line", "new_str"] })),
        )
        .with_title(crate::t!("core.computer.tools.file_insert"))
        .with_annotations(annotations(false, true)),
        Tool::new(
            MOVE,
            "Moves or renames a file or a whole folder on the person's computer. new_path is the full new path, including the name; missing folders are created, and it never overwrites something that is already there. Rewinding this conversation to before this message moves it back.",
            schema(json!({ "type": "object", "properties": { "path": path.clone(), "new_path": { "type": "string", "description": "Where it goes, including its name. Relative paths start in your workspace folder." } }, "required": ["path", "new_path"] })),
        )
        .with_title(crate::t!("core.computer.tools.file_move"))
        .with_annotations(annotations(false, true)),
        Tool::new(
            DELETE,
            "Deletes a file or a whole folder on the person's computer. It is kept aside, so rewinding this conversation to before this message brings it back exactly as it was; once the conversation moves past that point for good, it is gone. Prefer this to rm or del in shell_run, which can't be undone.",
            schema(json!({ "type": "object", "properties": { "path": path } , "required": ["path"] })),
        )
        .with_title(crate::t!("core.computer.tools.file_delete"))
        .with_annotations(annotations(false, true)),
        Tool::new(
            OPEN,
            "Opens a file or folder on the person's computer in the app their system uses for it, so they can see it themselves: a PDF in its viewer, a web page in their browser, a folder in the file manager. The sandboxed shell can't open apps; use this instead of open, start or xdg-open. Unless the person gave full access, they are asked first.",
            schema(json!({ "type": "object", "properties": { "path": path.clone() }, "required": ["path"] })),
        )
        .with_title(crate::t!("core.computer.tools.file_open"))
        .with_annotations(annotations(false, false)),
    ]
}

fn extension(path: &Path) -> String {
    path.extension().map(|e| e.to_string_lossy().to_ascii_lowercase()).unwrap_or_default()
}

fn listing(root: &Path) -> String {
    fn walk(dir: &Path, depth: usize, prefix: &str, out: &mut Vec<String>) {
        let Ok(read) = std::fs::read_dir(dir) else { return };
        let mut entries: Vec<_> = read.flatten().filter(|e| !e.file_name().to_string_lossy().starts_with('.')).collect();
        entries.sort_by_key(|e| e.file_name());
        for entry in entries {
            let name = entry.file_name().to_string_lossy().into_owned();
            let is_dir = entry.file_type().map(|t| t.is_dir()).unwrap_or(false);
            if is_dir {
                out.push(format!("{prefix}{name}/"));
                if depth < LIST_DEPTH {
                    walk(&entry.path(), depth + 1, &format!("{prefix}  "), out);
                }
            } else {
                let size = entry.metadata().map(|m| m.len()).unwrap_or(0);
                out.push(format!("{prefix}{name} ({size} bytes)"));
            }
        }
    }
    let mut out = Vec::new();
    walk(root, 1, "", &mut out);
    if out.is_empty() {
        "(empty folder)".into()
    } else {
        out.join("\n")
    }
}

fn image(path: &Path) -> Result<CallToolResult, String> {
    let picture = image::open(path).map_err(|e| format!("This picture can't be read: {e}"))?;
    let (width, height) = (picture.width(), picture.height());
    let fitted = if width.max(height) > IMAGE_EDGE { picture.resize(IMAGE_EDGE, IMAGE_EDGE, image::imageops::FilterType::Triangle) } else { picture };
    let mut bytes = Vec::new();
    fitted.to_rgb8().write_to(&mut Cursor::new(&mut bytes), image::ImageFormat::Jpeg).map_err(|e| e.to_string())?;
    let meta = json!({ "path": path, "kind": "image", "width": width, "height": height });
    Ok(CallToolResult::success(vec![Content::text(meta.to_string()), Content::image(base64::engine::general_purpose::STANDARD.encode(bytes), "image/jpeg")]))
}

#[derive(Debug, Clone, Copy, Default)]
struct Format {
    crlf: bool,
    bom: bool,
    utf8: bool,
}

enum Body {
    Text { text: String, format: Format },
    Document(String),
    Binary(u64),
}

async fn off_worker<T: Send + 'static>(work: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    crate::commands::off_worker(work).await.map_err(|e| e.to_string()).and_then(|done| done)
}

fn read_body(path: &Path) -> Result<Body, String> {
    let bytes = std::fs::read(path).map_err(|e| format!("{} can't be read: {e}", path.display()))?;
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let looks_binary = bytes.iter().take(crate::rules::LOCAL.binary_sniff_bytes as usize).any(|b| *b == 0);
    if !looks_binary {
        if let Ok(text) = crate::extract::decode_text(&bytes) {
            let bom = bytes.starts_with(&[0xEF, 0xBB, 0xBF]);
            let format = Format { crlf: bytes.windows(2).any(|w| w == b"\r\n"), bom, utf8: std::str::from_utf8(if bom { &bytes[3..] } else { &bytes }).is_ok() };
            return Ok(Body::Text { text, format });
        }
    }
    match crate::extract::extract(&name, &bytes) {
        Ok(found) if !found.text.trim().is_empty() => Ok(Body::Document(found.text)),
        _ => Ok(Body::Binary(bytes.len() as u64)),
    }
}

fn write(path: &Path, text: &str, format: Format) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("The folder can't be created: {e}"))?;
    }
    let lines = if format.crlf { text.replace("\r\n", "\n").replace('\n', "\r\n") } else { text.to_string() };
    let body = if format.bom { format!("\u{feff}{lines}") } else { lines };
    let temp = path.with_file_name(format!(".{}.blackshard-{}", path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(), crate::chat::store::new_id()));
    std::fs::write(&temp, body).map_err(|e| format!("{} can't be written: {e}", path.display()))?;
    std::fs::rename(&temp, path).map_err(|e| {
        let _ = std::fs::remove_file(&temp);
        format!("{} can't be written: {e}", path.display())
    })
}

fn edit_message(e: EditError, path: &Path) -> String {
    match e {
        EditError::Empty => "old_str is empty; file_insert adds text without replacing any.".into(),
        EditError::NotFound => format!("old_str was not found in {}. It matches only the file's exact text, including spaces and line breaks; file_view shows the lines as they are.", path.display()),
        EditError::Ambiguous { count, lines } => format!("old_str appears {count} times (starting on lines {}). Include more surrounding text so it matches only one place.", lines.iter().map(usize::to_string).collect::<Vec<_>>().join(", ")),
        EditError::PastEnd { total } | EditError::OutOfRange { total } => format!("That line is past the end; {} has {total} lines.", path.display()),
    }
}

fn in_room(settings: &Settings, path: &Path, writing: bool) -> Option<Result<(), String>> {
    let room = settings.room.as_ref()?;
    if !inside(&room.work, path) {
        return Some(Err(crate::tf_in!(crate::i18n::current(), "ai.workspace.outside", folder = room.work.display())));
    }
    if writing && room.full {
        return Some(Err(crate::tf_in!(crate::i18n::current(), "ai.workspace.full", limit = room.limit_gb)));
    }
    Some(Ok(()))
}

fn own_data(real: &Path, workspace: &Path, own: &Path) -> bool {
    real.starts_with(own) && !real.starts_with(workspace)
}

async fn allow_write<R: tauri::Runtime>(ctx: &Ctx<'_, R>, settings: &Settings, tool: &str, path: &Path) -> Result<(), String> {
    if let Some(verdict) = in_room(settings, path, true) {
        return verdict;
    }
    let real = super::real_path(path);
    if own_data(&real, &super::real_path(&settings.workspace()), &super::real_path(&ctx.data.profile_dir)) {
        return Err(format!("{} holds your own stored data; file tools can't write there.", real.display()));
    }
    let needs = match settings.mode {
        Mode::Full => false,
        Mode::Workspace => !inside(&settings.workspace(), path),
        Mode::Ask => true,
    };
    if needs {
        ctx.permit(Scope::Write, tool, &real.to_string_lossy(), None).await?;
    }
    Ok(())
}

async fn allow_read<R: tauri::Runtime>(ctx: &Ctx<'_, R>, settings: &Settings, path: &Path) -> Result<(), String> {
    if let Some(verdict) = in_room(settings, path, false) {
        return verdict;
    }
    if settings.mode == Mode::Ask && !inside(&settings.workspace(), path) {
        ctx.permit(Scope::Read, VIEW, &super::real_path(path).to_string_lossy(), None).await?;
    }
    Ok(())
}

fn editable(path: &Path) -> Result<(String, Format), String> {
    if path.is_dir() {
        return Err(format!("{} is a folder.", path.display()));
    }
    if !path.exists() {
        return Err(format!("{} doesn't exist. Create it with file_create.", path.display()));
    }
    match read_body(path)? {
        Body::Text { format, .. } if !format.utf8 => Err(format!("{} uses an older text encoding, so editing it in place could damage its letters. Use shell_run with iconv, or rewrite it as UTF-8 with file_create if the person agrees.", path.display())),
        Body::Text { text, format } => Ok((text, format)),
        Body::Document(_) | Body::Binary(_) => Err(format!("{} is not a plain text file, so it can't be edited in place. Use shell_run with a program that understands its format.", path.display())),
    }
}

fn remember<R: tauri::Runtime>(ctx: &Ctx<'_, R>, path: &Path) {
    if let (Some(session), Ok(conn)) = (ctx.session(), ctx.data.conn()) {
        let _ = super::checkpoints::save(&conn, &session, path, crate::commands::now_ms());
    }
}

fn forbidden(real: &Path, workspace: &Path, own: &Path, home: Option<&Path>) -> Option<String> {
    if real.parent().is_none() || home == Some(real) || real == workspace {
        return Some(format!("{} is too fundamental to move or delete with this tool.", real.display()));
    }
    if own.starts_with(real) || (real.starts_with(own) && !real.starts_with(workspace)) {
        return Some(format!("{} holds your own stored data; it can't be moved or deleted with file tools, and nothing can be moved into it.", real.display()));
    }
    None
}

fn guarded<R: tauri::Runtime>(ctx: &Ctx<'_, R>, settings: &Settings, path: &Path, must_exist: bool) -> Result<PathBuf, String> {
    let real = super::real_path(path);
    let workspace = super::real_path(&settings.workspace());
    let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from).map(|h| super::real_path(&h));
    if let Some(reason) = forbidden(&real, &workspace, &super::real_path(&ctx.data.profile_dir), home.as_deref()) {
        return Err(reason);
    }
    if must_exist && !real.exists() {
        return Err(format!("{} doesn't exist.", path.display()));
    }
    Ok(real)
}

async fn relocate_tracked<R: tauri::Runtime>(ctx: &Ctx<'_, R>, from: &Path, to: &Path) -> Result<(), String> {
    let Some(session) = ctx.session() else { return Err("Moving and deleting files needs a conversation in the app.".into()) };
    let (from, to) = (from.to_path_buf(), to.to_path_buf());
    let moved = tauri::async_runtime::spawn_blocking({
        let (from, to) = (from.clone(), to.clone());
        move || super::checkpoints::relocate(&from, &to)
    })
    .await
    .map_err(|e| e.to_string())?;
    moved.map_err(|e| format!("{} couldn't be moved: {e}", from.display()))?;
    if let Ok(conn) = ctx.data.conn() {
        let _ = super::checkpoints::moved(&conn, &session, &from, &to, crate::commands::now_ms());
    }
    Ok(())
}

pub async fn call<R: tauri::Runtime>(ctx: &Ctx<'_, R>, settings: &Settings, name: &str, args: &Value) -> CallToolResult {
    let Some(raw) = args.get("path").and_then(Value::as_str).filter(|p| !p.trim().is_empty()) else { return fail("path is required.") };
    let path: PathBuf = expand(raw, &settings.workspace());
    if let Some(Err(e)) = in_room(settings, &path, false) {
        return fail(e);
    }
    match name {
        OPEN => {
            if settings.room.is_some() {
                return fail("Opening files in the person's apps is never available here.");
            }
            if !path.exists() {
                return fail(format!("{} doesn't exist.", path.display()));
            }
            if settings.mode != Mode::Full {
                if let Err(e) = ctx.permit(Scope::Open, OPEN, &path.to_string_lossy(), None).await {
                    return fail(e);
                }
            }
            let Some(app) = ctx.app else { return fail("Files can only be opened while BlackShard is open.") };
            use tauri_plugin_opener::OpenerExt;
            match app.opener().open_path(path.to_string_lossy(), None::<&str>) {
                Ok(()) => ok(json!({ "opened": path, "kind": if path.is_dir() { "folder" } else { "file" } })),
                Err(e) => fail(format!("{} couldn't be opened: {e}", path.display())),
            }
        }
        MOVE => {
            let Some(raw_to) = args.get("new_path").and_then(Value::as_str).filter(|p| !p.trim().is_empty()) else { return fail("new_path is required: the full new path, including the name.") };
            if let Some(Err(e)) = in_room(settings, &expand(raw_to, &settings.workspace()), false) {
                return fail(e);
            }
            let (from, to) = match (guarded(ctx, settings, &path, true), guarded(ctx, settings, &expand(raw_to, &settings.workspace()), false)) {
                (Ok(a), Ok(b)) => (a, b),
                (Err(e), _) | (_, Err(e)) => return fail(e),
            };
            if to.exists() {
                return fail(format!("{} already exists; choose another name or delete it first.", to.display()));
            }
            if to.starts_with(&from) {
                return fail("A folder can't be moved inside itself.");
            }
            for target in [&from, &to] {
                if let Err(e) = allow_write(ctx, settings, MOVE, target).await {
                    return fail(e);
                }
            }
            match relocate_tracked(ctx, &from, &to).await {
                Ok(()) => {
                    if let Ok(conn) = ctx.data.conn() {
                        let _ = super::made::moved(&conn, &from, &to, crate::commands::now_ms());
                    }
                    if let Some(app) = ctx.app {
                        
                        crate::alerts::emit_for(app, &ctx.data.profile_id, super::made::CHANGED_EVENT, ());
                    }
                    ok(json!({ "moved": from, "to": to, "kind": if to.is_dir() { "folder" } else { "file" } }))
                }
                Err(e) => fail(e),
            }
        }
        DELETE => {
            let target = match guarded(ctx, settings, &path, true) {
                Ok(p) => p,
                Err(e) => return fail(e),
            };
            if let Err(e) = allow_write(ctx, settings, DELETE, &target).await {
                return fail(e);
            }
            let name = target.file_name().map(|n| n.to_os_string()).unwrap_or_default();
            let held = super::checkpoints::held_dir(ctx.data).join(crate::chat::store::new_id()).join(name);
            let kind = if target.is_dir() { "folder" } else { "file" };
            match relocate_tracked(ctx, &target, &held).await {
                Ok(()) => ok(json!({ "deleted": target, "kind": kind, "note": "Kept aside: rewinding this conversation to before this message brings it back." })),
                Err(e) => fail(e),
            }
        }
        VIEW => {
            if let Err(e) = allow_read(ctx, settings, &path).await {
                return fail(e);
            }
            if path.is_dir() {
                return ok(json!({ "path": path, "kind": "folder", "entries": listing(&path) }));
            }
            if !path.exists() {
                return fail(format!("{} doesn't exist.", path.display()));
            }
            if IMAGE_EXTS.contains(&extension(&path).as_str()) {
                return image(&path).unwrap_or_else(fail);
            }
            let body = match off_worker({
                let path = path.clone();
                move || read_body(&path)
            })
            .await
            {
                Ok(b) => b,
                Err(e) => return fail(e),
            };
            let (content, kind) = match body {
                Body::Text { text, .. } => (text, "text"),
                Body::Document(text) => (text, "document"),
                Body::Binary(size) => return ok(json!({ "path": path, "kind": "binary", "bytes": size, "note": "This file is not text. Inspect or convert it with shell_run." })),
            };
            match text::view(&content, text::view_range(args)) {
                Ok(view) => {
                    let mut result = json!({ "path": path, "kind": kind, "lines": view.lines_label(), "text": view.text });
                    if kind == "document" {
                        result["note"] = json!("This is the text taken out of the document; it can't be edited in place.");
                    }
                    if let Some(next) = view.continue_note() {
                        result["continue"] = json!(next);
                    }
                    ok(result)
                }
                Err(_) => fail(format!("view_range is outside the file; it has {} lines.", text::line_count(&content))),
            }
        }
        CREATE => {
            let Some(content) = args.get("file_text").and_then(Value::as_str) else { return fail("file_text is required.") };
            if path.is_dir() {
                return fail(format!("{} is a folder.", path.display()));
            }
            if let Err(e) = allow_write(ctx, settings, CREATE, &path).await {
                return fail(e);
            }
            let existed = path.exists();
            remember(ctx, &path);
            let format = match off_worker({
                let path = path.clone();
                move || read_body(&path)
            })
            .await
            {
                Ok(Body::Text { format, .. }) if existed => Format { utf8: true, ..format },
                _ => Format { utf8: true, ..Format::default() },
            };
            match write(&path, content, format) {
                Ok(()) => {
                    if !existed && inside(&settings.workspace(), &path) {
                        ctx.made(std::slice::from_ref(&path), "file");
                    } else {
                        ctx.edited(&path);
                    }
                    ok(json!({ "path": path, "created": !existed, "lines": text::line_count(content) }))
                }
                Err(e) => fail(e),
            }
        }
        REPLACE | INSERT => {
            let asked_first = settings.room.is_none() && settings.mode == Mode::Ask && !inside(&settings.workspace(), &path);
            if asked_first {
                if let Err(e) = allow_write(ctx, settings, name, &path).await {
                    return fail(e);
                }
            }
            let (current, format) = match off_worker({
                let path = path.clone();
                move || editable(&path)
            })
            .await
            {
                Ok(v) => v,
                Err(e) => return fail(e),
            };
            let done = if name == REPLACE {
                let (Some(old), Some(new)) = (args.get("old_str").and_then(Value::as_str), args.get("new_str").and_then(Value::as_str)) else { return fail("old_str and new_str are required.") };
                text::replace(&current, old, new)
            } else {
                let Some(after) = crate::agent::tools::number(args, "insert_line") else { return fail("insert_line is required: the line after which the text goes (0 for the beginning).") };
                let Some(new) = args.get("new_str").and_then(Value::as_str) else { return fail("new_str is required.") };
                text::insert(&current, after, new)
            };
            let done = match done {
                Ok(d) => d,
                Err(e) => return fail(edit_message(e, &path)),
            };
            if !asked_first {
                if let Err(e) = allow_write(ctx, settings, name, &path).await {
                    return fail(e);
                }
            }
            remember(ctx, &path);
            match write(&path, &done.text, format) {
                Ok(()) => {
                    ctx.edited(&path);
                    ok(json!({ "path": path, "changed_lines": format!("{}-{}", done.first_line, done.last_line), "around": text::around(&done.text, done.first_line, done.last_line) }))
                }
                Err(e) => fail(e),
            }
        }
        _ => fail(format!("Unknown tool: {name}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_home_folder_the_workspace_and_the_clones_own_data_are_never_moved_or_deleted() {
        let (workspace, own, home) = (Path::new("/u/me/data/users/p/chat/turns"), Path::new("/u/me/data/users/p"), Path::new("/u/me"));
        let blocked = |p: &str| forbidden(Path::new(p), workspace, own, Some(home)).is_some();
        assert!(blocked("/") && blocked("/u/me") && blocked("/u/me/data/users/p/chat/turns"));
        assert!(blocked("/u/me/data") && blocked("/u/me/data/users/p/data.db") && blocked("/u/me/data/users/p/chat/memory/x.txt"));
        assert!(!blocked("/u/me/data/users/p/chat/turns/rapor.md") && !blocked("/u/me/Desktop/eski"), "work files and the person's own files are fine");
    }

    mod integration {
        use super::*;

        #[test]
        fn files_keep_their_line_endings_and_folders_list_two_levels() {
            let root = std::env::temp_dir().join(format!("bs-files-{}", std::process::id()));
            std::fs::create_dir_all(root.join("a/b/c")).unwrap();
            std::fs::write(root.join("a/b/c/derin.txt"), "x").unwrap();
            std::fs::write(root.join("a/not.txt"), "x").unwrap();
            let list = listing(&root);
            assert!(list.contains("a/") && list.contains("not.txt") && list.contains("b/") && !list.contains("derin.txt"), "{list}");
            let windows = root.join("win.txt");
            std::fs::write(&windows, "bir\r\niki\r\n").unwrap();
            let (text_body, format) = editable(&windows).unwrap();
            assert!(format.crlf && text_body == "bir\niki\n");
            let done = text::replace(&text_body, "iki", "üç").unwrap();
            write(&windows, &done.text, format).unwrap();
            assert_eq!(std::fs::read_to_string(&windows).unwrap(), "bir\r\nüç\r\n");
            let legacy = root.join("eski.txt");
            std::fs::write(&legacy, [b'g', 0xFC, b'z', b'e', b'l']).unwrap();
            assert!(editable(&legacy).unwrap_err().contains("encoding"), "a non-UTF-8 file is not silently re-encoded");
            let _ = std::fs::remove_dir_all(&root);
        }
    }
}
