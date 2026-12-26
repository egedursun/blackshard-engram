export type PoolWords = {
  table: string;
  yourShot: string;
  yourTop: string;
  drawing: string;
  rolling: string;
  lining: string;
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
  skip: string;
  you: string;
  solids: string;
  stripes: string;
  solidsShort: string;
  stripesShort: string;
  left: (n: number) => string;
  open: string;
  potted: string;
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
  callHelp: string;
  called: (n: number) => string;
  power: string;
  powerHint: string;
  help: string;
  keys: string;
  log: string;
  waiting: string;
  space: string;
  coachAim: string;
  coachPull: string;
  coachHand: string;
  coachRail: string;
  inBalls: (balls: string) => string;
  againYou: string;
  againThem: string;
  nowThem: string;
  nowYou: string;
  missYou: string;
  missThem: string;
  foulYou: (reason: string) => string;
  foulThem: (reason: string) => string;
  yours: (group: string) => string;
  eight: string;
};

const tr: PoolWords = {
  table: "Bilardo masası",
  yourShot: "Sıra sende",
  yourTop: "Sıra sende · üstten",
  drawing: "Bırakınca vurursun",
  rolling: "Toplar yuvarlanıyor",
  lining: "{name} nişan alıyor",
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
  skip: "Geç",
  you: "Sen",
  solids: "Düz (1–7)",
  stripes: "Çizgili (9–15)",
  solidsShort: "Düz",
  stripesShort: "Çizgili",
  left: (n) => `${n} kaldı`,
  open: "Masa açık: gruplar ilk kurallı sokuşta belirlenir.",
  potted: "sokulanlar",
  lastYou: "Son vuruş (sen)",
  lastThem: "Son vuruş ({name})",
  nothing: "hiçbir top girmedi",
  hit: "ilk değen top: {ball}",
  firstNone: "hiçbir topa değmedi",
  foul: {
    scratch: "beyaz cebe girdi",
    no_contact: "beyaz hiçbir topa değmedi",
    wrong_ball: "önce yanlış topa vuruldu",
    no_rail: "temastan sonra hiçbir top banda gitmedi",
  },
  foulChip: "Faul",
  hand: "Elinde top · beyazı sürükle",
  handKitchen: "Elinde top · baş çizgisinin gerisine koy",
  handHelp: "Beyazı tutup istediğin yere sürükle, sonra nişan al. Klavye: Alt + ok tuşları beyazı taşır.",
  callHelp: "Grubunu bitirdin: 8'i sokacağın cebe dokun ya da 1–6 tuşlarına bas.",
  called: (n) => `Söylenen cep: ${n}`,
  power: "Güç",
  powerHint: "Sarı bölgede vuruş sertleşir, isabet düşer",
  help: "Masada sürükle: nişan (Shift ile ince). İstakayı tutup aşağı çek ve bırak: vuruş; ne kadar çekersen o kadar sert, güç çubuğu yüzdeyi gösterir. Bırakmadan geri yukarı çekersen ya da Esc'ye basarsan vazgeçersin. Boşluk'u basılı tutup bırakmak da vurur. W A S D falso, T üstten görünüm.",
  keys: "Klavye: ← → nişan, Shift ile ince; Boşluk basılı tut, bırakınca vur; Esc vazgeç; W A S D falso; T görünüm; Boşluk ya da Enter vuruşu hızlandırır.",
  log: "Vuruş geçmişi",
  waiting: "{name} düşünüyor…",
  space: "Boşluk",
  coachAim: "Sürükle: nişan",
  coachPull: "İstakayı aşağı çek, bırak: vur",
  coachHand: "Beyazı tut: yerleştir",
  coachRail: "Güç çubuğunu aşağı çek, bırak: vur",
  inBalls: (b) => `${b} girdi`,
  againYou: "yine sende",
  againThem: "{name} devam ediyor",
  nowThem: "şimdi {name} oynuyor",
  nowYou: "sıra sende",
  missYou: "Giren yok",
  missThem: "{name} sokamadı",
  foulYou: (r) => `Faul: ${r}`,
  foulThem: (r) => `{name} faul yaptı: ${r}`,
  yours: (g) => `${g} toplar senin`,
  eight: "8 girdi",
};

const en: PoolWords = {
  table: "Pool table",
  yourShot: "Your shot",
  yourTop: "Your shot · top view",
  drawing: "Release to strike",
  rolling: "Balls rolling",
  lining: "{name} is lining up",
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
  skip: "Skip",
  you: "You",
  solids: "Solids (1–7)",
  stripes: "Stripes (9–15)",
  solidsShort: "Solids",
  stripesShort: "Stripes",
  left: (n) => `${n} left`,
  open: "The table is open: the groups are set by the first legal pot.",
  potted: "potted",
  lastYou: "Last shot (you)",
  lastThem: "Last shot ({name})",
  nothing: "nothing potted",
  hit: "first hit: {ball}",
  firstNone: "hit nothing",
  foul: {
    scratch: "the cue ball went in",
    no_contact: "the cue ball hit nothing",
    wrong_ball: "the wrong ball was hit first",
    no_rail: "no ball reached a cushion after contact",
  },
  foulChip: "Foul",
  hand: "Ball in hand · drag the cue ball",
  handKitchen: "Ball in hand · place it behind the head string",
  handHelp: "Grab the cue ball and drag it anywhere free, then aim. Keyboard: Alt + the arrow keys move it.",
  callHelp: "Your group is cleared: tap the pocket for the 8 or press 1–6.",
  called: (n) => `Called pocket: ${n}`,
  power: "Power",
  powerHint: "In the amber zone the shot gets harder and less accurate",
  help: "Drag on the table to aim (Shift for fine). Grab the cue, pull it down and release to strike: the further you pull, the harder the shot, and the power bar shows the percentage. Push back up before letting go, or press Esc, to cancel. Holding and releasing Space strikes too. W A S D spin, T top view.",
  keys: "Keyboard: ← → aim, Shift for fine; hold Space and release to strike; Esc cancels; W A S D spin; T view; Space or Enter speeds up a shot.",
  log: "Shot history",
  waiting: "{name} is thinking…",
  space: "Space",
  coachAim: "Drag: aim",
  coachPull: "Pull the cue down, release: strike",
  coachHand: "Grab the cue ball: place it",
  coachRail: "Pull the power bar down, release: strike",
  inBalls: (b) => `${b} in`,
  againYou: "shoot again",
  againThem: "{name} keeps going",
  nowThem: "{name} is up",
  nowYou: "your shot",
  missYou: "Nothing in",
  missThem: "{name} missed",
  foulYou: (r) => `Foul: ${r}`,
  foulThem: (r) => `{name} fouled: ${r}`,
  yours: (g) => `${g} are yours`,
  eight: "The 8 is in",
};

export const POOL_WORDS: Record<"tr" | "en", PoolWords> = { tr, en };

export function named(text: string, values: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? `{${k}}`));
}
