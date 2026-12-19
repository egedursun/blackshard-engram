import { readFileSync } from "node:fs";
import path from "node:path";

import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { BrainStats } from "@/lib/api";
import { installCanvas } from "@/test/canvas";

import { BRAIN_META, CAT_POINTS, CAT_UNITS, LIFE_CAPS, REGIONS, REGION_POINTS, REPLAY_ORDER, TOTAL_POINTS } from "./catalog";
import { computeFill, percentLabel, regionTitle } from "./fill";
import { decode, generate, type BrainData } from "./generate";
import type { CardPerson } from "./share-card";

const engine = vi.hoisted(() => ({ view: null as unknown }));

vi.mock("./engine", () => ({ createBrain: () => engine.view }));
vi.mock("./data", () => ({ loadBrain: async () => ({ mesh: {}, cortex: {}, deep: {} }) }));

afterEach(() => setDeviceLanguage("tr"));

const empty: BrainStats = { answered: {}, experienceWords: 0, writingWords: 0, memories: 0, photos: 0, videos: 0, audios: 0, people: 0, anecdotes: 0, voice: false, face: false, body: false, dna: false, lastExport: null };

describe("catalog", () => {
  test("every category belongs to exactly one region", () => {
    const cats = REGIONS.flatMap((r) => r.cats).sort((a, b) => a - b);
    expect(cats).toEqual(Array.from({ length: BRAIN_META.ncat }, (_, i) => i + 1));
    expect(REPLAY_ORDER.flat().sort((a, b) => a - b)).toEqual(cats);
    expect(TOTAL_POINTS).toBe(Object.values(REGION_POINTS).reduce((s, n) => s + n, 0));
    expect(CAT_POINTS).toHaveLength(BRAIN_META.ncat + 1);
  });
});

describe("computeFill", () => {
  test("an empty profile is empty everywhere with a hint for each region", () => {
    const fill = computeFill(null, "");
    expect(fill.overall).toBe(0);
    expect(fill.units.every((u) => u === 0)).toBe(true);
    expect(fill.regions).toHaveLength(REGIONS.length);
    expect(fill.regions.every((r) => r.hint !== null && r.fraction === 0)).toBe(true);
  });

  test("question regions fill linearly and cap at their size", () => {
    setDeviceLanguage("en");
    const fill = computeFill({ ...empty, answered: { C01: 1000, C02: 63 } }, "");
    const c01 = fill.regions.find((r) => r.region.key === "C01")!;
    const c02 = fill.regions.find((r) => r.region.key === "C02")!;
    expect(c01.fraction).toBe(1);
    expect(c01.hint).toBeNull();
    expect(c02.fraction).toBeCloseTo(63 / 189);
    expect(fill.units[9]).toBe(63);
    expect(c01.detail).toContain("187");
    expect(regionTitle(c01)).toBe(`C01 · ${c01.short}`);
  });

  test("life regions grow with the square root of their cap", () => {
    const fill = computeFill({ ...empty, memories: LIFE_CAPS.memories / 4, photos: LIFE_CAPS.photos * 2, experienceWords: LIFE_CAPS.experienceWords, writingWords: 1, videos: 30, audios: 25, people: 200, anecdotes: 0 }, "");
    const by = (k: string) => fill.regions.find((r) => r.region.key === k)!;
    expect(by("memories").fraction).toBeCloseTo(0.5);
    expect(by("photos").fraction).toBe(1);
    expect(by("experiences").fraction).toBe(1);
    expect(by("writings").fraction).toBeGreaterThan(0);
    expect(by("videos").fraction).toBe(1);
    expect(by("audio").fraction).toBeCloseTo(0.5);
    expect(by("people").fraction).toBeCloseTo(0.5);
    expect(regionTitle(by("memories"))).toBe(by("memories").name);
  });

  test("clones are all or nothing and show when they are being prepared", () => {
    setDeviceLanguage("en");
    const busy = computeFill(empty, "face,body,dna");
    for (const key of ["face", "body", "dna"]) {
      const r = busy.regions.find((x) => x.region.key === key)!;
      expect(r.preparing).toBe(true);
      expect(r.hint).toBeNull();
      expect(busy.pulse[r.region.cats[0]]).toBe(1);
    }
    expect(busy.regions.find((x) => x.region.key === "dna")!.detail).toBe(t.brain.fill.analysing);
    const done = computeFill({ ...empty, voice: true, face: true, body: true, dna: true }, "face");
    for (const key of ["voice", "face", "body", "dna"]) {
      const r = done.regions.find((x) => x.region.key === key)!;
      expect([r.fraction, r.preparing, r.detail]).toEqual([1, false, t.brain.fill.ready]);
    }
  });

  test("a full profile is completely full", () => {
    const answered = Object.fromEntries(REGIONS.filter((r) => r.group === "questions").map((r) => [r.key, r.units]));
    const full = computeFill({ ...empty, answered, experienceWords: 1e9, writingWords: 1e9, memories: 1e9, photos: 1e9, videos: 1e9, audios: 1e9, people: 1e9, anecdotes: 1e9, voice: true, face: true, body: true, dna: true }, "");
    expect(full.overall).toBeCloseTo(1);
    expect(full.regions.every((r) => r.hint === null)).toBe(true);
    expect(full.units.slice(1)).toEqual(CAT_UNITS.slice(1));
  });

  test("percent labels never round a started region down to zero or up to full", () => {
    setDeviceLanguage("en");
    expect([percentLabel(0), percentLabel(-1), percentLabel(0.001), percentLabel(0.999), percentLabel(1), percentLabel(2), percentLabel(0.456)]).toEqual(["0%", "0%", "1%", "99%", "100%", "100%", "45%"]);
  });
});

describe("generate", () => {
  let buffer: ArrayBuffer;
  let data: BrainData;

  beforeAll(() => {
    const file = readFileSync(path.join(process.cwd(), "public/brain/brain.bin"));
    buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
    data = generate(buffer.slice(0));
  }, 60_000);

  test("decodes unit normals for every vertex", () => {
    const mesh = decode(buffer.slice(0));
    expect(mesh.V).toHaveLength(BRAIN_META.nv * 3);
    expect(mesh.SD).toHaveLength(BRAIN_META.ncat);
    for (let i = 0; i < mesh.N.length; i += 3 * 997) {
      const l = Math.hypot(mesh.N[i], mesh.N[i + 1], mesh.N[i + 2]);
      expect(l === 0 || Math.abs(l - 1) < 1e-4).toBe(true);
    }
  });

  test("places every point in a category with a fill unit inside its range", () => {
    const total = data.cortex.C.length + data.deep.C.length;
    expect(total).toBeGreaterThan(0.95 * CAT_POINTS.reduce((s, n) => s + n, 0));
    for (const set of [data.cortex, data.deep]) {
      for (let i = 0; i < set.C.length; i += 101) {
        const cat = set.C[i];
        expect(cat).toBeGreaterThanOrEqual(1);
        expect(cat).toBeLessThanOrEqual(BRAIN_META.ncat);
        expect(set.T[i]).toBeGreaterThanOrEqual(0);
        expect(set.T[i]).toBeLessThan(CAT_UNITS[cat]);
        expect(set.D[i]).toBeGreaterThanOrEqual(0);
        expect(set.D[i]).toBeLessThanOrEqual(1);
      }
    }
    expect(data.deep.C.length).toBeGreaterThan(0);
  });

  test("is deterministic", { timeout: 60_000 }, () => {
    const again = generate(buffer.slice(0));
    expect(again.cortex.P.slice(0, 300)).toEqual(data.cortex.P.slice(0, 300));
    expect(again.deep.R.slice(0, 100)).toEqual(data.deep.R.slice(0, 100));
  });
});

describe("share card", () => {
  const person: CardPerson = { id: "abcd1234ffff", name: "ilknur şahin", since: new Date(2026, 0, 1).getTime(), photo: null, crop: null };

  function view() {
    return { setActive: vi.fn(), resize: vi.fn(), setFill: vi.fn(), setOrb: vi.fn(), capture: vi.fn(), dispose: vi.fn() };
  }

  async function render(lang: "tr" | "en", stats: BrainStats | null, who = person) {
    setDeviceLanguage(lang);
    const { renderShareCard } = await import("./share-card");
    engine.view = view();
    Object.defineProperty(document, "fonts", { configurable: true, value: { ready: Promise.resolve() } });
    vi.spyOn(window, "Image").mockImplementation(function (this: { onerror?: () => void }) {
      queueMicrotask(() => this.onerror?.());
      return this as unknown as HTMLImageElement;
    } as never);
    const canvas = installCanvas({ alpha: (x, y, w, h) => (x > w / 4 && x < (3 * w) / 4 && y > h / 4 && y < (3 * h) / 4 ? 255 : 0) });
    const blob = await renderShareCard(computeFill(stats, ""), stats, who, new Date(2026, 0, 10));
    const texts = canvas.contexts.flatMap((c) => c.texts.map((x) => x.text));
    return { blob, texts, canvas, view: engine.view as ReturnType<typeof view> };
  }

  test.each(["tr", "en"] as const)("writes the identity, metrics and every view label in %s", async (lang) => {
    const stats = { ...empty, answered: { C01: 10, C02: 5 }, memories: 7, experienceWords: 100, writingWords: 23, photos: 2, videos: 1, audios: 1, people: 4, voice: true };
    const { blob, texts, view: v } = await render(lang, stats);
    expect(blob.type).toBe("image/png");
    const C = t.brain.share.card;
    expect(texts).toContain("ilknur şahin");
    expect(texts).toContain(lang === "tr" ? "İŞ" : "IŞ");
    expect(texts).toContain(C.number("ABCD-1234"));
    expect(texts).toContain("10");
    for (const label of Object.values(C.views)) expect(texts).toContain(label);
    expect(texts).toContain("15");
    expect(texts).toContain("123");
    expect(texts).toContain(C.cloneNames.voice);
    expect(texts).toContain(C.slogan);
    expect(v.capture).toHaveBeenCalledTimes(6);
    expect(v.dispose).toHaveBeenCalled();
  });

  test("a missing WebGL context fails clearly", async () => {
    setDeviceLanguage("en");
    const { renderShareCard } = await import("./share-card");
    engine.view = null;
    installCanvas();
    await expect(renderShareCard(computeFill(null, ""), null, person)).rejects.toThrow("webgl");
  });

  test("a photo is drawn instead of initials and a long name is shrunk", async () => {
    const photo = { width: 400, height: 300, close: () => undefined } as unknown as ImageBitmap;
    const { texts, canvas } = await render("en", null, { ...person, name: "Bartholomew Maximilian Featherstonehaugh-Worthington", photo });
    expect(texts).not.toContain("BM");
    expect(canvas.contexts.some((c) => c.images.includes(photo))).toBe(true);
    const nameFonts = canvas.contexts.flatMap((c) => c.texts.filter((x) => x.text.startsWith("Bartholomew")).map((x) => x.font));
    expect(nameFonts[0]).toMatch(/^740 32px/);
  });
});
