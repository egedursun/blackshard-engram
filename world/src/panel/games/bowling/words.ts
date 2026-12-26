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
  clean: string;
  early: string;
  late: string;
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
  howTo: string;
  gotIt: string;
  space: string;
  hintMove: string;
  hintAim: string;
  hintHook: string;
  hintRoll: string;
};

const tr: BowlWords = {
  lane: "Bowling pisti",
  yourTurn: (f, b) => `Sıra sende · ${f}. frame, ${b}. atış`,
  bowling: (n, f) => `${n} atıyor · ${f}. frame`,
  roll: "Yuvarla",
  rolling: "Top yolda",
  power: "Güç",
  aiming: "Yeşilde bırak",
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
  clean: "temiz bırakış",
  early: "erken bıraktın",
  late: "geç bıraktın",
  you: "Sen",
  total: "Toplam",
  sheet: "Skor kartı",
  help: "Topu yana sürükle ya da ← →: yer. Şeritte bir yere sürükle ya da A D: nişan. H: kavis. Yuvarla'yı (ya da Boşluk'u) basılı tut, güç çubuğu yeşildeyken bırak.",
  keys: "Klavye: ← → topun yeri, A D nişan, H kavis, Boşluk basılı tut ve bırak: yuvarla; atış sürerken Boşluk ya da Enter hızlandırır.",
  hook: "Kavis",
  hooks: ["düz", "kavis", "güçlü"],
  hand: "El",
  right: "Sağ",
  leftHand: "Sol",
  summary: (s, p, o) => `${s} strike · ${p} spare · ${o} açık`,
  waiting: (n) => `${n} düşünüyor…`,
  howTo: "Nasıl oynanır",
  gotIt: "Anladım",
  space: "Boşluk",
  hintMove: "Topu yana sürükle: yer",
  hintAim: "Şeride sürükle: nişan",
  hintHook: "Kavis",
  hintRoll: "Yuvarla'yı basılı tut, yeşilde bırak",
};

const en: BowlWords = {
  lane: "Bowling lane",
  yourTurn: (f, b) => `Your turn · frame ${f}, ball ${b}`,
  bowling: (n, f) => `${n} is bowling · frame ${f}`,
  roll: "Roll",
  rolling: "Ball on the lane",
  power: "Power",
  aiming: "Release in the green",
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
  clean: "clean release",
  early: "released early",
  late: "released late",
  you: "You",
  total: "Total",
  sheet: "Score sheet",
  help: "Drag the ball sideways or ← →: position. Drag on the lane or A D: aim. H: hook. Hold Roll (or Space) and let go while the power bar is in the green.",
  keys: "Keyboard: ← → ball position, A D aim, H hook, hold and release Space to roll; while a ball plays, Space or Enter speeds it up.",
  hook: "Hook",
  hooks: ["straight", "hook", "big"],
  hand: "Hand",
  right: "Right",
  leftHand: "Left",
  summary: (s, p, o) => `${s} ${s === 1 ? "strike" : "strikes"} · ${p} ${p === 1 ? "spare" : "spares"} · ${o} open`,
  waiting: (n) => `${n} is thinking…`,
  howTo: "How to play",
  gotIt: "Got it",
  space: "Space",
  hintMove: "Drag the ball sideways: position",
  hintAim: "Drag on the lane: aim",
  hintHook: "Hook",
  hintRoll: "Hold Roll, let go in the green",
};

export const BOWL_WORDS: Record<"tr" | "en", BowlWords> = { tr, en };
