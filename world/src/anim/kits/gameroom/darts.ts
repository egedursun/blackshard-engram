import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { GAMEROOM_GEAR, dartFace } from "../../../items/gameroom-gear";
import { bodyRot } from "../../face";
import { toRoot, toWorld, type Foot, type Frame, type Held } from "../../frame";
import { ANKLE } from "../../ik";
import { leanBody } from "../../stance";
import { spot } from "../../spots";
import { at, clamp01, easedSpeed, pathOf, smooth, spotOf, standing, walkAlong } from "../kit";
import { FADE, fadeHeld, lookTo, reachTo, seg, step } from "../private/util";
import { stepPath, stepTo } from "./steps";
import { pinPalm } from "./hands";
import type { Ctx, FxState, Info, Kit, Live, Phase, Spot, Stopped } from "../types";

const D = GAMEROOM_GEAR.dart;

export const DARTS = {
  enter: 1.0,
  exit: 1.4,
  turn: 0.45,
  lean: 0.12,
  look: 0.9,
  gaze: 0.9,
  glance: 0.6,
  apart: 0.03,
  walk: 1.5,
  pivot: 0.9,
  settle: 0.45,
  pull: 1.5,
  closer: 0.06,
  reachable: 0.75,
  top: 0.14,
  elbowPull: [-0.9, -0.8, -0.25] as Vec3,
  throw: 2.1,
  after: 0.55,
  speed: 7.2,
  gravity: 9.81,
  feet: { front: [-0.1, 0.17] as [number, number], back: [0.13, -0.1] as [number, number], frontYaw: -0.38, backYaw: 0.25 },
  marks: [0, 0.45, 1.0, 1.24, 1.38, 1.85, 2.1],
  pullMarks: [0, 0.65, 0.85, 1.32, 1.5],
  aim: { ahead: 0.3, up: 0.2 },
  draw: { ahead: 0.1, up: 0.22 },
  release: { ahead: 0.42, up: 0.2 },
  follow: { ahead: 0.54, up: 0.05 },
  shoulder: { right: 0.18, up: 1.4 },
  spare: { right: -0.04, up: 1.1, ahead: 0.27 },
  load: { right: 0.02, up: 1.13, ahead: 0.3 },
  relax: { right: 0.14, up: 1.0, ahead: 0.18 },
  fan: 0.12,
  elbowAim: [-0.35, -0.55, 0.75] as Vec3,
  elbowRest: [-0.8, -1, -0.2] as Vec3,
  elbowL: [0.8, -1, -0.1] as Vec3,
  grab: 0.04,
  pullBack: 0.11,
  aimT20: [0, 0.135] as [number, number],
  spread: 0.045,
  wrist: [0.25, 0, 0.35] as Vec3,
};

const C = DARTS;

const LOOK_END = C.look;
const WALK_END = LOOK_END + C.walk;
const PULL_END = WALK_END + C.pull * 3;
const BACK_TURN = PULL_END + C.pivot;
const BACK_WALK = BACK_TURN + C.walk;
const FACE_END = BACK_WALK + C.pivot;
const SET_END = FACE_END + C.settle;
const THROW_END = SET_END + C.throw * 3;
export const DARTS_LOOP = THROW_END + C.after;

export const DART_TIMES = { look: LOOK_END, walk: WALK_END, pull: PULL_END, back: BACK_WALK, face: FACE_END, set: SET_END, throws: THROW_END };

function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

export function landing(cycle: number, k: number): [number, number] {
  if (cycle < 0) return D.rest[k];
  const p = raw(cycle, k);
  for (let j = 0; j < k; j++) {
    const o = landing(cycle, j);
    const d = Math.hypot(p[0] - o[0], p[1] - o[1]);
    if (d < C.apart) {
      const a = Math.atan2(p[1] - o[1], p[0] - o[0]) || k;
      return [o[0] + Math.cos(a) * C.apart, o[1] + Math.sin(a) * C.apart];
    }
  }
  return p;
}

function raw(cycle: number, k: number): [number, number] {
  const n = cycle * 3 + k;
  const r = C.spread * Math.sqrt(-2 * Math.log(Math.max(1e-3, hash(n)))) * 0.8;
  const a = hash(n + 0.5) * Math.PI * 2;
  const wide = hash(n + 0.25) > 0.8 ? 1.9 : 1;
  const x = C.aimT20[0] + Math.cos(a) * r * wide;
  const y = C.aimT20[1] + Math.sin(a) * r * wide;
  const lim = D.board * C.reachable;
  const m = Math.hypot(x, y);
  const p: [number, number] = m > lim ? [(x / m) * lim, (y / m) * lim] : [x, y];
  return [p[0], Math.min(p[1], C.top)];
}

export function stuckPose(s: Spot, p: [number, number]): { at: Vec3; quat: THREE.Quaternion } {
  const into = new THREE.Vector3(0, -Math.sin(D.tilt), -Math.cos(D.tilt));
  const reach = D.barrel / 2 + D.point - D.depth;
  const face = dartFace(s.place);
  const local = new THREE.Vector3(p[0] - into.x * reach, D.center + p[1] - into.y * reach, face - into.z * reach);
  const w = s.model(local.x, local.y, local.z);
  const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.place.yaw);
  const q = yaw.multiply(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), into));
  return { at: w, quat: q };
}

export function boardPoint(s: Spot, p: [number, number]): Vec3 {
  return s.model(p[0], D.center + p[1], dartFace(s.place));
}

export function dartHeld(k: number, f: Pick<Frame, "heading">, pos: Vec3, quat: THREE.Quaternion, hand: "L" | "R" | null = "R"): Held {
  return { kind: `dart.${k}`, hand, opacity: 1, at: pos, rot: bodyRot({ at: pos, quat, grip: pos }, f.heading) };
}

export function aimQuat(dir: THREE.Vector3): THREE.Quaternion {
  return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.clone().normalize());
}

export type Land = (cycle: number, k: number) => [number, number];

export type Geo = { s: Spot; line: { x: number; y: number }; board: { x: number; y: number }; look: number; throwH: number; land: Land };

export function geoOf(s: Spot, land: Land = landing): Geo {
  const alt = s.alt!;
  const f = { x: Math.sin(s.poseLook), y: Math.cos(s.poseLook) };
  return { s, line: s.pose, board: { x: alt.pose.x + f.x * C.closer, y: alt.pose.y + f.y * C.closer }, look: s.poseLook, throwH: s.poseLook + C.turn, land };
}

function geo(ctx: Ctx): Geo {
  const s = spotOf(ctx);
  return geoOf(s);
}

function stanceFeet(): Partial<Record<"L" | "R", Foot>> {
  const F = C.feet;
  return {
    R: { p: [F.front[0], ANKLE, F.front[1]], knee: [-0.1, 0, 1], yaw: F.frontYaw },
    L: { p: [F.back[0], ANKLE, F.back[1]], knee: [0.15, 0, 1], yaw: F.backYaw },
  };
}

export function rest(g: Geo, t: number): Frame {
  return standing(g.line.x, g.line.y, g.look, t);
}

export function stance(g: Geo, t: number): Frame {
  const f = standing(g.line.x, g.line.y, g.throwH, t);
  f.feet = stanceFeet();
  f.body = leanBody(f.body, C.lean);
  return f;
}

function shoulder(f: Frame): Vec3 {
  return at(f, C.shoulder.right, C.shoulder.up, 0);
}

function throwDir(f: Frame, target: Vec3): THREE.Vector3 {
  const s = shoulder(f);
  return new THREE.Vector3(target[0] - s[0], 0, target[2] - s[2]).normalize();
}

function plane(f: Frame, target: Vec3, ahead: number, up: number): Vec3 {
  const s = shoulder(f);
  const a = throwDir(f, target);
  return [s[0] + a.x * ahead, s[1] + up, s[2] + a.z * ahead];
}

function localDir(f: Frame, world: THREE.Vector3): Vec3 {
  const p = toRoot(f, [f.x + world.x, world.y, f.y + world.z]);
  return [p[0], p[1], p[2]];
}

function spareDir(f: Pick<Frame, "heading">, fan: number): THREE.Vector3 {
  return new THREE.Vector3(...toWorld({ x: 0, y: 0, heading: f.heading + fan }, [0, 0.55, 1])).normalize();
}

function spareHeld(f: Frame, kinds: number[]): Held[] {
  const base = at(f, C.spare.right, C.spare.up, C.spare.ahead);
  const n = kinds.length;
  return kinds.map((k, i) => dartHeld(k, f, [base[0], base[1] + 0.02, base[2]], aimQuat(spareDir(f, (i - (n - 1) / 2) * C.fan)), "L"));
}

export function holdSpare(f: Frame, n: number, from: number, w = n > 0 ? 1 : 0): Frame {
  return holdKinds(f, Array.from({ length: Math.max(0, n) }, (_, i) => from + i), w);
}

function holdKinds(f: Frame, kinds: number[], w = kinds.length > 0 ? 1 : 0): Frame {
  if (kinds.length <= 0 && w <= 0) return f;
  reachTo(f, "L", at(f, C.spare.right, C.spare.up, C.spare.ahead), kinds.length > 0 ? 1 : w, { elbow: C.elbowL, wrist: [0.3, 0, -0.5] });
  pinPalm(f, "L");
  f.held.push(...spareHeld(f, kinds));
  return f;
}

export function pullOrder(cycle: number, land: Land = landing): number[] {
  return [0, 1, 2].sort((a, b) => land(cycle, b)[0] - land(cycle, a)[0]);
}

export function flight(release: Vec3, land: Vec3): { time: number; at(u: number): { p: Vec3; v: THREE.Vector3 } } {
  const dx = land[0] - release[0];
  const dz = land[2] - release[2];
  const dist = Math.hypot(dx, dz);
  const time = dist / C.speed;
  const vy = (land[1] - release[1] + 0.5 * C.gravity * time * time) / time;
  return {
    time,
    at(u: number) {
      const q = Math.min(time, Math.max(0, u));
      const p: Vec3 = [release[0] + (dx / time) * q, release[1] + vy * q - 0.5 * C.gravity * q * q, release[2] + (dz / time) * q];
      return { p, v: new THREE.Vector3(dx / time, vy - C.gravity * q, dz / time) };
    },
  };
}

export function releasePoint(g: Geo, f: Frame, k: number, cycle: number): Vec3 {
  return plane(f, boardPoint(g.s, g.land(cycle, k)), C.release.ahead, C.release.up);
}

export function throwing(g: Geo, t: number, k: number, u: number, cycle: number): Frame {
  const f = stance(g, t);
  const spot2 = g.land(cycle, k);
  const target = boardPoint(g.s, spot2);
  const q = seg(u, C.marks);
  const aimP = plane(f, target, C.aim.ahead, C.aim.up);
  const drawP = plane(f, target, C.draw.ahead, C.draw.up);
  const relP = plane(f, target, C.release.ahead, C.release.up);
  const follow = plane(f, target, C.follow.ahead, C.follow.up);
  const load = at(f, C.load.right, C.load.up, C.load.ahead);
  const relax = at(f, C.relax.right, C.relax.up, C.relax.ahead);
  const elbowAim = localDir(f, new THREE.Vector3(...throwDir(f, target).toArray()).multiplyScalar(0.7).add(new THREE.Vector3(0, -0.6, 0)));
  const toTarget = (p: Vec3) => new THREE.Vector3(target[0] - p[0], target[1] - p[1] + 0.12, target[2] - p[2]);
  let palm: Vec3 = relax;
  let elbow: Vec3 = C.elbowRest;
  let w = 1;
  let inHand = false;
  let spareN = 3 - k;
  let spareFrom = k;
  if (q.i === 0) {
    const a = smooth(q.k);
    palm = q.k < 0.35 ? lerpV(relax, load, smooth(q.k / 0.35)) : lerpV(load, aimP, smooth((q.k - 0.35) / 0.65));
    elbow = lerpV(C.elbowRest, elbowAim, a);
    inHand = q.k >= 0.35;
    if (inHand) {
      spareN = 2 - k;
      spareFrom = k + 1;
    }
  } else if (q.i === 1) {
    palm = [aimP[0], aimP[1] + 0.006 * Math.sin(q.k * Math.PI * 3), aimP[2]];
    elbow = elbowAim;
    inHand = true;
    spareN = 2 - k;
    spareFrom = k + 1;
  } else if (q.i === 2) {
    palm = lerpV(aimP, drawP, smooth(q.k));
    elbow = elbowAim;
    inHand = true;
    spareN = 2 - k;
    spareFrom = k + 1;
  } else if (q.i === 3) {
    palm = lerpV(drawP, relP, Math.pow(q.k, 1.5));
    elbow = elbowAim;
    inHand = true;
    spareN = 2 - k;
    spareFrom = k + 1;
  } else if (q.i === 4) {
    palm = lerpV(relP, follow, smooth(q.k));
    elbow = elbowAim;
    spareN = 2 - k;
    spareFrom = k + 1;
  } else {
    palm = lerpV(follow, relax, smooth(q.k));
    elbow = lerpV(elbowAim, C.elbowRest, smooth(q.k));
    w = 1;
    spareN = 2 - k;
    spareFrom = k + 1;
  }
  reachTo(f, "R", palm, w, { elbow, wrist: C.wrist });
  lookTo(f, target, C.gaze * (q.i === 5 ? 1 - 0.5 * smooth(q.k) : 1));
  pinPalm(f, "R");
  if (inHand) {
    const aimed = toTarget(palm).normalize();
    const dir = q.i === 0 ? spareDir(f, 0).lerp(aimed, smooth((q.k - 0.35) / 0.65)) : aimed;
    f.held.push(dartHeld(k, f, palm, aimQuat(dir)));
  }
  holdSpare(f, spareN, spareFrom, k < 2 ? 1 : 1 - smooth((u - C.marks[1]) / (C.throw - C.marks[1])));
  return f;
}

function lerpV(a: Vec3, b: Vec3, k: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

function flying(g: Geo, t: number, cycle: number): Held[] {
  const out: Held[] = [];
  for (let k = 0; k < 3; k++) {
    const start = SET_END + C.throw * k + C.marks[4];
    if (t < start) continue;
    const f = stance(g, start);
    const rel = releasePoint(g, f, k, cycle);
    const land = stuckPose(g.s, g.land(cycle, k));
    const fl = flight(rel, land.at);
    const u = t - start;
    if (u >= fl.time + FADE.span) continue;
    if (u >= fl.time) {
      out.push({ ...dartHeld(k, f, land.at, land.quat, null), opacity: 1 - (u - fl.time) / FADE.span });
      continue;
    }
    const s = fl.at(u);
    const aimQ = aimQuat(s.v);
    const q = u > fl.time * 0.7 ? aimQ.clone().slerp(land.quat, smooth((u - fl.time * 0.7) / (fl.time * 0.3))) : aimQ;
    out.push(dartHeld(k, f, s.p, q, null));
  }
  return out;
}

export function throwTimes(s: Spot, cycle: number, k: number): { load: number; release: number; land: number } {
  const g = geoOf(s);
  const start = SET_END + C.throw * k;
  return { load: start + C.marks[0] + (C.marks[1] - C.marks[0]) * 0.35, release: start + C.marks[4], land: landedAt(g, k, cycle) };
}

function landedAt(g: Geo, k: number, cycle: number): number {
  const start = SET_END + C.throw * k + C.marks[4];
  const f = stance(g, start);
  return start + flight(releasePoint(g, f, k, cycle), stuckPose(g.s, g.land(cycle, k)).at).time;
}

function pullFrame(g: Geo, t: number, u: number, cycle: number): Frame {
  const f = standing(g.board.x, g.board.y, g.look, t);
  const n = Math.min(2, Math.floor(u / C.pull));
  const k = pullOrder(cycle - 1, g.land)[n];
  const v = Math.min(C.pull, u - n * C.pull);
  const q = seg(v, C.pullMarks);
  const pose = stuckPose(g.s, g.land(cycle - 1, k));
  const out = new THREE.Vector3(0, 0, -1).applyQuaternion(pose.quat);
  const grip: Vec3 = [pose.at[0] + out.x * C.grab, pose.at[1] + out.y * C.grab, pose.at[2] + out.z * C.grab];
  const pulled: Vec3 = [grip[0] + out.x * C.pullBack, grip[1] + out.y * C.pullBack, grip[2] + out.z * C.pullBack];
  const spare = at(f, C.spare.right, C.spare.up, C.spare.ahead);
  const restR = at(f, C.relax.right, C.relax.up, C.relax.ahead);
  let palm: Vec3 = spare;
  let w = 1;
  let held = false;
  let quat = pose.quat;
  let inLeft = n;
  let up = 1;
  if (q.i === 0) {
    palm = n === 0 ? grip : lerpV(spare, grip, smooth(q.k));
    w = n === 0 ? smooth(q.k) : 1;
    up = smooth(q.k);
  } else if (q.i === 1) {
    palm = lerpV(grip, pulled, smooth(q.k));
    held = true;
  } else if (q.i === 2) {
    palm = lerpV(pulled, spare, smooth(q.k));
    up = 1 - smooth(q.k);
    held = true;
    quat = pose.quat.clone().slerp(aimQuat(spareDir(f, 0)), smooth(q.k));
  } else {
    inLeft = n + 1;
    up = 0;
    if (n === 2) {
      palm = lerpV(spare, restR, smooth(q.k));
      w = 1 - smooth(q.k);
    }
  }
  reachTo(f, "R", palm, w, { elbow: lerpV(C.elbowRest, C.elbowPull, up), wrist: C.wrist });
  pinPalm(f, "R");
  holdKinds(f, pullOrder(cycle - 1, g.land).slice(0, inLeft), n === 0 && q.i === 0 ? smooth(q.k) : 1);
  if (held) f.held.push(dartHeld(k, f, palm, quat));
  lookTo(f, boardPoint(g.s, g.land(cycle - 1, k)), 0.8);
  return f;
}

function walkTo(a: { x: number; y: number }, b: { x: number; y: number }, u: number, seconds: number, t: number, heading: number, darts: number): Frame {
  const path = pathOf([a, b]);
  const f = walkAlong(path, path.length * smooth(clamp01(u / seconds)), t, heading, heading, undefined, undefined, easedSpeed(path.length, seconds));
  return holdSpare(f, darts, 0);
}

export function loopFrame(g: Geo, t: number, cycle: number): Frame {
  if (t < LOOK_END) {
    const f = rest(g, t);
    lookTo(f, boardPoint(g.s, [0, 0]), C.glance * Math.sin((Math.PI * t) / LOOK_END));
    return f;
  }
  if (t < WALK_END) return walkTo(g.line, g.board, t - LOOK_END, C.walk, t, g.look, 0);
  if (t < PULL_END) return pullFrame(g, t, t - WALK_END, cycle);
  if (t < BACK_TURN) {
    const f = stepPath([{ ...g.board, heading: g.look }, { ...g.board, heading: g.look + Math.PI }], (t - PULL_END) / C.pivot, (o) => standing(o.x, o.y, o.heading, t));
    return holdSpare(f, 3, 0);
  }
  if (t < BACK_WALK) return walkTo(g.board, g.line, t - BACK_TURN, C.walk, t, g.look + Math.PI, 3);
  if (t < FACE_END) {
    const f = stepPath([{ ...g.line, heading: g.look + Math.PI }, { ...g.line, heading: g.throwH + Math.PI * 2 }], (t - BACK_WALK) / C.pivot, (o) => standing(o.x, o.y, o.heading, t));
    return holdSpare(f, 3, 0);
  }
  if (t < SET_END) {
    const a = standing(g.line.x, g.line.y, g.throwH, t);
    holdSpare(a, 3, 0);
    const b = throwing(g, t, 0, 0, cycle);
    b.held = b.held.filter((h) => h.hand !== null);
    return stepTo(a, b, (t - FACE_END) / C.settle);
  }
  if (t < THROW_END) {
    const k = Math.min(2, Math.floor((t - SET_END) / C.throw));
    const f = throwing(g, t, k, t - SET_END - k * C.throw, cycle);
    return f;
  }
  const f = stepTo(throwing(g, t, 2, C.throw, cycle), rest(g, t), (t - THROW_END) / C.after);
  f.held = [];
  return f;
}

export function enterFrame(g: Geo, t: number): Frame {
  const f = rest(g, t);
  lookTo(f, boardPoint(g.s, [0, 0]), C.glance * Math.sin((Math.PI * Math.min(t, C.enter)) / C.enter));
  return f;
}

export function dartsStop(st: Stopped | null): "line" | "board" | "walk" {
  if (!st || st.phase !== "loop") return "line";
  if (st.t < LOOK_END || st.t >= BACK_WALK) return "line";
  if (st.t >= WALK_END && st.t < BACK_TURN) return "board";
  return "walk";
}

export function exitFrame(g: Geo, t: number, info: Info): Frame {
  const span = info.cut ? Math.min(1, Math.max(0.8, C.exit * 0.6)) : C.exit;
  const k = clamp01(t / C.exit);
  if (!info.cut) return step(info.from ?? rest(g, 0), rest(g, t), k);
  const from = info.from;
  const where = dartsStop(info.stopped);
  void span;
  if (!from || where === "line") return step(from ?? rest(g, 0), rest(g, t), k);
  if (where === "board") return step(from, standing(g.board.x, g.board.y, g.look, t), k);
  const alt = g.s.alt!.pose;
  const dl = Math.hypot(from.x - g.line.x, from.y - g.line.y);
  const db = Math.hypot(from.x - alt.x, from.y - alt.y);
  const goal = dl <= db ? g.line : alt;
  return step(from, standing(goal.x, goal.y, from.heading, t), k);
}

function dartsBody(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const g = geo(ctx);
  if (phase === "enter") return enterFrame(g, t);
  if (phase === "loop") return loopFrame(g, t, info.cycle);
  return exitFrame(g, t, info);
}

const fadedBody = fadeHeld(dartsBody);

function dartsFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const f = fadedBody(ctx, phase, t, info);
  if (phase !== "loop") return f;
  const air = flying(geo(ctx), t, info.cycle);
  const kinds = new Set(air.map((h) => h.kind));
  f.held = [...f.held.filter((h) => !(h.hand === "R" && kinds.has(h.kind))), ...air];
  return f;
}

export type BoardDart = { k: number; spot: [number, number]; shown: boolean };

export function boardDarts(s: Spot, st: Pick<FxState, "move" | "phase" | "t" | "cycle" | "cut" | "stopped">): BoardDart[] {
  const g = geoOf(s);
  const state = (phase: Phase | "idle", t: number, cycle: number): BoardDart[] =>
    [0, 1, 2].map((k) => {
      if (phase !== "loop") return { k, spot: landing(phase === "exit" ? cycle : -1, k), shown: true };
      const pulled = WALK_END + C.pull * pullOrder(cycle - 1).indexOf(k) + C.pullMarks[1];
      if (t < pulled) return { k, spot: landing(cycle - 1, k), shown: true };
      return { k, spot: landing(cycle, k), shown: t >= landedAt(g, k, cycle) };
    });
  if (st.move !== "darts" || st.phase === "idle" || st.phase === "enter") return state("idle", 0, 0);
  if (st.phase === "loop") return state("loop", st.t, st.cycle);
  if (!st.cut || !st.stopped || st.stopped.phase !== "loop") return state("exit", 0, st.cycle);
  return state("loop", st.stopped.t, st.cycle);
}

function dartsFx(live: Live) {
  const s = spot(live.id);
  const parts = [0, 1, 2].map((k) => live.part(`dart.stuck.${k}`));
  const holder = live.model.parent!;
  return (st: FxState) => {
    holder.updateMatrixWorld(true);
    const inv = holder.matrixWorld.clone().invert();
    const invQ = new THREE.Quaternion().setFromRotationMatrix(holder.matrixWorld).invert();
    for (const d of boardDarts(s, st)) {
      const o = parts[d.k];
      if (!o) continue;
      o.visible = d.shown;
      const p = stuckPose(s, d.spot);
      o.position.copy(new THREE.Vector3(...p.at).applyMatrix4(inv));
      o.quaternion.copy(invQ.clone().multiply(p.quat));
    }
  };
}

export const DARTS_KITS: Kit[] = [
  {
    kind: "dartboard",
    moves: [
      {
        id: "darts",
        group: "idle_time",
        item: "dartboard",
        held: "dart",
        enter: C.enter,
        loop: DARTS_LOOP,
        exit: C.exit,
        stops: ["dartboard", "dartboard.alt"],
        facing: "free",
        exitBlend: 0.4,
        allow: [{ body: /^hand\.R$/, part: /^dart\.(tip|barrel|shaft|flight)$/ }],
        frame: dartsFrame,
      },
    ],
    fx: dartsFx,
  },
];
