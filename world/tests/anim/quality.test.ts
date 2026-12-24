import { describe, expect, it } from "vitest";
import { MOVES } from "../../src/anim/kits";
import { bodiesFor, itemsFor } from "./harness";
import { QUALITY, quality } from "./quality";
import { CROUCH, DESK_FACING, ENCLOSED, pending as isPending } from "./pending";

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
        if (!pending.has("limits")) problems.push(...q.limits.map((x) => `${body}: ${x}`));
        if (!pending.has("squat") && !CROUCH.has(m.id)) problems.push(...q.squats.map((x) => `${body}: ${x}`));
        const staged = m.group === "tool" || m.group === "activity" || m.group === "idle_time";
        if (staged && m.facing !== "free" && !pending.has("facing") && !DESK_FACING.has(m.id) && q.facing > QUALITY.facing) problems.push(`${body}: faces ${(q.facing * D).toFixed(0)}° away from the camera on average`);
        if (!pending.has("face") && !ENCLOSED.has(m.id) && q.frames > 0 && q.occluded / q.frames > QUALITY.face) problems.push(`${body}: face hidden by its own item or props in ${q.occluded} of ${q.frames} loop frames`);
        if (!pending.has("seam") && q.seam > QUALITY.seam) problems.push(`${body}: loop seam jumps ${q.seam.toFixed(3)} m`);
      }
      expect(problems).toEqual([]);
    });
  }
});
