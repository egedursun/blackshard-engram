use std::sync::atomic::Ordering;
use std::sync::Arc;

use serde::Serialize;
use serde_json::Value;
use tauri::{ipc::Request, AppHandle, State};

use super::common::{blocking, header, raw_body, Busy};
use crate::dna::{self, store};
use crate::error::{AppError, AppResult};
use crate::state::AppState;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DnaFiles {
    pub files: Vec<store::FileRow>,
    pub analyzing: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DnaSection {
    pub section: String,
    pub source: Option<store::FileRow>,
    pub value: Value,
}

#[crate::command]
pub async fn dna_status<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>) -> AppResult<dna::DnaStatus> {
    Ok(dna::status(&app, &state.models_dir, state.dna_installing.load(Ordering::SeqCst)))
}

#[crate::command]
pub async fn dna_install<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>) -> AppResult<dna::DnaStatus> {
    let inner = state.clone_inner();
    let _busy = Busy::acquire(&inner.dna_installing, super::common::already_downloading)?;
    inner.dna_transfer.begin();
    let result = dna::install(app.clone(), inner.models_dir.clone(), Arc::clone(&inner.dna_transfer)).await;
    super::speech::finish_transfer(result, &inner.dna_transfer, || dna::discard_partial(&inner.models_dir))?;
    if let Ok(data) = state.active_data() {
        store::kick(app.clone(), data);
    }
    Ok(dna::status(&app, &inner.models_dir, false))
}

#[crate::command]
pub async fn dna_remove<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>) -> AppResult<dna::DnaStatus> {
    let inner = state.clone_inner();
    let _busy = Busy::acquire(&inner.dna_installing, super::common::already_downloading)?;
    if store::any_running() {
        return Err(AppError::Validation(crate::t!("core.dna.remove_busy")));
    }
    let inner_c = state.clone_inner();
    blocking(move || dna::remove(&inner_c.dna_engine, &inner_c.models_dir)).await?;
    Ok(dna::status(&app, &inner.models_dir, false))
}

#[crate::command]
pub async fn dna_files(state: State<'_, AppState>) -> AppResult<DnaFiles> {
    let data = state.active_data()?;
    blocking(move || {
        let files = store::list(&*data.conn()?)?;
        Ok(DnaFiles { files, analyzing: store::analyzing(&data) })
    })
    .await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DnaAdded {
    pub added: Vec<store::FileRow>,
    pub errors: Vec<String>,
}

#[crate::command]
pub async fn dna_pick<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>) -> AppResult<DnaAdded> {
    use tauri_plugin_dialog::DialogExt;
    let app_c = app.clone();
    let picked = tauri::async_runtime::spawn_blocking(move || app_c.dialog().file().set_title(crate::t!("core.dna.pick_title")).blocking_pick_files())
        .await
        .map_err(|e| AppError::Internal(e.to_string()))?;
    let paths: Vec<String> = picked.unwrap_or_default().into_iter().filter_map(|f| f.into_path().ok()).map(|p| p.to_string_lossy().into_owned()).collect();
    dna_add(crate::caller::Caller::current(), app, state, paths).await
}

#[crate::command]
pub async fn dna_add<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, paths: Vec<String>) -> AppResult<DnaAdded> {
    let data = state.active_data()?;
    let data_c = Arc::clone(&data);
    let result = blocking(move || {
        let mut added = Vec::new();
        let mut errors = Vec::new();
        for path in paths {
            let path = std::path::PathBuf::from(path);
            if !path.is_file() {
                errors.push(crate::t!("core.dna.unreadable_source", name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()));
                continue;
            }
            let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
            match store::add(&data_c, &path, &name) {
                Ok(row) => added.push(row),
                Err(e) => errors.push(e.to_string()),
            }
        }
        Ok(DnaAdded { added, errors })
    })
    .await?;
    if !result.added.is_empty() {
        store::kick(app, data);
    }
    Ok(result)
}

fn upload_token(token: &str) -> AppResult<&str> {
    if token.len() == 32 && token.chars().all(|c| c.is_ascii_hexdigit()) {
        Ok(token)
    } else {
        Err(AppError::Validation(crate::t!("core.dna.upload_lost")))
    }
}

#[crate::command]
pub async fn dna_upload_begin(state: State<'_, AppState>) -> AppResult<String> {
    let data = state.active_data()?;
    blocking(move || {
        let dir = store::incoming_dir(&data);
        std::fs::create_dir_all(&dir)?;
        let token = super::common::new_id();
        std::fs::File::create(dir.join(&token))?;
        Ok(token)
    })
    .await
}

#[crate::command]
pub async fn dna_upload_chunk(state: State<'_, AppState>, request: Request<'_>) -> AppResult<()> {
    let data = state.active_data()?;
    let token = header(&request, "x-token").ok_or_else(|| AppError::Validation(crate::t!("core.dna.upload_lost")))?;
    let bytes = raw_body(&request, || crate::t!("core.commands.photo.raw_body"))?;
    blocking(move || {
        let path = store::incoming_dir(&data).join(upload_token(&token)?);
        let mut file = std::fs::OpenOptions::new().append(true).open(&path).map_err(|_| AppError::Validation(crate::t!("core.dna.upload_lost")))?;
        std::io::Write::write_all(&mut file, &bytes)?;
        Ok(())
    })
    .await
}

#[crate::command]
pub async fn dna_upload_finish<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, token: String, name: String) -> AppResult<store::FileRow> {
    let data = state.active_data()?;
    let data_c = Arc::clone(&data);
    let row = blocking(move || {
        let path = store::incoming_dir(&data_c).join(upload_token(&token)?);
        let result = store::add(&data_c, &path, &name);
        let _ = std::fs::remove_file(&path);
        result
    })
    .await?;
    store::kick(app, data);
    Ok(row)
}

#[crate::command]
pub async fn dna_upload_abort(state: State<'_, AppState>, token: String) -> AppResult<()> {
    let data = state.active_data()?;
    blocking(move || {
        let _ = std::fs::remove_file(store::incoming_dir(&data).join(upload_token(&token)?));
        Ok(())
    })
    .await
}

#[crate::command]
pub async fn dna_delete(state: State<'_, AppState>, id: String) -> AppResult<()> {
    let data = state.active_data()?;
    blocking(move || store::delete(&data, &id)).await.inspect(|_| state.search.brain_changed())
}

#[crate::command]
pub async fn dna_reanalyze<R: tauri::Runtime>(app: AppHandle<R>, state: State<'_, AppState>, id: String) -> AppResult<()> {
    let data = state.active_data()?;
    let data_c = Arc::clone(&data);
    blocking(move || store::reanalyze(&*data_c.conn()?, &id)).await?;
    store::kick(app, data);
    Ok(())
}

#[crate::command]
pub async fn dna_section(state: State<'_, AppState>, section: String, file_id: Option<String>) -> AppResult<DnaSection> {
    if !store::SECTIONS.contains(&section.as_str()) {
        return Err(AppError::Validation(crate::t!("core.dna.unknown_section")));
    }
    let data = state.active_data()?;
    blocking(move || {
        let conn = data.conn()?;
        let (source, value) = match file_id {
            Some(id) => {
                let file = store::get(&conn, &id)?.ok_or_else(|| AppError::Validation(crate::t!("core.dna.not_found")))?;
                let value = store::section(&conn, &id, &section)?;
                (Some(file), value)
            }
            None => match store::best(&conn, &section)? {
                Some((file, value)) => (Some(file), value),
                None => (None, Value::Null),
            },
        };
        Ok(DnaSection { section, source, value })
    })
    .await
}


#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use crate::media_harness::{engine_files, fake_uv, install_rejects_tampering_then_succeeds, place_assets, ready_runtime, seams_for, uv_calls, Desk, FileServer, TempDir};
    use serde_json::json;

    const DNA_WORKER: &str = r#"import json, os, sys
print(json.dumps({'event': 'ready'}), flush=True)
for line in sys.stdin:
    r = json.loads(line)
    if r.get('op') == 'shutdown':
        break
    rid = r['id']
    text = open(r['file']).read()
    if 'BROKEN' in text:
        print(json.dumps({'event': 'error', 'id': rid, 'kind': 'unreadable', 'message': 'no genotypes'}), flush=True)
        continue
    assert r['pack']['java'] and r['threads'] >= 1 and 2 <= r['memory_gb'] <= 8
    print(json.dumps({'event': 'progress', 'id': rid, 'stage': 'impute', 'progress': 0.5, 'part': 3, 'parts': 22}), flush=True)
    result = {'source': {'kind': 'wgs' if 'VCF' in text else 'chip', 'vendor': '23andme', 'build': 37, 'sex': 'female', 'genotypes': len(text)}, 'mtdna': {'haplogroup': 'H1'}, 'clinvar': []}
    os.makedirs(os.path.dirname(r['output']), exist_ok=True)
    open(r['output'], 'w').write(json.dumps(result))
    print(json.dumps({'event': 'done', 'id': rid, 'seconds': 12.5}), flush=True)
"#;

    fn files(desk: &Desk) -> DnaFiles {
        let value: serde_json::Value = desk.call("dna_files", json!({})).unwrap();
        DnaFiles { files: serde_json::from_value(value["files"].clone()).map(|rows: Vec<serde_json::Value>| rows.into_iter().map(row).collect()).unwrap(), analyzing: value["analyzing"].as_str().map(str::to_string) }
    }

    fn row(v: serde_json::Value) -> store::FileRow {
        store::FileRow {
            id: v["id"].as_str().unwrap().into(),
            name: v["name"].as_str().unwrap().into(),
            bytes: v["bytes"].as_i64().unwrap(),
            sha256: v["sha256"].as_str().unwrap().into(),
            status: v["status"].as_str().unwrap().into(),
            kind: v["kind"].as_str().map(Into::into),
            vendor: v["vendor"].as_str().map(Into::into),
            build: v["build"].as_i64(),
            sex: v["sex"].as_str().map(Into::into),
            genotypes: v["genotypes"].as_i64(),
            error: v["error"].as_str().map(Into::into),
            pack: v["pack"].as_str().map(Into::into),
            seconds: v["seconds"].as_f64(),
            created_at: v["createdAt"].as_i64().unwrap(),
            analyzed_at: v["analyzedAt"].as_i64(),
        }
    }

    fn upload(desk: &Desk, name: &str, parts: &[&[u8]]) -> Result<serde_json::Value, String> {
        let token: String = desk.call("dna_upload_begin", json!({})).unwrap();
        for part in parts {
            desk.upload::<()>("dna_upload_chunk", part.to_vec(), &[("x-token", &token)]).unwrap();
        }
        desk.call("dna_upload_finish", json!({ "token": token, "name": name }))
    }

    fn settle(desk: &Desk) {
        while store::any_running() {
            std::thread::yield_now();
        }
        let _ = desk;
    }

    mod integration {
        use super::*;

        #[test]
        fn uploads_arrive_in_chunks_are_deduplicated_and_only_known_tokens_are_accepted() {
            let desk = Desk::open("dna-upload");
            let added = upload(&desk, "../../genome.txt", &[b"rs1\t1\t100\tAA\n", b"rs2\t1\t200\tCT\n"]).unwrap();
            assert_eq!(added["name"], "_.._genome.txt", "a name cannot carry a path");
            assert_eq!(added["bytes"], 26);
            assert_eq!(added["status"], "pending");
            assert_eq!(upload(&desk, "again.txt", &[b"rs1\t1\t100\tAA\nrs2\t1\t200\tCT\n"]).unwrap_err(), crate::t!("core.dna.already_added", name = added["name"].as_str().unwrap()));
            assert_eq!(upload(&desk, "empty.txt", &[]).unwrap_err(), crate::t!("core.dna.empty_file"));
            assert_eq!(desk.upload::<()>("dna_upload_chunk", b"x".to_vec(), &[("x-token", "../../profile")]).unwrap_err(), crate::t!("core.dna.upload_lost"));
            assert_eq!(desk.upload::<()>("dna_upload_chunk", b"x".to_vec(), &[("x-token", "0123456789abcdef0123456789abcdef")]).unwrap_err(), crate::t!("core.dna.upload_lost"), "a token that was never begun is refused");
            assert_eq!(desk.upload::<()>("dna_upload_chunk", b"x".to_vec(), &[]).unwrap_err(), crate::t!("core.dna.upload_lost"));
            let token: String = desk.call("dna_upload_begin", json!({})).unwrap();
            desk.call::<()>("dna_upload_abort", json!({ "token": token })).unwrap();
            assert!(!store::incoming_dir(&desk.data()).join(&token).exists());
            assert_eq!(desk.call::<()>("dna_upload_abort", json!({ "token": "nope" })).unwrap_err(), crate::t!("core.dna.upload_lost"));
            let listed = files(&desk);
            assert_eq!(listed.files.len(), 1);
            assert!(listed.analyzing.is_none());
        }

        #[test]
        fn files_picked_from_disk_report_each_failure_and_can_be_deleted() {
            let desk = Desk::open("dna-add");
            let dir = TempDir::new("dna-src");
            fs_write(&dir.join("a.txt"), "rs1\t1\t1\tAA\n");
            fs_write(&dir.join("b.txt"), "rs1\t1\t1\tAA\n");
            let added: serde_json::Value = desk.call("dna_add", json!({ "paths": [dir.join("a.txt"), dir.join("missing.txt"), dir.join("b.txt"), dir.path()] })).unwrap();
            assert_eq!(added["added"].as_array().unwrap().len(), 1);
            let errors: Vec<String> = serde_json::from_value(added["errors"].clone()).unwrap();
            assert_eq!(errors.len(), 3, "{errors:?}");
            assert_eq!(errors[0], crate::t!("core.dna.unreadable_source", name = "missing.txt"));
            assert_eq!(errors[1], crate::t!("core.dna.already_added", name = "a.txt"));
            let id = added["added"][0]["id"].as_str().unwrap().to_string();
            assert_eq!(desk.call::<()>("dna_reanalyze", json!({ "id": id })).unwrap_err(), crate::t!("core.dna.cannot_reanalyze"), "a file still waiting cannot be queued again");
            assert_eq!(desk.call::<serde_json::Value>("dna_section", json!({ "section": "secrets" })).unwrap_err(), crate::t!("core.dna.unknown_section"));
            let empty: serde_json::Value = desk.call("dna_section", json!({ "section": "mtdna" })).unwrap();
            assert!(empty["value"].is_null() && empty["source"].is_null());
            assert_eq!(desk.call::<serde_json::Value>("dna_section", json!({ "section": "mtdna", "fileId": "missing" })).unwrap_err(), crate::t!("core.dna.not_found"));
            desk.call::<()>("dna_delete", json!({ "id": id })).unwrap();
            assert_eq!(desk.call::<()>("dna_delete", json!({ "id": id })).unwrap_err(), crate::t!("core.dna.not_found"));
            assert!(files(&desk).files.is_empty());
        }

        #[test]
        fn a_ready_pack_analyses_waiting_files_in_the_background_and_records_failures() {
            let desk = Desk::open("dna-analyze");
            let resources = TempDir::new("dna-res");
            let seams = seams_for(resources.path(), None, None);
            seams.update(|s| s.java = Some(resources.join("java")));
            let engine = engine_files(resources.path(), "dna-engine", DNA_WORKER, &[]);
            let models = desk.models();
            place_assets(&dna::test_assets(&models));
            dna::mark_unpacked_for_tests(&models);
            ready_runtime(&dna::layout(&models), ".runtime.done", &engine.join("requirements.txt"));
            let status: serde_json::Value = desk.call("dna_status", json!({})).unwrap();
            assert_eq!(status["ready"], true, "{status}");
            upload(&desk, "chip.txt", &[b"rs1\t1\t100\tAA\n"]).unwrap();
            settle(&desk);
            upload(&desk, "broken.txt", &[b"BROKEN\n"]).unwrap();
            settle(&desk);
            let listed = files(&desk).files;
            let chip = listed.iter().find(|f| f.name == "chip.txt").unwrap();
            assert_eq!((chip.status.as_str(), chip.kind.as_deref(), chip.genotypes, chip.seconds), ("done", Some("chip"), Some(13), Some(12.5)));
            assert_eq!(chip.pack.as_deref(), Some(dna::pack_version().as_str()));
            let broken = listed.iter().find(|f| f.name == "broken.txt").unwrap();
            assert_eq!(broken.status, "failed");
            assert_eq!(broken.error.as_deref(), Some(crate::t!("core.dna.unreadable", detail = "no genotypes").as_str()));
            let best: serde_json::Value = desk.call("dna_section", json!({ "section": "mtdna" })).unwrap();
            assert_eq!((best["value"]["haplogroup"].as_str(), best["source"]["name"].as_str()), (Some("H1"), Some("chip.txt")));
            desk.call::<()>("dna_reanalyze", json!({ "id": broken.id })).unwrap();
            settle(&desk);
            assert_eq!(files(&desk).files.iter().find(|f| f.id == broken.id).unwrap().status, "failed");
            let removed: serde_json::Value = desk.call("dna_remove", json!({})).unwrap();
            assert_eq!((removed["ready"].as_bool(), removed["dataReady"].as_bool()), (Some(false), Some(false)));
            assert!(!dna::layout(&models).base.exists());
        }

        #[test]
        fn installing_rejects_a_tampered_file_then_builds_the_runtime() {
            let desk = Desk::open("dna-install");
            let resources = TempDir::new("dna-res");
            let tools = TempDir::new("dna-uv");
            let server = FileServer::start();
            let seams = seams_for(resources.path(), Some(tools.path()), Some(&server));
            seams.update(|s| s.java = Some(resources.join("java")));
            engine_files(resources.path(), "dna-engine", DNA_WORKER, &[]);
            fake_uv(tools.path(), false);
            dna::mark_unpacked_for_tests(&desk.models());
            let status = install_rejects_tampering_then_succeeds(&desk, &server, "dna_install", &dna::test_assets(&desk.models()), &crate::t!("core.dna.download_unverified"));
            assert_eq!(status["ready"], true, "{status}");
            assert!(uv_calls(tools.path())[0].starts_with("venv --python 3.12"));
            desk.state().dna_installing.store(true, Ordering::SeqCst);
            assert_eq!(desk.call::<serde_json::Value>("dna_remove", json!({})).unwrap_err(), crate::t!("core.commands.model.already_downloading"));
        }
    }

    fn fs_write(path: &std::path::Path, text: &str) {
        std::fs::write(path, text).unwrap();
    }
}
