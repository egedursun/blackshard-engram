import { describe, expect, it } from "vitest";

import { HANDED, handedLine, leftWords, partOf, WORKED, workedLine } from "../src/panel/chore-work";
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

const handed = (name: string, status: string, result: object | null = null, bay = 2) => ({ kind: "chore", name, actor: "robot", status, input: JSON.stringify({ type: name, robot: true, bay }), result: result ? JSON.stringify(result) : null });

describe("a chore handed to a robot in the activity log", () => {
  it("reads as one sentence: the hand-off, then what the robot did, in Turkish and English", () => {
    expect(storyOf(handed("dishes", "done", { status: "done" }), "tr")).toBe("Bulaşığı robota verdi · “Robot 3” yıkadı");
    expect(storyOf(handed("dishes", "done", { status: "done" }), "en")).toBe("Handed the dishes to a robot · “Robot 3” washed them");
    expect(storyOf(handed("trash", "running"), "tr")).toBe("Çöpü robota verdi · “Robot 3” çöpü atıyor");
    expect(storyOf(handed("trash", "running"), "en")).toBe("Handed the trash to a robot · “Robot 3” is taking it out");
    expect(storyOf(handed("dishes", "cut", { status: "cut", work: { done_ms: 22_800, left_ms: 35_000 } }), "tr")).toBe("Bulaşığı robota verdi · “Robot 3” bulaşığın yarısını yıkadı, 35 saniyelik iş kaldı");
    expect(storyOf(handed("dishes", "cut", { status: "cut", work: { done_ms: 22_800, left_ms: 35_000 } }), "en")).toBe("Handed the dishes to a robot · “Robot 3” washed half the dishes; 35 seconds of work left");
    expect(storyOf(handed("clean_bathroom", "cancelled"), "tr")).toBe("Banyoyu robota verdi · “Robot 3” başlamadan yuvasına döndü");
    expect(storyOf({ ...handed("sweep", "done"), input: '{"type":"sweep"}' }, "tr")).toBe("Süpürmeyi robota verdi · “adsız robot” salonu süpürdü");
    expect(storyOf({ ...handed("sweep", "done"), input: '{"type":"sweep"}' }, "en")).toBe("Handed the sweeping to a robot · “unnamed robot” swept the living room");
    expect(handedLine({ name: "coffee", status: "done" }, "tr", "Robot 1")).toBeNull();
  });

  it("has every chore's words in both languages, as natural Turkish with no -mam/-mem and no slot left open", () => {
    expect(Object.keys(HANDED).sort()).toEqual(Object.keys(WORKED).sort());
    for (const chore of Object.keys(HANDED)) {
      for (const status of ["running", "done", "cut", "cancelled"]) {
        for (const lang of ["tr", "en"] as const) {
          const line = storyOf(handed(chore, status, status === "cut" ? { status, work: { done_ms: 5_000, left_ms: 5_000 } } : null, 0), lang);
          expect(line.includes(" · “Robot 1” "), line).toBe(true);
          expect(/[{}]/.test(line), line).toBe(false);
          if (lang === "tr") for (const w of line.toLocaleLowerCase("tr-TR").split(/[^\p{L}]+/u)) expect(w.endsWith("mam") || w.endsWith("mem"), `${w}: ${line}`).toBe(false);
        }
      }
    }
  });
});
