import * as THREE from "three";
import type { Pose, Vec3 } from "../../../character/pose";
import { forwardOf, rightOf, type Point } from "../../../layout";
import { blend, clonePose, frame, toRoot, toWorld, type Frame, type Hand } from "../../frame";
import { ANKLE } from "../../ik";
import { angleLerp } from "../../path";
import { smooth } from "../../sequence";
import { calmBody, lieBody, nudge, plantedFeet, walkBody } from "../../stance";
import { CAMERA_HEADING, clamp01, standing } from "../kit";
import type { Ctx, Info, Live, MoveDef, Phase } from "../types";

export const P = {
  stepLift: 0.08,
  stepReach: 0.07,
  lieHips: 0.13,
  run: { stride: 1.4, thigh: 0.45, shinBase: 0.3, shinLift: 0.8, arm: 0.55, fore: -1.45, lean: 0.16, bounce: 0.045 },
};

export type Seg = { i: number; k: number };

export function seg(t: number, marks: number[]): Seg {
  for (let i = 1; i < marks.length; i++) if (t < marks[i]) return { i: i - 1, k: clamp01((t - marks[i - 1]) / Math.max(1e-6, marks[i] - marks[i - 1])) };
  return { i: marks.length - 2, k: 1 };
}

export function lift(f: Frame, y: number): Frame {
  f.rootY = y;
  return f;
}

export function reachTo(f: Frame, side: "L" | "R", world: Vec3, w = 1, extra: Partial<Hand> = {}): Frame {
  const y = f.rootY ?? 0;
  f.hands[side] = { p: [world[0], world[1] - y, world[2]], w, ...extra };
  return f;
}

export function lookTo(f: Frame, world: Vec3, w = 1): Frame {
  const y = f.rootY ?? 0;
  f.look = { p: [world[0], world[1] - y, world[2]], w };
  return f;
}

export function local(f: Pick<Frame, "x" | "y" | "heading">, right: number, up: number, forward: number): Vec3 {
  return toWorld(f, [-right, up, forward]);
}

export function near(f: Pick<Frame, "x" | "y" | "heading">, right: number, forward: number, y: number): Vec3 {
  const w = toWorld(f, [-right, 0, forward]);
  return [w[0], y, w[2]];
}

export function rootLocal(f: Pick<Frame, "x" | "y" | "heading">, world: Vec3): Vec3 {
  return toRoot(f, world);
}

export function pt(x: number, y: number): Point {
  return { x, y };
}

export function along(from: Point, heading: number, forward: number, right = 0): Point {
  const f = forwardOf(heading);
  const r = rightOf(heading);
  return { x: from.x + f.x * forward + r.x * right, y: from.y + f.y * forward + r.y * right };
}

export function stand(p: Point, heading: number, t: number, y = 0, base?: Pose): Frame {
  return lift(standing(p.x, p.y, heading, t, base ?? calmBody(t)), y);
}

export function step(a: Frame, b: Frame, k: number): Frame {
  const q = clamp01(k);
  const f = blend(a, b, smooth(q));
  const dist = Math.hypot(b.x - a.x, b.y - a.y) + Math.abs((b.rootY ?? 0) - (a.rootY ?? 0));
  if (dist < 0.02) return f;
  const n = Math.max(1, Math.round(dist / 0.4));
  const ph = q * n * Math.PI;
  const s = Math.sin(ph);
  const side = Math.floor(q * n) % 2 === 0 ? "L" : "R";
  const amount = Math.min(1, dist / 0.3) * Math.abs(s);
  const foot = f.feet[side];
  const climb = Math.abs((b.rootY ?? 0) - (a.rootY ?? 0));
  if (foot) foot.p = [foot.p[0], foot.p[1] + (P.stepLift + climb) * amount, foot.p[2] + P.stepReach * amount];
  return f;
}

export function lying(x: number, y: number, heading: number, surface: number, t: number): Frame {
  const p = lieBody();
  const breath = Math.sin((t / 4.6) * Math.PI * 2);
  nudge(p, "chest", 0, 0, 0);
  p.hips = [0, surface + P.lieHips - 0.95, 0];
  nudge(p, "spine", -0.02 * breath);
  return frame(x, y, heading, p);
}

export function pose(f: Frame): Pose {
  return f.body;
}

export function bodyCopy(f: Frame): Frame {
  return { ...f, body: clonePose(f.body), hands: { ...f.hands }, feet: { ...f.feet }, held: [...f.held], marks: [...f.marks] };
}

export function runBody(distance: number, amount: number): Pose {
  const R = P.run;
  const p = calmBody(0);
  const ph = -(distance / R.stride) * Math.PI * 2;
  const s = Math.sin(ph);
  const a = amount;
  nudge(p, "thigh.L", -R.thigh * s * a);
  nudge(p, "thigh.R", R.thigh * s * a);
  nudge(p, "shin.L", (R.shinBase + R.shinLift * Math.max(0, -Math.cos(ph - 0.5))) * a);
  nudge(p, "shin.R", (R.shinBase + R.shinLift * Math.max(0, Math.cos(ph - 0.5))) * a);
  nudge(p, "foot.L", (-0.25 * s - 0.15) * a);
  nudge(p, "foot.R", (0.25 * s - 0.15) * a);
  nudge(p, "upperArm.L", R.arm * s * a, 0, 0.12 * a);
  nudge(p, "upperArm.R", -R.arm * s * a, 0, -0.12 * a);
  nudge(p, "forearm.L", R.fore * a);
  nudge(p, "forearm.R", R.fore * a);
  nudge(p, "spine", R.lean * a);
  nudge(p, "chest", 0.04 * a, 0.14 * s * a);
  nudge(p, "head", -R.lean * 0.8 * a, -0.05 * s * a);
  nudge(p, "hips", 0, -0.1 * s * a);
  p.hips = [0, (-0.05 + R.bounce * Math.abs(Math.cos(ph))) * a, 0];
  return p;
}

export function walkTo(a: Point, b: Point, k: number, t: number, endHeading: number, startHeading: number): Frame {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy);
  const q = smooth(clamp01(k));
  const x = a.x + dx * q;
  const y = a.y + dy * q;
  const travel = Math.atan2(dx, dy);
  const h = k < 0.25 ? angleLerp(startHeading, travel, smooth(k / 0.25)) : k > 0.75 ? angleLerp(travel, endHeading, smooth((k - 0.75) / 0.25)) : travel;
  const stride = Math.min(1, d / 0.6) * Math.sin(Math.PI * clamp01(k));
  const f = frame(x, y, d < 0.05 ? angleLerp(startHeading, endHeading, q) : h, walkBody(q * d, stride, t));
  return f;
}

export function hideInstance(mesh: THREE.InstancedMesh, index: number, hidden: boolean, store: Map<number, THREE.Matrix4>): void {
  if (!store.has(index)) {
    const m = new THREE.Matrix4();
    mesh.getMatrixAt(index, m);
    store.set(index, m);
  }
  const m = store.get(index)!.clone();
  if (hidden) m.scale(new THREE.Vector3(0, 0, 0));
  mesh.setMatrixAt(index, m);
  mesh.instanceMatrix.needsUpdate = true;
}

export function partsNamed(live: Live, name: string): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  live.root.traverse((o) => {
    if (o.name === name && (o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh);
  });
  return out;
}

export function pivotAt(obj: THREE.Object3D, pivotLocal: THREE.Vector3): THREE.Group {
  const parent = obj.parent!;
  const g = new THREE.Group();
  g.position.copy(pivotLocal);
  parent.add(g);
  obj.position.sub(pivotLocal);
  g.add(obj);
  return g;
}

export function planted(spread = 0.105, forward = 0): Frame["feet"] {
  return plantedFeet(spread, forward);
}

export const FLOOR_ANKLE = ANKLE;

export { clamp01, smooth };

export function glide(f: Frame, from: Pick<Frame, "x" | "y" | "heading">, to: Pick<Frame, "x" | "y" | "heading">, k: number, turn = true): Frame {
  const q = smooth(clamp01(k));
  const x = from.x + (to.x - from.x) * q;
  const y = from.y + (to.y - from.y) * q;
  const heading = turn ? angleLerp(from.heading, to.heading, q) : f.heading;
  const old = { x: f.x, y: f.y, heading: f.heading };
  const next = { x, y, heading };
  const shift = (p: Vec3): Vec3 => toWorld(next, toRoot(old, p));
  for (const side of ["L", "R"] as const) {
    const h = f.hands[side];
    if (h) f.hands[side] = { ...h, p: shift(h.p) };
  }
  if (f.look) f.look = { ...f.look, p: shift(f.look.p) };
  f.held = f.held.map((h) => (h.at ? { ...h, at: shift(h.at) } : h));
  f.x = x;
  f.y = y;
  f.heading = heading;
  return f;
}

export function through(frames: Frame[], k: number): Frame {
  const lens: number[] = [];
  let total = 0;
  for (let i = 1; i < frames.length; i++) {
    const d = Math.hypot(frames[i].x - frames[i - 1].x, frames[i].y - frames[i - 1].y) + 1e-4;
    lens.push(d);
    total += d;
  }
  const d = smooth(clamp01(k)) * total;
  let acc = 0;
  for (let i = 0; i < lens.length; i++) {
    if (d <= acc + lens[i] || i === lens.length - 1) {
      const u = clamp01((d - acc) / lens[i]);
      const f = blend(frames[i], frames[i + 1], u);
      const lift = Math.abs(Math.sin(Math.PI * clamp01(d / 0.4)));
      const side = Math.floor(d / 0.4) % 2 === 0 ? "L" : "R";
      const foot = f.feet[side];
      const climb = Math.abs((frames[i + 1].rootY ?? 0) - (frames[i].rootY ?? 0));
      if (foot && total > 0.05) foot.p = [foot.p[0], foot.p[1] + (P.stepLift + climb) * lift * Math.min(1, total / 0.3), foot.p[2] + P.stepReach * lift];
      return f;
    }
    acc += lens[i];
  }
  return frames[frames.length - 1];
}

export function toCam(heading: number, amount: number): number {
  const gap = Math.atan2(Math.sin(CAMERA_HEADING - heading), Math.cos(CAMERA_HEADING - heading));
  return heading + Math.sign(gap) * Math.min(Math.abs(gap), amount);
}

export function even(k: number): number {
  const q = clamp01(k);
  return 0.5 - Math.sin(Math.asin(1 - 2 * q) / 3);
}

export const FADE = { span: 0.12, steps: 4 };

export function fadeHeld(fn: MoveDef["frame"]): MoveDef["frame"] {
  return (ctx: Ctx, phase: Phase, t: number, info: Info) => {
    const f = fn(ctx, phase, t, info);
    if (info.cut && phase === "exit") return f;
    const seen = new Map<string, number>();
    const last = new Map<string, Frame["held"][number]>();
    for (let i = 1; i <= FADE.steps; i++) {
      const at = t - (FADE.span * i) / FADE.steps;
      if (at < 0) {
        for (const h of f.held) seen.set(`${h.kind}:${h.hand}`, (seen.get(`${h.kind}:${h.hand}`) ?? 0) + 1);
        continue;
      }
      const p = fn(ctx, phase, at, info);
      for (const h of p.held) {
        const key = `${h.kind}:${h.hand}`;
        seen.set(key, (seen.get(key) ?? 0) + 1);
        if (!last.has(key)) last.set(key, h);
      }
    }
    const n = FADE.steps + 1;
    const held = f.held.map((h) => ({ ...h, opacity: h.opacity * ((seen.get(`${h.kind}:${h.hand}`) ?? 0) + 1) / n }));
    for (const [key, h] of last) if (!f.held.some((x) => `${x.kind}:${x.hand}` === key)) held.push({ ...h, opacity: h.opacity * (seen.get(key) ?? 0) / n });
    f.held = held.filter((h) => h.opacity > 0.001);
    return f;
  };
}

export function plantTurn(f: Frame, turn: number): Frame {
  const c = Math.cos(-turn);
  const s = Math.sin(-turn);
  for (const side of ["L", "R"] as const) {
    const ft = f.feet[side];
    if (!ft) continue;
    f.feet[side] = { ...ft, p: [ft.p[0] * c + ft.p[2] * s, ft.p[1], -ft.p[0] * s + ft.p[2] * c], yaw: (ft.yaw ?? 0) - turn };
  }
  return f;
}

export function cruise(k: number, a = 0.25): number {
  const q = clamp01(k);
  const v = 2 * a * (1 - a);
  const c = q < a ? (q * q) / v : q > 1 - a ? 1 - ((1 - q) * (1 - q)) / v : (q - a / 2) / (1 - a);
  return even(c);
}
