import type { Vec3 } from "../../../character/pose";
import { rightOf } from "../../../layout";
import { blend, toRoot, toWorld, type Frame } from "../../frame";
import { angleLerp } from "../../path";
import { clamp01, smooth } from "../kit";

export const STEPS = { lift: 0.05, full: 0.05, stride: 0.38, turn: 1.05, lateral: 0.02 };

export type Spot2 = { x: number; y: number; heading: number };

function wrap(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

export function stepTo(a: Frame, b: Frame, k: number): Frame {
  const q = clamp01(k);
  if (q <= 0) return a;
  if (q >= 1) return b;
  const f = blend(a, b, smooth(q));
  const r = rightOf(a.heading);
  const lateral = (b.x - a.x) * r.x + (b.y - a.y) * r.y;
  const turn = wrap(b.heading - a.heading);
  const lead = lateral < -STEPS.lateral || (Math.abs(lateral) <= STEPS.lateral && turn > 0) ? "L" : "R";
  const order = [lead, lead === "R" ? "L" : "R"] as const;
  order.forEach((side, i) => {
    const fa = a.feet[side];
    const fb = b.feet[side];
    if (!fa || !fb) return;
    const u = clamp01(q * 2 - i);
    const e = smooth(u);
    const wa = toWorld(a, fa.p);
    const wb = toWorld(b, fb.p);
    const ya = a.heading + (fa.yaw ?? 0);
    const yb = b.heading + (fb.yaw ?? 0);
    const spin = wrap(yb - ya);
    const travel = Math.hypot(wb[0] - wa[0], wb[2] - wa[2]) + Math.abs(spin) * 0.1;
    const h = STEPS.lift * Math.min(1, travel / STEPS.full);
    const w: Vec3 = [wa[0] + (wb[0] - wa[0]) * e, wa[1] + (wb[1] - wa[1]) * e + h * Math.sin(Math.PI * u), wa[2] + (wb[2] - wa[2]) * e];
    f.feet[side] = { ...(e < 0.5 ? fa : fb), p: toRoot(f, w), yaw: wrap(ya + spin * e - f.heading) };
  });
  return f;
}

export function stepPath(points: Spot2[], k: number, make: (o: Spot2) => Frame): Frame {
  const legs: Spot2[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const n = Math.max(1, Math.ceil(Math.max(Math.hypot(b.x - a.x, b.y - a.y) / STEPS.stride, Math.abs(wrap(b.heading - a.heading)) / STEPS.turn)));
    for (let j = 1; j <= n; j++) {
      const s = j / n;
      legs.push({ x: a.x + (b.x - a.x) * s, y: a.y + (b.y - a.y) * s, heading: angleLerp(a.heading, b.heading, s) });
    }
  }
  const segs = legs.length - 1;
  const q = clamp01(k) * segs;
  const i = Math.min(segs - 1, Math.floor(q));
  if (segs <= 0) return make(points[0]);
  return stepTo(make(legs[i]), make(legs[i + 1]), q - i);
}
