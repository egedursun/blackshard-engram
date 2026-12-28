import * as THREE from "three";
import { ISO, SCREEN_RIGHT, SCREEN_UP } from "../src/scene/camera";
import type { Piece } from "../src/scene/neglect";
import { house } from "../src/house";
import { CUT_WALL_HEIGHT, FULL_WALL_HEIGHT } from "../src/layout";
import { builtAll } from "./models";

export const SIGHT = { solid: 0.5, lift: 1e-4, far: 60, pull: 0.3 };

type Blocker = { id: string; mesh: THREE.Mesh; box: THREE.Box3 };

let blockers: Blocker[] | null = null;

function opaque(m: THREE.Material | THREE.Material[]): boolean {
  const list = Array.isArray(m) ? m : [m];
  return list.some((x) => x.visible && x.colorWrite !== false && !(x.transparent && x.opacity < SIGHT.solid));
}

function shown(o: THREE.Object3D): boolean {
  for (let q: THREE.Object3D | null = o; q; q = q.parent) if (!q.visible) return false;
  return true;
}

export function itemBlockers(): Blocker[] {
  if (blockers) return blockers;
  const out: Blocker[] = [];
  for (const b of builtAll())
    for (const root of [b.root, ...b.extras]) {
      root.updateMatrixWorld(true);
      root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh || !shown(mesh) || !opaque(mesh.material) || mesh.name.startsWith("fx.")) return;
        const box = new THREE.Box3().setFromObject(mesh, true);
        if (box.isEmpty()) return;
        out.push({ id: b.p.id, mesh, box });
      });
    }
  const unit = new THREE.BoxGeometry(1, 1, 1);
  const wall = new THREE.MeshBasicMaterial();
  for (const w of house.walls) {
    const h = w.height === "full" ? FULL_WALL_HEIGHT : CUT_WALL_HEIGHT;
    const mesh = new THREE.Mesh(unit, wall);
    mesh.position.set((w.box[0] + w.box[2]) / 2, h / 2, (w.box[1] + w.box[3]) / 2);
    mesh.scale.set(w.box[2] - w.box[0], h, w.box[3] - w.box[1]);
    mesh.updateMatrixWorld(true);
    out.push({ id: `wall@${w.box.map((v) => v.toFixed(1)).join(",")}`, mesh, box: new THREE.Box3().setFromObject(mesh) });
  }
  blockers = out;
  return out;
}

export function blockerOf(from: THREE.Vector3, skip: (id: string) => boolean = () => false, hidden: (mesh: string) => boolean = () => false): string | null {
  const ray = new THREE.Ray(from.clone().addScaledVector(ISO, SIGHT.lift), ISO);
  const caster = new THREE.Raycaster(ray.origin, ISO, 0, SIGHT.far);
  const hit = new THREE.Vector3();
  for (const b of itemBlockers()) {
    if (skip(b.id) || hidden(b.mesh.name) || !ray.intersectBox(b.box, hit)) continue;
    if (caster.intersectObject(b.mesh, false).length) return b.id;
  }
  return null;
}

export function worldPoints(p: Piece): THREE.Vector3[] {
  const pos = p.geo.getAttribute("position");
  const out: THREE.Vector3[] = [];
  for (let i = 0; i < pos.count; i++) out.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(p.m));
  return out;
}

function hull(pts: [number, number][]): [number, number][] {
  const s = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const p of s) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: [number, number][] = [];
  for (const p of s.reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

export function screenArea(p: Piece): number {
  const h = hull(worldPoints(p).map((v) => [v.dot(SCREEN_RIGHT), v.dot(SCREEN_UP)]));
  let a = 0;
  for (let i = 0; i < h.length; i++) {
    const [x0, y0] = h[i];
    const [x1, y1] = h[(i + 1) % h.length];
    a += x0 * y1 - x1 * y0;
  }
  return Math.abs(a) / 2;
}

export function samples(p: Piece): THREE.Vector3[] {
  const pts = worldPoints(p);
  const mid = new THREE.Box3().setFromPoints(pts).getCenter(new THREE.Vector3());
  const seen = new Set<string>();
  const out: THREE.Vector3[] = [new THREE.Vector3(mid.x, Math.max(...pts.map((q) => q.y)), mid.z)];
  for (const q of pts) {
    if (q.y < mid.y - 1e-6) continue;
    const s = new THREE.Vector3(q.x + (mid.x - q.x) * SIGHT.pull, q.y, q.z + (mid.z - q.z) * SIGHT.pull);
    const k = `${s.x.toFixed(4)},${s.y.toFixed(4)},${s.z.toFixed(4)}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(s);
  }
  return out;
}

export type Sight = { area: number; seen: number; blockers: Map<string, number> };

export function sightOf(pieces: Piece[]): Sight {
  let area = 0;
  let seen = 0;
  const by = new Map<string, number>();
  for (const p of pieces) {
    const a = screenArea(p);
    const pts = samples(p);
    let open = 0;
    for (const s of pts) {
      const who = blockerOf(s);
      if (who) by.set(who, (by.get(who) ?? 0) + a / pts.length);
      else open++;
    }
    area += a;
    seen += (a * open) / pts.length;
  }
  return { area, seen, blockers: by };
}

export function drop(at: THREE.Vector3): number | null {
  const down = new THREE.Vector3(0, -1, 0);
  const ray = new THREE.Ray(at.clone().addScaledVector(down, -SIGHT.lift), down);
  const caster = new THREE.Raycaster(ray.origin, down, 0, SIGHT.far);
  const hit = new THREE.Vector3();
  let best: number | null = null;
  for (const b of itemBlockers()) {
    if (!ray.intersectBox(b.box, hit)) continue;
    const first = caster.intersectObject(b.mesh, false)[0];
    if (first && (best === null || first.distance < best)) best = first.distance;
  }
  return best === null ? null : best - SIGHT.lift;
}
