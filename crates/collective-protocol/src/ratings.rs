use serde::{Deserialize, Serialize};

use crate::discovery::Prestige;
use crate::rules::RULES;

pub const WINDOW_MONTHS: u32 = RULES.rating_window_months as u32;
pub const WINDOW_MS: i64 = RULES.rating_window_ms();
pub const MIN_SCORE: u8 = RULES.rating_min as u8;
pub const MAX_SCORE: u8 = RULES.rating_max as u8;
pub const MAX_CALLERS: usize = 100;
pub const HISTORY_MONTHS: usize = RULES.rating_history_months as usize;
pub const SCALE: usize = (MAX_SCORE - MIN_SCORE + 1) as usize;

pub mod paths {
    pub fn rating(message: &str) -> String {
        format!("/v1/messages/{message}/rating")
    }

    pub fn standing(copy: &str) -> String {
        format!("/v1/copies/{copy}/standing")
    }

    pub fn callers(copy: &str) -> String {
        format!("/v1/copies/{copy}/callers/standing")
    }
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Side {
    Caller,
    Provider,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct Rate {
    pub score: u8,
}

impl Rate {
    pub fn is_sound(&self) -> bool {
        (MIN_SCORE..=MAX_SCORE).contains(&self.score)
    }
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct Rating {
    pub side: Side,
    pub score: Option<u8>,
    pub until: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Point {
    pub month: String,
    pub score: f64,
    pub raters: u64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
pub struct Detail {
    pub prestige: Option<Prestige>,
    pub spread: [u64; SCALE],
    pub history: Vec<Point>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct SpecterStanding {
    pub id: String,
    pub detail: Detail,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
pub struct Standing {
    pub specters: Vec<SpecterStanding>,
    pub own: Detail,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
pub struct Callers {
    pub ids: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct CallerStanding {
    pub id: String,
    pub standing: Option<Prestige>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
pub struct CallerStandings {
    pub callers: Vec<CallerStanding>,
}

pub fn mean(scores: &[f64]) -> Option<f64> {
    (!scores.is_empty()).then(|| scores.iter().sum::<f64>() / scores.len() as f64)
}

pub fn weight(provider_votes: &[f64]) -> f64 {
    (provider_votes.iter().sum::<f64>() + 1.0) / (provider_votes.len() as f64 + 1.0)
}

pub fn prestige(votes: &[(f64, f64)]) -> Option<Prestige> {
    let total: f64 = votes.iter().map(|(_, w)| w).sum();
    (total > 0.0).then(|| Prestige { score: votes.iter().map(|(v, w)| v * w).sum::<f64>() / total, raters: votes.len() as u64 })
}

pub fn standing(provider_votes: &[f64]) -> Option<Prestige> {
    mean(provider_votes).map(|score| Prestige { score, raters: provider_votes.len() as u64 })
}

pub fn spread(votes: &[f64]) -> [u64; SCALE] {
    let mut out = [0u64; SCALE];
    for vote in votes {
        let bucket = vote.round().clamp(MIN_SCORE as f64, MAX_SCORE as f64) as usize - MIN_SCORE as usize;
        out[bucket] += 1;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn close(a: f64, b: f64) -> bool {
        (a - b).abs() < 1e-9
    }

    #[test]
    fn a_new_customer_starts_with_one_virtual_one_and_a_fake_provider_lifts_it_to_three_at_most() {
        assert!(close(weight(&[]), 1.0), "no votes weigh 1");
        assert!(close(weight(&[5.0]), 3.0), "one provider's 5 weighs 3");
        assert!(close(weight(&[5.0; 20]), 101.0 / 21.0), "twenty providers' 5 weigh about 4.8");
        assert!(weight(&[5.0; 20]) > 4.8 - 1e-9 && weight(&[5.0; 20]) < 4.82);
    }

    #[test]
    fn prestige_is_the_standing_weighted_mean_and_counts_each_customer_once() {
        let p = prestige(&[(5.0, 5.0), (1.0, 1.0)]).unwrap();
        assert!(close(p.score, 26.0 / 6.0) && p.raters == 2, "a weight-5 vote counts five times a weight-1 vote");
        assert_eq!(prestige(&[]), None, "no votes is new");
        let shown = standing(&[4.0, 5.0]).unwrap();
        assert!(close(shown.score, 4.5) && shown.raters == 2, "the standing shown has no virtual vote");
        assert_eq!(standing(&[]), None);
    }

    #[test]
    fn scores_outside_one_to_five_are_refused_and_the_spread_counts_people() {
        assert!(Rate { score: 1 }.is_sound() && Rate { score: 5 }.is_sound());
        assert!(!Rate { score: 0 }.is_sound() && !Rate { score: 6 }.is_sound());
        assert_eq!(spread(&[1.0, 4.5, 4.4, 5.0, 2.6]), [1, 0, 1, 1, 2]);
    }

    #[test]
    fn ratings_travel_in_a_stable_shape() {
        assert_eq!(serde_json::to_value(Rating { side: Side::Provider, score: Some(4), until: 9 }).unwrap(), serde_json::json!({ "side": "provider", "score": 4, "until": 9 }));
        assert_eq!(paths::rating("ab"), "/v1/messages/ab/rating");
        assert_eq!(paths::callers("me"), "/v1/copies/me/callers/standing");
    }
}
