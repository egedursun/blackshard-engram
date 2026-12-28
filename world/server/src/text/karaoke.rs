#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum KaraokeWords {
    Past,
    PastOwn,
    Noun,
    Doing,
    DoingOwn,
    Song,
    SongOwn,
    Listener,
    Listeners,
    RobotListening,
}

pub const ALL: [KaraokeWords; 10] = [
    KaraokeWords::Past,
    KaraokeWords::PastOwn,
    KaraokeWords::Noun,
    KaraokeWords::Doing,
    KaraokeWords::DoingOwn,
    KaraokeWords::Song,
    KaraokeWords::SongOwn,
    KaraokeWords::Listener,
    KaraokeWords::Listeners,
    KaraokeWords::RobotListening,
];

pub fn karaoke_words(words: KaraokeWords) -> (&'static str, &'static str) {
    match words {
        KaraokeWords::Past => ("karaoke sahnesinde “{title}” şarkımı söyledim", "sang my song “{title}” on the karaoke stage"),
        KaraokeWords::PastOwn => (
            "karaoke sahnesinde “{title}” şarkımı kendi sesimle söyledim",
            "sang my song “{title}” in my own voice on the karaoke stage",
        ),
        KaraokeWords::Noun => ("karaokede “{title}” şarkım", "my karaoke song “{title}”"),
        KaraokeWords::Doing => (
            "karaoke sahnesinde “{title}” şarkımı söylüyorum",
            "I am singing my song “{title}” on the karaoke stage",
        ),
        KaraokeWords::DoingOwn => (
            "karaoke sahnesinde “{title}” şarkımı kendi sesimle söylüyorum",
            "I am singing my song “{title}” in my own voice on the karaoke stage",
        ),
        KaraokeWords::Song => ("Söylediğim şarkı kendi bestem “{title}”.", "The song I am singing is my own “{title}”."),
        KaraokeWords::SongOwn => (
            "Söylediğim şarkı kendi bestem “{title}”; onu kendi sesimle söylüyorum.",
            "The song I am singing is my own “{title}”, sung in my own voice.",
        ),
        KaraokeWords::Listener => ("Bir robot localardan beni dinliyor.", "A robot is listening to me from the booths."),
        KaraokeWords::Listeners => ("{n} robot localardan beni dinliyor.", "{n} robots are listening to me from the booths."),
        KaraokeWords::RobotListening => ("karaoke locasında oturup beni dinliyor", "sitting in a karaoke booth, listening to me"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_karaoke_line_is_worded_in_both_languages_with_its_own_slots() {
        for w in ALL {
            let (tr, en) = karaoke_words(w);
            assert!(!tr.is_empty() && !en.is_empty(), "{w:?}");
            for slot in ["{title}", "{n}"] {
                assert_eq!(tr.contains(slot), en.contains(slot), "{w:?} {slot}");
            }
        }
    }
}
