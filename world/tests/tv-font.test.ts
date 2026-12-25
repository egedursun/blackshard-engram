import { describe, expect, it } from "vitest";
import { CHANNELS } from "../src/tv/channels";
import { bitmap, glyphWidth, known, text, textWidth, upper } from "../src/tv/font";
import { Raster } from "../src/tv/raster";

const LETTERS = "ABCÇDEFGĞHIİJKLMNOÖPQRSŞTUÜVWXYZ0123456789";

const EXPECTED: Record<string, string[]> = {
  H: ["...", "#.#", "#.#", "###", "#.#", "#.#", "..."],
  M: [".....", "#...#", "##.##", "#.#.#", "#...#", "#...#", "....."],
  N: ["....", "#..#", "##.#", "#.##", "#..#", "#..#", "...."],
  W: [".....", "#...#", "#...#", "#.#.#", "##.##", "#...#", "....."],
  V: ["...", "#.#", "#.#", "#.#", "#.#", ".#.", "..."],
  U: ["...", "#.#", "#.#", "#.#", "#.#", "###", "..."],
  Y: ["...", "#.#", "#.#", ".#.", ".#.", ".#.", "..."],
  I: ["...", "###", ".#.", ".#.", ".#.", "###", "..."],
  İ: [".#.", "###", ".#.", ".#.", ".#.", "###", "..."],
  O: ["...", ".#.", "#.#", "#.#", "#.#", ".#.", "..."],
  Ö: ["#.#", ".#.", "#.#", "#.#", "#.#", ".#.", "..."],
  Ü: ["#.#", "#.#", "#.#", "#.#", "#.#", "###", "..."],
  G: ["...", ".##", "#..", "#.#", "#.#", ".##", "..."],
  Ğ: ["###", ".##", "#..", "#.#", "#.#", ".##", "..."],
  S: ["...", ".##", "#..", ".#.", "..#", "##.", "..."],
  Ş: ["...", ".##", "#..", ".#.", "..#", "##.", ".#."],
  C: ["...", ".##", "#..", "#..", "#..", ".##", "..."],
  Ç: ["...", ".##", "#..", "#..", "#..", ".##", ".#."],
  "0": ["...", "###", "#.#", "#.#", "#.#", "###", "..."],
  "1": ["...", ".#.", "##.", ".#.", ".#.", "###", "..."],
  "2": ["...", "##.", "..#", ".#.", "#..", "###", "..."],
  "3": ["...", "##.", "..#", ".#.", "..#", "##.", "..."],
  "4": ["...", "#.#", "#.#", "###", "..#", "..#", "..."],
  "5": ["...", "###", "#..", "##.", "..#", "##.", "..."],
  "6": ["...", ".##", "#..", "###", "#.#", "###", "..."],
  "7": ["...", "###", "..#", ".#.", ".#.", ".#.", "..."],
  "8": ["...", "###", "#.#", "###", "#.#", "###", "..."],
  "9": ["...", "###", "#.#", "###", "..#", "##.", "..."],
};

function rendered(ch: string): string[] {
  const r = new Raster(8, 9);
  text(r, 1, 2, ch, [255, 255, 255]);
  const w = glyphWidth(ch);
  const rows: string[] = [];
  for (let y = 1; y < 8; y++) {
    let row = "";
    for (let x = 1; x < 1 + w; x++) row += r.data[(y * r.w + x) * 4] === 255 ? "#" : ".";
    rows.push(row);
  }
  return rows;
}

describe("the television's pixel font", () => {
  it("draws each checked glyph exactly as its expected bitmap", () => {
    for (const [ch, want] of Object.entries(EXPECTED)) {
      expect(bitmap(ch), ch).toEqual(want);
      expect(rendered(ch), ch).toEqual(want);
    }
  });

  it("gives every letter and digit its own bitmap, so no two can be mistaken", () => {
    const seen = new Map<string, string>();
    for (const ch of LETTERS) {
      expect(known(ch), ch).toBe(true);
      const key = rendered(ch).join("/");
      expect(seen.get(key), `${ch} looks like ${seen.get(key)}`).toBeUndefined();
      seen.set(key, ch);
    }
  });

  it("reads FİLM, MÜZİK, YEMEK and KOMEDİ with M, not H", () => {
    for (const word of ["FİLM", "MÜZİK", "YEMEK", "KOMEDİ"]) {
      const r = new Raster(40, 9);
      text(r, 1, 2, word, [255, 255, 255]);
      const at = 1 + textWidth(word.slice(0, word.indexOf("M"))) + (word.indexOf("M") > 0 ? 1 : 0);
      const rows: string[] = [];
      for (let y = 1; y < 8; y++) {
        let row = "";
        for (let x = at; x < at + glyphWidth("M"); x++) row += r.data[(y * r.w + x) * 4] === 255 ? "#" : ".";
        rows.push(row);
      }
      expect(rows, word).toEqual(EXPECTED.M);
    }
    expect(textWidth("MW")).toBe(glyphWidth("M") + 1 + glyphWidth("W"));
  });

  it("has every letter the channel and program names use", () => {
    for (const c of CHANNELS)
      for (const lang of ["tr", "en"] as const)
        for (const s of [c.name[lang], ...c.programs.map((p) => p.name[lang])]) for (const ch of upper(s, lang)) expect(known(ch), `${s}: ${ch}`).toBe(true);
  });
});
