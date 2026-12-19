use tauri::ipc::Request;
use tauri::{AppHandle, State};

use super::common::{blocking, decoded_header, raw_body};
use crate::brain::{self, BrainStats};
use crate::error::{AppError, AppResult};
use crate::search::SearchStatus;
use crate::state::AppState;

#[crate::command]
pub async fn search_status(state: State<'_, AppState>) -> AppResult<SearchStatus> {
    Ok(state.search.status_for(crate::caller::profile().as_deref()))
}

#[crate::command]
pub async fn search_retry(state: State<'_, AppState>) -> AppResult<SearchStatus> {
    Ok({
    state.search.retry();
    state.search.status()
})
}

#[crate::command]
pub async fn brain_stats(state: State<'_, AppState>) -> AppResult<BrainStats> {
    let tenant = state.active_data()?;
    blocking(move || {
        let mut stats = brain::stats(&*tenant.conn()?)?;
        stats.body = stats.body && tenant.body_dir.join("model").join("body.glb").is_file();
        Ok(stats)
    })
    .await
}

#[crate::command]
pub async fn brain_card_save(app: AppHandle, request: Request<'_>) -> AppResult<Option<String>> {
    let bytes = raw_body(&request, || crate::t!("core.commands.brain.card_raw_body"))?;
    if !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Err(AppError::Validation(crate::t!("core.commands.brain.card_not_png")));
    }
    let name = decoded_header(&request, "x-name").filter(|n| !n.trim().is_empty() && !n.contains(['/', '\\'])).unwrap_or_else(|| "brain.png".into());
    let Some(path) = crate::commands::save_target(&app, name, Some(("PNG".into(), vec!["png"]))).await? else { return Ok(None) };
    blocking(move || {
        std::fs::write(&path, bytes)?;
        Ok(Some(path.to_string_lossy().into_owned()))
    })
    .await
}

fn vision_status_or_err(state: &AppState) -> AppResult<crate::vision::Status> {
    state.search.vision_status().ok_or_else(|| AppError::Internal(crate::t!("core.search.vision_paths_missing")))
}

#[crate::command]
pub async fn vision_status(state: State<'_, AppState>) -> AppResult<crate::vision::Status> {
    vision_status_or_err(&state)
}

#[crate::command]
pub async fn vision_install(state: State<'_, AppState>) -> AppResult<crate::vision::Status> {
    let search = state.search.clone();
    search.resume_vision();
    search.install_vision().await?;
    vision_status_or_err(&state)
}

#[cfg(test)]
mod tests {
    mod integration {
        use crate::testdir::{Ipc, Signed};
        use serde_json::json;

        #[test]
        fn the_brain_counts_what_the_profile_holds_and_nothing_of_another_profile() {
            let signed = Signed::new("brain");
            let data = signed.data();
            {
                let conn = data.conn().unwrap();
                crate::db::set_manual_text(&conn, "C01-001", "bir", 1, 1).unwrap();
                crate::db::set_manual_text(&conn, "C01-002", "iki", 1, 1).unwrap();
                crate::db::set_manual_text(&conn, "C02-001", "üç", 1, 1).unwrap();
                crate::memory::set_manual_text(&conn, crate::memory::Book::Memories, &"a".repeat(32), &crate::memory::resolve("1999", Some("1980-01-01")).unwrap(), "anı", 1, 1).unwrap();
                crate::people::create(&conn, &crate::people::PersonInput { name: "Ayşe".into(), relation: Some("kardeş".into()), ..Default::default() }, "manual", 1).unwrap();
                crate::people::create(&conn, &crate::people::PersonInput { name: "Rehberden".into(), ..Default::default() }, "vcard", 1).unwrap();
                crate::db::set_setting(&conn, "engram.last_export", "1234").unwrap();
            }
            let ipc = Ipc::new(&signed.state, tauri::generate_handler![super::super::brain_stats, super::super::search_status, super::super::search_retry, super::super::vision_status]);
            let stats = ipc.call("brain_stats", json!({})).unwrap();
            assert_eq!(stats["answered"], json!({ "C01": 2, "C02": 1 }));
            assert_eq!((stats["memories"].as_i64(), stats["people"].as_i64(), stats["lastExport"].as_i64()), (Some(1), Some(1), Some(1234)), "a bare contact is not someone the clone knows");
            assert_eq!((stats["voice"].as_bool(), stats["body"].as_bool()), (Some(false), Some(false)));
            let other = signed.another("Mert", "mertin-sifresi-1");
            signed.state.open_in_background(&other, "mertin-sifresi-1", 5).unwrap();
            assert_eq!(ipc.call_as(&other, "brain_stats", json!({})).unwrap()["answered"], json!({}));
            assert_eq!(ipc.call("search_status", json!({})).unwrap()["phase"].as_str(), Some("idle"));
            assert_eq!(ipc.call_as(&other, "search_status", json!({})).unwrap()["phase"].as_str(), Some("idle"));
            assert_eq!(ipc.call("search_retry", json!({})).unwrap()["phase"].as_str(), Some("idle"), "nothing to retry while idle");
            assert!(ipc.call("vision_status", json!({})).is_err(), "photo analysis is not set up in this test");
        }
    }
}
