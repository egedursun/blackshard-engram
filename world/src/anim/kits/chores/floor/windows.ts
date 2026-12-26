import { CLOSET } from "../../../../items/chores";
import { body, clamp01 } from "../../kit";
import { bow, facingTo, standAt } from "../../salon/common";
import { smooth } from "../../private/util";
import type { Spot } from "../../types";
import { add3, closetSide, norm, scale3, sub3, type Tool } from "./common";
import type { Root, Work } from "./tooled";

export const WINDOW = {
  stroke: 1.6,
  down: 0.62,
  top: 1.62,
  bottom: 1.08,
  columns: [-0.18, 0.18],
  away: 0.62,
  shift: -0.12,
  hand: { side: -0.08, top: 1.42, low: 1.06, below: 0.12, ahead: 0.32 },
  rise: 0.2,
  pane: 0.006,
  touch: 0.003,
  lift: 0.06,
  grip: 0.4,
  take: 0.2,
  reachIn: 0.2,
  bow: 0.3,
  carryGrip: 0.36,
  lean: [-0.1, 1, 0.1] as [number, number, number],
};

const S = CLOSET.squeegee;

function frame(spot: Spot) {
  const o = spot.model(0, 0, WINDOW.pane);
  const n = norm(sub3(spot.model(0, 0, 1), spot.model(0, 0, 0)));
  const along = norm(sub3(spot.model(1, 0, 0), spot.model(0, 0, 0)));
  const st = [spot.stand.x, 0, spot.stand.y] as [number, number, number];
  const lateral = (st[0] - o[0]) * along[0] + (st[2] - o[2]) * along[2];
  return { o, n, along, lateral };
}

function strokeOf(t: number): { col: number; h: number; off: number } {
  const n = WINDOW.columns.length;
  const total = WINDOW.stroke * n;
  const u = ((t % total) + total) % total;
  const i = Math.min(n - 1, Math.floor(u / WINDOW.stroke));
  const v = (u - i * WINDOW.stroke) / WINDOW.stroke;
  const a = WINDOW.columns[i];
  const b = WINDOW.columns[(i + 1) % n];
  if (v < WINDOW.down) {
    const k = smooth(v / WINDOW.down);
    return { col: a, h: WINDOW.top + (WINDOW.bottom - WINDOW.top) * k, off: 0 };
  }
  const k = smooth((v - WINDOW.down) / (1 - WINDOW.down));
  return { col: a + (b - a) * k, h: WINDOW.bottom + (WINDOW.top - WINDOW.bottom) * k, off: Math.sin(Math.PI * k) };
}

export const windowsWork: Work = {
  id: "windows",
  kind: "chore_squeegee",
  loop: WINDOW.stroke * WINDOW.columns.length,
  stop: "glass_wall",
  grab: (closet) => {
    const home: Tool = { base: closet.model(S.x, S.hook - S.len - 0.02, -closet.place.d / 2 + CLOSET.wall / 2 + S.back), dir: [0, 1, 0], side: closetSide(closet) };
    return { home, grab: WINDOW.take, step: WINDOW.reachIn };
  },
  carryGrip: WINDOW.carryGrip,
  hand: "R",
  lean: WINDOW.lean,
  root: (spot): Root => {
    const g = frame(spot);
    const p = add3(add3(g.o, scale3(g.along, g.lateral + WINDOW.shift)), scale3(g.n, WINDOW.away));
    return { x: p[0], y: p[2], heading: facingTo({ x: p[0], y: p[2] }, add3(g.o, scale3(g.along, g.lateral + WINDOW.shift))) };
  },
  body: (_spot, root, t) => {
    const f = standAt(root, root.heading, t);
    const s = strokeOf(t);
    const low = clamp01((WINDOW.top - s.h) / (WINDOW.top - WINDOW.bottom));
    bow(f, WINDOW.bow * low);
    f.body.joints.spine[1] += 0.12 * (s.col / WINDOW.columns[1]);
    return f;
  },
  tool: (spot, f, t) => {
    const g = frame(spot);
    const s = strokeOf(t);
    const base = add3(add3(add3(g.o, scale3(g.along, g.lateral + s.col)), scale3(g.n, WINDOW.touch + WINDOW.lift * s.off)), [0, s.h, 0]);
    const H = WINDOW.hand;
    const want = body(f, [H.side, Math.min(H.top, Math.max(H.low, s.h - H.below)), H.ahead]);
    const raw = sub3(want, base);
    const slide = raw[0] * g.along[0] + raw[2] * g.along[2];
    const flat: [number, number, number] = [raw[0] - g.along[0] * slide, raw[1], raw[2] - g.along[2] * slide];
    const level = Math.hypot(flat[0], flat[2]);
    const dir = norm([flat[0], Math.min(flat[1], level * WINDOW.rise), flat[2]]);
    return { base, dir, side: g.along };
  },
  gripR: WINDOW.grip,
  gripL: null,
};
