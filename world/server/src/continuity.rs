use rusqlite::{params, Connection};
use serde_json::{json, Value};

use crate::protocol::{ContinuityLimits, Physique, SettingsPatch, WakePatch, WakeSettings, WakeUnit};
use crate::rules::Rules;
use crate::store::Sql;
use crate::text::Code;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Continuity {
    pub wake: WakeSettings,
    pub summary_every: u32,
    pub context_tokens: u32,
    pub body: Option<Physique>,
    pub persona_tokens: Option<usize>,
}

impl Continuity {
    pub fn defaults(rules: &Rules) -> Continuity {
        Continuity {
            wake: wake_defaults(rules),
            summary_every: rules.summary_every,
            context_tokens: rules.context_tokens,
            body: None,
            persona_tokens: None,
        }
    }
}

pub fn wake_defaults(rules: &Rules) -> WakeSettings {
    WakeSettings {
        enabled: true,
        every: rules.wake_every,
        unit: WakeUnit::Minute,
        quiet_from: rules.quiet_from,
        quiet_to: rules.quiet_to,
    }
}

pub fn limits(rules: &Rules) -> ContinuityLimits {
    ContinuityLimits {
        summary_every_min: rules.summary_every_min,
        summary_every_max: rules.summary_every_max,
        context_tokens_min: rules.context_tokens_min,
        context_tokens_max: rules.context_tokens_max,
        wake_every_max: rules.wake_every_max,
        hour_max: rules.hours_in_day - 1,
        compaction_percent: rules.compaction_percent as u32,
        compact_percent: rules.compact_percent as u32,
        summary_idle_minutes: (rules.summary_idle_ms / 60_000) as u32,
        wake_recent_days: (rules.wake_recent_ms / 86_400_000) as u32,
    }
}

fn stored(conn: &Connection, world: i64) -> Sql<Value> {
    let text: String = conn.query_row("SELECT settings FROM worlds WHERE id = ?1", [world], |r| r.get(0))?;
    let value: Value = serde_json::from_str(&text).unwrap_or_else(|_| json!({}));
    Ok(if value.is_object() { value } else { json!({}) })
}

pub fn load(conn: &Connection, world: i64, rules: &Rules) -> Sql<Continuity> {
    let s = stored(conn, world)?;
    let mut c = Continuity::defaults(rules);
    if let Some(w) = s.get("wake").and_then(|w| serde_json::from_value::<WakeSettings>(w.clone()).ok()) {
        if valid_wake(&w, rules) {
            c.wake = w;
        }
    }
    if let Some(n) = s.get("summary_every").and_then(Value::as_u64).map(|n| n as u32) {
        if (rules.summary_every_min..=rules.summary_every_max).contains(&n) {
            c.summary_every = n;
        }
    }
    if let Some(n) = s.get("context_tokens").and_then(Value::as_u64).map(|n| n as u32) {
        if (rules.context_tokens_min..=rules.context_tokens_max).contains(&n) {
            c.context_tokens = n;
        }
    }
    c.body = s.get("body").and_then(|b| serde_json::from_value::<Physique>(b.clone()).ok());
    c.persona_tokens = s.get("persona_tokens").and_then(Value::as_u64).map(|n| n as usize);
    Ok(c)
}

pub fn save(conn: &Connection, world: i64, c: &Continuity) -> Sql<()> {
    let mut s = stored(conn, world)?;
    s["wake"] = serde_json::to_value(c.wake).unwrap_or_default();
    s["summary_every"] = json!(c.summary_every);
    s["context_tokens"] = json!(c.context_tokens);
    s["body"] = serde_json::to_value(c.body).unwrap_or_default();
    s["persona_tokens"] = serde_json::to_value(c.persona_tokens).unwrap_or_default();
    conn.execute("UPDATE worlds SET settings = ?2 WHERE id = ?1", params![world, s.to_string()])
        .map(|_| ())
}

pub fn valid_wake(w: &WakeSettings, rules: &Rules) -> bool {
    (1..=rules.wake_every_max).contains(&w.every) && w.quiet_from < rules.hours_in_day && w.quiet_to < rules.hours_in_day
}

pub fn patch_wake(mut w: WakeSettings, patch: &WakePatch, rules: &Rules) -> Option<WakeSettings> {
    if let Some(on) = patch.enabled {
        w.enabled = on;
    }
    if let Some(every) = patch.every {
        w.every = every;
    }
    if let Some(unit) = patch.unit {
        w.unit = unit;
    }
    if let Some(from) = patch.quiet_from {
        w.quiet_from = from;
    }
    if let Some(to) = patch.quiet_to {
        w.quiet_to = to;
    }
    valid_wake(&w, rules).then_some(w)
}

pub fn patch(mut c: Continuity, p: &SettingsPatch, rules: &Rules) -> Result<Continuity, Code> {
    if let Some(w) = &p.wake {
        c.wake = patch_wake(c.wake, w, rules).ok_or(Code::BadRequest)?;
    }
    if let Some(n) = p.summary_every {
        if !(rules.summary_every_min..=rules.summary_every_max).contains(&n) {
            return Err(Code::BadRequest);
        }
        c.summary_every = n;
    }
    if let Some(n) = p.context_tokens {
        if !(rules.context_tokens_min..=rules.context_tokens_max).contains(&n) {
            return Err(Code::BadRequest);
        }
        c.context_tokens = n;
    }
    if let Some(body) = p.body {
        c.body = body;
    }
    Ok(c)
}

pub const TIME_ZONE: &str = "time_zone";

pub fn parse_zone(name: &str) -> Option<chrono_tz::Tz> {
    name.trim().parse::<chrono_tz::Tz>().ok()
}

pub fn time_zone(conn: &Connection, world: i64) -> Sql<Option<chrono_tz::Tz>> {
    Ok(stored(conn, world)?.get(TIME_ZONE).and_then(Value::as_str).and_then(parse_zone))
}

pub fn save_time_zone(conn: &Connection, world: i64, zone: chrono_tz::Tz) -> Sql<()> {
    let mut s = stored(conn, world)?;
    s[TIME_ZONE] = json!(zone.name());
    conn.execute("UPDATE worlds SET settings = ?2 WHERE id = ?1", params![world, s.to_string()])
        .map(|_| ())
}

pub fn offset_ms(zone: Option<chrono_tz::Tz>, now: chrono::DateTime<chrono::Utc>) -> i64 {
    use chrono::Offset;
    let seconds = match zone {
        Some(zone) => now.with_timezone(&zone).offset().fix().local_minus_utc(),
        None => now.with_timezone(&chrono::Local).offset().fix().local_minus_utc(),
    };
    i64::from(seconds) * 1000
}

pub fn age_of(birth: &str, today: chrono::NaiveDate) -> Option<u32> {
    use chrono::Datelike;
    let born = chrono::NaiveDate::parse_from_str(birth.get(..10)?, "%Y-%m-%d").ok()?;
    let mut age = today.year() - born.year();
    if (today.month(), today.day()) < (born.month(), born.day()) {
        age -= 1;
    }
    u32::try_from(age).ok().filter(|a| *a < crate::rules::AGE_LIMIT)
}

pub fn hour_in(zone: Option<chrono_tz::Tz>, now: chrono::DateTime<chrono::Utc>) -> u32 {
    use chrono::Timelike;
    match zone {
        Some(zone) => now.with_timezone(&zone).hour(),
        None => now.with_timezone(&chrono::Local).hour(),
    }
}

pub fn quiet(w: &WakeSettings, hour: u32, rules: &Rules) -> bool {
    let (from, to) = (w.quiet_from % rules.hours_in_day, w.quiet_to % rules.hours_in_day);
    if from == to {
        false
    } else if from > to {
        hour >= from || hour < to
    } else {
        hour >= from && hour < to
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::rules::RULES;

    #[test]
    fn the_defaults_are_five_minutes_on_quiet_from_ten_to_nine_five_answers_and_a_million_tokens() {
        let c = Continuity::defaults(&RULES);
        assert_eq!(
            c.wake,
            WakeSettings {
                enabled: true,
                every: 5,
                unit: WakeUnit::Minute,
                quiet_from: 22,
                quiet_to: 9
            }
        );
        assert_eq!((c.summary_every, c.context_tokens, c.body, c.persona_tokens), (5, 1_000_000, None, None));
        let l = limits(&RULES);
        assert_eq!((l.context_tokens_min, l.context_tokens_max), (200_000, 1_000_000));
        assert_eq!(
            (l.compaction_percent, l.compact_percent, l.summary_idle_minutes, l.wake_recent_days),
            (80, 35, 15, 7)
        );
    }

    #[test]
    fn quiet_hours_wrap_midnight_and_equal_ends_mean_none() {
        let w = wake_defaults(&RULES);
        let hours: Vec<u32> = (0..24).filter(|h| quiet(&w, *h, &RULES)).collect();
        assert_eq!(hours, vec![0, 1, 2, 3, 4, 5, 6, 7, 8, 22, 23]);
        let day = WakeSettings {
            quiet_from: 13,
            quiet_to: 15,
            ..w
        };
        assert_eq!((0..24).filter(|h| quiet(&day, *h, &RULES)).collect::<Vec<_>>(), vec![13, 14]);
        let none = WakeSettings {
            quiet_from: 8,
            quiet_to: 8,
            ..w
        };
        assert!((0..24).all(|h| !quiet(&none, h, &RULES)));
    }

    #[test]
    fn settings_are_checked_against_their_limits_and_a_missing_field_stays() {
        let base = Continuity::defaults(&RULES);
        let set = patch(
            base,
            &SettingsPatch {
                wake: Some(WakePatch {
                    every: Some(2),
                    unit: Some(WakeUnit::Hour),
                    ..WakePatch::default()
                }),
                summary_every: Some(50),
                context_tokens: Some(1_000_000),
                body: Some(Some(Physique::Female)),
                ..SettingsPatch::default()
            },
            &RULES,
        )
        .unwrap();
        assert_eq!(
            (set.wake.every, set.wake.unit, set.wake.quiet_from, set.wake.enabled),
            (2, WakeUnit::Hour, 22, true)
        );
        assert_eq!((set.summary_every, set.context_tokens, set.body), (50, 1_000_000, Some(Physique::Female)));
        let cleared = patch(
            set,
            &SettingsPatch {
                body: Some(None),
                ..SettingsPatch::default()
            },
            &RULES,
        )
        .unwrap();
        assert_eq!(cleared.body, None);
        for bad in [
            SettingsPatch {
                summary_every: Some(0),
                ..SettingsPatch::default()
            },
            SettingsPatch {
                summary_every: Some(51),
                ..SettingsPatch::default()
            },
            SettingsPatch {
                context_tokens: Some(199_999),
                ..SettingsPatch::default()
            },
            SettingsPatch {
                context_tokens: Some(1_000_001),
                ..SettingsPatch::default()
            },
            SettingsPatch {
                wake: Some(WakePatch {
                    every: Some(0),
                    ..WakePatch::default()
                }),
                ..SettingsPatch::default()
            },
            SettingsPatch {
                wake: Some(WakePatch {
                    quiet_to: Some(24),
                    ..WakePatch::default()
                }),
                ..SettingsPatch::default()
            },
        ] {
            assert_eq!(patch(base, &bad, &RULES).err(), Some(Code::BadRequest), "{bad:?}");
        }
        let body: SettingsPatch = serde_json::from_str(r#"{ "body": null }"#).unwrap();
        assert_eq!(body.body, Some(None));
        let none: SettingsPatch = serde_json::from_str("{}").unwrap();
        assert_eq!(none.body, None);
    }

    #[test]
    fn continuity_settings_live_beside_the_others_in_the_world_row() {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::migrate(&conn, None, crate::db::MIGRATIONS).unwrap();
        let c = crate::store::add_connection(&conn, "a", "http://a", "h").unwrap();
        let w = crate::store::add_world(&conn, c, None).unwrap();
        conn.execute("UPDATE worlds SET settings = '{\"copies\":2}' WHERE id = ?1", [w]).unwrap();
        let mut set = load(&conn, w, &RULES).unwrap();
        assert_eq!(set, Continuity::defaults(&RULES));
        set.persona_tokens = Some(4_000);
        set.wake.enabled = false;
        save(&conn, w, &set).unwrap();
        assert_eq!(load(&conn, w, &RULES).unwrap(), set);
        let raw: String = conn.query_row("SELECT settings FROM worlds WHERE id = ?1", [w], |r| r.get(0)).unwrap();
        assert!(raw.contains("\"copies\":2"), "{raw}");
    }
}
