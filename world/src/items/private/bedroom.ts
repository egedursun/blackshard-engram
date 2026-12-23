import * as THREE from "three";
import { C, G, M, block, mat, put, shared } from "../kit";
import type { ModelSpec, Size } from "../spec";
import { halfShell, strut } from "./common";
import { TONES } from "../../scene/theme";

export const BED_FRAME_H = 0.3;
export const MATTRESS_TOP = 0.52;
export const HEADBOARD_H = 1.05;
export const HEADBOARD_T = 0.08;
export const NIGHTSTAND_H = 0.52;
export const WARDROBE_H = 2.2;
export const WINE_H = 1.9;
export const WINE_COUNTER = 0.95;
export const WINE_GLASS = { x: 0.42, z: 0.2, bottleX: 0.6, bottleZ: 0.17, row: 4, col: 4 };
export const MIRROR_H = 1.82;
export const TANK_BASE = 0.76;
export const TANK_H = 0.55;
export const AQUA_TIN = { x: 0.36, z: 0.2 };
export const CRYO_PLATFORM = 0.12;
export const CRYO_H = 2.32;
export const CRYO_R = 0.42;
export const CRYO_RIB = 1.05;
export const EGG = { r: 0.47, sy: 1.45, cy: 1.2, seat: 0.62, z: 0.06, hook: 2.07 };

const T = {
  linen: TONES.bedroom.linen,
  duvet: TONES.bedroom.duvet,
  throw: TONES.bedroom.throw,
  head: TONES.bedroom.head,
  pillow: TONES.bedroom.pillow,
  velvet: TONES.bedroom.velvet,
  velvetDeep: TONES.bedroom.velvetDeep,
  bottleGreen: TONES.bedroom.bottleGreen,
  bottleRed: TONES.bedroom.bottleRed,
  ottoman: TONES.bedroom.ottoman,
  rattan: TONES.bedroom.rattan,
  rattanDeep: TONES.bedroom.rattanDeep,
  frost: TONES.bedroom.frost,
  water: TONES.bedroom.water,
  sand: TONES.bedroom.sand,
  mirror: TONES.bedroom.mirror,
};

function bed(s: Size): THREE.Group {
  const g = new THREE.Group();
  const shell = M.shell();
  const zh = -s.d / 2;
  const frameD = s.d - HEADBOARD_T;
  const frameZ = zh + HEADBOARD_T + frameD / 2;
  block(g, s.w - 0.12, 0.1, frameD - 0.12, M.dark(), [0, 0, frameZ], { name: "bed.plinth" });
  block(g, s.w, BED_FRAME_H - 0.1, frameD, shell, [0, 0.1, frameZ], { r: 0.05, name: "bed.frame" });
  block(g, s.w, HEADBOARD_H, HEADBOARD_T, shell, [0, 0, zh + HEADBOARD_T / 2], { r: 0.03, name: "bed.headboard" });
  block(g, s.w - 0.24, 0.5, 0.05, mat(T.head, { rough: 0.9 }), [0, 0.48, zh + HEADBOARD_T + 0.025], { r: 0.04, name: "bed.headpad" });
  for (const x of [-0.42, 0, 0.42]) block(g, 0.008, 0.46, 0.006, mat(TONES.bedroom.headSeam, { rough: 0.9 }), [x * (s.w / 1.9), 0.5, zh + HEADBOARD_T + 0.052], { name: "bed.tuft" });
  const mattD = frameD - 0.08;
  block(g, s.w - 0.1, MATTRESS_TOP - BED_FRAME_H, mattD, mat(T.linen, { rough: 0.85 }), [0, BED_FRAME_H, frameZ + 0.02], { r: 0.06, name: "bed.mattress" });
  const duvetStart = zh + HEADBOARD_T + 0.55;
  const duvetD = s.d / 2 - 0.01 - duvetStart;
  block(g, s.w - 0.06, 0.09, duvetD, mat(T.duvet, { rough: 0.9 }), [0, MATTRESS_TOP - 0.05, duvetStart + duvetD / 2], { r: 0.04, name: "bed.duvet" });
  block(g, s.w - 0.04, 0.035, 0.5, mat(T.throw, { rough: 0.95 }), [0, MATTRESS_TOP + 0.03, s.d / 2 - 0.27], { r: 0.015, name: "bed.throw" });
  for (const sx of [-1, 1]) {
    const p = put(g, G.rbox(0.66, 0.14, 0.4, 0.07), mat(T.pillow, { rough: 0.85 }), [sx * (s.w / 4 + 0.01), MATTRESS_TOP + 0.08, zh + HEADBOARD_T + 0.28], { name: "bed.pillow" });
    p.rotation.x = -0.32;
  }
  block(g, s.w - 0.3, 0.012, 0.02, M.glow(C.warm, 0.6), [0, 0.03, s.d / 2 - 0.05], { name: "glow.bed" });
  return g;
}

function nightstand(s: Size): THREE.Group {
  const g = new THREE.Group();
  const shell = M.shell();
  block(g, s.w, NIGHTSTAND_H - 0.06, s.d, shell, [0, 0.06, 0], { r: 0.03, name: "komodin.body" });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(g, G.cyl(0.015, 0.012, 0.06, 10), M.wood(), [sx * (s.w / 2 - 0.05), 0.03, sz * (s.d / 2 - 0.05)], { name: "komodin.leg" });
  block(g, s.w - 0.06, 0.18, 0.01, M.panel(), [0, 0.28, s.d / 2 - 0.004], { r: 0.004, name: "komodin.drawer" });
  block(g, 0.12, 0.012, 0.012, M.wood(), [0, 0.42, s.d / 2 - 0.002], { name: "komodin.pull" });
  const side = s.variant === 0 ? -1 : 1;
  put(g, G.cyl(0.06, 0.07, 0.02, 24), M.shell(), [side * 0.08, NIGHTSTAND_H + 0.01, -0.06], { name: "lamp.base" });
  put(g, G.cyl(0.009, 0.009, 0.2, 10), M.wood(), [side * 0.08, NIGHTSTAND_H + 0.12, -0.06], { name: "lamp.stem" });
  put(g, G.cyl(0.07, 0.1, 0.13, 24), mat(C.warm, { rough: 0.6, glow: 0.35 }), [side * 0.08, NIGHTSTAND_H + 0.27, -0.06], { name: "lamp.shade" });
  block(g, 0.14, 0.03, 0.1, mat(T.throw, { rough: 0.8 }), [-side * 0.1, NIGHTSTAND_H, 0.06], { r: 0.008, name: "komodin.book" });
  return g;
}

function pouf(s: Size): THREE.Group {
  const g = new THREE.Group();
  if (Math.abs(s.w - s.d) < 0.1) {
    const r = Math.min(s.w, s.d) / 2 - 0.004;
    const body = put(
      g,
      G.lathe(`pouf:${r.toFixed(3)}`, [
        [0, 0],
        [r * 0.9, 0],
        [r, 0.05],
        [r, 0.33],
        [r * 0.9, 0.39],
        [0, 0.4],
      ]),
      mat(C.white, { rough: 0.9 }),
      [0, 0, 0],
      { name: "pouf.body" },
    );
    body.userData.tints = [TONES.bedroom.bookTeal, C.coral, TONES.bedroom.bookGold];
    return g;
  }
  const fabric = mat(T.ottoman, { rough: 0.92 });
  block(g, s.w, 0.3, s.d, fabric, [0, 0.12, 0], { r: 0.06, name: "ottoman.body" });
  for (let k = 1; k < 4; k++) block(g, 0.006, 0.01, s.d - 0.1, mat(TONES.bedroom.tuft, { rough: 0.9 }), [-s.w / 2 + (s.w * k) / 4, 0.418, 0], { name: "ottoman.seam" });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(g, G.cyl(0.018, 0.012, 0.12, 10), M.wood(), [sx * (s.w / 2 - 0.08), 0.06, sz * (s.d / 2 - 0.08)], { name: "ottoman.leg" });
  return g;
}

function wineChair(s: Size): THREE.Group {
  const g = new THREE.Group();
  const velvet = mat(T.velvet, { rough: 0.85 });
  const deep = mat(T.velvetDeep, { rough: 0.85 });
  const legH = 0.12;
  block(g, s.w - 0.02, 0.24, s.d - 0.02, deep, [0, legH, 0], { r: 0.06, name: "wine_chair.base" });
  block(g, s.w - 0.26, 0.1, s.d - 0.24, velvet, [0, legH + 0.24, 0.1], { r: 0.05, name: "wine_chair.cushion" });
  block(g, s.w, 0.44, 0.17, velvet, [0, legH + 0.2, -s.d / 2 + 0.085], { r: 0.07, name: "wine_chair.back" });
  for (const sx of [-1, 1]) block(g, 0.13, 0.22, s.d - 0.17, velvet, [sx * (s.w / 2 - 0.065), legH + 0.2, 0.085], { r: 0.05, name: "wine_chair.arm" });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(g, G.cyl(0.018, 0.013, legH, 10), M.wood(), [sx * (s.w / 2 - 0.07), legH / 2, sz * (s.d / 2 - 0.07)], { name: "wine_chair.leg" });
  return g;
}

function wineTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  const r = Math.min(s.w, s.d) / 2 - 0.005;
  put(g, G.cyl(r, r, 0.03, 32), M.wood(), [0, 0.55, 0], { name: "wine_table.top" });
  put(g, G.cyl(0.025, 0.03, 0.52, 14), M.shell(), [0, 0.28, 0], { name: "wine_table.stem" });
  put(g, G.cyl(r * 0.62, r * 0.68, 0.025, 28), M.shell(), [0, 0.0125, 0], { name: "wine_table.base" });
  put(g, G.cyl(0.036, 0.036, 0.2, 16), mat(T.bottleRed, { rough: 0.25 }), [0.08, 0.665, -0.05], { name: "wine_table.bottle" });
  put(g, G.cyl(0.012, 0.03, 0.09, 12), mat(T.bottleRed, { rough: 0.25 }), [0.08, 0.81, -0.05], { name: "wine_table.neck" });
  for (const [x, z] of [
    [-0.1, 0.06],
    [-0.02, 0.13],
  ]) {
    put(g, G.lathe("wineglass", [
      [0, 0],
      [0.03, 0],
      [0.03, 0.004],
      [0.004, 0.01],
      [0.004, 0.08],
      [0.032, 0.1],
      [0.036, 0.15],
      [0.034, 0.17],
    ], 16), mat(TONES.bedroom.vanityGlass, { rough: 0.05, opacity: 0.55 }), [x, 0.565, z], { name: "wine_table.glass" });
  }
  return g;
}

function wineCorner(s: Size): THREE.Group {
  const g = new THREE.Group();
  const shell = M.shell();
  const back = M.panel();
  const rackW = s.w * 0.64;
  const rackX = -s.w / 2 + rackW / 2;
  const nicheW = s.w - rackW;
  const nicheX = s.w / 2 - nicheW / 2;
  const t = 0.025;
  block(g, s.w, 0.08, s.d - 0.04, M.dark(), [0, 0, -0.02], { name: "wine.plinth" });
  block(g, s.w, t, s.d, shell, [0, 0.08, 0], { name: "wine.bottom" });
  block(g, s.w, t, s.d, shell, [0, WINE_H - t, 0], { r: 0.01, name: "wine.top" });
  block(g, s.w, WINE_H - 0.08, 0.02, back, [0, 0.08, -s.d / 2 + 0.01], { name: "wine.back" });
  for (const x of [-s.w / 2 + t / 2, rackX + rackW / 2, s.w / 2 - t / 2]) block(g, t, WINE_H - 0.08, s.d, shell, [x, 0.08, 0], { name: "wine.side" });
  const cols = 6;
  const rows = 8;
  const cellW = (rackW - t) / cols;
  const y0 = 0.08 + t;
  const cellH = (WINE_H - t - y0) / rows;
  for (let c = 1; c < cols; c++) block(g, 0.012, WINE_H - t - y0, s.d - 0.04, shell, [-s.w / 2 + t / 2 + c * cellW, y0, -0.01], { name: "wine.divider" });
  for (let r = 1; r < rows; r++) block(g, rackW - t, 0.012, s.d - 0.04, shell, [rackX, y0 + r * cellH - 0.006, -0.01], { name: "wine.shelf" });
  const bodyGeo = G.capsule(0.036, 0.2);
  const neckGeo = G.cyl(0.013, 0.013, 0.09, 10);
  const green = new THREE.InstancedMesh(bodyGeo, mat(T.bottleGreen, { rough: 0.3 }), cols * rows);
  const red = new THREE.InstancedMesh(bodyGeo, mat(T.bottleRed, { rough: 0.3 }), cols * rows);
  const necks = new THREE.InstancedMesh(neckGeo, mat(T.bottleGreen, { rough: 0.3 }), cols * rows * 2);
  green.name = red.name = "wine.bottle";
  necks.name = "wine.neck";
  const m4 = new THREE.Matrix4();
  const lying = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0));
  const one = new THREE.Vector3(1, 1, 1);
  let ng = 0;
  let nr = 0;
  let nn = 0;
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      if ((r * 7 + c * 3) % 11 === 5) continue;
      const x = -s.w / 2 + t / 2 + (c + 0.5) * cellW;
      const y = y0 + r * cellH + 0.045;
      const z = s.d / 2 - 0.03 - 0.136;
      m4.compose(new THREE.Vector3(x, y, z), lying, one);
      if ((r + c) % 3 === 0) red.setMatrixAt(nr++, m4);
      else green.setMatrixAt(ng++, m4);
      m4.compose(new THREE.Vector3(x, y, z - 0.18), lying, one);
      necks.setMatrixAt(nn++, m4);
    }
  green.count = ng;
  red.count = nr;
  necks.count = nn;
  for (const im of [green, red, necks]) {
    im.castShadow = true;
    im.receiveShadow = true;
    g.add(im);
  }
  block(g, nicheW - t * 1.5, 0.03, s.d, M.wood(), [nicheX, WINE_COUNTER, 0], { name: "wine.counter" });
  block(g, nicheW - t * 1.5, WINE_COUNTER - 0.08 - t, 0.02, M.panel(), [nicheX, 0.08 + t, s.d / 2 - 0.012], { name: "wine.door" });
  block(g, 0.012, 0.16, 0.014, M.chrome(), [nicheX - nicheW / 2 + 0.07, WINE_COUNTER - 0.32, s.d / 2 - 0.004], { name: "wine.pull" });
  block(g, nicheW - t * 1.5, 0.012, s.d - 0.06, M.glow(C.warm, 0.7), [nicheX, WINE_H - t - 0.02, -0.01], { name: "glow.wine" });
  block(g, nicheW - t * 1.5, 0.02, s.d - 0.04, shell, [nicheX, 1.38, -0.01], { name: "wine.shelf" });
  for (let k = 0; k < 4; k++) {
    const x = nicheX - nicheW / 2 + 0.11 + k * ((nicheW - 0.2) / 3);
    put(g, G.lathe("wineglass.hang", [
      [0, 0],
      [0.032, 0.0],
      [0.036, 0.05],
      [0.03, 0.08],
      [0.004, 0.09],
      [0.004, 0.16],
      [0.03, 0.165],
    ], 16), mat(TONES.bedroom.vanityGlass, { rough: 0.05, opacity: 0.55 }), [x, 1.2, -0.02], { name: "wine.glass" });
  }
  put(g, G.cyl(0.04, 0.04, 0.22, 16), mat(T.bottleRed, { rough: 0.25 }), [nicheX + 0.12, WINE_COUNTER + 0.14, -0.06], { name: "wine.display" });
  put(g, G.cyl(0.012, 0.03, 0.09, 12), mat(T.bottleRed, { rough: 0.25 }), [nicheX + 0.12, WINE_COUNTER + 0.295, -0.06], { name: "wine.display" });
  put(g, G.cyl(0.11, 0.11, 0.02, 24), M.wood(), [nicheX - 0.08, WINE_COUNTER + 0.04, -0.08], { name: "wine.tray" });
  put(g, G.lathe("wineglass", [
    [0, 0],
    [0.03, 0],
    [0.03, 0.004],
    [0.004, 0.01],
    [0.004, 0.08],
    [0.032, 0.1],
    [0.036, 0.15],
    [0.034, 0.17],
  ], 16), mat(TONES.bedroom.wineGlass, { rough: 0.05, opacity: 0.55 }), [WINE_GLASS.x, WINE_COUNTER + 0.03, WINE_GLASS.z], { name: "wine.myglass" });
  return g;
}

function wardrobe(s: Size): THREE.Group {
  const g = new THREE.Group();
  const shell = M.shell();
  const bodyD = s.d - 0.06;
  block(g, s.w - 0.04, 0.08, bodyD - 0.04, M.dark(), [0, 0, -0.05], { name: "wardrobe.plinth" });
  const wt = 0.025;
  const inner = mat(TONES.bedroom.wardrobeInner, { rough: 0.6 });
  block(g, s.w, wt, bodyD, shell, [0, 0.08, -0.03], { name: "wardrobe.bottom" });
  block(g, s.w, wt, bodyD, shell, [0, WARDROBE_H - wt, -0.03], { r: 0.01, name: "wardrobe.top" });
  block(g, s.w, WARDROBE_H - 0.08, wt, inner, [0, 0.08, -0.03 - bodyD / 2 + wt / 2], { name: "wardrobe.back" });
  for (const sx of [-1, 1]) block(g, wt, WARDROBE_H - 0.08, bodyD, shell, [sx * (s.w / 2 - wt / 2), 0.08, -0.03], { r: 0.008, name: "wardrobe.side" });
  block(g, wt, WARDROBE_H - 0.08 - 2 * wt, bodyD - wt, shell, [0, 0.08 + wt, -0.03 + wt / 2], { name: "wardrobe.divider" });
  const doorW = s.w / 2 + 0.03;
  const doorH = WARDROBE_H - 0.2;
  block(g, doorW, doorH, 0.024, M.panel(), [-s.w / 4 + 0.015, 0.12, s.d / 2 - 0.042], { r: 0.01, name: "wardrobe.door" });
  block(g, doorW, doorH, 0.024, mat(T.head, { rough: 0.55 }), [s.w / 4 - 0.015, 0.12, s.d / 2 - 0.013], { r: 0.01, name: "wardrobe.door" });
  block(g, 0.024, doorH * 0.55, 0.012, M.chrome(), [-0.08, 0.12 + doorH * 0.22, s.d / 2 - 0.024], { name: "wardrobe.handle" });
  block(g, 0.024, doorH * 0.55, 0.012, M.chrome(), [0.08, 0.12 + doorH * 0.22, s.d / 2 - 0.004], { name: "wardrobe.handle" });
  block(g, s.w - 0.08, 0.01, 0.012, M.glow(C.warm, 0.5), [0, WARDROBE_H - 0.06, s.d / 2 - 0.03], { name: "glow.wardrobe" });
  block(g, s.w - 0.02, 0.03, 0.02, M.trim(), [0, WARDROBE_H - 0.12, s.d / 2 - 0.055], { name: "wardrobe.rail" });
  return g;
}

function standingMirror(s: Size): THREE.Group {
  const g = new THREE.Group();
  const frame = M.shell();
  const wood = M.wood();
  const postX = s.w / 2 - 0.035;
  const mirrorW = s.w - 0.16;
  for (const sx of [-1, 1]) {
    block(g, 0.04, 0.025, s.d, frame, [sx * postX, 0, 0], { r: 0.008, name: "mirror.foot" });
    block(g, 0.035, 1.28, 0.035, wood, [sx * postX, 0.025, 0], { r: 0.01, name: "mirror.post" });
    put(g, G.cyl(0.022, 0.022, 0.03, 16), M.chrome(), [sx * (postX - 0.03), 1.18, 0], { rot: [0, 0, Math.PI / 2], name: "mirror.pivot" });
  }
  block(g, s.w - 0.07, 0.03, 0.03, frame, [0, 0.12, 0], { name: "mirror.bar" });
  const pivot = new THREE.Group();
  pivot.position.set(0, 1.18, 0);
  pivot.rotation.x = -0.04;
  g.add(pivot);
  const fh = MIRROR_H - 0.22;
  put(pivot, G.rbox(mirrorW, fh, 0.03, 0.04), wood, [0, MIRROR_H - 1.18 - fh / 2 - 0.02, -0.005], { name: "mirror.frame" });
  put(pivot, G.plane(mirrorW - 0.06, fh - 0.06), mat(T.mirror, { rough: 0.06, metal: 0.45 }), [0, MIRROR_H - 1.18 - fh / 2 - 0.02, 0.0115], { name: "face.mirror" });
  return g;
}

function aquarium(s: Size): THREE.Group {
  const g = new THREE.Group();
  const shell = M.shell();
  block(g, s.w - 0.04, 0.06, s.d - 0.06, M.dark(), [0, 0, -0.01], { name: "aquarium.plinth" });
  block(g, s.w, TANK_BASE - 0.06, s.d, shell, [0, 0.06, 0], { r: 0.02, name: "aquarium.cabinet" });
  for (const sx of [-1, 1]) {
    block(g, s.w / 2 - 0.03, TANK_BASE - 0.16, 0.012, M.panel(), [sx * (s.w / 4), 0.1, s.d / 2 - 0.002], { r: 0.006, name: "aquarium.door" });
    block(g, 0.012, 0.14, 0.012, M.chrome(), [sx * 0.05, 0.38, s.d / 2 - 0.002], { name: "aquarium.pull" });
  }
  const tw = s.w - 0.02;
  const td = s.d - 0.02;
  block(g, tw, 0.03, td, M.dark(), [0, TANK_BASE, 0], { name: "aquarium.rim" });
  block(g, tw, TANK_H, td, mat(TONES.bedroom.tankGlass, { rough: 0.05, opacity: 0.2 }), [0, TANK_BASE + 0.03, 0], { name: "aquarium.glass" });
  block(g, tw - 0.03, TANK_H - 0.09, td - 0.03, mat(T.water, { rough: 0.1, opacity: 0.32 }), [0, TANK_BASE + 0.03, 0], { name: "aquarium.water" });
  block(g, tw - 0.03, 0.05, td - 0.03, mat(T.sand, { rough: 0.95 }), [0, TANK_BASE + 0.03, 0], { name: "aquarium.gravel" });
  block(g, tw, 0.05, td, M.shell(), [0, TANK_BASE + 0.03 + TANK_H, 0], { r: 0.01, name: "aquarium.lid" });
  block(g, tw - 0.1, 0.008, 0.04, M.glow(C.glowSoft, 1.0), [0, TANK_BASE + TANK_H + 0.024, 0], { name: "glow.aquarium" });
  put(g, G.cyl(0.03, 0.03, 0.08, 16), mat(C.yellow, { rough: 0.5 }), [AQUA_TIN.x, TANK_BASE + 0.03 + TANK_H + 0.05 + 0.04, AQUA_TIN.z], { name: "aquarium.tin" });
  const floor = TANK_BASE + 0.08;
  const weed = mat(C.leaf, { rough: 0.7 });
  const weedDeep = mat(C.leafDeep, { rough: 0.7 });
  const plants: [number, number, number, number][] = [
    [-0.6, -0.1, 0.36, 0],
    [-0.52, 0.05, 0.26, 1],
    [-0.42, -0.12, 0.3, 0],
    [0.5, -0.12, 0.4, 1],
    [0.6, 0.02, 0.28, 0],
    [0.12, -0.13, 0.22, 1],
  ];
  for (const [x, z, h, k] of plants) put(g, G.cone(0.035, h, 8), k ? weedDeep : weed, [x * (s.w / 1.6), floor + h / 2, z], { name: "aquarium.plant" });
  put(g, G.ico(0.07, 0), mat(TONES.bedroom.rockDark, { rough: 0.8 }), [-0.15, floor + 0.03, -0.05], { scale: [1.4, 0.8, 1], name: "aquarium.rock" });
  put(g, G.ico(0.05, 0), mat(TONES.bedroom.rockLight, { rough: 0.8 }), [0.28, floor + 0.02, 0.06], { scale: [1.2, 0.7, 1], name: "aquarium.rock" });
  const fish: [number, number, number, string][] = [
    [-0.2, 0.25, 0.04, C.coral],
    [0.15, 0.33, -0.06, C.yellow],
    [0.35, 0.18, 0.08, C.sky],
    [-0.38, 0.38, -0.02, C.coral],
  ];
  for (const [x, y, z, col] of fish) {
    const f = mat(col, { rough: 0.4, glow: 0.15 });
    put(g, G.sphere(0.03, 12, 8), f, [x, floor + y, z], { scale: [1.5, 0.9, 0.55], name: "aquarium.fish" });
    put(g, G.cone(0.022, 0.035, 8), f, [x - 0.058, floor + y, z], { rot: [0, 0, Math.PI / 2], scale: [1, 1, 0.4], name: "aquarium.tail" });
  }
  return g;
}

export const EGG_GAP = 1.1;
export const EGG_CAP = Math.PI * 0.3;

function eggGeometry(): THREE.BufferGeometry {
  return shared("egg.shell", () => new THREE.SphereGeometry(EGG.r, 28, 14, Math.PI / 2 + EGG_GAP, Math.PI * 2 - 2 * EGG_GAP, EGG_CAP, Math.PI * 0.86 - EGG_CAP));
}

function eggCap(): THREE.BufferGeometry {
  return shared("egg.cap", () => new THREE.SphereGeometry(EGG.r, 28, 6, 0, Math.PI * 2, 0, EGG_CAP));
}

function hangingChair(s: Size): THREE.Group {
  const g = new THREE.Group();
  const shell = M.shell();
  const r = Math.min(s.w, s.d) / 2 - 0.01;
  put(g, G.cyl(r, r, 0.04, 32), shell, [0, 0.02, 0], { name: "swing.base" });
  put(g, G.cyl(r * 0.85, r * 0.85, 0.006, 32), M.panel(), [0, 0.043, 0], { name: "swing.basetop" });
  const back = -r + 0.035;
  const arc = put(
    g,
    G.tube("swing.arc", [
      [0, 0.04, back],
      [0, 1.1, back - 0.012],
      [0, 1.75, back + 0.04],
      [0, 2.04, back + 0.24],
      [0, 2.1, EGG.z],
    ], 0.032, 40),
    M.steel(),
    [0, 0, 0],
    { name: "swing.arc" },
  );
  arc.castShadow = true;
  put(g, G.cyl(0.03, 0.03, 0.06, 12), M.dark(), [0, EGG.hook, EGG.z], { name: "swing.hook" });
  const eggY = EGG.cy;
  strut(g, [0, EGG.hook - 0.03, EGG.z], [0, eggY + EGG.r * EGG.sy - 0.01, EGG.z], 0.008, M.dark(), "swing.chain");
  const egg = new THREE.Group();
  egg.name = "swing.pod";
  egg.position.set(0, eggY, EGG.z);
  g.add(egg);
  const rattan = mat(T.rattan, { rough: 0.85, side: THREE.DoubleSide });
  put(egg, eggGeometry(), rattan, [0, 0, 0], { scale: [1, EGG.sy, 1], name: "swing.egg" });
  put(egg, eggCap(), rattan, [0, 0, 0], { scale: [1, EGG.sy, 1], name: "swing.cap" });
  const deep = mat(T.rattanDeep, { rough: 0.85 });
  for (const h of [-0.36, -0.03, 0.3]) {
    const ry = Math.sqrt(Math.max(0, 1 - (h / (EGG.r * EGG.sy)) ** 2)) * EGG.r + 0.004;
    const open = h < EGG.r * EGG.sy * Math.cos(EGG_CAP);
    const ring = new THREE.Group();
    ring.position.y = h;
    ring.rotation.y = open ? -(Math.PI / 2 + EGG_GAP) : 0;
    egg.add(ring);
    put(ring, G.torus(ry, 0.009, 28, open ? Math.PI * 2 - 2 * EGG_GAP : Math.PI * 2), deep, [0, 0, 0], { rot: [Math.PI / 2, 0, 0], name: "swing.weave" });
  }
  put(egg, G.cyl(0.33, 0.35, 0.08, 28), mat(C.warmFabric, { rough: 0.9 }), [0, EGG.seat - EGG.cy - 0.04, 0.02], { name: "swing.cushion" });
  put(egg, G.rbox(0.44, 0.4, 0.1, 0.08), mat(TONES.bedroom.eggCushion, { rough: 0.9 }), [0, EGG.seat - EGG.cy + 0.3, -0.33], { rot: [0.2, 0, 0], name: "swing.backcushion" });
  return g;
}

function telescope(s: Size): THREE.Group {
  const g = new THREE.Group();
  const white = M.shell();
  const dark = M.dark();
  const apex: [number, number, number] = [0, 1.18, 0.12];
  const feet: [number, number, number][] = [
    [0, 0.02, -s.d / 2 + 0.06],
    [-(s.w / 2 - 0.04), 0.02, s.d / 2 - 0.06],
    [s.w / 2 - 0.04, 0.02, s.d / 2 - 0.06],
  ];
  for (const f of feet) {
    strut(g, apex, f, 0.016, M.steel(), "telescope.leg");
    put(g, G.sphere(0.025, 12, 8), dark, f, { scale: [1, 0.6, 1], name: "telescope.foot" });
  }
  const spread = 0.42;
  for (const f of feet) strut(g, [apex[0], 0.5, apex[2]], [apex[0] + (f[0] - apex[0]) * spread, 0.52, apex[2] + (f[2] - apex[2]) * spread], 0.007, M.steel(), "telescope.brace");
  put(g, G.cyl(0.05, 0.05, 0.08, 20), dark, [apex[0], apex[1] + 0.04, apex[2]], { name: "telescope.mount" });
  const tube = new THREE.Group();
  tube.position.set(0, apex[1] + 0.16, apex[2] - 0.12);
  tube.rotation.x = 0.52;
  g.add(tube);
  const L = 0.92;
  const along = (z: number): [number, number, number] => [0, 0, z];
  put(tube, G.cyl(0.075, 0.075, L, 28), white, along(-0.05), { rot: [Math.PI / 2, 0, 0], name: "telescope.tube" });
  put(tube, G.cyl(0.088, 0.088, 0.22, 28), white, along(-0.05 - L / 2 + 0.11), { rot: [Math.PI / 2, 0, 0], name: "telescope.dew" });
  put(tube, G.circle(0.078, 28), mat(TONES.bedroom.tubeLens, { rough: 0.05, metal: 0.4 }), along(-0.05 - L / 2 + 0.04), { rot: [0, Math.PI, 0], name: "telescope.lens" });
  for (const z of [-0.2, 0.15]) put(tube, G.torus(0.078, 0.008, 28), dark, along(z), { name: "telescope.ring" });
  put(tube, G.cyl(0.03, 0.04, 0.12, 16), dark, along(-0.05 + L / 2 + 0.05), { rot: [Math.PI / 2, 0, 0], name: "telescope.focuser" });
  put(tube, G.cyl(0.016, 0.016, 0.09, 12), dark, [0, 0.04, -0.05 + L / 2 + 0.1], { rot: [-0.52, 0, 0], name: "telescope.eyepiece" });
  put(tube, G.cyl(0.02, 0.02, 0.05, 12), M.chrome(), [0.05, 0, -0.05 + L / 2 + 0.03], { rot: [0, 0, Math.PI / 2], name: "telescope.knob" });
  put(tube, G.cyl(0.022, 0.022, 0.24, 14), white, [0, 0.1, -0.1], { rot: [Math.PI / 2, 0, 0], name: "telescope.finder" });
  strut(tube, [0, 0.075, -0.14], [0, 0.09, -0.14], 0.01, dark, "telescope.finderfoot");
  return g;
}

function cryoPod(s: Size): THREE.Group {
  const g = new THREE.Group();
  const white = M.shell();
  const r = Math.min(s.w, s.d) / 2 - 0.005;
  put(g, G.cyl(r, r, CRYO_PLATFORM, 32), white, [0, CRYO_PLATFORM / 2, 0], { name: "cryo.platform" });
  put(g, G.torus(r - 0.03, 0.012, 32), M.glow(C.sky, 1.4), [0, CRYO_PLATFORM + 0.002, 0], { rot: [Math.PI / 2, 0, 0], name: "glow.cryo.ring" });
  put(g, G.cyl(CRYO_R + 0.06, CRYO_R + 0.08, 0.1, 32), M.panel(), [0, CRYO_PLATFORM + 0.05, 0], { name: "cryo.base" });
  const bodyH = CRYO_H - CRYO_PLATFORM - 0.1 - 0.16;
  const y0 = CRYO_PLATFORM + 0.1;
  put(g, halfShell(CRYO_R, bodyH, false), mat(TONES.bedroom.cryoShell, { rough: 0.2, opacity: 0.5, side: THREE.DoubleSide }), [0, y0 + bodyH / 2, 0], { name: "cryo.back" });
  put(g, halfShell(CRYO_R, bodyH, true), mat(T.frost, { rough: 0.08, opacity: 0.3, side: THREE.DoubleSide }), [0, y0 + bodyH / 2, 0], { name: "cryo.door" });
  for (const a of [CRYO_RIB, -CRYO_RIB, Math.PI - 0.75, Math.PI + 0.75, Math.PI]) {
    const rib = put(g, G.rbox(0.06, bodyH, 0.05, 0.015), white, [Math.sin(a) * (CRYO_R + 0.01), y0 + bodyH / 2, Math.cos(a) * (CRYO_R + 0.01)], { name: "cryo.rib" });
    rib.rotation.y = a;
  }
  for (const y of [y0 + 0.03, y0 + bodyH * 0.55, y0 + bodyH - 0.03]) put(g, G.torus(CRYO_R + 0.012, 0.02, 32), white, [0, y, 0], { rot: [Math.PI / 2, 0, 0], name: "cryo.band" });
  put(g, G.cyl(CRYO_R + 0.06, CRYO_R + 0.06, 0.1, 32), white, [0, y0 + bodyH + 0.05, 0], { name: "cryo.cap" });
  put(g, G.hemi(CRYO_R + 0.02), white, [0, y0 + bodyH + 0.1, 0], { scale: [1, 0.3, 1], name: "cryo.dome" });
  put(g, G.torus(CRYO_R + 0.035, 0.008, 32), M.glow(C.sky, 1.2), [0, y0 + bodyH + 0.005, 0], { rot: [Math.PI / 2, 0, 0], name: "glow.cryo.top" });
  put(g, G.cyl(CRYO_R - 0.06, CRYO_R - 0.06, bodyH - 0.1, 24, true), mat(TONES.bedroom.cryoGlow, { rough: 0.3, glow: 0.45, opacity: 0.25, side: THREE.DoubleSide }), [0, y0 + bodyH / 2, 0], { name: "fx.cryo.frost" });
  block(g, 0.3, bodyH - 0.5, 0.05, mat(TONES.bedroom.cryoPanel, { rough: 0.6 }), [0, y0 + 0.3, -CRYO_R + 0.09], { r: 0.02, name: "cryo.rest" });
  for (const a of [-0.9, 0, 0.9]) {
    const x = Math.sin(Math.PI + a) * (CRYO_R - 0.005);
    const z = Math.cos(Math.PI + a) * (CRYO_R - 0.005);
    block(g, 0.02, bodyH - 0.3, 0.02, M.glow(C.glowSoft, 1.1), [x, y0 + 0.15, z], { name: "glow.cryo.strip" });
  }
  const px = r - 0.12;
  const pz = r * 0.45;
  block(g, 0.12, 1.0, 0.1, white, [px, CRYO_PLATFORM, pz], { r: 0.03, name: "cryo.console" });
  const sc = put(g, G.plane(0.08, 0.12), M.glow(C.sky, 0.9), [px, CRYO_PLATFORM + 0.85, pz + 0.051], { name: "screen.cryo" });
  sc.castShadow = false;
  return g;
}

export const ITEMS: Record<string, ModelSpec> = {
  bed: { build: bed },
  cryo_pod: { build: cryoPod },
  wine_corner: { build: wineCorner },
  wardrobe: { build: wardrobe },
  mirror: { build: standingMirror },
  aquarium: { build: aquarium },
  hanging_chair: { build: hangingChair },
  telescope: { build: telescope },
};

export const DECOR: Record<string, ModelSpec> = {
  komodin: { build: nightstand, front: "wall", variants: 2 },
  puf: { build: pouf, front: "none" },
  "sarap koltugu": { build: wineChair, front: "north" },
  "sarap masasi": { build: wineTable, front: "none" },
};
