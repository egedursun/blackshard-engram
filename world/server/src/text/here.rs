pub struct Room {
    pub id: &'static str,
    pub here: (&'static str, &'static str),
    pub name: (&'static str, &'static str),
}

const fn place(id: &'static str, here: (&'static str, &'static str), name: (&'static str, &'static str)) -> Room {
    Room { id, here, name }
}

pub const CORRIDOR: &str = "koridor";
pub const STATION: &str = "istasyon";

pub const ROOMS: [Room; 23] = [
    place("salon", ("Salondayım.", "I am in the living room."), ("salon", "living room")),
    place("yatak", ("Yatak odasındayım.", "I am in the bedroom."), ("yatak odası", "bedroom")),
    place("banyo", ("Banyodayım.", "I am in the bathroom."), ("banyo", "bathroom")),
    place("spor", ("Spor odasındayım.", "I am in the gym."), ("spor odası", "gym")),
    place("kutuphane", ("Kütüphanedeyim.", "I am in the library."), ("kütüphane", "library")),
    place("komuta", ("Komuta odasındayım.", "I am in the command room."), ("komuta odası", "command room")),
    place("atolye", ("Atölyedeyim.", "I am in the workshop."), ("atölye", "workshop")),
    place("robot", ("Robot odasındayım.", "I am in the robot room."), ("robot odası", "robot room")),
    place(
        "inceleme",
        ("İnceleme odasındayım.", "I am in the review room."),
        ("inceleme odası", "review room"),
    ),
    place(
        "gorusme",
        ("Görüşme odasındayım.", "I am in the meeting room."),
        ("görüşme odası", "meeting room"),
    ),
    place("lab", ("Laboratuvardayım.", "I am in the lab."), ("laboratuvar", "lab")),
    place("muzik", ("Müzik odasındayım.", "I am in the music room."), ("müzik odası", "music room")),
    place("teras", ("Terastayım.", "I am in the glass-domed terrace."), ("teras", "terrace")),
    place("oyun", ("Oyun odasındayım.", "I am in the game room."), ("oyun odası", "game room")),
    place("sinema", ("Sinema odasındayım.", "I am in the cinema room."), ("sinema odası", "cinema room")),
    place("hobi", ("Hobi odasındayım.", "I am in the hobby room."), ("hobi odası", "hobby room")),
    place(
        "kafe",
        ("İstasyonda, kafe sokaktayım.", "I am in the station, on the café street."),
        ("kafe sokak", "café street"),
    ),
    place(
        "park",
        ("İstasyonda, kubbe parktayım.", "I am in the station, in the dome park."),
        ("kubbe park", "dome park"),
    ),
    place(
        "kamp",
        ("İstasyonda, kamp kubbesindeyim.", "I am in the station, in the camp dome."),
        ("kamp kubbesi", "camp dome"),
    ),
    place(
        "plaj",
        ("İstasyonda, yapay plajdayım.", "I am in the station, on the artificial beach."),
        ("yapay plaj", "artificial beach"),
    ),
    place(
        "galeri",
        ("İstasyonda, heykel bahçesindeyim.", "I am in the station, in the sculpture garden."),
        ("heykel bahçesi", "sculpture garden"),
    ),
    place(
        STATION,
        ("İstasyonda, bir yoldayım.", "I am in the station, on a path."),
        ("istasyon yolu", "station path"),
    ),
    place(CORRIDOR, ("Koridordayım.", "I am in the corridor."), ("koridor", "corridor")),
];

pub const ITEMS: [(&str, &str, &str); 68] = [
    ("aquarium", "akvaryum", "aquarium"),
    ("armchair", "tekli koltuk", "armchair"),
    ("ashtray_stand", "ayaklı kül tablası", "standing ashtray"),
    ("bed", "yatak", "bed"),
    ("bench", "koridor bankı", "corridor bench"),
    ("bookshelf", "kitaplık", "bookshelf"),
    ("chess_table", "satranç masası", "chess table"),
    ("cigar_chair", "puro koltuğu", "cigar armchair"),
    ("coffee_machine", "kahve makinesi", "coffee machine"),
    ("coffee_table", "sehpa", "coffee table"),
    ("console", "konsol", "console table"),
    ("cryo_pod", "kriyo kapsülü", "cryo pod"),
    ("dining_table", "yemek masası", "dining table"),
    ("dna_helix", "DNA sarmalı", "DNA helix"),
    ("drawing_table", "eğimli çizim masası", "drafting table"),
    ("editing_desk", "kurgu masası", "editing desk"),
    ("fridge", "buzdolabı", "fridge"),
    ("gallery", "tablo galerisi", "picture gallery"),
    ("garden_bench", "iç bahçe bankı", "garden bench"),
    ("glass_wall", "cam duvar", "glass wall"),
    ("hacker_station", "hacker istasyonu", "hacker station"),
    ("hanging_chair", "asılı koltuk", "hanging chair"),
    ("hologram", "hologram kaidesi", "hologram pedestal"),
    ("ice_cream_counter", "dondurma tezgahı", "gelato counter"),
    ("jump_rope", "ip atlama alanı", "jump rope area"),
    ("kanban", "kanban panosu", "kanban board"),
    ("kitchen_island", "mutfak adası", "kitchen island"),
    ("light_table", "ışıklı masa", "light table"),
    ("magnet_board", "mıknatıslı pano", "magnetic board"),
    ("mail_tube", "posta borusu", "mail tube"),
    ("microfilm", "mikrofilm okuyucu", "microfilm reader"),
    ("mirror", "boy aynası", "full-length mirror"),
    ("music_player", "müzik çalar", "music player"),
    ("obsidian_table", "obsidyen sekizgen masa", "obsidian octagonal table"),
    ("orb_bench", "anı küresi tezgâhı", "memory orb bench"),
    ("orb_cabinet", "anı küresi dolabı", "memory orb cabinet"),
    ("planet_model", "gezegen maketi", "planet model"),
    ("plant_wall", "bitki duvarı", "plant wall"),
    ("planter", "saksılık", "planter"),
    ("plasma_core", "plazma çekirdeği", "plasma core"),
    ("pull_up_bar", "barfiks barı", "pull-up bar"),
    ("punch_bag", "kum torbası", "punching bag"),
    ("robot_bay", "robot yuvası", "robot bay"),
    ("robot_station", "robot istasyonu", "robot station"),
    ("samovar", "semaver", "samovar"),
    ("sand_stove", "kum ocağı", "hot-sand stove"),
    ("scan_cabin", "tarama kabini", "scan cabin"),
    ("sculpture", "heykel", "sculpture"),
    ("showcase", "vitrin", "showcase"),
    ("shower", "ışık ve buhar kabini", "light and steam cabin"),
    ("sofa", "köşe koltuk", "corner sofa"),
    ("switch_panel", "zamanlayıcı şalter panosu", "timer switch panel"),
    ("swivel_chair", "döner koltuk", "swivel chair"),
    ("synthesizer", "synthesizer ve mikrofon", "synthesizer and microphone"),
    ("synthesizer_food", "yemek sentezleyici", "food synthesizer"),
    ("telescope", "teleskop", "telescope"),
    ("toilet", "tuvalet kabini", "toilet cabin"),
    ("treadmill", "koşu bandı", "treadmill"),
    ("tv", "televizyon", "television"),
    ("typewriter", "daktilo", "typewriter"),
    ("wardrobe", "gardırop", "wardrobe"),
    ("washbasin", "aynalı lavabo", "mirrored washbasin"),
    ("washing_machine", "çamaşır makinesi", "washing machine"),
    ("water_wall", "su duvarı", "water wall"),
    ("weight_bench", "ağırlık sehpası", "weight bench"),
    ("whiteboard", "beyaz tahta", "whiteboard"),
    ("window_seat", "seyir koltuğu", "window seat"),
    ("wine_corner", "şarap köşesi", "wine corner"),
];

pub const DOING: [(&str, &str, &str); 55] = [
    ("eat", "yemek yiyorum", "I am eating a meal"),
    ("drink", "su içiyorum", "I am drinking water"),
    ("sleep", "uyuyorum", "I am sleeping"),
    ("shower", "duş alıyorum", "I am taking a shower"),
    ("brush", "dişlerimi fırçalıyorum", "I am brushing my teeth"),
    ("toilet", "tuvaletteyim", "I am on the toilet"),
    ("exercise", "spor yapıyorum", "I am working out"),
    ("coffee", "kahve içiyorum", "I am having a coffee"),
    ("snack", "buzdolabından bir şey atıştırıyorum", "I am having a snack from the fridge"),
    ("fruit", "mutfak adasında meyve yiyorum", "I am eating fruit at the kitchen island"),
    ("lounge", "köşe koltukta uzanıyorum", "I am lounging on the corner sofa"),
    ("spin", "döner koltukta dönüyorum", "I am spinning in the swivel chair"),
    (
        "puzzle",
        "sehpadaki küp bulmacayla oynuyorum",
        "I am playing with the cube puzzle on the coffee table",
    ),
    ("music", "müzik açıp dans ediyorum", "I am dancing to music"),
    ("stargaze", "cam duvardan uzayı izliyorum", "I am watching space through the glass wall"),
    ("plants", "bitki duvarını suluyorum", "I am watering the plant wall"),
    ("handheld", "tekli koltukta oyun oynuyorum", "I am playing a handheld game in the armchair"),
    ("read", "kitap okuyorum", "I am reading a book"),
    ("wine", "şarap içiyorum", "I am having a glass of wine"),
    ("wardrobe", "gardırobu karıştırıyorum", "I am looking through the wardrobe"),
    ("mirror", "aynada kendime bakıyorum", "I am looking at myself in the mirror"),
    ("aquarium", "akvaryumdaki balıkları besliyorum", "I am feeding the fish in the aquarium"),
    ("swing", "asılı koltukta sallanıyorum", "I am swinging in the hanging chair"),
    ("telescope", "teleskopla uzaya bakıyorum", "I am looking through the telescope"),
    ("laundry", "dönen çamaşırları izliyorum", "I am watching the laundry spin"),
    ("chess", "satranç oynuyorum", "I am playing chess"),
    ("planet", "gezegen maketini çeviriyorum", "I am spinning the planet model"),
    ("gallery", "tablolara bakıyorum", "I am looking at the paintings"),
    ("garden", "iç bahçede oturuyorum", "I am sitting in the indoor garden"),
    ("water_wall", "su duvarına dokunuyorum", "I am touching the water wall"),
    ("showcase", "vitrine bakıyorum", "I am looking into the showcase"),
    ("sculpture", "heykelin çevresinde dolaşıyorum", "I am walking around the sculpture"),
    ("window_seat", "seyir koltuğundan uzayı izliyorum", "I am watching space from the window seat"),
    ("bench", "koridor bankında oturuyorum", "I am sitting on a corridor bench"),
    ("console", "konsoldaki çiçekleri düzeltiyorum", "I am tidying the flowers on the console"),
    ("planter", "saksıları suluyorum", "I am watering the planters"),
    ("tv", "salonda televizyon izliyorum", "I am watching TV in the living room"),
    ("cigarette", "terasta sigara içiyorum", "I am smoking a cigarette on the terrace"),
    ("cigar", "terasta puro içiyorum", "I am smoking a cigar on the terrace"),
    ("tea", "semaverden çay içiyorum", "I am having tea from the samovar"),
    (
        "turkish_coffee",
        "kumda Türk kahvesi pişirip içiyorum",
        "I am making Turkish coffee on hot sand and drinking it",
    ),
    ("ice_cream", "terasta dondurma yiyorum", "I am having ice cream on the terrace"),
    (
        "park_bench",
        "parkta bankta oturup göleti izliyorum",
        "I am sitting on a park bench watching the pond",
    ),
    ("park_lounger", "parkta şezlongda uzanıyorum", "I am lying on a lounger in the park"),
    ("sunset_bench", "plajda gün batımını izliyorum", "I am watching the sunset on the beach"),
    ("beach_lounger", "plajda şezlongda güneşleniyorum", "I am sunbathing on a beach lounger"),
    ("campfire", "kamp ateşinin başında ısınıyorum", "I am warming up by the campfire"),
    ("fishing", "kamp gölünde balık tutuyorum", "I am fishing in the camp lake"),
    (
        "star_lounger",
        "kampta şezlongda yıldızları izliyorum",
        "I am watching the stars from a lounger at the camp",
    ),
    (
        "gallery_bench",
        "galeride bankta oturup sergiyi izliyorum",
        "I am sitting on a gallery bench taking in the exhibition",
    ),
    (
        "sculpture_view",
        "sergi bahçesinde bir heykeli inceliyorum",
        "I am studying a sculpture in the sculpture garden",
    ),
    ("cafe", "kafede bir masada oturuyorum", "I am sitting at a table in the café"),
    (
        "camp_telescope",
        "kamp terasında teleskopla gökyüzüne bakıyorum",
        "I am looking at the sky through the telescope on the camp terrace",
    ),
    (
        "marshmallow",
        "kamp ateşinde marshmallow kızartıyorum",
        "I am roasting marshmallows at the campfire",
    ),
    ("stone_skip", "lagünde taş sektiriyorum", "I am skipping stones on the lagoon"),
];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum HereWords {
    NextTo,
    Nearest,
    Standing,
    Walking,
    Going,
    Sitting,
    Using,
    Cryo,
    Doing,
    RoomItems,
    NearItems,
    Live,
    Many,
    Hair,
    Beard,
    Wearing,
    NoRobotsRoom,
    NoRobotsCorridor,
    RobotsRoom,
    RobotsCorridor,
    Robot,
    RobotWalking,
    RobotWorking,
    RobotWaiting,
    RobotApproval,
    RobotStanding,
    RobotUnnamed,
}

pub fn here_words(words: HereWords) -> (&'static str, &'static str) {
    match words {
        HereWords::NextTo => ("Yanımda: {item}.", "Next to me: {item}."),
        HereWords::Nearest => ("En yakın eşya: {item}.", "The nearest item: {item}."),
        HereWords::Standing => ("Şu an ayakta duruyorum.", "Right now I am standing."),
        HereWords::Walking => ("Şu an yürüyorum.", "Right now I am walking."),
        HereWords::Going => ("Gittiğim yer: {place}.", "Where I am going: {place}."),
        HereWords::Sitting => ("Şu an oturuyorum: {item}.", "Right now I am sitting on: {item}."),
        HereWords::Using => ("Şu an kullandığım eşya: {item}.", "Right now I am using: {item}."),
        HereWords::Cryo => ("Şu an kriyo kapsülündeyim.", "Right now I am in the cryo pod."),
        HereWords::Doing => ("Şu an {doing}.", "Right now {doing}."),
        HereWords::RoomItems => ("Odadaki eşyalar: {items}.", "Items in the room: {items}."),
        HereWords::NearItems => ("Yakındaki eşyalar: {items}.", "Items nearby: {items}."),
        HereWords::Live => ("{item} (live: {names})", "{item} (live: {names})"),
        HereWords::Many => ("{item} ×{count}", "{item} ×{count}"),
        HereWords::Hair => ("Saçım: {hair}.", "My hair: {hair}."),
        HereWords::Beard => ("Sakalım: {beard}.", "My beard: {beard}."),
        HereWords::Wearing => ("Üstümde: {worn}.", "I am wearing: {worn}."),
        HereWords::NoRobotsRoom => ("Odada robot yok.", "There are no robots in the room."),
        HereWords::NoRobotsCorridor => ("Koridorda robot yok.", "There are no robots in the corridor."),
        HereWords::RobotsRoom => ("Odadaki robotlar: {robots}.", "Robots in the room: {robots}."),
        HereWords::RobotsCorridor => ("Koridordaki robotlar: {robots}.", "Robots in the corridor: {robots}."),
        HereWords::Robot => ("“{title}”: {doing}", "“{title}”: {doing}"),
        HereWords::RobotWalking => ("yürüyor", "walking"),
        HereWords::RobotWorking => ("{item} başında çalışıyor", "working at the {item}"),
        HereWords::RobotWaiting => ("sırada bekliyor", "waiting in line"),
        HereWords::RobotApproval => ("onay bekliyor", "waiting for approval"),
        HereWords::RobotStanding => ("duruyor", "standing"),
        HereWords::RobotUnnamed => ("adsız robot", "unnamed robot"),
    }
}

pub const DRUNK: [(&str, &str); 3] = [
    ("Çakırkeyfim.", "I am tipsy."),
    ("Sarhoşum.", "I am drunk."),
    ("Zil zurna sarhoşum.", "I am blind drunk."),
];

pub fn drunk_words(level: u64) -> Option<(&'static str, &'static str)> {
    let at = usize::try_from(level).ok()?.checked_sub(1)?;
    DRUNK.get(at.min(DRUNK.len() - 1)).copied()
}

pub fn room(id: &str) -> &'static Room {
    ROOMS.iter().find(|r| r.id == id).unwrap_or(&ROOMS[ROOMS.len() - 1])
}

pub fn item_name(kind: &str) -> Option<(&'static str, &'static str)> {
    ITEMS.iter().find(|(k, _, _)| *k == kind).map(|(_, tr, en)| (*tr, *en))
}

pub fn doing(kind: &str) -> Option<(&'static str, &'static str)> {
    DOING.iter().find(|(k, _, _)| *k == kind).map(|(_, tr, en)| (*tr, *en))
}
