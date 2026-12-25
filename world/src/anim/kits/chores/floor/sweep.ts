import { CLOSET } from "../../../../items/chores";
import { body, clamp01 } from "../../kit";
import { bow, standAt } from "../../salon/common";
import { smooth, toCam } from "../../private/util";
import { closetSide, hangZ, local, norm, sub3, type Tool } from "./common";
import type { Root, Work } from "./tooled";

export const SWEEP = {
  stroke: 1.6,
  push: 0.58,
  from: { x: -0.28, z: 0.36 },
  to: { x: 0.18, z: 0.56 },
  floor: 0.004,
  lift: 0.05,
  top: { x: -0.04, sway: 0.18, up: 1.18, out: 0.2 },
  bow: 0.2,
  toCam: 0.65,
  twist: 0.16,
  hips: 0.025,
  gripL: 1.26,
  gripR: 1.0,
  carryGrip: 0.62,
  lean: [-0.16, 1, 0.1] as [number, number, number],
  carryUp: 1.12,
};

const B = CLOSET.broom;

function phaseOf(t: number): { u: number; push: boolean; k: number } {
  const u = (((t % SWEEP.stroke) + SWEEP.stroke) % SWEEP.stroke) / SWEEP.stroke;
  if (u < SWEEP.push) return { u, push: true, k: smooth(u / SWEEP.push) };
  return { u, push: false, k: smooth((u - SWEEP.push) / (1 - SWEEP.push)) };
}

function across(t: number): number {
  const p = phaseOf(t);
  return p.push ? p.k : 1 - p.k;
}

export const sweepWork: Work = {
  id: "sweep",
  kind: "chore_broom",
  loop: SWEEP.stroke * 2,
  stop: "dining_table",
  grab: (closet) => {
    const y = CLOSET.hookY - B.len - B.bristle + 0.02;
    const home: Tool = { base: closet.model(B.x, y, hangZ(closet)), dir: [0, 1, 0], side: closetSide(closet) };
    return { home, grab: 0.78 };
  },
  carryGrip: SWEEP.carryGrip,
  hand: "L",
  lean: SWEEP.lean,
  carryUp: SWEEP.carryUp,
  root: (spot): Root => ({ x: spot.stand.x, y: spot.stand.y, heading: toCam(spot.look + Math.PI, SWEEP.toCam) }),
  body: (_spot, root, t) => {
    const f = standAt(root, root.heading, t);
    const a = across(t);
    bow(f, SWEEP.bow + 0.05 * Math.sin(Math.PI * a));
    f.body.joints.spine[1] += SWEEP.twist * (a - 0.5) * 2;
    f.body.joints.chest[1] += SWEEP.twist * 0.6 * (a - 0.5) * 2;
    f.body.hips = [f.body.hips[0] + SWEEP.hips * (a - 0.5) * 2, f.body.hips[1], f.body.hips[2]];
    return f;
  },
  tool: (_spot, f, t) => {
    const p = phaseOf(t);
    const a = across(t);
    const x = SWEEP.from.x + (SWEEP.to.x - SWEEP.from.x) * a;
    const z = SWEEP.from.z + (SWEEP.to.z - SWEEP.from.z) * a;
    const y = SWEEP.floor + (p.push ? 0 : SWEEP.lift * Math.sin(Math.PI * clamp01(p.k)));
    const base = body(f, [x, y, z]);
    const top = body(f, [SWEEP.top.x + SWEEP.top.sway * (a - 0.5), SWEEP.top.up, SWEEP.top.out]);
    return { base, dir: norm(sub3(top, base)), side: local(f, [0, 0, 1]) };
  },
  gripR: SWEEP.gripR,
  gripL: SWEEP.gripL,
};
