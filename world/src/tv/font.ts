import type { Raster, Rgb } from "./raster";

export const FONT = { gap: 1, line: 8 };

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
  M: ["#...#", "##.##", "#.#.#", "#...#", "#...#"],
  N: ["#..#", "##.#", "#.##", "#..#", "#..#"],
  O: [".#.", "#.#", "#.#", "#.#", ".#."],
  P: ["##.", "#.#", "##.", "#..", "#.."],
  Q: [".#.", "#.#", "#.#", "##.", ".##"],
  R: ["##.", "#.#", "##.", "#.#", "#.#"],
  S: [".##", "#..", ".#.", "..#", "##."],
  T: ["###", ".#.", ".#.", ".#.", ".#."],
  U: ["#.#", "#.#", "#.#", "#.#", "###"],
  V: ["#.#", "#.#", "#.#", "#.#", ".#."],
  W: ["#...#", "#...#", "#.#.#", "##.##", "#...#"],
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

function base(ch: string): readonly string[] {
  const m = MARKS[ch];
  return GLYPHS[m ? m.base : ch] ?? GLYPHS["?"];
}

export function glyphWidth(ch: string): number {
  return base(ch)[0].length;
}

export function textWidth(text: string, scale = 1): number {
  let w = 0;
  for (const ch of text) w += glyphWidth(ch) + FONT.gap;
  return w ? (w - FONT.gap) * scale : 0;
}

export function known(ch: string): boolean {
  return ch in GLYPHS || ch in MARKS;
}

export function bitmap(ch: string): string[] {
  const g = base(ch);
  const w = g[0].length;
  const top = ".".repeat(w).split("");
  const bottom = ".".repeat(w).split("");
  const m = MARKS[ch];
  const mid = Math.floor(w / 2);
  if (m?.mark === "dot") top[mid] = "#";
  if (m?.mark === "dots") {
    top[0] = "#";
    top[w - 1] = "#";
  }
  if (m?.mark === "bar") top.fill("#");
  if (m?.mark === "tail") bottom[mid] = "#";
  return [top.join(""), ...g, bottom.join("")];
}

function glyph(r: Raster, x: number, y: number, ch: string, c: Rgb, scale: number): void {
  bitmap(ch).forEach((row, j) => {
    for (let i = 0; i < row.length; i++) if (row[i] === "#") r.rect(x + i * scale, y + (j - 1) * scale, scale, scale, c);
  });
}

export function text(r: Raster, x: number, y: number, s: string, c: Rgb, scale = 1): number {
  let cx = Math.round(x);
  for (const ch of s) {
    glyph(r, cx, Math.round(y), ch, c, scale);
    cx += (glyphWidth(ch) + FONT.gap) * scale;
  }
  return cx;
}

export function centred(r: Raster, y: number, s: string, c: Rgb, scale = 1): void {
  text(r, Math.round((r.w - textWidth(s, scale)) / 2), y, s, c, scale);
}

export function fit(s: string, maxW: number, scale = 1): string {
  if (textWidth(s, scale) <= maxW) return s;
  const chars = [...s];
  while (chars.length && textWidth(chars.join("").trimEnd() + ".", scale) > maxW) chars.pop();
  return chars.join("").trimEnd() + ".";
}
