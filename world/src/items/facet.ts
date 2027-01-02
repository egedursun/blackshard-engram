import * as THREE from "three";
import { FACET } from "./blocky-rules";

const TAU = Math.PI * 2;

export function facets(seg: number, arc = TAU): number {
  const cap = Math.max(1, Math.ceil((FACET.sides * Math.min(Math.abs(arc), TAU)) / TAU - 1e-9));
  return Math.max(1, Math.min(Math.round(seg), cap));
}

export function flatten<T extends THREE.BufferGeometry>(g: T): T {
  if (g.index) {
    const flat = g.toNonIndexed();
    g.setIndex(null);
    for (const name of Object.keys(g.attributes)) g.deleteAttribute(name);
    for (const [name, a] of Object.entries(flat.attributes)) g.setAttribute(name, a);
    flat.dispose();
  }
  g.deleteAttribute("normal");
  g.computeVertexNormals();
  return g;
}

export function cylinder(rt: number, rb: number, h: number, seg = 32, hs = 1, open = false, start = 0, len = TAU): THREE.CylinderGeometry {
  return flatten(new THREE.CylinderGeometry(rt, rb, h, facets(seg, len), hs, open, start, len));
}

export function cone(r: number, h: number, seg = 32, hs = 1, open = false, start = 0, len = TAU): THREE.ConeGeometry {
  return flatten(new THREE.ConeGeometry(r, h, facets(seg, len), hs, open, start, len));
}

export function disc(r: number, seg = 32, start = 0, len = TAU): THREE.CircleGeometry {
  return new THREE.CircleGeometry(r, facets(seg, len), start, len);
}

export function ring(ri: number, ro: number, seg = 32, rows = 1, start = 0, len = TAU): THREE.RingGeometry {
  return new THREE.RingGeometry(ri, ro, facets(seg, len), rows, start, len);
}

export function lathe(points: THREE.Vector2[], seg = 12, start = 0, len = TAU): THREE.LatheGeometry {
  return flatten(new THREE.LatheGeometry(points, facets(seg, len), start, len));
}

/// A smooth turned shape (round in plan, shaded smooth): only for the parts src/items/blocky-rules.ts TURNED lists by
/// file, each with its reason (beer pong's party cups, their beer and the ball, which have to read round up close).
/// Everything else turns through `lathe`, cut to eight facets.
export function turned(points: THREE.Vector2[], seg: number): THREE.LatheGeometry {
  return new THREE.LatheGeometry(points, Math.max(FACET.sides, Math.round(seg)));
}

export function tube(path: THREE.Curve<THREE.Vector3>, along = 64, r = 1, seg = 8, closed = false): THREE.TubeGeometry {
  return flatten(new THREE.TubeGeometry(path, along, r, Math.min(seg, FACET.tube), closed));
}

export function gem(r: number): THREE.IcosahedronGeometry {
  return new THREE.IcosahedronGeometry(r, 0);
}

function octagonReach(theta: number): number {
  let best = 0;
  for (let k = 0; k < 8; k++) best = Math.max(best, Math.cos(theta - (k * Math.PI) / 4));
  return 1 / best;
}

export function ball(r: number, phiStart = 0, phiLength = TAU, thetaStart = 0, thetaLength = Math.PI): THREE.LatheGeometry {
  const t0 = Math.max(0, thetaStart);
  const t1 = Math.min(Math.PI, thetaStart + thetaLength);
  const angles = [t1];
  for (let k = 7; k >= 0; k--) {
    const c = Math.PI / 8 + (k * Math.PI) / 4;
    if (c > t0 + 1e-6 && c < t1 - 1e-6) angles.push(c);
  }
  angles.push(t0);
  const pts = angles.map((t) => {
    const reach = r * octagonReach(t);
    const x = Math.sin(t) * reach;
    return new THREE.Vector2(Math.abs(x) < 1e-9 ? 0 : x, Math.cos(t) * reach);
  });
  return lathe(pts, FACET.sides, phiStart - Math.PI / 2, phiLength);
}

export function stone(r: number, sides: number, rings: number): THREE.LatheGeometry {
  const pts = Array.from({ length: rings + 1 }, (_, k) => {
    const t = (k / rings) * Math.PI;
    const x = Math.sin(t) * r;
    return new THREE.Vector2(Math.abs(x) < 1e-9 ? 0 : x, -Math.cos(t) * r);
  });
  return lathe(pts, sides);
}

export function dome(r: number): THREE.LatheGeometry {
  return ball(r, 0, TAU, 0, Math.PI / 2);
}

export function capsule(r: number, len: number): THREE.LatheGeometry {
  const h = len / 2;
  const k = r * FACET.ball;
  const pts: [number, number][] = [
    [0, -h - r],
    [k, -h - r],
    [r, -h - k],
    [r, h + k],
    [k, h + r],
    [0, h + r],
  ];
  return lathe(pts.map(([x, y]) => new THREE.Vector2(x, y)), FACET.sides);
}

const TORUS_AXES = new THREE.Matrix4().set(0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1);

export function band(r: number, t: number, seg = 32, arc = TAU): THREE.LatheGeometry {
  const pts = [
    [r - t, -t],
    [r + t, -t],
    [r + t, t],
    [r - t, t],
    [r - t, -t],
  ].map(([x, y]) => new THREE.Vector2(Math.max(0, x), y));
  const g = lathe(pts, facets(seg, arc), 0, arc);
  g.applyMatrix4(TORUS_AXES);
  return g;
}

export function polygon(r: number, sides = FACET.sides, turn = 0): THREE.Vector2[] {
  return Array.from({ length: sides }, (_, k) => {
    const a = turn + (k / sides) * TAU;
    return new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r);
  });
}

export function chamferRect(w: number, h: number, c: number): THREE.Shape {
  const x = w / 2;
  const y = h / 2;
  const k = Math.max(0, Math.min(c, x, y));
  const s = new THREE.Shape();
  s.moveTo(-x + k, -y);
  s.lineTo(x - k, -y);
  s.lineTo(x, -y + k);
  s.lineTo(x, y - k);
  s.lineTo(x - k, y);
  s.lineTo(-x + k, y);
  s.lineTo(-x, y - k);
  s.lineTo(-x, -y + k);
  s.closePath();
  return s;
}
