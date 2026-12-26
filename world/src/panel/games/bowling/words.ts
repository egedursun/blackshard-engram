export type BowlWords = {
  lane: string;
  yourTurn: (frame: number, ball: number) => string;
  bowling: (name: string, frame: number) => string;
  roll: string;
  rolling: string;
  power: string;
  aiming: string;
  letGo: string;
  replay: string;
  skip: string;
  full: string;
  standing: (pins: string) => string;
  strike: string;
  spare: string;
  split: string;
  gutter: string;
  pins: (n: number) => string;
  miss: string;
  left: (pins: string) => string;
  you: string;
  total: string;
  sheet: string;
  help: string;
  keys: string;
  hook: string;
  hooks: [string, string, string];
  hand: string;
  right: string;
  leftHand: string;
  summary: (strikes: number, spares: number, opens: number) => string;
  waiting: (name: string) => string;
  space: string;
  coachMove: string;
  coachAim: string;
  coachRoll: string;
  tooHard: string;
  speedOf: (kmh: number) => string;
};

const tr: BowlWords = {
  lane: "Bowling pisti",
  yourTurn: (f, b) => `Sıra sende · ${f}. frame, ${b}. atış`,
  bowling: (n, f) => `${n} atıyor · ${f}. frame`,
  roll: "Yuvarla",
  rolling: "Top yolda",
  power: "Güç",
  aiming: "Bırakınca atarsın",
  letGo: "Bırak!",
  replay: "Son atışı tekrar izle",
  skip: "Geç",
  full: "Hepsi ayakta",
  standing: (p) => `Ayakta: ${p}`,
  strike: "Strike!",
  spare: "Spare!",
  split: "Split",
  gutter: "Oluk",
  pins: (n) => `${n} lobut`,
  miss: "Hiç lobut düşmedi",
  left: (p) => `Kalan: ${p}`,
  you: "Sen",
  total: "Toplam",
  sheet: "Skor kartı",
  help: "Topu yana sürükle ya da ← →: yer. Şeritte bir yere sürükle ya da A D: nişan. H: kavis. Yuvarla'yı (ya da Boşluk'u) basılı tut: güç dolar; ne kadar tutarsan top o kadar hızlı gider, sarı bölgede çizgi kayar. Bırakınca atarsın.",
  keys: "Klavye: ← → topun yeri, A D nişan, H kavis, Boşluk basılı tut ve bırak: yuvarla; atış sürerken Boşluk ya da Enter hızlandırır.",
  hook: "Kavis",
  hooks: ["düz", "kavis", "güçlü"],
  hand: "El",
  right: "Sağ",
  leftHand: "Sol",
  summary: (s, p, o) => `${s} strike · ${p} spare · ${o} açık`,
  waiting: (n) => `${n} düşünüyor…`,
  space: "Boşluk",
  coachMove: "Topu sürükle: yer",
  coachAim: "Şeride tıkla: nişan",
  coachRoll: "Yuvarla'yı basılı tut: güç, bırak: at",
  tooHard: "çok sert, çizgi kaydı",
  speedOf: (n) => `${n} km/sa`,
};

const en: BowlWords = {
  lane: "Bowling lane",
  yourTurn: (f, b) => `Your turn · frame ${f}, ball ${b}`,
  bowling: (n, f) => `${n} is bowling · frame ${f}`,
  roll: "Roll",
  rolling: "Ball on the lane",
  power: "Power",
  aiming: "Release to throw",
  letGo: "Let go!",
  replay: "Replay the last ball",
  skip: "Skip",
  full: "Full rack",
  standing: (p) => `Standing: ${p}`,
  strike: "Strike!",
  spare: "Spare!",
  split: "Split",
  gutter: "Gutter",
  pins: (n) => (n === 1 ? "1 pin" : `${n} pins`),
  miss: "No pins down",
  left: (p) => `Left: ${p}`,
  you: "You",
  total: "Total",
  sheet: "Score sheet",
  help: "Drag the ball sideways or ← →: position. Drag on the lane or A D: aim. H: hook. Hold Roll (or Space): power builds; the longer you hold, the faster the ball, and in the amber zone the line slips. Release to throw.",
  keys: "Keyboard: ← → ball position, A D aim, H hook, hold and release Space to roll; while a ball plays, Space or Enter speeds it up.",
  hook: "Hook",
  hooks: ["straight", "hook", "big"],
  hand: "Hand",
  right: "Right",
  leftHand: "Left",
  summary: (s, p, o) => `${s} ${s === 1 ? "strike" : "strikes"} · ${p} ${p === 1 ? "spare" : "spares"} · ${o} open`,
  waiting: (n) => `${n} is thinking…`,
  space: "Space",
  coachMove: "Drag the ball: position",
  coachAim: "Click the lane: aim",
  coachRoll: "Hold Roll: power, release: throw",
  tooHard: "too hard, the line slipped",
  speedOf: (n) => `${n} km/h`,
};

export const BOWL_WORDS: Record<"tr" | "en", BowlWords> = { tr, en };
