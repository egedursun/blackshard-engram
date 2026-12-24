import { describe, expect, it } from "vitest";
import { MOVES } from "../../src/anim/kits";
import { bodiesFor, itemsFor } from "./harness";
import { ENCLOSED, pending } from "./pending";
import { VIEW, seen, staged } from "./view";

const pick = process.env.MOVES ? new Set(process.env.MOVES.split(",")) : null;
const D = 180 / Math.PI;
const list = MOVES.filter((m) => m.group !== "robot" && !ENCLOSED.has(m.id) && (!pick || pick.has(m.id)));

describe("the live camera sees the face of every staged move at every copy", () => {
  for (const m of list.filter(staged)) {
    it.skipIf(pending(m.id, "head"))(`${m.id} shows the face to the live camera`, () => {
      const problems: string[] = [];
      for (const item of itemsFor(m))
        for (const body of bodiesFor(m)) {
          const s = seen(m, item, body);
          if (s.frames && s.turned / s.frames > VIEW.share) problems.push(`${item ?? "in place"} ${body}: face turned more than ${(VIEW.turn * D).toFixed(0)}° from the camera in ${s.turned} of ${s.frames} loop frames (mean ${(s.mean * D).toFixed(0)}°, worst ${(s.worst * D).toFixed(0)}°)`);
        }
      expect(problems).toEqual([]);
    });
  }
});

describe("the item a character works never hides the head and torso from the live camera", () => {
  for (const m of list.filter((x) => x.item && x.group !== "general")) {
    it(`${m.id} stays in view at every copy`, () => {
      const problems: string[] = [];
      for (const item of itemsFor(m)) {
        if (!item) continue;
        const s = seen(m, item, bodiesFor(m)[0], true);
        if (s.frames && s.hidden / s.frames > VIEW.hidden) problems.push(`${item}: head and torso hidden behind the item in ${s.hidden} of ${s.frames} loop frames`);
      }
      expect(problems).toEqual([]);
    });
  }
});
