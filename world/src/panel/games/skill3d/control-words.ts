import { usePanel } from "../../hooks";

export type SkillKind = "pool" | "bowling" | "darts" | "archery" | "pong";

export type ControlWords = {
  title: string;
  gotIt: string;
  aim: string;
  aimHow: Record<SkillKind, string>;
  power: Record<SkillKind, string>;
  powerHow: string;
  verb: Record<SkillKind, string>;
  extra: Record<SkillKind, { title: string; how: string; keys: string[] }>;
  space: string;
  skip: string;
  shift: string;
};

const tr: ControlWords = {
  title: "Nasıl oynanır",
  gotIt: "Anladım",
  aim: "Nişan",
  aimHow: { pool: "fareyle sürükle", bowling: "topu ve pisti fareyle sürükle", darts: "fareyi gezdir", archery: "fareyi gezdir", pong: "fareyi bardakların üstünde gezdir" },
  power: { pool: "Güç", bowling: "Güç", darts: "Güç", archery: "Çekiş", pong: "Güç" },
  powerHow: "basılı tut, bırak: {verb}",
  verb: { pool: "vur", bowling: "yuvarla", darts: "at", archery: "ok at", pong: "at" },
  extra: {
    pool: { title: "Falso", how: "sol alttaki topa tıkla", keys: ["W", "A", "S", "D"] },
    bowling: { title: "Kavis", how: "düz, kavis ya da büyük kavis", keys: ["H"] },
    darts: { title: "Zamanlama", how: "yeşilde bırak, uzun tutma: el titrer", keys: [] },
    archery: { title: "Rüzgâr", how: "nişanı rüzgârın geldiği yana kaydır: yan rüzgârın her m/s'si için yaklaşık 4 cm; ne kadar kaydığını gösterge ve son okun gösterir", keys: [] },
    pong: { title: "Zamanlama", how: "yeşilde bırak: yeşil bant arkadaki bardaklar için yukarıda ve daha dardır; erken bırakılan top kısa, geç bırakılan uzun düşer; köşedeki yay atışın yönünü ve kavisini gösterir, nereye düşeceğini değil", keys: [] },
  },
  space: "Boşluk",
  skip: "Geç",
  shift: "Shift: ince ayar",
};

const en: ControlWords = {
  title: "How to play",
  gotIt: "Got it",
  aim: "Aim",
  aimHow: { pool: "drag with the mouse", bowling: "drag the ball and the lane", darts: "move the mouse", archery: "move the mouse", pong: "move the mouse over the cups" },
  power: { pool: "Power", bowling: "Power", darts: "Power", archery: "Draw", pong: "Power" },
  powerHow: "hold, release to {verb}",
  verb: { pool: "strike", bowling: "roll", darts: "throw", archery: "loose", pong: "throw" },
  extra: {
    pool: { title: "Spin", how: "click the ball at the bottom left", keys: ["W", "A", "S", "D"] },
    bowling: { title: "Hook", how: "straight, hook or big hook", keys: ["H"] },
    darts: { title: "Timing", how: "release in the green, don't hold too long: your hand shakes", keys: [] },
    archery: { title: "Wind", how: "aim into the wind: about 4 cm per m/s across, the gauge and your last arrow show how far", keys: [] },
    pong: { title: "Timing", how: "release in the green: the green band sits higher and narrower for the back cups; too early falls short, too late sails long; the arc in the corner shows the throw's way and lift, not where it lands", keys: [] },
  },
  space: "Space",
  skip: "Skip",
  shift: "Shift: fine",
};

export const CONTROL_WORDS: Record<"tr" | "en", ControlWords> = { tr, en };

export function useControlWords(): ControlWords {
  return CONTROL_WORDS[usePanel((c) => c.ui.lang) === "tr" ? "tr" : "en"];
}
