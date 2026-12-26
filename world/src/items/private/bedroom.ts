import * as THREE from "three";
import { C, FLUSH, G, M, blades, block, mat, put, type V3 } from "../kit";
import type { ModelSpec, Size } from "../spec";
import { beam, facets, halfShell, strut, type Ring } from "./common";
import { disc } from "../command/parts";
import { TONES } from "../../scene/theme";
import { OPEN_FRONT, hinged } from "../access-rules";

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
export const AQUA_TIN = { x: 0.44, z: 0.2 };
export const CRYO_PLATFORM = 0.12;
export const CRYO_H = 2.44;
export const CRYO_R = 0.42;
export const CRYO_RIB = 1.05;
export const CRYO_BASE = 0.1;
export const CRYO_BODY = CRYO_H - CRYO_PLATFORM - CRYO_BASE - 0.16;
export const CRYO_LINER = CRYO_R - 0.06;
export const CRYO_BAND = { inset: 0.03, tube: 0.022 };
export const CRYO_CROWN = { rise: 0.62, split: 0.5, shoulder: 0.82, lantern: 0.6 };
export const CRYO_CEILING = CRYO_PLATFORM + CRYO_BASE + CRYO_BODY - CRYO_BAND.inset - CRYO_BAND.tube;
export const SCOPE_TUBE = { apex: 1.36, rise: 0.16, back: 0.12, tilt: 0.52 };
export const SCOPE_EP = { along: -0.24, roll: -0.17, base: 0.088, focus: 0.06, piece: 0.05, relief: 0.05, knob: 0.075, low: 0.018 };

export function scopePoint(r: number, along: number): V3 {
  const T = SCOPE_TUBE;
  const y = r * Math.sin(SCOPE_EP.roll);
  const x = r * Math.cos(SCOPE_EP.roll);
  const ty = T.apex + T.rise;
  const tz = 0.12 - T.back;
  return [x, ty + y * Math.cos(T.tilt) - along * Math.sin(T.tilt), tz + y * Math.sin(T.tilt) + along * Math.cos(T.tilt)];
}

export function scopeEye(): V3 {
  const E = SCOPE_EP;
  return scopePoint(E.base + E.focus + E.piece + E.relief, E.along);
}

export function scopeKnob(): V3 {
  const E = SCOPE_EP;
  return scopePoint(E.base + E.low, E.along - E.knob);
}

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
  block(g, s.w, BED_FRAME_H - 0.1, frameD, shell, [0, 0.1, frameZ], { name: "bed.frame" });
  block(g, s.w + 0.004, 0.006, frameD + 0.002 + FLUSH, M.trim(), [0, BED_FRAME_H - 0.07, frameZ + 0.001 - FLUSH / 2], { sharp: true, name: "bed.seam" });
  const capH = 0.022;
  block(g, s.w, HEADBOARD_H - capH, HEADBOARD_T, shell, [0, 0, zh + HEADBOARD_T / 2], { name: "bed.headboard" });
  block(g, s.w + 0.01, capH, HEADBOARD_T + 0.012, M.wood(), [0, HEADBOARD_H - capH, zh + HEADBOARD_T / 2], { name: "bed.headcap" });
  const padW = s.w - 0.16;
  const padH = 0.62;
  const padY = 0.36;
  const n = 6;
  const gap = 0.012;
  const pw = (padW - gap * (n - 1)) / n;
  const face = zh + HEADBOARD_T;
  const backTrim = M.trim();
  for (let i = 1; i < n; i++) block(g, 0.006, HEADBOARD_H - capH - 0.16, 0.003, backTrim, [-padW / 2 + i * (pw + gap) - gap / 2, 0.08, zh - 0.0015], { sharp: true, name: "bed.backseam" });
  block(g, s.w - 0.08, 0.006, 0.003, backTrim, [0, 0.08, zh - 0.0015], { sharp: true, name: "bed.backseam" });
  block(g, s.w - 0.08, 0.006, 0.003, backTrim, [0, HEADBOARD_H - capH - 0.086, zh - 0.0015], { sharp: true, name: "bed.backseam" });
  block(g, padW, padH, 0.004, mat(TONES.bedroom.headSeam, { rough: 0.9 }), [0, padY, face + 0.002], { sharp: true, name: "bed.tuft" });
  const pad = mat(T.head, { rough: 0.9 });
  for (let i = 0; i < n; i++) put(g, G.bev(pw, padH, 0.046, 0.01), pad, [-padW / 2 + pw / 2 + i * (pw + gap), padY + padH / 2, face + 0.027], { name: "bed.headpad" });
  block(g, s.w - 0.06, 0.012, 0.012, M.glow(C.warm, 0.6), [0, HEADBOARD_H - 0.05, face + 0.008], { name: "glow.bed.head" });
  const mattD = frameD - 0.08;
  const mattZ = frameZ + 0.02;
  const linen = mat(T.linen, { rough: 0.85 });
  block(g, s.w - 0.1, MATTRESS_TOP - BED_FRAME_H, mattD, linen, [0, BED_FRAME_H, mattZ], { name: "bed.mattress" });
  block(g, s.w - 0.096, 0.008, mattD + 0.004, M.shade(), [0, BED_FRAME_H + 0.05, mattZ], { sharp: true, name: "bed.piping" });
  const duvet = mat(T.duvet, { rough: 0.9 });
  const duvetStart = face + 0.62;
  const duvetEnd = s.d / 2 + 0.008;
  const duvetD = duvetEnd - duvetStart;
  const duvetZ = duvetStart + duvetD / 2;
  const dropY = BED_FRAME_H + 0.05;
  block(g, s.w - 0.04, 0.05, duvetD, duvet, [0, MATTRESS_TOP - 0.01, duvetZ], { name: "bed.duvet" });
  for (const sx of [-1, 1]) block(g, 0.028, MATTRESS_TOP + 0.02 - dropY, duvetD, duvet, [sx * (s.w / 2 - 0.034), dropY, duvetZ], { name: "bed.duvet" });
  block(g, s.w - 0.04, MATTRESS_TOP + 0.02 - dropY, 0.028, duvet, [0, dropY, duvetEnd - 0.014], { name: "bed.duvet" });
  block(g, s.w - 0.036, 0.07, 0.28 + 2 * FLUSH, mat(TONES.bedroom.duvetCuff, { rough: 0.9 }), [0, MATTRESS_TOP - 0.01, duvetStart + 0.14 - FLUSH], { name: "bed.duvet" });
  block(g, s.w - 0.034, 0.006, 0.01, M.shade(), [0, MATTRESS_TOP + 0.03, duvetStart + 0.285], { sharp: true, name: "bed.duvet" });
  const runner = mat(T.throw, { rough: 0.95 });
  const runZ = s.d / 2 - 0.3;
  block(g, s.w - 0.012, 0.02, 0.44, runner, [0, MATTRESS_TOP + 0.04, runZ], { name: "bed.throw" });
  for (const sx of [-1, 1]) block(g, 0.016, 0.2, 0.44, runner, [sx * (s.w / 2 - 0.012), MATTRESS_TOP + 0.06 - 0.2, runZ], { name: "bed.throw" });
  const pillow = mat(T.pillow, { rough: 0.85 });
  for (const sx of [-1, 1]) put(g, G.bev(0.62, 0.13, 0.38, 0.026), pillow, [sx * (s.w / 4 + 0.01), MATTRESS_TOP + 0.08, face + 0.27], { rot: [-0.32, 0, 0], name: "bed.pillow" });
  put(g, G.bev(0.56, 0.1, 0.14, 0.02), runner, [0, MATTRESS_TOP + 0.07, face + 0.5], { rot: [-0.42, 0, 0], name: "bed.pillow" });
  block(g, s.w - 0.3, 0.012, 0.02, M.glow(C.warm, 0.6), [0, 0.03, s.d / 2 - 0.05], { name: "glow.bed" });
  return g;
}

function nightstand(s: Size): THREE.Group {
  const g = new THREE.Group();
  const shell = M.shell();
  const wood = M.wood();
  const topT = 0.02;
  block(g, s.w - 0.01, NIGHTSTAND_H - 0.06 - topT, s.d - 0.01, shell, [0, 0.06, 0], { name: "komodin.body" });
  block(g, s.w, topT, s.d, wood, [0, NIGHTSTAND_H - topT, 0], { name: "komodin.top" });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) block(g, 0.03, 0.062, 0.03, wood, [sx * (s.w / 2 - 0.05), 0, sz * (s.d / 2 - 0.05)], { name: "komodin.leg" });
  const fz = s.d / 2 - 0.005;
  const panel = M.panel();
  const drawers: [number, number][] = [
    [0.075, 0.24],
    [0.327, 0.15],
  ];
  for (const [y, h] of drawers) {
    block(g, s.w - 0.05, h, 0.012, panel, [0, y, fz], { name: "komodin.drawer" });
    block(g, 0.12, 0.012, 0.014, wood, [0, y + h - 0.035, fz + 0.012], { name: "komodin.pull" });
  }
  const side = s.variant === 0 ? -1 : 1;
  const lx = side * 0.09;
  const lz = -0.07;
  block(g, 0.11, 0.022, 0.11, shell, [lx, NIGHTSTAND_H, lz], { name: "lamp.base" });
  block(g, 0.016, 0.2, 0.016, wood, [lx, NIGHTSTAND_H + 0.022, lz], { name: "lamp.stem" });
  put(g, G.bev(0.17, 0.15, 0.17, 0.008), mat(C.warm, { rough: 0.6, glow: 0.35 }), [lx, NIGHTSTAND_H + 0.27, lz], { name: "lamp.shade" });
  block(g, 0.172, 0.008, 0.172, M.trim(), [lx, NIGHTSTAND_H + 0.343, lz], { name: "lamp.rim" });
  block(g, 0.15, 0.026, 0.11, mat(T.throw, { rough: 0.8 }), [-side * 0.1, NIGHTSTAND_H, 0.07], { name: "komodin.book" });
  block(g, 0.13, 0.022, 0.095, mat(TONES.bedroom.duvetCuff, { rough: 0.8 }), [-side * 0.1, NIGHTSTAND_H + 0.026, 0.065], { name: "komodin.book" });
  return g;
}

function pouf(s: Size): THREE.Group {
  const g = new THREE.Group();
  if (Math.abs(s.w - s.d) < 0.1) {
    const r = Math.min(s.w, s.d) / 2 - 0.004;
    const fabric = mat(C.white, { rough: 0.9 });
    const body = put(g, G.bev(2 * r, 0.34, 2 * r, 0.026), fabric, [0, 0.17, 0], { name: "pouf.body" });
    const top = put(g, G.bev(2 * r - 0.03, 0.06, 2 * r - 0.03, 0.02), fabric, [0, 0.37, 0], { name: "pouf.top" });
    body.userData.tints = TONES.bedroom.poufTints;
    top.userData.tints = TONES.bedroom.poufTints;
    return g;
  }
  const fabric = mat(T.ottoman, { rough: 0.92 });
  const legH = 0.12;
  block(g, s.w, 0.24, s.d, fabric, [0, legH, 0], { name: "ottoman.body" });
  block(g, s.w - 0.02, 0.06, s.d - 0.02, fabric, [0, legH + 0.24, 0], { name: "ottoman.top" });
  const tuft = mat(TONES.bedroom.tuft, { rough: 0.9 });
  block(g, s.w + 0.002, 0.008, s.d + 0.002, tuft, [0, legH + 0.236, 0], { sharp: true, name: "ottoman.seam" });
  for (let k = 1; k < 3; k++) block(g, 0.008, 0.004, s.d - 0.06, tuft, [-s.w / 2 + (s.w * k) / 3, legH + 0.3, 0], { sharp: true, name: "ottoman.seam" });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) block(g, 0.035, legH, 0.035, M.wood(), [sx * (s.w / 2 - 0.08), 0, sz * (s.d / 2 - 0.08)], { name: "ottoman.leg" });
  return g;
}

function wineChair(s: Size): THREE.Group {
  const g = new THREE.Group();
  const velvet = mat(T.velvet, { rough: 0.85 });
  const deep = mat(T.velvetDeep, { rough: 0.85 });
  const legH = 0.12;
  block(g, s.w - 0.02, 0.22, s.d - 0.02, deep, [0, legH, 0], { name: "wine_chair.base" });
  block(g, s.w - 0.012, 0.008, s.d - 0.012, M.wood(), [0, legH, 0], { sharp: true, name: "wine_chair.trim" });
  block(g, s.w - 0.26, 0.11, s.d - 0.24, velvet, [0, legH + 0.22, 0.1], { name: "wine_chair.cushion" });
  block(g, s.w, 0.46, 0.16, velvet, [0, legH + 0.2, -s.d / 2 + 0.08], { name: "wine_chair.back" });
  block(g, s.w - 0.28, 0.3, 0.08, velvet, [0, legH + 0.33, -s.d / 2 + 0.2], { name: "wine_chair.backcushion" });
  for (const sx of [-1, 1]) block(g, 0.13, 0.24, s.d - 0.16, velvet, [sx * (s.w / 2 - 0.065), legH + 0.2, 0.08], { name: "wine_chair.arm" });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) block(g, 0.036, legH, 0.036, M.wood(), [sx * (s.w / 2 - 0.07), 0, sz * (s.d / 2 - 0.07)], { name: "wine_chair.leg" });
  return g;
}

function wineTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  const r = Math.min(s.w, s.d) / 2 - 0.005;
  const top = 0.565;
  put(g, G.cyl(r, r, 0.03, 40), M.wood(), [0, top - 0.015, 0], { name: "wine_table.top" });
  put(g, G.cyl(r - 0.03, r - 0.03, 0.006, 40), M.shell(), [0, top - 0.033, 0], { name: "wine_table.apron" });
  block(g, 0.05, top - 0.066, 0.05, M.shell(), [0, 0.03, 0], { name: "wine_table.stem" });
  block(g, 0.34, 0.03, 0.34, M.shell(), [0, 0, 0], { name: "wine_table.base" });
  const red = mat(T.bottleRed, { rough: 0.25 });
  put(g, G.cyl(0.036, 0.036, 0.2, 18), red, [0.08, top + 0.1, -0.05], { name: "wine_table.bottle" });
  put(g, G.cyl(0.013, 0.033, 0.05, 14), red, [0.08, top + 0.225, -0.05], { name: "wine_table.neck" });
  put(g, G.cyl(0.0145, 0.0145, 0.07, 12), mat(TONES.bedroom.foil, { rough: 0.35, metal: 0.4 }), [0.08, top + 0.285, -0.05], { name: "wine_table.foil" });
  put(g, G.cyl(0.0372, 0.0372, 0.075, 18), mat(C.paper, { rough: 0.6 }), [0.08, top + 0.09, -0.05], { name: "wine_table.label" });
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
    ], 16), mat(TONES.bedroom.vanityGlass, { rough: 0.05, opacity: 0.55 }), [x, top, z], { name: "wine_table.glass" });
  }
  block(g, 0.16, 0.014, 0.11, M.wood(), [0.07, top, 0.12], { rot: [0, 0.3, 0], name: "wine_table.board" });
  for (const [x, z] of [
    [0.05, 0.12],
    [0.1, 0.1],
  ])
    block(g, 0.03, 0.026, 0.03, mat(TONES.bedroom.bookGold, { rough: 0.7 }), [x, top + 0.014, z], { rot: [0, 0.3 + x * 4, 0], name: "wine_table.cheese" });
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
  block(g, s.w, t, s.d, shell, [0, WINE_H - t, 0], { name: "wine.top" });
  block(g, rackW - 1.5 * t, WINE_H - 0.08 - 2 * t, 0.02, mat(C.woodDeep, { rough: 0.7 }), [rackX + t / 4, 0.08 + t, -s.d / 2 + 0.01], { name: "wine.back" });
  block(g, nicheW - 1.5 * t, WINE_H - 0.08 - 2 * t, 0.02, back, [nicheX - t / 4, 0.08 + t, -s.d / 2 + 0.01], { name: "wine.back" });
  for (const x of [-s.w / 2 + t / 2, rackX + rackW / 2, s.w / 2 - t / 2]) block(g, t, WINE_H - 0.08, s.d, shell, [x, 0.08, 0], { name: "wine.side" });
  block(g, s.w - 0.02, 0.006, 0.004, M.trim(), [0, WINE_H - t - 0.004, s.d / 2 + 0.0015], { sharp: true, name: "wine.seam" });
  const cols = 6;
  const rows = 8;
  const cellW = (rackW - t) / cols;
  const y0 = 0.08 + t;
  const cellH = (WINE_H - t - y0) / rows;
  for (let c = 1; c < cols; c++) block(g, 0.012, WINE_H - t - y0, s.d - 0.05, shell, [-s.w / 2 + t / 2 + c * cellW, y0, -0.005], { name: "wine.divider" });
  for (let r = 1; r < rows; r++) block(g, rackW - t, 0.012, s.d - 0.05, shell, [rackX, y0 + r * cellH - 0.006, -0.005], { name: "wine.shelf" });
  const bodyGeo = G.lathe("wine.lying", [
    [0.014, -0.136],
    [0.022, -0.118],
    [0.034, -0.088],
    [0.036, -0.07],
    [0.036, 0.13],
    [0.032, 0.136],
    [0.012, 0.133],
    [0, 0.128],
  ], 14);
  const neckGeo = G.cyl(0.0135, 0.0135, 0.09, 10);
  const green = new THREE.InstancedMesh(bodyGeo, mat(T.bottleGreen, { rough: 0.3 }), cols * rows);
  const red = new THREE.InstancedMesh(bodyGeo, mat(T.bottleRed, { rough: 0.3 }), cols * rows);
  const necks = new THREE.InstancedMesh(neckGeo, mat(TONES.bedroom.foil, { rough: 0.35, metal: 0.4 }), cols * rows * 2);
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
  block(g, nicheW - t * 1.5, 0.03, s.d - FLUSH, M.wood(), [nicheX, WINE_COUNTER, FLUSH / 2], { name: "wine.counter" });
  block(g, nicheW - t * 2 - 0.006, WINE_COUNTER - 0.08 - t - 0.012, 0.02, M.panel(), [nicheX - t / 4, 0.08 + t + 0.006, s.d / 2 - 0.012], { name: "wine.door" });
  block(g, 0.014, 0.2, 0.016, M.chrome(), [nicheX - nicheW / 2 + 0.07, WINE_COUNTER - 0.34, s.d / 2 + 0.002], { name: "wine.pull" });
  block(g, nicheW - t * 1.5, 0.006, 0.004, M.trim(), [nicheX, WINE_COUNTER - 0.006, s.d / 2 + 0.0015], { sharp: true, name: "wine.seam" });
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
  block(g, s.w - 2 * wt, WARDROBE_H - 0.08 - 2 * wt, wt, inner, [0, 0.08 + wt, -0.03 - bodyD / 2 + wt / 2], { name: "wardrobe.back" });
  for (const sx of [-1, 1]) block(g, wt, WARDROBE_H - 0.08, bodyD, shell, [sx * (s.w / 2 - wt / 2), 0.08, -0.03], { r: 0.008, name: "wardrobe.side" });
  block(g, wt, WARDROBE_H - 0.08 - 2 * wt, bodyD - wt, shell, [0, 0.08 + wt, -0.03 + wt / 2], { name: "wardrobe.divider" });
  const doorW = s.w / 2 + 0.03;
  const doorH = WARDROBE_H - 0.2;
  const doorMat = mat(T.head, { rough: 0.55 });
  const frame = M.shell();
  const stile = 0.05;
  const doors: [number, number, THREE.Material][] = [
    [-s.w / 4 + 0.015, s.d / 2 - 0.042, frame],
    [s.w / 4 - 0.015, s.d / 2 - 0.013, frame],
  ];
  for (const [x, z, m] of doors) {
    block(g, doorW, doorH, 0.024, m, [x, 0.12, z], { name: "wardrobe.door" });
    const inner = doorW - 2 * stile;
    const ph = (doorH - 4 * stile) / 3;
    for (let k = 0; k < 3; k++) block(g, inner, ph, 0.006, doorMat, [x - (x < 0 ? 0.004 : 0), 0.12 + stile + k * (ph + stile), z + 0.014], { name: "wardrobe.door" });
  }
  block(g, 0.02, doorH * 0.5, 0.011, M.chrome(), [-0.085, 0.12 + doorH * 0.24, s.d / 2 - 0.0245], { name: "wardrobe.handle" });
  block(g, 0.02, doorH * 0.5, 0.016, M.chrome(), [0.085, 0.12 + doorH * 0.24, s.d / 2 + 0.007], { name: "wardrobe.handle" });
  block(g, s.w - 2 * wt, WARDROBE_H - wt - 0.12 - doorH + 0.004, 0.02, shell, [0, 0.12 + doorH - 0.002, s.d / 2 - 0.066], { name: "wardrobe.valance" });
  block(g, s.w - 0.12, 0.006, 0.006, M.glow(TONES.bedroom.throw, 0.9), [0, 0.12 + doorH + 0.012, s.d / 2 - 0.054], { name: "glow.wardrobe" });
  block(g, s.w - 0.02, 0.03, 0.02, M.trim(), [0, WARDROBE_H - 0.12, s.d / 2 - 0.055], { name: "wardrobe.rail" });
  block(g, s.w - 0.04, 0.025, 0.05, M.trim(), [0, 0.09, s.d / 2 - 0.03], { name: "wardrobe.track" });
  return g;
}

function standingMirror(s: Size): THREE.Group {
  const g = new THREE.Group();
  const shell = M.shell();
  const wood = M.wood();
  const postX = s.w / 2 - 0.035;
  const mirrorW = s.w - 0.16;
  for (const sx of [-1, 1]) {
    block(g, 0.045, 0.024, s.d, shell, [sx * postX, 0.006, 0], { name: "mirror.foot" });
    for (const sz of [-1, 1]) block(g, 0.04, 0.006, 0.03, M.dark(), [sx * postX, 0, sz * (s.d / 2 - 0.02)], { name: "mirror.pad" });
    block(g, 0.036, 1.28, 0.036, shell, [sx * postX, 0.03, 0], { name: "mirror.post" });
    block(g, 0.04, 0.012, 0.04, M.trim(), [sx * postX, 1.31, 0], { name: "mirror.postcap" });
    put(g, G.cyl(0.022, 0.022, 0.03, 16), M.chrome(), [sx * (postX - 0.03), 1.18, 0], { rot: [0, 0, Math.PI / 2], name: "mirror.pivot" });
  }
  block(g, 2 * postX, 0.03, 0.03, shell, [0, 0.12, 0], { name: "mirror.bar" });
  const pivot = new THREE.Group();
  pivot.position.set(0, 1.18, 0);
  pivot.rotation.x = -0.04;
  g.add(pivot);
  const fh = MIRROR_H - 0.22;
  const cy = MIRROR_H - 1.18 - fh / 2 - 0.02;
  const rail = 0.045;
  const fd = 0.032;
  for (const sy of [-1, 1]) put(pivot, G.bev(mirrorW, rail, fd, 0.006), wood, [0, cy + sy * (fh / 2 - rail / 2), 0], { name: "mirror.frame" });
  for (const sx of [-1, 1]) put(pivot, G.bev(rail, fh - 2 * rail + 0.002, fd, 0.006), wood, [sx * (mirrorW / 2 - rail / 2), cy, 0], { name: "mirror.frame" });
  put(pivot, G.bev(mirrorW - 0.02, fh - 0.02, 0.012, 0.004), M.panel(), [0, cy, -0.012], { name: "mirror.back" });
  put(pivot, G.plane(mirrorW - 2 * rail, fh - 2 * rail), mat(T.mirror, { rough: 0.06, metal: 0.45 }), [0, cy, -0.0215], { rot: [0, Math.PI, 0], name: "mirror.backglass" });
  put(pivot, G.box(mirrorW - 2 * rail + 0.004, 0.006, 0.006), M.chrome(), [0, cy - fh / 2 + rail + 0.002, -0.0235], { name: "mirror.lip" });
  const glint = mat(C.white, { rough: 0.1, glow: 0.3, opacity: 0.35 });
  for (const [x, y, w, h] of [
    [-0.08, 0.12, 0.07, 0.62],
    [0.06, 0.02, 0.03, 0.5],
  ] as [number, number, number, number][])
    for (const side of [-1, 1]) put(pivot, G.plane(w, h), glint, [x * side, cy + y, side > 0 ? 0.0095 : -0.023], { rot: [0, side > 0 ? 0 : Math.PI, 0.55], name: "mirror.glint", shadow: false });
  for (const sy of [-1, 1]) put(pivot, G.bev(mirrorW, rail, 0.012, 0.004), wood, [0, cy + sy * (fh / 2 - rail / 2), -0.025], { name: "mirror.frame" });
  for (const sx of [-1, 1]) put(pivot, G.bev(rail, fh - 2 * rail + 0.002, 0.012, 0.004), wood, [sx * (mirrorW / 2 - rail / 2), cy, -0.025], { name: "mirror.frame" });
  put(pivot, G.plane(mirrorW - 2 * rail, fh - 2 * rail), mat(T.mirror, { rough: 0.06, metal: 0.45 }), [0, cy, 0.008], { name: "face.mirror" });
  put(pivot, G.box(mirrorW - 2 * rail + 0.004, 0.006, 0.006), M.chrome(), [0, cy - fh / 2 + rail + 0.002, 0.01], { name: "mirror.lip" });
  return g;
}

function aquarium(s: Size): THREE.Group {
  const g = new THREE.Group();
  const shell = M.shell();
  block(g, s.w - 0.04, 0.06, s.d - 0.06, M.dark(), [0, 0, -0.01], { name: "aquarium.plinth" });
  block(g, s.w, TANK_BASE - 0.06, s.d, shell, [0, 0.06, 0], { name: "aquarium.cabinet" });
  for (const sx of [-1, 1]) {
    block(g, s.w / 2 - 0.034, TANK_BASE - 0.15, 0.012, M.panel(), [sx * (s.w / 4 - 0.002), 0.1, s.d / 2 - 0.002], { name: "aquarium.door" });
    block(g, 0.014, 0.18, 0.014, M.chrome(), [sx * 0.05, 0.42, s.d / 2 + 0.008], { name: "aquarium.pull" });
  }
  const tw = s.w - 0.02;
  const td = s.d - 0.02;
  block(g, tw, 0.03, td, M.dark(), [0, TANK_BASE, 0], { name: "aquarium.rim" });
  block(g, tw, TANK_H, td, mat(TONES.bedroom.tankGlass, { rough: 0.05, opacity: 0.2 }), [0, TANK_BASE + 0.03, 0], { name: "aquarium.glass" });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) block(g, 0.016, TANK_H, 0.016, M.dark(), [sx * (tw / 2 - 0.006), TANK_BASE + 0.03, sz * (td / 2 - 0.006)], { name: "aquarium.post" });
  block(g, tw - 0.04, TANK_H - 0.08, 0.008, mat(TONES.bedroom.tankBack, { rough: 0.5 }), [0, TANK_BASE + 0.05, -td / 2 + 0.016], { name: "aquarium.backdrop" });
  block(g, tw - 0.03, TANK_H - 0.09, td - 0.03, mat(TONES.bedroom.tankWater, { rough: 0.1, opacity: 0.3 }), [0, TANK_BASE + 0.03, 0], { name: "aquarium.water" });
  for (const sz of [-1, 1]) block(g, tw - 0.05, 0.006, 0.006, M.glow(C.glow, 1.2), [0, TANK_BASE + TANK_H - 0.066, sz * (td / 2 - 0.018)], { name: "glow.waterline" });
  block(g, tw - 0.03 - 2 * FLUSH, 0.05, td - 0.03 - 2 * FLUSH, mat(T.sand, { rough: 0.95 }), [0, TANK_BASE + 0.03, 0], { name: "aquarium.gravel" });
  block(g, tw, 0.05, td, M.shell(), [0, TANK_BASE + 0.03 + TANK_H, 0], { name: "aquarium.lid" });
  block(g, tw - 0.1, 0.008, 0.04, M.glow(C.glowSoft, 1.0), [0, TANK_BASE + TANK_H + 0.024, 0], { name: "glow.aquarium" });
  put(g, G.cyl(0.03, 0.03, 0.08, 16), mat(C.yellow, { rough: 0.5 }), [AQUA_TIN.x, TANK_BASE + 0.03 + TANK_H + 0.05 + 0.04, AQUA_TIN.z], { name: "aquarium.tin" });
  const floor = TANK_BASE + 0.08;
  const weeds = [mat(C.leaf, { rough: 0.7 }), mat(C.leafDeep, { rough: 0.7 })];
  const plants: [number, number, number, number][] = [
    [-0.56, -0.08, 0.34, 1],
    [0.54, -0.1, 0.38, 2],
    [0.14, -0.12, 0.22, 3],
  ];
  for (const [x, z, h, k] of plants) blades(g, [x * (s.w / 1.6), floor - 0.004, z], h, 0.1, k, { name: "aquarium.plant", tones: weeds });
  const rocks: [number, number, number, number, number, number, string][] = [
    [-0.16, -0.05, 0.15, 0.07, 0.1, 0.35, TONES.bedroom.rockDark],
    [-0.06, -0.02, 0.08, 0.045, 0.07, -0.3, TONES.bedroom.rockLight],
    [0.3, 0.05, 0.1, 0.05, 0.08, 0.6, TONES.bedroom.rockLight],
    [0.37, -0.03, 0.06, 0.08, 0.06, 0.2, TONES.bedroom.rockDark],
  ];
  for (const [x, z, w, h, d, r, col] of rocks) block(g, w, h, d, mat(col, { rough: 0.8 }), [x, floor - 0.004, z], { rot: [0, r, 0], name: "aquarium.rock" });
  const fish: [number, number, number, string, number][] = [
    [-0.24, 0.2, 0.11, C.rose, 1],
    [0.16, 0.28, 0.08, C.amber, -1],
    [0.4, 0.14, 0.13, C.glow, -1],
    [-0.46, 0.3, 0.06, C.violet, 1],
    [0.0, 0.1, 0.15, C.rose, 1],
  ];
  const eye = mat(C.ink, { rough: 0.3 });
  for (const [x, y, z, col, dir] of fish) {
    const f = mat(col, { rough: 0.35, glow: 0.8 });
    put(g, G.bev(0.1, 0.05, 0.03, 0.012), f, [x, floor + y, z], { name: "aquarium.fish" });
    put(g, G.bev(0.04, 0.04, 0.008, 0.004), f, [x - dir * 0.062, floor + y, z], { rot: [0, 0, Math.PI / 4], name: "aquarium.tail" });
    put(g, G.bev(0.034, 0.016, 0.006, 0.003), f, [x - dir * 0.005, floor + y + 0.03, z], { rot: [0, 0, dir * -0.35], name: "aquarium.fin" });
    for (const sz of [-1, 1]) put(g, G.box(0.01, 0.01, 0.004), eye, [x + dir * 0.03, floor + y + 0.008, z + sz * 0.016], { name: "aquarium.eye" });
  }
  return g;
}

export const EGG_GAP = 1.1;
export const EGG_CAP = Math.PI * 0.3;

export const POD_SIDES = 8;
export const POD_START = Math.PI / 2 - Math.PI / POD_SIDES;
export const POD_OPEN = new Set([7, 0, 1]);
export const POD_SEAT = 0.28;
export const podRings = (): Ring[] => {
  const h = EGG.r * EGG.sy;
  const r = EGG.r;
  return [
    [0.97 * h, 0.28 * r],
    [0.76 * h, 0.7 * r],
    [0.32 * h, 0.94 * r],
    [-0.3 * h, 0.94 * r],
    [-0.68 * h, 0.85 * r],
    [-0.91 * h, 0.57 * r],
  ];
};
const podAt = (k: number, ring: Ring, grow = 0): V3 => {
  const a = POD_START + (k / POD_SIDES) * Math.PI * 2;
  return [Math.cos(a) * (ring[1] + grow), ring[0], Math.sin(a) * (ring[1] + grow)];
};
const faceOut = (k: number): V3 => {
  const a = POD_START + ((k + 0.5) / POD_SIDES) * Math.PI * 2;
  return [Math.cos(a), 0, Math.sin(a)];
};

function hangingChair(s: Size): THREE.Group {
  const g = new THREE.Group();
  const shell = M.shell();
  const steel = M.steel();
  const R = Math.min(s.w, s.d) / 2 - 0.01;
  put(g, facets(`swing.base:${R.toFixed(3)}`, POD_SIDES, [[0.045, R - 0.012], [0, R]], { start: POD_START }), shell, [0, 0, 0], { name: "swing.base" });
  put(g, facets(`swing.basetop:${R.toFixed(3)}`, POD_SIDES, [[0.05, R * 0.8], [0.044, R * 0.8 + 0.004]], { start: POD_START, bottom: false }), M.panel(), [0, 0, 0], { name: "swing.basetop" });
  const postZ = -0.42;
  const armY = 2.12;
  const tube = 0.055;
  block(g, 0.1, 0.02, 0.1, M.dark(), [0, 0.045, postZ], { name: "swing.arc" });
  beam(g, [0, 0.06, postZ], [0, 1.9, postZ], tube, tube, steel, "swing.arc");
  beam(g, [0, 1.9, postZ], [0, armY, postZ + 0.22], tube, tube, steel, "swing.arc", [0, 1, 1]);
  beam(g, [0, armY, postZ + 0.22], [0, armY, EGG.z + 0.05], tube, tube, steel, "swing.arc", [0, 1, 0]);
  for (const p of [
    [0, 1.9, postZ],
    [0, armY, postZ + 0.22],
  ] as V3[])
    block(g, tube + 0.004, tube + 0.004, tube + 0.004, steel, [p[0], p[1] - (tube + 0.004) / 2, p[2]], { name: "swing.arc" });
  block(g, 0.05, armY - tube / 2 - EGG.hook + 0.03, 0.05, M.dark(), [0, EGG.hook - 0.03, EGG.z], { name: "swing.hook" });
  const rings = podRings();
  const top = rings[0][0];
  strut(g, [0, EGG.hook - 0.03, EGG.z], [0, EGG.cy + top + 0.02, EGG.z], 0.008, M.dark(), "swing.chain");
  const egg = new THREE.Group();
  egg.name = "swing.pod";
  egg.position.set(0, EGG.cy, EGG.z);
  g.add(egg);
  const rattan = mat(T.rattan, { rough: 0.85, side: THREE.DoubleSide });
  const deep = mat(T.rattanDeep, { rough: 0.8 });
  put(egg, facets("swing.egg", POD_SIDES, rings, { start: POD_START, open: (i, k) => i >= 1 && POD_OPEN.has(k) }), rattan, [0, 0, 0], { name: "swing.egg" });
  put(egg, G.bev(0.1, 0.024, 0.1, 0.006), M.dark(), [0, top + 0.012, 0], { name: "swing.cap" });
  const w = 0.024;
  const t = 0.014;
  for (let i = 1; i < rings.length; i++)
    for (let k = 0; k < POD_SIDES; k++) {
      if (i > 1 && i < rings.length - 1 && POD_OPEN.has(k)) continue;
      beam(egg, podAt(k, rings[i], 0.002), podAt(k + 1, rings[i], 0.002), w, t, deep, "swing.weave", faceOut(k));
    }
  for (const k of [7, 2])
    for (let i = 1; i + 1 < rings.length; i++) beam(egg, podAt(k, rings[i], 0.002), podAt(k, rings[i + 1], 0.002), w, t, deep, "swing.weave", podAt(k, [0, 1]));
  const seatY = EGG.seat - EGG.cy;
  put(egg, facets("swing.cushion", POD_SIDES, [[seatY, POD_SEAT], [seatY - 0.04, POD_SEAT - 0.025]], { start: POD_START }), mat(T.throw, { rough: 0.9 }), [0, 0, 0], { name: "swing.cushion" });
  put(egg, G.bev(0.42, 0.4, 0.09, 0.018), mat(TONES.bedroom.duvetCuff, { rough: 0.9 }), [0, seatY + 0.25, -0.33], { rot: [-0.12, 0, 0], name: "swing.backcushion" });
  return g;
}

function telescope(s: Size): THREE.Group {
  const g = new THREE.Group();
  const white = M.shell();
  const dark = M.dark();
  const steel = M.steel();
  const apex: V3 = [0, SCOPE_TUBE.apex, 0.12];
  const feet: V3[] = [
    [0, 0, -s.d / 2 + 0.06],
    [-(s.w / 2 - 0.04), 0, s.d / 2 - 0.06],
    [s.w / 2 - 0.04, 0, s.d / 2 - 0.06],
  ];
  const top: V3 = [apex[0], apex[1] - 0.02, apex[2]];
  const hubY = 0.5;
  for (const f of feet) {
    const foot: V3 = [f[0], 0.03, f[2]];
    beam(g, top, foot, 0.03, 0.02, steel, "telescope.leg", [f[0] - apex[0], 0, f[2] - apex[2]]);
    block(g, 0.06, 0.03, 0.06, dark, [f[0], 0, f[2]], { name: "telescope.foot" });
    const k = (top[1] - hubY) / (top[1] - foot[1]);
    beam(g, [apex[0], hubY, apex[2]], [top[0] + (foot[0] - top[0]) * k, hubY, top[2] + (foot[2] - top[2]) * k], 0.014, 0.008, steel, "telescope.brace", [0, 1, 0]);
  }
  block(g, 0.07, 0.03, 0.07, dark, [apex[0], hubY - 0.015, apex[2]], { name: "telescope.hub" });
  block(g, 0.11, 0.09, 0.11, dark, [apex[0], apex[1] - 0.04, apex[2]], { name: "telescope.mount" });
  const ty = apex[1] + SCOPE_TUBE.rise;
  const tz = apex[2] - SCOPE_TUBE.back;
  for (const sx of [-1, 1]) {
    beam(g, [sx * 0.094, apex[1] + 0.02, apex[2]], [sx * 0.094, ty, tz], 0.05, 0.016, dark, "telescope.fork", [1, 0, 0]);
    put(g, G.cyl(0.022, 0.022, 0.02, 16), M.chrome(), [sx * 0.112, ty, tz], { rot: [0, 0, Math.PI / 2], name: "telescope.knob" });
  }
  const tube = new THREE.Group();
  tube.position.set(0, ty, tz);
  tube.rotation.x = SCOPE_TUBE.tilt;
  g.add(tube);
  const L = 0.92;
  const along = (z: number): V3 => [0, 0, z];
  const flat: V3 = [Math.PI / 2, 0, 0];
  put(tube, G.cyl(0.075, 0.075, L, 28), white, along(-0.05), { rot: flat, name: "telescope.tube" });
  put(tube, G.cyl(0.088, 0.088, 0.14, 28), white, along(-0.05 - L / 2 + 0.07), { rot: flat, name: "telescope.dew" });
  put(tube, G.cyl(0.09, 0.09, 0.014 + FLUSH, 28), dark, along(-0.05 - L / 2 + 0.007 - FLUSH / 2), { rot: flat, name: "telescope.ring" });
  put(tube, G.circle(0.078, 28), mat(TONES.bedroom.tubeLens, { rough: 0.05, metal: 0.4 }), along(-0.05 - L / 2 + 0.03), { rot: [0, Math.PI, 0], name: "telescope.lens" });
  for (const z of [-0.2, 0.15]) put(tube, G.cyl(0.079, 0.079, 0.03, 28), dark, along(z), { rot: flat, name: "telescope.ring" });
  put(tube, G.cyl(0.075 + FLUSH, 0.075 + FLUSH, 0.012 + FLUSH, 28), dark, along(-0.05 + L / 2 - 0.006 + FLUSH / 2), { rot: flat, name: "telescope.ring" });
  const E = SCOPE_EP;
  const side = (r: number): V3 => [r * Math.cos(E.roll), r * Math.sin(E.roll), E.along];
  const out: V3 = [0, 0, E.roll - Math.PI / 2];
  put(tube, G.cyl(0.03, 0.036, E.focus, 16), dark, side(E.base + E.focus / 2), { rot: out, name: "telescope.focuser" });
  put(tube, G.cyl(0.016, 0.016, E.piece, 12), dark, side(E.base + E.focus + E.piece / 2), { rot: out, name: "telescope.eyepiece" });
  const k = side(E.base + E.low);
  put(tube, G.cyl(0.02, 0.02, 0.05, 12), M.chrome(), [k[0], k[1], k[2] - E.knob], { rot: flat, name: "telescope.knob" });
  put(tube, G.cyl(0.022, 0.022, 0.24, 14), white, [-0.08, 0.08, -0.1], { rot: flat, name: "telescope.finder" });
  for (const z of [-0.18, -0.02]) put(tube, G.bev(0.018, 0.03, 0.03, 0.004), dark, [-0.059, 0.059, z], { rot: [0, 0, Math.PI / 4], name: "telescope.finderfoot" });
  return g;
}

function cryoPod(s: Size): THREE.Group {
  const g = new THREE.Group();
  const white = M.shell();
  const slate = M.dark();
  const ice = TONES.bedroom.cryoShell;
  const r = Math.min(s.w, s.d) / 2 - 0.005;
  put(g, disc(r - 0.004, CRYO_PLATFORM, 0.02, 8), slate, [0, CRYO_PLATFORM / 2, 0], { name: "cryo.platform" });
  put(g, disc(r - 0.05, 0.012, 0.004, 8), white, [0, CRYO_PLATFORM + 0.006, 0], { name: "cryo.platform" });
  for (let k = 0; k < 8; k++) {
    const a = (k + 0.5) * (Math.PI / 4);
    const d = (r - 0.004) * Math.cos(Math.PI / 8) - 0.002;
    put(g, G.bev(0.2, 0.014, 0.006, 0.002), M.glow(C.glowSoft, 1.4), [Math.sin(a) * d, CRYO_PLATFORM * 0.5, Math.cos(a) * d], { rot: [0, a, 0], name: "glow.cryo.vent" });
  }
  put(g, G.cyl(CRYO_R + 0.07, CRYO_R + 0.09, CRYO_BASE, 40), white, [0, CRYO_PLATFORM + CRYO_BASE / 2, 0], { name: "cryo.base" });
  put(g, G.torus(CRYO_R + 0.075, 0.008, 40), M.glow(C.glow, 1.4), [0, CRYO_PLATFORM + CRYO_BASE, 0], { rot: [Math.PI / 2, 0, 0], name: "glow.cryo.ring" });
  const bodyH = CRYO_BODY;
  const y0 = CRYO_PLATFORM + CRYO_BASE;
  put(g, halfShell(CRYO_R, bodyH, false), mat(ice, { rough: 0.25, opacity: 0.62, side: THREE.DoubleSide }), [0, y0 + bodyH / 2, 0], { name: "cryo.back" });
  put(g, halfShell(CRYO_R, bodyH, true), mat(T.frost, { rough: 0.1, opacity: 0.34, side: THREE.DoubleSide }), [0, y0 + bodyH / 2, 0], { name: "cryo.door" });
  for (const a of [Math.PI / 2, -Math.PI / 2]) {
    const spine = put(g, G.rbox(0.09, bodyH, 0.07, 0.025), white, [Math.sin(a) * (CRYO_R + 0.02), y0 + bodyH / 2, Math.cos(a) * (CRYO_R + 0.02)], { name: "cryo.rib" });
    spine.rotation.y = a;
    const strip = put(g, G.box(0.012, bodyH - 0.3, 0.006), M.glow(C.glow, 1.3), [Math.sin(a) * (CRYO_R + 0.056), y0 + bodyH / 2, Math.cos(a) * (CRYO_R + 0.056)], { name: "glow.cryo.spine" });
    strip.rotation.y = a;
  }
  for (const y of [y0 + CRYO_BAND.inset, y0 + bodyH - CRYO_BAND.inset]) put(g, G.torus(CRYO_R + 0.014, CRYO_BAND.tube, 40), white, [0, y, 0], { rot: [Math.PI / 2, 0, 0], name: "cryo.band" });
  const top = y0 + bodyH;
  put(g, G.cyl(CRYO_R + 0.06, CRYO_R + 0.07, 0.08, 40), white, [0, top + 0.04, 0], { name: "cryo.cap" });
  put(g, G.torus(CRYO_R + 0.045, 0.008, 40), M.glow(C.glow, 1.2), [0, top + 0.004, 0], { rot: [Math.PI / 2, 0, 0], name: "glow.cryo.top" });
  const crownR = CRYO_R + 0.03;
  const crownH = crownR * CRYO_CROWN.rise;
  const crownGlass = mat(ice, { rough: 0.2, opacity: 0.7 });
  const skirt = put(g, G.cyl(crownR * CRYO_CROWN.shoulder, crownR, crownH * CRYO_CROWN.split, 8), crownGlass, [0, top + 0.08 + (crownH * CRYO_CROWN.split) / 2, 0], { name: "cryo.dome" });
  const lantern = put(g, G.cyl(crownR * CRYO_CROWN.lantern, crownR * CRYO_CROWN.lantern, crownH * (1 - CRYO_CROWN.split), 8), crownGlass, [0, top + 0.08 + crownH * CRYO_CROWN.split + (crownH * (1 - CRYO_CROWN.split)) / 2, 0], { name: "cryo.dome" });
  skirt.castShadow = true;
  lantern.castShadow = true;
  put(g, G.torus(0.12, 0.012, 32), white, [0, top + 0.08 + crownH - 0.01, 0], { rot: [Math.PI / 2, 0, 0], name: "cryo.dome" });
  put(g, G.circle(0.11, 32), M.glow(C.glow, 1.0), [0, top + 0.08 + crownH + 0.003, 0], { rot: [-Math.PI / 2, 0, 0], name: "glow.cryo.dome" });
  put(g, G.cyl(CRYO_LINER, CRYO_LINER, bodyH - 0.1, 28, true), mat(TONES.bedroom.cryoGlow, { rough: 0.3, glow: 0.5, opacity: 0.3, side: THREE.DoubleSide }), [0, y0 + bodyH / 2, 0], { name: "fx.cryo.frost" });
  block(g, 0.3, bodyH - 0.5, 0.05, mat(TONES.bedroom.cryoPanel, { rough: 0.6 }), [0, y0 + 0.3, -CRYO_R + 0.09], { r: 0.02, name: "cryo.rest" });
  const crystal = mat(ice, { rough: 0.15, glow: 0.35 });
  for (const [a, d, sz] of [
    [-2.3, 0.3, 0.06],
    [-2.0, 0.32, 0.04],
    [2.3, 0.29, 0.05],
    [2.6, 0.31, 0.035],
  ] as [number, number, number][])
    put(g, G.bev(sz, sz * 1.8, sz, sz * 0.2), crystal, [Math.sin(a) * d, y0 + sz * 0.8, Math.cos(a) * d], { rot: [0.25, a + 0.6, 0.2], name: "cryo.crystal" });
  for (const sx of [-1, 1]) {
    const a = Math.PI + sx * 0.42;
    const px = Math.sin(a) * (CRYO_R + 0.075);
    const pz = Math.cos(a) * (CRYO_R + 0.075);
    put(g, G.cyl(0.024, 0.024, top - CRYO_PLATFORM, 16), M.chrome(), [px, CRYO_PLATFORM + (top - CRYO_PLATFORM) / 2, pz], { name: "cryo.pipe" });
    for (const y of [0.7, 1.3, 1.9]) put(g, G.bev(0.07, 0.05, 0.07, 0.01), mat(ice, { rough: 0.3, glow: 0.3 }), [px, y, pz], { rot: [0, a, 0], name: "cryo.pipe.frost" });
  }
  const px = r - 0.12;
  const pz = r * 0.45;
  block(g, 0.12, 1.0, 0.1, slate, [px, CRYO_PLATFORM, pz], { r: 0.03, name: "cryo.console" });
  const sc = put(g, G.plane(0.08, 0.12), M.glow(C.glow, 0.9), [px, CRYO_PLATFORM + 0.85, pz + 0.051], { name: "screen.cryo" });
  sc.castShadow = false;
  for (let k = 0; k < 3; k++) put(g, G.bev(0.05, 0.008, 0.004, 0.001), M.glow(k === 1 ? C.violet : C.glowSoft, 1.2), [px, CRYO_PLATFORM + 0.6 - k * 0.04, pz + 0.051], { name: "glow.cryo.level" });
  return g;
}

export const ITEMS: Record<string, ModelSpec> = {
  bed: { build: bed },
  cryo_pod: { build: cryoPod },
  wine_corner: { build: wineCorner, access: OPEN_FRONT },
  wardrobe: { build: wardrobe, access: hinged(2) },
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
