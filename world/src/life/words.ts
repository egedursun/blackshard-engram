import { NEEDS } from "../names";

export type Lang = "tr" | "en";

export function pickLang(search: string, navigatorLang: string | undefined): Lang {
  const asked = new URLSearchParams(search).get("lang");
  if (asked === "tr" || asked === "en") return asked;
  return (navigatorLang ?? "tr").toLowerCase().startsWith("en") ? "en" : "tr";
}

type Pair = { tr: string; en: string };

const pairs = {
  activityTitle: { tr: "Etkinlik kaydı", en: "Activity log" },
  activityBody: { tr: "Engramının kullandığı araçlar, karşıladığı ihtiyaçlar ve oyalanmaları.", en: "The tools your engram used, the needs it met and its pastimes." },
  none: { tr: "Henüz kayıt yok", en: "Nothing logged yet" },
  records: { tr: "kayıt", en: "records" },
  noneBody: { tr: "Engramın bir araç kullandığında ya da bir ihtiyacını karşıladığında burada görünür.", en: "When your engram uses a tool or meets a need, it shows up here." },
  noMatch: { tr: "Bu filtrelerle kayıt yok", en: "No records match these filters" },
  pickTitle: { tr: "Bir kayıt seç", en: "Pick a record" },
  listFailed: { tr: "Kayıt yüklenemedi", en: "Couldn't load the log" },
  shortened: { tr: "Kayıt kısaltılmış; tamamı burada.", en: "The list shortens it; the whole text is here." },
  settingsTitle: { tr: "Ayarlar", en: "Settings" },
  close: { tr: "Kapat", en: "Close" },
  search: { tr: "Ad, girdi ya da sonuçta ara", en: "Search names, inputs and results" },
  all: { tr: "Hepsi", en: "All" },
  kind: { tr: "Tür", en: "Kind" },
  name: { tr: "Ne yaptı", en: "What it did" },
  actor: { tr: "Kim", en: "Who" },
  source: { tr: "Kaynak", en: "Source" },
  status: { tr: "Durum", en: "Status" },
  forced: { tr: "Zorunlu", en: "Forced" },
  forcedYes: { tr: "Yalnızca zorunlu", en: "Forced only" },
  forcedNo: { tr: "Zorunlu olmayan", en: "Not forced" },
  sort: { tr: "Sıra", en: "Order" },
  from: { tr: "Başlangıç", en: "From" },
  to: { tr: "Bitiş", en: "To" },
  idleShow: { tr: "Kendiliğinden oyalanmalar", en: "Pastimes it chose itself" },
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
  pick: { tr: "Girdinin ve sonucun tamamını görmek için bir kayda tıkla ya da ↑ ↓ ile seç.", en: "Click a record, or move with ↑ ↓, to see its whole input and result." },
  more: { tr: "Diğer işlemler", en: "More actions" },
  removed2: { tr: "Etkinlik kaydı silindi", en: "Activity log deleted" },
  resize: { tr: "Liste genişliği", en: "List width" },
  noResult: { tr: "Sonuç yok", en: "No result" },
  noInput: { tr: "Girdi yok", en: "No input" },
  when: { tr: "Zaman aralığı", en: "Time range" },
  lastHour: { tr: "Son 1 saat", en: "Last hour" },
  today: { tr: "Bugün", en: "Today" },
  yesterday: { tr: "Dün", en: "Yesterday" },
  last7: { tr: "Son 7 gün", en: "Last 7 days" },
  raw: { tr: "Ham veri", en: "Raw data" },
  remove: { tr: "Kaydı sil", en: "Delete the log" },
  removeAsk: {
    tr: "Etkinlik kaydının tamamı silinsin mi? Silme kalıcıdır ve BlackShard'daki hafızayı etkilemez.",
    en: "Delete the whole activity log? Deleting is permanent and does not touch the memory in BlackShard.",
  },
  removed: { tr: "kayıt silindi", en: "records deleted" },
  signedOut: { tr: "Oturum açık değil. Bağlantıyı seçip anahtarınla gir.", en: "You are not signed in. Pick the connection and sign in with your key." },
  failed: { tr: "Evren sunucusuna ulaşılamadı. Uygulamanın açık olduğuna bak, sonra yeniden dene.", en: "The World server could not be reached. Check that the app is running, then try again." },
  recordFailed: { tr: "Kayıt açılamadı", en: "Couldn't open the record" },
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
  leisureHint: { tr: "İş ve etkinlik yokken motor kendi seçtiği oyalanmayı başlatır.", en: "With no job and no activity the engine starts a pastime of its own." },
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
  where: { tr: "Nerede", en: "Where" },
  whenTitle: { tr: "Ne zaman", en: "When" },
  how: { tr: "Kimden", en: "Started by" },
  effect: { tr: "Etkisi", en: "Effect" },
  effectNeed: { tr: "{need} ihtiyacını karşıladı", en: "Met its {need} need" },
  effectGained: { tr: "+{n} puan", en: "+{n} points" },
  effectNone: { tr: "Hiçbir ihtiyacı etkilemez, yalnızca keyif için.", en: "It touches no need; it's just for pleasure." },
  effectChore: { tr: "Hiçbir ihtiyacı etkilemez; yapılınca bekleyen ev işlerinden düşer.", en: "It touches no need; once done it comes off the chores waiting." },
  effectCut: { tr: "Yarıda kesildi, ihtiyaç değişmedi.", en: "Cut short; the need didn't change." },
  inPlace: { tr: "Olduğu yerde", en: "Where it stood" },
  sinceStart: { tr: "{n} önce başladı", en: "Started {n} ago" },
  hits: { tr: "{n} sonuç", en: "{n} results" },
  showAll: { tr: "Tümünü göster ({n})", en: "Show all ({n})" },
  showFewer: { tr: "Daha az göster", en: "Show fewer" },
  byRobot: { tr: "Robot", en: "Robot" },
  askedBy: { tr: "Engram istedi", en: "Asked by the engram" },
  aRobot: { tr: "Bir robot", en: "A robot" },
  dayCount: { tr: "{n} kayıt", en: "{n} records" },
  dayOne: { tr: "1 kayıt", en: "1 record" },
  overview: { tr: "Bu listede", en: "In this list" },
  nothingBody: { tr: "Aramayı ya da filtreleri değiştirmeyi dene; kendiliğinden oyalanmalar ayrı bir düğmeyle gelir.", en: "Try another search or other filters; the pastimes it chose itself have their own switch." },
  statTools: { tr: "Araç kullanımı", en: "Tool uses" },
  statLife: { tr: "Karşılanan ihtiyaç", en: "Needs met" },
  statLeisure: { tr: "Oyalanma", en: "Pastimes" },
  statChores: { tr: "Ev işi", en: "Chores" },
  statRobots: { tr: "Robot işi", en: "Robot work" },
  statTime: { tr: "Toplam süre", en: "Time in total" },
  statFailed: { tr: "{n} hata ya da ret", en: "{n} errors or refusals" },
} satisfies Record<string, Pair>;

export type Word = keyof typeof pairs;

/** The source of a robot row that took a neglected chore over on its own (server `rules::chores::AUTO_SOURCE`). */
export const AUTO_SOURCE = "auto";

export function say(word: Word, lang: Lang): string {
  return pairs[word][lang];
}

const choices: Record<string, Record<string, Pair>> = {
  kind: {
    tool: { tr: "Araç", en: "Tool" },
    life: { tr: "İhtiyaç", en: "Need" },
    leisure: { tr: "Oyalanma", en: "Pastime" },
    chore: { tr: "Ev işi", en: "Chore" },
  },
  actor: {
    agent: { tr: "Engram", en: "Engram" },
    robot: { tr: "Robot", en: "Robot" },
    person: { tr: "Sen", en: "You" },
  },
  source: {
    chat: { tr: "Sohbet", en: "Chat" },
    robot_report: { tr: "Robot raporu", en: "Robot report" },
    engram_reply: { tr: "Collective cevabı", en: "Collective reply" },
    app_chat: { tr: "BlackShard sohbeti", en: "BlackShard chat" },
    trigger: { tr: "Tetikleyici", en: "Trigger" },
    wake: { tr: "Uyanma", en: "Wake-up" },
    blackshard_wake: { tr: "BlackShard uyanması", en: "BlackShard wake-up" },
    game: { tr: "Oyun", en: "Game" },
    helper: { tr: "Robot işi", en: "Robot job" },
    self: { tr: "Kendiliğinden", en: "On its own" },
    auto: { tr: "Robot kendiliğinden devraldı", en: "A robot took it over on its own" },
    panel: { tr: "Panel", en: "Panel" },
  },
  status: {
    running: { tr: "Sürüyor", en: "Running" },
    done: { tr: "Bitti", en: "Done" },
    cut: { tr: "Kesildi", en: "Cut" },
    error: { tr: "Hata", en: "Error" },
    denied: { tr: "Reddedildi", en: "Denied" },
    declined: { tr: "Onaylanmadı", en: "Not approved" },
    cancelled: { tr: "İptal", en: "Cancelled" },
  },
  sort: {
    newest: { tr: "En yeni", en: "Newest" },
    oldest: { tr: "En eski", en: "Oldest" },
    longest: { tr: "En uzun", en: "Longest" },
    shortest: { tr: "En kısa", en: "Shortest" },
    relevance: { tr: "En ilgili", en: "Most relevant" },
  },
  need: NEEDS,
};

export type Choice = "kind" | "actor" | "source" | "status" | "sort" | "need";

export function options(group: Choice): string[] {
  return Object.keys(choices[group]);
}

export function label(group: Choice, key: string, lang: Lang): string {
  return choices[group][key]?.[lang] ?? key;
}
