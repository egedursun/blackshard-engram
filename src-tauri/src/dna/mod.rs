mod assets;
pub mod store;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use serde::Serialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager, Runtime};

use crate::error::{AppError, AppResult};
pub use crate::pyengine::Layout;
use crate::pyengine::{run_uv, Spec, Texts};
use assets::{Asset, ASSETS, COMMIT};

pub const INSTALL_EVENT: &str = "dna://install-progress";
pub const ANALYSIS_EVENT: &str = "dna://analysis";
const RUNTIME_BYTES: u64 = 400 * 1024 * 1024;
const ENGINE_VERSION: u32 = 2;
const PYTHON: &str = "3.12";
const HAPLOGREP_TREE: &str = "phylotree-rcrs@17.3";

pub static SPEC: Spec = Spec {
    root_env: "BS_DNA_ROOT",
    threads_env: "BS_DNA_THREADS",
    ready_timeout: Duration::from_secs(120),
    job_timeout: Duration::from_secs(4 * 3600),
    idle_shutdown: crate::pyengine::AFTER_JOB,
    private_torch_home: false,
    threads: crate::pyengine::background_threads,
    low_priority: true,
    texts: Texts {
        app_dir_missing: "core.dna.app_dir_missing",
        installer_missing: "core.dna.installer_missing",
        installer_start_failed: "core.dna.installer_start_failed",
        components_failed: "core.dna.components_failed",
        cancelled: "core.dna.cancelled",
        stopped: "core.dna.stopped",
        start_failed: "core.dna.start_failed",
        start_failed_detail: "core.dna.start_failed_detail",
        stdin_failed: "core.dna.stdin_failed",
        stdout_failed: "core.dna.stdout_failed",
        busy: "core.dna.busy",
        request_failed: "core.dna.request_failed",
    },
    error: engine_error,
};

pub type Engine = crate::pyengine::Engine;

pub fn engine() -> Engine {
    Engine::new(&SPEC)
}

pub fn remove(engine: &Engine, models_dir: &Path) -> AppResult<()> {
    engine.shutdown();
    let base = layout(models_dir).base;
    if base.exists() {
        fs::remove_dir_all(&base)?;
    }
    Ok(())
}

pub fn pack_version() -> String {
    format!("{COMMIT}-{ENGINE_VERSION}")
}

fn url(asset: &Asset) -> String {
    format!("https://huggingface.co/egedursun/blackshard-models/resolve/{COMMIT}/dna/{}", asset.path)
}

fn download_name(asset: &Asset) -> String {
    hex::encode(Sha256::digest(asset.path.as_bytes()))[..24].to_string()
}

pub fn layout(models_dir: &Path) -> Layout {
    Layout::new(models_dir, "dna")
}

fn data_dir(l: &Layout) -> PathBuf {
    l.root.join("models")
}

fn asset_path(l: &Layout, asset: &Asset) -> PathBuf {
    data_dir(l).join(asset.path)
}

fn asset_done(l: &Layout, asset: &Asset) -> bool {
    fs::metadata(asset_path(l, asset)).map(|m| m.is_file() && m.len() == asset.bytes).unwrap_or(false)
}

fn expected_bytes() -> u64 {
    ASSETS.iter().map(|a| a.bytes).sum()
}

fn downloaded_bytes(l: &Layout) -> u64 {
    ASSETS
        .iter()
        .map(|a| if asset_done(l, a) { a.bytes } else { crate::fetch::partial_len(&l.downloads, &download_name(a)).min(a.bytes) })
        .sum()
}

fn maps_dir(l: &Layout) -> PathBuf {
    l.root.join("maps")
}

fn haplogrep_dir(l: &Layout) -> PathBuf {
    l.root.join("haplogrep3")
}

fn unpacked_marker(l: &Layout) -> PathBuf {
    l.base.join(".unpacked.done")
}

fn runtime_marker(l: &Layout) -> PathBuf {
    l.base.join(".runtime.done")
}

pub fn engine_dir<R: Runtime>(app: &AppHandle<R>) -> Option<PathBuf> {
    let dir = crate::seams::resource_dir(app)?.join("dna-engine");
    dir.join("engine").join("worker.py").is_file().then_some(dir)
}

fn requirements_hash(engine: &Path) -> String {
    hex::encode(Sha256::digest(fs::read(engine.join("requirements.txt")).unwrap_or_default()))
}

fn runtime_ready(l: &Layout, engine: Option<&Path>) -> bool {
    let Some(engine) = engine else { return false };
    l.python().is_file() && fs::read_to_string(runtime_marker(l)).map(|v| v.trim() == requirements_hash(engine)).unwrap_or(false)
}

fn unpacked(l: &Layout) -> bool {
    fs::read_to_string(unpacked_marker(l)).map(|v| v.trim() == COMMIT).unwrap_or(false)
}

fn required_bytes(l: &Layout, runtime_ready: bool) -> u64 {
    let pending: u64 = ASSETS.iter().filter(|a| !asset_done(l, a)).map(|a| a.bytes - crate::fetch::partial_len(&l.downloads, &download_name(a)).min(a.bytes)).sum();
    pending + if runtime_ready { 0 } else { RUNTIME_BYTES }
}

pub fn discard_partial(models_dir: &Path) {
    let _ = fs::remove_dir_all(layout(models_dir).downloads);
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DnaStatus {
    pub ready: bool,
    pub data_ready: bool,
    pub runtime_ready: bool,
    pub java_ready: bool,
    pub installing: bool,
    pub engine_available: bool,
    pub downloaded_bytes: u64,
    pub expected_bytes: u64,
    pub required_bytes: u64,
    pub free_bytes: Option<u64>,
    pub pack: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallProgress {
    pub stage: String,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
}

pub fn java<R: Runtime>(app: &AppHandle<R>) -> Option<PathBuf> {
    crate::seams::java(|| app.state::<crate::state::AppState>().search.java())
}

pub fn status<R: Runtime>(app: &AppHandle<R>, models_dir: &Path, installing: bool) -> DnaStatus {
    let l = layout(models_dir);
    let engine = engine_dir(app);
    let data_ready = ASSETS.iter().all(|a| asset_done(&l, a)) && unpacked(&l);
    let runtime_ready = runtime_ready(&l, engine.as_deref());
    let java_ready = java(app).is_some();
    DnaStatus {
        ready: data_ready && runtime_ready && java_ready && engine.is_some(),
        data_ready,
        runtime_ready,
        java_ready,
        installing,
        engine_available: engine.is_some() && uv_path().is_ok(),
        downloaded_bytes: downloaded_bytes(&l),
        expected_bytes: expected_bytes(),
        required_bytes: required_bytes(&l, runtime_ready),
        free_bytes: crate::fetch::free_space(models_dir),
        pack: pack_version(),
    }
}

pub fn ready<R: Runtime>(app: &AppHandle<R>, models_dir: &Path) -> bool {
    status(app, models_dir, false).ready
}

pub fn uv_path() -> AppResult<PathBuf> {
    crate::pyengine::uv_path(&SPEC.texts)
}

fn emit_install<R: Runtime>(app: &AppHandle<R>, stage: &str, done: u64, total: u64) {
    crate::alerts::emit_global(app, INSTALL_EVENT, InstallProgress { stage: stage.into(), downloaded_bytes: done, total_bytes: total });
}

fn find(path: &str) -> &'static Asset {
    ASSETS.iter().find(|a| a.path == path).expect("every unpacked archive is in the asset list")
}

fn unpack(l: &Layout) -> AppResult<()> {
    crate::fetch::extract(&asset_path(l, find("imputation/1000g-phase3-v5a-b37/plink.GRCh37.map.zip")), true, &maps_dir(l))?;
    let haplogrep = haplogrep_dir(l);
    crate::fetch::extract(&asset_path(l, find("haplogrep3/3.3.2/haplogrep3-3.3.2-linux.tar.gz")), false, &haplogrep)?;
    let tree = haplogrep.join("trees").join("phylotree-rcrs").join("17.3");
    crate::fetch::extract(&asset_path(l, find("haplogrep3/trees/phylotree-rcrs-17.3/phylotree-rcrs-17.3.zip")), true, &tree)?;
    let registry = find("haplogrep3/trees/2d52dfc5c711d7558e12f96d1f77baf3.yaml");
    fs::copy(asset_path(l, registry), haplogrep.join("trees").join("2d52dfc5c711d7558e12f96d1f77baf3.yaml"))?;
    let config = haplogrep.join("haplogrep3.yaml");
    let text = fs::read_to_string(&config)?;
    let head = text.split("\nphylotrees:").next().unwrap_or(&text);
    fs::write(&config, format!("{head}\nphylotrees:\n- {HAPLOGREP_TREE}\n"))?;
    fs::write(unpacked_marker(l), COMMIT)?;
    Ok(())
}

pub async fn install<R: Runtime>(app: AppHandle<R>, models_dir: PathBuf, transfer: Arc<crate::fetch::Transfer>) -> AppResult<()> {
    let engine = engine_dir(&app).ok_or_else(|| AppError::Model(crate::t!("core.dna.engine_missing")))?;
    let uv = uv_path()?;
    let l = layout(&models_dir);
    fs::create_dir_all(&l.base)?;
    fs::create_dir_all(data_dir(&l))?;
    crate::fetch::ensure_space(&models_dir, required_bytes(&l, runtime_ready(&l, Some(&engine))))?;
    let total = expected_bytes();
    let client = crate::fetch::client()?;
    let mut done: u64 = ASSETS.iter().filter(|a| asset_done(&l, a)).map(|a| a.bytes).sum();
    emit_install(&app, "download", done, total);
    for asset in ASSETS {
        if asset_done(&l, asset) {
            continue;
        }
        let name = download_name(asset);
        let report = |received: u64| emit_install(&app, "download", done + received.min(asset.bytes), total);
        let downloaded = crate::fetch::download_controlled(&client, &url(asset), asset.bytes, asset.sha256, &l.downloads, &name, &report, Some(&transfer))
            .await
            .map_err(|e| match e {
                AppError::Validation(_) => AppError::Model(crate::t!("core.dna.download_unverified")),
                other => other,
            })?;
        let target = asset_path(&l, asset);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent)?;
        }
        let _ = fs::remove_file(&target);
        fs::rename(&downloaded, &target).or_else(|_| fs::copy(&downloaded, &target).map(|_| ()).and_then(|_| fs::remove_file(&downloaded)))?;
        crate::verify::record(&l.base, &download_name(asset), &target, asset.sha256)?;
        done += asset.bytes;
    }
    for asset in ASSETS.iter() {
        crate::verify::ensure(&l.base, &download_name(asset), &asset_path(&l, asset), asset.sha256).map_err(|e| match e {
            AppError::Validation(_) => AppError::Model(crate::t!("core.dna.download_unverified")),
            other => other,
        })?;
    }
    if !unpacked(&l) {
        emit_install(&app, "unpack", total, total);
        let layout_c = layout(&models_dir);
        tauri::async_runtime::spawn_blocking(move || unpack(&layout_c)).await.map_err(|e| AppError::Internal(e.to_string()))??;
    }
    if !runtime_ready(&l, Some(&engine)) {
        emit_install(&app, "runtime", total, total);
        let env = l.env.to_string_lossy().into_owned();
        let requirements = engine.join("requirements.txt").to_string_lossy().into_owned();
        let layout_c = layout(&models_dir);
        let transfer_c = Arc::clone(&transfer);
        tauri::async_runtime::spawn_blocking(move || -> AppResult<()> {
            let _ = fs::remove_dir_all(&layout_c.env);
            run_uv(&uv, &layout_c, &["venv", "--python", PYTHON, "--seed", "--quiet", &env], &transfer_c, &SPEC.texts)?;
            crate::pyengine::pip_install(&uv, &layout_c, Path::new(&requirements), &transfer_c, &SPEC.texts)
        })
        .await
        .map_err(|e| AppError::Internal(e.to_string()))??;
        fs::write(runtime_marker(&l), requirements_hash(&engine))?;
        let _ = fs::remove_dir_all(&l.cache);
    }
    let _ = fs::remove_dir_all(&l.downloads);
    emit_install(&app, "done", total, total);
    Ok(())
}

fn path(l: &Layout, relative: &str) -> String {
    data_dir(l).join(relative).to_string_lossy().into_owned()
}

pub fn pack(l: &Layout, java: &Path) -> Value {
    json!({
        "java": java.to_string_lossy(),
        "imputation_sites": path(l, "imputation/1000g-phase3-v5a-b37-sites"),
        "imputation_panel": path(l, "imputation/1000g-phase3-v5a-b37"),
        "panel_name": "chr{chrom}.1kg.phase3.v5a.b37.bref3",
        "maps": maps_dir(l).to_string_lossy(),
        "beagle": path(l, "beagle/5.5/beagle.27Feb25.75f.jar"),
        "flare": path(l, "flare-reference/aadr-v66-20regions"),
        "flare_jar": path(l, "flare/0.6.1/flare.jar"),
        "pgs": path(l, "pgs/2026-12-10"),
        "ancestry": path(l, "ancestry/1000g-omni25"),
        "neanderthal": path(l, "neanderthal/aadr-v66"),
        "carrier_genes": path(l, "tables/2026-12-10/carrier-genes.tsv"),
        "gwas_table": path(l, "tables/2026-12-10/gwas-notable-variants.tsv"),
        "pharmgkb_table": path(l, "pharmgkb/2025-07-05/clinical-annotations.tsv"),
        "markers": path(l, "markers/gnomancer-0.7.0"),
        "clinvar_37": path(l, "clinvar/2026-12-08/clinvar_GRCh37.vcf.gz"),
        "pharmcat_jar": path(l, "pharmcat/3.4.0/pharmcat-3.4.0-all.jar"),
        "pharmcat_positions": path(l, "pharmcat/3.4.0/pharmcat_positions_3.4.0.vcf"),
        "haplogrep": haplogrep_dir(l).to_string_lossy(),
        "rcrs": path(l, "markers/gnomancer-0.7.0/rCRS_NC_012920.1.fasta"),
        "ytree": path(l, "ytree/yfull-14.06.00/current_tree.json"),
        "ypositions_37": path(l, "ytree/yleaf-positions-063f17e/new_positions_hg19.txt"),
        "ypositions_38": path(l, "ytree/yleaf-positions-063f17e/new_positions_hg38.txt"),
        "y_reference_37": path(l, "liftover/ensembl/GRCh37.chrY.fa.gz"),
        "y_reference_38": path(l, "liftover/ensembl/GRCh38.chrY.fa.gz"),
        "chain_38_to_37": path(l, "liftover/ensembl/GRCh38_to_GRCh37.chain.gz"),
        "snps_chips": path(l, "snps/the_list.tsv.gz"),
        "snps_build36": path(l, "snps/NCBI36_GRCh37.tar.gz"),
    })
}

fn memory_gb() -> u64 {
    let total = sysinfo::System::new().map(|mut s| {
        s.refresh_memory();
        s.total_memory()
    });
    (total.unwrap_or(8 << 30) / (3 << 30)).clamp(2, 8)
}

pub struct Job<'a> {
    pub file: &'a Path,
    pub work: &'a Path,
    pub output: &'a Path,
    pub genotypes: &'a Path,
}

pub fn analyze<R: Runtime, F>(app: &AppHandle<R>, engine: &Engine, models_dir: &Path, job: &Job<'_>, on_progress: F) -> AppResult<Value>
where
    F: FnMut(&crate::pyengine::Progress<'_>),
{
    let engine_dir = engine_dir(app).ok_or_else(|| AppError::Model(crate::t!("core.dna.engine_missing")))?;
    let java = java(app).ok_or_else(|| AppError::Model(crate::t!("core.dna.java_missing")))?;
    let l = layout(models_dir);
    let threads = crate::pyengine::background_threads();
    let request = json!({
        "op": "analyze",
        "pack": pack(&l, &java),
        "file": job.file.to_string_lossy(),
        "work": job.work.to_string_lossy(),
        "output": job.output.to_string_lossy(),
        "genotypes": job.genotypes.to_string_lossy(),
        "threads": threads,
        "parallel": threads,
        "memory_gb": memory_gb(),
    });
    let log = l.base.join("engine.log");
    engine.run_queued_steps(&l, &engine_dir, &log, request, on_progress)
}

fn engine_error(kind: &str, reply: &Value) -> AppError {
    let message = reply.get("message").and_then(Value::as_str).unwrap_or("");
    match kind {
        "unreadable" | "unknown_build" | "missing" => AppError::Validation(crate::t!("core.dna.unreadable", detail = message)),
        _ => {
            let unknown = crate::t!("core.dna.unknown_error");
            AppError::Model(crate::t!("core.dna.engine_error", detail = message.lines().next().filter(|l| !l.is_empty()).unwrap_or(&unknown)))
        }
    }
}

#[cfg(test)]
pub fn test_assets(models_dir: &Path) -> Vec<crate::media_harness::TestAsset> {
    let l = layout(models_dir);
    ASSETS.iter().map(|a| crate::media_harness::TestAsset { path: asset_path(&l, a), bytes: a.bytes, url: crate::media_harness::mirror_path(&url(a)), seal: Some((l.base.clone(), download_name(a), a.sha256.to_string())) }).collect()
}

#[cfg(test)]
pub fn mark_unpacked_for_tests(models_dir: &Path) {
    let l = layout(models_dir);
    fs::create_dir_all(&l.base).unwrap();
    fs::write(unpacked_marker(&l), COMMIT).unwrap();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_data_file_is_pinned_to_one_mirror_commit_and_has_a_unique_download_name() {
        let mut names = std::collections::HashSet::new();
        for asset in ASSETS {
            assert_eq!(asset.sha256.len(), 64, "{}", asset.path);
            assert!(asset.bytes > 0, "{}", asset.path);
            assert!(url(asset).contains(COMMIT));
            assert!(names.insert(download_name(asset)), "{}", asset.path);
        }
        for archive in ["imputation/1000g-phase3-v5a-b37/plink.GRCh37.map.zip", "haplogrep3/3.3.2/haplogrep3-3.3.2-linux.tar.gz", "haplogrep3/trees/phylotree-rcrs-17.3/phylotree-rcrs-17.3.zip", "haplogrep3/trees/2d52dfc5c711d7558e12f96d1f77baf3.yaml"] {
            assert!(ASSETS.iter().any(|a| a.path == archive), "{archive}");
        }
    }

    #[test]
    fn engine_messages_exist_in_every_language() {
        for key in SPEC.texts.keys() {
            assert_ne!(crate::i18n::t(key), key, "{key}");
        }
    }
}
