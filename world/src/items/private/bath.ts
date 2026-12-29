import * as THREE from "three";
import { C, FLUSH, G, M, block, mat, put } from "../kit";
import type { ModelSpec, Size } from "../spec";
import { BRAND, TONES } from "../../scene/theme";
import { CARE_PROPS, comb, creamJar, foamCan, hairDryer, lid, maskJar, razor, trimmer } from "../../fx/props/care";
import { hinged } from "../access-rules";

export const VANITY_TOP = 0.82;
export const COUNTER_T = 0.035;
export const MIRROR_BOTTOM = 1.08;
export const MIRROR_TOP = 1.92;
export const SHOWER_TRAY = 0.08;
export const SHOWER_H = 2.4;
export const CABIN_H = 2.15;
export const WC_HEADER = 0.2;
export const SHOWER_HEAD = { r: 0.17, back: 0.16, drop: 0.11, t: 0.035, rain: 0.02 };
export const SHOWER_WALL = { post: 0.045, glass: 0.012, frost: 0.012, frostT: 0.6 };
export const SHOWER_INSET = SHOWER_WALL.post / 2 + SHOWER_WALL.frost + (SHOWER_WALL.glass * SHOWER_WALL.frostT) / 2;
export const SHOWER_CEILING = SHOWER_H - SHOWER_HEAD.drop - SHOWER_HEAD.rain - 0.003;
export const WC = { post: 0.05, wall: 0.014, bowlD: 0.56, bowlBack: 0.17 };
export const WC_INSET = WC.post / 2 + WC.wall / 2;
export const WC_GLASS = { rest: 0.85, door: 0.88 };
export const WC_LAMP = { w: 0.17, h: 0.07, x: 0.28 };
export const WASHER_H = 0.85;
export const TUB_H = 0.58;
export const TUB_PLINTH = 0.06;
export const CUP = { x: 0.34, z: 0.22, paste: -0.3, pasteZ: 0.245 };
export const GROOM = {
  tray: { x: 0.57, z: 0.19, w: 0.26, d: 0.13 },
  razor: { x: 0.51, z: 0.155, yaw: -1.35 },
  trimmer: { x: 0.57, z: 0.195, yaw: -1.45 },
  comb: { x: 0.64, z: 0.23, yaw: -1.6 },
  cream: { x: -0.44, z: 0.2 },
  mask: { x: -0.56, z: 0.2 },
  dryer: { x: -0.74, z: 0.15, yaw: 2.6 },
  foam: { x: -0.2, z: 0.17 },
};

const T = {
  stone: TONES.bath.stone,
  mirror: TONES.bath.mirror,
  glass: TONES.bath.glass,
  frost: TONES.bath.frost,
  water: TONES.bath.water,
  towels: TONES.bath.towels,
};

const showerGlass = () => mat(TONES.bath.showerGlass, { rough: 0.06, opacity: 0.3 });
const frostMat = () => mat(T.frost, { rough: 0.35, opacity: 0.55 });

function groom(g: THREE.Group, top: number): void {
  const R = GROOM;
  const brassTone = mat(TONES.care.brass, { rough: 0.32, metal: 0.4 });
  put(g, G.rbox(R.tray.w, 0.01, R.tray.d, 0.004), mat(TONES.care.marble, { rough: 0.2 }), [R.tray.x, top + 0.005, R.tray.z], { name: "vanity.groom.tray" });
  put(g, G.rbox(R.tray.w + 0.004, 0.004, R.tray.d + 0.004, 0.002), brassTone, [R.tray.x, top + 0.002, R.tray.z], { name: "vanity.groom.tray" });
  const lay = (o: THREE.Object3D, name: string, x: number, y: number, z: number, rot: [number, number, number]) => {
    o.name = name;
    o.position.set(x, y, z);
    o.rotation.set(rot[0], rot[1], rot[2], "YXZ");
    g.add(o);
  };
  const ty = top + 0.01;
  lay(razor("vanity.groom.razor"), "vanity.groom.razor", R.razor.x, ty + CARE_PROPS.razor.r, R.razor.z, [0, R.razor.yaw, 0]);
  lay(trimmer("vanity.groom.trimmer"), "vanity.groom.trimmer", R.trimmer.x, ty + CARE_PROPS.trimmer.r, R.trimmer.z, [0, R.trimmer.yaw, 0]);
  lay(comb("vanity.groom.comb"), "vanity.groom.comb", R.comb.x, ty + CARE_PROPS.comb.t / 2, R.comb.z, [0, R.comb.yaw, Math.PI / 2]);
  lay(creamJar("vanity.groom.cream"), "vanity.groom.cream", R.cream.x, top, R.cream.z, [0, 0, 0]);
  lay(lid("vanity.groom.creamlid", CARE_PROPS.jar, TONES.care.lid), "vanity.groom.creamlid", R.cream.x, top + CARE_PROPS.jar.h, R.cream.z, [0, 0, 0]);
  lay(maskJar("vanity.groom.mask"), "vanity.groom.mask", R.mask.x, top, R.mask.z, [0, 0, 0]);
  lay(lid("vanity.groom.masklid", CARE_PROPS.mask, TONES.care.brass), "vanity.groom.masklid", R.mask.x, top + CARE_PROPS.mask.h, R.mask.z, [0, 0, 0]);
  lay(foamCan("vanity.groom.foam"), "vanity.groom.foam", R.foam.x, top, R.foam.z, [0, 0, 0]);
  lay(hairDryer("vanity.groom.dryer"), "vanity.groom.dryer", R.dryer.x, top + CARE_PROPS.dryer.r, R.dryer.z, [0, R.dryer.yaw, Math.PI / 2]);
}

function washbasin(s: Size): THREE.Group {
  const g = new THREE.Group();
  const shell = M.shell();
  const bodyD = s.d - 0.012;
  block(g, s.w - 0.1, 0.1, s.d - 0.12, M.dark(), [0, 0, -0.04], { name: "vanity.plinth" });
  block(g, s.w, VANITY_TOP - 0.1, bodyD, shell, [0, 0.1, -0.006], { name: "vanity.body" });
  const dw = (s.w - 0.06) / 2;
  for (const sx of [-1, 1]) {
    block(g, dw - 0.012, VANITY_TOP - 0.17, 0.012, M.panel(), [sx * (dw / 2 + 0.008), 0.12, s.d / 2 - 0.004], { name: "vanity.drawer" });
    block(g, 0.26, 0.014, 0.014, M.chrome(), [sx * (dw / 2 + 0.008), VANITY_TOP - 0.1, s.d / 2 + 0.006], { name: "vanity.pull" });
  }
  for (const sz of [-1, 1]) block(g, s.w - 0.02, 0.006, 0.004, M.trim(), [0, VANITY_TOP - 0.036, sz * (s.d / 2 + 0.0015)], { sharp: true, name: "vanity.seam" });
  for (const sx of [-1, 1]) block(g, 0.006, VANITY_TOP - 0.16, 0.004, M.trim(), [sx * (s.w / 2 - 0.2), 0.12, -s.d / 2 - 0.0015], { sharp: true, name: "vanity.seam" });
  block(g, s.w - 0.14, 0.01, 0.012, M.glow(C.glowSoft, 0.9), [0, 0.03, s.d / 2 - 0.07], { name: "glow.vanity" });
  block(g, s.w, COUNTER_T, s.d, mat(T.stone, { rough: 0.25 }), [0, VANITY_TOP, 0], { name: "vanity.counter" });
  const top = VANITY_TOP + COUNTER_T;
  put(g, G.lathe("basin", [
    [0, 0],
    [0.15, 0],
    [0.2, 0.04],
    [0.22, 0.12],
    [0.205, 0.125],
    [0.18, 0.05],
    [0.11, 0.02],
    [0, 0.02],
  ], 28), M.white(), [0, top, 0.04], { name: "vanity.basin" });
  put(g, G.circle(0.03, 16), M.dark(), [0, top + 0.021, 0.04], { rot: [-Math.PI / 2, 0, 0], name: "vanity.drain" });
  const chrome = M.chrome();
  put(g, G.cyl(0.018, 0.022, 0.24, 14), chrome, [0, top + 0.12, -0.19], { name: "tap.column" });
  put(g, G.tube("tap.spout", [
    [0, top + 0.24, -0.19],
    [0, top + 0.27, -0.15],
    [0, top + 0.25, -0.09],
  ], 0.012, 12), chrome, [0, 0, 0], { name: "tap.spout" });
  put(g, G.cyl(0.008, 0.008, 0.07, 8), chrome, [0.035, top + 0.22, -0.19], { rot: [0, 0, -0.9], name: "tap.lever" });
  put(g, G.cyl(0.035, 0.03, 0.1, 18), mat(TONES.bath.soap, { rough: 0.3 }), [CUP.x, top + 0.05, CUP.z], { name: "vanity.cup" });
  for (const [dx, col] of [
    [-0.01, C.coral],
    [0.012, C.sky],
  ] as [number, string][])
    put(g, G.cyl(0.005, 0.005, 0.17, 8), mat(col, { rough: 0.5 }), [CUP.x + dx, top + 0.12, CUP.z], { rot: [0, 0, dx * 8], name: dx < 0 ? "vanity.brush.mine" : "vanity.brush" });
  put(g, G.bev(0.1, 0.022, 0.034, 0.006), mat(C.white, { rough: 0.4 }), [CUP.paste, top + 0.012, CUP.pasteZ], { name: "vanity.paste" });
  put(g, G.cyl(0.03, 0.03, 0.13, 16), M.white(), [-0.5, top + 0.065, -0.14], { name: "vanity.soap" });
  put(g, G.cyl(0.006, 0.006, 0.05, 8), chrome, [-0.5, top + 0.15, -0.14], { name: "vanity.pump" });
  groom(g, top);
  const postX = s.w / 2 - 0.05;
  const postZ = -s.d / 2 + 0.035;
  const rail = s.glass ? mat(TONES.bath.mirrorGlass, { rough: 0.1, opacity: 0.3 }) : shell;
  for (const sx of [-1, 1]) block(g, 0.035, MIRROR_TOP + 0.06 - top, 0.035, rail, [sx * postX, top, postZ], { name: "mirror.post" });
  block(g, s.w - 0.06, 0.035, 0.035, rail, [0, MIRROR_TOP + 0.03, postZ], { name: "mirror.beam" });
  block(g, s.w - 0.1, 0.07, 0.014, mat(T.stone, { rough: 0.25 }), [0, top, postZ + 0.025], { name: "vanity.splash" });
  const mw = s.w - 0.2;
  const mh = MIRROR_TOP - MIRROR_BOTTOM;
  const back = s.glass ? mat(C.glass, { rough: 0.05, opacity: 0.3 }) : M.panel();
  block(g, mw, mh, 0.025, back, [0, MIRROR_BOTTOM, postZ], { name: "panel.mirror" });
  const face = s.glass ? mat(TONES.bath.mirrorGlass, { rough: 0.1, opacity: 0.3, side: THREE.DoubleSide }) : mat(T.mirror, { rough: 0.06, metal: 0.45 });
  put(g, G.plane(mw - 0.05, mh - 0.05), face, [0, MIRROR_BOTTOM + mh / 2, postZ + 0.0135], { name: "face.mirror" });
  block(g, mw - 0.2, 0.012, 0.012, M.glow(C.glowSoft, 1.1), [0, MIRROR_BOTTOM - 0.02, postZ + 0.012], { name: "glow.mirror" });
  return g;
}

function shower(s: Size): THREE.Group {
  const g = new THREE.Group();
  const shell = M.shell();
  const hw = s.w / 2;
  const hd = s.d / 2;
  block(g, s.w, SHOWER_TRAY, s.d, shell, [0, 0, 0], { r: 0.03, name: "shower.tray" });
  put(g, G.circle(0.06, 24), M.steel(), [0, SHOWER_TRAY + 0.002, 0], { rot: [-Math.PI / 2, 0, 0], name: "shower.drain" });
  block(g, s.w - 0.1, 0.012, 0.014, M.glow(C.sky, 1.4), [0, 0.035, hd - 0.004], { name: "glow.shower.front" });
  block(g, 0.014, 0.012, s.d - 0.1, M.glow(C.sky, 1.4), [hw - 0.004, 0.035, 0], { name: "glow.shower.side" });
  const p = SHOWER_WALL.post;
  const corners: [number, number][] = [
    [-hw + p / 2, -hd + p / 2],
    [hw - p / 2, -hd + p / 2],
    [-hw + p / 2, hd - p / 2],
    [hw - p / 2, hd - p / 2],
  ];
  for (const [x, z] of corners) block(g, p, SHOWER_H - SHOWER_TRAY, p, shell, [x, SHOWER_TRAY, z], { r: 0.01, name: "shower.post" });
  for (const sz of [-1, 1]) block(g, s.w, 0.07, p, shell, [0, SHOWER_H - 0.07, sz * (hd - p / 2)], { r: 0.012, name: "shower.beam" });
  for (const sx of [-1, 1]) block(g, p, 0.07, s.d - 2 * p, shell, [sx * (hw - p / 2), SHOWER_H - 0.07, 0], { r: 0.012, name: "shower.beam" });
  block(g, 0.06, 0.04, s.d - 2 * p, shell, [0, SHOWER_H - 0.06, 0], { r: 0.01, name: "shower.arm" });
  const hz = -SHOWER_HEAD.back;
  const hy = SHOWER_H - SHOWER_HEAD.drop;
  block(g, 0.03, SHOWER_HEAD.drop - 0.05, 0.03, M.chrome(), [0, hy + 0.02, hz], { name: "shower.stem" });
  put(g, G.cyl(SHOWER_HEAD.r, SHOWER_HEAD.r, SHOWER_HEAD.t, 32), shell, [0, hy, hz], { name: "shower.head" });
  put(g, G.cyl(SHOWER_HEAD.r - 0.03, SHOWER_HEAD.r - 0.03, 0.006, 32), M.glow(C.sky, 1.3), [0, hy - SHOWER_HEAD.rain, hz], { name: "glow.shower.rain" });
  put(g, G.cyl(SHOWER_HEAD.r - 0.05, SHOWER_HEAD.r - 0.05, 0.006, 32), mat(TONES.bath.showerHead, { rough: 0.3 }), [0, hy + 0.02, hz], { name: "shower.headtop" });
  const gy = SHOWER_TRAY + 0.01;
  const gh = SHOWER_H - 0.07 - gy;
  const glass = showerGlass();
  const frost = frostMat();
  const t = SHOWER_WALL.glass;
  const ft = t * SHOWER_WALL.frostT;
  const fz = p / 2 + SHOWER_WALL.frost;
  const band0 = 0.85;
  const bandH = 0.9;
  for (const sz of [-1, 1]) {
    block(g, s.w - 2 * p, gh, t, glass, [0, gy, sz * (hd - p / 2)], { name: "shower.glass" });
    block(g, s.w - 2 * p, bandH, ft, frost, [0, band0, sz * (hd - fz)], { name: "shower.frost" });
  }
  for (const sx of [-1, 1]) {
    block(g, t, gh, s.d - 2 * p, glass, [sx * (hw - p / 2), gy, 0], { name: "shower.glass" });
    block(g, ft, bandH, s.d - 2 * p, frost, [sx * (hw - fz), band0, 0], { name: "shower.frost" });
  }
  block(g, 0.02, gh - FLUSH, 0.03, M.chrome(), [0.05, gy, hd - p / 2], { name: "shower.doorframe" });
  block(g, 0.022, 0.5, 0.022, M.chrome(), [0.12, 0.85, hd - p / 2 + 0.018], { name: "shower.handle" });
  const colX = -hw + p + 0.08;
  const colZ = -hd + p + 0.08;
  block(g, 0.16, gh - 0.02, 0.16, mat(TONES.bath.column, { rough: 0.4 }), [colX, gy, colZ], { r: 0.03, name: "shower.column" });
  block(g, 0.012, gh - 0.4, 0.012, M.glow(C.sky, 1.3), [colX + 0.081, gy + 0.2, colZ + 0.081], { name: "glow.shower.edge" });
  for (let k = 0; k < 4; k++) block(g, 0.1, 0.012, 0.01, M.dark(), [colX + 0.005, 0.3 + k * 0.05, colZ + 0.08], { name: "shower.vent" });
  for (let k = 0; k < 4; k++) block(g, 0.01, 0.012, 0.1, M.dark(), [colX + 0.08, 0.3 + k * 0.05, colZ + 0.005], { name: "shower.vent" });
  const panel = put(g, G.plane(0.08, 0.14), M.glow(C.sky, 0.9), [colX + 0.081, 1.3, colZ + 0.02], { rot: [0, Math.PI / 2, 0], name: "screen.shower" });
  panel.castShadow = false;
  put(g, G.cyl(0.018, 0.018, 0.04, 14), M.chrome(), [colX + 0.1, 1.12, colZ + 0.02], { rot: [0, 0, Math.PI / 2], name: "shower.dial" });
  return g;
}

function strokes(parent: THREE.Object3D, pts: [number, number][], w: number, material: THREE.Material): void {
  for (let k = 1; k < pts.length; k++) {
    const [x0, y0] = pts[k - 1];
    const [x1, y1] = pts[k];
    const len = Math.hypot(x1 - x0, y1 - y0) + w * 0.6;
    put(parent, G.box(w, len, 0.006), material, [(x0 + x1) / 2, (y0 + y1) / 2, 0], { rot: [0, 0, Math.atan2(x0 - x1, y1 - y0)], name: "sign.letter" });
  }
}

function wcLetters(parent: THREE.Object3D, at: [number, number, number], rotY: number, ink: THREE.Material): void {
  const g = new THREE.Group();
  g.position.set(...at);
  g.rotation.y = rotY;
  parent.add(g);
  const sz = 0.05;
  strokes(
    g,
    [
      [-0.115, sz],
      [-0.085, -sz],
      [-0.055, sz * 0.4],
      [-0.025, -sz],
      [0.005, sz],
    ],
    0.014,
    ink,
  );
  strokes(
    g,
    [
      [0.11, sz],
      [0.04, sz],
      [0.04, -sz],
      [0.11, -sz],
    ],
    0.014,
    ink,
  );
}

function toilet(s: Size): THREE.Group {
  const g = new THREE.Group();
  const shell = M.shell();
  const hw = s.w / 2;
  const hd = s.d / 2;
  block(g, s.w, 0.04, s.d, M.panel(), [0, 0, 0], { r: 0.015, name: "wc.floor" });
  const p = WC.post;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) block(g, p, CABIN_H - 0.04, p, shell, [sx * (hw - p / 2), 0.04, sz * (hd - p / 2)], { r: 0.01, name: "wc.post" });
  block(g, s.w, 0.08, s.d, shell, [0, CABIN_H, 0], { r: 0.02, name: "wc.roof" });
  const frost = mat(TONES.bath.frostPanel, { rough: 0.55, opacity: WC_GLASS.rest });
  const gy = 0.06;
  const gh = CABIN_H - gy;
  const t = WC.wall;
  const doorW = 0.78;
  block(g, s.w - 2 * p, gh, t, frost, [0, gy, -hd + p / 2], { name: "wc.wall" });
  for (const sx of [-1, 1]) block(g, t, gh, s.d - 2 * p, frost, [sx * (hw - p / 2), gy, 0], { name: "wc.wall" });
  const side = (s.w - 2 * p - doorW) / 2;
  for (const sx of [-1, 1]) block(g, side, gh, t, frost, [sx * (doorW / 2 + side / 2), gy, hd - p / 2], { name: "wc.wall" });
  block(g, doorW, WC_HEADER, t + 0.01, shell, [0, CABIN_H - WC_HEADER, hd - p / 2], { name: "wc.header" });
  const door = mat(TONES.bath.door, { rough: 0.5, opacity: WC_GLASS.door });
  block(g, doorW - 0.04 - 2 * FLUSH, CABIN_H - 0.36, 0.03, door, [0, gy, hd - p / 2], { r: 0.01, name: "wc.door" });
  for (const sx of [-1, 1]) block(g, 0.03, CABIN_H - 0.36 + FLUSH, 0.034, shell, [sx * (doorW / 2 - 0.035), gy, hd - p / 2], { name: "wc.doorframe" });
  block(g, 0.02, 0.2, 0.03, M.chrome(), [doorW / 2 - 0.1, 0.95, hd - p / 2 + 0.03], { name: "wc.handle" });
  const plateY = CABIN_H - 0.15;
  const plate = mat(C.white, { rough: 0.3 });
  block(g, 0.34, 0.16, 0.012, plate, [0, plateY - 0.08, hd - p / 2 + 0.017], { name: "wc.sign" });
  const ink = mat(C.ink, { rough: 0.4 });
  wcLetters(g, [-0.02, plateY, hd - p / 2 + 0.026], 0, ink);
  const lampZ = hd - p / 2 + 0.02;
  block(g, WC_LAMP.w + 0.03, WC_LAMP.h + 0.03, 0.012, M.dark(), [WC_LAMP.x, plateY - (WC_LAMP.h + 0.03) / 2, lampZ], { name: "wc.lamp.plate" });
  block(g, WC_LAMP.w, WC_LAMP.h, 0.01, mat(BRAND.destructive, { rough: 0.3, glow: 0.2 }), [WC_LAMP.x, plateY - WC_LAMP.h / 2, lampZ + 0.008], { r: 0.012, name: "wc.occupied" });
  const flagX = hw - 0.007;
  const flagZ = hd - 0.25;
  block(g, 0.014, 0.27, 0.34, plate, [flagX, CABIN_H - 0.33, flagZ], { r: 0.006, name: "wc.flag" });
  wcLetters(g, [flagX + 0.009, CABIN_H - 0.115, flagZ], Math.PI / 2, ink);
  block(g, 0.012, WC_LAMP.h + 0.03, WC_LAMP.w + 0.06, M.dark(), [flagX + 0.006, CABIN_H - 0.26 - (WC_LAMP.h + 0.03) / 2, flagZ], { name: "wc.lamp.plate" });
  block(g, 0.01, WC_LAMP.h, WC_LAMP.w + 0.03, mat(BRAND.destructive, { rough: 0.3, glow: 0.2 }), [flagX + 0.012, CABIN_H - 0.26 - WC_LAMP.h / 2, flagZ], { r: 0.012, name: "wc.occupied" });
  const white = M.white();
  block(g, 0.44, 0.62, 0.15, white, [0, 0.04, -hd + p + 0.09], { name: "wc.cistern" });
  block(g, 0.13, 0.008, 0.07, M.chrome(), [0, 0.66, -hd + p + 0.09], { name: "wc.flush" });
  const bowlD = WC.bowlD;
  const bowlZ = -hd + p + WC.bowlBack + bowlD / 2;
  block(g, 0.28, 0.22, bowlD - 0.14, white, [0, 0.04, bowlZ - 0.04], { name: "wc.bowl" });
  block(g, 0.38, 0.14, bowlD, white, [0, 0.26, bowlZ], { name: "wc.bowl" });
  block(g, 0.22, 0.004, bowlD - 0.24, mat(T.water, { rough: 0.05 }), [0, 0.4, bowlZ + 0.02], { sharp: true, name: "wc.water" });
  const seat = M.shell();
  const sd = bowlD - 0.02;
  const sz0 = bowlZ + 0.005;
  for (const sx of [-1, 1]) block(g, 0.09, 0.03, sd, seat, [sx * 0.155, 0.4, sz0], { name: "wc.seat" });
  for (const [dz, d] of [
    [sd / 2 - 0.05, 0.1],
    [-sd / 2 + 0.04, 0.08],
  ]) block(g, 0.22, 0.03, d, seat, [0, 0.4, sz0 + dz], { name: "wc.seat" });
  block(g, 0.38, 0.42, 0.024, seat, [0, 0.43, bowlZ - bowlD / 2 + 0.045], { rot: [-0.08, 0, 0], name: "wc.lid" });
  put(g, G.cyl(0.055, 0.055, 0.1, 18), white, [hw - p - 0.05, 0.7, bowlZ - 0.05], { rot: [Math.PI / 2, 0, 0], name: "wc.paper" });
  block(g, 0.02, 0.02, 0.16, M.chrome(), [hw - p - 0.01, 0.77, bowlZ - 0.05], { name: "wc.holder" });
  return g;
}

function washingMachine(s: Size): THREE.Group {
  const g = new THREE.Group();
  const shell = M.shell();
  block(g, s.w - 0.02, WASHER_H - 0.03 - FLUSH, s.d - 0.012, shell, [0, 0.03, -0.006], { name: "washer.body" });
  block(g, s.w - 0.012, 0.022, s.d - 0.004 - FLUSH, mat(TONES.bath.stone, { rough: 0.3 }), [0, WASHER_H - 0.022, -0.002 + FLUSH / 2], { name: "washer.top" });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) block(g, 0.04, 0.03, 0.04, M.dark(), [sx * (s.w / 2 - 0.06), 0, sz * (s.d / 2 - 0.06)], { name: "washer.foot" });
  const fz = s.d / 2;
  block(g, s.w - 0.04, 0.006, 0.004, M.trim(), [0, WASHER_H - 0.2, fz + 0.0015], { sharp: true, name: "washer.seam" });
  block(g, s.w - 0.06, 0.13, 0.012, M.panel(), [0, WASHER_H - 0.17, fz - 0.006], { name: "washer.panel" });
  block(g, 0.16, 0.07, 0.012, M.trim(), [-s.w / 2 + 0.13, WASHER_H - 0.15, fz - 0.002], { name: "washer.drawer" });
  block(g, 0.08, 0.008, 0.006, M.dark(), [-s.w / 2 + 0.13, WASHER_H - 0.09, fz + 0.005], { sharp: true, name: "washer.grip" });
  block(g, 0.15, 0.064, 0.006, M.screen(), [0.02, WASHER_H - 0.137, fz + 0.001], { name: "washer.bezel" });
  put(g, G.plane(0.13, 0.044), M.glow(C.glow, 0.9), [0.02, WASHER_H - 0.105, fz + 0.0045], { name: "screen.washer" });
  for (const dx of [-0.045, 0, 0.045]) block(g, 0.026, 0.01, 0.008, M.trim(), [0.02 + dx, WASHER_H - 0.165, fz + 0.002], { name: "washer.button" });
  put(g, G.facet(0.035, 0.035, 0.025), M.trim(), [s.w / 2 - 0.1, WASHER_H - 0.105, fz - 0.01], { rot: [Math.PI / 2, 0, 0], name: "washer.dial" });
  block(g, 0.008, 0.03, 0.006, M.dark(), [s.w / 2 - 0.1, WASHER_H - 0.1, fz + 0.005], { name: "washer.dial" });
  block(g, s.w - 0.08, 0.06, 0.006, M.panel(), [0, 0.05, fz - 0.003], { name: "washer.kick" });
  const dy = 0.38;
  const face = fz - 0.012;
  put(g, G.facet(0.215, 0.215, 0.006), M.trim(), [0, dy, face + 0.003], { rot: [Math.PI / 2, 0, 0], name: "washer.gasket" });
  put(g, G.facet(0.19, 0.19, 0.004), mat(TONES.bath.drum, { rough: 0.35 }), [0, dy, face + 0.008], { rot: [Math.PI / 2, 0, 0], name: "washer.drum" });
  const laundry: [number, number, number, string][] = [
    [-0.05, -0.08, 0.06, TONES.bath.towels[2]],
    [0.06, -0.1, 0.05, C.violet],
    [0.01, -0.03, 0.045, TONES.bath.towels[0]],
  ];
  laundry.forEach(([x, y, r, col], k) => put(g, G.facetDisc(r), mat(col, { rough: 0.9 }), [x, dy + y, face + 0.014 + k * FLUSH], { name: "washer.laundry" }));
  put(g, G.facet(0.172, 0.172, 0.006), mat(TONES.bath.drumGlass, { rough: 0.05, opacity: 0.32 }), [0, dy, face + 0.024], { rot: [Math.PI / 2, 0, 0], name: "washer.glass" });
  put(g, G.facetRing(0.19, 0.048, 0.048), M.chrome(), [0, dy, face + 0.026], { name: "washer.ring" });
  block(g, 0.04, 0.08, 0.02, M.trim(), [0.215, dy - 0.04, face + 0.02], { name: "washer.latch" });
  return g;
}

function bathtub(s: Size): THREE.Group {
  const g = new THREE.Group();
  const white = M.white();
  const wt = 0.07;
  const h = TUB_H - TUB_PLINTH - 0.024;
  block(g, s.w - 0.1, TUB_PLINTH, s.d - 0.1, M.trim(), [0, 0, 0], { name: "tub.plinth" });
  block(g, s.w - 0.14, 0.01, 0.012, M.glow(C.glowSoft, 0.9), [0, 0.02, s.d / 2 - 0.056 + FLUSH], { name: "glow.tub" });
  for (const sz of [-1, 1]) block(g, s.w, h, wt, white, [0, TUB_PLINTH, sz * (s.d / 2 - wt / 2)], { name: "tub.shell" });
  for (const sx of [-1, 1]) block(g, wt, h, s.d - 2 * wt + 0.004, white, [sx * (s.w / 2 - wt / 2), TUB_PLINTH, 0], { name: "tub.shell" });
  const rimW = wt + 0.02;
  for (const sz of [-1, 1]) block(g, s.w + 0.006, 0.024, rimW, white, [0, TUB_H - 0.024, sz * (s.d / 2 - rimW / 2 + 0.003)], { name: "tub.rim" });
  for (const sx of [-1, 1]) block(g, rimW, 0.024, s.d - 2 * rimW + 0.012, white, [sx * (s.w / 2 - rimW / 2 + 0.003), TUB_H - 0.024, 0], { name: "tub.rim" });
  block(g, s.w - 2 * wt + 0.004, 0.08, s.d - 2 * wt + 0.004, white, [0, TUB_PLINTH, 0], { sharp: true, name: "tub.floor" });
  put(g, G.bev(0.05, 0.44, s.d - 2 * wt - 0.004 - 2 * FLUSH), white, [-s.w / 2 + wt + 0.13, TUB_PLINTH + 0.27, 0], { rot: [0, 0, 0.55], name: "tub.slope" });
  block(g, s.w - 2 * wt - 0.004, 0.01, s.d - 2 * wt - 0.004, mat(T.water, { rough: 0.05, opacity: 0.45 }), [0, TUB_H - 0.15, 0], { sharp: true, name: "tub.water" });
  const chrome = M.chrome();
  const tz = -s.d / 2 + 0.04;
  put(g, G.cyl(0.022, 0.026, 0.04, 14), chrome, [0, TUB_H + 0.02, tz], { name: "tub.tapbase" });
  put(g, G.tube("tub.spout", [
    [0, TUB_H + 0.03, tz],
    [0, TUB_H + 0.2, tz + 0.02],
    [0, TUB_H + 0.22, tz + 0.12],
    [0, TUB_H + 0.15, tz + 0.18],
  ], 0.013, 16), chrome, [0, 0, 0], { name: "tub.spout" });
  for (const sx of [-1, 1]) put(g, G.cyl(0.014, 0.014, 0.05, 10), chrome, [sx * 0.08, TUB_H + 0.025, tz], { name: "tub.valve" });
  put(g, G.bev(0.08, 0.16, 0.32, 0.02), mat(TONES.bath.robe, { rough: 0.9 }), [-s.w / 2 + 0.11, TUB_H - 0.03, 0], { rot: [0, 0, 0.5], name: "tub.pillow" });
  return g;
}

function towels(s: Size): THREE.Group {
  const g = new THREE.Group();
  const shell = M.shell();
  const h = s.w >= 1 ? 1.2 : 1.45;
  const t = 0.022;
  const doorH = s.w >= 1 ? 0.42 : 0.55;
  block(g, s.w - 0.04, 0.06, s.d - 0.06, M.dark(), [0, 0, -0.02], { name: "towel.plinth" });
  block(g, s.w, t, s.d, shell, [0, 0.06, 0], { name: "towel.bottom" });
  block(g, s.w, t, s.d, shell, [0, h - t, 0], { r: 0.008, name: "towel.top" });
  block(g, s.w - 2 * t - 2 * FLUSH, h - 0.06 - 2 * t, 0.016, M.panel(), [0, 0.06 + t, -s.d / 2 + 0.008 + 2 * FLUSH], { name: "towel.back" });
  for (const sx of [-1, 1]) block(g, t, h - 0.06, s.d, shell, [sx * (s.w / 2 - t / 2), 0.06, 0], { name: "towel.side" });
  block(g, s.w - 2 * t, doorH - 0.06, 0.016, M.panel(), [0, 0.07, s.d / 2 - 0.008 + FLUSH], { r: 0.006, name: "towel.door" });
  block(g, 0.16, 0.012, 0.012, M.chrome(), [0, doorH - 0.05, s.d / 2 - 0.004 + FLUSH], { name: "towel.pull" });
  block(g, s.w - 2 * t, t, s.d - 0.02, shell, [0, doorH, -0.01], { name: "towel.shelf" });
  const shelves = 2;
  const span = (h - t - doorH - t) / shelves;
  for (let k = 1; k < shelves; k++) block(g, s.w - 2 * t, t, s.d - 0.02, shell, [0, doorH + k * span, -0.01], { name: "towel.shelf" });
  const bays = Math.max(1, Math.round((s.w - 2 * t) / 0.38));
  const bayW = (s.w - 2 * t) / bays;
  const tw = Math.min(bayW - 0.05, 0.34);
  const td = s.d - 0.1;
  for (let k = 0; k < shelves; k++)
    for (let b = 0; b < bays; b++) {
      const base = doorH + t + k * span;
      const stack = 3 - ((k + b) % 2);
      for (let n = 0; n < stack; n++) {
        const col = T.towels[(k * 3 + b * 2 + n) % T.towels.length];
        block(g, tw, 0.06, td, mat(col, { rough: 0.95 }), [-s.w / 2 + t + bayW * (b + 0.5) + (n % 2 ? 0.006 : -0.004), base + n * 0.062, 0.01], { r: 0.025, name: "towel.fold" });
      }
    }
  return g;
}

export const ITEMS: Record<string, ModelSpec> = {
  washbasin: { build: washbasin, board: true },
  shower: { build: shower },
  toilet: { build: toilet },
  washing_machine: { build: washingMachine, access: hinged(1) },
};

export const DECOR: Record<string, ModelSpec> = {
  kuvet: { build: bathtub, front: "wall" },
  havlu: { build: towels, front: "wall" },
};

