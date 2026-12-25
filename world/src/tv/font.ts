import type { Raster, Rgb } from "./raster";

export const FONT = { w: 3, h: 5, gap: 1, line: 8 };

const GLYPHS: Record<string, readonly string[]> = {
  A: [".#.", "#.#", "###", "#.#", "#.#"],
  B: ["##.", "#.#", "##.", "#.#", "##."],
  C: [".##", "#..", "#..", "#..", ".##"],
  D: ["##.", "#.#", "#.#", "#.#", "##."],
  E: ["###", "#..", "##.", "#..", "###"],
  F: ["###", "#..", "##.", "#..", "#.."],
  G: [".##", "#..", "#.#", "#.#", ".##"],
  H: ["#.#", "#.#", "###", "#.#", "#.#"],
  I: ["###", ".#.", ".#.", ".#.", "###"],
  J: ["..#", "..#", "..#", "#.#", ".#."],
  K: ["#.#", "#.#", "##.", "#.#", "#.#"],
  L: ["#..", "#..", "#..", "#..", "###"],
  M: ["#.#", "###", "###", "#.#", "#.#"],
  N: ["##.", "#.#", "#.#", "#.#", "#.#"],
  O: [".#.", "#.#", "#.#", "#.#", ".#."],
  P: ["##.", "#.#", "##.", "#..", "#.."],
  Q: [".#.", "#.#", "#.#", "##.", ".##"],
  R: ["##.", "#.#", "##.", "#.#", "#.#"],
  S: [".##", "#..", ".#.", "..#", "##."],
  T: ["###", ".#.", ".#.", ".#.", ".#."],
  U: ["#.#", "#.#", "#.#", "#.#", "###"],
  V: ["#.#", "#.#", "#.#", "#.#", ".#."],
  W: ["#.#", "#.#", "###", "###", "#.#"],
  X: ["#.#", "#.#", ".#.", "#.#", "#.#"],
  Y: ["#.#", "#.#", ".#.", ".#.", ".#."],
  Z: ["###", "..#", ".#.", "#..", "###"],
  "0": ["###", "#.#", "#.#", "#.#", "###"],
  "1": [".#.", "##.", ".#.", ".#.", "###"],
  "2": ["##.", "..#", ".#.", "#..", "###"],
  "3": ["##.", "..#", ".#.", "..#", "##."],
  "4": ["#.#", "#.#", "###", "..#", "..#"],
  "5": ["###", "#..", "##.", "..#", "##."],
  "6": [".##", "#..", "###", "#.#", "###"],
  "7": ["###", "..#", ".#.", ".#.", ".#."],
  "8": ["###", "#.#", "###", "#.#", "###"],
  "9": ["###", "#.#", "###", "..#", "##."],
  ".": ["...", "...", "...", "...", ".#."],
  ",": ["...", "...", "...", ".#.", "#.."],
  ":": ["...", ".#.", "...", ".#.", "..."],
  ";": ["...", ".#.", "...", ".#.", "#.."],
  "!": [".#.", ".#.", ".#.", "...", ".#."],
  "?": ["##.", "..#", ".#.", "...", ".#."],
  "-": ["...", "...", "###", "...", "..."],
  "+": ["...", ".#.", "###", ".#.", "..."],
  "'": [".#.", ".#.", "...", "...", "..."],
  '"': ["#.#", "#.#", "...", "...", "..."],
  "/": ["..#", "..#", ".#.", "#..", "#.."],
  "%": ["#.#", "..#", ".#.", "#..", "#.#"],
  "°": ["##.", "##.", "...", "...", "..."],
  "(": [".#.", "#..", "#..", "#..", ".#."],
  ")": [".#.", "..#", "..#", "..#", ".#."],
  "&": [".#.", "#.#", ".#.", "#.#", ".##"],
  "#": ["#.#", "###", "#.#", "###", "#.#"],
  " ": ["...", "...", "...", "...", "..."],
};

const MARKS: Record<string, { base: string; mark: "dot" | "dots" | "bar" | "tail" }> = {
  İ: { base: "I", mark: "dot" },
  Ö: { base: "O", mark: "dots" },
  Ü: { base: "U", mark: "dots" },
  Ğ: { base: "G", mark: "bar" },
  Ç: { base: "C", mark: "tail" },
  Ş: { base: "S", mark: "tail" },
  Â: { base: "A", mark: "bar" },
  Î: { base: "I", mark: "bar" },
  Û: { base: "U", mark: "bar" },
};

export function upper(text: string, lang: "tr" | "en"): string {
  return text.toLocaleUpperCase(lang === "tr" ? "tr-TR" : "en-US");
}

export function textWidth(text: string, scale = 1): number {
  return text.length ? (text.length * (FONT.w + FONT.gap) - FONT.gap) * scale : 0;
}

export function known(ch: string): boolean {
  return ch in GLYPHS || ch in MARKS;
}

function glyph(r: Raster, x: number, y: number, ch: string, c: Rgb, scale: number): void {
  const m = MARKS[ch];
  const g = GLYPHS[m ? m.base : ch] ?? GLYPHS["?"];
  g.forEach((row, j) => {
    for (let i = 0; i < FONT.w; i++) if (row[i] === "#") r.rect(x + i * scale, y + j * scale, scale, scale, c);
  });
  if (!m) return;
  const dot = (i: number, j: number) => r.rect(x + i * scale, y + j * scale, scale, scale, c);
  if (m.mark === "dot") dot(1, -1);
  if (m.mark === "dots") {
    dot(0, -1);
    dot(2, -1);
  }
  if (m.mark === "bar") for (let i = 0; i < FONT.w; i++) dot(i, -1);
  if (m.mark === "tail") dot(1, FONT.h);
}

export function text(r: Raster, x: number, y: number, s: string, c: Rgb, scale = 1): number {
  let cx = Math.round(x);
  for (const ch of s) {
    glyph(r, cx, Math.round(y), ch, c, scale);
    cx += (FONT.w + FONT.gap) * scale;
  }
  return cx;
}

export function centred(r: Raster, y: number, s: string, c: Rgb, scale = 1): void {
  text(r, Math.round((r.w - textWidth(s, scale)) / 2), y, s, c, scale);
}

export function fit(s: string, maxW: number, scale = 1): string {
  const n = Math.max(0, Math.floor((maxW / scale + FONT.gap) / (FONT.w + FONT.gap)));
  return s.length <= n ? s : s.slice(0, Math.max(0, n - 1)).trimEnd() + ".";
}
