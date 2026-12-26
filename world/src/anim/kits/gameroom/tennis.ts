import * as THREE from "three";
import type { Pose, Vec3 } from "../../../character/pose";
import { fade } from "../../../fx/glow";
import { PADDLE } from "../../../fx/props/tennis";
import { GAMEROOM_GEAR, GEAR_TONES } from "../../../items/gameroom-gear";
import { G, mat } from "../../../items/kit";
import { frame, type Frame, type Hand } from "../../frame";
import { ANKLE } from "../../ik";
import { smooth } from "../../sequence";
import { spot } from "../../spots";
import { calmBody, nudge } from "../../stance";
import { spotOf } from "../kit";
import { clamp01, fadeHeld, seg, step } from "../private/util";
import type { Ctx, FxState, Info, Kit, Live, MoveDef, Phase, Spot } from "../types";
import { sighted } from "./sight";
import { add, axisOf, basis, flight, localOf, mixV, scalar, sideDir, sidePoint, spline, turnKeys, worldOf, type Key, type Side } from "./tabletop";

const GEAR = GAMEROOM_GEAR.table;

type Pad = { c: Vec3; axis: Vec3; face: Vec3; twist: number; dip: number };

const pad = (c: Vec3, axis: Vec3, face: Vec3, twist = 0, dip = 0): Pad => ({ c, axis, face, twist, dip });

export const TENNIS = {
  enter: 3.2,
  exit: 2.4,
  duel: 8.0,
  enterMarks: [0, 0.7, 1.25, 1.8, 2.5, 3.2],
  exitMarks: [0, 0.7, 1.2, 1.7, 2.4],
  cutMarks: [0, 0.45, 1],
  pick: [-0.12, 0, 0.53] as Vec3,
  bow: 1.55,
  pickStance: 0.85,
  stance: { hips: -0.004, dip: 0.12, pick: 0.05, back: -0.02, spread: 0.19, stagger: 0.05, knee: 0.25, lean: [0.2, 0.1, 0.06, -0.2] as [number, number, number, number], share: [0.25, 0.35, 0.4] as [number, number, number] },
  top: GEAR.height,
  ball: GEAR.ball,
  face: GEAR.ball + 0.004,
  palm: 0.042,
  pickUp: 0.024,
  look: 0.7,
  view: { face: 1.2, open: 1, upright: 1 },
  bounce: { own: 0.8, far: 0.75, slow: 0.8, serve: [1, 0.95, 0.8] as [number, number, number] },
  pads: {
    ready: pad([0.16, 1.17, 0.44], [0.3, 0.8, 0.45], [0, -0.2, 1]),
    serveReady: pad([0.3, 1.03, 0.3], [0.7, 0.4, 0.3], [-0.2, 0, 1], -0.15),
    serveBack: pad([0.42, 1.06, 0.18], [0.8, 0.3, 0.1], [-0.3, 0.1, 1], -0.35, 0.01),
    serve: pad([0.06, 1.11, 0.42], [0.8, 0.15, 0.55], [-0.5, 0.2, 0.85], 0.05, 0.02),
    serveFollow: pad([-0.05, 1.18, 0.5], [0.6, 0.3, 0.75], [-0.6, 0.3, 0.6], 0.25),
    fhBack: pad([0.56, 1.03, 0.16], [0.85, 0.25, -0.1], [0, -0.3, 1], -0.4, 0.02),
    fh: pad([0.42, 1.15, 0.5], [0.75, 0.25, 0.35], [-0.3, -0.1, 1], -0.05, 0.03),
    fhFollow: pad([0.06, 1.33, 0.52], [0.35, 0.85, 0.2], [-0.6, 0, 0.8], 0.3),
    bhBack: pad([-0.1, 1.05, 0.33], [-0.6, 0.3, 0.5], [0.3, 0, 1], 0.3, 0.02),
    bh: pad([-0.06, 1.08, 0.46], [-0.6, 0.35, 0.55], [0.4, 0, 1], 0.05, 0.03),
    bhFollow: pad([0.24, 1.21, 0.55], [0.15, 0.6, 0.8], [0.3, 0.4, 1], -0.15),
    flat: pad([0.1, 1.02, 0.4], [0.35, 0.05, 0.9], [0, 1, 0]),
    carry: pad([0.22, 1.05, 0.32], [0.2, 0.9, 0.3], [0, -0.2, 1]),
  },
  stroke: { back: 0.32, follow: 0.2, settle: 0.6 },
  hands: { restR: [0.2, 0.86, 0.1] as Vec3, restL: [-0.2, 0.86, 0.1] as Vec3, hold: [-0.02, 1.05, 0.42] as Vec3, ready: [-0.25, 1.04, 0.28] as Vec3, carry: [-0.16, 0.95, 0.3] as Vec3 },
  elbow: { R: [-0.8, -0.6, -0.2] as Vec3, L: [0.6, -1, -0.3] as Vec3 },
  wrist: { R: [0.12, 0, 0.15] as Vec3, L: [0, 0, -0.15] as Vec3 },
  twist: { L: -0.7 },
  rally: [
    { t: 0.93, who: 0, kind: "serve" },
    { t: 1.8, who: 1, kind: "bh" },
    { t: 2.62, who: 0, kind: "fh" },
    { t: 3.44, who: 1, kind: "fh" },
    { t: 4.24, who: 0, kind: "bh" },
    { t: 5.06, who: 1, kind: "bh" },
    { t: 5.88, who: 0, kind: "fh" },
  ] as { t: number; who: Side; kind: "serve" | "fh" | "bh" }[],
  toss: { rise: 0.25, release: 0.45, top: 0.62, lift: 0.06, high: 0.1 },
  long: { flight: 0.62, catch: [-0.15, 1.12, 0.38] as Vec3 },
  back: { hold: 6.8, low: [-0.15, 0.98, 0.3] as Vec3, release: 7.0, at: [-0.12, 1.05, 0.42] as Vec3, follow: [-0.1, 1.14, 0.52] as Vec3, catch: 7.75 },
  keep: { drop: 6.25, hits: [6.45, 6.9], catch: 7.35, at: [-0.06, 1.08, 0.42] as Vec3 },
  solo: { release: 0.3, drop: 0.2, gaps: [0.5, 0.5, 0.6, 0.45, 0.5, 0.7, 0.5, 0.5], wobble: 0.025, catch: [0.0, 1.1, 0.4] as Vec3, rise: 0.4 },
};

const C = TENNIS;
const D = C.duel;
const SOLO_LOOP = C.solo.release + C.solo.drop + C.solo.gaps.reduce((a, b) => a + b, 0) + C.solo.rise + 0.85;

type Plan = { pad: Key<Vec3>[]; turn: Key<THREE.Quaternion>[]; twist: Key<number>[]; dip: Key<number>[]; left: Key<Vec3>[] };

type Seg = { t0: number; t1: number; a: Vec3; b: Vec3 } | { t0: number; t1: number; hold: Side };

export type Game = { solo: boolean; loop: number };

function sideOf(ctx: Ctx): Side {
  return ctx.robot ? 1 : 0;
}

function base(s: Spot, side: Side): [number, number] {
  return localOf(s, side === 0 ? s.stand : s.alt!.stand);
}

function local(s: Spot, side: Side, rel: Vec3): Vec3 {
  return sidePoint(side, base(s, side), rel);
}

function quatOf(side: Side, p: Pad): THREE.Quaternion {
  return basis(sideDir(side, p.axis), sideDir(side, p.face));
}

function contactOf(s: Spot, side: Side, p: Pad): Vec3 {
  const q = quatOf(side, p);
  return add(local(s, side, p.c), axisOf(q, [0, 1, 0]), C.face);
}

function poseKeys(list: [number, Pad][]): Omit<Plan, "left"> {
  return {
    pad: list.map(([t, p]) => ({ t, v: p.c })),
    turn: [],
    twist: list.map(([t, p]) => ({ t, v: p.twist })),
    dip: list.map(([t, p]) => ({ t, v: p.dip })),
  };
}

function strokeList(side: Side, cycle: number): [number, Pad][] {
  const P = C.pads;
  const S = C.stroke;
  const v = cycle % 2;
  const out: [number, Pad][] = [];
  const last = side === 0 ? (v === 0 ? 7 : 6) : 6;
  if (side === 0) out.push([0, P.serveReady], [C.toss.rise, P.serveReady], [C.toss.top, P.serveBack]);
  else out.push([0, P.ready]);
  for (let i = 0; i < last; i++) {
    const r = C.rally[i];
    if (r.who !== side) continue;
    if (r.kind === "serve") {
      out.push([r.t, P.serve], [r.t + S.follow, P.serveFollow], [r.t + S.settle, P.ready]);
      continue;
    }
    const back = r.kind === "fh" ? P.fhBack : P.bhBack;
    const hit = r.kind === "fh" ? P.fh : P.bh;
    const follow = r.kind === "fh" ? P.fhFollow : P.bhFollow;
    out.push([r.t - S.back - 0.15, P.ready], [r.t - S.back, back], [r.t, hit], [r.t + S.follow, follow], [r.t + S.settle, P.ready]);
  }
  if (side === 0 && v === 1) {
    const K = C.keep;
    const dipped = { ...P.flat, c: add(P.flat.c, [0, -0.03, 0]) };
    out.push([K.drop - 0.35, P.ready], [K.drop, P.flat], [K.hits[0], P.flat], [(K.hits[0] + K.hits[1]) / 2, dipped], [K.hits[1], P.flat], [K.hits[1] + 0.2, P.flat], [K.catch + 0.1, P.ready], [D - 0.25, P.serveReady], [D, P.serveReady]);
  } else if (side === 0) out.push([D - 0.5, P.serveReady], [D, P.serveReady]);
  else out.push([D - 0.4, P.ready], [D, P.ready]);
  return out.sort((a, b) => a[0] - b[0]);
}

function leftList(side: Side, cycle: number): Key<Vec3>[] {
  const H = C.hands;
  const v = cycle % 2;
  if (side === 0) {
    const T = C.toss;
    const out: Key<Vec3>[] = [
      { t: 0, v: H.hold },
      { t: T.rise, v: H.hold },
      { t: T.release, v: add(H.hold, [0, T.lift, 0]) },
      { t: T.top, v: add(H.hold, [0, T.high, 0.02]) },
      { t: 1.0, v: H.ready },
    ];
    if (v === 0) out.push({ t: C.back.catch - 0.45, v: H.ready }, { t: C.back.catch, v: H.hold }, { t: D, v: H.hold });
    else {
      const K = C.keep;
      const over = add(C.pads.flat.c, [0, C.face + 0.196 - C.palm, 0]);
      const caught = C.rally[5].t + C.long.flight;
      out.push({ t: caught - 0.4, v: H.ready }, { t: caught, v: C.long.catch }, { t: caught + 0.12, v: C.long.catch }, { t: K.drop - 0.15, v: over }, { t: K.drop, v: over }, { t: K.drop + 0.35, v: [-0.12, 1.1, 0.36] }, { t: K.catch, v: K.at }, { t: K.catch + 0.45, v: H.hold }, { t: D, v: H.hold });
    }
    return out;
  }
  const out: Key<Vec3>[] = [{ t: 0, v: H.ready }];
  if (v === 0) {
    const B = C.back;
    const caught = C.rally[6].t + C.long.flight;
    out.push({ t: caught - 0.4, v: H.ready }, { t: caught, v: C.long.catch }, { t: B.hold, v: add(C.long.catch, [0, -0.04, -0.02]) }, { t: B.release - 0.12, v: B.low }, { t: B.release, v: B.at }, { t: B.release + 0.15, v: B.follow }, { t: B.release + 0.7, v: H.ready });
  }
  out.push({ t: D, v: H.ready });
  return out;
}

function soloPads(): [number, Pad][] {
  const P = C.pads;
  const S = C.solo;
  const out: [number, Pad][] = [[0, P.flat], [S.release, P.flat]];
  let t = S.release + S.drop;
  S.gaps.forEach((g, i) => {
    const w = C.solo.wobble * Math.sin(i * 2.1);
    const here = { ...P.flat, c: add(P.flat.c, [w, 0.01 * Math.cos(i * 1.3), 0.6 * w]) };
    out.push([t, here], [t + g * 0.5, { ...here, c: add(here.c, [0, -0.035, 0]) }]);
    t += g;
  });
  out.push([t, P.flat], [t + 0.25, P.flat], [SOLO_LOOP, P.flat]);
  return out;
}

function planOf(side: Side, cycle: number, game: Game): Plan {
  const list = game.solo ? soloPads() : strokeList(side, cycle);
  const k = poseKeys(list);
  k.turn = list.map(([t, p]) => ({ t, v: quatOf(side, p) }));
  return { ...k, left: game.solo ? soloLeft() : leftList(side, cycle) };
}

function soloLeft(): Key<Vec3>[] {
  const H = C.hands;
  const S = C.solo;
  const over = add(C.pads.flat.c, [0, C.face + (9.81 * S.drop * S.drop) / 2 - C.palm, 0]);
  const end = soloEnd();
  return [
    { t: 0, v: over },
    { t: S.release, v: over },
    { t: S.release + 0.35, v: H.ready },
    { t: end - 0.4, v: H.ready },
    { t: end, v: S.catch },
    { t: end + 0.15, v: S.catch },
    { t: SOLO_LOOP - 0.2, v: over },
    { t: SOLO_LOOP, v: over },
  ];
}

export function tennisWindows(solo: boolean): [number, number][] {
  if (solo) return [[C.solo.release - C.solo.drop, soloEnd()]];
  const last = C.rally[C.rally.length - 1].t;
  return [[C.rally[0].t - C.stroke.back, last + C.long.flight]];
}

function soloEnd(): number {
  return C.solo.release + C.solo.drop + C.solo.gaps.reduce((a, b) => a + b, 0) + C.solo.rise;
}

type Played = { c: Vec3; q: THREE.Quaternion; twist: number; dip: number; left: Vec3 };

const plans = new Map<string, Plan>();

function planFor(s: Spot, side: Side, cycle: number, game: Game): Plan {
  const key = `${s.id}|${side}|${game.solo ? "s" : cycle % 2}`;
  let p = plans.get(key);
  if (!p) {
    p = planOf(side, cycle, game);
    plans.set(key, p);
  }
  return p;
}

function played(s: Spot, side: Side, t: number, cycle: number, game: Game): Played {
  const p = planFor(s, side, cycle, game);
  return { c: local(s, side, spline(p.pad, t)), q: turnKeys(p.turn, t), twist: scalar(p.twist, t), dip: scalar(p.dip, t), left: local(s, side, spline(p.left, t)) };
}

function heldBall(left: Vec3): Vec3 {
  return add(left, [0, C.palm, 0]);
}

function soloHits(s: Spot): { t: number; p: Vec3 }[] {
  const S = C.solo;
  const list = soloPads();
  const hits: { t: number; p: Vec3 }[] = [];
  let t = S.release + S.drop;
  for (const g of [...S.gaps, 0]) {
    const at = list.find((x) => Math.abs(x[0] - t) < 1e-9)!;
    hits.push({ t, p: contactOf(s, 0, at[1]) });
    t += g;
  }
  return hits;
}

function segments(s: Spot, cycle: number, game: Game): Seg[] {
  const out: Seg[] = [];
  if (game.solo) {
    const S = C.solo;
    const hits = soloHits(s);
    const left = (tt: number) => heldBall(played(s, 0, tt, cycle, game).left);
    out.push({ t0: 0, t1: S.release, hold: 0 });
    out.push({ t0: S.release, t1: hits[0].t, a: left(S.release), b: hits[0].p });
    for (let i = 0; i + 1 < hits.length; i++) out.push({ t0: hits[i].t, t1: hits[i + 1].t, a: hits[i].p, b: hits[i + 1].p });
    const end = soloEnd();
    out.push({ t0: hits[hits.length - 1].t, t1: end, a: hits[hits.length - 1].p, b: left(end) });
    out.push({ t0: end, t1: Infinity, hold: 0 });
    return out;
  }
  const v = cycle % 2;
  const P = C.pads;
  const kindPad = (k: string) => (k === "serve" ? P.serve : k === "fh" ? P.fh : P.bh);
  const hit = (i: number) => contactOf(s, C.rally[i].who, kindPad(C.rally[i].kind));
  const leftBall = (side: Side, tt: number) => heldBall(played(s, side, tt, cycle, game).left);
  const T = C.toss;
  out.push({ t0: 0, t1: T.release, hold: 0 });
  out.push({ t0: T.release, t1: C.rally[0].t, a: leftBall(0, T.release), b: hit(0) });
  const across = (a: Vec3, b: Vec3, z: number): Vec3 => {
    const k = (a[2] - z) / (a[2] - b[2]);
    return [a[0] + (b[0] - a[0]) * k, C.top + C.ball, z];
  };
  const split = (pts: Vec3[], f: number[], t0: number, t1: number) => {
    const d = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[2] - pts[i][2]) / f[i]);
    const sum = d.reduce((x, y) => x + y, 0);
    let t = t0;
    for (let i = 0; i + 1 < pts.length; i++) {
      const dt = ((t1 - t0) * d[i]) / sum;
      out.push({ t0: t, t1: t + dt, a: pts[i], b: pts[i + 1] });
      t += dt;
    }
  };
  {
    const a = hit(0);
    const b = hit(1);
    split([a, across(a, b, C.bounce.own), across(a, b, -C.bounce.far), b], C.bounce.serve, C.rally[0].t, C.rally[1].t);
  }
  const lastRally = v === 0 ? 5 : 4;
  for (let i = 1; i <= lastRally; i++) {
    const a = hit(i);
    const b = hit(i + 1);
    const z = C.rally[i + 1].who === 0 ? C.bounce.far : -C.bounce.far;
    split([a, across(a, b, z), b], [1, C.bounce.slow], C.rally[i].t, C.rally[i + 1].t);
  }
  const L = C.long;
  if (v === 0) {
    const t0 = C.rally[6].t;
    const caught = t0 + L.flight;
    const at = leftBall(1, caught);
    out.push({ t0, t1: caught, a: hit(6), b: at });
    const B = C.back;
    out.push({ t0: caught, t1: B.release, hold: 1 });
    const a = leftBall(1, B.release);
    const b = leftBall(0, B.catch);
    split([a, across(a, b, C.bounce.far), b], [1, C.bounce.slow], B.release, B.catch);
    out.push({ t0: B.catch, t1: Infinity, hold: 0 });
  } else {
    const t0 = C.rally[5].t;
    const caught = t0 + L.flight;
    out.push({ t0, t1: caught, a: hit(5), b: leftBall(0, caught) });
    const K = C.keep;
    out.push({ t0: caught, t1: K.drop, hold: 0 });
    const p0 = contactOf(s, 0, P.flat);
    out.push({ t0: K.drop, t1: K.hits[0], a: leftBall(0, K.drop), b: p0 });
    out.push({ t0: K.hits[0], t1: K.hits[1], a: p0, b: p0 });
    out.push({ t0: K.hits[1], t1: K.catch, a: p0, b: leftBall(0, K.catch) });
    out.push({ t0: K.catch, t1: Infinity, hold: 0 });
  }
  return out;
}

const segCache = new Map<string, Seg[]>();

function segsFor(s: Spot, cycle: number, game: Game): Seg[] {
  const key = `${s.id}|${game.solo ? "s" : cycle % 2}`;
  let v = segCache.get(key);
  if (!v) {
    v = segments(s, cycle, game);
    segCache.set(key, v);
  }
  return v;
}

export function ballAt(s: Spot, t: number, cycle: number, game: Game): { p: Vec3; held: Side | null } {
  const list = segsFor(s, cycle, game);
  const g = list.find((x) => t < x.t1) ?? list[list.length - 1];
  if ("hold" in g) return { p: heldBall(played(s, g.hold, t, cycle, game).left), held: g.hold };
  return { p: flight(g.a, g.b, g.t0, g.t1, t), held: null };
}

export function hitsOf(s: Spot, cycle: number, game: Game): { t: number; who: Side; at: Vec3 }[] {
  if (game.solo) {
    return soloHits(s).map((h) => ({ t: h.t, who: 0 as Side, at: h.p }));
  }
  const v = cycle % 2;
  const P = C.pads;
  const kindPad = (k: string) => (k === "serve" ? P.serve : k === "fh" ? P.fh : P.bh);
  const n = v === 0 ? 7 : 6;
  return C.rally.slice(0, n).map((r) => ({ t: r.t, who: r.who, at: contactOf(s, r.who, kindPad(r.kind)) }));
}

export function bladeOf(s: Spot, side: Side, t: number, cycle: number, game: Game): { c: Vec3; normal: Vec3 } {
  const p = played(s, side, t, cycle, game);
  return { c: p.c, normal: axisOf(p.q, [0, 1, 0]) };
}

function stanceBody(t: number, amount: number, twist: number, dip: number, bowK: number): Pose {
  const S = C.stance;
  const p = calmBody(t);
  p.hips = [0, (S.hips - dip * S.dip) * amount - 0.02 * bowK - (S.pick * bowK) / C.bow, S.back * amount - 0.06 * bowK];
  nudge(p, "hips", S.lean[0] * amount + 0.12 * bowK, S.share[0] * twist);
  nudge(p, "spine", S.lean[1] * amount + 0.2 * bowK, S.share[1] * twist);
  nudge(p, "chest", S.lean[2] * amount + 0.12 * bowK, S.share[2] * twist);
  nudge(p, "head", S.lean[3] * amount - 0.1 * bowK, -0.5 * twist);
  return p;
}

function stanceFeet(amount: number): Frame["feet"] {
  const S = C.stance;
  const x = 0.105 + (S.spread - 0.105) * amount;
  return {
    L: { p: [x, ANKLE, S.stagger * amount], knee: [0.12 + (S.knee - 0.12) * amount, 0, 1] },
    R: { p: [-x, ANKLE, -S.stagger * amount], knee: [-0.12 - (S.knee - 0.12) * amount, 0, 1] },
  };
}

type Body = { root: [number, number]; amount: number; bow: number; twist: number; dip: number; grip: Vec3 | null; q: THREE.Quaternion | null; right: Vec3 | null; left: Vec3 | null; look: Vec3 | null };

function headingOf(s: Spot, side: Side): number {
  return side === 0 ? s.look : s.alt!.look;
}

function bodyFrame(s: Spot, side: Side, b: Body, t: number): Frame {
  const w = worldOf(s, [b.root[0], 0, b.root[1]]);
  const f = frame(w[0], w[2], headingOf(s, side), stanceBody(t, b.amount, b.twist, b.dip, b.bow));
  f.feet = stanceFeet(b.amount);
  f.planted = true;
  return dress(s, side, f, b);
}

function dress(s: Spot, side: Side, f: Frame, b: Body): Frame {
  const R: Hand = { p: [0, 0, 0], w: 1, elbow: C.elbow.R, wrist: C.wrist.R };
  if (b.grip && b.q) {
    const g = worldOf(s, b.grip);
    f.hands.R = { ...R, p: b.right ? worldOf(s, b.right) : g };
    const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.place.yaw);
    const q = yaw.multiply(b.q);
    const e = new THREE.Euler().setFromQuaternion(q, "YXZ");
    const turn = e.y - f.heading;
    f.held = [{ kind: side === 0 ? "paddle_red" : "paddle_black", hand: "R", opacity: 1, at: g, rot: [e.x, Math.atan2(Math.sin(turn), Math.cos(turn)), e.z] }];
  } else if (b.right) f.hands.R = { ...R, p: worldOf(s, b.right) };
  if (b.left) f.hands.L = { p: worldOf(s, b.left), w: 1, elbow: C.elbow.L, wrist: C.wrist.L, twist: C.twist.L };
  if (b.look) f.look = { p: worldOf(s, b.look), w: C.look };
  return f;
}

function gripOf(c: Vec3, q: THREE.Quaternion): Vec3 {
  return add(c, axisOf(q, [0, 0, 1]), -PADDLE.reach);
}

function loopBody(s: Spot, side: Side, t: number, cycle: number, game: Game): Body {
  const p = played(s, side, t, cycle, game);
  const ball = ballAt(s, t, cycle, game);
  return { root: base(s, side), amount: 1, bow: 0, twist: p.twist, dip: p.dip, grip: gripOf(p.c, p.q), q: p.q, right: null, left: p.left, look: ball.p };
}

function tablePad(s: Spot, side: Side): { grip: Vec3; q: THREE.Quaternion } {
  const sz = side === 0 ? 1 : -1;
  const turn = GEAR.turn[side];
  const blade: Vec3 = [-sz * GEAR.side, C.top + 0.011, sz * (s.place.d / 2 - GEAR.inset)];
  const dir: Vec3 = [Math.sin(turn), 0, Math.cos(turn)];
  const q = basis([-dir[0], 0, -dir[2]], [0, 1, 0]);
  return { grip: add(blade, dir, PADDLE.reach), q };
}

function restBall(): Vec3 {
  return [GEAR.rest[0], C.top + 0.001 + C.ball, GEAR.rest[1]];
}

function startPad(side: Side, game: Game): Pad {
  return game.solo ? C.pads.flat : side === 0 ? C.pads.serveReady : C.pads.ready;
}

function startLeft(s: Spot, side: Side, game: Game): Vec3 {
  return played(s, side, 0, 0, game).left;
}

function pickRoot(s: Spot, side: Side): [number, number] {
  const b = base(s, side);
  const d = sideDir(side, C.pick);
  return [b[0] + d[0], b[1] + d[2]];
}

function relAt(side: Side, root: [number, number], rel: Vec3): Vec3 {
  return sidePoint(side, root, rel);
}

function handOnPad(grip: Vec3, k: number): Vec3 {
  return add(grip, [0, C.pickUp * k, 0]);
}

function carried(s: Spot, side: Side, root: [number, number], game: Game, k: number): { grip: Vec3; q: THREE.Quaternion; left: Vec3 } {
  const from = C.pads.carry;
  const to = startPad(side, game);
  const c = relAt(side, root, mixV(from.c, to.c, k));
  const q = quatOf(side, from).slerp(quatOf(side, to), k);
  const left = side === 0 ? mixV(relAt(side, root, C.hands.carry), startLeft(s, side, game), k) : relAt(side, root, mixV(C.hands.ready, C.hands.ready, k));
  return { grip: gripOf(c, q), q, left };
}

function pickBody(s: Spot, side: Side, u: number, root = pickRoot(s, side)): Body {
  const tp = tablePad(s, side);
  const ball = restBall();
  const reach = u;
  const rest = relAt(side, root, C.hands.restR);
  const restL = relAt(side, root, C.hands.restL);
  const right = mixV(rest, handOnPad(tp.grip, 1), smooth(clamp01(reach * 1.35 - 0.1)));
  const left = side === 0 ? mixV(restL, add(ball, [0, C.palm * 0.6, 0]), smooth(clamp01(reach * 1.35 - 0.3))) : restL;
  return { root, amount: C.pickStance * smooth(clamp01(reach * 1.7)), bow: C.bow * smooth(clamp01(reach * 1.7)), twist: 0, dip: 0, grip: null, q: null, right, left, look: tp.grip };
}

function enterBody(s: Spot, side: Side, game: Game, t: number): { a: Body; b?: Body; k?: number; held: boolean; ball: boolean } {
  const q = seg(t, C.enterMarks);
  const tp = tablePad(s, side);
  const root = pickRoot(s, side);
  const home = base(s, side);
  if (q.i === 0) return { a: { ...pickBody(s, side, 0, home), bow: 0, amount: 0 }, b: pickBody(s, side, 0), k: q.k, held: false, ball: false };
  if (q.i === 1) return { a: pickBody(s, side, q.k), held: false, ball: false };
  if (q.i === 2) {
    const up = smooth(q.k);
    const p = pickBody(s, side, 1);
    const lift = carried(s, side, root, game, 0);
    const grip = mixV(tp.grip, lift.grip, up);
    const qq = tp.q.clone().slerp(lift.q, up);
    const left = mixV(p.left!, lift.left, up);
    return { a: { ...p, bow: C.bow * (1 - up), amount: C.pickStance + (0.5 - C.pickStance) * up, grip, q: qq, right: handOnPad(grip, 1 - up), left, look: grip }, held: true, ball: side === 0 };
  }
  if (q.i === 3) {
    const a = carried(s, side, root, game, 0);
    const b = carried(s, side, home, game, 0);
    return { a: { root, amount: 0.5, bow: 0, twist: 0, dip: 0, grip: a.grip, q: a.q, right: null, left: a.left, look: null }, b: { root: home, amount: 0.5, bow: 0, twist: 0, dip: 0, grip: b.grip, q: b.q, right: null, left: b.left, look: null }, k: q.k, held: true, ball: side === 0 };
  }
  const k = smooth(q.k);
  const c = carried(s, side, home, game, k);
  const start = startPad(side, game);
  return { a: { root: home, amount: 0.5 + 0.5 * k, bow: 0, twist: start.twist * k, dip: start.dip * k, grip: c.grip, q: c.q, right: null, left: c.left, look: null }, held: true, ball: side === 0 };
}

function rootBlend(s: Spot, side: Side, a: Body, b: Body, k: number, t: number): Frame {
  const fa = bodyFrame(s, side, { ...a, grip: null, q: null, right: null, left: null, look: null }, t);
  const fb = bodyFrame(s, side, { ...b, grip: null, q: null, right: null, left: null, look: null }, t);
  const f = step(fa, fb, k);
  const e = smooth(clamp01(k));
  const mid: Body = {
    ...a,
    root: [a.root[0] + (b.root[0] - a.root[0]) * e, a.root[1] + (b.root[1] - a.root[1]) * e],
    grip: a.grip && b.grip ? mixV(a.grip, b.grip, e) : null,
    q: a.q && b.q ? a.q.clone().slerp(b.q, e) : null,
    right: a.right && b.right ? mixV(a.right, b.right, e) : null,
    left: a.left && b.left ? mixV(a.left, b.left, e) : null,
    look: null,
  };
  f.hands = {};
  f.held = [];
  return dress(s, side, f, mid);
}

function fromBody(s: Spot, side: Side, e: { a: Body; b?: Body; k?: number }, t: number): Frame {
  if (e.b) return rootBlend(s, side, e.a, e.b, e.k ?? 0, t);
  return bodyFrame(s, side, e.a, t);
}

function stoppedAt(info: Info): number | null {
  return info.stopped?.phase === "loop" ? info.stopped.t : null;
}

function exitBody(s: Spot, side: Side, game: Game, t: number, info: Info): { a: Body; b?: Body; k?: number } {
  const q = seg(t, C.exitMarks);
  const root = pickRoot(s, side);
  const home = base(s, side);
  const tp = tablePad(s, side);
  if (q.i === 0) {
    const lt = stoppedAt(info);
    const from = lt === null ? carried(s, side, home, game, 1) : (() => {
      const b = loopBody(s, side, lt, info.cycle, game);
      return { grip: b.grip!, q: b.q!, left: b.left! };
    })();
    const to = carried(s, side, root, game, 0);
    const a: Body = { root: home, amount: 0.6, bow: 0, twist: 0, dip: 0, grip: from.grip, q: from.q, right: null, left: from.left, look: null };
    const b: Body = { root, amount: 0.4, bow: 0, twist: 0, dip: 0, grip: to.grip, q: to.q, right: null, left: to.left, look: null };
    return { a, b, k: q.k };
  }
  if (q.i === 1) {
    const k = smooth(q.k);
    const p = pickBody(s, side, 1);
    const lift = carried(s, side, root, game, 0);
    const grip = mixV(lift.grip, tp.grip, k);
    const qq = lift.q.clone().slerp(tp.q, k);
    const left = mixV(lift.left, p.left!, k);
    return { a: { ...p, bow: C.bow * k, amount: 0.4 + (C.pickStance - 0.4) * k, grip, q: qq, right: handOnPad(grip, k), left, look: grip } };
  }
  if (q.i === 2) {
    const p = pickBody(s, side, 1 - q.k);
    return { a: p };
  }
  return { a: pickBody(s, side, 0), b: { ...pickBody(s, side, 0, home), bow: 0, amount: 0 }, k: q.k };
}

function cutFrame(s: Spot, side: Side, t: number, info: Info): Frame {
  const home = base(s, side);
  const end = bodyFrame(s, side, { root: home, amount: 0, bow: 0, twist: 0, dip: 0, grip: null, q: null, right: null, left: null, look: null }, t);
  const from = info.from;
  if (!from) return end;
  const f = step({ ...from, held: [] }, end, t / C.exit);
  const was = from.hands.R?.p;
  const now = f.hands.R?.p;
  f.held = was && now ? from.held.map((h) => (h.at ? { ...h, at: add(h.at, [now[0] - was[0], now[1] - was[1], now[2] - was[2]]) } : h)) : [];
  if (side === 1) f.eyes = 1;
  return f;
}

function tennisFrame(game: (ctx: Ctx) => Game) {
  return (ctx: Ctx, phase: Phase, t: number, info: Info): Frame => {
    const s = spotOf(ctx);
    const side = sideOf(ctx);
    const g = game(ctx);
    if (phase === "loop") {
      const b = loopBody(s, side, t, info.cycle, g);
      const f = bodyFrame(s, side, b, t);
      if (side === 1) f.eyes = 1;
      return f;
    }
    if (phase === "enter") {
      const e = enterBody(s, side, g, t);
      const f = fromBody(s, side, e, t);
      if (!e.held) f.held = [];
      if (side === 1) f.eyes = 1;
      return f;
    }
    if (info.cut) return cutFrame(s, side, t, info);
    const f = fromBody(s, side, exitBody(s, side, g, t, info), t);
    if (t >= C.exitMarks[2]) f.held = [];
    if (side === 1) f.eyes = 1;
    return f;
  };
}

const solo = (): Game => ({ solo: true, loop: SOLO_LOOP });
const duel = (): Game => ({ solo: false, loop: D });

export type TennisShown = { red: number; black: number; rest: number; ball: { p: Vec3; o: number } | null };

export function tennisGame(move: string | null): Game | null {
  if (move === "table_tennis") return solo();
  if (move === "table_tennis.duel" || move === "table_tennis.robot") return duel();
  return null;
}

export function tennisShown(s: Spot, st: FxState): TennisShown {
  const idle: TennisShown = { red: 1, black: 1, rest: 1, ball: null };
  const g = tennisGame(st.move);
  if (!g || st.phase === "idle") return idle;
  const both = !g.solo;
  if (st.phase === "enter") {
    const grabbed = st.t >= C.enterMarks[2];
    const ball = st.t >= C.enterMarks[2];
    const b = ball ? { p: heldBall(enterLeft(s, g, st.t)), o: 1 } : null;
    return { red: grabbed ? 0 : 1, black: grabbed && both ? 0 : 1, rest: ball ? 0 : 1, ball: b };
  }
  if (st.phase === "loop") return { red: 0, black: both ? 0 : 1, rest: 0, ball: { p: ballAt(s, st.t, st.cycle, g).p, o: 1 } };
  if (st.cut) {
    const k = st.t / C.exit;
    const q = seg(k, C.cutMarks);
    const back = q.i >= 1 ? smooth(q.k) : 0;
    const lt = st.stopped?.phase === "loop" ? st.stopped.t : null;
    const ball = lt !== null ? { p: ballAt(s, lt + k * 0.6, st.cycle, g).p, o: 1 - smooth(clamp01(k / C.cutMarks[1])) } : null;
    return { red: back, black: both ? back : 1, rest: back, ball: ball && ball.o > 0.01 ? ball : null };
  }
  const down = st.t >= C.exitMarks[2];
  const lt = st.stopped?.phase === "loop" ? st.stopped.t : null;
  let ball: TennisShown["ball"] = null;
  if (!down && lt !== null) {
    const at = ballAt(s, lt, st.cycle, g);
    if (at.held === 0) ball = { p: heldBall(exitLeft(s, g, st.t, st.cycle, lt)), o: 1 };
    else ball = { p: ballAt(s, lt + st.t, st.cycle, g).p, o: 1 - smooth(clamp01(st.t / 0.35)) };
  }
  return { red: down ? 1 : 0, black: !both || down ? 1 : 0, rest: down ? 1 : 0, ball: ball && ball.o > 0.01 ? ball : null };
}

function enterLeft(s: Spot, g: Game, t: number): Vec3 {
  const e = enterBody(s, 0, g, t);
  if (!e.b) return e.a.left!;
  const k = smooth(clamp01(e.k ?? 0));
  return mixV(e.a.left!, e.b.left!, k);
}

function exitLeft(s: Spot, g: Game, t: number, cycle: number, lt: number): Vec3 {
  const e = exitBody(s, 0, g, t, { cycle, cut: false, from: null, stopped: { phase: "loop", t: lt } });
  if (!e.b) return e.a.left!;
  const k = smooth(clamp01(e.k ?? 0));
  return mixV(e.a.left!, e.b.left!, k);
}

function tennisFx(live: Live) {
  const s = spot(live.id);
  const red = live.part("tt.pad.red");
  const black = live.part("tt.pad.black");
  const rest = live.part("tt.ball");
  const ball = new THREE.Mesh(G.sphere(C.ball, 12, 8), mat(GEAR_TONES.ball, { rough: 0.2 }));
  ball.name = "fx.tt.ball";
  ball.visible = false;
  live.overlay.add(ball);
  return (st: FxState) => {
    const v = tennisShown(s, st);
    if (red) fade(red, v.red);
    if (black) fade(black, v.black);
    if (rest) fade(rest, v.rest);
    if (v.ball) {
      ball.position.set(v.ball.p[0], v.ball.p[1], v.ball.p[2]);
      fade(ball, v.ball.o);
    } else ball.visible = false;
  };
}

const ALLOW = [{ body: /^hand\.[LR]$/, part: /^tt\.(top|paddle|handle|ball|line)$/ }];

function moveOf(id: string, group: MoveDef["group"], game: (ctx: Ctx) => Game, loop: number, robot: boolean): MoveDef {
  return {
    id,
    group,
    item: "ping_pong_table",
    held: "paddle",
    enter: C.enter,
    loop,
    exit: C.exit,
    facing: robot ? "item" : "pose",
    exitBlend: 0.15,
    allow: ALLOW,
    startAt: robot ? (s) => ({ x: s.alt!.stand.x, y: s.alt!.stand.y, heading: s.alt!.look }) : undefined,
    frame: robot ? fadeHeld(tennisFrame(game)) : sighted(fadeHeld(tennisFrame(game)), C.view, tennisWindows(loop === SOLO_LOOP), loop, C.enter),
  };
}

export const TENNIS_KITS: Kit[] = [
  {
    kind: "ping_pong_table",
    moves: [moveOf("table_tennis", "idle_time", solo, SOLO_LOOP, false), moveOf("table_tennis.duel", "idle_time", duel, D, false), moveOf("table_tennis.robot", "robot", duel, D, true)],
    fx: tennisFx,
  },
];
