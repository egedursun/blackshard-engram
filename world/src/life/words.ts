export type Lang = "tr" | "en";

export function pickLang(search: string, navigatorLang: string | undefined): Lang {
  const asked = new URLSearchParams(search).get("lang");
  if (asked === "tr" || asked === "en") return asked;
  return (navigatorLang ?? "tr").toLowerCase().startsWith("en") ? "en" : "tr";
}

type Pair = { tr: string; en: string };

const pairs = {
  activityTitle: { tr: "Aktivite kaydı", en: "Activity log" },
  activityBody: { tr: "Ajanın kullandığı araçlar, karşıladığı ihtiyaçlar ve oyalanmaları.", en: "The tools your agent used, the needs it met and its pastimes." },
  none: { tr: "Henüz kayıt yok", en: "Nothing logged yet" },
  records: { tr: "kayıt", en: "records" },
  noneBody: { tr: "Ajan bir araç kullandığında ya da bir ihtiyacını karşıladığında burada görünür.", en: "When the agent uses a tool or meets a need, it shows up here." },
  noMatch: { tr: "Bu filtrelerle kayıt yok", en: "No records match these filters" },
  pickTitle: { tr: "Bir kayıt seçin", en: "Pick a record" },
  listFailed: { tr: "Kayıt yüklenemedi", en: "Couldn't load the log" },
  shortened: { tr: "Kayıt kısaltılmış; tamamı burada.", en: "The list shortens it; the whole text is here." },
  settingsTitle: { tr: "Ayarlar", en: "Settings" },
  close: { tr: "Kapat", en: "Close" },
  search: { tr: "Ad, girdi ya da sonuçta ara", en: "Search names, inputs and results" },
  all: { tr: "Hepsi", en: "All" },
  kind: { tr: "Tür", en: "Kind" },
  actor: { tr: "Kim", en: "Who" },
  source: { tr: "Kaynak", en: "Source" },
  status: { tr: "Durum", en: "Status" },
  forced: { tr: "Zorunlu", en: "Forced" },
  forcedYes: { tr: "Yalnızca zorunlu", en: "Forced only" },
  forcedNo: { tr: "Zorunlu olmayan", en: "Not forced" },
  sort: { tr: "Sıra", en: "Order" },
  from: { tr: "Başlangıç", en: "From" },
  to: { tr: "Bitiş", en: "To" },
  idleShow: { tr: "Motorun oyalanmaları", en: "Engine pastimes" },
  idleHidden: { tr: "gizli", en: "hidden" },
  idleBack: { tr: "Kayda dön", en: "Back to the log" },
  prev: { tr: "Önceki", en: "Previous" },
  next: { tr: "Sonraki", en: "Next" },
  empty: { tr: "Bu filtrelerle kayıt yok.", en: "No records with these filters." },
  loading: { tr: "Yükleniyor…", en: "Loading…" },
  input: { tr: "Girdi", en: "Input" },
  result: { tr: "Sonuç", en: "Result" },
  started: { tr: "Başladı", en: "Started" },
  ended: { tr: "Bitti", en: "Ended" },
  took: { tr: "Süre", en: "Took" },
  item: { tr: "Eşya", en: "Item" },
  job: { tr: "İş", en: "Job" },
  pick: { tr: "Girdi ve sonucun tamamı için bir kayda tıklayın.", en: "Click a record to see its whole input and result." },
  noResult: { tr: "Sonuç yok", en: "No result" },
  remove: { tr: "Kaydı sil", en: "Delete the log" },
  removeAsk: {
    tr: "Aktivite kaydının tamamı silinsin mi? Silme kalıcıdır ve BlackShard'daki hafızayı etkilemez.",
    en: "Delete the whole activity log? Deleting is permanent and does not touch the memory in BlackShard.",
  },
  removed: { tr: "kayıt silindi", en: "records deleted" },
  signedOut: { tr: "Oturum açık değil. Önce bağlantıyı seçip anahtarınızla girin.", en: "You are not signed in. Pick the connection and sign in with your key first." },
  failed: { tr: "Sunucuya ulaşılamadı.", en: "The server could not be reached." },
  life: { tr: "Yaşam", en: "Life" },
  need: { tr: "İhtiyaç", en: "Need" },
  needs: { tr: "İhtiyaçlar", en: "Needs" },
  value: { tr: "Değer", en: "Value" },
  fall: { tr: "100'den 0'a (dk)", en: "100 to 0 (min)" },
  live: { tr: "Evren açık, değerler iniyor.", en: "The world is open, the values are falling." },
  frozen: { tr: "Evren kapalı, değerler donmuş.", en: "The world is closed, the values are frozen." },
  needsNote: { tr: "Değerler yalnızca burada görünür, evrende gösterilmez.", en: "The values only show here, never in the world." },
  threshold: { tr: "Zorunluluk sınırı", en: "Forced below" },
  thresholdHint: { tr: "Bu değerin altına inen ihtiyaç sormadan karşılanır. 0 kapalı.", en: "A need that falls below this is met without asking. 0 turns it off." },
  leisure: { tr: "Oyalanma", en: "Pastimes" },
  leisureHint: { tr: "İş ve aktivite yokken motor kendi seçtiği oyalanmayı başlatır.", en: "With no job and no activity the engine starts a pastime of its own." },
  gap: { tr: "İki oyalanma arası (dk)", en: "Between pastimes (min)" },
  on: { tr: "Açık", en: "On" },
  save: { tr: "Kaydet", en: "Save" },
  saved: { tr: "Kaydedildi.", en: "Saved." },
  range: { tr: "İzin verilen aralık", en: "Allowed range" },
  minutes: { tr: "dk", en: "min" },
  hours: { tr: "sa", en: "h" },
  days: { tr: "gün", en: "d" },
  seconds: { tr: "sn", en: "s" },
  running: { tr: "sürüyor", en: "running" },
} satisfies Record<string, Pair>;

export type Word = keyof typeof pairs;

export function say(word: Word, lang: Lang): string {
  return pairs[word][lang];
}

const choices: Record<string, Record<string, Pair>> = {
  kind: {
    tool: { tr: "Araç", en: "Tool" },
    life: { tr: "İhtiyaç", en: "Need" },
    leisure: { tr: "Oyalanma", en: "Pastime" },
  },
  actor: {
    agent: { tr: "Ajan", en: "Agent" },
    robot: { tr: "Robot", en: "Robot" },
  },
  source: {
    chat: { tr: "Sohbet", en: "Chat" },
    robot_report: { tr: "Robot raporu", en: "Robot report" },
    app_chat: { tr: "BlackShard sohbeti", en: "BlackShard chat" },
    trigger: { tr: "Tetikleyici", en: "Trigger" },
    wake: { tr: "Uyanma", en: "Wake-up" },
    helper: { tr: "Robot işi", en: "Robot job" },
    self: { tr: "Kendiliğinden", en: "On its own" },
  },
  status: {
    running: { tr: "Sürüyor", en: "Running" },
    done: { tr: "Bitti", en: "Done" },
    cut: { tr: "Kesildi", en: "Cut" },
    error: { tr: "Hata", en: "Error" },
    denied: { tr: "Reddedildi", en: "Denied" },
    cancelled: { tr: "İptal", en: "Cancelled" },
  },
  sort: {
    newest: { tr: "En yeni", en: "Newest" },
    oldest: { tr: "En eski", en: "Oldest" },
    longest: { tr: "En uzun", en: "Longest" },
    shortest: { tr: "En kısa", en: "Shortest" },
    relevance: { tr: "En ilgili", en: "Most relevant" },
  },
  need: {
    hunger: { tr: "Açlık", en: "Hunger" },
    thirst: { tr: "Susuzluk", en: "Thirst" },
    sleep: { tr: "Uyku", en: "Sleep" },
    hygiene: { tr: "Temizlik", en: "Hygiene" },
    oral: { tr: "Ağız temizliği", en: "Oral hygiene" },
    toilet: { tr: "Tuvalet", en: "Toilet" },
    movement: { tr: "Hareket", en: "Movement" },
  },
};

export type Choice = "kind" | "actor" | "source" | "status" | "sort" | "need";

export function options(group: Choice): string[] {
  return Object.keys(choices[group]);
}

export function label(group: Choice, key: string, lang: Lang): string {
  return choices[group][key]?.[lang] ?? key;
}
