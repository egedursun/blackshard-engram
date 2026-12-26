import * as THREE from "three";
import { G, mat, put, shared } from "../../../../items/kit";
import { PROP_TONES as T } from "./tones";
import { DART as D } from "./sizes";

const ALONG: [number, number, number] = [-Math.PI / 2, 0, 0];

function prism(parent: THREE.Object3D, r0: number, r1: number, len: number, z: number, m: THREE.Material, name: string): THREE.Mesh {
  return put(parent, G.cyl(r1, r0, len, 8), m, [0, 0, z], { rot: ALONG, name, shadow: false });
}

export function wingShape(span: number, len: number, front: number): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.lineTo(span * 0.72, front);
  s.lineTo(span, front + len * 0.22);
  s.lineTo(span, len * 0.84);
  s.lineTo(span * 0.78, len);
  s.lineTo(0, len);
  s.closePath();
  return s;
}

export function dartLength(): number {
  return D.point.len + D.barrel.len + D.shaft.len + D.flight.len - D.overlap;
}

export function dart(tone: string, name = "dart"): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  const chrome = mat(T.chrome, { rough: 0.18, metal: 0.9 });
  const tungsten = mat(T.tungsten, { rough: 0.32, metal: 0.8 });
  const groove = mat(T.tungstenDeep, { rough: 0.45, metal: 0.7 });
  const shaft = mat(T.shaft, { rough: 0.4 });
  const flight = mat(tone, { rough: 0.55, side: THREE.DoubleSide });
  const b = D.barrel;
  const front = -b.len / 2;
  prism(g, D.point.r, D.point.r * 0.35, D.point.len, front - D.point.len / 2, chrome, `${name}.point`);
  prism(g, b.r * 0.62, b.r * 0.86, 0.006, front + 0.003, tungsten, `${name}.barrel`);
  const bands = b.grooves * 2;
  const body = b.len - 0.012;
  for (let i = 0; i < bands; i++) {
    const deep = i % 2 === 1 && i > 1 && i < bands - 2;
    const len = body / bands;
    const r = deep ? b.r - b.inset : b.r;
    prism(g, r, r, len, front + 0.006 + len * (i + 0.5), deep ? groove : tungsten, `${name}.barrel`);
  }
  prism(g, b.r * 0.9, b.r * 0.7, 0.006, b.len / 2 - 0.003, tungsten, `${name}.barrel`);
  const s0 = b.len / 2;
  prism(g, D.shaft.r, D.shaft.r * 1.15, D.shaft.len, s0 + D.shaft.len / 2, shaft, `${name}.shaft`);
  prism(g, D.shaft.r * 1.5, D.shaft.r * 1.5, 0.003, s0 + 0.0015, mat(tone, { rough: 0.4 }), `${name}.shaft`);
  const f = D.flight;
  const wing = shared(`ex:dart.wing:${f.span}:${f.len}`, () => {
    const geo = new THREE.ExtrudeGeometry(wingShape(f.span, f.len, f.front), { depth: f.thick, bevelEnabled: false });
    geo.translate(0, 0, -f.thick / 2);
    geo.computeVertexNormals();
    return geo;
  });
  const z0 = s0 + D.shaft.len - f.len + D.overlap * 0.4;
  for (let k = 0; k < 4; k++) {
    const holder = new THREE.Group();
    holder.rotation.z = (k * Math.PI) / 2 + Math.PI / 4;
    holder.position.z = z0;
    put(holder, wing, flight, [0, 0, 0], { rot: [Math.PI / 2, 0, 0], name: `${name}.flight`, shadow: false });
    g.add(holder);
  }
  return g;
}

export function dartSpan(): { front: number; back: number } {
  return { front: D.barrel.len / 2 + D.point.len, back: D.barrel.len / 2 + D.shaft.len + D.overlap * 0.4 };
}
