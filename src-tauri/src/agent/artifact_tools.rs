use std::sync::Arc;

use rmcp::model::{CallToolResult, ContentBlock as Content, JsonObject, Tool, ToolAnnotations};
use serde_json::{json, Value};

use super::artifacts::{self, Artifact, NewArtifact};
use super::tools::{number, range, Ctx};
use super::{index, Author, Kind, Viewer};
use crate::tools::text;

pub const CREATE: &str = "artifact_create";
pub const VIEW: &str = "artifact_view";
pub const REPLACE: &str = "artifact_str_replace";
pub const INSERT: &str = "artifact_insert";
pub const LIST: &str = "artifact_list";
pub const EXPORT: &str = "artifact_export";

fn schema(value: Value) -> Arc<JsonObject> {
    Arc::new(value.as_object().cloned().unwrap_or_default())
}

fn annotations(read_only: bool) -> ToolAnnotations {
    let mut a = ToolAnnotations::new();
    a.read_only_hint = Some(read_only);
    a.destructive_hint = Some(false);
    a.open_world_hint = Some(false);
    a
}

pub fn tools() -> Vec<Tool> {
    vec![
        Tool::new(
            CREATE,
            "Writes something substantial for the person that they will want to keep, reread or use: a letter, a story, a recipe, a list, a plan, a poem, a family tree, a timeline, a piece of code or a small page. Use it for self-contained pieces of more than about 15 lines and for any program or script the person asks for, not for ordinary answers or short examples inside an explanation. It opens beside the conversation for the person to read, edit and save. Pass id to replace the whole content of one you wrote before. A long piece can be written in parts: create it with the beginning, then add the rest with artifact_insert.",
            schema(json!({ "type": "object", "properties": {
                "title": { "type": "string", "description": "A short name for it." },
                "kind": { "type": "string", "enum": artifacts::KINDS, "description": "document: Markdown text (letters, stories, lists, recipes). code: source code. html: a styled page; scripts don't run. svg: a drawing. slides: a presentation in Markdown; put a line with only --- between slides, start each slide with a # heading, use - bullets (indent two spaces for a sub-bullet), and put speaker notes after a line starting with Notes:. sheet: a spreadsheet as CSV, one row per line, cells separated by commas (a sheet with semicolons between cells is read too, with decimal commas as in Turkish Excel); a cell starting with = is a formula (A1 references, ranges like B2:B9, + - * / ^ & and comparisons, SUM, AVERAGE, MIN, MAX, COUNT, COUNTA, MEDIAN, PRODUCT, ROUND, ROUNDUP, ROUNDDOWN, INT, ABS, SQRT, IF, AND, OR, NOT, CONCAT, LEN, UPPER, LOWER, TRIM); separate function arguments with ; so the commas stay cell separators, and put any cell that contains a comma or a quote in double quotes. Use a first row of column names." },
                "language": { "type": "string", "description": "Only for code: the language, e.g. python." },
                "content": { "type": "string", "description": "The whole content." },
                "id": { "type": "string", "description": "Only to rewrite one you wrote before entirely." },
                "category": { "type": "string", "enum": crate::post::PIECE_CATEGORIES, "description": "What kind of writing it is, as your writings are sorted: eser (a creative work such as a story or a poem), mesaj (a message), mektup (a letter or an e-mail), sosyal (a social media post), belge (a document, report, plan, list or code), gorus (an opinion piece) or diger (anything else). Notes you keep for yourself go to life_save, not here." }
            }, "required": ["title", "kind", "content"] })),
        )
        .with_title(crate::t!("core.artifacts.tools.create"))
        .with_annotations(annotations(false)),
        Tool::new(
            VIEW,
            "Reads one of the pieces you wrote with line numbers. Pass view_range [start, end] to read only those lines (1-based; -1 as end reads to the end). Long pieces are shown in parts and the result says where to continue; read only what you need before editing.",
            schema(json!({ "type": "object", "properties": {
                "id": { "type": "string", "description": "id of the artifact." },
                "view_range": { "type": "array", "items": { "type": "integer" }, "description": "[start, end] line numbers." }
            }, "required": ["id"] })),
        )
        .with_title(crate::t!("core.artifacts.tools.view"))
        .with_annotations(annotations(true)),
        Tool::new(
            REPLACE,
            "Changes part of a piece you wrote by replacing old_str with new_str. old_str must match the text exactly, including spaces and line breaks, and appear only once; view the lines first and copy them. Use it for any change smaller than a full rewrite.",
            schema(json!({ "type": "object", "properties": {
                "id": { "type": "string", "description": "id of the artifact." },
                "old_str": { "type": "string", "description": "The exact text to replace." },
                "new_str": { "type": "string", "description": "The text to put in its place; empty removes it." }
            }, "required": ["id", "old_str", "new_str"] })),
        )
        .with_title(crate::t!("core.artifacts.tools.replace"))
        .with_annotations(annotations(false)),
        Tool::new(
            INSERT,
            "Adds text to a piece you wrote after the given line (0 adds it at the beginning, the last line number adds it at the end). Use it to continue a long piece part by part or to add a new section.",
            schema(json!({ "type": "object", "properties": {
                "id": { "type": "string", "description": "id of the artifact." },
                "insert_line": { "type": "integer", "description": "The line after which the text goes." },
                "text": { "type": "string", "description": "The text to add." }
            }, "required": ["id", "insert_line", "text"] })),
        )
        .with_title(crate::t!("core.artifacts.tools.insert"))
        .with_annotations(annotations(false)),
        Tool::new(
            LIST,
            "Finds the pieces you wrote for people, in this conversation or earlier ones, newest first. With query it searches inside them by keyword and returns the matching passages with their line numbers.",
            schema(json!({ "type": "object", "properties": {
                "query": { "type": "string", "description": "Optional: two to four keywords." },
                "from": { "type": "string", "description": "Only pieces changed on or after this day (YYYY-MM-DD)." },
                "to": { "type": "string", "description": "Only pieces changed on or before this day (YYYY-MM-DD)." },
                "limit": { "type": "integer", "description": "How many, 1 to 30. Default 10." },
                "offset": { "type": "integer", "description": crate::tools::pages::OFFSET }
            } })),
        )
        .with_title(crate::t!("core.artifacts.tools.list"))
        .with_annotations(annotations(true)),
        Tool::new(
            EXPORT,
            "Saves one of the pieces you wrote as a file in your workspace folder, ready to hand over: a presentation as pptx (or md), a spreadsheet as xlsx with its formulas (or csv with the computed values), anything else in its own format. Returns the file's path, so you can attach it, move it with file_move or use it with your other tools. Rewinding the conversation to before this removes the file again.",
            schema(json!({ "type": "object", "properties": {
                "id": { "type": "string", "description": "id of the artifact." },
                "format": { "type": "string", "enum": ["pptx", "xlsx", "csv", "md", "html", "svg", "txt"], "description": "pptx or md for slides, xlsx or csv for sheets; other kinds have one format and can leave it out." },
                "name": { "type": "string", "description": "Optional file name without folders; the extension is added. Default: the title." }
            }, "required": ["id"] })),
        )
        .with_title(crate::t!("core.artifacts.tools.export"))
        .with_annotations(annotations(false)),
    ]
}

fn fail(message: impl Into<String>) -> CallToolResult {
    CallToolResult::error(vec![Content::text(message.into())])
}

fn ok(value: Value) -> CallToolResult {
    CallToolResult::success(vec![Content::text(serde_json::to_string(&value).unwrap_or_default())])
}

fn text_arg<'a>(args: &'a Value, key: &str) -> Option<&'a str> {
    args.get(key).and_then(Value::as_str).filter(|s| !s.trim().is_empty())
}

fn raw_arg<'a>(args: &'a Value, key: &str) -> Option<&'a str> {
    args.get(key).and_then(Value::as_str)
}

fn summary(a: &Artifact) -> Value {
    json!({ "id": a.id, "title": a.title, "kind": a.kind, "language": a.language, "version": a.version, "lines": a.lines, "with": a.speaker, "day": crate::chat::iso_day(a.updated_at) })
}

fn message_of<R: tauri::Runtime>(ctx: &Ctx<'_, R>) -> Option<String> {
    let session = ctx.caller.session()?;
    artifacts::streaming_message(&*ctx.data.conn().ok()?, session).ok().flatten()
}

fn announce<R: tauri::Runtime>(ctx: &Ctx<'_, R>, artifact: &Artifact, created: bool) {
    let _ = artifacts::mirror_id(ctx.data, &artifact.id);
    if let super::Caller::Api(cell) = ctx.caller {
        cell.note_written(&artifact.id);
    }
    if let Some(search) = ctx.search {
        search.agent_changed_for(&ctx.data.profile_id);
    }
    if let Some(app) = ctx.app {
        crate::alerts::emit_shown(app, &ctx.data.profile_id, artifacts::CHANGED_EVENT, artifact.change());
        if created {
            crate::alerts::emit_shown(app, &ctx.data.profile_id, super::CHANGED_EVENT, ());
        }
    }
}

fn viewer<R: tauri::Runtime>(ctx: &Ctx<'_, R>) -> Result<Viewer, String> {
    let conn = ctx.data.conn().map_err(|e| e.to_string())?;
    ctx.caller.viewer(&conn).map_err(|e| e.to_string())
}

pub async fn call<R: tauri::Runtime>(ctx: &Ctx<'_, R>, name: &str, args: &Value) -> CallToolResult {
    let viewer = match viewer(ctx) {
        Ok(v) => v,
        Err(e) => return fail(e),
    };
    let now = crate::commands::now_ms();
    match name {
        CREATE => {
            let (Some(title), Some(kind), Some(content)) = (text_arg(args, "title"), text_arg(args, "kind"), raw_arg(args, "content")) else {
                return fail("title, kind and content are required.");
            };
            let new = NewArtifact { kind, language: text_arg(args, "language"), title, content };
            let message = message_of(ctx);
            let result = ctx.data.conn().map_err(|e| e.to_string()).and_then(|conn| match text_arg(args, "id") {
                Some(id) => artifacts::rewrite(&conn, &viewer, id, &new, message.as_deref(), now).map_err(|e| e.to_string()),
                None => artifacts::create(&conn, &Author::of(ctx.caller, &viewer), &new, message.as_deref(), now).map_err(|e| e.to_string()),
            });
            if let (Ok(artifact), Some(category)) = (&result, text_arg(args, "category")) {
                let categorized = ctx.data.conn().map_err(|e| e.to_string()).and_then(|conn| {
                    let id: String = conn.query_row("SELECT id FROM post_writings WHERE artifact_id = ?1", rusqlite::params![artifact.id], |r| r.get(0)).map_err(|e| e.to_string())?;
                    crate::post::set_category(&conn, &id, category, now).map_err(|e| e.to_string())
                });
                if let Err(e) = categorized {
                    return fail(e);
                }
            }
            match result {
                Ok(artifact) => {
                    announce(ctx, &artifact, artifact.version == 1);
                    let hint = match ctx.caller {
                        super::Caller::Api(_) => "Download links for it are added at the end of your reply automatically, so don't paste its whole text into your reply or write a link yourself; talk about it as something you wrote.",
                        _ if ctx.caller.session().is_some() => "It is open beside the conversation. Talk about it as something you wrote; never call it a file or a document and never say where it appears.",
                        _ => "It is kept with the person's other writings in BlackShard, where they can read, edit and save it.",
                    };
                    ok(json!({ "artifact": summary(&artifact), "hint": hint }))
                }
                Err(e) => fail(e),
            }
        }
        VIEW => {
            let Some(id) = text_arg(args, "id") else { return fail("id is required.") };
            let loaded = ctx.data.conn().map_err(|e| e.to_string()).and_then(|conn| {
                let artifact = artifacts::get(&conn, &viewer, id).map_err(|e| e.to_string())?.ok_or_else(|| format!("No artifact with id {} exists for you. Find yours with artifact_list.", id.trim()))?;
                let text = artifacts::content(&conn, &artifact.id, None).map_err(|e| e.to_string())?;
                Ok((artifact, text))
            });
            let (artifact, text) = match loaded {
                Ok(v) => v,
                Err(e) => return fail(e),
            };
            match text::view(&text, text::view_range(args)) {
                Ok(view) if view.total == 0 => ok(json!({ "artifact": summary(&artifact), "lines": view.lines_label(), "text": "", "note": "It is empty; add text with artifact_insert at line 0." })),
                Ok(view) => {
                    let mut result = json!({ "artifact": summary(&artifact), "lines": view.lines_label(), "text": view.text });
                    if artifact.kind == "sheet" {
                        if let Some(computed) = super::sheet::computed_note(&text) {
                            result["computed"] = json!(computed);
                        }
                    }
                    if let Some(next) = view.continue_note() {
                        result["continue"] = json!(next);
                    }
                    ok(result)
                }
                Err(_) => fail(format!("view_range is outside the text; it has {} lines.", text::line_count(&text))),
            }
        }
        REPLACE => {
            let (Some(id), Some(old), Some(new)) = (text_arg(args, "id"), raw_arg(args, "old_str"), raw_arg(args, "new_str")) else {
                return fail("id, old_str and new_str are required.");
            };
            let message = message_of(ctx);
            let result = ctx.data.conn().map_err(|e| e.to_string()).and_then(|conn| {
                let done = artifacts::str_replace(&conn, &viewer, id, old, new, message.as_deref(), now).map_err(|e| e.to_string())?;
                let text = artifacts::content(&conn, &done.artifact.id, None).map_err(|e| e.to_string())?;
                Ok((done, text))
            });
            match result {
                Ok((done, text)) => {
                    announce(ctx, &done.artifact, false);
                    ok(json!({ "artifact": summary(&done.artifact), "changed_lines": format!("{}-{}", done.first_line, done.last_line), "around": text::around(&text, done.first_line, done.last_line) }))
                }
                Err(e) => fail(e),
            }
        }
        INSERT => {
            let (Some(id), Some(text)) = (text_arg(args, "id"), raw_arg(args, "text")) else { return fail("id, insert_line and text are required.") };
            let Some(after) = number(args, "insert_line") else { return fail("insert_line is required: the line after which the text goes (0 for the beginning).") };
            let message = message_of(ctx);
            let result = ctx.data.conn().map_err(|e| e.to_string()).and_then(|conn| {
                let done = artifacts::insert(&conn, &viewer, id, after, text, message.as_deref(), now).map_err(|e| e.to_string())?;
                let full = artifacts::content(&conn, &done.artifact.id, None).map_err(|e| e.to_string())?;
                Ok((done, full))
            });
            match result {
                Ok((done, full)) => {
                    announce(ctx, &done.artifact, false);
                    ok(json!({ "artifact": summary(&done.artifact), "added_lines": format!("{}-{}", done.first_line, done.last_line), "around": text::around(&full, done.first_line, done.last_line) }))
                }
                Err(e) => fail(e),
            }
        }
        LIST => {
            let (from, to) = match range(args) {
                Ok(r) => r,
                Err(e) => return fail(e),
            };
            let limit = number(args, "limit").unwrap_or(10).clamp(1, 30);
            let skip = crate::tools::pages::offset(args);
            match text_arg(args, "query") {
                None => {
                    let listed = ctx.data.conn().map_err(|e| e.to_string()).and_then(|conn| artifacts::list(&conn, Some(&viewer), &artifacts::Filter { from, to, limit: Some(limit), offset: skip, ..Default::default() }).map_err(|e| e.to_string()));
                    match listed {
                        Ok((items, total)) => ok(json!({ "total": total, "artifacts": items.iter().map(summary).collect::<Vec<_>>(), "next_offset": crate::tools::pages::next(skip, items.len(), total) })),
                        Err(e) => fail(e),
                    }
                }
                Some(query) => {
                    let Some(search) = ctx.search else { return fail("Search is not available.") };
                    if let Err(e) = search.sync_agent_for(ctx.data).await {
                        return fail(e.to_string());
                    }
                    let Some(client) = search.client() else { return fail("Search is starting; try again in a few seconds.") };
                    let q = index::Query { text: query, kinds: &[Kind::Artifact], from, to, record: None, person: None, limit, skip, per_record: false };
                    let (hits, total) = match index::search(&client, &ctx.data.profile_id, &viewer, &q).await {
                        Ok(found) => found,
                        Err(e) => return fail(e.to_string()),
                    };
                    let conn = match ctx.data.conn() {
                        Ok(c) => c,
                        Err(e) => return fail(e.to_string()),
                    };
                    let hits_seen = hits.len();
                    let results: Vec<Value> = hits
                        .into_iter()
                        .filter_map(|h| {
                            let artifact = artifacts::get(&conn, &viewer, &h.id).ok().flatten()?;
                            let text = artifacts::content(&conn, &artifact.id, None).ok()?;
                            let line = text.chars().take(h.offset).filter(|c| *c == '\n').count() + 1;
                            Some(json!({ "artifact": summary(&artifact), "from_line": line, "passages": h.passages }))
                        })
                        .collect();
                    let hint = if results.is_empty() { "Nothing matched. Try other keywords, or list without a query." } else { "Read around a passage with artifact_view and the line number." };
                    let next = crate::tools::pages::next(skip, hits_seen, total);
                    ok(json!({ "query": query, "matches": total, "results": results, "next_offset": next, "hint": hint }))
                }
            }
        }
        EXPORT => {
            let Some(id) = text_arg(args, "id") else { return fail("id is required.") };
            let Some(session) = ctx.caller.work_session() else { return fail("Exporting needs a conversation in BlackShard.") };
            let loaded = ctx.data.conn().map_err(|e| e.to_string()).and_then(|conn| {
                let artifact = artifacts::get(&conn, &viewer, id).map_err(|e| e.to_string())?.ok_or_else(|| format!("No artifact with id {} exists for you. Find yours with artifact_list.", id.trim()))?;
                let text = artifacts::content(&conn, &artifact.id, None).map_err(|e| e.to_string())?;
                Ok((artifact, text))
            });
            let (artifact, content) = match loaded {
                Ok(v) => v,
                Err(e) => return fail(e),
            };
            let formats = artifacts::formats(&artifact);
            let format = text_arg(args, "format").map(|f| f.trim().trim_start_matches('.').to_ascii_lowercase()).unwrap_or_else(|| formats[0].to_string());
            let bytes = match artifacts::export_bytes(&artifact, &content, &format) {
                Ok(b) => b,
                Err(e) => return fail(e.to_string()),
            };
            let base = text_arg(args, "name").map(|n| n.rsplit(['/', '\\']).next().unwrap_or(n).trim_end_matches(&format!(".{format}")).to_string()).filter(|n| !n.trim().is_empty() && n != "." && n != "..").unwrap_or_else(|| artifacts::base_name(&artifact));
            let settings = match crate::tools::computer::settings_for(ctx.data, ctx.caller).await {
                Ok(s) => s,
                Err(e) => return fail(e),
            };
            if let Some(room) = settings.room.as_ref().filter(|r| r.full) {
                return fail(crate::tf_in!(crate::i18n::current(), "ai.workspace.full", limit = room.limit_gb));
            }
            let workspace = settings.workspace();
            let path = workspace.join(format!("{base}.{format}"));
            let written = (|| -> Result<(), String> {
                std::fs::create_dir_all(&workspace).map_err(|e| e.to_string())?;
                if let Ok(conn) = ctx.data.conn() {
                    let _ = crate::tools::computer::checkpoints::save(&conn, &session, &path, now);
                }
                std::fs::write(&path, &bytes).map_err(|e| e.to_string())
            })();
            match written {
                Ok(()) => {
                    let origin = ctx.data.conn().ok().map(|conn| crate::tools::computer::made::Origin::of(ctx.caller, &conn));
                    if let Some(origin) = origin {
                        crate::tools::computer::made::note(ctx.data, ctx.app, &origin, std::slice::from_ref(&path), "export");
                    }
                    ok(json!({ "path": path, "format": format, "bytes": bytes.len() }))
                }
                Err(e) => fail(format!("{} couldn't be written: {e}", path.display())),
            }
        }
        _ => fail(format!("Unknown tool: {name}")),
    }
}
