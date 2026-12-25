import { describe, expect, it } from "vitest";
import { CHANNELS } from "../src/tv/channels";
import { known, textWidth, upper } from "../src/tv/font";
import { KIT } from "../src/tv/kit";
import { CARD, paint } from "../src/tv/paint";
import { LOOKS, PROGRAMS, parseWeather } from "../src/tv/programs";
import { Raster } from "../src/tv/raster";
import type { Show } from "../src/tv/show";

const SPEC = ["haber", "film", "dizi", "belgesel", "spor", "cizgi_film", "muzik", "yemek", "gezi", "doga", "bilim", "tarih", "yarisma", "talk_show", "komedi", "reality", "hava_durumu"];
const W = 128;
const H = 72;

function frame(show: Partial<Show> & { channel: string; program: string }, t: number): Raster {
  const r = new Raster(W, H);
  paint(r, { since: 0, lines: [], lang: "tr", ...show }, t);
  return r;
}

function differs(a: Raster, b: Raster): number {
  let n = 0;
  for (let i = 0; i < a.data.length; i += 4) if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2]) n++;
  return n;
}

describe("television channels", () => {
  it("carries the seventeen channels of the spec in order, each with two or three named programs in Turkish and English", () => {
    expect(CHANNELS.map((c) => c.id)).toEqual(SPEC);
    expect(CHANNELS.map((c) => c.number)).toEqual(SPEC.map((_, k) => k + 1));
    const ids = new Set<string>();
    for (const c of CHANNELS) {
      expect(c.name.tr.length, c.id).toBeGreaterThan(1);
      expect(c.name.en.length, c.id).toBeGreaterThan(1);
      expect(c.programs.length, c.id).toBeGreaterThanOrEqual(2);
      expect(c.programs.length, c.id).toBeLessThanOrEqual(3);
      for (const p of c.programs) {
        expect(ids.has(p.id), p.id).toBe(false);
        ids.add(p.id);
        expect(p.name.tr.trim(), p.id).toBe(p.name.tr);
        expect(p.name.en.trim(), p.id).toBe(p.name.en);
        expect(PROGRAMS[p.id], p.id).toBeTypeOf("function");
      }
    }
    expect(Object.keys(PROGRAMS).sort()).toEqual([...ids].sort());
  });

  it("gives every channel its own colours", () => {
    expect(Object.keys(LOOKS).sort()).toEqual([...SPEC].sort());
    const mains = new Set(SPEC.map((id) => LOOKS[id].main.join(",")));
    expect(mains.size).toBe(SPEC.length);
  });

  it("writes every channel and program name with letters the screen font has", () => {
    for (const c of CHANNELS)
      for (const lang of ["tr", "en"] as const) {
        for (const s of [c.name[lang], ...c.programs.map((p) => p.name[lang])]) for (const ch of upper(s, lang)) expect(known(ch), `${s} ${ch}`).toBe(true);
        expect(textWidth(upper(c.name[lang], lang)) + KIT.pad * 2 + 4).toBeLessThan(W / 2);
      }
  });
});

describe("television programs", () => {
  const all = CHANNELS.flatMap((c) => c.programs.map((p) => ({ c, p })));

  it("paints every pixel of every frame, so nothing of the last frame stays behind", () => {
    for (const { c, p } of all)
      for (const t of [0.5, 2.7, 9.3, 31.1]) {
        const r = new Raster(W, H);
        paint(r, { channel: c.id, program: p.id, since: 0, lines: ["Robot Atlas işini bitirdi"], lang: "en" }, t);
        let bare = 0;
        for (let i = 3; i < r.data.length; i += 4) if (r.data[i] !== 255) bare++;
        expect(bare, `${p.id} at ${t}`).toBe(0);
      }
  });

  it("moves: two moments of the same program differ", () => {
    for (const { c, p } of all) expect(differs(frame({ channel: c.id, program: p.id }, 4), frame({ channel: c.id, program: p.id }, 6.5)), p.id).toBeGreaterThan(20);
  });

  it("puts the channel bug in the channel colour in the top left corner", () => {
    for (const { c, p } of all) {
      const r = frame({ channel: c.id, program: p.id }, 5);
      expect(r.get(KIT.pad + 3, KIT.pad + 1), p.id).toEqual(LOOKS[c.id].main.map(Math.round));
    }
  });

  it("shows the program name at the start and the channel number while the channel is new", () => {
    const early = frame({ channel: "belgesel", program: "okyanus_derinlikleri" }, 1);
    const later = frame({ channel: "belgesel", program: "okyanus_derinlikleri" }, 5);
    const band = (r: Raster) => {
      let n = 0;
      for (let y = H - KIT.lowerH - 4; y < H - 4; y++) for (let x = 6; x < 40; x++) if (r.get(x, y).join() === LOOKS.belgesel.paper.join()) n++;
      return n;
    };
    expect(band(early)).toBeGreaterThan(20);
    expect(band(later)).toBe(0);
  });

  it("shows static for a moment right after the channel changes", () => {
    const r = frame({ channel: "film", program: "gece_treni" }, CARD.snow / 2);
    const grey = new Set<string>();
    for (let x = 0; x < W; x++) grey.add(r.get(x, 30).join());
    expect(grey.size).toBeGreaterThan(30);
  });

  it("reads the news headlines it is given, and draws them as text", () => {
    const a = frame({ channel: "haber", program: "ana_haber", lines: ["Robot Atlas raporunu bitirdi"] }, 3);
    const b = frame({ channel: "haber", program: "ana_haber", lines: ["Kolektif'te yeni bir oda açıldı"] }, 3);
    expect(differs(a, b)).toBeGreaterThan(30);
    const none = frame({ channel: "haber", program: "ana_haber", lines: [] }, 3);
    expect(differs(a, none)).toBeGreaterThan(30);
  });

  it("scrolls the news ticker through its whole text", () => {
    const lines = ["Robot Atlas raporunu bitirdi", "Kolektif'te Tasarım odasında yeni mesajlar var"];
    const band = (t: number) => {
      const r = frame({ channel: "haber", program: "ana_haber", lines }, t);
      const out: string[] = [];
      for (let x = 0; x < W; x++) out.push(r.get(x, H - 4).join());
      return out.join("|");
    };
    const seen = new Set<string>();
    for (let t = 3; t < 3 + 30; t += 0.5) seen.add(band(t));
    expect(seen.size).toBeGreaterThan(40);
    expect(band(3)).not.toEqual(band(3.5));
  });

  it("draws the planet weather it is given on the map and the week strip", () => {
    const cold = ["Kuzey Kıta|snow|-4", "Batı Denizi|rain|9", "Ekvator|cloud|20", "Doğu Kıta|wind|11", "Güney Adaları|storm|17"];
    const warm = ["Kuzey Kıta|sun|6", "Batı Denizi|sun|19", "Ekvator|sun|33", "Doğu Kıta|sun|24", "Güney Adaları|sun|28"];
    expect(parseWeather(cold)).toHaveLength(5);
    expect(parseWeather(["bozuk satır", "Ad|sun|x"])).toHaveLength(0);
    for (const program of ["gezegen_havasi", "haftalik_tahmin"]) expect(differs(frame({ channel: "hava_durumu", program, lines: cold }, 5), frame({ channel: "hava_durumu", program, lines: warm }, 5)), program).toBeGreaterThan(30);
  });

  it("falls back to the test card for a channel or program it does not know", () => {
    const r = frame({ channel: "nope", program: "nothing" }, 1);
    expect(r.get(2, 2)).toEqual(CARD.bars[0]);
  });
});
