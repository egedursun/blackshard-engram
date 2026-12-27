import * as THREE from "three";
import { flatten } from "../../panel/games/aim/common";
import { arrow } from "../../panel/games/aim/props/arrow";
import { bow, type Bow } from "../../panel/games/aim/props/bow";
import { AIM_TONES } from "../../scene/theme";
import { FLUSH, G, mat, put, shared } from "../kit";
import type { Size } from "../spec";
import { FACE_ZONES, RANGE, RANGE_TONES as T, zoneOf, type FaceZone } from "./dims";

const boss = () => mat(T.boss, { rough: 0.95 });
const bossDeep = () => mat(T.bossDeep, { rough: 0.95 });
const wood = () => mat(T.stand, { rough: 0.8 });
const woodDeep = () => mat(T.standDeep, { rough: 0.8 });
const plate = () => mat(T.plate, { rough: 0.6 });
const ink = () => mat(T.panel, { rough: 0.5 });
const net = () => mat(T.net, { rough: 0.95 });
const cord = () => mat(T.netCord, { rough: 0.9 });
const frame = () => mat(T.netFrame, { rough: 0.5, metal: 0.3 });
const post = () => mat(T.post, { rough: 0.4, metal: 0.4 });
const rope = () => mat(T.rope, { rough: 0.7 });
const rack = () => mat(T.rack, { rough: 0.6 });
const rackDeep = () => mat(T.rackDeep, { rough: 0.6 });
const felt = () => mat(T.felt, { rough: 0.95 });
const quiver = () => mat(T.quiver, { rough: 0.4, metal: 0.3 });
const quiverRim = () => mat(T.quiverRim, { rough: 0.35, metal: 0.4 });

const TURN = Math.PI / 8;

function corner(r: number, k: number): [number, number] {
  const R = r / Math.cos(TURN);
  const a = TURN + (k * Math.PI) / 4;
  return [R * Math.cos(a), R * Math.sin(a)];
}

export function octRing(r0: number, r1: number): THREE.BufferGeometry {
  return shared(`facet:8:oct:${r0.toFixed(4)}:${r1.toFixed(4)}`, () => {
    const pos: number[] = [];
    for (let k = 0; k < 8; k++) {
      const a0 = corner(r0, k);
      const a1 = corner(r0, k + 1);
      const b0 = corner(r1, k);
      const b1 = corner(r1, k + 1);
      if (r0 > 1e-9) pos.push(a0[0], a0[1], 0, b0[0], b0[1], 0, b1[0], b1[1], 0, a0[0], a0[1], 0, b1[0], b1[1], 0, a1[0], a1[1], 0);
      else pos.push(0, 0, 0, b0[0], b0[1], 0, b1[0], b1[1], 0);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    const n = new Float32Array(pos.length);
    for (let i = 2; i < n.length; i += 3) n[i] = 1;
    g.setAttribute("normal", new THREE.BufferAttribute(n, 3));
    return g;
  });
}

function merged(key: string, parts: { a: number; b: number; x: number }[]): THREE.BufferGeometry {
  return shared(`facet:8:face:${key}`, () => {
    const list = parts.map((p) => octRing(p.a, p.b).clone().translate(p.x, 0, 0));
    const pos: number[] = [];
    const nor: number[] = [];
    for (const g of list) {
      pos.push(...(g.getAttribute("position").array as Float32Array));
      nor.push(...(g.getAttribute("normal").array as Float32Array));
      g.dispose();
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    out.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    return out;
  });
}

export function faceRings(r: number, line: number): { zone: Record<FaceZone, [number, number][]>; dark: [number, number][]; light: [number, number][] } {
  const F = RANGE.face;
  const zone = Object.fromEntries(FACE_ZONES.map((z) => [z, [] as [number, number][]])) as Record<FaceZone, [number, number][]>;
  const dark: [number, number][] = [];
  const light: [number, number][] = [];
  const bounds = [F.x, ...Array.from({ length: F.rings - 1 }, (_, k) => (k + 1) / F.rings)];
  let at = 0;
  for (const b of bounds) {
    const edge = b * r;
    zone[zoneOf((at / r + b) / 2)].push([at, edge - line / 2]);
    const inBlack = zoneOf(b - 0.01) === "faceBlack" && zoneOf(b + 0.01) === "faceBlack";
    (inBlack ? light : dark).push([edge - line / 2, edge + line / 2]);
    at = edge + line / 2;
  }
  zone[zoneOf(0.95)].push([at, r - line]);
  dark.push([r - line, r]);
  return { zone, dark, light };
}

export function targetFace(parent: THREE.Object3D, r: number, line: number, key: string): void {
  facesAt(parent, [{ r, x: 0, line }], key);
}

export function facesAt(parent: THREE.Object3D, faces: { r: number; x: number; line: number }[], key: string): void {
  const all = faces.map((f) => ({ x: f.x, rings: faceRings(f.r, f.line) }));
  const pick = (get: (r: ReturnType<typeof faceRings>) => [number, number][]) => all.flatMap((f) => get(f.rings).map(([a, b]) => ({ a, b, x: f.x })));
  const draw = (list: { a: number; b: number; x: number }[], m: THREE.Material, name: string, part: string) => {
    if (list.length) put(parent, merged(`${key}:${part}`, list), m, [0, 0, 0], { name, shadow: false });
  };
  for (const z of FACE_ZONES) draw(pick((r) => r.zone[z]), mat(AIM_TONES[z], { rough: 0.85 }), "archery.face", z);
  draw(pick((r) => r.dark), mat(AIM_TONES.faceBlack, { rough: 0.8 }), "archery.face.line", "dark");
  draw(pick((r) => r.light), mat(AIM_TONES.faceWhite, { rough: 0.8 }), "archery.face.line", "light");
}

export function bossFrame(s: Pick<Size, "d">): THREE.Matrix4 {
  const F = RANGE.face;
  const B = RANGE.boss;
  return new THREE.Matrix4().compose(new THREE.Vector3(0, F.centre, s.d / 2 - B.z - B.depth / 2), new THREE.Quaternion().setFromEuler(new THREE.Euler(-F.tilt, 0, 0)), new THREE.Vector3(1, 1, 1));
}

export function faceZ(): number {
  return RANGE.boss.depth / 2 + RANGE.face.lift;
}

function strut(parent: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, w: number, d: number, m: THREE.Material, name: string): void {
  const dir = b.clone().sub(a);
  const mesh = put(parent, G.bev(w, dir.length(), d, Math.min(0.008, w * 0.2)), m, [(a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2], { name });
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
}

const SEGMENTS: Record<number, string> = { 1: "bc", 2: "abged", 3: "abgcd" };

function digit(parent: THREE.Object3D, n: number, at: THREE.Vector3, h: number, m: THREE.Material): void {
  const t = RANGE.stand.digit;
  const w = h * 0.55;
  const bars: Record<string, [number, number, number, number]> = {
    a: [0, h / 2, w, t],
    g: [0, 0, w, t],
    d: [0, -h / 2, w, t],
    b: [w / 2, h / 4, t, h / 2],
    c: [w / 2, -h / 4, t, h / 2],
    e: [-w / 2, -h / 4, t, h / 2],
    f: [-w / 2, h / 4, t, h / 2],
  };
  for (const s of SEGMENTS[n] ?? "") {
    const [x, y, bw, bh] = bars[s];
    put(parent, G.box(bw, bh, 0.004), m, [at.x + x, at.y + y, at.z], { name: "archery.plate.digit", shadow: false });
  }
}

export function targetModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  const F = RANGE.face;
  const B = RANGE.boss;
  const S = RANGE.stand;
  const tilt = new THREE.Group();
  tilt.name = "archery.boss";
  tilt.applyMatrix4(bossFrame(s));
  g.add(tilt);
  put(tilt, G.bev(B.size, B.size, B.depth, 0.03), boss(), [0, 0, 0], { name: "archery.boss.body" });
  for (const y of B.bands) {
    put(tilt, G.box(B.size + 0.012, B.band, B.depth - 0.04), bossDeep(), [0, y * B.size, -0.004], { name: "archery.boss.band" });
  }
  const face = new THREE.Group();
  face.name = "archery.face.holder";
  face.position.z = faceZ();
  tilt.add(face);
  targetFace(face, F.r, F.line, `t:${F.r}`);
  const cy = F.centre;
  const back = new THREE.Vector3(0, 0, -B.depth / 2 - S.leg / 2 - FLUSH);
  const toWorld = (p: THREE.Vector3) => p.clone().applyMatrix4(bossFrame(s));
  const cos = Math.cos(F.tilt);
  const sin = Math.sin(F.tilt);
  const footY = (-cy - back.z * sin) / cos;
  for (const sx of [-1, 1]) {
    const x = sx * (B.size / 2 - 0.1);
    strut(g, toWorld(new THREE.Vector3(x, footY, back.z)), toWorld(new THREE.Vector3(x, B.size / 2 + 0.14, back.z)), S.leg, S.leg, wood(), "archery.stand.leg");
  }
  const top = toWorld(new THREE.Vector3(0, B.size / 2 + 0.08, back.z));
  strut(g, top, new THREE.Vector3(0, 0.02, -s.d / 2 + 0.06), S.leg, S.leg, wood(), "archery.stand.rear");
  const ledge = toWorld(new THREE.Vector3(0, -B.size / 2 - S.rail / 2 - FLUSH, 0));
  const rail = put(g, G.bev(B.size + 0.14, S.rail, B.depth + 0.04, 0.008), woodDeep(), [ledge.x, ledge.y, ledge.z], { name: "archery.stand.rail" });
  rail.rotation.x = -F.tilt;
  const cross = toWorld(new THREE.Vector3(0, footY + 0.3, back.z - S.leg));
  put(g, G.bev(B.size - 0.1, S.rail * 0.7, S.leg * 0.8, 0.006), woodDeep(), [cross.x, cross.y, cross.z], { name: "archery.stand.brace", rot: [-F.tilt, 0, 0] });
  const [pw, ph, pd] = S.plate;
  const foot = toWorld(new THREE.Vector3(0, footY, back.z));
  const pz = Math.min(s.d / 2 - pd / 2 - 0.01, foot.z + 0.22);
  put(g, G.bev(pw, ph, pd, 0.006), plate(), [0, 0.03 + ph / 2, pz], { name: "archery.plate" });
  put(g, G.bev(0.04, 0.03, 0.1, 0.004), woodDeep(), [0, 0.015, pz - 0.02], { name: "archery.plate.foot" });
  digit(g, (s.variant % 3) + 1, new THREE.Vector3(0, 0.03 + ph / 2, pz + pd / 2 + 0.002 + FLUSH), ph * 0.6, ink());
  return g;
}

export const HOUSE_BOW = { sight: false, stabiliser: false, lod: true } as const;

export function houseBow(draw: number, strings: boolean, name: string): { group: THREE.Group; bow: Bow } {
  const b = bow({ draw, strings, ...HOUSE_BOW });
  const out = flatten(b.group, name, { shadow: true });
  return { group: out, bow: b };
}

export function bowTips(draw: number): [THREE.Vector3, THREE.Vector3] {
  const b = bow({ draw, strings: false, ...HOUSE_BOW });
  return b.tips;
}

export function rackSlots(): { x: number; origin: THREE.Vector3; lean: number }[] {
  const R = RANGE.rack;
  const bottom = bowTips(0)[1];
  const n = 3;
  return Array.from({ length: n }, (_, k) => ({ x: (k - (n - 1) / 2) * R.gap, origin: new THREE.Vector3((k - (n - 1) / 2) * R.gap, R.plinth + R.trough - R.sink - bottom.y, R.z), lean: R.lean }));
}

function leaned(origin: THREE.Vector3, lean: number, local: THREE.Vector3): THREE.Vector3 {
  return local.clone().applyAxisAngle(new THREE.Vector3(1, 0, 0), -lean).add(origin);
}

export function rackModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  const R = RANGE.rack;
  const half = s.w / 2;
  const back = -s.d / 2;
  put(g, G.bev(s.w, R.plinth, s.d - 0.04, 0.012), rackDeep(), [0, R.plinth / 2, 0], { name: "archery.rack.plinth" });
  put(g, G.bev(s.w - 2 * R.post - 0.02, R.trough, R.troughD, 0.02), felt(), [0, R.plinth + R.trough / 2 + FLUSH, R.z + R.troughZ], { name: "archery.rack.trough" });
  for (const sx of [-1, 1]) {
    put(g, G.bev(R.post, R.h, R.post, 0.01), rack(), [sx * (half - R.post / 2), R.plinth + R.h / 2 + FLUSH, back + R.post / 2 + 0.01], { name: "archery.rack.post" });
    put(g, G.bev(R.post + 0.02, 0.03, R.post + 0.02, 0.006), rackDeep(), [sx * (half - R.post / 2), R.plinth + R.h + 0.015 + 2 * FLUSH, back + R.post / 2 + 0.01], { name: "archery.rack.cap" });
  }
  put(g, G.bev(s.w - 2 * R.post - 0.004, 0.08, 0.03, 0.008), rack(), [0, R.plinth + R.h - 0.06, back + 0.025], { name: "archery.rack.top" });
  const slots = rackSlots();
  const touch = Math.min(...slots.map((sl) => leaned(sl.origin, sl.lean, new THREE.Vector3(0, R.rail - sl.origin.y, R.riserBack)).z));
  put(g, G.bev(s.w - 2 * R.post - 0.004, 0.05, R.railD, 0.012), felt(), [0, R.rail, touch - R.railD / 2 - 0.002], { name: "archery.rack.rail" });
  slots.forEach((sl, k) => {
    const shown = new THREE.Group();
    shown.name = `archery.rack.bow.${k}`;
    shown.position.copy(sl.origin);
    shown.rotation.x = -sl.lean;
    shown.add(houseBow(0, true, `archery.rack.bow.${k}.body`).group);
    g.add(shown);
  });
  return g;
}

export function quiverArrows(): { at: THREE.Vector3; tone: string }[] {
  const Q = RANGE.quiver;
  return Array.from({ length: Q.arrows }, (_, k) => {
    const a = (k / Q.arrows) * Math.PI * 2 + 0.4;
    const r = k % 2 ? Q.tube * 0.45 : Q.tube * 0.2;
    return { at: new THREE.Vector3(Math.cos(a) * r, Q.nock + (k % 3) * Q.fan, Math.sin(a) * r), tone: k % 2 ? T.owner : T.engram };
  });
}

export function quiverModel(_s: Size): THREE.Group {
  const g = new THREE.Group();
  const Q = RANGE.quiver;
  const h = Q.top - Q.bottom;
  put(g, G.facet(Q.tube, Q.tube * 0.86, h, 8), quiver(), [0, Q.bottom + h / 2, 0], { name: "archery.quiver.tube" });
  put(g, G.facet(Q.tube + 0.008, Q.tube + 0.008, 0.03, 8), quiverRim(), [0, Q.top - 0.015 + FLUSH, 0], { name: "archery.quiver.rim" });
  put(g, G.facet(Q.tube * 0.9, Q.tube * 0.9, 0.025, 8), quiverRim(), [0, Q.bottom - 0.0125 - FLUSH, 0], { name: "archery.quiver.cap" });
  for (let k = 0; k < Q.legs; k++) {
    const a = (k / Q.legs) * Math.PI * 2 + Math.PI / 6;
    const top = new THREE.Vector3(Math.cos(a) * Q.tube * 0.7, Q.bottom + 0.1, Math.sin(a) * Q.tube * 0.7);
    const foot = new THREE.Vector3(Math.cos(a) * Q.splay, 0.012, Math.sin(a) * Q.splay);
    strut(g, foot, top, 0.022, 0.022, post(), "archery.quiver.leg");
    put(g, G.bev(0.05, 0.016, 0.05, 0.004), quiverRim(), [foot.x, 0.008, foot.z], { name: "archery.quiver.foot" });
  }
  for (const q of quiverArrows()) {
    const a = arrow(q.tone, "archery.quiver.arrow");
    a.position.copy(q.at);
    a.rotation.x = -Math.PI / 2;
    g.add(a);
  }
  return g;
}

function cordGrid(parent: THREE.Object3D, w: number, y0: number, y1: number, z: number, mesh: number, t: number, m: THREE.Material, name: string): void {
  const cols = Math.max(1, Math.round(w / mesh));
  for (let i = 1; i < cols; i++) put(parent, G.bev(t, y1 - y0, t, 0.002), m, [-w / 2 + (w / cols) * i, (y0 + y1) / 2, z], { name, shadow: false });
  const rows = Math.max(1, Math.round((y1 - y0) / mesh));
  for (let j = 1; j < rows; j++) put(parent, G.bev(w, t, t, 0.002), m, [0, y0 + ((y1 - y0) / rows) * j, z + t + FLUSH], { name, shadow: false });
}

export function backstopModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  const N = RANGE.net;
  const back = -s.d / 2;
  const n = Math.max(1, Math.round(s.w / N.every));
  for (let i = 0; i <= n; i++) put(g, G.bev(N.post, N.h, N.post, 0.008), frame(), [-s.w / 2 + N.post / 2 + ((s.w - N.post) / n) * i, N.h / 2, back + N.post / 2], { name: "archery.net.post" });
  put(g, G.bev(s.w, N.header, N.post + 0.04, 0.01), frame(), [0, N.h - N.header / 2 + FLUSH, back + (N.post + 0.04) / 2], { name: "archery.net.header" });
  const cz = back + N.post + N.curtain / 2 + 0.01;
  put(g, G.box(s.w - 0.02, N.h - N.header - 0.04, N.curtain), net(), [0, (N.h - N.header - 0.04) / 2 + 0.02, cz], { name: "archery.net.curtain" });
  put(g, G.bev(s.w - 0.02, N.skirt, 0.05, 0.01), cord(), [0, N.skirt / 2 + 0.02, cz + N.curtain / 2 + 0.025 + FLUSH], { name: "archery.net.skirt" });
  cordGrid(g, s.w - 0.06, N.skirt + 0.06, N.h - N.header - 0.06, cz + N.curtain / 2 + N.cord / 2 + FLUSH, N.mesh, N.cord, cord(), "archery.net.cord");
  return g;
}

export function fenceModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  const N = RANGE.fence;
  const n = Math.max(1, Math.round(s.w / N.every));
  for (let i = 0; i <= n; i++) {
    const x = -s.w / 2 + N.post / 2 + ((s.w - N.post) / n) * i;
    put(g, G.bev(N.post, N.h, N.post, 0.008), frame(), [x, N.h / 2, 0], { name: "archery.fence.post" });
    put(g, G.bev(N.post + 0.04, 0.02, N.post + 0.03, 0.004), frame(), [x, 0.01, 0], { name: "archery.fence.foot" });
  }
  put(g, G.bev(s.w, N.rail, N.rail, 0.008), frame(), [0, N.h + N.rail / 2 + FLUSH, 0], { name: "archery.fence.rail" });
  put(g, G.bev(s.w - 0.02, N.rail * 0.7, N.rail * 0.7, 0.006), frame(), [0, 0.12, 0], { name: "archery.fence.rail" });
  cordGrid(g, s.w - 0.04, 0.14 + N.rail * 0.35, N.h - 0.01, N.cord, N.mesh, N.cord, cord(), "archery.fence.cord");
  return g;
}

export function dividerModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  const D = RANGE.divider;
  const n = Math.max(1, Math.round(s.w / D.every));
  for (let i = 0; i <= n; i++) {
    const x = -s.w / 2 + D.foot / 2 + ((s.w - D.foot) / n) * i;
    put(g, G.bev(D.post, D.h, D.post, 0.008), post(), [x, D.h / 2, 0], { name: "archery.divider.post" });
    put(g, G.bev(D.foot, 0.035, Math.min(D.foot, s.d), 0.008), frame(), [x, 0.0175, 0], { name: "archery.divider.foot" });
    put(g, G.bev(D.post + 0.016, 0.03, D.post + 0.016, 0.006), rope(), [x, D.h + 0.015 + FLUSH, 0], { name: "archery.divider.cap" });
  }
  for (const y of [D.h - 0.07, D.low]) put(g, G.box(s.w - D.foot, D.rope, D.rope), rope(), [0, y, D.post / 2 + D.rope / 2 + FLUSH], { name: "archery.divider.rope" });
  return g;
}

export function panelModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  const P = RANGE.panel;
  const front = -s.d / 2 + P.depth;
  put(g, G.bev(s.w, 0.9, P.depth, 0.01), ink(), [0, P.y, -s.d / 2 + P.depth / 2], { name: "archery.panel" });
  const n = P.faces.length;
  const at = P.faces.map((r, k) => ({ r, x: -s.w / 2 + (s.w / n) * (k + 0.5) }));
  for (const f of at) {
    put(g, G.bev(f.r * 2 + 0.06, f.r * 2 + 0.06, 0.012, 0.004), boss(), [f.x, P.y + 0.06, front + 0.006 + FLUSH], { name: "archery.panel.board" });
    put(g, G.bev(0.12, 0.025, 0.006, 0.002), mat(T.rope, { rough: 0.4, metal: 0.5 }), [f.x, P.y - 0.36, front + 0.003 + FLUSH], { name: "archery.panel.plaque" });
  }
  const face = new THREE.Group();
  face.name = "archery.panel.faces";
  face.position.set(0, P.y + 0.06, front + 0.012 + 0.003 + 2 * FLUSH);
  g.add(face);
  facesAt(face, at.map((f) => ({ r: f.r, x: f.x, line: Math.max(0.0015, f.r * 0.007) })), `p:${s.w.toFixed(2)}`);
  return g;
}
