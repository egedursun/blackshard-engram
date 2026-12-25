import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { CARE_GRIP, CARE_PROPS } from "../../../fx/props/care";
import { VANITY, vanityGeo, type VanityGeo } from "../../../items/private/vanity";
import type { Point } from "../../../layout";
import { blend, type Frame, type Held } from "../../frame";
import type { Grip, Hold } from "../../face";
import { nudge, seatFeet } from "../../stance";
import { seated, spotOf } from "../kit";
import type { Ctx, FxState, Info, Kit, Live, MoveDef, Phase, Spot } from "../types";
import { along, fadeHeld, lookTo, near, reachTo, seg, stand, step } from "../private/util";
import { ANCHOR, carry, headAt, held, lerp3, mid3, named, onFace, raised, setOn, span, toward, window, type Aim } from "./common";

const Q = CARE_PROPS;

export const SEAT = {
  pre: 0.24,
  faceCam: 1,
  back: 0.04,
  feet: 0.4,
  approach: 0.42,
  lean: 0.12,
  reach: 0.4,
  above: 0.1,
  grasp: 0.55,
  release: 0.45,
  crouch: { spine: 0.32, chest: 0.12, head: -0.18 },
  marks: [0, 0.28, 0.62, 1],
  rise: [0, 0.38, 0.72, 1],
  cut: [0.12, 0.32, 0.62, 0.84],
  over: { R: [-0.3, 0.0, -0.4] as Vec3, L: [0.3, 0.0, -0.4] as Vec3 },
  edge: 0.12,
  exitBlend: 0.35,
  sit: 3.2,
  stand: 2.6,
  elbowR: [-1, -0.45, -0.3] as Vec3,
  elbowL: [1, -0.45, -0.3] as Vec3,
  face: { R: [-0.9, -0.6, 0.2] as Vec3, L: [0.9, -0.6, 0.2] as Vec3 },
  drop: { R: [-1, -0.3, 0.1] as Vec3, L: [1, -0.3, 0.1] as Vec3 },
  fade: 0.12,
};

type Geo = { s: Spot; v: VanityGeo; m(x: number, y: number, z: number): Vec3; heading: number; stool: Point; seat: { x: number; y: number; heading: number; height: number; feet: number }; pre: Point; mouth: Point; yaw: number };

function geoOf(ctx: Ctx): Geo {
  const s = spotOf(ctx);
  const v = vanityGeo(s.place.w, s.place.d);
  const m = (x: number, y: number, z: number) => s.model(x, y, z);
  const c = m(0, 0, v.stool);
  const heading = s.poseLook;
  const stool = { x: c[0], y: c[2] };
  const root = along(stool, heading, SEAT.back);
  return {
    s,
    v,
    m,
    heading,
    stool,
    seat: { x: root.x, y: root.y, heading, height: VANITY.stool.h, feet: SEAT.feet },
    pre: along(stool, heading, SEAT.pre),
    mouth: along(stool, heading, SEAT.pre, SEAT.approach),
    yaw: s.place.yaw,
  };
}

function sitting(g: Geo, t: number, lean = 0): Frame {
  const f = seated(g.seat, t);
  f.face = SEAT.faceCam;
  f.hands = {};
  f.feet = seatFeet(SEAT.feet);
  if (lean) {
    nudge(f.body, "spine", 0.18 * lean);
    nudge(f.body, "chest", 0.1 * lean);
  }
  return f;
}

function mirror(g: Geo, f: Frame, w = 0.7, up = 0, side = 0): Frame {
  const p = g.m(side, VANITY.top + VANITY.mirror.rise + VANITY.mirror.h * 0.42 + up, g.v.back - VANITY.mirror.back);
  return lookTo(f, p, w);
}

const SLACK: Record<"L" | "R", Vec3> = { L: [0.45, -1, -0.35], R: [-0.45, -1, -0.35] };

function arm(f: Frame, side: "L" | "R", p: Vec3, w = 1, wrist: Vec3 = [0, 0, 0], elbow?: Vec3): Frame {
  const e = elbow ?? (side === "R" ? SEAT.elbowR : SEAT.elbowL);
  const k = Math.min(1, Math.max(0, w));
  const d = SLACK[side];
  return reachTo(f, side, p, w, { elbow: [d[0] + (e[0] - d[0]) * k, d[1] + (e[1] - d[1]) * k, d[2] + (e[2] - d[2]) * k], wrist: [wrist[0] * k, wrist[1] * k, wrist[2] * k] });
}

function standAt(_g: Geo, p: Point, heading: number, t: number): Frame {
  return stand(p, heading, t);
}

function lowering(g: Geo, t: number, k: number): Frame {
  const pre = standAt(g, g.pre, g.heading, t);
  const sit = sitting(g, t);
  const q = span(k, 0, 1);
  const f = blend(pre, sit, q);
  const end = seatFeet(SEAT.feet);
  const z0 = SEAT.pre - SEAT.back;
  for (const side of ["L", "R"] as const) {
    const e = end[side]!;
    const start = pre.feet[side]?.p ?? [e.p[0], e.p[1], 0];
    const zStart = start[2] + z0;
    f.feet[side] = { p: [start[0] + (e.p[0] - start[0]) * q, e.p[1], zStart + (e.p[2] - zStart) * q], knee: e.knee };
  }
  const crouch = Math.sin(q * Math.PI);
  nudge(f.body, "spine", SEAT.crouch.spine * crouch);
  nudge(f.body, "chest", SEAT.crouch.chest * crouch);
  nudge(f.body, "head", SEAT.crouch.head * crouch);
  return f;
}

function sitDown(g: Geo, t: number, k: number): Frame {
  const M = SEAT.marks;
  const q = seg(k, M);
  if (q.i === 0) return step(standAt(g, g.s.stand, g.s.look, t), standAt(g, g.mouth, g.heading, t), q.k);
  if (q.i === 1) return sidestep(standAt(g, g.mouth, g.heading, t), standAt(g, g.pre, g.heading, t), q.k);
  return lowering(g, t, q.k);
}

function standUp(g: Geo, t: number, k: number): Frame {
  const M = SEAT.rise;
  const q = seg(k, M);
  if (q.i === 0) return lowering(g, t, 1 - q.k);
  if (q.i === 1) return sidestep(standAt(g, g.pre, g.heading, t), standAt(g, g.mouth, g.heading, t), q.k);
  return step(standAt(g, g.mouth, g.heading, t), standAt(g, g.s.stand, g.s.look, t), q.k);
}

function cutUp(g: Geo, t: number, k: number): Frame {
  const C = SEAT.cut;
  if (k < C[2]) {
    const f = lowering(g, t, 1 - span(k, C[0], C[2]));
    const up = span(k, C[0], C[2]);
    const w = 1 - span(k, C[1], C[2]);
    for (const side of ["L", "R"] as const) arm(f, side, front(f, side === "R" ? 0.24 : -0.24, 0.26 - 0.12 * up, 0.72 + 0.2 * up), w, [0, 0, 0], SEAT.drop[side]);
    return f;
  }
  if (k < C[3]) return sidestep(standAt(g, g.pre, g.heading, t), standAt(g, g.mouth, g.heading, t), (k - C[2]) / (C[3] - C[2]));
  return step(standAt(g, g.mouth, g.heading, t), standAt(g, g.s.stand, g.s.look, t), (k - C[3]) / (1 - C[3]));
}

function sidestep(a: Frame, b: Frame, k: number): Frame {
  const f = blend(a, b, span(k, 0, 1));
  const n = 2;
  const ph = k * n * Math.PI;
  const lift = Math.abs(Math.sin(ph));
  const side = Math.floor(k * n) % 2 === 0 ? "L" : "R";
  const foot = f.feet[side];
  if (foot) foot.p = [foot.p[0], foot.p[1] + 0.06 * lift, foot.p[2]];
  return f;
}

function home(g: Geo, local: Vec3, euler: THREE.Euler, grip: Vec3): Hold {
  const p0 = g.m(local[0], local[1], local[2]);
  const quat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), g.yaw).multiply(new THREE.Quaternion().setFromEuler(euler));
  const p = new THREE.Vector3(...grip).applyQuaternion(quat).add(new THREE.Vector3(...p0));
  return { at: p0, quat, grip: [p.x, p.y, p.z] };
}

const TOP = VANITY.top;

function homes(g: Geo) {
  const [cx, cz] = g.v.spot("cup");
  const [px, pz] = g.v.spot("perfume");
  const [lx, lz] = g.v.spot("polish");
  const [kx, kz] = g.v.spot("clipper");
  const [mx, mz] = g.v.spot("compact");
  return {
    brush: home(g, [cx + 0.014, TOP + 0.085, cz], new THREE.Euler(-Math.PI / 2 - 0.1, 0, 0.28), CARE_GRIP.brush),
    perfume: home(g, [px, TOP + 0.008, pz], new THREE.Euler(0, 0.25, 0), CARE_GRIP.perfume),
    polish: home(g, [lx, TOP + 0.008, lz], new THREE.Euler(0, -0.2, 0), CARE_GRIP.polish),
    clipper: home(g, [kx, TOP + Q.clipper.t * 0.6, kz], new THREE.Euler(0, 0.9, 0), CARE_GRIP.clipper),
    compact: home(g, [mx, TOP, mz], new THREE.Euler(0, Math.PI + 0.3, 0), CARE_GRIP.compact),
  };
}

export const GRIPS: Record<string, Grip> = {
  brush: { tip: [0, 0, Q.brush.len / 2 + Q.brush.puff * 0.4], axis: [0, 0, 1], up: [0, 1, 0], grip: CARE_GRIP.brush },
  clipper: { tip: [0, 0, Q.clipper.len / 2], axis: [0, 0, 1], up: [0, 1, 0], grip: CARE_GRIP.clipper },
  polish_brush: { tip: [0, 0, 0.004 + Q.polish.stem + 0.006], axis: [0, 0, 1], up: [0, 1, 0], grip: [0, 0, -0.008] },
  perfume: { tip: [0, Q.perfume.h + Q.perfume.neck + Q.perfume.cap * 0.5, Q.perfume.capR * 0.8], axis: [0, 0, 1], up: [0, 1, 0], grip: CARE_GRIP.perfume },
  compact: { tip: [0, Q.compact.h, 0], axis: [0, 1, 0], up: [0, 0, 1], grip: CARE_GRIP.compact },
  polish: { tip: [0, Q.polish.h, 0], axis: [0, 1, 0], up: [0, 0, 1], grip: CARE_GRIP.polish },
};

function front(f: Frame, side: number, ahead: number, up: number): Vec3 {
  return near(f, side, ahead, up);
}

export type VanityMove = {
  id: string;
  prop: string;
  enter: number;
  loop: number;
  exit: number;
  frame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame;
  away(st: FxState): string[];
};

function reachLean(f: Frame, k: number): void {
  const w = Math.sin(Math.PI * Math.min(1, Math.max(0, k)));
  nudge(f.body, "spine", SEAT.reach * w);
  nudge(f.body, "chest", SEAT.reach * 0.5 * w);
}

function picking(_g: Geo, f: Frame, side: "L" | "R", from: Hold, to: Hold, k: number, wrist: Vec3 = [0.4, 0, 0]): Hold {
  reachLean(f, k);
  if (k < 0.55) {
    const rest = front(f, side === "R" ? 0.14 : -0.14, 0.2, TOP + 0.06);
    const above: Vec3 = [from.grip[0], from.grip[1] + SEAT.above, from.grip[2]];
    const p = k < 0.35 ? mid3(rest, above, k / 0.35, 0.03) : mid3(above, from.grip, (k - 0.35) / 0.2);
    arm(f, side, p, span(k, 0, 0.35), wrist, SEAT.over[side]);
    return from;
  }
  const lifted: Hold = { ...from, at: [from.at[0], from.at[1] + SEAT.above, from.at[2]], grip: [from.grip[0], from.grip[1] + SEAT.above, from.grip[2]] };
  const h = k < 0.72 ? toward(from, lifted, (k - 0.55) / 0.17) : toward(lifted, to, (k - 0.72) / 0.28, 0.03);
  arm(f, side, h.grip, 1, wrist, lerp3(SEAT.over[side], side === "R" ? SEAT.elbowR : SEAT.elbowL, span(k, 0.72, 1)));
  return h;
}

function placing(_g: Geo, f: Frame, side: "L" | "R", from: Hold, to: Hold, k: number, wrist: Vec3 = [0.4, 0, 0]): Hold | null {
  reachLean(f, k);
  const lifted: Hold = { ...to, at: [to.at[0], to.at[1] + SEAT.above, to.at[2]], grip: [to.grip[0], to.grip[1] + SEAT.above, to.grip[2]] };
  if (k < 0.45) {
    const h = k < 0.28 ? toward(from, lifted, k / 0.28, 0.03) : toward(lifted, to, (k - 0.28) / 0.17);
    arm(f, side, h.grip, 1, wrist, lerp3(side === "R" ? SEAT.elbowR : SEAT.elbowL, SEAT.over[side], span(k, 0, 0.28)));
    return h;
  }
  const rest = front(f, side === "R" ? 0.14 : -0.14, 0.2, TOP + 0.06);
  const above: Vec3 = [to.grip[0], to.grip[1] + SEAT.above, to.grip[2]];
  const p = k < 0.62 ? mid3(to.grip, above, (k - 0.45) / 0.17) : mid3(above, rest, (k - 0.62) / 0.38, 0.02);
  arm(f, side, p, 1 - span(k, 0.62, 1), wrist, SEAT.over[side]);
  return null;
}

export const MAKEUP = { enter: 6.4, loop: 8, exit: 5.6, enterMarks: [0, 0.5, 0.71, 0.92, 1], exitMarks: [0, 0.14, 0.36, 0.58, 1], loopMarks: [0, 0.8, 1.8, 2.5, 3.5, 3.9, 5.0, 6.6, 8.0] };

function compactHold(f: Frame): Hold {
  return carry(GRIPS.compact, front(f, -0.06, 0.32, 0.98), f.heading, [0.5, 0, 0]);
}

function compactPan(f: Frame): Vec3 {
  const h = compactHold(f);
  return new THREE.Vector3(0, Q.compact.h + 0.004, 0).applyQuaternion(h.quat).add(new THREE.Vector3(...h.at)).toArray() as Vec3;
}

function brushReady(f: Frame): Hold {
  return carry(GRIPS.brush, front(f, 0.12, 0.3, 1.05), f.heading, [0.9, 0.2, 0]);
}

function brushIn(f: Frame, k: number): Hold {
  const pan = compactPan(f);
  const a = k * Math.PI * 4;
  const tip: Vec3 = [pan[0] + Math.cos(a) * 0.012, pan[1] + 0.004, pan[2] + Math.sin(a) * 0.012];
  const toFaceDown = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2 + 0.35, f.heading + 0.3, 0, "YXZ"));
  const tipOff = new THREE.Vector3(...GRIPS.brush.tip).applyQuaternion(toFaceDown);
  const at: Vec3 = [tip[0] - tipOff.x, tip[1] - tipOff.y, tip[2] - tipOff.z];
  const grip = new THREE.Vector3(...GRIPS.brush.grip).applyQuaternion(toFaceDown).add(new THREE.Vector3(...at));
  return { at, quat: toFaceDown, grip: [grip.x, grip.y, grip.z] };
}

const BRUSH_R: Aim = { at: [ANCHOR.cheekR[0] + 0.004, ANCHOR.cheekR[1] + 0.005, ANCHOR.cheekR[2] + 0.02], axis: [0.85, 0.1, -0.5], up: [0, 1, 0] };
const BRUSH_R2: Aim = { at: [ANCHOR.cheekR[0] + 0.004, ANCHOR.cheekR[1] + 0.045, ANCHOR.cheekR[2] - 0.03], axis: [0.9, 0.0, -0.4], up: [0, 1, 0] };
const BRUSH_L: Aim = { at: [ANCHOR.cheekL[0] - 0.004, ANCHOR.cheekL[1] + 0.005, ANCHOR.cheekL[2] + 0.02], axis: [-0.85, 0.1, -0.5], up: [0, 1, 0] };
const BRUSH_L2: Aim = { at: [ANCHOR.cheekL[0] - 0.004, ANCHOR.cheekL[1] + 0.045, ANCHOR.cheekL[2] - 0.03], axis: [-0.9, 0.0, -0.4], up: [0, 1, 0] };
const BRUSH_B: Aim = { at: [-0.03, ANCHOR.brow[1], ANCHOR.brow[2] + 0.004], axis: [0.2, -0.1, -1], up: [0, 1, 0] };
const BRUSH_B2: Aim = { at: [0.03, ANCHOR.brow[1], ANCHOR.brow[2] + 0.004], axis: [-0.1, -0.1, -1], up: [0, 1, 0] };
const BRUSH_N: Aim = { at: [0, ANCHOR.nose[1] - 0.01, ANCHOR.nose[2]], axis: [0.1, 0.2, -1], up: [0, 1, 0] };

function makeupLoop(g: Geo, t: number): Frame {
  const M = MAKEUP.loopMarks;
  const q = seg(t, M);
  const check = window(t, M[6], M[7], 0.4);
  const f = sitting(g, t, SEAT.lean + 0.35 * check);
  const side = 0.12 * Math.sin(((t - M[6]) / (M[7] - M[6])) * Math.PI * 2) * check;
  mirror(g, f, 0.75, -0.02, side);
  const ch = compactHold(f);
  let h: Hold;
  if (q.i === 0) h = brushIn(f, q.k);
  else if (q.i === 1) h = q.k < 0.3 ? toward(brushIn(f, 1), onFace(f, GRIPS.brush, BRUSH_R), q.k / 0.3, 0.03) : toward(onFace(f, GRIPS.brush, BRUSH_R), onFace(f, GRIPS.brush, BRUSH_R2), Math.sin(((q.k - 0.3) / 0.7) * Math.PI * 1.5) ** 2);
  else if (q.i === 2) h = q.k < 0.4 ? toward(onFace(f, GRIPS.brush, BRUSH_R2), brushIn(f, 0), q.k / 0.4, 0.03) : brushIn(f, (q.k - 0.4) / 0.6);
  else if (q.i === 3) h = q.k < 0.3 ? toward(brushIn(f, 1), onFace(f, GRIPS.brush, BRUSH_L), q.k / 0.3, 0.03) : toward(onFace(f, GRIPS.brush, BRUSH_L), onFace(f, GRIPS.brush, BRUSH_L2), Math.sin(((q.k - 0.3) / 0.7) * Math.PI * 1.5) ** 2);
  else if (q.i === 4) h = toward(onFace(f, GRIPS.brush, BRUSH_L2), brushIn(f, 0), q.k, 0.03);
  else if (q.i === 5) {
    const a = toward(brushIn(f, 0), onFace(f, GRIPS.brush, BRUSH_B), span(q.k, 0, 0.3), 0.03);
    h = q.k < 0.3 ? a : q.k < 0.65 ? toward(onFace(f, GRIPS.brush, BRUSH_B), onFace(f, GRIPS.brush, BRUSH_B2), span(q.k, 0.3, 0.65)) : toward(onFace(f, GRIPS.brush, BRUSH_B2), onFace(f, GRIPS.brush, BRUSH_N), span(q.k, 0.65, 1));
  } else if (q.i === 6) h = toward(onFace(f, GRIPS.brush, BRUSH_N), brushReady(f), span(q.k, 0, 0.3), 0.03);
  else h = toward(brushReady(f), brushIn(f, 0), q.k, 0.03);
  const up = raised(h.grip, ch.grip[1] + 0.05, ch.grip[1] + 0.25);
  arm(f, "R", h.grip, 1, [0.5, 0, 0.3], lerp3(SEAT.elbowR, SEAT.face.R, up));
  arm(f, "L", ch.grip, 1, [0.3, 0, -0.2]);
  f.held = [held("makeup_brush", "R", f, h), held("compact", "L", f, ch)];
  return f;
}

function makeupFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const g = geoOf(ctx);
  const C = MAKEUP;
  const H = homes(g);
  if (phase === "loop") return makeupLoop(g, t);
  if (phase === "enter") {
    const q = seg(t / C.enter, C.enterMarks);
    if (q.i === 0) return sitDown(g, t, q.k);
    const f = mirror(g, sitting(g, t, SEAT.lean * span(t / C.enter, C.enterMarks[1], 1)), 0.5);
    if (q.i === 1) {
      const h = picking(g, f, "L", H.compact, compactHold(f), q.k, [0.3, 0, -0.2]);
      f.held = q.k >= SEAT.grasp ? [held("compact", "L", f, h)] : [];
      return f;
    }
    const ch = compactHold(f);
    arm(f, "L", ch.grip, 1, [0.3, 0, -0.2]);
    if (q.i === 2) {
      const h = picking(g, f, "R", H.brush, brushReady(f), q.k, [0.5, 0, 0.3]);
      f.held = q.k >= SEAT.grasp ? [held("makeup_brush", "R", f, h), held("compact", "L", f, ch)] : [held("compact", "L", f, ch)];
      return f;
    }
    const h = toward(brushReady(f), brushIn(f, 0), q.k, 0.03);
    arm(f, "R", h.grip, 1, [0.5, 0, 0.3]);
    f.held = [held("makeup_brush", "R", f, h), held("compact", "L", f, ch)];
    return f;
  }
  if (info.cut) return cutUp(g, t, t / C.exit);
  const q = seg(t / C.exit, C.exitMarks);
  if (q.i === 3) return standUp(g, t, q.k);
  const f = mirror(g, sitting(g, t, SEAT.lean), 0.5 * (1 - q.k));
  const ch = compactHold(f);
  if (q.i === 0) {
    const h = toward(brushIn(f, 0), brushReady(f), q.k, 0.03);
    arm(f, "R", h.grip, 1, [0.5, 0, 0.3]);
    arm(f, "L", ch.grip, 1, [0.3, 0, -0.2]);
    if (!info.cut) f.held = [held("makeup_brush", "R", f, h), held("compact", "L", f, ch)];
    return f;
  }
  if (q.i === 1) {
    const h = placing(g, f, "R", brushReady(f), H.brush, q.k, [0.5, 0, 0.3]);
    arm(f, "L", ch.grip, 1, [0.3, 0, -0.2]);
    if (!info.cut) f.held = h ? [held("makeup_brush", "R", f, h), held("compact", "L", f, ch)] : [held("compact", "L", f, ch)];
    return f;
  }
  const h = placing(g, f, "L", ch, H.compact, q.k, [0.3, 0, -0.2]);
  if (!info.cut) f.held = h ? [held("compact", "L", f, h)] : [];
  return f;
}

export const CLIP = { enter: 5.4, loop: 6, exit: 4.8, enterMarks: [0, 0.6, 0.85, 1], exitMarks: [0, 0.2, 0.46, 1] };

function leftHand(f: Frame, turn = 0): Vec3 {
  return front(f, -0.05 - 0.02 * turn, 0.33, 0.96 + 0.03 * turn);
}

function fingertips(f: Frame, i: number): Vec3 {
  const p = leftHand(f);
  const fwd = near(f, 0, 1, 0);
  const dx = fwd[0] - f.x;
  const dz = fwd[2] - f.y;
  const r = near(f, 1, 0, 0);
  const rx = r[0] - f.x;
  const rz = r[2] - f.y;
  const s = (i - 2) * 0.008;
  return [p[0] + dx * 0.005 + rx * s, p[1] - 0.025, p[2] + dz * 0.005 + rz * s];
}

function clipperAt(f: Frame, i: number, squeeze: number): Hold {
  const tip = fingertips(f, i);
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.15, f.heading - 2.2, 0, "YXZ"));
  const off = new THREE.Vector3(...GRIPS.clipper.tip).applyQuaternion(q);
  const at: Vec3 = [tip[0] - off.x, tip[1] - off.y - 0.002 * squeeze, tip[2] - off.z];
  const grip = new THREE.Vector3(...GRIPS.clipper.grip).applyQuaternion(q).add(new THREE.Vector3(...at));
  return { at, quat: q, grip: [grip.x, grip.y, grip.z] };
}

function clipperReady(f: Frame): Hold {
  return carry(GRIPS.clipper, front(f, 0.12, 0.3, 0.98), f.heading, [0.1, -0.6, 0]);
}

function clipLoop(g: Geo, t: number): Frame {
  const f = sitting(g, t, SEAT.lean + 0.1);
  lookTo(f, leftHand(f), 0.8);
  const per = 1.0;
  const i = Math.min(4, Math.floor(t / per));
  const k = t / per - i;
  let h: Hold;
  let turn = 0;
  if (t < 5) {
    const squeeze = Math.sin(span(k, 0.35, 0.75) * Math.PI);
    const prev = clipperAt(f, Math.max(0, i - 1), 0);
    h = i > 0 && k < 0.3 ? toward(prev, clipperAt(f, i, 0), k / 0.3, 0.012) : clipperAt(f, i, squeeze);
    if (i === 0 && k < 0.3) h = toward(clipperReady(f), clipperAt(f, 0, 0), k / 0.3, 0.02);
  } else {
    const kk = (t - 5) / 1;
    turn = Math.sin(kk * Math.PI);
    h = kk < 0.4 ? toward(clipperAt(f, 4, 0), clipperReady(f), kk / 0.4, 0.02) : clipperReady(f);
  }
  arm(f, "L", leftHand(f, turn), 1, [0.1, 0, -0.3 - 1.2 * turn], [0.7, -0.9, -0.1]);
  arm(f, "R", h.grip, 1, [0.4, 0, 0.4]);
  f.held = [held("nail_clipper", "R", f, h)];
  return f;
}

function clipFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const g = geoOf(ctx);
  const C = CLIP;
  const H = homes(g);
  if (phase === "loop") return clipLoop(g, t);
  if (phase === "enter") {
    const q = seg(t / C.enter, C.enterMarks);
    if (q.i === 0) return sitDown(g, t, q.k);
    const f = sitting(g, t, (SEAT.lean + 0.1) * span(t / C.enter, C.enterMarks[1], 1));
    lookTo(f, q.i === 1 ? H.clipper.at : leftHand(f), 0.8);
    if (q.i === 1) {
      const h = picking(g, f, "R", H.clipper, clipperReady(f), q.k, [0.4, 0, 0.4]);
      f.held = q.k >= SEAT.grasp ? [held("nail_clipper", "R", f, h)] : [];
      return f;
    }
    const h = clipperReady(f);
    arm(f, "R", h.grip, 1, [0.4, 0, 0.4]);
    arm(f, "L", leftHand(f), span(q.k, 0, 1), [0.1, 0, -0.3], [0.7, -0.9, -0.1]);
    f.held = [held("nail_clipper", "R", f, h)];
    return f;
  }
  if (info.cut) return cutUp(g, t, t / C.exit);
  const q = seg(t / C.exit, C.exitMarks);
  if (q.i === 2) return standUp(g, t, q.k);
  const f = sitting(g, t, SEAT.lean * (1 - q.k));
  if (q.i === 0) {
    const h = clipperReady(f);
    arm(f, "R", h.grip, 1, [0.4, 0, 0.4]);
    arm(f, "L", leftHand(f), 1 - span(q.k, 0, 1), [0.1, 0, -0.3], [0.7, -0.9, -0.1]);
    if (!info.cut) f.held = [held("nail_clipper", "R", f, h)];
    return f;
  }
  const h = placing(g, f, "R", clipperReady(f), H.clipper, q.k, [0.4, 0, 0.4]);
  if (!info.cut && h) f.held = [held("nail_clipper", "R", f, h)];
  return f;
}

export const POLISH = { enter: 6.8, loop: 8, exit: 5.2, enterMarks: [0, 0.47, 0.66, 0.82, 1], exitMarks: [0, 0.12, 0.24, 0.46, 1], loopMarks: [0, 0.6, 1.3, 2.0, 2.6, 3.3, 4.0, 4.6, 5.4, 6.8, 7.4, 8.0] };

function bottleSpot(f: Frame): Vec3 {
  return front(f, 0.06, 0.47, TOP);
}

function flatHand(f: Frame, lift = 0): Vec3 {
  return front(f, -0.08, 0.43, TOP + 0.035 + lift);
}

function nails(f: Frame, i: number, lift = 0): Vec3 {
  const p = flatHand(f, lift);
  const fwd = near(f, 0, 1, 0);
  const r = near(f, 1, 0, 0);
  const s = i === 4 ? 0.025 : (i - 1.5) * 0.008;
  const ahead = i === 4 ? -0.01 : 0.01 - Math.abs(i - 1.5) * 0.004;
  return [p[0] + (fwd[0] - f.x) * ahead + (r[0] - f.x) * s, p[1] - 0.012, p[2] + (fwd[2] - f.y) * ahead + (r[2] - f.y) * s];
}

function brushAt(f: Frame, tip: Vec3, tilt = 0.9): Hold {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, f.heading + 0.5, 0, "YXZ"));
  const off = new THREE.Vector3(...GRIPS.polish_brush.tip).applyQuaternion(q);
  const at: Vec3 = [tip[0] - off.x, tip[1] - off.y, tip[2] - off.z];
  const grip = new THREE.Vector3(...GRIPS.polish_brush.grip).applyQuaternion(q).add(new THREE.Vector3(...at));
  return { at, quat: q, grip: [grip.x, grip.y, grip.z] };
}

function dipAt(f: Frame, k: number): Hold {
  const b = bottleSpot(f);
  return brushAt(f, [b[0], b[1] + Q.polish.h * 0.55 + 0.012 * Math.sin(k * Math.PI), b[2]], 1.45);
}

function capOn(f: Frame): Hold {
  const b = bottleSpot(f);
  return brushAt(f, [b[0], b[1] + Q.polish.h + 0.006 + Q.polish.stem + 0.006 - 0.004, b[2]], Math.PI / 2 + 0.0);
}

function polishLoop(g: Geo, t: number): Frame {
  const M = POLISH.loopMarks;
  const q = seg(t, M);
  const blowing = window(t, M[8], M[10], 0.4);
  const f = sitting(g, t, SEAT.lean + 0.25 - 0.15 * blowing);
  const paint = (i: number, k: number) => {
    const n = nails(f, i);
    const w = Math.sin(k * Math.PI * 3) * 0.004;
    return brushAt(f, [n[0] + w, n[1] + 0.003, n[2] + w]);
  };
  let h: Hold;
  if (q.i === 0 || q.i === 3 || q.i === 6) h = q.k < 0.4 && q.i > 0 ? toward(paint(q.i === 3 ? 1 : 3, 1), dipAt(f, 0), q.k / 0.4, 0.03) : dipAt(f, span(q.k, 0.4, 1));
  else if (q.i === 1) h = q.k < 0.3 ? toward(dipAt(f, 1), paint(0, 0), q.k / 0.3, 0.03) : paint(0, q.k);
  else if (q.i === 2) h = q.k < 0.25 ? toward(paint(0, 1), paint(1, 0), q.k / 0.25, 0.008) : paint(1, q.k);
  else if (q.i === 4) h = q.k < 0.3 ? toward(dipAt(f, 1), paint(2, 0), q.k / 0.3, 0.03) : paint(2, q.k);
  else if (q.i === 5) h = q.k < 0.25 ? toward(paint(2, 1), paint(3, 0), q.k / 0.25, 0.008) : paint(3, q.k);
  else if (q.i === 7) h = q.k < 0.3 ? toward(dipAt(f, 1), paint(4, 0), q.k / 0.3, 0.03) : paint(4, q.k);
  else if (q.i === 8) h = toward(paint(4, 1), dipAt(f, 0), q.k, 0.04);
  else h = dipAt(f, 0);
  const mouth = headAt(f, [ANCHOR.lip[0] + 0.03, ANCHOR.lip[1] - 0.01, ANCHOR.lip[2] + 0.09]);
  const lhand = blowing > 0 ? mid3(flatHand(f), mouth, blowing, 0.03) : flatHand(f);
  lookTo(f, blowing > 0.5 ? mouth : nails(f, 2), 0.8);
  arm(f, "L", lhand, 1, [0.5 + 0.3 * blowing, 0, -0.2 - 0.6 * blowing], blowing > 0 ? SEAT.face.L : [0.7, -0.9, -0.1]);
  arm(f, "R", h.grip, 1, [0.4, 0, 0.3]);
  f.held = [held("polish_brush", "R", f, h), setOn("polish_bottle_open", f, bottleSpot(f), f.heading)];
  return f;
}

function polishFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const g = geoOf(ctx);
  const C = POLISH;
  const H = homes(g);
  const setDown = (f: Frame): Hold => {
    const b = bottleSpot(f);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), f.heading);
    const grip = new THREE.Vector3(...CARE_GRIP.polish).applyQuaternion(q).add(new THREE.Vector3(...b));
    return { at: b, quat: q, grip: [grip.x, grip.y, grip.z] };
  };
  if (phase === "loop") return polishLoop(g, t);
  if (phase === "enter") {
    const q = seg(t / C.enter, C.enterMarks);
    if (q.i === 0) return sitDown(g, t, q.k);
    const f = sitting(g, t, (SEAT.lean + 0.25) * span(t / C.enter, C.enterMarks[1], 1));
    lookTo(f, bottleSpot(f), 0.7);
    if (q.i === 1) {
      const h = picking(g, f, "R", H.polish, setDown(f), q.k, [0.3, 0, 0.3]);
      f.held = q.k >= SEAT.grasp ? [held("polish_bottle", "R", f, h)] : [];
      return f;
    }
    if (q.i === 2) {
      const lid = toward(capOn(f), dipAt(f, 0), span(q.k, 0.35, 1), 0.04);
      const twist = Math.sin(span(q.k, 0, 0.35) * Math.PI * 3) * 0.6;
      arm(f, "R", lid.grip, 1, [0.4, 0, 0.3 + twist]);
      f.held = q.k < 0.35 ? [held("polish_bottle", null, f, setDown(f))] : [held("polish_brush", "R", f, lid), setOn("polish_bottle_open", f, bottleSpot(f), f.heading)];
      return f;
    }
    const h = dipAt(f, 0);
    arm(f, "R", h.grip, 1, [0.4, 0, 0.3]);
    const edge = front(f, -0.08, 0.3, TOP + SEAT.edge);
    arm(f, "L", q.k < 0.5 ? edge : mid3(edge, flatHand(f), (q.k - 0.5) / 0.5), span(q.k, 0, 0.5), [0.5, 0, -0.2], [0.7, -0.9, -0.1]);
    f.held = [held("polish_brush", "R", f, h), setOn("polish_bottle_open", f, bottleSpot(f), f.heading)];
    return f;
  }
  if (info.cut) return cutUp(g, t, t / C.exit);
  const q = seg(t / C.exit, C.exitMarks);
  if (q.i === 3) return standUp(g, t, q.k);
  const f = sitting(g, t, (SEAT.lean + 0.25) * (q.i === 2 ? 1 - q.k : 1));
  lookTo(f, bottleSpot(f), 0.7 * (q.i === 2 ? 1 - q.k : 1));
  if (q.i === 0) {
    const h = toward(dipAt(f, 0), capOn(f), q.k, 0.03);
    arm(f, "R", h.grip, 1, [0.4, 0, 0.3 - Math.sin(span(q.k, 0.6, 1) * Math.PI * 3) * 0.6]);
    arm(f, "L", q.k < 0.5 ? mid3(flatHand(f), front(f, -0.08, 0.3, TOP + SEAT.edge), q.k / 0.5) : front(f, -0.08, 0.3, TOP + SEAT.edge), 1 - span(q.k, 0.5, 1), [0.5, 0, -0.2], [0.7, -0.9, -0.1]);
    if (!info.cut) f.held = [held("polish_brush", "R", f, h), setOn("polish_bottle_open", f, bottleSpot(f), f.heading)];
    return f;
  }
  if (q.i === 1) {
    const h = setDown(f);
    arm(f, "R", capOn(f).grip, 1, [0.4, 0, 0.3]);
    if (!info.cut) f.held = [held("polish_bottle", "R", f, h)];
    return f;
  }
  const h = placing(g, f, "R", setDown(f), H.polish, q.k, [0.3, 0, 0.3]);
  if (!info.cut && h) f.held = [held("polish_bottle", "R", f, h)];
  return f;
}

export const PERFUME = { enter: 5.4, loop: 6, exit: 4.8, enterMarks: [0, 0.6, 0.85, 1], exitMarks: [0, 0.18, 0.46, 1], loopMarks: [0, 0.6, 1.2, 1.8, 2.4, 3.0, 3.4, 4.6, 5.4, 6.0] };

function perfumeReady(f: Frame): Hold {
  return carry(GRIPS.perfume, front(f, 0.1, 0.3, 1.0), f.heading, [0, 0, 0]);
}

function sprayAt(f: Frame, target: Vec3, dist: number, out: Vec3): Hold {
  const n = Math.hypot(out[0], out[1], out[2]);
  const u: Vec3 = [out[0] / n, out[1] / n, out[2] / n];
  return onFace(f, GRIPS.perfume, { at: [target[0] + u[0] * dist, target[1] + u[1] * dist, target[2] + u[2] * dist], axis: [-u[0], -u[1], -u[2]], up: [0, 1, 0] });
}

function wristL(f: Frame, lift = 0): Vec3 {
  return front(f, -0.02, 0.34, 1.0 + lift);
}

function mist(f: Frame, h: Hold, k: number): Held | null {
  if (k <= 0.001) return null;
  const tip = new THREE.Vector3(...GRIPS.perfume.tip).applyQuaternion(h.quat).add(new THREE.Vector3(...h.at));
  const dir = new THREE.Vector3(0, 0, 1).applyQuaternion(h.quat);
  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
  const m: Hold = { at: [tip.x, tip.y, tip.z], quat, grip: [tip.x, tip.y, tip.z] };
  return held("perfume_mist", null, f, m, k);
}

function perfumeLoop(g: Geo, t: number): Frame {
  const M = PERFUME.loopMarks;
  const q = seg(t, M);
  const f = sitting(g, t, SEAT.lean);
  const neckR = sprayAt(f, ANCHOR.neckR, 0.2, [-0.6, 0.1, 0.8]);
  const neckL = sprayAt(f, ANCHOR.neckL, 0.2, [0.5, 0.1, 0.85]);
  const wrist = (lift = 0) => {
    const w = wristL(f, lift);
    return carry(GRIPS.perfume, [w[0] + 0.02, w[1] + 0.02, w[2]], f.heading, [-0.3, -0.9, 0]);
  };
  let h: Hold;
  let puff = 0;
  let lw = 0;
  if (q.i === 0) h = toward(perfumeReady(f), neckR, q.k, 0.03);
  else if (q.i === 1) {
    h = neckR;
    puff = Math.sin(span(q.k, 0.1, 0.9) * Math.PI);
  } else if (q.i === 2) h = toward(neckR, neckL, q.k, 0.04);
  else if (q.i === 3) {
    h = neckL;
    puff = Math.sin(span(q.k, 0.1, 0.9) * Math.PI);
  } else if (q.i === 4) {
    h = toward(neckL, wrist(), q.k, 0.03);
    lw = span(q.k, 0, 0.7);
  } else if (q.i === 5) {
    h = wrist();
    lw = 1;
    puff = Math.sin(span(q.k, 0.1, 0.9) * Math.PI) * 0.8;
  } else if (q.i === 6) {
    h = toward(wrist(), perfumeReady(f), q.k, 0.03);
    lw = 1;
  } else if (q.i === 7) {
    h = perfumeReady(f);
    lw = 1;
  } else if (q.i === 8) {
    h = perfumeReady(f);
    lw = 1 - span(q.k, 0, 1);
  } else h = perfumeReady(f);
  const low = front(f, -0.18, 0.12, 0.85);
  const ready = perfumeReady(f);
  const rubAt: Vec3 = [ready.grip[0], ready.grip[1] - 0.06, ready.grip[2]];
  const wob = Math.sin(((t - M[7]) / (M[8] - M[7])) * Math.PI * 4) * 0.025 * window(t, M[7], M[8], 0.25);
  const lp = q.i <= 4 ? mid3(low, wristL(f), lw, 0.02) : q.i <= 6 ? wristL(f) : q.i === 7 ? mid3(wristL(f), [rubAt[0] + wob, rubAt[1], rubAt[2]], span(q.k, 0, 0.3)) : q.i === 8 ? mid3(rubAt, low, q.k, 0.02) : low;
  mirror(g, f, 0.7 * (1 - lw * 0.6), 0, (q.i === 1 ? -0.1 : q.i === 3 ? 0.1 : 0));
  arm(f, "R", h.grip, 1, [0.2, 0, 0.1], lerp3(SEAT.elbowR, SEAT.face.R, raised(h.grip, 1.05, 1.2)));
  arm(f, "L", lp, lw, [0.2, 0, -0.9 * lw]);
  const m = mist(f, h, puff);
  f.held = m ? [held("perfume_bottle", "R", f, h), m] : [held("perfume_bottle", "R", f, h)];
  return f;
}

function perfumeFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const g = geoOf(ctx);
  const C = PERFUME;
  const H = homes(g);
  if (phase === "loop") return perfumeLoop(g, t);
  if (phase === "enter") {
    const q = seg(t / C.enter, C.enterMarks);
    if (q.i === 0) return sitDown(g, t, q.k);
    const f = mirror(g, sitting(g, t, SEAT.lean * span(t / C.enter, C.enterMarks[1], 1)), 0.6);
    if (q.i === 1) {
      const h = picking(g, f, "R", H.perfume, perfumeReady(f), q.k, [0.2, 0, 0.1]);
      f.held = q.k >= SEAT.grasp ? [held("perfume_bottle", "R", f, h)] : [];
      return f;
    }
    const h = perfumeReady(f);
    arm(f, "R", h.grip, 1, [0.2, 0, 0.1]);
    f.held = [held("perfume_bottle", "R", f, h)];
    return f;
  }
  if (info.cut) return cutUp(g, t, t / C.exit);
  const q = seg(t / C.exit, C.exitMarks);
  if (q.i === 2) return standUp(g, t, q.k);
  const f = mirror(g, sitting(g, t, SEAT.lean * (1 - (q.i === 1 ? q.k : 0))), 0.6 * (1 - q.k));
  if (q.i === 0) {
    const h = perfumeReady(f);
    arm(f, "R", h.grip, 1, [0.2, 0, 0.1]);
    if (!info.cut) f.held = [held("perfume_bottle", "R", f, h)];
    return f;
  }
  const h = placing(g, f, "R", perfumeReady(f), H.perfume, q.k, [0.2, 0, 0.1]);
  if (!info.cut && h) f.held = [held("perfume_bottle", "R", f, h)];
  return f;
}

function between(st: FxState, enter: number, enterAt: number, exit: number, exitAt: number): boolean {
  if (st.phase === "enter") return st.t >= enter * enterAt + SEAT.fade;
  if (st.phase === "exit") return !st.cut && st.t < exit * exitAt - SEAT.fade;
  return st.phase === "loop";
}

function graspAt(marks: number[], i: number): number {
  return marks[i] + (marks[i + 1] - marks[i]) * SEAT.grasp;
}

function releaseAt(marks: number[], i: number): number {
  return marks[i] + (marks[i + 1] - marks[i]) * SEAT.release;
}

export const VANITY_MOVES: VanityMove[] = [
  {
    id: "makeup",
    prop: "makeup_brush",
    ...MAKEUP,
    frame: makeupFrame,
    away: (st) => [
      ...(between(st, MAKEUP.enter, graspAt(MAKEUP.enterMarks, 2), MAKEUP.exit, releaseAt(MAKEUP.exitMarks, 1)) ? ["dresser.brush.mine"] : []),
      ...(between(st, MAKEUP.enter, graspAt(MAKEUP.enterMarks, 1), MAKEUP.exit, releaseAt(MAKEUP.exitMarks, 2)) ? ["dresser.compact"] : []),
    ],
  },
  { id: "nail_clip", prop: "nail_clipper", ...CLIP, frame: clipFrame, away: (st) => (between(st, CLIP.enter, graspAt(CLIP.enterMarks, 1), CLIP.exit, releaseAt(CLIP.exitMarks, 1)) ? ["dresser.clipper"] : []) },
  { id: "nail_polish", prop: "polish_brush", ...POLISH, frame: polishFrame, away: (st) => (between(st, POLISH.enter, graspAt(POLISH.enterMarks, 1), POLISH.exit, releaseAt(POLISH.exitMarks, 2)) ? ["dresser.polish"] : []) },
  { id: "perfume", prop: "perfume_bottle", ...PERFUME, frame: perfumeFrame, away: (st) => (between(st, PERFUME.enter, graspAt(PERFUME.enterMarks, 1), PERFUME.exit, releaseAt(PERFUME.exitMarks, 1)) ? ["dresser.perfume"] : []) },
];

const allow = [
  { body: /^forearm\.[LR]$/, part: /^dresser\.(top|edge)$/ },
  { body: /^(hips|thigh\.[LR])$/, part: /^dresser\.stool\.(seat|cushion|base)$/ },
  { body: /^hand\./, part: /^(dresser\.(top|edge|cup|tray|vein|clipper|perfume|polish|compact|brush)|prop\.)/ },
];

function vanityFx(live: Live) {
  const names = ["dresser.brush.mine", "dresser.compact", "dresser.clipper", "dresser.polish", "dresser.perfume"];
  const parts = new Map(names.map((n) => [n, named(live, n)]));
  return (st: FxState) => {
    const m = VANITY_MOVES.find((x) => x.id === st.move);
    const hide = new Set(m && st.phase !== "idle" ? m.away(st) : []);
    for (const [n, list] of parts) for (const o of list) o.visible = !hide.has(n);
  };
}

export const VANITY_KITS: Kit[] = [
  {
    kind: "vanity",
    moves: VANITY_MOVES.map((m): MoveDef => ({ id: m.id, group: "idle_time", item: "vanity", held: m.prop, enter: m.enter, loop: m.loop, exit: m.exit, facing: "pose", exitBlend: SEAT.exitBlend, allow, frame: fadeHeld(m.frame) })),
    fx: vanityFx,
  },
];
