import * as THREE from "three";
import { ISO } from "../../src/scene/camera";
import { INSIDE_PART, LIQUID_PART, meshesOf } from "./liquid";

// The open-mouth rule shared by the vessel gates (tests/anim/vessels.test.ts): a ray cast straight down a vessel's
// axis at the middle of its mouth must meet the drink first (its liquid, foam, ice or garnish) when the vessel holds
// one, and its floor when it is empty: never a rim, a lid or the body. A see-through piece (a clear lid, a glass
// wall) lets the ray through, but a lid over the drink must be truly clear: at most LID_OPACITY opaque, drawn after
// the drink (a higher render order), so the drink and its level show through it.

export const MOUTH = {
  // A piece this clear or clearer is see-through: the ray goes on through it.
  clear: 0.5,
  // A clear lid over a drink is at most this opaque.
  lid: 0.35,
  // An empty vessel's first hit is no higher than this over where the drink's surface stood.
  flush: 0.001,
  // The ray starts this far above the vessel's highest point.
  above: 0.1,
};

export type Hit = { mesh: THREE.Mesh; d: number; point: THREE.Vector3 };

const A = new THREE.Vector3();
const B = new THREE.Vector3();
const C = new THREE.Vector3();
const P = new THREE.Vector3();

// Every crossing of the ray with the meshes (both faces of every triangle), nearest first, in the frame `frame`.
export function hitsAlong(meshes: THREE.Mesh[], frame: THREE.Matrix4, ray: THREE.Ray): Hit[] {
  const inv = frame.clone().invert();
  const out: Hit[] = [];
  for (const m of meshes) {
    m.updateWorldMatrix(true, false);
    const to = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld);
    const g = m.geometry;
    const pos = g.getAttribute("position");
    const index = g.index;
    const n = index ? index.count : pos.count;
    for (let i = 0; i < n; i += 3) {
      const at = (k: number, v: THREE.Vector3) => v.fromBufferAttribute(pos, index ? index.getX(i + k) : i + k).applyMatrix4(to);
      at(0, A);
      at(1, B);
      at(2, C);
      if (!ray.intersectTriangle(A, B, C, false, P)) continue;
      out.push({ mesh: m, d: P.distanceTo(ray.origin), point: P.clone() });
    }
  }
  return out.sort((a, b) => a.d - b.d);
}

export function clearPart(m: THREE.Mesh): boolean {
  const mat = m.material as THREE.Material;
  return !Array.isArray(mat) && mat.transparent && mat.opacity <= MOUTH.clear;
}

export function isDrink(m: THREE.Mesh): boolean {
  return LIQUID_PART.test(m.name) || INSIDE_PART.test(m.name);
}

export function boxOf(meshes: THREE.Mesh[], frame: THREE.Matrix4): THREE.Box3 {
  const inv = frame.clone().invert();
  const box = new THREE.Box3();
  for (const m of meshes) {
    m.updateWorldMatrix(true, false);
    const to = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld);
    const pos = m.geometry.getAttribute("position");
    for (let i = 0; i < pos.count; i++) box.expandByPoint(P.fromBufferAttribute(pos, i).applyMatrix4(to));
  }
  return box;
}

export type Mouth = { problems: string[]; floor: number | null; top: number | null; at: THREE.Vector3 };

// The ray test on one vessel: `root` the vessel and its drink (`drink` the drink's meshes, empty for an empty vessel),
// in the vessel's own frame `frame` (its axis +y). `floor` is where the drink stands (for the empty test).
export function mouthProblems(root: THREE.Object3D, frame: THREE.Matrix4, drink: THREE.Mesh[], o: { floor?: number; top?: number; at?: THREE.Vector3; label: string }): Mouth {
  const all = meshesOf(root, () => true);
  const solid = all.filter((m) => !drink.includes(m) && !isDrink(m));
  const shown = drink.length ? drink : [];
  const box = boxOf(all, frame);
  const centre = o.at ?? (shown.length ? boxOf(shown, frame).getCenter(new THREE.Vector3()) : box.getCenter(new THREE.Vector3()));
  const ray = new THREE.Ray(new THREE.Vector3(centre.x, box.max.y + MOUTH.above, centre.z), new THREE.Vector3(0, -1, 0));
  const problems: string[] = [];
  if (shown.length) {
    const hits = hitsAlong([...solid, ...shown, ...all.filter((m) => isDrink(m) && !shown.includes(m))], frame, ray);
    const first = hits.find((h) => isDrink(h.mesh) || shown.includes(h.mesh) || !clearPart(h.mesh));
    if (!first) problems.push(`${o.label}: the ray down the mouth meets nothing`);
    else if (!(isDrink(first.mesh) || shown.includes(first.mesh))) problems.push(`${o.label}: the ray down the mouth meets ${first.mesh.name || "an unnamed piece"} at y ${first.point.y.toFixed(3)} before the drink`);
    else {
      const drinkOrder = Math.max(...shown.map((m) => m.renderOrder));
      for (const h of hits) {
        if (h.d >= first.d) break;
        const mat = h.mesh.material as THREE.Material;
        if (mat.opacity > MOUTH.lid) problems.push(`${o.label}: the clear ${h.mesh.name || "piece"} over the drink is ${mat.opacity.toFixed(2)} opaque (at most ${MOUTH.lid})`);
        if (h.mesh.renderOrder <= drinkOrder) problems.push(`${o.label}: the clear ${h.mesh.name || "piece"} over the drink is not drawn after it (render order ${h.mesh.renderOrder} ≤ ${drinkOrder})`);
      }
    }
    const fills = hits.filter((h) => shown.includes(h.mesh));
    const low = fills.length ? Math.min(...fills.map((h) => h.point.y)) : null;
    const top = fills.length ? Math.max(...fills.map((h) => h.point.y)) : null;
    return { problems: [...new Set(problems)], floor: low, top, at: centre };
  }
  // Empty: going down the mouth, the ray may pass a clear lid but nothing opaque until it is under where the drink's
  // surface stood (a drink's bottom may sink into a thick floor, so the floor is anything under the surface).
  const hits = hitsAlong(solid, frame, ray);
  const floorAt = o.floor === undefined ? -Infinity : Math.max(o.floor, o.top ?? o.floor) + MOUTH.flush;
  const blocker = hits.find((h) => h.point.y > floorAt && !clearPart(h.mesh));
  const first = hits.find((h) => h.point.y <= floorAt) ?? null;
  if (blocker) problems.push(`${o.label}: empty, the ray down the mouth meets ${blocker.mesh.name || "an unnamed piece"} at y ${blocker.point.y.toFixed(3)}, above the floor the drink stands on (${(o.floor ?? 0).toFixed(3)})`);
  else if (!first) problems.push(`${o.label}: the empty vessel has no floor under its mouth (at ${centre.x.toFixed(3)}, ${centre.z.toFixed(3)}, the drink from ${(o.floor ?? 0).toFixed(3)} to ${(o.top ?? 0).toFixed(3)}; hits ${hits.map((h) => h.point.y.toFixed(3)).join(" ")})`);
  return { problems, floor: first?.point.y ?? null, top: null, at: centre };
}

// From the default camera (the isometric view, ISO), at every heading the vessel may stand at, some of the drink's
// surface at its fullest is seen: the line from a point of the surface up to the camera meets no opaque piece of
// the vessel (a straw or a stirrer standing in the drink, thinner than THIN, does not hide it).
export const VIEW_TURNS = 8;
export const VIEW_GRID = 7;
export const THIN = 0.015;

function thin(m: THREE.Mesh, frame: THREE.Matrix4): boolean {
  const b = boxOf([m], frame);
  return Math.min(b.max.x - b.min.x, b.max.z - b.min.z) <= THIN && b.max.y - b.min.y > THIN;
}

export function viewProblems(root: THREE.Object3D, frame: THREE.Matrix4, drink: THREE.Mesh[], label: string): string[] {
  const all = meshesOf(root, () => true);
  const solid = all.filter((m) => !drink.includes(m) && !isDrink(m) && !clearPart(m) && !thin(m, frame));
  const top = boxOf(drink, frame);
  const surface: THREE.Vector3[] = [];
  for (let i = 0; i < VIEW_GRID; i++)
    for (let j = 0; j < VIEW_GRID; j++) {
      const x = top.min.x + ((top.max.x - top.min.x) * (i + 0.5)) / VIEW_GRID;
      const z = top.min.z + ((top.max.z - top.min.z) * (j + 0.5)) / VIEW_GRID;
      const hit = hitsAlong(drink, frame, new THREE.Ray(new THREE.Vector3(x, top.max.y + 0.01, z), new THREE.Vector3(0, -1, 0)))[0];
      if (hit) surface.push(hit.point.clone().add(new THREE.Vector3(0, 1e-4, 0)));
    }
  const flat = Math.hypot(ISO.x, ISO.z);
  const out: string[] = [];
  for (let k = 0; k < VIEW_TURNS; k++) {
    const a = (k / VIEW_TURNS) * Math.PI * 2;
    const dir = new THREE.Vector3(Math.cos(a) * flat, ISO.y, Math.sin(a) * flat).normalize();
    const seen = surface.some((p) => !hitsAlong(solid, frame, new THREE.Ray(p, dir)).length);
    if (!seen) {
      out.push(`${label}: from the default camera at heading ${Math.round((a * 180) / Math.PI)}°, the vessel hides all of the drink`);
      break;
    }
  }
  return out;
}
