import * as THREE from "three";
import { CLOSET } from "../../../../items/chores";
import type { Vec3 } from "../../../../character/pose";
import { distanceToBox, house, type Box } from "../../../../house";
import type { Point } from "../../../../layout";
import { blend, dirToWorld, restHands, type Frame, type Hand, type Held } from "../../../frame";
import { copiesOf, walkRoute } from "../../../spots";
import { add3, angleLerp, body, clamp01, easedWalk, held, lerp3, pathOf, walkSeconds } from "../../kit";

export { add3 };
import { bow, crouchTo, facingTo, grip, inStep, pivot, sm, standAt } from "../../salon/common";
import type { Info, Spot } from "../../types";
import { FADE, seg } from "../../private/util";
import { cutSeconds } from "../../../play";

export type Tool = { base: Vec3; dir: Vec3; side: Vec3 };

export const FLOOR = {
  ease: 2.0,
  turn: 0.7,
  settle: 1.3,
  take: [0, 0.5, 1.15, 1.45, 1.85, 2.35, 2.8],
  step: 0.08,
  clear: 0.16,
  backOff: 0.1,
  sample: 0.1,
  spacing: 0.5,
  passes: 4,
  comfort: 0.62,
  push: 0.3,
  safe: 0.32,
  lift: 0.07,
  carry: { side: 0.17, up: 1.0, out: 0.14 },
  tuckL: [0.3, -1, -0.15] as Vec3,
  tuckR: [-0.3, -1, -0.15] as Vec3,
  blend: 0.45,
  lead: 0.2,
  stoop: 0.3,
  look: 0.55,
  rise: 0.6,
  cutRelease: 0.55,
  cutBack: 0,
  cutFade: 0.5,
  elbowR: [-0.8, -1, -0.2] as Vec3,
  elbowL: [0.8, -1, -0.2] as Vec3,
};

export const TAKE = FLOOR.take[FLOOR.take.length - 1];

export function swap(dt: number): number {
  return clamp01(dt / FADE.span);
}
export const GRAB = FLOOR.take[3];

export function hangZ(closet: Spot): number {
  return -closet.place.d / 2 + CLOSET.wall / 2 + CLOSET.rail + CLOSET.hang;
}

export function closetSide(closet: Spot): Vec3 {
  return norm(sub3(closet.model(1, 0, 0), closet.model(0, 0, 0)));
}

export function closetSpot(): Spot {
  return copiesOf("cleaning_closet")[0];
}

export function norm(v: Vec3): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

export function sub3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function scale3(a: Vec3, k: number): Vec3 {
  return [a[0] * k, a[1] * k, a[2] * k];
}

export function along(t: Tool, s: number): Vec3 {
  return add3(t.base, scale3(t.dir, s));
}

export function mixTool(a: Tool, b: Tool, k: number): Tool {
  const q = clamp01(k);
  return { base: lerp3(a.base, b.base, q), dir: norm(lerp3(a.dir, b.dir, q)), side: norm(lerp3(a.side, b.side, q)) };
}

export function toolHeld(kind: string, t: Tool, heading: number, opacity = 1): Held {
  const y = new THREE.Vector3(...norm(t.dir));
  const s = new THREE.Vector3(...t.side);
  const x = s.sub(y.clone().multiplyScalar(s.dot(y))).normalize();
  const z = new THREE.Vector3().crossVectors(x, y).normalize();
  const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  const e = new THREE.Euler().setFromQuaternion(q, "YXZ");
  const yaw = e.y - heading;
  return held(kind, null, opacity, { at: t.base, rot: [e.x, Math.atan2(Math.sin(yaw), Math.cos(yaw)), e.z] });
}

export function local(f: Pick<Frame, "heading">, v: Vec3): Vec3 {
  return dirToWorld(f.heading, v);
}

export function homeTool(closet: Spot, x: number, y: number, z: number): Tool {
  const o = closet.model(0, 0, 0);
  const sx = closet.model(1, 0, 0);
  return { base: closet.model(x, y, z), dir: [0, 1, 0], side: norm(sub3(sx, o)) };
}

export function carryTool(f: Frame, gripAt: number, lean: Vec3, side: "L" | "R" = "R", up: number = FLOOR.carry.up): Tool {
  const C = FLOOR.carry;
  const sx = side === "L" ? 1 : -1;
  const hand = body(f, [sx * C.side, up + f.body.hips[1], C.out]);
  const dir = norm(local(f, [sx * Math.abs(lean[0]), lean[1], lean[2]]));
  return { base: sub3(hand, scale3(dir, gripAt)), dir, side: local(f, [0, 0, 1]) };
}

export function hold(f: Frame, side: "L" | "R", p: Vec3, w = 1, extra: Partial<Hand> = {}): Frame {
  f.hands[side] = grip(p, { w, elbow: side === "R" ? FLOOR.elbowR : FLOOR.elbowL, ...extra });
  return f;
}

export function tuck(side: "L" | "R"): Vec3 {
  return side === "L" ? FLOOR.tuckL : FLOOR.tuckR;
}

export function rest(f: Frame, side: "L" | "R"): Vec3 {
  const r = restHands(f)[side].p;
  return [r[0], r[1] + (f.rootY ?? 0), r[2]];
}

export type Take = { home: Tool; grab: number; carry: (f: Frame) => Tool; kind: string; side?: "L" | "R"; down?: number; step?: number; lateral?: number; hold?: number; bend?: number };

export function takeStage(closet: Spot, t: number, k: Take): Frame {
  const T = FLOOR.take;
  const q = seg(t, T);
  const into = sm(t, T[0], T[1]) - sm(t, T[5], T[6]);
  const f = inStep(closet, closet.look, (k.step ?? FLOOR.step) * into, closet.look, t, q.i === 0 ? q.k : q.i === 5 ? q.k : 0, q.i === 5 ? 1 : 0);
  if (k.lateral) {
    const ax = closetSide(closet);
    f.x += ax[0] * k.lateral * into;
    f.y += ax[2] * k.lateral * into;
  }
  const low = (k.down ?? 0) * (sm(t, T[0], T[1] + FLOOR.lead) - sm(t, T[4], T[5]));
  if (low > 0) {
    crouchTo(f, low);
    bow(f, low * FLOOR.stoop);
  }
  const lean = (k.bend ?? 0) * (sm(t, T[1], T[2]) - sm(t, T[4], T[6]));
  if (lean > 0) bow(f, lean);
  const lift = sm(t, T[3], T[4]);
  const out = sm(t, T[4], T[6]);
  const hung = { ...k.home, base: add3(k.home.base, [0, FLOOR.lift * lift, 0]) };
  const tool = out > 0 ? mixTool(hung, k.carry(f), out) : hung;
  const side = k.side ?? "R";
  const reach = k.down ? sm(t, T[1] + FLOOR.lead, T[2] + FLOOR.lead) : sm(t, T[1], T[2]);
  const hand = t < T[2] + (k.down ? FLOOR.lead : 0) ? lerp3(rest(f, side), along(k.home, k.grab), reach) : along(tool, k.grab + ((k.hold ?? k.grab) - k.grab) * out);
  hold(f, side, hand, 1, { wrist: [0, 0, side === "R" ? 0.2 : -0.2] });
  f.look = { p: along(k.home, k.grab), w: 0.7 * (1 - out) };
  if (t >= T[3]) f.held = [toolHeld(k.kind, tool, f.heading)];
  return f;
}

export function clearRoute(path: Point[], d = FLOOR.clear): Point[] {
  return path.map((p, i) => {
    if (i === 0 || i === path.length - 1) return p;
    const a = path[i - 1];
    const b = path[i + 1];
    const la = Math.hypot(a.x - p.x, a.y - p.y) || 1;
    const lb = Math.hypot(b.x - p.x, b.y - p.y) || 1;
    const sx = (a.x - p.x) / la + (b.x - p.x) / lb;
    const sy = (a.y - p.y) / la + (b.y - p.y) / lb;
    const s = Math.hypot(sx, sy);
    if (s < 0.2) return p;
    const k = d * Math.min(1, s);
    return { x: p.x - (sx / s) * k, y: p.y - (sy / s) * k };
  });
}

function blockers(): Box[] {
  return [...house.items.map((i) => i.box), ...house.obstacles.map((o) => o.box), ...house.walls.map((w) => w.box)];
}

function clearance(p: Point, boxes: Box[]): number {
  let d = Infinity;
  for (const b of boxes) d = Math.min(d, distanceToBox(p.x, p.y, b));
  return d;
}

function away(p: Point, boxes: Box[]): Point {
  let best = Infinity;
  let dir = { x: 0, y: 0 };
  for (const b of boxes) {
    const cx = Math.min(Math.max(p.x, b[0]), b[2]);
    const cy = Math.min(Math.max(p.y, b[1]), b[3]);
    const d = Math.hypot(p.x - cx, p.y - cy);
    if (d < best && d > 1e-6) {
      best = d;
      dir = { x: (p.x - cx) / d, y: (p.y - cy) / d };
    }
  }
  return dir;
}

function segmentClear(a: Point, b: Point, boxes: Box[]): number {
  const n = Math.max(2, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / FLOOR.sample));
  let d = Infinity;
  for (let i = 0; i <= n; i++) d = Math.min(d, clearance({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n }, boxes));
  return d;
}

function densify(path: Point[]): Point[] {
  const out: Point[] = [path[0]];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    const n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / FLOOR.spacing));
    for (let k = 1; k <= n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
  }
  return out;
}

export function comfortRoute(path: Point[]): Point[] {
  const boxes = blockers();
  const pts = densify(path);
  for (let pass = 0; pass < FLOOR.passes; pass++) {
    for (let i = 1; i < pts.length - 1; i++) {
      const p = pts[i];
      const d = clearance(p, boxes);
      if (d >= FLOOR.comfort) continue;
      const dir = away(p, boxes);
      let push = Math.min(FLOOR.comfort - d, FLOOR.push);
      while (push > 0.01) {
        const q = { x: p.x + dir.x * push, y: p.y + dir.y * push };
        const floor = Math.min(segmentClear(pts[i - 1], p, boxes), segmentClear(p, pts[i + 1], boxes));
        if (clearance(q, boxes) > d && segmentClear(pts[i - 1], q, boxes) >= Math.min(floor, FLOOR.safe) && segmentClear(q, pts[i + 1], boxes) >= Math.min(floor, FLOOR.safe)) {
          pts[i] = q;
          break;
        }
        push /= 2;
      }
    }
    for (let i = 1; i < pts.length - 1; i++) pts[i] = { x: (pts[i - 1].x + 2 * pts[i].x + pts[i + 1].x) / 4, y: (pts[i - 1].y + 2 * pts[i].y + pts[i + 1].y) / 4 };
  }
  return pts;
}

const routes = new Map<string, Point[]>();

export function routeTo(closet: Spot, spot: Point): Point[] {
  const key = `${closet.id}>${spot.x.toFixed(3)},${spot.y.toFixed(3)}`;
  const hit = routes.get(key);
  if (hit) return hit;
  const f = { x: Math.sin(closet.look), y: Math.cos(closet.look) };
  const off = { x: closet.stand.x - f.x * FLOOR.backOff, y: closet.stand.y - f.y * FLOOR.backOff };
  const r = comfortRoute(clearRoute([closet.stand, ...walkRoute(off, spot)]));
  routes.set(key, r);
  return r;
}

export function routeSeconds(closet: Spot, spot: Point): number {
  return walkSeconds(routeTo(closet, spot)) * FLOOR.ease;
}

export function firstHeading(path: Point[]): number {
  return Math.atan2(path[1].x - path[0].x, path[1].y - path[0].y);
}

export function turnStage(at: Point, from: number, to: number, t: number): Frame {
  return pivot(standAt(at, from, t), from, to, t / FLOOR.turn);
}

export function walkStage(path: Point[], q: number, seconds: number, t: number, endHeading: number): Frame {
  return easedWalk(pathOf(path), q, seconds, t, endHeading);
}

export function backPath(path: Point[]): Point[] {
  return [...path].reverse();
}

export function carrying(f: Frame, carry: (f: Frame) => Tool, kind: string, gripAt: number, side: "L" | "R" = "R"): Frame {
  const tool = carry(f);
  hold(f, side, along(tool, gripAt), 1, { wrist: [0, 0, side === "R" ? 0.2 : -0.2], elbow: tuck(side) });
  f.held = [toolHeld(kind, tool, f.heading)];
  return f;
}

export function cutClock(t: number, exit: number): number {
  return (t / Math.max(1e-6, exit)) * cutSeconds({ exit });
}

export function cutFrame(info: Info, t: number, fallback: Point, heading: number): Frame {
  const from = info.from;
  const at = from ? { x: from.x, y: from.y } : fallback;
  const f = standAt(at, from ? from.heading : heading, t);
  const k = sm(t, 0, FLOOR.cutRelease);
  const g = from ? blend({ ...from, held: [], hands: {} }, f, k) : f;
  if (from) {
    const back = dirToWorld(f.heading, [0, 0, -FLOOR.cutBack * Math.sin(Math.PI * k)]);
    for (const side of ["L", "R"] as const) {
      const h = from.hands[side];
      if (!h || h.w <= 0) continue;
      const to = rest(g, side);
      const p = lerp3(h.p, to, k);
      const elbow = lerp3(h.elbow ?? (side === "R" ? FLOOR.elbowR : FLOOR.elbowL), side === "R" ? FLOOR.elbowR : FLOOR.elbowL, k);
      g.hands[side] = { ...h, p: [p[0] + back[0], p[1], p[2] + back[2]], w: h.w * (1 - k) + k, elbow };
    }
  }
  const fade = 1 - sm(t, 0, FLOOR.cutFade);
  g.held = (from?.held ?? []).map((h) => ({ ...h, opacity: h.opacity * fade })).filter((h) => h.opacity > 0.001);
  g.look = null;
  return g;
}

export function facing(from: Point, to: Vec3 | Point): number {
  return facingTo(from, to);
}

export function turnToward(f: Frame, h: number, k: number): Frame {
  f.heading = angleLerp(f.heading, h, clamp01(k));
  return f;
}
