const COMMANDS: &[&str] = &[
    "screen_key_read",
    "screen_key_store",
    "screen_key_clear",
    "screen_notify",
    "screen_notify_permission",
    "screen_admin",
];

fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(COMMANDS))).expect("tauri build failed")
}
