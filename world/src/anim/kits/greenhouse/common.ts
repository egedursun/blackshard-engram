import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { DIM } from "../../../character/rig";
import { plantAt, type PlantInfo } from "../../../garden/catalog";
import { GH_PROPS } from "../../../fx/props/greenhouse";
import { TOOL_PROP, stationGeo, toolRest, type StationGeo, type ToolName } from "../../../items/greenhouse";
import { blend, clonePose, toRoot, toWorld, type Frame, type Held } from "../../frame";
import { fk, jointPoint } from "../../ik";
import { angleLerp } from "../../path";
import { smooth } from "../../sequence";
import { nudge } from "../../stance";
import { clamp01, standing } from "../kit";
import { origin, plantStep } from "../corridor/common";
import type { Origin, Spot } from "../types";

export const GH_MOVE = {
  enter: 3.6,
  exit: 4.0,
  exitBlend: 0.08,
  fade: 0.15,
  cutSettle: 0.35,
  settle: 0.8,
  step: 0.34,
  closer: 0.2,
  closerPot: 0.25,
  liftOut: 0.18,
  turnAfter: 0.35,
  outAt: 0.65,
  clear: 0.36,
  approach: { up: 0.07, back: 0.0, at: 0.6 },
  slack: 0.86,
  lean: { max: 2.6, iterations: 12, near: 0.3, hips: 0.12, spine: 0.2, chest: 0.12, head: 0.13, squat: 0.0, squatFrom: 1.1, back: 0.05, drop: 0.008 },
  take: { in: 0.22, reach: [0.45, 1.15] as [number, number], grip: 1.3, lift: 1.75, out: 2.05 },
  carry: {
    can: [-0.2, 0.96, 0.18] as Vec3,
    shears: [-0.18, 0.98, 0.2] as Vec3,
    trowel: [-0.18, 0.98, 0.2] as Vec3,
    seeds: [0.18, 0.96, 0.32] as Vec3,
    trug: [0.22, 0.98, 0.16] as Vec3,
    pot: [0.16, 1.02, 0.3] as Vec3,
  } as Record<ToolName, Vec3>,
  carryRot: {
    can: [0, 0, 0] as Vec3,
    shears: [1.45, 0, 0] as Vec3,
    trowel: [1.45, 0, 0] as Vec3,
    seeds: [0, 0, 0] as Vec3,
    trug: [0, Math.PI / 2, 0] as Vec3,
    pot: [0, 0, 0] as Vec3,
  } as Record<ToolName, Vec3>,
  elbow: { R: [-0.9, -1, -0.15] as Vec3, L: [0.9, -1, -0.15] as Vec3 },
};

export type Hand = "L" | "R";

export type Grab = { tool: ToolName; hand: Hand };

export type Station = {
  s: Spot;
  geo: StationGeo;
  plant: PlantInfo;
  stand: Origin;
  pose: Origin;
  work: Origin;
  local(x: number, y: number, z: number): Vec3;
};

const cache = new Map<string, Station>();

export function stationOf(s: Spot): Station {
  const hit = cache.get(s.id);
  if (hit && hit.s === s) return hit;
  const geo = stationGeo(plantAt(s.id)?.id ?? "", s.place.w, s.place.d);
  const plant = geo.plant;
  const pose = origin(s.pose.x, s.pose.y, s.poseLook);
  const fwd = { x: Math.sin(s.poseLook), y: Math.cos(s.poseLook) };
  const st: Station = {
    s,
    geo,
    plant,
    stand: origin(s.stand.x, s.stand.y, s.look),
    pose,
    work: origin(pose.x + fwd.x * (plant.station === "pot" ? GH_MOVE.closerPot : GH_MOVE.closer), pose.y + fwd.y * (plant.station === "pot" ? GH_MOVE.closerPot : GH_MOVE.closer), pose.heading),
    local: (x, y, z) => s.model(x, y, z),
  };
  cache.set(s.id, st);
  return st;
}

export function soilAt(st: Station, dx: number, dy: number, dz: number): Vec3 {
  const g = st.geo.soil;
  return st.local(g.x + dx, g.y + dy, g.z + dz);
}

export function restOf(st: Station, tool: ToolName, heading: number): { at: Vec3; rot: Vec3 } {
  const r = toolRest(st.geo, tool);
  return { at: st.local(...r.grip), rot: [r.rot[0], st.s.place.yaw + r.rot[1] - heading, r.rot[2]] };
}

export function carryOf(f: Pick<Frame, "x" | "y" | "heading" | "rootY">, tool: ToolName): Vec3 {
  return toWorld(f, GH_MOVE.carry[tool]);
}

export function lerp3(a: Vec3, b: Vec3, k: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

export function arc3(a: Vec3, b: Vec3, k: number, lift = 0): Vec3 {
  const q = smooth(clamp01(k));
  const p = lerp3(a, b, q);
  p[1] += lift * Math.sin(Math.PI * clamp01(k));
  return p;
}

export function rotLerp(a: Vec3, b: Vec3, k: number): Vec3 {
  const q = smooth(clamp01(k));
  return [a[0] + (b[0] - a[0]) * q, angleLerp(a[1], b[1], q), a[2] + (b[2] - a[2]) * q];
}

export function hold(kind: string, hand: Hand, at: Vec3, rot: Vec3, opacity = 1): Held {
  return { kind, hand, at, rot, opacity };
}

export function setHand(f: Frame, side: Hand, p: Vec3, w = 1, extra: Partial<NonNullable<Frame["hands"]["L"]>> = {}): Frame {
  f.hands[side] = { p, w, elbow: GH_MOVE.elbow[side], ...extra };
  return f;
}

function shoulder(f: Frame, side: Hand): Vec3 {
  const sk = fk(f.body);
  const p = jointPoint(sk, side === "L" ? "upperArm.L" : "upperArm.R");
  return toWorld(f, [p.x, p.y, p.z]);
}

export function leanBody(f: Frame, k: number): Frame {
  const L = GH_MOVE.lean;
  const out = { ...f, body: clonePose(f.body) };
  nudge(out.body, "hips", L.hips * k);
  nudge(out.body, "spine", L.spine * k);
  nudge(out.body, "chest", L.chest * k);
  nudge(out.body, "head", -L.head * k);
  const squat = L.squat * Math.max(0, k - L.squatFrom);
  out.body.hips = [out.body.hips[0], out.body.hips[1] - L.drop * k - squat, out.body.hips[2] - L.back * k];
  return out;
}

export function leanFor(f: Frame, targets: { side: Hand; p: Vec3; w: number }[]): number {
  const L = GH_MOVE.lean;
  const reach = (DIM.upperArm + DIM.forearm + 0.065) * GH_MOVE.slack;
  const excess = (k: number) => {
    const b = leanBody(f, k);
    let worst = -Infinity;
    for (const t of targets) {
      if (t.w <= 0) continue;
      const sh = shoulder(b, t.side);
      const d = Math.hypot(t.p[0] - sh[0], t.p[1] - sh[1], t.p[2] - sh[2]);
      worst = Math.max(worst, d - reach - (1 - t.w) * 0.6);
    }
    return worst;
  };
  const near = (k: number) => {
    const b = leanBody(f, k);
    let worst = -Infinity;
    for (const t of targets) {
      if (t.w <= 0) continue;
      const sh = shoulder(b, t.side);
      worst = Math.max(worst, L.near - Math.hypot(t.p[0] - sh[0], t.p[1] - sh[1], t.p[2] - sh[2]));
    }
    return worst;
  };
  const both = (k: number) => Math.max(excess(k), near(k));
  if (both(0) <= 0) return 0;
  let k1 = L.max;
  if (excess(L.max) <= 0) {
    let lo = 0;
    let hi = L.max;
    for (let i = 0; i < L.iterations; i++) {
      const m = (lo + hi) / 2;
      if (excess(m) <= 0) hi = m;
      else lo = m;
    }
    k1 = hi;
  }
  if (near(k1) <= 0) return k1;
  let lo = 0;
  let hi = k1;
  for (let i = 0; i < L.iterations; i++) {
    const m = (lo + hi) / 2;
    if (excess(m) > near(m)) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}

export function posed(o: Origin, t: number): Frame {
  return standing(o.x, o.y, o.heading, t);
}

export function shuffle(a: Origin, b: Origin, k: number, t: number): Frame {
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  const n = Math.max(1, Math.ceil(d / GH_MOVE.step));
  const q = clamp01(k) * n;
  const i = Math.min(n - 1, Math.floor(q));
  const at = (j: number) => origin(a.x + ((b.x - a.x) * j) / n, a.y + ((b.y - a.y) * j) / n, angleLerp(a.heading, b.heading, j / n));
  return plantStep(posed(at(i), t), posed(at(i + 1), t), q - i);
}

export function moveHeld(f: Frame, from: Pick<Frame, "x" | "y" | "heading">): Frame {
  const shift = (p: Vec3): Vec3 => toWorld(f, toRoot(from, p));
  for (const side of ["L", "R"] as const) {
    const h = f.hands[side];
    if (h) f.hands[side] = { ...h, p: shift(h.p) };
  }
  f.held = f.held.map((h) => (h.at ? { ...h, at: shift(h.at) } : h));
  return f;
}

export function propOf(tool: ToolName): string {
  return TOOL_PROP[tool];
}

export type TakeState = { held: boolean; k: number };

export function gripAlpha(t: number): number {
  const T = GH_MOVE.take;
  return clamp01((t - T.grip) / GH_MOVE.fade);
}

export function takeAt(t: number): { reach: number; grip: boolean; carry: number; alpha: number } {
  const T = GH_MOVE.take;
  const reach = t < T.reach[0] ? 0 : t < T.reach[1] ? smooth((t - T.reach[0]) / (T.reach[1] - T.reach[0])) : 1;
  return { reach, grip: t >= T.grip, carry: t < T.grip ? 0 : smooth(clamp01((t - T.grip) / (T.out - T.grip))), alpha: gripAlpha(t) };
}

export function atRack(st: Station, t: number, grabs: Grab[], putting: boolean): Frame {
  const T = GH_MOVE.take;
  const span = T.out;
  const u = putting ? span - t : t;
  const step = smooth(clamp01(u / T.reach[0])) * (1 - smooth(clamp01((u - T.lift) / (T.out - T.lift))));
  const fwd = { x: Math.sin(st.stand.heading), y: Math.cos(st.stand.heading) };
  const near = origin(st.stand.x + fwd.x * T.in * step, st.stand.y + fwd.y * T.in * step, st.stand.heading);
  let f = posed(near, t);
  const ph = takeAt(u);
  const targets = grabs.map((g) => {
    const r = restOf(st, g.tool, near.heading);
    return { g, r, p: r.at };
  });
  const lean = leanFor(f, targets.map((x) => ({ side: x.g.hand, p: x.p, w: 1 })));
  f = leanBody(f, lean * Math.min(1, ph.reach * 1.2) * (1 - ph.carry * 0.85));
  f.held = [];
  for (const { g, r } of targets) {
    const carry = carryOf(f, g.tool);
    const rest: Vec3 = [...r.at];
    if (!ph.grip) {
      const restHand: Vec3 = toWorld(f, [g.hand === "L" ? 0.2 : -0.2, 0.95, 0.12]);
      const A = GH_MOVE.approach;
      const toward = new THREE.Vector3(f.x - rest[0], 0, f.y - rest[2]).normalize().multiplyScalar(A.back);
      const above: Vec3 = [rest[0] + toward.x, rest[1] + A.up, rest[2] + toward.z];
      setHand(f, g.hand, ph.reach < A.at ? arc3(restHand, above, ph.reach / A.at, 0.04) : arc3(above, rest, (ph.reach - A.at) / (1 - A.at)));
    } else {
      const up: Vec3 = [rest[0], rest[1] + GH_MOVE.liftOut, rest[2]];
      const back = new THREE.Vector3(f.x - rest[0], 0, f.y - rest[2]).normalize().multiplyScalar(GH_MOVE.clear);
      const out: Vec3 = [up[0] + back.x, up[1], up[2] + back.z];
      const A = GH_MOVE.turnAfter;
      const B = GH_MOVE.outAt;
      const k = ph.carry;
      const p = k < A ? lerp3(rest, up, smooth(k / A)) : k < B ? lerp3(up, out, smooth((k - A) / (B - A))) : arc3(out, carry, (k - B) / (1 - B), 0.02);
      setHand(f, g.hand, p);
      f.held.push(hold(propOf(g.tool), g.hand, p, rotLerp(r.rot, GH_MOVE.carryRot[g.tool], clamp01((ph.carry - GH_MOVE.turnAfter) / (1 - GH_MOVE.turnAfter))), ph.alpha));
    }
    f.look = { p: rest, w: 0.75 * (1 - ph.carry) };
  }
  return f;
}

export function carrying(f: Frame, grabs: Grab[]): Frame {
  for (const g of grabs) {
    const p = carryOf(f, g.tool);
    setHand(f, g.hand, p);
    f.held.push(hold(propOf(g.tool), g.hand, p, GH_MOVE.carryRot[g.tool]));
  }
  return f;
}

export function enterFrame(st: Station, t: number, grabs: Grab[], work: (t: number) => Frame): Frame {
  const T = GH_MOVE.take;
  const walk = GH_MOVE.enter - T.out;
  if (t < T.out) return atRack(st, t, grabs, false);
  const k = (t - T.out) / walk;
  const settle = 0.75;
  if (k < settle) {
    const f = shuffle(st.stand, st.work, k / settle, t);
    return carrying(f, grabs);
  }
  const a = carrying(posed(st.work, t), grabs);
  const b = work(0);
  return blendHeld(a, b, smooth((k - settle) / (1 - settle)));
}

export function exitFrame(st: Station, t: number, grabs: Grab[], from: Frame, cut: boolean): Frame {
  const T = GH_MOVE.take;
  if (cut) return cutFrame(st, t, grabs, from);
  const walk = GH_MOVE.exit - T.out;
  const settle = GH_MOVE.settle;
  if (t < settle) return blendHeld(from, carrying(posed(st.work, t), grabs), smooth(t / settle));
  if (t < walk) return carrying(shuffle(st.work, st.stand, (t - settle) / (walk - settle), t), grabs);
  return atRack(st, t - walk, grabs, true);
}


export function cutFrame(st: Station, t: number, grabs: Grab[], from: Frame): Frame {
  const k = clamp01(t / GH_MOVE.exit);
  const back = shuffle(origin(from.x, from.y, from.heading), st.stand, smooth(k), t);
  const f = blend(from, back, smooth(clamp01(k / GH_MOVE.cutSettle)));
  f.held = from.held.map((h) => ({ ...h, opacity: h.opacity * (1 - smooth(k)) }));
  void grabs;
  return f;
}

export function blendHeld(a: Frame, b: Frame, k: number): Frame {
  const f = blend(a, b, k);
  const kinds = new Set([...a.held, ...b.held].map((h) => `${h.kind}:${h.hand}`));
  f.held = [...kinds].map((key) => {
    const ha = a.held.find((h) => `${h.kind}:${h.hand}` === key);
    const hb = b.held.find((h) => `${h.kind}:${h.hand}` === key);
    if (ha && hb) return { ...hb, at: ha.at && hb.at ? lerp3(ha.at, hb.at, k) : hb.at, rot: ha.rot && hb.rot ? rotLerp(ha.rot, hb.rot, k) : hb.rot };
    return (hb ?? ha)!;
  });
  return f;
}

export function gripOffset(kind: string): number {
  return kind === "gh_can" ? GH_PROPS.can.grip : 0;
}
