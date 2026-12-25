#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TvWords {
    RobotDone,
    RoomTalk,
    HouseLatest,
    Quiet,
    Watched,
    News,
}

pub fn tv_words(words: TvWords) -> (&'static str, &'static str) {
    match words {
        TvWords::RobotDone => ("Robot «{title}» işini bitirdi", "A robot finished “{title}”"),
        TvWords::RoomTalk => (
            "Kolektif'te {names} ile bir odada yeni mesajlar var",
            "New messages in a Collective room with {names}",
        ),
        TvWords::HouseLatest => ("Evde son etkinlik: {noun}", "Latest at home: {noun}"),
        TvWords::Quiet => ("Evde sakin bir gün", "A quiet day at home"),
        TvWords::Watched => ("{on} {program} izledim", "watched {program} on {on}"),
        TvWords::News => ("Haberlerde: {lines}.", "On the news: {lines}."),
    }
}
