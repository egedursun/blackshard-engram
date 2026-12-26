import * as THREE from "three";

export const ROUND_PARTS = /(^|\.)(orb|planet|moon|globe|plate|bowl|fruit|ball|bulb|lens|bubble|knob|dome|bead|drop|pearl|fx|glow)(\.|$)/;
export const BLOB = /^(sph|hemi|ico|cap):/;
export const BLOB_TYPES = new Set(["SphereGeometry", "CapsuleGeometry", "IcosahedronGeometry", "DodecahedronGeometry", "OctahedronGeometry"]);
export const FLAT_ROUND_TYPES = new Set(["CircleGeometry", "RingGeometry", "TorusGeometry", "TorusKnotGeometry", "LatheGeometry", "ShapeGeometry", "ExtrudeGeometry", "TubeGeometry", "CylinderGeometry", "ConeGeometry"]);
export const MIN_BEVELLED = 0.25;
export const FACET_STEP = Math.PI / 4;

export function offAngleEdges(g: THREE.BufferGeometry, tol = 1e-4): number {
  const p = g.getAttribute("position");
  if (!p) return 0;
  const idx = g.getIndex();
  const n = idx ? idx.count : p.count;
  const at = (i: number) => (idx ? idx.getX(i) : i);
  const key = (i: number) => `${p.getX(i).toFixed(5)},${p.getY(i).toFixed(5)}`;
  const edges = new Map<string, { count: number; a: number; b: number }>();
  for (let t = 0; t + 2 < n; t += 3)
    for (const [u, v] of [
      [0, 1],
      [1, 2],
      [2, 0],
    ]) {
      const a = at(t + u);
      const b = at(t + v);
      if (key(a) === key(b)) continue;
      const k = [key(a), key(b)].sort().join("|");
      const e = edges.get(k) ?? { count: 0, a, b };
      e.count++;
      edges.set(k, e);
    }
  let off = 0;
  for (const { count, a, b } of edges.values()) {
    if (count !== 1) continue;
    const k = Math.atan2(p.getY(b) - p.getY(a), p.getX(b) - p.getX(a)) / FACET_STEP;
    if (Math.abs(k - Math.round(k)) > tol) off++;
  }
  return off;
}
