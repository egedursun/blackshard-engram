use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use serde_json::Value;

const MIN_REQUIREMENTS: usize = 967;
const MAX_OPEN: usize = 130;
const ACCEPTANCE: usize = 40;
const STATUSES: [&str; 5] = ["OK", "MISSING", "WRONG", "UNTESTED", "PARTIAL"];
const OWNERS: [&str; 8] = [
    "world-live",
    "world-ux",
    "world-audit-server",
    "world-audit-desktop",
    "world-anims",
    "world-gates",
    "blackshard",
    "manual",
];

fn root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("..")
}

fn trace() -> Value {
    let text = std::fs::read_to_string(root().join("docs").join("spec-trace.json")).expect("docs/spec-trace.json");
    serde_json::from_str(&text).expect("spec-trace.json parses")
}

fn strings(v: &Value, key: &str) -> Vec<String> {
    v[key]
        .as_array()
        .map(|a| a.iter().filter_map(|x| x.as_str().map(str::to_string)).collect())
        .unwrap_or_default()
}

fn id_ok(id: &str) -> bool {
    let digits = |s: &str, n: std::ops::RangeInclusive<usize>| n.contains(&s.len()) && s.bytes().all(|b| b.is_ascii_digit());
    if let Some(rest) = id.strip_prefix('T').or_else(|| id.strip_prefix('A')) {
        return digits(rest, 2..=2);
    }
    if let Some(rest) = id.strip_prefix('B') {
        return matches!(rest.split_once('-'), Some((g, n)) if ["0", "1", "2"].contains(&g) && digits(n, 2..=3));
    }
    if let Some(rest) = id.strip_prefix('R') {
        if let Some((section, n)) = rest.split_once('-') {
            let mut parts = section.split('.');
            let first = parts.next().is_some_and(|p| digits(p, 1..=2));
            let tail: Vec<&str> = parts.collect();
            return first && tail.len() <= 1 && tail.iter().all(|p| digits(p, 1..=2)) && digits(n, 2..=2);
        }
    }
    false
}

pub fn rust_test_exists(source: &str, name: &str) -> bool {
    let lines: Vec<&str> = source.lines().collect();
    for (i, line) in lines.iter().enumerate() {
        let t = line.trim_start();
        let t = t.strip_prefix("pub(crate) ").or_else(|| t.strip_prefix("pub ")).unwrap_or(t);
        let t = t.strip_prefix("async ").unwrap_or(t);
        let Some(rest) = t.strip_prefix("fn ").and_then(|r| r.strip_prefix(name)) else {
            continue;
        };
        if !rest.trim_start().starts_with('(') && !rest.trim_start().starts_with('<') {
            continue;
        }
        for back in lines[i.saturating_sub(6)..i].iter().rev() {
            let b = back.trim();
            if b.starts_with("#[test]") || b.starts_with("#[tokio::test") {
                return true;
            }
            if !b.starts_with("#[") && !b.starts_with("//") {
                break;
            }
        }
    }
    false
}

fn strip_calls(mut head: &str) -> &str {
    while head.ends_with(')') {
        let mut depth = 0;
        let mut cut = None;
        for (i, c) in head.char_indices().rev() {
            match c {
                ')' => depth += 1,
                '(' => {
                    depth -= 1;
                    if depth == 0 {
                        cut = Some(i);
                        break;
                    }
                }
                _ => {}
            }
        }
        match cut {
            Some(i) => head = head[..i].trim_end(),
            None => break,
        }
    }
    head
}

pub fn vitest_test_exists(source: &str, title: &str) -> bool {
    for quote in ['"', '\'', '`'] {
        let needle = format!("{quote}{title}{quote}");
        let mut from = 0;
        while let Some(at) = source[from..].find(&needle) {
            let start = from + at;
            let before = source[..start].trim_end();
            if let Some(head) = before.strip_suffix('(') {
                let head = strip_calls(head.trim_end());
                let word: String = head
                    .chars()
                    .rev()
                    .take_while(|c| c.is_alphanumeric() || *c == '.' || *c == '_')
                    .collect::<String>()
                    .chars()
                    .rev()
                    .collect();
                let call = word.split('.').next().unwrap_or("");
                if call == "it" || call == "test" {
                    return true;
                }
            }
            from = start + 1;
        }
    }
    false
}

fn problems(trace: &Value) -> Vec<String> {
    let root = root();
    let mut cache: HashMap<String, Option<String>> = HashMap::new();
    let mut read = |path: &str| {
        cache
            .entry(path.to_string())
            .or_insert_with(|| std::fs::read_to_string(root.join(path)).ok())
            .clone()
    };
    let mut out = Vec::new();
    let requirements = trace["requirements"].as_array().cloned().unwrap_or_default();
    let mut seen = HashSet::new();
    let mut status_of = HashMap::new();
    for r in &requirements {
        let id = r["id"].as_str().unwrap_or("").to_string();
        let status = r["status"].as_str().unwrap_or("").to_string();
        if !id_ok(&id) {
            out.push(format!("{id}: bad id"));
        }
        if !seen.insert(id.clone()) {
            out.push(format!("{id}: duplicate id"));
        }
        if !STATUSES.contains(&status.as_str()) {
            out.push(format!("{id}: unknown status {status}"));
        }
        let implementing: Vec<(String, String)> = r["impl"]
            .as_array()
            .map(|a| {
                a.iter()
                    .map(|c| (c["at"].as_str().unwrap_or("").to_string(), c["has"].as_str().unwrap_or("").to_string()))
                    .collect()
            })
            .unwrap_or_default();
        let (rust, vitest) = (strings(r, "rust"), strings(r, "vitest"));
        if status == "OK" && rust.is_empty() && vitest.is_empty() {
            out.push(format!("{id}: OK without a covering test"));
        }
        if status == "OK" && implementing.is_empty() {
            out.push(format!("{id}: OK without an implementing location"));
        }
        if let Some(decision) = r.get("decision") {
            if decision.as_str().is_none_or(|d| d.trim().is_empty()) {
                out.push(format!("{id}: an owner decision needs its text"));
            }
        }
        for (at, has) in &implementing {
            match at.rsplit_once(':').and_then(|(p, l)| l.parse::<usize>().ok().map(|l| (p, l))) {
                Some((path, line)) => match read(path) {
                    Some(source) => match source.split('\n').nth(line.wrapping_sub(1)) {
                        Some(text) if line >= 1 => {
                            if has.trim().is_empty() || !text.contains(has.as_str()) {
                                out.push(format!("{id}: {at} no longer holds {}", serde_json::Value::from(has.as_str())));
                            }
                        }
                        _ => out.push(format!("{id}: line out of range: {at}")),
                    },
                    None => out.push(format!("{id}: implementing file missing: {at}")),
                },
                None => out.push(format!("{id}: implementing file missing: {at}")),
            }
        }
        for reference in &rust {
            let found = reference
                .split_once("::")
                .and_then(|(p, n)| read(p).map(|s| rust_test_exists(&s, n)))
                .unwrap_or(false);
            if !found {
                out.push(format!("{id}: Rust test no longer exists: {reference}"));
            }
        }
        for reference in &vitest {
            let found = reference
                .split_once("::")
                .and_then(|(p, n)| read(p).map(|s| vitest_test_exists(&s, n)))
                .unwrap_or(false);
            if !found {
                out.push(format!("{id}: vitest test no longer exists: {reference}"));
            }
        }
        status_of.insert(id, status);
    }
    let acceptance: Vec<String> = requirements
        .iter()
        .filter(|r| r["section"] == "20")
        .filter_map(|r| r["id"].as_str().map(str::to_string))
        .collect();
    let expected: Vec<String> = (1..=ACCEPTANCE).map(|i| format!("T{i:02}")).collect();
    if acceptance != expected {
        out.push(format!("section 20 must list T01..T{ACCEPTANCE} in order"));
    }
    if requirements.len() < MIN_REQUIREMENTS {
        out.push(format!("only {} requirements, at least {MIN_REQUIREMENTS} were traced", requirements.len()));
    }
    let open = trace["open"].as_array().cloned().unwrap_or_default();
    let mut listed = HashSet::new();
    for o in &open {
        let id = o["id"].as_str().unwrap_or("").to_string();
        if !listed.insert(id.clone()) {
            out.push(format!("{id}: listed twice in open"));
        }
        match status_of.get(&id).map(String::as_str) {
            None => out.push(format!("{id}: open entry for an unknown requirement")),
            Some("OK") => out.push(format!("{id}: is OK now, remove it from open")),
            Some(_) => {}
        }
        if !OWNERS.contains(&o["owner"].as_str().unwrap_or("")) {
            out.push(format!("{id}: unknown owner {}", o["owner"]));
        }
        if o["note"].as_str().is_none_or(|n| n.trim().is_empty()) {
            out.push(format!("{id}: open entry needs an owner note"));
        }
    }
    for (id, status) in &status_of {
        if status != "OK" && !listed.contains(id) {
            out.push(format!("{id}: is {status} but not in the open list"));
        }
    }
    if open.len() > MAX_OPEN {
        out.push(format!("the open list grew to {}, the limit is {MAX_OPEN}", open.len()));
    }
    out.sort();
    out
}

#[test]
fn every_requirement_is_ok_or_open_with_an_owner_note_and_every_listed_test_still_exists() {
    assert_eq!(problems(&trace()), Vec::<String>::new());
}

#[test]
fn the_trace_gate_fails_on_an_unlisted_gap_a_stale_entry_a_vanished_test_a_stale_citation_and_a_growing_list() {
    let base = trace();
    let requirements = base["requirements"].as_array().unwrap();
    let gap = requirements.iter().position(|r| r["status"] != "OK").unwrap();
    let ok = requirements.iter().position(|r| r["status"] == "OK" && !strings(r, "rust").is_empty()).unwrap();
    let gap_id = requirements[gap]["id"].as_str().unwrap().to_string();
    let ok_id = requirements[ok]["id"].as_str().unwrap().to_string();

    let mut unlisted = base.clone();
    unlisted["open"].as_array_mut().unwrap().retain(|o| o["id"] != gap_id.as_str());
    assert!(problems(&unlisted)
        .iter()
        .any(|p| p.starts_with(&format!("{gap_id}: is ")) && p.ends_with("but not in the open list")));

    let mut stale = base.clone();
    stale["requirements"][gap]["status"] = "OK".into();
    assert!(problems(&stale).iter().any(|p| p.starts_with(&format!("{gap_id}: is OK now"))));

    let mut vanished = base.clone();
    vanished["requirements"][ok]["rust"] = serde_json::json!(["server/src/tests/body.rs::a_test_that_was_never_written"]);
    assert!(problems(&vanished).contains(&format!(
        "{ok_id}: Rust test no longer exists: server/src/tests/body.rs::a_test_that_was_never_written"
    )));

    let mut decided = base.clone();
    decided["requirements"][gap]["decision"] = " ".into();
    assert!(problems(&decided).contains(&format!("{gap_id}: an owner decision needs its text")));

    let mut cited = base.clone();
    cited["requirements"][ok]["impl"][0]["has"] = "a snippet that no source line holds".into();
    let at = cited["requirements"][ok]["impl"][0]["at"].as_str().unwrap().to_string();
    assert!(problems(&cited).contains(&format!("{ok_id}: {at} no longer holds \"a snippet that no source line holds\"")));

    let mut grown = base.clone();
    for _ in 0..400 {
        grown["open"]
            .as_array_mut()
            .unwrap()
            .push(serde_json::json!({ "id": gap_id, "owner": "world-gates", "note": "x" }));
    }
    assert!(problems(&grown).iter().any(|p| p.starts_with("the open list grew")));
}

#[test]
fn trace_test_names_match_real_declarations_only() {
    assert!(rust_test_exists("#[tokio::test(flavor = \"multi_thread\")]\nasync fn alpha() {}", "alpha"));
    assert!(rust_test_exists("#[test]\n#[ignore]\nfn beta() {}", "beta"));
    assert!(!rust_test_exists("fn gamma() {}\n// gamma", "gamma"));
    assert!(!rust_test_exists("#[test]\nfn gamma_two() {}", "gamma"));
    assert!(vitest_test_exists("it(\"does a thing\", () => {})", "does a thing"));
    assert!(vitest_test_exists("it(`${m.id} stays clear`, () => {})", "${m.id} stays clear"));
    assert!(vitest_test_exists("  test.skip(\n    'later', () => {})", "later"));
    assert!(vitest_test_exists("it.skipIf(!has(id))(\"conditional\", () => {})", "conditional"));
    assert!(!vitest_test_exists("const s = \"does a thing\";", "does a thing"));
}
