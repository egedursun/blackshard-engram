import * as THREE from "three";
import { ISO, SCREEN_RIGHT } from "./camera";
import type { Piece } from "./instancer";
import { worldJoint, type Solved } from "../anim/frame";
import { geoBox } from "./geometry";

export const BODY_HEIGHTS = [0.3, 0.9, 1.5];
export const BODY_SIDE = 0.2;
export const OCCLUDE_MARGIN = 0.02;
export const OCCLUDE_REACH = 12;

export function nonSolid(name: string): boolean {
  return name.startsWith("glow.") || name.startsWith("fx.") || name.startsWith("rug");
}

export function solidBox(root: THREE.Object3D): THREE.Box3 {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert();
  const out = new THREE.Box3();
  const tmp = new THREE.Box3();
  const mi = new THREE.Matrix4();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || nonSolid(mesh.name) || (mesh.material as THREE.Material & { isShaderMaterial?: boolean }).isShaderMaterial) return;
    for (let p: THREE.Object3D | null = mesh; p && p !== root; p = p.parent) if (!p.visible) return;
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const rel = inv.clone().multiply(mesh.matrixWorld);
    const inst = mesh as THREE.InstancedMesh;
    if (inst.isInstancedMesh) {
      for (let i = 0; i < inst.count; i++) {
        inst.getMatrixAt(i, mi);
        out.union(tmp.copy(geoBox(mesh.geometry)).applyMatrix4(rel.clone().multiply(mi)));
      }
    } else out.union(tmp.copy(geoBox(mesh.geometry)).applyMatrix4(rel));
  });
  return out;
}

export function ownerBounds(pieces: Piece[], proto: (key: string) => THREE.Object3D): Map<string, THREE.Box3> {
  const local = new Map<string, THREE.Box3>();
  const out = new Map<string, THREE.Box3>();
  for (const p of pieces) {
    let b = local.get(p.key);
    if (!b) {
      b = solidBox(proto(p.key));
      local.set(p.key, b);
    }
    if (b.isEmpty()) continue;
    const w = b.clone().applyMatrix4(p.matrix);
    const prev = out.get(p.owner);
    out.set(p.owner, prev ? prev.union(w) : w);
  }
  return out;
}

export function occluders(bounds: Map<string, THREE.Box3>, x: number, z: number): string[] {
  const rays: THREE.Ray[] = [];
  for (const h of BODY_HEIGHTS)
    for (const s of [-BODY_SIDE, 0, BODY_SIDE]) rays.push(new THREE.Ray(new THREE.Vector3(x, h, z).addScaledVector(SCREEN_RIGHT, s), ISO));
  const hits: string[] = [];
  const grown = new THREE.Box3();
  for (const [id, b] of bounds) {
    const cx = (b.min.x + b.max.x) / 2;
    const cz = (b.min.z + b.max.z) / 2;
    if (Math.abs(cx - x) > OCCLUDE_REACH || Math.abs(cz - z) > OCCLUDE_REACH) continue;
    grown.copy(b).expandByScalar(OCCLUDE_MARGIN);
    if (rays.some((r) => !grown.containsPoint(r.origin) && r.intersectsBox(grown))) hits.push(id);
  }
  return hits;
}

export const GHOSTING = {
  enter: 0.12,
  exit: 0.02,
  hold: 0.45,
  minPart: 0.03,
  seatShrink: 0.08,
  reach: 9,
};

// floor: the parts standing near the floor, which is where an actor can be inside the piece (seated in it, lying on it);
// a crown or canopy overhead does not hold anyone.
// A part starting below this height stands on the floor.
export const HOLD_BELOW = 0.5;

// parts: each solid part's box in the world's axes; solids, when known, the same parts as they really stand: the part's
// own box and the inverse of its placement, so a turned part (a palm frond, a leaning trunk, a crown's tilted block) is
// measured by itself, not by the much larger axis-aligned box around it.
export type Solid = { box: THREE.Box3; inv: THREE.Matrix4 };
export type OwnerParts = { box: THREE.Box3; parts: THREE.Box3[]; floor?: THREE.Box3; solids?: Solid[] };

export function partBoxes(root: THREE.Object3D): THREE.Box3[] {
  return partSolids(root).map((p) => p.aabb);
}

// Each solid part of a piece: its box in the piece's axes (aabb), and its own box and placement in the piece (local, at).
export function partSolids(root: THREE.Object3D): { aabb: THREE.Box3; local: THREE.Box3; at: THREE.Matrix4 }[] {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert();
  const out: { aabb: THREE.Box3; local: THREE.Box3; at: THREE.Matrix4 }[] = [];
  const mi = new THREE.Matrix4();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || nonSolid(mesh.name) || Array.isArray(mesh.material)) return;
    const m = mesh.material as THREE.Material & { isShaderMaterial?: boolean };
    if (m.isShaderMaterial || m.transparent || m.opacity < 1) return;
    for (let p: THREE.Object3D | null = mesh; p && p !== root; p = p.parent) if (!p.visible) return;
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const rel = inv.clone().multiply(mesh.matrixWorld);
    const add = (mat: THREE.Matrix4) => {
      const b = geoBox(mesh.geometry).clone().applyMatrix4(mat);
      const s = b.getSize(new THREE.Vector3());
      if (Math.max(s.x, s.y, s.z) >= GHOSTING.minPart) out.push({ aabb: b, local: geoBox(mesh.geometry).clone(), at: mat.clone() });
    };
    const inst = mesh as THREE.InstancedMesh;
    if (inst.isInstancedMesh) {
      for (let i = 0; i < inst.count; i++) {
        inst.getMatrixAt(i, mi);
        add(rel.clone().multiply(mi));
      }
    } else add(rel);
  });
  return out;
}

export function ownerParts(pieces: Piece[], proto: (key: string) => THREE.Object3D): Map<string, OwnerParts> {
  const local = new Map<string, ReturnType<typeof partSolids>>();
  const out = new Map<string, OwnerParts>();
  for (const p of pieces) {
    let list = local.get(p.key);
    if (!list) {
      list = partSolids(proto(p.key));
      local.set(p.key, list);
    }
    if (!list.length) continue;
    const entry = out.get(p.owner) ?? { box: new THREE.Box3(), parts: [], floor: new THREE.Box3(), solids: [] };
    for (const { aabb, local: own, at } of list) {
      const w = aabb.clone().applyMatrix4(p.matrix);
      entry.parts.push(w);
      entry.solids!.push({ box: own, inv: p.matrix.clone().multiply(at).invert() });
      entry.box.union(w);
      if (w.min.y < HOLD_BELOW) entry.floor!.union(w);
    }
    out.set(p.owner, entry);
  }
  return out;
}

export function bodyPoints(x: number, z: number, top = 1.7): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (const h of [0.12, 0.45, 0.85, 1.2, top - 0.15]) for (const s of [-0.16, 0, 0.16]) out.push(new THREE.Vector3(x, h, z).addScaledVector(SCREEN_RIGHT, s));
  return out;
}

export const BODY_JOINTS = ["head", "neck", "chest", "spine", "hips", "hand.L", "hand.R", "forearm.L", "forearm.R", "shin.L", "shin.R", "foot.L", "foot.R"] as const;

export function framePoints(f: Solved): THREE.Vector3[] {
  const out = BODY_JOINTS.map((n) => worldJoint(f, n));
  out.push(worldJoint(f, "head", [0, 0.2, 0]));
  return out;
}

// The share of body points whose ray to the camera meets one of the piece's solid parts: the part as it really stands
// when its placement is known (a cheap axis-aligned reject first), else its axis-aligned box.
const own = new THREE.Ray();
export function coverage(parts: OwnerParts, points: THREE.Vector3[]): number {
  if (!points.length) return 0;
  const ray = new THREE.Ray(new THREE.Vector3(), ISO);
  let hit = 0;
  for (const p of points) {
    ray.origin.copy(p);
    if (!parts.box.containsPoint(p) && !ray.intersectsBox(parts.box)) continue;
    for (let i = 0; i < parts.parts.length; i++) {
      const b = parts.parts[i];
      if (b.containsPoint(p)) continue;
      if (!ray.intersectsBox(b)) continue;
      const s = parts.solids?.[i];
      if (s) {
        own.copy(ray).applyMatrix4(s.inv);
        if (s.box.containsPoint(own.origin) || !own.intersectsBox(s.box)) continue;
      }
      hit++;
      break;
    }
  }
  return hit / points.length;
}

export function holds(parts: OwnerParts, x: number, z: number): boolean {
  const b = parts.floor && !parts.floor.isEmpty() ? parts.floor : parts.box;
  const k = GHOSTING.seatShrink;
  return x > b.min.x + k && x < b.max.x - k && z > b.min.z + k && z < b.max.z - k;
}

export function keepOf(lives: Iterable<{ owners: readonly string[] }>, frame: { items: readonly { id: string }[] } | null = null): Set<string> {
  const out = new Set<string>();
  for (const l of lives) for (const o of l.owners) out.add(o);
  if (frame) for (const i of frame.items) out.add(i.id);
  return out;
}

export class Ghosting {
  private readonly since = new Map<string, number>();
  readonly shown = new Set<string>();

  constructor(
    private readonly index: Map<string, OwnerParts>,
    private readonly rules: typeof GHOSTING = GHOSTING,
    private readonly measure: (id: string, parts: OwnerParts, points: THREE.Vector3[]) => number = (_id, parts, points) => coverage(parts, points),
  ) {}

  update(points: THREE.Vector3[], at: { x: number; z: number }, time: number, keep: Set<string>): Set<string> {
    const scores = new Map<string, number>();
    for (const [id, parts] of this.index) {
      if (keep.has(id)) continue;
      const c = parts.box.getCenter(new THREE.Vector3());
      if (Math.abs(c.x - at.x) > this.rules.reach || Math.abs(c.z - at.z) > this.rules.reach) continue;
      if (holds(parts, at.x, at.z)) continue;
      const k = this.measure(id, parts, points);
      if (k > 0) scores.set(id, k);
    }
    for (const id of [...this.shown]) {
      const k = keep.has(id) ? 0 : scores.get(id) ?? 0;
      if (k > this.rules.exit) this.since.set(id, time);
      else if (keep.has(id) || time - (this.since.get(id) ?? -Infinity) > this.rules.hold || time < (this.since.get(id) ?? 0)) {
        this.shown.delete(id);
        this.since.delete(id);
      }
    }
    for (const [id, k] of scores)
      if (!this.shown.has(id) && k >= this.rules.enter) {
        this.shown.add(id);
        this.since.set(id, time);
      }
    return this.shown;
  }
}
