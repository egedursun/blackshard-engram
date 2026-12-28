import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { RANGE } from "../../../items/archery/dims";
import { rackSlots } from "../../../items/archery/models";
import { ease, stepAt } from "../../../items/archery/pane";
import { restHands, toRoot, toWorld, type Frame } from "../../frame";
import { nudge } from "../../stance";
import { clamp01, easedSpeed, pathOf, seated, sitPhase, smooth, spotOf, standing, walkAlong } from "../kit";
import { fadeHeld, local, lookTo } from "../private/util";
import { stepPath, stepTo } from "../gameroom/steps";
import type { Ctx, Info, MoveDef, Origin, Phase } from "../types";
import { ARCHER as A, aimOf, aimedBow, arrowHeld, bowHeld, bowWorld, braced, drawElbow, drawHand, drawPalm, holdBow, level, mixBow, mixGrip, nockedArrow, originFor, upright, v3, type Aim, type BowPose } from "./bow";
import { ARCHERY_HOUSE, demoPlan, geoOf, planOf, type Geo, type Plan } from "./plan";
import { cachedScript, flyingAt, segAt, walkPivots, walkTime, type Seg } from "./script";

const H = ARCHERY_HOUSE;

export const ARCHERY_MOVE = {
  id: "archery_game",
  slot: 1,
  carry: { side: 0.27, up: 0.88, ahead: 0.06, lean: 0.12 },
  seat: { side: 0.27, up: 0.62, ahead: 0.12, lean: 0.05 },
  grab: 0.45,
  near: 0.38,
  preDraw: 0.3,
  steps: [0.22, 0.62, 0.86] as [number, number, number],
  lift: 1.2,
  put: 2.0,
  stance: { spread: 0.19, back: 0.02, yaw: 0.12 },
  look: 0.95,
  quiverLift: 0.36,
  around: 0.34,
  stow: 0.26,
  arc: 0.42,
  stuck: 0.6,
  open: 0.3,
  front: { z: 0.27, inner: 0.16, outer: 0.3, low: 0.85, high: 1.55 },
  release: 0.7,
};

const M = ARCHERY_MOVE;

export type Range = { geo: Geo; plan: Plan; now: number; ls: number };

export function clockOf(ctx: Pick<Ctx, "started">, phase: Phase, t: number, cycle: number): number {
  return (ctx.started ?? 0) + (phase === "enter" ? t : H.enter + cycle * H.demo.cycle + t);
}

export function rangeOf(ctx: Pick<Ctx, "spot" | "board" | "started" | "move">, phase: Phase, t: number, cycle: number): Range {
  const geo = geoOf(spotOf(ctx as Ctx));
  const plan = (ctx.board ? planOf(ctx.board) : null) ?? demoPlan(ctx.started ?? 0, cycle);
  return { geo, plan, now: clockOf(ctx, phase, t, cycle), ls: (ctx.started ?? 0) + H.enter };
}

function target(g: Geo): Vec3 {
  return g.face.centre;
}

function stood(o: Origin, t: number): Frame {
  return standing(o.x, o.y, o.heading, t);
}

export function carryBow(f: Frame): BowPose {
  const C = M.carry;
  const palm = local(f, -C.side, C.up, C.ahead);
  const q = level(f, C.lean);
  return braced(new THREE.Vector3(...palm).sub(new THREE.Vector3(...A.carryGrip).applyQuaternion(q)), q);
}

function carrying(f: Frame, w = 1): Frame {
  const b = carryBow(f);
  holdBow(f, b, w, A.carryGrip);
  f.held = bowHeld(f, b, false);
  return f;
}

function stanceFrame(g: Geo, t: number): Frame {
  const f = stood(g.line, t);
  const S = M.stance;
  f.feet = {
    L: { p: [S.spread, 0.062, -S.back], knee: [0.1, 0, 1], yaw: S.yaw },
    R: { p: [-S.spread, 0.062, S.back], knee: [-0.1, 0, 1], yaw: S.yaw },
  };
  nudge(f.body, "chest", 0, H.twist);
  nudge(f.body, "spine", 0, H.twist * 0.5);
  lookTo(f, target(g), M.look);
  return f;
}

function shut(g: Geo, t: number): Frame {
  return stood(g.line, t);
}

function opening(f: Frame, g: Geo, t: number, k: number): Frame {
  if (k < 1) f.feet = stepTo(shut(g, t), stanceFrame(g, t), k).feet;
  return f;
}

function closing(f: Frame, g: Geo, t: number, k: number): Frame {
  if (k > 0) f.feet = stepTo(stanceFrame(g, t), shut(g, t), k).feet;
  return f;
}

function readyFrame(g: Geo, t: number, nocked: boolean): { f: Frame; a: Aim; b: BowPose } {
  const f = stanceFrame(g, t);
  const a = aimOf(f, target(g));
  const b = aimedBow(a, 0, 0);
  holdBow(f, b);
  if (nocked) drawHand(f, a, b, 0, 1, 0);
  f.held = bowHeld(f, b, nocked);
  if (nocked) f.held.push(nockedArrow(f, b));
  return { f, a, b };
}

function inFront(f: Frame, p: THREE.Vector3, w = 1): THREE.Vector3 {
  const F = M.front;
  const l = toRoot(f, v3(p));
  const k = w * (1 - THREE.MathUtils.smoothstep(Math.abs(l[0]), F.inner, F.outer));
  const band = THREE.MathUtils.smoothstep(l[1], F.low - 0.08, F.low) * (1 - THREE.MathUtils.smoothstep(l[1], F.high, F.high + 0.08));
  l[2] = Math.max(l[2], F.z * k * band + l[2] * (1 - k * band));
  return new THREE.Vector3(...toWorld(f, l));
}

function quiverPoint(g: Geo, lift: number): THREE.Vector3 {
  return new THREE.Vector3(g.quiver[0], g.quiver[1] + lift, g.quiver[2]);
}

function fetching(g: Geo, now: number, s: Extract<Seg, { kind: "fetch" }>, t: number): Frame {
  const u = clamp01((now - s.t0) / (s.t1 - s.t0));
  const { f, a, b: low } = readyFrame(g, t, false);
  if (s.from === "carry") opening(f, g, t, clamp01(u / M.open));
  const mk = s.from === "carry" ? smooth(u / M.stow) : 1;
  const b = mixBow(carryBow(f), low, mk, M.arc);
  holdBow(f, b, 1, mixGrip(A.carryGrip, A.grip, mk));
  f.held = bowHeld(f, b, false);
  const nock = bowWorld(b, b.nock);
  const rest = bowWorld(b, [0, 0.044, -0.032]);
  const onBow = rest.clone().sub(nock).normalize();
  const down = new THREE.Vector3(0, -1, 0);
  const start = nock.clone().addScaledVector(a.dir, -0.04).addScaledVector(new THREE.Vector3(0, 1, 0), -0.05);
  let hand: THREE.Vector3;
  let arrow: { at: THREE.Vector3; dir: THREE.Vector3 } | null = null;
  if (u < 0.22) {
    hand = start.clone().lerp(quiverPoint(g, 0.02), smooth(u / 0.22));
  } else if (u < 0.5) {
    const k = smooth((u - 0.22) / 0.28);
    hand = quiverPoint(g, 0.02 + M.quiverLift * k);
    arrow = { at: hand.clone(), dir: down };
  } else if (u < 0.82) {
    const k = smooth((u - 0.5) / 0.32);
    const lifted = quiverPoint(g, 0.02 + M.quiverLift);
    const near = nock.clone().addScaledVector(onBow, -0.06);
    const ahead = new THREE.Vector3(Math.sin(f.heading), 0, Math.cos(f.heading));
    const via = lifted.clone().lerp(near, 0.5).addScaledVector(ahead, M.around);
    hand = lifted.clone().multiplyScalar((1 - k) * (1 - k)).addScaledVector(via, 2 * (1 - k) * k).addScaledVector(near, k * k);
    arrow = { at: hand.clone(), dir: down.clone().lerp(onBow, smooth(clamp01((k - 0.35) / 0.65))).normalize() };
  } else {
    const k = smooth((u - 0.82) / 0.18);
    const near = nock.clone().addScaledVector(onBow, -0.06);
    hand = near.lerp(nock, k);
    arrow = { at: hand.clone(), dir: onBow };
  }
  const palm = inFront(f, hand.clone().addScaledVector(new THREE.Vector3(0, 1, 0), -0.02));
  if (u > 0.82) palm.lerp(drawPalm(a, b), smooth((u - 0.82) / 0.18));
  f.hands.R = { p: v3(palm), w: smooth(Math.min(1, u / 0.14)), elbow: mixGrip(A.elbowQuiver, A.elbowLow, smooth(clamp01((u - 0.5) / 0.32))), wrist: [0, 0.4, 0.9] };
  if (arrow) f.held.push(arrowHeld(f, arrow.at, arrow.dir));
  lookTo(f, u < 0.5 ? v3(quiverPoint(g, 0)) : v3(rest), 0.75);
  return f;
}

function shooting(g: Geo, now: number, s: Extract<Seg, { kind: "shot" }>, t: number): Frame {
  const f = stanceFrame(g, t);
  const a = aimOf(f, target(g));
  const r = s.shot.routine;
  const u = now - s.t0;
  const rel = s.release - s.t0;
  let raise = 1;
  let draw = 1;
  let strung = true;
  let back = 0;
  if (r && u < rel) {
    const at = stepAt(r, u);
    const nockEnd = r.steps[0].to;
    const raiseEnd = r.steps[1].to;
    raise = at.name === "nock" || at.name === "raise" ? clamp01(u / raiseEnd) : 1;
    void nockEnd;
    const pre = M.preDraw * raise;
    draw = at.name === "nock" || at.name === "raise" ? pre : at.name === "draw" ? pre + (1 - pre) * ease(at.k) : 1;
  } else {
    const after = u - rel;
    strung = false;
    back = smooth(clamp01(after / 0.18));
    draw = 0;
    raise = after < H.follow ? 1 : 1 - smooth(clamp01((after - H.follow) / H.lower));
  }
  const stowing = s.stow > 0 ? clamp01((u - (s.t1 - s.t0 - s.stow)) / s.stow) : 0;
  closing(f, g, t, stowing);
  const stow = smooth(stowing);
  const b = stow > 0 ? mixBow(aimedBow(a, raise, 0), carryBow(f), stow, M.arc) : aimedBow(a, raise, strung ? draw : 0);
  holdBow(f, b, 1, mixGrip(A.grip, A.carryGrip, stow));
  if (strung) {
    drawHand(f, a, b, 0, 1, raise);
    f.held = bowHeld(f, b, true);
    f.held.push(nockedArrow(f, b));
  } else {
    const after = u - rel;
    const k = smooth(clamp01((after - H.follow) / H.lower));
    const from = drawPalm(a, aimedBow(a, 1, 1), back);
    const rest = new THREE.Vector3(...restHands(f).R.p);
    const e0 = drawElbow(1);
    const e1 = A.elbowRest;
    f.hands.R = { p: v3(inFront(f, from.lerp(rest, k), 1 - smooth(clamp01((k - 0.6) / 0.4)))), w: 1, elbow: [e0[0] + (e1[0] - e0[0]) * k, e0[1] + (e1[1] - e0[1]) * k, e0[2] + (e1[2] - e0[2]) * k], wrist: [0, 0.4 * (1 - k), 0.9 * (1 - k)] };
    if (k >= 0.999) delete f.hands.R;
    f.held = bowHeld(f, b, false);
  }
  return f;
}

function seatOf(g: Geo) {
  return g.seat;
}

function seatedBow(f: Frame): Frame {
  const S = M.seat;
  const palm = local(f, -S.side, S.up, S.ahead);
  const q = upright(f, S.lean);
  const b = braced(originFor(palm, q), q);
  holdBow(f, b);
  f.held = bowHeld(f, b, false);
  return f;
}

function walking(s: Extract<Seg, { kind: "walk" }>, now: number, t: number): Frame {
  const v = now - s.t0;
  const span = s.t1 - s.t0;
  const pts = s.path;
  let d = 0;
  for (let i = 1; i < pts.length; i++) d += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  if (d < 0.02) return carrying(stepPath([s.from, s.to], clamp01(v / span), (o) => stood(o, t)));
  const first = Math.atan2(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
  const n = pts.length;
  const last = Math.atan2(pts[n - 1].x - pts[n - 2].x, pts[n - 1].y - pts[n - 2].y);
  const face = { x: s.from.x, y: s.from.y, heading: first };
  const arrive = { x: s.to.x, y: s.to.y, heading: last };
  const [inTurn, outTurn] = walkPivots(pts, s.from, s.to);
  const scale = Math.min(1, span / (walkTime(pts, s.from, s.to) || span));
  const pin = inTurn * scale;
  const pout = outTurn * scale;
  if (v < pin) return carrying(stepPath([s.from, face], v / pin, (o) => stood(o, t)));
  const mid = span - pin - pout;
  if (v >= pin + mid) return carrying(stepPath([arrive, s.to], (v - pin - mid) / pout, (o) => stood(o, t)));
  const p = pathOf(pts);
  return carrying(walkAlong(p, p.length * smooth(clamp01((v - pin) / mid)), t, undefined, undefined, undefined, undefined, easedSpeed(p.length, mid)));
}

function frameOf(r: Range, s: Seg, t: number): Frame {
  const g = r.geo;
  const k = clamp01((r.now - s.t0) / Math.max(1e-6, s.t1 - s.t0));
  switch (s.kind) {
    case "stand": {
      const f = carrying(stood(s.at, t));
      return lookTo(f, target(g), 0.5);
    }
    case "seat":
      return lookTo(seatedBow(seated(seatOf(g), t)), target(g), 0.45);
    case "rise":
      return seatedBow(sitPhase(stood(g.seatFront, t), seatOf(g), 1 - k, t));
    case "sit":
      return seatedBow(sitPhase(stood(g.seatFront, t), seatOf(g), k, t));
    case "walk":
      return walking(s, r.now, t);
    case "fetch":
      return fetching(g, r.now, s, t);
    case "ready":
      return readyFrame(g, t, true).f;
    case "shot":
      return shooting(g, r.now, s, t);
  }
}

const releases = new Map<string, THREE.Vector3>();

export function releaseFrom(g: Geo): THREE.Vector3 {
  const hit = releases.get(g.rack.id);
  if (hit) return hit.clone();
  const line = readyFrame(g, 0, false);
  const b = aimedBow(line.a, 1, 1);
  const from = bowWorld(b, b.nock);
  releases.set(g.rack.id, from);
  return from.clone();
}

export const ARROW_LENGTH = 0.733;

export function stuckPose(g: Geo, spot: [number, number], index: number): { at: THREE.Vector3; dir: THREE.Vector3 } {
  const hit = new THREE.Vector3(...g.face.point(spot[0], spot[1]));
  const from = releaseFrom(g);
  const k = ((index * 7919) % 11) / 10 - 0.5;
  const dir = hit.clone().sub(from).normalize();
  dir.y -= RANGE.arrow.droop * 0.1;
  dir.x += k * RANGE.arrow.spread;
  dir.z += k * RANGE.arrow.spread * 0.5;
  dir.normalize();
  return { at: hit.addScaledVector(dir, -(ARROW_LENGTH - RANGE.arrow.sink)), dir };
}


export function flightHeld(r: Range, f: Frame): Frame {
  const sc = cachedScript(r.plan, r.geo, r.ls);
  const fl = flyingAt(sc, r.now);
  if (!fl) return f;
  const g = r.geo;
  const from = releaseFrom(g);
  const stuck = stuckPose(g, fl.landing.shot.spot, fl.landing.shot.index);
  const p = from.clone().lerp(stuck.at, fl.u);
  p.y += 0.06 * 4 * fl.u * (1 - fl.u);
  const dir = stuck.at.clone().sub(from).normalize();
  dir.y += (0.24 * (1 - 2 * fl.u)) / Math.max(1, stuck.at.distanceTo(from));
  f.held = [...f.held, arrowHeld(f, p, dir.normalize().lerp(stuck.dir, fl.u * fl.u).normalize(), 1, "arrow.flying")];
  return f;
}

export function slotPose(g: Geo): BowPose {
  const s = g.rack;
  const slot = rackSlots()[M.slot];
  const p = s.model(slot.origin.x, slot.origin.y, slot.origin.z);
  const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.place.yaw);
  const q = yaw.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -slot.lean));
  return braced(new THREE.Vector3(...p), q);
}

function rackFeet(g: Geo, t: number, k: number): Frame {
  const fwd = { x: Math.sin(g.start.heading), y: Math.cos(g.start.heading) };
  const near: Origin = { x: g.start.x + fwd.x * M.near, y: g.start.y + fwd.y * M.near, heading: g.start.heading };
  const make = (o: Origin) => stood(o, t);
  if (k < M.steps[0]) return stepPath([g.start, near], k / M.steps[0], make);
  if (k < M.steps[1]) return stood(near, t);
  if (k < M.steps[2]) return stepPath([near, g.start], (k - M.steps[1]) / (M.steps[2] - M.steps[1]), make);
  return stood(g.start, t);
}

function racking(g: Geo, t: number, k: number): Frame {
  const f = rackFeet(g, t, k);
  const rack = slotPose(g);
  const carry = carryBow(f);
  const G = 0.25;
  let w = 1;
  let pose: BowPose = rack;
  let held = true;
  if (k < G) {
    w = smooth(k / G);
    held = false;
  } else if (k < 0.6) {
    const q = smooth((k - G) / (0.6 - G));
    const lifted = rack.origin.clone().add(new THREE.Vector3(0, 0.1, 0)).lerp(rack.origin, 1 - Math.min(1, q * 2));
    const out = new THREE.Vector3(...local(f, 0, 0, -0.32)).sub(new THREE.Vector3(f.x, 0, f.y));
    pose = braced(lifted.addScaledVector(new THREE.Vector3(out.x, 0, out.z), Math.max(0, q * 2 - 1)), rack.q);
  } else {
    const q = smooth((k - 0.6) / 0.4);
    const out = new THREE.Vector3(...local(f, 0, 0, -0.32)).sub(new THREE.Vector3(f.x, 0, f.y));
    const from = rack.origin.clone().add(new THREE.Vector3(0, 0.1, 0)).add(new THREE.Vector3(out.x, 0, out.z));
    pose = braced(from.lerp(carry.origin, q), rack.q.clone().slerp(carry.q, q));
  }
  const grip: Vec3 = k < 0.6 ? A.riser : mixGrip(A.riser, A.carryGrip, smooth((k - 0.6) / 0.4));
  holdBow(f, held ? pose : rack, w, grip);
  f.held = held ? bowHeld(f, pose, false) : [];
  lookTo(f, v3(bowWorld(rack, [0, 0, 0])), 0.7 * (1 - smooth(clamp01((k - 0.6) / 0.4))));
  return f;
}

export function bowOnRack(phase: Phase | "idle", t: number, cut: boolean): boolean {
  if (phase === "loop") return false;
  if (phase === "enter") return t < H.enter * 0.25;
  if (phase === "exit") return t >= exitSeconds(cut) - H.enter * 0.25;
  return true;
}

export function exitSeconds(_cut: boolean): number {
  return H.exit;
}

function enterFrame(r: Range, t: number): Frame {
  return racking(r.geo, t, clamp01(t / H.enter));
}

function exitFrame(ctx: Ctx, r: Range, t: number, info: Info): Frame {
  const g = r.geo;
  const from = info.from;
  const put = H.enter;
  const walkFor = H.exit - put;
  if (t >= walkFor || !from) return racking(g, t, 1 - clamp01((t - walkFor) / put));
  const stop = info.stopped;
  const stopAt = stop && stop.phase === "loop" ? clockOf(ctx, "loop", stop.t, info.cycle) : null;
  const sc = cachedScript(r.plan, g, r.ls);
  const seg = stopAt !== null ? segAt(sc, stopAt) : null;
  const sittingNow = seg && (seg.kind === "seat" || seg.kind === "sit");
  const start: Origin = sittingNow ? g.seatFront : { x: from.x, y: from.y, heading: from.heading };
  const rise = sittingNow ? H.rise : 0;
  if (t < rise) return seatedBow(sitPhase(stood(g.seatFront, t), seatOf(g), 1 - t / rise, t));
  const dist = (o: Origin) => Math.hypot(start.x - o.x, start.y - o.y);
  if (dist(g.start) < 0.7) return stepPath([start, g.start], clamp01((t - rise) / Math.max(0.3, walkFor - rise)), (o) => carrying(stood(o, t)));
  const stops = [...(dist(g.line) < 0.8 ? [g.front] : []), ...(dist(g.wait) > 0.15 ? [g.wait] : []), g.gallery, g.start];
  const pts = [start, ...stops.map((o, k) => (stops[k + 1] ? { ...o, heading: Math.atan2(stops[k + 1].x - o.x, stops[k + 1].y - o.y) } : o))];
  const legs = pts.slice(1).map((to, i) => ({ from: i === 0 ? start : pts[i], to, s: walkTime([i === 0 ? start : pts[i], to], i === 0 ? start : pts[i], to) }));
  const total = legs.reduce((a, l) => a + l.s, 0);
  const scale = (walkFor - rise) / total;
  let t0 = rise;
  for (const [i, l] of legs.entries()) {
    const t1 = t0 + l.s * scale;
    if (t < t1 || i === legs.length - 1) return walking({ kind: "walk", t0, t1, path: [l.from, l.to], from: l.from, to: l.to }, t, t);
    t0 = t1;
  }
  return stood(g.start, t);
}

function cutFrame(ctx: Ctx, r: Range, t: number, info: Info): Frame {
  const g = r.geo;
  const k = clamp01(t / H.exit);
  const loose = 1 - smooth(clamp01(k / M.release));
  const stop = info.stopped;
  const stopAt = stop && stop.phase === "loop" ? clockOf(ctx, "loop", stop.t, info.cycle) : null;
  const seg = stopAt !== null ? segAt(cachedScript(r.plan, g, r.ls), stopAt) : null;
  if (seg && (seg.kind === "seat" || seg.kind === "sit" || seg.kind === "rise")) {
    const f = seatedBow(sitPhase(stood(g.seatFront, t), seatOf(g), 1 - smooth(k), t));
    for (const side of ["L", "R"] as const) {
      const h = f.hands[side];
      if (h) f.hands[side] = { ...h, w: h.w * loose };
    }
    return f;
  }
  const from = info.from;
  const still = stood(from ? { x: from.x, y: from.y, heading: from.heading } : g.line, t);
  const f = from ? stepTo({ ...from, held: [], hands: {} }, still, k) : still;
  if (from) {
    for (const side of ["L", "R"] as const) {
      const h = from.hands[side];
      if (h) f.hands[side] = { ...h, w: h.w * loose };
    }
    f.held = from.held;
  }
  return f;
}

function body(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const r = rangeOf(ctx, phase, t, info.cycle);
  if (phase === "enter") return enterFrame(r, t);
  if (phase === "exit" && info.cut) return cutFrame(ctx, r, t, info);
  if (phase === "exit") return exitFrame(ctx, r, t, info);
  const sc = cachedScript(r.plan, r.geo, r.ls);
  return flightHeld(r, frameOf(r, segAt(sc, r.now), t));
}

export const archeryFrame = fadeHeld(body);

export const archeryMove: MoveDef = {
  id: M.id,
  group: "idle_time",
  item: "bow_rack",
  held: "recurve",
  enter: H.enter,
  loop: H.demo.cycle,
  exit: H.exit,
  stops: ["bow_rack", "archery_target"],
  facing: "free",
  exitBlend: 0.08,
  allow: [
    { body: /^(hand|forearm)\.[LR]$/, part: /^archery\.rack\.bow/ },
    { body: /^(hand|forearm)\.[LR]$/, part: /^archery\.quiver\.arrow/ },
  ],
  frame: archeryFrame,
};
