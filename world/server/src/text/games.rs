use crate::games::Form;

pub type Words = (&'static str, &'static str);

pub const PASTIMES: [(&str, Form, Words); 22] = [
    (
        "table_tennis",
        Form::Beat,
        ("Masa tenisinde robotu {a}-{b} yendim.", "I beat the robot {a}-{b} at table tennis."),
    ),
    (
        "table_tennis",
        Form::Lost,
        ("Masa tenisinde robota {a}-{b} yenildim.", "I lost {a}-{b} to the robot at table tennis."),
    ),
    (
        "table_tennis",
        Form::Practice,
        (
            "Masa tenisinde tek başıma topu raketle sektirdim ve {a} kez düşürmeden vurdum.",
            "I practised keeping the table tennis ball up on my paddle on my own and hit it {a} times.",
        ),
    ),
    (
        "foosball",
        Form::Beat,
        ("Langırtta robotu {a}-{b} yendim.", "I beat the robot {a}-{b} at foosball."),
    ),
    (
        "foosball",
        Form::Lost,
        ("Langırtta robota {a}-{b} yenildim.", "I lost {a}-{b} to the robot at foosball."),
    ),
    (
        "foosball",
        Form::Practice,
        (
            "Langırtta tek başıma şut çalıştım ve {a} gol attım.",
            "I practised foosball shots on my own and scored {a} goals.",
        ),
    ),
    (
        "pool",
        Form::Beat,
        (
            "Bilardoda robotu bir 8 top oyununda yendim; robotun {a} topu masada kalmıştı.",
            "I beat the robot at a rack of 8-ball with {a} of its balls still on the table.",
        ),
    ),
    (
        "pool",
        Form::Lost,
        (
            "Bilardoda bir 8 top oyununu robota kaybettim; benim {a} topum masada kalmıştı.",
            "I lost a rack of 8-ball to the robot with {a} of my balls still on the table.",
        ),
    ),
    (
        "pool",
        Form::Practice,
        (
            "Bilardoda tek başıma alıştırma yaptım ve {a} top soktum.",
            "I practised pool on my own and potted {a} balls.",
        ),
    ),
    ("darts", Form::Checkout, ("Dartta 501'i {a} okta bitirdim.", "I checked out 501 in {a} darts.")),
    ("darts", Form::Max, ("Dartta 180 yaptım.", "I hit a 180 at darts.")),
    (
        "darts",
        Form::Best,
        ("Dartta en iyi üç okumla {a} sayı yaptım.", "I scored {a} with my best three darts."),
    ),
    (
        "arcade",
        Form::Level,
        ("Arcade makinesinde {a}. bölüme geldim.", "I reached level {a} on the arcade cabinet."),
    ),
    (
        "arcade",
        Form::Points,
        ("Arcade makinesinde {n} puan yaptım.", "I scored {n} points on the arcade cabinet."),
    ),
    (
        "arcade",
        Form::Record,
        ("Arcade makinesinde rekor kırdım.", "I set a new record on the arcade cabinet."),
    ),
    ("pinball", Form::Points, ("Pinballda {n} puan yaptım.", "I scored {n} points at pinball.")),
    ("pinball", Form::Record, ("Pinballda rekor kırdım.", "I set a new record at pinball.")),
    (
        "go",
        Form::Beat,
        (
            "{size}×{size} tahtada bir robotla Go oynadım ve {half} puan farkla kazandım. Robotun seviyesi: {foe}.",
            "I played Go with a robot on a {size}×{size} board and won by {half} points. The robot's level: {foe}.",
        ),
    ),
    (
        "go",
        Form::Lost,
        (
            "{size}×{size} tahtada bir robotla Go oynadım ve {half} puan farkla kaybettim. Robotun seviyesi: {foe}.",
            "I played Go with a robot on a {size}×{size} board and lost by {half} points. The robot's level: {foe}.",
        ),
    ),
    (
        "go",
        Form::Resign,
        (
            "{size}×{size} tahtada bir robotla Go oynadım; robot oyunu terk etti ve ben kazandım. Robotun seviyesi: {foe}.",
            "I played Go with a robot on a {size}×{size} board; the robot resigned and I won. The robot's level: {foe}.",
        ),
    ),
    (
        "go",
        Form::Resigned,
        (
            "{size}×{size} tahtada bir robotla Go oynadım ve oyunu terk ettim. Robotun seviyesi: {foe}.",
            "I played Go with a robot on a {size}×{size} board and resigned. The robot's level: {foe}.",
        ),
    ),
    (
        "go",
        Form::Practice,
        (
            "{size}×{size} Go tahtasında tek başıma {a} yaşam-ölüm problemi çözdüm.",
            "I solved {a} life-and-death problems on a {size}×{size} Go board on my own.",
        ),
    ),
];

pub const PLAYED: Words = ("Konsolda {game} oynadım ve {result}.", "I played {game} on the console and {result}.");

pub const TITLED: Words = ("«{title}»", "“{title}”");

pub const GENRES: [(&str, Words); 18] = [
    ("platform", ("bir platform oyunu", "a platform game")),
    ("racing", ("bir yarış oyunu", "a racing game")),
    ("action", ("bir aksiyon oyunu", "an action game")),
    ("adventure", ("bir macera oyunu", "an adventure game")),
    ("rpg", ("bir rol yapma oyunu", "a role-playing game")),
    ("strategy", ("bir strateji oyunu", "a strategy game")),
    ("simulation", ("bir simülasyon oyunu", "a simulation game")),
    ("farming", ("bir çiftlik oyunu", "a farming game")),
    ("city_building", ("bir şehir kurma oyunu", "a city-building game")),
    ("sports", ("bir spor oyunu", "a sports game")),
    ("fighting", ("bir dövüş oyunu", "a fighting game")),
    ("shooter", ("bir nişancı oyunu", "a shooter")),
    ("survival", ("bir hayatta kalma oyunu", "a survival game")),
    ("horror", ("bir korku oyunu", "a horror game")),
    ("puzzle", ("bir bulmaca oyunu", "a puzzle game")),
    ("rhythm", ("bir ritim oyunu", "a rhythm game")),
    ("card", ("bir kart oyunu", "a card game")),
    ("retro_arcade", ("bir retro arcade oyunu", "a retro arcade game")),
];

pub const RESULTS: [(&str, Form, Words); 24] = [
    ("platform", Form::Level, ("{a}. bölüme geldim", "reached level {a}")),
    ("racing", Form::Place, ("yarışı {a}. bitirdim", "finished the race {ord}")),
    ("action", Form::Beat, ("bölüm sonu canavarını yendim", "beat the end-of-level boss")),
    ("action", Form::Lost, ("bölüm sonu canavarına yenildim", "lost to the end-of-level boss")),
    (
        "adventure",
        Form::Count,
        ("haritada {a} yeni yer keşfettim", "explored {a} new places on the map"),
    ),
    ("rpg", Form::Level, ("karakterimi {a}. seviyeye çıkardım", "got my character to level {a}")),
    ("strategy", Form::Beat, ("bir haritada rakibimi yendim", "beat my opponent on a map")),
    ("strategy", Form::Lost, ("bir haritada rakibime yenildim", "lost a map to my opponent")),
    ("simulation", Form::Count, ("simülasyonda {a} gün geçirdim", "ran the simulation for {a} days")),
    (
        "farming",
        Form::Count,
        ("hasadı toplayıp {a} sandık ürün sattım", "brought in a harvest of {a} crates"),
    ),
    (
        "city_building",
        Form::Points,
        ("şehrimin nüfusunu {n} kişiye çıkardım", "grew my city to a population of {n}"),
    ),
    ("sports", Form::Beat, ("maçı {a}-{b} kazandım", "won the match {a}-{b}")),
    ("sports", Form::Lost, ("maçı {a}-{b} kaybettim", "lost the match {a}-{b}")),
    ("sports", Form::Draw, ("maç {a}-{b} berabere bitti", "the match ended in a {a}-{b} draw")),
    ("fighting", Form::Beat, ("dövüşü {a}-{b} kazandım", "won the fight {a}-{b}")),
    ("fighting", Form::Lost, ("dövüşü {a}-{b} kaybettim", "lost the fight {a}-{b}")),
    (
        "shooter",
        Form::Count,
        ("bir maçta {a} rakibi oyun dışı bıraktım", "knocked out {a} opponents in a match"),
    ),
    ("survival", Form::Count, ("{a} gün hayatta kaldım", "survived {a} days")),
    ("horror", Form::Level, ("{a}. bölüme kadar sağ kaldım", "made it to chapter {a} alive")),
    ("puzzle", Form::Count, ("{a} bulmaca çözdüm", "solved {a} puzzles")),
    (
        "rhythm",
        Form::Count,
        ("bir şarkıyı %{a} isabetle bitirdim", "finished a song with {a}% accuracy"),
    ),
    ("card", Form::Beat, ("rakibimi {a}-{b} yendim", "beat my opponent {a}-{b}")),
    ("card", Form::Lost, ("rakibime {a}-{b} yenildim", "lost {a}-{b} to my opponent")),
    ("retro_arcade", Form::Points, ("{n} puan yaptım", "scored {n} points")),
];

pub const ORDINALS: [&str; 4] = ["th", "st", "nd", "rd"];
pub const GROUPING: (char, char) = ('.', ',');
pub const DECIMAL: (char, char) = (',', '.');

pub fn pastime(kind: &str, form: Form) -> Option<Words> {
    PASTIMES.iter().find(|(k, f, _)| *k == kind && *f == form).map(|(_, _, w)| *w)
}

pub fn genre(id: &str) -> Option<Words> {
    GENRES.iter().find(|(k, _)| *k == id).map(|(_, w)| *w)
}

pub fn result(genre: &str, form: Form) -> Option<Words> {
    RESULTS.iter().find(|(k, f, _)| *k == genre && *f == form).map(|(_, _, w)| *w)
}
