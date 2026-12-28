use std::collections::BTreeSet;

use crate::life::{self, Class, Kind, EXERCISE, EXERCISES, NAP, READ};
use crate::rules::chores::{CHORES, CHORE_ITEMS, CHORE_MS, CHORE_STOPS};
use crate::rules::{ALCOHOL_KINDS, CARE_KINDS, FACIAL_HAIR_KINDS, LEISURE_MS, LEISURE_SPAN_MS, LEISURE_WEIGHTS, LIFE_MS, RULES, WOKEN_BY_A_JOB};
use crate::text::Lang;

struct Place {
    name: &'static str,
    file: &'static str,
    wants: fn(&Kind) -> bool,
    has: fn(&Kind) -> bool,
}

fn every(_: &Kind) -> bool {
    true
}

fn pastime(k: &Kind) -> bool {
    life::LEISURE.iter().any(|(n, _)| *n == k.name)
}

fn chore(k: &Kind) -> bool {
    k.class == Class::Chore
}

fn staged(k: &Kind) -> bool {
    life::is_staged(k.name)
}

fn live(k: &Kind) -> bool {
    !life::is_staged(k.name)
}

fn worded(pair: (&str, &str)) -> bool {
    !pair.0.trim().is_empty() && !pair.1.trim().is_empty()
}

fn live_types() -> Vec<String> {
    let tools = crate::living::tools(&RULES, Lang::Tr);
    let live = tools.iter().find(|t| t.name == crate::living::LIVE).expect("the live tool");
    live.input_schema["properties"]["activities"]["items"]["properties"]["type"]["enum"]
        .as_array()
        .expect("the live type enum")
        .iter()
        .filter_map(|v| v.as_str().map(str::to_string))
        .collect()
}

fn spots(k: &Kind) -> Vec<(Option<&'static str>, &'static crate::layout::Item)> {
    let variants: Vec<Option<&'static str>> = if k.name == EXERCISE {
        EXERCISES.iter().map(|(v, _)| Some(*v)).collect()
    } else {
        vec![None]
    };
    variants
        .into_iter()
        .flat_map(|v| life::spots_of(k.name, v).into_iter().map(move |c| (v, c)))
        .collect()
}

fn playable(k: &Kind) -> bool {
    let all = spots(k);
    !all.is_empty()
        && all.iter().all(|(v, copy)| {
            let mut tried: Vec<Option<&str>> = vec![*v];
            tried.extend(life::variants(k.name).into_iter().filter(|x| x.is_some()));
            tried.iter().any(|t| crate::anims::get(&life::act_anim(k.name, *t, Some(copy))).is_some())
        })
}

const PLACES: &[Place] = &[
    Place {
        name: "a done and a cut line (past and noun, tr and en)",
        file: "text.rs PHRASES or text/chores.rs CHORE_PHRASES",
        wants: every,
        has: |k| crate::text::phrase_of(k.name).is_some_and(|p| worded(p.past) && worded(p.noun)),
    },
    Place {
        name: "a doing line for the here facts and the story (tr and en)",
        file: "text/here.rs DOING",
        wants: every,
        has: |k| crate::text::here::doing(k.name).is_some_and(worded),
    },
    Place {
        name: "a duration",
        file: "rules.rs LIFE_MS or LEISURE_MS, rules/chores.rs CHORE_MS",
        wants: every,
        has: |k| life::base_ms(k.name) > 0,
    },
    Place {
        name: "an item or spot in the house",
        file: "life.rs tables and layout/ev-yerlesimi.json",
        wants: every,
        has: |k| !spots(k).is_empty(),
    },
    Place {
        name: "a move the body plays at every spot",
        file: "assets/animations.json (src/anim/ekb.ts)",
        wants: every,
        has: playable,
    },
    Place {
        name: "an engine weight per part of the day",
        file: "rules.rs LEISURE_WEIGHTS",
        wants: pastime,
        has: |k| LEISURE_WEIGHTS.iter().any(|(n, _)| *n == k.name),
    },
    Place {
        name: "a random span for games and hobbies",
        file: "rules.rs LEISURE_SPAN_MS",
        wants: |k| crate::games::is_game(k.name) || crate::hobby::is_hobby(k.name),
        has: |k| life::span_ms(k.name).is_some(),
    },
    Place {
        name: "a queued name",
        file: "text/here.rs QUEUED",
        wants: staged,
        has: |k| crate::text::here::queued_name(k.name).is_some_and(worded),
    },
    Place {
        name: "a type in the live tool schema",
        file: "living.rs tools()",
        wants: live,
        has: |k| live_types().iter().any(|t| t == k.name),
    },
    Place {
        name: "a chore rule",
        file: "rules/chores.rs CHORES",
        wants: chore,
        has: |k| CHORES.iter().any(|c| c.id == k.name),
    },
    Place {
        name: "a chore name and its seen lines",
        file: "text/chores.rs CHORE_TEXTS",
        wants: chore,
        has: |k| crate::text::chores::chore_text(k.name).is_some(),
    },
    Place {
        name: "a worked-part line",
        file: "text/chores.rs CHORE_PARTS",
        wants: chore,
        has: |k| crate::text::chores::chore_part(k.name).is_some_and(worded),
    },
];

#[test]
fn every_kind_in_the_table_is_handled_in_every_place_it_must_be() {
    let mut missing = Vec::new();
    for k in life::kinds() {
        for p in PLACES {
            if (p.wants)(&k) && !(p.has)(&k) {
                missing.push(format!("kind `{}` is missing {} ({})", k.name, p.name, p.file));
            }
        }
    }
    assert!(missing.is_empty(), "\n{}\n", missing.join("\n"));
}

#[test]
fn every_kind_named_in_a_list_is_in_the_table() {
    let kinds: BTreeSet<&str> = life::kinds().map(|k| k.name).collect();
    let moves = [
        crate::rules::music::RECORD_MOVE,
        crate::rules::music::JUKEBOX_MOVE,
        crate::rules::wardrobe::DRESSING,
        crate::rules::wardrobe::RESTYLING,
    ];
    let known = |name: &str| kinds.contains(name) || moves.contains(&name) || name.split_once('.').is_some_and(|(k, _)| kinds.contains(k));
    let staged: Vec<&str> = life::STAGED_GAMES.iter().map(|(_, k)| *k).collect();
    let hobbies: Vec<&str> = crate::rules::hobby::HOBBIES.iter().map(|h| h.id).collect();
    let lists: Vec<(&str, Vec<&str>)> = vec![
        ("text.rs PHRASES", crate::text::PHRASES.iter().map(|p| p.kind).collect()),
        (
            "text/chores.rs CHORE_PHRASES",
            crate::text::chores::CHORE_PHRASES.iter().map(|p| p.kind).collect(),
        ),
        ("text.rs NAMED", crate::text::NAMED.iter().map(|p| p.kind).collect()),
        ("text.rs LEFT_HALF", crate::text::LEFT_HALF.iter().map(|(k, _)| *k).collect()),
        ("text/here.rs DOING", crate::text::here::DOING.iter().map(|(k, _, _)| *k).collect()),
        ("text/here.rs DOING_NAMED", crate::text::here::DOING_NAMED.iter().map(|(k, _, _)| *k).collect()),
        ("text/here.rs QUEUED", crate::text::here::QUEUED.iter().map(|(k, _, _)| *k).collect()),
        ("text/chores.rs CHORE_PARTS", crate::text::chores::CHORE_PARTS.iter().map(|(k, _)| *k).collect()),
        ("rules.rs LIFE_MS", LIFE_MS.iter().map(|(k, _)| *k).collect()),
        ("rules.rs LEISURE_MS", LEISURE_MS.iter().map(|(k, _)| *k).collect()),
        ("rules.rs LEISURE_WEIGHTS", LEISURE_WEIGHTS.iter().map(|(k, _)| *k).collect()),
        ("rules.rs LEISURE_SPAN_MS", LEISURE_SPAN_MS.iter().map(|(k, _, _)| *k).collect()),
        ("rules.rs CARE_KINDS", CARE_KINDS.to_vec()),
        ("rules.rs FACIAL_HAIR_KINDS", FACIAL_HAIR_KINDS.to_vec()),
        ("rules.rs ALCOHOL_KINDS", ALCOHOL_KINDS.to_vec()),
        ("rules.rs WOKEN_BY_A_JOB", WOKEN_BY_A_JOB.to_vec()),
        ("rules/chores.rs CHORES", CHORES.iter().map(|c| c.id).collect()),
        ("rules/chores.rs CHORE_MS", CHORE_MS.iter().map(|(k, _)| *k).collect()),
        ("rules/chores.rs CHORE_ITEMS", CHORE_ITEMS.iter().map(|(k, _)| *k).collect()),
        ("rules/chores.rs CHORE_STOPS", CHORE_STOPS.iter().map(|(k, _)| *k).collect()),
        ("life.rs STOPS", life::STOPS.iter().map(|(k, _)| *k).collect()),
        ("life.rs STAGED_GAMES", staged),
        ("rules/games.rs KINDS", crate::rules::games::KINDS.to_vec()),
        ("rules/games.rs DUELS", crate::rules::games::DUELS.to_vec()),
        ("rules/cinema.rs WATCHES", crate::rules::cinema::WATCHES.to_vec()),
        ("rules/hobby.rs HOBBIES", hobbies),
    ];
    let mut stray = Vec::new();
    for (list, names) in &lists {
        let mut seen = BTreeSet::new();
        for name in names {
            if !known(name) {
                stray.push(format!("{list} names `{name}`, which is not a kind in life::kinds()"));
            }
            if !seen.insert(*name) {
                stray.push(format!("{list} names `{name}` twice"));
            }
        }
    }
    for t in live_types() {
        if !kinds.contains(t.as_str()) {
            stray.push(format!("the live tool schema offers `{t}`, which is not a kind in life::kinds()"));
        }
    }
    assert!(stray.is_empty(), "\n{}\n", stray.join("\n"));
}

#[test]
fn the_table_counts_follow_from_its_parts() {
    let all: Vec<Kind> = life::kinds().collect();
    let names: BTreeSet<&str> = all.iter().map(|k| k.name).collect();
    assert_eq!(names.len(), all.len(), "a kind is listed twice in life::kinds()");
    for (table, n) in [
        ("need", life::LIFE.len()),
        ("pastime", life::LEISURE.len()),
        ("asked", life::ASKED.len()),
        ("staged", life::STAGED.len()),
        ("chore", CHORE_ITEMS.len()),
    ] {
        assert_eq!(all.iter().filter(|k| life::table_of(k.name) == table).count(), n, "{table}");
    }
    assert_eq!(live_types().len(), all.len() - life::STAGED.len());
    assert!(life::kind(NAP).is_some() && life::kind(READ).is_some());
}
