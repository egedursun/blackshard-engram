import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { buildCtx } from "../../src/anim/actor";
import { move } from "../../src/anim/kits";
import { boardDarts, stuckPose, throwTimes } from "../../src/anim/kits/gameroom/darts";
import { PALM } from "../../src/anim/ik";
import { worldJoint } from "../../src/anim/frame";
import { spot } from "../../src/anim/spots";
import { bodiesFor, runFor } from "./harness";

const ITEM = "dartboard_1";
const STEP = 1 / 60;
const HAND = 0.02;
const LAND = 0.005;
const ARC = 0.02;

describe("darts: thrown from the right hand on an arc into the board", () => {
  const m = move("darts");
  const s = spot(ITEM);
  for (const body of bodiesFor(m))
    it(`${body}: each dart stays in the right palm until it is released`, () => {
      const run = runFor(m, ITEM, { body, loops: 2 });
      const bad: string[] = [];
      for (const cycle of [0, 1])
        for (let k = 0; k < 3; k++) {
          const tt = throwTimes(s, cycle, k);
          const base = m.enter + m.loop * cycle;
          for (let t = base + tt.load + 0.02; t < base + tt.release - 0.01; t += STEP) {
            const af = run.actor.at(t);
            const h = af.held.find((x) => x.kind === `dart.${k}` && x.hand === "R");
            if (!h || !h.at) {
              bad.push(`cycle ${cycle} dart ${k} not in the right hand at ${t.toFixed(2)}`);
              continue;
            }
            const palm = worldJoint(af, "hand.R", [0, -PALM, 0]);
            const d = palm.distanceTo(new THREE.Vector3(...h.at));
            if (d > HAND) bad.push(`cycle ${cycle} dart ${k} ${d.toFixed(3)} m from the palm at ${t.toFixed(2)}`);
          }
        }
      expect(bad.slice(0, 10)).toEqual([]);
    });

  it("each dart flies an arc and sticks exactly where the board shows it", () => {
    const ctx = buildCtx(m, ITEM, { x: s.stand.x, y: s.stand.y, heading: s.look }, null, false);
    const bad: string[] = [];
    for (const cycle of [0, 1, 2])
      for (let k = 0; k < 3; k++) {
        const tt = throwTimes(s, cycle, k);
        const at = (t: number) => m.frame(ctx, "loop", t, { cycle, cut: false, from: null, stopped: null }).held.find((x) => x.kind === `dart.${k}` && x.hand === null);
        const a = at(tt.release + 1e-4);
        const z = at(tt.land - 1e-4);
        if (!a?.at || !z?.at) {
          bad.push(`cycle ${cycle} dart ${k} is not in flight`);
          continue;
        }
        const after = at(tt.land + 1e-3);
        if (after?.at && new THREE.Vector3(...after.at).distanceTo(new THREE.Vector3(...z.at)) > LAND) bad.push(`cycle ${cycle} dart ${k} still flies after landing`);
        const shown = boardDarts(s, { move: "darts", phase: "loop", t: tt.land + 1e-3, cycle, cut: false, stopped: null })[k];
        if (!shown.shown) bad.push(`cycle ${cycle} dart ${k} is not on the board after landing`);
        const stuck = stuckPose(s, shown.spot).at;
        const d = new THREE.Vector3(...z.at).distanceTo(new THREE.Vector3(...stuck));
        if (d > LAND) bad.push(`cycle ${cycle} dart ${k} lands ${d.toFixed(3)} m from its board spot`);
        const mid = at((tt.release + tt.land) / 2)!.at!;
        const chord = (a.at[1] + z.at[1]) / 2;
        if (mid[1] - chord < ARC) bad.push(`cycle ${cycle} dart ${k} flies flat (${(mid[1] - chord).toFixed(3)} m above the chord)`);
      }
    expect(bad).toEqual([]);
  });
});
