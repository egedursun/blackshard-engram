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
        MealWords::Noun => ("{tr} yemek", "my {en}"),
        MealWords::Eating => ("yemek masasında {tr} yiyorum", "I am having {en_a} at the dining table"),
    }
}

pub fn said(words: MealWords, m: &Meal) -> (String, String) {
    let (tr, en) = meal_words(words);
    (tr.replace("{tr}", m.tr), en.replace("{en_a}", m.en_a).replace("{en}", m.en))
}
