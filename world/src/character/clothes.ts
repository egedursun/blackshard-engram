import * as THREE from "three";
import type { Dress, Garment } from "./outfit";
import { wearExtras } from "./accessories";
import { patterned } from "./pattern";
import { DIM, softBox } from "./rig";
import { BOTTOMS, CUT, ONES, PATTERN, TOPS, type BottomCut, type OneCut, type TopCut, type Waist } from "./wear-rules";

export type Box = { m: THREE.Mesh; x: number; y: number; z: number; w: number; h: number; d: number };

export type Tailor = {
  joints: Record<string, THREE.Group>;
  dress: Dress;
  mat: (color: string, roughness: number) => THREE.MeshStandardMaterial;
  materials: THREE.MeshStandardMaterial[];
};

export type Cloth = { main: THREE.Material; light: THREE.Material; deep: THREE.Material; pop: THREE.Material; trim: THREE.Material; stripe: THREE.Material; stitch: THREE.Material; roll: THREE.Material };

const SIDES = ["L", "R"] as const;

export function boxOf(m: THREE.Mesh): Box {
  const g = m.geometry;
  if (!g.boundingBox) g.computeBoundingBox();
  const s = g.boundingBox!.getSize(new THREE.Vector3());
  return { m, x: m.position.x, y: m.position.y, z: m.position.z, w: s.x, h: s.y, d: s.z };
}

export function meshes(parent: THREE.Object3D, name: string): THREE.Mesh[] {
  return parent.children.filter((o): o is THREE.Mesh => (o as THREE.Mesh).isMesh && o.name === name);
}

export function one(parent: THREE.Object3D, name: string): Box | null {
  const m = meshes(parent, name)[0];
  return m ? boxOf(m) : null;
}

export function put(parent: THREE.Object3D, w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, name: string, bevel: number, shadow = true): THREE.Mesh {
  const m = new THREE.Mesh(softBox(w, h, d, bevel), mat);
  m.position.set(x, y, z);
  m.name = name;
  m.castShadow = shadow;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

export function face(front: number, d: number, out: number): number {
  return front + out - d / 2;
}

function bevelOf(b: Box): number {
  const g = b.m.geometry as THREE.BufferGeometry & { parameters?: { radius?: number } };
  return g.parameters?.radius ?? Math.min(b.w, b.h, b.d) * 0.18;
}

function shrunk(b: Box, by: number, mat: THREE.Material): void {
  const r = Math.min(bevelOf(b), (b.w - by) / 2 - 1e-3);
  b.m.geometry = softBox(b.w - by, b.h, b.d - by, r);
  b.m.material = mat;
}

export function clothOf(t: Tailor, g: Garment, rough: number): Cloth {
  const main = t.mat(g.color, rough);
  const light = t.mat(g.light, rough);
  const deep = t.mat(g.deep, rough);
  t.materials.push(main, light, deep);
  const bright = new THREE.Color(g.color).getHSL({ h: 0, s: 0, l: 0 }).l > CUT.contrast;
  const white = t.mat(`#${new THREE.Color(g.color).lerp(new THREE.Color(1, 1, 1), CUT.white / 1000).getHexString()}`, rough);
  const stitch = t.mat(CUT.stitch, rough);
  const roll = t.mat(`#${new THREE.Color(g.color).lerp(new THREE.Color(1, 1, 1), CUT.roll.light / 1000).getHexString()}`, rough);
  const trim = t.mat(`#${new THREE.Color(g.color).lerp(new THREE.Color(bright ? 0 : 0xffffff), CUT.trim / 1000).getHexString()}`, rough);
  t.materials.push(white, stitch, roll, trim);
  if (g.pattern !== "plain") {
    const P = PATTERN;
    const light = `#${new THREE.Color(g.color).lerp(new THREE.Color(bright ? 0 : 0xffffff), P.second / 1000).getHexString()}`;
    const mixed = (to: THREE.ColorRepresentation, permille: number) => `#${new THREE.Color(g.color).lerp(new THREE.Color(to), permille / 1000).getHexString()}`;
    if (g.pattern === "camo") patterned(main, "camo", mixed(0, P.shade), mixed(P.khaki, P.tint));
    else patterned(main, g.pattern, g.pattern === "checked" ? g.deep : light, light);
  }
  return { main, light, deep, pop: bright ? deep : light, trim, stripe: bright ? deep : white, stitch, roll: bright ? deep : roll };
}

function skinOf(t: Tailor): { skin: THREE.Material; shade: THREE.Material } {
  const hand = meshes(t.joints["hand.L"], "body.hand")[0];
  const neck = meshes(t.joints.neck, "body.neck")[0];
  return { skin: hand.material as THREE.Material, shade: neck.material as THREE.Material };
}

function sleeves(t: Tailor, cut: TopCut, c: Cloth): void {
  const { skin } = skinOf(t);
  for (const side of SIDES) {
    const ua = t.joints[`upperArm.${side}`];
    const fa = t.joints[`forearm.${side}`];
    const shoulder = meshes(ua, "body.shoulder")[0];
    if (shoulder) shoulder.material = cut.sleeve === "none" ? skin : c.main;
    const arm = one(ua, "body.upperArm");
    const elbow = one(fa, "body.elbow");
    const fore = one(fa, "body.forearm");
    const cuff = one(fa, "body.cuff");
    if (cut.sleeve === "long") {
      if (arm) arm.m.material = c.main;
      if (elbow) elbow.m.material = c.main;
      if (fore) fore.m.material = c.main;
      if (cuff) {
        cuff.m.removeFromParent();
        if (cut.cuff !== "none") {
          const K = CUT.cuff[cut.cuff];
          const low = cuff.y - cuff.h / 2;
          const ref = fore ?? cuff;
          const mat = cut.piping ? c.stripe : cut.cuff === "shirt" ? c.main : cut.cuff === "robe" ? c.trim : c.deep;
          put(fa, ref.w + K.grow, K.h, ref.d + K.grow, mat, cuff.x, low + K.h / 2, ref.z, "body.cuff", cut.cuff === "robe" ? 0.012 : 0.006);
          if (cut.cuff === "shirt") {
            const B = CUT.button;
            put(fa, B.s, B.s, B.d, c.pop, cuff.x, low + K.h / 2, ref.z + (ref.d + K.grow) / 2 + B.d / 2 - 0.001, "body.cuff", 0.002, false);
          }
        }
      }
      continue;
    }
    if (cuff) cuff.m.removeFromParent();
    if (elbow) shrunk(elbow, CUT.bare, skin);
    if (fore) shrunk(fore, CUT.bare, skin);
    if (!arm) continue;
    if (cut.sleeve === "none") {
      shrunk(arm, CUT.bare, skin);
      continue;
    }
    const top = arm.y + arm.h / 2;
    const len = arm.h * CUT.short;
    const r = bevelOf(arm);
    arm.m.geometry = softBox(arm.w, len, arm.d, r);
    arm.m.position.y = top - len / 2;
    arm.m.material = c.main;
    const H = CUT.hemBand;
    put(ua, arm.w + H.grow, H.h, arm.d + H.grow, c.deep, arm.x, top - len + H.h / 2, arm.z, "body.upperArm", 0.004);
    const rest = arm.h - len + r;
    put(ua, arm.w - CUT.bare, rest, arm.d - CUT.bare, skin, arm.x, top - arm.h + rest / 2, arm.z, "body.upperArm", Math.min(r, (arm.w - CUT.bare) / 2 - 1e-3));
  }
}

function collar(t: Tailor, cut: TopCut, c: Cloth, under: boolean): void {
  const chest = t.joints.chest;
  const C = one(chest, "body.chest");
  const N = one(chest, "body.collar");
  if (!C || !N) return;
  const top = C.y + C.h / 2;
  const front = C.z + C.d / 2;
  const back = C.z - C.d / 2;
  const low = N.y - N.h / 2;
  if (cut.collar === "crew" && !under) {
    const K = CUT.crew;
    N.m.removeFromParent();
    put(chest, N.w + K.grow, K.h, N.d + K.grow, c.deep, N.x, low + K.h / 2 - K.drop, N.z, "body.collar", 0.01);
  } else if (cut.collar === "rib") {
    const K = CUT.rib;
    if (!under) N.m.removeFromParent();
    put(chest, N.w + (under ? -K.grow / 2 : K.grow), K.h, N.d + (under ? -K.grow / 2 : K.grow), c.deep, N.x, low + K.h / 2 - K.drop, N.z, "body.collar", 0.012);
  } else if (cut.collar === "shirt") {
    const S = CUT.stand;
    const P = CUT.point;
    if (!under) {
      N.m.removeFromParent();
      put(chest, N.w + S.grow, N.h, N.d + S.grow, c.main, N.x, N.y, N.z, "body.collar", 0.01);
    }
    for (const sx of [-1, 1]) {
      const m = put(chest, P.w, P.h, P.d, cut.piping ? c.stripe : c.pop, sx * P.x, top - P.drop, face(front, P.d, under ? 0.004 : 0.003), "body.collar.point", 0.003);
      m.rotation.z = sx * P.tilt;
    }
  } else if (cut.collar === "hood") {
    const K = CUT.hood;
    if (!under) N.m.removeFromParent();
    const rimW = N.w + K.roll;
    const rimD = N.d + K.roll;
    put(chest, rimW, N.h + K.rim, rimD, c.deep, N.x, N.y + K.rim / 2, N.z - (under ? K.roll / 4 : 0), "body.collar", 0.014);
    const hy = top + K.h / 2 - K.sink;
    const hz = back + K.gap + K.d / 2;
    put(chest, C.w * K.w, K.h, K.d, c.main, 0, hy, hz, "body.hood", 0.016);
    put(chest, C.w * K.w - K.rim * 2, K.inner, K.d - K.rim, c.deep, 0, hy + K.h / 2 - K.inner / 2 + 0.001, hz, "body.hood", 0.002, false);
    const Wg = CUT.wing;
    const neck = one(t.joints.neck, "body.neck");
    const nw = neck ? neck.w / 2 : N.w / 2;
    for (const sx of [-1, 1]) put(chest, Wg.w, Wg.h, C.d * Wg.d, c.main, sx * (nw + Wg.out + Wg.w / 2), top + Wg.h / 2 - Wg.sink, back + (C.d * Wg.d) / 2 + K.gap, "body.hood", 0.012);
    const D = CUT.drape;
    const dz = back - D.out + D.d / 2;
    put(chest, C.w * D.w, D.h, D.d, c.main, 0, top - D.h / 2, dz, "body.hood", 0.012);
    put(chest, C.w * D.tip.w, D.tip.h, D.d, c.main, 0, top - D.h - D.tip.h / 2 + 0.012, dz, "body.hood", 0.012);
    put(chest, C.w * D.lining.w, D.lining.h, D.d, c.deep, 0, top - D.lining.h / 2, back - D.lining.out + D.d / 2, "body.hood", 0.008);
  } else if (cut.collar === "shawl") {
    const { shade, skin } = skinOf(t);
    const K = CUT.shawl;
    N.m.removeFromParent();
    put(chest, N.w + K.roll.grow, K.roll.h, N.d + K.roll.grow, c.trim, N.x, low + K.roll.h / 2, N.z, "body.collar", 0.014);
    for (const s of K.v) put(chest, C.w * s.w, s.h, K.d, s === K.v[0] ? shade : skin, 0, top - s.h / 2, face(front, K.d, 0.001), "body.top.inner", 0.001, false);
    const E = K.edge;
    const spine = t.joints.spine;
    const W = one(spine, "body.waist");
    const vLow = top - K.v[2].h;
    const y0 = C.y - C.h / 2;
    put(chest, E.w, vLow - y0, E.d, c.trim, E.x, (vLow + y0) / 2, face(front, E.d, 0.001), "body.top.inner", 0.001, false);
    if (W) put(spine, E.w, W.h, E.d, c.trim, E.x, W.y, face(W.z + W.d / 2, E.d, 0.001), "body.top.inner", 0.001, false);
    const L = K.lapel;
    for (const sx of [-1, 1]) {
      const m = put(chest, L.w, L.h, L.d, c.trim, sx * ((C.w * (K.v[0].w + K.v[2].w)) / 4 + L.w / 2), top - L.drop - L.h / 2, face(front, L.d, 0.003), "body.collar.lapel", 0.004);
      m.rotation.z = -sx * L.tilt;
    }
  } else if (cut.collar === "scoop" && !under) {
    const { shade, skin } = skinOf(t);
    N.m.material = shade;
    const K = CUT.scoop;
    for (const s of K.steps) put(chest, C.w * s.w, s.h, K.d, skin, 0, top - s.h / 2, face(front, K.d, 0.001), "body.top.inner", 0.001, false);
    put(chest, C.w * K.steps[0].w, K.back, K.d, skin, 0, top - K.back / 2, back + K.d / 2 - 0.001, "body.top.inner", 0.001, false);
    put(chest, C.w - 0.01, K.top, C.d - 0.004, skin, 0, top + K.top / 2 - 0.001, C.z, "body.top.inner", 0.001, false);
    const T = CUT.strap;
    for (const sx of [-1, 1]) put(chest, T.w, T.h, C.d + 0.004, c.main, sx * (C.w / 2) * T.x, top + T.h / 2 - 0.002, C.z, "body.top.strap", 0.003);
  }
}

function knit(t: Tailor, cut: TopCut, c: Cloth): void {
  const chest = t.joints.chest;
  const spine = t.joints.spine;
  const C = one(chest, "body.chest");
  const W = one(spine, "body.waist");
  if (!C || !W) return;
  const top = C.y + C.h / 2;
  if (cut.collar === "crew" || cut.collar === "rib") {
    const N = CUT.neckline;
    for (const st of N[cut.collar]) put(chest, C.w * st.w, st.h, N.d, c.deep, 0, top - st.h / 2, face(C.z + C.d / 2, N.d, 0.001), "body.top.inner", 0.001, false);
  }
  if (cut.band !== "rib" || cut.collar !== "rib") return;
  const K = CUT.cable;
  const lowest = top - N0(cut) - K.gap;
  for (const fx of K.x)
    for (const side of [1, -1]) {
      const x = fx * (C.w / 2 - K.w);
      const cz = side > 0 ? face(C.z + C.d / 2, K.d, 0.001) : C.z - C.d / 2 + K.d / 2 - 0.001;
      const wz = side > 0 ? face(W.z + W.d / 2, K.d, 0.001) : W.z - W.d / 2 + K.d / 2 - 0.001;
      const y0 = C.y - C.h / 2;
      put(chest, K.w, lowest - y0, K.d, c.deep, x, (lowest + y0) / 2, cz, "body.top.inner", 0.002, false);
      put(spine, K.w, W.h, K.d, c.deep, x, W.y, wz, "body.top.inner", 0.002, false);
    }
}

function N0(cut: TopCut): number {
  const steps = cut.collar === "crew" || cut.collar === "rib" ? CUT.neckline[cut.collar] : [];
  return Math.max(0, ...steps.map((s) => s.h));
}

function blazer(t: Tailor, top: TopCut, g: Garment, jacket: Garment): void {
  const B = CUT.blazer;
  const j = clothOf(t, jacket, 0.84);
  const shirt = clothOf(t, g, top.rough);
  const chest = t.joints.chest;
  const spine = t.joints.spine;
  const hips = t.joints.hips;
  const C = one(chest, "body.chest");
  const W = one(spine, "body.waist");
  const strip = one(chest, "body.top.inner");
  if (!C || !W || !strip) return;
  const top_ = C.y + C.h / 2;
  const front = C.z + C.d / 2;
  const L = B.lapel;
  for (const sx of [-1, 1]) {
    const m = put(chest, L.w, L.h, L.d, j.light, sx * (strip.w / 2 + L.w / 2 - L.gap), top_ - L.drop - L.h / 2, face(front, L.d, 0.003), "body.collar.lapel", 0.003);
    m.rotation.z = -sx * L.tilt;
  }
  const K = B.button;
  for (const dy of K.ys) put(spine, K.s, K.s, K.d, j.pop, strip.w / 2 + K.x, W.y + dy, face(W.z + W.d / 2, K.d, 0.0025), "body.top.button", 0.003, false);
  const hemBox = one(hips, "body.jacket.hem");
  const band = one(hips, "body.jacket.band");
  if (hemBox && band) {
    const H = B.hem;
    const topY = hemBox.y + hemBox.h / 2;
    const low = band.y - band.h / 2 - H.low;
    hemBox.m.geometry = softBox(hemBox.w, topY - low, hemBox.d, 0.012);
    hemBox.m.position.y = (topY + low) / 2;
    band.m.removeFromParent();
    put(hips, band.w, H.band, band.d, j.deep, band.x, low + H.band / 2, band.z, "body.jacket.band", 0.006, false);
    for (const strip2 of meshes(hips, "body.top.inner")) {
      const b = boxOf(strip2);
      const y1 = b.y + b.h / 2;
      strip2.geometry = softBox(b.w, y1 - low - H.band, b.d, 0.001);
      strip2.position.y = (y1 + low + H.band) / 2;
    }
  }
  const C2 = B.cuff;
  for (const side of SIDES) {
    const fa = t.joints[`forearm.${side}`];
    const cuff = one(fa, "body.cuff");
    const fore = one(fa, "body.forearm");
    if (!cuff || !fore) continue;
    cuff.m.removeFromParent();
    const low = cuff.y - cuff.h / 2 - C2.drop;
    const peek = top.sleeve === "long";
    put(fa, fore.w - (peek ? C2.narrow : -C2.narrow), C2.h, fore.d - (peek ? C2.narrow : -C2.narrow), peek ? (top.cuff === "rib" ? shirt.deep : shirt.main) : j.deep, cuff.x, low + C2.h / 2, fore.z, "body.cuff", 0.006);
  }
}

function front(t: Tailor, cut: TopCut, c: Cloth, under: boolean): void {
  const chest = t.joints.chest;
  const spine = t.joints.spine;
  const C = one(chest, "body.chest");
  const W = one(spine, "body.waist");
  if (!C || !W) return;
  const top = C.y + C.h / 2;
  const cf = C.z + C.d / 2;
  const wf = W.z + W.d / 2;
  if (cut.placket) {
    const P = CUT.placket;
    const B = CUT.button;
    const start = top - CUT.point.drop - CUT.point.h / 2;
    const ch = start - (C.y - C.h / 2);
    if (!under) {
      const strip = cut.piping ? c.stripe : c.pop;
      put(chest, P.w, ch, P.d, strip, 0, start - ch / 2, face(cf, P.d, 0.001), "body.top.inner", 0.001, false);
      put(spine, P.w, W.h, P.d, strip, 0, W.y, face(wf, P.d, 0.001), "body.top.inner", 0.001, false);
    }
    for (let y = start - B.gap / 2; y > C.y - C.h / 2 + B.s; y -= B.gap) put(chest, B.s, B.s, B.d, c.deep, 0, y, face(cf, B.d, 0.0025), "body.top.button", 0.002, false);
    for (let y = W.y + W.h / 2 - B.gap / 2; y > W.y - W.h / 2 + B.s; y -= B.gap) put(spine, B.s, B.s, B.d, c.deep, 0, y, face(wf, B.d, 0.0025), "body.top.button", 0.002, false);
  }
  if (cut.pocket === "chest" && !under) {
    const K = CUT.chestPocket;
    put(chest, K.w, K.h, K.d, cut.piping ? c.main : c.pop, (C.w / 2) * K.x, C.y + K.y, face(cf, K.d, 0.0015), "body.top.pocket", 0.003, false);
    if (cut.piping) put(chest, K.w, CUT.pipe.h / 2, K.d + 0.001, c.stripe, (C.w / 2) * K.x, C.y + K.y + K.h / 2 - CUT.pipe.h / 4, face(cf, K.d + 0.001, 0.002), "body.top.pocket", 0.001, false);
  }
  if (cut.pocket === "pouch" && !under) {
    const K = CUT.pouch;
    const h = W.h * K.h;
    const y = W.y - W.h / 2 + h / 2;
    put(spine, W.w * K.w, h, K.d, c.main, 0, y, face(wf, K.d, 0.003), "body.top.pocket", 0.004);
    put(spine, W.w * K.w - 0.004, K.lip, K.d + 0.002, c.deep, 0, y + h / 2 - K.lip / 2, face(wf, K.d + 0.002, 0.0035), "body.top.pocket", 0.002, false);
  }
  if (cut.strings) {
    const S = CUT.string;
    for (const sx of [-1, 1]) {
      const z = face(cf, S.d, under ? 0.003 : 0.002);
      put(chest, S.w, S.h, S.d, c.stripe, sx * S.x, top - S.h / 2 - 0.004, z, "body.top.string", 0.002, false);
      put(chest, S.w + 0.003, S.tip, S.d + 0.003, c.deep, sx * S.x, top - S.h - 0.004, z, "body.top.string", 0.002, false);
    }
  }
}

function hem(t: Tailor, cut: TopCut, c: Cloth): void {
  const hips = t.joints.hips;
  const hemBox = one(hips, "body.jacket.hem");
  const band = one(hips, "body.jacket.band");
  if (hemBox) hemBox.m.material = c.main;
  if (!band) return;
  band.m.removeFromParent();
  if (cut.band === "none" || !hemBox) return;
  const h = cut.band === "rib" ? CUT.band.rib : CUT.band.hem;
  const low = band.y - band.h / 2;
  put(hips, hemBox.w + CUT.band.grow, h, hemBox.d + CUT.band.grow, cut.piping ? c.stripe : c.deep, band.x, low + h / 2, band.z, "body.jacket.band", 0.006, cut.band === "rib");
}

function wearTop(t: Tailor, g: Garment, cut: TopCut | undefined = TOPS[g.piece]): void {
  if (!cut) return;
  const c = clothOf(t, g, cut.rough);
  for (const name of ["body.chest", "body.waist"]) for (const m of [...meshes(t.joints.chest, name), ...meshes(t.joints.spine, name)]) m.material = c.main;
  for (const j of [t.joints.chest, t.joints.spine, t.joints.hips]) for (const m of [...meshes(j, "body.top.inner"), ...meshes(j, "body.chest.panel")]) m.removeFromParent();
  hem(t, cut, c);
  sleeves(t, cut, c);
  collar(t, cut, c, false);
  front(t, cut, c, false);
  knit(t, cut, c);
}

function flushStrips(t: Tailor): void {
  const fronts: [THREE.Object3D, Box | null][] = [
    [t.joints.chest, one(t.joints.chest, "body.chest")],
    [t.joints.spine, one(t.joints.spine, "body.waist")],
    [t.joints.hips, one(t.joints.hips, "body.jacket.hem")],
  ];
  const P = CUT.placket;
  for (const [joint, part] of fronts) {
    if (!part) continue;
    for (const strip of meshes(joint, "body.top.inner")) {
      const b = boxOf(strip);
      strip.removeFromParent();
      const y0 = Math.max(b.y - b.h / 2, part.y - part.h / 2);
      const y1 = Math.min(b.y + b.h / 2, part.y + part.h / 2);
      put(joint, b.w, y1 - y0, P.d, strip.material as THREE.Material, b.x, (y0 + y1) / 2, face(part.z + part.d / 2, P.d, 0.0005), "body.top.inner", 0.001, false);
    }
  }
}

function patternJacket(t: Tailor, jacket: Garment): void {
  if (jacket.pattern === "plain") return;
  const j = clothOf(t, jacket, 0.84);
  const parts: [string, string][] = [["chest", "body.chest"], ["spine", "body.waist"], ["hips", "body.jacket.hem"]];
  for (const side of SIDES) parts.push([`upperArm.${side}`, "body.shoulder"], [`upperArm.${side}`, "body.upperArm"], [`forearm.${side}`, "body.forearm"]);
  for (const [joint, name] of parts) for (const m of meshes(t.joints[joint], name)) m.material = j.main;
}

function layerUnder(t: Tailor, g: Garment, jacket: Garment): void {
  const cut = TOPS[g.piece];
  if (!cut) return;
  const c = clothOf(t, g, cut.rough);
  flushStrips(t);
  collar(t, cut, c, true);
  front(t, cut, c, true);
  blazer(t, cut, g, jacket);
}

function bareLeg(t: Tailor, side: "L" | "R", from: number | null): void {
  const { skin } = skinOf(t);
  const th = t.joints[`thigh.${side}`];
  const sh = t.joints[`shin.${side}`];
  const T = one(th, "body.thigh");
  const K = one(sh, "body.knee");
  const S = one(sh, "body.shin");
  if (K) shrunk(K, CUT.bare, skin);
  if (S) shrunk(S, CUT.bare, skin);
  if (!T || from === null) return;
  if (from <= 0) {
    shrunk(T, CUT.bare, skin);
    return;
  }
  const top = T.y + T.h / 2;
  const r = bevelOf(T);
  const rest = T.h - from + r;
  T.m.geometry = softBox(T.w - CUT.bare, rest, T.d - CUT.bare, Math.min(r, (T.w - CUT.bare) / 2 - 1e-3));
  T.m.position.y = top - T.h + rest / 2;
  T.m.material = skin;
}

function hemBand(parent: THREE.Object3D, b: Box, at: number, h: number, grow: number, mat: THREE.Material, name: string): void {
  put(parent, b.w + grow, h, b.d + grow, mat, b.x, at + h / 2, b.z, name, 0.005);
}

function sideLine(parent: THREE.Object3D, b: Box, sx: number, w: number, d: number, mat: THREE.Material, name: string, y0: number, y1: number): void {
  put(parent, d, y1 - y0, w, mat, b.x + sx * (b.w / 2 + d / 2 - 0.0005), (y0 + y1) / 2, b.z, name, Math.min(d, w) / 2 - 1e-4, false);
}

function waistband(t: Tailor, cut: BottomCut, c: Cloth, hips: Box): void {
  const hipsJ = t.joints.hips;
  const band = one(hipsJ, "body.jacket.band");
  const hemBox = one(hipsJ, "body.jacket.hem");
  const below = band ? band.y - band.h / 2 : hemBox ? hemBox.y - hemBox.h / 2 : hips.y + hips.h / 2;
  const front = hips.z + hips.d / 2;
  if (cut.belt) {
    const B = CUT.belt;
    const y = below - B.below - B.h / 2;
    const leather = t.mat(B.leather, 0.5);
    const metal = t.mat(B.metal, 0.35);
    t.materials.push(leather, metal);
    put(hipsJ, hips.w + B.grow, B.h, hips.d + B.grow, leather, 0, y, hips.z, "body.bottom.belt", 0.004);
    put(hipsJ, B.buckle.w, B.buckle.h, B.buckle.d, metal, 0, y, front + B.grow / 2 + B.buckle.d / 2 - 0.002, "body.bottom.belt", 0.003);
    for (const fx of B.loop.xs) for (const sx of [-1, 1]) {
      put(hipsJ, B.loop.w, B.loop.h, B.loop.d, c.main, sx * fx * (hips.w / 2), y, front + B.grow / 2 + B.loop.d / 2 - 0.003, "body.bottom.belt", 0.002, false);
      put(hipsJ, B.loop.w, B.loop.h, B.loop.d, c.main, sx * fx * (hips.w / 2), y, hips.z - hips.d / 2 - B.grow / 2 - B.loop.d / 2 + 0.003, "body.bottom.belt", 0.002, false);
    }
  }
  if (cut.elastic) {
    const W = CUT.waistband;
    put(hipsJ, hips.w + W.grow, W.h, hips.d + W.grow, c.deep, 0, below - W.h / 2 + 0.002, hips.z, "body.bottom.waist", 0.006);
  }
  if (cut.cord) {
    const K = CUT.cord;
    for (const sx of [-1, 1]) {
      put(hipsJ, K.w, K.h, K.d, c.stripe, sx * K.x, below - K.h / 2 + 0.006, face(front, K.d, 0.002), "body.bottom.cord", 0.002, false);
      put(hipsJ, K.w + 0.003, K.tip, K.d + 0.003, c.deep, sx * K.x, below - K.h + 0.006, face(front, K.d + 0.003, 0.0035), "body.bottom.cord", 0.002, false);
    }
  }
  if (cut.pockets) {
    const F = CUT.frontPocket;
    for (const sx of [-1, 1]) {
      const m = put(hipsJ, F.w, F.h, F.d, cut.seam ? c.stitch : c.deep, sx * (hips.w / 2) * (1 - F.x), below - F.h / 2, face(front, F.d, 0.0008), "body.bottom.pocket", 0.001, false);
      m.rotation.z = -sx * F.tilt;
    }
  }
}

function skirt(t: Tailor, c: Cloth, T: Box, th: THREE.Object3D, hips: Box, joined?: Waist): void {
  const K = CUT.skirt;
  const hipsJ = t.joints.hips;
  const pivotY = th.position.y;
  const hipX = Math.abs(th.position.x);
  const half = hipX + T.x * Math.sign(th.position.x) + T.w / 2;
  const front = T.z + T.d / 2;
  const back = T.z - T.d / 2 - K.back;
  const len = T.h * K.len;
  const split = T.h * K.split;
  const drape = new THREE.Group();
  drape.name = "body.skirt";
  drape.position.set(0, pivotY, 0);
  hipsJ.add(drape);
  const widen = (y: number) => ((joined === "sash" ? 0 : K.flare) * y) / len;
  const upper = K.tiers - 1;
  const tier = split / upper;
  for (let i = 0; i < upper; i++) {
    const w = Math.min(hips.w, 2 * (half + widen(tier * (i + 1))));
    const d = T.d - K.recess;
    put(drape, w, tier + 0.01, d, c.main, 0, -tier * i - tier / 2, front - d / 2, "body.skirt", 0.012);
  }
  const P = K.pleat;
  const lowLen = T.h - split;
  const ext = len - T.h;
  const hemY = T.y - T.h / 2;
  const d = front - back;
  const drops: { side: "L" | "R"; x: number; drop: THREE.Group; hem: THREE.Group; inside: THREE.Group[] }[] = [];
  const gap = hipX - T.w / 2 + K.inset;
  const edge = joined === "sash" ? c.trim : c.deep;
  const hang = (parent: THREE.Object3D, w: number, x: number, pleats: number[], top = hemY) => {
    const drop = new THREE.Group();
    drop.name = "body.skirt.drop";
    drop.position.set(0, top + 0.003, 0);
    parent.add(drop);
    const h = top - hemY + ext + 0.003;
    put(drop, w, h, d, c.main, x, -h / 2, front - d / 2, "body.skirt", 0.008);
    for (const px of pleats) put(drop, P.w, h, P.d, c.deep, px, -h / 2, face(front, P.d, 0.0008), "body.skirt", 0.001, false);
    const hem = new THREE.Group();
    hem.name = "body.skirt.drop";
    hem.position.set(0, hemY - ext, 0);
    parent.add(hem);
    put(hem, w + 0.002, K.band, d + 0.002, edge, x, K.band / 2, front + 0.001 - (d + 0.002) / 2, "body.skirt", 0.004, false);
    return { drop, hem };
  };
  for (const side of SIDES) {
    const sx = side === "L" ? 1 : -1;
    const leg = t.joints[`thigh.${side}`];
    const inner = -sx * (T.w / 2 - T.x * sx - K.inset);
    const outer = sx * (half - hipX + widen(len));
    const w = Math.abs(outer - inner);
    const cx = (outer + inner) / 2;
    const y0 = T.y + T.h / 2 - split + 0.005;
    put(leg, w, lowLen + 0.005, d, c.main, cx, y0 - (lowLen + 0.005) / 2, front - d / 2, "body.skirt", 0.01);
    const xs = joined === "sash" ? [] : Array.from({ length: P.n }, (_, i) => inner + ((outer - inner) * (i + 0.5)) / P.n);
    for (const x of xs) put(leg, P.w, lowLen, P.d, c.deep, x, y0 - lowLen / 2, face(front, P.d, 0.0008), "body.skirt", 0.001, false);
    const wrap = joined === "sash" && side === "L" ? CUT.shawl.edge.x - leg.position.x : null;
    if (wrap !== null) {
      const E = CUT.shawl.edge;
      put(leg, E.w, lowLen + 0.005, E.d, c.trim, wrap, y0 - (lowLen + 0.005) / 2, face(front, E.d, 0.0008), "body.skirt", 0.001, false);
    }
    const g = { side, x: cx, ...hang(leg, w, cx, xs), inside: [] as THREE.Group[] };
    if (wrap !== null) put(g.drop, CUT.shawl.edge.w, ext + 0.003, CUT.shawl.edge.d, c.trim, wrap, -(ext + 0.003) / 2, face(front, CUT.shawl.edge.d, 0.0008), "body.skirt", 0.001, false);
    if (gap > 0.002) {
      const span = gap - K.seam / 2;
      const body = new THREE.Group();
      body.position.set(inner, 0, 0);
      g.drop.add(body);
      put(body, span, K.notch + ext, d, c.main, -sx * (span / 2), (K.notch - ext) / 2, front - d / 2, "body.skirt", K.seam / 2);
      const rim = new THREE.Group();
      rim.position.set(inner, 0, 0);
      g.hem.add(rim);
      put(rim, span, K.band, d + 0.002, edge, -sx * (span / 2), K.band / 2, front + 0.001 - (d + 0.002) / 2, "body.skirt", 0.002, false);
      const B = K.backing;
      const cover = new THREE.Group();
      cover.position.set(inner, 0, 0);
      leg.add(cover);
      const bw = span + B.w / 2;
      put(cover, bw, lowLen, B.d, c.main, -sx * (span - B.w / 2) / 2, y0 - lowLen / 2, back - B.d / 2 + B.sink, "body.skirt", 0.001);
      g.inside.push(body, rim, cover);
    }
    drops.push(g);
  }
  const rest = 2 * hipX - T.w - 2 * K.seam;
  const fill: THREE.Mesh[] = [];
  const middle = new THREE.Group();
  middle.name = "body.skirt";
  middle.position.copy(drape.position);
  hipsJ.add(middle);
  if (gap > 0.002) {
    const fl = lowLen - K.notch;
    const y0 = T.y + T.h / 2 - split;
    fill.push(put(middle, 2 * gap + 0.004, fl, d, c.main, 0, y0 - fl / 2, front - d / 2, "body.skirt", 0.004));
  }
  const knee = (j: THREE.Object3D) => new THREE.Vector3(0, T.y - T.h / 2, 0).applyEuler(j.rotation).add(j.position);
  const W = K.waist;
  const band = one(hipsJ, "body.jacket.band");
  const below = band ? band.y - band.h / 2 : hips.y + hips.h / 2;
  if (!joined) put(hipsJ, hips.w + W.grow, W.h, hips.d + W.grow, c.deep, 0, below - W.h / 2 + 0.002, hips.z, "body.bottom.waist", 0.006);
  const L = t.joints["thigh.L"];
  const R = t.joints["thigh.R"];
  const base = drape.updateMatrixWorld.bind(drape);
  drape.updateMatrixWorld = (force?: boolean) => {
    drape.rotation.x = Math.min(L.rotation.x, R.rotation.x);
    base(force);
  };
  const D = K.drop;
  const at = (j: string, local?: THREE.Vector3) => inHips(hipsJ, t.joints[j], local);
  const room = (side: "L" | "R") => {
    const o = side === "L" ? "R" : "L";
    const mine = at(`thigh.${side}`, new THREE.Vector3((side === "L" ? 1 : -1) * D.out, hemY - ext / 2, 0));
    const near = Math.min(
      gapTo(mine, at(`thigh.${o}`), at(`shin.${o}`)),
      gapTo(mine, at(`shin.${o}`), at(`foot.${o}`)),
      gapTo(mine, at(`foot.${o}`, new THREE.Vector3(0, D.sole.y, D.sole.heel)), at(`foot.${o}`, new THREE.Vector3(0, D.sole.y, D.sole.toe))),
      gapTo(mine, at("forearm.L"), at("hand.L")) - D.arm,
      gapTo(mine, at("forearm.R"), at("hand.R")) - D.arm,
    );
    return Math.max(0, Math.min(1, (near - D.near) / (D.far - D.near)));
  };
  const open = () => {
    const space = Math.abs(knee(L).x - knee(R).x) - T.w - 2 * K.seam;
    const spread = 1 - Math.abs(L.rotation.x - R.rotation.x) / K.part;
    return Math.max(0, Math.min(1, space / rest, spread));
  };
  const narrow = (o: THREE.Object3D, k: number) => {
    o.scale.x = Math.max(k, 1e-3);
    o.visible = k > 0.05;
  };
  for (const g of drops) {
    const first = g.drop.updateMatrixWorld.bind(g.drop);
    g.drop.updateMatrixWorld = (force?: boolean) => {
      const k = room(g.side);
      g.drop.scale.y = Math.max(k, 1e-3);
      g.drop.visible = k > 0.05;
      g.hem.position.y = hemY - ext * k;
      const wide = open();
      for (const o of g.inside) narrow(o, wide);
      first(force);
    };
  }
  const mid = middle.updateMatrixWorld.bind(middle);
  middle.updateMatrixWorld = (force?: boolean) => {
    middle.rotation.x = (L.rotation.x + R.rotation.x) / 2;
    const k = open();
    for (const m of fill) narrow(m, k);
    mid(force);
  };
}

function inHips(top: THREE.Object3D, j: THREE.Object3D, local?: THREE.Vector3): THREE.Vector3 {
  const p = local ? local.clone() : new THREE.Vector3();
  const q = new THREE.Quaternion();
  for (let o: THREE.Object3D | null = j; o && o !== top; o = o.parent) p.applyQuaternion(q.setFromEuler(o.rotation)).add(o.position);
  return p;
}

function gapTo(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): number {
  const ab = b.clone().sub(a);
  const t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / Math.max(ab.lengthSq(), 1e-9)));
  return a.clone().addScaledVector(ab, t).distanceTo(p);
}

function wearBottom(t: Tailor, g: Garment, cut: BottomCut | undefined = BOTTOMS[g.piece], joined?: Waist): void {
  if (!cut) return;
  const c = clothOf(t, g, cut.rough);
  const hips = one(t.joints.hips, "body.hips");
  if (hips) hips.m.material = c.main;
  const back = hips ? hips.z - hips.d / 2 : 0;
  if (hips && cut.pockets) {
    const P = CUT.backPocket;
    for (const sx of [-1, 1]) {
      const x = sx * (hips.w / 2) * P.x;
      const y = hips.y - hips.h / 2 + P.y;
      put(t.joints.hips, P.w + P.edge, P.h + P.edge, P.d, cut.seam ? c.stitch : c.deep, x, y, back - 0.0005 + P.d / 2, "body.bottom.pocket", 0.002, false);
      put(t.joints.hips, P.w, P.h, P.d, c.deep, x, y, back - 0.001 + P.d / 2, "body.bottom.pocket", 0.002, false);
    }
  }
  if (hips) waistband(t, cut, c, hips);
  for (const side of SIDES) {
    const sx = side === "L" ? 1 : -1;
    const th = t.joints[`thigh.${side}`];
    const sh = t.joints[`shin.${side}`];
    const T = one(th, "body.thigh");
    const K = one(sh, "body.knee");
    const S = one(sh, "body.shin");
    if (!T || !S) continue;
    const top = T.y + T.h / 2;
    if (cut.leg === "short") {
      const len = T.h * CUT.shorts;
      bareLeg(t, side, len - bevelOf(T));
      put(th, T.w, len, T.d, c.main, T.x, top - len / 2, T.z, "body.thigh", bevelOf(T));
      hemBand(th, T, top - len, CUT.roll.h, CUT.roll.grow / 2, c.roll, "body.thigh");
      if (cut.seam) sideLine(th, T, sx, CUT.seam.w, CUT.seam.d, c.stitch, "body.bottom.seam", top - len + CUT.roll.h, top - 0.01);
      continue;
    }
    if (cut.leg === "skirt") {
      const under = T.h * CUT.skirt.split;
      bareLeg(t, side, under - bevelOf(T));
      put(th, T.w, under, T.d, c.main, T.x, top - under / 2, T.z, "body.thigh", bevelOf(T));
      if (side === "L" && hips) skirt(t, c, T, th, hips, joined);
      continue;
    }
    if (cut.leg === "tight") {
      const G = CUT.tight;
      shrunk(T, G.thigh, c.main);
      if (K) shrunk(K, G.knee, c.main);
      shrunk(S, G.shin, c.main);
      if (cut.ankle) {
        const { skin } = skinOf(t);
        const sTop = S.y + S.h / 2;
        const len = S.h - CUT.ankle;
        S.m.geometry = softBox(S.w - G.shin, len, S.d - G.shin, Math.min(bevelOf(S), (S.w - G.shin) / 2 - 1e-3));
        S.m.position.y = sTop - len / 2;
        const a = CUT.ankle + 0.01;
        put(sh, S.w - CUT.bare - G.shin, a, S.d - CUT.bare - G.shin, skin, S.x, sTop - S.h + a / 2, S.z, "body.shin", 0.01);
      }
      continue;
    }
    T.m.material = c.main;
    if (K) K.m.material = c.main;
    S.m.material = c.main;
    const low = S.y - S.h / 2;
    if (cut.hem === "roll") hemBand(sh, S, low, CUT.roll.h, CUT.roll.grow, c.roll, "body.shin");
    if (cut.hem === "pipe") hemBand(sh, S, low, CUT.pipe.h, CUT.pipe.grow, c.stripe, "body.shin");
    if (cut.hem === "rib") {
      const R = CUT.ribHem;
      hemBand(sh, S, low, R.h, R.grow, c.deep, "body.shin");
      hemBand(sh, S, low + R.h - 0.002, R.puff.h, R.puff.grow, c.main, "body.shin");
    }
    if (cut.stripe) {
      const L = CUT.stripe;
      sideLine(th, T, sx, L.w, L.d, c.stripe, "body.bottom.stripe", T.y - T.h / 2 + 0.01, top - 0.01);
      sideLine(sh, S, sx, L.w, L.d, c.stripe, "body.bottom.stripe", low + (cut.hem === "rib" ? CUT.ribHem.h : 0.01), S.y + S.h / 2 - 0.01);
    }
    if (cut.crease) {
      const L = CUT.crease;
      put(th, L.w, T.h - 0.03, L.d, c.light, T.x, T.y, face(T.z + T.d / 2, L.d, 0.0006), "body.bottom.crease", 0.0005, false);
      put(sh, L.w, S.h - 0.02, L.d, c.light, S.x, S.y, face(S.z + S.d / 2, L.d, 0.0006), "body.bottom.crease", 0.0005, false);
    }
    if (cut.seam) {
      const L = CUT.seam;
      sideLine(th, T, sx, L.w, L.d, c.stitch, "body.bottom.seam", T.y - T.h / 2 + 0.01, top - 0.01);
      sideLine(sh, S, sx, L.w, L.d, c.stitch, "body.bottom.seam", low + CUT.roll.h, S.y + S.h / 2 - 0.01);
    }
  }
}

function waistOf(t: Tailor, g: Garment, cut: OneCut): void {
  const hipsJ = t.joints.hips;
  const hips = one(hipsJ, "body.hips");
  if (!hips) return;
  const c = clothOf(t, g, cut.bottom.rough);
  const band = one(hipsJ, "body.jacket.band");
  const below = band ? band.y - band.h / 2 : hips.y + hips.h / 2;
  const front = hips.z + hips.d / 2;
  const K = CUT.oneWaist;
  if (cut.waist === "seam") {
    put(hipsJ, hips.w + K.seam.grow, K.seam.h, hips.d + K.seam.grow, c.deep, 0, below - K.seam.h / 2 + 0.002, hips.z, "body.bottom.waist", 0.003);
    return;
  }
  if (cut.waist === "belt") {
    const B = K.belt;
    const y = below - B.h / 2 + 0.002;
    put(hipsJ, hips.w + B.grow, B.h, hips.d + B.grow, c.deep, 0, y, hips.z, "body.bottom.waist", 0.006);
    put(hipsJ, B.buckle.w, B.buckle.h, B.buckle.d, c.pop, 0, y, face(front + B.grow / 2, B.buckle.d, 0.003), "body.bottom.belt", 0.003, false);
    return;
  }
  const S = K.sash;
  const y = below - S.h / 2 + 0.002;
  put(hipsJ, hips.w + S.grow, S.h, hips.d + S.grow, c.main, 0, y, hips.z, "body.bottom.waist", 0.012);
  const kz = front + S.grow / 2;
  put(hipsJ, S.knot.w, S.knot.h, S.knot.d, c.trim, S.knot.x, y, face(kz, S.knot.d, 0.003), "body.bottom.belt", 0.006, false);
  const low = hips.y - hips.h / 2;
  const tail = Math.min(S.tail.h, y - S.knot.h / 2 - low);
  for (const sx of [-1, 1]) {
    const m = put(hipsJ, S.tail.w, tail, S.tail.d, c.main, S.knot.x + sx * S.tail.gap, y - S.knot.h / 2 - tail / 2 + 0.004, face(front, S.tail.d, 0.001), "body.bottom.belt", 0.004, false);
    m.rotation.z = sx * S.tail.tilt;
  }
}

function tie(t: Tailor, g: Garment): void {
  const chest = t.joints.chest;
  const spine = t.joints.spine;
  const C = one(chest, "body.chest");
  const W = one(spine, "body.waist");
  if (!C || !W) return;
  const c = clothOf(t, g, 0.6);
  const K = CUT.tie;
  const top = C.y + C.h / 2;
  const cf = C.z + C.d / 2;
  const wf = W.z + W.d / 2;
  const ky = top - K.knot.drop - K.knot.h / 2;
  put(chest, K.knot.w, K.knot.h, K.knot.d, c.deep, 0, ky, face(cf, K.knot.d, 0.003), "body.tie", 0.004, false);
  const y0 = C.y - C.h / 2;
  const upper = ky - K.knot.h / 2 - y0;
  put(chest, K.blade.w, upper, K.blade.d, c.main, 0, y0 + upper / 2, face(cf, K.blade.d, 0.0025), "body.tie", 0.002, false);
  const lower = W.h - K.tip / 2;
  put(spine, K.blade.wide, lower, K.blade.d, c.main, 0, W.y + W.h / 2 - lower / 2, face(wf, K.blade.d, 0.0025), "body.tie", 0.002, false);
  const tip = put(spine, K.tip, K.tip, K.blade.d, c.main, 0, W.y + W.h / 2 - lower, face(wf, K.blade.d, 0.0025), "body.tie", 0.002, false);
  tip.rotation.z = Math.PI / 4;
}

function footOf(t: Tailor, side: "L" | "R"): { ft: THREE.Object3D; shoe: Box; ground: number } | null {
  const ft = t.joints[`foot.${side}`];
  const shoe = one(ft, "body.shoe");
  const sole = one(ft, "body.sole");
  if (!shoe || !sole) return null;
  shoe.m.removeFromParent();
  sole.m.removeFromParent();
  return { ft, shoe, ground: sole.y - sole.h / 2 };
}

function skinFoot(t: Tailor, ft: THREE.Object3D, shoe: Box, ground: number, narrow: number, h: number, short: number, lift = 0): THREE.Mesh {
  const { skin } = skinOf(t);
  return put(ft, shoe.w - narrow, h, shoe.d - short, skin, 0, ground + lift + h / 2, shoe.z - short / 2, "body.foot", 0.014);
}

function shoes(t: Tailor, g: Garment, legs: BottomCut | undefined): void {
  const K = CUT.shoes;
  const piece = g.piece;
  if (piece === "trainers") return;
  const rough = piece === "dress_shoes" ? K.dress.rough : piece === "boots" ? K.boots.rough : piece === "heels" ? K.heels.rough : piece === "sandals" ? K.sandals.rough : K.slippers.rough;
  const c = clothOf(t, g, rough);
  const { shade } = skinOf(t);
  for (const side of SIDES) {
    const f = footOf(t, side);
    if (!f) continue;
    const { ft, shoe, ground } = f;
    const back = shoe.z - shoe.d / 2;
    const toe = shoe.z + shoe.d / 2;
    if (piece === "barefoot") {
      const B = K.bare;
      const foot = skinFoot(t, ft, shoe, ground, B.narrow, B.h, B.short);
      const fb = boxOf(foot);
      put(ft, fb.w - 0.006, B.toe.h, B.toe.d, shade, 0, ground + B.h + B.toe.h / 2 - 0.004, fb.z + fb.d / 2 - B.toe.d / 2 - 0.004, "body.foot", 0.002, false);
      continue;
    }
    if (piece === "dress_shoes") {
      const D = K.dress;
      const soleM = t.mat(D.sole.color, 0.5);
      t.materials.push(soleM);
      put(ft, shoe.w + D.sole.grow, D.sole.h, shoe.d + D.sole.grow, soleM, 0, ground + D.sole.h / 2, shoe.z, "body.sole", 0.005);
      put(ft, shoe.w + D.sole.grow, D.heel.h, D.heel.d, soleM, 0, ground + D.heel.h / 2, back + D.heel.d / 2 - D.sole.grow / 2, "body.sole", 0.004);
      const y0 = ground + D.sole.h;
      put(ft, shoe.w - D.narrow, D.h, shoe.d, c.main, 0, y0 + D.h / 2, shoe.z, "body.shoe", 0.02);
      put(ft, shoe.w - D.narrow + 0.001, D.cap.d, D.cap.d, c.deep, 0, y0 + D.h - D.cap.d / 2, toe - D.cap.at, "body.shoe", 0.001, false);
      for (let i = 0; i < D.lace.n; i++) put(ft, D.lace.w, D.lace.h, D.lace.d, c.deep, 0, y0 + D.h + D.lace.h / 2 - 0.001, back + shoe.d * D.lace.from + i * D.lace.gap, "body.shoe", 0.001, false);
      continue;
    }
    if (piece === "boots") {
      const B = K.boots;
      const soleM = t.mat(B.sole.color, 0.8);
      t.materials.push(soleM);
      put(ft, shoe.w + B.sole.grow, B.sole.h, shoe.d + B.sole.grow, soleM, 0, ground + B.sole.h / 2, shoe.z, "body.sole", 0.006);
      const y0 = ground + B.sole.h;
      const h = B.top - y0;
      put(ft, shoe.w, h, shoe.d, c.main, 0, y0 + h / 2, shoe.z, "body.shoe", 0.022);
      put(ft, B.tab.w, B.tab.h, B.tab.d, c.deep, 0, B.top - B.tab.h / 2, back - B.tab.d / 2 + 0.002, "body.shoe", 0.002, false);
      if (legs?.leg === "full") continue;
      const sh = t.joints[`shin.${side}`];
      const parts = meshes(sh, "body.shin").map(boxOf);
      if (!parts.length) continue;
      const low = Math.min(...parts.map((b) => b.y - b.h / 2));
      const w = Math.max(...parts.map((b) => b.w)) + B.shaft.grow;
      const d = Math.max(...parts.map((b) => b.d)) + B.shaft.grow;
      const S = parts[0];
      put(sh, w, B.shaft.h, d, c.main, S.x, low + B.shaft.h / 2, S.z, "body.shin", 0.012);
      put(sh, w + B.collar.grow, B.collar.h, d + B.collar.grow, c.deep, S.x, low + B.shaft.h - B.collar.h / 2, S.z, "body.shin", 0.006);
      for (let i = 0; i < B.lace.n; i++) put(sh, B.lace.s, B.lace.s, B.lace.d, c.pop, S.x, low + B.lace.from + i * B.lace.gap, face(S.z + d / 2, B.lace.d, 0.0015), "body.shin", 0.002, false);
      continue;
    }
    if (piece === "heels") {
      const H = K.heels;
      const heel = t.mat(H.heel, 0.4);
      t.materials.push(heel);
      skinFoot(t, ft, shoe, ground, H.foot.narrow, H.foot.h, H.foot.short, H.foot.lift);
      put(ft, shoe.w - H.vamp.narrow, H.vamp.h, H.vamp.d, c.main, 0, ground + H.vamp.lift + H.vamp.h / 2, toe - H.vamp.d / 2, "body.shoe", 0.014);
      put(ft, shoe.w - H.vamp.narrow + 0.002, H.vamp.lift, H.vamp.d, heel, 0, ground + H.vamp.lift / 2, toe - H.vamp.d / 2, "body.sole", 0.003);
      put(ft, shoe.w - H.cup.narrow, H.cup.h, H.cup.d, c.main, 0, ground + H.cup.lift + H.cup.h / 2, back + H.cup.d / 2, "body.shoe", 0.012);
      put(ft, H.post.w, H.cup.lift, H.post.d, heel, 0, ground + H.cup.lift / 2, back + H.post.at, "body.sole", 0.004);
      continue;
    }
    if (piece === "sandals") {
      const S = K.sandals;
      const soleM = t.mat(S.sole.color, 0.7);
      t.materials.push(soleM);
      put(ft, shoe.w + 0.006, S.sole.h, shoe.d + 0.006, soleM, 0, ground + S.sole.h / 2, shoe.z, "body.sole", 0.006);
      const foot = boxOf(skinFoot(t, ft, shoe, ground, S.foot.narrow, S.foot.h, S.foot.short, S.sole.h));
      for (const st of S.straps) put(ft, foot.w + S.grow, foot.h + S.grow / 2, st.d, c.main, 0, foot.y + S.grow / 4, back + shoe.d * st.at + st.d / 2, "body.shoe", 0.004);
      continue;
    }
    const P = K.slippers;
    put(ft, shoe.w + 0.006, P.sole.h, shoe.d + 0.006, c.light, 0, ground + P.sole.h / 2, shoe.z, "body.sole", 0.008);
    skinFoot(t, ft, shoe, ground, P.foot.narrow, P.foot.h, P.foot.short, P.sole.h);
    const td = shoe.d * P.toe.share;
    put(ft, shoe.w + P.toe.grow - 0.006, P.toe.h, td, c.main, 0, ground + P.sole.h + P.toe.h / 2 - 0.002, toe - td / 2, "body.shoe", 0.02);
  }
}

function split(parent: THREE.Object3D, b: Box, y: number, low: THREE.Material): void {
  const top = b.y + b.h / 2;
  const bottom = b.y - b.h / 2;
  if (y <= bottom + 1e-3) return;
  if (y >= top - 1e-3) {
    b.m.material = low;
    return;
  }
  const r = Math.min(bevelOf(b), (top - y) / 2 - 1e-4, (y - bottom) / 2 - 1e-4);
  b.m.geometry = softBox(b.w, top - y, b.d, r);
  b.m.position.y = (top + y) / 2;
  put(parent, b.w, y - bottom, b.d, low, b.x, (y + bottom) / 2, b.z, b.m.name, r);
}

function socks(t: Tailor, g: Garment): void {
  const { skin } = skinOf(t);
  const c = clothOf(t, g, CUT.socks.rough);
  const K = CUT.socks;
  const bare = (o: THREE.Object3D, name: string) => meshes(o, name).filter((m) => m.material === skin).map(boxOf);
  for (const side of SIDES) {
    const ft = t.joints[`foot.${side}`];
    for (const f of bare(ft, "body.foot")) f.m.material = c.main;
    const sh = t.joints[`shin.${side}`];
    const th = t.joints[`thigh.${side}`];
    const all = meshes(sh, "body.shin").map(boxOf);
    if (!all.length) continue;
    const low = Math.min(...all.map((b) => b.y - b.h / 2));
    const over = g.piece === "over_knee_socks";
    const up = over ? Infinity : low + (g.piece === "long_socks" ? K.long_socks : K.short_socks);
    const shins = bare(sh, "body.shin");
    for (const b of shins) split(sh, b, up, c.main);
    const ribAt = (parent: THREE.Object3D, b: Box, y: number) => put(parent, b.w + K.rib.grow, K.rib.h, b.d + K.rib.grow, c.deep, b.x, y - K.rib.h / 2, b.z, "body.sock", 0.004);
    if (!over) {
      const at = shins.find((b) => b.y - b.h / 2 <= up && b.y + b.h / 2 >= up);
      if (at) ribAt(sh, at, up);
      continue;
    }
    for (const k of bare(sh, "body.knee")) k.m.material = c.main;
    const T = bare(th, "body.thigh").find((b) => b.y - b.h / 2 < -DIM.thigh + 0.05);
    if (!T) continue;
    const y = T.y - T.h / 2 + K.over_knee_socks;
    split(th, T, y, c.main);
    ribAt(th, T, y);
  }
}

export function clothe(t: Tailor): void {
  const D = t.dress;
  const O = D.one ? ONES[D.one.piece] : undefined;
  if (D.one && O) {
    wearTop(t, D.one, O.top);
    wearBottom(t, D.one, O.bottom, O.waist);
    waistOf(t, D.one, O);
  }
  if (D.top && !D.outer) wearTop(t, D.top);
  else if (D.top && D.outer) layerUnder(t, D.top, D.outer);
  if (D.outer) patternJacket(t, D.outer);
  if (D.bottom) wearBottom(t, D.bottom);
  for (const x of D.extras) if (x.piece === "tie") tie(t, x);
  wearExtras(t, D);
  shoes(t, D.shoes, O ? O.bottom : D.bottom ? BOTTOMS[D.bottom.piece] : undefined);
  if (D.socks) socks(t, D.socks);
}
