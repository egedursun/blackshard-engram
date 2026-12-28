use crate::needs::paced;
use crate::rules::{Rules, ALCOHOL_KINDS, DRUNK_SLOW_STEP_PERMILLE, DRUNK_STEP_MS, DRUNK_TOP};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Drunk {
    pub level: u64,
    pub since: i64,
}

pub const TIMER: &str = "drunk";

pub fn is_alcohol(kind: &str) -> bool {
    ALCOHOL_KINDS.contains(&kind)
}

pub fn counts(kind: &str) -> bool {
    is_alcohol(kind)
}

pub fn step_ms(rules: &Rules) -> i64 {
    (paced(DRUNK_STEP_MS, rules).round() as i64).max(1)
}

pub fn slow_permille(level: u64) -> u64 {
    level.min(DRUNK_TOP) * DRUNK_SLOW_STEP_PERMILLE
}

pub fn slowed(speed_mms: u64, level: u64) -> u64 {
    speed_mms * (1000 - slow_permille(level)) / 1000
}

impl Drunk {
    pub fn level_at(&self, now: i64, rules: &Rules) -> u64 {
        if self.level == 0 {
            return 0;
        }
        let steps = ((now - self.since).max(0) / step_ms(rules)) as u64;
        self.level.saturating_sub(steps)
    }

    pub fn drink(&mut self, at: i64, rules: &Rules) {
        let at = at.max(self.since);
        let level = (self.level_at(at, rules) + 1).min(DRUNK_TOP);
        *self = Drunk { level, since: at };
    }

    pub fn stored(conn: &rusqlite::Connection, world: i64) -> rusqlite::Result<Option<Drunk>> {
        Ok(crate::timers::get(conn, world, TIMER)?.map(|(level, since)| Drunk {
            level: u64::try_from(level.max(0)).unwrap_or(0),
            since,
        }))
    }

    pub fn save(&self, conn: &rusqlite::Connection, world: i64) -> rusqlite::Result<()> {
        crate::timers::set(conn, world, TIMER, i64::try_from(self.level).unwrap_or(i64::MAX), self.since)
    }

    pub fn of_drinks(times: &[i64], rules: &Rules) -> Drunk {
        let mut sorted = times.to_vec();
        sorted.sort_unstable();
        let mut d = Drunk::default();
        for t in sorted {
            d.drink(t, rules);
        }
        d
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::rules::RULES;

    const MIN: i64 = 60 * 1000;

    fn paced_rules(permille: u64) -> Rules {
        Rules {
            life_pace_permille: permille,
            ..RULES
        }
    }

    #[test]
    fn one_two_and_three_drinks_are_the_three_levels_and_more_never_add_one() {
        let mut d = Drunk::default();
        assert_eq!(d.level_at(0, &RULES), 0);
        for (n, want) in [(1, 1), (2, 2), (3, 3), (4, 3), (5, 3), (9, 3)] {
            d.drink(n * MIN, &RULES);
            assert_eq!(d.level_at(n * MIN, &RULES), want, "{n} drinks");
        }
    }

    #[test]
    fn each_level_steps_down_every_fifteen_minutes_after_the_last_drink_to_sober() {
        let d = Drunk::of_drinks(&[0, MIN, 2 * MIN], &RULES);
        let last = 2 * MIN;
        let at = |m: i64| d.level_at(last + m, &RULES);
        assert_eq!(
            [
                at(0),
                at(15 * MIN - 1),
                at(15 * MIN),
                at(30 * MIN - 1),
                at(30 * MIN),
                at(45 * MIN - 1),
                at(45 * MIN)
            ],
            [3, 3, 2, 2, 1, 1, 0]
        );
        assert_eq!(at(24 * 60 * MIN), 0);
        let one = Drunk::of_drinks(&[0], &RULES);
        assert_eq!([one.level_at(15 * MIN - 1, &RULES), one.level_at(15 * MIN, &RULES)], [1, 0]);
    }

    #[test]
    fn a_drink_past_three_holds_zil_zurna_for_another_fifteen_minutes() {
        let mut d = Drunk::of_drinks(&[0, MIN, 2 * MIN], &RULES);
        assert_eq!(d.level_at(17 * MIN, &RULES), 2);
        d.drink(14 * MIN, &RULES);
        assert_eq!(d, Drunk { level: 3, since: 14 * MIN });
        assert_eq!(d.level_at(29 * MIN - 1, &RULES), 3);
        assert_eq!(d.level_at(29 * MIN, &RULES), 2);
        d.drink(45 * MIN, &RULES);
        assert_eq!(
            d.level_at(45 * MIN, &RULES),
            2,
            "a drink at çakırkeyf after two steps down rises one level, not back to the top"
        );
    }

    #[test]
    fn a_drink_after_a_step_down_adds_one_level_to_what_is_left() {
        let d = Drunk::of_drinks(&[0, MIN], &RULES);
        assert_eq!(d.level_at(17 * MIN, &RULES), 1);
        let again = Drunk::of_drinks(&[0, MIN, 17 * MIN], &RULES);
        assert_eq!(again.level_at(17 * MIN, &RULES), 2);
        assert_eq!(again.level_at(32 * MIN, &RULES), 1);
        let sober = Drunk::of_drinks(&[0, 60 * MIN], &RULES);
        assert_eq!(sober.level_at(60 * MIN, &RULES), 1);
    }

    #[test]
    fn drinks_fold_in_time_order_whatever_order_they_come_in() {
        let times = [5 * MIN, 0, 20 * MIN, 3 * MIN];
        assert_eq!(Drunk::of_drinks(&times, &RULES), Drunk::of_drinks(&[0, 3 * MIN, 5 * MIN, 20 * MIN], &RULES));
        assert_eq!(Drunk::of_drinks(&times, &RULES).level_at(20 * MIN, &RULES), 3);
    }

    #[test]
    fn the_steps_follow_the_life_pace() {
        let fast = paced_rules(10);
        let d = Drunk::of_drinks(&[0], &fast);
        assert_eq!(step_ms(&fast), 9_000);
        assert_eq!([d.level_at(8_999, &fast), d.level_at(9_000, &fast)], [1, 0]);
        assert_eq!(step_ms(&RULES), 15 * MIN);
    }

    #[test]
    fn the_walk_slows_five_ten_and_fifteen_percent_and_nothing_else_counts() {
        assert_eq!([0, 1, 2, 3, 4].map(slow_permille), [0, 50, 100, 150, 150]);
        assert_eq!([0, 1, 2, 3].map(|l| slowed(2000, l)), [2000, 1900, 1800, 1700]);
        assert_eq!(slowed(RULES.walk_speed_min_mms, 3), RULES.walk_speed_min_mms * 85 / 100);
        assert!(is_alcohol("wine"));
        assert!(counts("wine") && !counts("coffee"));
        for kind in ["drink", "coffee", "snack", "fruit", "eat", "sleep", "read"] {
            assert!(!is_alcohol(kind), "{kind}");
        }
        for kind in ALCOHOL_KINDS {
            assert!(crate::life::is_leisure(kind), "{kind} is a pastime");
        }
    }
}
