use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use ts_rs::TS;

use crate::app::App;
use crate::protocol::Physique;
use crate::rules::wardrobe::{
    Legacy, LegacyTone, Modelled, Piece, Slot, Style, Swatch, ARM_BULK_PERMILLE, BALD, BAREFOOT, BEARD, BEARDS, BELLY_DROP_PERMILLE, BELLY_HEIGHT_PERMILLE,
    BELLY_OUT_PERMILLE, BELLY_SINK_PERMILLE, BELLY_WIDTH_PERMILLE, BODIES, BODY, BROWSE_BEATS, BUILD, BUILDS, COLOURS, DEEPER_PERMILLE, DRESS_ANIM,
    DRESS_ORDER, DRESS_SWAP_PERMILLE, EXTRA, EYE, EYES, FACE_FEMALE, FACE_MALE, HAIR, HAIR_COLOURS, HAIR_STYLES, IDENTITY, JACKET, JACKET_TRIM, LEGACY_FEMALE,
    LEGACY_MALE, LIGHTER_PERMILLE, MAX_EXTRAS, MEDIUM, NO_BEARD, NO_SOCKS, PATTERNS, PIECES, PLAIN, SHORTCUTS, SKIN, SKINS, STAND_BACK_PERMILLE,
    STUBBLE_PERMILLE, TONE_SHADES_MAX, TRAINERS, TRAINER_SOLE, TROUSERS, TSHIRT,
};
use crate::store::Sql;
use crate::text::Lang;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct Tone {
    pub main: String,
    #[serde(default)]
    pub shades: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct Shade {
    pub name: String,
    #[serde(default)]
    pub tone: Option<Tone>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct Hair {
    pub style: String,
    pub colour: String,
    #[serde(default)]
    pub tone: Option<Tone>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct Worn {
    pub piece: String,
    #[serde(default)]
    pub colour: Option<String>,
    pub pattern: String,
    #[serde(default)]
    pub tone: Option<Tone>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct Look {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub body: Option<Physique>,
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
        body: None,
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

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct BodyLooks {
    pub male: Look,
    pub female: Look,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Fault {
    Build,
    Skin,
    Eyes,
    HairStyle,
    HairColour,
    Beard,
    Piece(Slot),
    OnePieceAndParts,
    NoTop,
    NoBottom,
    Colour,
    NoColour,
    Uncoloured,
    Pattern,
    Unpatterned,
    Extras,
    Twice,
    Tone,
    Shortcut,
    NotModelled,
    Storage,
}

fn hex_ok(t: &str) -> bool {
    rgb(t).is_some()
}

fn tone_ok(t: &Option<Tone>) -> bool {
    t.as_ref()
        .is_none_or(|t| hex_ok(&t.main) && t.shades.len() <= TONE_SHADES_MAX && t.shades.iter().all(|s| hex_ok(s)))
}

fn worn_ok(w: &Worn, slot: Slot) -> Result<&'static Piece, Fault> {
    let p = piece(&w.piece).filter(|p| p.slot == slot).ok_or(Fault::Piece(slot))?;
    match (&w.colour, p.coloured) {
        (Some(c), true) if swatch(c, &COLOURS).is_none() => return Err(Fault::Colour),
        (None, true) => return Err(Fault::NoColour),
        (Some(_), false) => return Err(Fault::Uncoloured),
        _ => {}
    }
    if !PATTERNS.iter().any(|n| n.id == w.pattern) {
        return Err(Fault::Pattern);
    }
    if w.pattern != PLAIN && !p.patterned {
        return Err(Fault::Unpatterned);
    }
    if !tone_ok(&w.tone) {
        return Err(Fault::Tone);
    }
    Ok(p)
}

fn hair_ok(h: &Hair, styles: &'static [Style], fault: Fault) -> Result<&'static Style, Fault> {
    let s = style(&h.style, styles).ok_or(fault)?;
    if swatch(&h.colour, &HAIR_COLOURS).is_none() {
        return Err(Fault::HairColour);
    }
    if !tone_ok(&h.tone) {
        return Err(Fault::Tone);
    }
    Ok(s)
}

pub fn validate(look: &Look) -> Result<(), Fault> {
    BUILDS.iter().find(|b| b.id == look.build).ok_or(Fault::Build)?;
    swatch(&look.skin.name, &SKINS).ok_or(Fault::Skin)?;
    swatch(&look.eyes.name, &EYES).ok_or(Fault::Eyes)?;
    if !tone_ok(&look.skin.tone) || !tone_ok(&look.eyes.tone) {
        return Err(Fault::Tone);
    }
    hair_ok(&look.hair, &HAIR_STYLES, Fault::HairStyle)?;
    hair_ok(&look.beard, &BEARDS, Fault::Beard)?;
    match &look.one_piece {
        Some(one) => {
            worn_ok(one, Slot::OnePiece)?;
            if look.top.is_some() || look.outer.is_some() || look.bottom.is_some() {
                return Err(Fault::OnePieceAndParts);
            }
        }
        None => {
            if look.top.is_none() && look.outer.is_none() {
                return Err(Fault::NoTop);
            }
            if look.bottom.is_none() {
                return Err(Fault::NoBottom);
            }
        }
    }
    for (slot, w) in [
        (Slot::Top, &look.top),
        (Slot::Outer, &look.outer),
        (Slot::Bottom, &look.bottom),
        (Slot::Head, &look.head),
        (Slot::Eyewear, &look.eyewear),
    ] {
        if let Some(w) = w {
            worn_ok(w, slot)?;
        }
    }
    worn_ok(&look.socks, Slot::Socks)?;
    worn_ok(&look.shoes, Slot::Shoes)?;
    if look.extras.len() > MAX_EXTRAS {
        return Err(Fault::Extras);
    }
    for (n, e) in look.extras.iter().enumerate() {
        worn_ok(e, Slot::Extra)?;
        if look.extras[..n].iter().any(|o| o.piece == e.piece) {
            return Err(Fault::Twice);
        }
    }
    Ok(())
}

pub fn has_facial_hair(look: &Look) -> bool {
    look.beard.style != NO_BEARD
}

pub fn drawable(look: &Look) -> bool {
    let styled = |h: &Hair, all: &'static [Style]| style(&h.style, all).is_some_and(|s| s.modelled);
    let drawn = |w: &Worn| {
        piece(&w.piece).is_some_and(|p| match p.modelled {
            Modelled::Yes => true,
            Modelled::UnderOuter => look.outer.is_some(),
            Modelled::No => false,
        })
    };
    validate(look).is_ok()
        && BUILDS.iter().any(|b| b.id == look.build && b.modelled)
        && styled(&look.hair, &HAIR_STYLES)
        && styled(&look.beard, &BEARDS)
        && order(look).into_iter().all(|(_, w)| drawn(w))
        && drawn(&look.socks)
}

pub fn dressed(look: &Look, shortcut: &str, colour: &str) -> Result<Look, Fault> {
    let s = SHORTCUTS.iter().find(|s| s.id == shortcut).ok_or(Fault::Shortcut)?;
    swatch(colour, &COLOURS).ok_or(Fault::Colour)?;
    let mut out = look.clone();
    out.one_piece = None;
    out.top = None;
    out.outer = None;
    out.bottom = None;
    out.extras.retain(|e| !SHORTCUTS.iter().any(|t| t.pieces.contains(&e.piece.as_str())));
    for id in s.pieces {
        let p = piece(id).ok_or(Fault::Shortcut)?;
        let w = Worn {
            piece: id.to_string(),
            colour: p.coloured.then(|| s.fixed.iter().find(|(f, _)| f == id).map_or(colour, |(_, c)| c).to_string()),
            pattern: PLAIN.to_string(),
            tone: None,
        };
        match p.slot {
            Slot::Top => out.top = Some(w),
            Slot::Outer => out.outer = Some(w),
            Slot::Bottom => out.bottom = Some(w),
            Slot::Extra => out.extras.push(w),
            _ => return Err(Fault::Shortcut),
        }
    }
    validate(&out)?;
    Ok(out)
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Asked {
    pub piece: String,
    pub colour: Option<String>,
    pub pattern: Option<String>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Styled {
    pub style: Option<String>,
    pub colour: Option<String>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Wear {
    pub body: Option<Physique>,
    pub build: Option<String>,
    pub skin: Option<String>,
    pub eyes: Option<String>,
    pub shortcut: Option<String>,
    pub colour: Option<String>,
    pub pieces: Vec<Asked>,
    pub remove: Vec<String>,
    pub hair: Option<Styled>,
    pub beard: Option<Styled>,
}

fn restyle(h: &Hair, asked: &Styled) -> Hair {
    let colour = asked.colour.clone().unwrap_or_else(|| h.colour.clone());
    Hair {
        style: asked.style.clone().unwrap_or_else(|| h.style.clone()),
        tone: h.tone.clone().filter(|_| colour == h.colour),
        colour,
    }
}

fn shell_colour(look: &Look) -> Option<String> {
    [&look.outer, &look.top, &look.one_piece].into_iter().flatten().find_map(|w| w.colour.clone())
}

fn worn_in(look: &Look, slot: Slot) -> Option<&Worn> {
    match slot {
        Slot::OnePiece => look.one_piece.as_ref(),
        Slot::Top => look.top.as_ref(),
        Slot::Outer => look.outer.as_ref(),
        Slot::Bottom => look.bottom.as_ref(),
        Slot::Shoes => Some(&look.shoes),
        Slot::Socks => Some(&look.socks),
        Slot::Head => look.head.as_ref(),
        Slot::Eyewear => look.eyewear.as_ref(),
        Slot::Extra => None,
    }
}

fn bare(piece: &str) -> Worn {
    Worn {
        piece: piece.to_string(),
        colour: None,
        pattern: PLAIN.to_string(),
        tone: None,
    }
}

fn take_off(look: &mut Look, what: &str) -> Result<(), Fault> {
    let slot = Slot::ALL.into_iter().find(|s| s.as_str() == what);
    match slot {
        Some(Slot::OnePiece) => look.one_piece = None,
        Some(Slot::Top) => look.top = None,
        Some(Slot::Outer) => look.outer = None,
        Some(Slot::Bottom) => look.bottom = None,
        Some(Slot::Socks) => look.socks = bare(NO_SOCKS),
        Some(Slot::Shoes) => look.shoes = bare(BAREFOOT),
        Some(Slot::Head) => look.head = None,
        Some(Slot::Eyewear) => look.eyewear = None,
        Some(Slot::Extra) => look.extras.clear(),
        None => {
            let p = piece(what).ok_or(Fault::Piece(Slot::Extra))?;
            if p.slot == Slot::Extra {
                look.extras.retain(|e| e.piece != p.id);
            } else if worn_in(look, p.slot).is_some_and(|w| w.piece == p.id) {
                take_off(look, p.slot.as_str())?;
            }
        }
    }
    Ok(())
}

fn fresh(look: &Look, roll: &mut dyn FnMut(usize) -> usize) -> String {
    let worn: Vec<&str> = order(look).into_iter().filter_map(|(_, w)| w.colour.as_deref()).collect();
    let free: Vec<&Swatch> = COLOURS.iter().filter(|c| !worn.contains(&c.id)).collect();
    match free.is_empty() {
        true => COLOURS[roll(COLOURS.len())].id.to_string(),
        false => free[roll(free.len())].id.to_string(),
    }
}

pub fn wear(look: &Look, w: &Wear, roll: &mut dyn FnMut(usize) -> usize) -> Result<Look, Fault> {
    let mut out = match &w.shortcut {
        Some(s) => {
            let colour = w
                .colour
                .clone()
                .or_else(|| shell_colour(look))
                .unwrap_or_else(|| COLOURS[roll(COLOURS.len())].id.to_string());
            dressed(look, s, &colour)?
        }
        None => look.clone(),
    };
    for what in &w.remove {
        take_off(&mut out, what)?;
    }
    if let Some(b) = w.body {
        out.body = Some(b);
    }
    if let Some(b) = &w.build {
        out.build = b.clone();
    }
    if let Some(s) = w.skin.as_ref().filter(|s| **s != out.skin.name) {
        out.skin = Shade { name: s.clone(), tone: None };
    }
    if let Some(e) = w.eyes.as_ref().filter(|e| **e != out.eyes.name) {
        out.eyes = Shade { name: e.clone(), tone: None };
    }
    if let Some(h) = &w.hair {
        out.hair = restyle(&out.hair, h);
    }
    if let Some(b) = &w.beard {
        out.beard = restyle(&out.beard, b);
    }
    for a in &w.pieces {
        let p = piece(&a.piece).ok_or(Fault::Piece(Slot::Extra))?;
        let kept = worn_in(&out, p.slot).and_then(|w| w.colour.clone());
        let colour = match (p.coloured, &a.colour) {
            (false, _) => None,
            (true, Some(c)) => Some(c.clone()),
            (true, None) => Some(kept.unwrap_or_else(|| fresh(&out, roll))),
        };
        let worn = Worn {
            piece: p.id.to_string(),
            colour,
            pattern: a.pattern.clone().unwrap_or_else(|| PLAIN.to_string()),
            tone: None,
        };
        match p.slot {
            Slot::OnePiece => {
                out.one_piece = Some(worn);
                out.top = None;
                out.outer = None;
                out.bottom = None;
            }
            Slot::Top => {
                out.top = Some(worn);
                out.one_piece = None;
            }
            Slot::Outer => {
                out.outer = Some(worn);
                out.one_piece = None;
            }
            Slot::Bottom => {
                out.bottom = Some(worn);
                out.one_piece = None;
            }
            Slot::Socks => out.socks = worn,
            Slot::Shoes => out.shoes = worn,
            Slot::Head => out.head = Some(worn),
            Slot::Eyewear => out.eyewear = Some(worn),
            Slot::Extra => {
                out.extras.retain(|e| e.piece != worn.piece);
                out.extras.push(worn);
            }
        }
    }
    validate(&out)?;
    if !drawable(&out) {
        return Err(Fault::NotModelled);
    }
    Ok(out)
}

pub fn picks(look: &Look) -> Vec<Look> {
    let mut out: Vec<Look> = Vec::new();
    let mut keep = |l: Look| {
        if &l != look && validate(&l).is_ok() && drawable(&l) && !crate::swimwear::wearing(&l) && !out.contains(&l) {
            out.push(l);
        }
    };
    for s in &SHORTCUTS {
        for c in &COLOURS {
            if let Ok(l) = dressed(look, s.id, c.id) {
                keep(l);
            }
        }
    }
    for p in PIECES.iter().filter(|p| p.modelled != Modelled::No && p.slot != Slot::Extra) {
        let colours: Vec<Option<String>> = if p.coloured {
            COLOURS.iter().map(|c| Some(c.id.to_string())).collect()
        } else {
            vec![None]
        };
        for colour in colours {
            let one = Wear {
                pieces: vec![Asked {
                    piece: p.id.to_string(),
                    colour,
                    pattern: None,
                }],
                ..Wear::default()
            };
            if let Ok(l) = wear(look, &one, &mut |_| 0) {
                keep(l);
            }
        }
    }
    out
}

pub fn choose_for(look: &Look, roll: &mut dyn FnMut(usize) -> usize) -> Look {
    let all = picks(look);
    if all.is_empty() {
        return look.clone();
    }
    all[roll(all.len())].clone()
}

pub const MAX_WORN_ASKED: usize = 12;

fn worn_ids() -> Vec<&'static str> {
    PIECES.iter().filter(|p| p.modelled != Modelled::No).map(|p| p.id).collect()
}

fn ready_shortcuts() -> Vec<&'static str> {
    SHORTCUTS
        .iter()
        .filter(|s| s.pieces.iter().all(|id| piece(id).is_some_and(|p| p.modelled != Modelled::No)))
        .map(|s| s.id)
        .collect()
}

fn drawn_patterns() -> Vec<&'static str> {
    PATTERNS.iter().map(|p| p.id).collect()
}

fn drawn_styles(all: &'static [Style]) -> Vec<&'static str> {
    all.iter().filter(|s| s.modelled).map(|s| s.id).collect()
}

fn styled_schema(all: &'static [Style]) -> Value {
    let colours: Vec<&str> = HAIR_COLOURS.iter().map(|c| c.id).collect();
    json!({
        "type": "object",
        "properties": {
            "style": { "type": "string", "enum": drawn_styles(all) },
            "colour": { "type": "string", "enum": colours }
        }
    })
}

fn removable() -> Vec<&'static str> {
    let slots = [
        Slot::Outer,
        Slot::Top,
        Slot::Bottom,
        Slot::OnePiece,
        Slot::Socks,
        Slot::Shoes,
        Slot::Head,
        Slot::Eyewear,
        Slot::Extra,
    ];
    let extras = PIECES.iter().filter(|p| p.slot == Slot::Extra && p.modelled != Modelled::No).map(|p| p.id);
    slots.iter().map(|s| s.as_str()).chain(extras).collect()
}

pub fn wear_schema() -> Value {
    let colours: Vec<&str> = COLOURS.iter().map(|c| c.id).collect();
    json!({
        "type": "object",
        "properties": {
            "shortcut": { "type": "string", "enum": ready_shortcuts() },
            "colour": { "type": "string", "enum": colours },
            "pieces": {
                "type": "array",
                "maxItems": MAX_WORN_ASKED,
                "items": {
                    "type": "object",
                    "properties": {
                        "piece": { "type": "string", "enum": worn_ids() },
                        "colour": { "type": "string", "enum": colours },
                        "pattern": { "type": "string", "enum": drawn_patterns() }
                    },
                    "required": ["piece"]
                }
            },
            "remove": { "type": "array", "maxItems": MAX_WORN_ASKED, "items": { "type": "string", "enum": removable() } },
            HAIR: styled_schema(&HAIR_STYLES),
            BEARD: styled_schema(&BEARDS),
            BODY: { "type": "string", "enum": BODIES.iter().map(|b| b.id).collect::<Vec<_>>() },
            BUILD: { "type": "string", "enum": drawn_builds() },
            SKIN: { "type": "string", "enum": SKINS.iter().map(|s| s.id).collect::<Vec<_>>() },
            EYE: { "type": "string", "enum": EYES.iter().map(|s| s.id).collect::<Vec<_>>() }
        }
    })
}

fn drawn_builds() -> Vec<&'static str> {
    BUILDS.iter().filter(|b| b.modelled).map(|b| b.id).collect()
}

pub fn physique_of(id: &str) -> Option<Physique> {
    match id {
        "female" => Some(Physique::Female),
        "male" => Some(Physique::Male),
        _ => None,
    }
}

fn body_id(b: Physique) -> &'static str {
    match b {
        Physique::Female => "female",
        Physique::Male => "male",
    }
}

pub fn asked_wear(v: &Value) -> Option<Wear> {
    let o = v.as_object()?;
    let word = |v: Option<&Value>, ok: &dyn Fn(&str) -> bool| -> Option<Option<String>> {
        match v {
            None | Some(Value::Null) => Some(None),
            Some(Value::String(t)) if ok(t) => Some(Some(t.clone())),
            Some(_) => None,
        }
    };
    let colour_ok = |t: &str| swatch(t, &COLOURS).is_some();
    let shortcut = word(o.get("shortcut"), &|t| ready_shortcuts().contains(&t))?;
    let colour = word(o.get("colour"), &colour_ok)?;
    let list = |key: &str| -> Option<Vec<Value>> {
        match o.get(key) {
            None | Some(Value::Null) => Some(Vec::new()),
            Some(Value::Array(a)) if a.len() <= MAX_WORN_ASKED => Some(a.clone()),
            Some(_) => None,
        }
    };
    let pieces = list("pieces")?
        .iter()
        .map(|p| {
            let p = p.as_object()?;
            Some(Asked {
                piece: word(p.get("piece"), &|t| worn_ids().contains(&t))??,
                colour: word(p.get("colour"), &colour_ok)?,
                pattern: word(p.get("pattern"), &|t| drawn_patterns().contains(&t))?,
            })
        })
        .collect::<Option<Vec<_>>>()?;
    let remove = list("remove")?
        .iter()
        .map(|r| r.as_str().filter(|t| removable().contains(t)).map(str::to_string))
        .collect::<Option<Vec<_>>>()?;
    let styled = |key: &str, all: &'static [Style]| -> Option<Option<Styled>> {
        match o.get(key) {
            None | Some(Value::Null) => Some(None),
            Some(Value::Object(h)) => {
                let s = Styled {
                    style: word(h.get("style"), &|t| drawn_styles(all).contains(&t))?,
                    colour: word(h.get("colour"), &|t| swatch(t, &HAIR_COLOURS).is_some())?,
                };
                Some(Some(s).filter(|s| s.style.is_some() || s.colour.is_some()))
            }
            Some(_) => None,
        }
    };
    let body = word(o.get(BODY), &|t| physique_of(t).is_some())?.and_then(|t| physique_of(&t));
    let build = word(o.get(BUILD), &|t| drawn_builds().contains(&t))?;
    let skin = word(o.get(SKIN), &|t| swatch(t, &SKINS).is_some())?;
    let eyes = word(o.get(EYE), &|t| swatch(t, &EYES).is_some())?;
    Some(Wear {
        body,
        build,
        skin,
        eyes,
        shortcut,
        colour,
        pieces,
        remove,
        hair: styled(HAIR, &HAIR_STYLES)?,
        beard: styled(BEARD, &BEARDS)?,
    })
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct DressBeat {
    pub slots: Vec<String>,
    pub look: Look,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct DressView {
    pub beats: Vec<DressBeat>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Dressing {
    pub look: Look,
    pub beats: Vec<DressBeat>,
    pub changed: Vec<String>,
    pub put: usize,
}

fn part_of(look: &Look, part: &str) -> Value {
    match part {
        BODY => json!(look.body),
        BUILD => json!(look.build),
        SKIN => json!(look.skin),
        EYE => json!(look.eyes),
        HAIR => json!(look.hair),
        BEARD => json!(look.beard),
        "one_piece" => json!(look.one_piece),
        "top" => json!(look.top),
        "outer" => json!(look.outer),
        "bottom" => json!(look.bottom),
        "socks" => json!(look.socks),
        "shoes" => json!(look.shoes),
        "head" => json!(look.head),
        "eyewear" => json!(look.eyewear),
        _ => json!(look.extras),
    }
}

fn put_on(look: &mut Look, to: &Look, part: &str) {
    match part {
        BODY => look.body = to.body,
        BUILD => look.build = to.build.clone(),
        SKIN => look.skin = to.skin.clone(),
        EYE => look.eyes = to.eyes.clone(),
        HAIR => look.hair = to.hair.clone(),
        BEARD => look.beard = to.beard.clone(),
        "one_piece" => look.one_piece = to.one_piece.clone(),
        "top" => look.top = to.top.clone(),
        "outer" => look.outer = to.outer.clone(),
        "bottom" => look.bottom = to.bottom.clone(),
        "socks" => look.socks = to.socks.clone(),
        "shoes" => look.shoes = to.shoes.clone(),
        "head" => look.head = to.head.clone(),
        "eyewear" => look.eyewear = to.eyewear.clone(),
        _ => look.extras = to.extras.clone(),
    }
}

fn worn_token(w: &Worn) -> String {
    match &w.colour {
        Some(c) => format!("{}/{}", w.piece, c),
        None => w.piece.clone(),
    }
}

fn shown_worn(w: Option<&Worn>) -> Option<&Worn> {
    w.filter(|w| w.piece != BAREFOOT && w.piece != NO_SOCKS)
}

fn change_words(from: &Look, to: &Look, part: &str) -> Vec<String> {
    let styled = |h: &Hair| format!("{}/{}", h.style, h.colour);
    let slot = |l: &Look| -> Option<Worn> {
        match part {
            "one_piece" => l.one_piece.clone(),
            "top" => l.top.clone(),
            "outer" => l.outer.clone(),
            "bottom" => l.bottom.clone(),
            "socks" => Some(l.socks.clone()),
            "shoes" => Some(l.shoes.clone()),
            "head" => l.head.clone(),
            "eyewear" => l.eyewear.clone(),
            _ => None,
        }
    };
    match part {
        BODY => to.body.map(|b| format!("{part}={}", body_id(b))).into_iter().collect(),
        BUILD => vec![format!("{part}={}", to.build)],
        SKIN => vec![format!("{part}={}", to.skin.name)],
        EYE => vec![format!("{part}={}", to.eyes.name)],
        HAIR => vec![format!("{part}={}", styled(&to.hair))],
        BEARD => vec![format!("{part}={}", styled(&to.beard))],
        "extra" => {
            let added = to
                .extras
                .iter()
                .filter(|w| !from.extras.contains(w))
                .map(|w| format!("{part}=+{}", worn_token(w)));
            let gone = from
                .extras
                .iter()
                .filter(|w| !to.extras.iter().any(|t| t.piece == w.piece))
                .map(|w| format!("{part}=-{}", w.piece));
            added.chain(gone).collect()
        }
        _ => {
            let (was, now) = (slot(from), slot(to));
            match (shown_worn(was.as_ref()), shown_worn(now.as_ref())) {
                (_, Some(n)) => vec![format!("{part}={}", worn_token(n))],
                (Some(w), None) => vec![format!("{part}=-{}", w.piece)],
                (None, None) => Vec::new(),
            }
        }
    }
}

fn steps_of(now: &Look, to: &Look, part: &str) -> Vec<(String, Look)> {
    if part != EXTRA {
        let mut next = now.clone();
        put_on(&mut next, to, part);
        return vec![(part.to_string(), next)];
    }
    let mut out = Vec::new();
    let mut next = now.clone();
    for gone in now.extras.iter().filter(|w| !to.extras.iter().any(|t| t.piece == w.piece)) {
        next.extras.retain(|w| w.piece != gone.piece);
        out.push((format!("{EXTRA}:{}", gone.piece), next.clone()));
    }
    for w in to.extras.iter().filter(|w| !now.extras.contains(w)) {
        next.extras.retain(|x| x.piece != w.piece);
        next.extras.push(w.clone());
        out.push((format!("{EXTRA}:{}", w.piece), next.clone()));
    }
    if let Some(last) = out.last_mut() {
        last.1.extras = to.extras.clone();
    }
    out
}

pub fn dressing(from: &Look, to: &Look) -> Dressing {
    let mut beats: Vec<DressBeat> = Vec::new();
    let changed: Vec<String> = DRESS_ORDER
        .iter()
        .filter(|part| part_of(from, part) != part_of(to, part))
        .flat_map(|part| change_words(from, to, part))
        .collect();
    let mut now = from.clone();
    let mut held: Vec<String> = Vec::new();
    for part in DRESS_ORDER {
        if part_of(&now, part) == part_of(to, part) {
            continue;
        }
        for (slot, next) in steps_of(&now, to, part) {
            now = next;
            held.push(slot);
            if validate(&now).is_ok() && drawable(&now) {
                beats.push(DressBeat {
                    slots: std::mem::take(&mut held),
                    look: now.clone(),
                });
            }
        }
    }
    match beats.last_mut() {
        Some(last) if held.is_empty() => last.look = to.clone(),
        _ if held.is_empty() && from == to => {}
        _ => beats.push(DressBeat { slots: held, look: to.clone() }),
    }
    Dressing {
        look: to.clone(),
        beats,
        changed,
        put: 0,
    }
}

impl Dressing {
    pub fn restyle(&self) -> bool {
        !self.beats.is_empty()
            && self
                .beats
                .iter()
                .flat_map(|b| b.slots.iter())
                .all(|s| IDENTITY.contains(&s.as_str()) || s == HAIR || s == BEARD)
    }
}

fn dress_anim() -> (i64, i64) {
    let a = crate::anims::get(DRESS_ANIM);
    let ms = |s: Option<f64>| (s.unwrap_or(0.0) * 1000.0).round() as i64;
    (a.map(|a| ms(a.enter)).unwrap_or(0), a.map(|a| ms(a.cycle)).unwrap_or(0))
}

pub fn dress_ms(beats: usize) -> i64 {
    let (enter, beat) = dress_anim();
    let n = if beats == 0 { BROWSE_BEATS } else { beats as i64 };
    enter + n * beat
}

pub fn beat_at_ms(n: usize) -> i64 {
    let (enter, beat) = dress_anim();
    enter + n as i64 * beat + beat * DRESS_SWAP_PERMILLE / 1000
}

pub fn view_of(d: &Dressing) -> DressView {
    DressView { beats: d.beats.clone() }
}

pub fn chosen(conn: &Connection, world: i64) -> Sql<Option<Look>> {
    let text: Option<String> = conn
        .query_row("SELECT look FROM world_looks WHERE world_id = ?1", [world], |r| r.get(0))
        .optional()?;
    Ok(text.and_then(|t| serde_json::from_str::<Look>(&t).ok()).filter(|l| validate(l).is_ok()))
}

pub fn choose(conn: &Connection, world: i64, look: &Look, at: i64) -> Result<(), Fault> {
    validate(look)?;
    if !drawable(look) {
        return Err(Fault::NotModelled);
    }
    let text = serde_json::to_string(look).map_err(|_| Fault::Storage)?;
    conn.execute(
        "INSERT INTO world_looks (world_id, look, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(world_id) DO UPDATE SET look = excluded.look, updated_at = excluded.updated_at",
        params![world, text, at],
    )
    .map_err(|_| Fault::Storage)?;
    Ok(())
}

pub fn looks(stored: Option<Look>) -> BodyLooks {
    match stored {
        Some(l) => BodyLooks { male: l.clone(), female: l },
        None => BodyLooks {
            male: legacy(Physique::Male),
            female: legacy(Physique::Female),
        },
    }
}

impl App {
    pub fn chosen_body(&self, world: i64) -> Option<Physique> {
        let stored = chosen(&self.db(), world).ok().flatten();
        self.chosen_body_of(world, stored.as_ref())
    }

    fn chosen_body_of(&self, world: i64, stored: Option<&Look>) -> Option<Physique> {
        let worn = stored.and_then(|l| l.body);
        worn.or_else(|| crate::continuity::load(&self.db(), world, &self.rules).ok().and_then(|c| c.body))
    }

    pub fn shown_body(&self, world: i64) -> Physique {
        let stored = chosen(&self.db(), world).ok().flatten();
        self.shown_body_of(world, stored.as_ref())
    }

    fn shown_body_of(&self, world: i64, stored: Option<&Look>) -> Physique {
        let chosen = self.chosen_body_of(world, stored);
        chosen.unwrap_or_else(|| self.profile_of_world(world).map(|p| p.gender).unwrap_or_default().physique())
    }

    pub fn looks_of(&self, world: i64) -> BodyLooks {
        looks(chosen(&self.db(), world).ok().flatten())
    }

    pub fn look_of(&self, world: i64) -> Look {
        let stored = chosen(&self.db(), world).ok().flatten();
        let shown = self.shown_body_of(world, stored.as_ref());
        let all = looks(stored);
        let mut look = match shown {
            Physique::Male => all.male,
            Physique::Female => all.female,
        };
        look.body = look.body.or(Some(shown));
        look
    }
}

fn swatches(all: &[Swatch]) -> Value {
    Value::Array(all.iter().map(|s| json!({ "id": s.id, "tr": s.tr, "en": s.en, "tone": s.tone })).collect())
}

fn styles(all: &[Style]) -> Value {
    Value::Array(
        all.iter()
            .map(|s| json!({ "id": s.id, "tr": s.tr, "en": s.en, "modelled": s.modelled }))
            .collect(),
    )
}

fn modelled_word(m: Modelled) -> &'static str {
    match m {
        Modelled::No => "no",
        Modelled::Yes => "yes",
        Modelled::UnderOuter => "under_outer",
    }
}

pub fn catalog() -> Value {
    let face = |f: &crate::rules::wardrobe::Face| json!({ "white": f.white, "mouth": f.mouth, "lashes": f.lashes, "brows": f.brows });
    json!({
        "slots": Slot::ALL.iter().map(|s| s.as_str()).collect::<Vec<_>>(),
        "colours": swatches(&COLOURS),
        "hair_colours": swatches(&HAIR_COLOURS),
        "skins": swatches(&SKINS),
        "bodies": BODIES.iter().map(|b| json!({ "id": b.id, "tr": b.tr, "en": b.en })).collect::<Vec<_>>(),
        "eyes": swatches(&EYES),
        "patterns": PATTERNS.iter().map(|p| json!({ "id": p.id, "tr": p.tr, "en": p.en })).collect::<Vec<_>>(),
        "hair_styles": styles(&HAIR_STYLES),
        "beards": styles(&BEARDS),
        "pieces": PIECES.iter().map(|p| json!({
            "id": p.id, "tr": p.tr, "en": p.en, "slot": p.slot.as_str(),
            "coloured": p.coloured, "patterned": p.patterned, "modelled": modelled_word(p.modelled),
        })).collect::<Vec<_>>(),
        "shortcuts": SHORTCUTS.iter().map(|s| json!({ "id": s.id, "tr": s.tr, "en": s.en, "pieces": s.pieces })).collect::<Vec<_>>(),
        "builds": BUILDS.iter().map(|b| json!({
            "id": b.id, "tr": b.tr, "en": b.en, "modelled": b.modelled,
            "deltas": b.deltas.iter().map(|d| json!({ "part": d.part, "width": d.width, "depth": d.depth })).collect::<Vec<_>>(),
        })).collect::<Vec<_>>(),
        "legacy": looks(None),
        "render": {
            "faces": { "male": face(&FACE_MALE), "female": face(&FACE_FEMALE) },
            "jacket_trim": JACKET_TRIM,
            "trainer_sole": TRAINER_SOLE,
            "lighter_permille": LIGHTER_PERMILLE,
            "deeper_permille": DEEPER_PERMILLE,
            "stubble_permille": STUBBLE_PERMILLE,
            "stand_back_permille": STAND_BACK_PERMILLE,
            "belly": {
                "out_permille": BELLY_OUT_PERMILLE,
                "width_permille": BELLY_WIDTH_PERMILLE,
                "height_permille": BELLY_HEIGHT_PERMILLE,
                "drop_permille": BELLY_DROP_PERMILLE,
                "sink_permille": BELLY_SINK_PERMILLE,
            },
            "arm_bulk_permille": ARM_BULK_PERMILLE,
        },
        "max_extras": MAX_EXTRAS,
        "dressing": {
            "order": DRESS_ORDER,
            "swap_permille": DRESS_SWAP_PERMILLE,
            "browse_beats": BROWSE_BEATS,
        },
    })
}

pub fn export(config: &ts_rs::Config, dir: &std::path::Path) -> Result<(), String> {
    BodyLooks::export_all(config).map_err(|e| e.to_string())?;
    DressView::export_all(config).map_err(|e| e.to_string())?;
    let text = serde_json::to_string_pretty(&catalog()).map_err(|e| e.to_string())?;
    std::fs::write(dir.join("wardrobe.json"), format!("{text}\n")).map_err(|e| e.to_string())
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
    let colour = swatch(&h.colour, &HAIR_COLOURS).filter(|_| s.id != BALD && s.id != NO_BEARD);
    Some(match colour {
        Some(c) => format!("{}, {}", pick(lang, s.tr, s.en), pick(lang, c.tr, c.en)),
        None => pick(lang, s.tr, s.en),
    })
}

pub struct Described {
    pub body: Option<String>,
    pub skin: Option<String>,
    pub eyes: Option<String>,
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
    let build = BUILDS.iter().find(|b| b.id == look.build).map(|b| pick(lang, b.tr, b.en));
    let body = look
        .body
        .and_then(|b| BODIES.iter().find(|n| n.id == body_id(b)))
        .map(|n| pick(lang, n.tr, n.en));
    Described {
        body: match (body, build) {
            (Some(b), Some(s)) => Some(format!("{b}, {s}")),
            (b, s) => b.or(s),
        },
        skin: swatch(&look.skin.name, &SKINS).map(|s| pick(lang, s.tr, s.en)),
        eyes: swatch(&look.eyes.name, &EYES).map(|s| pick(lang, s.tr, s.en)),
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
        for (piece, pattern, tr, en) in [
            ("swimsuit", "striped", "lacivert çizgili mayo", "navy striped swimsuit"),
            ("swim_shirt", "plain", "lacivert yüzme tişörtü", "navy swim shirt"),
            ("swim_shorts", "dotted", "lacivert puantiyeli deniz şortu", "navy polka-dot swim shorts"),
        ] {
            let swim = Worn {
                pattern: pattern.into(),
                ..worn(piece, Some("navy"))
            };
            assert_eq!(worn_words(&swim, Lang::Tr), tr);
            assert_eq!(worn_words(&swim, Lang::En), en);
        }
        let female = describe(&legacy(Physique::Female), Lang::Tr);
        assert_eq!(
            female.worn,
            ["beyaz tişört", "yeşil ceket", "lacivert kumaş pantolon", "kahverengi spor ayakkabı"]
        );
        assert_eq!(female.hair.as_deref(), Some("uzun, kahverengi"));
    }

    fn worn(piece: &str, colour: Option<&str>) -> Worn {
        Worn {
            piece: piece.into(),
            colour: colour.map(str::to_string),
            pattern: PLAIN.into(),
            tone: None,
        }
    }

    #[test]
    fn a_one_piece_takes_the_place_of_the_top_the_jacket_and_the_bottom() {
        let mut look = legacy(Physique::Male);
        assert_eq!(validate(&look), Ok(()));
        look.one_piece = Some(worn("dress", Some("red")));
        assert_eq!(validate(&look), Err(Fault::OnePieceAndParts));
        look.top = None;
        look.outer = None;
        look.bottom = None;
        assert_eq!(validate(&look), Ok(()));
        look.one_piece = Some(worn(TSHIRT, Some("red")));
        assert_eq!(validate(&look), Err(Fault::Piece(Slot::OnePiece)));
        let mut parts = legacy(Physique::Male);
        parts.bottom = None;
        assert_eq!(validate(&parts), Err(Fault::NoBottom));
        let mut bare = legacy(Physique::Male);
        bare.outer = None;
        assert_eq!(validate(&bare), Err(Fault::NoTop));
    }

    #[test]
    fn only_the_jacket_is_an_outer_layer_and_each_piece_stays_in_its_own_slot() {
        let mut look = legacy(Physique::Female);
        look.outer = Some(worn("hoodie", Some("grey")));
        assert_eq!(validate(&look), Err(Fault::Piece(Slot::Outer)));
        look.outer = Some(worn(JACKET, Some("grey")));
        look.top = Some(worn(JACKET, Some("grey")));
        assert_eq!(validate(&look), Err(Fault::Piece(Slot::Top)));
        look.top = Some(worn("shirt", Some("white")));
        look.head = Some(worn("glasses", Some("black")));
        assert_eq!(validate(&look), Err(Fault::Piece(Slot::Head)), "one head piece, and glasses are not one");
        look.head = Some(worn("beanie", Some("black")));
        look.eyewear = Some(worn("hat", Some("black")));
        assert_eq!(validate(&look), Err(Fault::Piece(Slot::Eyewear)));
        look.eyewear = Some(worn("sunglasses", Some("black")));
        assert_eq!(validate(&look), Ok(()));
        look.shoes = worn("scarf", Some("red"));
        assert_eq!(validate(&look), Err(Fault::Piece(Slot::Shoes)));
    }

    #[test]
    fn each_accessory_goes_on_or_comes_off_in_its_own_beat_named_by_its_piece() {
        let male = legacy(Physique::Male);
        let mut next = male.clone();
        next.extras = vec![worn("watch", Some("black")), worn("headphones", Some("red"))];
        next.head = Some(worn("beanie", Some("navy")));
        next.eyewear = Some(worn("sunglasses", Some("black")));
        let plan = dressing(&male, &next);
        assert_eq!(
            plan.beats.iter().map(|b| b.slots.join("+")).collect::<Vec<_>>(),
            ["extra:watch", "extra:headphones", "head", "eyewear"]
        );
        assert_eq!(plan.beats[0].look.extras.iter().map(|w| w.piece.as_str()).collect::<Vec<_>>(), ["watch"]);
        assert_eq!(plan.beats.last().unwrap().look, next);
        let mut swap = next.clone();
        swap.extras = vec![worn("watch", Some("black")), worn("tie", Some("red"))];
        let again = dressing(&next, &swap);
        assert_eq!(
            again.beats.iter().map(|b| b.slots.join("+")).collect::<Vec<_>>(),
            ["extra:headphones", "extra:tie"],
            "the headphones come off, then the tie goes on"
        );
        assert_eq!(again.beats[0].look.extras.iter().map(|w| w.piece.as_str()).collect::<Vec<_>>(), ["watch"]);
        assert_eq!(again.beats.last().unwrap().look, swap);
        for b in plan.beats.iter().chain(&again.beats) {
            assert!(validate(&b.look).is_ok() && drawable(&b.look), "{:?}", b.slots);
        }
    }

    #[test]
    fn the_other_accessories_stack_once_each() {
        let mut look = legacy(Physique::Male);
        let all = ["scarf", "tie", "necklace", "earrings", "watch", "backpack", "headphones"];
        look.extras = all.iter().map(|p| worn(p, Some("black"))).collect();
        assert_eq!(validate(&look), Ok(()));
        look.extras.push(worn("tie", Some("red")));
        assert_eq!(validate(&look), Err(Fault::Extras));
        look.extras = vec![worn("watch", Some("black")), worn("watch", Some("white"))];
        assert_eq!(validate(&look), Err(Fault::Twice));
        look.extras = vec![worn("hat", Some("black"))];
        assert_eq!(validate(&look), Err(Fault::Piece(Slot::Extra)));
    }

    #[test]
    fn patterns_go_only_on_pieces_that_take_them_and_never_on_shoes_or_socks() {
        let mut look = legacy(Physique::Male);
        for pattern in ["striped", "checked", "dotted", "camo"] {
            look.outer = Some(Worn {
                pattern: pattern.into(),
                ..worn(JACKET, Some("navy"))
            });
            assert_eq!(validate(&look), Ok(()), "{pattern}");
        }
        look.shoes = Worn {
            pattern: "striped".into(),
            ..worn(TRAINERS, Some("black"))
        };
        assert_eq!(validate(&look), Err(Fault::Unpatterned));
        look.shoes = worn(TRAINERS, Some("black"));
        look.socks = Worn {
            pattern: "dotted".into(),
            ..worn("short_socks", Some("white"))
        };
        assert_eq!(validate(&look), Err(Fault::Unpatterned));
        look.socks = worn("short_socks", Some("white"));
        look.eyewear = Some(Worn {
            pattern: "camo".into(),
            ..worn("glasses", Some("black"))
        });
        assert_eq!(validate(&look), Err(Fault::Unpatterned));
        look.eyewear = None;
        look.outer = Some(Worn {
            pattern: "paisley".into(),
            ..worn(JACKET, Some("navy"))
        });
        assert_eq!(validate(&look), Err(Fault::Pattern));
        for p in PIECES.iter().filter(|p| matches!(p.slot, Slot::Shoes | Slot::Socks)) {
            assert!(!p.patterned, "{}", p.id);
        }
    }

    #[test]
    fn colours_come_from_the_catalog_and_bare_feet_and_no_socks_have_none() {
        let mut look = legacy(Physique::Male);
        look.bottom = Some(worn(TROUSERS, Some("teal")));
        assert_eq!(validate(&look), Err(Fault::Colour));
        look.bottom = Some(worn(TROUSERS, None));
        assert_eq!(validate(&look), Err(Fault::NoColour));
        look.bottom = Some(worn(TROUSERS, Some("black")));
        look.shoes = worn("barefoot", Some("black"));
        assert_eq!(validate(&look), Err(Fault::Uncoloured));
        look.shoes = worn("barefoot", None);
        assert_eq!(validate(&look), Ok(()));
        look.hair.colour = "blue".into();
        assert_eq!(validate(&look), Err(Fault::HairColour));
        look.hair.colour = "red".into();
        look.skin.name = "olive".into();
        assert_eq!(validate(&look), Err(Fault::Skin));
        look.skin.name = "very_dark".into();
        look.build = "huge".into();
        assert_eq!(validate(&look), Err(Fault::Build));
        look.build = "large".into();
        look.outer = Some(Worn {
            tone: Some(Tone {
                main: "blue".into(),
                shades: Vec::new(),
            }),
            ..worn(JACKET, Some("blue"))
        });
        assert_eq!(validate(&look), Err(Fault::Tone));
    }

    #[test]
    fn only_what_is_modelled_can_be_chosen_and_todays_looks_are() {
        let male = legacy(Physique::Male);
        let female = legacy(Physique::Female);
        assert!(drawable(&male) && drawable(&female));
        let mut alone = female.clone();
        alone.outer = None;
        assert_eq!(validate(&alone), Ok(()));
        assert!(drawable(&alone), "a T-shirt is drawn without the jacket");
        let mut striped = male.clone();
        striped.outer = Some(Worn {
            pattern: "striped".into(),
            ..worn(JACKET, Some("navy"))
        });
        assert!(drawable(&striped), "every pattern is drawn");
        for build in ["slim", "large"] {
            let mut built = female.clone();
            built.build = build.into();
            assert!(validate(&built).is_ok() && drawable(&built), "the {build} body is drawn");
        }
        let mut recoloured = male.clone();
        recoloured.outer = Some(worn(JACKET, Some("red")));
        assert!(drawable(&recoloured));
        for style in HAIR_STYLES.iter().chain(BEARDS.iter()) {
            assert!(style.modelled, "{} is drawn", style.id);
        }
        let mut bearded = female.clone();
        bearded.hair.style = "afro".into();
        bearded.beard = Hair {
            style: "long_beard".into(),
            colour: "grey".into(),
            tone: None,
        };
        assert!(drawable(&bearded));
        let modelled: Vec<&str> = PIECES.iter().filter(|p| p.modelled != Modelled::No).map(|p| p.id).collect();
        assert_eq!(
            modelled,
            [
                "dress",
                "jumpsuit",
                "bathrobe",
                "swimsuit",
                TSHIRT,
                "long_sleeve",
                "shirt",
                "sweater",
                "hoodie",
                "tank_top",
                "pyjama_top",
                "swim_shirt",
                JACKET,
                "jeans",
                TROUSERS,
                "joggers",
                "shorts",
                "skirt",
                "leggings",
                "pyjama_bottoms",
                "swim_shorts",
                TRAINERS,
                "dress_shoes",
                "boots",
                "heels",
                "sandals",
                "slippers",
                BAREFOOT,
                NO_SOCKS,
                "short_socks",
                "long_socks",
                "over_knee_socks",
                "hat",
                "beanie",
                "cap",
                "glasses",
                "sunglasses",
                "scarf",
                "tie",
                "necklace",
                "earrings",
                "watch",
                "backpack",
                "headphones"
            ]
        );
        assert_eq!(
            BUILDS.iter().map(|b| (b.id, b.modelled)).collect::<Vec<_>>(),
            [("slim", true), (MEDIUM, true), ("large", true)]
        );
        assert!(BUILDS
            .iter()
            .all(|b| b.deltas.iter().all(|d| d.width > 0.5 && d.width < 1.5 && d.depth > 0.5 && d.depth < 1.5)));
    }

    #[test]
    fn a_shortcut_fills_the_top_and_the_bottom_and_the_suit_brings_its_jacket_and_tie() {
        let mut look = legacy(Physique::Male);
        look.one_piece = Some(worn("bathrobe", Some("white")));
        look.top = None;
        look.outer = None;
        look.bottom = None;
        let suit = dressed(&look, "suit", "navy").unwrap();
        assert_eq!(suit.one_piece, None);
        assert_eq!(suit.top.as_ref().map(|w| w.piece.as_str()), Some("shirt"));
        assert_eq!(suit.outer.as_ref().map(|w| w.piece.as_str()), Some(JACKET));
        assert_eq!(suit.bottom.as_ref().map(|w| w.piece.as_str()), Some(TROUSERS));
        assert_eq!(suit.extras.iter().map(|w| w.piece.as_str()).collect::<Vec<_>>(), ["tie"]);
        assert_eq!(
            suit.top.as_ref().and_then(|w| w.colour.as_deref()),
            Some("white"),
            "a suit is worn over a white shirt"
        );
        assert_eq!(suit.outer.as_ref().and_then(|w| w.colour.as_deref()), Some("navy"));
        assert_eq!(suit.extras[0].colour.as_deref(), Some("navy"));
        let pyjamas = dressed(&look, "pyjamas", "blue").unwrap();
        assert_eq!(
            (pyjamas.top.unwrap().piece.as_str(), pyjamas.bottom.unwrap().piece.as_str()),
            ("pyjama_top", "pyjama_bottoms"),
            "the pyjamas are their own matching set"
        );
        let again = dressed(&suit, "suit", "black").unwrap();
        assert_eq!(again.extras.len(), 1, "the tie is not doubled");
        for next in ["pyjamas", "tank_shorts", "tshirt_jeans", "hoodie_joggers", "shirt_trousers"] {
            let after = dressed(&suit, next, "blue").unwrap();
            assert!(after.extras.iter().all(|e| e.piece != "tie"), "{next} after the suit leaves the suit's tie off");
        }
        let casual = dressed(&suit, "tshirt_jeans", "blue").unwrap();
        assert_eq!(
            (
                casual.outer.is_none(),
                casual.top.unwrap().piece.as_str(),
                casual.bottom.unwrap().piece.as_str()
            ),
            (true, TSHIRT, "jeans")
        );
        for s in SHORTCUTS {
            assert!(dressed(&look, s.id, "grey").is_ok(), "{}", s.id);
        }
        assert_eq!(dressed(&look, "toga", "grey"), Err(Fault::Shortcut));
        assert_eq!(dressed(&look, "suit", "teal"), Err(Fault::Colour));
    }

    fn asked(piece: &str, colour: Option<&str>) -> Asked {
        Asked {
            piece: piece.into(),
            colour: colour.map(str::to_string),
            pattern: None,
        }
    }

    #[test]
    fn every_top_is_worn_alone_or_under_the_jacket_on_both_bodies() {
        for body in [Physique::Male, Physique::Female] {
            for top in [TSHIRT, "long_sleeve", "shirt", "sweater", "hoodie", "tank_top", "swim_shirt"] {
                let under = wear(
                    &legacy(body),
                    &Wear {
                        pieces: vec![asked(top, Some("grey"))],
                        ..Wear::default()
                    },
                    &mut |_| 0,
                )
                .unwrap();
                assert_eq!(under.top.as_ref().map(|w| w.piece.as_str()), Some(top));
                assert!(under.outer.is_some(), "the jacket stays on over the {top}");
                let alone = wear(
                    &under,
                    &Wear {
                        remove: vec!["outer".into()],
                        ..Wear::default()
                    },
                    &mut |_| 0,
                )
                .unwrap();
                assert!(alone.outer.is_none() && drawable(&alone), "{top} alone");
            }
        }
    }

    #[test]
    fn the_swimsuit_is_worn_alone_and_the_swim_shirt_and_swim_shorts_go_together() {
        for body in [Physique::Male, Physique::Female] {
            let suit = wear(
                &legacy(body),
                &Wear {
                    pieces: vec![Asked {
                        pattern: Some("dotted".into()),
                        ..asked("swimsuit", Some("red"))
                    }],
                    ..Wear::default()
                },
                &mut |_| 0,
            )
            .unwrap();
            assert_eq!(suit.one_piece.as_ref().map(|w| w.piece.as_str()), Some("swimsuit"));
            assert!(suit.top.is_none() && suit.outer.is_none() && suit.bottom.is_none() && drawable(&suit));
            let mut over = suit.clone();
            over.top = Some(worn("swim_shirt", Some("blue")));
            assert_eq!(validate(&over), Err(Fault::OnePieceAndParts));
            let set = wear(
                &suit,
                &Wear {
                    pieces: vec![asked("swim_shirt", Some("blue")), asked("swim_shorts", Some("navy"))],
                    ..Wear::default()
                },
                &mut |_| 0,
            )
            .unwrap();
            assert_eq!(
                (
                    set.one_piece.as_ref(),
                    set.top.as_ref().map(|w| w.piece.as_str()),
                    set.bottom.as_ref().map(|w| w.piece.as_str())
                ),
                (None, Some("swim_shirt"), Some("swim_shorts"))
            );
            assert!(drawable(&set));
        }
    }

    #[test]
    fn a_piece_keeps_the_colour_of_what_it_replaces_and_the_world_picks_one_for_a_new_place() {
        let male = legacy(Physique::Male);
        let hoodie = wear(
            &male,
            &Wear {
                pieces: vec![asked("hoodie", None)],
                ..Wear::default()
            },
            &mut |_| 6,
        )
        .unwrap();
        assert_eq!(
            hoodie.top.as_ref().and_then(|w| w.colour.as_deref()),
            Some("yellow"),
            "a new place takes a World colour that nothing else worn has"
        );
        let sweater = wear(
            &hoodie,
            &Wear {
                pieces: vec![asked("sweater", None)],
                ..Wear::default()
            },
            &mut |_| 0,
        )
        .unwrap();
        assert_eq!(
            sweater.top.as_ref().and_then(|w| w.colour.as_deref()),
            Some("yellow"),
            "it keeps the replaced piece's colour"
        );
        let casual = wear(
            &male,
            &Wear {
                shortcut: Some("tshirt_jeans".into()),
                colour: Some("white".into()),
                ..Wear::default()
            },
            &mut |_| 0,
        )
        .unwrap();
        assert_eq!(
            (casual.top.unwrap().piece.as_str(), casual.bottom.unwrap().piece.as_str(), casual.outer),
            (TSHIRT, "jeans", None)
        );
        let suit = wear(
            &male,
            &Wear {
                shortcut: Some("suit".into()),
                ..Wear::default()
            },
            &mut |_| 0,
        );
        let suit = suit.unwrap();
        assert_eq!(
            suit.extras.iter().map(|w| w.piece.as_str()).collect::<Vec<_>>(),
            ["tie"],
            "the suit comes with its tie"
        );
        assert!(drawable(&suit));
    }

    #[test]
    fn every_bottom_goes_under_every_top_and_a_skirt_keeps_the_jacket() {
        for body in [Physique::Male, Physique::Female] {
            for bottom in ["jeans", TROUSERS, "joggers", "shorts", "skirt", "leggings", "swim_shorts"] {
                let look = wear(
                    &legacy(body),
                    &Wear {
                        pieces: vec![asked(bottom, Some("black"))],
                        ..Wear::default()
                    },
                    &mut |_| 0,
                )
                .unwrap();
                assert_eq!(look.bottom.as_ref().map(|w| w.piece.as_str()), Some(bottom));
                assert!(look.outer.is_some() && drawable(&look), "{bottom}");
                for top in [TSHIRT, "hoodie", "tank_top", "swim_shirt"] {
                    let both = wear(
                        &look,
                        &Wear {
                            pieces: vec![asked(top, Some("white"))],
                            remove: vec!["outer".into()],
                            ..Wear::default()
                        },
                        &mut |_| 0,
                    );
                    assert!(both.is_ok_and(|l| drawable(&l)), "{top} over {bottom}");
                }
            }
        }
    }

    #[test]
    fn a_jacket_the_world_colours_never_takes_the_colour_of_the_trousers_or_the_top() {
        let mut shirt = legacy(Physique::Male);
        shirt.outer = None;
        shirt.top = Some(worn("shirt", Some("white")));
        for n in 0..12 {
            let dressed = wear(
                &shirt,
                &Wear {
                    pieces: vec![asked(JACKET, None)],
                    ..Wear::default()
                },
                &mut |len| n % len,
            )
            .unwrap();
            let jacket = dressed.outer.unwrap().colour.unwrap();
            assert!(jacket != "navy" && jacket != "white", "{jacket}");
        }
    }

    #[test]
    fn what_cannot_be_worn_together_or_is_not_drawn_is_refused() {
        let male = legacy(Physique::Male);
        let striped = wear(
            &male,
            &Wear {
                pieces: vec![Asked {
                    pattern: Some("striped".into()),
                    ..asked("shirt", Some("red"))
                }],
                ..Wear::default()
            },
            &mut |_| 0,
        );
        assert!(striped.is_ok_and(|l| drawable(&l) && l.top.is_some_and(|t| t.pattern == "striped")));
        let bare = wear(
            &male,
            &Wear {
                remove: vec!["outer".into()],
                ..Wear::default()
            },
            &mut |_| 0,
        );
        assert_eq!(bare, Err(Fault::NoTop), "today's male look has nothing under the jacket");
        let shoes = wear(
            &male,
            &Wear {
                pieces: vec![Asked {
                    pattern: Some("striped".into()),
                    ..asked("boots", None)
                }],
                ..Wear::default()
            },
            &mut |_| 0,
        );
        assert!(shoes.is_err(), "shoes take no pattern");
        assert_eq!(
            wear(
                &male,
                &Wear {
                    remove: vec!["socks".into()],
                    ..Wear::default()
                },
                &mut |_| 0
            )
            .map(|l| l.socks.piece),
            Ok(NO_SOCKS.to_string())
        );
    }

    #[test]
    fn the_world_picks_a_drawn_look_that_differs_from_the_one_worn() {
        for body in [Physique::Male, Physique::Female] {
            let today = legacy(body);
            let all = picks(&today);
            assert!(all.len() > 50, "{}", all.len());
            for l in &all {
                assert!(l != &today && validate(l).is_ok() && drawable(l));
            }
            let tops: std::collections::HashSet<&str> = all.iter().filter_map(|l| l.top.as_ref().map(|w| w.piece.as_str())).collect();
            assert_eq!(tops.len(), 7, "{tops:?}");
            assert!(
                all.iter().all(|l| !crate::swimwear::wearing(l)),
                "the world never puts swimwear on by its own pick"
            );
            let bottoms: std::collections::HashSet<&str> = all.iter().filter_map(|l| l.bottom.as_ref().map(|w| w.piece.as_str())).collect();
            assert_eq!(bottoms.len(), 7, "{bottoms:?}");
            let ones: std::collections::HashSet<&str> = all.iter().filter_map(|l| l.one_piece.as_ref().map(|w| w.piece.as_str())).collect();
            assert_eq!(ones.len(), 3, "{ones:?}");
            for n in [0, 7, 99] {
                let mut k = n;
                let chosen = choose_for(&today, &mut |len| {
                    k = (k * 31 + 7) % len;
                    k
                });
                assert!(all.contains(&chosen));
            }
        }
    }

    #[test]
    fn the_tool_offers_only_drawn_pieces_and_reads_what_the_engram_asks() {
        let schema = wear_schema();
        let pieces: Vec<&str> = schema["properties"]["pieces"]["items"]["properties"]["piece"]["enum"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(Value::as_str)
            .collect();
        assert!(pieces.contains(&"hoodie") && pieces.contains(&JACKET) && pieces.contains(&"dress") && pieces.contains(&"hat"));
        assert_eq!(
            schema["properties"]["pieces"]["items"]["properties"]["pattern"]["enum"],
            json!(["plain", "striped", "checked", "dotted", "camo"]),
            "every drawn pattern"
        );
        assert_eq!(
            schema["properties"]["shortcut"]["enum"],
            json!(["tshirt_jeans", "hoodie_joggers", "shirt_trousers", "suit", "pyjamas", "tank_shorts"]),
            "only a shortcut whose pieces are all drawn"
        );
        let ok = asked_wear(&json!({ "pieces": [{ "piece": "shirt", "colour": "white" }], "remove": ["outer"] })).unwrap();
        assert_eq!(ok.pieces, vec![asked("shirt", Some("white"))]);
        assert_eq!(ok.remove, vec!["outer".to_string()]);
        for bad in [
            json!({ "pieces": [{ "piece": "shirt", "pattern": "paisley" }] }),
            json!({ "pieces": [{ "piece": "shirt", "colour": "teal" }] }),
            json!({ "pieces": [{ "colour": "red" }] }),
            json!({ "remove": ["hair"] }),
            json!({ "shortcut": "toga" }),
            json!("hoodie"),
        ] {
            assert_eq!(asked_wear(&bad), None, "{bad}");
        }
    }

    #[test]
    fn the_engram_asks_for_a_hair_and_beard_style_and_colour_and_anything_outside_the_catalog_is_refused() {
        let asked = asked_wear(&json!({ "hair": { "style": "bun", "colour": "brown" }, "beard": { "style": "short_beard", "colour": "grey" } })).unwrap();
        assert_eq!(
            asked.hair,
            Some(Styled {
                style: Some("bun".into()),
                colour: Some("brown".into())
            })
        );
        let female = legacy(Physique::Female);
        let styled = wear(&female, &asked, &mut |_| 0).unwrap();
        assert_eq!((styled.hair.style.as_str(), styled.hair.colour.as_str()), ("bun", "brown"));
        assert_eq!(styled.hair.tone, female.hair.tone, "the same colour keeps today's exact tone");
        assert_eq!(
            styled.beard,
            Hair {
                style: "short_beard".into(),
                colour: "grey".into(),
                tone: None
            }
        );
        assert_eq!(describe(&styled, Lang::Tr).hair.as_deref(), Some("topuz, kahverengi"));
        assert_eq!(describe(&styled, Lang::En).beard.as_deref(), Some("short beard, grey"));
        let black = wear(&female, &asked_wear(&json!({ "hair": { "colour": "black" } })).unwrap(), &mut |_| 0).unwrap();
        assert_eq!(
            (black.hair.style.as_str(), black.hair.colour.as_str(), black.hair.tone.clone()),
            ("long", "black", None),
            "a new colour drops the old tone and keeps the style"
        );
        assert_eq!(styled.top, female.top, "hair and beard leave the clothes alone");
        for style in HAIR_STYLES.iter() {
            let h = asked_wear(&json!({ "hair": { "style": style.id } })).unwrap();
            assert!(wear(&female, &h, &mut |_| 0).is_ok(), "{}", style.id);
        }
        for beard in BEARDS.iter() {
            for c in HAIR_COLOURS.iter() {
                let b = asked_wear(&json!({ "beard": { "style": beard.id, "colour": c.id } })).unwrap();
                assert!(wear(&female, &b, &mut |_| 0).is_ok(), "{} {}", beard.id, c.id);
            }
        }
        for bad in [
            json!({ "hair": { "style": "mohawk" } }),
            json!({ "hair": { "colour": "blue" } }),
            json!({ "beard": { "style": "full" } }),
            json!({ "beard": { "colour": "navy" } }),
            json!({ "hair": "bun" }),
        ] {
            assert_eq!(asked_wear(&bad), None, "{bad}");
        }
        let schema = wear_schema();
        assert_eq!(
            schema["properties"]["hair"]["properties"]["style"]["enum"],
            json!(["bald", "short", "bob", "long", "ponytail", "bun", "afro"])
        );
        assert_eq!(
            schema["properties"]["beard"]["properties"]["colour"]["enum"],
            json!(["black", "brown", "blond", "red", "grey", "white"])
        );
    }

    #[test]
    fn dressing_puts_each_changed_place_on_in_its_own_beat_and_joins_a_step_that_could_not_be_worn_alone() {
        let female = legacy(Physique::Female);
        assert!(dressing(&female, &female).beats.is_empty(), "nothing changes, nothing is put on");
        let mut next = female.clone();
        next.top = Some(worn("sweater", Some("black")));
        next.bottom = Some(worn(TROUSERS, Some("grey")));
        next.shoes = worn(TRAINERS, Some("white"));
        next.beard = Hair {
            style: "goatee".into(),
            colour: "brown".into(),
            tone: None,
        };
        let plan = dressing(&female, &next);
        assert_eq!(
            plan.beats.iter().map(|b| b.slots.clone()).collect::<Vec<_>>(),
            [["top"], ["bottom"], ["shoes"], [BEARD]]
        );
        assert_eq!(plan.beats[0].look.bottom, female.bottom, "the trousers wait for their own beat");
        assert_eq!(plan.beats[1].look.top, next.top, "the sweater stays on");
        assert_eq!(plan.beats.last().unwrap().look, next);
        for b in &plan.beats {
            assert!(validate(&b.look).is_ok() && drawable(&b.look), "{:?}", b.slots);
        }
        let mut alone = female.clone();
        alone.outer = None;
        let mut jacket = female.clone();
        jacket.top = None;
        let swap = dressing(&alone, &jacket);
        assert_eq!(
            swap.beats.len(),
            1,
            "taking the T-shirt off alone would leave nothing on top, so the jacket goes on in the same beat"
        );
        assert_eq!(swap.beats[0].slots, ["top", "outer"]);
        assert_eq!(swap.beats[0].look, jacket);
        assert_eq!(swap.changed, ["top=-tshirt", "outer=jacket/green"], "what came off is named by its piece");
        assert_eq!(
            plan.changed,
            ["top=sweater/black", "bottom=trousers/grey", "shoes=trainers/white", "beard=goatee/brown"]
        );
        assert!(
            dress_ms(4) > dress_ms(1) && dress_ms(1) < dress_ms(0),
            "one more piece is one more beat, and a browse is two"
        );
        assert_eq!(beat_at_ms(1) - beat_at_ms(0), dress_ms(2) - dress_ms(1));
    }

    #[test]
    fn the_engram_changes_its_body_type_build_skin_and_eyes_at_the_wardrobe_at_once_and_they_are_kept() {
        let asked = asked_wear(&json!({ "body": "female", "build": "large", "skin": "tan", "eyes": "green" })).unwrap();
        let male = legacy(Physique::Male);
        let next = wear(&male, &asked, &mut |_| 0).unwrap();
        assert_eq!(next.body, Some(Physique::Female));
        assert_eq!(next.build, "large");
        assert_eq!(
            (next.skin.name.as_str(), next.skin.tone.clone()),
            ("tan", None),
            "a new skin drops today's exact tone"
        );
        assert_eq!((next.eyes.name.as_str(), next.eyes.tone.clone()), ("green", None));
        assert_eq!(
            (next.top.clone(), next.outer.clone(), next.hair.clone()),
            (male.top.clone(), male.outer.clone(), male.hair.clone()),
            "the clothes and hair stay"
        );
        let same = wear(&male, &asked_wear(&json!({ "skin": male.skin.name })).unwrap(), &mut |_| 0).unwrap();
        assert_eq!(same.skin, male.skin, "asking for today's skin keeps its exact tone");
        let told = describe(&next, Lang::Tr);
        assert_eq!(
            (told.body.as_deref(), told.skin.as_deref(), told.eyes.as_deref()),
            (Some("kadın, iri"), Some("esmer"), Some("yeşil"))
        );
        assert_eq!(describe(&next, Lang::En).body.as_deref(), Some("female, large"));
        let plan = dressing(&male, &next);
        assert_eq!(plan.beats.iter().map(|b| b.slots.clone()).collect::<Vec<_>>(), [[BODY], [BUILD], [SKIN], [EYE]]);
        assert!(plan.restyle(), "only how it looks changes, no clothes");
        assert_eq!(plan.changed, ["body=female", "build=large", "skin=tan", "eyes=green"]);
        assert_eq!(plan.beats[0].look.body, Some(Physique::Female));
        assert_eq!(plan.beats[0].look.build, MEDIUM, "the build waits for its own beat");
        let mut dressed = next.clone();
        dressed.top = Some(worn("sweater", Some("black")));
        assert!(!dressing(&male, &dressed).restyle(), "a run that also changes clothes is dressing");
        for bad in [
            json!({ "body": "robot" }),
            json!({ "build": "huge" }),
            json!({ "skin": "olive" }),
            json!({ "eyes": "purple" }),
            json!({ "body": 1 }),
        ] {
            assert_eq!(asked_wear(&bad), None, "{bad}");
        }
        let schema = wear_schema();
        assert_eq!(schema["properties"]["body"]["enum"], json!(["female", "male"]));
        assert_eq!(schema["properties"]["build"]["enum"], json!(["slim", "medium", "large"]));
        assert_eq!(
            schema["properties"]["skin"]["enum"],
            json!(["very_light", "light", "wheat", "tan", "dark", "very_dark"])
        );
        assert_eq!(
            schema["properties"]["eyes"]["enum"],
            json!(["brown", "hazel", "green", "blue", "grey", "black"])
        );
        let (dir, conn) = worlds_at_fifteen();
        crate::db::migrate(&conn, Some(&dir.path().join("w.db")), crate::db::MIGRATIONS).unwrap();
        choose(&conn, 3, &next, 30).unwrap();
        let kept = chosen(&conn, 3).unwrap().unwrap();
        assert_eq!(
            (kept.body, kept.build.as_str(), kept.skin.name.as_str(), kept.eyes.name.as_str()),
            (Some(Physique::Female), "large", "tan", "green")
        );
        assert_eq!(chosen(&conn, 1).unwrap(), None);
    }

    #[test]
    fn a_chosen_hair_and_beard_are_kept_with_the_look() {
        let (dir, conn) = worlds_at_fifteen();
        crate::db::migrate(&conn, Some(&dir.path().join("w.db")), crate::db::MIGRATIONS).unwrap();
        let styled = wear(
            &legacy(Physique::Male),
            &asked_wear(&json!({ "hair": { "style": "afro", "colour": "red" }, "beard": { "style": "long_beard", "colour": "red" } })).unwrap(),
            &mut |_| 0,
        )
        .unwrap();
        choose(&conn, 3, &styled, 20).unwrap();
        let kept = chosen(&conn, 3).unwrap().unwrap();
        assert_eq!((kept.hair.style.as_str(), kept.hair.colour.as_str()), ("afro", "red"));
        assert_eq!((kept.beard.style.as_str(), kept.beard.colour.as_str()), ("long_beard", "red"));
    }

    fn worlds_at_fifteen() -> (tempfile::TempDir, Connection) {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("w.db");
        crate::db::private_file(&path).unwrap();
        let conn = Connection::open(&path).unwrap();
        let looks_at = crate::db::MIGRATIONS.iter().position(|m| m.sql.contains("world_looks")).unwrap();
        crate::db::migrate(&conn, Some(&path), &crate::db::MIGRATIONS[..looks_at]).unwrap();
        conn.execute_batch(
            "INSERT INTO connections (id, name, base_url, mcp_token_hash, created_at) VALUES (1, 'c', 'http://x', 'h', 1);
             INSERT INTO worlds (id, connection_id, person_id, settings, created_at) VALUES (1, 1, 'venera', '{\"body\":\"female\"}', 1);
             INSERT INTO worlds (id, connection_id, person_id, settings, created_at) VALUES (2, 1, 'deniz', '{}', 1);
             INSERT INTO worlds (id, connection_id, person_id, settings, created_at) VALUES (3, 1, 'ege', '{\"body\":\"male\"}', 1);",
        )
        .unwrap();
        (dir, conn)
    }

    #[test]
    fn the_migration_keeps_every_world_in_todays_look() {
        let (dir, conn) = worlds_at_fifteen();
        let looked_before: Vec<BodyLooks> = (1..=3).map(|_| looks(None)).collect();
        crate::db::migrate(&conn, Some(&dir.path().join("w.db")), crate::db::MIGRATIONS).unwrap();
        for world in 1..=3 {
            assert_eq!(chosen(&conn, world).unwrap(), None, "nothing is chosen by the migration");
            assert_eq!(looks(chosen(&conn, world).unwrap()), looked_before[world as usize - 1]);
        }
        let today = looks(None);
        assert_eq!(today.female, legacy(Physique::Female));
        assert_eq!(today.male, legacy(Physique::Male));
        assert_eq!(
            today.female.outer.as_ref().and_then(|w| w.tone.as_ref()).map(|t| t.shades.clone()),
            Some(vec!["#2a737b".to_string(), "#1a535a".to_string()])
        );
        assert_eq!(today.male.shoes.tone.as_ref().map(|t| t.shades.clone()), Some(vec![TRAINER_SOLE.to_string()]));
    }

    #[test]
    fn a_chosen_look_is_kept_per_world_and_a_broken_or_unmodelled_one_is_refused() {
        let (dir, conn) = worlds_at_fifteen();
        crate::db::migrate(&conn, Some(&dir.path().join("w.db")), crate::db::MIGRATIONS).unwrap();
        let mut red = legacy(Physique::Female);
        red.outer = Some(worn(JACKET, Some("red")));
        choose(&conn, 1, &red, 10).unwrap();
        assert_eq!(chosen(&conn, 1).unwrap(), Some(red.clone()));
        assert_eq!(looks(chosen(&conn, 1).unwrap()).male, red, "a chosen look fits either body");
        assert_eq!(chosen(&conn, 2).unwrap(), None);
        let mut striped = red.clone();
        striped.outer = Some(Worn {
            pattern: "striped".into(),
            ..worn(JACKET, Some("red"))
        });
        assert_eq!(choose(&conn, 2, &striped, 11), Ok(()));
        assert_eq!(choose(&conn, 2, &legacy(Physique::Male), 12), Ok(()));
        conn.execute("UPDATE world_looks SET look = '{\"build\":\"medium\"}' WHERE world_id = 2", [])
            .unwrap();
        assert_eq!(chosen(&conn, 2).unwrap(), None, "a row that no longer reads falls back to today's look");
        conn.execute("DELETE FROM worlds WHERE id = 3", []).unwrap();
        choose(&conn, 1, &legacy(Physique::Male), 13).unwrap();
        let rows: i64 = conn.query_row("SELECT count(*) FROM world_looks", [], |r| r.get(0)).unwrap();
        assert_eq!(rows, 2);
    }

    #[test]
    fn the_catalog_holds_every_slot_style_colour_and_pattern_of_the_spec_in_both_languages() {
        assert_eq!(
            COLOURS.map(|c| c.tr),
            [
                "siyah",
                "beyaz",
                "gri",
                "lacivert",
                "mavi",
                "yeşil",
                "kırmızı",
                "turuncu",
                "sarı",
                "pembe",
                "mor",
                "kahverengi"
            ]
        );
        assert_eq!(HAIR_COLOURS.map(|c| c.tr), ["siyah", "kahverengi", "sarı", "kızıl", "gri", "beyaz"]);
        assert_eq!(SKINS.map(|c| c.tr), ["çok açık", "açık", "buğday", "esmer", "koyu", "çok koyu"]);
        assert_eq!(EYES.map(|c| c.tr), ["kahverengi", "ela", "yeşil", "mavi", "gri", "siyah"]);
        assert_eq!(PATTERNS.map(|c| c.tr), ["düz", "çizgili", "kareli", "puantiyeli", "kamuflaj"]);
        assert_eq!(HAIR_STYLES.map(|c| c.tr), ["kel", "kısa", "küt", "uzun", "atkuyruğu", "topuz", "afro"]);
        assert_eq!(
            BEARDS.map(|c| c.tr),
            [
                "yok",
                "kirli sakal",
                "bıyık",
                "kalın bıyık",
                "keçi sakalı",
                "favori",
                "kısa sakal",
                "uzun sakal"
            ]
        );
        assert_eq!(BUILDS.map(|c| c.tr), ["ince", "orta", "iri"]);
        let of = |slot: Slot| PIECES.iter().filter(|p| p.slot == slot).map(|p| p.tr).collect::<Vec<_>>();
        assert_eq!(of(Slot::OnePiece), ["elbise", "tulum", "bornoz", "mayo"]);
        assert_eq!(
            of(Slot::Top),
            ["tişört", "uzun kollu", "gömlek", "kazak", "kapüşonlu", "atlet", "pijama üstü", "yüzme tişörtü"]
        );
        assert_eq!(of(Slot::Outer), ["ceket"]);
        assert_eq!(
            of(Slot::Bottom),
            ["kot", "kumaş pantolon", "eşofman altı", "şort", "etek", "tayt", "pijama altı", "deniz şortu"]
        );
        assert_eq!(
            of(Slot::Shoes),
            ["spor ayakkabı", "klasik ayakkabı", "bot", "topuklu", "sandalet", "terlik", "çıplak ayak"]
        );
        assert_eq!(of(Slot::Socks), ["çorapsız", "kısa çorap", "uzun çorap", "diz üstü çorap"]);
        assert_eq!(of(Slot::Head), ["şapka", "bere", "kasket"]);
        assert_eq!(of(Slot::Eyewear), ["gözlük", "güneş gözlüğü"]);
        assert_eq!(of(Slot::Extra), ["atkı", "kravat", "kolye", "küpe", "saat", "sırt çantası", "kulaklık"]);
        assert_eq!(
            SHORTCUTS.map(|s| s.tr),
            [
                "tişört ve kot",
                "kapüşonlu ve eşofman",
                "gömlek ve pantolon",
                "takım elbise",
                "pijama",
                "atlet ve şort"
            ]
        );
        for s in COLOURS.iter().chain(&HAIR_COLOURS).chain(&SKINS).chain(&EYES) {
            assert!(hex_ok(s.tone) && !s.en.is_empty(), "{}", s.id);
        }
        for p in &PIECES {
            assert!(!p.tr.is_empty() && !p.en.is_empty(), "{}", p.id);
        }
        let ids: std::collections::HashSet<&str> = PIECES.iter().map(|p| p.id).collect();
        assert_eq!(ids.len(), PIECES.len());
    }

    #[test]
    fn todays_two_skins_take_the_nearest_of_the_six_tones() {
        assert_eq!(nearest(LEGACY_MALE.skin.main, &SKINS).map(|s| s.id), Some("light"));
        assert_eq!(nearest(LEGACY_FEMALE.skin.main, &SKINS).map(|s| s.id), Some("light"));
        assert_eq!(nearest(LEGACY_MALE.eyes.main, &EYES).map(|s| s.id), Some("black"));
    }
}
