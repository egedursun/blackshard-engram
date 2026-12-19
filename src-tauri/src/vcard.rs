use calcard::common::PartialDateTime;
use calcard::vcard::{VCard, VCardEntry, VCardParameterName, VCardParameterValue, VCardProperty, VCardType, VCardValue};
use calcard::{Entry, Parser};

use crate::people::{Contact, PersonDate, PersonInput};

pub const MAX_PHOTO_BYTES: usize = 8 * 1024 * 1024;

#[derive(Debug, Clone)]
pub struct Card {
    pub person: PersonInput,
    pub photo: Option<Vec<u8>>,
}

fn qp_head(line: &[u8]) -> bool {
    let head = line.split(|b| *b == b':').next().unwrap_or_default();
    String::from_utf8_lossy(head).to_ascii_uppercase().contains("QUOTED-PRINTABLE")
}

fn folded_lines(bytes: &[u8]) -> Vec<Vec<u8>> {
    let bytes = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(bytes);
    let mut out: Vec<Vec<u8>> = Vec::new();
    let mut soft = false;
    for raw in bytes.split(|b| *b == b'\n') {
        let line = raw.strip_suffix(b"\r").unwrap_or(raw);
        let continued = !out.is_empty() && (soft || line.first().is_some_and(|b| *b == b' ' || *b == b'\t'));
        if continued {
            let rest = if soft { line } else { &line[1..] };
            if let Some(last) = out.last_mut() {
                last.extend_from_slice(rest);
            }
        } else {
            out.push(line.to_vec());
        }
        soft = out.last().is_some_and(|last| last.ends_with(b"=") && qp_head(last));
        if soft {
            if let Some(last) = out.last_mut() {
                last.pop();
            }
        }
    }
    out
}

fn charset_of(line: &[u8]) -> Option<&'static encoding_rs::Encoding> {
    let head = String::from_utf8_lossy(line.split(|b| *b == b':').next().unwrap_or_default()).to_ascii_uppercase();
    let label = head.split(';').find_map(|p| p.trim().strip_prefix("CHARSET="))?.trim_matches('"').to_string();
    encoding_rs::Encoding::for_label(label.as_bytes())
}

fn normalize(line: String) -> String {
    let Some(colon) = line.find(':') else { return line };
    let (head, value) = line.split_at(colon);
    let mut parts = head.split(';');
    let name = parts.next().unwrap_or_default();
    let params: Vec<String> = parts
        .map(|p| match p.trim().to_ascii_uppercase().as_str() {
            "QUOTED-PRINTABLE" => "ENCODING=QUOTED-PRINTABLE".to_string(),
            "BASE64" | "B" => "ENCODING=b".to_string(),
            _ => p.to_string(),
        })
        .collect();
    let property = name.rsplit('.').next().unwrap_or(name).to_ascii_uppercase();
    let dated = property == "BDAY" || property == "X-ABDATE" || property.ends_with("ANNIVERSARY");
    let value = match value.find('T') {
        Some(t) if dated && t > 1 => &value[..t],
        _ => value,
    };
    let compact;
    let value = if dated {
        let date = &value[1..];
        let digits = |s: &str| s.bytes().all(|b| b.is_ascii_digit());
        let parts: Vec<&str> = date.trim_start_matches("--").split('-').collect();
        compact = match (date.starts_with("--"), parts.as_slice()) {
            (false, [y, m, d]) if y.len() == 4 && m.len() == 2 && d.len() == 2 && digits(y) && digits(m) && digits(d) => format!(":{y}{m}{d}"),
            (true, [m, d]) if m.len() == 2 && d.len() == 2 && digits(m) && digits(d) => format!(":--{m}{d}"),
            _ => value.to_string(),
        };
        compact.as_str()
    } else {
        value
    };
    let mut out = name.to_string();
    for p in params {
        out.push(';');
        out.push_str(&p);
    }
    out.push_str(value);
    out
}

pub fn decode_lines(bytes: &[u8]) -> Vec<String> {
    let lines = folded_lines(bytes);
    let mut detector = chardetng::EncodingDetector::new();
    let mut foreign = false;
    for line in &lines {
        if std::str::from_utf8(line).is_err() {
            detector.feed(line, false);
            foreign = true;
        }
    }
    let guess = foreign.then(|| {
        detector.feed(b"", true);
        detector.guess(None, true)
    });
    lines
        .into_iter()
        .map(|line| match String::from_utf8(line) {
            Ok(text) => text,
            Err(err) => {
                let bytes = err.into_bytes();
                let encoding = charset_of(&bytes).filter(|e| *e != encoding_rs::UTF_8).or(guess).unwrap_or(encoding_rs::WINDOWS_1252);
                encoding.decode(&bytes).0.into_owned()
            }
        })
        .map(normalize)
        .collect()
}

fn clip(value: &str, max: usize) -> Option<String> {
    let value = value.split_whitespace().collect::<Vec<_>>().join(" ");
    (!value.is_empty()).then(|| value.chars().take(max).collect())
}

fn apple_label(raw: &str) -> String {
    raw.trim().strip_prefix("_$!<").and_then(|s| s.strip_suffix(">!$_")).unwrap_or(raw.trim()).to_string()
}

fn known_label(key: &str) -> Option<String> {
    Some(match key.to_ascii_lowercase().as_str() {
        "cell" | "mobile" => crate::t!("core.people.label.mobile"),
        "iphone" => "iPhone".to_string(),
        "home" => crate::t!("core.people.label.home"),
        "work" => crate::t!("core.people.label.work"),
        "main" => crate::t!("core.people.label.main"),
        "other" => crate::t!("core.people.label.other"),
        "fax" | "homefax" | "workfax" => crate::t!("core.people.label.fax"),
        "pager" => crate::t!("core.people.label.pager"),
        "school" => crate::t!("core.people.label.school"),
        _ => return None,
    })
}

fn texts(entry: &VCardEntry) -> Vec<String> {
    entry
        .values
        .iter()
        .flat_map(|v| match v {
            VCardValue::Text(t) => vec![t.clone()],
            VCardValue::Component(parts) => parts.clone(),
            VCardValue::Integer(i) => vec![i.to_string()],
            _ => Vec::new(),
        })
        .collect()
}

fn joined(entry: &VCardEntry, sep: &str) -> String {
    texts(entry).into_iter().map(|t| t.trim().to_string()).filter(|t| !t.is_empty()).collect::<Vec<_>>().join(sep)
}

fn types(entry: &VCardEntry) -> Vec<String> {
    entry
        .params
        .iter()
        .filter(|p| p.name == VCardParameterName::Type || matches!(&p.name, VCardParameterName::Other(n) if n.is_empty()))
        .filter_map(|p| match &p.value {
            VCardParameterValue::Type(VCardType::Home) => Some("home".to_string()),
            VCardParameterValue::Type(VCardType::Work) => Some("work".to_string()),
            VCardParameterValue::Type(VCardType::Cell) => Some("cell".to_string()),
            VCardParameterValue::Type(VCardType::Fax) => Some("fax".to_string()),
            VCardParameterValue::Type(VCardType::Pager) => Some("pager".to_string()),
            VCardParameterValue::Type(VCardType::MainNumber) => Some("main".to_string()),
            VCardParameterValue::Text(t) => Some(t.trim_matches('"').to_ascii_lowercase()),
            _ => None,
        })
        .collect()
}

fn param_text(entry: &VCardEntry, name: &str) -> Option<String> {
    entry.params.iter().find_map(|p| match (&p.name, &p.value) {
        (VCardParameterName::Other(n), VCardParameterValue::Text(v)) if n.eq_ignore_ascii_case(name) => Some(v.clone()),
        (VCardParameterName::Other(n), VCardParameterValue::Integer(v)) if n.eq_ignore_ascii_case(name) => Some(v.to_string()),
        _ => None,
    })
}

fn group_label(entry: &VCardEntry, labels: &[(String, String)]) -> Option<String> {
    let group = entry.group.as_deref()?.to_ascii_lowercase();
    labels.iter().find(|(g, _)| *g == group).map(|(_, l)| apple_label(l))
}

fn contact_label(entry: &VCardEntry, labels: &[(String, String)]) -> Option<String> {
    if let Some(custom) = group_label(entry, labels) {
        return known_label(&custom).or_else(|| clip(&custom, 40));
    }
    let kinds = types(entry);
    if kinds.iter().any(|t| t == "fax") {
        return known_label("fax");
    }
    kinds.iter().find_map(|t| known_label(t))
}

fn text_date(raw: &str) -> Option<(Option<i32>, u32, u32)> {
    let value = raw.trim();
    let value = value.split('T').next().unwrap_or(value);
    let (year, rest) = if let Some(rest) = value.strip_prefix("--") {
        (None, rest.replace('-', ""))
    } else {
        let digits = value.replace('-', "");
        if digits.len() != 8 || !digits.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        (digits[..4].parse::<i32>().ok(), digits[4..].to_string())
    };
    if rest.len() != 4 || !rest.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    Some((year, rest[..2].parse().ok()?, rest[2..].parse().ok()?))
}

fn date_of(entry: &VCardEntry, omit: Option<&str>) -> Option<(Option<i32>, u32, u32)> {
    let (year, month, day) = entry.values.iter().find_map(|v| match v {
        VCardValue::PartialDateTime(PartialDateTime { year, month: Some(m), day: Some(d), .. }) => Some((year.map(i32::from), u32::from(*m), u32::from(*d))),
        VCardValue::Text(t) => text_date(t),
        _ => None,
    })?;
    let omit = param_text(entry, "X-APPLE-OMIT-YEAR").or(omit.map(str::to_string));
    let year = year.filter(|y| Some(y.to_string()) != omit && (1800..=9999).contains(y));
    Some((year, month, day))
}

fn date_label(entry: &VCardEntry, labels: &[(String, String)]) -> String {
    match &entry.name {
        VCardProperty::Bday => return crate::t!("core.people.label.birthday"),
        VCardProperty::Anniversary => return crate::t!("core.people.label.anniversary"),
        VCardProperty::Other(n) if n.to_ascii_uppercase().contains("ANNIVERSARY") => return crate::t!("core.people.label.anniversary"),
        _ => {}
    }
    match group_label(entry, labels) {
        Some(l) if l.eq_ignore_ascii_case("anniversary") => crate::t!("core.people.label.anniversary"),
        Some(l) if !l.eq_ignore_ascii_case("other") => clip(&l, 60).unwrap_or_else(|| crate::t!("core.people.label.other_date")),
        _ => crate::t!("core.people.label.other_date"),
    }
}

fn is_date_property(entry: &VCardEntry) -> bool {
    match &entry.name {
        VCardProperty::Bday | VCardProperty::Anniversary => true,
        VCardProperty::Other(n) => {
            let n = n.to_ascii_uppercase();
            n == "X-ABDATE" || n.ends_with("ANNIVERSARY")
        }
        _ => false,
    }
}

fn photo_of(entry: &VCardEntry) -> Option<Vec<u8>> {
    let bytes = entry.values.iter().find_map(|v| match v {
        VCardValue::Binary(data) => Some(data.data.clone()),
        _ => None,
    })?;
    (bytes.len() <= MAX_PHOTO_BYTES && crate::photo::is_supported(&bytes)).then_some(bytes)
}

fn address(parts: &[String]) -> String {
    let get = |i: usize| parts.get(i).map(|s| s.as_str()).unwrap_or("").trim().to_string();
    let city = [get(5), get(3)].into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(" ");
    [get(0), get(1), get(2), city, get(4), get(6)].into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join("\n")
}

fn build(card: &VCard) -> Option<Card> {
    let labels: Vec<(String, String)> = card
        .entries
        .iter()
        .filter(|e| matches!(&e.name, VCardProperty::Other(n) if n.eq_ignore_ascii_case("X-ABLabel")))
        .filter_map(|e| Some((e.group.clone()?.to_ascii_lowercase(), joined(e, ""))))
        .collect();
    let omit = card.entries.iter().find_map(|e| param_text(e, "X-APPLE-OMIT-YEAR"));
    let mut person = PersonInput::default();
    let mut structured_name = None;
    let mut photo = None;
    for entry in &card.entries {
        match &entry.name {
            VCardProperty::Fn => person.name = clip(&joined(entry, " "), 120).unwrap_or_default(),
            VCardProperty::N => {
                let p = texts(entry);
                let get = |i: usize| p.get(i).cloned().unwrap_or_default();
                structured_name = clip(&[get(3), get(1), get(2), get(0), get(4)].join(" "), 120);
            }
            VCardProperty::Nickname => person.nickname = clip(&joined(entry, ", "), 80),
            VCardProperty::Title => person.title = clip(&joined(entry, " "), 120),
            VCardProperty::Org => person.organization = clip(&joined(entry, ", "), 120),
            VCardProperty::Note => {
                let note = texts(entry).join(" ").trim().to_string();
                if !note.is_empty() {
                    let all = match person.description.take() {
                        Some(previous) => format!("{previous}\n\n{note}"),
                        None => note,
                    };
                    person.description = Some(all.chars().take(8000).collect());
                }
            }
            VCardProperty::Tel | VCardProperty::Email | VCardProperty::Adr => {
                let kind = match entry.name {
                    VCardProperty::Tel => "phone",
                    VCardProperty::Email => "email",
                    _ => "address",
                };
                let value = if kind == "address" { address(&texts(entry)) } else { joined(entry, " ").trim_start_matches("tel:").trim_start_matches("mailto:").trim().to_string() };
                if value.is_empty() || person.contacts.len() >= crate::people::MAX_CONTACTS {
                    continue;
                }
                let value: String = value.chars().take(500).collect();
                if person.contacts.iter().any(|c| c.kind == kind && crate::people::same_contact(kind, &c.value, &value)) {
                    continue;
                }
                person.contacts.push(Contact { kind: kind.into(), label: contact_label(entry, &labels), value });
            }
            VCardProperty::Photo if photo.is_none() => photo = photo_of(entry),
            _ if is_date_property(entry) => {
                let Some((year, month, day)) = date_of(entry, omit.as_deref()) else { continue };
                let date = PersonDate { label: date_label(entry, &labels), year, month, day };
                let valid = crate::people::clean(PersonInput { name: "x".into(), dates: vec![date.clone()], ..Default::default() }).is_ok();
                if valid && person.dates.len() < crate::people::MAX_DATES && !person.dates.contains(&date) {
                    person.dates.push(date);
                }
            }
            _ => {}
        }
    }
    if person.name.is_empty() {
        person.name = structured_name
            .or_else(|| person.organization.clone())
            .or_else(|| person.contacts.iter().find(|c| c.kind != "address").map(|c| c.value.chars().take(120).collect()))
            .unwrap_or_default();
    }
    if person.name.is_empty() {
        return None;
    }
    let person = crate::people::clean(person).ok()?;
    Some(Card { person, photo })
}

pub fn parse(bytes: &[u8]) -> Vec<Card> {
    let text = decode_lines(bytes).join("\r\n");
    let mut parser = Parser::new(&text);
    let mut cards = Vec::new();
    loop {
        match parser.entry() {
            Entry::VCard(card) => cards.extend(build(&card)),
            Entry::Eof => break,
            _ => {}
        }
    }
    cards
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn real_world_vcards_from_phones_and_mail_apps_are_read() {
        let apple = "BEGIN:VCARD\r\nVERSION:3.0\r\nN:Yılmaz;Ahmet;;;\r\nFN:Ahmet Yılmaz\r\nNICKNAME:Ahmo\r\nORG:Acme A.Ş.;Ar-Ge\r\nTITLE:Mühendis\r\nitem1.TEL;type=pref:+90 532 111 22 33\r\nitem1.X-ABLabel:_$!<Mobile>!$_\r\nEMAIL;type=INTERNET;type=WORK:ahmet@acme.com\r\nitem2.ADR;type=HOME:;;Bağdat Cd. 1;İstanbul;;34000;Türkiye\r\nBDAY;X-APPLE-OMIT-YEAR=1604:1604-03-14\r\nitem3.X-ABDATE:2015-06-20\r\nitem3.X-ABLabel:_$!<Anniversary>!$_\r\nNOTE:Liseden arkadaşım\\, kardeş gibi\r\nEND:VCARD\r\n";
        let android = "BEGIN:VCARD\nVERSION:2.1\nN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:=C3=96zt=C3=BCrk;Ay=C5=9Fe;;;\nFN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:Ay=C5=9Fe =C3=96zt=C3=BC=\nrk\nTEL;CELL:0532 999 88 77\nBDAY:19600101\nEND:VCARD\n";
        let cards = parse(format!("{apple}{android}").as_bytes());
        assert_eq!(cards.len(), 2);
        let a = &cards[0].person;
        assert_eq!((a.name.as_str(), a.nickname.as_deref(), a.title.as_deref(), a.organization.as_deref()), ("Ahmet Yılmaz", Some("Ahmo"), Some("Mühendis"), Some("Acme A.Ş., Ar-Ge")));
        assert_eq!(a.description.as_deref(), Some("Liseden arkadaşım, kardeş gibi"));
        assert_eq!(a.dates.iter().map(|d| (d.year, d.month, d.day)).collect::<Vec<_>>(), vec![(None, 3, 14), (Some(2015), 6, 20)]);
        assert_eq!(a.contacts.iter().map(|c| (c.kind.as_str(), c.value.as_str())).collect::<Vec<_>>(), vec![("phone", "+90 532 111 22 33"), ("email", "ahmet@acme.com"), ("address", "Bağdat Cd. 1\n34000 İstanbul\nTürkiye")]);
        assert!(a.contacts[0].label.is_some() && a.contacts[1].label.is_some());
        let b = &cards[1].person;
        assert_eq!(b.name, "Ayşe Öztürk");
        assert_eq!(b.dates[0].year, Some(1960));
    }

    #[test]
    fn folds_inside_a_character_mixed_encodings_and_repeated_notes_survive() {
        let mut bytes = "BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Βγδ Длин\r\nNOTE:бо".as_bytes().to_vec();
        bytes.extend_from_slice(&[0xD0, b'\r', b'\n', b' ', 0xBB, b'\r', b'\n']);
        bytes.extend_from_slice(b"NOTE:ikinci\r\nADR;HOME:;;P\xe4iv\xe4 9;Espoo;;02210;Finland\r\nEND:VCARD\r\n");
        let card = &parse(&bytes)[0].person;
        assert_eq!(card.name, "Βγδ Длин");
        assert_eq!(card.description.as_deref(), Some("бол\n\nikinci"));
        assert_eq!(card.contacts[0].value, "Päivä 9\n02210 Espoo\nFinland");
    }

    #[test]
    fn bare_quoted_printable_and_timed_birthdays_from_old_exports_are_read() {
        let text = "BEGIN:VCARD\nBDAY:1955-07-19T00:00:00Z\nFN;CHARSET=UTF-8;QUOTED-PRINTABLE:Andr=C3=A9 Amp=C3=A8re\nNOTE;QUOTED-PRINTABLE:bir=0Aiki\nVERSION:2.1\nEND:VCARD\n";
        let card = &parse(text.as_bytes())[0].person;
        assert_eq!(card.name, "André Ampère");
        assert_eq!(card.description.as_deref(), Some("bir\niki"));
        assert_eq!(card.dates.iter().map(|d| (d.year, d.month, d.day)).collect::<Vec<_>>(), vec![(Some(1955), 7, 19)]);
    }

    #[test]
    fn an_unreadable_birthday_is_skipped_instead_of_failing_the_whole_file() {
        let cards = parse("BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Ayla\r\nBDAY:123€56\r\nEND:VCARD\r\nBEGIN:VCARD\r\nVERSION:3.0\r\nFN:Cem\r\nEND:VCARD\r\n".as_bytes());
        assert_eq!(cards.iter().map(|c| c.person.name.as_str()).collect::<Vec<_>>(), vec!["Ayla", "Cem"]);
        assert!(cards[0].person.dates.is_empty());
    }

    #[test]
    fn phone_and_mail_types_become_translated_labels() {
        let text = "BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Cem\r\nTEL;TYPE=FAX:111\r\nTEL;TYPE=PAGER:222\r\nTEL;TYPE=iPhone:333\r\nTEL;TYPE=MAIN:444\r\nTEL;TYPE=OTHER:555\r\nEMAIL;TYPE=HOME:cem@ev.com\r\nEMAIL;TYPE=SCHOOL:cem@okul.edu\r\nTEL;TYPE=WORK;TYPE=VOICE:666\r\nEND:VCARD\r\n";
        for lang in crate::i18n::Lang::ALL {
            let card = crate::i18n::within(lang, || parse(text.as_bytes()).remove(0).person);
            let label = |value: &str| card.contacts.iter().find(|c| c.value == value).and_then(|c| c.label.clone());
            assert_eq!(label("111"), Some(crate::i18n::t_in(lang, "core.people.label.fax")), "{lang:?}");
            assert_eq!(label("222"), Some(crate::i18n::t_in(lang, "core.people.label.pager")));
            assert_eq!(label("333").as_deref(), Some("iPhone"));
            assert_eq!(label("444"), Some(crate::i18n::t_in(lang, "core.people.label.main")));
            assert_eq!(label("555"), Some(crate::i18n::t_in(lang, "core.people.label.other")));
            assert_eq!(label("cem@ev.com"), Some(crate::i18n::t_in(lang, "core.people.label.home")));
            assert_eq!(label("cem@okul.edu"), Some(crate::i18n::t_in(lang, "core.people.label.school")));
            assert_eq!(label("666"), Some(crate::i18n::t_in(lang, "core.people.label.work")));
        }
    }
}
