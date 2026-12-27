import * as THREE from "three";
import { BOW as B, ARROW as A } from "../../panel/games/aim/props/sizes";
import { PROP_TONES as P } from "../../scene/theme";
import { FLUSH, G, mat, put } from "../kit";

const PROFILE: [number, number, number, number][] = [
  [0.3175, -0.06, 0.06, 0.044],
  [0.175, -0.05, 0.05, 0.034],
  [0.03, -0.044, 0.05, 0.03],
  [-0.12, -0.044, 0.05, 0.032],
  [-0.3175, -0.06, 0.06, 0.044],
];

export const HOUSE_ARROW = { vane: [[0, 0], [0.5, 0.3], [1, 1], [0, 1]] as [number, number][] };

function limbPath(s: 1 | -1, draw: number, out?: (mid: THREE.Vector3, len: number, a: number, i: number) => void): THREE.Vector3 {
  const L = B.limb;
  let p = new THREE.Vector3(0, s * (B.pocket + 0.015), -0.062);
  L.lens.forEach((len, i) => {
    const a = THREE.MathUtils.degToRad(L.braced[i] + (L.drawn[i] - L.braced[i]) * draw);
    const dir = new THREE.Vector3(0, s * Math.cos(a), Math.sin(a));
    out?.(p.clone().addScaledVector(dir, len / 2), len, a, i);
    p = p.addScaledVector(dir, len);
  });
  return p;
}

export function recurveTips(draw: number): [THREE.Vector3, THREE.Vector3] {
  return [limbPath(1, draw), limbPath(-1, draw)];
}

export function recurve(draw: number, name: string): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  const body = mat(P.riser, { rough: 0.32, metal: 0.45 });
  const face = mat(P.riserFace, { rough: 0.3, metal: 0.5 });
  const grip = mat(P.grip, { rough: 0.7 });
  const limb = mat(P.limb, { rough: 0.35 });
  const tip = mat(P.limbTip, { rough: 0.4 });
  for (let i = 0; i + 1 < PROFILE.length; i++) {
    const [y0, z0, d0, w0] = PROFILE[i];
    const [y1, z1, d1, w1] = PROFILE[i + 1];
    const len = Math.hypot(y1 - y0, z1 - z0) + 0.01;
    const m = put(g, G.bev(Math.min(w0, w1), len, Math.min(d0, d1), 0.005), body, [0, (y0 + y1) / 2, (z0 + z1) / 2], { name: `${name}.riser` });
    m.rotation.x = Math.atan2(z1 - z0, y1 - y0);
  }
  const gy = B.grip.y;
  put(g, G.bev(B.grip.w, gy[1] - gy[0], 0.052, 0.01), grip, [0, (gy[0] + gy[1]) / 2, -0.024], { name: `${name}.grip` });
  for (const s of [1, -1]) put(g, G.bev(0.05, 0.056, 0.066, 0.008), face, [0, s * B.pocket, -0.062], { name: `${name}.pocket` });
  put(g, G.bev(0.016, 0.004, 0.02, 0.001), mat(P.rest, { rough: 0.4 }), [B.rest.x - 0.004, B.rest.y - 0.004, -0.032], { name: `${name}.rest` });
  for (const s of [1, -1] as const) {
    const n = B.limb.lens.length;
    limbPath(s, draw, (mid, len, a, i) => {
      put(g, G.bev(B.limb.widths[i], len + 0.004, B.limb.thick, 0.002), i === n - 1 ? tip : limb, [mid.x, mid.y, mid.z], { rot: [s * a, 0, 0], name: `${name}.limb` });
    });
  }
  return g;
}

export function houseArrow(tone: string, name: string): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  const s = A.shaft;
  const along: [number, number, number] = [-Math.PI / 2, 0, 0];
  put(g, G.facet(s.r, s.r, s.len, 6), mat(P.carbon, { rough: 0.35, metal: 0.25 }), [0, 0, -A.nock.len + 0.004 - s.len / 2], { rot: along, name: `${name}.shaft`, shadow: false });
  const tipZ = -A.nock.len + 0.004 - s.len;
  put(g, G.facet(A.point.r * 0.3, A.point.r, A.point.len, 6), mat(P.pile, { rough: 0.2, metal: 0.9 }), [0, 0, tipZ - A.point.len / 2], { rot: along, name: `${name}.point`, shadow: false });
  put(g, G.facet(A.nock.r, s.r * 1.3, A.nock.len, 6), mat(P.nock, { rough: 0.35 }), [0, 0, -A.nock.len / 2 - FLUSH], { rot: along, name: `${name}.nock`, shadow: false });
  const v = A.vane;
  const geo = G.facetPrism(`archery.vane:${v.len}:${v.high}`, HOUSE_ARROW.vane.map(([x, y]) => [x * v.high, y * v.len]), v.thick * 2);
  for (let k = 0; k < 3; k++) {
    const holder = new THREE.Group();
    holder.rotation.z = Math.PI / 2 + (k * Math.PI * 2) / 3;
    holder.position.z = -(v.from + v.len);
    put(holder, geo, mat(k === 0 ? P.cockVane : tone, { rough: 0.5, side: THREE.DoubleSide }), [s.r * 0.9, 0, 0], { rot: [Math.PI / 2, 0, 0], name: `${name}.vane`, shadow: false });
    g.add(holder);
  }
  return g;
}

export function merged(root: THREE.Object3D, name: string, shadow = true): THREE.Group {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert();
  const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || Array.isArray(m.material)) return;
    const src = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", src.getAttribute("position").clone());
    g.setAttribute("normal", src.getAttribute("normal").clone());
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
    byMat.set(m.material, [...(byMat.get(m.material) ?? []), g]);
  });
  const out = new THREE.Group();
  out.name = name;
  for (const [material, list] of byMat) {
    const count = list.reduce((a, g) => a + g.getAttribute("position").count, 0);
    const pos = new Float32Array(count * 3);
    const nor = new Float32Array(count * 3);
    let at = 0;
    for (const g of list) {
      pos.set(g.getAttribute("position").array as Float32Array, at * 3);
      nor.set(g.getAttribute("normal").array as Float32Array, at * 3);
      at += g.getAttribute("position").count;
      g.dispose();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
    geo.name = `bev:${name}`;
    const mesh = new THREE.Mesh(geo, material);
    mesh.name = `${name}.part`;
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    out.add(mesh);
  }
  return out;
}
