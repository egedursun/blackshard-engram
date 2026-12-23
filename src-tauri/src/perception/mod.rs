pub mod index;
pub mod store;
pub mod worker;

use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager, Runtime};

use crate::error::{AppError, AppResult};
pub use crate::pyengine::Layout;
use crate::pyengine::{run_uv, Spec, Texts};

pub const INSTALL_EVENT: &str = "perception://install-progress";
pub const VISUAL_MODEL: &str = "Nessim/YoloMT";
pub const VISUAL_REVISION: &str = "1fcce7a9cf0d2b42a1167281e5b335fe7aa55699";
pub const AUDIO_MODEL: &str = "mispeech/midashenglm-0.6b-fp32";
pub const AUDIO_REVISION: &str = "3969e451d1c62618089c1135fe4c58ed33af2457";
pub const VIDEO_ENCODER: &str = "lighthouse/clip-vit-b32+cg-detr-qvhighlight";
pub const AUDIO_ENCODER: &str = "lighthouse/clap-2023+qd-detr-castella";
pub const FEATURE_FORMAT: &str = "safetensors/f32";
pub const CAPTION_LANGUAGE: &str = "en";
pub const INDEX_STRIDE_S: u32 = 16;
pub const AUDIO_WINDOW_MS: i64 = 10_000;
pub const AUDIO_OVERLAP_MS: i64 = 2_000;
pub const RECOMMENDED_MEMORY: u64 = 16 * 1024 * 1024 * 1024;
const CPU_RUNTIME_BYTES: u64 = 2 * 1024 * 1024 * 1024;
const CUDA_RUNTIME_BYTES: u64 = 8 * 1024 * 1024 * 1024;

pub static SPEC: Spec = Spec {
    root_env: "BS_PERCEPTION_ROOT",
    threads_env: "BS_PERCEPTION_THREADS",
    ready_timeout: Duration::from_secs(300),
    job_timeout: Duration::from_secs(6 * 3600),
    idle_shutdown: crate::pyengine::ACTIVE_IDLE,
    private_torch_home: true,
    threads: crate::pyengine::background_threads,
    low_priority: true,
    texts: Texts {
        app_dir_missing: "core.perception.app_dir_missing",
        installer_missing: "core.perception.installer_missing",
        installer_start_failed: "core.perception.installer_start_failed",
        components_failed: "core.perception.components_failed",
        cancelled: "core.perception.cancelled",
        stopped: "core.perception.stopped",
        start_failed: "core.perception.start_failed",
        start_failed_detail: "core.perception.start_failed_detail",
        stdin_failed: "core.perception.stdin_failed",
        stdout_failed: "core.perception.stdout_failed",
        busy: "core.perception.busy",
        request_failed: "core.perception.request_failed",
    },
    error: engine_error,
};

pub type Engine = crate::pyengine::Engine;

pub fn engine() -> Engine {
    Engine::new(&SPEC)
}

struct Asset {
    url: &'static str,
    name: &'static str,
    path: &'static str,
    bytes: u64,
    sha256: &'static str,
}

macro_rules! mirror {
    ($path:literal) => {
        concat!("https://huggingface.co/egedursun/blackshard-models/resolve/0a5f61e046cd13504e635379d70c6e364756452e/", $path)
    };
}

const ASSETS: &[Asset] = &[
    Asset {
        url: mirror!("perception/README.md"),
        name: "perc-README-md",
        path: "perception/README.md",
        bytes: 419,
        sha256: "b1adf102880e3204a51adaa8ba6ec45ead6339988d2ff6979b90e1b663c15cbd",
    },
    Asset {
        url: mirror!("perception/clip/LICENSE"),
        name: "perc-clip-LICENSE",
        path: "perception/clip/LICENSE",
        bytes: 1_064,
        sha256: "987e63b32f6c89ff5160e429458a872ff048e6860b590a3912e938f9da8f14db",
    },
    Asset {
        url: mirror!("perception/clip/README.md"),
        name: "perc-clip-README-md",
        path: "perception/clip/README.md",
        bytes: 300,
        sha256: "ae7a7b89e454b2edfcee0a454f516a66fdd4bcbf05fcebef541b08d5e619c178",
    },
    Asset {
        url: mirror!("perception/clip/ViT-B-32.pt"),
        name: "perc-clip-ViT-B-32-pt",
        path: "perception/clip/ViT-B-32.pt",
        bytes: 353_976_522,
        sha256: "40d365715913c9da98579312b702a82c18be219cc2a73407c4526f58eba950af",
    },
    Asset {
        url: mirror!("perception/gpt2/LICENSE"),
        name: "perc-gpt2-LICENSE",
        path: "perception/gpt2/LICENSE",
        bytes: 1_403,
        sha256: "0dbeda4bc78823b1d67ec0ee414d8690ee4cad826bc9c147b215adc3af202436",
    },
    Asset {
        url: mirror!("perception/gpt2/README.md"),
        name: "perc-gpt2-README-md",
        path: "perception/gpt2/README.md",
        bytes: 8_092,
        sha256: "0fcd631078093c2aa1d93438b898320b8a1167784e2a1ab37b8016e9de8b3c2e",
    },
    Asset {
        url: mirror!("perception/gpt2/config.json"),
        name: "perc-gpt2-config-json",
        path: "perception/gpt2/config.json",
        bytes: 665,
        sha256: "0daed7749b4f02b8f76240d5444551d7b08712dab4d0adb8239c56ba823bb7b4",
    },
    Asset {
        url: mirror!("perception/gpt2/merges.txt"),
        name: "perc-gpt2-merges-txt",
        path: "perception/gpt2/merges.txt",
        bytes: 456_318,
        sha256: "1ce1664773c50f3e0cc8842619a93edc4624525b728b188a9e0be33b7726adc5",
    },
    Asset {
        url: mirror!("perception/gpt2/model.safetensors"),
        name: "perc-gpt2-model-safetensors",
        path: "perception/gpt2/model.safetensors",
        bytes: 548_105_171,
        sha256: "248dfc3911869ec493c76e65bf2fcf7f615828b0254c12b473182f0f81d3a707",
    },
    Asset {
        url: mirror!("perception/gpt2/tokenizer.json"),
        name: "perc-gpt2-tokenizer-json",
        path: "perception/gpt2/tokenizer.json",
        bytes: 1_355_256,
        sha256: "8414cab924d8b9b33013f0d221c5862f365ee9be39c5c2bfae8a5a9e970478a6",
    },
    Asset {
        url: mirror!("perception/gpt2/tokenizer_config.json"),
        name: "perc-gpt2-tokenizer_config-json",
        path: "perception/gpt2/tokenizer_config.json",
        bytes: 26,
        sha256: "5e04eb606e3a1583530a42e36c2a6b6615c86f34fe77e44d9ddeb43ff940931f",
    },
    Asset {
        url: mirror!("perception/gpt2/vocab.json"),
        name: "perc-gpt2-vocab-json",
        path: "perception/gpt2/vocab.json",
        bytes: 1_042_301,
        sha256: "196139668be63f3b5d6574427317ae82f612a97c5d1cdaf36ed2256dbf636783",
    },
    Asset {
        url: mirror!("perception/lfm2.5-vl-450m/LICENSE"),
        name: "perc-lfm2-5-vl-450m-LICENSE",
        path: "perception/lfm2.5-vl-450m/LICENSE",
        bytes: 10_574,
        sha256: "4d28ca14dedc0b3d0fcc2b3339f0e79931faa33874f3d24f522183a8fc70068c",
    },
    Asset {
        url: mirror!("perception/lfm2.5-vl-450m/chat_template.jinja"),
        name: "perc-lfm2-5-vl-450m-chat_template-jinja",
        path: "perception/lfm2.5-vl-450m/chat_template.jinja",
        bytes: 3_836,
        sha256: "309e586e2eda3d7f2db1e2a045bfb07f4c83798b23f7ac587954426302d508e9",
    },
    Asset {
        url: mirror!("perception/lfm2.5-vl-450m/config.json"),
        name: "perc-lfm2-5-vl-450m-config-json",
        path: "perception/lfm2.5-vl-450m/config.json",
        bytes: 2_373,
        sha256: "ab0de32d57b83b8b0cbb4526e096cf1e8adc1d8b6a09cb55df38597866eae53f",
    },
    Asset {
        url: mirror!("perception/lfm2.5-vl-450m/tokenizer.json"),
        name: "perc-lfm2-5-vl-450m-tokenizer-json",
        path: "perception/lfm2.5-vl-450m/tokenizer.json",
        bytes: 4_733_040,
        sha256: "f3910942aa907c48b0cc20ec426ee38bfa8dcda8feecf035ced981918cb30f14",
    },
    Asset {
        url: mirror!("perception/lfm2.5-vl-450m/tokenizer_config.json"),
        name: "perc-lfm2-5-vl-450m-tokenizer_config-json",
        path: "perception/lfm2.5-vl-450m/tokenizer_config.json",
        bytes: 829,
        sha256: "aed83606e95db808fc4d5312bf117605360e770bfef5a6028c348c3981ce143a",
    },
    Asset {
        url: mirror!("perception/lighthouse/LICENSE"),
        name: "perc-lighthouse-LICENSE",
        path: "perception/lighthouse/LICENSE",
        bytes: 17_023,
        sha256: "d557539df68e771cc1eedcc91d13f70fca930e508d11eedcafa4b15db49e3744",
    },
    Asset {
        url: mirror!("perception/lighthouse/README.md"),
        name: "perc-lighthouse-README-md",
        path: "perception/lighthouse/README.md",
        bytes: 772,
        sha256: "9a19065959afcfd4022acd6f4489b9636349fffbf37a2749d54d4a533429040b",
    },
    Asset {
        url: mirror!("perception/lighthouse/clap_qd_detr_finetuned.ckpt"),
        name: "perc-lighthouse-clap_qd_detr_finetuned-ckpt",
        path: "perception/lighthouse/clap_qd_detr_finetuned.ckpt",
        bytes: 85_594_866,
        sha256: "8cf9f1f0640a346d54b0c4678a4ce8738b4de9724a3f7c0ba576191d98aedbb5",
    },
    Asset {
        url: mirror!("perception/lighthouse/clip_cg_detr_qvhighlight.ckpt"),
        name: "perc-lighthouse-clip_cg_detr_qvhighlight-ckpt",
        path: "perception/lighthouse/clip_cg_detr_qvhighlight.ckpt",
        bytes: 143_416_407,
        sha256: "a47b5de4cfb0c3050affffd7cdec8347bb1e135b343bfc202077c781a065be9c",
    },
    Asset {
        url: mirror!("perception/midashenglm-0.6b/README.md"),
        name: "perc-midashenglm-0-6b-README-md",
        path: "perception/midashenglm-0.6b/README.md",
        bytes: 15_373,
        sha256: "e9a7cc44a7a035f525b5a6e5cc12b69953d6559a3a2420c378d5e1ab3b4ab1ec",
    },
    Asset {
        url: mirror!("perception/midashenglm-0.6b/added_tokens.json"),
        name: "perc-midashenglm-0-6b-added_tokens-json",
        path: "perception/midashenglm-0.6b/added_tokens.json",
        bytes: 15_561,
        sha256: "b0d438460da2493c99c236e30d8840bf5d62c3709ef57d4839bc4ff09f68f788",
    },
    Asset {
        url: mirror!("perception/midashenglm-0.6b/chat_template.jinja"),
        name: "perc-midashenglm-0-6b-chat_template-jinja",
        path: "perception/midashenglm-0.6b/chat_template.jinja",
        bytes: 663,
        sha256: "bb786f29e5c772c16b5855eec93bb75ccf0ce529f25a8f192d56300fbfb72b4c",
    },
    Asset {
        url: mirror!("perception/midashenglm-0.6b/config.json"),
        name: "perc-midashenglm-0-6b-config-json",
        path: "perception/midashenglm-0.6b/config.json",
        bytes: 2_475,
        sha256: "931d0f0c2b269fc88ff9a5d93f9aa53878f0b141b115f1d74f712d6840f623dd",
    },
    Asset {
        url: mirror!("perception/midashenglm-0.6b/configuration_midashenglm.py"),
        name: "perc-midashenglm-0-6b-configuration_midashenglm-py",
        path: "perception/midashenglm-0.6b/configuration_midashenglm.py",
        bytes: 2_455,
        sha256: "ca740ad2dd13be0deea2e76c418ffc06f5734b2a0e446b828ae421d100dce6d2",
    },
    Asset {
        url: mirror!("perception/midashenglm-0.6b/generation_config.json"),
        name: "perc-midashenglm-0-6b-generation_config-json",
        path: "perception/midashenglm-0.6b/generation_config.json",
        bytes: 136,
        sha256: "88e571c2ec7b176ac79e11fce3a8e97a6a0f393481fcb37ac5d4706b82bff72d",
    },
    Asset {
        url: mirror!("perception/midashenglm-0.6b/merges.txt"),
        name: "perc-midashenglm-0-6b-merges-txt",
        path: "perception/midashenglm-0.6b/merges.txt",
        bytes: 1_671_853,
        sha256: "8831e4f1a044471340f7c0a83d7bd71306a5b867e95fd870f74d0c5308a904d5",
    },
    Asset {
        url: mirror!("perception/midashenglm-0.6b/model.safetensors"),
        name: "perc-midashenglm-0-6b-model-safetensors",
        path: "perception/midashenglm-0.6b/model.safetensors",
        bytes: 2_748_851_080,
        sha256: "8c58a202c2c390c4130966a942e81943f78927e30616ae42e30ab7ab0470f2a3",
    },
    Asset {
        url: mirror!("perception/midashenglm-0.6b/modeling_midashenglm.py"),
        name: "perc-midashenglm-0-6b-modeling_midashenglm-py",
        path: "perception/midashenglm-0.6b/modeling_midashenglm.py",
        bytes: 22_595,
        sha256: "0d0b62bd987fea96785b963f91d89dc8a2661f16e7eb45e50ddbb9123adc238e",
    },
    Asset {
        url: mirror!("perception/midashenglm-0.6b/preprocessor_config.json"),
        name: "perc-midashenglm-0-6b-preprocessor_config-json",
        path: "perception/midashenglm-0.6b/preprocessor_config.json",
        bytes: 349,
        sha256: "e9dc0d7b1c4df220b339b57c0507be79669a358b4155ab6b990157767580a7dc",
    },
    Asset {
        url: mirror!("perception/midashenglm-0.6b/processing_midashenglm.py"),
        name: "perc-midashenglm-0-6b-processing_midashenglm-py",
        path: "perception/midashenglm-0.6b/processing_midashenglm.py",
        bytes: 13_000,
        sha256: "926d1a81d60b4ba1f64a027719201e8cd08c4af808dc6c92bb4e0776b85ee1b4",
    },
    Asset {
        url: mirror!("perception/midashenglm-0.6b/processor_config.json"),
        name: "perc-midashenglm-0-6b-processor_config-json",
        path: "perception/midashenglm-0.6b/processor_config.json",
        bytes: 268,
        sha256: "dacad59938299ee6b679838416807f4c54c9d949271d4fe923dc91e8395f978f",
    },
    Asset {
        url: mirror!("perception/midashenglm-0.6b/special_tokens_map.json"),
        name: "perc-midashenglm-0-6b-special_tokens_map-json",
        path: "perception/midashenglm-0.6b/special_tokens_map.json",
        bytes: 11_187,
        sha256: "5c5b1cf2105f05aae07da70826bd9e6a382db5ffeaaf58a05753a3dfa3562891",
    },
    Asset {
        url: mirror!("perception/midashenglm-0.6b/tokenizer.json"),
        name: "perc-midashenglm-0-6b-tokenizer-json",
        path: "perception/midashenglm-0.6b/tokenizer.json",
        bytes: 11_546_066,
        sha256: "12ccc232b024209576ace5091e6ca68e5c6968f069202f78e066c5b0865727d0",
    },
    Asset {
        url: mirror!("perception/midashenglm-0.6b/tokenizer_config.json"),
        name: "perc-midashenglm-0-6b-tokenizer_config-json",
        path: "perception/midashenglm-0.6b/tokenizer_config.json",
        bytes: 132_730,
        sha256: "9d739a58d7ac21340ad916f76b387282d4dbf194e720d89831befc9ef7e23253",
    },
    Asset {
        url: mirror!("perception/midashenglm-0.6b/vocab.json"),
        name: "perc-midashenglm-0-6b-vocab-json",
        path: "perception/midashenglm-0.6b/vocab.json",
        bytes: 2_776_833,
        sha256: "ca10d7e9fb3ed18575dd1e277a2579c16d108e32f27439684afa0e10b1440910",
    },
    Asset {
        url: mirror!("perception/msclap/CLAP_weights_2023.pth"),
        name: "perc-msclap-CLAP_weights_2023-pth",
        path: "perception/msclap/CLAP_weights_2023.pth",
        bytes: 689_950_036,
        sha256: "2cef4016d47d00eb28d153d522f397222057f95000e9bad6b9583c631284a1e6",
    },
    Asset {
        url: mirror!("perception/msclap/LICENSE"),
        name: "perc-msclap-LICENSE",
        path: "perception/msclap/LICENSE",
        bytes: 2_663,
        sha256: "7a162b1da10f1c22db4c68f07bec4a8355259f8d4aab5b00a2b2bbd423d833dd",
    },
    Asset {
        url: mirror!("perception/msclap/README.md"),
        name: "perc-msclap-README-md",
        path: "perception/msclap/README.md",
        bytes: 3_545,
        sha256: "9fede5e05498a850b32e3064e06dc10fe627a965e5d9aee293cc898901368447",
    },
    Asset {
        url: mirror!("perception/yolomt/LICENSE"),
        name: "perc-yolomt-LICENSE",
        path: "perception/yolomt/LICENSE",
        bytes: 10_574,
        sha256: "4d28ca14dedc0b3d0fcc2b3339f0e79931faa33874f3d24f522183a8fc70068c",
    },
    Asset {
        url: mirror!("perception/yolomt/README.md"),
        name: "perc-yolomt-README-md",
        path: "perception/yolomt/README.md",
        bytes: 6_365,
        sha256: "6596ff083739b2421fc25dc4fa4a6a9e45d0c9e3f1d903b3f54b87b23d06d8f5",
    },
    Asset {
        url: mirror!("perception/yolomt/config.json"),
        name: "perc-yolomt-config-json",
        path: "perception/yolomt/config.json",
        bytes: 345,
        sha256: "2721691e45630245033787248706dfe3b824f327ca767bd943156860b5ffb0e6",
    },
    Asset {
        url: mirror!("perception/yolomt/model.safetensors"),
        name: "perc-yolomt-model-safetensors",
        path: "perception/yolomt/model.safetensors",
        bytes: 899_573_320,
        sha256: "31315b8c9ea22e42e2800e9a4c1d48d135ae6c8c8ca880240bc2feeb14747a62",
    },
];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PerceptionStatus {
    pub supported: bool,
    pub ready: bool,
    pub models_ready: bool,
    pub runtime_ready: bool,
    pub installing: bool,
    pub engine_available: bool,
    pub downloaded_bytes: u64,
    pub expected_bytes: u64,
    pub required_bytes: u64,
    pub free_bytes: Option<u64>,
    pub accelerator: String,
    pub memory_bytes: Option<u64>,
    pub recommended_memory_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallProgress {
    pub stage: String,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
}

pub const SETTING: &str = "perception.enabled";

pub fn switched_on(data: &crate::user_data::UserData) -> bool {
    data.conn().ok().and_then(|c| crate::db::get_setting(&c, SETTING).ok().flatten()).as_deref() == Some("1")
}

pub fn set_switch(data: &crate::user_data::UserData, on: bool) -> AppResult<()> {
    crate::db::set_setting(&*data.conn()?, SETTING, if on { "1" } else { "0" })
}

pub fn on<R: Runtime>(app: &AppHandle<R>, data: &crate::user_data::UserData) -> bool {
    switched_on(data) && ready(app, &app.state::<crate::state::AppState>().models_dir)
}

pub fn layout(models_dir: &Path) -> Layout {
    Layout::new(models_dir, "perception")
}

fn model_path(l: &Layout, asset: &Asset) -> PathBuf {
    l.root.join("models").join(asset.path)
}

fn asset_done(l: &Layout, asset: &Asset) -> bool {
    fs::metadata(model_path(l, asset)).map(|m| m.is_file() && m.len() == asset.bytes).unwrap_or(false)
}

fn expected_bytes() -> u64 {
    ASSETS.iter().map(|a| a.bytes).sum()
}

pub fn engine_dir<R: Runtime>(app: &AppHandle<R>) -> Option<PathBuf> {
    let dir = crate::seams::resource_dir(app)?.join("perception-engine");
    (dir.join("engine").join("worker.py").is_file() && dir.join("vendor").join("lighthouse").is_dir()).then_some(dir)
}

fn requirements(engine: &Path, cuda: bool) -> PathBuf {
    engine.join(if cuda { "requirements-cuda.txt" } else { "requirements.txt" })
}

fn requirements_hash(engine: &Path, cuda: bool) -> String {
    hex::encode(Sha256::digest(fs::read(requirements(engine, cuda)).unwrap_or_default()))
}

fn runtime_marker(l: &Layout) -> PathBuf {
    l.base.join(".runtime.done")
}

fn runtime_ready(l: &Layout, engine: Option<&Path>, cuda: bool) -> bool {
    let Some(engine) = engine else { return false };
    l.python().is_file() && fs::read_to_string(runtime_marker(l)).map(|v| v.trim() == requirements_hash(engine, cuda)).unwrap_or(false)
}

fn downloaded_bytes(l: &Layout) -> u64 {
    ASSETS.iter().map(|a| if asset_done(l, a) { a.bytes } else { crate::fetch::partial_len(&l.downloads, a.name).min(a.bytes) }).sum()
}

fn required_bytes(l: &Layout, runtime_ready: bool, cuda: bool) -> u64 {
    let pending: u64 = ASSETS.iter().filter(|a| !asset_done(l, a)).map(|a| a.bytes - crate::fetch::partial_len(&l.downloads, a.name).min(a.bytes)).sum();
    pending + if runtime_ready { 0 } else if cuda { CUDA_RUNTIME_BYTES } else { CPU_RUNTIME_BYTES }
}

pub fn discard_partial(models_dir: &Path) {
    let _ = fs::remove_dir_all(layout(models_dir).downloads);
}

pub fn supported() -> bool {
    !cfg!(all(target_os = "macos", target_arch = "x86_64"))
}

fn cuda_marked(l: &Layout) -> bool {
    fs::read_to_string(l.base.join(".runtime.kind")).map(|k| k.trim() == "cuda").unwrap_or(false)
}

pub fn ready<R: Runtime>(app: &AppHandle<R>, models_dir: &Path) -> bool {
    installed(engine_dir(app).as_deref(), models_dir)
}

fn installed(engine: Option<&Path>, models_dir: &Path) -> bool {
    let l = layout(models_dir);
    supported() && ASSETS.iter().all(|a| asset_done(&l, a)) && runtime_ready(&l, engine, cuda_marked(&l))
}

pub fn status<R: Runtime>(app: &AppHandle<R>, models_dir: &Path, installing: bool) -> PerceptionStatus {
    let l = layout(models_dir);
    let engine = engine_dir(app);
    let models_ready = ASSETS.iter().all(|a| asset_done(&l, a));
    let installed_kind = cuda_marked(&l);
    let runtime_ready = runtime_ready(&l, engine.as_deref(), installed_kind);
    let accelerator = if runtime_ready { if cfg!(target_os = "macos") { "mps" } else if installed_kind { "cuda" } else { "cpu" } } else { crate::imagegen::accelerator() };
    PerceptionStatus {
        supported: supported(),
        ready: supported() && models_ready && runtime_ready && engine.is_some(),
        models_ready,
        runtime_ready,
        installing,
        engine_available: engine.is_some() && crate::pyengine::uv_path(&SPEC.texts).is_ok(),
        downloaded_bytes: downloaded_bytes(&l),
        expected_bytes: expected_bytes(),
        required_bytes: required_bytes(&l, runtime_ready, accelerator == "cuda"),
        free_bytes: crate::fetch::free_space(models_dir),
        accelerator: accelerator.into(),
        memory_bytes: crate::musicgen::memory_bytes(),
        recommended_memory_bytes: RECOMMENDED_MEMORY,
    }
}

fn emit_install<R: Runtime>(app: &AppHandle<R>, stage: &str, done: u64, total: u64) {
    crate::alerts::emit_global(app, INSTALL_EVENT, InstallProgress { stage: stage.into(), downloaded_bytes: done, total_bytes: total });
}

pub async fn install<R: Runtime>(app: AppHandle<R>, models_dir: PathBuf, transfer: std::sync::Arc<crate::fetch::Transfer>) -> AppResult<()> {
    if !supported() {
        return Err(AppError::Model(crate::t!("core.perception.unsupported")));
    }
    let engine = engine_dir(&app).ok_or_else(|| AppError::Model(crate::t!("core.perception.engine_missing")))?;
    let uv = crate::pyengine::uv_path(&SPEC.texts)?;
    let l = layout(&models_dir);
    let cuda = crate::imagegen::accelerator() == "cuda";
    fs::create_dir_all(&l.base)?;
    fs::create_dir_all(l.root.join("models"))?;
    let runtime_done = runtime_ready(&l, Some(&engine), cuda) && cuda_marked(&l) == cuda;
    crate::fetch::ensure_space(&models_dir, required_bytes(&l, runtime_done, cuda))?;
    let total = expected_bytes();
    let client = crate::fetch::client()?;
    let mut done: u64 = ASSETS.iter().filter(|a| asset_done(&l, a)).map(|a| a.bytes).sum();
    emit_install(&app, "download", done, total);
    for asset in ASSETS {
        if asset_done(&l, asset) {
            continue;
        }
        let report = |received: u64| emit_install(&app, "download", done + received.min(asset.bytes), total);
        let downloaded = crate::fetch::download_controlled(&client, asset.url, asset.bytes, asset.sha256, &l.downloads, asset.name, &report, Some(&transfer))
            .await
            .map_err(|e| match e {
                AppError::Validation(_) => AppError::Model(crate::t!("core.perception.download_unverified")),
                other => other,
            })?;
        let target = model_path(&l, asset);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent)?;
        }
        let _ = fs::remove_file(&target);
        fs::rename(&downloaded, &target).or_else(|_| fs::copy(&downloaded, &target).map(|_| ()).and_then(|_| fs::remove_file(&downloaded)))?;
        crate::verify::record(&l.base, asset.name, &target, asset.sha256)?;
        done += asset.bytes;
    }
    for asset in ASSETS.iter() {
        crate::verify::ensure(&l.base, asset.name, &model_path(&l, asset), asset.sha256).map_err(|e| match e {
            AppError::Validation(_) => AppError::Model(crate::t!("core.perception.download_unverified")),
            other => other,
        })?;
    }
    if !runtime_done {
        emit_install(&app, "runtime", total, total);
        let env = l.env.to_string_lossy().into_owned();
        let list = requirements(&engine, cuda).to_string_lossy().into_owned();
        let layout_c = layout(&models_dir);
        let transfer_c = std::sync::Arc::clone(&transfer);
        tauri::async_runtime::spawn_blocking(move || -> AppResult<()> {
            let _ = fs::remove_dir_all(&layout_c.env);
            run_uv(&uv, &layout_c, &["venv", "--python", "3.12", "--seed", "--quiet", &env], &transfer_c, &SPEC.texts)?;
            crate::pyengine::pip_install(&uv, &layout_c, Path::new(&list), &transfer_c, &SPEC.texts)
        })
        .await
        .map_err(|e| AppError::Internal(e.to_string()))??;
        fs::write(runtime_marker(&l), requirements_hash(&engine, cuda))?;
        fs::write(l.base.join(".runtime.kind"), if cuda { "cuda" } else { "cpu" })?;
        let _ = fs::remove_dir_all(&l.cache);
    }
    let _ = fs::remove_dir_all(&l.downloads);
    emit_install(&app, "done", total, total);
    Ok(())
}

pub fn remove(engine: &Engine, models_dir: &Path) -> AppResult<()> {
    engine.shutdown();
    let base = layout(models_dir).base;
    if base.exists() {
        fs::remove_dir_all(&base)?;
    }
    Ok(())
}

#[derive(Debug, Clone, Copy, Default, Deserialize)]
pub struct Probe {
    pub video: bool,
    pub audio: bool,
    pub duration_ms: i64,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
pub struct Caption {
    pub window_start_ms: i64,
    pub window_end_ms: i64,
    pub caption: String,
}

#[derive(Debug, Clone, Copy, Deserialize)]
pub struct Limits {
    pub audio_window_max_ms: i64,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Encoded {
    pub clips: i64,
    pub clip_ms: i64,
    pub duration_ms: i64,
    pub fingerprint: String,
}

#[derive(Debug, Clone, Copy, Deserialize, PartialEq)]
pub struct Found {
    pub window: usize,
    pub start_ms: i64,
    pub end_ms: i64,
    pub score: f64,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq)]
pub struct Match {
    pub start_ms: i64,
    pub end_ms: i64,
    pub relevance_score: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    Video,
    Audio,
}

impl Mode {
    pub fn as_str(self) -> &'static str {
        match self {
            Mode::Video => "video",
            Mode::Audio => "audio",
        }
    }

    pub fn stage(self) -> &'static str {
        match self {
            Mode::Video => "video_features",
            Mode::Audio => "audio_features",
        }
    }

    pub fn encoder(self) -> &'static str {
        match self {
            Mode::Video => VIDEO_ENCODER,
            Mode::Audio => AUDIO_ENCODER,
        }
    }
}

#[derive(Clone)]
pub struct Runner {
    pub engine: Engine,
    pub models_dir: PathBuf,
    pub root: Option<PathBuf>,
}

impl Runner {
    pub fn of<R: Runtime>(app: &AppHandle<R>) -> Self {
        let state = app.state::<crate::state::AppState>();
        Runner { engine: state.perception_engine.clone(), models_dir: state.models_dir.clone(), root: engine_dir(app) }
    }

    pub fn ready(&self) -> bool {
        installed(self.root.as_deref(), &self.models_dir)
    }

    fn call(&self, body: Value, progress: &mut dyn FnMut(&str, f64)) -> AppResult<Value> {
        if !self.ready() {
            return Err(AppError::Validation(crate::t!("core.perception.not_installed")));
        }
        let root = self.root.clone().ok_or_else(|| AppError::Model(crate::t!("core.perception.engine_missing")))?;
        let l = layout(&self.models_dir);
        let log = l.base.join("engine.log");
        self.engine.run_queued(&l, &root, &log, body, |stage, value| progress(stage, value))
    }

    fn parse<T: for<'de> Deserialize<'de>>(reply: Value) -> AppResult<T> {
        serde_json::from_value(reply).map_err(|e| AppError::Internal(e.to_string()))
    }

    pub fn probe(&self, path: &Path) -> AppResult<Probe> {
        Self::parse(self.call(json!({ "op": "probe", "path": path }), &mut |_, _| {})?)
    }

    pub fn caption_video(&self, path: &Path, seconds: &[u32], progress: &mut dyn FnMut(&str, f64)) -> AppResult<Vec<Caption>> {
        let reply = self.call(json!({ "op": "caption_video", "path": path, "seconds": seconds }), progress)?;
        Self::parse(reply.get("segments").cloned().unwrap_or_default())
    }

    pub fn caption_audio(&self, path: &Path, windows: &[(i64, i64)], progress: &mut dyn FnMut(&str, f64)) -> AppResult<Vec<Caption>> {
        let reply = self.call(json!({ "op": "caption_audio", "path": path, "windows": windows }), progress)?;
        Self::parse(reply.get("segments").cloned().unwrap_or_default())
    }

    pub fn encode(&self, path: &Path, mode: Mode, output: &Path, progress: &mut dyn FnMut(&str, f64)) -> AppResult<Encoded> {
        Self::parse(self.call(json!({ "op": "encode", "path": path, "mode": mode.as_str(), "output": output }), progress)?)
    }

    pub fn search(&self, features: &Path, mode: Mode, query: &str, start_ms: Option<i64>, end_ms: Option<i64>) -> AppResult<Option<Vec<Found>>> {
        let reply = self.call(json!({ "op": "search", "features": features, "mode": mode.as_str(), "query": query, "start_ms": start_ms, "end_ms": end_ms }), &mut |_, _| {})?;
        if reply.get("stale").and_then(Value::as_bool) == Some(true) {
            return Ok(None);
        }
        Self::parse(reply.get("matches").cloned().unwrap_or_default()).map(Some)
    }

    pub fn limits(&self) -> AppResult<Limits> {
        static KNOWN: std::sync::OnceLock<Limits> = std::sync::OnceLock::new();
        if let Some(known) = KNOWN.get() {
            return Ok(*known);
        }
        let limits: Limits = Self::parse(self.call(json!({ "op": "limits" }), &mut |_, _| {})?)?;
        Ok(*KNOWN.get_or_init(|| limits))
    }

    pub fn release(&self) {
        if self.ready() {
            let _ = self.call(json!({ "op": "release" }), &mut |_, _| {});
        }
    }
}

pub fn index_seconds(duration_ms: i64) -> Vec<u32> {
    let total = ((duration_ms.max(1) + 999) / 1000) as u32;
    let mut seconds: Vec<u32> = (1..=total / INDEX_STRIDE_S).map(|k| k * INDEX_STRIDE_S - 1).collect();
    if seconds.last() != Some(&(total - 1)) {
        seconds.push(total - 1);
    }
    seconds
}

pub fn audio_windows(duration_ms: i64, from_ms: i64, to_ms: i64, length_ms: i64) -> Vec<(i64, i64)> {
    let length = length_ms.max(1);
    let overlap = if length == AUDIO_WINDOW_MS { AUDIO_OVERLAP_MS } else { length / 5 };
    let hop = (length - overlap).max(1);
    let end = to_ms.min(duration_ms.max(1));
    let mut out = Vec::new();
    let mut start = from_ms.max(0);
    while start < end {
        out.push((start, (start + length).min(duration_ms.max(1))));
        if start + length >= end {
            break;
        }
        start += hop;
    }
    if out.is_empty() && end > 0 {
        out.push((0, end));
    }
    out
}

pub fn merge(found: &[Found], duration_ms: i64, start_ms: Option<i64>, end_ms: Option<i64>) -> Vec<Match> {
    let low = start_ms.unwrap_or(0).max(0);
    let high = end_ms.unwrap_or(duration_ms).min(duration_ms);
    let mut spans: Vec<Found> = found
        .iter()
        .map(|f| Found { start_ms: f.start_ms.clamp(low, high), end_ms: f.end_ms.clamp(low, high), ..*f })
        .filter(|f| f.end_ms > f.start_ms)
        .collect();
    spans.sort_by(|a, b| b.score.total_cmp(&a.score));
    let mut kept: Vec<Found> = Vec::new();
    for span in spans {
        let duplicate = kept.iter().any(|k| k.window != span.window && overlap(k, &span) >= 0.5);
        if !duplicate {
            kept.push(span);
        }
    }
    kept.into_iter().map(|f| Match { start_ms: f.start_ms, end_ms: f.end_ms, relevance_score: f.score }).collect()
}

fn overlap(a: &Found, b: &Found) -> f64 {
    let inter = (a.end_ms.min(b.end_ms) - a.start_ms.max(b.start_ms)).max(0) as f64;
    let union = (a.end_ms.max(b.end_ms) - a.start_ms.min(b.start_ms)) as f64;
    if union <= 0.0 {
        0.0
    } else {
        inter / union
    }
}

pub fn file_hash(path: &Path) -> AppResult<String> {
    use std::io::Read;
    let mut file = fs::File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 1 << 20];
    loop {
        let read = file.read(&mut buffer)?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    Ok(hex::encode(hasher.finalize()))
}

fn engine_error(kind: &str, reply: &Value) -> AppError {
    let message = reply.get("message").and_then(Value::as_str).unwrap_or("");
    match kind {
        "memory" => AppError::Model(crate::t!("core.perception.memory")),
        "no_stream" | "unreadable" | "bad_request" => AppError::Validation(crate::t!("core.perception.bad_request", detail = message)),
        _ => {
            let unknown = crate::t!("core.perception.unknown_error");
            AppError::Model(crate::t!("core.perception.engine_error", detail = message.lines().next().filter(|l| !l.is_empty()).unwrap_or(&unknown)))
        }
    }
}

#[cfg(test)]
pub fn test_assets(models_dir: &Path) -> Vec<crate::media_harness::TestAsset> {
    let l = layout(models_dir);
    ASSETS.iter().map(|a| crate::media_harness::TestAsset { path: model_path(&l, a), bytes: a.bytes, url: crate::media_harness::mirror_path(a.url), seal: Some((l.base.clone(), a.name.to_string(), a.sha256.to_string())) }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_perception_file_comes_from_the_pinned_mirror_with_a_unique_name() {
        for asset in ASSETS {
            assert!(asset.url.contains("/egedursun/blackshard-models/resolve/0a5f61e046cd13504e635379d70c6e364756452e/perception/"), "{}", asset.name);
            assert!(asset.url.ends_with(asset.path) && asset.sha256.len() == 64 && asset.bytes > 0, "{}", asset.name);
        }
        let names: std::collections::HashSet<_> = ASSETS.iter().map(|a| a.name).collect();
        assert_eq!(names.len(), ASSETS.len(), "partial downloads would collide");
        for licensed in ["yolomt/LICENSE", "lfm2.5-vl-450m/LICENSE", "msclap/LICENSE", "gpt2/LICENSE", "clip/LICENSE", "lighthouse/LICENSE"] {
            assert!(ASSETS.iter().any(|a| a.path.ends_with(licensed)), "{licensed} travels with its model");
        }
    }

    #[test]
    fn the_index_covers_every_second_up_to_the_end() {
        assert_eq!(index_seconds(88_073), vec![15, 31, 47, 63, 79, 88]);
        assert_eq!(index_seconds(64_000), vec![15, 31, 47, 63]);
        assert_eq!(index_seconds(500), vec![0]);
        assert_eq!(audio_windows(26_000, 0, 26_000, AUDIO_WINDOW_MS), vec![(0, 10_000), (8_000, 18_000), (16_000, 26_000)]);
        assert_eq!(audio_windows(500, 0, 500, AUDIO_WINDOW_MS), vec![(0, 500)]);
    }

    #[test]
    fn a_moment_found_in_two_windows_comes_back_once() {
        let f = |window, start_ms, end_ms, score| Found { window, start_ms, end_ms, score };
        let found = [f(0, 100_000, 140_000, 0.9), f(1, 101_000, 141_000, 0.8), f(0, 105_000, 120_000, 0.7), f(1, 5_000, 5_000, 0.6), f(1, 200_000, 260_000, 0.5)];
        let merged = merge(&found, 250_000, None, None);
        assert_eq!(merged.len(), 3, "{merged:?}");
        assert_eq!((merged[0].start_ms, merged[0].relevance_score), (100_000, 0.9));
        assert_eq!((merged[1].start_ms, merged[1].end_ms), (105_000, 120_000), "spans the model gave inside one window stay");
        assert_eq!(merged[2].end_ms, 250_000, "clamped to the media");
        assert!(merge(&found, 250_000, Some(130_000), Some(150_000)).iter().all(|m| m.start_ms >= 130_000 && m.end_ms <= 150_000));
    }
}
