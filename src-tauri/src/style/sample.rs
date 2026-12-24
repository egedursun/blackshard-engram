use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

use base64::Engine;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use super::block::HABIT;
use super::schema;
use super::store::{self, BATCH};
use super::units::{Form, Unit};
use crate::error::AppResult;
use crate::rules::LOCAL;

const SEED: &str = "style.sample.seed";
const STATE: &str = "style.sample.state";
const VIEW: &str = "style.sample.view";

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Tally {
    pub n: i64,
    pub k: BTreeMap<String, i64>,
}

impl Tally {
    pub fn add(&mut self, options: &[String]) {
        let index = schema::index();
        self.n += 1;
        let unique: BTreeSet<&String> = options.iter().filter(|id| index.known(id)).collect();
        for id in unique {
            *self.k.entry(id.clone()).or_insert(0) += 1;
        }
    }

    pub fn count(&self, id: &str) -> i64 {
        self.k.get(id).copied().unwrap_or(0)
    }

    pub fn habits(&self) -> BTreeSet<String> {
        self.k.iter().filter(|(_, k)| **k >= HABIT).map(|(id, _)| id.clone()).collect()
    }

    fn merge(&mut self, other: &Tally) {
        self.n += other.n;
        for (id, k) in &other.k {
            *self.k.entry(id.clone()).or_insert(0) += k;
        }
    }

    fn without(&self, other: &Tally) -> Tally {
        let mut out = self.clone();
        out.n -= other.n;
        for (id, k) in &other.k {
            if let Some(left) = out.k.get_mut(id) {
                *left -= k;
            }
        }
        out.k.retain(|_, k| *k > 0);
        out
    }
}

fn z() -> f64 {
    LOCAL.style_wilson_z as f64
}

pub fn width() -> f64 {
    LOCAL.style_half_width_percent as f64 / 100.0
}

fn wilson(p: f64, n: f64) -> (f64, f64) {
    let z = z();
    let z2 = z * z;
    let denom = 1.0 + z2 / n;
    let center = (p + z2 / (2.0 * n)) / denom;
    let half = z * (p * (1.0 - p) / n + z2 / (4.0 * n * n)).sqrt() / denom;
    (center, half)
}

pub fn interval(k: i64, n: i64) -> (f64, f64) {
    if n <= 0 {
        return (0.0, 1.0);
    }
    let (center, half) = wilson(k as f64 / n as f64, n as f64);
    (center - half, center + half)
}

pub fn half_width(k: i64, n: i64) -> f64 {
    if n <= 0 {
        return 0.5;
    }
    wilson(k as f64 / n as f64, n as f64).1
}

pub fn options() -> impl Iterator<Item = &'static str> {
    schema::index().schema.questions.iter().flat_map(|q| q.options.iter().map(|o| o.id.as_str()))
}

pub fn settled(tally: &Tally) -> bool {
    tally.n >= LOCAL.style_min_sample && options().all(|id| half_width(tally.count(id), tally.n) <= width())
}

pub fn target(tally: &Tally) -> i64 {
    let rates: Vec<f64> = options().map(|id| if tally.n > 0 { tally.count(id) as f64 / tally.n as f64 } else { 0.5 }).collect();
    let enough = |n: i64| rates.iter().all(|p| wilson(*p, n as f64).1 <= width());
    let (mut low, mut high) = (LOCAL.style_min_sample, LOCAL.style_max_sample);
    if !enough(high) {
        return high;
    }
    while low < high {
        let mid = (low + high) / 2;
        if enough(mid) {
            high = mid;
        } else {
            low = mid + 1;
        }
    }
    low
}

pub fn drifted(stop: &Tally, drift: &Tally) -> bool {
    if drift.n <= 0 {
        return false;
    }
    let reach = LOCAL.style_drift_widths as f64;
    options().any(|id| {
        let rate = stop.count(id) as f64 / stop.n.max(1) as f64;
        let band = reach * half_width(stop.count(id), stop.n);
        let (low, high) = interval(drift.count(id), drift.n);
        low > rate + band || high < rate - band
    })
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Sampler {
    pub tally: Tally,
    pub habits: Option<BTreeSet<String>>,
    pub stopped: bool,
}

impl Sampler {
    pub fn new(tally: Tally, habits: Option<BTreeSet<String>>) -> Sampler {
        Sampler { tally, habits, stopped: false }
    }

    pub fn wants(&self, room: i64, lanes: usize) -> usize {
        if self.stopped {
            return 0;
        }
        let remaining = (target(&self.tally).min(room) - self.tally.n).max(1) as usize;
        remaining.div_ceil(BATCH).clamp(1, lanes.max(1)) * BATCH
    }

    pub fn check(&mut self, batch: &Tally) -> bool {
        self.tally.merge(batch);
        let habits = self.tally.habits();
        let steady = self.habits.as_ref() == Some(&habits);
        self.habits = Some(habits);
        self.stopped = self.tally.n >= LOCAL.style_max_sample || (steady && settled(&self.tally));
        self.stopped
    }
}

pub fn priority(seed: &str, form: &str, unit: &Unit) -> u64 {
    let mut hasher = Sha256::new();
    for part in [seed, form, unit.record_key.as_str(), &unit.ord.to_string(), unit.hash.as_str()] {
        hasher.update(part.as_bytes());
        hasher.update([0u8]);
    }
    let digest = hasher.finalize();
    u64::from_be_bytes(digest[..8].try_into().unwrap_or_default())
}

pub fn drift_line(frontier: u64) -> u64 {
    frontier.max(u64::MAX / LOCAL.style_drift_every as u64)
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Stop {
    pub tally: Tally,
    pub frontier: u64,
    pub seen: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Shape {
    #[serde(default)]
    pub habits: Option<BTreeSet<String>>,
    #[serde(default)]
    pub stop: Option<Stop>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct Saved {
    version: i64,
    #[serde(default)]
    forms: BTreeMap<String, Shape>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
struct Room {
    units: usize,
    drift: usize,
}

fn pack(mut seen: Vec<u64>) -> String {
    seen.sort_unstable();
    let bytes: Vec<u8> = seen.iter().flat_map(|p| p.to_be_bytes()).collect();
    base64::engine::general_purpose::STANDARD.encode(bytes)
}

fn unpack(seen: &str) -> Vec<u64> {
    let bytes = base64::engine::general_purpose::STANDARD.decode(seen).unwrap_or_default();
    let (whole, _) = bytes.as_chunks::<8>();
    let mut out: Vec<u64> = whole.iter().map(|c| u64::from_be_bytes(*c)).collect();
    out.sort_unstable();
    out
}

pub fn seed(conn: &Connection) -> AppResult<String> {
    if let Some(seed) = crate::db::get_setting(conn, SEED)? {
        return Ok(seed);
    }
    let fresh = hex::encode(rand::random::<[u8; 16]>());
    conn.execute("INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO NOTHING", params![SEED, fresh])?;
    Ok(crate::db::get_setting(conn, SEED)?.unwrap_or(fresh))
}

fn state(conn: &Connection) -> AppResult<Saved> {
    let saved: Option<Saved> = crate::db::get_setting(conn, STATE)?.and_then(|raw| serde_json::from_str(&raw).ok());
    Ok(saved.filter(|s| s.version == schema::version()).unwrap_or(Saved { version: schema::version(), forms: BTreeMap::new() }))
}

fn keep(conn: &Connection, saved: &Saved) -> AppResult<()> {
    crate::db::set_setting(conn, STATE, &serde_json::to_string(saved).unwrap_or_default())
}

#[cfg(test)]
pub fn shape(conn: &Connection, form: &str) -> AppResult<Shape> {
    Ok(state(conn)?.forms.remove(form).unwrap_or_default())
}

type Key = (String, i64);

fn key(unit: &Unit) -> Key {
    (unit.record_key.clone(), unit.ord)
}

#[derive(Default)]
struct Labels {
    current: HashMap<Key, Option<Vec<String>>>,
    any: HashSet<Key>,
}

impl Labels {
    fn read(conn: &Connection) -> AppResult<Labels> {
        let version = schema::version();
        let mut out = Labels::default();
        let mut stmt = conn.prepare("SELECT record_key, ord, options, schema_version FROM style_labels")?;
        let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?, r.get::<_, Option<String>>(2)?, r.get::<_, i64>(3)?)))?;
        for row in rows {
            let (record_key, ord, options, label_version) = row?;
            let at = (record_key, ord);
            if label_version == version {
                out.current.insert(at.clone(), options.map(|o| serde_json::from_str(&o).unwrap_or_default()));
            }
            out.any.insert(at);
        }
        Ok(out)
    }

    fn labelled(&self, unit: &Unit) -> Option<&Vec<String>> {
        self.current.get(&key(unit)).and_then(Option::as_ref)
    }

    fn done(&self, unit: &Unit) -> bool {
        self.current.contains_key(&key(unit))
    }

    fn stale(&self, unit: &Unit) -> bool {
        self.any.contains(&key(unit)) && !self.done(unit)
    }

    fn fresh(&self, unit: &Unit) -> bool {
        !self.any.contains(&key(unit))
    }
}

fn tallies(conn: &Connection) -> AppResult<HashMap<String, Tally>> {
    let mut out: HashMap<String, Tally> = store::counts(conn)?.into_iter().map(|(form, n)| (form, Tally { n: n as i64, k: BTreeMap::new() })).collect();
    let mut stmt = conn.prepare("SELECT form, option, k FROM style_profiles")?;
    let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, i64>(2)?)))?;
    for row in rows {
        let (form, option, k) = row?;
        out.entry(form).or_default().k.insert(option, k);
    }
    Ok(out)
}

type Members<'a> = Vec<(u64, &'a Unit)>;

fn groups<'a>(seed: &str, units: &'a [Unit]) -> BTreeMap<String, Members<'a>> {
    let mut out: BTreeMap<String, Members<'a>> = BTreeMap::new();
    for unit in units {
        let Some(form) = unit.form.map(Form::key) else { continue };
        let at = priority(seed, &form, unit);
        out.entry(form).or_default().push((at, unit));
    }
    for members in out.values_mut() {
        members.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.record_key.cmp(&b.1.record_key)).then_with(|| a.1.ord.cmp(&b.1.ord)));
    }
    out
}

fn stop_of(tally: &Tally, members: &Members<'_>, labels: &Labels) -> Stop {
    let frontier = members.iter().find(|(_, u)| !labels.done(u)).map(|(p, _)| *p).unwrap_or(u64::MAX);
    Stop { tally: tally.clone(), frontier, seen: pack(members.iter().map(|(p, _)| *p).collect()) }
}

fn drift_tally(stop: &Stop, members: &Members<'_>, labels: &Labels) -> Tally {
    let seen = unpack(&stop.seen);
    let mut out = Tally::default();
    for (at, unit) in members {
        if seen.binary_search(at).is_err() {
            if let Some(options) = labels.labelled(unit) {
                out.add(options);
            }
        }
    }
    out
}

fn drift_picks<'a>(stop: &Stop, members: &Members<'a>, labels: &Labels) -> Vec<&'a Unit> {
    let seen = unpack(&stop.seen);
    let line = drift_line(stop.frontier);
    members.iter().filter(|(at, unit)| *at < line && labels.fresh(unit) && seen.binary_search(at).is_err()).map(|(_, u)| *u).collect()
}

fn skipped(members: &Members<'_>, labels: &Labels) -> i64 {
    members.iter().filter(|(_, u)| labels.current.get(&key(u)).is_some_and(Option::is_none)).count() as i64
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Relabel,
    Sample,
    Drift,
}

#[derive(Debug, Clone)]
pub struct Batch {
    pub form: String,
    pub kind: Kind,
    pub units: Vec<Unit>,
}

fn chunked(form: &str, kind: Kind, units: Vec<Unit>, out: &mut Vec<Batch>) {
    for chunk in units.chunks(BATCH) {
        out.push(Batch { form: form.to_string(), kind, units: chunk.to_vec() });
    }
}

pub fn plan(conn: &Connection, units: &[Unit], lanes: usize) -> AppResult<Vec<Batch>> {
    crate::db::atomically(conn, || {
        let seed = seed(conn)?;
        let labels = Labels::read(conn)?;
        let groups = groups(&seed, units);
        let mut out = Vec::new();
        for (form, members) in &groups {
            let stale: Vec<Unit> = members.iter().filter(|(_, u)| labels.stale(u)).map(|(_, u)| (*u).clone()).collect();
            chunked(form, Kind::Relabel, stale, &mut out);
        }
        if !out.is_empty() {
            return Ok(out);
        }
        let tallies = tallies(conn)?;
        let mut saved = state(conn)?;
        for (form, members) in &groups {
            let shape = saved.forms.entry(form.clone()).or_default();
            let tally = tallies.get(form).cloned().unwrap_or_default();
            if let Some(stop) = &shape.stop {
                if drifted(&stop.tally, &drift_tally(stop, members, &labels)) {
                    *shape = Shape::default();
                }
            }
            if let Some(stop) = &shape.stop {
                let picks: Vec<Unit> = drift_picks(stop, members, &labels).into_iter().take(lanes.max(1) * BATCH).cloned().collect();
                chunked(form, Kind::Drift, picks, &mut out);
                continue;
            }
            if tally.n >= LOCAL.style_max_sample {
                shape.stop = Some(stop_of(&tally, members, &labels));
                continue;
            }
            let sampler = Sampler::new(tally, shape.habits.clone());
            let room = members.len() as i64 - skipped(members, &labels);
            let take = sampler.wants(room, lanes);
            let picks: Vec<Unit> = members.iter().filter(|(_, u)| labels.fresh(u)).take(take).map(|(_, u)| (*u).clone()).collect();
            chunked(form, Kind::Sample, picks, &mut out);
        }
        keep(conn, &saved)?;
        Ok(out)
    })
}

pub fn checkpoint(conn: &Connection, units: &[Unit], batches: &[Batch]) -> AppResult<()> {
    crate::db::atomically(conn, || {
        let seed = seed(conn)?;
        let labels = Labels::read(conn)?;
        let groups = groups(&seed, units);
        let tallies = tallies(conn)?;
        let mut saved = state(conn)?;
        let mut sampled: BTreeMap<&str, Vec<&Batch>> = BTreeMap::new();
        for batch in batches.iter().filter(|b| b.kind == Kind::Sample) {
            sampled.entry(batch.form.as_str()).or_default().push(batch);
        }
        for (form, list) in sampled {
            let shape = saved.forms.entry(form.to_string()).or_default();
            if shape.stop.is_some() {
                continue;
            }
            let steps: Vec<Tally> = list
                .iter()
                .map(|batch| {
                    let mut step = Tally::default();
                    for unit in &batch.units {
                        if let Some(options) = labels.labelled(unit) {
                            step.add(options);
                        }
                    }
                    step
                })
                .collect();
            let after = tallies.get(form).cloned().unwrap_or_default();
            let before = steps.iter().fold(after.clone(), |left, step| left.without(step));
            let mut sampler = Sampler::new(before, shape.habits.take());
            for step in &steps {
                if sampler.check(step) {
                    break;
                }
            }
            shape.habits = sampler.habits;
            if sampler.stopped {
                if let Some(members) = groups.get(form) {
                    shape.stop = Some(stop_of(&after, members, &labels));
                }
            }
        }
        keep(conn, &saved)
    })
}

pub fn viewed(conn: &Connection) -> AppResult<bool> {
    Ok(crate::db::get_setting(conn, VIEW)?.is_some())
}

pub fn view(conn: &Connection, units: &[Unit]) -> AppResult<()> {
    let seed = seed(conn)?;
    let labels = Labels::read(conn)?;
    let saved = state(conn)?;
    let rooms: BTreeMap<String, Room> = groups(&seed, units)
        .iter()
        .map(|(form, members)| {
            let drift = saved.forms.get(form).and_then(|s| s.stop.as_ref()).map(|stop| drift_picks(stop, members, &labels).len()).unwrap_or(0);
            (form.clone(), Room { units: members.len(), drift })
        })
        .collect();
    crate::db::set_setting(conn, VIEW, &serde_json::to_string(&rooms).unwrap_or_default())
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Share {
    pub units: usize,
    pub labelled: usize,
    pub skipped: usize,
    pub needed: usize,
    pub pending: usize,
    pub sampled: bool,
}

pub fn shares(conn: &Connection) -> AppResult<BTreeMap<String, Share>> {
    let rooms: BTreeMap<String, Room> = crate::db::get_setting(conn, VIEW)?.and_then(|raw| serde_json::from_str(&raw).ok()).unwrap_or_default();
    let saved = state(conn)?;
    let tallies = tallies(conn)?;
    let mut done: HashMap<String, (usize, usize)> = HashMap::new();
    let mut stmt = conn.prepare("SELECT form, COALESCE(sum(options IS NOT NULL), 0), COALESCE(sum(options IS NULL), 0) FROM style_labels WHERE form IS NOT NULL AND schema_version = ?1 GROUP BY form")?;
    for row in stmt.query_map(params![schema::version()], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?, r.get::<_, i64>(2)?)))? {
        let (form, labelled, skipped) = row?;
        done.insert(form, (labelled as usize, skipped as usize));
    }
    Ok(rooms
        .into_iter()
        .map(|(form, room)| {
            let (labelled, skipped) = done.get(&form).copied().unwrap_or((0, 0));
            let open = room.units.saturating_sub(labelled + skipped);
            let sampled = saved.forms.get(&form).is_some_and(|s| s.stop.is_some());
            let pending = if sampled {
                room.drift.min(open)
            } else {
                let goal = (target(&tallies.get(&form).cloned().unwrap_or_default()).max(0) as usize).min(room.units.saturating_sub(skipped));
                goal.saturating_sub(labelled).min(open)
            };
            (form, Share { units: room.units, labelled, skipped, needed: labelled + pending, pending, sampled })
        })
        .collect())
}

#[cfg(test)]
mod tests;
