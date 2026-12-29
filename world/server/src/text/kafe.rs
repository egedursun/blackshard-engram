//! Words for orders at the café and the restaurant of Kafe sokak: the same menus as at home, said where they happen.
//! Bar orders keep the house bar's words.

use crate::rules::meals::Meal;
use crate::text::Phrase;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum KafeWords {
    Ate,
    Eating,
}

/// Where an order happened, by section: (Turkish locative, English place).
pub fn place(section: &str) -> (&'static str, &'static str) {
    match section {
        "restoran" => ("restoranda", "at the restaurant"),
        _ => ("kafede", "at the café"),
    }
}

pub fn meal_words(words: KafeWords) -> (&'static str, &'static str) {
    match words {
        KafeWords::Ate => ("{at} {tr} yedim", "had {en_a} {place}"),
        KafeWords::Eating => ("{at} {tr} yiyorum", "I am having {en_a} {place}"),
    }
}

pub fn said(words: KafeWords, section: &str, m: &Meal) -> (String, String) {
    let (tr, en) = meal_words(words);
    let (at, there) = place(section);
    (
        tr.replace("{at}", at).replace("{tr}", m.tr),
        en.replace("{en_a}", m.en_a).replace("{en}", m.en).replace("{place}", there),
    )
}

pub const DRANK: Phrase = Phrase {
    kind: "drink",
    past: ("kafede {drink} içtim", "drank {a_drink} at the café"),
    noun: ("{drink}", "my {drink}"),
};

pub const DRANK_RESTORAN: Phrase = Phrase {
    kind: "drink",
    past: ("restoranda {drink} içtim", "drank {a_drink} at the restaurant"),
    noun: ("{drink}", "my {drink}"),
};

pub fn drank(section: &str) -> &'static Phrase {
    match section {
        "restoran" => &DRANK_RESTORAN,
        _ => &DRANK,
    }
}

pub const DRINKING: (&str, &str) = ("{at} {drink} içiyorum", "I am drinking {a_drink} {place}");

pub fn drinking(section: &str, id: &str) -> Option<(String, String)> {
    let (tr, en, a) = crate::life::beverage_words(id)?;
    let (at, there) = place(section);
    Some((
        DRINKING.0.replace("{at}", at).replace("{drink}", tr),
        DRINKING.1.replace("{a_drink}", &a).replace("{drink}", en).replace("{place}", there),
    ))
}
