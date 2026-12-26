import * as THREE from "three";
import { G, mat, put, shared } from "../../../../items/kit";
import { PROP_TONES as T } from "./tones";
import { ARROW as A } from "./sizes";

const ALONG: [number, number, number] = [-Math.PI / 2, 0, 0];

function vaneShape(len: number, high: number): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.lineTo(high * 0.45, len * 0.22);
  s.lineTo(high * 0.85, len * 0.55);
  s.lineTo(high, len * 0.82);
  s.lineTo(high * 0.9, len);
  s.lineTo(0, len);
  s.closePath();
  return s;
}

export function arrowLength(): number {
  return A.shaft.len + A.point.len;
}

export function arrow(tone: string, name = "arrow"): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  const carbon = mat(T.carbon, { rough: 0.35, metal: 0.25 });
  const pile = mat(T.pile, { rough: 0.2, metal: 0.9 });
  const nock = mat(T.nock, { rough: 0.35 });
  const vane = mat(tone, { rough: 0.5, side: THREE.DoubleSide });
  const cock = mat(T.cockVane, { rough: 0.5, side: THREE.DoubleSide });
  const s = A.shaft;
  put(g, G.cyl(s.r, s.r, s.len, 8), carbon, [0, 0, -A.nock.len + 0.004 - s.len / 2], { rot: ALONG, name: `${name}.shaft`, shadow: false });
  const tip = -A.nock.len + 0.004 - s.len;
  put(g, G.cyl(A.point.r * 0.25, A.point.r, A.point.len, 8), pile, [0, 0, tip - A.point.len / 2], { rot: ALONG, name: `${name}.point`, shadow: false });
  const n = A.nock;
  for (const side of [-1, 1]) put(g, G.bev(n.r * 0.7, n.r * 2, n.len * 0.55, 0.0004), nock, [side * n.r * 0.65, 0, -n.len * 0.28], { name: `${name}.nock`, shadow: false });
  put(g, G.cyl(n.r, s.r * 1.1, n.len * 0.5, 8), nock, [0, 0, -n.len * 0.72], { rot: ALONG, name: `${name}.nock`, shadow: false });
  const v = A.vane;
  const geo = shared(`ex:arrow.vane:${v.len}:${v.high}`, () => {
    const e = new THREE.ExtrudeGeometry(vaneShape(v.len, v.high), { depth: v.thick, bevelEnabled: false });
    e.translate(0, 0, -v.thick / 2);
    e.computeVertexNormals();
    return e;
  });
  for (let k = 0; k < 3; k++) {
    const holder = new THREE.Group();
    holder.rotation.z = Math.PI / 2 + (k * Math.PI * 2) / 3;
    holder.position.z = -(v.from + v.len);
    put(holder, geo, k === 0 ? cock : vane, [s.r * 0.9, 0, 0], { rot: [Math.PI / 2, 0, 0], name: `${name}.vane`, shadow: false });
    g.add(holder);
  }
  return g;
}
