//! Words for what the engram makes and does for itself at the camp: a grill dish from the house menu or the trout it
//! caught, a drink from the cooler, a coffee from the cezve on the camp stove, a night in a tent. Said where they
//! happen; the pastimes by the fire and in the hammock have their own phrases (text.rs PHRASES).

use crate::layout::{house, Item};
use crate::rules::meals::Meal;
use crate::text::Phrase;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum KampWords {
    Ate,
    Eating,
}

pub fn meal_words(words: KampWords) -> (&'static str, &'static str) {
    match words {
        KampWords::Ate => ("kamp alanında mangalda {tr} pişirip yedim", "grilled {en_a} at the camp and ate it"),
        KampWords::Eating => ("kamp alanında mangalda {tr} pişirip yiyorum", "I am grilling {en_a} at the camp and eating it"),
    }
}

pub fn said(words: KampWords, m: &Meal) -> (String, String) {
    let (tr, en) = meal_words(words);
    (tr.replace("{tr}", m.tr), en.replace("{en_a}", m.en_a).replace("{en}", m.en))
}

pub const DRANK: Phrase = Phrase {
    kind: "drink",
    past: ("kamp alanında soğutucudan {drink} içtim", "drank {a_drink} from the cooler at the camp"),
    noun: ("{drink}", "my {drink}"),
};

pub const BREWED: Phrase = Phrase {
    kind: "coffee",
    past: (
        "kamp ocağında cezvede {drink} yapıp içtim",
        "made {a_drink} in the cezve on the camp stove and drank it",
    ),
    noun: ("{drink}", "my {drink}"),
};

// The camp's own lines for a kind with no drink named in it: the trout, the Turkish coffee, the night in a tent.
pub const OWN: [Phrase; 3] = [
    Phrase {
        kind: crate::choices::EAT,
        past: (
            "kamp alanında göletten alabalık tutup mangalda pişirip yedim",
            "caught a trout in the camp's pond, grilled it and ate it",
        ),
        noun: ("alabalık", "my trout"),
    },
    Phrase {
        kind: "turkish_coffee",
        past: (
            "kamp ocağında cezvede Türk kahvesi pişirip içtim",
            "made Turkish coffee in the cezve on the camp stove and drank it",
        ),
        noun: ("Türk kahvesi", "my Turkish coffee"),
    },
    Phrase {
        kind: crate::life::SLEEP,
        past: ("kamp alanında çadırda uyudum", "slept in a tent at the camp"),
        noun: ("çadırdaki uyku", "my night in a tent"),
    },
];

pub const DOING: [(&str, &str, &str); 3] = [
    (
        crate::choices::EAT,
        "kamp alanında göletten alabalık tutup mangalda pişiriyorum",
        "I am catching a trout in the camp's pond to grill it",
    ),
    (
        "turkish_coffee",
        "kamp ocağında cezvede Türk kahvesi pişirip içiyorum",
        "I am making Turkish coffee in the cezve on the camp stove and drinking it",
    ),
    (crate::life::SLEEP, "kamp alanında çadırda uyuyorum", "I am sleeping in a tent at the camp"),
];

pub const DRINKING: (&str, &str) = (
    "kamp alanında soğutucudan {drink} içiyorum",
    "I am drinking {a_drink} from the cooler at the camp",
);
pub const BREWING: (&str, &str) = (
    "kamp ocağında cezvede {drink} yapıp içiyorum",
    "I am making {a_drink} in the cezve on the camp stove and drinking it",
);

/// The camp copy an act was at, when its move is one the camp serves (not a pastime by the fire or in the hammock).
pub fn served_at(kind: &str, variant: Option<&str>, copy: Option<&str>) -> Option<&'static Item> {
    let c = copy.and_then(|id| house().item(id))?;
    crate::kamp::served(kind, variant, Some(c)).then_some(c)
}

/// What the engram is doing in a camp act, said where it happens.
pub fn doing(kind: &str, variant: Option<&str>) -> Option<(String, String)> {
    if let Some(m) = variant.and_then(crate::rules::meals::meal_of).filter(|_| kind == crate::choices::EAT) {
        return Some(said(KampWords::Eating, m));
    }
    let words = |(tr, en): (&str, &str), id: &str| {
        let (dt, de, da) = crate::life::beverage_words(id)?;
        Some((tr.replace("{drink}", dt), en.replace("{a_drink}", &da).replace("{drink}", de)))
    };
    match (kind, variant) {
        ("drink", Some(id)) => words(DRINKING, id),
        ("coffee", Some(id)) => words(BREWING, id),
        _ => DOING.iter().find(|(k, _, _)| *k == kind).map(|(_, tr, en)| (tr.to_string(), en.to_string())),
    }
}

/// The camp's line for a kind with a drink named in it (a cooler drink, a cezve coffee).
pub fn named(kind: &str) -> Option<&'static Phrase> {
    match kind {
        "drink" => Some(&DRANK),
        "coffee" => Some(&BREWED),
        _ => None,
    }
}

/// The camp's own line for a kind with nothing named in it (the trout, the Turkish coffee, the tent).
pub fn own(kind: &str) -> Option<&'static Phrase> {
    OWN.iter().find(|p| p.kind == kind)
}
