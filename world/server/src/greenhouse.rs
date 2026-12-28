use std::collections::VecDeque;

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

use crate::life::{capital_tr, Seeded};
use crate::protocol::{GreenhouseView, PlantView};
use crate::rules::greenhouse::{self as rules, Group, PlantDef, Station, PLANTS};
use crate::text::fill;
use crate::text::greenhouse::{garden_words, GardenWords};

type Sql<T> = rusqlite::Result<T>;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Plant {
    pub id: &'static str,
    pub stage: u8,
    pub watered_at: i64,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Garden {
    pub plants: Vec<Plant>,
    pub vase: VecDeque<&'static str>,
    pub basket: VecDeque<&'static str>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Outcome {
    Grew,
    Revived,
    Watered,
    Pruned,
    Sowed,
    Repotted,
    Picked,
    Empty,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Tended {
    pub plant: String,
    pub from: u8,
    pub to: u8,
    pub outcome: Outcome,
}

impl Tended {
    pub fn stored(&self) -> String {
        serde_json::to_string(self).unwrap_or_default()
    }

    pub fn parse(text: &str) -> Option<Tended> {
        serde_json::from_str(text).ok()
    }
}

fn lower(text: &str) -> String {
    text.replace('İ', "i").replace('I', "ı").to_lowercase()
}

fn fold(text: &str) -> String {
    lower(text.trim())
        .chars()
        .map(|c| match c {
            'ç' => 'c',
            'ğ' => 'g',
            'ı' => 'i',
            'ö' => 'o',
            'ş' => 's',
            'ü' => 'u',
            other => other,
        })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

pub fn is_kind(name: &str) -> bool {
    rules::KINDS.contains(&name)
}

pub fn tends_at(kind: &str, copy: &crate::layout::Item) -> bool {
    !is_kind(kind) || plant_at(&copy.id).is_some_and(|p| accepts(kind, p))
}

pub fn def(id: &str) -> Option<&'static PlantDef> {
    rules::plant(id)
}

pub fn named(text: &str) -> Option<&'static str> {
    let k = fold(text);
    if k.is_empty() {
        return None;
    }
    PLANTS
        .iter()
        .find(|p| {
            [p.id, p.tr.name, p.tr.subject, p.en.name, p.en.subject, p.en.many]
                .iter()
                .chain(p.also.iter())
                .any(|n| fold(n) == k)
        })
        .map(|p| p.id)
}

pub fn plant_ids() -> Vec<&'static str> {
    PLANTS.iter().map(|p| p.id).collect()
}

pub fn plants_hint(lang: crate::text::Lang) -> String {
    let names: Vec<String> = PLANTS.iter().map(|p| format!("{} ({})", p.id, lang.pick((p.tr.name, p.en.name)))).collect();
    let kinds: Vec<String> = rules::KINDS.iter().map(|k| format!("{k}: {}", ids(k).join(", "))).collect();
    lang.pick(crate::text::greenhouse::PLANT_HINT)
        .replace("{plants}", &names.join(", "))
        .replace("{kinds}", &kinds.join("; "))
}

pub fn accepts(kind: &str, plant: &str) -> bool {
    def(plant).is_some_and(|p| rules::accepts(kind, p))
}

pub fn ids(kind: &str) -> Vec<&'static str> {
    PLANTS.iter().filter(|p| rules::accepts(kind, p)).map(|p| p.id).collect()
}

pub fn water_level(p: &Plant, now: i64) -> f64 {
    let gone = (now - p.watered_at).max(0) as f64 / rules::DRAIN_MS as f64 * rules::WATER_FULL;
    (rules::WATER_FULL - gone).clamp(0.0, rules::WATER_FULL)
}

pub fn wilt(p: &Plant, now: i64) -> u8 {
    let level = water_level(p, now);
    if level < rules::WILT_BELOW {
        2
    } else if level < rules::DROOP_BELOW {
        1
    } else {
        0
    }
}

impl Garden {
    pub fn seeded(now: i64) -> Garden {
        Garden {
            plants: PLANTS
                .iter()
                .map(|p| Plant {
                    id: p.id,
                    stage: p.default_stage,
                    watered_at: now,
                })
                .collect(),
            vase: VecDeque::new(),
            basket: VecDeque::new(),
        }
    }

    pub fn in_basket(&self, snack: &str) -> bool {
        produce_plant(snack).is_none_or(|p| self.basket.contains(&p))
    }

    pub fn plant(&self, id: &str) -> Option<&Plant> {
        self.plants.iter().find(|p| p.id == id)
    }

    fn plant_mut(&mut self, id: &str) -> Option<&mut Plant> {
        self.plants.iter_mut().find(|p| p.id == id)
    }

    pub fn view(&self) -> GreenhouseView {
        GreenhouseView {
            plants: self
                .plants
                .iter()
                .map(|p| PlantView {
                    id: p.id.to_string(),
                    stage: p.stage,
                    watered_at: p.watered_at,
                })
                .collect(),
            vase: self.vase.iter().map(|s| s.to_string()).collect(),
            basket: self.basket.iter().map(|s| s.to_string()).collect(),
        }
    }
}

fn push(list: &mut VecDeque<&'static str>, id: &'static str, most: usize) {
    list.push_back(id);
    while list.len() > most {
        list.pop_front();
    }
}

fn any_of(list: &[&Plant], rng: &mut Seeded) -> Option<&'static str> {
    (!list.is_empty()).then(|| list[rng.below(list.len())].id)
}

pub fn choose(kind: &str, garden: &Garden, now: i64, rng: &mut Seeded) -> Option<&'static str> {
    let open: Vec<&Plant> = garden.plants.iter().filter(|p| accepts(kind, p.id)).collect();
    if open.is_empty() {
        return None;
    }
    let picked = |want: &dyn Fn(&Plant) -> bool, rng: &mut Seeded| {
        let some: Vec<&Plant> = open.iter().copied().filter(|p| want(p)).collect();
        any_of(&some, rng)
    };
    match kind {
        rules::WATER_PLANTS => {
            let wilting: Vec<&Plant> = open.iter().copied().filter(|p| wilt(p, now) > 0).collect();
            if let Some(low) = wilting.iter().map(|p| water_level(p, now)).reduce(f64::min) {
                let driest: Vec<&Plant> = wilting.into_iter().filter(|p| water_level(p, now) <= low + 1e-9).collect();
                return any_of(&driest, rng);
            }
            picked(&|p| p.stage < rules::TOP, rng).or_else(|| any_of(&open, rng))
        }
        rules::PRUNE => picked(&|p| p.stage >= 1, rng).or_else(|| any_of(&open, rng)),
        rules::SOW => {
            let low = open.iter().map(|p| p.stage).min()?;
            picked(&|p| p.stage == low, rng)
        }
        rules::HARVEST | rules::PICK_FLOWERS => picked(&|p| p.stage >= rules::TOP, rng).or_else(|| any_of(&open, rng)),
        _ => any_of(&open, rng),
    }
}

pub fn apply(kind: &str, plant: &str, garden: &mut Garden, now: i64) -> Option<Tended> {
    let d = def(plant)?;
    if !rules::accepts(kind, d) {
        return None;
    }
    let p = garden.plant_mut(plant)?;
    let from = p.stage;
    let outcome = match kind {
        rules::WATER_PLANTS => {
            let dry = wilt(p, now) > 0;
            p.watered_at = now;
            if dry {
                Outcome::Revived
            } else if p.stage < rules::TOP {
                p.stage += 1;
                Outcome::Grew
            } else {
                Outcome::Watered
            }
        }
        rules::PRUNE => Outcome::Pruned,
        rules::SOW => {
            p.stage = 0;
            p.watered_at = now;
            Outcome::Sowed
        }
        rules::REPOT => Outcome::Repotted,
        rules::HARVEST | rules::PICK_FLOWERS if p.stage >= rules::TOP => {
            p.stage = rules::PICKED_TO;
            Outcome::Picked
        }
        _ => Outcome::Empty,
    };
    let to = p.stage;
    if outcome == Outcome::Picked {
        if kind == rules::HARVEST {
            push(&mut garden.basket, d.id, rules::BASKET);
        } else {
            push(&mut garden.vase, d.id, rules::VASE);
        }
    }
    Some(Tended {
        plant: d.id.to_string(),
        from,
        to,
        outcome,
    })
}

pub fn produce_plant(snack: &str) -> Option<&'static str> {
    rules::PRODUCE.iter().find(|(s, _)| *s == snack).map(|(_, p)| *p)
}

pub fn produce_snack(plant: &str) -> Option<&'static str> {
    rules::PRODUCE.iter().find(|(_, p)| *p == plant).map(|(s, _)| *s)
}

pub fn eat_from_basket(garden: &mut Garden, plant: &str) -> bool {
    match garden.basket.iter().position(|p| *p == plant) {
        Some(i) => {
            garden.basket.remove(i);
            true
        }
        None => false,
    }
}

fn line(words: GardenWords, d: &PlantDef) -> (String, String) {
    let (tr, en) = garden_words(words);
    let t = fill(
        tr,
        &[("name", d.tr.name), ("subject", d.tr.subject), ("object", d.tr.object), ("eaten", d.tr.eaten)],
    );
    let e = fill(
        en,
        &[("crop", d.en.many), ("subject", d.en.subject), ("object", d.en.object), ("eaten", d.en.eaten)],
    );
    (capital_tr(&t), e)
}

fn grown(d: &PlantDef, to: u8) -> GardenWords {
    match to {
        1 => GardenWords::Sprouted,
        2 => GardenWords::Ripened,
        _ if d.group == Group::Fruit => GardenWords::Fruited,
        _ => GardenWords::Bloomed,
    }
}

pub fn told_lines(kind: &str, t: &Tended) -> Vec<(String, String)> {
    let Some(d) = def(&t.plant) else { return Vec::new() };
    let flowers = kind == rules::PICK_FLOWERS;
    match t.outcome {
        Outcome::Grew => vec![line(GardenWords::Watered, d), line(grown(d, t.to), d)],
        Outcome::Revived => vec![line(GardenWords::Watered, d), line(GardenWords::Revived, d)],
        Outcome::Watered => vec![line(GardenWords::Watered, d)],
        Outcome::Pruned => vec![line(GardenWords::Pruned, d)],
        Outcome::Sowed => vec![line(GardenWords::Sowed, d)],
        Outcome::Repotted => vec![line(GardenWords::Repotted, d)],
        Outcome::Picked if flowers => vec![line(GardenWords::Picked, d)],
        Outcome::Picked => vec![line(GardenWords::Harvested, d)],
        Outcome::Empty if flowers => vec![line(GardenWords::PickEmpty, d)],
        Outcome::Empty => vec![line(GardenWords::HarvestEmpty, d)],
    }
}

pub fn eaten_line(plant: &str) -> Option<(String, String)> {
    let d = def(plant).filter(|d| !d.tr.eaten.is_empty())?;
    Some(line(GardenWords::Eaten, d))
}

fn stage_words(d: &PlantDef, stage: u8) -> (&'static str, &'static str) {
    match stage {
        s if s >= rules::TOP => {
            if d.group == Group::Fruit {
                rules::TOP_FRUIT
            } else {
                rules::TOP_BLOOM
            }
        }
        s => (rules::STAGE_TR[s as usize], rules::STAGE_EN[s as usize]),
    }
}

fn listed(words: GardenWords, items: &[(String, String)]) -> Option<(String, String)> {
    if items.is_empty() {
        return None;
    }
    let (tr, en) = garden_words(words);
    let tr_list = items.iter().map(|(t, _)| t.as_str()).collect::<Vec<_>>().join(", ");
    let en_list = items.iter().map(|(_, e)| e.as_str()).collect::<Vec<_>>().join(", ");
    Some((fill(tr, &[("list", &tr_list)]), fill(en, &[("list", &en_list)])))
}

fn counted(list: &VecDeque<&'static str>) -> Vec<(String, String)> {
    let mut order: Vec<(&'static str, usize)> = Vec::new();
    for id in list {
        match order.iter_mut().find(|(p, _)| p == id) {
            Some((_, n)) => *n += 1,
            None => order.push((id, 1)),
        }
    }
    order
        .into_iter()
        .filter_map(|(id, n)| {
            let d = def(id)?;
            let en = if n == 1 { d.en.one } else { d.en.many };
            Some((format!("{n} {}", d.tr.one), format!("{n} {en}")))
        })
        .collect()
}

pub fn here_lines(garden: &Garden, now: i64) -> Vec<(String, String)> {
    let entries: Vec<(String, String)> = garden
        .plants
        .iter()
        .filter_map(|p| {
            let d = def(p.id)?;
            let (st, se) = stage_words(d, p.stage);
            let (tr, en) = garden_words(GardenWords::Entry);
            Some((
                fill(tr, &[("name", d.tr.name), ("stage", st)]),
                fill(en, &[("name", d.en.subject), ("stage", se)]),
            ))
        })
        .collect();
    let mut out: Vec<(String, String)> = listed(GardenWords::Plants, &entries).into_iter().collect();
    out.extend(state_lines(garden, now));
    out
}

fn state_lines(garden: &Garden, now: i64) -> Vec<(String, String)> {
    let mut out = Vec::new();
    for (level, words) in [(1, GardenWords::Drooping), (2, GardenWords::Yellowing)] {
        let names: Vec<(String, String)> = garden
            .plants
            .iter()
            .filter(|p| wilt(p, now) == level)
            .filter_map(|p| def(p.id).map(|d| (d.tr.name.to_string(), d.en.subject.to_string())))
            .collect();
        out.extend(listed(words, &names));
    }
    out.extend(listed(GardenWords::Vase, &counted(&garden.vase)));
    out.extend(listed(GardenWords::Basket, &counted(&garden.basket)));
    out
}

pub fn seen_lines(garden: &Garden, now: i64, inside: bool) -> Vec<(String, String)> {
    if inside {
        here_lines(garden, now)
    } else {
        state_lines(garden, now)
    }
}

pub fn station(plant: &str) -> Option<Station> {
    def(plant).map(|d| d.station)
}

pub fn item_of(plant: &str) -> Option<&'static str> {
    def(plant).map(|d| d.item)
}

pub fn plant_at(item: &str) -> Option<&'static str> {
    PLANTS.iter().find(|p| p.item == item).map(|p| p.id)
}

pub fn load(conn: &Connection, world: i64, now: i64) -> Sql<Garden> {
    let mut stmt = conn.prepare("SELECT plant, stage, watered_at FROM plants WHERE world_id = ?1")?;
    let rows: Vec<(String, i64, i64)> = stmt.query_map([world], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?.collect::<Sql<_>>()?;
    let mut garden = Garden::seeded(now);
    let mut fresh = Vec::new();
    for p in garden.plants.iter_mut() {
        match rows.iter().find(|(id, _, _)| id == p.id) {
            Some((_, stage, at)) => {
                p.stage = (*stage).clamp(0, i64::from(rules::TOP)) as u8;
                p.watered_at = *at;
            }
            None => fresh.push(*p),
        }
    }
    for p in &fresh {
        save_plant(conn, world, p)?;
    }
    let mut picks = conn.prepare("SELECT place, plant FROM plant_picks WHERE world_id = ?1 ORDER BY id")?;
    let listed: Vec<(String, String)> = picks.query_map([world], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<Sql<_>>()?;
    for (place, plant) in listed {
        let Some(d) = def(&plant) else { continue };
        if place == rules::VASE_PLACE {
            push(&mut garden.vase, d.id, rules::VASE);
        } else if place == rules::BASKET_PLACE {
            push(&mut garden.basket, d.id, rules::BASKET);
        }
    }
    Ok(garden)
}

pub fn save_plant(conn: &Connection, world: i64, p: &Plant) -> Sql<()> {
    conn.execute(
        "INSERT INTO plants (world_id, plant, stage, watered_at) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(world_id, plant) DO UPDATE SET stage = excluded.stage, watered_at = excluded.watered_at",
        params![world, p.id, i64::from(p.stage), p.watered_at],
    )
    .map(|_| ())
}

pub fn save(conn: &Connection, world: i64, garden: &Garden, now: i64) -> Sql<()> {
    for p in &garden.plants {
        save_plant(conn, world, p)?;
    }
    save_picks(conn, world, garden, now)
}

pub fn save_picks(conn: &Connection, world: i64, garden: &Garden, now: i64) -> Sql<()> {
    conn.execute("DELETE FROM plant_picks WHERE world_id = ?1", [world])?;
    for (place, list) in [(rules::VASE_PLACE, &garden.vase), (rules::BASKET_PLACE, &garden.basket)] {
        for id in list {
            conn.execute(
                "INSERT INTO plant_picks (world_id, place, plant, picked_at) VALUES (?1, ?2, ?3, ?4)",
                params![world, place, id, now],
            )?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;
    use crate::here::tests as steer;
    use crate::text::greenhouse::{EN_OPENERS, PHRASES, PLANT_HINT, ROOM_DOING, ROOM_PHRASES, TR_OPENERS};

    const H: i64 = 60 * 60 * 1000;

    fn garden() -> Garden {
        Garden::seeded(0)
    }

    #[test]
    fn the_catalog_has_the_twelve_plants_of_the_spec_each_on_its_own_station() {
        let ids: Vec<&str> = PLANTS.iter().map(|p| p.id).collect();
        assert_eq!(
            ids,
            ["domates", "cilek", "biber", "marul", "nane", "feslegen", "lale", "aycicegi", "limon", "gul", "orkide", "kaktus"]
        );
        for (n, p) in PLANTS.iter().enumerate() {
            assert_eq!(p.item, format!("plant_bed_{}", n + 1));
            assert_eq!(plant_at(p.item), Some(p.id));
            assert!(p.default_stage <= rules::TOP);
        }
        assert_eq!(
            ids_of(rules::SOW),
            ["domates", "cilek", "biber", "marul", "nane", "feslegen", "lale", "aycicegi"]
        );
        assert_eq!(ids_of(rules::REPOT), ["limon", "gul", "orkide", "kaktus"]);
        assert_eq!(ids_of(rules::HARVEST), ["domates", "cilek", "biber", "marul", "nane", "feslegen", "limon"]);
        assert_eq!(ids_of(rules::PICK_FLOWERS), ["lale", "aycicegi", "gul", "orkide"]);
        assert_eq!(ids_of(rules::WATER_PLANTS).len(), 12);
        assert_eq!(ids_of(rules::PRUNE).len(), 12);
        assert!(ids_of("coffee").is_empty());
        for k in rules::KINDS {
            assert_eq!(crate::life::span_ms(k), Some((300_000, 900_000)), "{k}");
        }
    }

    fn ids_of(kind: &str) -> Vec<&'static str> {
        ids(kind)
    }

    #[test]
    fn a_plant_is_named_by_its_id_or_its_turkish_or_english_name() {
        for (text, id) in [
            ("domates", "domates"),
            ("Domatesler", "domates"),
            ("TOMATOES", "domates"),
            ("Çilek", "cilek"),
            ("cilek", "cilek"),
            ("strawberry", "cilek"),
            ("fesleğen", "feslegen"),
            ("Basil", "feslegen"),
            ("Ayçiçeği", "aycicegi"),
            ("sunflowers", "aycicegi"),
            ("limon ağacı", "limon"),
            ("Lemon tree", "limon"),
            ("GÜL", "gul"),
            ("roses", "gul"),
            ("KAKTÜS", "kaktus"),
            ("cacti", "kaktus"),
            ("  orkide ", "orkide"),
            ("İnce marul", ""),
        ] {
            assert_eq!(named(text), (!id.is_empty()).then_some(id), "{text}");
        }
        assert_eq!(named(""), None);
        assert_eq!(named("patates"), None);
    }

    #[test]
    fn water_drains_over_three_days_and_the_plant_droops_then_yellows_but_never_goes() {
        let p = Plant {
            id: "marul",
            stage: 2,
            watered_at: 0,
        };
        assert_eq!(water_level(&p, 0), 100.0);
        assert!((water_level(&p, 36 * H) - 50.0).abs() < 1e-9);
        assert_eq!(wilt(&p, 35 * H), 0);
        assert_eq!(wilt(&p, 37 * H), 1);
        assert_eq!(wilt(&p, 58 * H), 2);
        assert_eq!(water_level(&p, 1000 * H), 0.0);
        assert_eq!(wilt(&p, 1000 * H), 2);
        assert_eq!(water_level(&p, -5), 100.0);
    }

    #[test]
    fn watering_grows_a_plant_one_stage_and_brings_a_wilting_one_back_without_growth() {
        let mut g = garden();
        let t = apply(rules::WATER_PLANTS, "cilek", &mut g, H).unwrap();
        assert_eq!((t.from, t.to, t.outcome), (2, 3, Outcome::Grew));
        assert_eq!(g.plant("cilek").unwrap().watered_at, H);
        let t = apply(rules::WATER_PLANTS, "cilek", &mut g, 2 * H).unwrap();
        assert_eq!((t.from, t.to, t.outcome), (3, 3, Outcome::Watered));
        let late = 2 * H + 40 * H;
        let t = apply(rules::WATER_PLANTS, "marul", &mut g, late).unwrap();
        assert_eq!((t.from, t.to, t.outcome), (2, 2, Outcome::Revived));
        assert_eq!(wilt(g.plant("marul").unwrap(), late), 0);
        assert_eq!(g.plants.len(), 12, "no plant goes away");
    }

    #[test]
    fn sowing_starts_a_seedling_and_harvest_or_picking_takes_the_plant_one_stage_back_into_the_basket_or_vase() {
        let mut g = garden();
        let t = apply(rules::SOW, "domates", &mut g, 5).unwrap();
        assert_eq!((t.from, t.to, t.outcome), (3, 0, Outcome::Sowed));
        assert_eq!(apply(rules::SOW, "limon", &mut g, 5), None, "a pot plant is not sown");
        let t = apply(rules::HARVEST, "nane", &mut g, 6).unwrap();
        assert_eq!((t.from, t.to, t.outcome), (3, 2, Outcome::Picked));
        assert_eq!(g.basket, ["nane"]);
        let t = apply(rules::HARVEST, "nane", &mut g, 7).unwrap();
        assert_eq!((t.from, t.to, t.outcome), (2, 2, Outcome::Empty));
        assert_eq!(g.basket, ["nane"]);
        let t = apply(rules::PICK_FLOWERS, "gul", &mut g, 8).unwrap();
        assert_eq!(t.outcome, Outcome::Picked);
        assert_eq!(g.vase, ["gul"]);
        assert_eq!(apply(rules::PICK_FLOWERS, "domates", &mut g, 8), None);
        assert_eq!(apply(rules::HARVEST, "gul", &mut g, 8), None);
        let t = apply(rules::PRUNE, "kaktus", &mut g, 9).unwrap();
        assert_eq!((t.from, t.to, t.outcome), (2, 2, Outcome::Pruned));
        let t = apply(rules::REPOT, "orkide", &mut g, 9).unwrap();
        assert_eq!((t.from, t.to, t.outcome), (3, 3, Outcome::Repotted));
        assert_eq!(apply(rules::REPOT, "marul", &mut g, 9), None);
        assert_eq!(Tended::parse(&t.stored()), Some(t));
    }

    #[test]
    fn the_vase_and_the_basket_keep_the_newest_and_eating_takes_the_oldest_of_a_plant() {
        let mut g = garden();
        for k in 0..8 {
            g.plant_mut("domates").unwrap().stage = 3;
            g.plant_mut("orkide").unwrap().stage = 3;
            apply(rules::HARVEST, "domates", &mut g, k).unwrap();
            apply(rules::PICK_FLOWERS, "orkide", &mut g, k).unwrap();
        }
        assert_eq!(g.basket.len(), rules::BASKET);
        assert_eq!(g.vase.len(), rules::VASE);
        g.plant_mut("cilek").unwrap().stage = 3;
        apply(rules::HARVEST, "cilek", &mut g, 9).unwrap();
        assert_eq!(g.basket.back(), Some(&"cilek"));
        assert_eq!(g.basket.len(), rules::BASKET);
        assert!(eat_from_basket(&mut g, "cilek"));
        assert!(!eat_from_basket(&mut g, "cilek"));
        assert!(!eat_from_basket(&mut g, "limon"));
        assert_eq!(g.basket.len(), rules::BASKET - 1);
    }

    #[test]
    fn the_world_picks_a_plant_that_suits_the_pastime() {
        let mut g = garden();
        g.plant_mut("nane").unwrap().watered_at = -50 * H;
        g.plant_mut("marul").unwrap().watered_at = -40 * H;
        for seed in 0..30 {
            let mut rng = Seeded::new(seed, 1);
            assert_eq!(choose(rules::WATER_PLANTS, &g, 0, &mut rng), Some("nane"));
            let h = choose(rules::HARVEST, &g, 0, &mut rng).unwrap();
            assert!(["domates", "nane", "limon"].contains(&h), "{h}");
            let f = choose(rules::PICK_FLOWERS, &g, 0, &mut rng).unwrap();
            assert!(["gul", "orkide"].contains(&f), "{f}");
            assert!(accepts(rules::REPOT, choose(rules::REPOT, &g, 0, &mut rng).unwrap()));
            assert!(accepts(rules::PRUNE, choose(rules::PRUNE, &g, 0, &mut rng).unwrap()));
        }
        let fresh = garden();
        for seed in 0..30 {
            let w = choose(rules::WATER_PLANTS, &fresh, 0, &mut Seeded::new(seed, 2)).unwrap();
            assert!(fresh.plant(w).unwrap().stage < rules::TOP, "{w}");
        }
        g.plant_mut("biber").unwrap().stage = 0;
        assert_eq!(choose(rules::SOW, &g, 0, &mut Seeded::new(3, 3)), Some("biber"));
        let mut bare = garden();
        for p in bare.plants.iter_mut() {
            p.stage = 1;
        }
        let h = choose(rules::HARVEST, &bare, 0, &mut Seeded::new(4, 4)).unwrap();
        assert!(accepts(rules::HARVEST, h));
        let same = |seed| choose(rules::PRUNE, &garden(), 0, &mut Seeded::new(seed, 5));
        assert_eq!(same(9), same(9));
        assert!((0..40).map(same).collect::<std::collections::HashSet<_>>().len() > 4);
        assert_eq!(choose("coffee", &g, 0, &mut Seeded::new(1, 1)), None);
    }

    fn all_lines(now: i64) -> Vec<(String, String)> {
        let mut out = Vec::new();
        for p in PLANTS {
            for kind in rules::KINDS {
                if !rules::accepts(kind, &p) {
                    continue;
                }
                for outcome in [
                    Outcome::Grew,
                    Outcome::Revived,
                    Outcome::Watered,
                    Outcome::Pruned,
                    Outcome::Sowed,
                    Outcome::Repotted,
                    Outcome::Picked,
                    Outcome::Empty,
                ] {
                    for to in 1..=rules::TOP {
                        out.extend(told_lines(
                            kind,
                            &Tended {
                                plant: p.id.into(),
                                from: to - 1,
                                to,
                                outcome,
                            },
                        ));
                    }
                }
            }
            out.extend(eaten_line(p.id));
        }
        let mut g = garden();
        g.vase.extend(["gul", "gul", "lale", "orkide", "aycicegi"]);
        g.basket.extend(["domates", "nane", "nane", "limon", "marul", "cilek"]);
        for (k, p) in g.plants.iter_mut().enumerate() {
            p.watered_at = -(k as i64) * 6 * H;
            p.stage = (k % 4) as u8;
        }
        out.extend(here_lines(&g, now));
        out
    }

    #[test]
    fn every_greenhouse_sentence_is_a_first_person_fact_with_no_advice_or_imperative() {
        let lines = all_lines(0);
        assert!(lines.len() > 150, "{}", lines.len());
        for (tr, en) in &lines {
            for w in steer::words(tr) {
                assert!(!steer::TR_BANNED_WORDS.contains(&w.as_str()), "{w}: {tr}");
                assert!(!steer::TR_BANNED_STEMS.iter().any(|b| w.starts_with(b)), "{w}: {tr}");
                assert!(
                    !steer::TR_MUST_ENDINGS.iter().any(|b| w.ends_with(b) && !steer::TR_NOUNS.contains(&w.as_str())),
                    "{w}: {tr}"
                );
                assert!(!steer::TR_MAY_PARTS.iter().any(|b| w.contains(b)), "{w}: {tr}");
            }
            for w in steer::words(en) {
                assert!(!steer::EN_BANNED.contains(&w.as_str()), "{w}: {en}");
            }
            assert!(
                !tr.contains('{') && !en.contains('{') && !tr.contains("  ") && !en.contains("  "),
                "{tr} | {en}"
            );
            assert!(tr.ends_with('.') && en.ends_with('.') && !tr.contains('!') && !en.contains('?'), "{tr} | {en}");
            assert!(tr.chars().next().is_some_and(char::is_uppercase), "{tr}");
            assert!(en.chars().next().is_some_and(char::is_uppercase), "{en}");
        }
        let here = here_lines(&garden(), 0);
        for (tr, en) in here {
            assert!(TR_OPENERS.iter().any(|o| tr.starts_with(o)), "{tr}");
            assert!(EN_OPENERS.iter().any(|o| en.starts_with(o)), "{en}");
        }
        for p in PHRASES {
            assert!(rules::KINDS.contains(&p.kind), "{}", p.kind);
            for w in steer::words(p.past.1).into_iter().chain(steer::words(p.noun.1)) {
                assert!(!steer::EN_BANNED.contains(&w.as_str()), "{w}");
            }
        }
        assert_eq!(PHRASES.map(|p| p.kind), rules::KINDS);
        let room_words = ROOM_PHRASES
            .iter()
            .flat_map(|(_, _, p)| [p.past, p.noun])
            .chain(ROOM_DOING.iter().map(|(_, _, tr, en)| (*tr, *en)))
            .chain(std::iter::once(PLANT_HINT));
        for (tr, en) in room_words {
            for w in steer::words(tr) {
                assert!(
                    !steer::TR_BANNED_WORDS.contains(&w.as_str()) && !steer::TR_BANNED_STEMS.iter().any(|b| w.starts_with(b)),
                    "{w}"
                );
                assert!(!steer::TR_MAY_PARTS.iter().any(|b| w.contains(b)), "{w}");
            }
            for w in steer::words(en) {
                assert!(!steer::EN_BANNED.contains(&w.as_str()), "{w}");
            }
        }
        for (_, room, _) in ROOM_PHRASES {
            assert_eq!(room, rules::ROOM);
        }
        let bench = crate::layout::house()
            .copies_of("bench")
            .find(|c| c.room == rules::ROOM)
            .expect("a bench in the greenhouse");
        assert_eq!(
            crate::text::greenhouse::room_phrase("bench", Some(&bench.id)).map(|p| p.past.0),
            Some("seradaki bankta oturdum")
        );
        let corridor = crate::layout::house().copies_of("bench").find(|c| c.room != rules::ROOM).unwrap();
        assert!(crate::text::greenhouse::room_phrase("bench", Some(&corridor.id)).is_none());
    }

    #[test]
    fn the_facts_read_naturally_in_both_languages() {
        let t = |kind: &str, plant: &str, from: u8, to: u8, outcome: Outcome| {
            told_lines(
                kind,
                &Tended {
                    plant: plant.into(),
                    from,
                    to,
                    outcome,
                },
            )
        };
        assert_eq!(
            t(rules::WATER_PLANTS, "domates", 1, 2, Outcome::Grew),
            [
                (
                    "Seradaki domatesleri suladım.".to_string(),
                    "I watered the tomatoes in the greenhouse.".to_string()
                ),
                ("Domatesler olgunlaştı.".into(), "The tomatoes ripened.".into()),
            ]
        );
        assert_eq!(t(rules::WATER_PLANTS, "cilek", 2, 3, Outcome::Grew)[1].0, "Çilekler meyve verdi.");
        assert_eq!(
            t(rules::WATER_PLANTS, "gul", 2, 3, Outcome::Grew)[1],
            ("Güller çiçek açtı.".into(), "The roses came into bloom.".into())
        );
        assert_eq!(t(rules::WATER_PLANTS, "marul", 0, 1, Outcome::Grew)[1].0, "Marullar büyümeye başladı.");
        assert_eq!(
            t(rules::WATER_PLANTS, "marul", 2, 2, Outcome::Revived)[1],
            ("Marullar yeniden toparlandı.".into(), "The lettuces perked up again.".into())
        );
        assert_eq!(t(rules::PRUNE, "gul", 3, 3, Outcome::Pruned)[0].0, "Seradaki gülleri budadım.");
        assert_eq!(
            t(rules::SOW, "domates", 3, 0, Outcome::Sowed)[0],
            ("Seraya yeniden domates ektim.".into(), "I sowed tomatoes again in the greenhouse.".into())
        );
        assert_eq!(
            t(rules::REPOT, "limon", 3, 3, Outcome::Repotted)[0],
            (
                "Limon ağacını daha büyük bir saksıya aldım.".into(),
                "I moved the lemon tree into a bigger pot.".into()
            )
        );
        assert_eq!(
            t(rules::REPOT, "orkide", 3, 3, Outcome::Repotted)[0].0,
            "Orkideyi daha büyük bir saksıya aldım."
        );
        assert_eq!(
            t(rules::HARVEST, "domates", 3, 2, Outcome::Picked)[0],
            (
                "Seradan domates topladım ve mutfaktaki sepete koydum.".into(),
                "I picked tomatoes in the greenhouse and put the harvest in the kitchen basket.".into()
            )
        );
        assert_eq!(
            t(rules::HARVEST, "domates", 2, 2, Outcome::Empty)[0],
            (
                "Serada toplanacak olgun domates yoktu.".into(),
                "The tomatoes in the greenhouse had nothing ripe to pick.".into()
            )
        );
        assert_eq!(
            t(rules::PICK_FLOWERS, "gul", 3, 2, Outcome::Picked)[0],
            (
                "Seradan gül topladım ve salondaki vazoya koydum.".into(),
                "I picked roses in the greenhouse and put them in the living-room vase.".into()
            )
        );
        assert_eq!(t(rules::PICK_FLOWERS, "gul", 2, 2, Outcome::Empty)[0].0, "Serada açmış gül yoktu.");
        assert_eq!(
            eaten_line("cilek"),
            Some((
                "Seradan topladığım çileği yedim.".into(),
                "I ate the strawberry I picked in the greenhouse.".into()
            ))
        );
        assert_eq!(eaten_line("gul"), None);
        let mut g = garden();
        g.plant_mut("marul").unwrap().watered_at = -40 * H;
        g.plant_mut("nane").unwrap().watered_at = -60 * H;
        g.vase.extend(["gul", "gul", "lale"]);
        g.basket.extend(["domates", "nane", "domates"]);
        let here = here_lines(&g, 0);
        assert_eq!(
            here[0],
            (
                "Seradaki bitkiler: domates (meyveli), çilek (olgun), biber (olgun), marul (olgun), nane (çiçekli), fesleğen (olgun), lale (olgun), ayçiçeği (olgun), limon (meyveli), gül (çiçekli), orkide (çiçekli), kaktüs (olgun).".into(),
                "Greenhouse plants: tomatoes (fruiting), strawberries (mature), peppers (mature), lettuces (mature), mint (in bloom), basil (mature), tulips (mature), sunflowers (mature), lemon tree (fruiting), roses (in bloom), orchid (in bloom), cactus (mature).".into()
            )
        );
        assert_eq!(
            here[1],
            ("Solmaya başlayan bitkiler: marul.".into(), "Plants starting to droop: lettuces.".into())
        );
        assert_eq!(
            here[2],
            ("Yaprakları sararan bitkiler: nane.".into(), "Plants with yellowing leaves: mint.".into())
        );
        assert_eq!(
            here[3],
            (
                "Salondaki vazoda seradan topladığım çiçekler var: 2 gül, 1 lale.".into(),
                "The living-room vase holds flowers I picked in the greenhouse: 2 roses, 1 tulip.".into()
            )
        );
        assert_eq!(
            here[4],
            (
                "Mutfaktaki sepette seradan topladığım ürünler var: 2 domates, 1 demet nane.".into(),
                "The kitchen basket holds produce I picked in the greenhouse: 2 tomatoes, 1 bunch of mint.".into()
            )
        );
        assert_eq!(here_lines(&garden(), 0).len(), 1, "an untended greenhouse states only its plants");
    }

    #[test]
    fn the_view_carries_every_plant_with_its_stage_and_watering_time() {
        let mut g = garden();
        g.basket.push_back("limon");
        let v = g.view();
        assert_eq!(v.plants.len(), 12);
        assert_eq!(
            v.plants[0],
            PlantView {
                id: "domates".into(),
                stage: 3,
                watered_at: 0
            }
        );
        assert_eq!(v.basket, ["limon"]);
        assert!(v.vase.is_empty());
    }

    #[test]
    fn the_garden_is_kept_per_world_in_the_database_and_seeded_on_first_load() {
        let conn = Connection::open_in_memory().expect("db");
        db::migrate(&conn, None, db::MIGRATIONS).expect("migrate");
        conn.execute_batch(
            "INSERT INTO connections (id, name, base_url, mcp_token_hash, created_at) VALUES (1, 'c', 'http://x', 'h', 1);
             INSERT INTO worlds (id, connection_id, created_at) VALUES (1, 1, 1);
             INSERT INTO worlds (id, connection_id, created_at) VALUES (2, 1, 1);",
        )
        .expect("seed");
        let mut g = load(&conn, 1, 100).unwrap();
        assert_eq!(g, Garden::seeded(100));
        let rows: i64 = conn.query_row("SELECT count(*) FROM plants WHERE world_id = 1", [], |r| r.get(0)).unwrap();
        assert_eq!(rows, 12);
        apply(rules::WATER_PLANTS, "biber", &mut g, 200).unwrap();
        save_plant(&conn, 1, g.plant("biber").unwrap()).unwrap();
        apply(rules::HARVEST, "domates", &mut g, 210).unwrap();
        apply(rules::PICK_FLOWERS, "gul", &mut g, 220).unwrap();
        save_plant(&conn, 1, g.plant("domates").unwrap()).unwrap();
        save_plant(&conn, 1, g.plant("gul").unwrap()).unwrap();
        save_picks(&conn, 1, &g, 220).unwrap();
        assert_eq!(load(&conn, 1, 999).unwrap(), g);
        assert_eq!(load(&conn, 2, 5).unwrap(), Garden::seeded(5));
        crate::store::delete_world(&conn, 1).unwrap();
        let left: i64 = conn
            .query_row(
                "SELECT (SELECT count(*) FROM plants WHERE world_id = 1) + (SELECT count(*) FROM plant_picks WHERE world_id = 1)",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(left, 0);
    }

    #[test]
    fn the_screen_reads_the_greenhouse_catalog_from_the_exported_file() {
        let dir = tempfile::tempdir().unwrap();
        rules::export(dir.path()).unwrap();
        let v: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(dir.path().join("greenhouse.json")).unwrap()).unwrap();
        assert_eq!(v["plants"].as_array().unwrap().len(), 12);
        assert_eq!(v["plants"][8]["id"], "limon");
        assert_eq!(v["plants"][8]["station"], "pot");
        assert_eq!(v["plants"][8]["item"], "plant_bed_9");
        assert_eq!(v["plants"][11]["group"], "succulent");
        assert_eq!(v["water"]["drain_ms"], rules::DRAIN_MS);
        assert_eq!(v["kinds"].as_array().unwrap().len(), 6);
        assert_eq!(v["stages"][3], "top");
    }
}
