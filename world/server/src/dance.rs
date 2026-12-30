use crate::music::{of_genre, track, Track};
use crate::rules::dance as rules;

pub fn is_kind(name: &str) -> bool {
    rules::KINDS.contains(&name)
}

pub fn folded(bpm: f64) -> f64 {
    let (lo, hi) = rules::FOLD;
    let mut b = bpm;
    if !(b.is_finite() && b > 0.0) {
        return rules::FALLBACK_BPM;
    }
    while b < lo {
        b *= 2.0;
    }
    while b >= hi {
        b /= 2.0;
    }
    b
}

pub fn bpm_of(t: &Track) -> f64 {
    t.bpm.map(folded).unwrap_or(rules::FALLBACK_BPM)
}

pub fn beat_of(t: &Track) -> f64 {
    let period = 60.0 / bpm_of(t);
    t.beat.map(|b| b.rem_euclid(period)).unwrap_or(0.0)
}

pub fn band(bpm: f64) -> f64 {
    rules::BANDS
        .iter()
        .copied()
        .min_by(|a, b| (bpm / a - 1.0).abs().total_cmp(&(bpm / b - 1.0).abs()))
        .unwrap_or(rules::FALLBACK_BPM)
}

pub fn rate(bpm: f64) -> f64 {
    bpm / band(bpm)
}

pub fn chain(first: &str) -> Vec<&'static Track> {
    let Some(head) = track(first) else { return Vec::new() };
    let same = head.genre.as_deref().map(of_genre).unwrap_or_default();
    let at = same.iter().position(|t| t.id == head.id).unwrap_or(0);
    let n = same.len();
    let mut out = vec![head];
    out.extend((1..n).map(|k| same[(at + k) % n]));
    out
}

pub fn starts(list: &[&Track]) -> Vec<f64> {
    let mut at = rules::SONG_S;
    list.iter()
        .map(|t| {
            let s = at;
            at += t.seconds;
            s
        })
        .collect()
}

pub fn played(first: &str, elapsed_ms: i64) -> Vec<&'static Track> {
    let list = chain(first);
    let t = elapsed_ms as f64 / 1000.0;
    let at = starts(&list);
    list.into_iter().zip(at).filter(|(_, s)| *s <= t).map(|(x, _)| x).collect()
}

fn boundary(start: f64, beat: f64, bpm: f64, after: f64) -> f64 {
    let period = 60.0 / bpm;
    let n = ((after - start - beat) / period / rules::BLOCK_BEATS).ceil().max(0.0) * rules::BLOCK_BEATS;
    start + beat + n * period
}

pub fn barre_end(first: Option<&str>) -> f64 {
    let (bpm, beat) = first.and_then(track).map(|t| (bpm_of(t), beat_of(t))).unwrap_or((rules::FALLBACK_BPM, 0.0));
    let start = boundary(rules::SONG_S, beat, bpm, rules::SETTLE_S.max(rules::SONG_S + rules::LEAD_BEATS * 60.0 / bpm));
    let set = rules::BARRE_SET_BEATS * 60.0 / bpm;
    let sets = ((rules::BARRE_BY_S - start) / set).floor().max(1.0);
    start + sets * set
}

pub fn stop(kind: &str, first: Option<&str>, elapsed_ms: i64) -> usize {
    let t = elapsed_ms as f64 / 1000.0;
    match kind {
        rules::PRACTICE => usize::from(t >= barre_end(first) + rules::CENTRE_WALK_S / 2.0),
        _ => 0,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::music::player;

    #[test]
    fn every_player_track_has_a_measured_tempo_folded_into_the_dance_range_and_a_rate_within_eight_percent_of_its_band() {
        for t in player() {
            let raw = t.bpm.unwrap_or_else(|| panic!("{} has no bpm", t.id));
            let b = bpm_of(t);
            assert!((rules::FOLD.0..rules::FOLD.1).contains(&b), "{} {raw} folds to {b}", t.id);
            assert!((rate(b) - 1.0).abs() <= rules::RATE_SLACK, "{} at {b} is {} of its band", t.id, rate(b));
            let beat = beat_of(t);
            assert!((0.0..60.0 / b).contains(&beat), "{} beat {beat}", t.id);
        }
        assert_eq!(folded(150.0), 75.0);
        assert_eq!(folded(60.0), 120.0);
        assert_eq!(folded(f64::NAN), rules::FALLBACK_BPM);
        assert_eq!(band(83.0), 78.0);
        assert_eq!(band(85.0), 90.0);
        assert_eq!(band(140.0), 136.0);
    }

    #[test]
    fn the_studio_plays_the_chosen_song_then_the_rest_of_its_genre_in_catalogue_order_and_names_only_the_songs_begun() {
        let g = of_genre("jazz");
        let first = g[2];
        let list = chain(&first.id);
        assert_eq!(list.len(), g.len());
        assert_eq!(list[0].id, first.id);
        assert_eq!(list[1].id, g[3 % g.len()].id);
        assert_eq!(list.last().unwrap().id, g[1].id);
        assert!(chain("no such track").is_empty());
        assert!(played(&first.id, 1000).is_empty(), "the song starts once the sound system is on");
        assert_eq!(played(&first.id, 1200).len(), 1);
        let second = ((rules::SONG_S + first.seconds) * 1000.0).ceil() as i64;
        assert_eq!(played(&first.id, second - 1).len(), 1);
        assert_eq!(played(&first.id, second).len(), 2);
    }

    #[test]
    fn the_engram_leaves_the_barre_for_the_mark_at_the_time_the_practice_walks() {
        let t = player().find(|t| t.id == "house-1000-handz-no-more").unwrap();
        let end = barre_end(Some(&t.id));
        let bpm = bpm_of(t);
        let set = rules::BARRE_SET_BEATS * 60.0 / bpm;
        assert!(end <= rules::BARRE_BY_S + 1e-9 && end > rules::BARRE_BY_S - set, "{end}");
        let beats = (end - rules::SONG_S - beat_of(t)) * bpm / 60.0;
        assert!((beats - beats.round()).abs() < 1e-6 && beats.round() as i64 % 8 == 0, "{beats}");
        for (id, end) in [
            ("house-1000-handz-no-more", 69.2449),
            ("jazz-holiznacc0-4-jazz", 55.9485),
            ("classical-bach-jesus-bleibet-meine-freude-bwv-147", 59.2401),
        ] {
            assert!(
                (barre_end(Some(id)) - end).abs() < 5e-4,
                "{id}: {} as the screen has {end}",
                barre_end(Some(id))
            );
        }
        assert_eq!(stop(rules::DANCE, Some(&t.id), 600_000), 0);
        assert_eq!(stop(rules::PRACTICE, Some(&t.id), 0), 0);
        assert_eq!(stop(rules::PRACTICE, Some(&t.id), 30_000), 0);
        assert_eq!(stop(rules::PRACTICE, Some(&t.id), ((end + 1.9) * 1000.0) as i64), 0);
        assert_eq!(stop(rules::PRACTICE, Some(&t.id), ((end + 2.1) * 1000.0) as i64), 1);
        assert_eq!(stop(crate::life::MUSIC, Some(&t.id), 90_000), 0);
    }
}
