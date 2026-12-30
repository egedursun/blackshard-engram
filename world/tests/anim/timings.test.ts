import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { TOOL_TURN_MAX, TOOL_TURN_MIN, animations, validate } from "../../src/anim/animations";
import { ALIASES, CONTINUES, EK_B, EXTRA_IDS, IN_PLACE, MULTI_STOP, shipped } from "../../src/anim/ekb";
import { MOVES, hasMove, move } from "../../src/anim/kits";
import { CUT_MAX, cutSeconds } from "../../src/anim/play";
import { timingJson, type Entry } from "../../src/anim/timings";
import { house } from "../../src/house";
import { useStation } from "../station-setup";

// The swim's edges table reads the beach's lanes (kits/tablet/swim.ts), so the station is registered first.
useStation();

const file = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "assets", "animations.json");

describe("timing table (spec 16)", () => {
  const previous = (JSON.parse(readFileSync(file, "utf8")) as { animations: Entry[] }).animations;
  if (process.env.UPDATE_ANIMATIONS === "1") writeFileSync(file, timingJson(MOVES, previous));

  it("is generated from the move definitions", () => {
    expect(readFileSync(file, "utf8")).toBe(timingJson(MOVES, previous));
  });

  it("has an animation and a timing entry for every shipped Ek B line, and a timing entry for every tool", () => {
    const ids = new Set(animations.map((a) => a.id));
    expect(EK_B.filter((l) => shipped(l) && !hasMove(l.id)).map((l) => l.id)).toEqual([]);
    expect(EK_B.filter((l) => (shipped(l) || l.group === "tool") && !ids.has(l.id)).map((l) => l.id)).toEqual([]);
    expect(EXTRA_IDS.filter((l) => !ids.has(l.id)).map((l) => l.id)).toEqual([]);
  });

  it("counts every Ek B section", () => {
    const by = (s: string) => EK_B.filter((l) => l.section === s).length;
    expect(by("B.0")).toBe(18);
    expect(EK_B.filter((l) => l.group === "activity")).toHaveLength(13);
    expect(EK_B.filter((l) => l.group === "idle_time")).toHaveLength(108);
    expect(EK_B.filter((l) => l.group === "chore")).toHaveLength(15);
    expect(EK_B.filter((l) => l.group === "tool")).toHaveLength(106);
    expect(EK_B.filter((l) => l.group === "robot")).toHaveLength(12);
    expect(new Set(EK_B.map((l) => l.id)).size).toBe(EK_B.length);
  });

  it("puts every line on the item the spec names", () => {
    for (const l of EK_B.filter((x) => hasMove(x.id))) {
      const m = move(l.id);
      expect(m.item, l.id).toBe(l.item);
      expect(m.group, l.id).toBe(l.group);
      if (l.item && l.item !== IN_PLACE) expect(house.items.some((i) => i.item === l.item), l.id).toBe(true);
    }
  });

  it("is valid and keeps every tool cycle between 2 and 4 seconds", () => {
    expect(validate(animations)).toEqual([]);
    for (const m of MOVES.filter((x) => x.group === "tool")) {
      expect(m.loop, m.id).toBeGreaterThanOrEqual(TOOL_TURN_MIN);
      expect(m.loop, m.id).toBeLessThanOrEqual(TOOL_TURN_MAX);
    }
  });

  it("gives every move an exit and a cut of at most one second", () => {
    for (const m of MOVES) {
      expect(m.loop, m.id).toBeGreaterThan(0);
      expect(m.enter, m.id).toBeGreaterThanOrEqual(0);
      expect(m.exit, m.id).toBeGreaterThan(0);
      expect(cutSeconds(m), m.id).toBeLessThanOrEqual(CUT_MAX);
    }
  });

  it("lists the multi-stop moves with their stops", () => {
    for (const [id, stops] of Object.entries(MULTI_STOP)) if (hasMove(id)) expect(move(id).stops, id).toEqual(stops);
    for (const [alias, target] of Object.entries(ALIASES)) expect(EK_B.some((l) => l.id === target), alias).toBe(true);
    for (const id of CONTINUES) expect(hasMove(id), id).toBe(false);
  });
});
