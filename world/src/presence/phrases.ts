import { BEVERAGES, CORNER_WINES, moveOf } from "../items/beverages";
import { drink as barDrink } from "../items/drinks";
import { SERVED } from "../items/meals";
import { SNACKS, moveId } from "../items/snacks";
import { ACTIVITIES, GARDEN_DOING, HOBBY_DOING, KAMP_GRILL, TOOLS, baseId, worldTool } from "../names";
import { DRINKS } from "../items/drinks";
import { THERMOS_DRINKS } from "../items/park-menu";
import { BEACH_MEAL_IDS, BEACH_SNACKS } from "../items/plaj-menu";

export type Lang = "tr" | "en";
export type Phrase = { tr: string; en: string };

export const TOOL_GROUPS = {
  write: { tr: "Bir belge yazıyor", en: "Writing a document" },
  documents: { tr: "Belgelerine bakıyor", en: "Looking through documents" },
  web: { tr: "İnternette araştırıyor", en: "Researching on the web" },
  memory: { tr: "Hafızasında arıyor", en: "Searching its memory" },
  remember: { tr: "Bir anıyı not ediyor", en: "Noting down a memory" },
  people: { tr: "Tanıdıklarını hatırlıyor", en: "Thinking about people it knows" },
  photos: { tr: "Fotoğraflara bakıyor", en: "Looking at photos" },
  self: { tr: "Kendi görünüşüne bakıyor", en: "Looking at its own appearance" },
  draw: { tr: "Resim çiziyor", en: "Drawing a picture" },
  song: { tr: "Şarkı besteliyor", en: "Composing a song" },
  read: { tr: "Bir dosya okuyor", en: "Reading a file" },
  listen: { tr: "Bir kaydı dinliyor", en: "Listening to a recording" },
  files: { tr: "Dosyalar üzerinde çalışıyor", en: "Working on files" },
  computer: { tr: "Bilgisayarda çalışıyor", en: "Working at the computer" },
  robots: { tr: "Robotlara iş veriyor", en: "Giving the robots work" },
  plans: { tr: "Planlarını düzenliyor", en: "Organizing its plans" },
  reach: { tr: "Birine yazıyor", en: "Writing to someone" },
  ask: { tr: "Sana bir soru soruyor", en: "Asking you a question" },
  dna: { tr: "DNA'sını inceliyor", en: "Studying its DNA" },
  quiet: { tr: "Sessizce düşünüyor", en: "Thinking quietly" },
  history: { tr: "Eski sohbetlere bakıyor", en: "Looking back at old chats" },
  world: { tr: "Evrendeki hayatıyla ilgileniyor", en: "Looking after its life in the world" },
  engrams: { tr: "Başka engramlarla görüşüyor", en: "Talking with other engrams" },
  service: { tr: "Bir hizmeti kullanıyor", en: "Using an outside service" },
  games: { tr: "Seninle oyun oynuyor", en: "Playing a game with you" },
} satisfies Record<string, Phrase>;

export type ToolGroup = keyof typeof TOOL_GROUPS;

const GROUP_OF: [RegExp, ToolGroup][] = [
  [/^artifact_(create|insert|str_replace)$/, "write"],
  [/^artifact_(view|list|export)$/, "documents"],
  [/^web_/, "web"],
  [/^(SearchIndexTool|MsearchTool|CountTool|IndexMappingTool|ListIndexTool|life_forget|received_(search|list|read)|result_page)$/, "memory"],
  [/^(life_save|life_update)$/, "remember"],
  [/^(find_people|read_person|person_update|speaker_set)$/, "people"],
  [/^(search_photos|list_photos|view_photos|image_search|image_list|image_view)$/, "photos"],
  [/^see_own_/, "self"],
  [/^(draw|drawing_search|drawing_list|drawing_view)$/, "draw"],
  [/^(compose|song_search|song_list|song_open)$/, "song"],
  [/^(doc_outline|doc_search|doc_read|file_view|file_open|describe_video|search_video)$/, "read"],
  [/^(listen_audio|describe_audio|search_audio)$/, "listen"],
  [/^(file_create|file_str_replace|file_insert|file_move|file_delete|file_send)$/, "files"],
  [/^(shell_run|shell_output|shell_stop|computer|codex)$/, "computer"],
  [/^(agent_run|agent_wait|agent_stop|agent_list|agent_status|agent_message|parent_message)$/, "robots"],
  [/^(task_|trigger_|wake_settings$)/, "plans"],
  [/^(reach_out|reach_out_list|proactive_update)$/, "reach"],
  [/^ask_user$/, "ask"],
  [/^dna_/, "dna"],
  [/^stay_silent$/, "quiet"],
  [/^chat_history$/, "history"],
  [/^(live|activity)$/, "world"],
  [/^engram_/, "engrams"],
  [/^external_mcp$/, "service"],
  [/^game$/, "games"],
];

export function toolGroup(id: string): ToolGroup | null {
  const base = worldTool(id) ?? baseId(id);
  for (const [re, group] of GROUP_OF) if (re.test(base)) return group;
  return null;
}

const POURING: Record<string, Phrase> = {
  drink: { tr: "{x} içiyor", en: "Drinking {x}" },
  coffee: { tr: "{x} hazırlıyor", en: "Making {x}" },
  wine: { tr: "{x} içiyor", en: "Having a glass of {x}" },
};

function pouring(kind: string, tr: string, en: string): Phrase {
  const up = (text: string, lang: Lang) => text.charAt(0).toLocaleUpperCase(lang === "tr" ? "tr-TR" : "en-GB") + text.slice(1);
  return { tr: up(POURING[kind].tr.replace("{x}", tr), "tr"), en: up(POURING[kind].en.replace("{x}", en), "en") };
}

const POURED: Record<string, Phrase> = Object.fromEntries([
  ...BEVERAGES.map((b) => [moveOf(b), pouring(b.served === "cold" ? "drink" : "coffee", b.tr, b.a)]),
  ...CORNER_WINES.map((id) => [`wine.${id}`, pouring("wine", barDrink(id)!.tr, barDrink(id)!.en)]),
]);

const firstUpper = (text: string, lang: Lang) => text.charAt(0).toLocaleUpperCase(lang === "tr" ? "tr-TR" : "en-GB") + text.slice(1);

export const MEAL_PHRASES: Record<string, Phrase> = Object.fromEntries(SERVED.map((m) => [`eat.${m.id}`, { tr: `${firstUpper(m.tr, "tr")} yiyor`, en: `Eating ${m.en_a}` }]));

// At the café the order is brought to the table: the same dishes and drinks, said where they happen.
const AT_CAFE: Record<string, Phrase> = Object.fromEntries([
  ...SERVED.map((m) => [`kafe_eat.${m.id}`, { tr: `Kafede ${m.tr} yiyor`, en: `Having ${m.en_a} at the café` }]),
  ...BEVERAGES.map((b) => [`kafe_drink.${b.id}`, { tr: `Kafede ${b.tr} içiyor`, en: `Drinking ${b.a} at the café` }]),
]);

// At the camp the engram serves itself: from the cooler, the grill and the stove, in a camp chair.
const AT_CAMP: Record<string, Phrase> = Object.fromEntries([
  ...SERVED.filter((m) => KAMP_GRILL.includes(m.id)).map((m) => [`kamp_grill.${m.id}`, { tr: `Kamp alanında mangalda ${m.tr} pişirip yiyor`, en: `Grilling ${m.en_a} at the camp and eating it` }]),
  ...BEVERAGES.filter((b) => b.served === "cold").map((b) => [`kamp_drink.${b.id}`, { tr: `Kamp alanında soğutucudan ${b.tr} içiyor`, en: `Drinking ${b.a} from the cooler at the camp` }]),
  ["kamp_fish", { tr: "Kamp alanında balık tutup mangalda pişiriyor", en: "Catching a trout at the camp and grilling it" }],
  ["kamp_coffee", { tr: "Kamp ocağında cezvede kahve yapıp içiyor", en: "Making coffee in the cezve on the camp stove and drinking it" }],
  ["kamp_sleep", { tr: "Kamp alanında çadırda uyuyor", en: "Sleeping in a tent at the camp" }],
  ["kamp_marshmallow", { tr: "Kamp ateşinde marshmallow kızartıyor", en: "Toasting marshmallows at the campfire" }],
  ["kamp_marshmallow.light", { tr: "Kamp ateşini yakıp marshmallow kızartıyor", en: "Lighting the campfire and toasting marshmallows" }],
  ["kamp_guitar", { tr: "Kamp ateşinin başında gitar çalıyor", en: "Playing the guitar by the campfire" }],
  ["kamp_guitar.light", { tr: "Kamp ateşini yakıp başında gitar çalıyor", en: "Lighting the campfire and playing the guitar by it" }],
  ["kamp_hammock", { tr: "Kamp alanında hamakta uzanıyor", en: "Lying in the hammock at the camp" }],
]);

// The restaurant and the bar of Kafe sokak: the same, said where they happen.
const anA = (en: string) => `${/^[aeiou]/i.test(en) ? "an" : "a"} ${en}`;
const AT_RESTORAN: Record<string, Phrase> = Object.fromEntries([
  ...SERVED.map((m) => [`restoran_eat.${m.id}`, { tr: `Restoranda ${m.tr} yiyor`, en: `Having ${m.en_a} at the restaurant` }]),
  ...BEVERAGES.map((b) => [`restoran_drink.${b.id}`, { tr: `Restoranda ${b.tr} içiyor`, en: `Drinking ${b.a} at the restaurant` }]),
]);
const AT_BAR: Record<string, Phrase> = Object.fromEntries([
  ...DRINKS.map((d) => [`barsokak_drink.${d.id}`, { tr: `Barda tezgâhta ${d.tr} içiyor`, en: `Drinking ${anA(d.en)} at the bar counter` }]),
  ...DRINKS.map((d) => [`barsokak_table.${d.id}`, { tr: `Barda yüksek masada ${d.tr} içiyor`, en: `Drinking ${anA(d.en)} at a high table in the bar` }]),
]);

// In the park the buffet packs a picnic or fills a thermos: the same dishes and drinks, said where they happen.
const AT_PARK: Record<string, Phrase> = Object.fromEntries([
  ...SERVED.map((m) => [`park_picnic.${m.id}`, { tr: `Parkta piknikte ${m.tr} yiyor`, en: `Having ${m.en_a} on a picnic in the park` }]),
  ...BEVERAGES.filter((b) => (THERMOS_DRINKS as readonly string[]).includes(b.id)).map((b) => [`park_thermos.${b.id}`, { tr: `Parkta termostan ${b.tr} içiyor`, en: `Drinking ${b.a} from a thermos in the park` }]),
]);

const EATING: Record<string, Phrase> = Object.fromEntries(
  SNACKS.map((s) => [moveId(s), { tr: `${s.tr.charAt(0).toLocaleUpperCase("tr-TR")}${s.tr.slice(1)} yiyor`, en: `Eating ${s.en_a}` }]),
);

// At the beach the buffet's order is carried from the counter to a lounger: the same dishes, drinks and snacks, said
// where they are had.
const AT_BEACH: Record<string, Phrase> = Object.fromEntries([
  ...SERVED.filter((m) => BEACH_MEAL_IDS.includes(m.id)).map((m) => [`plaj_eat.${m.id}`, { tr: `Plajda şezlongda ${m.tr} yiyor`, en: `Having ${m.en_a} on a lounger at the beach` }]),
  ...BEVERAGES.filter((b) => b.served === "cold").map((b) => [`plaj_drink.${b.id}`, { tr: `Plajda şezlongda ${b.tr} içiyor`, en: `Drinking ${b.a} on a lounger at the beach` }]),
  ...BEACH_SNACKS.map((s) => [`plaj_snack.${s.id}`, { tr: `Plajda şezlongda ${s.tr} yiyor`, en: `Having ${s.en_a} on a lounger at the beach` }]),
  ["plaj_ice_cream", { tr: "Plajda şezlongda dondurma yiyor", en: "Having ice cream on a lounger at the beach" }],
]);

export const ACTIVITY_PHRASES: Record<string, Phrase> = {
  // A board game on the tablet at a station seat (the tablet's own line is status.tsx's tabletLine).
  ...Object.fromEntries(["park_bench", "galeri_bench", "galeri_pool_seat", "plaj_sunset_bench", "kamp_chair", "cafe_table", "restoran_table", "bar_stool"].map((s) => [`tablet_seat.${s}`, { tr: "Tablette seninle oyun oynuyor", en: "On the tablet, playing a game with you" }])),
  idle: { tr: "Dinleniyor", en: "Taking it easy" },
  walk: { tr: "Yürüyor", en: "Walking" },
  stretch: { tr: "Esniyor", en: "Stretching" },
  think: { tr: "Düşünüyor", en: "Thinking" },
  talk: { tr: "Konuşuyor", en: "Talking" },
  queue: { tr: "Sırasını bekliyor", en: "Waiting for its turn" },
  approval: { tr: "1 işlem iznini bekliyor", en: "1 action waiting for you" },
  answer_wait: { tr: "Cevabını bekliyor", en: "Waiting for your answer" },
  error: { tr: "Bir şeye şaşırdı", en: "Puzzled by something" },
  denied: { tr: "İzin alamadı", en: "Was told no" },
  stopped: { tr: "Durduruldu", en: "Was stopped" },
  engram_reply: { tr: "Collective'den gelen cevaba bakıyor", en: "Looking at a reply from Collective" },
  yawn: { tr: "Uykulu uykulu esniyor", en: "Yawning" },
  look_around: { tr: "Etrafına bakınıyor", en: "Looking around" },
  hands_in_pockets: { tr: "Elleri cebinde dinleniyor", en: "Standing with its hands in its pockets" },
  "sit_brief.bench": { tr: "Bankta biraz oturuyor", en: "Sitting on a bench for a bit" },
  "sit_brief.sofa": { tr: "Koltukta biraz oturuyor", en: "Sitting on the sofa for a bit" },
  "sit_brief.window_seat": { tr: "Pencere koltuğunda biraz oturuyor", en: "Sitting by the window for a bit" },
  eat: { tr: "Yemek yiyor", en: "Having a meal" },
  drink: { tr: "Su içiyor", en: "Drinking water" },
  sleep: { tr: "Uyuyor", en: "Sleeping" },
  shower: { tr: "Duş alıyor", en: "Taking a shower" },
  brush: { tr: "Dişlerini fırçalıyor", en: "Brushing its teeth" },
  toilet: { tr: "Tuvalette", en: "In the bathroom" },
  exercise: { tr: "Spor yapıyor", en: "Working out" },
  "exercise.pull_up": { tr: "Barfiks çekiyor", en: "Doing pull-ups" },
  "exercise.weights": { tr: "Ağırlık çalışıyor", en: "Lifting weights" },
  "exercise.jump_rope": { tr: "İp atlıyor", en: "Jumping rope" },
  "exercise.punch_bag": { tr: "Kum torbasına vuruyor", en: "Hitting the punching bag" },
  "exercise.treadmill": { tr: "Koşu bandında koşuyor", en: "Running on the treadmill" },
  cryo_in: { tr: "Kriyo kapsülüne giriyor", en: "Getting into the cryo pod" },
  cryo_out: { tr: "Kriyo kapsülünden çıkıyor", en: "Getting out of the cryo pod" },
  coffee: { tr: "Kahve yapıyor", en: "Making coffee" },
  snack: { tr: "Bir şeyler atıştırıyor", en: "Having a snack" },
  fruit: { tr: "Meyve yiyor", en: "Eating some fruit" },
  lounge: { tr: "Koltukta dinleniyor", en: "Lounging on the sofa" },
  spin: { tr: "Döner koltukta dönüyor", en: "Spinning in the swivel chair" },
  puzzle: { tr: "Küp bulmaca çözüyor", en: "Solving a cube puzzle" },
  listen_music: { tr: "Müzik açıp dans ediyor", en: "Dancing to some music" },
  stargaze: { tr: "Yıldızları izliyor", en: "Watching the stars" },
  plants: { tr: "Bitkilere bakıyor", en: "Tending the plants" },
  handheld: { tr: "El konsolunda oynuyor", en: "Playing a handheld game" },
  read: { tr: "Kitap okuyor", en: "Reading a book" },
  wine: { tr: "Bir kadeh şarap içiyor", en: "Having a glass of wine" },
  bar: { tr: "Barda bir içki hazırlayıp içiyor", en: "Making a drink at the bar" },
  ...Object.fromEntries(DRINKS.map((d) => [`bar.${d.id}`, { tr: `Barda ${d.tr} hazırlayıp içiyor`, en: `Making ${/^[aeiou]/i.test(d.en) ? "an" : "a"} ${d.en} at the bar` }])),
  wardrobe: { tr: "Gardırobunu karıştırıyor", en: "Picking something to wear" },
  "wardrobe.cabin": { tr: "Soyunma kabininde giyineceklerine bakıyor", en: "Picking something to wear in the changing cabin" },
  mirror: { tr: "Aynaya bakıyor", en: "Looking in the mirror" },
  aquarium: { tr: "Akvaryumu izliyor", en: "Watching the aquarium" },
  swing: { tr: "Asılı koltukta sallanıyor", en: "Swinging in the hanging chair" },
  telescope: { tr: "Teleskopla gökyüzüne bakıyor", en: "Looking through the telescope" },
  laundry: { tr: "Çamaşır yıkıyor", en: "Doing the laundry" },
  dishes: { tr: "Bulaşık yıkıyor", en: "Washing the dishes" },
  wipe_table: { tr: "Yemek masasını siliyor", en: "Wiping the dining table" },
  make_bed: { tr: "Yatağı topluyor", en: "Making the bed" },
  fold: { tr: "Çamaşır katlıyor", en: "Folding laundry" },
  iron: { tr: "Ütü yapıyor", en: "Ironing" },
  trash: { tr: "Çöpü şuta götürüyor", en: "Taking the trash to the chute" },
  sweep: { tr: "Süpürüyor", en: "Sweeping" },
  dust: { tr: "Toz alıyor", en: "Dusting" },
  mop: { tr: "Yer siliyor", en: "Mopping the floor" },
  clean_bathroom: { tr: "Banyoyu temizliyor", en: "Cleaning the bathroom" },
  windows: { tr: "Camları siliyor", en: "Cleaning the windows" },
  scrubber_filter: { tr: "Oksijen arıtıcının filtresini değiştiriyor", en: "Swapping the oxygen scrubber's filter" },
  tank_check: { tr: "Su tanklarını kontrol ediyor", en: "Checking the water tanks" },
  power_check: { tr: "Güç dağıtım panosunu kontrol ediyor", en: "Checking the power distribution panel" },
  chess: { tr: "Satranç oynuyor", en: "Playing chess" },
  board_game: { tr: "Seninle masa oyunu oynuyor", en: "Playing a board game with you" },
  go_game: { tr: "Seninle Go oynuyor", en: "Playing Go with you" },
  never_game: { tr: "Seninle Ben hiç oynuyor", en: "Playing Never have I ever with you" },
  darts_game: { tr: "Seninle dart oynuyor", en: "Playing darts with you" },
  pool_game: { tr: "Seninle bilardo oynuyor", en: "Playing pool with you" },
  archery_game: { tr: "Seninle ok atıyor", en: "Shooting arrows with you" },
  pong_game: { tr: "Seninle beer pong oynuyor", en: "Playing beer pong with you" },
  bowling_game: { tr: "Seninle bowling oynuyor", en: "Bowling with you" },
  game_chess: { tr: "Seninle satranç oynuyor", en: "Playing chess with you" },
  game_dama: { tr: "Seninle dama oynuyor", en: "Playing Turkish draughts with you" },
  game_tavla: { tr: "Seninle tavla oynuyor", en: "Playing backgammon with you" },
  game_go: { tr: "Seninle Go oynuyor", en: "Playing Go with you" },
  game_darts: { tr: "Seninle dart oynuyor", en: "Playing darts with you" },
  game_pool: { tr: "Seninle bilardo oynuyor", en: "Playing pool with you" },
  game_bowling: { tr: "Seninle bowling oynuyor", en: "Bowling with you" },
  game_archery: { tr: "Seninle ok atıyor", en: "Shooting arrows with you" },
  planet: { tr: "Gezegen maketini inceliyor", en: "Studying the planet model" },
  gallery: { tr: "Tablolara bakıyor", en: "Looking at the paintings" },
  garden: { tr: "İç bahçede geziniyor", en: "Strolling in the garden" },
  water_wall: { tr: "Su duvarını izliyor", en: "Watching the water wall" },
  showcase: { tr: "Vitrine bakıyor", en: "Browsing the showcase" },
  view_sculpture: { tr: "Heykeli inceliyor", en: "Admiring the sculpture" },
  window_seat: { tr: "Pencereden dışarı bakıyor", en: "Gazing out of the window" },
  bench: { tr: "Bankta mola veriyor", en: "Taking a break on the bench" },
  console: { tr: "Konsol masasını düzenliyor", en: "Tidying the console table" },
  planter: { tr: "Saksıları suluyor", en: "Watering the planters" },
  nap: { tr: "Kestiriyor", en: "Napping" },
  "read.bed": { tr: "Yatakta kitap okuyor", en: "Reading a book on the bed" },
  "read.park_bench": { tr: "Parkta bankta kitap okuyor", en: "Reading a book on a park bench" },
  "read.park_lawn": { tr: "Ağaç altında çimende kitap okuyor", en: "Reading a book on the grass under a tree" },
  "exercise.park_run": { tr: "Parkta koşu parkurunda koşuyor", en: "Running on the park's track" },
  "exercise.park_pull_up": { tr: "Parkta barfiks çekiyor", en: "Doing pull-ups in the park" },
  "exercise.park_dips": { tr: "Paralel barda çalışıyor", en: "Working out on the parallel bars" },
  "exercise.park_stretch": { tr: "Parkta esneme yapıyor", en: "Stretching in the park" },
  park_walk: { tr: "Parkta yürüyüş yapıyor", en: "Walking a lap of the park" },
  park_bench: { tr: "Parkta bankta oturuyor", en: "Sitting on a park bench" },
  park_lawn: { tr: "Çimenlere uzanmış", en: "Lying on the grass" },
  park_sketch: { tr: "Parkta manzarayı çiziyor", en: "Sketching the view in the park" },
  park_yoga: { tr: "Parkta yoga yapıyor", en: "Doing yoga in the park" },
  park_meditation: { tr: "Parkta meditasyon yapıyor", en: "Meditating in the park" },
  park_listen_music: { tr: "Parkta kulaklıkla müzik dinliyor", en: "Listening to music on headphones in the park" },
  "park_listen_music.park_bench": { tr: "Bankta kulaklıkla müzik dinliyor", en: "Listening to music on headphones on a bench" },
  "park_listen_music.park_lawn": { tr: "Çimende kulaklıkla müzik dinliyor", en: "Listening to music on headphones on the grass" },
  park_pond: { tr: "İskelede oturup suyu izliyor", en: "Sitting on the jetty, watching the water" },
  "read.plaj_lounger": { tr: "Plajda şezlongda kitap okuyor", en: "Reading a book on a beach lounger" },
  "exercise.plaj_swim": { tr: "Plajda kulvarlı havuzda yüzüyor", en: "Swimming lengths in the beach's lane pool" },
  plaj_sunbathe: { tr: "Plajda şezlongda güneşleniyor", en: "Sunbathing on a lounger at the beach" },
  plaj_towel: { tr: "Kumda havlusunun üstünde uzanıyor", en: "Lying on a towel on the sand" },
  plaj_sandcastle: { tr: "Kumdan kale yapıyor", en: "Building a sandcastle" },
  plaj_sunset: { tr: "Banktan gün batımını izliyor", en: "Watching the sunset from a bench" },
  plaj_skip: { tr: "Lagünde taş sektiriyor", en: "Skipping stones across the lagoon" },
  "listen_music.record_shelf": { tr: "Müzik odasında plak dinliyor", en: "Listening to a record in the music room" },
  "listen_music.jukebox": { tr: "Karaoke lobisinde müzik kutusuyla dans ediyor", en: "Dancing to the jukebox in the karaoke lobby" },
  "cook.pan": { tr: "Mutfak atölyesinde tavada yemek pişiriyor", en: "Cooking in the pan in the cooking studio" },
  "cook.pot": { tr: "Mutfak atölyesinde tencerede yemek pişiriyor", en: "Cooking in the pot in the cooking studio" },
  "cook.oven": { tr: "Mutfak atölyesinde fırında yemek pişiriyor", en: "Baking in the oven in the cooking studio" },
  "cook.grill": { tr: "Mutfak atölyesinde ızgara tavasında pişiriyor", en: "Grilling in the cooking studio" },
  "cook.dough": { tr: "Mutfak atölyesinde hamur açıyor", en: "Rolling out dough in the cooking studio" },
  "cook.wrap": { tr: "Mutfak atölyesinde sarma hazırlıyor", en: "Rolling wraps in the cooking studio" },
  "cook.fry": { tr: "Mutfak atölyesinde fritözde kızartıyor", en: "Frying in the cooking studio" },
  "cook.prep": { tr: "Mutfak atölyesinde pişirmeden yemek hazırlıyor", en: "Preparing a meal without cooking in the cooking studio" },
  "nap.sofa": { tr: "Köşe koltukta kestiriyor", en: "Napping on the sofa" },
  "nap.armchair": { tr: "Tekli koltukta kestiriyor", en: "Napping in the armchair" },
  "nap.swivel_chair": { tr: "Döner koltukta kestiriyor", en: "Napping in the swivel chair" },
  "nap.hanging_chair": { tr: "Asılı koltukta kestiriyor", en: "Napping in the hanging chair" },
  "nap.window_seat": { tr: "Seyir koltuğunda kestiriyor", en: "Napping in the window seat" },
  tv: { tr: "Televizyon izliyor", en: "Watching TV" },
  guitar: { tr: "Gitar çalıyor", en: "Playing the guitar" },
  violin: { tr: "Keman çalıyor", en: "Playing the violin" },
  piano: { tr: "Piyano çalıyor", en: "Playing the piano" },
  harp: { tr: "Arp çalıyor", en: "Playing the harp" },
  flute: { tr: "Flüt çalıyor", en: "Playing the flute" },
  cigarette: { tr: "Terasta sigara içiyor", en: "Smoking a cigarette on the terrace" },
  cigar: { tr: "Terasta puro içiyor", en: "Smoking a cigar on the terrace" },
  tea: { tr: "Semaverden çay içiyor", en: "Having tea from the samovar" },
  turkish_coffee: { tr: "Kumda Türk kahvesi pişiriyor", en: "Making Turkish coffee on hot sand" },
  ice_cream: { tr: "Terasta dondurma yiyor", en: "Having ice cream on the terrace" },
  face_wash: { tr: "Yüzünü yıkıyor", en: "Washing their face" },
  shave: { tr: "Tıraş oluyor", en: "Shaving" },
  beard_trim: { tr: "Sakalını düzeltiyor", en: "Trimming their beard" },
  hair_comb: { tr: "Saçını tarıyor", en: "Combing their hair" },
  hair_dry: { tr: "Saçını fönle kurutuyor", en: "Blow-drying their hair" },
  face_mask: { tr: "Yüzüne maske yapıyor", en: "Putting on a face mask" },
  cream: { tr: "Yüzüne krem sürüyor", en: "Putting cream on their face" },
  makeup: { tr: "Makyaj yapıyor", en: "Doing their makeup" },
  nail_clip: { tr: "Tırnaklarını kesiyor", en: "Clipping their nails" },
  nail_polish: { tr: "Tırnaklarına oje sürüyor", en: "Painting their nails" },
  perfume: { tr: "Parfüm sıkıyor", en: "Putting on perfume" },
  video_game: { tr: "Konsolda oyun oynuyor", en: "Playing a console game" },
  arcade: { tr: "Arcade makinesinde oynuyor", en: "Playing the arcade cabinet" },
  pinball: { tr: "Pinball oynuyor", en: "Playing pinball" },
  ...HOBBY_DOING,
  ...GARDEN_DOING,
  film: { tr: "Sinemada film izliyor", en: "Watching a film in the cinema" },
  series: { tr: "Sinemada dizi izliyor", en: "Watching a series in the cinema" },
  documentary: { tr: "Sinemada belgesel izliyor", en: "Watching a documentary in the cinema" },
  popcorn: { tr: "Sinemada patlamış mısır yapıp yiyor", en: "Making popcorn in the cinema and eating it" },
  gauges: { tr: "Yaşam destek odasında göstergelere bakıyor", en: "Reading the gauges in the life support room" },
  plant_walk: { tr: "Yaşam destek odasında makinelerin arasında dolaşıyor", en: "Walking round the machines in the life support room" },
  dance: { tr: "Dans stüdyosunda dans ediyor", en: "Dancing in the dance studio" },
  dance_practice: { tr: "Dans stüdyosunda dans çalışıyor", en: "Practising dance in the dance studio" },
  "dance.robot": { tr: "Dans stüdyosunda bankta oturup izliyor", en: "Watching from the bench in the dance studio" },
  karaoke: { tr: "Karaoke sahnesinde şarkı söylüyor", en: "Singing on the karaoke stage" },
  "karaoke.robot": { tr: "Karaoke locasında oturup dinliyor", en: "Sitting in a karaoke booth, listening" },
  swim: { tr: "Spa merkezinde havuzda yüzüyor", en: "Swimming in the pool in the spa center" },
  poolside: { tr: "Spa merkezinde havuz kenarında şezlongda uzanıyor", en: "Lying on a lounger by the pool in the spa center" },
  sauna: { tr: "Spa merkezinde sauna keyfi yapıyor", en: "Relaxing in the sauna in the spa center" },
  steam_room: { tr: "Spa merkezinde buhar odasında dinleniyor", en: "Relaxing in the steam room in the spa center" },
  jacuzzi: { tr: "Spa merkezinde jakuzide dinleniyor", en: "Relaxing in the hot tub in the spa center" },
  massage: { tr: "Spa merkezinde masaj masasında masaj yaptırıyor", en: "Having a massage on the massage table in the spa center" },
  "massage.chair": { tr: "Spa merkezinde masaj koltuğunda masaj yaptırıyor", en: "Having a massage in the massage chair in the spa center" },
  "massage.robot": { tr: "Spa merkezinde masaj yapıyor", en: "Giving a massage in the spa center" },
  galeri_view_artwork: { tr: "Galeride koleksiyondan bir esere bakıyor", en: "Looking at a work of the collection in the gallery" },
  galeri_view_own_drawing: { tr: "Galeride kendi çizimlerinden birine bakıyor", en: "Looking at one of its own drawings in the gallery" },
  galeri_view_sculpture: { tr: "Heykel bahçesinde bir heykelin çevresinde yavaşça dolaşıyor", en: "Walking slowly round a sculpture in the sculpture garden" },
  galeri_sit_bench: { tr: "Galeri salonunda bankta oturup duvarlara bakıyor", en: "Sitting on a bench in the gallery hall, looking at the walls" },
  galeri_sit_pool: { tr: "Yansıma havuzunun kenarında oturup heykel bahçesini izliyor", en: "Sitting at the edge of the reflection pool, watching the sculpture garden" },
  "cinema.robot": { tr: "Sinemada engramın yanında izliyor", en: "Watching beside the engram in the cinema" },
  darts: { tr: "Dart atıyor", en: "Throwing darts" },
  pool: { tr: "Tek başına bilardo çalışıyor", en: "Practising pool alone" },
  "pool.duel": { tr: "Bir robotla bilardo oynuyor", en: "Playing pool against a robot" },
  "pool.robot": { tr: "Engrama karşı bilardo oynuyor", en: "Playing pool against the engram" },
  table_tennis: { tr: "Tek başına masa tenisi çalışıyor", en: "Practising table tennis alone" },
  "table_tennis.duel": { tr: "Bir robotla masa tenisi oynuyor", en: "Playing table tennis against a robot" },
  "table_tennis.robot": { tr: "Engrama karşı masa tenisi oynuyor", en: "Playing table tennis against the engram" },
  foosball: { tr: "Tek başına langırt çalışıyor", en: "Practising foosball alone" },
  "foosball.duel": { tr: "Bir robotla langırt oynuyor", en: "Playing foosball against a robot" },
  "foosball.robot": { tr: "Engrama karşı langırt oynuyor", en: "Playing foosball against the engram" },
  go: { tr: "Go tahtasında tek başına problem çözüyor", en: "Solving Go problems on the board alone" },
  "go.duel": { tr: "Bir robotla Go oynuyor", en: "Playing Go against a robot" },
  "go.robot": { tr: "Engrama karşı Go oynuyor", en: "Playing Go against the engram" },
  robot_dock_out: { tr: "Yuvasından çıkıyor", en: "Leaving its bay" },
  robot_lift_up: { tr: "Asansörle yukarı çıkıyor", en: "Riding the lift up" },
  robot_dock_in: { tr: "Yuvasına dönüyor", en: "Going back to its bay" },
  robot_lift_down: { tr: "Depoya iniyor", en: "Going down to storage" },
  ...POURED,
  ...MEAL_PHRASES,
  ...EATING,
  ...AT_CAFE,
  ...AT_CAMP,
  ...AT_RESTORAN,
  ...AT_BAR,
  ...AT_PARK,
  ...AT_BEACH,
};

export const STATES = {
  idle: ACTIVITY_PHRASES.idle,
  thinking: ACTIVITY_PHRASES.think,
  writing: { tr: "Cevap yazıyor", en: "Writing an answer" },
  approval: ACTIVITY_PHRASES.approval,
  asking: ACTIVITY_PHRASES.answer_wait,
  robotsWait: { tr: "Robotlardan rapor bekliyor", en: "Waiting for the robots to report" },
  closed: { tr: "Kriyo kapsülünde, evren kapalı", en: "In the cryo pod while the world is closed" },
  connecting: { tr: "Bağlanıyor…", en: "Connecting…" },
  offline: { tr: "Bağlantı yok", en: "No connection" },
  working: { tr: "Çalışıyor", en: "Working" },
  dressing: { tr: "Giyiniyor", en: "Getting dressed" },
  restyling: { tr: "Görünüşünü değiştiriyor", en: "Changing its look" },
} satisfies Record<string, Phrase>;

export function phraseOf(animation: string | null, lang: Lang): string | null {
  if (!animation) return null;
  const exact = ACTIVITY_PHRASES[animation];
  if (exact) return exact[lang];
  const base = baseId(animation);
  const activity = ACTIVITY_PHRASES[base];
  if (activity) return activity[lang];
  const group = toolGroup(animation);
  if (group) return TOOL_GROUPS[group][lang];
  if (TOOLS[base] || ACTIVITIES[base]) return STATES.working[lang];
  // The tablet's own moves (not kinds in the server's table) speak as the tablet's status line does.
  if (animation === "tablet" || animation.startsWith("tablet_seat.")) return tabletLine(null, animation !== "tablet", false, lang);
  return null;
}

// A phrase's first letter in lower case, as it follows "Tablette" or "On the tablet,", unless it starts an acronym
// ("DNA'sını inceliyor").
function lowered(text: string, lang: Lang): string {
  if (text.length > 1 && text[1] === text[1].toLocaleUpperCase(lang === "tr" ? "tr-TR" : "en-GB") && /\p{L}/u.test(text[1])) return text;
  return text.charAt(0).toLocaleLowerCase(lang === "tr" ? "tr-TR" : "en-GB") + text.slice(1);
}

/// The status line while the engram uses its tablet outside (TABLET.md, the lead's decision): the tool group's phrase
/// after "Tablette" / "On the tablet,"; its answer being written, a game on the tablet, or its thinking between tools.
export function tabletLine(tool: string | null, game: boolean, answering: boolean, lang: Lang): string {
  const group = tool && tool !== "typing" ? toolGroup(tool) : null;
  const inner = group ? TOOL_GROUPS[group] : tool === "typing" || (answering && !game) ? STATES.writing : game ? TOOL_GROUPS.games : STATES.thinking;
  const text = lowered(inner[lang], lang);
  return lang === "tr" ? `Tablette ${text}` : `On the tablet, ${text}`;
}

export function robotsWaitLine(n: number, lang: Lang): string {
  if (n < 1) return STATES.robotsWait[lang];
  if (lang === "tr") return `${n} robottan rapor bekliyor`;
  return n === 1 ? "Waiting for 1 robot to report" : `Waiting for ${n} robots to report`;
}

export function robotsLine(n: number, lang: Lang): string {
  if (lang === "tr") return `${n} robot çalışıyor`;
  return n === 1 ? "1 robot at work" : `${n} robots at work`;
}
