use std::f64::consts::TAU;

use chrono::{Duration, NaiveDateTime, Timelike};

use crate::calendar::light_at;
use crate::protocol::{BatteryState, StationView};
use crate::rules::calendar::CalendarRules;
use crate::rules::station::StationRules;
use crate::text::station::{normal_words, off_words, state_words, ALL_NORMAL, ROOM_LINE, SHORT_LINE};
use crate::text::{fill, Lang};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Upkeep {
    pub scrubber: Option<[i64; 3]>,
    pub tanks: Option<[i64; 3]>,
    pub power: Option<[i64; 3]>,
}

impl Upkeep {
    pub fn of(states: &crate::chores::States, r: &StationRules) -> Upkeep {
        let stages = |id: &str| {
            let n = crate::chores::index(id)?;
            crate::chores::stages(&crate::rules::chores::CHORES[n], &states[n])
        };
        Upkeep {
            scrubber: stages(r.scrubber_chore),
            tanks: stages(r.tank_chore),
            power: stages(r.power_chore),
        }
    }
}

fn stage(stages: Option<[i64; 3]>, at_ms: i64) -> usize {
    stages.map_or(0, |s| usize::from(crate::chores::stage_at(&s, at_ms)))
}

fn hours(at: NaiveDateTime) -> f64 {
    f64::from(at.hour()) + f64::from(at.minute()) / 60.0 + f64::from(at.second()) / 3600.0
}

fn minutes(at: NaiveDateTime) -> f64 {
    at.and_utc().timestamp() as f64 / 60.0
}

fn bump(h: f64, centre: f64, width: f64) -> f64 {
    let d = (h - centre + 12.0).rem_euclid(24.0) - 12.0;
    (-(d / width).powi(2)).exp()
}

fn round1(x: f64) -> f64 {
    (x * 10.0).round() / 10.0
}

pub fn solar_kw(at: NaiveDateTime, cal: &CalendarRules, r: &StationRules) -> f64 {
    r.solar_peak_kw * light_at(at, cal).0
}

pub fn draw_kw(at: NaiveDateTime, r: &StationRules) -> f64 {
    let h = hours(at);
    r.base_draw_kw
        + r.evening_draw_kw * bump(h, r.evening_hour, r.evening_hours)
        + r.morning_draw_kw * bump(h, r.morning_hour, r.morning_hours)
        + r.cycle_draw_kw * (TAU * minutes(at) / r.cycle_minutes).sin()
}

pub fn solar_share(power: Option<[i64; 3]>, at_ms: i64, r: &StationRules) -> f64 {
    1.0 - r.solar_loss[stage(power, at_ms)]
}

pub fn battery(at: NaiveDateTime, at_ms: i64, power: Option<[i64; 3]>, cal: &CalendarRules, r: &StationRules) -> f64 {
    let steps = r.window_hours * 60 / r.step_minutes;
    let step_h = r.step_minutes as f64 / 60.0;
    let step_ms = r.step_minutes * 60_000;
    let (low, full) = (r.battery_low * r.battery_kwh, r.battery_full * r.battery_kwh);
    let mut level = r.battery_start * r.battery_kwh;
    for k in (0..steps).rev() {
        let t = at - Duration::minutes(k * r.step_minutes);
        let solar = solar_kw(t, cal, r) * solar_share(power, at_ms - k * step_ms, r);
        level = (level + (solar - draw_kw(t, r)) * step_h).clamp(low, full);
    }
    level / r.battery_kwh
}

pub fn water(at: NaiveDateTime, r: &StationRules) -> f64 {
    let days = minutes(at) / (24.0 * 60.0);
    r.water_mid - r.water_swing * (TAU * (hours(at) - r.water_low_hour) / 24.0).cos() + r.water_drift * (TAU * days / r.water_drift_days).sin()
}

pub fn oxygen(at: NaiveDateTime, r: &StationRules) -> f64 {
    r.oxygen_mid + r.oxygen_swing * (TAU * minutes(at) / r.cycle_minutes).sin()
}

pub fn view(at: NaiveDateTime, at_ms: i64, upkeep: &Upkeep, cal: &CalendarRules, r: &StationRules) -> StationView {
    let normal_solar = solar_kw(at, cal, r);
    let solar = normal_solar * solar_share(upkeep.power, at_ms, r);
    let draw = draw_kw(at, r);
    let charge = battery(at, at_ms, upkeep.power, cal, r);
    let normal_charge = battery(at, at_ms, None, cal, r);
    let state = if charge >= r.battery_full - 1e-9 {
        BatteryState::Full
    } else if solar - draw > r.idle_kw {
        BatteryState::Charging
    } else {
        BatteryState::Discharging
    };
    let (normal_water, normal_oxygen) = (water(at, r), oxygen(at, r));
    StationView {
        water: round1(normal_water - r.water_loss[stage(upkeep.tanks, at_ms)]),
        oxygen: round1(normal_oxygen - r.oxygen_loss[stage(upkeep.scrubber, at_ms)]),
        battery: round1(charge * 100.0),
        solar_kw: round1(solar),
        draw_kw: round1(draw),
        state,
        water_normal: round1(normal_water),
        oxygen_normal: round1(normal_oxygen),
        battery_normal: round1(normal_charge * 100.0),
        solar_normal_kw: round1(normal_solar),
    }
}

pub fn kept_at(states: &crate::chores::States, now_ms: i64, offset_ms: i64) -> StationView {
    let local = chrono::DateTime::from_timestamp_millis(now_ms + offset_ms).unwrap_or_default().naive_utc();
    let r = &crate::rules::station::STATION;
    view(local, now_ms, &Upkeep::of(states, r), &crate::rules::calendar::CALENDAR, r)
}

fn number(x: f64, decimals: usize, lang: Lang) -> String {
    let s = format!("{x:.decimals$}");
    match lang {
        Lang::Tr => s.replace('.', ","),
        Lang::En => s,
    }
}

fn percent(x: f64, lang: Lang) -> String {
    let n = number(x, 0, lang);
    match lang {
        Lang::Tr => format!("%{n}"),
        Lang::En => format!("{n}%"),
    }
}

struct Reading {
    name: (&'static str, &'static str),
    value: String,
    normal: String,
    below: Option<String>,
}

fn readings(s: &StationView, lang: Lang) -> [Reading; 4] {
    let points = |value: f64, normal: f64| {
        let gap = normal.round() - value.round();
        let words = if gap == 1.0 {
            crate::text::station::POINT_BELOW
        } else {
            crate::text::station::POINTS_BELOW
        };
        (gap >= 1.0).then(|| fill(lang.pick(words), &[("n", &number(gap, 0, lang))]))
    };
    let kw = |x: f64| format!("{} kW", number(x, 1, lang));
    let kw_gap = s.solar_normal_kw - s.solar_kw;
    [
        Reading {
            name: crate::text::station::WATER,
            value: percent(s.water, lang),
            normal: percent(s.water_normal, lang),
            below: points(s.water, s.water_normal),
        },
        Reading {
            name: crate::text::station::OXYGEN,
            value: percent(s.oxygen, lang),
            normal: percent(s.oxygen_normal, lang),
            below: points(s.oxygen, s.oxygen_normal),
        },
        Reading {
            name: crate::text::station::BATTERY,
            value: percent(s.battery, lang),
            normal: percent(s.battery_normal, lang),
            below: points(s.battery, s.battery_normal),
        },
        Reading {
            name: crate::text::station::SOLAR,
            value: kw(s.solar_kw),
            normal: kw(s.solar_normal_kw),
            below: (kw_gap >= 0.05).then(|| fill(lang.pick(crate::text::station::KW_BELOW), &[("n", &number(kw_gap, 1, lang))])),
        },
    ]
}

fn reference(r: &Reading, lang: Lang) -> String {
    match &r.below {
        None => fill(lang.pick(normal_words()), &[("normal", &r.normal)]),
        Some(below) => fill(lang.pick(off_words()), &[("normal", &r.normal), ("below", below)]),
    }
}

pub fn line(s: &StationView, here: bool, lang: Lang) -> String {
    let all = readings(s, lang);
    if !here {
        let off: Vec<String> = all
            .iter()
            .filter(|r| r.below.is_some())
            .map(|r| format!("{} {} ({})", lang.pick(r.name), r.value, reference(r, lang)))
            .collect();
        let list = if off.is_empty() { lang.pick(ALL_NORMAL).to_string() } else { off.join(", ") };
        return fill(lang.pick(SHORT_LINE), &[("list", &list)]);
    }
    let [w, o, b, p] = &all;
    fill(
        lang.pick(ROOM_LINE),
        &[
            ("water", &w.value),
            ("water_ref", &reference(w, lang)),
            ("oxygen", &o.value),
            ("oxygen_ref", &reference(o, lang)),
            ("battery", &b.value),
            ("battery_ref", &reference(b, lang)),
            ("state", lang.pick(state_words(s.state))),
            ("solar", &p.value),
            ("solar_ref", &reference(p, lang)),
            ("draw", &number(s.draw_kw, 1, lang)),
        ],
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::rules::calendar::CALENDAR;
    use crate::rules::station::STATION;
    use chrono::NaiveDate;

    const H: i64 = 3_600_000;
    const D: i64 = 24 * H;

    fn at(m: u32, d: u32, h: u32, min: u32) -> NaiveDateTime {
        NaiveDate::from_ymd_opt(2026, m, d).unwrap().and_hms_opt(h, min, 0).unwrap()
    }

    fn ms(t: NaiveDateTime) -> i64 {
        t.and_utc().timestamp_millis()
    }

    fn calm(t: NaiveDateTime) -> StationView {
        view(t, ms(t), &Upkeep::default(), &CALENDAR, &STATION)
    }

    fn kept(states: &crate::chores::States, t: NaiveDateTime) -> StationView {
        view(t, ms(t), &Upkeep::of(states, &STATION), &CALENDAR, &STATION)
    }

    fn done_at(states: &mut crate::chores::States, id: &str, when: i64) {
        states[crate::chores::index(id).unwrap()].done_at = when;
    }

    fn stages_of(id: &str, states: &crate::chores::States) -> [i64; 3] {
        let n = crate::chores::index(id).unwrap();
        crate::chores::stages(&crate::rules::chores::CHORES[n], &states[n]).unwrap()
    }

    #[test]
    fn the_solar_input_follows_daylight_and_is_nothing_at_night() {
        for m in 1..=12 {
            let noon = calm(at(m, 15, 12, 30));
            let night = calm(at(m, 15, 1, 30));
            assert!(noon.solar_kw > 0.9 * STATION.solar_peak_kw, "{m}: {}", noon.solar_kw);
            assert!(night.solar_kw < 0.1, "{m}: {}", night.solar_kw);
        }
    }

    #[test]
    fn every_value_stays_in_a_calm_believable_band_through_a_whole_year() {
        let mut t = at(1, 1, 0, 0);
        let end = at(12, 31, 23, 0);
        while t < end {
            let v = calm(t);
            assert!((80.0..=95.0).contains(&v.water), "{t}: water {}", v.water);
            assert!((95.5..=96.5).contains(&v.oxygen), "{t}: oxygen {}", v.oxygen);
            assert!(
                (STATION.battery_low * 100.0..=STATION.battery_full * 100.0).contains(&v.battery),
                "{t}: battery {}",
                v.battery
            );
            assert!((3.5..=7.0).contains(&v.draw_kw), "{t}: draw {}", v.draw_kw);
            assert_eq!(
                (v.water, v.oxygen, v.battery, v.solar_kw),
                (v.water_normal, v.oxygen_normal, v.battery_normal, v.solar_normal_kw)
            );
            t += Duration::minutes(97);
        }
    }

    #[test]
    fn the_battery_charges_through_the_day_and_runs_down_through_the_night() {
        for m in [3, 6, 9, 12] {
            let charge = |t: NaiveDateTime| battery(t, ms(t), None, &CALENDAR, &STATION);
            let dawn = charge(at(m, 15, 6, 0));
            let afternoon = charge(at(m, 15, 16, 0));
            let midnight = charge(at(m, 15, 23, 30));
            assert!(afternoon > dawn + 0.1, "{m}: dawn {dawn}, afternoon {afternoon}");
            assert!(midnight < afternoon, "{m}: afternoon {afternoon}, midnight {midnight}");
            assert_ne!(calm(at(m, 15, 12, 0)).state, BatteryState::Discharging, "{m}");
            assert_eq!(calm(at(m, 15, 2, 0)).state, BatteryState::Discharging, "{m}");
        }
    }

    #[test]
    fn the_values_change_smoothly_minute_to_minute() {
        let mut last = calm(at(7, 1, 0, 0));
        for k in 1..(48 * 60) {
            let v = calm(at(7, 1, 0, 0) + Duration::minutes(k));
            assert!((v.battery - last.battery).abs() <= 0.25, "{k}: battery {} -> {}", last.battery, v.battery);
            assert!((v.solar_kw - last.solar_kw).abs() <= 0.35, "{k}: solar {} -> {}", last.solar_kw, v.solar_kw);
            assert!((v.water - last.water).abs() <= 0.15, "{k}: water {} -> {}", last.water, v.water);
            last = v;
        }
    }

    #[test]
    fn each_overdue_stage_lowers_its_own_reading_by_the_stated_amount_and_doing_the_chore_restores_it() {
        let start = at(6, 10, 0, 0);
        let born = ms(start);
        let mut states = crate::chores::fresh(born);
        for id in crate::rules::chores::PLANT_CHORES {
            done_at(&mut states, id, born);
        }
        for (id, loss) in [(STATION.scrubber_chore, STATION.oxygen_loss), (STATION.tank_chore, STATION.water_loss)] {
            let st = stages_of(id, &states);
            for (k, edge) in [born, st[0], st[1], st[2]].into_iter().enumerate() {
                let t = start + Duration::milliseconds(edge - born + 30 * 60_000);
                let v = kept(&states, t);
                let (value, normal) = if id == STATION.scrubber_chore {
                    (v.oxygen, v.oxygen_normal)
                } else {
                    (v.water, v.water_normal)
                };
                assert!(((normal - value) - loss[k]).abs() < 0.11, "{id} stage {k}: {value} against {normal}");
                assert!(normal - value <= 5.0 + 1e-9, "{id}: never more than five points");
            }
        }
        let late = start + Duration::milliseconds(stages_of(STATION.power_chore, &states)[2] - born) + Duration::hours(14);
        let slow = kept(&states, late);
        assert!((slow.solar_kw - slow.solar_normal_kw * (1.0 - STATION.solar_loss[3])).abs() < 0.11, "{slow:?}");
        assert!(slow.battery <= slow.battery_normal, "{slow:?}");
        let mut after = states;
        for id in crate::rules::chores::PLANT_CHORES {
            done_at(&mut after, id, ms(late));
        }
        let back = kept(&after, late);
        assert_eq!(
            (back.water, back.oxygen, back.battery, back.solar_kw),
            (back.water_normal, back.oxygen_normal, back.battery_normal, back.solar_normal_kw),
            "the engram's or a robot's work brings every reading back"
        );
    }

    #[test]
    fn a_neglected_panel_slows_the_charging_a_little_and_never_drains_the_battery_to_danger() {
        let start = at(3, 1, 0, 0);
        let mut states = crate::chores::fresh(ms(start));
        done_at(&mut states, STATION.power_chore, ms(start) - 6 * D);
        let mut t = start;
        let mut lower = false;
        while t < start + Duration::days(5) {
            let v = kept(&states, t);
            assert!(v.battery >= STATION.battery_low * 100.0 - 1e-9, "{t}: {v:?}");
            assert!(v.battery <= v.battery_normal + 1e-9, "{t}: {v:?}");
            lower |= v.battery < v.battery_normal - 1.0;
            t += Duration::minutes(53);
        }
        assert!(lower, "the battery charges a little slower");
    }

    #[test]
    fn the_readings_keep_their_place_while_the_world_is_closed() {
        let start = at(9, 2, 8, 0);
        let mut states = crate::chores::fresh(ms(start));
        for id in crate::rules::chores::PLANT_CHORES {
            done_at(&mut states, id, ms(start) - 2 * D - 7 * H);
        }
        let closed = 3 * D + 5 * H;
        let shifted = states.map(|s| s.shifted(closed));
        let before = kept(&states, start);
        let after = kept(&shifted, start + Duration::milliseconds(closed));
        assert_eq!(before.oxygen_normal - before.oxygen, after.oxygen_normal - after.oxygen);
        assert_eq!(before.water_normal - before.water, after.water_normal - after.water);
        assert!(before.oxygen < before.oxygen_normal, "{before:?}");
        assert_eq!(
            Upkeep::of(&states, &STATION).power.map(|s| s.map(|x| x + closed)),
            Upkeep::of(&shifted, &STATION).power
        );
    }

    fn sample() -> StationView {
        StationView {
            water: 86.6,
            oxygen: 93.1,
            battery: 74.2,
            solar_kw: 9.84,
            draw_kw: 5.6,
            state: BatteryState::Charging,
            water_normal: 86.6,
            oxygen_normal: 96.1,
            battery_normal: 74.2,
            solar_normal_kw: 9.84,
        }
    }

    #[test]
    fn the_lines_give_each_reading_with_its_normal_plainly_in_both_languages() {
        let s = sample();
        assert_eq!(
            line(&s, true, Lang::Tr),
            "Göstergeler: su tankları %87 (normalde %87), oksijen %93 (normalde %96, 3 puan altında), akü bankası %74 (normalde %74; şarj oluyor); güneş panelleri 9,8 kW veriyor (normalde 9,8 kW), ev 5,6 kW çekiyor."
        );
        assert_eq!(
            line(&s, true, Lang::En),
            "The gauges: water tanks 87% (normally 87%), oxygen 93% (normally 96%, 3 points below), battery bank 74% (normally 74%; charging); the solar panels give 9.8 kW (normally 9.8 kW) and the house draws 5.6 kW."
        );
        assert_eq!(line(&s, false, Lang::Tr), "Yaşam destek: oksijen %93 (normalde %96, 3 puan altında).");
        assert_eq!(line(&s, false, Lang::En), "Life support: oxygen 93% (normally 96%, 3 points below).");
        let calm = StationView { oxygen: 96.1, ..s };
        assert_eq!(line(&calm, false, Lang::Tr), "Yaşam destek: hepsi normalde.");
        assert_eq!(line(&calm, false, Lang::En), "Life support: all normal.");
        let slow = StationView {
            water: 85.6,
            solar_kw: 7.4,
            battery: 71.0,
            ..calm
        };
        assert_eq!(
            line(&slow, false, Lang::En),
            "Life support: water 86% (normally 87%, 1 point below), battery 71% (normally 74%, 3 points below), solar input 7.4 kW (normally 9.8 kW, 2.4 kW below)."
        );
    }
}
