use crate::rules::meals::Meal;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MealWords {
    Ate,
    Noun,
    Eating,
}

pub const ALL: [MealWords; 3] = [MealWords::Ate, MealWords::Noun, MealWords::Eating];

pub fn meal_words(words: MealWords) -> (&'static str, &'static str) {
    match words {
        MealWords::Ate => ("yemek masasında {tr} yedim", "had {en_a} at the dining table"),
        MealWords::Noun => ("{tr}", "my {en}"),
        MealWords::Eating => ("yemek masasında {tr} yiyorum", "I am having {en_a} at the dining table"),
    }
}

pub fn said(words: MealWords, m: &Meal) -> (String, String) {
    let (tr, en) = meal_words(words);
    (tr.replace("{tr}", m.tr), en.replace("{en_a}", m.en_a).replace("{en}", m.en))
}

#[cfg(test)]
mod tests {
    use crate::life::{note_lines, NoteFacts, Told};
    use crate::rules::meals::served;
    use crate::rules::RULES;

    fn told(status: &str, forced: bool, meal: &str) -> Told {
        Told {
            kind: "eat".into(),
            status: status.into(),
            forced,
            engine: false,
            ran_ms: 120_000,
            reason: None,
            variant: Some(meal.into()),
            shown: None,
            book: None,
            copy: None,
        }
    }

    fn since(list: Vec<Told>) -> NoteFacts {
        NoteFacts {
            since: list,
            ..NoteFacts::default()
        }
    }

    #[test]
    fn a_meal_is_told_in_the_first_person_with_the_dish_and_the_dining_table() {
        let done = note_lines(&since(vec![told("done", false, "ramen"), told("done", true, "english_breakfast")]), &RULES);
        assert_eq!(
            done.tr,
            ["Yemek masasında ramen yedim.", "Dayanamadım, gidip yemek masasında İngiliz kahvaltısı yedim."]
        );
        assert_eq!(
            done.en,
            [
                "I had ramen at the dining table.",
                "I couldn't hold out, so I had a full English breakfast at the dining table."
            ]
        );
        let cut = note_lines(&since(vec![told("cut", false, "hamburger"), told("cancelled", false, "pizza")]), &RULES);
        assert_eq!(cut.tr, ["Yemek masasında hamburger yedim.", "Sıradaki pizza iptal oldu."]);
        assert_eq!(cut.en, ["I had a hamburger at the dining table.", "My pizza in the queue was cancelled."]);
        let job = note_lines(
            &NoteFacts {
                interrupted: Some(told("cut", false, "patates_puresi")),
                leftovers: vec![Told {
                    reason: Some("closed".into()),
                    ..told("cut", false, "sushi")
                }],
                ..NoteFacts::default()
            },
            &RULES,
        );
        assert_eq!(job.tr, ["Yemek yedim; bu iş o sırada geldi.", "Yarım kalan: sushi (evren kapandı)."]);
        let mash = note_lines(
            &NoteFacts {
                interrupted: Some(told("cut", false, "mashed_potatoes")),
                ..NoteFacts::default()
            },
            &RULES,
        );
        assert_eq!(mash.tr, ["Yemek masasında patates püresi yedim; bu iş o sırada geldi."]);
        assert_eq!(mash.en, ["I had mashed potatoes at the dining table; this job came in meanwhile."]);
        let plain = note_lines(
            &since(vec![Told {
                variant: None,
                ..told("done", false, "ramen")
            }]),
            &RULES,
        );
        assert_eq!(plain.tr, ["Yemek yedim."]);
    }

    #[test]
    fn every_dish_reads_as_a_whole_turkish_sentence_with_no_case_ending_to_get_wrong() {
        for m in served() {
            let lines = note_lines(&since(vec![told("done", false, m.id), told("cancelled", false, m.id)]), &RULES);
            assert_eq!(lines.tr[0], format!("Yemek masasında {} yedim.", m.tr), "{}", m.id);
            assert_eq!(lines.tr[1], format!("Sıradaki {} iptal oldu.", m.tr), "{}", m.id);
            assert_eq!(
                note_lines(&since(vec![told("cut", false, m.id)]), &RULES).tr,
                [lines.tr[0].clone()],
                "a started meal that is cut is told as eaten: {}",
                m.id
            );
            assert_eq!(lines.en[0], format!("I had {} at the dining table.", m.en_a), "{}", m.id);
            assert!(m.tr.chars().all(|c| c.is_alphabetic() || c == ' '), "{}", m.id);
            assert!(!m.tr.contains("  ") && m.tr.trim() == m.tr, "{}", m.id);
        }
    }
}
