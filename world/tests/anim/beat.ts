import * as THREE from "three";
import type { ActorFrame } from "../../src/anim/actor";
import { palmWorld, heldLayer, type HeldLayer } from "../../src/fx/held";
import { buildLive } from "../../src/fx/live";
import type { Live } from "../../src/anim/kits/types";
import type { BodyType } from "../../src/character/outfit";
import { move } from "../../src/anim/kits";
import { spot } from "../../src/anim/spots";
import { itemsFor, runFor } from "./harness";

export type Snap = { af: ActorFrame; live: Live | null; held: HeldLayer; t: number };

const lives = new Map<string, Live>();

function liveFor(item: string): Live {
  let l = lives.get(item);
  if (!l) {
    l = buildLive(spot(item).place);
    lives.set(item, l);
  }
  return l;
}

export function snap(id: string, t: number, opts: { body?: BodyType; stop?: number | null; cut?: boolean; item?: string } = {}): Snap {
  const m = move(id);
  const item = opts.item ?? itemsFor(m)[0];
  const run = runFor(m, item, { body: opts.body, stop: opts.stop, cut: opts.cut });
  const af = run.actor.at(t);
  const live = item ? liveFor(item) : null;
  if (live) {
    const s = af.items.find((x) => x.id === live.id);
    if (s) live.update(s);
    live.root.updateMatrixWorld(true);
  }
  const held = heldLayer();
  held.update(af);
  held.group.updateMatrixWorld(true);
  return { af, live, held, t };
}

export function loopAt(id: string, k: number, cycle = 0): number {
  const m = move(id);
  return m.enter + m.loop * (cycle + k);
}

function seen(o: THREE.Object3D): boolean {
  for (let q: THREE.Object3D | null = o; q; q = q.parent) {
    if (!q.visible) return false;
    if (q.scale.x * q.scale.y * q.scale.z < 1e-6) return false;
  }
  return true;
}

function meshes(o: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  o.traverse((c) => {
    if ((c as THREE.Mesh).isMesh && seen(c)) out.push(c as THREE.Mesh);
  });
  return out;
}

function mats(m: THREE.Mesh): THREE.Material[] {
  return Array.isArray(m.material) ? m.material : [m.material];
}

export function visible(o: THREE.Object3D | null | undefined, min = 0.3): boolean {
  if (!o) return false;
  return meshes(o).some((m) => mats(m).some((x) => (x as THREE.Material & { opacity?: number }).opacity === undefined || (x.transparent ? x.opacity : 1) >= min));
}

export function glow(o: THREE.Object3D | null | undefined): number {
  if (!o) return 0;
  let best = 0;
  for (const m of meshes(o))
    for (const x of mats(m)) {
      const s = x as THREE.MeshStandardMaterial & { opacity: number };
      const k = s.transparent ? s.opacity : 1;
      if (s.emissive) best = Math.max(best, s.emissiveIntensity * Math.max(s.emissive.r, s.emissive.g, s.emissive.b) * k);
      else if ((x as THREE.MeshBasicMaterial).color && s.transparent) best = Math.max(best, k);
    }
  return best;
}

export function colorOf(o: THREE.Object3D | null | undefined): THREE.Color | null {
  if (!o) return null;
  for (const m of meshes(o))
    for (const x of mats(m)) {
      const s = x as THREE.MeshStandardMaterial;
      if (s.emissive && s.emissiveIntensity > 0.05 && s.emissive.getHex() !== 0) return s.emissive.clone();
      if (s.color) return s.color.clone();
    }
  return null;
}

export function near(a: THREE.Color | null, hex: number, tol = 0.12): boolean {
  if (!a) return false;
  const b = new THREE.Color(hex);
  return Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b) < tol * 3;
}

export function part(s: Snap, name: string): THREE.Object3D | null {
  return s.live?.part(name) ?? null;
}

export function parts(s: Snap, prefix: string): THREE.Object3D[] {
  return s.live?.parts(prefix) ?? [];
}

export const HELD_REACH = 0.09;

export function holding(s: Snap, kind: string, side?: "L" | "R", reach = HELD_REACH): boolean {
  const h = s.held.shown().find((x) => x.kind === kind && x.opacity > 0.5);
  if (!h) return false;
  if (!side) return true;
  return palmWorld(s.af, side).distanceTo(h.position) < reach;
}

export function marked(s: Snap, kind: string): boolean {
  return s.af.marks.some((m) => m.kind === kind && m.k > 0.5);
}
