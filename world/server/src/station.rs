use std::f64::consts::TAU;

use chrono::{Duration, NaiveDateTime, Timelike};

use crate::calendar::light_at;
use crate::protocol::{BatteryState, StationView};
use crate::rules::calendar::CalendarRules;
use crate::rules::station::StationRules;
use crate::text::station::{state_words, ROOM_LINE, SHORT_LINE};
use crate::text::{fill, Lang};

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

pub fn battery(at: NaiveDateTime, cal: &CalendarRules, r: &StationRules) -> f64 {
    let steps = r.window_hours * 60 / r.step_minutes;
    let step_h = r.step_minutes as f64 / 60.0;
    let (low, full) = (r.battery_low * r.battery_kwh, r.battery_full * r.battery_kwh);
    let mut level = r.battery_start * r.battery_kwh;
    for k in (0..steps).rev() {
        let t = at - Duration::minutes(k * r.step_minutes);
        level = (level + (solar_kw(t, cal, r) - draw_kw(t, r)) * step_h).clamp(low, full);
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

pub fn view(at: NaiveDateTime, cal: &CalendarRules, r: &StationRules) -> StationView {
    let solar = solar_kw(at, cal, r);
    let draw = draw_kw(at, r);
    let charge = battery(at, cal, r);
    let state = if charge >= r.battery_full - 1e-9 {
        BatteryState::Full
    } else if solar - draw > r.idle_kw {
        BatteryState::Charging
    } else {
        BatteryState::Discharging
    };
    StationView {
        water: round1(water(at, r)),
        oxygen: round1(oxygen(at, r)),
        battery: round1(charge * 100.0),
        solar_kw: round1(solar),
        draw_kw: round1(draw),
        state,
    }
}

fn number(x: f64, decimals: usize, lang: Lang) -> String {
    let s = format!("{x:.decimals$}");
    match lang {
        Lang::Tr => s.replace('.', ","),
        Lang::En => s,
    }
}

pub fn line(s: &StationView, here: bool, lang: Lang) -> String {
    let water = number(s.water, 0, lang);
    let oxygen = number(s.oxygen, 1, lang);
    let battery = number(s.battery, 0, lang);
    if !here {
        return fill(lang.pick(SHORT_LINE), &[("water", &water), ("oxygen", &oxygen), ("battery", &battery)]);
    }
    fill(
        lang.pick(ROOM_LINE),
        &[
            ("water", &water),
            ("oxygen", &oxygen),
            ("battery", &battery),
            ("state", lang.pick(state_words(s.state))),
            ("solar", &number(s.solar_kw, 1, lang)),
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

    fn at(m: u32, d: u32, h: u32, min: u32) -> NaiveDateTime {
        NaiveDate::from_ymd_opt(2026, m, d).unwrap().and_hms_opt(h, min, 0).unwrap()
    }

    #[test]
    fn the_solar_input_follows_daylight_and_is_nothing_at_night() {
        for m in 1..=12 {
            let noon = view(at(m, 15, 12, 30), &CALENDAR, &STATION);
            let night = view(at(m, 15, 1, 30), &CALENDAR, &STATION);
            assert!(noon.solar_kw > 0.9 * STATION.solar_peak_kw, "{m}: {}", noon.solar_kw);
            assert!(night.solar_kw < 0.1, "{m}: {}", night.solar_kw);
        }
    }

    #[test]
    fn every_value_stays_in_a_calm_believable_band_through_a_whole_year() {
        let mut t = at(1, 1, 0, 0);
        let end = at(12, 31, 23, 0);
        while t < end {
            let v = view(t, &CALENDAR, &STATION);
            assert!((80.0..=95.0).contains(&v.water), "{t}: water {}", v.water);
            assert!((20.8..=21.0).contains(&v.oxygen), "{t}: oxygen {}", v.oxygen);
            assert!(
                (STATION.battery_low * 100.0..=STATION.battery_full * 100.0).contains(&v.battery),
                "{t}: battery {}",
                v.battery
            );
            assert!((3.5..=7.0).contains(&v.draw_kw), "{t}: draw {}", v.draw_kw);
            t += Duration::minutes(97);
        }
    }

    #[test]
    fn the_battery_charges_through_the_day_and_runs_down_through_the_night() {
        for m in [3, 6, 9, 12] {
            let dawn = battery(at(m, 15, 6, 0), &CALENDAR, &STATION);
            let afternoon = battery(at(m, 15, 16, 0), &CALENDAR, &STATION);
            let midnight = battery(at(m, 15, 23, 30), &CALENDAR, &STATION);
            assert!(afternoon > dawn + 0.1, "{m}: dawn {dawn}, afternoon {afternoon}");
            assert!(midnight < afternoon, "{m}: afternoon {afternoon}, midnight {midnight}");
            assert_ne!(view(at(m, 15, 12, 0), &CALENDAR, &STATION).state, BatteryState::Discharging, "{m}");
            assert_eq!(view(at(m, 15, 2, 0), &CALENDAR, &STATION).state, BatteryState::Discharging, "{m}");
        }
    }

    #[test]
    fn the_values_change_smoothly_minute_to_minute() {
        let mut last = view(at(7, 1, 0, 0), &CALENDAR, &STATION);
        for k in 1..(48 * 60) {
            let v = view(at(7, 1, 0, 0) + Duration::minutes(k), &CALENDAR, &STATION);
            assert!((v.battery - last.battery).abs() <= 0.25, "{k}: battery {} -> {}", last.battery, v.battery);
            assert!((v.solar_kw - last.solar_kw).abs() <= 0.35, "{k}: solar {} -> {}", last.solar_kw, v.solar_kw);
            assert!((v.water - last.water).abs() <= 0.15, "{k}: water {} -> {}", last.water, v.water);
            last = v;
        }
    }

    #[test]
    fn the_lines_give_the_numbers_plainly_in_both_languages() {
        let s = StationView {
            water: 86.6,
            oxygen: 20.9,
            battery: 74.2,
            solar_kw: 9.84,
            draw_kw: 5.6,
            state: BatteryState::Charging,
        };
        assert_eq!(
            line(&s, true, Lang::Tr),
            "Göstergeler: su tankları %87, oksijen %20,9, akü bankası %74 (şarj oluyor); güneş panelleri 9,8 kW veriyor, istasyon 5,6 kW çekiyor."
        );
        assert_eq!(
            line(&s, true, Lang::En),
            "The gauges: water tanks 87%, oxygen 20.9%, battery bank 74% (charging); the solar panels give 9.8 kW and the station draws 5.6 kW."
        );
        assert_eq!(line(&s, false, Lang::Tr), "İstasyon: su %87, oksijen %20,9, akü %74.");
        assert_eq!(line(&s, false, Lang::En), "The station: water 87%, oxygen 20.9%, battery 74%.");
    }
}
