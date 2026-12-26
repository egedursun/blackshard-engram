export type PoolWords = {
  table: string;
  yourShot: string;
  yourTop: string;
  drawing: string;
  rolling: string;
  lining: string;
  routine: string;
  steps: [string, string, string, string, string];
  spin: string;
  spinCentre: string;
  spinTop: string;
  spinDraw: string;
  spinLeft: string;
  spinRight: string;
  spinPicker: string;
  view3d: string;
  viewTop: string;
  replay: string;
  follow: string;
  you: string;
  solids: string;
  stripes: string;
  open: string;
  potted: string;
  last: string;
  lastYou: string;
  lastThem: string;
  nothing: string;
  hit: string;
  firstNone: string;
  foul: Record<string, string>;
  foulChip: string;
  hand: string;
  handKitchen: string;
  handHelp: string;
  place: string;
  call: string;
  callHelp: string;
  pocket: (n: number) => string;
  called: (n: number) => string;
  strokeNow: string;
  strokeSpeed: string;
  report: (quality: string, power: number, off: number) => string;
  smooth: string;
  jerky: string;
  hard: string;
  crooked: string;
  help: string;
  keys: string;
  log: string;
  breakShot: string;
  rules: string;
  waiting: string;
};

const tr: PoolWords = {
  table: "Bilardo masası",
  yourShot: "Sıra sende · nişan al",
  yourTop: "Sıra sende · üstten",
  drawing: "Geri çekiyorsun",
  rolling: "Toplar yuvarlanıyor",
  lining: "{name} nişan alıyor…",
  routine: "Ön hazırlık",
  steps: ["yürü", "yerleş", "nişan", "prova", "vuruş"],
  spin: "Falso",
  spinCentre: "orta",
  spinTop: "üst",
  spinDraw: "alt",
  spinLeft: "sol",
  spinRight: "sağ",
  spinPicker: "Falso seçici: topun yüzünde istaka ucunun değeceği nokta",
  view3d: "Istakanın arkasından",
  viewTop: "Üstten",
  replay: "Son vuruşu tekrar izle",
  follow: "Takip",
  you: "Sen",
  solids: "Düz (1–7)",
  stripes: "Çizgili (9–15)",
  open: "Masa açık: gruplar ilk kurallı sokuşta belirlenir.",
  potted: "sokulanlar",
  last: "Son vuruş",
  lastYou: "Son vuruş (sen)",
  lastThem: "Son vuruş ({name})",
  nothing: "hiçbir top girmedi",
  hit: "{ball}'e değdi",
  firstNone: "hiçbir topa değmedi",
  foul: {
    scratch: "beyaz cebe girdi",
    no_contact: "beyaz hiçbir topa değmedi",
    wrong_ball: "önce yanlış topa vuruldu",
    no_rail: "temastan sonra hiçbir top banda gitmedi",
  },
  foulChip: "Faul",
  hand: "Faul · elinde top",
  handKitchen: "Elinde top · baş çizgisinin gerisi",
  handHelp: "Beyazı masada boş bir yere sürükle, sonra nişan al. Klavye: ok tuşları beyazı taşır, Enter yerleştirir.",
  place: "Beyazı yerleştir",
  call: "8 için cep söyle",
  callHelp: "Grubunu bitirdin: 8'i sokacağın cebe dokun ya da 1–6 tuşlarına bas.",
  pocket: (n) => `${n}. cep`,
  called: (n) => `Söylenen cep: ${n}`,
  strokeNow: "Vuruş hızı · şimdi it",
  strokeSpeed: "Vuruş hızı",
  report: (q, p, o) => `Vuruş: ${q} · güç %${Math.round(p * 100)} · sapma ${o.toFixed(1).replace(".", ",")}°`,
  smooth: "düzgün",
  jerky: "kesik",
  hard: "sert",
  crooked: "yamuk",
  help: "Yana sürükle: nişan (Shift ile ince). Aşağı çekip it: vuruş; itiş hızın gücü belirler, yamuk ya da kesik itiş sapma ekler. Falso: topun yüzüne dokun ya da W A S D. T: üstten görünüm.",
  keys: "Klavye: ← → nişan, Boşluk basılı tut ve bırak: vuruş, W A S D falso, T görünüm.",
  log: "Vuruş geçmişi",
  breakShot: "açış",
  rules: "Kurallar",
  waiting: "{name} düşünüyor…",
};

const en: PoolWords = {
  table: "Pool table",
  yourShot: "Your shot · aim",
  yourTop: "Your shot · top view",
  drawing: "Drawing back",
  rolling: "Balls rolling",
  lining: "{name} is lining up…",
  routine: "Pre-shot routine",
  steps: ["walk", "settle", "aim", "feather", "stroke"],
  spin: "Spin",
  spinCentre: "centre",
  spinTop: "top",
  spinDraw: "draw",
  spinLeft: "left",
  spinRight: "right",
  spinPicker: "Spin picker: where the cue tip meets the ball",
  view3d: "Behind the cue",
  viewTop: "Top view",
  replay: "Replay the last shot",
  follow: "Follow",
  you: "You",
  solids: "Solids (1–7)",
  stripes: "Stripes (9–15)",
  open: "The table is open: the groups are set by the first legal pot.",
  potted: "potted",
  last: "Last shot",
  lastYou: "Last shot (you)",
  lastThem: "Last shot ({name})",
  nothing: "nothing potted",
  hit: "hit the {ball}",
  firstNone: "hit nothing",
  foul: {
    scratch: "the cue ball went in",
    no_contact: "the cue ball hit nothing",
    wrong_ball: "the wrong ball was hit first",
    no_rail: "no ball reached a cushion after contact",
  },
  foulChip: "Foul",
  hand: "Foul · ball in hand",
  handKitchen: "Ball in hand · behind the head string",
  handHelp: "Drag the cue ball anywhere free on the table, then aim. Keyboard: the arrow keys move it, Enter places it.",
  place: "Place the cue ball",
  call: "Call a pocket for the 8",
  callHelp: "Your group is cleared: tap the pocket for the 8 or press 1–6.",
  pocket: (n) => `Pocket ${n}`,
  called: (n) => `Called pocket: ${n}`,
  strokeNow: "Stroke speed · now push",
  strokeSpeed: "Stroke speed",
  report: (q, p, o) => `Stroke: ${q} · power ${Math.round(p * 100)}% · off ${o.toFixed(1)}°`,
  smooth: "smooth",
  jerky: "jerky",
  hard: "forced",
  crooked: "crooked",
  help: "Drag sideways to aim (Shift for fine). Pull down, then push: the stroke; your push speed sets the power, and a crooked or jerky push adds error. Spin: tap the ball face or W A S D. T: top view.",
  keys: "Keyboard: ← → aim, hold and release Space to strike, W A S D spin, T view.",
  log: "Shot history",
  breakShot: "break",
  rules: "Rules",
  waiting: "{name} is thinking…",
};

export const POOL_WORDS: Record<"tr" | "en", PoolWords> = { tr, en };

export function named(text: string, values: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? `{${k}}`));
}
