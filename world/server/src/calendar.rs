use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::Duration;

use chrono::{DateTime, Datelike, Months, NaiveDate, NaiveDateTime, Offset, Timelike, Utc};
use chrono_tz::Tz;

use crate::app::App;
use crate::db::now_ms;
use crate::protocol::{CalendarView, DayPart, Season, SeasonMix, ServerEvent};
use crate::rules::calendar::{CalendarRules, CALENDAR, LOCAL_ZONE, MINUTE_MS};
use crate::text::calendar::{calendar_words, part_name, season_name, CalendarWords, MONTHS, WEEKDAYS};
use crate::text::{fill, Lang};

pub const SEASONS: [Season; 4] = [Season::Winter, Season::Spring, Season::Summer, Season::Autumn];
pub const PARTS: [DayPart; 4] = [DayPart::Morning, DayPart::Noon, DayPart::Evening, DayPart::Night];

pub struct Local {
    pub at: NaiveDateTime,
    pub zone: String,
    pub offset_minutes: i32,
}

pub fn localize(now_ms: i64, zone: Option<Tz>) -> Local {
    let utc = DateTime::<Utc>::from_timestamp_millis(now_ms).unwrap_or_default();
    match zone {
        Some(z) => {
            let d = utc.with_timezone(&z);
            Local {
                at: d.naive_local(),
                zone: z.name().to_string(),
                offset_minutes: d.offset().fix().local_minus_utc() / 60,
            }
        }
        None => {
            let d = utc.with_timezone(&chrono::Local);
            Local {
                at: d.naive_local(),
                zone: LOCAL_ZONE.to_string(),
                offset_minutes: d.offset().fix().local_minus_utc() / 60,
            }
        }
    }
}

fn smooth(x: f64) -> f64 {
    let t = x.clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

fn hours_of(at: NaiveDateTime) -> f64 {
    f64::from(at.hour()) + f64::from(at.minute()) / 60.0 + f64::from(at.second()) / 3600.0
}

fn days_between(a: NaiveDateTime, b: NaiveDateTime) -> f64 {
    (b - a).num_milliseconds() as f64 / 86_400_000.0
}

pub fn season_index(month: u32, rules: &CalendarRules) -> usize {
    (0..SEASONS.len()).find(|&i| (month + 12 - rules.season_start_months[i]) % 12 < 3).unwrap_or(0)
}

pub fn season_of(month: u32, rules: &CalendarRules) -> Season {
    SEASONS[season_index(month, rules)]
}

pub fn season_start(day: NaiveDate, rules: &CalendarRules) -> NaiveDate {
    let month = rules.season_start_months[season_index(day.month(), rules)];
    let year = if month > day.month() { day.year() - 1 } else { day.year() };
    NaiveDate::from_ymd_opt(year, month, 1).unwrap_or(day)
}

fn set(mix: &mut SeasonMix, season: Season, weight: f64) {
    match season {
        Season::Winter => mix.winter = weight,
        Season::Spring => mix.spring = weight,
        Season::Summer => mix.summer = weight,
        Season::Autumn => mix.autumn = weight,
    }
}

pub fn weight(mix: &SeasonMix, season: Season) -> f64 {
    match season {
        Season::Winter => mix.winter,
        Season::Spring => mix.spring,
        Season::Summer => mix.summer,
        Season::Autumn => mix.autumn,
    }
}

pub fn mix_at(at: NaiveDateTime, rules: &CalendarRules) -> SeasonMix {
    let i = season_index(at.month(), rules);
    let start = season_start(at.date(), rules);
    let end = start.checked_add_months(Months::new(3)).unwrap_or(start);
    let midnight = |d: NaiveDate| d.and_hms_opt(0, 0, 0).unwrap_or(at);
    let t = days_between(midnight(start), at);
    let left = days_between(at, midnight(end));
    let mut mix = SeasonMix::default();
    let w = rules.blend_days;
    if t < w {
        let a = smooth(0.5 + 0.5 * t / w);
        set(&mut mix, SEASONS[i], a);
        set(&mut mix, SEASONS[(i + 3) % 4], 1.0 - a);
    } else if left < w {
        let a = smooth(0.5 + 0.5 * left / w);
        set(&mut mix, SEASONS[i], a);
        set(&mut mix, SEASONS[(i + 1) % 4], 1.0 - a);
    } else {
        set(&mut mix, SEASONS[i], 1.0);
    }
    mix
}

pub fn sun_hours(at: NaiveDateTime, rules: &CalendarRules) -> (f64, f64) {
    let day = f64::from(at.ordinal0()) + hours_of(at) / 24.0;
    let swing = (std::f64::consts::TAU * (day - rules.longest_day_ordinal) / rules.year_days).cos();
    let half = rules.half_day_hours + rules.half_day_swing_hours * swing;
    (rules.solar_noon_hours - half, rules.solar_noon_hours + half)
}

pub fn light_at(at: NaiveDateTime, rules: &CalendarRules) -> (f64, f64) {
    let h = hours_of(at);
    let (rise, set) = sun_hours(at, rules);
    let tw = rules.twilight_hours;
    let daylight = smooth((h - (rise - tw)) / (2.0 * tw)) * smooth((set + tw - h) / (2.0 * tw));
    let bump = |c: f64| (-((h - c) / rules.dusk_hours).powi(2)).exp();
    (daylight, (bump(rise) + bump(set)).min(1.0))
}

pub fn part_of(hour: u32, rules: &CalendarRules) -> DayPart {
    (0..PARTS.len())
        .rev()
        .find(|&i| hour >= rules.part_start_hours[i])
        .map(|i| PARTS[i])
        .unwrap_or(DayPart::Night)
}

pub fn calendar_in(local: Local, rules: &CalendarRules) -> CalendarView {
    calendar_kept(local, rules, &crate::station::Upkeep::default())
}

pub fn calendar_kept(local: Local, rules: &CalendarRules, upkeep: &crate::station::Upkeep) -> CalendarView {
    let at = local.at;
    let at_ms = (at - chrono::Duration::minutes(i64::from(local.offset_minutes))).and_utc().timestamp_millis();
    let (daylight, dusk) = light_at(at, rules);
    CalendarView {
        date: at.format("%Y-%m-%d").to_string(),
        time: at.format("%H:%M").to_string(),
        weekday: at.weekday().number_from_monday() as u8,
        zone: local.zone,
        offset_minutes: local.offset_minutes,
        season: season_of(at.month(), rules),
        part: part_of(at.hour(), rules),
        mix: mix_at(at, rules),
        daylight,
        dusk,
        day_fraction: hours_of(at) / 24.0,
        station: crate::station::view(at, at_ms, upkeep, rules, &crate::rules::station::STATION),
    }
}

pub fn calendar_at(now_ms: i64, zone: Option<Tz>) -> CalendarView {
    calendar_in(localize(now_ms, zone), &CALENDAR)
}

pub fn calendar_with(now_ms: i64, zone: Option<Tz>, chores: &crate::chores::States) -> CalendarView {
    let upkeep = crate::station::Upkeep::of(chores, &crate::rules::station::STATION);
    calendar_kept(localize(now_ms, zone), &CALENDAR, &upkeep)
}

fn words(view: &CalendarView, lang: Lang, which: CalendarWords) -> String {
    let mut parts = view.date.split('-').map(|p| p.parse::<usize>().unwrap_or(1));
    let (year, month, day) = (parts.next().unwrap_or(1), parts.next().unwrap_or(1), parts.next().unwrap_or(1));
    fill(
        lang.pick(calendar_words(which)),
        &[
            ("day", &day.to_string()),
            ("month", lang.pick(MONTHS[month.clamp(1, 12) - 1])),
            ("year", &year.to_string()),
            ("weekday", lang.pick(WEEKDAYS[usize::from(view.weekday.clamp(1, 7)) - 1])),
            ("time", &view.time),
            ("season", lang.pick(season_name(view.season))),
            ("part", lang.pick(part_name(view.part))),
        ],
    )
}

pub fn fact_line(view: &CalendarView, lang: Lang) -> String {
    words(view, lang, CalendarWords::Fact)
}

pub fn now_words(view: &CalendarView, lang: Lang) -> String {
    words(view, lang, CalendarWords::Now)
}

pub fn long_words(ms: i64, zone: Option<Tz>, lang: Lang) -> String {
    words(&calendar_at(ms, zone), lang, CalendarWords::Long)
}

impl App {
    pub fn calendar_now(&self) -> i64 {
        now_ms() + self.clock_skew.load(Ordering::SeqCst)
    }

    pub fn zone_of(&self, world: i64) -> Option<Tz> {
        crate::continuity::time_zone(&self.db(), world).ok().flatten()
    }

    pub fn calendar_of(&self, world: i64) -> CalendarView {
        let chores = crate::chores::load(&self.db(), world).unwrap_or_else(|_| crate::chores::fresh(0));
        self.calendar_from(world, &chores)
    }

    pub fn calendar_from(&self, world: i64, chores: &crate::chores::States) -> CalendarView {
        calendar_with(self.calendar_now(), self.zone_of(world), chores)
    }

    pub fn emit_calendar(&self, world: i64) {
        self.emit(world, ServerEvent::Calendar(self.calendar_of(world)));
    }

    pub fn emit_calendars(&self) {
        for world in self.watched_worlds() {
            self.emit_calendar(world);
        }
    }
}

pub fn until_next_minute(now: i64) -> i64 {
    MINUTE_MS - now.rem_euclid(MINUTE_MS) + CALENDAR.tick_slack_ms
}

pub fn clock(app: Arc<App>) {
    crate::app::spawn_off(async move {
        let _looping = app.looping();
        loop {
            let wait = until_next_minute(app.calendar_now());
            if !app.rest_for(Duration::from_millis(u64::try_from(wait).unwrap_or(0))).await {
                break;
            }
            app.emit_calendars();
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    fn at(zone: Tz, y: i32, m: u32, d: u32, h: u32, min: u32) -> i64 {
        zone.with_ymd_and_hms(y, m, d, h, min, 0).single().unwrap().timestamp_millis()
    }

    fn view(zone: &str, y: i32, m: u32, d: u32, h: u32, min: u32) -> CalendarView {
        let z: Tz = zone.parse().unwrap();
        calendar_at(at(z, y, m, d, h, min), Some(z))
    }

    fn total(mix: &SeasonMix) -> f64 {
        mix.winter + mix.spring + mix.summer + mix.autumn
    }

    const IST: &str = "Europe/Istanbul";

    #[test]
    fn the_seasons_are_meteorological_and_northern_and_flip_on_the_first_of_the_month() {
        let cases = [
            ((2026, 2, 28, 23, 59), Season::Winter),
            ((2026, 3, 1, 0, 0), Season::Spring),
            ((2026, 5, 31, 23, 59), Season::Spring),
            ((2026, 6, 1, 0, 0), Season::Summer),
            ((2026, 8, 31, 23, 59), Season::Summer),
            ((2026, 9, 1, 0, 0), Season::Autumn),
            ((2026, 11, 30, 23, 59), Season::Autumn),
            ((2026, 12, 1, 0, 0), Season::Winter),
            ((2027, 1, 1, 0, 0), Season::Winter),
            ((2028, 2, 29, 12, 0), Season::Winter),
            ((2028, 3, 1, 0, 0), Season::Spring),
        ];
        for ((y, m, d, h, min), want) in cases {
            assert_eq!(view(IST, y, m, d, h, min).season, want, "{y}-{m}-{d} {h}:{min}");
        }
    }

    #[test]
    fn the_season_mix_is_even_on_each_boundary_whole_inside_the_season_and_always_sums_to_one() {
        for (y, m) in [(2026, 3), (2026, 6), (2026, 9), (2026, 12), (2028, 3)] {
            let v = view(IST, y, m, 1, 0, 0);
            let here = weight(&v.mix, v.season);
            assert!((here - 0.5).abs() < 1e-9, "{y}-{m}: {:?}", v.mix);
            assert!((total(&v.mix) - 1.0).abs() < 1e-9);
        }
        let mid = view(IST, 2026, 7, 15, 12, 0);
        assert_eq!(
            mid.mix,
            SeasonMix {
                summer: 1.0,
                ..SeasonMix::default()
            }
        );
    }

    #[test]
    fn the_season_mix_moves_by_less_than_a_small_step_from_one_minute_to_the_next_across_a_whole_year() {
        let z: Tz = IST.parse().unwrap();
        let start = at(z, 2027, 11, 1, 0, 0);
        let end = at(z, 2028, 11, 1, 0, 0);
        let step = 60_000;
        let mut last = calendar_at(start, Some(z));
        let mut worst = 0.0_f64;
        let mut t = start + step;
        while t <= end {
            let now = calendar_at(t, Some(z));
            for s in SEASONS {
                worst = worst.max((weight(&now.mix, s) - weight(&last.mix, s)).abs());
            }
            assert!((total(&now.mix) - 1.0).abs() < 1e-9, "{}", now.date);
            last = now;
            t += step;
        }
        assert!(worst < 0.002, "{worst}");
    }

    #[test]
    fn daylight_and_dusk_change_smoothly_through_a_day_and_wrap_at_midnight_without_a_jump() {
        for (m, d) in [(1, 15), (3, 1), (6, 21), (10, 31), (12, 21)] {
            let z: Tz = IST.parse().unwrap();
            let start = at(z, 2026, m, d, 0, 0);
            let mut last = calendar_at(start - 60_000, Some(z));
            for k in 0..=1440 {
                let now = calendar_at(start + k * 60_000, Some(z));
                assert!((now.daylight - last.daylight).abs() < 0.03, "{m}-{d} {}", now.time);
                assert!((now.dusk - last.dusk).abs() < 0.03, "{m}-{d} {}", now.time);
                assert!((0.0..=1.0).contains(&now.daylight) && (0.0..=1.0).contains(&now.dusk));
                last = now;
            }
        }
    }

    #[test]
    fn noon_is_day_and_midnight_is_night_and_winter_evenings_come_earlier_than_summer_ones() {
        assert!(view(IST, 2026, 7, 15, 13, 0).daylight > 0.99);
        assert!(view(IST, 2026, 1, 15, 13, 0).daylight > 0.99);
        assert!(view(IST, 2026, 7, 15, 0, 30).daylight < 0.01);
        assert!(view(IST, 2026, 1, 15, 18, 30).daylight < 0.05);
        assert!(view(IST, 2026, 7, 15, 18, 30).daylight > 0.95);
        assert!(view(IST, 2026, 7, 15, 20, 0).dusk > 0.5);
    }

    #[test]
    fn the_parts_of_the_day_follow_the_clock() {
        for (h, want) in [
            (0, DayPart::Night),
            (4, DayPart::Night),
            (5, DayPart::Morning),
            (10, DayPart::Morning),
            (11, DayPart::Noon),
            (16, DayPart::Noon),
            (17, DayPart::Evening),
            (20, DayPart::Evening),
            (21, DayPart::Night),
            (23, DayPart::Night),
        ] {
            assert_eq!(part_of(h, &CALENDAR), want, "{h}");
        }
    }

    #[test]
    fn the_same_instant_is_read_in_each_worlds_own_zone_across_daylight_saving() {
        let instant = Utc.with_ymd_and_hms(2026, 11, 30, 22, 30, 0).single().unwrap().timestamp_millis();
        let ist = calendar_at(instant, Some("Europe/Istanbul".parse().unwrap()));
        let ny = calendar_at(instant, Some("America/New_York".parse().unwrap()));
        let akl = calendar_at(instant, Some("Pacific/Auckland".parse().unwrap()));
        assert_eq!(
            (ist.date.as_str(), ist.time.as_str(), ist.season, ist.offset_minutes),
            ("2026-12-01", "01:30", Season::Winter, 180)
        );
        assert_eq!(
            (ny.date.as_str(), ny.time.as_str(), ny.season, ny.offset_minutes),
            ("2026-11-30", "17:30", Season::Autumn, -300)
        );
        assert_eq!((akl.date.as_str(), akl.time.as_str(), akl.offset_minutes), ("2026-12-01", "11:30", 780));
        let summer = Utc.with_ymd_and_hms(2026, 7, 1, 16, 0, 0).single().unwrap().timestamp_millis();
        let ny = calendar_at(summer, Some("America/New_York".parse().unwrap()));
        assert_eq!((ny.time.as_str(), ny.offset_minutes, ny.zone.as_str()), ("12:00", -240, "America/New_York"));
        let before = calendar_at(
            at("America/New_York".parse().unwrap(), 2026, 3, 8, 1, 59),
            Some("America/New_York".parse().unwrap()),
        );
        let after = calendar_at(
            at("America/New_York".parse().unwrap(), 2026, 3, 8, 3, 0),
            Some("America/New_York".parse().unwrap()),
        );
        assert_eq!((before.time.as_str(), after.time.as_str()), ("01:59", "03:00"));
        assert!(after.daylight < 0.01 && before.daylight < 0.01);
    }

    #[test]
    fn without_a_saved_zone_the_computers_own_zone_is_used() {
        let instant = Utc.with_ymd_and_hms(2026, 12, 25, 10, 6, 0).single().unwrap().timestamp_millis();
        let v = calendar_at(instant, None);
        let local = chrono::Local.timestamp_millis_opt(instant).single().unwrap();
        assert_eq!(v.date, local.format("%Y-%m-%d").to_string());
        assert_eq!(v.time, local.format("%H:%M").to_string());
        assert_eq!(v.offset_minutes, local.offset().fix().local_minus_utc() / 60);
        assert_eq!(v.zone, LOCAL_ZONE);
    }

    #[test]
    fn the_facts_and_the_clock_words_are_plain_and_in_both_languages() {
        let v = view(IST, 2026, 12, 25, 13, 6);
        assert_eq!(v.weekday, 5);
        assert_eq!(
            fact_line(&v, Lang::Tr),
            "Bugün 25 Aralık 2026, Cuma. Saat 13:06. Mevsim: kış. Günün vakti: öğle."
        );
        assert_eq!(
            fact_line(&v, Lang::En),
            "Today is Friday, 25 December 2026. The time is 13:06. The season: winter. The time of day: midday."
        );
        assert_eq!(now_words(&v, Lang::Tr), "25 Aralık 2026 Cuma, saat 13:06; mevsim kış, öğle vakti");
        assert_eq!(now_words(&v, Lang::En), "Friday, 25 December 2026, 13:06; the season is winter, midday");
        let ms = at(IST.parse().unwrap(), 2026, 4, 2, 8, 5);
        assert_eq!(long_words(ms, Some(IST.parse().unwrap()), Lang::Tr), "2 Nisan 2026 Perşembe, saat 08:05");
        assert_eq!(long_words(ms, Some(IST.parse().unwrap()), Lang::En), "Thursday, 2 April 2026, 08:05");
    }

    #[test]
    fn the_clock_wakes_just_after_each_minute_turns() {
        assert_eq!(until_next_minute(120_000), MINUTE_MS + CALENDAR.tick_slack_ms);
        assert_eq!(until_next_minute(179_990), 10 + CALENDAR.tick_slack_ms);
    }

    #[test]
    fn the_calendar_carries_the_station_as_the_home_keeps_it_and_the_facts_read_the_same_numbers() {
        let now = 1_798_189_560_000;
        let zone = Some("Europe/Istanbul".parse().unwrap());
        let mut states = crate::chores::fresh(now - 10 * 86_400_000);
        for id in crate::rules::chores::PLANT_CHORES {
            states[crate::chores::index(id).unwrap()].done_at = now;
        }
        let n = crate::chores::index("scrubber_filter").unwrap();
        states[n].done_at = now - 5 * 86_400_000;
        let kept = calendar_with(now, zone, &states).station;
        let calm = calendar_at(now, zone).station;
        assert_eq!(kept.oxygen_normal, calm.oxygen);
        assert!(
            (kept.oxygen_normal - kept.oxygen - crate::rules::station::STATION.oxygen_loss[3]).abs() < 0.11,
            "{kept:?}"
        );
        states[n].done_at = now;
        assert_eq!(
            calendar_with(now, zone, &states).station.oxygen,
            calm.oxygen,
            "a fresh filter reads normal again"
        );
        let line = crate::station::line(&kept, false, Lang::En);
        assert!(line.starts_with("Life support: oxygen ") && line.contains("(normally "), "{line}");
    }
}
