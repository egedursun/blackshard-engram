use std::collections::{BTreeMap, BTreeSet, HashMap};

use rand::RngExt;

use super::*;
use crate::style::units;

const FORM: &str = "long:self";
const SPREAD: [(&str, f64); 10] = [
    ("ENI-01.1", 0.5),
    ("ENI-04.1", 0.45),
    ("ENI-06.1", 0.3),
    ("ENI-07.1", 0.2),
    ("ENI-08.1", 0.1),
    ("SNI-03.1", 0.05),
    ("SNI-04.1", 0.02),
    ("SNI-05.1", 0.01),
    ("SNI-10.1", 0.7),
    ("TNM-01.3", 0.9),
];

fn spread() -> Vec<(&'static str, f64)> {
    SPREAD.to_vec()
}

fn seeded(seed: u64) -> rand::rngs::StdRng {
    <rand::rngs::StdRng as rand::SeedableRng>::seed_from_u64(seed)
}

fn draw(rates: &[(&str, f64)], rng: &mut rand::rngs::StdRng) -> Vec<String> {
    rates.iter().filter(|(_, rate)| rng.random_bool(*rate)).map(|(id, _)| id.to_string()).collect()
}

fn unit(i: usize) -> Unit {
    Unit { record_key: format!("memory:{i:08}"), ord: 0, hash: units::hash(&format!("u{i}")), text: String::new(), before: String::new(), after: String::new(), form: Some(Form::Own) }
}

struct Run {
    tally: Tally,
    calls: usize,
    order: Vec<usize>,
    stopped: bool,
}

fn simulate(seed: &str, truth: &[Vec<String>], lanes: usize) -> Run {
    let units: Vec<Unit> = (0..truth.len()).map(unit).collect();
    let mut order: Vec<(u64, usize)> = units.iter().enumerate().map(|(i, u)| (priority(seed, FORM, u), i)).collect();
    order.sort_unstable();
    let order: Vec<usize> = order.into_iter().map(|(_, i)| i).collect();
    let (mut next, mut tally, mut habits, mut calls) = (0, Tally::default(), None, 0);
    let mut stopped = false;
    while !stopped {
        let take = Sampler::new(tally.clone(), habits.clone()).wants(truth.len() as i64, lanes).min(truth.len() - next);
        if take == 0 {
            break;
        }
        let steps: Vec<Tally> = order[next..next + take]
            .chunks(BATCH)
            .map(|chunk| {
                calls += 1;
                let mut step = Tally::default();
                for &i in chunk {
                    step.add(&truth[i]);
                }
                step
            })
            .collect();
        next += take;
        let mut sampler = Sampler::new(tally.clone(), habits.take());
        for step in &steps {
            if sampler.check(step) {
                break;
            }
        }
        habits = sampler.habits;
        stopped = sampler.stopped;
        for step in &steps {
            tally.merge(step);
        }
    }
    Run { tally, calls, order: order[..next].to_vec(), stopped }
}

fn population(truth: &[Vec<String>], id: &str) -> f64 {
    truth.iter().filter(|set| set.iter().any(|s| s == id)).count() as f64 / truth.len() as f64
}

#[test]
fn the_wilson_interval_is_the_z_three_score_interval() {
    let (low, high) = interval(50, 100);
    assert!((low - 0.3563).abs() < 1e-3 && (high - 0.6437).abs() < 1e-3, "{low} {high}");
    assert!((half_width(50, 100) - 0.1437).abs() < 1e-3);
    let (low, high) = interval(46, 895);
    assert!(low < 0.07475 && 0.07475 < high, "{low} {high}");
    assert!(0.07475 - 46.0 / 895.0 > half_width(46, 895), "the interval leans toward one half, so a rate inside it can lie further above the sample's own rate than the half width");
    let (low, high) = interval(0, 300);
    assert!(low.abs() < 1e-12 && high > 0.0 && high < 0.03, "{low} {high}");
    assert_eq!(interval(0, 0), (0.0, 1.0));
    assert!(half_width(450, 900) <= width() && half_width(445, 890) > width(), "an even rate needs about 900 paragraphs at ±{}", width());
}

#[test]
fn the_target_is_the_smallest_sample_that_meets_the_width_between_the_floor_and_the_cap() {
    let empty = target(&Tally::default());
    assert!((891..=900).contains(&empty), "with no labels the worst rate is assumed: {empty}");
    let mut rare = Tally::default();
    for i in 0..100 {
        rare.add(&if i < 2 { vec!["ENI-01.1".to_string()] } else { Vec::new() });
    }
    assert_eq!(target(&rare), LOCAL.style_min_sample, "rare habits need only the floor");
    let mut even = Tally::default();
    for i in 0..400 {
        even.add(&if i % 2 == 0 { vec!["ENI-01.1".to_string()] } else { Vec::new() });
    }
    let at = target(&even);
    assert!(wilson(0.5, at as f64).1 <= width() && wilson(0.5, (at - 1) as f64).1 > width(), "{at}");
}

#[test]
fn a_form_stops_after_two_steady_checkpoints_once_the_rule_holds_and_always_at_the_cap() {
    let one = |ids: &[&str]| {
        let mut t = Tally::default();
        t.add(&ids.iter().map(|s| s.to_string()).collect::<Vec<_>>());
        t
    };
    let mut base = Tally::default();
    for _ in 0..LOCAL.style_min_sample {
        base.add(&[]);
    }
    let mut fresh = Sampler::new(base.clone(), None);
    assert!(!fresh.check(&one(&[])), "the first checkpoint has nothing to compare with");
    assert!(fresh.check(&one(&[])), "the second one, with the same habits and every interval narrow, stops");
    assert!(Sampler::new(base.clone(), Some(BTreeSet::new())).check(&one(&[])), "a steady checkpoint after a saved one stops at once");
    let mut two = base.clone();
    two.add(&["ENI-01.1".to_string()]);
    two.add(&["ENI-01.1".to_string()]);
    let mut crossing = Sampler::new(two, Some(BTreeSet::new()));
    assert!(!crossing.check(&one(&["ENI-01.1"])), "an option crossing k ≥ {HABIT} keeps the form open");
    assert!(crossing.check(&one(&[])), "and the next steady checkpoint stops it");
    let mut small = Tally::default();
    for _ in 0..LOCAL.style_min_sample - 2 {
        small.add(&[]);
    }
    let mut early = Sampler::new(small, Some(BTreeSet::new()));
    assert!(!early.check(&one(&[])), "below n = {} nothing stops", LOCAL.style_min_sample);
    let mut wide = Tally::default();
    for i in 0..LOCAL.style_max_sample - 1 {
        wide.add(&if i % 2 == 0 { vec!["ENI-01.1".to_string()] } else { Vec::new() });
    }
    let mut capped = Sampler::new(wide.clone(), None);
    assert!(capped.check(&one(&[])), "the cap stops a form at n = {} even on its first checkpoint", LOCAL.style_max_sample);
    assert_eq!(Sampler::new(wide, None).wants(10_000, 4), BATCH, "a form past its target asks one batch at a time");
    assert_eq!(Sampler::new(Tally::default(), None).wants(10_000, 4), 4 * BATCH, "a fresh form fills every lane");
}

#[test]
fn three_hundred_seeded_trials_cover_the_true_rates_at_the_wilson_level_and_stop_where_the_width_is_met() {
    let rates = spread();
    let size = 5_000;
    let trials = 320;
    let (mut checks, mut covered) = (0usize, 0usize);
    let mut bias: HashMap<&str, f64> = HashMap::new();
    let mut sizes = Vec::new();
    for trial in 0..trials {
        let mut rng = seeded(trial as u64);
        let truth: Vec<Vec<String>> = (0..size).map(|_| draw(&rates, &mut rng)).collect();
        let run = simulate(&format!("trial-{trial}"), &truth, 4);
        assert!(run.stopped, "trial {trial} stops before running out");
        assert!(settled(&run.tally), "trial {trial} stops with every interval narrow");
        sizes.push(run.tally.n);
        for (id, _) in &rates {
            let truth_rate = population(&truth, id);
            let (low, high) = interval(run.tally.count(id), run.tally.n);
            checks += 1;
            covered += usize::from(low <= truth_rate && truth_rate <= high);
            *bias.entry(id).or_insert(0.0) += run.tally.count(id) as f64 / run.tally.n as f64 - truth_rate;
        }
    }
    let coverage = covered as f64 / checks as f64;
    assert!(coverage >= 0.997, "the z = 3 intervals hold the true rate in {covered} of {checks} checks ({coverage})");
    for (id, total) in &bias {
        let mean = total / trials as f64;
        assert!(mean.abs() < 0.004, "{id} is estimated without bias: mean error {mean}");
    }
    let (low, high) = (sizes.iter().min().copied().unwrap_or(0), sizes.iter().max().copied().unwrap_or(0));
    println!("style sampling, {trials} trials of {size} paragraphs: {covered} of {checks} intervals hold the true rate ({:.4}), n between {low} and {high}", coverage);
    assert!(low >= 880 && high <= 900 + 4 * BATCH as i64 + 20, "an even rate needs about 900 paragraphs: stopped between {low} and {high}");
}

#[test]
fn a_form_smaller_than_the_sample_is_labelled_whole() {
    let mut rng = seeded(3);
    let truth: Vec<Vec<String>> = (0..120).map(|_| draw(&spread(), &mut rng)).collect();
    let run = simulate("small", &truth, 4);
    assert!(!run.stopped && run.tally.n == 120 && run.order.len() == 120, "every paragraph is labelled: {}", run.tally.n);
}

#[test]
fn the_order_is_a_seeded_shuffle_per_profile_and_form_and_stays_put_when_units_are_added() {
    let units: Vec<Unit> = (0..500).map(unit).collect();
    let rank = |seed: &str, form: &str, list: &[Unit]| {
        let mut out: Vec<(u64, String)> = list.iter().map(|u| (priority(seed, form, u), u.record_key.clone())).collect();
        out.sort();
        out.into_iter().map(|(_, k)| k).collect::<Vec<_>>()
    };
    let base = rank("a", FORM, &units);
    assert_eq!(base, rank("a", FORM, &units), "the same seed gives the same order");
    assert_ne!(base, rank("b", FORM, &units), "another profile has another order");
    assert_ne!(base, rank("a", "long:public", &units), "another form has another order");
    let natural: Vec<String> = units.iter().map(|u| u.record_key.clone()).collect();
    assert_ne!(base, natural, "the order is shuffled");
    let mut more = units.clone();
    more.extend((500..800).map(unit));
    let grown: Vec<String> = rank("a", FORM, &more).into_iter().filter(|k| natural.contains(k)).collect();
    assert_eq!(grown, base, "new units slot in without moving the old ones");
}

#[test]
fn drift_needs_the_drift_samples_to_leave_twice_the_stopped_width_with_confidence() {
    let tally = |n: i64, k: i64| {
        let mut t = Tally::default();
        for i in 0..n {
            t.add(&if i < k { vec!["ENI-01.1".to_string()] } else { Vec::new() });
        }
        t
    };
    let stop = tally(900, 270);
    assert!(!drifted(&stop, &Tally::default()));
    assert!(!drifted(&stop, &tally(5, 5)), "five paragraphs that all show it are not yet evidence");
    assert!(drifted(&stop, &tally(30, 30)), "thirty are");
    assert!(!drifted(&stop, &tally(200, 60)), "the same rate never reopens");
    assert!(drifted(&stop, &tally(400, 240)), "a rate that doubled does");
    assert!(drifted(&stop, &tally(400, 4)), "and one that vanished");
    let line = drift_line(0);
    assert_eq!(line, u64::MAX / LOCAL.style_drift_every as u64);
    assert_eq!(drift_line(u64::MAX / 2), u64::MAX / 2, "a form sampled above one in {} keeps its own rate for new units", LOCAL.style_drift_every);
}

#[test]
fn a_seen_set_survives_packing() {
    let seen = vec![9, 3, u64::MAX, 0, 77];
    assert_eq!(unpack(&pack(seen)), vec![0, 3, 9, 77, u64::MAX]);
    assert!(unpack("not base64").is_empty());
}

#[test]
fn thirty_thousand_paragraphs_in_one_form_take_a_few_hundred_calls_instead_of_six_thousand() {
    let mut rng = seeded(11);
    let rates: Vec<(&str, f64)> = options().take(196).map(|id| (id, rng.random_range(0.0..0.55))).collect();
    let mut rng = seeded(12);
    let truth: Vec<Vec<String>> = (0..30_000).map(|_| draw(&rates, &mut rng)).collect();
    let before = truth.len().div_ceil(BATCH);
    let run = simulate("deniz", &truth, 4);
    println!("style sampling, 30,000 paragraphs in long:self: {before} calls before, {} after (n = {})", run.calls, run.tally.n);
    assert!(run.stopped && run.calls <= 200 && run.tally.n <= LOCAL.style_max_sample, "{} calls, n = {}", run.calls, run.tally.n);
    let mut rng = seeded(13);
    let venera: Vec<Vec<String>> = (0..1_507).map(|_| draw(&rates, &mut rng)).collect();
    let small = simulate("venera", &venera, 4);
    println!("style sampling, 1,507 paragraphs: {} calls before, {} after (n = {})", venera.len().div_ceil(BATCH), small.calls, small.tally.n);
    assert!(small.calls < venera.len().div_ceil(BATCH));
}

mod integration {
    use super::*;
    use crate::style::store;

    fn data(tag: &str) -> crate::testing::TempData {
        let data = crate::testing::temp_data(tag);
        crate::db::set_setting(&data.conn().unwrap(), SEED, "fixed").unwrap();
        data
    }

    fn marked(i: usize, set: &[String]) -> String {
        format!("Birim {i} [{}].", set.join(" "))
    }

    fn truth_of(text: &str) -> Vec<String> {
        let inner = text.split('[').nth(1).and_then(|r| r.split(']').next()).unwrap_or_default();
        inner.split_whitespace().map(str::to_string).collect()
    }

    fn fill(conn: &Connection, from: usize, count: usize, rates: &[(&str, f64)], seed: u64) {
        let mut rng = seeded(seed);
        let paragraphs: Vec<String> = (from..from + count).map(|i| marked(i, &draw(rates, &mut rng))).collect();
        for chunk in paragraphs.chunks(200) {
            let id = format!("{:032x}", rng.random::<u128>());
            let when = crate::memory::resolve("2015", Some("1980-01-01")).unwrap();
            crate::memory::set_manual_text(conn, crate::memory::Book::Memories, &id, &when, &chunk.join("\n\n"), 3, 1).unwrap();
        }
    }

    struct Round {
        units: Vec<Unit>,
        batches: Vec<Batch>,
    }

    fn round(conn: &Connection, lanes: usize) -> Round {
        let (units, _) = store::sync_all(conn, 5).unwrap();
        let batches = plan(conn, &units, lanes).unwrap();
        Round { units, batches }
    }

    fn label(conn: &Connection, batches: &[Batch], written: &mut Vec<(String, i64)>) {
        for batch in batches {
            for unit in &batch.units {
                store::label(conn, unit, Some(&truth_of(&unit.text)), "test/model", 6).unwrap();
                written.push((unit.record_key.clone(), unit.ord));
            }
        }
        store::rebuild(conn).unwrap();
    }

    fn until_done(conn: &Connection, lanes: usize, written: &mut Vec<(String, i64)>) -> usize {
        let mut calls = 0;
        loop {
            let r = round(conn, lanes);
            if r.batches.is_empty() {
                return calls;
            }
            calls += r.batches.len();
            label(conn, &r.batches, written);
            checkpoint(conn, &r.units, &r.batches).unwrap();
        }
    }

    fn ranked(conn: &Connection) -> Vec<(u64, (String, i64))> {
        let seed = seed(conn).unwrap();
        let mut out: Vec<(u64, (String, i64))> = units::collect(conn).unwrap().iter().filter(|u| u.form == Some(Form::Own)).map(|u| (priority(&seed, FORM, u), (u.record_key.clone(), u.ord))).collect();
        out.sort();
        out
    }

    fn labelled(conn: &Connection) -> BTreeSet<(String, i64)> {
        conn.prepare("SELECT record_key, ord FROM style_labels").unwrap().query_map([], |r| Ok((r.get(0)?, r.get(1)?))).unwrap().map(Result::unwrap).collect()
    }

    fn is_prefix(conn: &Connection) -> bool {
        let done = labelled(conn);
        let order = ranked(conn);
        let count = order.iter().take_while(|(_, k)| done.contains(k)).count();
        count == done.len()
    }

    #[test]
    fn a_big_form_is_sampled_in_its_shuffled_order_and_stops_once_the_rule_holds() {
        let data = data("sample-big");
        let conn = data.conn().unwrap();
        fill(&conn, 0, 3_000, &spread(), 21);
        let mut written = Vec::new();
        let calls = until_done(&conn, 8, &mut written);
        let n = store::counts(&conn).unwrap()[FORM] as i64;
        assert!((880..=900 + 8 * BATCH as i64 + 20).contains(&n), "{n} of 3000 labelled");
        assert_eq!(calls, (n as usize).div_ceil(BATCH), "one call per five paragraphs");
        assert!(is_prefix(&conn), "the labelled paragraphs are the first ones of the shuffled order");
        assert_eq!(written.len(), labelled(&conn).len(), "no paragraph is labelled twice");
        let shape = shape(&conn, FORM).unwrap();
        let stop = shape.stop.expect("the form is sampled");
        assert!(settled(&stop.tally) && stop.tally.n == n);
        let share = shares(&conn).unwrap()[FORM];
        assert_eq!(share, Share { units: 3_000, labelled: n as usize, skipped: 0, needed: n as usize, pending: 0, sampled: true });
        let progress = store::progress(&conn, 7).unwrap();
        assert_eq!((progress.labelled, progress.needed, progress.total, progress.pending, progress.calls, progress.sampled, progress.forms), (n as usize, n as usize, 3_000, 0, 0, 1, 1));
        let overview = crate::style::overview(&conn, 7).unwrap();
        assert_eq!((overview.own.paragraphs, overview.own.needed, overview.own.units, overview.own.sampled), (n as usize, n as usize, 3_000, true));
        assert!(round(&conn, 8).batches.is_empty(), "a sampled form asks nothing more");
    }

    #[test]
    fn a_small_form_is_labelled_whole_and_never_called_sampled() {
        let data = data("sample-small");
        let conn = data.conn().unwrap();
        fill(&conn, 0, 40, &spread(), 22);
        let before = store::progress(&conn, 7).unwrap();
        assert_eq!((before.needed, before.pending, before.calls), (40, 40, 8), "the start estimate is the whole form");
        let mut written = Vec::new();
        assert_eq!(until_done(&conn, 4, &mut written), 8);
        assert_eq!(labelled(&conn).len(), 40);
        let share = shares(&conn).unwrap()[FORM];
        assert_eq!(share, Share { units: 40, labelled: 40, skipped: 0, needed: 40, pending: 0, sampled: false });
    }

    #[test]
    fn the_start_estimate_counts_the_sample_not_every_paragraph() {
        let data = data("sample-estimate");
        let conn = data.conn().unwrap();
        fill(&conn, 0, 3_000, &spread(), 23);
        let progress = store::progress(&conn, 7).unwrap();
        assert_eq!(progress.total, 3_000);
        assert!((891..=900).contains(&progress.needed) && progress.pending == progress.needed && progress.calls == progress.needed.div_ceil(BATCH), "{progress:?}");
    }

    #[test]
    fn a_cancelled_run_resumes_in_the_same_order_and_never_labels_a_paragraph_twice() {
        let data = data("sample-resume");
        let conn = data.conn().unwrap();
        fill(&conn, 0, 3_000, &spread(), 24);
        let mut written = Vec::new();
        for _ in 0..3 {
            let r = round(&conn, 8);
            label(&conn, &r.batches, &mut written);
            checkpoint(&conn, &r.units, &r.batches).unwrap();
        }
        let cut = round(&conn, 8);
        label(&conn, &cut.batches[..3], &mut written);
        assert!(is_prefix(&conn), "a cancel mid-round leaves the first paragraphs of the order");
        let resumed = round(&conn, 8);
        let done = labelled(&conn);
        assert!(resumed.batches.iter().flat_map(|b| &b.units).all(|u| !done.contains(&(u.record_key.clone(), u.ord))), "the resumed run asks only for paragraphs without a label");
        assert_eq!(resumed.batches[0].units[0].record_key, cut.batches[3].units[0].record_key, "and starts where the cancelled one stopped");
        until_done(&conn, 8, &mut written);
        assert_eq!(written.len(), labelled(&conn).len(), "no paragraph is labelled twice");
        let order: Vec<(String, i64)> = ranked(&conn).into_iter().map(|(_, k)| k).take(written.len()).collect();
        assert_eq!(written, order, "labels were written in the shuffled order from start to end");
        assert!(shape(&conn, FORM).unwrap().stop.is_some());
    }

    fn sampled_low(tag: &str) -> crate::testing::TempData {
        let data = data(tag);
        let conn = data.conn().unwrap();
        fill(&conn, 0, 5_000, &[("ENI-01.1", 0.1), ("ENI-04.1", 0.05), ("ENI-06.1", 0.02)], 31);
        let mut written = Vec::new();
        until_done(&conn, 8, &mut written);
        let stop = shape(&conn, FORM).unwrap().stop.expect("sampled");
        assert!(stop.frontier < u64::MAX / LOCAL.style_drift_every as u64, "this form was sampled below one in {}", LOCAL.style_drift_every);
        drop(conn);
        data
    }

    #[test]
    fn a_sampled_form_labels_one_in_ten_new_paragraphs_and_stays_closed_while_they_match() {
        let data = sampled_low("sample-steady");
        let conn = data.conn().unwrap();
        let before = labelled(&conn).len();
        fill(&conn, 5_000, 2_000, &[("ENI-01.1", 0.1), ("ENI-04.1", 0.05), ("ENI-06.1", 0.02)], 32);
        let first = round(&conn, 1_000);
        assert!(first.batches.iter().all(|b| b.kind == Kind::Drift));
        let picks: usize = first.batches.iter().map(|b| b.units.len()).sum();
        assert!((160..=240).contains(&picks), "about one in {} of 2000 new paragraphs: {picks}", LOCAL.style_drift_every);
        assert_eq!(shares(&conn).unwrap()[FORM].pending, picks, "the estimate names the drift samples");
        let mut written = Vec::new();
        label(&conn, &first.batches, &mut written);
        checkpoint(&conn, &first.units, &first.batches).unwrap();
        assert!(round(&conn, 1_000).batches.is_empty(), "matching drift samples keep the form closed");
        assert!(shape(&conn, FORM).unwrap().stop.is_some());
        assert_eq!(labelled(&conn).len(), before + picks);
    }

    #[test]
    fn drift_samples_that_moved_reopen_the_form_and_sampling_goes_on() {
        let data = sampled_low("sample-drift");
        let conn = data.conn().unwrap();
        fill(&conn, 5_000, 2_000, &[("ENI-01.1", 0.6), ("ENI-04.1", 0.05), ("ENI-06.1", 0.02)], 33);
        let first = round(&conn, 1_000);
        let mut written = Vec::new();
        label(&conn, &first.batches, &mut written);
        checkpoint(&conn, &first.units, &first.batches).unwrap();
        let next = round(&conn, 8);
        assert!(shape(&conn, FORM).unwrap().stop.is_none(), "the form reopens");
        assert!(!next.batches.is_empty() && next.batches.iter().all(|b| b.kind == Kind::Sample), "and sampling continues");
        until_done(&conn, 8, &mut written);
        let stop = shape(&conn, FORM).unwrap().stop.expect("sampled again");
        let mixed = population_of(&conn, "ENI-01.1");
        let (low, high) = interval(stop.tally.count("ENI-01.1"), stop.tally.n);
        assert!(low - 0.05 <= mixed && mixed <= high + 0.05, "the reopened estimate follows the whole form: {mixed} vs [{low}, {high}]");
    }

    fn population_of(conn: &Connection, id: &str) -> f64 {
        let all = units::collect(conn).unwrap();
        all.iter().filter(|u| truth_of(&u.text).iter().any(|s| s == id)).count() as f64 / all.len() as f64
    }

    #[test]
    fn the_style_block_from_a_sample_matches_the_one_from_every_paragraph() {
        let rates = [("ENI-01.1", 0.5), ("ENI-04.1", 0.3), ("ENI-06.1", 0.15), ("ENI-07.1", 0.08), ("SNI-10.1", 0.7), ("TNM-01.3", 0.9)];
        let full = data("sample-full");
        let part = data("sample-part");
        for d in [&full, &part] {
            fill(&d.conn().unwrap(), 0, 4_000, &rates, 41);
        }
        let conn = full.conn().unwrap();
        for unit in store::sync(&conn, 5).unwrap() {
            store::label(&conn, &unit, Some(&truth_of(&unit.text)), "test/model", 6).unwrap();
        }
        store::rebuild(&conn).unwrap();
        let sample = part.conn().unwrap();
        until_done(&sample, 8, &mut Vec::new());
        let n = store::counts(&sample).unwrap()[FORM] as i64;
        assert!(n < 1_000, "{n}");
        let count = |c: &Connection, id: &str| store::profile(c, FORM).unwrap().into_iter().find(|(o, _, _)| o == id).map(|(_, k, n)| (k, n));
        let rate = |c: &Connection, id: &str| count(c, id).map(|(k, n)| k as f64 / n as f64).unwrap_or(0.0);
        for (id, _) in rates {
            let (k, labelled) = count(&sample, id).unwrap_or((0, n));
            let (low, high) = interval(k, labelled);
            let full = rate(&conn, id);
            assert!(low <= full && full <= high, "{id}: full {full} outside the sample's interval [{low}, {high}] from {k} of {labelled}");
        }
        let habits = |c: &Connection| store::profile(c, FORM).unwrap().into_iter().filter(|(_, k, _)| *k >= HABIT).map(|(o, _, _)| o).collect::<BTreeSet<_>>();
        assert_eq!(habits(&conn), habits(&sample), "the same options reach the block");
        let draws = 4_000;
        let lines = |c: &Connection, seed: u64| {
            let mut rng = seeded(seed);
            let mut seen: BTreeMap<String, usize> = BTreeMap::new();
            for _ in 0..draws {
                for line in crate::style::block::lines(c, Form::Own, crate::i18n::Lang::En, &mut rng).unwrap().unwrap() {
                    *seen.entry(line).or_insert(0) += 1;
                }
            }
            seen
        };
        let (a, b) = (lines(&conn, 7), lines(&sample, 8));
        let keys: BTreeSet<&String> = a.keys().chain(b.keys()).collect();
        assert_eq!(a.keys().collect::<BTreeSet<_>>(), b.keys().collect::<BTreeSet<_>>(), "the same lines appear");
        for key in keys {
            let (fa, fb) = (a.get(key).copied().unwrap_or(0) as f64 / draws as f64, b.get(key).copied().unwrap_or(0) as f64 / draws as f64);
            let noise = 4.0 * (fa * (1.0 - fa) / draws as f64 * 2.0).sqrt();
            assert!((fa - fb).abs() <= width() + noise, "{key}: {fa} from every paragraph, {fb} from the sample");
        }
    }

    #[test]
    fn an_older_label_is_asked_again_before_anything_is_sampled() {
        let data = data("sample-version");
        let conn = data.conn().unwrap();
        fill(&conn, 0, 3_000, &spread(), 51);
        until_done(&conn, 8, &mut Vec::new());
        let n = labelled(&conn).len();
        conn.execute("UPDATE style_labels SET schema_version = schema_version - 1", []).unwrap();
        let r = round(&conn, 8);
        assert!(r.batches.iter().all(|b| b.kind == Kind::Relabel) && r.batches.iter().map(|b| b.units.len()).sum::<usize>() == n, "every old label is asked again, nothing else");
        let mut written = Vec::new();
        label(&conn, &r.batches, &mut written);
        checkpoint(&conn, &r.units, &r.batches).unwrap();
        until_done(&conn, 8, &mut written);
        assert!(is_prefix(&conn));
        assert!(shape(&conn, FORM).unwrap().stop.is_some());
        assert_eq!(written.len(), labelled(&conn).len(), "each paragraph was asked once for the new schema");
    }

    #[test]
    fn labels_made_before_sampling_stay_and_count_toward_the_sample() {
        let data = data("sample-legacy");
        let conn = data.conn().unwrap();
        fill(&conn, 0, 3_000, &spread(), 61);
        let units = store::sync(&conn, 5).unwrap();
        for unit in units.iter().take(500) {
            store::label(&conn, unit, Some(&truth_of(&unit.text)), "test/model", 6).unwrap();
        }
        store::rebuild(&conn).unwrap();
        let mut written = Vec::new();
        until_done(&conn, 8, &mut written);
        let done = labelled(&conn);
        assert!(units.iter().take(500).all(|u| done.contains(&(u.record_key.clone(), u.ord))), "every earlier label is kept");
        let n = store::counts(&conn).unwrap()[FORM];
        assert_eq!(n, 500 + written.len(), "and counts toward n");
        assert!(written.len() < 500, "so fewer new labels are needed: {}", written.len());
    }
}
