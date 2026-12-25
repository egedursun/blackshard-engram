#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BookWords {
    Started,
    Early,
    Nearing,
    Past,
    Late,
    Finished,
    Reading,
    Item,
    ItemBy,
}

pub const ALL: [BookWords; 9] = [
    BookWords::Started,
    BookWords::Early,
    BookWords::Nearing,
    BookWords::Past,
    BookWords::Late,
    BookWords::Finished,
    BookWords::Reading,
    BookWords::Item,
    BookWords::ItemBy,
];

pub fn book_words(words: BookWords) -> (&'static str, &'static str) {
    match words {
        BookWords::Started => ("{acc} okumaya başladım.", "I started reading {title}."),
        BookWords::Early => ("{gen} başlarındayım (yaklaşık %20).", "I am near the beginning of {title} (about 20%)."),
        BookWords::Nearing => (
            "{gen} ortalarına yaklaştım (yaklaşık %40).",
            "I am getting near the middle of {title} (about 40%).",
        ),
        BookWords::Past => ("{gen} ortasını geçtim (yaklaşık %60).", "I am past the middle of {title} (about 60%)."),
        BookWords::Late => ("{gen} sonlarına geldim (yaklaşık %80).", "I am near the end of {title} (about 80%)."),
        BookWords::Finished => ("{acc} bitirdim.", "I finished {title}."),
        BookWords::Reading => ("Okumakta olduğum kitaplar: {books}.", "Books I am in the middle of: {books}."),
        BookWords::Item => ("“{title}” (%{point})", "“{title}” ({point}%)"),
        BookWords::ItemBy => ("“{title}” ({author}, %{point})", "“{title}” ({author}, {point}%)"),
    }
}
