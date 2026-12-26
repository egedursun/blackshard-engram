use std::collections::BTreeSet;
use std::path::PathBuf;

fn root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
}

fn listed() -> BTreeSet<(String, String)> {
    let notices = std::fs::read_to_string(root().join("THIRD_PARTY_NOTICES.md")).expect("run npm run desktop:licences");
    notices
        .lines()
        .filter(|l| l.starts_with("| ") && !l.starts_with("| Component") && !l.starts_with("|---"))
        .filter_map(|l| {
            let cells: Vec<&str> = l.split(" | ").collect();
            let name = cells.first()?.trim_start_matches("| ");
            let name = name.strip_prefix('[').and_then(|n| n.split("](").next()).unwrap_or(name);
            Some((name.replace("\\|", "|"), cells.get(1)?.to_string()))
        })
        .collect()
}

fn cargo_packages() -> BTreeSet<(String, String)> {
    let lock = std::fs::read_to_string(root().join("Cargo.lock")).unwrap();
    let mut out = BTreeSet::new();
    for block in lock.split("[[package]]").skip(1) {
        let field = |key: &str| {
            block
                .lines()
                .find_map(|l| l.strip_prefix(&format!("{key} = \"")))
                .map(|v| v.trim_end_matches('"').to_string())
        };
        if let (Some(name), Some(version), Some(_)) = (field("name"), field("version"), field("source")) {
            out.insert((name, version));
        }
    }
    out
}

fn npm_packages() -> BTreeSet<(String, String)> {
    let lock: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(root().join("../package-lock.json")).unwrap()).unwrap();
    let mut out = BTreeSet::new();
    for (path, p) in lock["packages"].as_object().unwrap() {
        let Some(at) = path.rfind("node_modules/") else { continue };
        if [p["dev"].as_bool(), p["optional"].as_bool(), p["devOptional"].as_bool()].contains(&Some(true)) {
            continue;
        }
        out.insert((
            path[at + "node_modules/".len()..].to_string(),
            p["version"].as_str().unwrap_or_default().to_string(),
        ));
    }
    out
}

#[test]
fn every_shipped_component_is_named_in_the_third_party_notices() {
    let listed = listed();
    let missing: Vec<_> = cargo_packages().into_iter().chain(npm_packages()).filter(|p| !listed.contains(p)).collect();
    assert!(missing.is_empty(), "run npm run desktop:licences; missing: {missing:?}");
    let notices = std::fs::read_to_string(root().join("THIRD_PARTY_NOTICES.md")).unwrap();
    assert!(notices.contains("## License texts"));
    assert!(notices.contains("Apache License") && notices.contains("Permission is hereby granted"));
    for name in ["tauri", "axum", "tokio", "rusqlite", "three", "react"] {
        assert!(listed.iter().any(|(n, _)| n == name), "{name}");
    }
}

#[test]
fn every_game_sound_is_named_with_its_source_and_licence() {
    let notices = std::fs::read_to_string(root().join("THIRD_PARTY_NOTICES.md")).unwrap();
    let list: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(root().join("../src/panel/games/skill3d/sounds.json")).unwrap()).unwrap();
    assert!(notices.contains("## Sounds (the games' own recordings)"));
    for s in list.as_array().unwrap() {
        let id = s["id"].as_str().unwrap();
        let source = s["source"].as_str().unwrap();
        let licence = s["licence"].as_str().unwrap();
        let row = notices
            .lines()
            .find(|l| l.starts_with(&format!("| [{id}: ")))
            .unwrap_or_else(|| panic!("run npm run desktop:licences; missing sound {id}"));
        assert!(row.contains(&format!("]({source})")) && row.ends_with(&format!("| {licence} |")), "{row}");
    }
}

#[test]
fn the_notices_ship_in_the_bundle() {
    let config: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(root().join("tauri.conf.json")).unwrap()).unwrap();
    assert_eq!(config["bundle"]["resources"]["THIRD_PARTY_NOTICES.md"], "licenses/THIRD_PARTY_NOTICES.md");
    let package: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(root().join("../package.json")).unwrap()).unwrap();
    assert_eq!(package["scripts"]["desktop:licences"], "node desktop/release/licences.mjs");
}
