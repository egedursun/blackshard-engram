import { describe, expect, it } from "vitest";
import { MOVES } from "../../src/anim/kits";
import { bodiesFor, itemsFor } from "./harness";
import { ENCLOSED, pending } from "./pending";
import { FACE_VIEW } from "../../src/scene/face";
import { FACE_PHASES } from "./face-phases";
import { VIEW, seen, staged } from "./view";

const pick = process.env.MOVES ? new Set(process.env.MOVES.split(",")) : null;
const D = 180 / Math.PI;
const list = MOVES.filter((m) => m.group !== "robot" && !ENCLOSED.has(m.id) && (!pick || pick.has(m.id)));

describe("the live camera sees the face of every staged move at every copy, through the whole loop", () => {
  for (const m of list.filter(staged)) {
    it.skipIf(pending(m.id, "head"))(`${m.id} shows the face to the live camera`, () => {
      const problems: string[] = [];
      for (const item of itemsFor(m))
        for (const body of bodiesFor(m)) {
          const s = seen(m, item, body);
          if (s.frames && s.away > FACE_VIEW.glance + 1e-6) problems.push(`${item ?? "in place"} ${body}: face away from the camera for ${s.away.toFixed(2)} s (first at ${s.at.toFixed(2)} s; ${s.turned} of ${s.frames} frames over ${(FACE_VIEW.angle * D).toFixed(0)}°, eyes covered in ${s.covered}; mean ${(s.mean * D).toFixed(0)}°, worst ${(s.worst * D).toFixed(0)}°)`);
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

describe("a face turned away for part of a loop is a reasoned phase of one move", () => {
  it("lists a reason and a real part of the loop for every phase exception", () => {
    for (const [id, p] of Object.entries(FACE_PHASES)) {
      const m = MOVES.find((x) => x.id === id);
      expect(m, id).toBeTruthy();
      expect(p.reason.length, id).toBeGreaterThan(20);
      const ts = Array.from({ length: Math.ceil(m!.loop * VIEW.fps) }, (_, i) => i / VIEW.fps);
      const share = ts.filter((t) => p.during(t)).length / ts.length;
      expect(share, id).toBeGreaterThan(0);
      expect(share, id).toBeLessThan(1);
    }
  });
});
