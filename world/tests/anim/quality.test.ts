import { describe, expect, it } from "vitest";
import { MOVES } from "../../src/anim/kits";
import { bodiesFor, itemsFor } from "./harness";
import { QUALITY, quality } from "./quality";
import { BENT_KNEES, CROUCH, ENCLOSED, FACE_DOWN, pending as isPending } from "./pending";

const pick = process.env.MOVES ? new Set(process.env.MOVES.split(",")) : null;
const D = 180 / Math.PI;

describe("every animation keeps human joint limits, faces the camera, shows the face and loops without a seam", () => {
  for (const m of MOVES.filter((x) => x.group !== "robot" && (!pick || pick.has(x.id)))) {
    const pending = { has: (rule: string) => isPending(m.id, rule) };
    it(`${m.id} meets the motion and staging rules`, () => {
      const problems: string[] = [];
      const item = itemsFor(m)[0];
      for (const body of bodiesFor(m)) {
        const q = quality(m, item, body);
        if (!pending.has("limits")) problems.push(...q.limits.filter((x) => !(BENT_KNEES[m.id] && x.startsWith("knee"))).map((x) => `${body}: ${x}`));
        if (!pending.has("squat") && !CROUCH.has(m.id)) problems.push(...q.squats.map((x) => `${body}: ${x}`));
        const staged = m.group === "tool" || m.group === "activity" || m.group === "idle_time" || m.group === "chore";
        if (staged && m.facing !== "free" && !pending.has("facing") && q.facing > QUALITY.facing) problems.push(`${body}: faces ${(q.facing * D).toFixed(0)}° away from the camera on average`);
        if (!pending.has("face") && !ENCLOSED.has(m.id) && !FACE_DOWN[m.id] && q.frames > 0 && q.occluded / q.frames > QUALITY.face) problems.push(`${body}: face hidden by its own item or props in ${q.occluded} of ${q.frames} loop frames`);
        if (!pending.has("seam") && q.seam > QUALITY.seam) problems.push(`${body}: loop seam jumps ${q.seam.toFixed(3)} m`);
      }
      expect(problems).toEqual([]);
    });
  }
});

describe("a move that hides the face by lying face-down is a reasoned exception", () => {
  it("lists a reason for every face-down move and only for moves that exist", () => {
    for (const [id, reason] of Object.entries(FACE_DOWN)) {
      expect(MOVES.some((m) => m.id === id), id).toBe(true);
      expect(reason.length, id).toBeGreaterThan(20);
    }
  });
});

describe("a standing move that bends its knees is a reasoned exception", () => {
  it("lists a reason for every bent-knee move and only for moves that exist", () => {
    for (const [id, reason] of Object.entries(BENT_KNEES)) {
      expect(MOVES.some((m) => m.id === id), id).toBe(true);
      expect(reason.length, id).toBeGreaterThan(20);
    }
  });
});
