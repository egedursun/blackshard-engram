//! Words for the park buffet's orders: a picnic of a meal from the house menu, a thermos of tea or coffee from the
//! house drinks, said where they happen.

use crate::rules::meals::Meal;
use crate::text::Phrase;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ParkWords {
    Ate,
    Eating,
}

pub fn meal_words(words: ParkWords) -> (&'static str, &'static str) {
    match words {
        ParkWords::Ate => ("parkta piknik yapıp {tr} yedim", "had {en_a} on a picnic in the park"),
        ParkWords::Eating => ("parkta piknik yapıp {tr} yiyorum", "I am having {en_a} on a picnic in the park"),
    }
}

pub fn said(words: ParkWords, m: &Meal) -> (String, String) {
    let (tr, en) = meal_words(words);
    (tr.replace("{tr}", m.tr), en.replace("{en_a}", m.en_a).replace("{en}", m.en))
}

pub const DRANK: Phrase = Phrase {
    kind: "drink",
    past: ("parkta termostan {drink} içtim", "drank {a_drink} from a thermos in the park"),
    noun: ("{drink}", "my {drink}"),
};

pub const DRINKING: (&str, &str) = (
    "parkta bankta termostan {drink} içiyorum",
    "I am drinking {a_drink} from a thermos on a park bench",
);

pub fn drinking(id: &str) -> Option<(String, String)> {
    let (tr, en, a) = crate::life::beverage_words(id)?;
    Some((DRINKING.0.replace("{drink}", tr), DRINKING.1.replace("{a_drink}", &a).replace("{drink}", en)))
}
