use crate::rules::snacks::Snack;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SnackWords {
    Ate,
    Noun,
    Left,
    LeftForJob,
    Eating,
}

pub const ALL: [SnackWords; 5] = [SnackWords::Ate, SnackWords::Noun, SnackWords::Left, SnackWords::LeftForJob, SnackWords::Eating];

pub fn snack_words(words: SnackWords) -> (&'static str, &'static str) {
    match words {
        SnackWords::Ate => ("mutfakta {tr} yedim", "ate {en_a} in the kitchen"),
        SnackWords::Noun => ("{tr}", "my {en} in the kitchen"),
        SnackWords::Left => ("Mutfakta {acc} yarıda bıraktım.", "I left my {en} in the kitchen half-eaten."),
        SnackWords::LeftForJob => (
            "Bu iş geldiğinde mutfakta {tr} yiyordum, yarıda bıraktım.",
            "This job came in, so I left my {en} in the kitchen half-eaten.",
        ),
        SnackWords::Eating => ("mutfakta {tr} yiyorum", "I am eating {en_a} in the kitchen"),
    }
}

pub fn said(words: SnackWords, s: &Snack) -> (String, String) {
    let (tr, en) = snack_words(words);
    (
        tr.replace("{tr}", s.tr).replace("{acc}", s.acc),
        en.replace("{en_a}", s.en_a).replace("{en}", s.en),
    )
}
