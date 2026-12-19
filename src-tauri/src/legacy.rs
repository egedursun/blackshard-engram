use std::fs;
use std::path::{Path, PathBuf};

pub const IDENTIFIER: &str = "com.blackshard.desktop";
#[cfg(test)]
pub const DEV_IDENTIFIER: &str = "com.blackshard.desktop.dev";
const LEGACY_IDENTIFIER: &str = "com.blackshard.app";

const PYTHON_ENVIRONMENTS: &[&str] = &[
    "models/face/env",
    "models/face/python",
    "models/face/.runtime.done",
    "models/face/.sources.done",
    "models/search/mcp-env",
    "models/search/python",
    "models/search/.mcp.done",
];

pub fn migrate() {
    let mut roots: Vec<PathBuf> = [dirs::data_dir(), dirs::data_local_dir()].into_iter().flatten().collect();
    if cfg!(target_os = "macos") {
        if let Some(home) = dirs::home_dir() {
            roots.push(home.join("Library").join("WebKit"));
        }
    }
    roots.sort();
    roots.dedup();
    for root in roots {
        migrate_root(&root);
    }
}

fn migrate_root(root: &Path) {
    let old = root.join(LEGACY_IDENTIFIER);
    let new = root.join(IDENTIFIER);
    if !old.is_dir() || new.exists() {
        return;
    }
    if fs::rename(&old, &new).is_ok() {
        for entry in PYTHON_ENVIRONMENTS {
            let path = new.join(entry);
            let _ = fs::remove_dir_all(&path).or_else(|_| fs::remove_file(&path));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn identifier_matches_tauri_config() {
        let config: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        assert_eq!(config["identifier"], IDENTIFIER);
        let dev: serde_json::Value = serde_json::from_str(include_str!("../tauri.dev.conf.json")).unwrap();
        assert_eq!(dev["identifier"], DEV_IDENTIFIER);
        assert_ne!(DEV_IDENTIFIER, IDENTIFIER);
    }

    mod integration {
        use super::*;

        #[test]
        fn moves_the_legacy_folder_and_drops_python_environments() {
            let root = std::env::temp_dir().join(format!("bs-legacy-{}", std::process::id()));
            let _ = fs::remove_dir_all(&root);
            let old = root.join(LEGACY_IDENTIFIER);
            for dir in ["models/face/env/bin", "models/face/python", "models/face/root/lam/model_zoo", "models/search/mcp-env/bin", "users/abc"] {
                fs::create_dir_all(old.join(dir)).unwrap();
            }
            fs::write(old.join("models/face/.runtime.done"), b"x").unwrap();
            fs::write(old.join("models/face/root/lam/model_zoo/weights.pkl"), b"w").unwrap();
            fs::write(old.join("models/face/.lam-model.safetensors.done"), b"x").unwrap();
            fs::write(old.join("models/search/.mcp.done"), b"x").unwrap();
            fs::write(old.join("models/ggml-large-v3-turbo-q5_0.bin"), b"model").unwrap();
            fs::write(old.join("profiles.db"), b"db").unwrap();

            migrate_root(&root);

            let new = root.join(IDENTIFIER);
            assert!(!old.exists());
            assert!(new.join("profiles.db").is_file() && new.join("users/abc").is_dir());
            assert!(new.join("models/ggml-large-v3-turbo-q5_0.bin").is_file());
            assert!(new.join("models/face/.lam-model.safetensors.done").is_file());
            assert!(new.join("models/face/root/lam/model_zoo/weights.pkl").is_file(), "downloaded model weights survive the move");
            for entry in PYTHON_ENVIRONMENTS {
                assert!(!new.join(entry).exists(), "{entry} should be rebuilt after the move");
            }
            migrate_root(&root);
            assert!(new.join("profiles.db").is_file());
            fs::remove_dir_all(&root).unwrap();
        }
    }
}
