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
];

fn main() {
    for name in ["ENGRAM_WORLD_UPDATE_URL", "ENGRAM_WORLD_UPDATER_PUBKEY"] {
        println!("cargo:rerun-if-env-changed={name}");
    }
    for source in [icons::BIG, icons::SMALL, icons::TRAY, "build/icons.rs"] {
        println!("cargo:rerun-if-changed={source}");
    }
    icons::write(std::path::Path::new(env!("CARGO_MANIFEST_DIR")));
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(COMMANDS))).expect("tauri build failed")
}
