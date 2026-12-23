import * as THREE from "three";
import type { Pose, Vec3 } from "../../../character/pose";
import { fxMat } from "../../../fx/glow";
import { forwardOf, rightOf } from "../../../layout";
import type { Frame } from "../../frame";
import { atStand, spotOf, standing, stepBetween } from "../kit";
import type { Ctx, Info, Phase, Spot } from "../types";

export function workAt(s: Spot, gap: number, t: number, side = 0, base?: Pose): Frame {
  const f = forwardOf(s.poseLook);
  const r = rightOf(s.poseLook);
  return standing(s.pose.x + f.x * gap + r.x * side, s.pose.y + f.y * gap + r.y * side, s.poseLook, t, base);
}

export type Loop = (ctx: Ctx, f: Frame, t: number, info: Info) => Frame;

export function approach(ctx: Ctx, phase: Phase, t: number, info: Info, spans: { enter: number; exit: number }, gap: number, loop: Loop, side = 0): Frame {
  const s = spotOf(ctx);
  if (phase === "loop") return loop(ctx, workAt(s, gap, t, side), t, info);
  if (phase === "enter") return stepBetween(atStand(s, t), loop(ctx, workAt(s, gap, 0, side), 0, info), spans.enter > 0 ? t / spans.enter : 1);
  return stepBetween(workAt(s, gap, t, side), atStand(s, t), spans.exit > 0 ? t / spans.exit : 1);
}

export function mid(a: Vec3, b: Vec3): Vec3 {
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
}

export function cyc(t: number, period: number): number {
  return ((t % period) + period) % period;
}

export function hash01(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

export type Seg = [number, number, number, number] | [number, number, number, number, number];

export function travel(segs: Seg[]): Seg[] {
  const out: Seg[] = [];
  for (const s of segs) {
    const prev = out[out.length - 1];
    if (prev && Math.hypot(prev[2] - s[0], prev[3] - s[1]) > 1e-4) out.push([prev[2], prev[3], s[0], s[1], 1]);
    out.push(s);
  }
  return out;
}

export function penUp(segs: Seg[], k: number): number {
  const total = pathLength(segs);
  let d = Math.min(Math.max(k, 0), 1) * total;
  for (const g of segs) {
    const len = Math.hypot(g[2] - g[0], g[3] - g[1]);
    if (d <= len) return g[4] === 1 ? Math.sin(Math.PI * (len > 0 ? d / len : 0)) : 0;
    d -= len;
  }
  return 0;
}

export function pathLength(segs: Seg[]): number {
  return segs.reduce((a, g) => a + Math.hypot(g[2] - g[0], g[3] - g[1]), 0);
}

export function along(segs: Seg[], k: number): [number, number] {
  const total = pathLength(segs);
  let d = Math.min(Math.max(k, 0), 1) * total;
  for (const [x0, y0, x1, y1] of segs) {
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (d <= len) {
      const f = len > 0 ? d / len : 0;
      return [x0 + (x1 - x0) * f, y0 + (y1 - y0) * f];
    }
    d -= len;
  }
  const last = segs[segs.length - 1];
  return [last[2], last[3]];
}

export type Ink = { group: THREE.Group; show(k: number, opacity?: number): void; mat: THREE.MeshStandardMaterial };

const unit = new THREE.BoxGeometry(1, 1, 1);

export function ink(segs: Seg[], color: string, thick: number, depth = 0.002, glow = 0.15): Ink {
  const group = new THREE.Group();
  group.name = "fx.ink";
  const mat = fxMat(color, glow, 0.999);
  const total = pathLength(segs);
  const meshes = segs.map(([x0, y0, x1, y1, pen]) => {
    const m = new THREE.Mesh(unit, mat);
    m.name = "fx.ink.stroke";
    m.castShadow = false;
    m.rotation.z = Math.atan2(y1 - y0, x1 - x0);
    group.add(m);
    return { m, x0, y0, x1, y1, len: Math.hypot(x1 - x0, y1 - y0), hidden: pen === 1 };
  });
  return {
    group,
    mat,
    show(k, opacity = 1) {
      let d = Math.min(Math.max(k, 0), 1) * total;
      for (const s of meshes) {
        const part = Math.min(Math.max(d / Math.max(s.len, 1e-6), 0), 1);
        d -= s.len;
        s.m.visible = !s.hidden && part > 0.001 && opacity > 0.01;
        const l = s.len * part;
        const a = Math.atan2(s.y1 - s.y0, s.x1 - s.x0);
        s.m.scale.set(l + thick, thick, depth);
        s.m.position.set(s.x0 + Math.cos(a) * l * 0.5, s.y0 + Math.sin(a) * l * 0.5, 0);
      }
      mat.opacity = opacity;
      mat.transparent = opacity < 0.999;
    },
  };
}

export function rect(x: number, y: number, w: number, h: number): Seg[] {
  return [
    [x - w / 2, y + h / 2, x + w / 2, y + h / 2],
    [x + w / 2, y + h / 2, x + w / 2, y - h / 2],
    [x + w / 2, y - h / 2, x - w / 2, y - h / 2],
    [x - w / 2, y - h / 2, x - w / 2, y + h / 2],
  ];
}

export function arrow(x0: number, y0: number, x1: number, y1: number, head = 0.04): Seg[] {
  const a = Math.atan2(y1 - y0, x1 - x0);
  return [
    [x0, y0, x1, y1],
    [x1, y1, x1 - Math.cos(a - 0.5) * head, y1 - Math.sin(a - 0.5) * head],
    [x1 - Math.cos(a - 0.5) * head, y1 - Math.sin(a - 0.5) * head, x1, y1],
    [x1, y1, x1 - Math.cos(a + 0.5) * head, y1 - Math.sin(a + 0.5) * head],
  ];
}

export function scribble(x: number, y: number, w: number, n: number, seed: number): Seg[] {
  const out: Seg[] = [];
  let cx = x;
  for (let i = 0; i < n; i++) {
    const len = w * (0.12 + 0.12 * hash01(seed + i));
    const up = (hash01(seed * 3 + i) - 0.5) * 0.012;
    out.push([cx, y + up, cx + len, y - up]);
    cx += len + w * 0.03;
  }
  return out;
}
