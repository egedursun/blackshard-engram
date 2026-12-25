import * as THREE from "three";
import type { Dress, Garment } from "./outfit";
import { softBox } from "./rig";
import { CUT, TOPS, type TopCut } from "./wear-rules";

type Box = { m: THREE.Mesh; x: number; y: number; z: number; w: number; h: number; d: number };

export type Tailor = {
  joints: Record<string, THREE.Group>;
  dress: Dress;
  mat: (color: string, roughness: number) => THREE.MeshStandardMaterial;
  materials: THREE.MeshStandardMaterial[];
};

type Cloth = { main: THREE.Material; light: THREE.Material; deep: THREE.Material; pop: THREE.Material; stripe: THREE.Material };

const SIDES = ["L", "R"] as const;

function boxOf(m: THREE.Mesh): Box {
  const g = m.geometry;
  if (!g.boundingBox) g.computeBoundingBox();
  const s = g.boundingBox!.getSize(new THREE.Vector3());
  return { m, x: m.position.x, y: m.position.y, z: m.position.z, w: s.x, h: s.y, d: s.z };
}

function meshes(parent: THREE.Object3D, name: string): THREE.Mesh[] {
  return parent.children.filter((o): o is THREE.Mesh => (o as THREE.Mesh).isMesh && o.name === name);
}

function one(parent: THREE.Object3D, name: string): Box | null {
  const m = meshes(parent, name)[0];
  return m ? boxOf(m) : null;
}

function put(parent: THREE.Object3D, w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, name: string, bevel: number, shadow = true): THREE.Mesh {
  const m = new THREE.Mesh(softBox(w, h, d, bevel), mat);
  m.position.set(x, y, z);
  m.name = name;
  m.castShadow = shadow;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function face(front: number, d: number, out: number): number {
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

function clothOf(t: Tailor, g: Garment, rough: number): Cloth {
  const main = t.mat(g.color, rough);
  const light = t.mat(g.light, rough);
  const deep = t.mat(g.deep, rough);
  t.materials.push(main, light, deep);
  const bright = new THREE.Color(g.color).getHSL({ h: 0, s: 0, l: 0 }).l > CUT.contrast;
  const white = t.mat(`#${new THREE.Color(g.color).lerp(new THREE.Color(1, 1, 1), CUT.white / 1000).getHexString()}`, rough);
  t.materials.push(white);
  return { main, light, deep, pop: bright ? deep : light, stripe: bright ? deep : white };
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
          put(fa, ref.w + K.grow, K.h, ref.d + K.grow, cut.cuff === "shirt" ? c.main : c.deep, cuff.x, low + K.h / 2, ref.z, "body.cuff", 0.006);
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
      const m = put(chest, P.w, P.h, P.d, c.pop, sx * P.x, top - P.drop, face(front, P.d, under ? 0.004 : 0.003), "body.collar.point", 0.003);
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
      put(chest, P.w, ch, P.d, c.pop, 0, start - ch / 2, face(cf, P.d, 0.001), "body.top.inner", 0.001, false);
      put(spine, P.w, W.h, P.d, c.pop, 0, W.y, face(wf, P.d, 0.001), "body.top.inner", 0.001, false);
    }
    for (let y = start - B.gap / 2; y > C.y - C.h / 2 + B.s; y -= B.gap) put(chest, B.s, B.s, B.d, c.deep, 0, y, face(cf, B.d, 0.0025), "body.top.button", 0.002, false);
    for (let y = W.y + W.h / 2 - B.gap / 2; y > W.y - W.h / 2 + B.s; y -= B.gap) put(spine, B.s, B.s, B.d, c.deep, 0, y, face(wf, B.d, 0.0025), "body.top.button", 0.002, false);
  }
  if (cut.pocket === "chest" && !under) {
    const K = CUT.chestPocket;
    put(chest, K.w, K.h, K.d, c.pop, (C.w / 2) * K.x, C.y + K.y, face(cf, K.d, 0.0015), "body.top.pocket", 0.003, false);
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
  put(hips, hemBox.w + CUT.band.grow, h, hemBox.d + CUT.band.grow, c.deep, band.x, low + h / 2, band.z, "body.jacket.band", 0.006, cut.band === "rib");
}

function wearTop(t: Tailor, g: Garment): void {
  const cut = TOPS[g.piece];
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

function layerUnder(t: Tailor, g: Garment, jacket: Garment): void {
  const cut = TOPS[g.piece];
  if (!cut) return;
  const c = clothOf(t, g, cut.rough);
  flushStrips(t);
  collar(t, cut, c, true);
  front(t, cut, c, true);
  blazer(t, cut, g, jacket);
}

export function clothe(t: Tailor): void {
  const D = t.dress;
  if (D.one) return;
  if (D.top && !D.outer) wearTop(t, D.top);
  else if (D.top && D.outer) layerUnder(t, D.top, D.outer);
}
