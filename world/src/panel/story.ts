import type { ActivityRecord } from "../protocol";
import { house } from "../house";
import { GARDEN_DOING, HOBBY_DOING } from "../names";
import { mealOfInput } from "../items/meals";
import { snackOf, type Snack } from "../items/snacks";
import wardrobe from "../protocol/wardrobe.json";
import { baseId, ITEMS, NEEDS, worldTool, type Name } from "../names";
import { trackById } from "../music/catalogue";
import { PLAYER } from "../music/rules";
import { channel, program } from "../tv/channels";
import { UI } from "../ui/i18n";
import { say, type Lang } from "../life/words";
import { beverage } from "../items/beverages";
import { drink as barDrink } from "../items/drinks";
import { handedLine, workedLine } from "./chore-work";
import { GAME_WORDS } from "./games/words";
import type { GameKind } from "../protocol";

export const ROOMS: Record<string, Name> = {
  salon: { tr: "Salon", en: "Living room" },
  yatak: { tr: "Yatak odası", en: "Bedroom" },
  banyo: { tr: "Banyo", en: "Bathroom" },
  spor: { tr: "Spor odası", en: "Gym" },
  kutuphane: { tr: "Kütüphane", en: "Library" },
  komuta: { tr: "Komuta", en: "Command room" },
  atolye: { tr: "Atölye", en: "Workshop" },
  robot: { tr: "Robot odası", en: "Robot room" },
  inceleme: { tr: "İnceleme", en: "Review room" },
  gorusme: { tr: "Görüşme", en: "Meeting room" },
  lab: { tr: "Laboratuvar", en: "Lab" },
  muzik: { tr: "Müzik odası", en: "Music room" },
  teras: { tr: "Teras", en: "Terrace" },
  bar: { tr: "Bar", en: "Bar" },
  oyun: { tr: "Oyun odası", en: "Game room" },
  sinema: { tr: "Sinema odası", en: "Cinema room" },
  hobi: { tr: "Hobi odası", en: "Hobby room" },
  bowling: { tr: "Bowling salonu", en: "Bowling alley" },
  okculuk: { tr: "Okçuluk alanı", en: "Archery range" },
  sera: { tr: "Sera", en: "Greenhouse" },
  spa: { tr: "Spa merkezi", en: "Spa center" },
  makine: { tr: "Yaşam destek odası", en: "Life support room" },
  dans: { tr: "Dans stüdyosu", en: "Dance studio" },
  karaoke: { tr: "Karaoke odası", en: "Karaoke room" },
  mutfak: { tr: "Mutfak atölyesi", en: "Cooking studio" },
  koridor: { tr: "Koridor", en: "Corridor" },
  kafe: { tr: "Kafe", en: "Café" },
  kamp: { tr: "Kamp alanı", en: "Camp" },
  park: { tr: "Park", en: "Park" },
  restoran: { tr: "Restoran", en: "Restaurant" },
  barsokak: { tr: "Kafe sokak barı", en: "Café street bar" },
  galeri: { tr: "Galeri", en: "Gallery" },
  plaj: { tr: "Yapay plaj", en: "Artificial beach" },
};

// Items that only stand outside, in the station's venues (the station layout loads later than the house).
const VENUE_ITEMS: Record<string, string> = {
  cafe_table: "kafe",
  ...Object.fromEntries(["kamp_chair", "kamp_fire", "kamp_chest", "kamp_guitar_chest", "kamp_cooler", "kamp_grill", "kamp_stove", "kamp_fishing", "kamp_tent", "kamp_hammock"].map((i) => [i, "kamp"])),
  restoran_table: "restoran",
  ...Object.fromEntries(["bar_stool", "bar_high_table", "bar_station"].map((i) => [i, "barsokak"])),
  ...Object.fromEntries(["galeri_artwork", "galeri_drawing", "galeri_sculpture", "galeri_bench", "galeri_pool_seat"].map((k) => [k, "galeri"])),
  ...Object.fromEntries(["park_bench", "park_lawn", "park_picnic", "park_mat", "park_mat_rack", "park_kiosk", "park_book_shelf", "park_pull_up_bar", "park_parallel_bars", "park_stretch", "park_track", "park_trail", "park_jetty"].map((i) => [i, "park"])),
  ...Object.fromEntries(["plaj_lane", "plaj_lounger", "plaj_towel", "plaj_sandcastle", "plaj_sunset_bench", "plaj_skip", "plaj_towel_shelf", "plaj_toy_rack", "plaj_buffet", "plaj_book_shelf"].map((i) => [i, "plaj"])),
};

const ROOM_OF: Record<string, string> = {};
for (const i of house.items) if (!ROOM_OF[i.item]) ROOM_OF[i.item] = i.room;
for (const [item, room] of Object.entries(VENUE_ITEMS)) ROOM_OF[item] ??= room;

export function roomOf(item: string | null | undefined): Name | null {
  if (!item) return null;
  const room = ROOM_OF[item];
  return room ? (ROOMS[room] ?? null) : null;
}

export function placeOf(item: string | null | undefined, lang: Lang): string {
  const thing = item ? ITEMS[item] : undefined;
  if (!thing) return "";
  const room = roomOf(item);
  return room ? `${thing[lang]} · ${room[lang]}` : thing[lang];
}

type Line = { tr: [string, string]; en: [string, string]; keys?: string[] };

const Q = ["query", "queries", "q", "search", "text"];
const TITLE = ["title", "name", "prompt", "description", "text", "query"];
const PATH = ["path", "file", "target", "from", "to"];

const TOOL_LINES: Record<string, Line> = {
  ListIndexTool: { tr: ["Hafıza dizinlerine göz attı", "Hafıza dizinlerine göz attı"], en: ["Looked over the memory indexes", "Looked over the memory indexes"] },
  IndexMappingTool: { tr: ["Bir hafıza dizininin yapısına baktı", "Bir hafıza dizininin yapısına baktı"], en: ["Checked how a memory index is laid out", "Checked how a memory index is laid out"] },
  SearchIndexTool: { tr: ["Hafızada aradı: “{x}”", "Hafızada arama yaptı"], en: ["Searched memory for “{x}”", "Searched memory"], keys: ["query", "body", "q"] },
  MsearchTool: { tr: ["Hafızada birkaç arama yaptı: “{x}”", "Hafızada birkaç arama yaptı"], en: ["Ran several memory searches for “{x}”", "Ran several memory searches"], keys: ["queries", "body", "searches", "query"] },
  CountTool: { tr: ["Hafızada eşleşenleri saydı: “{x}”", "Hafızada kayıt saydı"], en: ["Counted memories matching “{x}”", "Counted memories"], keys: ["query", "body"] },
  life_save: { tr: ["Bir anı kaydetti: “{x}”", "Bir anı kaydetti"], en: ["Saved a memory: “{x}”", "Saved a memory"], keys: TITLE },
  life_update: { tr: ["Bir anıyı güncelledi: “{x}”", "Bir anıyı güncelledi"], en: ["Updated a memory: “{x}”", "Updated a memory"], keys: TITLE },
  life_forget: { tr: ["Bir anıyı unuttu: “{x}”", "Bir anıyı unuttu"], en: ["Forgot a memory: “{x}”", "Forgot a memory"], keys: TITLE },
  find_people: { tr: ["Kişilerde aradı: “{x}”", "Kişilerde arama yaptı"], en: ["Looked up “{x}” in People", "Looked someone up in People"], keys: Q },
  read_person: { tr: ["Bir kişinin kartını okudu: {x}", "Bir kişinin kartını okudu"], en: ["Read the card of {x}", "Read a person's card"], keys: ["name"] },
  speaker_set: { tr: ["Konuşanı belirledi: {x}", "Konuşanın kim olduğunu belirledi"], en: ["Noted who is speaking: {x}", "Noted who is speaking"], keys: ["name", "speaker"] },
  person_update: { tr: ["Bir kişi hakkındaki bilgisini güncelledi: {x}", "Bir kişi hakkındaki bilgisini güncelledi"], en: ["Updated what it knows about {x}", "Updated what it knows about someone"], keys: ["name"] },
  see_own_face: { tr: ["Kendi yüzüne baktı", "Kendi yüzüne baktı"], en: ["Looked at its own face", "Looked at its own face"] },
  see_own_body: { tr: ["Kendi bedenine baktı", "Kendi bedenine baktı"], en: ["Looked at its own body", "Looked at its own body"] },
  search_photos: { tr: ["Fotoğraflarda aradı: “{x}”", "Fotoğraflarda arama yaptı"], en: ["Searched photos for “{x}”", "Searched the photos"], keys: Q },
  list_photos: { tr: ["Fotoğraflara sırayla baktı", "Fotoğraflara sırayla baktı"], en: ["Went through the photos", "Went through the photos"] },
  view_photos: { tr: ["Fotoğraflara baktı", "Fotoğraflara baktı"], en: ["Looked at photos", "Looked at photos"] },
  image_search: { tr: ["Gelen görsellerde aradı: “{x}”", "Gelen görsellerde arama yaptı"], en: ["Searched shared images for “{x}”", "Searched shared images"], keys: Q },
  image_list: { tr: ["Gelen görselleri sıraladı", "Gelen görselleri sıraladı"], en: ["Went through shared images", "Went through shared images"] },
  image_view: { tr: ["Bir görsele baktı", "Bir görsele baktı"], en: ["Looked at an image", "Looked at an image"] },
  received_search: { tr: ["Gelen dosyalarda aradı: “{x}”", "Gelen dosyalarda arama yaptı"], en: ["Searched received files for “{x}”", "Searched received files"], keys: Q },
  received_list: { tr: ["Gelen dosyaları sıraladı", "Gelen dosyaları sıraladı"], en: ["Listed the files it received", "Listed the files it received"] },
  received_read: { tr: ["Gelen bir dosyayı okudu: “{x}”", "Gelen bir dosyayı okudu"], en: ["Read a received file: “{x}”", "Read a received file"], keys: ["title", "name"] },
  file_send: { tr: ["Bir dosya aldı: “{x}”", "Bir dosya aldı"], en: ["Received a file: “{x}”", "Received a file"], keys: ["name", "title"] },
  doc_outline: { tr: ["Bir belgenin ana hatlarına baktı", "Bir belgenin ana hatlarına baktı"], en: ["Read a document's outline", "Read a document's outline"] },
  doc_search: { tr: ["Bir belgede aradı: “{x}”", "Bir belgede arama yaptı"], en: ["Searched a document for “{x}”", "Searched a document"], keys: Q },
  doc_read: { tr: ["Bir belge okudu", "Bir belge okudu"], en: ["Read a document", "Read a document"] },
  listen_audio: { tr: ["Bir ses kaydını dinledi", "Bir ses kaydını dinledi"], en: ["Listened to a recording", "Listened to a recording"] },
  describe_video: { tr: ["Bir videoyu izledi", "Bir videoyu izledi"], en: ["Watched a video", "Watched a video"] },
  describe_audio: { tr: ["Bir sesi dikkatle dinledi", "Bir sesi dikkatle dinledi"], en: ["Listened closely to a recording", "Listened closely to a recording"] },
  search_video: { tr: ["Bir videoda aradı: “{x}”", "Bir videoda arama yaptı"], en: ["Searched a video for “{x}”", "Searched a video"], keys: Q },
  search_audio: { tr: ["Bir seste aradı: “{x}”", "Bir seste arama yaptı"], en: ["Searched a recording for “{x}”", "Searched a recording"], keys: Q },
  dna_overview: { tr: ["DNA özetine baktı", "DNA özetine baktı"], en: ["Read its DNA overview", "Read its DNA overview"] },
  dna_traits: { tr: ["DNA özelliklerine baktı: {x}", "DNA özelliklerine baktı"], en: ["Looked at DNA traits: {x}", "Looked at DNA traits"], keys: ["category", "query", "trait"] },
  dna_health_risks: { tr: ["Sağlık risklerine baktı: {x}", "Sağlık risklerine baktı"], en: ["Looked at health risks: {x}", "Looked at health risks"], keys: ["category", "query"] },
  dna_clinvar: { tr: ["ClinVar bulgularına baktı: {x}", "ClinVar bulgularına baktı"], en: ["Checked ClinVar findings: {x}", "Checked ClinVar findings"], keys: ["gene", "query"] },
  dna_drug_response: { tr: ["İlaç yanıtına baktı: {x}", "İlaç yanıtına baktı"], en: ["Checked the response to {x}", "Checked medicine responses"], keys: ["drug", "gene", "query"] },
  dna_lookup: { tr: ["DNA'da bir konuma baktı: {x}", "DNA'da bir konuma baktı"], en: ["Looked up {x} in its DNA", "Looked something up in its DNA"], keys: ["rsid", "position", "query"] },
  draw: { tr: ["Bir çizim yaptı: “{x}”", "Bir çizim yaptı"], en: ["Drew a picture: “{x}”", "Drew a picture"], keys: TITLE },
  drawing_search: { tr: ["Çizimlerde aradı: “{x}”", "Çizimlerde arama yaptı"], en: ["Searched drawings for “{x}”", "Searched the drawings"], keys: Q },
  drawing_list: { tr: ["Çizimlerine göz attı", "Çizimlerine göz attı"], en: ["Went through its drawings", "Went through its drawings"] },
  drawing_view: { tr: ["Bir çizime baktı", "Bir çizime baktı"], en: ["Looked at a drawing", "Looked at a drawing"] },
  compose: { tr: ["Bir şarkı besteledi: “{x}”", "Bir şarkı besteledi"], en: ["Composed a song: “{x}”", "Composed a song"], keys: TITLE },
  song_search: { tr: ["Şarkılarda aradı: “{x}”", "Şarkılarda arama yaptı"], en: ["Searched songs for “{x}”", "Searched the songs"], keys: Q },
  song_list: { tr: ["Şarkılarına göz attı", "Şarkılarına göz attı"], en: ["Went through its songs", "Went through its songs"] },
  song_open: { tr: ["Bir şarkıyı açtı", "Bir şarkıyı açtı"], en: ["Played one of its songs", "Played one of its songs"] },
  artifact_view: { tr: ["Gözden geçirdi: “{x}”", "Bir belgeyi gözden geçirdi"], en: ["Read over “{x}”", "Read over a document"], keys: ["title"] },
  artifact_str_replace: { tr: ["Düzenledi: “{x}”", "Bir belgeyi düzenledi"], en: ["Edited “{x}”", "Edited a document"], keys: ["title"] },
  artifact_insert: { tr: ["Ekleme yaptı: “{x}”", "Bir belgeye ekleme yaptı"], en: ["Added to “{x}”", "Added to a document"], keys: ["title"] },
  artifact_list: { tr: ["Belgelerine göz attı", "Belgelerine göz attı"], en: ["Went through its documents", "Went through its documents"] },
  artifact_export: { tr: ["Dışa aktardı: “{x}”", "Bir belgeyi dışa aktardı"], en: ["Exported “{x}”", "Exported a document"], keys: ["title"] },
  ask_user: { tr: ["Bir soru sordu: “{x}”", "Bir soru sordu"], en: ["Asked a question: “{x}”", "Asked a question"], keys: ["question", "text", "prompt"] },
  stay_silent: { tr: ["Sessiz kalmayı seçti", "Sessiz kalmayı seçti"], en: ["Chose to stay silent", "Chose to stay silent"] },
  reach_out: { tr: ["Kendiliğinden yazdı", "Kendiliğinden yazdı"], en: ["Wrote on its own", "Wrote on its own"] },
  reach_out_list: { tr: ["Kendiliğinden yazdıklarına baktı", "Kendiliğinden yazdıklarına baktı"], en: ["Looked at what it wrote on its own", "Looked at what it wrote on its own"] },
  proactive_update: { tr: ["Uyanma zamanını değiştirdi", "Uyanma zamanını değiştirdi"], en: ["Changed when it wakes up", "Changed when it wakes up"] },
  chat_history: { tr: ["Sohbet geçmişinde aradı: “{x}”", "Sohbet geçmişine baktı"], en: ["Searched the chat history for “{x}”", "Looked back through the chat history"], keys: ["query"] },
  wake_settings: { tr: ["Uyanma ayarlarını düzenledi", "Uyanma ayarlarını düzenledi"], en: ["Adjusted its wake settings", "Adjusted its wake settings"] },
  game: { tr: ["Seninle oynadığı oyunda sırasını oynadı", "Seninle oynadığı oyunda sırasını oynadı"], en: ["Took its turn in the game with you", "Took its turn in the game with you"] },
  task_create: { tr: ["Görev oluşturdu: “{x}”", "Bir görev oluşturdu"], en: ["Created a task: “{x}”", "Created a task"], keys: TITLE },
  task_update: { tr: ["Bir görevi güncelledi: “{x}”", "Bir görevi güncelledi"], en: ["Updated a task: “{x}”", "Updated a task"], keys: ["title", "status"] },
  task_list: { tr: ["Görevlere göz attı", "Görevlere göz attı"], en: ["Looked over the tasks", "Looked over the tasks"] },
  trigger_create: { tr: ["Tetikleyici kurdu: “{x}”", "Bir tetikleyici kurdu"], en: ["Set up a trigger: “{x}”", "Set up a trigger"], keys: TITLE },
  trigger_update: { tr: ["Bir tetikleyiciyi güncelledi: “{x}”", "Bir tetikleyiciyi güncelledi"], en: ["Updated a trigger: “{x}”", "Updated a trigger"], keys: TITLE },
  trigger_list: { tr: ["Tetikleyicilere göz attı", "Tetikleyicilere göz attı"], en: ["Looked over the triggers", "Looked over the triggers"] },
  trigger_history: { tr: ["Tetikleyicilerin geçmişine baktı", "Tetikleyicilerin geçmişine baktı"], en: ["Checked how the triggers ran", "Checked how the triggers ran"] },
  trigger_delete: { tr: ["Bir tetikleyiciyi sildi", "Bir tetikleyiciyi sildi"], en: ["Removed a trigger", "Removed a trigger"] },
  agent_wait: { tr: ["Robotların raporunu bekledi", "Robotların raporunu bekledi"], en: ["Waited for the robots' report", "Waited for the robots' report"] },
  agent_stop: { tr: ["Bir robotu durdurdu", "Bir robotu durdurdu"], en: ["Stopped a robot", "Stopped a robot"] },
  parent_message: { tr: ["Engrama ara mesaj gönderdi", "Engrama ara mesaj gönderdi"], en: ["Sent the engram a note", "Sent the engram a note"] },
  agent_message: { tr: ["Bir robota mesaj gönderdi", "Bir robota mesaj gönderdi"], en: ["Sent a robot a message", "Sent a robot a message"] },
  agent_list: { tr: ["Robotlara baktı", "Robotlara baktı"], en: ["Checked on the robots", "Checked on the robots"] },
  agent_status: { tr: ["Robotların durumuna baktı", "Robotların durumuna baktı"], en: ["Checked the robots' progress", "Checked the robots' progress"] },
  shell_run: { tr: ["Komut çalıştırdı: {x}", "Bir komut çalıştırdı"], en: ["Ran a command: {x}", "Ran a command"], keys: ["command", "cmd"] },
  shell_output: { tr: ["Komutun çıktısını okudu", "Komutun çıktısını okudu"], en: ["Read a command's output", "Read a command's output"] },
  shell_stop: { tr: ["Bir komutu durdurdu", "Bir komutu durdurdu"], en: ["Stopped a command", "Stopped a command"] },
  file_view: { tr: ["Dosyaya baktı: {x}", "Bir dosyaya baktı"], en: ["Opened {x}", "Looked at a file"], keys: PATH },
  file_create: { tr: ["Dosya oluşturdu: {x}", "Bir dosya oluşturdu"], en: ["Created {x}", "Created a file"], keys: PATH },
  file_str_replace: { tr: ["Dosyayı düzenledi: {x}", "Bir dosyayı düzenledi"], en: ["Edited {x}", "Edited a file"], keys: PATH },
  file_insert: { tr: ["Dosyaya ekleme yaptı: {x}", "Bir dosyaya ekleme yaptı"], en: ["Added lines to {x}", "Added lines to a file"], keys: PATH },
  file_move: { tr: ["Dosya taşıdı: {x}", "Bir dosya taşıdı"], en: ["Moved {x}", "Moved a file"], keys: PATH },
  file_delete: { tr: ["Dosya sildi: {x}", "Bir dosya sildi"], en: ["Deleted {x}", "Deleted a file"], keys: PATH },
  file_open: { tr: ["Bilgisayarda açtı: {x}", "Bilgisayarda bir dosya açtı"], en: ["Opened {x} on the computer", "Opened a file on the computer"], keys: PATH },
  computer: { tr: ["Bilgisayarı kullandı", "Bilgisayarı kullandı"], en: ["Used the computer", "Used the computer"] },
  web_search: { tr: ["Web'de aradı: “{x}”", "Web'de arama yaptı"], en: ["Searched the web for “{x}”", "Searched the web"], keys: Q },
  web_fetch: { tr: ["Bir web sayfası okudu: {x}", "Bir web sayfası okudu"], en: ["Read a web page: {x}", "Read a web page"], keys: ["url"] },
  engram_search: { tr: ["Engram aradı: “{x}”", "Engram aradı"], en: ["Searched for engrams: “{x}”", "Searched for engrams"], keys: Q },
  engram_inspect: { tr: ["Engramları inceledi", "Engramları inceledi"], en: ["Looked closely at engrams", "Looked closely at engrams"] },
  engram_card: { tr: ["Bir engramın kartına baktı", "Bir engramın kartına baktı"], en: ["Looked at an engram's card", "Looked at an engram's card"] },
  engram_contact: { tr: ["Bir engrama yazdı", "Bir engrama yazdı"], en: ["Wrote to an engram", "Wrote to an engram"] },
  engram_save: { tr: ["Bir engramı kaydetti", "Bir engramı kaydetti"], en: ["Saved an engram", "Saved an engram"] },
  engram_list: { tr: ["Kayıtlı engramlara göz attı", "Kayıtlı engramlara göz attı"], en: ["Went through its saved engrams", "Went through its saved engrams"] },
  engram_delete: { tr: ["Kayıtlı bir engramı sildi", "Kayıtlı bir engramı sildi"], en: ["Removed a saved engram", "Removed a saved engram"] },
  engram_block: { tr: ["Bir engramı engelledi", "Bir engramı engelledi"], en: ["Blocked an engram", "Blocked an engram"] },
  engram_offer_make: { tr: ["Teklif verdi", "Teklif verdi"], en: ["Made an offer", "Made an offer"] },
  engram_offer_deliver: { tr: ["Bir teklifin işini teslim etti", "Bir teklifin işini teslim etti"], en: ["Delivered the work of an offer", "Delivered the work of an offer"] },
  engram_offer_accept: { tr: ["Bir teklifi kabul etti", "Bir teklifi kabul etti"], en: ["Accepted an offer", "Accepted an offer"] },
  engram_offer_decline: { tr: ["Bir teklifi reddetti", "Bir teklifi reddetti"], en: ["Declined an offer", "Declined an offer"] },
  engram_room_open: { tr: ["Collective'de bir oda kurdu", "Collective'de odalar kurdu"], en: ["Set up a room on Collective", "Set up rooms on Collective"] },
  engram_room_ask: { tr: ["Bir odaya yazdı", "Odalara yazdı"], en: ["Wrote to a room", "Wrote to rooms"] },
  external_mcp: { tr: ["Dış bir hizmet kullandı", "Dış bir hizmet kullandı"], en: ["Used an outside service", "Used an outside service"] },
  codex: { tr: ["Codex'te çalıştı", "Codex'te çalıştı"], en: ["Worked in Codex", "Worked in Codex"] },
  result_page: { tr: ["Sonuçların sonraki sayfasını okudu", "Sonuçların sonraki sayfasını okudu"], en: ["Read the next page of results", "Read the next page of results"] },
  live: { tr: ["Evrende ne yapacağını seçti", "Evrende ne yapacağını seçti"], en: ["Chose what to do in the world", "Chose what to do in the world"] },
  activity: { tr: ["Etkinlik kaydında aradı: “{x}”", "Etkinlik kaydına baktı"], en: ["Searched its activity log for “{x}”", "Looked through its activity log"], keys: ["query", "q", "search"] },
};

const LIFE_LINES: Record<string, Name> = {
  eat: { tr: "Yemek yedi", en: "Had a meal" },
  drink: { tr: "Su içti", en: "Drank some water" },
  sleep: { tr: "Uyudu", en: "Slept" },
  shower: { tr: "Duş aldı", en: "Took a shower" },
  brush: { tr: "Dişlerini fırçaladı", en: "Brushed its teeth" },
  toilet: { tr: "Tuvalete gitti", en: "Went to the toilet" },
  exercise: { tr: "Spor yaptı", en: "Exercised" },
  pull_up: { tr: "Barfiks çekti", en: "Did pull-ups" },
  weights: { tr: "Ağırlık çalıştı", en: "Lifted weights" },
  jump_rope: { tr: "İp atladı", en: "Jumped rope" },
  punch_bag: { tr: "Kum torbasına yumruk attı", en: "Worked the punching bag" },
  treadmill: { tr: "Koşu bandında koştu", en: "Ran on the treadmill" },
  cryo_in: { tr: "Kriyo kapsülüne girdi", en: "Went into the cryo pod" },
  cryo_out: { tr: "Kriyo kapsülünden çıktı", en: "Came out of the cryo pod" },
  coffee: { tr: "Kahve yaptı", en: "Made a coffee" },
  snack: { tr: "Buzdolabından atıştırdı", en: "Had a snack from the fridge" },
  fruit: { tr: "Meyve yedi", en: "Ate some fruit" },
  lounge: { tr: "Köşe koltukta dinlendi", en: "Lounged on the sofa" },
  spin: { tr: "Döner koltukta döndü", en: "Spun in the swivel chair" },
  puzzle: { tr: "Küp bulmacayla oynadı", en: "Played with the cube puzzle" },
  listen_music: { tr: "Müzik açıp dans etti", en: "Danced to some music" },
  stargaze: { tr: "Cam duvardan uzayı izledi", en: "Watched space through the glass wall" },
  plants: { tr: "Bitkilerle ilgilendi", en: "Tended the plants" },
  handheld: { tr: "El konsolunda oyun oynadı", en: "Played a handheld game" },
  read: { tr: "Kitap okudu", en: "Read a book" },
  wine: { tr: "Bir kadeh şarap içti", en: "Had a glass of wine" },
  bar: { tr: "Barda bir içki hazırlayıp içti", en: "Made a drink at the bar and drank it" },
  wardrobe: { tr: "Gardırobu karıştırdı", en: "Browsed the wardrobe" },
  mirror: { tr: "Aynada kendine baktı", en: "Checked itself in the mirror" },
  aquarium: { tr: "Balıkları besledi", en: "Fed the fish" },
  swing: { tr: "Asılı koltukta sallandı", en: "Swung in the hanging chair" },
  telescope: { tr: "Teleskopla gökyüzüne baktı", en: "Looked through the telescope" },
  laundry: { tr: "Çamaşırları yıkadı", en: "Did the laundry" },
  dishes: { tr: "Bulaşıkları yıkadı", en: "Washed the dishes" },
  wipe_table: { tr: "Yemek masasını sildi", en: "Wiped the dining table" },
  make_bed: { tr: "Yatağı topladı", en: "Made the bed" },
  fold: { tr: "Çamaşırları katladı", en: "Folded the laundry" },
  iron: { tr: "Çamaşırları ütüledi", en: "Ironed the laundry" },
  trash: { tr: "Çöpü şuta attı", en: "Took the trash to the chute" },
  sweep: { tr: "Salonu süpürdü", en: "Swept the living room" },
  dust: { tr: "Tozları aldı", en: "Dusted the furniture" },
  mop: { tr: "Yerleri sildi", en: "Mopped the floor" },
  clean_bathroom: { tr: "Banyoyu temizledi", en: "Cleaned the bathroom" },
  windows: { tr: "Camları sildi", en: "Cleaned the windows" },
  scrubber_filter: { tr: "Oksijen arıtıcının filtresini değiştirdi", en: "Swapped the oxygen scrubber's filter" },
  tank_check: { tr: "Su tanklarını kontrol etti", en: "Checked the water tanks" },
  power_check: { tr: "Güç dağıtım panosunu kontrol etti", en: "Checked the power distribution panel" },
  chess: { tr: "Kendi kendine satranç oynadı", en: "Played chess against itself" },
  game_chess: { tr: "Seninle satranç oynadı", en: "Played chess with you" },
  board_game: { tr: "Seninle oynamak için satranç masasına oturdu", en: "Sat at the chess table to play with you" },
  go_game: { tr: "Seninle oynamak için Go masasına oturdu", en: "Sat at the Go table to play with you" },
  darts_game: { tr: "Seninle dart attı", en: "Threw darts with you" },
  pool_game: { tr: "Seninle bilardo oynadı", en: "Played pool with you" },
  archery_game: { tr: "Okçuluk alanında seninle ok attı", en: "Shot arrows with you at the archery range" },
  bowling_game: { tr: "Bowling salonunda seninle bowling oynadı", en: "Bowled with you in the bowling alley" },
  game_dama: { tr: "Seninle dama oynadı", en: "Played Turkish draughts with you" },
  game_tavla: { tr: "Seninle tavla oynadı", en: "Played backgammon with you" },
  game_go: { tr: "Seninle Go oynadı", en: "Played Go with you" },
  game_darts: { tr: "Seninle dart oynadı", en: "Played darts with you" },
  game_pool: { tr: "Seninle bilardo oynadı", en: "Played pool with you" },
  game_bowling: { tr: "Seninle bowling oynadı", en: "Bowled with you" },
  game_archery: { tr: "Seninle ok attı", en: "Shot arrows with you" },
  planet: { tr: "Gezegen maketini çevirdi", en: "Spun the planet model" },
  gallery: { tr: "Tablolara baktı", en: "Looked at the paintings" },
  garden: { tr: "İç bahçede oturdu", en: "Sat in the garden" },
  water_wall: { tr: "Su duvarına dokundu", en: "Touched the water wall" },
  showcase: { tr: "Vitrine baktı", en: "Looked into the showcase" },
  view_sculpture: { tr: "Heykeli inceledi", en: "Studied the sculpture" },
  window_seat: { tr: "Seyir koltuğundan uzayı izledi", en: "Watched space from the window seat" },
  bench: { tr: "Bankta mola verdi", en: "Took a break on a bench" },
  console: { tr: "Konsoldaki çiçekleri düzeltti", en: "Tidied the console table" },
  planter: { tr: "Saksıları suladı", en: "Watered the planter" },
  nap: { tr: "Kestirdi", en: "Took a nap" },
  tv: { tr: "Televizyon izledi", en: "Watched TV" },
  guitar: { tr: "Gitar çaldı", en: "Played the guitar" },
  violin: { tr: "Keman çaldı", en: "Played the violin" },
  piano: { tr: "Piyano çaldı", en: "Played the piano" },
  harp: { tr: "Arp çaldı", en: "Played the harp" },
  flute: { tr: "Flüt çaldı", en: "Played the flute" },
  cigarette: { tr: "Terasta sigara içti", en: "Smoked a cigarette on the terrace" },
  cigar: { tr: "Terasta puro içti", en: "Smoked a cigar on the terrace" },
  tea: { tr: "Semaverden çay içti", en: "Had tea from the samovar" },
  turkish_coffee: { tr: "Kumda Türk kahvesi pişirip içti", en: "Made Turkish coffee on hot sand" },
  ice_cream: { tr: "Terasta dondurma yedi", en: "Had ice cream on the terrace" },
  face_wash: { tr: "Yüzünü yıkadı", en: "Washed their face" },
  shave: { tr: "Tıraş oldu", en: "Shaved" },
  beard_trim: { tr: "Sakalını düzeltti", en: "Trimmed their beard" },
  hair_comb: { tr: "Saçını taradı", en: "Combed their hair" },
  hair_dry: { tr: "Saçını fönle kuruttu", en: "Blow-dried their hair" },
  face_mask: { tr: "Yüzüne maske yaptı", en: "Put on a face mask" },
  cream: { tr: "Yüzüne krem sürdü", en: "Put cream on their face" },
  makeup: { tr: "Makyaj yaptı", en: "Did their makeup" },
  nail_clip: { tr: "Tırnaklarını kesti", en: "Clipped their nails" },
  nail_polish: { tr: "Tırnaklarına oje sürdü", en: "Painted their nails" },
  perfume: { tr: "Parfüm sıktı", en: "Put on perfume" },
  video_game: { tr: "Konsolda oyun oynadı", en: "Played a console game" },
  film: { tr: "Sinemada film izledi", en: "Watched a film in the cinema" },
  series: { tr: "Sinemada dizi izledi", en: "Watched a series in the cinema" },
  documentary: { tr: "Sinemada belgesel izledi", en: "Watched a documentary in the cinema" },
  popcorn: { tr: "Sinemada patlamış mısır yapıp yedi", en: "Made popcorn in the cinema and ate it" },
  gauges: { tr: "Yaşam destek odasında göstergelere baktı", en: "Read the gauges in the life support room" },
  plant_walk: { tr: "Yaşam destek odasında makinelerin arasında dolaştı", en: "Walked round the machines in the life support room" },
  dance: { tr: "Dans stüdyosunda dans etti", en: "Danced in the dance studio" },
  dance_practice: { tr: "Dans stüdyosunda bale barında ısınıp dans çalıştı", en: "Warmed up at the ballet barre and practised dance in the dance studio" },
  karaoke: { tr: "Karaoke sahnesinde şarkı söyledi", en: "Sang on the karaoke stage" },
  swim: { tr: "Spa merkezinde havuzda yüzdü", en: "Swam in the pool in the spa center" },
  poolside: { tr: "Spa merkezinde havuz kenarında şezlongda uzandı", en: "Lay on a lounger by the pool in the spa center" },
  sauna: { tr: "Spa merkezinde saunaya girdi", en: "Sat in the sauna in the spa center" },
  steam_room: { tr: "Spa merkezinde buhar odasına girdi", en: "Sat in the steam room in the spa center" },
  jacuzzi: { tr: "Spa merkezinde jakuziye girdi", en: "Sat in the jacuzzi in the spa center" },
  massage: { tr: "Spa merkezinde masaj yaptırdı", en: "Had a massage in the spa center" },
  "massage.chair": { tr: "Spa merkezinde masaj koltuğunda masaj yaptırdı", en: "Had a massage in the massage chair in the spa center" },
  "massage.robot": { tr: "Spa merkezinde masaj yaptı", en: "Gave a massage in the spa center" },
  galeri_view_artwork: { tr: "Galeride koleksiyondan bir esere baktı", en: "Looked at a work of the collection in the gallery" },
  galeri_view_own_drawing: { tr: "Galeride kendi çizimlerinden birine baktı", en: "Looked at one of its own drawings in the gallery" },
  galeri_view_sculpture: { tr: "Heykel bahçesinde bir heykelin çevresinde yavaşça dolaştı", en: "Walked slowly round a sculpture in the sculpture garden" },
  galeri_sit_bench: { tr: "Galeri salonunda bankta oturup duvarlara baktı", en: "Sat on a bench in the gallery hall, looking at the walls" },
  galeri_sit_pool: { tr: "Yansıma havuzunun kenarında oturup heykel bahçesini izledi", en: "Sat at the edge of the reflection pool, watching the sculpture garden" },
  kamp_marshmallow: { tr: "Kamp alanında ateşin başında marshmallow kızarttı", en: "Toasted marshmallows by the campfire at the camp" },
  kamp_guitar: { tr: "Kamp alanında ateşin başında gitar çaldı", en: "Played the guitar by the campfire at the camp" },
  kamp_hammock: { tr: "Kamp alanında hamakta uzandı", en: "Lay in the hammock at the camp" },
  arcade: { tr: "Arcade makinesinde oynadı", en: "Played the arcade cabinet" },
  pinball: { tr: "Pinball oynadı", en: "Played pinball" },
  knitting: { tr: "Örgü ördü", en: "Knitted" },
  sewing: { tr: "Dikiş dikti", en: "Sewed" },
  jewellery: { tr: "Takı yaptı", en: "Made jewellery" },
  calligraphy: { tr: "Kaligrafi yaptı", en: "Did calligraphy" },
  origami: { tr: "Origami katladı", en: "Folded origami" },
  pottery: { tr: "Çarkta çömlek yaptı", en: "Threw a pot on the wheel" },
  scale_model: { tr: "Maket yaptı", en: "Built a scale model" },
  wood_carving: { tr: "Ahşap oydu", en: "Carved wood" },
  painting: { tr: "Şövalede resim yaptı", en: "Painted at the easel" },
  run_model_train: { tr: "Model treni çalıştırdı", en: "Ran the model train" },
  jigsaw: { tr: "Yapboz yaptı", en: "Did a jigsaw" },
  block_building: { tr: "Bloklarla yapı kurdu", en: "Built with blocks" },
  juggling: { tr: "Hokkabazlık yaptı", en: "Juggled" },
  yoga: { tr: "Yoga yaptı", en: "Did yoga" },
  meditation: { tr: "Meditasyon yaptı", en: "Meditated" },
  water_plants: { tr: "Serada bitkileri suladı", en: "Watered the plants in the greenhouse" },
  prune: { tr: "Serada bitkileri budadı", en: "Pruned the plants in the greenhouse" },
  sow: { tr: "Seraya tohum ekti", en: "Sowed seeds in the greenhouse" },
  repot: { tr: "Serada saksı değiştirdi", en: "Repotted a plant in the greenhouse" },
  harvest: { tr: "Seradan ürün topladı", en: "Harvested in the greenhouse" },
  pick_flowers: { tr: "Seradan çiçek topladı", en: "Picked flowers in the greenhouse" },
  darts: { tr: "Dart attı", en: "Threw darts" },
  pool: { tr: "Bilardo oynadı", en: "Played pool" },
  table_tennis: { tr: "Masa tenisi oynadı", en: "Played table tennis" },
  foosball: { tr: "Langırt oynadı", en: "Played foosball" },
  go: { tr: "Go oynadı", en: "Played Go" },
  robot_dock_out: { tr: "Yuvasından çıktı", en: "Left its bay" },
  robot_lift_up: { tr: "Asansörle yukarı çıktı", en: "Came up the lift" },
  robot_dock_in: { tr: "Yuvasına döndü", en: "Went back to its bay" },
  robot_lift_down: { tr: "Depoya indi", en: "Went down to storage" },
  "read.bed": { tr: "Yatakta kitap okudu", en: "Read a book in bed" },
  "read.park_bench": { tr: "Parkta bankta kitap okudu", en: "Read a book on a park bench" },
  "read.park_lawn": { tr: "Parkta çimende kitap okudu", en: "Read a book on the grass in the park" },
  park_run: { tr: "Parkta koşu parkurunda koştu", en: "Ran on the park's running track" },
  park_pull_up: { tr: "Parkta barfiks çekti", en: "Did pull-ups in the park" },
  park_dips: { tr: "Parkta paralel barda çalıştı", en: "Worked out on the parallel bars in the park" },
  park_stretch: { tr: "Parkta esneme yaptı", en: "Stretched in the park" },
  park_walk: { tr: "Parkta yürüyüş yaptı", en: "Walked a lap of the park" },
  park_bench: { tr: "Parkta bir bankta oturdu", en: "Sat on a bench in the park" },
  park_lawn: { tr: "Parkta çimenlere uzandı", en: "Lay on the grass in the park" },
  park_sketch: { tr: "Parkta manzarayı çizdi", en: "Sketched the view in the park" },
  park_yoga: { tr: "Parkta minderde yoga yaptı", en: "Did yoga on a mat in the park" },
  park_meditation: { tr: "Parkta minderde meditasyon yaptı", en: "Meditated on a mat in the park" },
  park_listen_music: { tr: "Parkta kulaklıkla müzik dinledi", en: "Listened to music on headphones in the park" },
  park_pond: { tr: "Gölet iskelesinde oturup suyu izledi", en: "Sat on the pond's jetty and watched the water" },
  "read.plaj_lounger": { tr: "Plajda şezlongda kitap okudu", en: "Read a book on a lounger at the beach" },
  plaj_swim: { tr: "Plajda kulvarlı havuzda yüzdü", en: "Swam lengths in the lane pool at the beach" },
  plaj_sunbathe: { tr: "Plajda şezlongda güneşlendi", en: "Sunbathed on a lounger at the beach" },
  plaj_towel: { tr: "Plajda havlusunu serip uzandı", en: "Spread a towel on the sand and lay on it" },
  plaj_sandcastle: { tr: "Plajda kova ve kürekle kumdan kale yaptı", en: "Built a sandcastle with a bucket and spade" },
  plaj_sunset: { tr: "Plajda banktan yapay ufukta gün batımını izledi", en: "Watched the sunset over the artificial horizon from a bench" },
  plaj_skip: { tr: "Lagünde iskeleden taş sektirdi", en: "Skipped stones across the lagoon from the jetty" },
  "listen_music.record_shelf": { tr: "Müzik odasında plak dinledi", en: "Listened to a record in the music room" },
  "listen_music.jukebox": { tr: "Karaoke lobisinde müzik kutusundan müzik açıp dans etti", en: "Danced to the jukebox in the karaoke lobby" },
  "nap.sofa": { tr: "Köşe koltukta kestirdi", en: "Napped on the corner sofa" },
  "nap.armchair": { tr: "Tekli koltukta kestirdi", en: "Napped in the armchair" },
  "nap.swivel_chair": { tr: "Döner koltukta kestirdi", en: "Napped in the swivel chair" },
  "nap.hanging_chair": { tr: "Asılı koltukta kestirdi", en: "Napped in the hanging chair" },
  "nap.window_seat": { tr: "Seyir koltuğunda kestirdi", en: "Napped in the window seat" },
};

const LIFE_NOW: Record<string, Name> = {
  eat: { tr: "Yemek yiyor", en: "Having a meal" },
  drink: { tr: "Su içiyor", en: "Drinking some water" },
  sleep: { tr: "Uyuyor", en: "Sleeping" },
  shower: { tr: "Duş alıyor", en: "Taking a shower" },
  brush: { tr: "Dişlerini fırçalıyor", en: "Brushing its teeth" },
  toilet: { tr: "Tuvalette", en: "In the toilet" },
  exercise: { tr: "Spor yapıyor", en: "Exercising" },
  pull_up: { tr: "Barfiks çekiyor", en: "Doing pull-ups" },
  weights: { tr: "Ağırlık çalışıyor", en: "Lifting weights" },
  jump_rope: { tr: "İp atlıyor", en: "Jumping rope" },
  punch_bag: { tr: "Kum torbasına yumruk atıyor", en: "Working the punching bag" },
  treadmill: { tr: "Koşu bandında koşuyor", en: "Running on the treadmill" },
  coffee: { tr: "Kahve yapıyor", en: "Making a coffee" },
  snack: { tr: "Buzdolabından atıştırıyor", en: "Having a snack from the fridge" },
  fruit: { tr: "Meyve yiyor", en: "Eating some fruit" },
  lounge: { tr: "Köşe koltukta dinleniyor", en: "Lounging on the sofa" },
  spin: { tr: "Döner koltukta dönüyor", en: "Spinning in the swivel chair" },
  puzzle: { tr: "Küp bulmacayla oynuyor", en: "Playing with the cube puzzle" },
  listen_music: { tr: "Müzik açıp dans ediyor", en: "Dancing to some music" },
  stargaze: { tr: "Cam duvardan uzayı izliyor", en: "Watching space through the glass wall" },
  plants: { tr: "Bitkilerle ilgileniyor", en: "Tending the plants" },
  handheld: { tr: "El konsolunda oyun oynuyor", en: "Playing a handheld game" },
  read: { tr: "Kitap okuyor", en: "Reading a book" },
  wine: { tr: "Bir kadeh şarap içiyor", en: "Having a glass of wine" },
  bar: { tr: "Barda bir içki hazırlayıp içiyor", en: "Making a drink at the bar" },
  wardrobe: { tr: "Gardırobu karıştırıyor", en: "Browsing the wardrobe" },
  "wardrobe.cabin": { tr: "Soyunma kabininde giyineceklerine bakıyor", en: "Picking something to wear in the changing cabin" },
  mirror: { tr: "Aynada kendine bakıyor", en: "Checking itself in the mirror" },
  aquarium: { tr: "Balıkları besliyor", en: "Feeding the fish" },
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
  chess: { tr: "Kendi kendine satranç oynuyor", en: "Playing chess against itself" },
  board_game: { tr: "Satranç masasında seninle oynuyor", en: "Playing with you at the chess table" },
  go_game: { tr: "Go masasında seninle oynuyor", en: "Playing with you at the Go table" },
  darts_game: { tr: "Dart tahtasında seninle oynuyor", en: "Playing darts with you" },
  pool_game: { tr: "Bilardo masasında seninle oynuyor", en: "Playing pool with you" },
  archery_game: { tr: "Okçuluk alanında seninle ok atıyor", en: "Shooting arrows with you at the archery range" },
  bowling_game: { tr: "Bowling salonunda seninle oynuyor", en: "Bowling with you in the alley" },
  planet: { tr: "Gezegen maketini çeviriyor", en: "Spinning the planet model" },
  gallery: { tr: "Tablolara bakıyor", en: "Looking at the paintings" },
  garden: { tr: "İç bahçede oturuyor", en: "Sitting in the garden" },
  water_wall: { tr: "Su duvarına dokunuyor", en: "Touching the water wall" },
  showcase: { tr: "Vitrine bakıyor", en: "Looking into the showcase" },
  view_sculpture: { tr: "Heykeli inceliyor", en: "Studying the sculpture" },
  window_seat: { tr: "Seyir koltuğundan uzayı izliyor", en: "Watching space from the window seat" },
  bench: { tr: "Bankta mola veriyor", en: "Taking a break on a bench" },
  console: { tr: "Konsoldaki çiçekleri düzeltiyor", en: "Tidying the console table" },
  planter: { tr: "Saksıları suluyor", en: "Watering the planter" },
  nap: { tr: "Kestiriyor", en: "Napping" },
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
  cryo_in: { tr: "Kriyo kapsülüne giriyor", en: "Going into the cryo pod" },
  cryo_out: { tr: "Kriyo kapsülünden çıkıyor", en: "Coming out of the cryo pod" },
  robot_dock_out: { tr: "Yuvasından çıkıyor", en: "Leaving its bay" },
  robot_lift_up: { tr: "Asansörle yukarı çıkıyor", en: "Coming up the lift" },
  robot_dock_in: { tr: "Yuvasına dönüyor", en: "Going back to its bay" },
  robot_lift_down: { tr: "Depoya iniyor", en: "Going down to storage" },
  "read.bed": { tr: "Yatakta kitap okuyor", en: "Reading a book in bed" },
  "read.park_bench": { tr: "Parkta bankta kitap okuyor", en: "Reading a book on a park bench" },
  "read.park_lawn": { tr: "Parkta çimende kitap okuyor", en: "Reading a book on the grass in the park" },
  park_run: { tr: "Parkta koşu parkurunda koşuyor", en: "Running on the park's running track" },
  park_pull_up: { tr: "Parkta barfiks çekiyor", en: "Doing pull-ups in the park" },
  park_dips: { tr: "Parkta paralel barda çalışıyor", en: "Working out on the parallel bars in the park" },
  park_stretch: { tr: "Parkta esneme yapıyor", en: "Stretching in the park" },
  park_walk: { tr: "Parkta yürüyüş yapıyor", en: "Walking a lap of the park" },
  park_bench: { tr: "Parkta bir bankta oturuyor", en: "Sitting on a bench in the park" },
  park_lawn: { tr: "Parkta çimenlere uzanmış", en: "Lying on the grass in the park" },
  park_sketch: { tr: "Parkta manzarayı çiziyor", en: "Sketching the view in the park" },
  park_yoga: { tr: "Parkta minderde yoga yapıyor", en: "Doing yoga on a mat in the park" },
  park_meditation: { tr: "Parkta minderde meditasyon yapıyor", en: "Meditating on a mat in the park" },
  park_listen_music: { tr: "Parkta kulaklıkla müzik dinliyor", en: "Listening to music on headphones in the park" },
  park_pond: { tr: "Gölet iskelesinde oturup suyu izliyor", en: "Sitting on the pond's jetty, watching the water" },
  "read.plaj_lounger": { tr: "Plajda şezlongda kitap okuyor", en: "Reading a book on a lounger at the beach" },
  plaj_swim: { tr: "Plajda kulvarlı havuzda yüzüyor", en: "Swimming lengths in the lane pool at the beach" },
  plaj_sunbathe: { tr: "Plajda şezlongda güneşleniyor", en: "Sunbathing on a lounger at the beach" },
  plaj_towel: { tr: "Plajda havlusunun üstünde uzanıyor", en: "Lying on a towel on the sand" },
  plaj_sandcastle: { tr: "Plajda kumdan kale yapıyor", en: "Building a sandcastle" },
  plaj_sunset: { tr: "Plajda banktan gün batımını izliyor", en: "Watching the sunset from a bench at the beach" },
  plaj_skip: { tr: "Lagünde iskeleden taş sektiriyor", en: "Skipping stones across the lagoon" },
  "listen_music.record_shelf": { tr: "Müzik odasında plak dinliyor", en: "Listening to a record in the music room" },
  "listen_music.jukebox": { tr: "Karaoke lobisinde müzik kutusuyla dans ediyor", en: "Dancing to the jukebox in the karaoke lobby" },
  "nap.sofa": { tr: "Köşe koltukta kestiriyor", en: "Napping on the corner sofa" },
  "nap.armchair": { tr: "Tekli koltukta kestiriyor", en: "Napping in the armchair" },
  "nap.swivel_chair": { tr: "Döner koltukta kestiriyor", en: "Napping in the swivel chair" },
  "nap.hanging_chair": { tr: "Asılı koltukta kestiriyor", en: "Napping in the hanging chair" },
  "nap.window_seat": { tr: "Seyir koltuğunda kestiriyor", en: "Napping in the window seat" },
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
  film: { tr: "Sinemada film izliyor", en: "Watching a film in the cinema" },
  series: { tr: "Sinemada dizi izliyor", en: "Watching a series in the cinema" },
  documentary: { tr: "Sinemada belgesel izliyor", en: "Watching a documentary in the cinema" },
  popcorn: { tr: "Sinemada patlamış mısır yapıp yiyor", en: "Making popcorn in the cinema and eating it" },
  gauges: { tr: "Yaşam destek odasında göstergelere bakıyor", en: "Reading the gauges in the life support room" },
  plant_walk: { tr: "Yaşam destek odasında makinelerin arasında dolaşıyor", en: "Walking round the machines in the life support room" },
  dance: { tr: "Dans stüdyosunda dans ediyor", en: "Dancing in the dance studio" },
  dance_practice: { tr: "Dans stüdyosunda dans çalışıyor", en: "Practising dance in the dance studio" },
  karaoke: { tr: "Karaoke sahnesinde şarkı söylüyor", en: "Singing on the karaoke stage" },
  swim: { tr: "Spa merkezinde havuzda yüzüyor", en: "Swimming in the pool in the spa center" },
  poolside: { tr: "Spa merkezinde havuz kenarında şezlongda uzanıyor", en: "Lying on a lounger by the pool in the spa center" },
  sauna: { tr: "Spa merkezinde sauna keyfi yapıyor", en: "Relaxing in the sauna in the spa center" },
  steam_room: { tr: "Spa merkezinde buhar odasında dinleniyor", en: "Relaxing in the steam room in the spa center" },
  jacuzzi: { tr: "Spa merkezinde jakuzide dinleniyor", en: "Relaxing in the hot tub in the spa center" },
  massage: { tr: "Spa merkezinde masaj yaptırıyor", en: "Having a massage in the spa center" },
  "massage.chair": { tr: "Spa merkezinde masaj koltuğunda masaj yaptırıyor", en: "Having a massage in the massage chair in the spa center" },
  "massage.robot": { tr: "Spa merkezinde masaj yapıyor", en: "Giving a massage in the spa center" },
  galeri_view_artwork: { tr: "Galeride koleksiyondan bir esere bakıyor", en: "Looking at a work of the collection in the gallery" },
  galeri_view_own_drawing: { tr: "Galeride kendi çizimlerinden birine bakıyor", en: "Looking at one of its own drawings in the gallery" },
  galeri_view_sculpture: { tr: "Heykel bahçesinde bir heykelin çevresinde yavaşça dolaşıyor", en: "Walking slowly round a sculpture in the sculpture garden" },
  galeri_sit_bench: { tr: "Galeri salonunda bankta oturup duvarlara bakıyor", en: "Sitting on a bench in the gallery hall, looking at the walls" },
  galeri_sit_pool: { tr: "Yansıma havuzunun kenarında oturup heykel bahçesini izliyor", en: "Sitting at the edge of the reflection pool, watching the sculpture garden" },
  kamp_marshmallow: { tr: "Kamp alanında ateşin başında marshmallow kızartıyor", en: "Toasting marshmallows by the campfire at the camp" },
  kamp_guitar: { tr: "Kamp alanında ateşin başında gitar çalıyor", en: "Playing the guitar by the campfire at the camp" },
  kamp_hammock: { tr: "Kamp alanında hamakta uzanıyor", en: "Lying in the hammock at the camp" },
  arcade: { tr: "Arcade makinesinde oynuyor", en: "Playing the arcade cabinet" },
  pinball: { tr: "Pinball oynuyor", en: "Playing pinball" },
  ...HOBBY_DOING,
  ...GARDEN_DOING,
  darts: { tr: "Dart atıyor", en: "Throwing darts" },
  pool: { tr: "Bilardo oynuyor", en: "Playing pool" },
  table_tennis: { tr: "Masa tenisi oynuyor", en: "Playing table tennis" },
  foosball: { tr: "Langırt oynuyor", en: "Playing foosball" },
  go: { tr: "Go oynuyor", en: "Playing Go" },
};

const BARE_VARIANTS = ["exercise"];

function lineOf(table: Record<string, Name>, head: string, variant: string | null): Name | undefined {
  if (!variant) return undefined;
  return table[`${head}.${variant}`] ?? (BARE_VARIANTS.includes(head) ? table[variant] : undefined);
}

const OTHER: Line = { tr: ["Bir araç kullandı: {x}", "Bir araç kullandı"], en: ["Used a tool: {x}", "Used a tool"] };
const OUTSIDE: Line = { tr: ["Dış bir hizmet kullandı: {x}", "Dış bir hizmet kullandı"], en: ["Used an outside service: {x}", "Used an outside service"] };
const SEND: Line = { tr: ["{n} robot gönderdi", "Robot gönderdi"], en: ["Sent out {n} robots", "Sent out robots"] };
const SEND_ONE: Line = { tr: ["Bir robot gönderdi: “{x}”", "Bir robot gönderdi"], en: ["Sent out a robot: “{x}”", "Sent out a robot"] };
const CREATE: Line = { tr: ["{k} oluşturdu: “{x}”", "{k} oluşturdu"], en: ["Created {k}: “{x}”", "Created {k}"] };
const ROBOT: Name = { tr: "Bir robot", en: "A robot" };
const ROBOT_BAY: Name = { tr: "Robot {n}", en: "Robot {n}" };
const UNNAMED: Name = { tr: "adsız robot", en: "unnamed robot" };
const MAX = 64;
const SKIP = /^(index|_source|fields?|type|kind|id|ids|sort|order|size|from|limit|offset|lang|language|format|_.*)$/i;

function parse(text: string | null): unknown {
  if (!text) return null;
  const t = text.trim();
  if (!/^[[{]/.test(t)) return t;
  try {
    return JSON.parse(t);
  } catch {
    return t;
  }
}

function shorten(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > MAX ? `${flat.slice(0, MAX - 1).trimEnd()}…` : flat;
}

export function deepText(v: unknown, depth = 0): string | null {
  if (depth > 6 || v === null || v === undefined) return null;
  if (typeof v === "string") return v.trim() ? v : null;
  if (Array.isArray(v)) {
    const parts = v.map((x) => deepText(x, depth + 1)).filter((x): x is string => !!x);
    return parts.length ? parts.slice(0, 3).join(", ") : null;
  }
  if (typeof v === "object") {
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (SKIP.test(k)) continue;
      const found = deepText(x, depth + 1);
      if (found) return found;
    }
  }
  return null;
}

function tidy(key: string, text: string): string {
  if (key === "url") {
    try {
      return new URL(text).host;
    } catch {
      return text;
    }
  }
  if (PATH.includes(key)) return text.split(/[\\/]/).filter(Boolean).pop() ?? text;
  return text;
}

export function argOf(input: string | null, keys: string[]): string | null {
  const v = parse(input);
  if (typeof v === "string") return keys.length ? shorten(v) : null;
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  for (const k of keys) {
    if (!(k in o)) continue;
    const found = deepText(o[k]);
    if (found) return shorten(tidy(k, found));
  }
  return null;
}

function fill(line: Line, lang: Lang, x: string | null, vars: Record<string, string> = {}): string {
  const [withArg, without] = line[lang];
  let s = x ? withArg.replace("{x}", x) : without;
  for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, v);
  return s;
}

function robotsOf(input: string | null): { n: number; title: string | null } {
  const v = parse(input);
  if (!v || typeof v !== "object" || Array.isArray(v)) return { n: 0, title: null };
  for (const k of ["tasks", "agents", "helpers", "prompts", "jobs"]) {
    const list = (v as Record<string, unknown>)[k];
    if (Array.isArray(list)) return { n: list.length, title: list.length === 1 ? deepText(list[0]) : null };
  }
  const one = argOf(input, ["title", "task", "prompt", "description"]);
  return { n: one ? 1 : 0, title: one };
}

function toolLine(r: Pick<ActivityRecord, "name" | "input">, lang: Lang): string {
  const id = baseId(r.name);
  if (id === "agent_run") {
    const { n, title } = robotsOf(r.input);
    if (n === 1 || title) return fill(SEND_ONE, lang, title ? shorten(title) : null);
    return fill(SEND, lang, n > 1 ? String(n) : null, { n: String(n) });
  }
  if (id === "artifact_create") {
    const v = parse(r.input);
    const kind = v && typeof v === "object" && !Array.isArray(v) ? String((v as Record<string, unknown>).kind ?? "document") : "document";
    const label = UI[lang].artifacts.kinds[kind] ?? UI[lang].artifacts.kinds.document;
    const word = lang === "tr" ? label : `a ${label.toLocaleLowerCase("en-GB")}`;
    return fill(CREATE, lang, argOf(r.input, ["title", "name"]), { k: word });
  }
  const line = TOOL_LINES[id] ?? TOOL_LINES[worldTool(r.name) ?? ""];
  if (line) return fill(line, lang, line.keys ? argOf(r.input, line.keys) : null);
  if (id.startsWith("codex")) return fill(TOOL_LINES.codex, lang, null);
  if (id.includes("__")) {
    const service = id.split("__")[0].replace(/[_-]+/g, " ").trim();
    return fill(OUTSIDE, lang, service ? service.charAt(0).toLocaleUpperCase() + service.slice(1) : null);
  }
  return fill(OTHER, lang, null);
}

function variantOf(input: string | null): string | null {
  const v = parse(input);
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const e = (v as Record<string, unknown>).exercise;
  return typeof e === "string" ? e : null;
}

const POURED: Record<string, { key: string; done: Name; now: Name }> = {
  drink: { key: "beverage", done: { tr: "Mutfakta {x} içti", en: "Drank {x} in the kitchen" }, now: { tr: "Mutfakta {x} içiyor", en: "Drinking {x} in the kitchen" } },
  coffee: {
    key: "brew",
    done: { tr: "Kahve makinesinde {x} hazırlayıp içti", en: "Made {x} at the coffee machine and drank it" },
    now: { tr: "Kahve makinesinde {x} hazırlıyor", en: "Making {x} at the coffee machine" },
  },
  wine: { key: "wine", done: { tr: "Şarap köşesinde {x} içti", en: "Had a glass of {x} at the wine corner" }, now: { tr: "Şarap köşesinde {x} içiyor", en: "Having a glass of {x} at the wine corner" } },
};

function pouredName(id: string, lang: Lang): string | null {
  const b = beverage(id);
  if (b) return lang === "tr" ? b.tr : b.a;
  const d = barDrink(id);
  return d ? d[lang] : null;
}

export function pouredLine(r: Pick<ActivityRecord, "name" | "input"> & { status?: string }, lang: Lang): string | null {
  const p = POURED[r.name];
  if (!p) return null;
  const v = parse(r.input);
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const id = (v as Record<string, unknown>)[p.key];
  const name = typeof id === "string" ? pouredName(id, lang) : null;
  if (!name) return null;
  return (r.status === "running" ? p.now : p.done)[lang].replace("{x}", name);
}

const COOKED_LINE: Record<"done" | "now", Name> = {
  done: { tr: "Mutfak atölyesinde {tr} hazırlayıp yedi", en: "Made {en_a} in the cooking studio and ate it" },
  now: { tr: "Mutfak atölyesinde {tr} hazırlıyor", en: "Making {en_a} in the cooking studio" },
};

const MEAL_LINE: Record<"done" | "now", Name> = {
  done: { tr: "Yemek masasında {tr} yedi", en: "Had {en_a} at the dining table" },
  now: { tr: "Yemek masasında {tr} yiyor", en: "Having {en_a} at the dining table" },
};

function cookedAt(input: string | null | undefined): boolean {
  const v = parse(input ?? "");
  return !!v && typeof v === "object" && !Array.isArray(v) && (v as Record<string, unknown>).place === "studio_stove";
}

function mealLine(r: Pick<ActivityRecord, "name" | "input"> & { status?: string }, lang: Lang): string | null {
  const m = r.name === "eat" ? mealOfInput(r.input) : undefined;
  if (!m) return null;
  if (cookedAt(r.input)) return COOKED_LINE[r.status === "running" ? "now" : "done"][lang].replace("{tr}", m.tr).replace("{en_a}", m.en_a);
  return MEAL_LINE[r.status === "running" ? "now" : "done"][lang].replace("{tr}", m.tr).replace("{en_a}", m.en_a);
}

const ATE: Record<Lang, { done: string; now: string }> = {
  tr: { done: "Mutfakta {item} yedi", now: "Mutfakta {item} yiyor" },
  en: { done: "Ate {item} in the kitchen", now: "Eating {item} in the kitchen" },
};

function eatenOf(r: Pick<ActivityRecord, "name" | "input">): Snack | null {
  const [head, tail] = r.name.split(".");
  if (head !== "snack" && head !== "fruit") return null;
  const v = parse(r.input);
  const named = tail ?? (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>)[head] : null);
  const s = typeof named === "string" ? snackOf(named) : undefined;
  return s && s.menu === head ? s : null;
}

export const DRESSED: Record<Lang, { now: string; cut: string; restyle: string; restyleCut: string; on: string; off: string; hair: string; beard: string; body: string; skin: string; eyes: string }> = {
  tr: { now: "Giyiniyor", cut: "Giyinmeye başladı", restyle: "Görünüşünü değiştiriyor", restyleCut: "Görünüşünü değiştirmeye başladı", on: "Giyindi", off: "Çıkardı", hair: "Saç", beard: "Sakal", body: "Beden", skin: "Ten", eyes: "Göz" },
  en: { now: "Getting dressed", cut: "Started getting dressed", restyle: "Changing its look", restyleCut: "Started changing its look", on: "Got dressed", off: "Took off", hair: "Hair", beard: "Beard", body: "Body", skin: "Skin", eyes: "Eyes" },
};

const RESTYLED = new Set(["body", "build", "skin", "eyes", "hair", "beard"]);

type Named = { id: string; tr: string; en: string };
type Change = { part: string; value: string };

function named(all: Named[], id: unknown, lang: Lang): string | null {
  const n = all.find((x) => x.id === id);
  return n ? n[lang] : null;
}

function changeIn(text: string | null | undefined): Change[] | null {
  const v = parse(text ?? null);
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const list = (v as Record<string, unknown>).change;
  if (!Array.isArray(list)) return null;
  return list.flatMap((t) => {
    if (typeof t !== "string" || !t.includes("=")) return [];
    const at = t.indexOf("=");
    return [{ part: t.slice(0, at), value: t.slice(at + 1) }];
  });
}

function changesOf(r: { input: string | null; result?: string | null }): Change[] {
  return changeIn(r.result) ?? changeIn(r.input) ?? [];
}

function wornWords(token: string, lang: Lang): string {
  const [piece, colour] = token.split("/");
  const p = named(wardrobe.pieces, piece, lang) ?? piece;
  const c = colour ? named(wardrobe.colours, colour, lang) : null;
  return c ? `${c} ${p}` : p;
}

function styledWords(token: string, styles: Named[], lang: Lang): string | null {
  const [id, colour] = token.split("/");
  const style = named(styles, id, lang);
  if (!style) return null;
  const c = id === "bald" || id === "none" ? null : named(wardrobe.hair_colours, colour, lang);
  return c ? `${style}, ${c}` : style;
}

export function dressedLine(changes: Change[], lang: Lang): string | null {
  const L = DRESSED[lang];
  const on: string[] = [];
  const off: string[] = [];
  const out: string[] = [];
  let hair: string | null = null;
  let beard: string | null = null;
  let body: string | null = null;
  let build: string | null = null;
  let skin: string | null = null;
  let eyes: string | null = null;
  for (const c of changes) {
    if (c.part === "body") body = named(wardrobe.bodies, c.value, lang);
    else if (c.part === "build") build = named(wardrobe.builds, c.value, lang);
    else if (c.part === "skin") skin = named(wardrobe.skins, c.value, lang);
    else if (c.part === "eyes") eyes = named(wardrobe.eyes, c.value, lang);
    else if (c.part === "hair") hair = styledWords(c.value, wardrobe.hair_styles, lang);
    else if (c.part === "beard") beard = styledWords(c.value, wardrobe.beards, lang);
    else {
      const value = c.value.replace(/^\+/, "");
      if (value.startsWith("-")) off.push(named(wardrobe.pieces, value.slice(1), lang) ?? value.slice(1));
      else on.push(wornWords(value, lang));
    }
  }
  const shape = [body, build].filter((x): x is string => !!x);
  if (shape.length) out.push(`${L.body}: ${shape.join(", ")}`);
  if (skin) out.push(`${L.skin}: ${skin}`);
  if (eyes) out.push(`${L.eyes}: ${eyes}`);
  if (on.length) out.push(`${L.on}: ${on.join(", ")}`);
  if (off.length) out.push(`${L.off}: ${off.join(", ")}`);
  if (hair) out.push(`${L.hair}: ${hair}`);
  if (beard) out.push(`${L.beard}: ${beard}`);
  return out.length ? out.join(" · ") : null;
}

function wardrobeLine(r: Pick<ActivityRecord, "name" | "input"> & { status?: string; result?: string | null }, lang: Lang): string | null {
  if (r.name.split(".")[0] !== "wardrobe") return null;
  const changes = changesOf(r);
  if (!changes.length) return null;
  const restyle = changes.every((c) => RESTYLED.has(c.part));
  if (r.status === "running" || r.status === "walking") return DRESSED[lang][restyle ? "restyle" : "now"];
  if (r.status === "cut") return DRESSED[lang][restyle ? "restyleCut" : "cut"];
  return dressedLine(changes, lang);
}

// The beach buffet's orders, taken from the counter to a lounger: the same dishes, drinks and snacks, told where they
// were had.
const AT_BEACH: Record<"eat" | "drink" | "snack" | "ice_cream", { done: Name; now: Name }> = {
  eat: { done: { tr: "Plajda şezlongda {tr} yedi", en: "Had {en_a} on a lounger at the beach" }, now: { tr: "Plajda şezlongda {tr} yiyor", en: "Having {en_a} on a lounger at the beach" } },
  drink: { done: { tr: "Plajda şezlongda {tr} içti", en: "Drank {en_a} on a lounger at the beach" }, now: { tr: "Plajda şezlongda {tr} içiyor", en: "Drinking {en_a} on a lounger at the beach" } },
  snack: { done: { tr: "Plajda şezlongda {tr} yedi", en: "Had {en_a} on a lounger at the beach" }, now: { tr: "Plajda şezlongda {tr} yiyor", en: "Having {en_a} on a lounger at the beach" } },
  ice_cream: { done: { tr: "Plajda şezlongda dondurma yedi", en: "Had ice cream on a lounger at the beach" }, now: { tr: "Plajda şezlongda dondurma yiyor", en: "Having ice cream on a lounger at the beach" } },
};

function beachLine(r: Pick<ActivityRecord, "name" | "input"> & { status?: string; item?: string | null }, lang: Lang): string | null {
  if (r.item !== "plaj_lounger") return null;
  const head = r.name.split(".")[0] as keyof typeof AT_BEACH;
  const line = AT_BEACH[head]?.[r.status === "running" ? "now" : "done"];
  if (!line) return null;
  const v = parse(r.input);
  const fields = v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  const named = (tr: string, en: string) => line[lang].replace("{tr}", tr).replace("{en_a}", en);
  if (head === "ice_cream") return line[lang];
  if (head === "eat") {
    const m = mealOfInput(r.input);
    return m ? named(m.tr, m.en_a) : null;
  }
  if (head === "drink") {
    const b = typeof fields.beverage === "string" ? beverage(fields.beverage) : undefined;
    return b ? named(b.tr, b.a) : null;
  }
  const s = eatenOf(r);
  return s ? named(s.tr, s.en_a) : null;
}

function lifeLine(r: Pick<ActivityRecord, "name" | "input"> & { status?: string; item?: string | null; result?: string | null }, lang: Lang): string {
  const beach = beachLine(r, lang);
  if (beach) return beach;
  const dressed = wardrobeLine(r, lang);
  if (dressed) return dressed;
  const worked = workedLine(r, lang);
  if (worked) return worked;
  const poured = pouredLine(r, lang);
  if (poured) return poured;
  const eaten = eatenOf(r);
  if (eaten) return ATE[lang][r.status === "running" ? "now" : "done"].replace("{item}", lang === "tr" ? eaten.tr : eaten.en_a);
  const [head, tail] = r.name.split(".");
  const meal = mealLine(r, lang);
  if (meal) return meal;
  const variant = tail ?? variantOf(r.input);
  const table = r.status === "running" ? LIFE_NOW : LIFE_LINES;
  const seat = r.item ? (house.items.find((i) => i.item === r.item || i.id === r.item)?.item ?? null) : null;
  const found = lineOf(table, head, variant) ?? lineOf(LIFE_LINES, head, variant) ?? lineOf(table, head, seat) ?? lineOf(LIFE_LINES, head, seat) ?? table[head] ?? LIFE_LINES[head];
  return found ? found[lang] : (LIFE_LINES[r.name]?.[lang] ?? fill(OTHER, lang, null));
}

function lowerFirst(text: string, lang: Lang): string {
  if (text.length > 1 && text[1] !== text[1].toLocaleLowerCase(lang === "tr" ? "tr-TR" : "en-GB")) return text;
  return text.charAt(0).toLocaleLowerCase(lang === "tr" ? "tr-TR" : "en-GB") + text.slice(1);
}

const BOOK_LINE: Record<Lang, { title: string; point: string }> = {
  tr: { title: "{line}: “{t}”", point: "{line}: “{t}” · %{p}" },
  en: { title: "{line}: “{t}”", point: "{line}: “{t}” · {p}%" },
};

export type BookShown = { title: string; point: number | null };

function bookIn(text: string | null | undefined, lang: Lang): BookShown | null {
  const v = parse(text ?? null);
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const b = (v as Record<string, unknown>).book;
  if (!b || typeof b !== "object" || Array.isArray(b)) return null;
  const o = b as Record<string, unknown>;
  const title = lang === "en" && typeof o.title_en === "string" ? o.title_en : o.title;
  if (typeof title !== "string" || !title.trim()) return null;
  return { title: shorten(title), point: typeof o.point === "number" ? o.point : null };
}

export function bookOf(r: { input: string | null; result?: string | null }, lang: Lang): BookShown | null {
  return bookIn(r.result, lang) ?? bookIn(r.input, lang);
}

type Shown = { input: string | null; result?: string | null };

function fieldOf(text: string | null | undefined, key: string): string | null {
  const v = parse(text ?? null);
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const x = (v as Record<string, unknown>)[key];
  return typeof x === "string" && x ? x : null;
}

const EPISODE: Record<Lang, { full: string; flat: string }> = {
  tr: { full: "{t} · {s}. sezon {e}. bölüm", flat: "{t} · {e}. bölüm" },
  en: { full: "{t} · season {s}, episode {e}", flat: "{t} · episode {e}" },
};

function watchIn(text: string | null | undefined, lang: Lang): string | null {
  const v = parse(text ?? null);
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const w = (v as Record<string, unknown>).watch;
  if (!w || typeof w !== "object" || Array.isArray(w)) return null;
  const o = w as Record<string, unknown>;
  const title = lang === "en" && typeof o.title_en === "string" ? o.title_en : o.title;
  if (typeof title !== "string" || !title.trim()) return null;
  if (typeof o.episode !== "number") return title;
  const E = EPISODE[lang];
  return (typeof o.season === "number" ? E.full.replace("{s}", String(o.season)) : E.flat).replace("{t}", title).replace("{e}", String(o.episode));
}

const watched = (r: Shown, lang: Lang) => watchIn(r.result, lang) ?? watchIn(r.input, lang);

const SHOWN: Record<string, (r: Shown, lang: Lang) => string | null> = {
  film: watched,
  series: watched,
  documentary: watched,
  [PLAYER.activity]: (r) => trackById(fieldOf(r.input, PLAYER.trackKey) ?? fieldOf(r.result, PLAYER.trackKey))?.title ?? null,
  tv: (r, lang) => {
    const c = channel(fieldOf(r.result, "channel") ?? fieldOf(r.input, "channel") ?? "");
    const p = program(c, fieldOf(r.result, "program") ?? "");
    return p?.name[lang] ?? c?.name[lang] ?? null;
  },
};

function shownOf(r: Pick<ActivityRecord, "name"> & Shown, lang: Lang): string | null {
  const read = SHOWN[r.name.split(".")[0]];
  const x = read ? read(r, lang) : null;
  return x ? shorten(x) : null;
}

export function robotOf(r: { actor: string; input: string | null; robot_title?: string | null }, lang: Lang): string | null {
  if (r.actor !== "robot") return null;
  const title = r.robot_title?.trim();
  if (title) return title;
  const v = parse(r.input);
  const bay = v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>).bay : null;
  return typeof bay === "number" ? ROBOT_BAY[lang].replace("{n}", String(bay + 1)) : null;
}

const PERSON_LINES: Record<string, Line> = {
  shell_stop: { tr: ["Bir komutu durdurdun", "Bir komutu durdurdun"], en: ["You stopped a command", "You stopped a command"] },
  agent_stop: { tr: ["Bir robotu durdurdun", "Bir robotu durdurdun"], en: ["You stopped a robot", "You stopped a robot"] },
  agent_message: { tr: ["Bir robota not gönderdin: “{x}”", "Bir robota not gönderdin"], en: ["You sent a robot a note: “{x}”", "You sent a robot a note"], keys: ["message"] },
  task_update: { tr: ["Bir görevi güncelledin: “{x}”", "Bir görevi güncelledin"], en: ["You updated a task: “{x}”", "You updated a task"], keys: ["title"] },
  rewind: { tr: ["Sohbeti geri sardın", "Sohbeti geri sardın"], en: ["You rewound the chat", "You rewound the chat"] },
  artifact_save: { tr: ["Bir belgeyi düzenledin", "Bir belgeyi düzenledin"], en: ["You edited a document", "You edited a document"] },
  artifact_cell: { tr: ["Bir tabloda bir hücreyi değiştirdin", "Bir tabloda bir hücreyi değiştirdin"], en: ["You changed a cell in a sheet", "You changed a cell in a sheet"] },
  artifact_delete: { tr: ["Bir belgeyi sildin", "Bir belgeyi sildin"], en: ["You deleted a document", "You deleted a document"] },
  artifact_restore: { tr: ["Bir belgenin eski bir sürümünü geri yükledin", "Bir belgenin eski bir sürümünü geri yükledin"], en: ["You restored an earlier version of a document", "You restored an earlier version of a document"] },
  made_forget: { tr: ["Kitaplıktaki listeden bir şeyi kaldırdın", "Kitaplıktaki listeden bir şeyi kaldırdın"], en: ["You removed something from the library list", "You removed something from the library list"] },
};

const PERSON_GAME: Record<string, Line> = {
  start: { tr: ["{x} oyununu başlattın", "Bir oyun başlattın"], en: ["You started a game of {x}", "You started a game"] },
  move: { tr: ["{x} oyununda sıranı oynadın", "Oyunda sıranı oynadın"], en: ["You took your turn in {x}", "You took your turn in the game"] },
  discard: { tr: ["{x} oyununu kapattın", "Oyunu kapattın"], en: ["You closed the {x} game", "You closed the game"] },
  roll: { tr: ["Zarları attın", "Zarları attın"], en: ["You rolled the dice", "You rolled the dice"] },
  undo: { tr: ["Son hamleni geri aldın", "Son hamleni geri aldın"], en: ["You took back your last move", "You took back your last move"] },
  confirm: { tr: ["Hamleni bitirdin", "Hamleni bitirdin"], en: ["You finished your move", "You finished your move"] },
  ask: { tr: ["Engramdan sırasını yeniden istedin", "Engramdan sırasını yeniden istedin"], en: ["You asked the engram for its turn again", "You asked the engram for its turn again"] },
  pause: { tr: ["{x} oyununu duraklattın", "Oyunu duraklattın"], en: ["You paused the {x} game", "You paused the game"] },
  resume: { tr: ["{x} oyununa devam ettin", "Oyuna devam ettin"], en: ["You resumed the {x} game", "You resumed the game"] },
  resign: { tr: ["{x} oyununda pes ettin", "Oyunda pes ettin"], en: ["You resigned the {x} game", "You resigned the game"] },
  draw: { tr: ["Beraberlik önerdin", "Beraberlik önerdin"], en: ["You offered a draw", "You offered a draw"] },
  "draw-accept": { tr: ["Beraberliği kabul ettin", "Beraberliği kabul ettin"], en: ["You accepted the draw", "You accepted the draw"] },
  "draw-decline": { tr: ["Beraberliği reddettin", "Beraberliği reddettin"], en: ["You turned down the draw", "You turned down the draw"] },
  offer_accept: { tr: ["Engramın {x} davetini kabul ettin", "Engramın oyun davetini kabul ettin"], en: ["You accepted the engram's invitation to {x}", "You accepted the engram's invitation to a game"] },
  offer_decline: { tr: ["Engramın {x} davetini geri çevirdin", "Engramın oyun davetini geri çevirdin"], en: ["You turned down the engram's invitation to {x}", "You turned down the engram's invitation to a game"] },
};

const PERSON_OTHER: Name = { tr: "Panelden bir şey yaptın", en: "You did something in the panel" };

export const PERSON_ACTIONS = { lines: Object.keys(PERSON_LINES), game: Object.keys(PERSON_GAME) };

function personLine(r: Pick<ActivityRecord, "name" | "input">, lang: Lang): string {
  const line = PERSON_LINES[r.name];
  if (line) return fill(line, lang, line.keys ? argOf(r.input, line.keys) : null);
  if (r.name !== "game") return PERSON_OTHER[lang];
  const v = parse(r.input);
  const o = v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  const said = PERSON_GAME[String(o.action ?? "")];
  if (!said) return PERSON_OTHER[lang];
  const kind = typeof o.game === "string" ? GAME_WORDS[lang].kind[o.game as GameKind] : undefined;
  const g = kind && lang === "en" ? kind.toLocaleLowerCase("en-GB") : (kind ?? null);
  const text = fill(said, lang, g);
  return text.charAt(0).toLocaleUpperCase(lang === "tr" ? "tr-TR" : "en-GB") + text.slice(1);
}

export function storyOf(r: Pick<ActivityRecord, "kind" | "name" | "input" | "actor"> & { status?: string; result?: string | null; item?: string | null; robot_title?: string | null }, lang: Lang): string {
  if (r.actor === "person") return personLine(r, lang);
  const robot = robotOf(r, lang);
  const handed = r.actor === "robot" && r.kind === "chore" ? handedLine(r, lang, robot ?? UNNAMED[lang]) : null;
  if (handed) return handed;
  const isTool = r.kind === "tool" && !LIFE_LINES[r.name];
  const base = isTool ? toolLine(r, lang) : lifeLine(r, lang);
  const book = isTool ? null : bookOf(r, lang);
  const shown = isTool || book ? null : shownOf(r, lang);
  const titled = shown ? BOOK_LINE[lang].title.replace("{line}", base).replace("{t}", shown) : base;
  const line = book ? (book.point === null ? BOOK_LINE[lang].title : BOOK_LINE[lang].point).replace("{line}", base).replace("{t}", book.title).replace("{p}", String(book.point)) : titled;
  return r.actor === "robot" ? `${robot ? `“${robot}”` : ROBOT[lang]} ${lowerFirst(line, lang)}` : line;
}

export type Effect = { need: Name | null; gained: number | null; none: boolean };

export function effectOf(r: Pick<ActivityRecord, "kind" | "result">): Effect | null {
  if (r.kind === "tool") return null;
  const v = parse(r.result);
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const affects = typeof o.affects === "string" ? o.affects : null;
  if (!affects) return null;
  const gained = typeof o.gained === "number" ? o.gained : null;
  return { need: NEEDS[affects] ?? null, gained, none: affects === "none" };
}

export type Day<T> = { key: string; at: number; items: T[] };

export function byDay<T extends { started_at: number }>(rows: T[]): Day<T>[] {
  const out: Day<T>[] = [];
  for (const r of rows) {
    const d = new Date(r.started_at);
    const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    const last = out[out.length - 1];
    if (last && last.key === key) last.items.push(r);
    else out.push({ key, at: r.started_at, items: [r] });
  }
  return out;
}

export function dayLabel(at: number, now: number, lang: Lang): string {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const day = 86_400_000;
  if (at >= start.getTime() && at < start.getTime() + day) return say("today", lang);
  if (at >= start.getTime() - day && at < start.getTime()) return say("yesterday", lang);
  const d = new Date(at);
  const sameYear = d.getFullYear() === start.getFullYear();
  return d.toLocaleDateString(lang === "tr" ? "tr-TR" : "en-GB", sameYear ? { weekday: "long", day: "numeric", month: "long" } : { day: "numeric", month: "long", year: "numeric" });
}

export function timeOf(ms: number, lang: Lang, seconds = false): string {
  return new Date(ms).toLocaleTimeString(lang === "tr" ? "tr-TR" : "en-GB", seconds ? { hour: "2-digit", minute: "2-digit", second: "2-digit" } : { hour: "2-digit", minute: "2-digit" });
}

export const TOLD_KINDS: ReadonlySet<string> = new Set(Object.keys(LIFE_LINES));
