use tauri::{ipc::Request, State};

use super::common::{blocking, decoded_header, new_id, now_ms, poking, raw_body, remove_files_in, validate_id};
use crate::db;
use crate::error::{AppError, AppResult};
use crate::extract;
use crate::state::AppState;
use crate::writing::{self, WritingDto, WritingInput};

fn validate_writing_id(id: &str) -> AppResult<()> {
    validate_id(id, || crate::t!("core.commands.writing.invalid_id"))
}

#[crate::command]
pub async fn list_writings(state: State<'_, AppState>) -> AppResult<Vec<WritingDto>> {
    let tenant = state.active_data()?;
    blocking(move || {
        let conn = tenant.conn()?;
        Ok(writing::list(&conn)?.into_iter().map(WritingDto::from).collect())
    })
    .await
}

#[crate::command]
pub async fn create_writing(state: State<'_, AppState>, input: WritingInput) -> AppResult<WritingDto> {
    poking(&state, async {
        let tenant = state.active_data()?;
        let birth = state.active_birth_date()?;
        let data = writing::clean(input, birth.as_deref())?;
        blocking(move || {
            let conn = tenant.conn()?;
            Ok(WritingDto::from(writing::insert(&conn, &new_id(), &data, now_ms())?))
        })
        .await
    })
    .await
}

#[crate::command]
pub async fn update_writing(state: State<'_, AppState>, id: String, input: WritingInput) -> AppResult<WritingDto> {
    poking(&state, async {
        let tenant = state.active_data()?;
        validate_writing_id(&id)?;
        let birth = state.active_birth_date()?;
        let data = writing::clean(input, birth.as_deref())?;
        blocking(move || {
            let conn = tenant.conn()?;
            Ok(WritingDto::from(writing::update(&conn, &id, &data, now_ms())?))
        })
        .await
    })
    .await
}

#[crate::command]
pub async fn delete_writing(state: State<'_, AppState>, id: String) -> AppResult<()> {
    poking(&state, async {
        let tenant = state.active_data()?;
        validate_writing_id(&id)?;
        blocking(move || {
            let (photos, media) = {
                let conn = tenant.conn()?;
                db::atomically(&conn, || {
                    let photos = db::delete_photos_for_owner(&conn, "writing", &id)?;
                    let media = db::delete_media_for_owner(&conn, "writing", &id)?;
                    writing::delete(&conn, &id)?;
                    Ok((photos, media))
                })?
            };
            remove_files_in(&tenant.photos_dir, photos);
            crate::media::remove_files(&tenant, media);
            Ok(())
        })
        .await
    })
    .await
}

#[crate::command]
pub async fn import_formats() -> Vec<extract::FormatGroup> {
    extract::supported_formats()
}

#[crate::command]
pub async fn extract_file(request: Request<'_>) -> AppResult<extract::Extracted> {
    let file_name = decoded_header(&request, "x-file-name").ok_or_else(|| AppError::Validation(crate::t!("core.commands.file.missing_name")))?;
    let bytes = raw_body(&request, || crate::t!("core.commands.file.raw_body"))?;
    if bytes.len() > extract::MAX_IMPORT_BYTES {
        return Err(AppError::Validation(crate::t!("core.commands.file.too_large")));
    }
    blocking(move || extract::extract(&file_name, &bytes)).await
}

#[cfg(test)]
mod tests {
    mod integration {
        use crate::testdir::{png, Ipc, Signed};
        use serde_json::json;

        fn ipc(signed: &Signed) -> Ipc {
            use super::super::*;
            Ipc::new(&signed.state, tauri::generate_handler![list_writings, create_writing, update_writing, delete_writing, import_formats, extract_file, crate::commands::photos::save_photo])
        }

        #[test]
        fn a_writing_is_cleaned_dated_linked_updated_and_deleted_with_its_photos() {
            let signed = Signed::new("writings");
            let ipc = ipc(&signed);
            let made = ipc
                .call(
                    "create_writing",
                    json!({ "input": { "category": "mektup", "title": "  Sevgili   annem ", "platform": "", "writtenOn": "1999", "body": "  Uzun bir mektup.  ", "links": ["https://ornek.com/a", "https://ornek.com/a", " "] } }),
                )
                .unwrap();
            assert_eq!((made["title"].as_str(), made["platform"].as_str(), made["writtenOn"].as_str(), made["body"].as_str(), made["wordCount"].as_i64()), (Some("Sevgili annem"), None, Some("1999"), Some("Uzun bir mektup."), Some(3)));
            assert_eq!(made["links"], json!(["https://ornek.com/a"]), "duplicate and blank links are dropped");
            let id = made["id"].as_str().unwrap().to_string();
            let photo = ipc.raw("save_photo", png(8, 8), &[("x-owner-kind", "writing"), ("x-owner-key", &id)]).unwrap();
            let code = ipc.call("update_writing", json!({ "id": id, "input": { "category": "eser", "body": "\n\n    fn main() {}\n\n", "sourceKind": "code", "sourceName": "main.rs", "writtenOn": "2001-02-03" } })).unwrap();
            assert_eq!(code["body"].as_str(), Some("    fn main() {}"), "code keeps its indentation");
            assert!(code["links"].as_array().unwrap().is_empty());
            assert!(ipc.call("update_writing", json!({ "id": "f".repeat(32), "input": { "category": "not", "body": "x" } })).is_err());
            ipc.call("create_writing", json!({ "input": { "category": "not", "body": "ikinci" } })).unwrap();
            let listed = ipc.call("list_writings", json!({})).unwrap();
            assert_eq!(listed.as_array().unwrap().len(), 2);
            ipc.call("delete_writing", json!({ "id": id })).unwrap();
            assert!(!std::path::Path::new(photo["path"].as_str().unwrap()).exists(), "a writing's photos go with it");
            assert_eq!(ipc.call("list_writings", json!({})).unwrap().as_array().unwrap().len(), 1);
        }

        #[test]
        fn bad_writings_are_refused_with_a_reason() {
            let signed = Signed::new("writings-bad");
            let ipc = ipc(&signed);
            let refused = |input: serde_json::Value| ipc.call("create_writing", json!({ "input": input })).is_err();
            assert!(refused(json!({ "category": "roman", "body": "x" })), "unknown category");
            assert!(refused(json!({ "category": "not", "body": "   " })), "empty body");
            assert!(refused(json!({ "category": "not", "body": "x", "sourceKind": "exe" })));
            assert!(refused(json!({ "category": "not", "body": "x", "writtenOn": "1979" })), "a year before the birth year");
            assert!(refused(json!({ "category": "not", "body": "x", "writtenOn": "1979-12-31" })), "a day before the birth");
            assert!(refused(json!({ "category": "not", "body": "x", "writtenOn": "2999" })));
            assert!(refused(json!({ "category": "not", "body": "x", "writtenOn": "2999-01-01" })));
            assert!(refused(json!({ "category": "not", "body": "x", "writtenOn": "1999-13-01" })));
            assert!(refused(json!({ "category": "not", "body": "x", "title": "t".repeat(crate::writing::MAX_TITLE_CHARS + 1) })));
            for link in ["javascript:alert(1)", "ftp://ornek.com", "https://a b.com", "https://x", "ornek.com"] {
                assert!(refused(json!({ "category": "not", "body": "x", "links": [link] })), "{link}");
            }
            let many: Vec<String> = (0..=crate::writing::MAX_LINKS).map(|i| format!("https://ornek.com/{i}")).collect();
            assert!(refused(json!({ "category": "not", "body": "x", "links": many })));
            assert!(ipc.call("delete_writing", json!({ "id": "../x" })).is_err());
            assert!(ipc.call("list_writings", json!({})).unwrap().as_array().unwrap().is_empty());
        }

        #[test]
        fn a_text_file_is_extracted_and_an_unknown_one_is_refused() {
            let signed = Signed::new("writings-extract");
            let ipc = ipc(&signed);
            assert!(!ipc.call("import_formats", json!({})).unwrap().as_array().unwrap().is_empty());
            let got = ipc.raw("extract_file", "Merhaba dünya\n".as_bytes().to_vec(), &[("x-file-name", "not%C4%B1m.txt")]).unwrap();
            assert_eq!((got["text"].as_str().map(str::trim), got["fileName"].as_str()), (Some("Merhaba dünya"), Some("notım.txt")));
            assert!(ipc.raw("extract_file", b"x".to_vec(), &[]).is_err(), "a file name is required");
            assert!(ipc.raw("extract_file", b"MZ\x90\x00".to_vec(), &[("x-file-name", "program.exe")]).is_err());
            assert!(ipc.raw("extract_file", Vec::new(), &[("x-file-name", "bos.txt")]).is_err());
            assert!(ipc.call("extract_file", json!({})).is_err(), "the file must come as raw bytes");
        }
    }
}
