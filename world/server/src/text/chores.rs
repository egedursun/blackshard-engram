use crate::text::Phrase;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ChoreText {
    pub id: &'static str,
    pub name: (&'static str, &'static str),
    pub seen: [(&'static str, &'static str); 3],
}

const fn chore(id: &'static str, name: (&'static str, &'static str), seen: [(&'static str, &'static str); 3]) -> ChoreText {
    ChoreText { id, name, seen }
}

pub const CHORE_TEXTS: [ChoreText; 15] = [
    chore(
        "dishes",
        ("bulaşık", "the dishes"),
        [
            ("tezgâhta bir öğünün bulaşığı duruyor", "the dishes from one meal are on the counter"),
            ("tezgâhta bulaşıklar birikmiş", "dishes are piling up on the counter"),
            ("tezgâhtaki bulaşık yığını iyice büyümüş", "a tall stack of dishes has built up on the counter"),
        ],
    ),
    chore(
        "wipe_table",
        ("masa silme", "wiping the table"),
        [
            ("yemek masasında kırıntılar var", "there are crumbs on the dining table"),
            ("yemek masasında kırıntılar ve lekeler var", "there are crumbs and stains on the dining table"),
            ("yemek masası lekelerle kaplı", "the dining table is covered in stains"),
        ],
    ),
    chore(
        "make_bed",
        ("yatak toplama", "making the bed"),
        [
            ("yatak dağınık", "the bed is unmade"),
            ("yatak iyice dağınık", "the bed is a mess"),
            (
                "yorgan yere kaymış, yatak darmadağın",
                "the duvet has slid to the floor and the bed is a tangle",
            ),
        ],
    ),
    chore(
        "laundry",
        ("çamaşır yıkama", "the laundry"),
        [
            ("sepette kirli çamaşır var", "there is dirty laundry in the basket"),
            ("kirli çamaşır sepeti dolmuş", "the laundry basket is full"),
            ("kirli çamaşırlar sepetten taşıyor", "dirty laundry is spilling out of the basket"),
        ],
    ),
    chore(
        "fold",
        ("çamaşır katlama", "folding the laundry"),
        [
            (
                "ütü masasında katlanmamış temiz çamaşırlar duruyor",
                "clean, unfolded laundry is lying on the ironing board",
            ),
            ("ütü masasında temiz çamaşırlar yığılmış", "clean laundry is heaped on the ironing board"),
            (
                "temiz çamaşır yığını ütü masasından taşıyor",
                "the heap of clean laundry is spilling off the ironing board",
            ),
        ],
    ),
    chore(
        "iron",
        ("ütü", "the ironing"),
        [
            ("katlanmış çamaşırlar ütüsüz duruyor", "the folded laundry is still unironed"),
            ("ütüsüz çamaşırlar birikmiş", "unironed laundry has piled up"),
            ("ütüsüz çamaşırlar yığın olmuş", "a heap of unironed laundry has built up"),
        ],
    ),
    chore(
        "trash",
        ("çöp atma", "taking out the trash"),
        [
            ("mutfaktaki çöp kutusu dolu", "the kitchen bin is full"),
            ("mutfaktaki çöp kutusu ağzına kadar dolu", "the kitchen bin is full to the brim"),
            ("mutfaktaki çöp kutusu taşıyor", "the kitchen bin is overflowing"),
        ],
    ),
    chore(
        "sweep",
        ("süpürme", "sweeping"),
        [
            ("yerde biraz kir var", "there is a little dirt on the floor"),
            ("yerde kir birikmiş", "dirt has built up on the floor"),
            ("yerler kirden kararmış", "the floor is dark with dirt"),
        ],
    ),
    chore(
        "dust",
        ("toz alma", "dusting"),
        [
            ("eşyaların üstünde ince bir toz var", "there is a thin layer of dust on the furniture"),
            ("eşyaların üstünde toz birikmiş", "dust has settled on the furniture"),
            ("eşyalar kalın bir tozla kaplı", "the furniture is under a thick layer of dust"),
        ],
    ),
    chore(
        "mop",
        ("yer silme", "mopping"),
        [
            ("yerde birkaç leke var", "there are a few marks on the floor"),
            ("yerde ayak izleri ve lekeler var", "there are footprints and marks on the floor"),
            ("yer lekelerle kaplı", "the floor is covered in marks"),
        ],
    ),
    chore(
        "clean_bathroom",
        ("banyo temizliği", "cleaning the bathroom"),
        [
            ("banyoda birkaç leke var", "there are a few stains in the bathroom"),
            ("banyoda lekeler birikmiş", "stains have built up in the bathroom"),
            ("banyo lekelerle kaplı", "the bathroom is covered in stains"),
        ],
    ),
    chore(
        "windows",
        ("cam silme", "cleaning the windows"),
        [
            ("camlar hafif buğulu", "the windows are slightly misted"),
            ("camlar buğulu", "the windows are misted"),
            ("camların ardı buğudan seçilmiyor", "the view through the windows is lost in the mist"),
        ],
    ),
    chore(
        "scrubber_filter",
        ("arıtıcı filtresi", "the scrubber filter"),
        [
            ("oksijen arıtıcının filtre lambası sarı yanıyor", "the oxygen scrubber's filter lamp is amber"),
            (
                "oksijen arıtıcının filtre lambası turuncu yanıyor",
                "the oxygen scrubber's filter lamp is orange",
            ),
            ("oksijen arıtıcının filtre lambası kırmızı yanıyor", "the oxygen scrubber's filter lamp is red"),
        ],
    ),
    chore(
        "tank_check",
        ("tank kontrolü", "the tank check"),
        [
            ("su tanklarının kontrol lambası sarı yanıyor", "the water tanks' check lamp is amber"),
            ("su tanklarının kontrol lambası turuncu yanıyor", "the water tanks' check lamp is orange"),
            ("su tanklarının kontrol lambası kırmızı yanıyor", "the water tanks' check lamp is red"),
        ],
    ),
    chore(
        "power_check",
        ("pano kontrolü", "the panel check"),
        [
            ("güç panosunun kontrol lambası sarı yanıyor", "the power panel's check lamp is amber"),
            ("güç panosunun kontrol lambası turuncu yanıyor", "the power panel's check lamp is orange"),
            ("güç panosunun kontrol lambası kırmızı yanıyor", "the power panel's check lamp is red"),
        ],
    ),
];

pub const CHORE_PHRASES: [Phrase; 15] = [
    Phrase {
        kind: "dishes",
        past: ("bulaşıkları yıkadım", "washed the dishes"),
        noun: ("bulaşık yıkama", "washing the dishes"),
    },
    Phrase {
        kind: "wipe_table",
        past: ("yemek masasını sildim", "wiped the dining table"),
        noun: ("masa silme", "wiping the table"),
    },
    Phrase {
        kind: "make_bed",
        past: ("yatağı topladım", "made the bed"),
        noun: ("yatak toplama", "making the bed"),
    },
    Phrase {
        kind: "laundry",
        past: ("çamaşırları makinede yıkadım", "washed the laundry in the machine"),
        noun: ("çamaşır yıkama", "the laundry"),
    },
    Phrase {
        kind: "fold",
        past: ("çamaşırları katladım", "folded the laundry"),
        noun: ("çamaşır katlama", "folding the laundry"),
    },
    Phrase {
        kind: "iron",
        past: ("çamaşırları ütüledim", "ironed the laundry"),
        noun: ("ütü", "the ironing"),
    },
    Phrase {
        kind: "trash",
        past: (
            "çöpü şuta atıp kutuya yeni torba taktım",
            "took the trash out to the chute and put a fresh bag in the bin",
        ),
        noun: ("çöp atma", "taking out the trash"),
    },
    Phrase {
        kind: "sweep",
        past: ("salonu süpürdüm", "swept the living room"),
        noun: ("süpürme", "sweeping"),
    },
    Phrase {
        kind: "dust",
        past: ("eşyaların tozunu aldım", "dusted the furniture"),
        noun: ("toz alma", "dusting"),
    },
    Phrase {
        kind: "mop",
        past: ("yerleri sildim", "mopped the floor"),
        noun: ("yer silme", "mopping"),
    },
    Phrase {
        kind: "clean_bathroom",
        past: ("banyoyu temizledim", "cleaned the bathroom"),
        noun: ("banyo temizliği", "cleaning the bathroom"),
    },
    Phrase {
        kind: "windows",
        past: ("camları sildim", "cleaned the windows"),
        noun: ("cam silme", "cleaning the windows"),
    },
    Phrase {
        kind: "scrubber_filter",
        past: ("oksijen arıtıcının filtresini değiştirdim", "swapped the oxygen scrubber's filter"),
        noun: ("filtre değişimi", "the filter swap"),
    },
    Phrase {
        kind: "tank_check",
        past: ("su tanklarını kontrol ettim", "checked the water tanks"),
        noun: ("tank kontrolü", "the tank check"),
    },
    Phrase {
        kind: "power_check",
        past: ("güç dağıtım panosunu kontrol ettim", "checked the power distribution panel"),
        noun: ("pano kontrolü", "the panel check"),
    },
];

pub const CHORE_PARTS: [(&str, (&str, &str)); 15] = [
    ("dishes", ("bulaşığın {part} yıkadım", "washed {part} the dishes")),
    ("wipe_table", ("yemek masasının {part} sildim", "wiped {part} the dining table")),
    ("make_bed", ("yatağın {part} topladım", "made {part} the bed")),
    ("laundry", ("çamaşırların {part} yıkadım", "washed {part} the laundry")),
    ("fold", ("çamaşırların {part} katladım", "folded {part} the laundry")),
    ("iron", ("çamaşırların {part} ütüledim", "ironed {part} the laundry")),
    ("trash", ("çöpün {part} attım", "took {part} the trash out")),
    ("sweep", ("salonun {part} süpürdüm", "swept {part} the living room")),
    ("dust", ("eşyaların {of} tozunu aldım", "dusted {part} the furniture")),
    ("mop", ("yerlerin {part} sildim", "mopped {part} the floor")),
    ("clean_bathroom", ("banyonun {part} temizledim", "cleaned {part} the bathroom")),
    ("windows", ("camların {part} sildim", "cleaned {part} the windows")),
    ("scrubber_filter", ("filtre değişiminin {part} yaptım", "did {part} the filter swap")),
    ("tank_check", ("tank kontrolünün {part} yaptım", "did {part} the tank check")),
    ("power_check", ("pano kontrolünün {part} yaptım", "did {part} the panel check")),
];

pub fn chore_part(id: &str) -> Option<(&'static str, &'static str)> {
    CHORE_PARTS.iter().find(|(k, _)| *k == id).map(|(_, words)| *words)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Part {
    Some,
    Half,
    Most,
}

pub const PARTS: [Part; 3] = [Part::Some, Part::Half, Part::Most];

pub fn part_words(part: Part) -> (&'static str, &'static str, &'static str) {
    match part {
        Part::Some => ("birazını", "birazının", "some of"),
        Part::Half => ("yarısını", "yarısının", "half"),
        Part::Most => ("çoğunu", "çoğunun", "most of"),
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ChoreWords {
    Waiting,
    Seen,
    Fresh,
    Minute,
    Minutes,
    Hour,
    Hours,
    Days,
    Item,
    ItemLeft,
    Worked,
    Left,
    LeftOne,
    Remind,
    RemindItem,
    Taken,
    TakenItem,
    TakenRunning,
    TakenDone,
    TakenCut,
}

pub const ALL: [ChoreWords; 20] = [
    ChoreWords::Waiting,
    ChoreWords::Seen,
    ChoreWords::Fresh,
    ChoreWords::Minute,
    ChoreWords::Minutes,
    ChoreWords::Hour,
    ChoreWords::Hours,
    ChoreWords::Days,
    ChoreWords::Item,
    ChoreWords::ItemLeft,
    ChoreWords::Worked,
    ChoreWords::Left,
    ChoreWords::LeftOne,
    ChoreWords::Remind,
    ChoreWords::RemindItem,
    ChoreWords::Taken,
    ChoreWords::TakenItem,
    ChoreWords::TakenRunning,
    ChoreWords::TakenDone,
    ChoreWords::TakenCut,
];

pub fn chore_words(words: ChoreWords) -> (&'static str, &'static str) {
    match words {
        ChoreWords::Waiting => ("Bekleyen ev işleri: {chores}.", "Chores waiting: {chores}."),
        ChoreWords::Seen => ("Burada gördüklerim: {seen}.", "What I see here: {seen}."),
        ChoreWords::Fresh => ("yeni", "just now"),
        ChoreWords::Minute => ("{n} dakikadır", "for a minute"),
        ChoreWords::Minutes => ("{n} dakikadır", "for {n} minutes"),
        ChoreWords::Hour => ("{n} saattir", "for an hour"),
        ChoreWords::Hours => ("{n} saattir", "for {n} hours"),
        ChoreWords::Days => ("{n} gündür", "for {n} days"),
        ChoreWords::Item => ("{name} ({waited})", "{name} ({waited})"),
        ChoreWords::ItemLeft => ("{name} ({waited}; {left})", "{name} ({waited}; {left})"),
        ChoreWords::Worked => ("{part}, {left}.", "I {part}; {left}."),
        ChoreWords::Left => ("{n} saniyelik iş kaldı", "{n} seconds of work left"),
        ChoreWords::LeftOne => ("{n} saniyelik iş kaldı", "1 second of work left"),
        ChoreWords::Remind => (
            "İhmal ettiğim ev işleri: {chores}. Evi derli toplu tutmak bana düşüyor: her birini ya kendim yaparım ya da live'da o işe robot: true vererek boştaki bir yardımcı robota veririm. Evin kuralı: birikmesi 3/3'te {hours} saat duran ve kimsenin el atmadığı bir işi boştaki bir yardımcı robot kendiliğinden devralır.",
            "Chores I am neglecting: {chores}. Keeping the house tidy is up to me: I do each one myself or hand it to an idle helper robot with robot: true on it in live. The house rule: a chore that has stood at build-up 3 of 3 for {hours} hours with nobody on it is taken over by an idle helper robot on its own.",
        ),
        ChoreWords::RemindItem => ("{name} (birikme {stage}/3, {waited})", "{name} (build-up {stage} of 3, {waited})"),
        ChoreWords::Taken => (
            "Robotların kendiliğinden devraldığı ev işleri (birikmesi 3/3'te {hours} saat durdukları için): {chores}.",
            "Chores the robots took over on their own (after {hours} hours at build-up 3 of 3): {chores}.",
        ),
        ChoreWords::TakenItem => ("{name} ({state})", "{name} ({state})"),
        ChoreWords::TakenRunning => ("bir robot yapıyor", "a robot is on it"),
        ChoreWords::TakenDone => ("bitti", "done"),
        ChoreWords::TakenCut => ("yarım kaldı", "left unfinished"),
    }
}

pub fn chore_text(id: &str) -> Option<&'static ChoreText> {
    CHORE_TEXTS.iter().find(|c| c.id == id)
}
