use super::*;

const BANNED_TR: [&str; 12] = [
    "istersen",
    "unutma",
    "düşün",
    "lütfen",
    "söyle",
    "anlat",
    "dene",
    "gerek",
    "öner",
    "karar ver",
    "devam et",
    "hesaba kat",
];

const BANNED_EN: [&str; 15] = [
    "should ",
    "must ",
    "consider",
    "remember",
    "try ",
    "tries ",
    "tried ",
    "trying ",
    "please ",
    "tell",
    "decide",
    "continu",
    "keep in mind",
    "you can ",
    "feel free",
];

const PROMPTS: [(&str, Lang, &str); 4] = [
    ("prompts/system.tr.md", Lang::Tr, include_str!("../../prompts/system.tr.md")),
    ("prompts/system.en.md", Lang::En, include_str!("../../prompts/system.en.md")),
    ("prompts/pricing.tr.md", Lang::Tr, include_str!("../../prompts/pricing.tr.md")),
    ("prompts/pricing.en.md", Lang::En, include_str!("../../prompts/pricing.en.md")),
];

const CLONE_CORE: &str = include_str!("clone_core_keys.txt");

type Allowed = (&'static str, &'static str, &'static str);

const ALLOWED: &[(&str, &[Allowed])] = &[
    (
        "identity",
        &[
            ("ai.agent.prompt.conversations", "tr", "anlat"),
            ("ai.chat.turn_reminder", "en", "remember"),
            ("ai.chat.turn_reminder", "en", "tell"),
            ("ai.chat.turn_reminder", "tr", "anlat"),
            ("ai.chat.turn_reminder", "tr", "söyle"),
            ("ai.specter.basics_hidden", "tr", "söyle"),
            ("ai.specter.basics_private", "en", "tell"),
            ("ai.specter.basics_private", "tr", "söyle"),
            ("ai.specter.who_unnamed", "en", "remember"),
            ("ai.specter.who_unnamed", "tr", "anlat"),
            ("ai.specter.who_unnamed", "tr", "düşün"),
            ("ai.specter.who_unnamed", "tr", "söyle"),
            ("prompts/system.en.md:1", "en", "remember"),
            ("prompts/system.en.md:1", "en", "tell"),
            ("prompts/system.en.md:10", "en", "remember"),
            ("prompts/system.en.md:30", "en", "remember"),
            ("prompts/system.en.md:30", "en", "tell"),
            ("prompts/system.en.md:32", "en", "tell"),
            ("prompts/system.tr.md:1", "tr", "anlat"),
            ("prompts/system.tr.md:1", "tr", "söyle"),
            ("prompts/system.tr.md:10", "tr", "düşün"),
            ("prompts/system.tr.md:26", "tr", "söyle"),
            ("prompts/system.tr.md:30", "tr", "anlat"),
            ("prompts/system.tr.md:32", "tr", "anlat"),
            ("prompts/system.tr.md:7", "tr", "söyle"),
            ("prompts/system.tr.md:74", "tr", "söyle"),
            ("prompts/system.tr.md:9", "tr", "anlat"),
        ],
    ),
    (
        "measured style",
        &[
            ("ai.style.kind.task", "tr", "dene"),
            ("ai.style.label.system", "tr", "söyle"),
            ("ai.style.negative.DSC-11.1", "tr", "anlat"),
            ("ai.style.negative.ENI-06.1", "tr", "söyle"),
            ("ai.style.negative.ENI-07.1", "tr", "öner"),
            ("ai.style.negative.FNC-05.1", "tr", "gerek"),
            ("ai.style.negative.FNC-06.1", "tr", "gerek"),
            ("ai.style.negative.LOG-10.1", "tr", "düşün"),
            ("ai.style.negative.PNC-04.1", "tr", "gerek"),
            ("ai.style.negative.PNC-08.1", "tr", "gerek"),
            ("ai.style.negative.PNV-05.1", "en", "tell"),
            ("ai.style.negative.PNV-05.1", "tr", "anlat"),
            ("ai.style.negative.PNV-06.1", "tr", "anlat"),
            ("ai.style.negative.TND-06.1", "tr", "anlat"),
            ("ai.style.option.DSC-01.1", "tr", "anlat"),
            ("ai.style.option.DSC-09.1", "tr", "söyle"),
            ("ai.style.option.DSC-11.1", "tr", "anlat"),
            ("ai.style.option.ENI-06.1", "tr", "söyle"),
            ("ai.style.option.ENI-07.1", "tr", "öner"),
            ("ai.style.option.FNC-05.1", "tr", "gerek"),
            ("ai.style.option.FNC-06.1", "tr", "gerek"),
            ("ai.style.option.INF-03.3", "tr", "söyle"),
            ("ai.style.option.LOG-01.1", "tr", "gerek"),
            ("ai.style.option.LOG-01.1", "tr", "söyle"),
            ("ai.style.option.LOG-02.1", "tr", "anlat"),
            ("ai.style.option.LOG-02.2", "tr", "anlat"),
            ("ai.style.option.LOG-02.3", "tr", "anlat"),
            ("ai.style.option.LOG-10.1", "tr", "düşün"),
            ("ai.style.option.PNC-04.1", "tr", "gerek"),
            ("ai.style.option.PNC-08.1", "tr", "gerek"),
            ("ai.style.option.PNV-01.1", "tr", "anlat"),
            ("ai.style.option.PNV-01.2", "tr", "anlat"),
            ("ai.style.option.PNV-01.3", "tr", "anlat"),
            ("ai.style.option.PNV-03.2", "tr", "anlat"),
            ("ai.style.option.PNV-03.3", "tr", "anlat"),
            ("ai.style.option.PNV-05.1", "en", "tell"),
            ("ai.style.option.PNV-05.1", "tr", "anlat"),
            ("ai.style.option.PNV-06.1", "tr", "anlat"),
            ("ai.style.option.RHT-04.1", "tr", "gerek"),
            ("ai.style.option.RHT-04.2", "tr", "gerek"),
            ("ai.style.option.TND-06.1", "tr", "anlat"),
            ("ai.style.option.WNE-01.2", "tr", "söyle"),
        ],
    ),
    (
        "inner state",
        &[
            ("ai.proactive.inner.body", "en", "decide"),
            ("ai.proactive.inner.body", "en", "remember"),
            ("ai.proactive.inner.body", "en", "try"),
            ("ai.proactive.inner.body", "tr", "düşün"),
            ("ai.proactive.inner.body", "tr", "gerek"),
            ("ai.proactive.inner.body", "tr", "söyle"),
            ("ai.proactive.inner.chat", "tr", "unutma"),
            ("ai.proactive.inner.tags.thought", "tr", "düşün"),
        ],
    ),
    (
        "not the clone",
        &[
            ("ai.agent.prompt.compose_ref", "tr", "anlat"),
            ("ai.agent.prompt.compose_ref", "tr", "söyle"),
            ("ai.agent.prompt.dna_ref", "tr", "anlat"),
            ("ai.agent.prompt.dna_ref", "tr", "gerek"),
            ("ai.agent.prompt.dna_ref", "tr", "söyle"),
            ("ai.agent.prompt.draw_ref", "tr", "anlat"),
            ("ai.agent.prompt.file_send_ref", "tr", "söyle"),
            ("ai.agent.prompt.memory_ref", "en", "tell"),
            ("ai.agent.prompt.memory_ref", "tr", "söyle"),
            ("ai.agent.prompt.people_ref", "en", "remember"),
            ("ai.agent.prompt.people_ref", "en", "tell"),
            ("ai.agent.prompt.people_ref", "tr", "anlat"),
            ("ai.agent.prompt.photo_body_ref", "tr", "gerek"),
            ("ai.agent.prompt.photo_face_ref", "tr", "anlat"),
            ("ai.agent.prompt.photo_face_ref", "tr", "gerek"),
            ("ai.agent.prompt.photo_view_ref", "tr", "anlat"),
            ("ai.agent.summary.system", "en", "remember"),
            ("ai.agent.summary.system", "tr", "devam et"),
            ("ai.agent.summary.system", "tr", "gerek"),
            ("ai.agent.summary.system", "tr", "söyle"),
            ("ai.chat.title_input", "tr", "-meli/-malı"),
            ("ai.collective.rating.provider", "en", "try"),
            ("ai.collective.rating.provider", "tr", "gerek"),
            ("ai.engrave.prompt.photos_both", "tr", "gerek"),
            ("ai.engrave.prompt.photos_view", "tr", "gerek"),
            ("ai.engrave.sort.task", "en", "tell"),
            ("ai.mcp.live.events", "en", "decide"),
            ("core.collective.talk.chain_full", "tr", "devam et"),
        ],
    ),
    (
        "kept until a structural stop",
        &[
            ("ai.agent.prompt.dna", "en", "should"),
            ("ai.agent.prompt.dna", "tr", "anlat"),
            ("ai.agent.prompt.dna", "tr", "gerek"),
            ("ai.agent.prompt.dna", "tr", "söyle"),
            ("ai.offers.procedure", "en", "you can"),
            ("ai.offers.procedure", "tr", "gerek"),
            ("prompts/pricing.en.md:6", "en", "you can"),
            ("prompts/pricing.tr.md:5", "tr", "söyle"),
            ("prompts/pricing.tr.md:6", "tr", "gerek"),
        ],
    ),
    (
        "tool mechanics",
        &[
            ("core.collective.offers.errors.hours", "en", "must"),
            ("core.collective.offers.errors.hours", "tr", "-meli/-malı"),
            ("core.collective.offers.errors.incomplete", "tr", "gerek"),
            ("core.collective.rooms.bad_people", "tr", "gerek"),
            ("core.collective.tools.contact_conversation_missing", "en", "you can"),
            ("core.collective.tools.contact_file_data", "tr", "-meli/-malı"),
            ("core.collective.tools.contact_file_name", "tr", "-meli/-malı"),
            ("core.perception.errors.path_required", "tr", "gerek"),
            ("core.perception.errors.query_required", "tr", "gerek"),
            ("core.perception.errors.window_positive", "en", "must"),
            ("core.perception.errors.window_positive", "tr", "-meli/-malı"),
            ("core.post.choice", "en", "must"),
            ("core.post.choice", "tr", "-meli/-malı"),
        ],
    ),
    (
        "a fact that uses the word",
        &[
            ("ai.agent.prompt.media_describe_audio", "en", "tell"),
            ("ai.agent.prompt.media_describe_video", "en", "tell"),
            ("ai.agent.prompt.memory", "en", "remember"),
            ("ai.agent.prompt.people", "en", "remember"),
            ("ai.collective.contact_remembered", "en", "remember"),
            ("ai.offers.delivering_note", "en", "tell"),
            ("ai.offers.status.open", "en", "decide"),
            ("core.post.anecdote_needs_teller", "en", "tell"),
        ],
    ),
];

fn spaced(text: &str, lang: Lang) -> String {
    let lower = match lang {
        Lang::Tr => text.replace('İ', "i").replace('I', "ı").to_lowercase(),
        Lang::En => text.to_lowercase(),
    };
    let words: Vec<&str> = lower.split(|c: char| !(c.is_alphanumeric() || c == '\'' || c == '’')).filter(|w| !w.is_empty()).collect();
    format!(" {} ", words.join(" "))
}

fn banned_in(text: &str, lang: Lang) -> Vec<String> {
    let line = spaced(text, lang);
    match lang {
        Lang::Tr => {
            let mut found: Vec<String> = BANNED_TR.iter().filter(|w| line.contains(&format!(" {w}"))).map(|w| w.to_string()).collect();
            if line.split(' ').any(|w| w.chars().count() > 5 && (w.contains("meli") || w.contains("malı"))) {
                found.push("-meli/-malı".into());
            }
            found
        }
        Lang::En => BANNED_EN.iter().filter(|w| line.contains(&format!(" {w}"))).map(|w| w.trim().to_string()).collect(),
    }
}

fn clone_texts() -> Vec<(String, Lang, String)> {
    let mut all = Vec::new();
    for lang in Lang::ALL {
        let cat = &catalogs()[lang.index()];
        let mut keys: Vec<&String> = cat.keys().filter(|k| k.starts_with("ai.")).collect();
        keys.extend(CLONE_CORE.lines().map(str::trim).filter(|k| !k.is_empty()).filter_map(|k| cat.get_key_value(k).map(|(key, _)| key)));
        keys.sort();
        for key in keys {
            all.push((key.clone(), lang, cat[key].clone()));
        }
    }
    for (file, lang, text) in PROMPTS {
        for (n, line) in text.lines().enumerate() {
            all.push((format!("{file}:{}", n + 1), lang, line.to_string()));
        }
    }
    all
}

#[test]
fn every_core_key_the_clone_reads_exists() {
    let base = &catalogs()[DEFAULT.index()];
    let missing: Vec<&str> = CLONE_CORE.lines().map(str::trim).filter(|k| !k.is_empty() && !base.contains_key(*k)).collect();
    assert!(missing.is_empty(), "{missing:?}");
}

#[test]
fn what_the_clone_reads_carries_facts_and_no_steering_words() {
    let mut used = Vec::new();
    let mut found = Vec::new();
    for (name, lang, text) in clone_texts() {
        for word in banned_in(&text, lang) {
            let at = (name.as_str(), lang.code(), word.as_str());
            match ALLOWED.iter().flat_map(|(_, pairs)| pairs.iter()).find(|a| (a.0, a.1, a.2) == at) {
                Some(allowed) => used.push(*allowed),
                None => found.push(format!("(\"{name}\", \"{}\", \"{word}\"),", lang.code())),
            }
        }
    }
    assert!(found.is_empty(), "{}", found.join("\n"));
    for (why, pairs) in ALLOWED {
        for allowed in pairs.iter() {
            assert!(used.contains(allowed), "the {why} allowlist entry {allowed:?} no longer matches anything");
        }
    }
}

#[test]
fn the_steering_scan_catches_each_banned_word_and_lets_facts_through() {
    for (text, word) in [
        ("Şimdi ne yapmak istersen yap.", "istersen"),
        ("Bunu unutma.", "unutma"),
        ("Yeniden düşünebilirsin.", "düşün"),
        ("Lütfen yaz.", "lütfen"),
        ("Kişiye söyle.", "söyle"),
        ("Ona anlat.", "anlat"),
        ("Başka bir yol dene.", "dene"),
        ("Duş almam gerek.", "gerek"),
        ("Bir yol öner.", "öner"),
        ("Kendin karar ver.", "karar ver"),
        ("Devam et.", "devam et"),
        ("Hesaba kat.", "hesaba kat"),
        ("Tuvalete gitmeliyim.", "-meli/-malı"),
    ] {
        assert!(banned_in(text, Lang::Tr).contains(&word.to_string()), "{text}");
    }
    for (text, word) in [
        ("You should write.", "should"),
        ("You must write.", "must"),
        ("Consider it.", "consider"),
        ("Remember this.", "remember"),
        ("Try again.", "try"),
        ("Please write.", "please"),
        ("Tell the person.", "tell"),
        ("Decide as yourself.", "decide"),
        ("Continue your answer.", "continu"),
        ("Keep in mind that.", "keep in mind"),
        ("You can look.", "you can"),
        ("Feel free to look.", "feel free"),
    ] {
        assert!(banned_in(text, Lang::En).contains(&word.to_string()), "{text}");
    }
    for text in ["Son mesajı döner.", "Ona hiçbir şey gitmez.", "İstekleri ve kuralları:"] {
        assert!(banned_in(text, Lang::Tr).is_empty(), "{text}");
    }
    for text in ["You can't write to them now.", "Calling stay_silent sends nothing."] {
        assert!(banned_in(text, Lang::En).is_empty(), "{text}");
    }
}
