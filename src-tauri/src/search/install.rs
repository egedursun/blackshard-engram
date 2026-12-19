use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use sha2::{Digest, Sha256};

use super::Paths;
use crate::error::{AppError, AppResult};

const MCP_PYTHON: &str = "3.12";

#[derive(Clone, Copy, PartialEq)]
enum Format {
    Zip,
    #[cfg(not(windows))]
    TarGz,
}

struct Asset {
    id: &'static str,
    url: &'static str,
    bytes: u64,
    sha256: &'static str,
    format: Format,
}

static DISTRIBUTION: Asset = Asset {
    id: "opensearch-3.10.1",
    url: "https://repo1.maven.org/maven2/org/opensearch/distribution/integ-test-zip/opensearch/3.10.1/opensearch-3.10.1.zip",
    bytes: 161_005_703,
    sha256: "258ebf6053b35e22c08f97678ac024341bb656c1b021181fce3817186778f8e6",
    format: Format::Zip,
};

static KNN: Asset = Asset {
    id: "opensearch-knn-3.10.1.0",
    url: "https://repo1.maven.org/maven2/org/opensearch/plugin/opensearch-knn/3.10.1.0/opensearch-knn-3.10.1.0.zip",
    bytes: 6_189_612,
    sha256: "c438f69f3ecf03252a495c3fa5280a5f1c990b176ff369f7afcb09d642ec84f5",
    format: Format::Zip,
};

static SECURITY: Asset = Asset {
    id: "opensearch-security-3.10.1.0",
    url: "https://repo1.maven.org/maven2/org/opensearch/plugin/opensearch-security/3.10.1.0/opensearch-security-3.10.1.0.zip",
    bytes: 65_271_970,
    sha256: "41fc1ffb67882ade90b680ab11b3f131ed0c43786b85d40c4e1335f5e87298f3",
    format: Format::Zip,
};

#[cfg(all(target_os = "macos", target_arch = "aarch64"))]
static JRE: Option<Asset> = Some(Asset {
    id: "temurin-jre-25.0.5.1",
    url: "https://github.com/adoptium/temurin25-binaries/releases/download/jdk-25.0.5.1%2B2/OpenJDK25U-jre_aarch64_mac_hotspot_25.0.5.1_2.tar.gz",
    bytes: 56_303_568,
    sha256: "70adbb3ce5cf924c8b60dd84272fdd5fba6d021014aa0c1f5cf66a198bd270c5",
    format: Format::TarGz,
});

#[cfg(all(target_os = "macos", target_arch = "x86_64"))]
static JRE: Option<Asset> = Some(Asset {
    id: "temurin-jre-25.0.5.1",
    url: "https://github.com/adoptium/temurin25-binaries/releases/download/jdk-25.0.5.1%2B2/OpenJDK25U-jre_x64_mac_hotspot_25.0.5.1_2.tar.gz",
    bytes: 42_215_950,
    sha256: "fac7e81bba96b45cfc3381dbc8bbca6ffd129e3e30aed70493245b61dde7d639",
    format: Format::TarGz,
});

#[cfg(all(target_os = "linux", target_arch = "x86_64"))]
static JRE: Option<Asset> = Some(Asset {
    id: "temurin-jre-25.0.5.1",
    url: "https://github.com/adoptium/temurin25-binaries/releases/download/jdk-25.0.5.1%2B2/OpenJDK25U-jre_x64_linux_hotspot_25.0.5.1_2.tar.gz",
    bytes: 61_751_939,
    sha256: "2edef9e4f81ec5ee426d023336d4cfbd7b4644e99884e7a73a6a867b70b17acf",
    format: Format::TarGz,
});

#[cfg(all(target_os = "linux", target_arch = "aarch64"))]
static JRE: Option<Asset> = Some(Asset {
    id: "temurin-jre-25.0.5.1",
    url: "https://github.com/adoptium/temurin25-binaries/releases/download/jdk-25.0.5.1%2B2/OpenJDK25U-jre_aarch64_linux_hotspot_25.0.5.1_2.tar.gz",
    bytes: 60_526_698,
    sha256: "c6161dcfb365024fbfbcda265343d562d6f821c78dd8e7aeaeaf294893f6ff8b",
    format: Format::TarGz,
});

#[cfg(target_os = "windows")]
static JRE: Option<Asset> = Some(Asset {
    id: "temurin-jre-25.0.5.1",
    url: "https://github.com/adoptium/temurin25-binaries/releases/download/jdk-25.0.5.1%2B2/OpenJDK25U-jre_x64_windows_hotspot_25.0.5.1_2.zip",
    bytes: 58_599_439,
    sha256: "3260a1b9899f30ac80d737daafc053042c525249f52d066101fbf81d78d73f25",
    format: Format::Zip,
});

#[cfg(not(any(
    all(target_os = "macos", any(target_arch = "aarch64", target_arch = "x86_64")),
    all(target_os = "linux", any(target_arch = "aarch64", target_arch = "x86_64")),
    target_os = "windows"
)))]
static JRE: Option<Asset> = None;

fn jre_asset() -> &'static Asset {
    JRE.as_ref().unwrap_or(&DISTRIBUTION)
}

pub fn supported() -> bool {
    JRE.is_some()
}

pub fn download_bytes() -> u64 {
    DISTRIBUTION.bytes + KNN.bytes + SECURITY.bytes + JRE.as_ref().map(|a| a.bytes).unwrap_or(0)
}

fn marker(paths: &Paths, id: &str) -> PathBuf {
    paths.engine.join(format!(".{id}.done"))
}

fn done(paths: &Paths, id: &str) -> bool {
    marker(paths, id).is_file()
}

fn requirements(paths: &Paths) -> Option<PathBuf> {
    let p = paths.resources.join("mcp-requirements.txt");
    p.is_file().then_some(p)
}

fn requirements_stamp(paths: &Paths) -> String {
    let text = requirements(paths).and_then(|p| fs::read(p).ok()).unwrap_or_default();
    format!("mcp-{}", &hex::encode(Sha256::digest(&text))[..16])
}

pub fn mcp_ready(paths: &Paths) -> bool {
    mcp_executable(paths).is_file() && fs::read_to_string(paths.engine.join(".mcp.done")).map(|v| v.trim() == requirements_stamp(paths)).unwrap_or(false)
}

pub fn opensearch_home(paths: &Paths) -> PathBuf {
    paths.engine.join("opensearch")
}

pub fn java_executable(paths: &Paths) -> Option<PathBuf> {
    let root = paths.engine.join("jre");
    let exe = if cfg!(windows) { "java.exe" } else { "java" };
    let candidates = [root.join("Contents").join("Home").join("bin").join(exe), root.join("bin").join(exe)];
    candidates.into_iter().find(|p| p.is_file())
}

pub fn mcp_executable(paths: &Paths) -> PathBuf {
    let env = paths.engine.join("mcp-env");
    if cfg!(windows) {
        env.join("Scripts").join("opensearch-mcp-server-py.exe")
    } else {
        env.join("bin").join("opensearch-mcp-server-py")
    }
}

pub fn installed(paths: &Paths) -> bool {
    let jre_ok = JRE.as_ref().map(|a| done(paths, a.id)).unwrap_or(false);
    jre_ok
        && done(paths, DISTRIBUTION.id)
        && done(paths, KNN.id)
        && done(paths, SECURITY.id)
        && java_executable(paths).is_some()
        && opensearch_home(paths).join("lib").is_dir()
        && mcp_ready(paths)
}

pub fn downloaded_bytes(paths: &Paths) -> u64 {
    let mut total = 0;
    for asset in [Some(&DISTRIBUTION), Some(&KNN), Some(&SECURITY), JRE.as_ref()].into_iter().flatten() {
        if done(paths, asset.id) {
            total += asset.bytes;
        }
    }
    total
}

pub trait Progress: Send + Sync {
    fn report(&self, stage: &str, done: u64, total: u64);
}

async fn download(client: &reqwest::Client, paths: &Paths, asset: &Asset, base: u64, total: u64, progress: &dyn Progress) -> AppResult<PathBuf> {
    let report = |received: u64| progress.report("download", base + received.min(asset.bytes), total);
    crate::fetch::download(client, asset.url, asset.bytes, asset.sha256, &paths.engine.join("downloads"), asset.id, &report)
        .await
        .map_err(|e| match e {
            AppError::Validation(_) => AppError::Model(crate::t!("core.install.download_unverified")),
            other => other,
        })
}

fn extract(archive: &Path, format: Format, into: &Path) -> AppResult<()> {
    crate::fetch::extract(archive, matches!(format, Format::Zip), into)
}

fn single_child(dir: &Path) -> AppResult<PathBuf> {
    crate::fetch::single_child(dir)
}

fn place(paths: &Paths, asset: &Asset, archive: &Path) -> AppResult<()> {
    let staging = paths.engine.join(format!("staging-{}", asset.id));
    extract(archive, asset.format, &staging)?;
    let home = opensearch_home(paths);
    match asset.id {
        id if id == DISTRIBUTION.id => {
            let root = single_child(&staging)?;
            let plugins_keep = home.join("plugins");
            let kept = paths.engine.join("plugins-keep");
            let _ = fs::remove_dir_all(&kept);
            if plugins_keep.is_dir() {
                fs::rename(&plugins_keep, &kept)?;
            }
            let _ = fs::remove_dir_all(&home);
            fs::rename(&root, &home)?;
            if kept.is_dir() {
                let _ = fs::remove_dir_all(home.join("plugins"));
                fs::rename(&kept, home.join("plugins"))?;
            }
        }
        id if id == KNN.id || id == SECURITY.id => {
            let name = if id == KNN.id { "opensearch-knn" } else { "opensearch-security" };
            let target = home.join("plugins").join(name);
            let _ = fs::remove_dir_all(&target);
            fs::create_dir_all(home.join("plugins"))?;
            fs::rename(&staging, &target)?;
            return Ok(());
        }
        _ => {
            let root = single_child(&staging)?;
            let target = paths.engine.join("jre");
            let _ = fs::remove_dir_all(&target);
            fs::rename(&root, &target)?;
        }
    }
    let _ = fs::remove_dir_all(&staging);
    Ok(())
}

fn run_uv(uv: &Path, paths: &Paths, args: &[&str]) -> AppResult<()> {
    let mut command = Command::new(uv);
    command
        .args(args)
        .env("UV_PYTHON_INSTALL_DIR", paths.engine.join("python"))
        .env("UV_CACHE_DIR", paths.engine.join("uv-cache"))
        .env("UV_NO_CONFIG", "1")
        .env_remove("VIRTUAL_ENV")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    let output = command.output().map_err(|e| AppError::Model(crate::t!("core.install.installer_start_failed", error = e)))?;
    if !output.status.success() {
        let detail = String::from_utf8_lossy(&output.stderr);
        let tail: Vec<&str> = detail.lines().rev().take(5).collect();
        return Err(AppError::Model(crate::t!(
            "core.install.bridge_components_failed",
            tail = tail.into_iter().rev().collect::<Vec<_>>().join("\n")
        )));
    }
    Ok(())
}

fn install_mcp(paths: &Paths) -> AppResult<()> {
    let uv = crate::face::uv_path()?;
    let req = requirements(paths).ok_or_else(|| AppError::Model(crate::t!("core.install.requirements_missing")))?;
    let env = paths.engine.join("mcp-env");
    let _ = fs::remove_dir_all(&env);
    let env_s = env.to_string_lossy().into_owned();
    run_uv(&uv, paths, &["venv", "--python", MCP_PYTHON, "--quiet", &env_s])?;
    let python = if cfg!(windows) { env.join("Scripts").join("python.exe") } else { env.join("bin").join("python") };
    let python_s = python.to_string_lossy().into_owned();
    let req_s = req.to_string_lossy().into_owned();
    run_uv(&uv, paths, &["pip", "install", "--quiet", "--require-hashes", "--python", &python_s, "-r", &req_s])?;
    if !mcp_executable(paths).is_file() {
        return Err(AppError::Model(crate::t!("core.install.bridge_failed")));
    }
    fs::write(paths.engine.join(".mcp.done"), requirements_stamp(paths))?;
    let _ = fs::remove_dir_all(paths.engine.join("uv-cache"));
    Ok(())
}

pub async fn install(paths: Paths, progress: &dyn Progress) -> AppResult<()> {
    let jre = JRE.as_ref().ok_or_else(|| AppError::Model(crate::t!("core.install.unsupported_os")))?;
    fs::create_dir_all(&paths.engine)?;
    let client = crate::fetch::client()?;
    let total = download_bytes();
    let order: [&Asset; 4] = [jre, &DISTRIBUTION, &KNN, &SECURITY];
    if !done(&paths, DISTRIBUTION.id) {
        let _ = fs::remove_file(marker(&paths, KNN.id));
        let _ = fs::remove_file(marker(&paths, SECURITY.id));
    }
    let mut base = downloaded_bytes(&paths);
    progress.report("download", base, total);
    for asset in order {
        if done(&paths, asset.id) {
            continue;
        }
        let archive = download(&client, &paths, asset, base, total, progress).await?;
        progress.report("extract", base + asset.bytes, total);
        let p = paths.clone();
        let id = asset.id;
        let job = archive.clone();
        let asset_ref: &'static Asset = match id {
            i if i == DISTRIBUTION.id => &DISTRIBUTION,
            i if i == KNN.id => &KNN,
            i if i == SECURITY.id => &SECURITY,
            _ => jre_asset(),
        };
        tauri::async_runtime::spawn_blocking(move || -> AppResult<()> {
            place(&p, asset_ref, &job)?;
            fs::write(marker(&p, id), "ok")?;
            Ok(())
        })
        .await
        .map_err(|e| AppError::Internal(e.to_string()))??;
        let _ = fs::remove_file(&archive);
        base += asset.bytes;
    }
    if !mcp_ready(&paths) {
        progress.report("runtime", total, total);
        let p = paths.clone();
        tauri::async_runtime::spawn_blocking(move || install_mcp(&p)).await.map_err(|e| AppError::Internal(e.to_string()))??;
    }
    let _ = fs::remove_dir_all(paths.engine.join("downloads"));
    progress.report("done", total, total);
    Ok(())
}

#[cfg(test)]
mod tests {
    mod integration {
        use super::super::*;
        use crate::testdir::TempDir;
        use std::io::Write;

        fn zip_of(path: &Path, files: &[(&str, &str)]) {
            let mut zip = zip::ZipWriter::new(fs::File::create(path).unwrap());
            for (name, body) in files {
                zip.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
                zip.write_all(body.as_bytes()).unwrap();
            }
            zip.finish().unwrap();
        }

        #[test]
        fn a_new_distribution_keeps_the_plugins_and_each_step_is_marked_done() {
            let dir = TempDir::new("install");
            let paths = Paths::new(&dir.join("models"), dir.join("resources"), dir.path());
            fs::create_dir_all(&paths.engine).unwrap();
            assert!(!installed(&paths) && downloaded_bytes(&paths) == 0 && !mcp_ready(&paths));
            assert!(download_bytes() >= DISTRIBUTION.bytes + KNN.bytes + SECURITY.bytes);
            let dist = dir.join("dist.zip");
            zip_of(&dist, &[("opensearch-3.10.1/lib/core.jar", "jar"), ("opensearch-3.10.1/config/jvm.options", "-Xmx1g")]);
            place(&paths, &DISTRIBUTION, &dist).unwrap();
            let home = opensearch_home(&paths);
            assert!(home.join("lib").join("core.jar").is_file() && !paths.engine.join(format!("staging-{}", DISTRIBUTION.id)).exists());
            let knn = dir.join("knn.zip");
            zip_of(&knn, &[("plugin-descriptor.properties", "name=knn")]);
            place(&paths, &KNN, &knn).unwrap();
            assert!(home.join("plugins").join("opensearch-knn").join("plugin-descriptor.properties").is_file());
            zip_of(&dist, &[("opensearch-3.10.1/lib/core.jar", "jar2")]);
            place(&paths, &DISTRIBUTION, &dist).unwrap();
            assert_eq!(fs::read_to_string(home.join("lib").join("core.jar")).unwrap(), "jar2");
            assert!(home.join("plugins").join("opensearch-knn").is_dir(), "an upgraded distribution keeps the installed plugins");
            let broken = dir.join("broken.zip");
            zip_of(&broken, &[("a/x", "1"), ("b/y", "2")]);
            assert!(place(&paths, &DISTRIBUTION, &broken).is_err(), "an archive without one root folder is refused");
            fs::write(marker(&paths, DISTRIBUTION.id), "ok").unwrap();
            assert!(done(&paths, DISTRIBUTION.id) && downloaded_bytes(&paths) == DISTRIBUTION.bytes);
            assert!(java_executable(&paths).is_none());
            let java = paths.engine.join("jre").join("bin").join(if cfg!(windows) { "java.exe" } else { "java" });
            fs::create_dir_all(java.parent().unwrap()).unwrap();
            fs::write(&java, "").unwrap();
            assert_eq!(java_executable(&paths), Some(java));
            fs::create_dir_all(&paths.resources).unwrap();
            fs::write(paths.resources.join("mcp-requirements.txt"), "opensearch-mcp==1 --hash=sha256:00").unwrap();
            let exe = mcp_executable(&paths);
            fs::create_dir_all(exe.parent().unwrap()).unwrap();
            fs::write(&exe, "").unwrap();
            fs::write(paths.engine.join(".mcp.done"), requirements_stamp(&paths)).unwrap();
            assert!(mcp_ready(&paths));
            fs::write(paths.resources.join("mcp-requirements.txt"), "opensearch-mcp==2 --hash=sha256:11").unwrap();
            assert!(!mcp_ready(&paths), "new pinned requirements reinstall the bridge");
        }
    }
}
