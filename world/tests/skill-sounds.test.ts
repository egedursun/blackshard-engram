import { readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import local from "../src/panel/games/skill3d/sounds.json";
import { SOUNDS } from "../src/panel/games/pool/rules";
import { BOWL_SOUNDS } from "../src/panel/games/bowling/rules";

type Entry = (typeof local)[number];
const list = local as Entry[];
const dir = new URL("../public/sfx-games/", import.meta.url);
const SHARED = ["pool-strike-1", "pool-strike-2", "pool-clack", "step-wood-1", "step-wood-2", "step-wood-3", "step-wood-4"];

describe("the pool and bowling sounds", () => {
  it("ships every file it lists as Ogg Opus, with its source, licence check, evidence and changes", () => {
    expect(list.length).toBeGreaterThan(0);
    for (const s of list) {
      const bytes = readFileSync(new URL(s.file, dir));
      expect(bytes.subarray(0, 4).toString(), s.id).toBe("OggS");
      expect(bytes.includes(Buffer.from("OpusHead")), s.id).toBe(true);
      expect(statSync(new URL(s.file, dir)).size, s.id).toBe(s.bytes);
      expect(s.licence, s.id).toBe("CC0 1.0");
      expect(s.source, s.id).toMatch(/^https:\/\/freesound\.org\/people\/[^/]+\/sounds\/\d+\/$/);
      expect(s.checked, s.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(s.evidence.length, s.id).toBeGreaterThan(10);
      expect(s.changes.length, s.id).toBeGreaterThan(10);
    }
  });

  it("is levelled to the world's loudness and peak, and joins its loop without a click", () => {
    for (const s of list) {
      expect(s.peak, s.id).toBeLessThanOrEqual(-1.5);
      if (s.lufs !== null) {
        expect(s.lufs, s.id).toBeLessThanOrEqual(-19);
        expect(s.trim, s.id).toBeCloseTo(Math.min(4, 10 ** ((-20 - s.lufs) / 20)), 3);
      } else expect(s.trim, s.id).toBe(1);
      if (s.loop) expect(s.seam_db!, s.id).toBeLessThanOrEqual(0);
      else expect(s.seam_db, s.id).toBeNull();
    }
  });

  it("credits every file in the folder notice and plays only sounds that exist", () => {
    const notice = readFileSync(new URL("NOTICE", dir), "utf8");
    for (const s of list) expect(notice, s.id).toContain(s.source);
    const ids = new Set([...list.map((s) => s.id), ...SHARED]);
    for (const id of [...Object.values(SOUNDS), ...Object.values(BOWL_SOUNDS)].flat()) expect(ids.has(id), id).toBe(true);
  });
});
