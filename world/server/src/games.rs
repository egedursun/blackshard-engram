use std::sync::OnceLock;

use serde::{Deserialize, Serialize};

use crate::life::Seeded;
use crate::minigames::level::Level;
use crate::rules::games as rules;
use crate::text::games as words;

pub const SOURCE: &str = include_str!("../../assets/games.json");

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Form {
    Beat,
    Lost,
    Draw,
    Practice,
    Checkout,
    Max,
    Best,
    Level,
    Points,
    Record,
    Place,
    Count,
    Resign,
    Resigned,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Draws {
    Range(Form, u32, u32),
    Points(u32, u32),
    Duel,
    Sports,
    Rounds(u32),
}

#[derive(Clone, Debug, Deserialize, PartialEq, Eq)]
pub struct Named {
    pub tr: String,
    pub en: String,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Eq)]
pub struct Genre {
    pub id: String,
    pub name: Named,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Eq)]
pub struct Catalog {
    pub genres: Vec<Genre>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Asked {
    pub title: Option<String>,
    pub genre: Option<&'static str>,
    pub size: Option<u8>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Score {
    pub form: Form,
    #[serde(default)]
    pub a: u32,
    #[serde(default)]
    pub b: u32,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Played {
    pub kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub genre: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(default)]
    pub robot: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub score: Option<Score>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub size: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub level: Option<Level>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub foe: Option<Level>,
}

impl Played {
    pub fn new(kind: &str, genre: Option<&str>, title: Option<String>) -> Played {
        Played {
            kind: kind.to_string(),
            genre: genre.map(str::to_string),
            title,
            robot: false,
            score: None,
            size: None,
            level: None,
            foe: None,
        }
    }

    pub fn stored(&self) -> String {
        serde_json::to_string(self).unwrap_or_default()
    }

    pub fn parse(text: &str) -> Option<Played> {
        serde_json::from_str(text).ok()
    }
}

pub fn parse(text: &str) -> Result<Catalog, String> {
    serde_json::from_str::<Catalog>(text).map_err(|e| e.to_string())
}

pub fn catalog() -> &'static Catalog {
    static CATALOG: OnceLock<Catalog> = OnceLock::new();
    CATALOG.get_or_init(|| parse(SOURCE).expect("assets/games.json parses"))
}

pub fn genre_ids() -> Vec<&'static str> {
    catalog().genres.iter().map(|g| g.id.as_str()).collect()
}

pub fn genre_id(id: &str) -> Option<&'static str> {
    catalog().genres.iter().map(|g| g.id.as_str()).find(|g| *g == id)
}

pub fn pick_genre(rng: &mut Seeded) -> Option<&'static str> {
    let all = genre_ids();
    all.get(rng.below(all.len())).copied()
}

pub fn clean_title(text: &str) -> Option<String> {
    crate::books::clean(text, rules::TITLE_CHARS)
}

pub fn is_game(kind: &str) -> bool {
    rules::KINDS.contains(&kind)
}

pub fn is_duel(kind: &str) -> bool {
    rules::DUELS.contains(&kind)
}

pub fn go_size(size: u8) -> Option<u8> {
    rules::GO_SIZES.iter().map(|(s, _)| *s).find(|s| *s == size)
}

pub fn pick_go_size(rng: &mut Seeded) -> u8 {
    rng.weighted(&rules::GO_SIZES).unwrap_or(rules::GO_SIZES[0].0)
}

pub fn table_view(p: &Played) -> Option<crate::protocol::BoardView> {
    let size = usize::from(p.size.filter(|_| p.kind == rules::GO)?);
    Some(crate::protocol::BoardView {
        game: rules::GO.to_string(),
        color: if p.robot { "black" } else { "white" }.to_string(),
        cells: vec![String::new(); size * size],
        mine: Vec::new(),
        theirs: Vec::new(),
        moved: None,
        ply: 0,
        skill: None,
        never: None,
    })
}

fn rank(level: Option<Level>) -> usize {
    level.and_then(|l| Level::ALL.iter().position(|x| *x == l)).unwrap_or(rules::GO_LEVEL_DEFAULT)
}

pub fn go_win_chance(mine: Option<Level>, foe: Option<Level>) -> f64 {
    let gap = rank(mine) as f64 - rank(foe) as f64;
    1.0 / (1.0 + (-rules::GO_EDGE_PER_LEVEL * gap).exp())
}

pub fn meet(p: &mut Played, rng: &mut Seeded) {
    if p.kind == rules::GO && p.robot && p.foe.is_none() {
        p.foe = Level::ALL.get(rng.below(Level::ALL.len())).copied();
    }
}

fn go_score(p: &Played, rng: &mut Seeded) -> Score {
    if !p.robot {
        return score(Form::Practice, within(rng, rules::GO_PROBLEMS), 0);
    }
    let won = (rng.below(1000) as f64) < go_win_chance(p.level, p.foe) * 1000.0;
    let gap = rank(p.level).abs_diff(rank(p.foe));
    let quit = if gap >= rules::GO_RESIGN_GAP {
        rules::GO_RESIGN_PERMILLE.1
    } else {
        rules::GO_RESIGN_PERMILLE.0
    };
    if (rng.below(1000) as u32) < quit {
        return score(if won { Form::Resign } else { Form::Resigned }, 0, 0);
    }
    let size = p.size.unwrap_or(rules::GO_SIZES[0].0);
    let most = rules::GO_MARGIN_HALVES
        .iter()
        .find(|(s, _)| *s == size)
        .map_or(rules::GO_MARGIN_HALVES[0].1, |(_, h)| *h)
        / 2;
    let span = (most * (gap as u32 + 1) / 3).clamp(2, most);
    let halves = 2 * rng.below(span as usize) as u32 + 1;
    score(if won { Form::Beat } else { Form::Lost }, halves, 0)
}

pub fn screen(genre: &'static str) -> crate::tv::Show {
    crate::tv::Show {
        channel: rules::CHANNEL,
        program: genre,
        lines: crate::tv::Lines::default(),
    }
}

fn within(rng: &mut Seeded, (lo, hi): (u32, u32)) -> u32 {
    lo + rng.below((hi - lo + 1) as usize) as u32
}

fn stepped(rng: &mut Seeded, (lo, hi): (u32, u32)) -> u32 {
    let step = rules::POINTS_STEP;
    within(rng, (lo / step, hi / step)) * step
}

fn form_of(rng: &mut Seeded, forms: &[(Form, u64)]) -> Form {
    rng.weighted(forms).unwrap_or(forms[0].0)
}

fn score(form: Form, a: u32, b: u32) -> Score {
    Score { form, a, b }
}

fn won(rng: &mut Seeded) -> bool {
    rng.below(2) == 0
}

fn match_to(rng: &mut Seeded, to: u32, deuce: bool) -> Score {
    let loser = rng.below(to as usize) as u32;
    let winner = if deuce && loser + 1 == to { to + 1 } else { to };
    if won(rng) {
        score(Form::Beat, winner, loser)
    } else {
        score(Form::Lost, loser, winner)
    }
}

fn rounds(rng: &mut Seeded, best: u32) -> Score {
    let other = rng.below(best as usize) as u32;
    if won(rng) {
        score(Form::Beat, best, other)
    } else {
        score(Form::Lost, other, best)
    }
}

fn genre_score(genre: &str, rng: &mut Seeded) -> Option<Score> {
    let (_, draws) = rules::GENRES.iter().find(|(g, _)| *g == genre)?;
    Some(match *draws {
        Draws::Range(form, lo, hi) => score(form, within(rng, (lo, hi)), 0),
        Draws::Points(lo, hi) => score(Form::Points, stepped(rng, (lo, hi)), 0),
        Draws::Duel => score(if won(rng) { Form::Beat } else { Form::Lost }, 0, 0),
        Draws::Rounds(best) => rounds(rng, best),
        Draws::Sports => match form_of(rng, &rules::SPORTS_FORMS) {
            Form::Draw => {
                let g = rng.below(rules::SPORTS_DRAW_GOALS as usize + 1) as u32;
                score(Form::Draw, g, g)
            }
            form => {
                let w = within(rng, (1, rules::SPORTS_GOALS));
                let l = rng.below(w as usize) as u32;
                if form == Form::Beat {
                    score(Form::Beat, w, l)
                } else {
                    score(Form::Lost, l, w)
                }
            }
        },
    })
}

pub fn draw(p: &Played, rng: &mut Seeded) -> Option<Score> {
    Some(match (p.kind.as_str(), p.robot) {
        (rules::TABLE_TENNIS, true) => match_to(rng, rules::TABLE_TENNIS_TO, true),
        (rules::FOOSBALL, true) => match_to(rng, rules::FOOSBALL_TO, false),
        (rules::POOL, true) => {
            let left = within(rng, (1, rules::POOL_BALLS));
            score(if won(rng) { Form::Beat } else { Form::Lost }, left, 0)
        }
        (rules::TABLE_TENNIS, false) => score(Form::Practice, within(rng, rules::BOUNCES), 0),
        (rules::FOOSBALL, false) => score(Form::Practice, within(rng, rules::SHOTS), 0),
        (rules::POOL, false) => score(Form::Practice, within(rng, rules::POTTED), 0),
        (rules::DARTS, _) => match form_of(rng, &rules::DARTS_FORMS) {
            Form::Checkout => score(Form::Checkout, within(rng, rules::CHECKOUT_DARTS), 0),
            Form::Best => score(Form::Best, within(rng, rules::BEST_VISIT), 0),
            form => score(form, 0, 0),
        },
        (rules::ARCADE, _) => match form_of(rng, &rules::ARCADE_FORMS) {
            Form::Level => score(Form::Level, within(rng, rules::ARCADE_LEVEL), 0),
            Form::Points => score(Form::Points, stepped(rng, rules::ARCADE_POINTS), 0),
            form => score(form, 0, 0),
        },
        (rules::PINBALL, _) => match form_of(rng, &rules::PINBALL_FORMS) {
            Form::Points => score(Form::Points, stepped(rng, rules::PINBALL_POINTS), 0),
            form => score(form, 0, 0),
        },
        (rules::GO, _) => go_score(p, rng),
        (rules::VIDEO_GAME, _) => return genre_score(p.genre.as_deref()?, rng),
        _ => return None,
    })
}

fn grouped(n: u32, sep: char) -> String {
    let digits = n.to_string();
    let mut out = String::new();
    for (k, c) in digits.chars().enumerate() {
        if k > 0 && (digits.len() - k).is_multiple_of(3) {
            out.push(sep);
        }
        out.push(c);
    }
    out
}

fn ordinal(n: u32) -> String {
    let suffix = match (n % 10, n % 100) {
        (_, 11..=13) => words::ORDINALS[0],
        (1, _) => words::ORDINALS[1],
        (2, _) => words::ORDINALS[2],
        (3, _) => words::ORDINALS[3],
        _ => words::ORDINALS[0],
    };
    format!("{n}{suffix}")
}

fn fill(template: &str, s: &Score, sep: char) -> String {
    template
        .replace("{a}", &s.a.to_string())
        .replace("{b}", &s.b.to_string())
        .replace("{n}", &grouped(s.a, sep))
        .replace("{ord}", &ordinal(s.a))
}

fn halves(n: u32, sep: char) -> String {
    if n % 2 == 1 {
        format!("{}{sep}5", n / 2)
    } else {
        (n / 2).to_string()
    }
}

fn go_told(p: &Played, s: &Score) -> Option<(String, String)> {
    let (tr, en) = words::pastime(&p.kind, s.form)?;
    let size = p.size?.to_string();
    let (tr_dec, en_dec) = words::DECIMAL;
    let foe = |l: crate::text::Lang| p.foe.map(|f| l.pick(crate::text::minigames::game_words(f.name()))).unwrap_or_default();
    let with = |t: &str, dec: char, l: crate::text::Lang| {
        let (tr_sep, _) = words::GROUPING;
        fill(t, s, tr_sep)
            .replace("{size}", &size)
            .replace("{half}", &halves(s.a, dec))
            .replace("{foe}", foe(l))
    };
    if p.robot && p.foe.is_none() {
        return None;
    }
    Some((with(tr, tr_dec, crate::text::Lang::Tr), with(en, en_dec, crate::text::Lang::En)))
}

pub fn told(p: &Played) -> Option<(String, String)> {
    let s = p.score?;
    let (tr_sep, en_sep) = words::GROUPING;
    if p.kind == rules::GO {
        return go_told(p, &s);
    }
    if p.kind != rules::VIDEO_GAME {
        let (tr, en) = words::pastime(&p.kind, s.form)?;
        return Some((fill(tr, &s, tr_sep), fill(en, &s, en_sep)));
    }
    let genre = p.genre.as_deref()?;
    let (rt, re) = words::result(genre, s.form)?;
    let (gt, ge) = match &p.title {
        Some(t) => (words::TITLED.0.replace("{title}", t), words::TITLED.1.replace("{title}", t)),
        None => {
            let (gt, ge) = words::genre(genre)?;
            (gt.to_string(), ge.to_string())
        }
    };
    let (pt, pe) = words::PLAYED;
    Some((
        pt.replace("{result}", &fill(rt, &s, tr_sep)).replace("{game}", &gt),
        pe.replace("{result}", &fill(re, &s, en_sep)).replace("{game}", &ge),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    const SEEDS: u64 = 4000;

    fn played(kind: &str, genre: Option<&str>, robot: bool) -> Played {
        Played {
            robot,
            ..Played::new(kind, genre, None)
        }
    }

    fn scores(p: &Played) -> Vec<Score> {
        (0..SEEDS).map(|n| draw(p, &mut Seeded::new(n, 7)).expect("a score")).collect()
    }

    fn win_rate(all: &[Score]) -> f64 {
        let won = all.iter().filter(|s| s.form == Form::Beat).count() as f64;
        let lost = all.iter().filter(|s| s.form == Form::Lost).count() as f64;
        won / (won + lost)
    }

    #[test]
    fn the_catalog_lists_the_eighteen_genres_of_the_spec_with_their_words() {
        assert_eq!(
            genre_ids(),
            [
                "platform",
                "racing",
                "action",
                "adventure",
                "rpg",
                "strategy",
                "simulation",
                "farming",
                "city_building",
                "sports",
                "fighting",
                "shooter",
                "survival",
                "horror",
                "puzzle",
                "rhythm",
                "card",
                "retro_arcade",
            ]
        );
        for g in genre_ids() {
            assert!(words::genre(g).is_some(), "{g} has its words");
            assert!(rules::GENRES.iter().any(|(id, _)| *id == g), "{g} has its draws");
        }
        assert_eq!(rules::GENRES.len(), 18);
        assert_eq!(genre_id("racing"), Some("racing"));
        assert_eq!(genre_id("yarış"), None);
        assert!(!crate::tv::ids().contains(&rules::CHANNEL), "the game screen is no tv channel");
    }

    #[test]
    fn games_against_the_robot_are_fair_and_their_scores_follow_the_rules_of_each_game() {
        for kind in rules::DUELS.into_iter().filter(|k| *k != rules::GO) {
            let all = scores(&played(kind, None, true));
            let rate = win_rate(&all);
            assert!((0.45..=0.55).contains(&rate), "{kind}: {rate}");
            for s in &all {
                assert!(matches!(s.form, Form::Beat | Form::Lost), "{kind}: {s:?}");
                let (mine, theirs) = (s.a, s.b);
                match kind {
                    rules::TABLE_TENNIS => {
                        let (w, l) = if s.form == Form::Beat { (mine, theirs) } else { (theirs, mine) };
                        assert!(w == 11 && l <= 9 || w == 12 && l == 10, "{s:?}");
                    }
                    rules::FOOSBALL => {
                        let (w, l) = if s.form == Form::Beat { (mine, theirs) } else { (theirs, mine) };
                        assert!(w == 10 && l < 10, "{s:?}");
                    }
                    _ => assert!((1..=7).contains(&s.a), "{s:?}"),
                }
            }
        }
    }

    #[test]
    fn practice_darts_arcade_and_pinball_stay_in_their_ranges_and_show_every_form() {
        for kind in rules::DUELS.into_iter().filter(|k| *k != rules::GO) {
            for s in scores(&played(kind, None, false)) {
                assert_eq!(s.form, Form::Practice, "{kind}");
                match kind {
                    rules::TABLE_TENNIS => assert!((200..=900).contains(&s.a), "{s:?}"),
                    rules::FOOSBALL => assert!((5..=30).contains(&s.a), "{s:?}"),
                    _ => assert!((10..=40).contains(&s.a), "{s:?}"),
                }
            }
        }
        let forms = |kind: &str| -> Vec<Form> {
            let mut f: Vec<Form> = scores(&played(kind, None, false)).iter().map(|s| s.form).collect();
            f.sort_by_key(|f| format!("{f:?}"));
            f.dedup();
            f
        };
        assert_eq!(forms(rules::DARTS), [Form::Best, Form::Checkout, Form::Max]);
        assert_eq!(forms(rules::ARCADE), [Form::Level, Form::Points, Form::Record]);
        assert_eq!(forms(rules::PINBALL), [Form::Points, Form::Record]);
        for s in scores(&played(rules::DARTS, None, false)) {
            match s.form {
                Form::Checkout => assert!((12..=30).contains(&s.a)),
                Form::Best => assert!((60..=140).contains(&s.a)),
                _ => assert_eq!(s.a, 0),
            }
        }
        for s in scores(&played(rules::PINBALL, None, false)) {
            assert!(s.form == Form::Record || ((20_000..=500_000).contains(&s.a) && s.a % 10 == 0), "{s:?}");
        }
        let records = scores(&played(rules::PINBALL, None, false)).iter().filter(|s| s.form == Form::Record).count();
        assert!(records * 20 < SEEDS as usize * 3, "a record stays occasional: {records}");
    }

    #[test]
    fn every_genre_draws_a_result_that_has_its_words_and_win_or_loss_genres_are_fair() {
        for g in genre_ids() {
            let all = scores(&played(rules::VIDEO_GAME, Some(g), false));
            for s in &all {
                assert!(
                    told(&Played {
                        score: Some(*s),
                        ..played(rules::VIDEO_GAME, Some(g), false)
                    })
                    .is_some(),
                    "{g}: {s:?}"
                );
            }
            if all.iter().any(|s| s.form == Form::Beat) {
                let rate = win_rate(&all);
                assert!((0.45..=0.55).contains(&rate), "{g}: {rate}");
            }
        }
        let racing = scores(&played(rules::VIDEO_GAME, Some("racing"), false));
        assert!(racing.iter().all(|s| s.form == Form::Place && (1..=8).contains(&s.a)));
        let sports = scores(&played(rules::VIDEO_GAME, Some("sports"), false));
        assert!(sports.iter().all(|s| match s.form {
            Form::Beat => s.a > s.b,
            Form::Lost => s.a < s.b,
            Form::Draw => s.a == s.b,
            _ => false,
        }));
        assert_eq!(draw(&played(rules::VIDEO_GAME, None, false), &mut Seeded::new(1, 1)), None);
    }

    fn go(level: Option<Level>, foe: Option<Level>, size: u8) -> Played {
        Played {
            robot: true,
            size: Some(size),
            level,
            foe,
            ..Played::new(rules::GO, None, None)
        }
    }

    fn won(all: &[Score]) -> f64 {
        all.iter().filter(|s| matches!(s.form, Form::Beat | Form::Resign)).count() as f64 / all.len() as f64
    }

    #[test]
    fn go_against_a_robot_is_weighted_by_the_engrams_level_against_the_robots_and_never_asks_anything() {
        let even = scores(&go(Some(Level::Intermediate), Some(Level::Intermediate), 19));
        assert!((0.45..=0.55).contains(&won(&even)), "{}", won(&even));
        let none = scores(&go(None, Some(Level::Intermediate), 13));
        assert!((0.45..=0.55).contains(&won(&none)), "no stated level counts as the middle one: {}", won(&none));
        let master = won(&scores(&go(Some(Level::Master), Some(Level::Beginner), 9)));
        let beginner = won(&scores(&go(Some(Level::Beginner), Some(Level::Master), 9)));
        assert!(master > 0.95 && beginner < 0.05, "{master} {beginner}");
        let mut last = 0.0;
        for mine in Level::ALL {
            let rate = won(&scores(&go(Some(mine), Some(Level::Casual), 19)));
            assert!(rate > last, "{mine:?}: {rate} after {last}");
            last = rate;
        }
        for size in [9u8, 13, 19] {
            let most = rules::GO_MARGIN_HALVES.iter().find(|(s, _)| *s == size).unwrap().1;
            for s in scores(&go(Some(Level::Advanced), Some(Level::Casual), size)) {
                match s.form {
                    Form::Beat | Form::Lost => assert!(s.a % 2 == 1 && s.a < most, "{size}: {s:?}"),
                    Form::Resign | Form::Resigned => assert_eq!(s.a, 0),
                    _ => panic!("{s:?}"),
                }
            }
        }
        let gap = scores(&go(Some(Level::Master), Some(Level::Beginner), 19))
            .iter()
            .filter(|s| s.form == Form::Resign)
            .count();
        let close = scores(&go(Some(Level::Casual), Some(Level::Casual), 19))
            .iter()
            .filter(|s| matches!(s.form, Form::Resign | Form::Resigned))
            .count();
        assert!(gap > close, "a lopsided game ends in a resignation more often: {gap} {close}");
        let alone = scores(&Played {
            robot: false,
            ..go(None, None, 9)
        });
        assert!(alone.iter().all(|s| s.form == Form::Practice && (4..=18).contains(&s.a)));
    }

    #[test]
    fn the_robot_gets_a_random_level_once_and_the_board_size_is_one_of_the_three() {
        let mut seen = std::collections::BTreeSet::new();
        for n in 0..400 {
            let mut p = go(Some(Level::Casual), None, 9);
            let mut rng = Seeded::new(n, 3);
            meet(&mut p, &mut rng);
            let foe = p.foe.expect("the robot has a level");
            meet(&mut p, &mut rng);
            assert_eq!(p.foe, Some(foe), "met once");
            seen.insert(foe.as_str());
            assert!([9, 13, 19].contains(&pick_go_size(&mut rng)));
        }
        assert_eq!(seen.len(), 5, "every level comes up");
        let mut alone = Played {
            robot: false,
            ..go(None, None, 9)
        };
        meet(&mut alone, &mut Seeded::new(1, 1));
        assert_eq!(alone.foe, None, "no robot, no level");
        assert_eq!(go_size(13), Some(13));
        assert_eq!(go_size(11), None);
        let view = table_view(&go(None, None, 13)).unwrap();
        assert_eq!((view.game.as_str(), view.cells.len(), view.moved), ("go", 169, None));
        assert!(table_view(&Played::new(rules::POOL, None, None)).is_none());
    }

    #[test]
    fn a_go_result_is_a_first_person_fact_with_the_size_the_margin_and_the_robots_level() {
        let with = |form: Form, a: u32| {
            told(&Played {
                score: Some(Score { form, a, b: 0 }),
                ..go(Some(Level::Advanced), Some(Level::Intermediate), 13)
            })
            .unwrap()
        };
        assert_eq!(
            with(Form::Beat, 9),
            (
                "13×13 tahtada bir robotla Go oynadım ve 4,5 puan farkla kazandım. Robotun seviyesi: Orta.".into(),
                "I played Go with a robot on a 13×13 board and won by 4.5 points. The robot's level: Intermediate.".into()
            )
        );
        assert_eq!(
            with(Form::Lost, 1).1,
            "I played Go with a robot on a 13×13 board and lost by 0.5 points. The robot's level: Intermediate."
        );
        assert_eq!(
            with(Form::Resign, 0).0,
            "13×13 tahtada bir robotla Go oynadım; robot oyunu terk etti ve ben kazandım. Robotun seviyesi: Orta."
        );
        assert_eq!(
            with(Form::Resigned, 0).1,
            "I played Go with a robot on a 13×13 board and resigned. The robot's level: Intermediate."
        );
        let alone = told(&Played {
            robot: false,
            score: Some(Score {
                form: Form::Practice,
                a: 7,
                b: 0,
            }),
            ..go(None, None, 9)
        })
        .unwrap();
        assert_eq!(
            alone,
            (
                "9×9 Go tahtasında tek başıma 7 yaşam-ölüm problemi çözdüm.".into(),
                "I solved 7 life-and-death problems on a 9×9 Go board on my own.".into()
            )
        );
        let back = Played::parse(&go(Some(Level::Master), Some(Level::Beginner), 19).stored()).unwrap();
        assert_eq!((back.size, back.level, back.foe), (Some(19), Some(Level::Master), Some(Level::Beginner)));
        assert!(
            !Played::new(rules::POOL, None, None).stored().contains("size"),
            "other games keep their stored shape"
        );
        for (tr, en) in [with(Form::Beat, 3), with(Form::Resigned, 0), alone] {
            for w in ["should", "must", "try", "gerek", "olmalı"] {
                assert!(!tr.contains(w) && !en.contains(w), "{w}");
            }
        }
    }

    fn line(kind: &str, genre: Option<&str>, title: Option<&str>, form: Form, a: u32, b: u32) -> (String, String) {
        told(&Played {
            score: Some(Score { form, a, b }),
            ..Played::new(kind, genre, title.map(str::to_string))
        })
        .expect("a line")
    }

    #[test]
    fn every_result_is_a_first_person_fact_in_turkish_and_english() {
        assert_eq!(
            line("table_tennis", None, None, Form::Beat, 11, 7),
            ("Masa tenisinde robotu 11-7 yendim.".into(), "I beat the robot 11-7 at table tennis.".into())
        );
        assert_eq!(
            line("table_tennis", None, None, Form::Lost, 10, 12),
            (
                "Masa tenisinde robota 10-12 yenildim.".into(),
                "I lost 10-12 to the robot at table tennis.".into()
            )
        );
        assert_eq!(line("foosball", None, None, Form::Beat, 10, 6).0, "Langırtta robotu 10-6 yendim.");
        assert_eq!(
            line("pool", None, None, Form::Beat, 3, 0),
            (
                "Bilardoda robotu bir 8 top oyununda yendim; robotun 3 topu masada kalmıştı.".into(),
                "I beat the robot at a rack of 8-ball with 3 of its balls still on the table.".into()
            )
        );
        assert_eq!(
            line("pool", None, None, Form::Practice, 24, 0).1,
            "I practised pool on my own and potted 24 balls."
        );
        assert_eq!(
            line("table_tennis", None, None, Form::Practice, 431, 0).0,
            "Masa tenisinde tek başıma topu raketle sektirdim ve 431 kez düşürmeden vurdum."
        );
        assert_eq!(
            line("darts", None, None, Form::Max, 0, 0),
            ("Dartta 180 yaptım.".into(), "I hit a 180 at darts.".into())
        );
        assert_eq!(
            line("darts", None, None, Form::Checkout, 18, 0),
            ("Dartta 501'i 18 okta bitirdim.".into(), "I checked out 501 in 18 darts.".into())
        );
        assert_eq!(
            line("pinball", None, None, Form::Points, 1_234_560, 0),
            ("Pinballda 1.234.560 puan yaptım.".into(), "I scored 1,234,560 points at pinball.".into())
        );
        assert_eq!(
            line("pinball", None, None, Form::Record, 0, 0),
            ("Pinballda rekor kırdım.".into(), "I set a new record at pinball.".into())
        );
        assert_eq!(
            line("arcade", None, None, Form::Level, 4, 0),
            ("Arcade makinesinde 4. bölüme geldim.".into(), "I reached level 4 on the arcade cabinet.".into())
        );
        assert_eq!(
            line("video_game", Some("racing"), None, Form::Place, 3, 0),
            (
                "Konsolda bir yarış oyunu oynadım ve yarışı 3. bitirdim.".into(),
                "I played a racing game on the console and finished the race 3rd.".into()
            )
        );
        assert_eq!(
            line("video_game", Some("racing"), Some("Uzay Rallisi"), Form::Place, 1, 0),
            (
                "Konsolda «Uzay Rallisi» oynadım ve yarışı 1. bitirdim.".into(),
                "I played “Uzay Rallisi” on the console and finished the race 1st.".into()
            )
        );
        assert_eq!(
            line("video_game", Some("farming"), None, Form::Count, 12, 0).0,
            "Konsolda bir çiftlik oyunu oynadım ve hasadı toplayıp 12 sandık ürün sattım."
        );
        assert_eq!(
            line("video_game", Some("fighting"), None, Form::Beat, 2, 1).1,
            "I played a fighting game on the console and won the fight 2-1."
        );
        assert_eq!(
            line("video_game", Some("platform"), None, Form::Level, 4, 0).0,
            "Konsolda bir platform oyunu oynadım ve 4. bölüme geldim."
        );
        assert_eq!(
            line("video_game", Some("city_building"), None, Form::Points, 12_500, 0),
            (
                "Konsolda bir şehir kurma oyunu oynadım ve şehrimin nüfusunu 12.500 kişiye çıkardım.".into(),
                "I played a city-building game on the console and grew my city to a population of 12,500.".into()
            )
        );
        for (n, ord) in [(1, "1st"), (2, "2nd"), (3, "3rd"), (4, "4th"), (11, "11th"), (12, "12th"), (21, "21st")] {
            assert_eq!(ordinal(n), ord);
        }
        assert_eq!(told(&played("pool", None, true)), None, "no score, no result line");
    }

    #[test]
    fn a_named_game_keeps_its_title_in_the_facts_and_the_screen_only_shows_the_genre() {
        assert_eq!(clean_title("  «Uzay   Rallisi» "), Some("Uzay Rallisi".into()));
        assert_eq!(clean_title("   "), None);
        assert_eq!(clean_title(&"x".repeat(rules::TITLE_CHARS + 1)), None);
        let p = Played::new(rules::VIDEO_GAME, Some("horror"), Some("Gece Evi".into()));
        let back = Played::parse(&p.stored()).unwrap();
        assert_eq!(back, p);
        let s = screen("horror");
        assert_eq!((s.channel, s.program), ("game", "horror"));
        assert!(s.lines.is_empty());
        let mut seen = std::collections::BTreeSet::new();
        let mut rng = Seeded::new(3, 3);
        for _ in 0..500 {
            seen.insert(pick_genre(&mut rng).unwrap());
        }
        assert_eq!(seen.len(), 18, "the World picks every genre over time");
    }
}
