import * as THREE from "three";
import type { Vec3 } from "../../../../character/pose";
import { BIN, CHUTE } from "../../../../items/chores";
import type { Point } from "../../../../layout";
import type { Frame, Held } from "../../../frame";
import { copiesOf } from "../../../spots";
import { pathOf, spotOf, WALK as PACE } from "../../kit";
import { TURN_FIRST, turnThenWalk } from "../../terrace/common";
import { bow, crouchTo } from "../../salon/common";
import { lookTo, near, reachTo, seg, smooth, stand, step } from "../../private/util";
import type { Ctx, Info, Phase, Spot } from "../../types";
import { cutFrame, hump, mix3, shift, up } from "./common";

const binSpot = () => copiesOf("trash_bin")[0];
const chuteSpot = () => copiesOf("trash_chute")[0];

export const TRASH_PATH = {
  ease: 1.6,
  via: [
    { x: 5.2, y: 13.25 },
    { x: 4.3, y: 12.9 },
    { x: 4.25, y: 11.4 },
    { x: 10.75, y: 11.4 },
    { x: 10.95, y: 12.9 },
  ] as Point[],
};

function toChute(b: Spot, c: Spot): Point[] {
  return [b.stand, ...TRASH_PATH.via, c.stand];
}

function seconds(pts: Point[]): number {
  return (pathOf(pts).length / PACE) * TRASH_PATH.ease + TURN_FIRST.seconds;
}

const WALK = seconds(toChute(binSpot(), chuteSpot()));
const BACK = WALK;

export const TRASH = {
  liftMarks: [0, 0.7, 1.5, 2.4, 3.2, 4.0, 5.0, 5.6],
  walk: WALK,
  back: BACK,
  chuteMarks: [0, 0.5, 1.2, 2.0, 2.4, 3.2, 3.9],
  fitMarks: [0, 0.6, 1.7, 2.5, 3.6],
  loop: 3.0,
  exitMarks: [0, 1.0, 1.8],
  closer: 0.13,
  aside: -0.1,
  bow: 0.9,
  crouch: 0.78,
  liftBow: 0.35,
  closeBow: 1.0,
  chuteBow: 0.15,
  lid: 1.75,
  grab: 0.62,
  release: 0.62,
  flap: 0.95,
  rim: BIN.h - BIN.lidH,
  gather: 0.08,
  near: 0.07,
  neckUp: 0.04,
  lifted: 1.1,
  raise: 0.36,
  tie: 0.03,
  carry: { right: -0.27, forward: 0.14, y: 0.9 },
  hold: { right: 0.15, forward: 0.3, y: 0.98 },
  hover: { right: 0.12, forward: 0.3, y: 0.84 },
  rest: { right: 0.2, forward: 0.06, y: 0.9, drop: 1.0, lean: 0.4 },
  hopper: { y: 1.48, z: 0.13 },
  slide: 0.4,
  sweep: { from: 0.55, to: 1.15 },
  elbowL: [0.6, -0.9, -0.2] as Vec3,
  elbowR: [-0.2, -1, -0.3] as Vec3,
  pick: [-0.7, -0.7, -0.3] as Vec3,
};

const T = TRASH;

type Geo = { b: Spot; c: Spot; h: number; work: Point; flap: Point; r: number; flapX: number };

function geo(ctx: Ctx): Geo {
  const b = ctx.stops[0] ?? spotOf(ctx);
  const c = ctx.stops[1] ?? chuteSpot();
  const flapX = CHUTE.flapW / 2 + CHUTE.gap / 2;
  return { b, c, h: b.poseLook, work: shift(b.pose, b.poseLook, T.closer, T.aside), flap: shift(c.pose, c.poseLook, 0, flapX), r: Math.min(b.place.w, b.place.d) / 2 - 0.02, flapX };
}

export const TRASH_LIFT = T.liftMarks[T.liftMarks.length - 1];
export const TRASH_CHUTE = T.chuteMarks[T.chuteMarks.length - 1];
export const TRASH_FIT = T.fitMarks[T.fitMarks.length - 1];
export const TRASH_ENTER = TRASH_LIFT + T.walk + TRASH_CHUTE + T.back + TRASH_FIT;
export const TRASH_EXIT = T.exitMarks[T.exitMarks.length - 1];

function holdL(f: Frame, p: Vec3, w = 1): void {
  reachTo(f, "L", p, w, { elbow: T.elbowL, wrist: [0, 0, -0.2] });
}

function holdR(f: Frame, p: Vec3, w = 1): void {
  reachTo(f, "R", p, w, { elbow: T.elbowR, wrist: [0, 0, 0.2] });
}

function lean(f: Frame, k: number): Frame {
  bow(f, T.bow * k);
  if (T.crouch * k > 1e-4) crouchTo(f, T.crouch * k);
  return f;
}

function lidEdge(g: Geo, open: number): Vec3 {
  const angle = Math.min(open, T.grab);
  const hinge = new THREE.Vector3(0, T.rim, -g.r);
  const edge = new THREE.Vector3(0, BIN.lidH * 0.6, 2 * g.r).applyAxisAngle(new THREE.Vector3(1, 0, 0), -angle).add(hinge);
  return g.b.model(edge.x, edge.y, edge.z);
}

function flapTop(g: Geo, angle: number): Vec3 {
  const p = new THREE.Vector3(0, CHUTE.flapH - 0.06, 0).applyAxisAngle(new THREE.Vector3(1, 0, 0), angle);
  return g.c.model(g.flapX, CHUTE.flapY + p.y, g.c.place.d / 2 + 0.035 + p.z);
}

function bag(at: Vec3, kind: "trash_bag" | "trash_bag_tied", hand: "L" | "R" | null, opacity = 1): Held {
  return { kind, hand, opacity, at, rot: [0, 0, 0] };
}

function folded(palm: Vec3): Held {
  return { kind: "bag_folded", hand: "R", opacity: 1, at: up(palm, -0.03), rot: [0, 0, 0] };
}

function restOf(f: Frame, side: "L" | "R"): Vec3 {
  return near(f, side === "L" ? -T.rest.right : T.rest.right, T.rest.forward + T.rest.lean * Math.max(0, -f.body.hips[1]), T.rest.y + f.body.hips[1] * T.rest.drop);
}

function carryPalm(f: Frame): Vec3 {
  return near(f, T.carry.right, T.carry.forward, T.carry.y);
}

function holdPalm(f: Frame): Vec3 {
  return near(f, T.hold.right, T.hold.forward, T.hold.y);
}

function neckOf(palm: Vec3): Vec3 {
  return up(palm, -0.02);
}

function carried(f: Frame): Frame {
  const palm = carryPalm(f);
  holdL(f, palm);
  f.held = [bag(neckOf(palm), "trash_bag_tied", "L")];
  return f;
}

function rimPoint(g: Geo, a: number, side: 1 | -1): Vec3 {
  return g.b.model(side * g.r * Math.sin(a), T.rim + 0.02, g.r * Math.cos(a));
}

function liftStage(g: Geo, t: number): Frame {
  const q = seg(t, T.liftMarks);
  const from = stand(g.b.stand, g.b.look, t);
  const work = stand(g.work, g.h, t);
  const f = q.i === 0 ? step(from, work, q.k) : q.i === 6 ? step(work, from, q.k) : work;
  const deep = q.i === 0 ? smooth(q.k) : q.i <= 2 ? 1 : q.i === 3 ? 1 - smooth(Math.max(0, (q.k - 0.3) / 0.7)) : 0;
  const rise = q.i < 3 ? 0 : q.i === 3 ? smooth(q.k) : q.i === 6 ? 1 - smooth(q.k) : 1;
  bow(f, T.bow * deep + T.liftBow * rise * (1 - deep) + T.closeBow * (q.i === 5 ? smooth(Math.min(1, q.k * 2)) : q.i === 6 ? 1 - smooth(q.k) : 0));
  if (T.crouch * deep > 1e-4) crouchTo(f, T.crouch * deep);
  const left = g.b.model(-T.gather, T.rim + 0.035, 0.05);
  const right = g.b.model(T.gather, T.rim + 0.035, 0.05);
  const midL = g.b.model(-0.035, T.rim + 0.045, T.near);
  const midR = g.b.model(0.035, T.rim + 0.045, T.near);
  const lifted = (x: number) => near(f, x, T.raise, T.lifted);
  const inBin = g.b.model(0, T.rim + T.neckUp, T.near);
  if (q.i === 0) {
    holdL(f, restOf(f, "L"), smooth(q.k));
    holdR(f, restOf(f, "R"), smooth(q.k));
    return f;
  }
  if (q.i === 1) {
    holdR(f, mix3(restOf(f, "R"), near(f, T.hover.right, T.hover.forward, T.hover.y), q.k));
    const open = smooth(Math.max(0, (q.k - 0.4) / 0.6)) * T.lid;
    holdL(f, q.k < 0.4 ? mix3(restOf(f, "L"), lidEdge(g, 0), q.k / 0.4, 0.04) : lidEdge(g, open));
    lookTo(f, lidEdge(g, 0), 0.6);
    return f;
  }
  if (q.i === 2) {
    holdL(f, q.k < 0.6 ? mix3(lidEdge(g, T.lid), left, q.k / 0.6, 0.05) : mix3(left, midL, (q.k - 0.6) / 0.4));
    holdR(f, q.k < 0.6 ? mix3(near(f, T.hover.right, T.hover.forward, T.hover.y), right, q.k / 0.6, 0.04) : mix3(right, midR, (q.k - 0.6) / 0.4));
    lookTo(f, g.b.model(0, T.rim, 0), 0.7);
    f.held = [bag(inBin, "trash_bag", null)];
    return f;
  }
  if (q.i === 3) {
    holdL(f, mix3(midL, lifted(-0.035), q.k));
    holdR(f, mix3(midR, lifted(0.035), q.k));
    f.held = [bag(mix3(inBin, up(lifted(0), -0.03), q.k), "trash_bag", null)];
    lookTo(f, lifted(0), 0.5);
    return f;
  }
  if (q.i === 4) {
    const a = Math.PI * 4 * q.k;
    const w = hump(q.k, 0, 1);
    holdL(f, up(lifted(-0.035 - T.tie * w * Math.cos(a)), T.tie * w * Math.sin(a)));
    holdR(f, up(lifted(0.035 + T.tie * w * Math.cos(a)), -T.tie * w * Math.sin(a)));
    f.held = [bag(up(lifted(0), -0.03), q.k < 0.6 ? "trash_bag" : "trash_bag_tied", null)];
    lookTo(f, lifted(0), 0.5);
    return f;
  }
  if (q.i === 5) {
    const palm = mix3(lifted(-0.035), carryPalm(f), q.k, 0.04);
    holdL(f, palm);
    f.held = [bag(neckOf(palm), "trash_bag_tied", "L")];
    holdR(f, q.k < 0.35 ? mix3(lifted(0.035), lidEdge(g, T.lid), q.k / 0.35, 0.05) : lidEdge(g, Math.max(T.release, T.lid * (1 - smooth((q.k - 0.35) / 0.65)))));
    lookTo(f, g.b.model(0, T.rim, 0), 0.5);
    return f;
  }
  holdR(f, mix3(lidEdge(g, T.release), restOf(f, "R"), Math.min(1, q.k * 1.6), 0.03), 1 - smooth(Math.max(0, (q.k - 0.5) / 0.5)));
  return carried(f);
}

function walking(pts: Point[], t: number, span: number, start: number, end: number, carrying: boolean): Frame {
  const f = turnThenWalk(pts, t, span, t, start, end);
  return carrying ? carried(f) : f;
}

function chuteStage(g: Geo, t: number): Frame {
  const q = seg(t, T.chuteMarks);
  const from = stand(g.c.stand, g.c.look, t);
  const at = stand(g.flap, g.c.look, t);
  const f = q.i === 0 ? step(from, at, q.k) : q.i === 5 ? step(at, from, q.k) : at;
  bow(f, T.chuteBow * (q.i === 0 ? smooth(q.k) : q.i === 5 ? 1 - smooth(q.k) : 1));
  const angle = q.i === 1 ? smooth(q.k) * T.flap : q.i === 2 || q.i === 3 ? T.flap : q.i === 4 ? T.flap * (1 - smooth(q.k)) : 0;
  const hop = g.c.model(g.flapX, T.hopper.y, g.c.place.d / 2 + T.hopper.z);
  const handle = flapTop(g, angle);
  lookTo(f, flapTop(g, T.flap * 0.5), 0.6);
  if (q.i === 0) {
    holdR(f, restOf(f, "R"), smooth(q.k));
    return carried(f);
  }
  if (q.i === 1) {
    holdR(f, q.k < 0.4 ? mix3(restOf(f, "R"), flapTop(g, 0), q.k / 0.4, 0.04) : handle);
    return carried(f);
  }
  if (q.i === 2) {
    holdR(f, handle);
    const palm = mix3(carryPalm(f), up(hop, 0.02), q.k, 0.12);
    holdL(f, palm);
    f.held = [bag(neckOf(palm), "trash_bag_tied", "L")];
    return f;
  }
  if (q.i === 3) {
    holdR(f, handle);
    holdL(f, mix3(up(hop, 0.02), restOf(f, "L"), q.k, 0.08), 1 - smooth(Math.max(0, (q.k - 0.6) / 0.4)));
    f.held = [bag(neckOf(up(hop, 0.02 - 0.03 * smooth(q.k))), "trash_bag_tied", null)];
    return f;
  }
  if (q.i === 4) {
    holdR(f, handle);
    holdL(f, restOf(f, "L"), 0);
    const inside = g.c.model(g.flapX, T.hopper.y - 0.08, g.c.place.d / 2 - 0.12);
    f.held = [bag(neckOf(mix3(up(hop, -0.01), inside, Math.min(1, q.k / T.slide))), "trash_bag_tied", null, 1 - smooth(Math.min(1, q.k / T.slide)))];
    return f;
  }
  holdR(f, mix3(flapTop(g, 0), restOf(f, "R"), Math.min(1, q.k * 1.6), 0.03), 1 - smooth(Math.max(0, (q.k - 0.5) / 0.5)));
  return f;
}

function pocket(g: Geo): Vec3 {
  const Pk = BIN.pocket;
  const front = g.r * (0.92 + (0.08 * Pk.y) / T.rim);
  return g.b.model(0, Pk.y - 0.005, front + Pk.d + 0.012);
}

function fitStage(g: Geo, t: number): Frame {
  const q = seg(t, T.fitMarks);
  const from = stand(g.b.stand, g.b.look, t);
  const work = stand(g.work, g.h, t);
  const f = lean(q.i === 0 ? step(from, work, q.k) : work, q.i === 0 ? smooth(q.k) : 1);
  const start = T.sweep.from;
  if (q.i === 0) {
    holdL(f, restOf(f, "L"), smooth(q.k));
    holdR(f, restOf(f, "R"), smooth(q.k));
    return f;
  }
  if (q.i === 1) {
    const p = pocket(g);
    const palm = q.k < 0.5 ? mix3(restOf(f, "R"), p, q.k / 0.5, 0.04) : mix3(p, holdPalm(f), (q.k - 0.5) / 0.5, 0.03);
    const e = smooth(Math.min(1, q.k / 0.4)) * (1 - smooth(Math.max(0, (q.k - 0.6) / 0.4)));
    reachTo(f, "R", palm, 1, { elbow: mix3(T.elbowR, T.pick, e), wrist: [0, 0, 0.2] });
    holdL(f, restOf(f, "L"));
    lookTo(f, p, 0.6);
    if (q.k >= 0.5) f.held = [folded(palm)];
    return f;
  }
  if (q.i === 2) {
    const palm = holdPalm(f);
    holdR(f, palm);
    f.held = [folded(palm)];
    holdL(f, q.k < 0.4 ? mix3(restOf(f, "L"), lidEdge(g, 0), q.k / 0.4, 0.04) : lidEdge(g, smooth((q.k - 0.4) / 0.6) * T.lid));
    lookTo(f, lidEdge(g, 0), 0.5);
    return f;
  }
  const centre = up(g.b.model(0, T.rim, 0), 0.16);
  const palmR = q.k < 0.45 ? mix3(holdPalm(f), centre, q.k / 0.45, 0.03) : mix3(centre, rimPoint(g, start, 1), (q.k - 0.45) / 0.55, 0.04);
  const palmL = q.k < 0.45 ? mix3(lidEdge(g, T.lid), up(centre, 0.01), q.k / 0.45, 0.04) : mix3(up(centre, 0.01), rimPoint(g, start, -1), (q.k - 0.45) / 0.55, 0.04);
  holdR(f, palmR);
  holdL(f, palmL);
  lookTo(f, g.b.model(0, T.rim, 0), 0.7);
  if (q.k < 0.6) f.held = [folded(palmR)];
  return f;
}

export function trashLoop(g: Geo, t: number): Frame {
  const f = lean(stand(g.work, g.h, t), 1);
  const a = T.sweep.from + (T.sweep.to - T.sweep.from) * 0.5 * (1 - Math.cos((Math.PI * 2 * t) / T.loop));
  holdR(f, rimPoint(g, a, 1));
  holdL(f, rimPoint(g, a, -1));
  lookTo(f, g.b.model(0, T.rim, 0), 0.7);
  return f;
}

function enterFrame(g: Geo, t: number): Frame {
  const out = toChute(g.b, g.c);
  let at = t;
  if (at < TRASH_LIFT) return liftStage(g, at);
  at -= TRASH_LIFT;
  if (at < T.walk) return walking(out, at, T.walk, g.b.look, g.c.look, true);
  at -= T.walk;
  if (at < TRASH_CHUTE) return chuteStage(g, at);
  at -= TRASH_CHUTE;
  if (at < T.back) return walking([...out].reverse(), at, T.back, g.c.look, g.b.look, false);
  at -= T.back;
  if (at < TRASH_FIT - 1e-6) return fitStage(g, at);
  return trashLoop(g, 0);
}

function exitFrame(g: Geo, t: number, info: Info): Frame {
  if (info.cut) return cutFrame(info, g.b, t, TRASH_EXIT);
  const q = seg(t, T.exitMarks);
  const work = stand(g.work, g.h, t);
  const end = stand(g.b.stand, g.b.look, t);
  const f = lean(q.i === 1 ? step(work, end, q.k) : q.i > 1 ? end : work, q.i === 0 ? 1 : q.i === 1 ? 1 - smooth(q.k) : 0);
  if (q.i === 0) {
    const start = rimPoint(g, T.sweep.from, -1);
    holdL(f, q.k < 0.35 ? mix3(start, lidEdge(g, T.lid), q.k / 0.35, 0.05) : lidEdge(g, T.lid * (1 - smooth((q.k - 0.35) / 0.65))));
    holdR(f, mix3(rimPoint(g, T.sweep.from, 1), restOf(f, "R"), q.k, 0.04));
    lookTo(f, g.b.model(0, T.rim, 0), 0.5);
  } else if (q.i === 1) {
    holdL(f, mix3(lidEdge(g, 0), restOf(f, "L"), Math.min(1, q.k * 1.6), 0.03), 1 - smooth(Math.max(0, (q.k - 0.5) / 0.5)));
    holdR(f, restOf(f, "R"), 1 - smooth(q.k));
  }
  return f;
}

export function trashFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const g = geo(ctx);
  if (phase === "enter") return enterFrame(g, t);
  if (phase === "loop") return trashLoop(g, t);
  return exitFrame(g, t, info);
}

export function lidAngle(t: number): number {
  const m = T.liftMarks;
  if (t < TRASH_LIFT) {
    if (t < m[1]) return 0;
    if (t < m[2]) return smooth(Math.max(0, (t - m[1]) / (m[2] - m[1]) - 0.4) / 0.6) * T.lid;
    if (t < m[5]) return T.lid;
    if (t < m[6]) {
      const k = (t - m[5]) / (m[6] - m[5]);
      return k < 0.35 ? T.lid : T.lid * (1 - smooth((k - 0.35) / 0.65));
    }
    return 0;
  }
  const fit = TRASH_ENTER - TRASH_FIT;
  if (t < fit) return 0;
  const f = T.fitMarks;
  const lt = t - fit;
  if (lt < f[2]) return 0;
  if (lt < f[3]) {
    const k = (lt - f[2]) / (f[3] - f[2]);
    return k < 0.4 ? 0 : smooth((k - 0.4) / 0.6) * T.lid;
  }
  return T.lid;
}

export function flapAngle(t: number): number {
  const at = t - TRASH_LIFT - T.walk;
  if (at <= 0 || at >= TRASH_CHUTE) return 0;
  const m = T.chuteMarks;
  if (at < m[1]) return 0;
  if (at < m[2]) return smooth((at - m[1]) / (m[2] - m[1])) * T.flap;
  if (at < m[4]) return T.flap;
  if (at < m[5]) return T.flap * (1 - smooth((at - m[4]) / (m[5] - m[4])));
  return 0;
}

export function exitLid(t: number): number {
  const k = t / T.exitMarks[1];
  if (k >= 1) return 0;
  return k < 0.35 ? T.lid : T.lid * (1 - smooth((k - 0.35) / 0.65));
}

export const TRASH_BAG_OUT = T.liftMarks[2];
export const TRASH_DROP = TRASH_LIFT + T.walk + T.chuteMarks[3];
export const TRASH_FRESH = TRASH_ENTER - TRASH_FIT + T.fitMarks[3] + 0.6 * (T.fitMarks[4] - T.fitMarks[3]);
export const TRASH_SPARE = TRASH_ENTER - TRASH_FIT + T.fitMarks[1] + 0.5 * (T.fitMarks[2] - T.fitMarks[1]);
