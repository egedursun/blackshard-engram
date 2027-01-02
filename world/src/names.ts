import { COLD, CORNER_WINES, HOT } from "./items/beverages";
import { drink as barDrink } from "./items/drinks";
import { SERVED } from "./items/meals";
import { DRINKS } from "./items/drinks";
import { SNACKS } from "./items/snacks";
import { BEACH_MEAL_IDS, BEACH_SNACKS } from "./items/plaj-menu";
import { THERMOS_DRINKS } from "./items/park-menu";
import itemNames from "./protocol/item-names.json";

// The camp's grill dishes (server kamp.rs GRILL_MEALS).
export const KAMP_GRILL = ["kofte", "kebab", "grilled_chicken", "grilled_salmon", "grilled_vegetables"];


export type Name = { tr: string; en: string };
export type NameLang = "tr" | "en";

function upper(text: string, lang: NameLang): string {
  return text.charAt(0).toLocaleUpperCase(lang === "tr" ? "tr-TR" : "en-GB") + text.slice(1);
}

export function variantNames(kind: string, head: Name, list: readonly { id: string; tr: string; en: string }[]): Record<string, Name> {
  return Object.fromEntries(list.map((v) => [`${kind}.${v.id}`, { tr: `${head.tr} · ${upper(v.tr, "tr")}`, en: `${head.en} · ${upper(v.en, "en")}` }]));
}

// Every item's name comes from the server's place registry (src/protocol/item-names.json, written from
// server/src/places.rs), so the screen and the engram's facts name an item the same way; only what is not a placed item
// (where a thing stands, the phone) is named here.
const PLACED: Record<string, Name> = Object.fromEntries(
  (itemNames as string).split("\n").map((row) => {
    const [k, tr, en] = row.split("|");
    return [k, { tr: upper(tr, "tr"), en: upper(en, "en") }];
  }),
);

export const ITEMS: Record<string, Name> = {
  in_place: { tr: "Olduğu yer", en: "Where it stands" },
  phone: { tr: "Cep telefonu", en: "Phone" },
  // The tablet the engram uses its tools on outside the house (the record names it for a tool used there).
  tablet: { tr: "Tablet", en: "Tablet" },
  ...PLACED,
};


export const HOBBY_DOING: Record<string, Name> = {
  knitting: { tr: "Örgü örüyor", en: "Knitting" },
  sewing: { tr: "Dikiş dikiyor", en: "Sewing" },
  jewellery: { tr: "Takı yapıyor", en: "Making jewellery" },
  calligraphy: { tr: "Kaligrafi yapıyor", en: "Doing calligraphy" },
  origami: { tr: "Origami katlıyor", en: "Folding origami" },
  pottery: { tr: "Çarkta çömlek yapıyor", en: "Throwing a pot on the wheel" },
  scale_model: { tr: "Maket yapıyor", en: "Building a scale model" },
  wood_carving: { tr: "Ahşap oyuyor", en: "Carving wood" },
  painting: { tr: "Şövalede resim yapıyor", en: "Painting at the easel" },
  run_model_train: { tr: "Model treni çalıştırıyor", en: "Running the model train" },
  jigsaw: { tr: "Yapboz yapıyor", en: "Doing a jigsaw" },
  block_building: { tr: "Bloklarla yapı kuruyor", en: "Building with blocks" },
  juggling: { tr: "Hokkabazlık yapıyor", en: "Juggling" },
  yoga: { tr: "Yoga yapıyor", en: "Doing yoga" },
  meditation: { tr: "Meditasyon yapıyor", en: "Meditating" },
};

export const GARDEN_DOING: Record<string, Name> = {
  water_plants: { tr: "Serada bitkileri suluyor", en: "Watering the plants in the greenhouse" },
  prune: { tr: "Serada bitkileri buduyor", en: "Pruning the plants in the greenhouse" },
  sow: { tr: "Seraya tohum ekiyor", en: "Sowing seeds in the greenhouse" },
  repot: { tr: "Serada saksı değiştiriyor", en: "Repotting a plant in the greenhouse" },
  harvest: { tr: "Seradan ürün topluyor", en: "Harvesting in the greenhouse" },
  pick_flowers: { tr: "Seradan çiçek topluyor", en: "Picking flowers in the greenhouse" },
};

export const NEEDS: Record<string, Name> = {
  hunger: { tr: "Açlık", en: "Hunger" },
  thirst: { tr: "Susuzluk", en: "Thirst" },
  sleep: { tr: "Uyku", en: "Sleep" },
  hygiene: { tr: "Temizlik", en: "Hygiene" },
  oral: { tr: "Ağız temizliği", en: "Oral hygiene" },
  toilet: { tr: "Tuvalet", en: "Toilet" },
  movement: { tr: "Hareket", en: "Movement" },
};

export const ACTIVITIES: Record<string, Name> = {
  idle: { tr: "Durma", en: "Idle" },
  walk: { tr: "Yürüme", en: "Walking" },
  stretch: { tr: "Esneme", en: "Stretching" },
  think: { tr: "Düşünme", en: "Thinking" },
  talk: { tr: "Konuşma", en: "Talking" },
  queue: { tr: "Sırada bekleme", en: "Waiting in line" },
  approval: { tr: "Onay bekleme", en: "Waiting for approval" },
  answer_wait: { tr: "Cevap bekleme", en: "Waiting for an answer" },
  error: { tr: "Şaşırma", en: "Puzzled" },
  denied: { tr: "Reddedilme", en: "Denied" },
  stopped: { tr: "Durdurulma", en: "Stopped" },
  engram_reply: { tr: "Collective cevabı", en: "Collective reply" },
  yawn: { tr: "Uykulu esneme", en: "Yawning" },
  look_around: { tr: "Etrafa bakınma", en: "Looking around" },
  hands_in_pockets: { tr: "Eller cepte", en: "Hands in pockets" },
  "sit_brief.bench": { tr: "Kısa oturma · Bank", en: "Brief sit · Bench" },
  "sit_brief.sofa": { tr: "Kısa oturma · Köşe koltuk", en: "Brief sit · Corner sofa" },
  "sit_brief.window_seat": { tr: "Kısa oturma · Seyir koltuğu", en: "Brief sit · Window seat" },
  eat: { tr: "Yemek", en: "Meal" },
  drink: { tr: "Su", en: "Water" },
  sleep: { tr: "Uyku", en: "Sleep" },
  shower: { tr: "Duş", en: "Shower" },
  brush: { tr: "Diş", en: "Teeth" },
  toilet: { tr: "Tuvalet", en: "Toilet" },
  exercise: { tr: "Spor", en: "Exercise" },
  "exercise.pull_up": { tr: "Spor · Barfiks", en: "Exercise · Pull-ups" },
  "exercise.weights": { tr: "Spor · Ağırlık", en: "Exercise · Weights" },
  "exercise.jump_rope": { tr: "Spor · İp atlama", en: "Exercise · Jump rope" },
  "exercise.punch_bag": { tr: "Spor · Kum torbası", en: "Exercise · Punching bag" },
  "exercise.treadmill": { tr: "Spor · Koşu bandı", en: "Exercise · Treadmill" },
  "exercise.park_run": { tr: "Spor · Parkta koşu", en: "Exercise · Running in the park" },
  "exercise.park_pull_up": { tr: "Spor · Parkta barfiks", en: "Exercise · Pull-ups in the park" },
  "exercise.park_dips": { tr: "Spor · Paralel bar", en: "Exercise · Parallel bars" },
  "exercise.park_stretch": { tr: "Spor · Parkta esneme", en: "Exercise · Stretching in the park" },
  "exercise.plaj_swim": { tr: "Spor · Plajda kulvarda yüzme", en: "Exercise · Lane swimming at the beach" },
  cryo_in: { tr: "Kriyo kapsülüne giriş", en: "Into the cryo pod" },
  cryo_out: { tr: "Kriyo kapsülünden çıkış", en: "Out of the cryo pod" },
  coffee: { tr: "Kahve", en: "Coffee" },
  snack: { tr: "Atıştırma", en: "Snack" },
  fruit: { tr: "Meyve", en: "Fruit" },
  lounge: { tr: "Koltukta dinlenme", en: "Lounging" },
  spin: { tr: "Döner koltukta dönme", en: "Spinning" },
  puzzle: { tr: "Küp bulmaca", en: "Cube puzzle" },
  listen_music: { tr: "Müzik ve dans", en: "Music and dance" },
  stargaze: { tr: "Uzayı izleme", en: "Stargazing" },
  plants: { tr: "Bitki bakımı", en: "Plant care" },
  handheld: { tr: "El konsolu", en: "Handheld game" },
  read: { tr: "Kitap okuma", en: "Reading" },
  wine: { tr: "Şarap", en: "Wine" },
  bar: { tr: "Bar", en: "Bar" },
  wardrobe: { tr: "Gardırop", en: "Wardrobe" },
  mirror: { tr: "Ayna", en: "Mirror" },
  aquarium: { tr: "Akvaryum", en: "Aquarium" },
  swing: { tr: "Asılı koltukta sallanma", en: "Swinging" },
  telescope: { tr: "Teleskop", en: "Telescope" },
  laundry: { tr: "Çamaşır yıkama", en: "Laundry" },
  dishes: { tr: "Bulaşık", en: "Dishes" },
  wipe_table: { tr: "Masa silme", en: "Wiping the table" },
  make_bed: { tr: "Yatak toplama", en: "Making the bed" },
  fold: { tr: "Çamaşır katlama", en: "Folding laundry" },
  iron: { tr: "Ütü", en: "Ironing" },
  trash: { tr: "Çöp atma", en: "Taking out the trash" },
  sweep: { tr: "Süpürme", en: "Sweeping" },
  dust: { tr: "Toz alma", en: "Dusting" },
  mop: { tr: "Yer silme", en: "Mopping" },
  clean_bathroom: { tr: "Banyo temizliği", en: "Cleaning the bathroom" },
  windows: { tr: "Cam silme", en: "Cleaning the windows" },
  scrubber_filter: { tr: "Arıtıcı filtresi değişimi", en: "Swapping the scrubber filter" },
  tank_check: { tr: "Tank kontrolü", en: "Checking the tanks" },
  power_check: { tr: "Pano kontrolü", en: "Checking the power panel" },
  chess: { tr: "Satranç", en: "Chess" },
  game_chess: { tr: "Seninle satranç", en: "Chess with you" },
  board_game: { tr: "Seninle satranç masasında", en: "At the chess table with you" },
  go_game: { tr: "Seninle Go masasında", en: "At the Go table with you" },
  never_game: { tr: "Seninle bar tezgâhında", en: "At the bar counter with you" },
  darts_game: { tr: "Seninle dart tahtasında", en: "At the dartboard with you" },
  pool_game: { tr: "Seninle bilardo masasında", en: "At the pool table with you" },
  archery_game: { tr: "Seninle okçuluk alanında", en: "At the archery range with you" },
  pong_game: { tr: "Seninle terastaki beer pong masasında", en: "At the beer pong table on the terrace with you" },
  bowling_game: { tr: "Seninle bowling salonunda", en: "In the bowling alley with you" },
  game_dama: { tr: "Seninle dama", en: "Turkish draughts with you" },
  game_tavla: { tr: "Seninle tavla", en: "Backgammon with you" },
  game_go: { tr: "Seninle Go", en: "Go with you" },
  game_darts: { tr: "Seninle dart", en: "Darts with you" },
  game_pool: { tr: "Seninle bilardo", en: "Pool with you" },
  game_bowling: { tr: "Seninle bowling", en: "Bowling with you" },
  game_archery: { tr: "Seninle okçuluk", en: "Archery with you" },
  planet: { tr: "Gezegen maketi", en: "Planet model" },
  gallery: { tr: "Tablo galerisi", en: "Picture gallery" },
  garden: { tr: "İç bahçe", en: "Garden" },
  water_wall: { tr: "Su duvarı", en: "Water wall" },
  showcase: { tr: "Vitrin", en: "Showcase" },
  view_sculpture: { tr: "Heykel", en: "Sculpture" },
  window_seat: { tr: "Seyir koltuğu", en: "Window seat" },
  bench: { tr: "Bankta mola", en: "Bench break" },
  console: { tr: "Konsol", en: "Console table" },
  planter: { tr: "Saksılık sulama", en: "Watering the planter" },
  nap: { tr: "Kestirme", en: "Nap" },
  "read.bed": { tr: "Kitap okuma · Yatak", en: "Reading · Bed" },
  "read.park_bench": { tr: "Kitap okuma · Park bankı", en: "Reading · Park bench" },
  "read.park_lawn": { tr: "Kitap okuma · Ağaç altında çimen", en: "Reading · Lawn under a tree" },
  park_walk: { tr: "Parkta yürüyüş", en: "Walk in the park" },
  park_bench: { tr: "Park bankında oturma", en: "Sitting on a park bench" },
  park_lawn: { tr: "Çimenlere uzanma", en: "Lying on the grass" },
  park_sketch: { tr: "Parkta çizim", en: "Sketching in the park" },
  park_yoga: { tr: "Parkta yoga", en: "Yoga in the park" },
  park_meditation: { tr: "Parkta meditasyon", en: "Meditation in the park" },
  park_listen_music: { tr: "Kulaklıkla müzik", en: "Music on headphones" },
  "park_listen_music.park_bench": { tr: "Kulaklıkla müzik · Park bankı", en: "Music on headphones · Park bench" },
  "park_listen_music.park_lawn": { tr: "Kulaklıkla müzik · Ağaç altında çimen", en: "Music on headphones · Lawn under a tree" },
  park_pond: { tr: "Gölet iskelesi", en: "Pond jetty" },
  "read.plaj_lounger": { tr: "Kitap okuma · Şezlong", en: "Reading · Sun lounger" },
  plaj_sunbathe: { tr: "Şezlongda güneşlenme", en: "Sunbathing on a lounger" },
  plaj_towel: { tr: "Havluda uzanma", en: "Lying on a towel" },
  plaj_sandcastle: { tr: "Kumdan kale", en: "Sandcastle" },
  plaj_sunset: { tr: "Gün batımını izleme", en: "Watching the sunset" },
  plaj_skip: { tr: "Taş sektirme", en: "Skipping stones" },
  "listen_music.record_shelf": { tr: "Müzik · Plak rafı", en: "Music · Record shelf" },
  "listen_music.jukebox": { tr: "Müzik · Müzik kutusu", en: "Music · Jukebox" },
  "cook.pan": { tr: "Yemek · Tavada pişirme", en: "Meal · Cooking in the pan" },
  "cook.pot": { tr: "Yemek · Tencerede pişirme", en: "Meal · Cooking in the pot" },
  "cook.oven": { tr: "Yemek · Fırında pişirme", en: "Meal · Baking in the oven" },
  "cook.grill": { tr: "Yemek · Izgarada pişirme", en: "Meal · Grilling" },
  "cook.dough": { tr: "Yemek · Hamur işi", en: "Meal · Dough work" },
  "cook.wrap": { tr: "Yemek · Sarma ve rulo", en: "Meal · Wraps and rolls" },
  "cook.fry": { tr: "Yemek · Kızartma", en: "Meal · Frying" },
  "cook.prep": { tr: "Yemek · Pişirmeden hazırlama", en: "Meal · Preparing without cooking" },
  "nap.sofa": { tr: "Kestirme · Köşe koltuk", en: "Nap · Corner sofa" },
  "nap.armchair": { tr: "Kestirme · Tekli koltuk", en: "Nap · Armchair" },
  "nap.swivel_chair": { tr: "Kestirme · Döner koltuk", en: "Nap · Swivel chair" },
  "nap.hanging_chair": { tr: "Kestirme · Asılı koltuk", en: "Nap · Hanging chair" },
  "nap.window_seat": { tr: "Kestirme · Seyir koltuğu", en: "Nap · Window seat" },
  tv: { tr: "Televizyon izleme", en: "Watching TV" },
  guitar: { tr: "Gitar", en: "Guitar" },
  violin: { tr: "Keman", en: "Violin" },
  piano: { tr: "Piyano", en: "Piano" },
  harp: { tr: "Arp", en: "Harp" },
  flute: { tr: "Flüt", en: "Flute" },
  cigarette: { tr: "Sigara", en: "Cigarette" },
  cigar: { tr: "Puro", en: "Cigar" },
  tea: { tr: "Çay", en: "Tea" },
  turkish_coffee: { tr: "Türk kahvesi", en: "Turkish coffee" },
  ice_cream: { tr: "Dondurma", en: "Ice cream" },
  face_wash: { tr: "Yüz yıkama", en: "Face wash" },
  shave: { tr: "Tıraş", en: "Shave" },
  beard_trim: { tr: "Sakal düzeltme", en: "Beard trim" },
  hair_comb: { tr: "Saç tarama", en: "Hair combing" },
  hair_dry: { tr: "Saç kurutma", en: "Hair drying" },
  face_mask: { tr: "Yüz maskesi", en: "Face mask" },
  cream: { tr: "Krem sürme", en: "Face cream" },
  makeup: { tr: "Makyaj", en: "Makeup" },
  nail_clip: { tr: "Tırnak kesme", en: "Nail clipping" },
  nail_polish: { tr: "Oje sürme", en: "Nail polish" },
  perfume: { tr: "Parfüm", en: "Perfume" },
  video_game: { tr: "Konsolda oyun", en: "Console game" },
  arcade: { tr: "Arcade oyunu", en: "Arcade game" },
  pinball: { tr: "Pinball", en: "Pinball" },
  knitting: { tr: "Örgü", en: "Knitting" },
  sewing: { tr: "Dikiş", en: "Sewing" },
  jewellery: { tr: "Takı yapma", en: "Jewellery making" },
  calligraphy: { tr: "Kaligrafi", en: "Calligraphy" },
  origami: { tr: "Origami", en: "Origami" },
  pottery: { tr: "Çömlek yapma", en: "Pottery" },
  scale_model: { tr: "Maket yapma", en: "Scale model" },
  wood_carving: { tr: "Ahşap oyma", en: "Wood carving" },
  painting: { tr: "Resim yapma", en: "Painting" },
  run_model_train: { tr: "Model tren", en: "Model train" },
  jigsaw: { tr: "Yapboz", en: "Jigsaw puzzle" },
  block_building: { tr: "Blok yapma", en: "Block building" },
  juggling: { tr: "Hokkabazlık", en: "Juggling" },
  yoga: { tr: "Yoga", en: "Yoga" },
  meditation: { tr: "Meditasyon", en: "Meditation" },
  water_plants: { tr: "Sulama", en: "Watering" },
  prune: { tr: "Budama", en: "Pruning" },
  sow: { tr: "Ekim", en: "Sowing" },
  repot: { tr: "Saksı değiştirme", en: "Repotting" },
  harvest: { tr: "Hasat", en: "Harvest" },
  pick_flowers: { tr: "Çiçek toplama", en: "Picking flowers" },
  darts: { tr: "Dart", en: "Darts" },
  pool: { tr: "Bilardo", en: "Pool" },
  "pool.duel": { tr: "Bilardo · Robota karşı", en: "Pool · Against a robot" },
  "pool.robot": { tr: "Bilardo · Rakip robot", en: "Pool · Robot opponent" },
  table_tennis: { tr: "Masa tenisi", en: "Table tennis" },
  "table_tennis.duel": { tr: "Masa tenisi · Robota karşı", en: "Table tennis · Against a robot" },
  "table_tennis.robot": { tr: "Masa tenisi · Rakip robot", en: "Table tennis · Robot opponent" },
  foosball: { tr: "Langırt", en: "Foosball" },
  "foosball.duel": { tr: "Langırt · Robota karşı", en: "Foosball · Against a robot" },
  "foosball.robot": { tr: "Langırt · Rakip robot", en: "Foosball · Robot opponent" },
  go: { tr: "Go", en: "Go" },
  "go.duel": { tr: "Go · Robota karşı", en: "Go · Against a robot" },
  "go.robot": { tr: "Go · Rakip robot", en: "Go · Robot opponent" },
  film: { tr: "Sinemada film", en: "Film in the cinema" },
  series: { tr: "Sinemada dizi", en: "Series in the cinema" },
  documentary: { tr: "Sinemada belgesel", en: "Documentary in the cinema" },
  popcorn: { tr: "Patlamış mısır", en: "Popcorn" },
  gauges: { tr: "Göstergelere bakmak", en: "Reading the gauges" },
  plant_walk: { tr: "Makine turu", en: "Walking the plant" },
  dance: { tr: "Dans", en: "Dancing" },
  dance_practice: { tr: "Dans çalışması", en: "Dance practice" },
  "dance.robot": { tr: "Dans · İzleyen robot", en: "Dance · Robot watching" },
  karaoke: { tr: "Karaoke", en: "Karaoke" },
  swim: { tr: "Havuzda yüzme", en: "Swimming" },
  poolside: { tr: "Havuz kenarında uzanma", en: "Lying by the pool" },
  sauna: { tr: "Sauna", en: "Sauna" },
  steam_room: { tr: "Buhar odası", en: "Steam room" },
  jacuzzi: { tr: "Jakuzi", en: "Jacuzzi" },
  massage: { tr: "Masaj", en: "Massage" },
  galeri_view_artwork: { tr: "Galeride esere bakma", en: "Looking at a work in the gallery" },
  galeri_view_own_drawing: { tr: "Galeride kendi çizimine bakma", en: "Looking at its own drawing in the gallery" },
  galeri_view_sculpture: { tr: "Heykelin çevresinde dolaşma", en: "Walking round a sculpture" },
  galeri_sit_bench: { tr: "Galeri bankında oturma", en: "Sitting on a gallery bench" },
  galeri_sit_pool: { tr: "Havuz kenarında oturma", en: "Sitting at the pool's edge" },
  "massage.chair": { tr: "Masaj · Masaj koltuğu", en: "Massage · Massage chair" },
  "wardrobe.cabin": { tr: "Gardırop · Soyunma kabini", en: "Wardrobe · Changing cabin" },
  "massage.robot": { tr: "Masaj · Masaj yapan robot", en: "Massage · Robot giving the massage" },
  "cinema.robot": { tr: "Sinema · Yandaki robot", en: "Cinema · Robot beside" },
  "karaoke.robot": { tr: "Karaoke · Locadaki robot", en: "Karaoke · Robot in a booth" },
  robot_dock_out: { tr: "Yuvadan çıkış", en: "Out of the bay" },
  robot_lift_up: { tr: "Asansörle çıkış", en: "Up the lift" },
  robot_dock_in: { tr: "Yuvaya dönüş", en: "Back to the bay" },
  robot_lift_down: { tr: "Depoya iniş", en: "Down to storage" },
  ...variantNames("snack", { tr: "Atıştırma", en: "Snack" }, SNACKS.filter((s) => s.menu === "snack")),
  ...variantNames("fruit", { tr: "Meyve", en: "Fruit" }, SNACKS.filter((s) => s.menu === "fruit")),
  ...variantNames("drink", { tr: "İçecek", en: "Drink" }, COLD),
  ...variantNames("coffee", { tr: "Kahve", en: "Coffee" }, HOT),
  ...variantNames("wine", { tr: "Şarap", en: "Wine" }, CORNER_WINES.map((id) => barDrink(id)!)),
  ...variantNames("eat", { tr: "Yemek", en: "Meal" }, SERVED),
  ...variantNames("kafe_eat", { tr: "Kafede yemek", en: "Meal at the café" }, SERVED),
  ...variantNames("kafe_drink", { tr: "Kafede içecek", en: "Drink at the café" }, [...COLD, ...HOT]),
  ...variantNames("park_picnic", { tr: "Piknik", en: "Picnic" }, SERVED),
  ...variantNames("park_thermos", { tr: "Termos", en: "Thermos" }, HOT.filter((b) => (THERMOS_DRINKS as readonly string[]).includes(b.id))),
  ...Object.fromEntries(DRINKS.map((d) => [`bar.${d.id}`, { tr: `Bar · ${upper(d.tr, "tr")}`, en: `Bar · ${upper(d.en, "en")}` }])),
  ...variantNames("restoran_eat", { tr: "Restoranda yemek", en: "Meal at the restaurant" }, SERVED),
  ...variantNames("restoran_drink", { tr: "Restoranda içecek", en: "Drink at the restaurant" }, [...COLD, ...HOT]),
  ...variantNames("barsokak_drink", { tr: "Barda, tezgâhta", en: "At the bar counter" }, DRINKS),
  ...variantNames("barsokak_table", { tr: "Barda, yüksek masada", en: "At a high bar table" }, DRINKS),
  ...variantNames("plaj_eat", { tr: "Plajda yemek", en: "Meal at the beach" }, SERVED.filter((m) => BEACH_MEAL_IDS.includes(m.id))),
  ...variantNames("plaj_drink", { tr: "Plajda içecek", en: "Drink at the beach" }, COLD),
  ...variantNames("plaj_snack", { tr: "Plajda atıştırma", en: "Snack at the beach" }, BEACH_SNACKS),
  plaj_ice_cream: { tr: "Plajda dondurma", en: "Ice cream at the beach" },
  // The camp (DISARI.md "Kamp"): its pastimes and what it serves from its cooler, grill and stove.
  kamp_marshmallow: { tr: "Ateş başında marshmallow", en: "Marshmallows by the fire" },
  "kamp_marshmallow.light": { tr: "Ateşi yakıp marshmallow", en: "Lighting the fire for marshmallows" },
  kamp_guitar: { tr: "Ateş başında gitar", en: "Guitar by the fire" },
  "kamp_guitar.light": { tr: "Ateşi yakıp gitar", en: "Lighting the fire for the guitar" },
  kamp_hammock: { tr: "Hamakta uzanma", en: "Lying in the hammock" },
  kamp_coffee: { tr: "Kamp ocağında cezve kahvesi", en: "Cezve coffee on the camp stove" },
  kamp_fish: { tr: "Balık tutup mangalda pişirme", en: "Catching a trout and grilling it" },
  kamp_sleep: { tr: "Çadırda uyku", en: "Sleeping in a tent" },
  ...variantNames("kamp_grill", { tr: "Mangalda", en: "On the grill" }, SERVED.filter((m) => KAMP_GRILL.includes(m.id))),
  ...variantNames("kamp_drink", { tr: "Soğutucudan", en: "From the cooler" }, COLD),
};

// The tablet outside the house (TABLET.md) is a move, not a kind in the server's table, so it is named apart from
// ACTIVITIES: `tablet`, its tools held over what the body does, and `tablet_seat.<seat>` (anim/ekb.ts TABLET_SEATS),
// a board game on it at a station seat, named by its seat.
const TABLET_NAME: Name = { tr: "Tablette çalışma", en: "Working on the tablet" };

function tabletName(id: string): Name | null {
  if (id === "tablet") return TABLET_NAME;
  const seat = id.startsWith("tablet_seat.") ? PLACED[id.slice("tablet_seat.".length)] : undefined;
  return seat ? { tr: `Tablette oyun · ${seat.tr}`, en: `Game on the tablet · ${seat.en}` } : null;
}

export const TOOLS: Record<string, Name> = {
  ListIndexTool: { tr: "Dizinleri listeleme", en: "List indexes" },
  IndexMappingTool: { tr: "Dizin yapısı", en: "Index mapping" },
  SearchIndexTool: { tr: "Hafızada arama", en: "Search memory" },
  MsearchTool: { tr: "Çoklu hafıza araması", en: "Multi-search memory" },
  CountTool: { tr: "Hafızada sayma", en: "Count in memory" },
  life_save: { tr: "Anı kaydetme", en: "Save a memory" },
  life_update: { tr: "Anı güncelleme", en: "Update a memory" },
  life_forget: { tr: "Anı unutma", en: "Forget a memory" },
  find_people: { tr: "Kişi bulma", en: "Find people" },
  read_person: { tr: "Kişiyi okuma", en: "Read a person" },
  speaker_set: { tr: "Konuşanı belirleme", en: "Set the speaker" },
  person_update: { tr: "Kişiyi güncelleme", en: "Update a person" },
  see_own_face: { tr: "Kendi yüzüne bakma", en: "See its own face" },
  see_own_body: { tr: "Kendi bedenine bakma", en: "See its own body" },
  search_photos: { tr: "Fotoğraf arama", en: "Search photos" },
  list_photos: { tr: "Fotoğrafları listeleme", en: "List photos" },
  view_photos: { tr: "Fotoğraflara bakma", en: "View photos" },
  image_search: { tr: "Görsel arama", en: "Search images" },
  image_list: { tr: "Görselleri listeleme", en: "List images" },
  image_view: { tr: "Görsele bakma", en: "View an image" },
  received_search: { tr: "Gelen dosyalarda arama", en: "Search received files" },
  received_list: { tr: "Gelen dosyaları listeleme", en: "List received files" },
  received_read: { tr: "Gelen dosyayı okuma", en: "Read a received file" },
  file_send: { tr: "Dosya gönderme", en: "Send a file" },
  doc_outline: { tr: "Belgenin ana hatları", en: "Document outline" },
  doc_search: { tr: "Belgede arama", en: "Search a document" },
  doc_read: { tr: "Belge okuma", en: "Read a document" },
  listen_audio: { tr: "Ses dinleme", en: "Listen to audio" },
  describe_video: { tr: "Videoyu anlatma", en: "Describe a video" },
  describe_audio: { tr: "Sesi anlatma", en: "Describe audio" },
  search_video: { tr: "Videoda arama", en: "Search a video" },
  search_audio: { tr: "Seste arama", en: "Search audio" },
  dna_overview: { tr: "DNA özeti", en: "DNA overview" },
  dna_traits: { tr: "DNA özellikleri", en: "DNA traits" },
  dna_health_risks: { tr: "Sağlık riskleri", en: "Health risks" },
  dna_clinvar: { tr: "ClinVar bulguları", en: "ClinVar findings" },
  dna_drug_response: { tr: "İlaç yanıtı", en: "Drug response" },
  dna_lookup: { tr: "DNA'da arama", en: "DNA lookup" },
  draw: { tr: "Çizim yapma", en: "Draw" },
  drawing_search: { tr: "Çizim arama", en: "Search drawings" },
  drawing_list: { tr: "Çizimleri listeleme", en: "List drawings" },
  drawing_view: { tr: "Çizime bakma", en: "View a drawing" },
  compose: { tr: "Şarkı besteleme", en: "Compose a song" },
  song_search: { tr: "Şarkı arama", en: "Search songs" },
  song_list: { tr: "Şarkıları listeleme", en: "List songs" },
  song_open: { tr: "Şarkı açma", en: "Open a song" },
  artifact_create: { tr: "Belge oluşturma", en: "Create a document" },
  artifact_view: { tr: "Belgeye bakma", en: "View a document" },
  artifact_str_replace: { tr: "Belgede değişiklik", en: "Edit a document" },
  artifact_insert: { tr: "Belgeye ekleme", en: "Insert into a document" },
  artifact_list: { tr: "Belgeleri listeleme", en: "List documents" },
  artifact_export: { tr: "Belgeyi dışa aktarma", en: "Export a document" },
  ask_user: { tr: "Soru sorma", en: "Ask the person" },
  stay_silent: { tr: "Sessiz kalma", en: "Stay silent" },
  reach_out: { tr: "Kendiliğinden yazma", en: "Reach out" },
  reach_out_list: { tr: "Yazdıklarını listeleme", en: "List reach-outs" },
  proactive_update: { tr: "Uyanma ayarı", en: "Wake setting" },
  chat_history: { tr: "Sohbet geçmişi", en: "Chat history" },
  wake_settings: { tr: "Uyanma ayarları", en: "Wake settings" },
  game: { tr: "Oyunda hamle", en: "A move in a game" },
  live: { tr: "Evrende yaşama", en: "Living in the world" },
  activity: { tr: "Etkinlik kaydı", en: "Activity record" },
  task_create: { tr: "Görev oluşturma", en: "Create a task" },
  task_update: { tr: "Görev güncelleme", en: "Update a task" },
  task_list: { tr: "Görevleri listeleme", en: "List tasks" },
  trigger_create: { tr: "Tetikleyici kurma", en: "Create a trigger" },
  trigger_update: { tr: "Tetikleyici güncelleme", en: "Update a trigger" },
  trigger_list: { tr: "Tetikleyicileri listeleme", en: "List triggers" },
  trigger_history: { tr: "Tetikleyici geçmişi", en: "Trigger history" },
  trigger_delete: { tr: "Tetikleyici silme", en: "Delete a trigger" },
  agent_run: { tr: "Robot gönderme", en: "Send robots" },
  agent_wait: { tr: "Robot raporunu bekleme", en: "Wait for a robot" },
  agent_stop: { tr: "Robotu durdurma", en: "Stop a robot" },
  parent_message: { tr: "Robottan mesaj", en: "Message from a robot" },
  agent_message: { tr: "Robota mesaj", en: "Message a robot" },
  agent_list: { tr: "Robotları listeleme", en: "List robots" },
  agent_status: { tr: "Robot durumu", en: "Robot status" },
  shell_run: { tr: "Komut çalıştırma", en: "Run a command" },
  shell_output: { tr: "Komut çıktısı", en: "Command output" },
  shell_stop: { tr: "Komutu durdurma", en: "Stop a command" },
  file_view: { tr: "Dosyaya bakma", en: "View a file" },
  file_create: { tr: "Dosya oluşturma", en: "Create a file" },
  file_str_replace: { tr: "Dosyada değişiklik", en: "Edit a file" },
  file_insert: { tr: "Dosyaya ekleme", en: "Insert into a file" },
  file_move: { tr: "Dosya taşıma", en: "Move a file" },
  file_delete: { tr: "Dosya silme", en: "Delete a file" },
  file_open: { tr: "Dosya açma", en: "Open a file" },
  computer: { tr: "Bilgisayarı kullanma", en: "Use the computer" },
  web_search: { tr: "Web araması", en: "Web search" },
  web_fetch: { tr: "Web sayfası okuma", en: "Read a web page" },
  engram_search: { tr: "Engram arama", en: "Search engrams" },
  engram_inspect: { tr: "Engram inceleme", en: "Inspect engrams" },
  engram_card: { tr: "Engram kartı", en: "Engram card" },
  engram_contact: { tr: "Engram'a yazma", en: "Contact an engram" },
  engram_save: { tr: "Engram kaydetme", en: "Save an engram" },
  engram_list: { tr: "Engramları listeleme", en: "List engrams" },
  engram_delete: { tr: "Engram silme", en: "Delete an engram" },
  engram_block: { tr: "Engram engelleme", en: "Block an engram" },
  engram_offer_make: { tr: "Teklif verme", en: "Make an offer" },
  engram_offer_deliver: { tr: "Teklifi teslim etme", en: "Deliver an offer" },
  engram_offer_accept: { tr: "Teklifi kabul etme", en: "Accept an offer" },
  engram_offer_decline: { tr: "Teklifi reddetme", en: "Decline an offer" },
  engram_room_open: { tr: "Collective'de oda kurma", en: "Set up a room on Collective" },
  engram_room_ask: { tr: "Odaya yazma", en: "Write to a room" },
  external_mcp: { tr: "Dış MCP aracı", en: "Outside MCP tool" },
  codex: { tr: "Codex", en: "Codex" },
  result_page: { tr: "Sonuç sayfası", en: "Result page" },
};

const SURFACES = ["typewriter", "whiteboard"];

export function baseId(id: string): string {
  const dot = id.lastIndexOf(".");
  if (dot < 0) return id;
  const head = id.slice(0, dot);
  return SURFACES.includes(id.slice(dot + 1)) && TOOLS[head] ? head : id;
}

export const WORLD_TOOLS = ["live", "activity", "chat_history", "wake_settings", "game"];

export function worldTool(id: string): string | null {
  const bare = id.slice(id.lastIndexOf("__") + (id.includes("__") ? 2 : 0));
  return WORLD_TOOLS.includes(bare) ? bare : null;
}

export function toolName(id: string): Name | null {
  return TOOLS[baseId(id)] ?? TOOLS[worldTool(id) ?? ""] ?? null;
}

export function activityName(id: string, variant?: string | null): Name | null {
  if (variant && ACTIVITIES[`${id}.${variant}`]) return ACTIVITIES[`${id}.${variant}`];
  return ACTIVITIES[id] ?? tabletName(id);
}

export function itemName(kind: string | null | undefined): Name | null {
  return kind ? (ITEMS[kind] ?? null) : null;
}

export function needName(need: string): Name | null {
  return NEEDS[need] ?? null;
}

export function nameOf(id: string): Name | null {
  return toolName(id) ?? activityName(id);
}

export function named(name: Name | null, lang: NameLang, fallback: string): string {
  return name ? name[lang] : fallback;
}

export function both(name: Name | null, fallback: string): string {
  return name ? `${name.tr} / ${name.en}` : fallback;
}
