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
  let off = 0;
  for (let t = 0; t + 2 < n; t += 3)
    for (const [a, b] of [
      [0, 1],
      [1, 2],
      [2, 0],
    ]) {
      const dx = p.getX(at(t + b)) - p.getX(at(t + a));
      const dy = p.getY(at(t + b)) - p.getY(at(t + a));
      if (Math.hypot(dx, dy) < 1e-9) continue;
      const k = Math.atan2(dy, dx) / FACET_STEP;
      if (Math.abs(k - Math.round(k)) > tol) off++;
    }
  return off;
}
