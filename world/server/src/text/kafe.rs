//! Words for orders at the café: the same menus as at home, said where they happen.

use crate::rules::meals::Meal;
use crate::text::Phrase;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum KafeWords {
    Ate,
    Eating,
}

pub fn meal_words(words: KafeWords) -> (&'static str, &'static str) {
    match words {
        KafeWords::Ate => ("kafede {tr} yedim", "had {en_a} at the café"),
        KafeWords::Eating => ("kafede {tr} yiyorum", "I am having {en_a} at the café"),
    }
}

pub fn said(words: KafeWords, m: &Meal) -> (String, String) {
    let (tr, en) = meal_words(words);
    (tr.replace("{tr}", m.tr), en.replace("{en_a}", m.en_a).replace("{en}", m.en))
}

pub const DRANK: Phrase = Phrase {
    kind: "drink",
    past: ("kafede {drink} içtim", "drank {a_drink} at the café"),
    noun: ("{drink}", "my {drink}"),
};

pub const DRINKING: (&str, &str) = ("kafede {drink} içiyorum", "I am drinking {a_drink} at the café");

pub fn drinking(id: &str) -> Option<(String, String)> {
    let (tr, en, a) = crate::life::beverage_words(id)?;
    Some((DRINKING.0.replace("{drink}", tr), DRINKING.1.replace("{a_drink}", &a).replace("{drink}", en)))
}
