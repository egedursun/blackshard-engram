import { describe, expect, it } from "vitest";

import { leftWords, partOf, WORKED, workedLine } from "../src/panel/chore-work";
import { storyOf } from "../src/panel/story";

const cut = (name: string, done_ms: number, left_ms: number) => ({ kind: "chore", name, input: JSON.stringify({ type: name }), actor: "engram", status: "cut", result: JSON.stringify({ status: "cut", affects: "none", work: { done_ms, left_ms } }) });

describe("a chore cut midway in the activity log", () => {
  it("tells how much was done and how much is left, in Turkish and English", () => {
    expect(storyOf(cut("dishes", 22_800, 35_000), "tr")).toBe("Bulaşığın yarısını yıkadı, 35 saniyelik iş kaldı");
    expect(storyOf(cut("dishes", 22_800, 35_000), "en")).toBe("Washed half the dishes; 35 seconds of work left");
    expect(storyOf(cut("dust", 2_000, 21_202), "tr")).toBe("Eşyaların birazının tozunu aldı, 22 saniyelik iş kaldı");
    expect(storyOf(cut("trash", 6_000, 916), "en")).toBe("Took most of the trash out; 1 second of work left");
    expect(storyOf({ ...cut("dishes", 0, 0), result: JSON.stringify({ status: "cut" }) }, "tr")).toBe("Bulaşıkları yıkadı");
    expect(workedLine({ ...cut("dishes", 22_800, 35_000), status: "done" }, "tr")).toBeNull();
  });

  it("splits the work in thirds and counts what is left in whole seconds", () => {
    expect([partOf({ done_ms: 1, left_ms: 2 }), partOf({ done_ms: 1, left_ms: 1 }), partOf({ done_ms: 2, left_ms: 1 }), partOf({ done_ms: 9, left_ms: 1 })]).toEqual(["half", "half", "half", "most"]);
    expect(partOf({ done_ms: 1, left_ms: 9 })).toBe("some");
    expect([leftWords(1, "tr"), leftWords(1_000, "en"), leftWords(1_001, "en")]).toEqual(["1 saniyelik iş kaldı", "1 second of work left", "2 seconds of work left"]);
  });

  it("reads as natural Turkish for every chore and share", () => {
    for (const chore of Object.keys(WORKED)) {
      for (const [done, left] of [[1, 9_000], [5_000, 5_000], [9_000, 1]]) {
        const tr = workedLine(cut(chore, done, left), "tr")!;
        const en = workedLine(cut(chore, done, left), "en")!;
        expect(tr.endsWith(" iş kaldı"), tr).toBe(true);
        expect(en.endsWith(" left"), en).toBe(true);
        for (const line of [tr, en]) expect(/[{}]/.test(line), line).toBe(false);
        for (const w of tr.toLocaleLowerCase("tr-TR").split(/[^\p{L}]+/u)) expect(w.endsWith("mam") || w.endsWith("mem"), `${w}: ${tr}`).toBe(false);
      }
    }
  });
});
