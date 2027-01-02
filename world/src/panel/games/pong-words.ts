import { useLang } from "./common";

// The words of beer pong's pane (panel/games/aim/pong-pane.tsx, its scoreboard and summary), kept out of the shared
// game words (words.ts, which loads with the screen) so they load with the pane.

export type PongWords = {
  canvas: string;
  rules: string;
  you: string;
  cupsLeft: string;
  cupsOne: string;
  turnYou: string;
  turnThem: string;
  throwOf: string;
  ballsBack: string;
  rebuttal: string;
  overtime: string;
  reracked: string;
  drank: string;
  drankOne: string;
  rack: string;
  said: Record<"cup" | "rim" | "next" | "out" | "short" | "table" | "long" | "wide", string>;
  saidSub: Record<"cup" | "rim" | "next" | "out" | "short" | "table" | "long" | "wide", string>;
  drinks: string;
  lose: string;
  ballsBackSub: string;
  ballsBackShout: string;
  rerackSub: string;
  rebuttalYou: string;
  rebuttalYouSub: string;
  rebuttalThem: string;
  rebuttalThemSub: string;
  overtimeSub: string;
  timingEarly: string;
  timingLate: string;
  timingSweet: string;
  timingShaky: string;
  thinking: string;
  aiming: string;
  aimAt: string;
  throwing: string;
  skip: string;
  replay: string;
  live: string;
  liveDrink: string;
  won: string;
  lost: string;
  end: string;
  resign: string;
  inOvertime: string;
  statCups: string;
  statThrows: string;
  statHits: string;
  statRate: string;
  statDrank: string;
  statOvertime: string;
  rematch: string;
  newGame: string;
  scoreLabel: string;
};

const tr: PongWords = {
  canvas:
    "Beer pong masası. Fareyi karşıdaki bardakların üstünde gezdirerek nişan al, basılı tutarak gücü doldur ve yeşil bölgede bırak: erken bırakılan top kısa, geç bırakılan uzun düşer. Klavyede ok tuşlarıyla nişan alıp Boşluk'u basılı tut ve bırak; Shift ile ince ayar, Esc atışı bırakır.",
  rules:
    "İki ucunda onar bardaklık bir üçgen, bire bir. Her tur 2 atış; bir bardağa giren top o bardağı masadan alır ve bardağın sahibi onu içer: {name} kendi bardaklarını içer, seninkiler masadan kalkar. İki top da girerse toplar geri gelir ve aynı taraf iki atış daha yapar. Bir tarafın 3 bardağı kalınca bunlar bir kez küçük bir üçgene yeniden dizilir. Son bardağı düşürülen taraf son şans atışı yapar: ıskalayana kadar atar; karşı tarafın bardaklarını bitirirse oyun 3'er bardakla uzatmaya gider. Masaya sekip bardağa giren top sayılmaz. Nişan için fareyi bardakların üstünde gezdir; basılı tutup güç çubuğu yeşildeyken bırak: erken bırakılan top kısa, geç bırakılan uzun düşer, uzun tutunca el titrer. İçtikçe {name} biraz daha dağınık atar.",
  you: "Sen",
  cupsLeft: "{n} bardak",
  cupsOne: "1 bardak",
  turnYou: "Sıra sende",
  turnThem: "Atıyor",
  throwOf: "{n}/2",
  ballsBack: "Toplar geri",
  rebuttal: "Son şans",
  overtime: "Uzatma {n}",
  reracked: "Yeniden dizildi",
  drank: "{n} bardak içti",
  drankOne: "1 bardak içti",
  rack: "{who}: {n} bardak kaldı",
  said: { cup: "{n} numara!", rim: "Kenardan içeri!", next: "Yandaki bardağa!", out: "Kenardan sekti", short: "Kısa kaldı", table: "Masaya düştü", long: "Uzun gitti", wide: "Açık gitti" },
  saidSub: { cup: "tam ortasından", rim: "{n} numaraya girdi", next: "{rim} numaradan {n} numaraya", out: "{rim} numaranın kenarı", short: "bardaklara varmadı", table: "bardakların arasına", long: "masanın ucunu geçti", wide: "masanın yanından" },
  drinks: "{name} {n} numarayı içiyor",
  lose: "{n} numara gitti",
  ballsBackSub: "iki top da girdi, iki atış daha",
  ballsBackShout: "Toplar geri!",
  rerackSub: "kalan 3 bardak küçük üçgene dizildi",
  rebuttalYou: "Son şans atışı",
  rebuttalYouSub: "ıskalayana kadar at",
  rebuttalThem: "Son şans atışı",
  rebuttalThemSub: "{name} ıskalayana kadar atar",
  overtimeSub: "3'er bardakla devam",
  timingEarly: "Erken: kısa düşer",
  timingLate: "Geç: uzun düşer",
  timingSweet: "Tam zamanında",
  timingShaky: "Fazla tuttun: el titredi",
  thinking: "{name} nişan alıyor…",
  aiming: "nişan alıyor",
  aimAt: "Nişan: {n} numara",
  throwing: "{name} atıyor…",
  skip: "{name} atışını geç",
  replay: "Son atışı yeniden oynat",
  live: "{who}: {said}. {left}",
  liveDrink: "{name} {n} numaralı bardağı içti.",
  won: "Kazandın",
  lost: "{name} kazandı",
  end: "Son bardak",
  resign: "Oyun bırakıldı",
  inOvertime: "uzatmada",
  statCups: "Kalan bardak",
  statThrows: "Atış",
  statHits: "İsabet",
  statRate: "İsabet oranı",
  statDrank: "{name} içti",
  statOvertime: "Uzatma",
  rematch: "Rövanş",
  newGame: "Yeni oyun",
  scoreLabel: "Skor tablosu",
};

const en: PongWords = {
  canvas:
    "The beer pong table. Move the mouse over the cups across the table to aim, hold to fill the power and release in the green: a release too early falls short, too late sails long. With the keyboard, aim with the arrow keys, then hold Space and release; Shift for fine steps, Esc lets the throw go.",
  rules:
    "A triangle of ten cups at each end, one on one. Each turn is 2 throws; a ball that lands in a cup takes that cup off the table and its side drinks it: {name} drinks its own cups, yours come off the table. Both balls in and it is balls back: the same side throws two more. When a side has 3 cups left they are re-racked once into a small triangle. The side whose last cup goes gets a rebuttal: it throws until it misses, and if it clears the other side's cups the game goes to overtime with 3 cups each. A ball that bounces on the table does not count. Move the mouse over the cups to aim; hold, and release while the power bar is green: too early falls short, too late sails long, and a long hold makes your hand shake. The more {name} drinks, the wider its throws.",
  you: "You",
  cupsLeft: "{n} cups",
  cupsOne: "1 cup",
  turnYou: "Your turn",
  turnThem: "Throwing",
  throwOf: "{n}/2",
  ballsBack: "Balls back",
  rebuttal: "Rebuttal",
  overtime: "Overtime {n}",
  reracked: "Re-racked",
  drank: "drank {n} cups",
  drankOne: "drank 1 cup",
  rack: "{who}: {n} cups left",
  said: { cup: "Cup {n}!", rim: "Off the rim… in!", next: "Into the next cup!", out: "Off the rim", short: "Short", table: "On the table", long: "Long", wide: "Wide" },
  saidSub: { cup: "straight in", rim: "in cup {n}", next: "off cup {rim} into cup {n}", out: "off cup {rim}'s rim", short: "it never reached the cups", table: "between the cups", long: "past the end of the table", wide: "off the side of the table" },
  drinks: "{name} drinks cup {n}",
  lose: "You lose cup {n}",
  ballsBackSub: "both balls in, two more throws",
  ballsBackShout: "Balls back!",
  rerackSub: "the last 3 cups set in a small triangle",
  rebuttalYou: "Rebuttal",
  rebuttalYouSub: "throw until you miss",
  rebuttalThem: "Rebuttal",
  rebuttalThemSub: "{name} throws until it misses",
  overtimeSub: "3 cups each",
  timingEarly: "Early: it falls short",
  timingLate: "Late: it sails long",
  timingSweet: "Right on time",
  timingShaky: "Held too long: your hand shook",
  thinking: "{name} is lining up…",
  aiming: "lining up",
  aimAt: "Aiming at cup {n}",
  throwing: "{name} is throwing…",
  skip: "Skip {name}'s throw",
  replay: "Replay the last throw",
  live: "{who}: {said}. {left}",
  liveDrink: "{name} drank cup {n}.",
  won: "You won",
  lost: "{name} won",
  end: "The last cup",
  resign: "Resignation",
  inOvertime: "in overtime",
  statCups: "Cups left",
  statThrows: "Throws",
  statHits: "Cups sunk",
  statRate: "Hit rate",
  statDrank: "{name} drank",
  statOvertime: "Overtime",
  rematch: "Rematch",
  newGame: "New game",
  scoreLabel: "Scoreboard",
};

export const PONG_WORDS: Record<"tr" | "en", PongWords> = { tr, en };

export function usePongWords(): PongWords {
  return PONG_WORDS[useLang()];
}
