#[path = "build/icons.rs"]
mod icons;

const COMMANDS: &[&str] = &[
    "screen_key_read",
    "screen_key_store",
    "screen_key_clear",
    "screen_notify",
    "screen_notify_permission",
    "screen_admin",
    "screen_world",
    "screen_key_status",
    "screen_open_link",
    "screen_language",
    "screen_autostart",
    "screen_blackshard_front",
    "screen_audio",
];

fn main() {
    for name in ["ENGRAM_WORLD_UPDATE_URL", "ENGRAM_WORLD_UPDATER_PUBKEY"] {
        println!("cargo:rerun-if-env-changed={name}");
    }
    for source in [icons::BIG, icons::SMALL, icons::TRAY, "build/icons.rs"] {
        println!("cargo:rerun-if-changed={source}");
    }
    icons::write(std::path::Path::new(env!("CARGO_MANIFEST_DIR")));
    println!("cargo:rerun-if-changed=../src/names.ts");
    tools();
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(COMMANDS))).expect("tauri build failed")
}

fn tools() {
    let source = std::fs::read_to_string(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../src/names.ts")).expect("the screen's tool names");
    let start = source.find("export const TOOLS").expect("the TOOLS table");
    let table = &source[start..];
    let table = &table[..table.find("\n};").expect("the end of the TOOLS table")];
    let mut rows = Vec::new();
    for line in table.lines().skip(1) {
        let line = line.trim();
        let Some((id, rest)) = line.split_once(": { tr: \"") else { continue };
        let Some((tr, rest)) = rest.split_once("\", en: \"") else { continue };
        let Some((en, _)) = rest.rsplit_once("\" }") else { continue };
        rows.push(format!("    ({:?}, {:?}, {:?}),", id.trim_matches('"'), tr, en));
    }
    assert!(rows.len() > 20, "the TOOLS table was not read");
    let out = std::path::PathBuf::from(std::env::var("OUT_DIR").expect("OUT_DIR")).join("tools.rs");
    std::fs::write(out, format!("pub const TOOLS: &[(&str, &str, &str)] = &[\n{}\n];\n", rows.join("\n"))).expect("tool names");
}
