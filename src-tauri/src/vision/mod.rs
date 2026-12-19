mod caption;
mod embed;

use std::fs;
use std::path::{Path, PathBuf};

pub use caption::{prepare as prepare_jpeg, CaptionError, Captioner};
pub use embed::{from_blob, to_blob, Embedder};

use crate::error::{AppError, AppResult};

pub const EMBED_MODEL: &str = "siglip2-base-patch16-256";
pub const CAPTION_MODEL: &str = "qwen3-vl-2b-instruct-q4km";
pub const EMBED_DIM: usize = 768;

#[derive(Clone, Copy)]
enum Place {
    File(&'static str),
    Runtime { zip: bool, variant: &'static str },
}

struct Asset {
    id: &'static str,
    url: &'static str,
    bytes: u64,
    sha256: &'static str,
    place: Place,
}

static MODELS: [Asset; 5] = [
    Asset {
        id: "qwen3-vl-2b-q4km",
        url: "https://huggingface.co/egedursun/blackshard-models/resolve/09b1f276df13707ae9258ada17314c126f4ba742/qwen3-vl/Qwen3VL-2B-Instruct-Q4_K_M.gguf",
        bytes: 1_107_409_952,
        sha256: "089d75c52f4b7ffc56ba998ffc50aae89fcafc755f9e7208aacca281dca6c2ae",
        place: Place::File("caption/model.gguf"),
    },
    Asset {
        id: "qwen3-vl-2b-mmproj-q8",
        url: "https://huggingface.co/egedursun/blackshard-models/resolve/09b1f276df13707ae9258ada17314c126f4ba742/qwen3-vl/mmproj-Qwen3VL-2B-Instruct-Q8_0.gguf",
        bytes: 445_053_216,
        sha256: "f9a68fabba69c3b81e153367b2c7521030b0fa8bb0de400c9599c8e6725f9c82",
        place: Place::File("caption/mmproj.gguf"),
    },
    Asset {
        id: "siglip2-vision-fp32",
        url: "https://huggingface.co/egedursun/blackshard-models/resolve/09b1f276df13707ae9258ada17314c126f4ba742/siglip2/vision_model.onnx",
        bytes: 371_992_072,
        sha256: "f5cb16728a704703f05516ded628397e11dbca4de2eb5db04b0c0bcee988aa7a",
        place: Place::File("embed/vision.onnx"),
    },
    Asset {
        id: "siglip2-text-fp16",
        url: "https://huggingface.co/egedursun/blackshard-models/resolve/09b1f276df13707ae9258ada17314c126f4ba742/siglip2/text_model_fp16.onnx",
        bytes: 564_862_230,
        sha256: "80954edffdc689599e5d5bc6a1738380bc9e8139a18e5c8892485f248b6b4890",
        place: Place::File("embed/text.onnx"),
    },
    Asset {
        id: "siglip2-tokenizer",
        url: "https://huggingface.co/egedursun/blackshard-models/resolve/09b1f276df13707ae9258ada17314c126f4ba742/siglip2/tokenizer.json",
        bytes: 34_363_039,
        sha256: "cb9140fae3ac5122c972d37adf83e1248471a38147ad76f8215c8872c6fd8322",
        place: Place::File("embed/tokenizer.json"),
    },
];

#[cfg(all(target_os = "macos", target_arch = "aarch64"))]
static RUNTIMES: &[Asset] = &[Asset {
    id: "llama-b12971-macos-arm64",
    url: "https://huggingface.co/egedursun/blackshard-models/resolve/d88361d7a886a0072a6f720b834b2d6331c1303a/llama.cpp/b12971/llama-b12971-bin-macos-arm64.tar.gz",
    bytes: 17_065_965,
    sha256: "e9d5007b262ca8d363d7832d4e821a5be2bca89e28a675f4c5f02b55c6e7e3f2",
    place: Place::Runtime { zip: false, variant: "metal" },
}];

#[cfg(all(target_os = "macos", target_arch = "x86_64"))]
static RUNTIMES: &[Asset] = &[Asset {
    id: "llama-b12971-macos-x64",
    url: "https://huggingface.co/egedursun/blackshard-models/resolve/d88361d7a886a0072a6f720b834b2d6331c1303a/llama.cpp/b12971/llama-b12971-bin-macos-x64.tar.gz",
    bytes: 12_778_074,
    sha256: "5c168cf6cbdfa6f313794d63116f5d3d983da3ed5d43855a6cef3c3e9370c232",
    place: Place::Runtime { zip: false, variant: "cpu" },
}];

#[cfg(all(target_os = "linux", target_arch = "x86_64"))]
static RUNTIMES: &[Asset] = &[
    Asset {
        id: "llama-b12971-linux-vulkan-x64",
        url: "https://huggingface.co/egedursun/blackshard-models/resolve/d88361d7a886a0072a6f720b834b2d6331c1303a/llama.cpp/b12971/llama-b12971-bin-ubuntu-vulkan-x64.tar.gz",
        bytes: 36_504_629,
        sha256: "d9de39230b12ccd7b698302b7ff9846c2f0f5f8b72527463b07e067cf1dc44fc",
        place: Place::Runtime { zip: false, variant: "vulkan" },
    },
    Asset {
        id: "llama-b12971-linux-cpu-x64",
        url: "https://huggingface.co/egedursun/blackshard-models/resolve/d88361d7a886a0072a6f720b834b2d6331c1303a/llama.cpp/b12971/llama-b12971-bin-ubuntu-x64.tar.gz",
        bytes: 23_770_820,
        sha256: "2a0c28bcf11fcd21335c6eac7d079e9072e40ca47e05bd67d7908cec28bdc1ab",
        place: Place::Runtime { zip: false, variant: "cpu" },
    },
];

#[cfg(all(target_os = "linux", target_arch = "aarch64"))]
static RUNTIMES: &[Asset] = &[
    Asset {
        id: "llama-b12971-linux-vulkan-arm64",
        url: "https://huggingface.co/egedursun/blackshard-models/resolve/d88361d7a886a0072a6f720b834b2d6331c1303a/llama.cpp/b12971/llama-b12971-bin-ubuntu-vulkan-arm64.tar.gz",
        bytes: 29_297_857,
        sha256: "7cf37263ee21cbb3e0fc2a938a815b1c9bc76ac3679a487c97856069d17ff69f",
        place: Place::Runtime { zip: false, variant: "vulkan" },
    },
    Asset {
        id: "llama-b12971-linux-cpu-arm64",
        url: "https://huggingface.co/egedursun/blackshard-models/resolve/d88361d7a886a0072a6f720b834b2d6331c1303a/llama.cpp/b12971/llama-b12971-bin-ubuntu-arm64.tar.gz",
        bytes: 19_311_465,
        sha256: "143c6b6a6522af430474cd10cb3cf3cdf173f7c3fd1cc052190e187cfed6feaf",
        place: Place::Runtime { zip: false, variant: "cpu" },
    },
];

#[cfg(target_os = "windows")]
static RUNTIMES: &[Asset] = &[
    Asset {
        id: "llama-b12971-win-vulkan-x64",
        url: "https://huggingface.co/egedursun/blackshard-models/resolve/d88361d7a886a0072a6f720b834b2d6331c1303a/llama.cpp/b12971/llama-b12971-bin-win-vulkan-x64.zip",
        bytes: 38_595_282,
        sha256: "de77a84be64432f8c1f8108b8c42bcaedebaad2ad194b1f07ea29669e1823e58",
        place: Place::Runtime { zip: true, variant: "vulkan" },
    },
    Asset {
        id: "llama-b12971-win-cpu-x64",
        url: "https://huggingface.co/egedursun/blackshard-models/resolve/d88361d7a886a0072a6f720b834b2d6331c1303a/llama.cpp/b12971/llama-b12971-bin-win-cpu-x64.zip",
        bytes: 25_598_807,
        sha256: "d9daaf3bbfdcc69f6dfe10ec47f7eb25b5f525d72e12e365f0dcc82dd71ec832",
        place: Place::Runtime { zip: true, variant: "cpu" },
    },
];

#[cfg(not(any(
    all(target_os = "macos", any(target_arch = "aarch64", target_arch = "x86_64")),
    all(target_os = "linux", any(target_arch = "aarch64", target_arch = "x86_64")),
    target_os = "windows"
)))]
static RUNTIMES: &[Asset] = &[];

#[derive(Clone, Debug)]
pub struct Layout {
    pub root: PathBuf,
}

impl Layout {
    pub fn new(models_dir: &Path) -> Self {
        Self { root: models_dir.join("vision") }
    }

    fn marker(&self, id: &str) -> PathBuf {
        self.root.join(format!(".{id}.done"))
    }

    fn done(&self, asset: &Asset) -> bool {
        self.marker(asset.id).is_file()
            && match asset.place {
                Place::File(rel) => fs::metadata(self.file(rel)).map(|m| m.is_file() && m.len() == asset.bytes).unwrap_or(false),
                Place::Runtime { variant, .. } => caption::server_exe(&self.root.join("runtime").join(variant)).is_some(),
            }
    }

    pub fn file(&self, rel: &str) -> PathBuf {
        self.root.join(rel)
    }

    pub fn runtime_dirs(&self) -> Vec<(String, PathBuf)> {
        RUNTIMES
            .iter()
            .filter_map(|a| match a.place {
                Place::Runtime { variant, .. } if self.done(a) => Some((variant.to_string(), self.root.join("runtime").join(variant))),
                _ => None,
            })
            .collect()
    }
}

fn assets() -> impl Iterator<Item = &'static Asset> {
    RUNTIMES.iter().chain(MODELS.iter())
}

pub fn supported() -> bool {
    !RUNTIMES.is_empty()
}

pub fn total_bytes() -> u64 {
    assets().map(|a| a.bytes).sum()
}

fn downloads(layout: &Layout) -> PathBuf {
    layout.root.join("downloads")
}

pub fn downloaded_bytes(layout: &Layout) -> u64 {
    let dir = downloads(layout);
    assets()
        .map(|a| {
            if layout.done(a) || fs::metadata(dir.join(format!("{}.bin", a.id))).map(|m| m.len() == a.bytes).unwrap_or(false) {
                a.bytes
            } else {
                crate::fetch::partial_len(&dir, a.id).min(a.bytes)
            }
        })
        .sum()
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub supported: bool,
    pub ready: bool,
    pub downloaded_bytes: u64,
    pub expected_bytes: u64,
    pub downloading: bool,
    pub paused: bool,
    pub required_bytes: u64,
    pub free_bytes: Option<u64>,
}

pub fn status(layout: &Layout, downloading: bool, paused: bool) -> Status {
    let expected = total_bytes();
    let downloaded = downloaded_bytes(layout).min(expected);
    Status {
        supported: supported(),
        ready: installed(layout),
        downloaded_bytes: downloaded,
        expected_bytes: expected,
        downloading,
        paused,
        required_bytes: expected - downloaded,
        free_bytes: crate::fetch::free_space(&layout.root),
    }
}

pub fn discard_partial(layout: &Layout) {
    let _ = fs::remove_dir_all(downloads(layout));
    if let Ok(entries) = fs::read_dir(&layout.root) {
        for entry in entries.flatten() {
            if entry.file_name().to_string_lossy().starts_with("staging-") {
                let _ = fs::remove_dir_all(entry.path());
            }
        }
    }
}

pub fn installed(layout: &Layout) -> bool {
    supported() && assets().all(|a| layout.done(a))
}

pub async fn install(layout: &Layout, progress: &(dyn Fn(&str, u64, u64) + Sync), transfer: Option<&crate::fetch::Transfer>) -> AppResult<()> {
    if !supported() {
        return Err(AppError::Model(crate::t!("core.vision.unsupported_os")));
    }
    fs::create_dir_all(&layout.root)?;
    crate::fetch::ensure_space(&layout.root, total_bytes().saturating_sub(downloaded_bytes(layout)))?;
    let client = crate::fetch::client()?;
    let total = total_bytes();
    let downloads = downloads(layout);
    for asset in assets() {
        if layout.done(asset) {
            continue;
        }
        let base: u64 = assets().filter(|a| layout.done(a)).map(|a| a.bytes).sum();
        let report = |received: u64| progress("download", base + received.min(asset.bytes), total);
        let archive = crate::fetch::download_controlled(&client, asset.url, asset.bytes, asset.sha256, &downloads, asset.id, &report, transfer)
            .await
            .map_err(|e| match e {
                AppError::Validation(_) => AppError::Model(crate::t!("core.vision.verify_failed")),
                other => other,
            })?;
        progress("extract", base + asset.bytes, total);
        let root = layout.root.clone();
        let place = asset.place;
        let id = asset.id;
        let sha256 = asset.sha256;
        tauri::async_runtime::spawn_blocking(move || -> AppResult<()> {
            match place {
                Place::File(rel) => {
                    let target = root.join(rel);
                    if let Some(parent) = target.parent() {
                        fs::create_dir_all(parent)?;
                    }
                    let _ = fs::remove_file(&target);
                    fs::rename(&archive, &target)?;
                    crate::verify::record(&root, id, &target, sha256)?;
                }
                Place::Runtime { zip, variant } => {
                    let staging = root.join(format!("staging-{variant}"));
                    crate::fetch::extract(&archive, zip, &staging)?;
                    let inner = crate::fetch::single_child(&staging).unwrap_or_else(|_| staging.clone());
                    let target = root.join("runtime").join(variant);
                    let _ = fs::remove_dir_all(&target);
                    fs::create_dir_all(root.join("runtime"))?;
                    fs::rename(&inner, &target)?;
                    let _ = fs::remove_dir_all(&staging);
                    let _ = fs::remove_file(&archive);
                }
            }
            fs::write(root.join(format!(".{id}.done")), "ok")?;
            Ok(())
        })
        .await
        .map_err(|e| AppError::Internal(e.to_string()))??;
    }
    for asset in assets() {
        if let Place::File(rel) = asset.place {
            crate::verify::ensure(&layout.root, asset.id, &layout.file(rel), asset.sha256).map_err(|e| match e {
                AppError::Validation(_) => AppError::Model(crate::t!("core.vision.verify_failed")),
                other => other,
            })?;
        }
    }
    let _ = fs::remove_dir_all(&downloads);
    progress("done", total, total);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    mod integration {
        use super::*;

        #[test]
        fn photo_models_count_as_installed_only_while_their_files_are_on_disk() {
            let base = std::env::temp_dir().join(format!("bs-vision-{}", std::process::id()));
            let _ = fs::remove_dir_all(&base);
            let layout = Layout::new(&base);
            fs::create_dir_all(&layout.root).unwrap();
            for asset in assets() {
                fs::write(layout.marker(asset.id), "ok").unwrap();
            }
            assert!(!installed(&layout), "markers without files are not an installed model");
            for asset in assets() {
                let path = match asset.place {
                    Place::File(rel) => layout.file(rel),
                    Place::Runtime { variant, .. } => layout.root.join("runtime").join(variant).join(if cfg!(windows) { "llama-server.exe" } else { "llama-server" }),
                };
                fs::create_dir_all(path.parent().unwrap()).unwrap();
                let bytes = if matches!(asset.place, Place::File(_)) { asset.bytes } else { 1 };
                fs::File::create(&path).unwrap().set_len(bytes).unwrap();
            }
            assert_eq!(installed(&layout), supported());
            let model = layout.file("caption/model.gguf");
            fs::File::create(&model).unwrap().set_len(1).unwrap();
            assert!(!installed(&layout), "a truncated model sends the photo models back to download");
            let _ = fs::remove_dir_all(&base);
        }
    }
}

#[cfg(test)]
mod install_tests {
    use super::*;
    use crate::media_harness::{block_on, mirror_path, place, seams_for, FileServer, Served, TempDir};

    #[test]
    fn photo_helpers_scale_large_pictures_and_round_trip_embeddings() {
        let big = crate::media_harness::png(1024 + 200, 50);
        let small = prepare_jpeg(&big).unwrap();
        let decoded = image::load_from_memory(&small).unwrap();
        assert!(decoded.width() <= 1024);
        assert!(matches!(prepare_jpeg(b"not a photo"), Err(AppError::Validation(_))));
        let v: Vec<f32> = (0..EMBED_DIM).map(|i| i as f32 / 10.0).collect();
        assert_eq!(from_blob(&to_blob(&v)).unwrap(), v);
        assert!(from_blob(&[0u8; 12]).is_none(), "a blob of the wrong size is not an embedding");
    }

    mod integration {
        use super::*;

        #[test]
        fn the_photo_models_download_from_their_pinned_sources_and_refuse_a_tampered_file() {
            let server = FileServer::start();
            let dir = TempDir::new("vision");
            let resources = TempDir::new("vision-res");
            let seams = seams_for(resources.path(), None, Some(&server));
            let layout = Layout::new(dir.path());
            let empty = status(&layout, false, false);
            assert!(!empty.ready && empty.downloaded_bytes == 0 && empty.required_bytes == empty.expected_bytes);
            for asset in MODELS.iter().skip(1) {
                let Place::File(rel) = asset.place else { continue };
                place(&layout.file(rel), asset.bytes);
                fs::write(layout.marker(asset.id), "ok").unwrap();
            }
            let partial = downloaded_bytes(&layout);
            fs::create_dir_all(downloads(&layout)).unwrap();
            fs::write(downloads(&layout).join(format!("{}.part", MODELS[0].id)), vec![0u8; 100]).unwrap();
            assert_eq!(downloaded_bytes(&layout), partial + 100, "a partial file counts towards the download");
            fs::create_dir_all(layout.root.join("staging-metal")).unwrap();
            discard_partial(&layout);
            assert!(!downloads(&layout).exists() && !layout.root.join("staging-metal").exists());
            assert_eq!(downloaded_bytes(&layout), partial);
            for asset in assets() {
                server.put(&mirror_path(asset.url), Served::file(vec![1u8; 1000]));
            }
            let steps = std::sync::Mutex::new(Vec::new());
            let report = |stage: &str, _: u64, _: u64| steps.lock().unwrap().push(stage.to_string());
            let failed = block_on(install(&layout, &report, None));
            if supported() {
                assert!(matches!(&failed, Err(AppError::Model(m)) if *m == crate::t!("core.vision.verify_failed")), "{failed:?}");
                assert!(server.hits().iter().any(|h| h.path.starts_with("huggingface.co/egedursun/blackshard-models/resolve/d88361d7a886a0072a6f720b834b2d6331c1303a/llama.cpp/b12971/")), "the runtime comes from the pinned mirror");
            }
            seams.update(|s| s.free_space = Some(Some(1)));
            let full = block_on(install(&layout, &report, None));
            assert!(matches!(&full, Err(AppError::Validation(_))) || !supported(), "{full:?}");
        }
    }
}
