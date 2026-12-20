use std::collections::HashMap;

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};

pub const MAX_DATES: usize = 20;
pub const MAX_CONTACTS: usize = 40;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PersonDate {
    pub label: String,
    pub year: Option<i32>,
    pub month: u32,
    pub day: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Contact {
    pub kind: String,
    pub label: Option<String>,
    pub value: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PersonInput {
    pub name: String,
    pub nickname: Option<String>,
    pub relation: Option<String>,
    pub title: Option<String>,
    pub organization: Option<String>,
    pub description: Option<String>,
    #[serde(default)]
    pub rol: Option<String>,
    #[serde(default)]
    pub yakinlik: Option<String>,
    #[serde(default)]
    pub dates: Vec<PersonDate>,
    #[serde(default)]
    pub contacts: Vec<Contact>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PersonRow {
    pub id: String,
    pub name: String,
    pub nickname: Option<String>,
    pub relation: Option<String>,
    pub title: Option<String>,
    pub organization: Option<String>,
    pub description: Option<String>,
    pub rol: Option<String>,
    pub yakinlik: Option<String>,
    pub source: String,
    pub has_voice: bool,
    pub dates: Vec<PersonDate>,
    pub contacts: Vec<Contact>,
    pub experiences: i64,
    pub last_talked: Option<String>,
    pub anecdotes: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

fn invalid(message: String) -> AppError {
    AppError::Validation(message)
}

fn optional(value: Option<String>, max: usize, refused: fn() -> String) -> AppResult<Option<String>> {
    let value = value.map(|v| v.split_whitespace().collect::<Vec<_>>().join(" ")).filter(|v| !v.is_empty());
    if value.as_ref().is_some_and(|v| v.chars().count() > max) {
        return Err(invalid(refused()));
    }
    Ok(value)
}

fn days_in(year: Option<i32>, month: u32) -> u32 {
    match month {
        2 => match year {
            Some(y) if !((y % 4 == 0 && y % 100 != 0) || y % 400 == 0) => 28,
            _ => 29,
        },
        4 | 6 | 9 | 11 => 30,
        _ => 31,
    }
}

pub fn clean(input: PersonInput) -> AppResult<PersonInput> {
    let name = input.name.split_whitespace().collect::<Vec<_>>().join(" ");
    if name.is_empty() || name.chars().count() > 120 {
        return Err(invalid(crate::t!("core.people.invalid_name")));
    }
    let description = input.description.map(|d| d.trim().to_string()).filter(|d| !d.is_empty());
    if description.as_ref().is_some_and(|d| d.chars().count() > 8000) {
        return Err(invalid(crate::t!("core.people.description_too_long")));
    }
    if input.dates.len() > MAX_DATES {
        return Err(invalid(crate::t!("core.people.too_many_dates")));
    }
    if input.contacts.len() > MAX_CONTACTS {
        return Err(invalid(crate::t!("core.people.too_many_contacts")));
    }
    let mut dates = Vec::with_capacity(input.dates.len());
    for date in input.dates {
        let label = date.label.split_whitespace().collect::<Vec<_>>().join(" ");
        if label.is_empty() || label.chars().count() > 60 {
            return Err(invalid(crate::t!("core.people.invalid_date_label")));
        }
        if date.year.is_some_and(|y| !(1800..=9999).contains(&y)) || !(1..=12).contains(&date.month) || date.day == 0 || date.day > days_in(date.year, date.month) {
            return Err(invalid(crate::t!("core.people.invalid_date")));
        }
        dates.push(PersonDate { label, ..date });
    }
    let mut contacts = Vec::with_capacity(input.contacts.len());
    for contact in input.contacts {
        if !matches!(contact.kind.as_str(), "phone" | "email" | "address") {
            return Err(invalid(crate::t!("core.people.invalid_contact")));
        }
        let value = if contact.kind == "address" {
            contact.value.lines().map(str::trim).filter(|l| !l.is_empty()).collect::<Vec<_>>().join("\n")
        } else {
            contact.value.split_whitespace().collect::<Vec<_>>().join(" ")
        };
        if value.is_empty() {
            continue;
        }
        if value.chars().count() > 500 {
            return Err(invalid(crate::t!("core.people.invalid_contact")));
        }
        let label = optional(contact.label, 40, || crate::t!("core.people.invalid_contact"))?;
        contacts.push(Contact { kind: contact.kind, label, value });
    }
    Ok(PersonInput {
        name,
        nickname: optional(input.nickname, 80, || crate::t!("core.people.invalid_nickname"))?,
        relation: optional(input.relation, 80, || crate::t!("core.people.invalid_relation"))?,
        title: optional(input.title, 120, || crate::t!("core.people.invalid_title"))?,
        organization: optional(input.organization, 120, || crate::t!("core.people.invalid_organization"))?,
        description,
        rol: axis(input.rol, &crate::post::ROLES)?,
        yakinlik: axis(input.yakinlik, &crate::post::CLOSENESS)?,
        dates,
        contacts,
    })
}

fn axis(value: Option<String>, allowed: &[&str]) -> AppResult<Option<String>> {
    match value.map(|v| v.trim().to_string()).filter(|v| !v.is_empty()) {
        None => Ok(None),
        Some(v) if allowed.contains(&v.as_str()) => Ok(Some(v)),
        Some(_) => Err(invalid(crate::t!("core.people.invalid_axis"))),
    }
}

pub fn fill_axes(conn: &Connection, id: &str, rol: Option<&str>, yakinlik: Option<&str>, now: i64) -> AppResult<bool> {
    let rol = axis(rol.map(str::to_string), &crate::post::ROLES)?;
    let yakinlik = axis(yakinlik.map(str::to_string), &crate::post::CLOSENESS)?;
    let changed = conn.execute(
        "UPDATE people SET rol = COALESCE(rol, ?2), yakinlik = COALESCE(yakinlik, ?3), updated_at = ?4 WHERE id = ?1 AND ((rol IS NULL AND ?2 IS NOT NULL) OR (yakinlik IS NULL AND ?3 IS NOT NULL))",
        params![id, rol, yakinlik, now],
    )?;
    Ok(changed > 0)
}

fn write_details(conn: &Connection, id: &str, input: &PersonInput) -> AppResult<()> {
    conn.execute("DELETE FROM person_dates WHERE person_id = ?1", params![id])?;
    conn.execute("DELETE FROM person_contacts WHERE person_id = ?1", params![id])?;
    for (seq, d) in input.dates.iter().enumerate() {
        conn.execute(
            "INSERT INTO person_dates (person_id, seq, label, year, month, day) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![id, seq as i64, d.label, d.year, d.month, d.day],
        )?;
    }
    for (seq, c) in input.contacts.iter().enumerate() {
        conn.execute(
            "INSERT INTO person_contacts (person_id, seq, kind, label, value) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![id, seq as i64, c.kind, c.label, c.value],
        )?;
    }
    Ok(())
}

use crate::db::atomically;

pub fn create(conn: &Connection, input: &PersonInput, source: &str, now: i64) -> AppResult<String> {
    let id = crate::chat::store::new_id();
    atomically(conn, || {
        conn.execute(
            "INSERT INTO people (id, name, nickname, relation, title, organization, description, rol, yakinlik, source, samples, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 0, ?11, ?11)",
            params![id, input.name, input.nickname, input.relation, input.title, input.organization, input.description, input.rol, input.yakinlik, source, now],
        )?;
        write_details(conn, &id, input)?;
        Ok(id.clone())
    })
}

pub fn update(conn: &Connection, id: &str, input: &PersonInput, now: i64) -> AppResult<()> {
    atomically(conn, || {
        let changed = conn.execute(
            "UPDATE people SET name = ?2, nickname = ?3, relation = ?4, title = ?5, organization = ?6, description = ?7, rol = ?8, yakinlik = ?9, updated_at = ?10 WHERE id = ?1",
            params![id, input.name, input.nickname, input.relation, input.title, input.organization, input.description, input.rol, input.yakinlik, now],
        )?;
        if changed == 0 {
            return Err(invalid(crate::t!("core.people.not_found")));
        }
        write_details(conn, id, input)?;
        conn.execute("UPDATE anecdote_tellers SET name = ?2 WHERE person_id = ?1", params![id, input.name])?;
        Ok(())
    })
}

pub fn fill_missing(conn: &Connection, id: &str, input: &PersonInput, now: i64) -> AppResult<()> {
    let Some(current) = get(conn, id)? else { return Err(invalid(crate::t!("core.people.not_found"))) };
    let pick = |have: &Option<String>, new: &Option<String>| have.clone().or_else(|| new.clone());
    let mut dates = current.dates.clone();
    for d in &input.dates {
        if !dates.iter().any(|x| x.month == d.month && x.day == d.day && x.label.to_lowercase() == d.label.to_lowercase()) && dates.len() < MAX_DATES {
            dates.push(d.clone());
        }
    }
    let mut contacts = current.contacts.clone();
    for c in &input.contacts {
        if !contacts.iter().any(|x| x.kind == c.kind && same_contact(&c.kind, &x.value, &c.value)) && contacts.len() < MAX_CONTACTS {
            contacts.push(c.clone());
        }
    }
    let merged = PersonInput {
        name: current.name.clone(),
        nickname: pick(&current.nickname, &input.nickname),
        relation: pick(&current.relation, &input.relation),
        title: pick(&current.title, &input.title),
        organization: pick(&current.organization, &input.organization),
        description: pick(&current.description, &input.description),
        rol: pick(&current.rol, &input.rol),
        yakinlik: pick(&current.yakinlik, &input.yakinlik),
        dates,
        contacts,
    };
    update(conn, id, &merged, now)
}

pub fn exists(conn: &Connection, id: &str) -> AppResult<bool> {
    Ok(conn.query_row("SELECT EXISTS(SELECT 1 FROM people WHERE id = ?1)", params![id], |r| r.get(0))?)
}

pub fn name_of(conn: &Connection, id: &str) -> AppResult<Option<String>> {
    Ok(conn.query_row("SELECT name FROM people WHERE id = ?1", params![id], |r| r.get(0)).optional()?)
}

pub fn delete(conn: &Connection, id: &str) -> AppResult<()> {
    atomically(conn, || {
        conn.execute(
            "UPDATE experience_speakers SET label = substr(trim((SELECT name FROM people WHERE id = ?1)), 1, 80) WHERE person_id = ?1 AND (label IS NULL OR trim(label) = '')",
            params![id],
        )?;
        if conn.execute("DELETE FROM people WHERE id = ?1", params![id])? == 0 {
            return Err(invalid(crate::t!("core.people.not_found")));
        }
        Ok(())
    })
}

type Details = (HashMap<String, Vec<PersonDate>>, HashMap<String, Vec<Contact>>);

fn details(conn: &Connection) -> AppResult<Details> {
    let mut dates: HashMap<String, Vec<PersonDate>> = HashMap::new();
    let mut stmt = conn.prepare("SELECT person_id, label, year, month, day FROM person_dates ORDER BY person_id, seq")?;
    for row in stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, PersonDate { label: r.get(1)?, year: r.get(2)?, month: r.get(3)?, day: r.get(4)? })))? {
        let (id, d) = row?;
        dates.entry(id).or_default().push(d);
    }
    let mut contacts: HashMap<String, Vec<Contact>> = HashMap::new();
    let mut stmt = conn.prepare("SELECT person_id, kind, label, value FROM person_contacts ORDER BY person_id, seq")?;
    for row in stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, Contact { kind: r.get(1)?, label: r.get(2)?, value: r.get(3)? })))? {
        let (id, c) = row?;
        contacts.entry(id).or_default().push(c);
    }
    Ok((dates, contacts))
}

const PERSON_SELECT: &str = "SELECT p.id, p.name, p.nickname, p.relation, p.title, p.organization, p.description, p.source, p.voiceprint IS NOT NULL,
        (SELECT COUNT(DISTINCT s.experience_id) FROM experience_speakers s WHERE s.person_id = p.id),
        (SELECT MAX(e.occurred_on) FROM experience_speakers s JOIN experiences e ON e.id = s.experience_id WHERE s.person_id = p.id),
        (SELECT COUNT(*) FROM anecdote_tellers t WHERE t.person_id = p.id),
        p.created_at, p.updated_at, p.rol, p.yakinlik
     FROM people p";

fn map_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<PersonRow> {
    Ok(PersonRow {
        id: r.get(0)?,
        name: r.get(1)?,
        nickname: r.get(2)?,
        relation: r.get(3)?,
        title: r.get(4)?,
        organization: r.get(5)?,
        description: r.get(6)?,
        source: r.get(7)?,
        has_voice: r.get(8)?,
        experiences: r.get(9)?,
        last_talked: r.get(10)?,
        anecdotes: r.get(11)?,
        created_at: r.get(12)?,
        updated_at: r.get(13)?,
        rol: r.get(14)?,
        yakinlik: r.get(15)?,
        dates: Vec::new(),
        contacts: Vec::new(),
    })
}

pub fn list(conn: &Connection) -> AppResult<Vec<PersonRow>> {
    let (mut dates, mut contacts) = details(conn)?;
    let mut stmt = conn.prepare(&format!("{PERSON_SELECT} ORDER BY p.name COLLATE NOCASE, p.created_at"))?;
    let rows = stmt.query_map([], map_row)?.collect::<Result<Vec<_>, _>>()?;
    Ok(rows
        .into_iter()
        .map(|mut p| {
            p.dates = dates.remove(&p.id).unwrap_or_default();
            p.contacts = contacts.remove(&p.id).unwrap_or_default();
            p
        })
        .collect())
}

pub fn get(conn: &Connection, id: &str) -> AppResult<Option<PersonRow>> {
    let Some(mut row) = conn.query_row(&format!("{PERSON_SELECT} WHERE p.id = ?1"), params![id], map_row).optional()? else { return Ok(None) };
    let mut stmt = conn.prepare("SELECT label, year, month, day FROM person_dates WHERE person_id = ?1 ORDER BY seq")?;
    row.dates = stmt.query_map(params![id], |r| Ok(PersonDate { label: r.get(0)?, year: r.get(1)?, month: r.get(2)?, day: r.get(3)? }))?.collect::<Result<_, _>>()?;
    let mut stmt = conn.prepare("SELECT kind, label, value FROM person_contacts WHERE person_id = ?1 ORDER BY seq")?;
    row.contacts = stmt.query_map(params![id], |r| Ok(Contact { kind: r.get(0)?, label: r.get(1)?, value: r.get(2)? }))?.collect::<Result<_, _>>()?;
    Ok(Some(row))
}

pub fn phone_key(value: &str) -> String {
    let digits: String = value.chars().filter(|c| c.is_ascii_digit()).collect();
    let tail = digits.len().saturating_sub(10);
    digits[tail..].to_string()
}

pub fn same_contact(kind: &str, a: &str, b: &str) -> bool {
    match kind {
        "phone" => {
            let (a, b) = (phone_key(a), phone_key(b));
            a.len() >= 7 && a == b
        }
        "email" => a.trim().eq_ignore_ascii_case(b.trim()),
        _ => a.split_whitespace().collect::<Vec<_>>().join(" ").to_lowercase() == b.split_whitespace().collect::<Vec<_>>().join(" ").to_lowercase(),
    }
}

pub fn contact_index(conn: &Connection) -> AppResult<Vec<(String, String, String)>> {
    let mut stmt = conn.prepare("SELECT person_id, kind, value FROM person_contacts WHERE kind IN ('phone', 'email')")?;
    let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn find_existing(index: &[(String, String, String)], input: &PersonInput) -> Option<String> {
    input.contacts.iter().filter(|c| c.kind != "address").find_map(|c| {
        index.iter().find(|(_, kind, value)| *kind == c.kind && same_contact(kind, value, &c.value)).map(|(id, _, _)| id.clone())
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Teller {
    pub person_id: Option<String>,
    pub name: String,
}

pub fn teller(conn: &Connection, anecdote_id: &str) -> AppResult<Option<Teller>> {
    Ok(conn
        .query_row("SELECT person_id, name FROM anecdote_tellers WHERE anecdote_id = ?1", params![anecdote_id], |r| Ok(Teller { person_id: r.get(0)?, name: r.get(1)? }))
        .optional()?)
}

pub fn tellers(conn: &Connection) -> AppResult<HashMap<String, Teller>> {
    let mut stmt = conn.prepare("SELECT anecdote_id, person_id, name FROM anecdote_tellers")?;
    let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, Teller { person_id: r.get(1)?, name: r.get(2)? })))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn set_teller(conn: &Connection, anecdote_id: &str, person_id: &str) -> AppResult<()> {
    let name = name_of(conn, person_id)?.ok_or_else(|| invalid(crate::t!("core.people.not_found")))?;
    conn.execute(
        "INSERT INTO anecdote_tellers (anecdote_id, person_id, name) VALUES (?1, ?2, ?3)
         ON CONFLICT(anecdote_id) DO UPDATE SET person_id = excluded.person_id, name = excluded.name",
        params![anecdote_id, person_id, name],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn input(name: &str) -> PersonInput {
        PersonInput { name: name.into(), ..Default::default() }
    }

    #[test]
    fn invalid_dates_and_contacts_are_refused() {
        let bad = |d: PersonDate| clean(PersonInput { dates: vec![d], ..input("X") }).is_err();
        assert!(bad(PersonDate { label: "Doğum günü".into(), year: Some(2023), month: 2, day: 29 }));
        assert!(!bad(PersonDate { label: "Doğum günü".into(), year: None, month: 2, day: 29 }));
        assert!(bad(PersonDate { label: " ".into(), year: None, month: 1, day: 1 }));
        assert!(clean(PersonInput { contacts: vec![Contact { kind: "fax".into(), label: None, value: "1".into() }], ..input("X") }).is_err());
        assert!(same_contact("phone", "+90 532 111 22 33", "0532 111 2233"));
        assert!(!same_contact("phone", "112", "112"));
    }

    #[test]
    fn the_agent_finds_people_by_any_spelling_of_their_phone_or_email_and_by_dotted_capital_i() {
        let row = |id: &str, name: &str, contacts: Vec<Contact>| PersonRow {
            id: id.into(),
            name: name.into(),
            nickname: None,
            relation: None,
            title: None,
            organization: None,
            rol: None,
            yakinlik: None,
            description: None,
            source: "vcard".into(),
            has_voice: false,
            dates: Vec::new(),
            contacts,
            experiences: 0,
            last_talked: None,
            anecdotes: 0,
            created_at: 1,
            updated_at: 1,
        };
        let contact = |kind: &str, value: &str| Contact { kind: kind.into(), label: None, value: value.into() };
        let all = vec![row("a", "İsmail Kaya", vec![contact("phone", "+90 532 111 22 33"), contact("email", "Ismail@Acme.com")]), row("b", "Cem", Vec::new())];
        let found = |q: &str| crate::search::people_index::find_offline(&all, q, 5).into_iter().map(|m| m.id).collect::<Vec<_>>();
        for q in ["05321112233", "532 111 22 33", "ismail@acme.com", "ismail", "İsmail", "ISMAIL kaya"] {
            assert_eq!(found(q), vec!["a".to_string()], "query {q}");
        }
    }

    mod integration {
        use super::*;

        #[test]
        fn every_people_change_works_inside_and_outside_a_transaction() {
            let dir = std::env::temp_dir().join(format!("bs-people-{}", uuid::Uuid::new_v4().simple()));
            std::fs::create_dir_all(&dir).unwrap();
            let conn = crate::db::open(&dir.join("t.db")).unwrap();
            let alone = create(&conn, &input("Ayşe"), "manual", 1).unwrap();
            let tx = conn.unchecked_transaction().unwrap();
            let inside = create(&tx, &input("Cem"), "manual", 2).unwrap();
            update(&tx, &inside, &input("Cem Baran"), 3).unwrap();
            assert!(update(&tx, &"f".repeat(32), &input("Yok"), 4).is_err());
            delete(&tx, &alone).unwrap();
            assert!(delete(&tx, &alone).is_err());
            tx.commit().unwrap();
            assert_eq!(list(&conn).unwrap().into_iter().map(|p| p.name).collect::<Vec<_>>(), vec!["Cem Baran".to_string()]);
            update(&conn, &inside, &input("Cem"), 5).unwrap();
            delete(&conn, &inside).unwrap();
            assert!(list(&conn).unwrap().is_empty());
            drop(conn);
            let _ = std::fs::remove_dir_all(dir);
        }

        #[test]
        fn deleting_a_teller_keeps_the_anecdote_and_its_name() {
            let dir = std::env::temp_dir().join(format!("bs-people-{}", uuid::Uuid::new_v4().simple()));
            std::fs::create_dir_all(&dir).unwrap();
            let conn = crate::db::open(&dir.join("t.db")).unwrap();
            let mom = create(&conn, &input("Ayşe"), "manual", 1).unwrap();
            let other = create(&conn, &input("Ayşe"), "vcard", 1).unwrap();
            assert_ne!(mom, other, "aynı ad iki ayrı kişi olabilmeli");
            let when = crate::memory::When { spec: "1995".into(), precision: crate::memory::Precision::Year, from: "1995-01-01".into(), to: "1995-12-31".into() };
            let id = "a".repeat(32);
            crate::memory::set_manual_text(&conn, crate::memory::Book::Anecdotes, &id, &when, "Sen küçükken...", 2, 1).unwrap();
            set_teller(&conn, &id, &mom).unwrap();
            update(&conn, &mom, &input("Annem Ayşe"), 2).unwrap();
            assert_eq!(teller(&conn, &id).unwrap().unwrap().name, "Annem Ayşe");
            delete(&conn, &mom).unwrap();
            let kept = teller(&conn, &id).unwrap().unwrap();
            assert_eq!((kept.person_id, kept.name.as_str()), (None, "Annem Ayşe"));
            assert!(crate::memory::get_entry(&conn, crate::memory::Book::Anecdotes, &id).unwrap().is_some());
            drop(conn);
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[test]
        fn deleting_a_person_keeps_their_name_on_the_conversations_they_were_recognised_in() {
            let dir = std::env::temp_dir().join(format!("bs-people-{}", uuid::Uuid::new_v4().simple()));
            std::fs::create_dir_all(&dir).unwrap();
            let conn = crate::db::open(&dir.join("t.db")).unwrap();
            let mom = create(&conn, &input("Ayşe"), "speaker", 1).unwrap();
            let exp = "a".repeat(32);
            conn.execute_batch(&format!(
                "INSERT INTO experiences (id, occurred_on, source, status, word_count, created_at, updated_at) VALUES ('{exp}', '2026-11-02', 'audio', 'ready', 40, 1, 1);
             INSERT INTO experience_speakers (experience_id, speaker, label, person_id, is_self, automatic) VALUES ('{exp}', 'S1', NULL, '{mom}', 0, 1), ('{exp}', 'S2', 'Komşu', NULL, 0, 0);"
            ))
            .unwrap();
            delete(&conn, &mom).unwrap();
            let labels: Vec<(String, Option<String>)> = conn.prepare("SELECT speaker, label FROM experience_speakers ORDER BY speaker").unwrap().query_map([], |r| Ok((r.get(0)?, r.get(1)?))).unwrap().collect::<Result<_, _>>().unwrap();
            assert_eq!(labels, vec![("S1".to_string(), Some("Ayşe".to_string())), ("S2".to_string(), Some("Komşu".to_string()))]);
            drop(conn);
            let _ = std::fs::remove_dir_all(dir);
        }
    }
}
