import type { Vec3 } from "../../../character/pose";
import { CONSOLE, LEAF_GAP, LEAF_HANDLE, PANEL, RECYCLER, SCRUBBER } from "../../../items/makine/dims";
import { cutSeconds } from "../../play";
import type { Frame } from "../../frame";
import { smooth } from "../../sequence";
import { clamp01, lerp3 } from "../kit";
import { origin } from "../corridor/common";
import type { FxState, Info, Origin, Spot } from "../types";

export const ARM = {
  restR: [-0.2, 0.86, 0.04] as Vec3,
  restL: [0.2, 0.86, 0.04] as Vec3,
  elbowR: [-1, -0.7, -0.2] as Vec3,
  elbowL: [1, -0.7, -0.2] as Vec3,
  wristR: [0, 0, 0.2] as Vec3,
  wristL: [0, 0, -0.2] as Vec3,
};

export type Fx = Pick<FxState, "move" | "phase" | "t" | "cut" | "stopped" | "k">;

export function ease(t: number, a: number, b: number): number {
  return smooth(clamp01((t - a) / Math.max(1e-6, b - a)));
}

export function work(s: Spot, x: number, z: number, heading = s.look): Origin {
  const p = s.model(x, 0, z);
  return origin(p[0], p[2], heading);
}

export function point(s: Spot, x: number, y: number, z: number): Vec3 {
  return s.model(x, y, z);
}

export function hold(f: Frame, side: "L" | "R", p: Vec3, w = 1, elbow?: Vec3): Frame {
  if (w <= 0.001) return f;
  f.hands[side] = { p, w: Math.min(1, w), elbow: elbow ?? (side === "R" ? ARM.elbowR : ARM.elbowL), wrist: side === "R" ? ARM.wristR : ARM.wristL };
  return f;
}

export function rest(f: Frame, side: "L" | "R"): Vec3 {
  const local = side === "R" ? ARM.restR : ARM.restL;
  const c = Math.cos(f.heading);
  const s = Math.sin(f.heading);
  return [f.x + local[0] * c + local[2] * s, local[1], f.y - local[0] * s + local[2] * c];
}

export function reach(f: Frame, side: "L" | "R", target: Vec3, w: number, elbow?: Vec3): Frame {
  if (w <= 0.001) return f;
  return hold(f, side, lerp3(rest(f, side), target, clamp01(w)), 1, elbow);
}

export function lookAt(f: Frame, p: Vec3, w = 0.85): Frame {
  f.look = { p, w };
  return f;
}

export function exitSeconds(exit: number, info: Info): number {
  return info.cut ? cutSeconds({ exit }) : exit;
}

export function leafPoint(s: Spot, x0: number, w: number, zHinge: number, side: "L" | "R", angle: number, r: number, lz: number, y: number): Vec3 {
  const sign = side === "L" ? 1 : -1;
  const xh = side === "L" ? x0 : x0 + w;
  const x = xh + sign * (r * Math.cos(angle) - lz * Math.sin(angle));
  const z = zHinge + r * Math.sin(angle) + lz * Math.cos(angle);
  return point(s, x, y, z);
}

export function leafHalf(w: number): number {
  return w / 2 - LEAF_GAP / 2;
}

export const CUT_DOOR = 0.7;

function doorAngle(st: Fx, move: string, at: (phase: string, t: number) => number): number {
  if (st.move !== move || st.phase === "idle") return 0;
  if (st.phase === "exit" && st.cut) {
    const s = st.stopped;
    return (s ? at(s.phase, s.t) : 0) * (1 - smooth(clamp01((st.k - CUT_DOOR) / (1 - CUT_DOOR))));
  }
  return at(st.phase, st.t);
}

export const SCRUB = {
  enter: 13.0,
  loop: 5.0,
  exit: 3.0,
  q: 1.13,
  a: 1.0,
  b: 2.0,
  c: 1.05,
  marks: { step: [0, 0.8], grab: [0.8, 1.4], swing: [1.4, 2.3], free: [2.3, 2.8], stepIn: [2.6, 3.2], grip: [3.2, 3.6], pull: [3.6, 5.2], carry: [5.2, 6.7], push: [6.7, 7.9], fade: [7.55, 7.9], feed: [7.9, 8.5], take: [8.5, 8.9], out: [8.9, 10.2], back: [10.2, 11.6], insert: [11.6, 12.6], release: [12.6, 13.0] },
  hand: (60 * Math.PI) / 180,
  release: (40 * Math.PI) / 180,
  presses: [
    [0.4, 1.3],
    [1.3, 2.2],
    [2.8, 3.6],
    [3.6, 4.4],
  ] as [number, number][],
  close: { back: [0, 0.6], reach: [0.5, 0.9], pull: [0.9, 1.6], shut: [1.6, 2.0], home: [2.0, 3.0] },
  pull: 1.2,
  sink: 0.8,
};

export function scrubOrigins(s: Spot): { q: Origin; a: Origin; b: Origin; c: Origin; bc: Origin; cIn: Origin } {
  const hx = SCRUBBER.hatch.x0 + SCRUBBER.hatch.w / 2;
  return { q: work(s, hx, SCRUB.q), a: work(s, hx, SCRUB.a), b: work(s, hx, SCRUB.b), bc: work(s, SCRUBBER.port.x, SCRUB.b), c: work(s, SCRUBBER.port.x, SCRUB.b), cIn: work(s, SCRUBBER.port.x, SCRUB.c) };
}

function hatchAt(phase: string, t: number): number {
  const H = SCRUBBER.hatch;
  const M = SCRUB.marks;
  if (phase === "enter") {
    if (t < M.swing[0]) return 0;
    return H.open * ease(t, M.swing[0], M.swing[1]);
  }
  if (phase === "loop") return H.open;
  if (phase === "exit") {
    const C = SCRUB.close;
    if (t < C.pull[0]) return H.open;
    if (t < C.pull[1]) return H.open + (SCRUB.release - H.open) * ease(t, C.pull[0], C.pull[1]);
    return SCRUB.release * (1 - ease(t, C.shut[0], C.shut[1]));
  }
  return 0;
}

export function scrubHatch(st: Fx): number {
  return doorAngle(st, "scrubber_filter", hatchAt);
}

export function scrubLeaf(s: Spot, side: "L" | "R", angle: number, r: number, lz: number): Vec3 {
  const H = SCRUBBER.hatch;
  return leafPoint(s, H.x0, H.w, SCRUBBER.body.d / 2 + H.depth + 0.001, side, angle, r, lz, H.y0 + H.h * LEAF_HANDLE);
}

export type FilterShow = { home: "fresh" | "used" | "none"; port: number; homeFade: number };

function filterAt(phase: string, t: number): FilterShow {
  const M = SCRUB.marks;
  if (phase === "enter") {
    if (t < M.grip[1]) return { home: "used", port: 0, homeFade: 1 };
    if (t < M.insert[1]) return { home: "none", port: t >= M.feed[0] && t < M.take[1] ? ease(t, M.feed[0], M.feed[1]) : 0, homeFade: 1 };
  }
  return { home: "fresh", port: 0, homeFade: 1 };
}

export function scrubFilter(st: Fx): FilterShow {
  const rest: FilterShow = { home: "fresh", port: 0, homeFade: 1 };
  if (st.move !== "scrubber_filter" || st.phase === "idle") return rest;
  if (st.phase === "exit" && st.cut) {
    const s = st.stopped;
    const was = s ? filterAt(s.phase, s.t) : rest;
    const k = clamp01(st.k);
    if (was.home !== "none") return { ...was, port: was.port * (1 - k) };
    return { home: "fresh", port: was.port * (1 - k), homeFade: k };
  }
  return filterAt(st.phase, st.t);
}

export function filterOrigin(s: Spot, x: number, y: number, out: number): Vec3 {
  return point(s, x, y, SCRUBBER.body.d / 2 + 0.0065 + out);
}

export function filterGrip(s: Spot, x: number, y: number, out: number, side: "L" | "R"): Vec3 {
  const F = SCRUBBER.filter;
  return point(s, x + (side === "L" ? -0.1 : 0.1), y + F.h / 2 - 0.08, SCRUBBER.body.d / 2 + 0.0065 + out + 0.05);
}

export const PANEL_MOVE = {
  enter: 3.0,
  loop: 6.0,
  exit: 2.4,
  q: 0.74,
  a: 0.52,
  marks: { step: [0, 0.6], grab: [0.6, 1.1], swing: [1.1, 2.0], free: [2.0, 2.5], stepIn: [2.4, 3.0] },
  hand: (60 * Math.PI) / 180,
  release: (40 * Math.PI) / 180,
  flicks: [
    [0.3, 1.8, 2, 4],
    [1.9, 3.4, 2, 5],
    [3.5, 5.0, 2, 3],
  ] as [number, number, number, number][],
  meters: [4.6, 6.0] as [number, number],
  close: { back: [0, 0.5], reach: [0.4, 0.9], pull: [0.9, 1.6], shut: [1.6, 2.0], home: [1.8, 2.4] },
};

function panelAt(phase: string, t: number): number {
  const D = PANEL.door;
  const M = PANEL_MOVE.marks;
  if (phase === "enter") {
    if (t < M.swing[0]) return 0;
    return D.open * ease(t, M.swing[0], M.swing[1]);
  }
  if (phase === "loop") return D.open;
  if (phase === "exit") {
    const C = PANEL_MOVE.close;
    if (t < C.pull[0]) return D.open;
    if (t < C.pull[1]) return D.open + (PANEL_MOVE.release - D.open) * ease(t, C.pull[0], C.pull[1]);
    return PANEL_MOVE.release * (1 - ease(t, C.shut[0], C.shut[1]));
  }
  return 0;
}

export function panelDoor(st: Fx): number {
  return doorAngle(st, "power_check", panelAt);
}

export function panelLeaf(s: Spot, side: "L" | "R", angle: number, r: number, lz: number): Vec3 {
  const D = PANEL.door;
  return leafPoint(s, D.x0, D.w, PANEL.body.z + PANEL.body.d / 2 + D.frame + 0.001, side, angle, r, lz, D.y0 + D.h * LEAF_HANDLE);
}

export function panelLever(st: Pick<FxState, "move" | "phase" | "t">, row: number, col: number): number {
  if (st.move !== "power_check" || st.phase !== "loop") return 0;
  for (const [a, b, r, c] of PANEL_MOVE.flicks) if (r === row && c === col) return Math.sin(Math.PI * clamp01((st.t - a - 0.25) / (b - a - 0.5))) * PANEL.breakers.flick;
  return 0;
}

export function leverPoint(s: Spot, row: number, col: number, out = 0.03): Vec3 {
  const R = PANEL.breakers;
  const D = PANEL.door;
  const dx = D.x0 + D.w / 2;
  const x = dx - ((R.cols - 1) * (R.w + 0.03)) / 2 + col * (R.w + 0.03);
  const front = PANEL.body.z + PANEL.body.d / 2;
  return point(s, x, R.rows[row] + 0.02, front + 0.003 + R.d + R.lever[2] + out);
}

export const TANK = {
  enter: 2.0,
  loop: 6.0,
  exit: 1.5,
  at: 0.48,
  trace: [0.1, 2.5] as [number, number],
  valve: [2.6, 4.2] as [number, number],
  tap: [4.4, 5.8] as [number, number],
};

export function tankValve(st: Pick<FxState, "move" | "phase" | "t">): number {
  if (st.move !== "tank_check" || st.phase !== "loop") return 0;
  const [a, b] = TANK.valve;
  const k = clamp01((st.t - a - 0.35) / (b - a - 0.7));
  return RECYCLER.valve.turn * Math.sin(Math.PI * k);
}

export function tankFront(): number {
  return RECYCLER.tank.z + RECYCLER.tank.d / 2;
}

export const GAUGES = { enter: 0.8, loop: 9.0, exit: 0.8, scan: [0.2, 3.0] as [number, number], keys: [3.2, 5.0] as [number, number], point: [5.2, 6.9] as [number, number], knob: [7.0, 8.6] as [number, number], at: 0.24 };

export function deckPoint(s: Spot, x: number, zDeck: number, up: number): Vec3 {
  const K = CONSOLE.deck;
  const tilt = Math.atan2(K.high - K.low, K.front - K.back);
  const y0 = (K.low + K.high) / 2;
  const z0 = (K.front + K.back) / 2;
  const ly = K.t + up;
  return point(s, x, y0 + ly * Math.cos(tilt) - zDeck * Math.sin(tilt), z0 + ly * Math.sin(tilt) + zDeck * Math.cos(tilt));
}
