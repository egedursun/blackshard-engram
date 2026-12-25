import type * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { BLOCK, facePoint } from "../../../character/rig";
import type { Frame, Held } from "../../frame";
import { bodyRot, faceAt, inHand, mixHold, toFace, type Grip, type Hold, type Lean } from "../../face";
import { smooth } from "../../sequence";
import { clamp01 } from "../kit";
import type { Live } from "../types";

export type Key<T> = [number, T];

const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;

function tangents(keys: Key<number[]>[]): number[][] {
  const n = keys.length;
  return keys.map(([, p], i) => {
    if (i === 0 || i === n - 1) return p.map(() => 0);
    const [ta, a] = keys[i - 1];
    const [tb, b] = keys[i + 1];
    return p.map((v, d) => {
      const da = v - a[d];
      const db = b[d] - v;
      if (near(da, 0) || near(db, 0) || Math.sign(da) !== Math.sign(db)) return 0;
      return (b[d] - a[d]) / Math.max(1e-6, tb - ta);
    });
  });
}

function curve(t: number, keys: Key<number[]>[]): number[] {
  if (t <= keys[0][0]) return keys[0][1];
  const last = keys[keys.length - 1];
  if (t >= last[0]) return last[1];
  const m = tangents(keys);
  let i = 0;
  while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
  const [t0, p0] = keys[i];
  const [t1, p1] = keys[i + 1];
  const h = Math.max(1e-6, t1 - t0);
  const s = (t - t0) / h;
  const s2 = s * s;
  const s3 = s2 * s;
  const h00 = 2 * s3 - 3 * s2 + 1;
  const h10 = s3 - 2 * s2 + s;
  const h01 = -2 * s3 + 3 * s2;
  const h11 = s3 - s2;
  return p0.map((v, d) => h00 * v + h10 * h * m[i][d] + h01 * p1[d] + h11 * h * m[i + 1][d]);
}

export function path3(t: number, keys: Key<Vec3>[]): Vec3 {
  const c = curve(t, keys as Key<number[]>[]);
  return [c[0], c[1], c[2]];
}

export function path1(t: number, keys: Key<number>[]): number {
  return curve(
    t,
    keys.map(([k, v]) => [k, [v]]),
  )[0];
}

export function span(t: number, a: number, b: number): number {
  return smooth(clamp01((t - a) / Math.max(1e-6, b - a)));
}

export function window(t: number, a: number, b: number, edge: number): number {
  return span(t, a, a + edge) * (1 - span(t, b - edge, b));
}

export function sub3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function mid3(a: Vec3, b: Vec3, k: number, lift = 0): Vec3 {
  const q = smooth(clamp01(k));
  return [a[0] + (b[0] - a[0]) * q, a[1] + (b[1] - a[1]) * q + lift * Math.sin(Math.PI * clamp01(k)), a[2] + (b[2] - a[2]) * q];
}

const H = BLOCK.head;
const MOUTH = facePoint(BLOCK, "mouth");

export const FACE = {
  front: H.z + H.d / 2,
  side: H.w / 2,
  top: H.y + H.h / 2,
  chin: H.y - H.h / 2,
  mid: H.y,
};

export const ANCHOR = {
  cheekR: [-FACE.side + 0.004, FACE.mid - 0.045, FACE.front - 0.05] as Vec3,
  cheekL: [FACE.side - 0.004, FACE.mid - 0.045, FACE.front - 0.05] as Vec3,
  jawR: [-FACE.side + 0.012, FACE.chin + 0.03, FACE.front - 0.08] as Vec3,
  jawL: [FACE.side - 0.012, FACE.chin + 0.03, FACE.front - 0.08] as Vec3,
  chin: [0, FACE.chin + 0.01, FACE.front - 0.012] as Vec3,
  lip: [0, MOUTH[1] - 0.004, FACE.front + 0.004] as Vec3,
  faceR: [-0.06, FACE.mid - 0.03, FACE.front + 0.004] as Vec3,
  faceL: [0.06, FACE.mid - 0.03, FACE.front + 0.004] as Vec3,
  brow: [0, FACE.mid + 0.07, FACE.front + 0.004] as Vec3,
  nose: [0, FACE.mid + 0.0, FACE.front + 0.012] as Vec3,
  crown: [0, FACE.top + 0.03, H.z + 0.02] as Vec3,
  temple: [-FACE.side - 0.016, FACE.mid + 0.07, H.z + 0.02] as Vec3,
  neckR: [-0.06, FACE.chin - 0.06, H.z - 0.01] as Vec3,
  neckL: [0.06, FACE.chin - 0.06, H.z - 0.01] as Vec3,
};

export function headAt(f: Frame, local: Vec3, lean: Lean = {}): Vec3 {
  return faceAt(f, "mouth", lean, sub3(local, MOUTH));
}

export type Aim = { at: Vec3; axis: Vec3; up: Vec3 };

export function onFace(f: Frame, g: Grip, aim: Aim, lean: Lean = {}): Hold {
  return toFace(f, g, { point: "mouth", axis: aim.axis, up: aim.up, shift: sub3(aim.at, MOUTH) }, lean);
}

export function carry(g: Grip, palm: Vec3, heading: number, rot: Vec3): Hold {
  return inHand(g, palm, heading, rot);
}

export function toward(a: Hold, b: Hold, k: number, lift = 0): Hold {
  if (k <= 0) return a;
  if (k >= 1) return b;
  return mixHold(a, b, smooth(k), mid3(a.grip, b.grip, k, lift));
}

export function held(kind: string, side: "L" | "R" | null, f: Frame, h: Hold, opacity = 1): Held {
  return { kind, hand: side, at: h.at, rot: bodyRot(h, f.heading), opacity };
}

export function setOn(kind: string, f: Frame, at: Vec3, yaw: number, opacity = 1): Held {
  return { kind, hand: null, at, rot: [0, yaw - f.heading, 0], opacity };
}

export function named(live: Live, name: string): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  live.root.traverse((o) => {
    if (o.name === name) out.push(o);
  });
  return out;
}

export function lerp3(a: Vec3, b: Vec3, k: number): Vec3 {
  const q = clamp01(k);
  return [a[0] + (b[0] - a[0]) * q, a[1] + (b[1] - a[1]) * q, a[2] + (b[2] - a[2]) * q];
}

export function raised(p: Vec3, low: number, high: number): number {
  return smooth(clamp01((p[1] - low) / Math.max(1e-6, high - low)));
}
