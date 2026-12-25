import { COLD, CORNER_WINES, HOT } from "./items/beverages";
import { drink as barDrink } from "./items/drinks";
import { SERVED } from "./items/meals";
import { SNACKS } from "./items/snacks";

export type Name = { tr: string; en: string };
export type NameLang = "tr" | "en";

function upper(text: string, lang: NameLang): string {
  return text.charAt(0).toLocaleUpperCase(lang === "tr" ? "tr-TR" : "en-GB") + text.slice(1);
}

export function variantNames(kind: string, head: Name, list: readonly { id: string; tr: string; en: string }[]): Record<string, Name> {
  return Object.fromEntries(list.map((v) => [`${kind}.${v.id}`, { tr: `${head.tr} · ${upper(v.tr, "tr")}`, en: `${head.en} · ${upper(v.en, "en")}` }]));
}

export const ITEMS: Record<string, Name> = {
  aquarium: { tr: "Akvaryum", en: "Aquarium" },
  armchair: { tr: "Tekli koltuk", en: "Armchair" },
  bed: { tr: "Yatak", en: "Bed" },
  bench: { tr: "Koridor bankı", en: "Corridor bench" },
  bookshelf: { tr: "Kitaplık", en: "Bookshelf" },
  chess_table: { tr: "Satranç masası", en: "Chess table" },
  coffee_machine: { tr: "Kahve makinesi", en: "Coffee machine" },
  coffee_table: { tr: "Sehpa", en: "Coffee table" },
  console: { tr: "Konsol", en: "Console table" },
  cryo_pod: { tr: "Kriyo kapsülü", en: "Cryo pod" },
  dining_table: { tr: "Yemek masası", en: "Dining table" },
  dna_helix: { tr: "DNA sarmalı", en: "DNA helix" },
  drawing_table: { tr: "Eğimli çizim masası", en: "Drafting table" },
  editing_desk: { tr: "Kurgu masası", en: "Editing desk" },
  fridge: { tr: "Buzdolabı", en: "Fridge" },
  gallery: { tr: "Tablo galerisi", en: "Picture gallery" },
  garden_bench: { tr: "İç bahçe bankı", en: "Garden bench" },
  glass_wall: { tr: "Cam duvar", en: "Glass wall" },
  hacker_station: { tr: "Hacker istasyonu", en: "Hacker station" },
  hanging_chair: { tr: "Asılı koltuk", en: "Hanging chair" },
  hologram: { tr: "Hologram kaidesi", en: "Hologram pedestal" },
  jump_rope: { tr: "İp atlama alanı", en: "Jump rope area" },
  kanban: { tr: "Kanban panosu", en: "Kanban board" },
  kitchen_island: { tr: "Mutfak adası", en: "Kitchen island" },
  light_table: { tr: "Işıklı masa", en: "Light table" },
  magnet_board: { tr: "Mıknatıslı pano", en: "Magnetic board" },
  mail_tube: { tr: "Posta borusu", en: "Mail tube" },
  microfilm: { tr: "Mikrofilm okuyucu", en: "Microfilm reader" },
  mirror: { tr: "Boy aynası", en: "Full-length mirror" },
  music_player: { tr: "Müzik çalar", en: "Music player" },
  obsidian_table: { tr: "Obsidyen sekizgen masa", en: "Obsidian octagonal table" },
  orb_bench: { tr: "Anı küresi tezgâhı", en: "Memory orb bench" },
  orb_cabinet: { tr: "Anı küresi dolabı", en: "Memory orb cabinet" },
  pantry: { tr: "Kiler dolabı", en: "Pantry" },
  planet_model: { tr: "Gezegen maketi", en: "Planet model" },
  plant_wall: { tr: "Bitki duvarı", en: "Plant wall" },
  planter: { tr: "Saksılık", en: "Planter" },
  ashtray_stand: { tr: "Ayaklı kül tablası", en: "Standing ashtray" },
  cigar_chair: { tr: "Puro koltuğu", en: "Cigar armchair" },
  samovar: { tr: "Semaver", en: "Samovar" },
  sand_stove: { tr: "Kum ocağı", en: "Hot-sand stove" },
  ice_cream_counter: { tr: "Dondurma tezgahı", en: "Gelato counter" },
  plasma_core: { tr: "Plazma çekirdeği", en: "Plasma core" },
  pull_up_bar: { tr: "Barfiks barı", en: "Pull-up bar" },
  punch_bag: { tr: "Kum torbası", en: "Punching bag" },
  robot_bay: { tr: "Robot yuvası", en: "Robot bay" },
  robot_station: { tr: "Robot istasyonu", en: "Robot station" },
  scan_cabin: { tr: "Tarama kabini", en: "Scan cabin" },
  sculpture: { tr: "Heykel", en: "Sculpture" },
  showcase: { tr: "Vitrin", en: "Showcase" },
  shower: { tr: "Işık ve buhar kabini", en: "Light and steam cabin" },
  sofa: { tr: "Köşe koltuk", en: "Corner sofa" },
  switch_panel: { tr: "Zamanlayıcı şalter panosu", en: "Timer switch panel" },
  swivel_chair: { tr: "Döner koltuk", en: "Swivel chair" },
  synthesizer: { tr: "Synthesizer ve mikrofon", en: "Synthesizer and microphone" },
  synthesizer_food: { tr: "Yemek sentezleyici", en: "Food synthesizer" },
  telescope: { tr: "Teleskop", en: "Telescope" },
  toilet: { tr: "Tuvalet kabini", en: "Toilet cabin" },
  treadmill: { tr: "Koşu bandı", en: "Treadmill" },
  tv: { tr: "Televizyon", en: "Television" },
  typewriter: { tr: "Daktilo", en: "Typewriter" },
  wardrobe: { tr: "Gardırop", en: "Wardrobe" },
  washbasin: { tr: "Aynalı lavabo", en: "Mirrored washbasin" },
  washing_machine: { tr: "Çamaşır makinesi", en: "Washing machine" },
  water_wall: { tr: "Su duvarı", en: "Water wall" },
  weight_bench: { tr: "Ağırlık sehpası", en: "Weight bench" },
  whiteboard: { tr: "Beyaz tahta", en: "Whiteboard" },
  window_seat: { tr: "Seyir koltuğu", en: "Window seat" },
  wine_corner: { tr: "Şarap köşesi", en: "Wine corner" },
  in_place: { tr: "Olduğu yer", en: "Where it stands" },
  phone: { tr: "Cep telefonu", en: "Phone" },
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
  "sit_brief.bench": { tr: "Kısa oturma · Koridor bankı", en: "Brief sit · Bench" },
  "sit_brief.sofa": { tr: "Kısa oturma · Köşe koltuk", en: "Brief sit · Sofa" },
  "sit_brief.window_seat": { tr: "Kısa oturma · Pencere koltuğu", en: "Brief sit · Window seat" },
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
  cryo_in: { tr: "Kriyo kapsülüne giriş", en: "Into the cryo pod" },
  cryo_out: { tr: "Kriyo kapsülünden çıkış", en: "Out of the cryo pod" },
  coffee: { tr: "Kahve", en: "Coffee" },
  snack: { tr: "Atıştırma", en: "Snack" },
  fruit: { tr: "Meyve", en: "Fruit" },
  lounge: { tr: "Koltukta dinlenme", en: "Lounging" },
  spin: { tr: "Döner koltukta dönme", en: "Spinning" },
  puzzle: { tr: "Küp bulmaca", en: "Cube puzzle" },
  music: { tr: "Müzik ve dans", en: "Music and dance" },
  stargaze: { tr: "Uzayı izleme", en: "Stargazing" },
  plants: { tr: "Bitki bakımı", en: "Plant care" },
  handheld: { tr: "El konsolu", en: "Handheld game" },
  read: { tr: "Kitap okuma", en: "Reading" },
  wine: { tr: "Şarap", en: "Wine" },
  wardrobe: { tr: "Gardırop", en: "Wardrobe" },
  mirror: { tr: "Ayna", en: "Mirror" },
  aquarium: { tr: "Akvaryum", en: "Aquarium" },
  swing: { tr: "Asılı koltukta sallanma", en: "Swinging" },
  telescope: { tr: "Teleskop", en: "Telescope" },
  laundry: { tr: "Çamaşır izleme", en: "Watching the laundry" },
  chess: { tr: "Satranç", en: "Chess" },
  planet: { tr: "Gezegen maketi", en: "Planet model" },
  gallery: { tr: "Tablo galerisi", en: "Picture gallery" },
  garden: { tr: "İç bahçe", en: "Garden" },
  water_wall: { tr: "Su duvarı", en: "Water wall" },
  showcase: { tr: "Vitrin", en: "Showcase" },
  sculpture: { tr: "Heykel", en: "Sculpture" },
  window_seat: { tr: "Seyir koltuğu", en: "Window seat" },
  bench: { tr: "Bankta mola", en: "Bench break" },
  console: { tr: "Konsol", en: "Console table" },
  planter: { tr: "Saksılık sulama", en: "Watering the planter" },
  nap: { tr: "Kestirme", en: "Nap" },
  "read.bed": { tr: "Kitap okuma · Yatak", en: "Reading · Bed" },
  "nap.sofa": { tr: "Kestirme · Köşe koltuk", en: "Nap · Sofa" },
  "nap.armchair": { tr: "Kestirme · Tekli koltuk", en: "Nap · Armchair" },
  "nap.swivel_chair": { tr: "Kestirme · Döner koltuk", en: "Nap · Swivel chair" },
  "nap.hanging_chair": { tr: "Kestirme · Asılı koltuk", en: "Nap · Hanging chair" },
  "nap.window_seat": { tr: "Kestirme · Seyir koltuğu", en: "Nap · Window seat" },
  tv: { tr: "Televizyon izleme", en: "Watching TV" },
  cigarette: { tr: "Sigara", en: "Cigarette" },
  cigar: { tr: "Puro", en: "Cigar" },
  tea: { tr: "Çay", en: "Tea" },
  turkish_coffee: { tr: "Türk kahvesi", en: "Turkish coffee" },
  ice_cream: { tr: "Dondurma", en: "Ice cream" },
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
};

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

export const WORLD_TOOLS = ["live", "activity", "chat_history", "wake_settings"];

export function worldTool(id: string): string | null {
  const bare = id.slice(id.lastIndexOf("__") + (id.includes("__") ? 2 : 0));
  return WORLD_TOOLS.includes(bare) ? bare : null;
}

export function toolName(id: string): Name | null {
  return TOOLS[baseId(id)] ?? TOOLS[worldTool(id) ?? ""] ?? null;
}

export function activityName(id: string, variant?: string | null): Name | null {
  if (variant && ACTIVITIES[`${id}.${variant}`]) return ACTIVITIES[`${id}.${variant}`];
  return ACTIVITIES[id] ?? null;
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
