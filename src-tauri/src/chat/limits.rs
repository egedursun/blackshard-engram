//! An engine's usage limit: telling a limit refusal apart from other failures, and
//! reading the moment the engine says the limit lifts.
//!
//! The engines word it differently:
//! - Claude Code: "You've hit your weekly limit · resets Dec 29 at 4pm (Europe/Istanbul)",
//!   "You've hit your 5-hour limit · resets 1:50am (Europe/Istanbul)", and older builds
//!   "Claude AI usage limit reached|1798560000".
//! - Codex: "You've hit your usage limit. … try again in 2 days 3 hours 4 minutes."
//! - Grok Build and the API providers: "weekly usage limit reached", "rate limit", "429", "quota".
//!
//! A reset time is only trusted when it lies ahead and within a week and a day; a clock written
//! in a named zone other than this computer's is not trusted either, since there is no time
//! zone table here to convert it. Without a trusted time, the caller backs off on its own.

use chrono::{DateTime, Datelike, Duration, Local, NaiveDate, NaiveTime, TimeZone};

const MONTHS: [&str; 12] = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const FURTHEST: i64 = 8 * 24 * 3_600_000;

/// Whether an engine's error says it reached a usage or rate limit.
pub fn is_limit(error: &str) -> bool {
    let lower = error.to_lowercase();
    lower.contains("rate limit")
        || lower.contains("usage limit")
        || lower.contains("limit reached")
        || (lower.contains("hit your") && lower.contains("limit"))
        || lower.contains("quota")
        || lower.contains("429")
}

/// The moment, in Unix milliseconds, the engine says its limit lifts, if it says one we can trust.
pub fn reset_at(error: &str, now: DateTime<Local>) -> Option<i64> {
    reset_in_zone(error, now, local_zone().as_deref())
}

fn reset_in_zone(error: &str, now: DateTime<Local>, zone: Option<&str>) -> Option<i64> {
    let at = unix_after_pipe(error).or_else(|| resets_clock(error, now, zone)).or_else(|| try_again(error, now))?;
    let ms = now.timestamp_millis();
    (at > ms && at - ms <= FURTHEST).then_some(at)
}

fn local_zone() -> Option<String> {
    if let Ok(tz) = std::env::var("TZ") {
        let tz = tz.trim_start_matches(':').trim();
        if !tz.is_empty() {
            return Some(tz.to_string());
        }
    }
    let link = std::fs::read_link("/etc/localtime").ok()?;
    let text = link.to_string_lossy();
    text.split_once("zoneinfo/").map(|(_, zone)| zone.to_string())
}

fn unix_after_pipe(error: &str) -> Option<i64> {
    let (_, rest) = error.rsplit_once('|')?;
    let digits: String = rest.trim().chars().take_while(char::is_ascii_digit).collect();
    (digits.len() == 10).then(|| digits.parse::<i64>().ok()).flatten().map(|s| s * 1000)
}

fn resets_clock(error: &str, now: DateTime<Local>, zone: Option<&str>) -> Option<i64> {
    let lower = error.to_lowercase();
    let start = lower.find("resets ")? + "resets ".len();
    let rest = &lower[start..];
    let (when, named) = match rest.find('(') {
        Some(open) => (&rest[..open], rest[open + 1..].split(')').next().map(str::trim)),
        None => (rest.split(['\n', '.']).next().unwrap_or(rest), None),
    };
    if let (Some(named), Some(zone)) = (named, zone) {
        if !named.eq_ignore_ascii_case(zone) {
            return None;
        }
    }
    let words: Vec<&str> = when.split_whitespace().filter(|w| *w != "at" && *w != "on").collect();
    let (date, clock) = match words.as_slice() {
        [month, day, clock, ..] if month_of(month).is_some() => (Some((month_of(month)?, day.trim_end_matches(',').parse::<u32>().ok()?)), *clock),
        [clock, ..] => (None, *clock),
        [] => return None,
    };
    let time = clock_of(clock)?;
    let today = now.date_naive();
    let mut day = match date {
        Some((month, d)) => NaiveDate::from_ymd_opt(today.year(), month, d)?,
        None => today,
    };
    let mut at = local_ms(day, time)?;
    if at <= now.timestamp_millis() {
        day = match date {
            Some((month, d)) => NaiveDate::from_ymd_opt(today.year() + 1, month, d)?,
            None => day.succ_opt()?,
        };
        at = local_ms(day, time)?;
    }
    Some(at)
}

fn month_of(word: &str) -> Option<u32> {
    let word = word.trim_end_matches(['.', ',']);
    (word.len() >= 3).then(|| MONTHS.iter().position(|m| word.starts_with(m))).flatten().map(|i| i as u32 + 1)
}

fn clock_of(word: &str) -> Option<NaiveTime> {
    let word = word.trim_end_matches([',', '.']);
    let (digits, pm) = if let Some(d) = word.strip_suffix("pm") {
        (d, Some(true))
    } else if let Some(d) = word.strip_suffix("am") {
        (d, Some(false))
    } else {
        (word, None)
    };
    let (hour, minute) = match digits.split_once(':') {
        Some((h, m)) => (h.parse::<u32>().ok()?, m.parse::<u32>().ok()?),
        None => (digits.parse::<u32>().ok()?, 0),
    };
    let hour = match pm {
        Some(true) if hour < 12 => hour + 12,
        Some(false) if hour == 12 => 0,
        Some(_) if hour > 12 => return None,
        _ => hour,
    };
    NaiveTime::from_hms_opt(hour, minute, 0)
}

fn local_ms(day: NaiveDate, time: NaiveTime) -> Option<i64> {
    Local.from_local_datetime(&day.and_time(time)).earliest().map(|t| t.timestamp_millis())
}

fn try_again(error: &str, now: DateTime<Local>) -> Option<i64> {
    let lower = error.to_lowercase();
    let start = lower.find("try again in ")? + "try again in ".len();
    let words: Vec<&str> = lower[start..].split(|c: char| c.is_whitespace() || c == ',').filter(|w| !w.is_empty() && *w != "and").collect();
    let mut total = Duration::zero();
    let mut i = 0;
    let mut any = false;
    while i < words.len() {
        let (number, unit) = match split_number(words[i]) {
            Some((n, "")) if i + 1 < words.len() => {
                i += 1;
                (n, words[i])
            }
            Some((n, unit)) if !unit.is_empty() => (n, unit),
            _ => break,
        };
        let unit = unit.trim_end_matches(['.', ')']);
        let step = match unit {
            u if u.starts_with("day") || u == "d" => Duration::days(number),
            u if u.starts_with("hour") || u == "h" || u == "hr" || u == "hrs" => Duration::hours(number),
            u if u.starts_with("min") || u == "m" => Duration::minutes(number),
            u if u.starts_with("sec") || u == "s" => Duration::seconds(number),
            _ => break,
        };
        total += step;
        any = true;
        i += 1;
    }
    any.then(|| (now + total).timestamp_millis())
}

fn split_number(word: &str) -> Option<(i64, &str)> {
    let end = word.find(|c: char| !c.is_ascii_digit()).unwrap_or(word.len());
    (end > 0).then(|| word[..end].parse::<i64>().ok().map(|n| (n, &word[end..]))).flatten()
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::Timelike;

    fn at(y: i32, mo: u32, d: u32, h: u32, mi: u32) -> DateTime<Local> {
        Local.with_ymd_and_hms(y, mo, d, h, mi, 0).earliest().unwrap()
    }

    fn wall(ms: i64) -> (u32, u32, u32, u32) {
        let t = Local.timestamp_millis_opt(ms).unwrap();
        (t.month(), t.day(), t.hour(), t.minute())
    }

    #[test]
    fn every_engines_limit_wording_is_a_limit_and_other_failures_are_not() {
        for limit in ["You've hit your weekly limit · resets Dec 29 at 4pm (Europe/Istanbul)", "You've hit your 5-hour limit · resets 1:50am", "Claude AI usage limit reached|1798560000", "You've hit your usage limit. Try again in 2 days.", "weekly usage limit reached", "429 Too Many Requests", "rate limit exceeded", "quota exceeded"] {
            assert!(is_limit(limit), "{limit}");
        }
        for other in ["Not logged in · Please run /login", "prompt is too long", "model not found", "Claude stopped unexpectedly"] {
            assert!(!is_limit(other), "{other}");
        }
    }

    #[test]
    fn claudes_reset_clock_is_read_in_this_computers_zone() {
        let now = at(2026, 12, 28, 9, 12);
        let dated = reset_in_zone("You've hit your weekly limit · resets Dec 29 at 4pm (Europe/Istanbul)", now, Some("Europe/Istanbul")).unwrap();
        assert_eq!(wall(dated), (12, 29, 16, 0));
        let later_today = reset_in_zone("You've hit your weekly limit · resets 4pm (Europe/Istanbul)", now, Some("Europe/Istanbul")).unwrap();
        assert_eq!(wall(later_today), (12, 28, 16, 0));
        let tomorrow = reset_in_zone("You've hit your 5-hour limit · resets 1:50am (Europe/Istanbul)", now, Some("Europe/Istanbul")).unwrap();
        assert_eq!(wall(tomorrow), (12, 29, 1, 50), "a clock already past today means tomorrow");
        let noon = reset_in_zone("You've hit your limit · resets 12pm", now, None).unwrap();
        assert_eq!(wall(noon), (12, 28, 12, 0));
        let new_year = reset_in_zone("You've hit your weekly limit · resets Jan 2 at 9:30am", now, None).unwrap();
        assert_eq!(Local.timestamp_millis_opt(new_year).unwrap().year(), 2027, "a date past this year is next year's");
    }

    #[test]
    fn a_clock_in_another_named_zone_or_too_far_off_is_not_trusted() {
        let now = at(2026, 12, 28, 9, 12);
        assert_eq!(reset_in_zone("You've hit your weekly limit · resets Dec 29 at 4pm (America/New_York)", now, Some("Europe/Istanbul")), None);
        assert_eq!(reset_in_zone("You've hit your weekly limit · resets Mar 3 at 4pm", now, None), None, "more than a week away");
        assert_eq!(reset_in_zone("You've hit your weekly limit · resets soon", now, None), None);
        assert_eq!(reset_in_zone("You've hit your weekly limit", now, None), None);
    }

    #[test]
    fn a_unix_stamp_and_a_try_again_span_are_read() {
        let now = at(2026, 12, 28, 9, 12);
        let stamp = now.timestamp() + 3_600;
        assert_eq!(reset_in_zone(&format!("Claude AI usage limit reached|{stamp}"), now, None), Some(stamp * 1000));
        let span = reset_in_zone("You've hit your usage limit. Upgrade to Pro, or try again in 1 day 2 hours 5 minutes.", now, None).unwrap();
        assert_eq!(span - now.timestamp_millis(), (26 * 60 + 5) * 60_000);
        let short = reset_in_zone("Rate limited. Please try again in 20s.", now, None).unwrap();
        assert_eq!(short - now.timestamp_millis(), 20_000);
        assert_eq!(reset_in_zone("try again in a moment", now, None), None);
    }
}
