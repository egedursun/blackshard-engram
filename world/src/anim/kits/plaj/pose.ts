import type { Vec3 } from "../../../character/pose";
import { toRoot, toWorld, type Frame } from "../../frame";
import { smooth } from "../../sequence";
import { clamp01 } from "../kit";
import { nudge } from "../../stance";
import { kneelTo } from "../salon/common";

// Down on one knee and leaning out over it to reach something low ahead (k 0..1): the house's kneel with the hips
// and the back bent forward from it, so the shoulders come down and out over the hand's target.
export function kneelReach(f: Frame, k: number, lean = 1): Frame {
  kneelTo(f, k);
  nudge(f.body, "hips", 0.42 * k * lean);
  nudge(f.body, "spine", 0.3 * k * lean);
  nudge(f.body, "chest", 0.12 * k * lean);
  nudge(f.body, "head", -0.22 * k * lean);
  return f;
}

// Turning on the spot from facing h0 to h1 in two steps (q 0..1): the left foot lifts and is set down turned over
// the first half, the right over the second, while the other stays planted where it stood and as it was turned (its
// yaw held against the body's), so no sole ever slides on the boards.
export function stepTurn(f: Frame, h0: number, h1: number, q: number): Frame {
  const d = Math.atan2(Math.sin(h1 - h0), Math.cos(h1 - h0));
  const h = h0 + d * smooth(clamp01(q));
  const base = { ...f, heading: h0 };
  const end = { ...f, heading: h0 + d };
  const out: Frame = { ...f, heading: h, feet: { ...f.feet } };
  for (const [side, from] of [
    ["L", 0],
    ["R", 0.5],
  ] as const) {
    const foot = f.feet[side];
    if (!foot) continue;
    const wa = toWorld(base, foot.p);
    const wb = toWorld(end, foot.p);
    const u = clamp01((q - from) * 2);
    const s = smooth(u);
    const w: Vec3 = [wa[0] + (wb[0] - wa[0]) * s, wa[1] + 0.06 * Math.sin(Math.PI * u), wa[2] + (wb[2] - wa[2]) * s];
    // The foot's own turn in the world: as it stood until it lifts, as at the end once set down.
    const yaw = h0 + d * s;
    out.feet[side] = { ...foot, p: toRoot(out, w), yaw: (foot.yaw ?? 0) + (yaw - h) };
  }
  return out;
}
