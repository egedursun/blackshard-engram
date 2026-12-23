import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { palmWorld } from "../../../fx/held";
import { toLocal } from "../../../items/place";
import { forwardOf, rightOf } from "../../../layout";
import { restHands, type Frame, type Solved } from "../../frame";
import { smooth } from "../../sequence";
import { atStand, spotOf, standing, stepBetween } from "../kit";
import type { Ctx, Info, Live, Phase, Spot } from "../types";

export const STAND_WORK = { gap: 0.14, blend: 0.4 };

export function shift(f: Frame, dx: number, dy: number): Frame {
  if (Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9) return f;
  f.x += dx;
  f.y += dy;
  for (const side of ["L", "R"] as const) {
    const h = f.hands[side];
    if (h) h.p = [h.p[0] + dx, h.p[1], h.p[2] + dy];
  }
  if (f.look) f.look = { ...f.look, p: [f.look.p[0] + dx, f.look.p[1], f.look.p[2] + dy] };
  f.held = f.held.map((h) => (h.at ? { ...h, at: [h.at[0] + dx, h.at[1], h.at[2] + dy] as Vec3 } : h));
  return f;
}

export function sideways(heading: number, amount: number): { dx: number; dy: number } {
  const r = rightOf(heading);
  return { dx: r.x * amount, dy: r.y * amount };
}

export function workSpot(s: Spot, gap = STAND_WORK.gap): { x: number; y: number; heading: number } {
  const f = forwardOf(s.poseLook);
  return { x: s.pose.x + f.x * gap, y: s.pose.y + f.y * gap, heading: s.poseLook };
}

export const RETREAT = { cut: 0.5, exit: 0.35, back: 0.22, up: 0.04 };

export function stepIn(ctx: Ctx, phase: Phase, t: number, enter: number, exit: number, loop: (f: Frame, t: number) => Frame, gap = STAND_WORK.gap, info: Info | null = null): Frame {
  const s = spotOf(ctx);
  const w = workSpot(s, gap);
  if (phase === "loop") return loop(standing(w.x, w.y, w.heading, t), t);
  const stand = atStand(s, t);
  const start = loop(standing(w.x, w.y, w.heading, 0), 0);
  if (phase === "enter") return stepBetween(stand, start, enter > 0 ? t / enter : 1);
  const f = stepBetween(start, stand, exit > 0 ? t / exit : 1);
  if (info) retreat(f, info, exit > 0 ? t / exit : 1);
  return f;
}

export function retreat(f: Frame, info: Info, k: number): Frame {
  const from = info.from;
  if (!from || !info.stopped || info.stopped.phase !== "loop") return f;
  const span = info.cut ? RETREAT.cut : RETREAT.exit;
  if (k >= span) return f;
  const rest = restHands(f);
  const q = smooth(k / span);
  for (const side of ["L", "R"] as const) {
    const a = from.hands[side];
    if (!a) continue;
    const c = f.hands[side];
    const end = c ? lerp3(rest[side].p, c.p, Math.min(1, Math.max(0, c.w))) : rest[side].p;
    const dx = from.x - a.p[0];
    const dz = from.y - a.p[2];
    const len = Math.max(1e-6, Math.hypot(dx, dz));
    const via: Vec3 = [a.p[0] + (dx / len) * RETREAT.back, a.p[1] + RETREAT.up, a.p[2] + (dz / len) * RETREAT.back];
    const u = 1 - q;
    const p: Vec3 = [u * u * a.p[0] + 2 * u * q * via[0] + q * q * end[0], u * u * a.p[1] + 2 * u * q * via[1] + q * q * end[1], u * u * a.p[2] + 2 * u * q * via[2] + q * q * end[2]];
    f.hands[side] = { p, w: 1, elbow: lerp3(a.elbow ?? [0, -1, 0], c?.elbow ?? [side === "L" ? 0.45 : -0.45, -1, -0.35], q), wrist: lerp3(a.wrist ?? [0, 0, 0], c?.wrist ?? [0, 0, 0], q) };
  }
  return f;
}

function lerp3(a: Vec3, b: Vec3, k: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

export type InstRef = { mesh: THREE.InstancedMesh; index: number; base: THREE.Matrix4 };

export function instanceNear(live: Live, name: string, near: Vec3, tol = Infinity): InstRef | null {
  const meshes = live.parts(name).filter((o): o is THREE.InstancedMesh => (o as THREE.InstancedMesh).isInstancedMesh && o.name === name);
  let best: InstRef | null = null;
  let bestD = Infinity;
  const m = new THREE.Matrix4();
  const p = new THREE.Vector3();
  for (const mesh of meshes)
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      p.setFromMatrixPosition(m);
      const d = Math.hypot(p.x - near[0], p.y - near[1], p.z - near[2]);
      if (d < bestD && d <= tol) {
        bestD = d;
        best = { mesh, index: i, base: m.clone() };
      }
    }
  return best;
}

const tmp = new THREE.Matrix4();
const pos = new THREE.Vector3();
const rot = new THREE.Quaternion();
const scl = new THREE.Vector3();

export function placeInstance(ref: InstRef | null, at: Vec3 | null, scale = 1, extra: THREE.Quaternion | null = null): void {
  if (!ref) return;
  ref.base.decompose(pos, rot, scl);
  if (at) pos.set(at[0], at[1], at[2]);
  if (extra) rot.multiply(extra);
  tmp.compose(pos, rot, scl.multiplyScalar(Math.max(scale, 1e-4)));
  ref.mesh.setMatrixAt(ref.index, tmp);
  ref.mesh.instanceMatrix.needsUpdate = true;
}

export function resetInstance(ref: InstRef | null): void {
  if (!ref) return;
  ref.mesh.setMatrixAt(ref.index, ref.base);
  ref.mesh.instanceMatrix.needsUpdate = true;
}

export function toModel(live: Live, world: THREE.Vector3): Vec3 {
  const [x, z] = toLocal(live.place, world.x, world.z);
  return [x, world.y, z];
}

export function palmLocal(live: Live, actor: Solved | null, side: "L" | "R"): Vec3 | null {
  if (!actor) return null;
  return toModel(live, palmWorld(actor, side));
}

export function overlayMesh(parent: THREE.Object3D, geo: THREE.BufferGeometry, material: THREE.Material, name = "fx.overlay"): THREE.Mesh {
  const m = new THREE.Mesh(geo, material);
  m.name = name;
  m.castShadow = false;
  m.receiveShadow = false;
  m.visible = false;
  parent.add(m);
  return m;
}

export function fract(v: number): number {
  return v - Math.floor(v);
}

export function noise(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}
