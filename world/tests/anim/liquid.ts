import * as THREE from "three";
import { FLUSH } from "../../src/items/kit";

export const LIQUID = {
  gap: FLUSH / 2,
  reach: 0.6,
  lift: 1e-4,
  fps: 30,
  turns: [0, 2e-3, -2e-3],
  nudges: [[0, 0], [2e-4, 1e-4], [-1e-4, -2e-4]] as [number, number][],
};

export const LIQUID_PART = /^prop\.fill(\.layer)?$/;

export const INSIDE_PART = /^prop\.(ice|top|garnish|straw|stream|tip)$/;

export const WALL_PART = /^prop\.(vessel|body|meal\.(bowl|pot|pan|plate|basket))$/;

export type Tris = Float32Array;

const A = new THREE.Vector3();
const B = new THREE.Vector3();
const C = new THREE.Vector3();
const HIT = new THREE.Vector3();

function geometryPoints(mesh: THREE.Mesh): THREE.Vector3[] {
  const g = mesh.geometry;
  const pos = g.getAttribute("position");
  const out: THREE.Vector3[] = [];
  const index = g.index;
  const n = index ? index.count : pos.count;
  for (let i = 0; i < n; i++) out.push(new THREE.Vector3().fromBufferAttribute(pos, index ? index.getX(i) : i));
  return out;
}

export function trianglesOf(meshes: THREE.Mesh[], frame: THREE.Matrix4): Tris {
  const inv = frame.clone().invert();
  const all: number[] = [];
  for (const m of meshes) {
    m.updateWorldMatrix(true, false);
    const to = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld);
    for (const p of geometryPoints(m)) {
      p.applyMatrix4(to);
      all.push(p.x, p.y, p.z);
    }
  }
  return new Float32Array(all);
}

export function pointsOf(mesh: THREE.Mesh, frame: THREE.Matrix4): THREE.Vector3[] {
  mesh.updateWorldMatrix(true, false);
  const to = new THREE.Matrix4().multiplyMatrices(frame.clone().invert(), mesh.matrixWorld);
  const pos = mesh.geometry.getAttribute("position");
  const seen = new Set<string>();
  const out: THREE.Vector3[] = [];
  for (let i = 0; i < pos.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(to);
    const key = `${v.x.toFixed(5)},${v.y.toFixed(5)},${v.z.toFixed(5)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(v);
  }
  return out;
}

export function axisOf(mesh: THREE.Mesh, frame: THREE.Matrix4): { at: THREE.Vector3; up: THREE.Vector3 } {
  mesh.updateWorldMatrix(true, false);
  const to = new THREE.Matrix4().multiplyMatrices(frame.clone().invert(), mesh.matrixWorld);
  const at = new THREE.Vector3().applyMatrix4(to);
  const up = new THREE.Vector3(0, 1, 0).transformDirection(to);
  return { at, up };
}

function hits(ray: THREE.Ray, tris: Tris, max: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < tris.length; i += 9) {
    A.set(tris[i], tris[i + 1], tris[i + 2]);
    B.set(tris[i + 3], tris[i + 4], tris[i + 5]);
    C.set(tris[i + 6], tris[i + 7], tris[i + 8]);
    if (!ray.intersectTriangle(A, B, C, false, HIT)) continue;
    const d = HIT.distanceTo(ray.origin);
    if (d <= max) out.push(d);
  }
  return out;
}

export type Leak = { what: "wall" | "buried" | "touch" | "floor"; at: THREE.Vector3; by: number };

/**
 * Every vertex of the liquid must have container wall around it and floor under it, all in the container's own
 * frame (the wall is the container's named vessel meshes when it has them, so food floating in a soup is not taken
 * for the bowl; the floor is any of its solid parts, such as a wine glass's stem top under the bowl's opening):
 * frame: a ray from the liquid's centre line out through the vertex has to meet the container at least `gap`
 * beyond the vertex (so the liquid is inside the wall, below the rim, and not coplanar with it) after crossing an even
 * number of the container's surfaces on the way (an odd count means the vertex is buried in a thick wall), and a ray straight
 * down the centre line from the vertex has to meet the container (so the liquid rests on a floor rather than at the
 * foot, the stem or outside).
 */
export function leaks(points: THREE.Vector3[], axis: { at: THREE.Vector3; up: THREE.Vector3 }, tris: Tris, floors: Tris = tris, gap = LIQUID.gap): Leak[] {
  const out: Leak[] = [];
  const up = axis.up.clone().normalize();
  const side = new THREE.Vector3(1, 0, 0).cross(up);
  if (side.lengthSq() < 1e-6) side.set(0, 0, 1).cross(up);
  side.normalize();
  const side2 = up.clone().cross(side);
  for (const v of points) {
    const along = v.clone().sub(axis.at).dot(up);
    const centre = axis.at.clone().addScaledVector(up, along);
    const radial = v.clone().sub(centre);
    const r = radial.length();
    if (r > 1e-5) {
      const dir = radial.divideScalar(r);
      let best = Infinity;
      let buried = false;
      for (const turn of LIQUID.turns) {
        const all = hits(new THREE.Ray(centre, dir.clone().applyAxisAngle(up, turn)), tris, r + LIQUID.reach);
        const beyond = all.filter((d) => d > r - 1e-4);
        const crossed = all.length - beyond.length;
        if (!beyond.length) continue;
        if (crossed % 2) buried = true;
        else best = Math.min(best, Math.min(...beyond));
      }
      if (best === Infinity) out.push({ what: buried ? "buried" : "wall", at: v, by: r });
      else if (best < r + gap) out.push({ what: "touch", at: v, by: best - r });
    }
    const floor = LIQUID.nudges.some(([a, b]) => hits(new THREE.Ray(v.clone().addScaledVector(up, LIQUID.lift).addScaledVector(side, a).addScaledVector(side2, b), up.clone().negate()), floors, LIQUID.reach).length > 0);
    if (!floor) out.push({ what: "floor", at: v, by: 0 });
  }
  return out;
}

export function meshesOf(root: THREE.Object3D, keep: (m: THREE.Mesh) => boolean): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && keep(m)) out.push(m);
  });
  return out;
}

export function leakText(l: Leak[]): string {
  const worst = (w: Leak["what"]) => l.filter((x) => x.what === w);
  const parts: string[] = [];
  const wall = worst("wall");
  if (wall.length) parts.push(`${wall.length} points with no wall around them (highest y ${Math.max(...wall.map((x) => x.at.y)).toFixed(3)})`);
  const buried = worst("buried");
  if (buried.length) parts.push(`${buried.length} points buried in the wall (highest y ${Math.max(...buried.map((x) => x.at.y)).toFixed(3)})`);
  const touch = worst("touch");
  if (touch.length) parts.push(`${touch.length} points within ${LIQUID.gap} m of the wall (closest ${Math.min(...touch.map((x) => x.by)).toFixed(4)} m)`);
  const floor = worst("floor");
  if (floor.length) parts.push(`${floor.length} points with no floor under them (lowest y ${Math.min(...floor.map((x) => x.at.y)).toFixed(3)})`);
  return parts.join("; ");
}
