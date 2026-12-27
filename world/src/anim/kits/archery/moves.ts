import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { RANGE } from "../../../items/archery/dims";
import { rackSlots } from "../../../items/archery/models";
import { ease, stepAt } from "../../../panel/games/aim/routine";
import type { Frame } from "../../frame";
import { nudge } from "../../stance";
import { clamp01, easedSpeed, pathOf, seated, sitPhase, smooth, spotOf, standing, walkAlong } from "../kit";
import { fadeHeld, local, lookTo } from "../private/util";
import { stepPath } from "../gameroom/steps";
import type { Ctx, Info, MoveDef, Origin, Phase } from "../types";
import { aimOf, aimedBow, arrowHeld, bowHeld, bowWorld, braced, drawHand, holdBow, nockedArrow, originFor, upright, v3, type Aim, type BowPose } from "./bow";
import { ARCHERY_HOUSE, demoPlan, geoOf, planOf, type Geo, type Plan } from "./plan";
import { cachedScript, flyingAt, segAt, type Seg } from "./script";

const H = ARCHERY_HOUSE;

export const ARCHERY_MOVE = {
  id: "archery_game",
  slot: 1,
  carry: { side: 0.21, up: 0.93, ahead: 0.1, lean: 0.32 },
  seat: { side: 0.27, up: 0.62, ahead: 0.12, lean: 0.05 },
  grab: 0.45,
  lift: 1.2,
  put: 2.0,
  stance: { spread: 0.19, back: 0.02, yaw: 0.12 },
  look: 0.95,
  quiverLift: 0.36,
  stuck: 0.6,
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
  const q = upright(f, C.lean);
  return braced(originFor(palm, q), q);
}

function carrying(f: Frame, w = 1): Frame {
  const b = carryBow(f);
  holdBow(f, b, w);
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

function readyFrame(g: Geo, t: number, nocked: boolean): { f: Frame; a: Aim; b: BowPose } {
  const f = stanceFrame(g, t);
  const a = aimOf(f, target(g));
  const b = aimedBow(a, 0, 0);
  holdBow(f, b);
  if (nocked) drawHand(f, a, b);
  f.held = bowHeld(f, b, nocked);
  if (nocked) f.held.push(nockedArrow(f, b));
  return { f, a, b };
}

function quiverPoint(g: Geo, lift: number): THREE.Vector3 {
  return new THREE.Vector3(g.quiver[0], g.quiver[1] + lift, g.quiver[2]);
}

function fetching(g: Geo, now: number, s: Extract<Seg, { kind: "fetch" }>, t: number): Frame {
  const u = clamp01((now - s.t0) / (s.t1 - s.t0));
  const { f, a, b } = readyFrame(g, t, false);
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
    hand = lifted.clone().lerp(near, k);
    arrow = { at: hand.clone(), dir: down.clone().lerp(onBow, smooth(Math.min(1, k * 1.4))).normalize() };
  } else {
    const k = smooth((u - 0.82) / 0.18);
    const near = nock.clone().addScaledVector(onBow, -0.06);
    hand = near.lerp(nock, k);
    arrow = { at: hand.clone(), dir: onBow };
  }
  const palm = hand.clone().addScaledVector(new THREE.Vector3(0, 1, 0), -0.02);
  f.hands.R = { p: v3(palm), w: 1, elbow: [-1, -0.5, 0.2], wrist: [0, 0.4, 0.9] };
  if (u >= 0.95) drawHand(f, a, b, 0, 1);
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
    raise = at.name === "nock" ? 0 : at.name === "raise" ? ease(at.k) : 1;
    draw = at.name === "nock" || at.name === "raise" ? 0 : at.name === "draw" ? ease(at.k) : 1;
  } else {
    const after = u - rel;
    strung = false;
    back = smooth(clamp01(after / 0.18));
    draw = 0;
    raise = after < H.follow ? 1 : 1 - smooth(clamp01((after - H.follow) / H.lower));
  }
  const b = aimedBow(a, raise, strung ? draw : 0);
  holdBow(f, b);
  if (strung) {
    drawHand(f, a, b);
    f.held = bowHeld(f, b, true);
    f.held.push(nockedArrow(f, b));
  } else {
    const hold = aimedBow(a, raise, 0);
    drawHand(f, a, hold, back, 1 - smooth(clamp01((u - rel - H.follow) / H.lower)));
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
  if (v < H.pivot) return carrying(stepPath([s.from, face], v / H.pivot, (o) => stood(o, t)));
  const mid = span - 2 * H.pivot;
  if (v >= H.pivot + mid) return carrying(stepPath([arrive, s.to], (v - H.pivot - mid) / H.pivot, (o) => stood(o, t)));
  const p = pathOf(pts);
  return carrying(walkAlong(p, p.length * smooth(clamp01((v - H.pivot) / mid)), t, undefined, undefined, undefined, undefined, easedSpeed(p.length, mid)));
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
  f.held = [...f.held, arrowHeld(f, p, dir.normalize().lerp(stuck.dir, fl.u * fl.u).normalize())];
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

function racking(g: Geo, t: number, k: number): Frame {
  const f = stood(g.start, t);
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
  holdBow(f, held ? pose : rack, w);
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
  const pts = [start, ...(Math.hypot(start.x - g.wait.x, start.y - g.wait.y) > 0.4 ? [g.wait] : []), g.gallery, g.start];
  const seg2: Extract<Seg, { kind: "walk" }> = { kind: "walk", t0: rise, t1: walkFor, path: pts, from: start, to: g.start };
  return walking(seg2, t, t);
}

function body(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const r = rangeOf(ctx, phase, t, info.cycle);
  if (phase === "enter") return enterFrame(r, t);
  if (phase === "exit") return exitFrame(ctx, r, t, info);
  const sc = cachedScript(r.plan, r.geo, r.ls);
  return flightHeld(r, frameOf(r, segAt(sc, r.now), t));
}

export const archeryFrame = fadeHeld(body);

export const archeryMove: MoveDef = {
  id: M.id,
  group: "idle_time",
  item: "bow_rack",
  held: "recurve.0",
  enter: H.enter,
  loop: H.demo.cycle,
  exit: H.exit,
  stops: ["bow_rack", "archery_target"],
  facing: "free",
  walkOut: true,
  allow: [
    { body: /^hand\.[LR]$/, part: /^archery\.rack\.bow/ },
    { body: /^(hand|forearm)\.[LR]$/, part: /^archery\.quiver\.arrow/ },
  ],
  frame: archeryFrame,
};
