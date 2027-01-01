import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { inSlice } from "./slice";

// A long suite split into slice files (`<name>.<i>.test.ts`, see slice.ts) still runs every one of its tests: the
// slices of a list take every item once, and every split suite has all of its slice files, none twice.
describe("split suites run every test once", () => {
  it("takes every item of a list in exactly one slice", () => {
    const list = Array.from({ length: 23 }, (_, i) => i);
    for (const of of [1, 2, 3, 7, 12, 30]) {
      const seen = Array.from({ length: of }, (_, k) => inSlice(list, { index: k + 1, of })).flat();
      expect(seen.sort((a, b) => a - b), `${of} slices`).toEqual(list);
    }
    expect(inSlice(list)).toEqual(list);
  });

  it("has every slice file of every split suite", () => {
    const slices = new Map<string, { index: number; of: number }[]>();
    for (const dir of [__dirname, join(__dirname, "..", "live")])
    for (const f of readdirSync(dir)) {
      const m = /^(.+)\.(\d+)\.test\.ts$/.exec(f);
      if (!m) continue;
      const call = /suite\(\{ index: (\d+), of: (\d+) \}\)/.exec(readFileSync(join(dir, f), "utf8"));
      expect(call, f).not.toBeNull();
      expect(Number(call![1]), f).toBe(Number(m[2]));
      const name = join(dir, m[1]);
      slices.set(name, [...(slices.get(name) ?? []), { index: Number(call![1]), of: Number(call![2]) }]);
    }
    expect(slices.size).toBeGreaterThan(0);
    for (const [name, list] of slices) {
      const of = list[0].of;
      expect(list.every((s) => s.of === of), name).toBe(true);
      expect(list.map((s) => s.index).sort((a, b) => a - b), name).toEqual(Array.from({ length: of }, (_, i) => i + 1));
      expect(readFileSync(`${name}.ts`, "utf8"), name).toContain(`Split into ${of} slices`);
    }
  });
});
