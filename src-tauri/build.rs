use std::process::Command;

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

fn main() {
    println!("cargo:rerun-if-changed=../package.json");
    println!("cargo:rustc-env=BLACKSHARD_VERSION={}", app_version());
    link_clang_runtime();
    tauri_build::build()
}
