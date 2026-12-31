import { CLOSET } from "../../../../items/chores";
import { clamp01, plantedStep } from "../../kit";
import { bow, crouchTo, facingTo, standAt } from "../../salon/common";
import { smooth } from "../../private/util";
import type { Spot } from "../../types";
import { norm, sub3, type Tool } from "./common";
import type { Root, Work } from "./tooled";

export const DUST = {
  levels: [1.22, 1.6, 0.84],
  backs: [0.36, 0.3, 0.5],
  center: -0.22,
  // The body's place along the shelf from the wiped middle: in enough from the shelf's side that a hat's brim, the
  // head bowed in toward the shelf, stays clear of the side panel's front edge.
  offset: -0.07,
  span: 2.6,
  move: 1.2,
  wipe: 0.15,
  inset: 0.02,
  lift: 0.06,
  out: 0.12,
  above: 0.07,
  palm: 0.06,
  low: { crouch: 0.6, bow: 0.3 },
  raise: { from: 0.9, to: 1.6, top: 0 },
  bow: 0.12,
  grip: 0.046,
  carryGrip: 0.046,
  lean: [0, 1, 0] as [number, number, number],
};

function front(spot: Spot): number {
  return spot.place.d / 2;
}

function along(spot: Spot): [number, number, number] {
  return norm(sub3(spot.model(1, 0, 0), spot.model(0, 0, 0)));
}

function rootAt(spot: Spot, i: number): Root {
  const p = spot.model(DUST.center + DUST.offset, 0, front(spot) + DUST.backs[i]);
  const c = spot.model(DUST.center + DUST.offset, 0, 0);
  return { x: p[0], y: p[2], heading: facingTo({ x: p[0], y: p[2] }, c) };
}

function stageOf(t: number): { index: number; level: number; next: number; k: number; wipe: number; moving: number; out: number; lift: number } {
  const n = DUST.levels.length;
  const total = DUST.span * n;
  const u = ((t % total) + total) % total;
  const i = Math.min(n - 1, Math.floor(u / DUST.span));
  const v = u - i * DUST.span;
  const moving = v > DUST.span - DUST.move ? smooth((v - (DUST.span - DUST.move)) / DUST.move) : 0;
  const w = clamp01(v / (DUST.span - DUST.move));
  const m = clamp01(v > DUST.span - DUST.move ? (v - (DUST.span - DUST.move)) / DUST.move : 0);
  const out = smooth(clamp01(m / 0.3)) * (1 - smooth(clamp01((m - 0.7) / 0.3)));
  const k = smooth(clamp01((m - 0.3) / 0.4));
  const lift = DUST.lift * (smooth(clamp01(m / 0.3)) - smooth(clamp01((m - 0.7) / 0.3)));
  return { index: i, level: DUST.levels[i], next: DUST.levels[(i + 1) % n], k, wipe: Math.sin(w * Math.PI * 2), moving, out, lift };
}

function lowness(h: number): number {
  return clamp01((1.0 - h) / (1.0 - DUST.levels[2]));
}

export const dustWork: Work = {
  id: "dust",
  kind: "chore_cloth",
  loop: DUST.span * DUST.levels.length,
  stop: "bookshelf",
  grab: (closet) => {
    const L = CLOSET;
    const home: Tool = { base: closet.model(L.cloth.x, L.low.y + 0.02, 0), dir: [0, 1, 0], side: norm(sub3(closet.model(1, 0, 0), closet.model(0, 0, 0))) };
    return { home, grab: DUST.grip };
  },
  carryGrip: DUST.carryGrip,
  hand: "R",
  lean: DUST.lean,
  root: (spot): Root => rootAt(spot, 0),
  body: (spot, _root, t) => {
    const s = stageOf(t);
    const a = rootAt(spot, s.index);
    const b = rootAt(spot, (s.index + 1) % DUST.levels.length);
    const h = s.level + (s.next - s.level) * s.k;
    const low = lowness(h);
    const from = standAt(a, a.heading, t);
    const to = standAt(b, b.heading, t);
    if (lowness(s.level) > 0) from.feet = crouchTo(standAt(a, a.heading, t), 1).feet;
    if (lowness(s.next) > 0) to.feet = crouchTo(standAt(b, b.heading, t), 1).feet;
    const f = plantedStep(from, to, s.moving);
    const feet = f.feet;
    if (low > 0) crouchTo(f, low * DUST.low.crouch);
    f.feet = feet;
    bow(f, DUST.bow + low * DUST.low.bow);
    f.body.joints.spine[1] += 0.08 * s.wipe * (1 - s.moving);
    return f;
  },
  tool: (spot, _f, t) => {
    const s = stageOf(t);
    const h = s.level + (s.next - s.level) * s.k;
    const x = DUST.center + DUST.wipe * s.wipe * (1 - s.moving);
    const base = spot.model(x, h + s.lift, front(spot) - DUST.inset + DUST.out * s.out);
    return { base, dir: [0, 1, 0], side: along(spot) };
  },
  gripR: DUST.grip,
  gripL: null,
  elbow: (_h, t) => {
    const s = stageOf(t);
    const h = s.level + (s.next - s.level) * s.k;
    const up = clamp01((h - DUST.raise.from) / (DUST.raise.to - DUST.raise.from));
    return [-0.9, -1 + (DUST.raise.top + 1) * up, -0.25];
  },
  offset: (spot) => {
    const o = spot.model(0, 0, 0);
    const f = spot.model(0, 0, 1);
    return [(f[0] - o[0]) * DUST.palm, 0, (f[2] - o[2]) * DUST.palm];
  },
  approach: (spot) => {
    const o = spot.model(0, 0, 0);
    const f = spot.model(0, 0, 1);
    return [(f[0] - o[0]) * DUST.out, DUST.above, (f[2] - o[2]) * DUST.out];
  },
};
