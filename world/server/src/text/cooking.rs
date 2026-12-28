use crate::rules::cooking::Method;
use crate::rules::meals::Meal;

pub const MENU_HEAD: (&str, &str) = (
    "eat için mutfak (ya da studio_stove) yemeği mutfak atölyesinde kendin pişirmek demek; yer verilmezse yemek sentezleyiciden gelir. Atölyenin menüsü, yönteme göre:",
    "For eat, mutfak (or studio_stove) means cooking the meal yourself in the cooking studio; without a place the meal comes from the synthesizer. The studio's menu, by method:",
);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CookWords {
    Cooked,
    Noun,
    Cooking,
    Eating,
    Half,
}

pub const ALL: [CookWords; 5] = [CookWords::Cooked, CookWords::Noun, CookWords::Cooking, CookWords::Eating, CookWords::Half];

pub fn method_words(m: Method) -> (&'static str, &'static str) {
    match m {
        Method::Pan => ("tavada", "in the pan"),
        Method::Pot => ("tencerede", "in the pot"),
        Method::Oven => ("fırında", "in the oven"),
        Method::Grill => ("ızgara tavasında", "on the grill pan"),
        Method::Dough => ("hamurunu açarak", "from dough I rolled out"),
        Method::Wrap => ("sararak", "by rolling it up"),
        Method::Fry => ("fritözde", "in the fryer"),
        Method::Prep => ("pişirmeden", "without cooking"),
    }
}

fn cooks(m: Method) -> bool {
    !matches!(m, Method::Wrap | Method::Prep)
}

pub fn cook_words(words: CookWords, m: Method) -> (&'static str, &'static str) {
    match (words, cooks(m)) {
        (CookWords::Cooked, true) => (
            "mutfak atölyesinde {how} {tr} pişirip yedim",
            "cooked {en_a} {how} in the cooking studio and ate it",
        ),
        (CookWords::Cooked, false) => (
            "mutfak atölyesinde {how} {tr} hazırlayıp yedim",
            "made {en_a} {how} in the cooking studio and ate it",
        ),
        (CookWords::Noun, _) => ("{tr}", "my {en}"),
        (CookWords::Cooking, true) => ("mutfak atölyesinde {how} {tr} pişiriyorum", "I am cooking {en_a} {how} in the cooking studio"),
        (CookWords::Cooking, false) => ("mutfak atölyesinde {how} {tr} hazırlıyorum", "I am making {en_a} {how} in the cooking studio"),
        (CookWords::Eating, true) => (
            "mutfak atölyesinde kendi pişirdiğim yemeği yiyorum: {tr}",
            "I am eating the {en} I cooked in the cooking studio",
        ),
        (CookWords::Eating, false) => (
            "mutfak atölyesinde kendi hazırladığım yemeği yiyorum: {tr}",
            "I am eating the {en} I made in the cooking studio",
        ),
        (CookWords::Half, true) => (
            "mutfak atölyesinde {tr} pişirirken yarıda bıraktım; yemedim",
            "I stopped cooking {en_a} halfway in the cooking studio and did not eat it",
        ),
        (CookWords::Half, false) => (
            "mutfak atölyesinde {tr} hazırlarken yarıda bıraktım; yemedim",
            "I stopped making {en_a} halfway in the cooking studio and did not eat it",
        ),
    }
}

pub fn said(words: CookWords, m: Method, meal: &Meal) -> (String, String) {
    let (tr, en) = cook_words(words, m);
    let (htr, hen) = method_words(m);
    (
        tr.replace("{how}", htr).replace("{tr}", meal.tr),
        en.replace("{how}", hen).replace("{en_a}", meal.en_a).replace("{en}", meal.en),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::life::{note_lines, NoteFacts, Told};
    use crate::rules::cooking::MENU;
    use crate::rules::RULES;

    fn told(status: &str, ran_ms: i64, meal: &str) -> Told {
        Told {
            kind: "eat".into(),
            status: status.into(),
            forced: false,
            engine: false,
            ran_ms,
            reason: None,
            variant: Some(meal.into()),
            shown: None,
            book: None,
            copy: Some("studio_stove_1".into()),
        }
    }

    fn since(list: Vec<Told>) -> NoteFacts {
        NoteFacts {
            since: list,
            ..NoteFacts::default()
        }
    }

    #[test]
    fn a_cooked_meal_is_told_with_the_studio_the_method_and_the_dish_and_a_meal_left_mid_cook_as_not_eaten() {
        let lines = note_lines(
            &since(vec![
                told("done", 180_000, "omelette"),
                told("done", 180_000, "caesar_salad"),
                told("cut", 0, "pizza"),
                told("cut", 90_000, "kofte"),
            ]),
            &RULES,
        );
        assert_eq!(
            lines.tr,
            [
                "Mutfak atölyesinde tavada omlet pişirip yedim.",
                "Mutfak atölyesinde pişirmeden Sezar salata hazırlayıp yedim.",
                "Mutfak atölyesinde pizza pişirirken yarıda bıraktım; yemedim.",
                "Mutfak atölyesinde ızgara tavasında köfte pişirip yedim.",
            ]
        );
        assert_eq!(
            lines.en,
            [
                "I cooked an omelette in the pan in the cooking studio and ate it.",
                "I made a Caesar salad without cooking in the cooking studio and ate it.",
                "I stopped cooking pizza halfway in the cooking studio and did not eat it.",
                "I cooked köfte on the grill pan in the cooking studio and ate it.",
            ]
        );
    }

    #[test]
    fn every_dish_on_the_menu_reads_as_a_whole_sentence_in_both_languages() {
        for d in MENU {
            let m = crate::rules::meals::meal_of(d.id).unwrap();
            for w in ALL {
                let (tr, en) = said(w, d.method, m);
                assert!(!tr.contains('{') && !en.contains('{'), "{} {w:?}", d.id);
                assert!(tr.contains(m.tr) && en.contains(m.en), "{} {w:?}", d.id);
            }
            let done = note_lines(&since(vec![told("done", 1, d.id)]), &RULES);
            assert!(
                done.tr[0].starts_with("Mutfak atölyesinde ") && done.tr[0].ends_with(" yedim."),
                "{}",
                done.tr[0]
            );
        }
    }
}
