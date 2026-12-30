//! What the engram does in each activity, one plain line per kind in both languages, said to it as "you". The tool
//! text lists every kind under each place it happens at with this line, so the line says what the body does there
//! (looks at, sits on, plays, makes) and never names a room or a venue: the place it stands under says where. Where
//! the act differs by place (music, working out, the venues' own ways with a need), a place line says what it is there.

pub const KIND_LINES: [(&str, &str, &str); 139] = [
    // The needs.
    ("eat", "bir yemek yersin; açlığı giderir", "you eat a meal; it ends hunger"),
    ("drink", "su içersin; susuzluğu giderir", "you drink water; it ends thirst"),
    ("sleep", "yatağında uyursun; uykuyu giderir", "you sleep in your bed; it ends sleepiness"),
    ("shower", "duş alırsın; temizliği karşılar", "you take a shower; it meets hygiene"),
    (
        "brush",
        "dişlerini fırçalarsın; ağız temizliğini karşılar",
        "you brush your teeth; it meets oral hygiene",
    ),
    ("toilet", "tuvalete gidersin", "you use the toilet"),
    (
        "exercise",
        "spor yaparsın; hareket ihtiyacını karşılar",
        "you work out; it meets the need to move",
    ),
    // Pastimes in the house.
    ("coffee", "bir kahve içersin", "you have a coffee"),
    ("snack", "buzdolabından bir şey atıştırırsın", "you have a snack from the fridge"),
    ("fruit", "mutfak adasında meyve yersin", "you eat fruit at the kitchen island"),
    ("lounge", "köşe koltukta uzanırsın", "you lounge on the corner sofa"),
    ("spin", "döner sandalyede dönersin", "you spin in the swivel chair"),
    (
        "puzzle",
        "sehpadaki küp bulmacayla oynarsın",
        "you play with the cube puzzle on the coffee table",
    ),
    (
        "listen_music",
        "müzik açıp dinlersin; müzik yapmazsın",
        "you put music on and listen to it; you make no music",
    ),
    ("stargaze", "cam duvardan uzayı izlersin", "you watch space through the glass wall"),
    ("plants", "bitki duvarını sularsın", "you water the plant wall"),
    ("handheld", "berjerde el konsolunda oyun oynarsın", "you play a handheld game in the armchair"),
    ("read", "bir kitap okursun", "you read a book"),
    ("wine", "bir kadeh şarap içersin", "you have a glass of wine"),
    ("bar", "kendine bir içki hazırlayıp içersin", "you make yourself a drink and drink it"),
    (
        "wardrobe",
        "gardıroptan giyinirsin; görünüşünü değiştirir",
        "you dress from the wardrobe; it changes your look",
    ),
    ("mirror", "aynada kendine bakarsın", "you look at yourself in the mirror"),
    ("aquarium", "akvaryumdaki balıkları beslersin", "you feed the fish in the aquarium"),
    ("swing", "asılı sandalyede sallanırsın", "you swing in the hanging chair"),
    ("telescope", "teleskoptan bakarsın", "you look through the telescope"),
    (
        "chess",
        "satranç tahtasında tek başına satranç oynarsın",
        "you play chess on your own at the chess board",
    ),
    ("planet", "gezegen maketini çevirirsin", "you spin the planet model"),
    (
        "gallery",
        "tablo galerisinde asılı tablolara bakarsın; resim yapmazsın",
        "you look at the paintings hung in the picture gallery; you paint nothing",
    ),
    ("garden", "iç bahçede oturursun", "you sit in the indoor garden"),
    ("water_wall", "su duvarına dokunursun", "you touch the water wall"),
    ("showcase", "vitrine bakarsın", "you look into the showcase"),
    (
        "view_sculpture",
        "heykelin çevresinde dolaşıp ona bakarsın; heykel yapmazsın",
        "you walk round the sculpture, looking at it; you make no sculpture",
    ),
    ("window_seat", "pencere oturağından uzayı izlersin", "you watch space from the window seat"),
    ("bench", "bir bankta oturursun", "you sit on a bench"),
    ("console", "konsoldaki çiçekleri düzeltirsin", "you tidy the flowers on the console"),
    ("planter", "saksıları sularsın", "you water the planters"),
    ("tv", "televizyon izlersin", "you watch TV"),
    ("guitar", "gitar çalarsın", "you play the guitar"),
    ("violin", "keman çalarsın", "you play the violin"),
    ("piano", "piyano çalarsın", "you play the piano"),
    ("harp", "arp çalarsın", "you play the harp"),
    ("flute", "flüt çalarsın", "you play the flute"),
    ("cigarette", "bir sigara içersin", "you smoke a cigarette"),
    ("cigar", "bir puro içersin", "you smoke a cigar"),
    ("tea", "semaverden çay içersin", "you have tea from the samovar"),
    (
        "turkish_coffee",
        "kumda Türk kahvesi pişirip içersin",
        "you make Turkish coffee on hot sand and drink it",
    ),
    ("ice_cream", "dondurma yersin", "you have an ice cream"),
    ("face_wash", "lavaboda yüzünü yıkarsın", "you wash your face at the washbasin"),
    ("shave", "lavaboda tıraş olursun", "you shave at the washbasin"),
    ("beard_trim", "lavaboda sakalını düzeltirsin", "you trim your beard at the washbasin"),
    ("hair_comb", "aynada saçını tararsın", "you comb your hair at the mirror"),
    ("hair_dry", "saç kurutma makinesiyle saçını kurutursun", "you dry your hair with the hair dryer"),
    ("face_mask", "yüzüne maske sürersin", "you put on a face mask"),
    ("cream", "yüzüne krem sürersin", "you put cream on your face"),
    ("makeup", "makyaj masasında makyaj yaparsın", "you do your makeup at the vanity table"),
    ("nail_clip", "tırnaklarını kesersin", "you clip your nails"),
    ("nail_polish", "tırnaklarına oje sürersin", "you paint your nails with polish"),
    ("perfume", "parfüm sürersin", "you put on perfume"),
    ("video_game", "konsolda video oyunu oynarsın", "you play a video game on the console"),
    (
        "pool",
        "bilardo masasında tek başına bilardo oynarsın",
        "you play pool on your own at the pool table",
    ),
    ("darts", "tek başına dart atarsın", "you throw darts on your own"),
    ("foosball", "langırt oynarsın", "you play foosball"),
    ("table_tennis", "masa tenisi oynarsın", "you play table tennis"),
    ("arcade", "atari makinesinde oynarsın", "you play on the arcade cabinet"),
    ("pinball", "tilt oynarsın", "you play pinball"),
    ("go", "Go masasında tek başına Go oynarsın", "you play Go on your own at the Go table"),
    ("knitting", "örgü örersin; bir parça yaparsın", "you knit; you make a piece"),
    ("sewing", "dikiş dikersin; bir parça yaparsın", "you sew; you make a piece"),
    ("jewellery", "takı yaparsın", "you make jewellery"),
    (
        "calligraphy",
        "hat yazarsın; bir yazı yaparsın",
        "you do calligraphy; you make a piece of writing",
    ),
    ("origami", "kâğıt katlayıp origami yaparsın", "you fold paper into origami"),
    ("pottery", "çarkta çömlek yaparsın", "you throw a pot on the wheel"),
    ("scale_model", "bir maket yaparsın", "you build a scale model"),
    ("wood_carving", "tahta oyarsın; bir parça yaparsın", "you carve wood; you make a piece"),
    (
        "painting",
        "şövalede resim yaparsın; bir tablo yaparsın",
        "you paint at the easel; you make a painting",
    ),
    ("run_model_train", "maket treni çalıştırırsın", "you run the model train"),
    ("jigsaw", "yapboz yaparsın", "you do a jigsaw"),
    ("block_building", "bloklarla bir şey kurarsın", "you build with blocks"),
    ("juggling", "jonglörlük yaparsın", "you juggle"),
    ("yoga", "yoga matında yoga yaparsın", "you do yoga on the yoga mat"),
    ("meditation", "meditasyon yaparsın", "you meditate"),
    ("film", "bir film izlersin", "you watch a film"),
    ("series", "bir dizi izlersin", "you watch a series"),
    ("documentary", "bir belgesel izlersin", "you watch a documentary"),
    ("popcorn", "patlamış mısır yapıp yersin", "you make popcorn and eat it"),
    ("water_plants", "bitkileri sularsın", "you water the plants"),
    ("prune", "bitkileri budarsın", "you prune the plants"),
    ("sow", "tohum ekersin", "you sow seeds"),
    ("repot", "bir bitkiyi saksı değiştirirsin", "you repot a plant"),
    ("harvest", "hasat yaparsın", "you harvest"),
    ("pick_flowers", "çiçek toplarsın", "you pick flowers"),
    (
        "gauges",
        "kontrol konsolundaki göstergeleri okursun",
        "you read the gauges at the control console",
    ),
    ("plant_walk", "makinelerin arasında dolaşırsın", "you walk round the machines"),
    ("dance", "aynanın önünde serbestçe dans edersin", "you dance freely in front of the mirror"),
    (
        "dance_practice",
        "bale barında ısınıp aynanın önünde bir kombinasyon çalışırsın",
        "you warm up at the ballet barre and drill a combination in front of the mirror",
    ),
    (
        "karaoke",
        "karaoke sahnesinde kendi şarkılarından birini söylersin",
        "you sing one of your own songs on the karaoke stage",
    ),
    ("swim", "havuzda yüzersin", "you swim in the pool"),
    ("poolside", "havuz kenarındaki şezlongda uzanırsın", "you lie on a lounger by the pool"),
    ("sauna", "saunada oturursun", "you sit in the sauna"),
    ("steam_room", "buharda oturursun", "you sit in the steam"),
    ("jacuzzi", "jakuzide oturursun", "you sit in the jacuzzi"),
    (
        "massage",
        "masaj masasına uzanırsın; boştaki bir robot masaj yapar",
        "you lie on the massage table and an idle robot gives you a massage",
    ),
    ("nap", "kısa bir şekerleme yaparsın", "you take a short nap"),
    // Pastimes in the station's park.
    (
        "park_walk",
        "parkın yürüyüş yolunda bir tur yürürsün",
        "you walk a lap of the park's walking lane",
    ),
    ("park_bench", "bir bankta oturursun", "you sit on a bench"),
    ("park_lawn", "çimenlere uzanırsın", "you lie on the grass"),
    (
        "park_sketch",
        "bir bankta oturup manzaranın eskizini çizersin; bir eskiz yaparsın",
        "you sit on a bench and sketch the view; you make a sketch",
    ),
    ("park_yoga", "raftan aldığın bir minderde yoga yaparsın", "you do yoga on a mat from the rack"),
    ("park_meditation", "bir minderde meditasyon yaparsın", "you meditate on a mat"),
    (
        "park_listen_music",
        "kulaklıkla müzik dinlersin; müzik yapmazsın",
        "you listen to music on headphones; you make no music",
    ),
    (
        "park_pond",
        "gölet iskelesinde oturup suyu izlersin",
        "you sit on the pond's jetty and watch the water",
    ),
    // Pastimes in the station's gallery.
    (
        "galeri_view_artwork",
        "World'ün koleksiyonundan asılı bir esere bakarsın; resim yapmazsın",
        "you look at a work of the World's collection hung on the wall; you paint nothing",
    ),
    (
        "galeri_view_own_drawing",
        "asılı, BlackShard'da yaptığın kendi çizimlerinden birine bakarsın (yalnızca asılı çizim varken); çizim yapmazsın",
        "you look at one of your own drawings made in BlackShard, hung on the wall (only while one hangs); you draw nothing",
    ),
    (
        "galeri_view_sculpture",
        "bir heykelin çevresinde yavaşça dolaşıp ona bakarsın; heykel yapmazsın",
        "you walk slowly round a sculpture, looking at it; you make no sculpture",
    ),
    (
        "galeri_sit_bench",
        "bir bankta oturup duvarlardaki eserlere bakarsın",
        "you sit on a bench and look at the works on the walls",
    ),
    (
        "galeri_sit_pool",
        "yansıma havuzunun kenarında oturup heykelleri izlersin",
        "you sit at the edge of the reflection pool and watch the sculptures",
    ),
    // Pastimes on the station's artificial beach.
    ("plaj_sunbathe", "bir şezlongda güneşlenirsin", "you sunbathe on a lounger"),
    (
        "plaj_towel",
        "raftan bir havlu alıp kuma serer, üstünde uzanırsın",
        "you take a towel from the shelf, spread it on the sand and lie on it",
    ),
    (
        "plaj_sandcastle",
        "kova ve kürekle kumdan bir kale yaparsın",
        "you build a sandcastle with a bucket and spade",
    ),
    (
        "plaj_sunset",
        "bir bankta oturup yapay ufukta gün batımını izlersin",
        "you sit on a bench and watch the sunset on the artificial horizon",
    ),
    ("plaj_skip", "iskeleden lagüne taş sektirirsin", "you skip stones on the lagoon from the jetty"),
    // Pastimes at the station's camp.
    (
        "kamp_marshmallow",
        "ateşin başında bir sandalyede oturup marshmallow kızartırsın",
        "you sit in a chair by the campfire and toast marshmallows",
    ),
    (
        "kamp_guitar",
        "ateşin başında bir sandalyede oturup sandıktan aldığın gitarı çalarsın",
        "you sit in a chair by the campfire and play the guitar from the chest",
    ),
    ("kamp_hammock", "hamakta uzanırsın", "you lie in the hammock"),
    // The house's chores and the life support checks.
    ("dishes", "lavaboda bulaşıkları yıkarsın", "you wash the dishes at the sink"),
    ("wipe_table", "yemek masasını silersin", "you wipe the dining table"),
    ("make_bed", "yatağı toplarsın", "you make the bed"),
    (
        "laundry",
        "çamaşırları çamaşır makinesinde yıkarsın",
        "you wash the laundry in the washing machine",
    ),
    ("fold", "ütü masasında çamaşırları katlarsın", "you fold the laundry at the ironing board"),
    ("iron", "ütü masasında çamaşırları ütülersin", "you iron the laundry at the ironing board"),
    ("trash", "çöpü çöp şutuna götürürsün", "you take the trash to the chute"),
    ("sweep", "süpürgeyle yerleri süpürürsün", "you sweep the floors with the broom"),
    ("dust", "mobilyaların tozunu alırsın", "you dust the furniture"),
    ("mop", "yerleri paspaslarsın", "you mop the floor"),
    ("clean_bathroom", "banyoyu temizlersin", "you clean the bathroom"),
    ("windows", "camları silersin", "you clean the windows"),
    (
        "scrubber_filter",
        "oksijen arıtıcısının filtresini değiştirirsin",
        "you swap the oxygen scrubber's filter",
    ),
    ("tank_check", "su tanklarını denetlersin", "you check the water tanks"),
    ("power_check", "güç dağıtım panelini denetlersin", "you check the power distribution panel"),
];

/// What an activity is at one place, where it differs from the kind's own line: the station's venues serve the needs
/// their own way (a robot at a table, a picnic, a lounger, the camp's own grill, cooler, cezve and tents). Keyed by
/// the kind and the registry's place key.
pub const PLACE_LINES: [(&str, &str, &str, &str); 26] = [
    ("listen_music", "ev.salon", "müzik çalarda bir parça açıp onunla dans edersin; müzik yapmazsın", "you put a track on at the music player and dance to it; you make no music"),
    ("listen_music", "ev.muzik", "raftan bir plak alıp pikaba koyar, dinleme koltuğunda dinlersin; müzik yapmazsın", "you take a record from the shelf, put it on the turntable and listen from the listening chair; you make no music"),
    ("listen_music", "ev.karaoke", "müzik kutusunda bir parça açıp onunla dans edersin; müzik yapmazsın", "you put a track on at the jukebox and dance to it; you make no music"),
    ("exercise", "ev.spor", "barfiks barında, ağırlık sehpasında, ip atlayarak, kum torbasında ya da koşu bandında spor yaparsın; hareket ihtiyacını karşılar", "you work out at the pull-up bar, the weight bench, the jump rope, the punch bag or the treadmill; it meets the need to move"),
    ("exercise", "istasyon.park", "koşu parkurunda tur atarsın ya da barfiks barı, paralel bar ya da esneme barıyla çalışırsın; hareket ihtiyacını karşılar", "you run laps of the running track, or work out at the pull-up bar, the parallel bars or the stretch bar; it meets the need to move"),
    ("exercise", "istasyon.plaj", "yüzme kulvarlarında boy atarsın; hareket ihtiyacını karşılar", "you swim lengths in the swimming lanes; it meets the need to move"),
    ("eat", "istasyon.kafe.kafe", "bir kafe masasına oturursun, kafenin servis robotu evin menüsünden yemeği getirir ve masayı toplar; açlığı giderir", "you sit at a café table, the café's service robot brings the dish from the house menu and clears the table; it ends hunger"),
    ("drink", "istasyon.kafe.kafe", "bir kafe masasında, servis robotunun getirdiği içeceği içersin; susuzluğu giderir", "you drink what the café's service robot brings to your table; it ends thirst"),
    ("coffee", "istasyon.kafe.kafe", "bir kafe masasında, servis robotunun getirdiği kahveyi içersin", "you have a coffee the café's service robot brings to your table"),
    ("toilet", "istasyon.kafe.kafe", "kafenin tuvaletine gidersin", "you use the café's toilet"),
    ("eat", "istasyon.kafe.restoran", "bir restoran masasına oturursun, restoranın servis robotu evin menüsünden yemeği getirir ve masayı toplar; açlığı giderir", "you sit at a restaurant table, the restaurant's service robot brings the dish from the house menu and clears the table; it ends hunger"),
    ("drink", "istasyon.kafe.restoran", "bir restoran masasında, servis robotunun getirdiği içeceği içersin; susuzluğu giderir", "you drink what the restaurant's service robot brings to your table; it ends thirst"),
    ("coffee", "istasyon.kafe.restoran", "bir restoran masasında, servis robotunun getirdiği kahveyi içersin", "you have a coffee the restaurant's service robot brings to your table"),
    ("bar", "istasyon.kafe.bar", "bir bar taburesine ya da bar masasına oturursun, barın robotu içkini hazırlayıp getirir", "you sit on a bar stool or at a high bar table and the bar's robot makes and brings your drink"),
    ("eat", "istasyon.park", "park büfesinin robotunun hazırladığı bir piknik sepetini piknik çimenine serip yersin; açlığı giderir", "you take a picnic the park buffet's robot packs to the picnic lawn and eat it there; it ends hunger"),
    ("drink", "istasyon.park", "büfeden aldığın termostan bir bankta içersin; susuzluğu giderir", "you drink from a thermos from the buffet on a bench; it ends thirst"),
    ("coffee", "istasyon.park", "büfeden aldığın termostan bir bankta kahve içersin", "you have a coffee from a thermos from the buffet on a bench"),
    ("eat", "istasyon.plaj", "bir şezlongda uzanırsın, plaj büfesinin robotu yemeği getirir; açlığı giderir", "you lie on a lounger and the beach buffet's robot brings your meal; it ends hunger"),
    ("drink", "istasyon.plaj", "bir şezlongda, büfenin robotunun getirdiği soğuk içeceği içersin; susuzluğu giderir", "you drink a cold drink the buffet's robot brings to your lounger; it ends thirst"),
    ("snack", "istasyon.plaj", "bir şezlongda, büfenin robotunun getirdiği atıştırmalığı yersin", "you have a snack the buffet's robot brings to your lounger"),
    ("ice_cream", "istasyon.plaj", "bir şezlongda, büfenin robotunun getirdiği dondurmayı yersin", "you have an ice cream the buffet's robot brings to your lounger"),
    ("eat", "istasyon.kamp", "soğutucudan evin mangal yemeklerinden birini ya da balık tutma iskelesinde tuttuğun bir alabalığı mangalda pişirip bir kamp sandalyesinde yersin; açlığı giderir", "you grill one of the house's grill dishes from the cooler, or a trout you catch at the fishing deck, and eat it in a camp chair; it ends hunger"),
    ("drink", "istasyon.kamp", "soğutucudan soğuk bir içecek alıp bir kamp sandalyesinde içersin; susuzluğu giderir", "you take a cold drink from the cooler and drink it in a camp chair; it ends thirst"),
    ("coffee", "istasyon.kamp", "kamp ocağında cezvede kahve demleyip bir kamp sandalyesinde içersin; burada susuzluğu da giderir", "you brew coffee in the cezve on the stove and drink it in a camp chair; here it ends thirst too"),
    ("turkish_coffee", "istasyon.kamp", "kamp ocağında cezvede Türk kahvesi pişirip bir kamp sandalyesinde içersin; burada susuzluğu da giderir", "you brew Turkish coffee in the cezve on the stove and drink it in a camp chair; here it ends thirst too"),
    ("sleep", "istasyon.kamp", "bir çadırda, uyku tulumunda uyursun; uykuyu giderir", "you sleep in a tent, in a sleeping bag; it ends sleepiness"),
];

/// What an activity is at a place: its own line there, or the kind's line.
pub fn line_at(kind: &str, place_key: &str) -> Option<(&'static str, &'static str)> {
    PLACE_LINES
        .iter()
        .find(|(k, p, _, _)| *k == kind && *p == place_key)
        .map(|(_, _, tr, en)| (*tr, *en))
        .or_else(|| line(kind))
}

/// The line for a kind, in a language.
pub fn line(kind: &str) -> Option<(&'static str, &'static str)> {
    KIND_LINES.iter().find(|(k, _, _)| *k == kind).map(|(_, tr, en)| (*tr, *en))
}
