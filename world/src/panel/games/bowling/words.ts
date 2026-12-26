export type BowlWords = {
  lane: string;
  yourTurn: (frame: number, ball: number) => string;
  bowling: (name: string, frame: number) => string;
  stance: (stand: number, target: number, arrow: string) => string;
  arrowName: (n: number) => string;
  swing: string;
  letGo: string;
  release: string;
  early: string;
  late: string;
  onTime: string;
  behind: string;
  follow: string;
  pins: string;
  replay: string;
  full: string;
  standing: (pins: string) => string;
  down: (n: number) => string;
  gutter: string;
  split: string;
  strike: string;
  spare: string;
  you: string;
  total: string;
  sheet: string;
  frameLabel: (n: number) => string;
  help: string;
  keys: string;
  speed: string;
  speeds: [string, string, string];
  hook: string;
  hooks: [string, string, string];
  hand: string;
  right: string;
  left: string;
  over: (name: string) => string;
  drawn: string;
  won: string;
  summary: (strikes: number, spares: number, opens: number) => string;
  waiting: (name: string) => string;
  sweep: string;
};

const tr: BowlWords = {
  lane: "Bowling pisti",
  yourTurn: (f, b) => `Sıra sende · ${f}. frame, ${b}. atış`,
  bowling: (n, f) => `${n} atıyor · ${f}. frame`,
  stance: (s, t, a) => `Duruş ${s}. tahta · hedef ${a} (${t})`,
  arrowName: (n) => `${n}. ok`,
  swing: "Geri çek, ileri savur",
  letGo: "İleri savuruş · bırak!",
  release: "Bırakış anı",
  early: "erken bıraktın",
  late: "geç bıraktın",
  onTime: "tam zamanında",
  behind: "Arkadan",
  follow: "Takip",
  pins: "Lobutlar",
  replay: "Son atışı tekrar izle",
  full: "Hepsi ayakta",
  standing: (p) => `Ayakta: ${p}`,
  down: (n) => `${n} lobut`,
  gutter: "Oluk",
  split: "Split",
  strike: "Strike",
  spare: "Spare",
  you: "Sen",
  total: "Toplam",
  sheet: "Skor kartı",
  frameLabel: (n) => `${n}. frame`,
  help: "← → duruş tahtası, Shift ile hedef ok. Topa basılı tut: yaklaşma başlar; geri çekip ileri savur, ayak kayarken bırak. Bırakırken parmağını yana kıvırırsan top kavis alır.",
  keys: "Klavye: ← → duruş, Shift + ← → hedef, ↑ ↓ hız, H kavis, Boşluk yaklaşmayı başlatır, yeniden Boşluk bırakır.",
  speed: "Hız",
  speeds: ["yavaş", "orta", "hızlı"],
  hook: "Kavis",
  hooks: ["düz", "orta", "güçlü"],
  hand: "El",
  right: "Sağ",
  left: "Sol",
  over: (n) => `Oyun bitti · ${n} kazandı`,
  drawn: "Oyun bitti · berabere",
  won: "Oyun bitti · kazandın",
  summary: (s, p, o) => `${s} strike · ${p} spare · ${o} açık`,
  waiting: (n) => `${n} düşünüyor…`,
  sweep: "Lobutlar diziliyor",
};

const en: BowlWords = {
  lane: "Bowling lane",
  yourTurn: (f, b) => `Your turn · frame ${f}, ball ${b}`,
  bowling: (n, f) => `${n} is bowling · frame ${f}`,
  stance: (s, t, a) => `Stance board ${s} · target ${a} (${t})`,
  arrowName: (n) => `arrow ${n}`,
  swing: "Pull back, swing forward",
  letGo: "Forward swing · let go!",
  release: "Release point",
  early: "released early",
  late: "released late",
  onTime: "on time",
  behind: "Behind",
  follow: "Follow",
  pins: "Pins",
  replay: "Replay the last ball",
  full: "Full rack",
  standing: (p) => `Standing: ${p}`,
  down: (n) => `${n} pins`,
  gutter: "Gutter",
  split: "Split",
  strike: "Strike",
  spare: "Spare",
  you: "You",
  total: "Total",
  sheet: "Score sheet",
  frameLabel: (n) => `Frame ${n}`,
  help: "← → move your stance, Shift for the target arrow. Hold on the ball: the approach starts; pull back, swing forward and let go as the slide foot lands. Curl the drag sideways at release for hook.",
  keys: "Keyboard: ← → stance, Shift + ← → target, ↑ ↓ speed, H hook, Space starts the approach and Space again releases.",
  speed: "Speed",
  speeds: ["slow", "medium", "fast"],
  hook: "Hook",
  hooks: ["straight", "medium", "strong"],
  hand: "Hand",
  right: "Right",
  left: "Left",
  over: (n) => `Game over · ${n} won`,
  drawn: "Game over · a draw",
  won: "Game over · you won",
  summary: (s, p, o) => `${s} ${s === 1 ? "strike" : "strikes"} · ${p} ${p === 1 ? "spare" : "spares"} · ${o} open`,
  waiting: (n) => `${n} is thinking…`,
  sweep: "Resetting the pins",
};

export const BOWL_WORDS: Record<"tr" | "en", BowlWords> = { tr, en };
