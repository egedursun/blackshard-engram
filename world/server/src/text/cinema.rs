#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CinemaWords {
    Film,
    Documentary,
    Episode,
    EpisodeFlat,
    Finale,
    Series,
    SeriesItem,
    SeriesItemFlat,
    OnFilm,
    OnEpisode,
    OnEpisodeFlat,
    OnDocumentary,
    Row,
    Beside,
}

pub const ALL: [CinemaWords; 14] = [
    CinemaWords::Film,
    CinemaWords::Documentary,
    CinemaWords::Episode,
    CinemaWords::EpisodeFlat,
    CinemaWords::Finale,
    CinemaWords::Series,
    CinemaWords::SeriesItem,
    CinemaWords::SeriesItemFlat,
    CinemaWords::OnFilm,
    CinemaWords::OnEpisode,
    CinemaWords::OnEpisodeFlat,
    CinemaWords::OnDocumentary,
    CinemaWords::Row,
    CinemaWords::Beside,
];

pub fn cinema_words(words: CinemaWords) -> (&'static str, &'static str) {
    match words {
        CinemaWords::Film => ("Sinemada {acc} izledim.", "I watched {title} in the cinema."),
        CinemaWords::Documentary => ("Sinemada {title} belgeselini izledim.", "I watched the documentary {title} in the cinema."),
        CinemaWords::Episode => (
            "Sinemada {gen} {season}. sezon {episode}. bölümünü izledim.",
            "I watched season {season}, episode {episode} of {title} in the cinema.",
        ),
        CinemaWords::EpisodeFlat => (
            "Sinemada {gen} {episode}. bölümünü izledim.",
            "I watched episode {episode} of {title} in the cinema.",
        ),
        CinemaWords::Finale => ("Bu son bölümdü, {acc} bitirdim.", "That was the last episode; I finished {title}."),
        CinemaWords::Series => ("Yarıda kalan dizilerim: {list}.", "Series I am partway through: {list}."),
        CinemaWords::SeriesItem => (
            "“{title}” (en son {season}. sezon {episode}. bölüm)",
            "“{title}” (last watched: season {season}, episode {episode})",
        ),
        CinemaWords::SeriesItemFlat => ("“{title}” (en son {episode}. bölüm)", "“{title}” (last watched: episode {episode})"),
        CinemaWords::OnFilm => ("Perdede {title} oynuyor.", "{title} is on the screen."),
        CinemaWords::OnEpisode => (
            "Perdede {title}, {season}. sezon {episode}. bölüm oynuyor.",
            "On the screen: {title}, season {season}, episode {episode}.",
        ),
        CinemaWords::OnEpisodeFlat => ("Perdede {title}, {episode}. bölüm oynuyor.", "On the screen: {title}, episode {episode}."),
        CinemaWords::OnDocumentary => ("Perdede {title} belgeseli oynuyor.", "The documentary {title} is on the screen."),
        CinemaWords::Row => ("{row}. sırada oturuyorum.", "I am sitting in row {row}."),
        CinemaWords::Beside => ("Yanımdaki koltukta {robot} oturuyor.", "{robot} is sitting in the seat next to me."),
    }
}
