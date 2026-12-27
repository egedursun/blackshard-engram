import * as THREE from "three";
import { G, mat, put, shared } from "../../../../items/kit";
import { PROP_TONES as T } from "./tones";
import { ARROW as A } from "./sizes";
import { PANE_ARROW as PANE } from "../rules";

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

export function paneArrowLength(): number {
  return PANE.length;
}

export function paneArrow(tone: string, name = "arrow"): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  const P = PANE;
  const carbon = mat(T.carbon, { rough: 0.4, metal: 0.2 });
  const wrap = mat(T.wrap, { rough: 0.55 });
  const steel = mat(T.pile, { rough: 0.25, metal: 0.85 });
  const tint = mat(tone, { rough: 0.45, side: THREE.DoubleSide });
  const s = P.shaft.sides;
  const headFrom = P.length - P.head.len;
  const shaftLen = headFrom - P.head.collar - P.nock.len * 0.6;
  put(g, G.cyl(P.shaft.r, P.shaft.r, shaftLen, s), carbon, [0, 0, -P.nock.len * 0.6 - shaftLen / 2], { rot: ALONG, name: `${name}.shaft`, shadow: false });
  const v = P.vane;
  const wrapLen = v.from + v.len + 0.012 - P.nock.len;
  put(g, G.cyl(P.shaft.r * 1.12, P.shaft.r * 1.12, wrapLen, s), wrap, [0, 0, -P.nock.len - wrapLen / 2], { rot: ALONG, name: `${name}.wrap`, shadow: false });
  const crestAt = P.nock.len + wrapLen + P.crest.gap;
  put(g, G.cyl(P.shaft.r * 1.12, P.shaft.r * 1.12, P.crest.len, s), tint, [0, 0, -crestAt - P.crest.len / 2], { rot: ALONG, name: `${name}.crest`, shadow: false });
  put(g, G.cyl(P.shaft.r * 1.25, P.shaft.r * 1.25, P.head.collar, s), steel, [0, 0, -headFrom + P.head.collar / 2], { rot: ALONG, name: `${name}.collar`, shadow: false });
  put(g, G.cyl(0.0008, P.head.r, P.head.len, P.head.sides), steel, [0, 0, -headFrom - P.head.len / 2], { rot: ALONG, name: `${name}.point`, shadow: false });
  const n = P.nock;
  put(g, G.cyl(n.r, P.shaft.r * 1.1, n.len, s), tint, [0, 0, -n.len / 2], { rot: ALONG, name: `${name}.nock`, shadow: false });
  for (const side of [-1, 1]) put(g, G.box(n.r * 0.55, n.r * 1.7, n.len * 0.5), tint, [side * n.r * 0.6, 0, n.len * 0.1], { name: `${name}.nock`, shadow: false });
  const geo = G.facetPrism(`pane.vane:${v.len}:${v.high}`, [
    [0, 0],
    [v.high * 0.55, v.len * 0.12],
    [v.high, v.len * 0.62],
    [v.high, v.len],
    [0, v.len],
  ], v.thick);
  for (let k = 0; k < 3; k++) {
    const holder = new THREE.Group();
    holder.rotation.z = Math.PI / 2 + (k * Math.PI * 2) / 3;
    holder.position.z = -(v.from + v.len);
    put(holder, geo, tint, [P.shaft.r * 0.9, 0, 0], { rot: [Math.PI / 2, 0, 0], name: `${name}.vane`, shadow: false });
    g.add(holder);
  }
  return g;
}
