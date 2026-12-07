use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, SystemTime};

fn link_clang_runtime() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("macos") {
        return;
    }
    let Ok(output) = Command::new("xcrun").args(["clang", "--print-resource-dir"]).output() else { return };
    let dir = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let lib = std::path::Path::new(&dir).join("lib").join("darwin");
    if lib.join("libclang_rt.osx.a").is_file() {
        println!("cargo:rustc-link-search=native={}", lib.display());
        println!("cargo:rustc-link-lib=static=clang_rt.osx");
    }
}

fn app_version() -> String {
    let manifest = std::fs::read_to_string("../package.json").expect("package.json");
    let key = manifest.find("\"version\"").expect("version in package.json");
    let rest = &manifest[key + 9..];
    let start = rest.find('"').expect("version value") + 1;
    let end = start + rest[start..].find('"').expect("version value");
    rest[start..end].to_string()
}

type Groups = HashMap<String, Vec<(SystemTime, PathBuf)>>;

fn newest(dir: &Path) -> SystemTime {
    let mut latest = fs::metadata(dir).and_then(|m| m.modified()).unwrap_or(SystemTime::UNIX_EPOCH);
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            if let Ok(time) = entry.metadata().and_then(|m| m.modified()) {
                latest = latest.max(time);
            }
        }
    }
    latest
}

fn keep_newest(groups: Groups, current: &Path, keep: usize) {
    let cutoff = SystemTime::now() - Duration::from_secs(24 * 60 * 60);
    for (_, mut units) in groups {
        units.sort_by_key(|u| std::cmp::Reverse(u.0));
        for (time, path) in units.into_iter().skip(keep) {
            if time < cutoff && !current.starts_with(&path) {
                let _ = fs::remove_dir_all(&path);
            }
        }
    }
}

fn prune_stale_builds() {
    let Ok(out) = std::env::var("OUT_DIR") else { return };
    let out = PathBuf::from(out);
    let Some(build) = out.ancestors().nth(3) else { return };
    if build.file_name().and_then(|n| n.to_str()) != Some("build") {
        return;
    }
    let Ok(package) = std::env::var("CARGO_PKG_NAME") else { return };
    if let Ok(units) = fs::read_dir(build.join(package)) {
        let mut groups = Groups::new();
        for unit in units.flatten() {
            let fingerprint = unit.path().join("fingerprint");
            let Ok(files) = fs::read_dir(&fingerprint) else { continue };
            let mut names: Vec<String> = files
                .flatten()
                .map(|f| f.file_name().to_string_lossy().into_owned())
                .filter(|n| !n.starts_with("output-") && n != "invoked.timestamp")
                .collect();
            names.sort();
            groups.entry(names.join("|")).or_default().push((newest(&fingerprint), unit.path()));
        }
        keep_newest(groups, &out, 1);
    }
    let Some(profile) = build.parent() else { return };
    let Ok(sessions) = fs::read_dir(profile.join("incremental")) else { return };
    let mut groups = Groups::new();
    for session in sessions.flatten() {
        let name = session.file_name().to_string_lossy().into_owned();
        let Some((krate, _)) = name.rsplit_once('-') else { continue };
        groups.entry(krate.to_string()).or_default().push((newest(&session.path()), session.path()));
    }
    keep_newest(groups, &out, 4);
}

fn main() {
    println!("cargo:rerun-if-changed=../package.json");
    println!("cargo:rustc-env=BLACKSHARD_VERSION={}", app_version());
    prune_stale_builds();
    link_clang_runtime();
    tauri_build::build()
}
