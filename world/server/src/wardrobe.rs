use serde::{Deserialize, Serialize};

use crate::protocol::Physique;
use crate::rules::wardrobe::{
    Legacy, LegacyTone, Piece, Slot, Style, Swatch, BEARDS, COLOURS, EYES, HAIR_COLOURS, HAIR_STYLES, JACKET, LEGACY_FEMALE, LEGACY_MALE, MEDIUM, NO_BEARD,
    NO_SOCKS, PATTERNS, PIECES, PLAIN, SKINS, TRAINERS, TROUSERS, TSHIRT,
};
use crate::text::Lang;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Tone {
    pub main: String,
    #[serde(default)]
    pub shades: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Shade {
    pub name: String,
    #[serde(default)]
    pub tone: Option<Tone>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Hair {
    pub style: String,
    pub colour: String,
    #[serde(default)]
    pub tone: Option<Tone>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Worn {
    pub piece: String,
    #[serde(default)]
    pub colour: Option<String>,
    pub pattern: String,
    #[serde(default)]
    pub tone: Option<Tone>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Look {
    pub build: String,
    pub skin: Shade,
    pub eyes: Shade,
    pub hair: Hair,
    pub beard: Hair,
    #[serde(default)]
    pub one_piece: Option<Worn>,
    #[serde(default)]
    pub top: Option<Worn>,
    #[serde(default)]
    pub outer: Option<Worn>,
    #[serde(default)]
    pub bottom: Option<Worn>,
    pub socks: Worn,
    pub shoes: Worn,
    #[serde(default)]
    pub head: Option<Worn>,
    #[serde(default)]
    pub eyewear: Option<Worn>,
    #[serde(default)]
    pub extras: Vec<Worn>,
}

fn linear(c: f64) -> f64 {
    if c <= 0.04045 {
        c / 12.92
    } else {
        ((c + 0.055) / 1.055).powf(2.4)
    }
}

pub fn rgb(hex: &str) -> Option<[u8; 3]> {
    let h = hex.strip_prefix('#')?;
    if h.len() != 6 || !h.chars().all(|c| c.is_ascii_hexdigit()) {
        return None;
    }
    let at = |i: usize| u8::from_str_radix(&h[i..i + 2], 16).ok();
    Some([at(0)?, at(2)?, at(4)?])
}

pub fn oklab(hex: &str) -> Option<[f64; 3]> {
    let [r, g, b] = rgb(hex)?.map(|c| linear(f64::from(c) / 255.0));
    let l = (0.412_221_470_8 * r + 0.536_332_536_3 * g + 0.051_445_992_9 * b).cbrt();
    let m = (0.211_903_498_2 * r + 0.680_699_545_1 * g + 0.107_396_956_6 * b).cbrt();
    let s = (0.088_302_461_9 * r + 0.281_718_837_6 * g + 0.629_978_700_5 * b).cbrt();
    Some([
        0.210_454_255_3 * l + 0.793_617_785 * m - 0.004_072_046_8 * s,
        1.977_998_495_1 * l - 2.428_592_205 * m + 0.450_593_709_9 * s,
        0.025_904_037_1 * l + 0.782_771_766_2 * m - 0.808_675_766 * s,
    ])
}

pub fn nearest(hex: &str, swatches: &'static [Swatch]) -> Option<&'static Swatch> {
    let at = oklab(hex)?;
    let gap = |s: &Swatch| {
        oklab(s.tone)
            .map(|o| o.iter().zip(at).map(|(a, b)| (a - b).powi(2)).sum::<f64>())
            .unwrap_or(f64::INFINITY)
    };
    swatches.iter().min_by(|a, b| gap(a).total_cmp(&gap(b)))
}

fn tone_of(t: &LegacyTone) -> Tone {
    Tone {
        main: t.main.to_string(),
        shades: t.shades.iter().map(|s| s.to_string()).collect(),
    }
}

fn named(t: &LegacyTone, swatches: &'static [Swatch]) -> String {
    nearest(t.main, swatches).map(|s| s.id).unwrap_or_default().to_string()
}

fn worn(piece: &str, t: &LegacyTone) -> Worn {
    Worn {
        piece: piece.to_string(),
        colour: Some(named(t, &COLOURS)),
        pattern: PLAIN.to_string(),
        tone: Some(tone_of(t)),
    }
}

fn from_legacy(l: &Legacy) -> Look {
    Look {
        build: MEDIUM.to_string(),
        skin: Shade {
            name: named(&l.skin, &SKINS),
            tone: Some(tone_of(&l.skin)),
        },
        eyes: Shade {
            name: named(&l.eyes, &EYES),
            tone: Some(tone_of(&l.eyes)),
        },
        hair: Hair {
            style: l.hair_style.to_string(),
            colour: named(&l.hair, &HAIR_COLOURS),
            tone: Some(tone_of(&l.hair)),
        },
        beard: Hair {
            style: NO_BEARD.to_string(),
            colour: named(&l.hair, &HAIR_COLOURS),
            tone: None,
        },
        one_piece: None,
        top: l.top.as_ref().map(|t| worn(TSHIRT, t)),
        outer: Some(worn(JACKET, &l.outer)),
        bottom: Some(worn(TROUSERS, &l.bottom)),
        socks: Worn {
            piece: NO_SOCKS.to_string(),
            colour: None,
            pattern: PLAIN.to_string(),
            tone: None,
        },
        shoes: worn(TRAINERS, &l.shoes),
        head: None,
        eyewear: None,
        extras: Vec::new(),
    }
}

pub fn legacy(body: Physique) -> Look {
    match body {
        Physique::Male => from_legacy(&LEGACY_MALE),
        Physique::Female => from_legacy(&LEGACY_FEMALE),
    }
}

pub fn piece(id: &str) -> Option<&'static Piece> {
    PIECES.iter().find(|p| p.id == id)
}

fn style(id: &str, all: &'static [Style]) -> Option<&'static Style> {
    all.iter().find(|s| s.id == id)
}

fn swatch(id: &str, all: &'static [Swatch]) -> Option<&'static Swatch> {
    all.iter().find(|s| s.id == id)
}

fn pick(lang: Lang, tr: &str, en: &str) -> String {
    lang.pick((tr, en)).to_string()
}

pub fn worn_words(w: &Worn, lang: Lang) -> String {
    let Some(p) = piece(&w.piece) else { return w.piece.clone() };
    let mut parts = Vec::new();
    if let Some(c) = w.colour.as_deref().filter(|_| p.coloured).and_then(|c| swatch(c, &COLOURS)) {
        parts.push(pick(lang, c.tr, c.en));
    }
    if let Some(pat) = PATTERNS.iter().find(|n| n.id == w.pattern && n.id != PLAIN) {
        parts.push(pick(lang, pat.tr, pat.en));
    }
    parts.push(pick(lang, p.tr, p.en));
    parts.join(" ")
}

fn hair_words(h: &Hair, styles: &'static [Style], lang: Lang) -> Option<String> {
    let s = style(&h.style, styles)?;
    let colour = swatch(&h.colour, &HAIR_COLOURS).filter(|_| s.id != crate::rules::wardrobe::BALD && s.id != NO_BEARD);
    Some(match colour {
        Some(c) => format!("{}, {}", pick(lang, s.tr, s.en), pick(lang, c.tr, c.en)),
        None => pick(lang, s.tr, s.en),
    })
}

pub struct Described {
    pub hair: Option<String>,
    pub beard: Option<String>,
    pub worn: Vec<String>,
}

pub fn order(look: &Look) -> Vec<(Slot, &Worn)> {
    let socks = Some(&look.socks).filter(|s| s.piece != NO_SOCKS);
    let single = [
        (Slot::OnePiece, look.one_piece.as_ref()),
        (Slot::Top, look.top.as_ref()),
        (Slot::Outer, look.outer.as_ref()),
        (Slot::Bottom, look.bottom.as_ref()),
        (Slot::Socks, socks),
        (Slot::Shoes, Some(&look.shoes)),
        (Slot::Head, look.head.as_ref()),
        (Slot::Eyewear, look.eyewear.as_ref()),
    ];
    let mut out: Vec<(Slot, &Worn)> = single.into_iter().filter_map(|(slot, w)| w.map(|w| (slot, w))).collect();
    out.extend(look.extras.iter().map(|e| (Slot::Extra, e)));
    out
}

pub fn describe(look: &Look, lang: Lang) -> Described {
    Described {
        hair: hair_words(&look.hair, &HAIR_STYLES, lang),
        beard: Some(&look.beard).filter(|b| b.style != NO_BEARD).and_then(|b| hair_words(b, &BEARDS, lang)),
        worn: order(look).into_iter().map(|(_, w)| worn_words(w, lang)).collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn todays_two_looks_take_the_nearest_catalog_colour_in_oklab_and_keep_their_exact_tones() {
        let male = legacy(Physique::Male);
        let female = legacy(Physique::Female);
        let colour = |w: &Option<Worn>| w.as_ref().and_then(|w| w.colour.clone()).unwrap_or_default();
        assert_eq!(
            (
                male.hair.colour.as_str(),
                colour(&male.outer).as_str(),
                colour(&male.bottom).as_str(),
                male.shoes.colour.as_deref()
            ),
            ("brown", "blue", "navy", Some("navy"))
        );
        assert_eq!(
            (
                female.hair.colour.as_str(),
                colour(&female.top).as_str(),
                colour(&female.outer).as_str(),
                colour(&female.bottom).as_str(),
                female.shoes.colour.as_deref()
            ),
            ("brown", "white", "green", "navy", Some("brown"))
        );
        assert_eq!((male.skin.name.as_str(), female.skin.name.as_str()), ("light", "light"));
        assert_eq!((male.eyes.name.as_str(), female.eyes.name.as_str()), ("black", "black"));
        assert_eq!(male.outer.as_ref().and_then(|w| w.tone.clone()).unwrap().main, "#3d5a94");
        assert_eq!(female.top.as_ref().and_then(|w| w.tone.clone()).unwrap().main, "#efe6d8");
        assert_eq!((male.build.as_str(), female.build.as_str()), (MEDIUM, MEDIUM));
        assert!(male.top.is_none(), "today's male jacket is closed over nothing");
    }

    #[test]
    fn nearest_is_exact_on_a_catalog_tone_and_refuses_what_is_not_a_colour() {
        for s in &COLOURS {
            assert_eq!(nearest(s.tone, &COLOURS).map(|n| n.id), Some(s.id));
        }
        assert!(nearest("blue", &COLOURS).is_none());
        assert!(nearest("#12345", &COLOURS).is_none());
    }

    #[test]
    fn a_look_is_told_by_name_colour_and_pattern_in_both_languages() {
        let male = legacy(Physique::Male);
        let tr = describe(&male, Lang::Tr);
        let en = describe(&male, Lang::En);
        assert_eq!(tr.hair.as_deref(), Some("kısa, kahverengi"));
        assert_eq!(tr.worn, ["mavi ceket", "lacivert kumaş pantolon", "lacivert spor ayakkabı"]);
        assert_eq!(en.worn, ["blue jacket", "navy trousers", "navy trainers"]);
        assert!(tr.beard.is_none());
        let striped = Worn {
            piece: "shirt".into(),
            colour: Some("navy".into()),
            pattern: "striped".into(),
            tone: None,
        };
        assert_eq!(worn_words(&striped, Lang::Tr), "lacivert çizgili gömlek");
        assert_eq!(worn_words(&striped, Lang::En), "navy striped shirt");
        let female = describe(&legacy(Physique::Female), Lang::Tr);
        assert_eq!(
            female.worn,
            ["beyaz tişört", "yeşil ceket", "lacivert kumaş pantolon", "kahverengi spor ayakkabı"]
        );
        assert_eq!(female.hair.as_deref(), Some("uzun, kahverengi"));
    }
}
