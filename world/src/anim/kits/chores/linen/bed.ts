import * as THREE from "three";
import type { Vec3 } from "../../../../character/pose";
import { HEADBOARD_T, MATTRESS_TOP } from "../../../../items/private/bedroom";
import { G, mat, put } from "../../../../items/kit";
import { toLocal } from "../../../../items/place";
import { TONES } from "../../../../scene/theme";
import { headingOf, rightOf, type Point } from "../../../../layout";
import { blend, frame, type Frame } from "../../../frame";
import { ANKLE } from "../../../ik";
import { calmBody, nudge } from "../../../stance";
import { spotOf, stepBetween } from "../../kit";
import type { Ctx, FxState, Info, Live, MoveDef, Phase, Spot } from "../../types";
import { pivot } from "../../salon/common";
import { clamp01, lookTo, pt, seg, smooth, stand } from "../../private/util";
import { hump, mix, reachTo, seamed } from "./common";

export const MAKE_BED = {
  marks: [0, 0.8, 1.6, 2.6, 3.4, 4.2, 5.4, 6.0],
  enterMarks: [0, 0.5, 1.1, 2.3, 2.7],
  exitMarks: [0, 0.4, 1.6, 2.2],
  loop: 6.0,
  edge: 0.18,
  knee: { side: 0.08, ahead: 0.27, hips: -0.56, back: 0.0, foot: -0.05, sink: 0.1, spread: 0.11, toe: 0, lift: 0.12 },
  rest: { bow: 0.9, ahead: 0.2 },
  work: { bow: 1.55, reach: 1.75 },
  top: MATTRESS_TOP + 0.04,
  start: 0.62,
  fold: 0.28,
  spread: 0.2,
  sweep: { from: 0.28, to: 0.46, wide: 0.3 },
  pillow: { z: 0.3, up: 0.07, squash: 0.18, pulses: 2, spread: 0.13, shuffle: 0.18 },
  hand: 0.03,
};

const B = MAKE_BED;

export const MAKE_ENTER = B.enterMarks[B.enterMarks.length - 1];
export const MAKE_EXIT = B.exitMarks[B.exitMarks.length - 1];

type Geo = {
  s: Spot;
  faceBed: number;
  head: number;
  edge: Point;
  knee: Point;
  kneeZ: number;
  at: (dx: number, z: number, up?: number) => Vec3;
  duvet: number;
  pillowZ: number;
};

function geo(ctx: Ctx): Geo {
  const s = spotOf(ctx);
  const o = s.model(0, 0, 0);
  const ax = s.model(1, 0, 0);
  const az = s.model(0, 0, -1);
  const xd = { x: ax[0] - o[0], y: ax[2] - o[2] };
  const zd = { x: az[0] - o[0], y: az[2] - o[2] };
  const [sx] = toLocal(s.place, s.stand.x, s.stand.y);
  const side = sx >= 0 ? 1 : -1;
  const [px, pz] = toLocal(s.place, s.pose.x, s.pose.y);
  const kx = px + side * B.knee.side;
  const kz = pz - B.knee.ahead;
  const kw = s.model(kx, 0, kz);
  const ew = s.model(side * (s.place.w / 2 + B.edge), 0, kz);
  const head = headingOf(zd.x, zd.y);
  const r = rightOf(head);
  const right = r.x * xd.x + r.y * xd.y >= 0 ? 1 : -1;
  return {
    s,
    faceBed: headingOf(-side * xd.x, -side * xd.y),
    head,
    edge: pt(ew[0], ew[2]),
    knee: pt(kw[0], kw[2]),
    kneeZ: kz,
    at: (dx, z, up = 0) => s.model(kx + dx * right, B.top + up, z),
    duvet: -s.place.d / 2 + HEADBOARD_T + B.start,
    pillowZ: -s.place.d / 2 + HEADBOARD_T + B.pillow.z,
  };
}

function kneeling(g: Geo, t: number, bowK: number, shift = 0): Frame {
  const K = B.knee;
  const p = calmBody(t);
  p.hips = [0, K.hips, K.back];
  nudge(p, "hips", 0.42 * bowK);
  nudge(p, "spine", 0.22 * bowK);
  nudge(p, "chest", 0.12 * bowK);
  nudge(p, "head", -0.18 * bowK);
  const f = frame(g.knee.x + Math.sin(g.head) * shift, g.knee.y + Math.cos(g.head) * shift, g.head, p);
  f.rootY = MATTRESS_TOP - K.sink;
  f.feet = {
    L: { p: [K.spread, ANKLE, K.foot], knee: [0.1, -0.3, 1], toe: K.toe },
    R: { p: [-K.spread, ANKLE, K.foot], knee: [-0.1, -0.3, 1], toe: K.toe },
  };
  return f;
}

function palm(p: Vec3): Vec3 {
  return [p[0], p[1] + B.hand, p[2]];
}

function hands(f: Frame, l: Vec3, r: Vec3, w = 1): Frame {
  reachTo(f, "L", palm(l), w, { elbow: [1, -0.6, -0.2], wrist: [0.9, 0, 0] });
  reachTo(f, "R", palm(r), w, { elbow: [-1, -0.6, -0.2], wrist: [0.9, 0, 0] });
  return f;
}

function pair(g: Geo, z: number, spread: number, up = 0): [Vec3, Vec3] {
  return [g.at(-spread, z, up), g.at(spread, z, up)];
}

function restPair(g: Geo): [Vec3, Vec3] {
  return pair(g, g.kneeZ - B.rest.ahead, B.spread);
}

export function makeLoop(g: Geo, t: number): Frame {
  const { i, k } = seg(t, B.marks);
  const W = B.work;
  const lean = (a: number, b: number, q: number) => a + (b - a) * smooth(q);
  const edgeZ = g.duvet + 0.04;
  if (i === 0) {
    const f = kneeling(g, t, lean(B.rest.bow, W.reach, k));
    const r = restPair(g);
    const p = pair(g, edgeZ, B.spread);
    hands(f, mix(r[0], p[0], k, 0.06), mix(r[1], p[1], k, 0.06));
    lookTo(f, g.at(0, edgeZ), 0.6);
    return f;
  }
  if (i === 1 || i === 2) {
    const f = kneeling(g, t, i === 1 ? lean(W.reach, W.bow, k) : lean(W.bow, W.reach, k));
    const z = edgeZ + B.fold * (i === 1 ? smooth(k) : 1 - smooth(k));
    const p = pair(g, z, B.spread, (i === 1 ? 0.02 : 0.08) * hump(k, 0, 1));
    hands(f, p[0], p[1]);
    lookTo(f, g.at(0, z), 0.6);
    return f;
  }
  if (i === 3 || i === 4) {
    const S = B.sweep;
    const f = kneeling(g, t, lean(W.reach, W.bow, i === 3 ? clamp01(k / 0.3) : 1));
    const z = g.kneeZ - (i === 3 ? S.to : S.from);
    const across = Math.sin(Math.PI * 2 * k) * S.wide * (i === 3 ? 1 : -1);
    const from = pair(g, edgeZ, B.spread);
    const at = pair(g, z, B.spread * 0.8);
    const a = g.at(across, z);
    const c = g.at(0, z);
    const shift = (p: Vec3): Vec3 => [p[0] + a[0] - c[0], p[1], p[2] + a[2] - c[2]];
    if (i === 3 && k < 0.2) {
      const q = k / 0.2;
      hands(f, mix(from[0], shift(at[0]), q, 0.04), mix(from[1], shift(at[1]), q, 0.04));
    } else hands(f, shift(at[0]), shift(at[1]));
    lookTo(f, a, 0.6);
    return f;
  }
  const P = B.pillow;
  if (i === 5) {
    const go = smooth(clamp01(k / 0.2));
    const f = kneeling(g, t, W.reach, P.shuffle * go);
    const squash = Math.abs(Math.sin(Math.PI * P.pulses * clamp01((k - 0.2) / 0.6)));
    const pillow = pair(g, g.pillowZ, P.spread - 0.03 * squash, P.up);
    const prev = pair(g, g.kneeZ - B.sweep.from, B.spread * 0.8);
    hands(f, k < 0.2 ? mix(prev[0], pillow[0], go, 0.06) : pillow[0], k < 0.2 ? mix(prev[1], pillow[1], go, 0.06) : pillow[1]);
    lookTo(f, g.at(0, g.pillowZ, P.up), 0.6);
    return f;
  }
  const f = kneeling(g, t, lean(W.reach, B.rest.bow, k), P.shuffle * (1 - smooth(k)));
  const pillow = pair(g, g.pillowZ, P.spread, P.up);
  const r = restPair(g);
  hands(f, mix(pillow[0], r[0], k, 0.04), mix(pillow[1], r[1], k, 0.04));
  return f;
}

function standingAtEdge(g: Geo, t: number): Frame {
  return stand(g.edge, g.faceBed, t);
}

function climb(g: Geo, t: number, q: number): Frame {
  const f = blend(standingAtEdge(g, t), makeLoop(g, 0), smooth(q));
  const lift = Math.sin(Math.PI * clamp01(q)) * B.knee.lift;
  f.rootY = (f.rootY ?? 0) + lift * 0.4;
  const foot = f.feet.R;
  if (foot) foot.p = [foot.p[0], foot.p[1] + lift, foot.p[2]];
  return f;
}

function makeEnter(g: Geo, t: number): Frame {
  const { i, k } = seg(t, B.enterMarks);
  if (i === 0) return pivot(stand(g.s.stand, g.s.look, t), g.s.look, g.faceBed, k);
  if (i === 1) return stepBetween(stand(g.s.stand, g.faceBed, t), standingAtEdge(g, t), k);
  if (i === 2) return climb(g, t, k);
  return makeLoop(g, 0);
}

function makeExit(g: Geo, t: number): Frame {
  const { i, k } = seg(t, B.exitMarks);
  if (i === 0) return makeLoop(g, 0);
  if (i === 1) return climb(g, t, 1 - k);
  return stepBetween(standingAtEdge(g, t), stand(g.s.stand, g.faceBed, t), k);
}

function makeFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const g = geo(ctx);
  if (phase === "loop") return seamed((u) => makeLoop(g, u), B.marks)(t);
  if (phase === "enter") return seamed((u) => makeEnter(g, u), B.enterMarks)(t);
  if (info.cut) return stand(g.s.stand, g.faceBed, t);
  return seamed((u) => makeExit(g, u), B.exitMarks)(t);
}

export function bedSheet(st: Pick<FxState, "move" | "phase" | "t">): { fold: number; squash: number } {
  if (st.move !== "make_bed" || st.phase !== "loop") return { fold: 0, squash: 0 };
  const { i, k } = seg(st.t, B.marks);
  const fold = i === 1 ? smooth(k) : i === 2 ? 1 - smooth(k) : 0;
  const squash = i === 5 ? Math.abs(Math.sin(Math.PI * B.pillow.pulses * clamp01((k - 0.2) / 0.6))) : 0;
  return { fold, squash };
}

export function makeBedFx(live: Live): (st: FxState) => void {
  const place = live.place;
  const d = place.d;
  const top = -d / 2 + HEADBOARD_T + B.start;
  const T = TONES.bedroom;
  const linen = mat(T.linen, { rough: 0.85 });
  const duvet = mat(T.duvet, { rough: 0.9 });
  const w = place.w - 0.06;
  const sheet = put(live.overlay, G.box(1, 1, 1), linen, [0, MATTRESS_TOP + 0.042, top], { name: "fx.bed.sheet" });
  const roll = put(live.overlay, G.cyl(0.035, 0.035, w, 16), duvet, [0, MATTRESS_TOP + 0.06, top], { rot: [0, 0, Math.PI / 2], name: "fx.bed.roll" });
  sheet.visible = false;
  roll.visible = false;
  const pillows: { m: THREE.Object3D; base: THREE.Vector3 }[] = [];
  live.root.traverse((o) => {
    if (o.name === "bed.pillow") pillows.push({ m: o, base: o.scale.clone() });
  });
  return (st: FxState) => {
    const v = bedSheet(st);
    const off = B.fold * v.fold;
    sheet.visible = off > 0.01;
    roll.visible = off > 0.01;
    if (off > 0.01) {
      sheet.scale.set(w, 0.004, off);
      sheet.position.set(0, MATTRESS_TOP + 0.042, top + off / 2);
      roll.position.set(0, MATTRESS_TOP + 0.06, top + off);
    }
    for (const p of pillows) p.m.scale.set(p.base.x * (1 + 0.06 * v.squash), p.base.y * (1 - B.pillow.squash * v.squash), p.base.z);
  };
}

export const MAKE_BED_MOVE: MoveDef = {
  id: "make_bed",
  group: "chore",
  item: "bed",
  held: null,
  enter: MAKE_ENTER,
  loop: B.loop,
  exit: MAKE_EXIT,
  facing: "item",
  allow: [
    { body: /.*/, part: /^bed\.(mattress|piping|duvet|throw|pillow)$/ },
    { body: /^(foot|shin)\./, part: /^bed\.(frame|seam)$/ },
  ],
  frame: makeFrame,
};
