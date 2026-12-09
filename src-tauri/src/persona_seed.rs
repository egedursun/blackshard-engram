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

fn memory_spec(raw: &str) -> String {
    let raw = raw.trim().replace('–', "-");
    let pair = |s: &str| s.split_once('-').map(|(a, b)| (a.trim().to_string(), b.trim().to_string())).unwrap_or_else(|| panic!("aralık: {raw}"));
    if let Some(ages) = raw.strip_suffix(" yaşlarında") {
        let (a, b) = pair(ages);
        return format!("age:{a}-{b}");
    }
    if let Some(age) = raw.strip_suffix(" yaşında") {
        return format!("age:{age}");
    }
    if let Some(years) = raw.strip_suffix(" arası") {
        let (a, b) = pair(years);
        return format!("{a}..{b}");
    }
    if let Some(years) = raw.strip_suffix(" kışı") {
        let (_, b) = pair(years);
        return format!("{b}-winter");
    }
    for (suffix, season) in [(" ilkbaharı", "spring"), (" yazı", "summer"), (" sonbaharı", "autumn")] {
        if let Some(year) = raw.strip_suffix(suffix) {
            return format!("{year}-{season}");
        }
    }
    let parts: Vec<&str> = raw.split('.').collect();
    match parts.as_slice() {
        [d, m, y] => format!("{y}-{m}-{d}"),
        [m, y] => format!("{y}-{m}"),
        [y] => y.to_string(),
        _ => panic!("anı tarihi: {raw}"),
    }
}

fn parse_memories(text: &str) -> Vec<(usize, String, String)> {
    let mut out: Vec<(usize, String, String)> = Vec::new();
    let mut lines = text.lines().peekable();
    while let Some(line) = lines.next() {
        if let Some(number) = line.strip_prefix("Anı No: ") {
            let date_line = lines.next().expect("memory date line");
            let raw = date_line.strip_prefix("Anı tarihi: ").expect("memory date prefix");
            out.push((number.trim().parse().expect("memory number"), memory_spec(raw), String::new()));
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
    let whens: Vec<memory::When> = memories.iter().map(|(n, spec, _)| memory::resolve(spec, Some(BIRTH_DATE)).unwrap_or_else(|e| panic!("memory {n} ({spec}): {e:?}"))).collect();
    assert!(whens.iter().filter(|w| w.precision != memory::Precision::Day).count() >= 50, "eski anıların bir kısmı belirsiz tarihli olmalı");
    let mut texts: Vec<&str> = memories.iter().map(|m| m.2.as_str()).collect();
    texts.sort_unstable();
    texts.dedup();
    assert_eq!(texts.len(), memories.len(), "memory texts must be unique");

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
        let remembered: std::collections::HashMap<String, (String, String)> = {
            let mut stmt = conn.prepare("SELECT COALESCE(edited_text, raw_text), id, date_spec FROM memories WHERE trim(COALESCE(edited_text, raw_text, '')) <> ''").unwrap();
            let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, (r.get::<_, String>(1)?, r.get::<_, String>(2)?)))).unwrap();
            rows.map(Result::unwrap).collect()
        };
        let new_answers: Vec<usize> = (0..answers.len()).filter(|&i| !answered.contains(&questions[i].0)).collect();
        let new_memories: Vec<usize> = (0..memories.len()).filter(|&i| !remembered.contains_key(&memories[i].2)).collect();
        let redated: Vec<(String, usize)> = (0..memories.len())
            .filter_map(|i| remembered.get(&memories[i].2).filter(|(_, spec)| *spec != whens[i].spec).map(|(id, _)| (id.clone(), i)))
            .collect();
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
        for &i in &new_memories {
            let text = &memories[i].2;
            memory::set_manual_text(&conn, crate::memory::Book::Memories, &crate::commands::common::new_id(), &whens[i], text, crate::commands::common::word_count(text), at()).unwrap();
        }
        for (id, i) in &redated {
            memory::set_when(&conn, crate::memory::Book::Memories, id, &whens[*i], now).unwrap();
        }
        conn.execute_batch("COMMIT").unwrap();
        let stored_answers: i64 = conn.query_row("SELECT COUNT(*) FROM answers WHERE trim(COALESCE(edited_text, raw_text, '')) <> ''", [], |r| r.get(0)).unwrap();
        let stored_memories: i64 = conn.query_row("SELECT COUNT(*) FROM memories WHERE trim(COALESCE(edited_text, raw_text, '')) <> ''", [], |r| r.get(0)).unwrap();
        assert_eq!(stored_answers as usize, questions.len());
        assert_eq!(stored_memories, 1000);
        drop(conn);
        state.sign_out().unwrap();
        println!(
            "topped up {NAME}: added {} answers and {} memories, re-dated {} memories; now {stored_answers} answers, {stored_memories} memories",
            new_answers.len(),
            new_memories.len(),
            redated.len()
        );
        return;
    }
    let span = 240 * DAY_MS;
    let start = now - span;
    let profile = state.create_profile(NAME, BIRTH_DATE, crate::profiles::Gender::Female, PERSONA_PASSWORD, crate::i18n::Lang::Tr, start).unwrap();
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
    let mut memory_iter = memories.iter().zip(&whens);
    let add_memory = |conn: &rusqlite::Connection, text: &str, when: &memory::When, at: i64| {
        memory::set_manual_text(conn, crate::memory::Book::Memories, &crate::commands::common::new_id(), when, text, crate::commands::common::word_count(text), at).unwrap();
    };
    for (i, (_, _, body)) in answers.iter().enumerate() {
        db::set_manual_text(&conn, &questions[i].0, body, crate::commands::common::word_count(body), at()).unwrap();
        if i % 7 < 5 {
            if let Some(((_, _, text), when)) = memory_iter.next() {
                add_memory(&conn, text, when, at());
            }
        }
    }
    for ((_, _, text), when) in memory_iter {
        add_memory(&conn, text, when, at());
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

#[derive(serde::Deserialize)]
struct SeedPeople {
    people: Vec<crate::people::PersonInput>,
    anecdotes: Vec<SeedAnecdote>,
}

#[derive(serde::Deserialize)]
struct SeedAnecdote {
    teller: String,
    when: String,
    text: String,
}

fn load_people_seed() -> (Vec<crate::people::PersonInput>, Vec<SeedAnecdote>, Vec<memory::When>) {
    let seed: SeedPeople = serde_json::from_str(&std::fs::read_to_string(persona_dir().join("people.json")).unwrap()).unwrap();
    let people: Vec<crate::people::PersonInput> = seed.people.into_iter().map(|p| crate::people::clean(p).unwrap()).collect();
    let names: HashSet<&str> = people.iter().map(|p| p.name.as_str()).collect();
    assert_eq!(names.len(), people.len(), "people in the seed have distinct names");
    let whens: Vec<memory::When> = seed.anecdotes.iter().map(|a| memory::resolve(&a.when, Some(BIRTH_DATE)).unwrap_or_else(|e| panic!("{} ({}): {e:?}", a.teller, a.when))).collect();
    let mut texts = HashSet::new();
    for a in &seed.anecdotes {
        assert!(names.contains(a.teller.as_str()), "teller {} is in the people list", a.teller);
        assert!(!a.text.trim().is_empty() && a.text.chars().count() <= crate::commands::common::MAX_EDIT_CHARS);
        assert!(texts.insert(a.text.trim()), "anecdote texts are unique");
    }
    (people, seed.anecdotes, whens)
}

#[test]
fn the_people_seed_of_persona_001_is_valid() {
    let (people, anecdotes, _) = load_people_seed();
    assert!(people.len() >= 10 && anecdotes.len() >= 30);
    assert!(people.iter().all(|p| anecdotes.iter().any(|a| a.teller == p.name)), "everyone in the seed tells at least one anecdote");
}

#[test]
#[ignore]
fn seed_persona_001_people() {
    let (people, anecdotes, whens) = load_people_seed();
    let seed = SeedPeople { people: Vec::new(), anecdotes };

    let state = AppState::open(dev_data_dir()).unwrap();
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis() as i64;
    let profile = state.list_profiles().unwrap().into_iter().find(|p| p.display_name == NAME).expect("seed the persona first with seed_persona_001");
    state.sign_in(&profile.id, PERSONA_PASSWORD, now).unwrap();
    let data = state.active_data().unwrap();
    let conn = data.conn().unwrap();
    let existing: std::collections::HashMap<String, String> = crate::people::list(&conn).unwrap().into_iter().map(|p| (p.name, p.id)).collect();
    let told: HashSet<String> = memory::list_entries(&conn, memory::Book::Anecdotes).unwrap().into_iter().filter_map(|a| a.edited_text.or(a.raw_text)).collect();
    let span = 30 * DAY_MS;
    let total = (people.len() + seed.anecdotes.len()) as i64;
    let mut step = 0i64;
    let mut at = || {
        step += 1;
        now - span + span * step / (total + 1)
    };
    conn.execute_batch("BEGIN").unwrap();
    let mut ids: std::collections::HashMap<String, String> = std::collections::HashMap::new();
    let mut added_people = 0;
    for person in &people {
        let id = match existing.get(&person.name) {
            Some(id) => id.clone(),
            None => {
                added_people += 1;
                crate::people::create(&conn, person, "manual", at()).unwrap()
            }
        };
        ids.insert(person.name.clone(), id);
    }
    let mut added_anecdotes = 0;
    for (a, when) in seed.anecdotes.iter().zip(&whens) {
        if told.contains(a.text.trim()) {
            continue;
        }
        let id = crate::commands::common::new_id();
        memory::set_manual_text(&conn, memory::Book::Anecdotes, &id, when, a.text.trim(), crate::commands::common::word_count(&a.text), at()).unwrap();
        crate::people::set_teller(&conn, &id, &ids[&a.teller]).unwrap();
        added_anecdotes += 1;
    }
    conn.execute_batch("COMMIT").unwrap();
    let tellers = crate::people::tellers(&conn).unwrap();
    let stored = memory::list_entries(&conn, memory::Book::Anecdotes).unwrap();
    for a in &seed.anecdotes {
        let row = stored.iter().find(|r| r.edited_text.as_deref().or(r.raw_text.as_deref()) == Some(a.text.trim())).expect("anecdote stored");
        assert_eq!(tellers.get(&row.id).map(|t| t.name.as_str()), Some(a.teller.as_str()), "anecdote keeps its teller");
    }
    drop(conn);
    state.sign_out().unwrap();
    println!("{NAME}: added {added_people} people and {added_anecdotes} anecdotes; {} people and {} anecdotes from the seed are in place", people.len(), seed.anecdotes.len());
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
