import * as THREE from "three";
import type { Vec3 } from "../../../../character/pose";
import { HEADBOARD_T, MATTRESS_TOP } from "../../../../items/private/bedroom";
import { G, mat, put } from "../../../../items/kit";
import { toLocal } from "../../../../items/place";
import { TONES } from "../../../../scene/theme";
import { headingOf, rightOf, type Point } from "../../../../layout";
import { blend, type Frame } from "../../../frame";
import { copiesOf, spot, walkRoute } from "../../../spots";
import { route } from "../../../../nav";
import { easedWalk, pathOf, spotOf, stepBetween, walkSeconds } from "../../kit";
import type { Ctx, FxState, Info, Live, MoveDef, Phase, Spot } from "../../types";
import { pivot } from "../../salon/common";
import { crouchBody } from "../../../stance";
import { clamp01, lookTo, pt, seg, smooth, stand, step } from "../../private/util";
import { COMMON, cutStand, glance, hinge, hump, mix, reachTo, rounded, seamed, settled } from "./common";

export const MAKE_BED = {
  gap: 0.2,
  inset: 0.14,
  spread: 0.2,
  bend: 3.0,
  tall: 2.75,
  knees: 0.05,
  hinge: { hips: 0.35, spine: 0.08, chest: 0.04, head: -0.15, back: 0.03 },
  top: MATTRESS_TOP + 0.04,
  hand: 0.03,
  pull: { lift: 0.1, along: 0.26, back: 0.05, roll: 0.035, fold: 0.12, crease: 0.012 },
  straighten: { far: 0.16, near: 0.04 },
  smooth: { from: 0.12, to: -0.12, press: 0.012 },
  out: 0.3,
  pillow: { z: 0.27, toward: 0.25, up: 0.16, squash: 0.18, pulses: 3, spread: 0.11, back: 0, gap: 0.28, bend: 0.85 },
  spans: { pivot: 0.6, stepIn: 0.6, reach: 0.8, lift: 0.6, pull: 1.2, release: 0.6, turn: 0.5, leave: 1.0, settle: 0.6, face: 0.7, plump: 1.8, stepOut: 0.6 },
  loop: 6.0,
  marks: [0, 0.8, 1.8, 2.6, 3.8, 4.6, 5.4, 6.0],
  exitBlend: 0.04,
  stage: { face: 1.6, upright: 1 },
  corner: 0.25,
  off: 0.45,
  curve: 0.8,
  headward: 0,
};

const B = MAKE_BED;
const S = B.spans;

type Geo = {
  s: Spot;
  side: number;
  east: Point;
  west: Point;
  westOff: Point;
  near: Point;
  alt: { stand: Point; look: number };
  faceEast: number;
  faceWest: number;
  facePillow: number;
  along: number;
  sz: number;
  wz: number;
  pillow: Vec3;
  there: Point[];
  back: Point[];
  at: (x: number, z: number, up?: number) => Vec3;
  edge: number;
};

function geoOf(s: Spot): Geo {
  const place = s.place;
  const [sx, sz] = toLocal(place, s.stand.x, s.stand.y);
  const alt = s.alt ?? { stand: s.stand, look: s.look };
  const [, az] = toLocal(place, alt.stand.x, alt.stand.y);
  const side = sx >= 0 ? 1 : -1;
  const e = place.w / 2 + B.gap;
  const w2p = (x: number, z: number): Point => {
    const m = s.model(x, 0, z);
    return pt(m[0], m[2]);
  };
  const o = s.model(0, 0, 0);
  const ax = s.model(1, 0, 0);
  const az1 = s.model(0, 0, -1);
  const xd = { x: ax[0] - o[0], y: ax[2] - o[2] };
  const head = headingOf(az1[0] - o[0], az1[2] - o[2]);
  const east = w2p(side * e, sz);
  const wz = sz + B.headward;
  const west = w2p(-side * e, wz);
  const westOff = w2p(-side * (place.w / 2 + B.off), wz);
  const pz = -place.d / 2 + HEADBOARD_T + B.pillow.z;
  const nz = az - B.pillow.back;
  const near = w2p(side * (place.w / 2 + B.pillow.gap), nz);
  const px = side * (place.w / 4 + B.pillow.toward);
  const pw = s.model(px, MATTRESS_TOP + B.pillow.up, pz);
  const c = s.model(0, 0, 0);
  const there = rounded([...squared(walkRoute(east, westOff), pt(c[0], c[2])), west], B.curve);
  const back = rounded([west, ...squared(walkRoute(westOff, alt.stand), pt(c[0], c[2])), near], B.curve);
  return {
    s,
    side,
    east,
    west,
    westOff,
    near,
    alt: { stand: alt.stand, look: alt.look },
    faceEast: headingOf(-side * xd.x, -side * xd.y),
    faceWest: headingOf(side * xd.x, side * xd.y),
    facePillow: headingOf(pw[0] - near.x, pw[2] - near.y),
    along: head,
    sz,
    wz,
    pillow: pw,
    there,
    back,
    at: (x, z, up = 0) => s.model(x, B.top + up, z),
    edge: place.w / 2 - B.inset,
  };
}

function open(p: Point): boolean {
  return !!route([p.x, p.y], [p.x + 0.01, p.y]);
}

function squared(points: Point[], center: Point): Point[] {
  const out: Point[] = [points[0]];
  for (let n = 1; n < points.length; n++) {
    const a = points[n - 1];
    const b = points[n];
    const diagonal = Math.abs(b.x - a.x) > B.corner && Math.abs(b.y - a.y) > B.corner;
    if (diagonal) {
      const options = [pt(a.x, b.y), pt(b.x, a.y)].filter(open);
      const far = options.sort((p, q) => Math.hypot(q.x - center.x, q.y - center.y) - Math.hypot(p.x - center.x, p.y - center.y))[0];
      if (far) out.push(far);
    }
    out.push(b);
  }
  return out;
}

const geos = new Map<string, Geo>();

function geo(ctx: Ctx): Geo {
  const s = spotOf(ctx);
  const hit = geos.get(s.id);
  if (hit) return hit;
  const g = geoOf(s);
  geos.set(s.id, g);
  return g;
}

const G0 = geoOf(copiesOf("bed")[0]);
const WALK = walkSeconds(G0.there) * COMMON.ease;
const BACK = walkSeconds(G0.back) * COMMON.ease;
const ENTER_SPANS = [S.pivot, S.stepIn, S.reach, S.lift, S.pull, S.release, S.turn, WALK, S.settle];
const EXIT_SPANS = [S.leave, BACK, S.face, S.reach, S.plump, S.release, S.stepOut];
const sum = (a: number[]) => a.reduce<number[]>((acc, d) => [...acc, acc[acc.length - 1] + d], [0]);
const ENTER_MARKS = sum(ENTER_SPANS);
const EXIT_MARKS = sum(EXIT_SPANS);

export const MAKE_ENTER = ENTER_MARKS[ENTER_MARKS.length - 1];
export const MAKE_EXIT = EXIT_MARKS[EXIT_MARKS.length - 1];
export const MAKE_MARKS = { enter: ENTER_MARKS, exit: EXIT_MARKS, walk: WALK, back: BACK };
export const MAKE_ROUTES = { there: G0.there, back: G0.back, west: G0.west, near: G0.near, east: G0.east };

function palm(p: Vec3): Vec3 {
  return [p[0], p[1] + B.hand, p[2]];
}

function hands(f: Frame, l: Vec3, r: Vec3, w = 1): Frame {
  reachTo(f, "L", palm(l), w, { elbow: [1, -0.6, -0.2], wrist: [0.9, 0, 0] });
  reachTo(f, "R", palm(r), w, { elbow: [-1, -0.6, -0.2], wrist: [0.9, 0, 0] });
  return f;
}

function pair(c: Vec3, heading: number, spread: number): [Vec3, Vec3] {
  const r = rightOf(heading);
  return [
    [c[0] - r.x * spread, c[1], c[2] - r.y * spread],
    [c[0] + r.x * spread, c[1], c[2] + r.y * spread],
  ];
}

function rest(f: Frame): [Vec3, Vec3] {
  const r = rightOf(f.heading);
  const fw = { x: Math.sin(f.heading), y: Math.cos(f.heading) };
  const at = (s: number): Vec3 => [f.x + r.x * s + fw.x * 0.12, 0.86 - B.hand, f.y + r.y * s + fw.y * 0.12];
  return [at(-0.2), at(0.2)];
}

function bent(at: Point, heading: number, t: number, k: number, depth = B.bend, knees = 0): Frame {
  return hinge(stand(at, heading, t, 0, knees > 0 ? crouchBody(knees * k, 0) : undefined), depth * k, B.hinge);
}

function eastPoint(g: Geo, dz: number, inset = 0, up = 0): Vec3 {
  return g.at(g.side * (g.edge - inset), g.sz + dz, up);
}

function westPoint(g: Geo, dz: number, inset = 0, up = 0): Vec3 {
  return g.at(-g.side * (g.edge - inset), g.wz + dz, up);
}

function pullCenter(g: Geo, k: number, up: number): Vec3 {
  const P = B.pull;
  const towardHead = -P.along * smooth(k);
  return eastPoint(g, towardHead, P.back * smooth(k), up);
}

function enterRaw(g: Geo, t: number): Frame {
  const { i, k } = seg(t, ENTER_MARKS);
  const P = B.pull;
  if (i === 0) return pivot(stand(g.s.stand, g.s.look, t), g.s.look, g.faceEast, k);
  if (i === 1) return stepBetween(stand(g.s.stand, g.faceEast, t), stand(g.east, g.faceEast, t), k);
  if (i === 2) {
    const f = bent(g.east, g.faceEast, t, smooth(k));
    const [rl, rr] = rest(f);
    const [l, r] = pair(pullCenter(g, 0, 0), g.faceEast, B.spread);
    const w = smooth(clamp01(k / 0.4));
    hands(f, mix(rl, l, k, 0.06), mix(rr, r, k, 0.06), w);
    lookTo(f, pullCenter(g, 0, 0), 0.6);
    return f;
  }
  if (i === 3) {
    const f = bent(g.east, g.faceEast, t, 1 - 0.15 * smooth(k));
    const c = pullCenter(g, 0, P.lift * smooth(k));
    const [l, r] = pair(c, g.faceEast, B.spread);
    hands(f, l, r);
    lookTo(f, c, 0.6);
    return f;
  }
  if (i === 4) {
    const f = bent(g.east, g.faceEast, t, 0.85 + 0.15 * smooth(k));
    const c = pullCenter(g, k, P.lift * (1 - smooth(k)));
    const [l, r] = pair(c, g.faceEast, B.spread);
    hands(f, l, r);
    lookTo(f, c, 0.6);
    return f;
  }
  if (i === 5) {
    const f = bent(g.east, g.faceEast, t, 1 - smooth(k));
    const [rl, rr] = rest(f);
    const [l, r] = pair(pullCenter(g, 1, 0), g.faceEast, B.spread);
    hands(f, mix(l, rl, k, 0.04), mix(r, rr, k, 0.04), 1 - smooth(clamp01((k - 0.6) / 0.4)));
    return f;
  }
  if (i === 6) {
    const first = easedWalk(pathOf(g.there), 0, WALK, t, g.faceWest).heading;
    return step(stand(g.east, g.faceEast, t), stand(g.east, first, t), k);
  }
  if (i === 7) return easedWalk(pathOf(g.there), k, WALK, t, g.faceWest);
  return blend(stand(g.west, g.faceWest, t), loopRaw(g, 0), smooth(k));
}

export function loopRaw(g: Geo, t: number): Frame {
  const { i, k } = seg(t, B.marks);
  const T = B.straighten;
  const M = B.smooth;
  const h = g.faceWest;
  const farC = westPoint(g, 0, T.far);
  const nearC = westPoint(g, 0, T.near);
  const along = (dz: number, inset: number, up = 0) => westPoint(g, dz, inset, up);
  if (i === 0) {
    const f = bent(g.west, h, t, smooth(k), B.tall, B.knees);
    const [rl, rr] = rest(f);
    const [l, r] = pair(farC, h, B.spread);
    hands(f, mix(rl, l, k, 0.06), mix(rr, r, k, 0.06), smooth(clamp01(k / 0.4)));
    lookTo(f, farC, 0.6);
    return f;
  }
  if (i === 1) {
    const f = bent(g.west, h, t, 1, B.tall, B.knees);
    const c = mix(farC, nearC, k);
    const [l, r] = pair(c, h, B.spread);
    hands(f, l, r);
    lookTo(f, c, 0.6);
    return f;
  }
  if (i === 2) {
    const f = bent(g.west, h, t, 1, B.tall, B.knees);
    const c = mix(nearC, along(M.from, T.far * 0.7), k);
    const [l, r] = pair(c, h, B.spread * (1 - 0.4 * smooth(k)));
    hands(f, l, r);
    lookTo(f, c, 0.6);
    return glance(f, hump(k, 0.1, 0.9));
  }
  if (i === 3 || i === 4) {
    const f = bent(g.west, h, t, 1, B.tall, B.knees);
    const q = i === 3 ? k : 1 - k;
    const dz = M.from + (M.to - M.from) * smooth(q);
    const press = -M.press * hump(k, 0.1, 0.9);
    const c = along(dz, T.far * 0.7, press);
    const [l, r] = pair(c, h, B.spread * 0.6);
    hands(f, l, r);
    lookTo(f, c, 0.6);
    return f;
  }
  if (i === 5) {
    const f = bent(g.west, h, t, 1, B.tall, B.knees);
    const c = along(M.from, T.far * 0.7);
    const [l, r] = pair(c, h, B.spread * 0.6 + (B.out - B.spread * 0.6) * smooth(k));
    hands(f, l, r);
    lookTo(f, c, 0.6);
    return glance(f, hump(k, 0.2, 1));
  }
  const f = bent(g.west, h, t, 1 - smooth(k), B.tall, B.knees);
  const [rl, rr] = rest(f);
  const [l, r] = pair(along(M.from, T.far * 0.7), h, B.out);
  hands(f, mix(l, rl, k, 0.04), mix(r, rr, k, 0.04), 1 - smooth(clamp01((k - 0.6) / 0.4)));
  return f;
}

function plumpCenter(g: Geo, k: number): Vec3 {
  const P = B.pillow;
  const squash = Math.abs(Math.sin(Math.PI * P.pulses * k));
  return [g.pillow[0], g.pillow[1] - 0.03 * squash, g.pillow[2]];
}

function exitRaw(g: Geo, t: number, info: Info): Frame {
  const { i, k } = seg(t, EXIT_MARKS);
  const P = B.pillow;
  if (i === 0) {
    const first = easedWalk(pathOf(g.back), 0, BACK, t, g.facePillow).heading;
    return settled(info, step(stand(g.west, g.faceWest, t), stand(g.west, first, t), k), k);
  }
  if (i === 1) return easedWalk(pathOf(g.back), k, BACK, t, g.facePillow);
  if (i === 2) return stand(g.near, g.facePillow, t);
  if (i === 3) {
    const f = bent(g.near, g.facePillow, t, P.bend * smooth(k));
    const [rl, rr] = rest(f);
    const [l, r] = pair(plumpCenter(g, 0), g.facePillow, P.spread);
    hands(f, mix(rl, l, k, 0.06), mix(rr, r, k, 0.06), smooth(clamp01(k / 0.4)));
    lookTo(f, g.pillow, 0.6);
    return f;
  }
  if (i === 4) {
    const f = bent(g.near, g.facePillow, t, P.bend);
    const squash = Math.abs(Math.sin(Math.PI * P.pulses * k));
    const [l, r] = pair(plumpCenter(g, k), g.facePillow, P.spread - 0.03 * squash);
    hands(f, l, r);
    lookTo(f, g.pillow, 0.6);
    return f;
  }
  if (i === 5) {
    const f = bent(g.near, g.facePillow, t, P.bend * (1 - smooth(k)));
    const [rl, rr] = rest(f);
    const [l, r] = pair(plumpCenter(g, 1), g.facePillow, P.spread);
    hands(f, mix(l, rl, k, 0.04), mix(r, rr, k, 0.04), 1 - smooth(clamp01((k - 0.6) / 0.4)));
    return f;
  }
  return stepBetween(stand(g.near, g.facePillow, t), stand(g.alt.stand, g.faceEast, t), k);
}

function makeFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const g = geo(ctx);
  if (phase === "loop") return seamed((u) => loopRaw(g, u), B.marks)(t);
  if (phase === "enter") return seamed((u) => enterRaw(g, u), ENTER_MARKS.filter((_, n) => n !== 7 && n !== 8))(t);
  if (info.cut && info.from) return settled(info, cutStand(info, [], t), t / MAKE_EXIT);
  return seamed((u) => exitRaw(g, u, info), EXIT_MARKS.filter((_, n) => n !== 1 && n !== 2))(t);
}

export function bedSheet(st: Pick<FxState, "move" | "phase" | "t" | "cut" | "k" | "stopped">): { lift: number; along: number; squash: number } {
  if (st.move !== "make_bed" || st.phase === "idle") return { lift: 0, along: 0, squash: 0 };
  const P = B.pillow;
  const at = (phase: string, t: number) => {
    if (phase === "enter") {
      const { i, k } = seg(t, ENTER_MARKS);
      if (i === 3) return { lift: smooth(k), along: 0, squash: 0 };
      if (i === 4) return { lift: 1 - smooth(k), along: smooth(k), squash: 0 };
      return { lift: 0, along: 0, squash: 0 };
    }
    if (phase === "exit") {
      const { i, k } = seg(t, EXIT_MARKS);
      if (i === 4) return { lift: 0, along: 0, squash: Math.abs(Math.sin(Math.PI * P.pulses * k)) };
    }
    return { lift: 0, along: 0, squash: 0 };
  };
  if (st.cut) {
    const was = st.stopped ? at(st.stopped.phase, st.stopped.t) : { lift: 0, along: 0, squash: 0 };
    const fade = 1 - smooth(clamp01(st.k / 0.6));
    return { lift: was.lift * fade, along: was.along, squash: was.squash * fade };
  }
  return at(st.phase, st.t);
}

export function makeBedFx(live: Live): (st: FxState) => void {
  const s = spot(live.id);
  const g = geoOf(s);
  const T = TONES.bedroom;
  const duvet = mat(T.duvet, { rough: 0.9 });
  const P = B.pull;
  const roll = put(live.overlay, G.bev(P.fold, P.roll * 2, 2 * B.spread + P.fold, P.crease), duvet, [g.side * g.edge, B.top - P.roll, g.sz], { name: "fx.bed.roll" });
  roll.visible = false;
  const pillows: { m: THREE.Object3D; base: THREE.Vector3 }[] = [];
  live.root.traverse((o) => {
    if (o.name === "bed.pillow") pillows.push({ m: o, base: o.scale.clone() });
  });
  return (st: FxState) => {
    const v = bedSheet(st);
    roll.visible = v.lift > 0.02;
    if (roll.visible) roll.position.set(g.side * (g.edge - P.back * v.along), B.top + P.lift * v.lift - P.roll, g.sz - P.along * v.along);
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
  exitBlend: B.exitBlend,
  ...B.stage,
  stops: ["bed", "bed.alt"],
  facing: "item",
  allow: [{ body: /^hand\./, part: /^bed\.(duvet|throw|pillow|mattress|piping)$/ }],
  frame: makeFrame,
};
