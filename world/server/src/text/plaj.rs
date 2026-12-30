//! Words for the beach buffet's orders, had on a lounger at the beach: a cold meal or a snack from the house menus, a
//! cold drink from the house list, said where they happen.

use crate::rules::meals::Meal;
use crate::rules::snacks::Snack;
use crate::text::Phrase;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PlajWords {
    Ate,
    Eating,
}

pub fn meal_words(words: PlajWords) -> (&'static str, &'static str) {
    match words {
        PlajWords::Ate => ("plajda şezlongda {tr} yedim", "had {en_a} on a lounger at the beach"),
        PlajWords::Eating => ("plajda şezlongda {tr} yiyorum", "I am having {en_a} on a lounger at the beach"),
    }
}

pub fn said(words: PlajWords, m: &Meal) -> (String, String) {
    let (tr, en) = meal_words(words);
    (tr.replace("{tr}", m.tr), en.replace("{en_a}", m.en_a).replace("{en}", m.en))
}

pub use crate::text::snacks::SnackWords;

pub fn snack_words(words: SnackWords) -> (&'static str, &'static str) {
    match words {
        SnackWords::Ate => ("plajda şezlongda {tr} yedim", "ate {en_a} on a lounger at the beach"),
        SnackWords::Noun => ("{tr}", "my {en} at the beach"),
        SnackWords::Left => ("Plajda {acc} yarıda bıraktım.", "I left my {en} at the beach half-eaten."),
        SnackWords::LeftForJob => (
            "Bu iş geldiğinde plajda {tr} yiyordum, yarıda bıraktım.",
            "This job came in, so I left my {en} at the beach half-eaten.",
        ),
        SnackWords::Eating => ("plajda şezlongda {tr} yiyorum", "I am eating {en_a} on a lounger at the beach"),
    }
}

pub fn snack_said(words: SnackWords, s: &Snack) -> (String, String) {
    let (tr, en) = snack_words(words);
    (
        tr.replace("{tr}", s.tr).replace("{acc}", s.acc),
        en.replace("{en_a}", s.en_a).replace("{en}", s.en),
    )
}

pub const SWAM: Phrase = Phrase {
    kind: "exercise",
    past: ("plajda havuzun bir kulvarında yüzdüm", "swam in a lane of the pool at the beach"),
    noun: ("kulvarda yüzüş", "my swim in a lane at the beach"),
};

pub const ICE_CREAM: Phrase = Phrase {
    kind: "ice_cream",
    past: ("plajda şezlongda dondurma yedim", "had ice cream on a lounger at the beach"),
    noun: ("dondurma", "my ice cream at the beach"),
};

pub const ICE_CREAM_DOING: (&str, &str) = ("plajda şezlongda dondurma yiyorum", "I am having ice cream on a lounger at the beach");

pub const DRANK: Phrase = Phrase {
    kind: "drink",
    past: ("plajda şezlongda {drink} içtim", "drank {a_drink} on a lounger at the beach"),
    noun: ("{drink}", "my {drink}"),
};

pub const DRINKING: (&str, &str) = ("plajda şezlongda {drink} içiyorum", "I am drinking {a_drink} on a lounger at the beach");

pub fn drinking(id: &str) -> Option<(String, String)> {
    let (tr, en, a) = crate::life::beverage_words(id)?;
    Some((DRINKING.0.replace("{drink}", tr), DRINKING.1.replace("{a_drink}", &a).replace("{drink}", en)))
}

/// What the engram is doing with a buffet order on a lounger, in Turkish and English.
pub fn doing(kind: &str, id: &str) -> Option<(String, String)> {
    if kind == crate::plaj::ICE_CREAM {
        return Some((ICE_CREAM_DOING.0.to_string(), ICE_CREAM_DOING.1.to_string()));
    }
    if kind == crate::choices::EAT {
        return crate::rules::meals::meal_of(id).map(|m| said(PlajWords::Eating, m));
    }
    if kind == crate::choices::SNACK {
        return crate::rules::snacks::snack_of(id).map(|s| snack_said(SnackWords::Eating, s));
    }
    drinking(id)
}

#[cfg(test)]
mod tests {
    #[test]
    fn every_buffet_order_has_its_words_in_both_languages() {
        assert!(super::doing(crate::plaj::ICE_CREAM, "").is_some());
        for (kind, _) in crate::plaj::SERVED {
            for id in crate::plaj::offered(kind) {
                let (tr, en) = super::doing(kind, id).unwrap_or_else(|| panic!("{kind}.{id} has no words"));
                assert!(tr.contains("plajda") && en.contains("at the beach"), "{kind}.{id}: {tr} / {en}");
                assert!(!tr.contains('{') && !en.contains('{'), "{kind}.{id}: {tr} / {en}");
            }
        }
    }
}
