import type { Vec3 } from "../../../character/pose";
import type { Point } from "../../../layout";
import { blend, toRoot, toWorld, type Foot, type Frame } from "../../frame";
import { ANKLE } from "../../ik";
import { angleLerp } from "../../path";
import { smooth } from "../../sequence";

// Moving between two standing postures on planted feet: the root and the body ease from one to the other while each
// foot stays where it stands on the floor until its turn, then steps (lifted, never sliding) to where the second
// posture puts it. Feet that do not move stay exactly where they are.

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

// The two feet's step slots never overlap: one foot is always on the floor.
export const STEP = { lift: 0.07, still: 0.015, first: [0.04, 0.48] as [number, number], second: [0.52, 0.96] as [number, number], stride: 0.45 };

function worldFeet(f: Frame): Partial<Record<"L" | "R", { p: Vec3; foot: Foot; yaw: number }>> {
  const out: Partial<Record<"L" | "R", { p: Vec3; foot: Foot; yaw: number }>> = {};
  for (const side of ["L", "R"] as const) {
    const ft = f.feet[side];
    if (!ft) continue;
    const w = toWorld(f, ft.p);
    out[side] = { p: [w[0], w[1] + (f.rootY ?? 0), w[2]], foot: ft, yaw: f.heading + (ft.yaw ?? 0) };
  }
  return out;
}

// `a` to `b` at k in [0, 1]. A foot that travels farther than a step takes that many steps (alternating with the other).
export function stepBlend(a: Frame, b: Frame, k: number, lead?: "L" | "R"): Frame {
  const q = clamp01(k);
  const f = blend(a, b, smooth(q));
  f.x = a.x + (b.x - a.x) * smooth(q);
  f.y = a.y + (b.y - a.y) * smooth(q);
  f.heading = angleLerp(a.heading, b.heading, smooth(q));
  f.rootY = (a.rootY ?? 0) + ((b.rootY ?? 0) - (a.rootY ?? 0)) * smooth(q);
  const wa = worldFeet(a);
  const wb = worldFeet(b);
  const far = (s: "L" | "R") => (wa[s] && wb[s] ? Math.hypot(wb[s]!.p[0] - wa[s]!.p[0], wb[s]!.p[2] - wa[s]!.p[2]) + Math.abs(wb[s]!.p[1] - wa[s]!.p[1]) : 0);
  const first = lead ?? (far("L") >= far("R") ? "L" : "R");
  const n = Math.max(1, Math.ceil(Math.max(far("L"), far("R")) / STEP.stride));
  const feet: Frame["feet"] = {};
  for (const side of ["L", "R"] as const) {
    const A = wa[side];
    const B = wb[side];
    if (!A || !B) {
      if (f.feet[side]) feet[side] = f.feet[side];
      continue;
    }
    const moves = far(side) > STEP.still;
    let p: Vec3 = A.p;
    let yaw = A.yaw;
    let toe = A.foot.toe ?? 0;
    if (moves) {
      // Step j of n for this foot runs in its slot; the lead foot's slots come first in each pair.
      const order = side === first ? 0 : 1;
      const slot = 1 / n;
      let done = 0;
      let lift = 0;
      for (let j = 0; j < n; j++) {
        const w = order === 0 ? STEP.first : STEP.second;
        const u = clamp01((q - (j + w[0]) * slot) / ((w[1] - w[0]) * slot));
        done += smooth(u) / n;
        lift = Math.max(lift, Math.sin(Math.PI * u));
      }
      // A foot going up (onto a rail) rises early, one coming down leaves its height late, so it clears the rail; a
      // step along the floor lifts over it.
      const dy = B.p[1] - A.p[1];
      const ahead = (B.p[0] - A.p[0]) * Math.sin(b.heading) + (B.p[2] - A.p[2]) * Math.cos(b.heading) > 0.05;
      const yk = ahead && dy > 0.05 ? 1 - (1 - done) * (1 - done) : dy < -0.05 && !ahead ? done * done : done;
      const arc = Math.abs(dy) > 0.05 ? 0 : STEP.lift * lift;
      p = [A.p[0] + (B.p[0] - A.p[0]) * done, A.p[1] + dy * yk + arc, A.p[2] + (B.p[2] - A.p[2]) * done];
      yaw = angleLerp(A.yaw, B.yaw, done);
      toe = toe + ((B.foot.toe ?? 0) - toe) * done;
    } else {
      p = [A.p[0] + (B.p[0] - A.p[0]) * smooth(q), A.p[1] + (B.p[1] - A.p[1]) * smooth(q), A.p[2] + (B.p[2] - A.p[2]) * smooth(q)];
      yaw = angleLerp(A.yaw, B.yaw, smooth(q));
      toe = toe + ((B.foot.toe ?? 0) - toe) * smooth(q);
    }
    const knee = A.foot.knee && B.foot.knee ? ([0, 1, 2].map((i) => A.foot.knee![i] + (B.foot.knee![i] - A.foot.knee![i]) * smooth(q)) as Vec3) : (B.foot.knee ?? A.foot.knee);
    const r = toRoot({ x: f.x, y: f.y, heading: f.heading }, p);
    feet[side] = { p: [r[0], p[1] - (f.rootY ?? 0), r[2]], knee, yaw: yaw - f.heading, toe };
  }
  f.feet = feet;
  return f;
}

// A foot planted at a world floor point (x, y), turned to `heading`, for a frame (its local coordinates).
export function footAt(f: Frame, side: "L" | "R", at: Point, heading: number, extra: Partial<Foot> = {}, height = 0): Foot {
  const r = toRoot(f, [at.x, 0, at.y]);
  return { p: [r[0], ANKLE + height - (f.rootY ?? 0), r[2]], knee: [side === "L" ? 0.12 : -0.12, 0, 1], yaw: heading - f.heading, ...extra };
}
