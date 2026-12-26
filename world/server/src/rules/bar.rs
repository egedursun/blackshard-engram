use serde_json::{json, Value};

pub const DRINK_KEY: &str = "drink";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Glass {
    Pint,
    Wine,
    Flute,
    Rocks,
    Highball,
    Martini,
    Coupe,
    Margarita,
    Sake,
    Shot,
}

impl Glass {
    pub const ALL: [Glass; 10] = [
        Glass::Pint,
        Glass::Wine,
        Glass::Flute,
        Glass::Rocks,
        Glass::Highball,
        Glass::Martini,
        Glass::Coupe,
        Glass::Margarita,
        Glass::Sake,
        Glass::Shot,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            Glass::Pint => "pint",
            Glass::Wine => "wine",
            Glass::Flute => "flute",
            Glass::Rocks => "rocks",
            Glass::Highball => "highball",
            Glass::Martini => "martini",
            Glass::Coupe => "coupe",
            Glass::Margarita => "margarita",
            Glass::Sake => "sake",
            Glass::Shot => "shot",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Ritual {
    Beer,
    Wine,
    Champagne,
    Spirit,
    Shaken,
    Stirred,
    Built,
    Blended,
}

impl Ritual {
    pub const ALL: [Ritual; 8] = [
        Ritual::Beer,
        Ritual::Wine,
        Ritual::Champagne,
        Ritual::Spirit,
        Ritual::Shaken,
        Ritual::Stirred,
        Ritual::Built,
        Ritual::Blended,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            Ritual::Beer => "beer",
            Ritual::Wine => "wine",
            Ritual::Champagne => "champagne",
            Ritual::Spirit => "spirit",
            Ritual::Shaken => "shaken",
            Ritual::Stirred => "stirred",
            Ritual::Built => "built",
            Ritual::Blended => "blended",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Touch {
    None,
    Tap,
    Bottle,
    Neat,
    Rocks,
    Muddle,
    SaltRim,
}

impl Touch {
    pub fn as_str(self) -> &'static str {
        match self {
            Touch::None => "none",
            Touch::Tap => "tap",
            Touch::Bottle => "bottle",
            Touch::Neat => "neat",
            Touch::Rocks => "rocks",
            Touch::Muddle => "muddle",
            Touch::SaltRim => "salt_rim",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Garnish {
    None,
    Lime,
    Lemon,
    Orange,
    Olive,
    Mint,
    Cherry,
    Celery,
    Pineapple,
    Coffee,
}

impl Garnish {
    pub fn as_str(self) -> &'static str {
        match self {
            Garnish::None => "none",
            Garnish::Lime => "lime",
            Garnish::Lemon => "lemon",
            Garnish::Orange => "orange",
            Garnish::Olive => "olive",
            Garnish::Mint => "mint",
            Garnish::Cherry => "cherry",
            Garnish::Celery => "celery",
            Garnish::Pineapple => "pineapple",
            Garnish::Coffee => "coffee",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Drink {
    pub id: &'static str,
    pub tr: &'static str,
    pub en: &'static str,
    pub glass: Glass,
    pub ritual: Ritual,
    pub touch: Touch,
    pub colour: &'static str,
    pub ice: bool,
    pub garnish: Garnish,
}

const fn drink(
    id: &'static str,
    names: (&'static str, &'static str),
    glass: Glass,
    (ritual, touch): (Ritual, Touch),
    colour: &'static str,
    ice: bool,
    garnish: Garnish,
) -> Drink {
    Drink {
        id,
        tr: names.0,
        en: names.1,
        glass,
        ritual,
        touch,
        colour,
        ice,
        garnish,
    }
}

pub const DRINKS: [Drink; 28] = [
    drink(
        "beer",
        ("bira", "beer"),
        Glass::Pint,
        (Ritual::Beer, Touch::Tap),
        "#e1a33b",
        false,
        Garnish::None,
    ),
    drink(
        "red_wine",
        ("kırmızı şarap", "red wine"),
        Glass::Wine,
        (Ritual::Wine, Touch::None),
        "#6d1830",
        false,
        Garnish::None,
    ),
    drink(
        "white_wine",
        ("beyaz şarap", "white wine"),
        Glass::Wine,
        (Ritual::Wine, Touch::None),
        "#e8dc94",
        false,
        Garnish::None,
    ),
    drink(
        "rose_wine",
        ("roze şarap", "rosé wine"),
        Glass::Wine,
        (Ritual::Wine, Touch::None),
        "#ee9aa6",
        false,
        Garnish::None,
    ),
    drink(
        "champagne",
        ("şampanya", "champagne"),
        Glass::Flute,
        (Ritual::Champagne, Touch::None),
        "#f1dd98",
        false,
        Garnish::None,
    ),
    drink(
        "cider",
        ("elma şarabı", "cider"),
        Glass::Pint,
        (Ritual::Beer, Touch::Bottle),
        "#e6b552",
        false,
        Garnish::None,
    ),
    drink(
        "sangria",
        ("sangria", "sangria"),
        Glass::Wine,
        (Ritual::Wine, Touch::None),
        "#94203a",
        true,
        Garnish::Orange,
    ),
    drink(
        "sake",
        ("sake", "sake"),
        Glass::Sake,
        (Ritual::Spirit, Touch::Neat),
        "#efeadb",
        false,
        Garnish::None,
    ),
    drink(
        "soju",
        ("soju", "soju"),
        Glass::Shot,
        (Ritual::Spirit, Touch::Neat),
        "#e9f0ee",
        false,
        Garnish::None,
    ),
    drink(
        "whisky",
        ("viski", "whisky"),
        Glass::Rocks,
        (Ritual::Spirit, Touch::Rocks),
        "#c0782a",
        true,
        Garnish::None,
    ),
    drink(
        "vodka",
        ("votka", "vodka"),
        Glass::Shot,
        (Ritual::Spirit, Touch::Neat),
        "#edf2f5",
        false,
        Garnish::None,
    ),
    drink(
        "rum",
        ("rom", "rum"),
        Glass::Rocks,
        (Ritual::Spirit, Touch::Rocks),
        "#a9632a",
        true,
        Garnish::None,
    ),
    drink(
        "tequila",
        ("tekila", "tequila"),
        Glass::Shot,
        (Ritual::Spirit, Touch::Neat),
        "#eee2b0",
        false,
        Garnish::Lime,
    ),
    drink(
        "gin",
        ("cin", "gin"),
        Glass::Rocks,
        (Ritual::Spirit, Touch::Rocks),
        "#e6efef",
        true,
        Garnish::None,
    ),
    drink(
        "cognac",
        ("konyak", "cognac"),
        Glass::Rocks,
        (Ritual::Spirit, Touch::Neat),
        "#9c4e1d",
        false,
        Garnish::None,
    ),
    drink(
        "liqueur",
        ("likör", "liqueur"),
        Glass::Shot,
        (Ritual::Spirit, Touch::Neat),
        "#8a2f24",
        false,
        Garnish::None,
    ),
    drink(
        "gin_tonic",
        ("cin tonik", "gin and tonic"),
        Glass::Highball,
        (Ritual::Built, Touch::None),
        "#e3efe4",
        true,
        Garnish::Lime,
    ),
    drink(
        "margarita",
        ("margarita", "margarita"),
        Glass::Margarita,
        (Ritual::Built, Touch::SaltRim),
        "#d6e39a",
        false,
        Garnish::Lime,
    ),
    drink(
        "mojito",
        ("mojito", "mojito"),
        Glass::Highball,
        (Ritual::Built, Touch::Muddle),
        "#cfe6ac",
        true,
        Garnish::Mint,
    ),
    drink(
        "martini",
        ("martini", "martini"),
        Glass::Martini,
        (Ritual::Stirred, Touch::None),
        "#ebeedd",
        false,
        Garnish::Olive,
    ),
    drink(
        "negroni",
        ("negroni", "negroni"),
        Glass::Rocks,
        (Ritual::Stirred, Touch::None),
        "#b3222b",
        true,
        Garnish::Orange,
    ),
    drink(
        "aperol_spritz",
        ("aperol spritz", "Aperol spritz"),
        Glass::Wine,
        (Ritual::Built, Touch::None),
        "#ef7a2b",
        true,
        Garnish::Orange,
    ),
    drink(
        "old_fashioned",
        ("old fashioned", "old fashioned"),
        Glass::Rocks,
        (Ritual::Stirred, Touch::None),
        "#ad5d1d",
        true,
        Garnish::Orange,
    ),
    drink(
        "whiskey_sour",
        ("whiskey sour", "whiskey sour"),
        Glass::Coupe,
        (Ritual::Shaken, Touch::None),
        "#e0b860",
        false,
        Garnish::Cherry,
    ),
    drink(
        "espresso_martini",
        ("espresso martini", "espresso martini"),
        Glass::Martini,
        (Ritual::Shaken, Touch::None),
        "#3b2519",
        false,
        Garnish::Coffee,
    ),
    drink(
        "pina_colada",
        ("piña colada", "piña colada"),
        Glass::Highball,
        (Ritual::Blended, Touch::None),
        "#f3ead0",
        false,
        Garnish::Pineapple,
    ),
    drink(
        "bloody_mary",
        ("bloody mary", "Bloody Mary"),
        Glass::Highball,
        (Ritual::Built, Touch::None),
        "#a3271f",
        true,
        Garnish::Celery,
    ),
    drink(
        "cosmopolitan",
        ("cosmopolitan", "cosmopolitan"),
        Glass::Martini,
        (Ritual::Shaken, Touch::None),
        "#dd4d68",
        false,
        Garnish::Lime,
    ),
];

pub fn drink_of(id: &str) -> Option<&'static Drink> {
    DRINKS.iter().find(|d| d.id == id)
}

pub const GARNISHES: [Garnish; 10] = [
    Garnish::None,
    Garnish::Lime,
    Garnish::Lemon,
    Garnish::Orange,
    Garnish::Olive,
    Garnish::Mint,
    Garnish::Cherry,
    Garnish::Celery,
    Garnish::Pineapple,
    Garnish::Coffee,
];

pub fn catalog() -> Value {
    json!({
        "glasses": Glass::ALL.iter().map(|g| g.as_str()).collect::<Vec<_>>(),
        "rituals": Ritual::ALL.iter().map(|r| r.as_str()).collect::<Vec<_>>(),
        "garnishes": GARNISHES.iter().map(|g| g.as_str()).collect::<Vec<_>>(),
        "drinks": DRINKS.iter().map(|d| json!({
            "id": d.id,
            "tr": d.tr,
            "en": d.en,
            "glass": d.glass.as_str(),
            "ritual": d.ritual.as_str(),
            "touch": d.touch.as_str(),
            "colour": d.colour,
            "ice": d.ice,
            "garnish": d.garnish.as_str(),
        })).collect::<Vec<_>>(),
    })
}

pub fn export(dir: &std::path::Path) -> Result<(), String> {
    let text = serde_json::to_string_pretty(&catalog()).map_err(|e| e.to_string())?;
    std::fs::write(dir.join("bar.json"), format!("{text}\n")).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    const SPEC: [&str; 28] = [
        "bira",
        "kırmızı şarap",
        "beyaz şarap",
        "roze şarap",
        "şampanya",
        "elma şarabı",
        "sangria",
        "sake",
        "soju",
        "viski",
        "votka",
        "rom",
        "tekila",
        "cin",
        "konyak",
        "likör",
        "cin tonik",
        "margarita",
        "mojito",
        "martini",
        "negroni",
        "aperol spritz",
        "old fashioned",
        "whiskey sour",
        "espresso martini",
        "piña colada",
        "bloody mary",
        "cosmopolitan",
    ];

    #[test]
    fn the_catalog_holds_the_twenty_eight_drinks_of_the_spec_in_both_languages_each_once() {
        let names: Vec<&str> = DRINKS.iter().map(|d| d.tr).collect();
        assert_eq!(names, SPEC);
        for (i, d) in DRINKS.iter().enumerate() {
            assert!(!d.en.trim().is_empty(), "{}", d.id);
            assert!(d.id.bytes().all(|b| b.is_ascii_lowercase() || b == b'_'), "{}", d.id);
            assert!(DRINKS[..i].iter().all(|o| o.id != d.id && o.en != d.en), "{}", d.id);
            assert_eq!(drink_of(d.id), Some(d));
            let hex = d.colour.strip_prefix('#').unwrap_or("");
            assert!(hex.len() == 6 && hex.bytes().all(|b| b.is_ascii_hexdigit()), "{}", d.colour);
        }
        assert_eq!(drink_of("water"), None);
    }

    #[test]
    fn every_glass_and_ritual_of_the_spec_is_used_and_each_ritual_pours_into_fitting_glasses() {
        for g in Glass::ALL {
            assert!(DRINKS.iter().any(|d| d.glass == g), "{}", g.as_str());
        }
        for r in Ritual::ALL {
            assert!(DRINKS.iter().any(|d| d.ritual == r), "{}", r.as_str());
        }
        let ritual = |id: &str| drink_of(id).map(|d| (d.ritual, d.touch));
        assert_eq!(ritual("beer"), Some((Ritual::Beer, Touch::Tap)));
        assert_eq!(ritual("cider"), Some((Ritual::Beer, Touch::Bottle)));
        assert_eq!(ritual("champagne").map(|r| r.0), Some(Ritual::Champagne));
        assert_eq!(ritual("martini").map(|r| r.0), Some(Ritual::Stirred));
        assert_eq!(ritual("negroni").map(|r| r.0), Some(Ritual::Stirred));
        assert_eq!(ritual("mojito"), Some((Ritual::Built, Touch::Muddle)));
        assert_eq!(ritual("margarita"), Some((Ritual::Built, Touch::SaltRim)));
        assert_eq!(ritual("pina_colada").map(|r| r.0), Some(Ritual::Blended));
        for d in DRINKS {
            match d.ritual {
                Ritual::Beer => assert!(d.glass == Glass::Pint && matches!(d.touch, Touch::Tap | Touch::Bottle), "{}", d.id),
                Ritual::Wine => assert_eq!(d.glass, Glass::Wine, "{}", d.id),
                Ritual::Champagne => assert_eq!(d.glass, Glass::Flute, "{}", d.id),
                Ritual::Spirit => {
                    assert!(matches!(d.touch, Touch::Neat | Touch::Rocks), "{}", d.id);
                    assert_eq!(d.ice, d.touch == Touch::Rocks, "{}", d.id);
                }
                Ritual::Shaken | Ritual::Stirred | Ritual::Blended => assert_eq!(d.touch, Touch::None, "{}", d.id),
                Ritual::Built => assert!(matches!(d.touch, Touch::None | Touch::Muddle | Touch::SaltRim), "{}", d.id),
            }
        }
    }

    #[test]
    fn the_screen_reads_the_catalog_from_the_exported_file() {
        let dir = tempfile::tempdir().unwrap();
        export(dir.path()).unwrap();
        let text = std::fs::read_to_string(dir.path().join("bar.json")).unwrap();
        let v: Value = serde_json::from_str(&text).unwrap();
        assert_eq!(v["drinks"].as_array().unwrap().len(), 28);
        assert_eq!(v["drinks"][20]["id"], "negroni");
        assert_eq!(v["drinks"][20]["glass"], "rocks");
        assert_eq!(v["glasses"].as_array().unwrap().len(), 10);
    }
}
