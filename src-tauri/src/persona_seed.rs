use std::collections::HashSet;
use std::path::{Path, PathBuf};

use crate::state::AppState;
use crate::{db, memory};

pub const PERSONA_PASSWORD: &str = "Deniz-Aksu-1988";
const NAME: &str = "Deniz Leyla Aksu";
const BIRTH_DATE: &str = "1988-11-17";
const DAY_MS: i64 = 86_400_000;

fn persona_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../examples/personas/001")
}

fn dev_data_dir() -> PathBuf {
    std::env::var("BS_DATA_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|_| dirs::data_dir().expect("data dir").join(crate::legacy::DEV_IDENTIFIER))
}

fn normalize(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ").trim_end_matches('?').to_lowercase()
}

fn paragraphs(body: &str) -> String {
    body.split("\n\n").map(str::trim).filter(|p| !p.is_empty()).collect::<Vec<_>>().join("\n\n")
}

fn parse_answers(text: &str) -> Vec<(usize, String, String)> {
    let mut out: Vec<(usize, String, String)> = Vec::new();
    for line in text.lines() {
        if let Some(rest) = line.strip_prefix("Soru ") {
            if let Some((number, question)) = rest.split_once(": ") {
                if let Ok(n) = number.parse() {
                    out.push((n, question.trim().to_string(), String::new()));
                    continue;
                }
            }
        }
        if let Some(last) = out.last_mut() {
            last.2.push_str(line);
            last.2.push('\n');
        }
    }
    out.into_iter()
        .map(|(n, q, body)| {
            let body = body.trim_start().strip_prefix("Cevap:").unwrap_or_else(|| panic!("answer {n} has no Cevap")).to_string();
            (n, q, paragraphs(&body))
        })
        .collect()
}

fn parse_memories(text: &str) -> Vec<(usize, String, String)> {
    let mut out: Vec<(usize, String, String)> = Vec::new();
    let mut lines = text.lines().peekable();
    while let Some(line) = lines.next() {
        if let Some(number) = line.strip_prefix("Anı No: ") {
            let date_line = lines.next().expect("memory date line");
            let raw = date_line.strip_prefix("Anı tarihi: ").expect("memory date prefix").trim();
            let (d, rest) = raw.split_once('.').expect("day");
            let (m, y) = rest.split_once('.').expect("month");
            out.push((number.trim().parse().expect("memory number"), format!("{y}-{m}-{d}"), String::new()));
            continue;
        }
        if let Some(last) = out.last_mut() {
            last.2.push_str(line);
            last.2.push('\n');
        }
    }
    out.into_iter().map(|(n, date, body)| (n, date, paragraphs(&body))).collect()
}

#[cfg(unix)]
fn share_models(data_dir: &Path) {
    let models = data_dir.join("models");
    if std::fs::symlink_metadata(&models).is_ok() {
        return;
    }
    let root = dirs::data_dir().expect("data dir");
    let Some(source) = [crate::legacy::IDENTIFIER, "com.blackshard.app"].iter().map(|id| root.join(id).join("models")).find(|p| p.is_dir()) else { return };
    std::fs::create_dir_all(data_dir).unwrap();
    let args: &[&str] = if cfg!(target_os = "macos") { &["-Rc"] } else { &["-a", "--reflink=auto"] };
    let status = std::process::Command::new("cp").args(args).arg(&source).arg(&models).status().unwrap();
    assert!(status.success(), "copying models failed");
    for derived in ["face/env", "face/python", "face/root", "face/.runtime.done", "face/.sources.done", "search/mcp-env", "search/python", "search/.mcp.done"] {
        let path = models.join(derived);
        let _ = std::fs::remove_dir_all(&path).or_else(|_| std::fs::remove_file(&path));
    }
    println!("models: copied from {}", source.display());
}

#[test]
#[ignore]
fn seed_persona_001() {
    let questions: serde_json::Value = serde_json::from_str(crate::i18n::question_set(crate::i18n::Lang::Tr)).unwrap();
    let questions: Vec<(String, String)> = questions["questions"]
        .as_array()
        .unwrap()
        .iter()
        .map(|q| (q["id"].as_str().unwrap().to_string(), q["text"].as_str().unwrap().to_string()))
        .collect();
    let answers = parse_answers(&std::fs::read_to_string(persona_dir().join("question_answers_1-1968.txt")).unwrap());
    let memories = parse_memories(&std::fs::read_to_string(persona_dir().join("memories_1-1000.txt")).unwrap());
    assert_eq!(answers.len(), questions.len(), "every question has an answer");
    assert_eq!(memories.len(), 1000);
    for (i, (n, question, body)) in answers.iter().enumerate() {
        assert_eq!(*n, i + 1, "answer numbering");
        assert_eq!(normalize(question), normalize(&questions[i].1), "question {n} does not match {}", questions[i].0);
        assert!(!body.is_empty() && body.chars().count() <= crate::commands::common::MAX_EDIT_CHARS);
    }
    let mut dates: Vec<&str> = memories.iter().map(|m| m.1.as_str()).collect();
    dates.sort_unstable();
    dates.dedup();
    assert_eq!(dates.len(), memories.len(), "memory dates must be unique");

    let data_dir = dev_data_dir();
    #[cfg(unix)]
    share_models(&data_dir);
    let state = AppState::open(data_dir.clone()).unwrap();
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis() as i64;
    if let Some(existing) = state.list_profiles().unwrap().into_iter().find(|p| p.display_name == NAME) {
        state.sign_in(&existing.id, PERSONA_PASSWORD, now).unwrap();
        let data = state.active_data().unwrap();
        let conn = data.conn().unwrap();
        let filled = |sql: &str| -> HashSet<String> {
            let mut stmt = conn.prepare(sql).unwrap();
            let rows = stmt.query_map([], |r| r.get::<_, String>(0)).unwrap();
            rows.map(Result::unwrap).collect()
        };
        let answered = filled("SELECT question_id FROM answers WHERE trim(COALESCE(edited_text, raw_text, '')) <> ''");
        let remembered = filled("SELECT memory_date FROM memories WHERE trim(COALESCE(edited_text, raw_text, '')) <> ''");
        let new_answers: Vec<usize> = (0..answers.len()).filter(|&i| !answered.contains(&questions[i].0)).collect();
        let new_memories: Vec<&(usize, String, String)> = memories.iter().filter(|m| !remembered.contains(&m.1)).collect();
        let span = 14 * DAY_MS;
        let total = (new_answers.len() + new_memories.len()) as i64;
        let mut step = 0i64;
        let mut at = || {
            step += 1;
            now - span + span * step / (total + 1)
        };
        conn.execute_batch("BEGIN").unwrap();
        for &i in &new_answers {
            let body = &answers[i].2;
            db::set_manual_text(&conn, &questions[i].0, body, crate::commands::common::word_count(body), at()).unwrap();
        }
        for (_, date, text) in &new_memories {
            memory::validate_memory_date(date, Some(BIRTH_DATE)).unwrap();
            memory::set_manual_text(&conn, date, text, crate::commands::common::word_count(text), at()).unwrap();
        }
        conn.execute_batch("COMMIT").unwrap();
        let stored_answers: i64 = conn.query_row("SELECT COUNT(*) FROM answers WHERE trim(COALESCE(edited_text, raw_text, '')) <> ''", [], |r| r.get(0)).unwrap();
        let stored_memories: i64 = conn.query_row("SELECT COUNT(*) FROM memories WHERE trim(COALESCE(edited_text, raw_text, '')) <> ''", [], |r| r.get(0)).unwrap();
        assert_eq!(stored_answers as usize, questions.len());
        assert_eq!(stored_memories, 1000);
        drop(conn);
        state.sign_out().unwrap();
        println!("topped up {NAME}: added {} answers and {} memories; now {stored_answers} answers, {stored_memories} memories", new_answers.len(), new_memories.len());
        return;
    }
    let span = 240 * DAY_MS;
    let start = now - span;
    let profile = state.create_profile(NAME, BIRTH_DATE, PERSONA_PASSWORD, crate::i18n::Lang::Tr, start).unwrap();
    state.sign_in(&profile.id, PERSONA_PASSWORD, now).unwrap();
    let data = state.active_data().unwrap();
    let conn = data.conn().unwrap();
    conn.execute_batch("BEGIN").unwrap();
    let total = (answers.len() + memories.len()) as i64;
    let mut step = 0i64;
    let mut at = || {
        step += 1;
        start + span * step / (total + 1) + (step * 7_919 % 3_600_000)
    };
    let mut memory_iter = memories.iter();
    for (i, (_, _, body)) in answers.iter().enumerate() {
        db::set_manual_text(&conn, &questions[i].0, body, crate::commands::common::word_count(body), at()).unwrap();
        if i % 7 < 5 {
            if let Some((_, date, text)) = memory_iter.next() {
                memory::validate_memory_date(date, Some(BIRTH_DATE)).unwrap();
                memory::set_manual_text(&conn, date, text, crate::commands::common::word_count(text), at()).unwrap();
            }
        }
    }
    for (_, date, text) in memory_iter {
        memory::validate_memory_date(date, Some(BIRTH_DATE)).unwrap();
        memory::set_manual_text(&conn, date, text, crate::commands::common::word_count(text), at()).unwrap();
    }
    conn.execute_batch("COMMIT").unwrap();
    let stored_answers: i64 = conn.query_row("SELECT COUNT(*) FROM answers WHERE edited_text IS NOT NULL OR raw_text IS NOT NULL", [], |r| r.get(0)).unwrap();
    let stored_memories: i64 = conn.query_row("SELECT COUNT(*) FROM memories WHERE edited_text IS NOT NULL OR raw_text IS NOT NULL", [], |r| r.get(0)).unwrap();
    assert_eq!(stored_answers as usize, questions.len());
    assert_eq!(stored_memories, 1000);
    drop(conn);
    state.sign_out().unwrap();
    println!("seeded {NAME} ({}) into {}: {stored_answers} answers, {stored_memories} memories", profile.id, data_dir.display());
}

#[test]
#[ignore]
fn verify_persona_001_login() {
    let state = AppState::open(dev_data_dir()).unwrap();
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis() as i64;
    let profile = state.list_profiles().unwrap().into_iter().find(|p| p.display_name == NAME).expect("persona exists");
    state.sign_in(&profile.id, PERSONA_PASSWORD, now).expect("persona password works");
    state.sign_out().unwrap();
    println!("login ok for {NAME}");
}
