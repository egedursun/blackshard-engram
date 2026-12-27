import type * as THREE from "three";
import { HOBBY_DIMS } from "../../../items/hobby/rules";
import { WHEEL } from "../../../items/hobby/stations";
import { making } from "../../../hobby/state";
import { blend, toRoot, type Frame } from "../../frame";
import { nudge, plantedFeet } from "../../stance";
import { SEAT_HEIGHT } from "../../../items/furniture";
import { rise } from "../seat";
import { smooth } from "../../sequence";
import { bump, clamp01, plantedStep, seated, spotOf, standing } from "../kit";
import type { Ctx, FxState, Info, Kit, Live, MoveDef, Phase } from "../types";
import { active, builtIn, builtOf, local, outFade, wave } from "./common";

export const POTTERY = {
  loop: 24,
  enter: 3.4,
  exit: 3.0,
  straddle: 0.3,
  feet: { forward: 0.16, spread: 0.36, tucked: 0.1, wide: 0.42 },
  steps: { widen: 0.16, walk: 0.52, down: 0.8 },
  leave: { rise: 0.42, back: 0.8 },
  cutSteps: { rise: 0.45, back: 0.85 },
  knee: [0.55, 0.15, 1] as [number, number, number],
  lean: { spine: 0.54, chest: 0.3, head: 0.06 },
  palm: 0.03,
  spin: 5.5,
  marks: { center: 0.22, pull: 0.66, shape: 0.88 },
  pulls: 3,
  lump: { r: [0.08, 0.085, 0.085, 0.08, 0.07, 0.052], h: 0.09 },
  shapes: {
    vase: { r: [0.048, 0.068, 0.074, 0.058, 0.034, 0.04], h: 0.22 },
    bowl: { r: [0.055, 0.075, 0.09, 0.098, 0.1, 0.1], h: 0.09 },
    cup: { r: [0.04, 0.045, 0.047, 0.049, 0.05, 0.05], h: 0.095 },
    jug: { r: [0.055, 0.068, 0.072, 0.06, 0.045, 0.05], h: 0.18 },
    plate: { r: [0.08, 0.11, 0.12, 0.122, 0.124, 0.124], h: 0.032 },
    teapot: { r: [0.052, 0.072, 0.08, 0.074, 0.055, 0.034], h: 0.13 },
  } as Record<string, { r: number[]; h: number }>,
};

export type Profile = { r: number[]; h: number };

export function profile(work: string, k: number): Profile {
  const a = POTTERY.lump;
  const b = POTTERY.shapes[work] ?? POTTERY.shapes.vase;
  const q = smooth(clamp01(k));
  return { r: a.r.map((r, i) => r + (b.r[i] - r) * q), h: a.h + (b.h - a.h) * q };
}

export function radiusAt(p: Profile, y: number): number {
  const n = p.r.length;
  const i = Math.min(n - 1, Math.max(0, Math.floor((y / Math.max(p.h, 1e-3)) * n)));
  return p.r[i];
}

function hands(ctx: Ctx, f: Frame, t: number, info: Info, phase: Phase): Frame {
  const s = spotOf(ctx);
  const M = POTTERY;
  const work = making("pottery")?.work ?? "vase";
  const p = profile(work, builtIn(pottery, phase, t, info));
  const base = s.model(0, WHEEL.clayAt, WHEEL.center(s.place.d));
  const c = toRoot(f, base);
  const dist = Math.hypot(c[0], c[2]);
  const k = t / M.loop;
  const mk = M.marks;
  let y = p.h * 0.5;
  let inside = 0;
  let squeeze = 0;
  if (k < mk.center) {
    y = p.h * 0.6 + 0.01 * wave(t, 1.6);
    squeeze = 0.006 * (1 + wave(t, 0.8));
  } else if (k < mk.pull) {
    const q = (k - mk.center) / (mk.pull - mk.center);
    const pull = (q * M.pulls) % 1;
    y = p.h * (0.42 + 0.54 * smooth(pull));
    squeeze = 0.004;
  } else if (k < mk.shape) {
    const q = (k - mk.pull) / (mk.shape - mk.pull);
    y = p.h * (0.75 + 0.1 * wave(q * 2, 1));
    inside = bump(q, 0, 1, 0.6);
  } else {
    const q = (k - mk.shape) / (1 - mk.shape);
    y = p.h * (0.85 - 0.4 * smooth(q));
  }
  const r = radiusAt(p, y);
  const hy = base[1] + y;
  const out = r + M.palm - squeeze;
  const lean = M.lean;
  nudge(f.body, "spine", lean.spine);
  nudge(f.body, "chest", lean.chest + 0.02 * wave(t, 4.2));
  nudge(f.body, "head", lean.head);
  f.hands.L = { p: local(f, out, hy, dist), w: 1, elbow: [0.7, -0.8, -0.2], wrist: [0.2, -0.5, 0.2] };
  const rIn = Math.max(0.01, r - M.palm - 0.01);
  const ry = hy + inside * (p.h - y + 0.02) * 0.5;
  const rx = -(out * (1 - inside) + rIn * 0.3 * inside);
  f.hands.R = { p: local(f, rx, ry, dist - 0.01 * inside), w: 1, elbow: [-0.7, -0.8, -0.2], wrist: [0.2, 0.5, -0.2] };
  f.look = { p: [base[0], base[1] + p.h * 0.6, base[2]], w: 1 };
  return f;
}

function seatOf(ctx: Ctx): { x: number; y: number; heading: number } {
  const s = spotOf(ctx);
  const p = s.model(0, 0, WHEEL.seat(s.place.d));
  return { x: p[0], y: p[2], heading: s.poseLook };
}

function wide(x: number, y: number, heading: number, t: number): Frame {
  const f = standing(x, y, heading, t);
  f.feet = plantedFeet(POTTERY.straddle, 0);
  return f;
}

function sat(ctx: Ctx, t: number, info: Info, phase: Phase): Frame {
  const p = seatOf(ctx);
  const f = seated({ ...p, height: SEAT_HEIGHT, feet: POTTERY.feet.forward, spread: POTTERY.feet.spread }, t);
  return hands(ctx, splay(f), t, info, phase);
}

function perched(ctx: Ctx, t: number): Frame {
  const p = seatOf(ctx);
  return splay(seated({ ...p, height: SEAT_HEIGHT, feet: POTTERY.feet.tucked, spread: POTTERY.feet.wide }, t));
}

function splay(f: Frame): Frame {
  const K = POTTERY.knee;
  for (const side of ["L", "R"] as const) {
    const foot = f.feet[side];
    if (foot) foot.knee = [side === "L" ? K[0] : -K[0], K[1], K[2]];
  }
  return f;
}

function potteryFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  const p = seatOf(ctx);
  const E = POTTERY.enter;
  const X = POTTERY.exit;
  const S = POTTERY.steps;
  const narrow = (tt: number) => standing(s.stand.x, s.stand.y, p.heading, tt);
  if (phase === "loop") return sat(ctx, t, info, "loop");
  if (phase === "enter") {
    const k = clamp01(t / E);
    if (k < S.widen) return plantedStep(narrow(t), wide(s.stand.x, s.stand.y, p.heading, t), k / S.widen);
    if (k < S.walk) return plantedStep(wide(s.stand.x, s.stand.y, p.heading, t), wide(p.x, p.y, p.heading, t), (k - S.widen) / (S.walk - S.widen));
    if (k < S.down) return blend(wide(p.x, p.y, p.heading, t), perched(ctx, t), smooth((k - S.walk) / (S.down - S.walk)));
    return blend(perched(ctx, t), sat(ctx, 0, info, "loop"), smooth((k - S.down) / (1 - S.down)));
  }
  const k = clamp01(t / X);
  const st = info.stopped;
  const early = info.cut && st && st.phase === "enter" && st.t / E < S.walk;
  if (early) {
    const from = info.from;
    const here = from ? standing(from.x, from.y, p.heading, t) : wide(s.stand.x, s.stand.y, p.heading, t);
    if (from) here.feet = from.feet;
    const back = POTTERY.cutSteps.back;
    if (k < back) return plantedStep(here, wide(s.stand.x, s.stand.y, p.heading, t), k / back);
    return plantedStep(wide(s.stand.x, s.stand.y, p.heading, t), narrow(t), (k - back) / (1 - back));
  }
  const R = info.cut ? POTTERY.cutSteps : POTTERY.leave;
  if (k < R.rise * 0.5) return blend(sat(ctx, 0, info, "loop"), perched(ctx, t), smooth(k / (R.rise * 0.5)));
  if (k < R.rise) return rise(perched(ctx, t), wide(p.x, p.y, p.heading, t), (k - R.rise * 0.5) / (R.rise * 0.5));
  if (k < R.back) return plantedStep(wide(p.x, p.y, p.heading, t), wide(s.stand.x, s.stand.y, p.heading, t), (k - R.rise) / (R.back - R.rise));
  return plantedStep(wide(s.stand.x, s.stand.y, p.heading, t), narrow(t), (k - R.back) / (1 - R.back));
}

export const pottery: MoveDef = {
  id: "pottery",
  group: "idle_time",
  item: "pottery_wheel",
  held: null,
  enter: POTTERY.enter,
  loop: POTTERY.loop,
  exit: POTTERY.exit,
  facing: "pose",
  exitBlend: 0.2,
  allow: [
    { body: /^(hips|thigh)/, part: /^stool\.(cushion|seat)$/ },
    { body: /^hand\.[LR]$/, part: /^wheel\.clay/ },
  ],
  frame: potteryFrame,
};

export function potteryFx(live: Live) {
  const head = live.part("wheel.head");
  const clay = live.part("wheel.clay");
  const rings: THREE.Object3D[] = [];
  for (let k = 0; k < HOBBY_DIMS.wheel.clay; k++) {
    const r = live.part(`wheel.clay.${k}`);
    if (r) rings.push(r);
  }
  const R0 = 0.07;
  return (st: FxState) => {
    const on = active(st, ["pottery"]);
    const seated = on && (st.phase === "loop" || (st.phase === "enter" && st.k > 0.75) || (st.phase === "exit" && st.k < 0.25 && !st.cut));
    if (head) head.rotation.y = seated ? st.time * POTTERY.spin : 0;
    if (!clay) return;
    const k = on ? builtOf(pottery, st) : 0;
    const shown = on && (st.phase !== "enter" || st.k > 0.6);
    clay.visible = shown;
    if (!shown) return;
    clay.rotation.y = head ? head.rotation.y : 0;
    const p = profile(making("pottery")?.work ?? "vase", k);
    const fade = outFade(st);
    const ring = p.h / rings.length;
    rings.forEach((m, i) => {
      m.scale.set((p.r[i] / R0) * fade, (ring / HOBBY_DIMS.wheel.clayH) * fade, (p.r[i] / R0) * fade);
      m.position.y = (i + 0.5) * ring * fade;
    });
  };
}

export const POTTERY_KIT: Kit = { kind: "pottery_wheel", face: 1.4, open: 1, moves: [pottery], fx: potteryFx };
