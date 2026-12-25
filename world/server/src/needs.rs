use crate::rules::{Rules, NEED_DECAY_MS};
use crate::text::NEED_LABELS;

pub const COUNT: usize = 7;
pub const KEYS: [&str; COUNT] = [
    NEED_DECAY_MS[0].0,
    NEED_DECAY_MS[1].0,
    NEED_DECAY_MS[2].0,
    NEED_DECAY_MS[3].0,
    NEED_DECAY_MS[4].0,
    NEED_DECAY_MS[5].0,
    NEED_DECAY_MS[6].0,
];

pub fn index(key: &str) -> Option<usize> {
    KEYS.iter().position(|k| *k == key)
}

pub fn decayed(value: f64, elapsed_ms: f64, decay_ms: f64) -> f64 {
    (value - elapsed_ms.max(0.0) * 100.0 / decay_ms.max(1.0)).max(0.0)
}

pub fn paced(ms: u64, rules: &Rules) -> f64 {
    ms as f64 * rules.life_pace_permille as f64 / 1000.0
}

pub fn band(value: f64, rules: &Rules) -> usize {
    if value >= rules.label_high as f64 {
        0
    } else if value >= rules.label_mid as f64 {
        1
    } else if value >= rules.label_low as f64 {
        2
    } else {
        3
    }
}

pub fn label(need: usize, value: f64, rules: &Rules) -> (&'static str, &'static str) {
    NEED_LABELS[need.min(COUNT - 1)][band(value, rules)]
}

pub fn sentences(values: &[f64; COUNT], rules: &Rules) -> (Vec<String>, Vec<String>) {
    let mut tr = Vec::new();
    let mut en = Vec::new();
    for (n, v) in values.iter().enumerate() {
        let (t, e) = label(n, *v, rules);
        tr.push(format!("{t}."));
        en.push(format!("{e}."));
    }
    (tr, en)
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Needs {
    pub values: [f64; COUNT],
    pub at: i64,
}

impl Needs {
    pub fn full(at: i64, rules: &Rules) -> Needs {
        Needs {
            values: [rules.need_full as f64; COUNT],
            at,
        }
    }

    pub fn at(&self, now: i64, rates: &[f64; COUNT], rules: &Rules) -> [f64; COUNT] {
        let elapsed = (now - self.at).max(0) as f64;
        let top = rules.need_full as f64;
        let mut out = self.values;
        for (n, v) in out.iter_mut().enumerate() {
            *v = (*v + rates[n] * elapsed).clamp(0.0, top);
        }
        out
    }

    pub fn rebase(&mut self, now: i64, rates: &[f64; COUNT], rules: &Rules) {
        if now > self.at {
            self.values = self.at(now, rates, rules);
            self.at = now;
        }
    }
}

pub fn decay_rates(decay_ms: &[u64; COUNT], rules: &Rules) -> [f64; COUNT] {
    let mut rates = [0.0; COUNT];
    for (n, r) in rates.iter_mut().enumerate() {
        *r = -(rules.need_full as f64) / paced(decay_ms[n], rules).max(1.0);
    }
    rates
}

pub fn default_decay() -> [u64; COUNT] {
    let mut all = [0; COUNT];
    for (n, (_, ms)) in NEED_DECAY_MS.iter().enumerate() {
        all[n] = *ms;
    }
    all
}

pub fn lowest_below(values: &[f64; COUNT], below: f64) -> Option<usize> {
    let mut found: Option<usize> = None;
    for (n, v) in values.iter().enumerate() {
        if *v < below && found.is_none_or(|f| *v < values[f]) {
            found = Some(n);
        }
    }
    found
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::rules::RULES;

    const HOUR: f64 = 3_600_000.0;

    #[test]
    fn the_table_holds_the_seven_needs_in_order_with_their_fall_times() {
        assert_eq!(KEYS, ["hunger", "thirst", "sleep", "hygiene", "oral", "toilet", "movement"]);
        let hours: Vec<f64> = default_decay().iter().map(|ms| *ms as f64 / HOUR).collect();
        assert_eq!(hours, [2.0, 1.0, 8.0, 6.0, 3.0, 1.0, 4.0]);
    }

    #[test]
    fn a_value_falls_by_the_elapsed_time_times_a_hundred_over_the_fall_time_and_stops_at_zero() {
        assert_eq!(decayed(100.0, HOUR, 2.0 * HOUR), 50.0);
        assert_eq!(decayed(100.0, 0.0, HOUR), 100.0);
        assert!((decayed(80.0, 0.25 * HOUR, HOUR) - 55.0).abs() < 1e-9);
        assert_eq!(decayed(10.0, HOUR, HOUR), 0.0);
        let needs = Needs::full(0, &RULES);
        let rates = decay_rates(&default_decay(), &RULES);
        let later = needs.at(HOUR as i64, &rates, &RULES);
        assert_eq!(later.map(|v| (v * 1000.0).round() / 1000.0), [50.0, 0.0, 87.5, 83.333, 66.667, 0.0, 75.0]);
        assert_eq!(needs.at(-5, &rates, &RULES), needs.values, "time never runs backwards");
    }

    #[test]
    fn only_the_value_and_its_time_are_kept_and_rebasing_changes_nothing_on_the_line() {
        let rates = decay_rates(&default_decay(), &RULES);
        let mut stepped = Needs::full(0, &RULES);
        for t in (0..=7_200_000).step_by(600_000) {
            stepped.rebase(t, &rates, &RULES);
        }
        let straight = Needs::full(0, &RULES).at(7_200_000, &rates, &RULES);
        for n in 0..COUNT {
            assert!((stepped.values[n] - straight[n]).abs() < 1e-9);
        }
        assert_eq!(stepped.at, 7_200_000);
    }

    #[test]
    fn the_pace_scales_the_fall_time() {
        let fast = Rules {
            life_pace_permille: 10,
            ..RULES
        };
        let rates = decay_rates(&default_decay(), &fast);
        let later = Needs::full(0, &fast).at(36_000, &rates, &fast);
        assert!((later[1] - 0.0).abs() < 1e-9, "an hour of thirst passes in 36 s at a hundredth");
        assert!((later[0] - 50.0).abs() < 1e-9);
    }

    #[test]
    fn labels_follow_the_four_bands() {
        assert_eq!(label(0, 100.0, &RULES).0, "Tokum");
        assert_eq!(label(0, 75.0, &RULES).0, "Tokum");
        assert_eq!(label(0, 74.9, &RULES).0, "Pek aç değilim");
        assert_eq!(label(0, 50.0, &RULES).0, "Pek aç değilim");
        assert_eq!(label(0, 49.9, &RULES).0, "Karnım acıktı");
        assert_eq!(label(0, 25.0, &RULES).0, "Karnım acıktı");
        assert_eq!(label(0, 24.9, &RULES).0, "Çok açım");
        assert_eq!(label(1, 60.0, &RULES), ("Biraz su içebilirim", "I could drink some water"));
        assert_eq!(label(2, 10.0, &RULES).0, "Ayakta zor duruyorum");
        assert_eq!(label(3, 30.0, &RULES).0, "Kirlendim");
        assert_eq!(label(4, 90.0, &RULES).0, "Ağzım tertemiz");
        assert_eq!(label(5, 55.0, &RULES).0, "Az tuvaletim var");
        assert_eq!(label(6, 0.0, &RULES).0, "Hareketsizlikten uyuştum");
        let (tr, en) = sentences(&[100.0, 60.0, 40.0, 10.0, 80.0, 50.0, 25.0], &RULES);
        assert_eq!(
            tr,
            [
                "Tokum.",
                "Biraz su içebilirim.",
                "Uykum var.",
                "Çok kirlendim.",
                "Ağzım tertemiz.",
                "Az tuvaletim var.",
                "Uzun süredir hareketsizim."
            ]
        );
        assert_eq!(en[0], "I'm full.");
    }

    #[test]
    fn the_lowest_need_below_the_line_goes_first_and_ties_keep_the_table_order() {
        assert_eq!(lowest_below(&[50.0, 9.0, 50.0, 5.0, 50.0, 50.0, 50.0], 10.0), Some(3));
        assert_eq!(lowest_below(&[50.0, 4.0, 50.0, 50.0, 50.0, 4.0, 50.0], 10.0), Some(1));
        assert_eq!(lowest_below(&[50.0, 0.0, 50.0, 50.0, 50.0, 0.0, 0.0], 10.0), Some(1));
        assert_eq!(lowest_below(&[10.0; 7], 10.0), None, "the line itself is not below it");
        assert_eq!(lowest_below(&[0.0; 7], 0.0), None, "zero turns it off");
    }
}
