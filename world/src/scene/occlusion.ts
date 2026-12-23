import * as THREE from "three";
import { ISO, SCREEN_RIGHT } from "./camera";
import type { Piece } from "./instancer";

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
        out.union(tmp.copy(mesh.geometry.boundingBox!).applyMatrix4(rel.clone().multiply(mi)));
      }
    } else out.union(tmp.copy(mesh.geometry.boundingBox!).applyMatrix4(rel));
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
