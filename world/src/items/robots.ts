import * as THREE from "three";
import { DESK_HEIGHT } from "./furniture";
import { C, FLUSH, G, M, block, brandMark, group, mat, put } from "./kit";
import type { ModelSpec, Size } from "./spec";
import { TONES } from "../scene/theme";
import { GLASS_PANEL } from "./command/parts";

export const BAY_PLATE = 0.025;
export const BAY_PAD_R = 0.5;
export const BAY_STAND_Z = 0.13;
export const FIN_HEIGHT = 1.3;
export const FIN_LOW = 0.5;
export const FIN_T = 0.1;
export const CHARGER_H = 1.5;
export const CHARGER_W = 0.86;
export const CHARGER_TOWER = { back: 0.045, depth: 0.08 };
export const BAY_SHAFT_R = 0.46;
export const ARM_HEIGHTS = [0.78, 1.2];
export const ARM_LEN = 0.22;
export const ARM_OPEN = (40 * Math.PI) / 180;
export const CONSOLE_TOP = 0.04;
export const LEVER_LEN = 0.32;
export const LEVER_TILT = 0.6;
export const TUBE_R = 0.29;
export const TUBE_TOP = 2.28;
export const PLINTH_H = 0.18;
export const BOARD_LOW = 0.78;
export const BOARD_HIGH = 2.06;
export const BENCH_H = 0.9;

const TONE = {
  plate: TONES.robots.plate,
  pad: TONES.robots.pad,
  seam: TONES.robots.seam,
  deck: TONES.robots.deck,
  card: TONES.robots.card,
  label: TONES.robots.label,
  dim: TONES.robots.dim,
  hazard: TONES.robots.hazard,
  rail: TONES.robots.rail,
  accent: TONES.robots.accent,
  accentSoft: TONES.robots.accentSoft,
  charge: TONES.robots.charge,
  carrier: TONES.robots.carrier,
};

const STATUS = [C.green, C.glow, C.amber, C.green, TONE.dim, C.glow, C.green, TONE.accentSoft, C.glow, C.green];

const FLAT: [number, number, number] = [-Math.PI / 2, 0, 0];

function panelMat(glass: boolean): THREE.MeshStandardMaterial {
  return glass ? GLASS_PANEL() : M.shell();
}

function screenMat(glass: boolean): THREE.MeshStandardMaterial {
  if (glass) return mat(C.screen, { rough: 0.1, emissive: TONES.robots.screenGlow, glow: 0.8, opacity: 0.34, side: THREE.DoubleSide });
  return mat(C.screen, { rough: 0.25, emissive: TONES.robots.screenGlow, glow: 1 });
}

function faceMat(color: string, glass: boolean, glow = 0.9): THREE.MeshStandardMaterial {
  return mat(color, { rough: 0.4, glow, side: glass ? THREE.DoubleSide : THREE.FrontSide });
}

function cardMat(glass: boolean): THREE.MeshStandardMaterial {
  return glass ? mat(TONE.card, { rough: 0.4, glow: 0.6, opacity: 0.4, side: THREE.DoubleSide }) : faceMat(TONE.card, false, 0.6);
}

function plane(parent: THREE.Object3D, w: number, h: number, material: THREE.Material, at: [number, number, number], name: string): THREE.Mesh {
  return put(parent, G.plane(w, h), material, at, { name, shadow: false });
}

function robotBay(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "robot_bay";
  const W = s.w - 0.004;
  const D = s.d - 0.004;
  const lip = 0.012;
  const rail = 0.13;
  const gap = 0.008;
  const t = 0.007;
  const base = BAY_PLATE - t;
  block(g, W, base, D, mat(TONE.seam, { rough: 0.6 }), [0, 0, 0], { name: "bay.plate" });
  const deck = mat(TONE.plate, { rough: 0.55 });
  const runner = mat(TONE.rail, { rough: 0.5 });
  const len = D - 2 * lip;
  const rx = W / 2 - lip - rail / 2;
  const side = M.glow(C.glow, 0.9);
  for (const sx of [-1, 1]) {
    block(g, rail, t, len, runner, [sx * rx, base, 0], { name: "bay.rail" });
    block(g, 0.012, 0.002, len - 0.24, side, [sx * (rx - rail / 2 + 0.03), BAY_PLATE, 0], { name: "glow.side" });
  }
  const inW = W - 2 * lip - 2 * rail - 2 * gap;
  const band = 0.05;
  const z0 = -D / 2 + lip;
  const zb = D / 2 - lip - band;
  const back = BAY_STAND_Z - gap / 2 - z0;
  block(g, inW, t, back, deck, [0, base, z0 + back / 2], { name: "bay.deck" });
  const f0 = BAY_STAND_Z + gap / 2;
  const front = zb - gap - f0;
  block(g, inW, t, front, deck, [0, base, f0 + front / 2], { name: "bay.deck" });
  block(g, inW, t, band, M.dark(), [0, base, zb + band / 2], { name: "bay.threshold" });
  const hazard = mat(TONE.hazard, { rough: 0.5, glow: 0.12 });
  const n = 7;
  for (let k = 0; k < n; k++) put(g, G.box(0.05, 0.002, 0.013), hazard, [-inW / 2 + (inW / n) * (k + 0.5), BAY_PLATE + 0.001, zb + band / 2], { rot: [0, 0.7, 0], name: "bay.hazard", shadow: false });
  const lift = put(g, G.cyl(BAY_PAD_R, BAY_PAD_R, 0.006, 32), M.shell(), [0, BAY_PLATE + 0.003, BAY_STAND_Z], { name: "bay.lift" });
  const seam = mat(TONE.seam, { rough: 0.5 });
  put(lift, G.ring(0.352, 0.36, 32), seam, [0, 0.0045, 0], { rot: FLAT, name: "rug.lift.seam", shadow: false });
  put(lift, G.ring(0.112, 0.12, 16), seam, [0, 0.0045, 0], { rot: FLAT, name: "rug.lift.seam", shadow: false });
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + (k * Math.PI) / 2;
    put(lift, G.box(0.008, 0.003, 0.232), seam, [Math.cos(a) * 0.236, 0.0035, Math.sin(a) * 0.236], { rot: [0, Math.PI / 2 - a, 0], name: "rug.lift.seam", shadow: false });
  }
  put(lift, G.plane(0.075, 0.075), M.glow(TONE.accentSoft, 1.1), [0, 0.0046, 0], { rot: [-Math.PI / 2, 0, Math.PI / 4], name: "glow.core" });
  put(g, G.ring(BAY_PAD_R + 0.002, BAY_PAD_R + 0.044, 32), M.dark(), [0, BAY_PLATE + 0.0015, BAY_STAND_Z], { rot: FLAT, name: "bay.collar", shadow: false });
  put(g, G.ring(BAY_PAD_R + 0.016, BAY_PAD_R + 0.027, 32), M.glow(C.glow, 1.1), [0, BAY_PLATE + 0.003, BAY_STAND_Z], { rot: FLAT, name: "glow.ring" });
  block(g, 0.36, 0.002, 0.012, M.glow(TONE.accent, 1.0), [0, BAY_PLATE, -0.452], { name: "glow.dock" });
  return g;
}

function charger(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "sarj";
  const y0 = BAY_PLATE + 0.001;
  const shell = M.shell();
  const trim = M.trim();
  const dark = M.dark();
  const footH = 0.05;
  block(g, s.w - 0.004, footH, s.d - 0.004, M.shade(), [0, y0, 0], { name: "charger.foot" });
  const td = CHARGER_TOWER.depth;
  const bz = -s.d / 2 + CHARGER_TOWER.back;
  const front = bz + td / 2;
  const towerH = CHARGER_H - 0.06;
  block(g, CHARGER_W, towerH, td, shell, [0, y0 + footH, bz], { name: "charger.back" });
  const capY = y0 + footH + towerH;
  block(g, CHARGER_W + 0.02, 0.06, td + 0.02, dark, [0, capY, bz], { name: "charger.cap" });
  block(g, CHARGER_W - 0.12, 0.008, 0.004, M.glow(C.glow, 1.1), [0, capY + 0.026, bz + (td + 0.02) / 2 + 0.0015], { name: "glow.bar", sharp: true });
  const pw = CHARGER_W - 0.2;
  const ph = towerH - 0.42;
  const py = y0 + footH + 0.16;
  block(g, pw + 0.016, ph + 0.016, 0.006, dark, [0, py - 0.008, front + 0.002], { name: "charger.frame", sharp: true });
  block(g, pw, ph, 0.01 - FLUSH, mat(TONE.pad, { rough: 0.45 }), [0, py, front + 0.004 + FLUSH / 2], { name: "charger.recess" });
  const port = front + 0.012;
  block(g, 0.2, 0.1, 0.012, dark, [0, y0 + 0.77, port], { name: "charger.port" });
  for (const sx of [-1, 1]) block(g, 0.05, 0.012, 0.003, M.glow(C.glow, 1.2), [sx * 0.045, y0 + 0.814, port + 0.007], { name: "glow.contact", sharp: true });
  put(g, G.bev(0.14, 0.02, 0.008), mat(TONE.charge, { rough: 0.41, glow: 1.4 }), [0, capY - 0.1, front + 0.003], { name: "glow.charge" });
  for (const sx of [-1, 1]) block(g, 0.05, 0.006, 0.004, M.trim(), [sx * 0.11, capY - 0.103, front + 0.0015], { name: "charger.tick", sharp: true });
  const chrome = M.chrome();
  const pad = mat(C.dark, { rough: 0.8 });
  for (const h of ARM_HEIGHTS) {
    for (const sx of [-1, 1]) {
      const hx = sx * (CHARGER_W / 2 - 0.02);
      const hz = -s.d / 2 + 0.06;
      put(g, G.cyl(0.032, 0.032, 0.1, 10), chrome, [hx, h, hz], { name: "charger.hinge" });
      for (const dy of [-1, 1]) block(g, 0.07, 0.012, 0.07, trim, [hx, dy > 0 ? h + 0.05 : h - 0.062, hz - 0.005], { name: "charger.mount", sharp: true });
      const dir = new THREE.Vector3(sx * Math.sin(ARM_OPEN), 0, Math.cos(ARM_OPEN));
      const mid = new THREE.Vector3(hx, h, hz).addScaledVector(dir, ARM_LEN / 2);
      put(g, G.bev(0.04, 0.06, ARM_LEN), shell, [mid.x, mid.y, mid.z], { rot: [0, sx * ARM_OPEN, 0], name: "charger.arm" });
      const tip = new THREE.Vector3(hx, h, hz).addScaledVector(dir, ARM_LEN - 0.01);
      put(g, G.bev(0.05, 0.085, 0.035), pad, [tip.x - sx * 0.02, tip.y, tip.z - 0.005], { rot: [0, sx * (ARM_OPEN - Math.PI / 2), 0], name: "charger.pad" });
    }
  }
  return g;
}

const FIN_TOP = 0.34;
const FIN_NOSE = 0.42;
const FIN_CUT = 0.035;

function finPoints(len: number, high: number, low: number): [number, number][] {
  const c = FIN_CUT;
  return [
    [-len / 2, 0],
    [len / 2, 0],
    [len / 2, high - c],
    [len / 2 - c, high],
    [len / 2 - FIN_TOP, high],
    [-len / 2 + FIN_NOSE, low],
    [-len / 2 + c, low],
    [-len / 2, low - c],
  ];
}

function insetPoints(pts: [number, number][], d: number): [number, number][] {
  const n = pts.length;
  const lines = pts.map((p, i) => {
    const q = pts[(i + 1) % n];
    const vx = q[0] - p[0];
    const vy = q[1] - p[1];
    const l = Math.hypot(vx, vy);
    return { x: p[0] - (vy / l) * d, y: p[1] + (vx / l) * d, vx, vy };
  });
  return lines.map((b, i) => {
    const a = lines[(i - 1 + n) % n];
    const k = ((b.x - a.x) * b.vy - (b.y - a.y) * b.vx) / (a.vx * b.vy - a.vy * b.vx);
    return [a.x + a.vx * k, a.y + a.vy * k];
  });
}

function finShape(pts: [number, number][]): THREE.Shape {
  return new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
}

function fin(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "yuva bolmesi";
  const len = s.d - 0.004;
  const kick = 0.05;
  const pts = finPoints(len, FIN_HEIGHT - kick, FIN_LOW - kick);
  put(g, G.extrude(`finbody:${len}`, () => finShape(pts), FIN_T), M.shell(), [0, kick, 0], { rot: [0, Math.PI / 2, 0], name: "fin.body" });
  block(g, FIN_T - 0.03, kick + 0.004, len - 0.08, M.dark(), [0, 0, 0], { name: "fin.foot" });
  const inner = insetPoints(pts, 0.045);
  const inlay = mat(TONE.rail, { rough: 0.45 });
  for (const sx of [-1, 1]) put(g, G.extrude(`finpanel:${len}`, () => finShape(inner), 0.006), inlay, [sx * (FIN_T / 2 + 0.003), kick, 0], { rot: [0, Math.PI / 2, 0], name: "fin.panel" });
  const capLen = FIN_TOP - FIN_CUT;
  block(g, FIN_T + 0.008, 0.024, capLen, M.trim(), [0, FIN_HEIGHT - 0.02, -(len / 2 - FIN_CUT - capLen / 2)], { name: "fin.cap" });
  const strip = M.glow(C.glow, 1.0);
  const pz = -(len / 2 - 0.085);
  const fz = len / 2 - 0.085;
  const sy = kick + 0.1;
  for (const sx of [-1, 1]) {
    const x = sx * (FIN_T / 2 + 0.0075);
    block(g, 0.004, 0.012, fz - pz, strip, [x, sy, (fz + pz) / 2], { name: "glow.strip" });
    block(g, 0.004, FIN_HEIGHT - kick - 0.2 - sy + kick, 0.012, strip, [x, sy, pz], { name: "glow.post" });
  }
  return g;
}

function monitor(parent: THREE.Object3D, w: number, h: number, glass: boolean, at: [number, number, number], tilt: number, key: string, content: (screen: THREE.Group) => void): THREE.Group {
  const m = group(parent, at, 0, `monitor.${key}`);
  m.rotation.x = tilt;
  put(m, G.bev(w, h, 0.036, 0.008), panelMat(glass), [0, 0, 0], { name: "panel.housing", shadow: !glass });
  put(m, G.bev(w * 0.46, h * 0.56, 0.018, 0.006), panelMat(glass), [0, -h * 0.04, -0.026], { name: "panel.back", shadow: !glass });
  if (glass) {
    const rim = M.dark();
    for (const sy of [-1, 1]) put(m, G.bev(w + 0.004, 0.018, 0.04, 0.005), rim, [0, sy * (h / 2 - 0.007), 0], { name: "monitor.bezel" });
    for (const sx of [-1, 1]) put(m, G.bev(0.018, h - 0.03, 0.04, 0.005), rim, [sx * (w / 2 - 0.007), 0, 0], { name: "monitor.bezel" });
    put(m, G.bev(0.09, 0.1, 0.03, 0.006), rim, [0, -h / 2 + 0.06, -0.03], { name: "monitor.mount" });
  }
  plane(m, w - 0.032, h - 0.032, screenMat(glass), [0, 0, 0.0195], `screen.${key}`);
  block(m, w * 0.12, 0.003, 0.002, M.glow(C.glow, 1.2), [0, -h / 2 + 0.0065, 0.0185], { name: "glow.led", sharp: true });
  const c = group(m, [0, 0, 0.0205], 0, `content.${key}`);
  content(c);
  return m;
}

function stationContent(c: THREE.Group, w: number, h: number, glass: boolean): void {
  plane(c, w * 0.6, 0.022, faceMat(C.glow, glass, 1.2), [-w * 0.15, h / 2 - 0.05, 0.001], "face.header");
  plane(c, w * 0.12, 0.022, faceMat(TONE.accentSoft, glass, 1.0), [w * 0.36, h / 2 - 0.05, 0.001], "face.tag");
  const busy = faceMat(C.green, glass, 1.2);
  const idle = faceMat(C.glowSoft, glass, 1.3);
  const label = faceMat(TONE.label, glass, 0.5);
  const card = cardMat(glass);
  for (let k = 0; k < 10; k++) {
    const col = k % 5;
    const row = Math.floor(k / 5);
    const x = -w * 0.36 + col * w * 0.18;
    const y = h * 0.1 - row * h * 0.36;
    put(c, G.bev(w * 0.16, h * 0.3, 0.003, 0.001), card, [x, y - 0.012, 0.0015], { name: "face.card", shadow: false });
    plane(c, 0.05, 0.04, k % 3 === 0 ? busy : idle, [x, y + 0.012, 0.0045], "face.robot");
    plane(c, w * 0.1, 0.01, label, [x, y - 0.042, 0.0045], "face.label");
  }
}

function robotStation(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "robot_station";
  const shell = M.shell();
  const shade = M.shade();
  const dark = M.dark();
  const topY = DESK_HEIGHT - CONSOLE_TOP;
  block(g, s.w - 0.004, CONSOLE_TOP, s.d - 0.004, shell, [0, topY, 0], { name: "console.top" });
  const pedW = 0.27;
  const kick = 0.06;
  const pd = s.d - 0.04;
  for (const sx of [-1, 1]) {
    const x = sx * (s.w / 2 - pedW / 2 - 0.02);
    block(g, pedW - 0.04, kick + 0.004, pd - 0.04, dark, [x, 0, 0], { name: "console.kick" });
    block(g, pedW, topY - kick, pd, shade, [x, kick, 0], { name: "console.pedestal" });
    const fronts: [number, number][] = [
      [kick + 0.02, 0.38],
      [kick + 0.408, topY - kick - 0.428],
    ];
    for (const [y, h] of fronts) {
      block(g, pedW - 0.03, h, 0.012, shell, [x, y, pd / 2 + 0.004], { name: "console.drawer" });
      block(g, pedW - 0.1, 0.01, 0.012, dark, [x, y + h - 0.035, pd / 2 + 0.016], { name: "console.pull" });
    }
  }
  const fw = s.w - 2 * pedW - 0.04;
  const fz = -pd / 2 + 0.01;
  block(g, fw, topY - 0.1, 0.03, shell, [0, 0.1, fz + 0.015], { name: "console.fascia" });
  block(g, fw - 0.004, 0.1, 0.02, dark, [0, 0, fz + 0.03], { name: "console.kick" });
  block(g, fw - 0.16, 0.006, 0.004, M.glow(C.glow, 1.0), [0, topY - 0.06, fz - 0.0015], { name: "glow.fascia", sharp: true });
  brandMark(g, 0.2, [0, 0.4, fz - 0.002], { rot: [0, Math.PI, 0], glow: 0.6 });
  block(g, s.w - 0.1, 0.006, 0.006, M.glow(C.glow, 1.0), [0, DESK_HEIGHT - 0.026, s.d / 2 - 0.001], { name: "glow.edge" });
  block(g, 0.66, 0.008, 0.28, dark, [-0.06, DESK_HEIGHT, 0.12], { name: "console.bezel" });
  put(g, G.box(0.62, 0.004, 0.24), mat(TONE.deck, { rough: 0.2, emissive: TONES.robots.deckGlow, glow: 1 }), [-0.06, DESK_HEIGHT + 0.009, 0.12], { name: "screen.deck" });
  const keys = faceMat(C.glowSoft, s.glass, 0.9);
  for (let k = 0; k < 10; k++) put(g, G.box(0.034, 0.003, 0.022), keys, [-0.06 - 0.25 + (k % 5) * 0.06, DESK_HEIGHT + 0.0125 + FLUSH, 0.075 + Math.floor(k / 5) * 0.05], { name: "glow.key", shadow: false });
  const lx = s.w / 2 - pedW / 2 - 0.02;
  block(g, 0.16, 0.07, 0.26, M.trim(), [lx, DESK_HEIGHT, 0.04], { name: "lever.housing" });
  block(g, 0.03, 0.006, 0.2, M.ink(), [lx, DESK_HEIGHT + 0.07, 0.04], { name: "lever.slot" });
  const lever = group(g, [lx, DESK_HEIGHT + 0.07, 0.04], 0, "lever");
  lever.rotation.x = LEVER_TILT;
  put(lever, G.cyl(0.012, 0.014, LEVER_LEN, 12), M.chrome(), [0, LEVER_LEN / 2, 0], { name: "lever.handle" });
  put(lever, G.sphere(0.036, 16, 12), mat(C.rose, { rough: 0.35 }), [0, LEVER_LEN + 0.02, 0], { name: "lever.knob" });
  block(g, 0.24, 0.012, 0.14, dark, [0, DESK_HEIGHT, -s.d / 2 + 0.12], { name: "console.neck.base" });
  block(g, 0.07, 0.27, 0.03, dark, [0, DESK_HEIGHT + 0.012, -s.d / 2 + 0.115], { name: "console.neck" });
  const mw = 1.1;
  const mh = 0.5;
  const main = monitor(g, mw, mh, s.glass, [0, DESK_HEIGHT + 0.16 + mh / 2, -s.d / 2 + 0.16], -0.08, "main", (c) => stationContent(c, mw - 0.032, mh - 0.032, s.glass));
  block(main, mw * 0.34, 0.008, 0.004, M.glow(C.glow, 1.1), [0, 0.09, -0.0365], { name: "glow.bar", sharp: true });
  return g;
}

function wing(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "istasyon";
  const shell = M.shell();
  const dark = M.dark();
  const topY = DESK_HEIGHT - CONSOLE_TOP;
  const kick = 0.07;
  block(g, s.w - 0.004, CONSOLE_TOP, s.d - 0.004, shell, [0, topY, 0], { name: "wing.top" });
  const bd = s.d - 0.08;
  const bz = -0.02;
  block(g, s.w - 0.04, topY - kick, bd, M.shade(), [0, kick, bz], { name: "wing.body" });
  block(g, s.w - 0.1, kick + 0.004, bd - 0.06, dark, [0, 0, bz - 0.01], { name: "wing.kick" });
  const fz = bz + bd / 2;
  const n = 3;
  const dw = (s.w - 0.08 - (n - 1) * 0.008) / n;
  for (let k = 0; k < n; k++) {
    const x = -(s.w - 0.08) / 2 + dw / 2 + k * (dw + 0.008);
    block(g, dw, topY - kick - 0.04, 0.012, shell, [x, kick + 0.02, fz + 0.004], { name: "wing.door" });
    block(g, 0.12, 0.01, 0.012, dark, [x, topY - 0.08, fz + 0.016], { name: "wing.pull" });
  }
  block(g, s.w - 0.1, 0.006, 0.006, M.glow(C.glow, 1.0), [0, DESK_HEIGHT - 0.026, s.d / 2 - 0.001], { name: "glow.edge" });
  block(g, 0.46, 0.008, 0.16, dark, [-0.18, DESK_HEIGHT, 0.2], { name: "wing.deck" });
  const cyan = M.glow(C.glow, 1.1);
  const btn = (k: number) => (k === 3 ? M.glow(C.green, 1.1) : k === 8 ? M.glow(TONE.accentSoft, 1.1) : cyan);
  for (let k = 0; k < 12; k++) put(g, G.box(0.03, 0.006, 0.03), btn(k), [-0.33 + (k % 6) * 0.06, DESK_HEIGHT + 0.011, 0.17 + Math.floor(k / 6) * 0.06], { name: "glow.button", shadow: false });
  block(g, 0.26, 0.008, 0.16, dark, [0.3, DESK_HEIGHT, 0.2], { name: "wing.deck" });
  for (let k = 0; k < 3; k++) {
    block(g, 0.01, 0.002, 0.12, M.glow(C.glow, 0.6), [0.22 + k * 0.08, DESK_HEIGHT + 0.008, 0.2], { name: "wing.slider", sharp: true });
    block(g, 0.034, 0.018, 0.024, M.trim(), [0.22 + k * 0.08, DESK_HEIGHT + 0.008, 0.16 + k * 0.03], { name: "wing.knob" });
  }
  const mw = 0.6;
  const mh = 0.38;
  for (const sx of [-1, 1]) {
    const x = sx * 0.4;
    block(g, 0.16, 0.012, 0.1, dark, [x, DESK_HEIGHT, -s.d / 2 + 0.125], { name: "wing.foot" });
    block(g, 0.05, 0.22, 0.025, dark, [x, DESK_HEIGHT + 0.012, -s.d / 2 + 0.125], { name: "wing.neck" });
    monitor(g, mw, mh, s.glass, [x, DESK_HEIGHT + 0.13 + mh / 2, -s.d / 2 + 0.17], -0.1, sx < 0 ? "left" : "right", (c) => {
      const sw = mw - 0.032;
      plane(c, sw * 0.62, 0.016, faceMat(C.glow, s.glass, 1.2), [-sw * 0.16, mh / 2 - 0.05, 0.001], "face.header");
      const bars = [0.6, 0.35, 0.8, 0.5, 0.7];
      bars.forEach((b, k) => {
        const bw = (sw - 0.1) * b;
        plane(c, bw, 0.02, faceMat(k === 2 ? TONE.accentSoft : C.glowSoft, s.glass, 0.9), [-(sw - 0.1) / 2 + bw / 2, mh / 2 - 0.1 - k * 0.045, 0.001], "face.bar");
      });
    });
  }
  return g;
}

function capsuleTubes(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "kapsul borulari";
  const shell = M.shell();
  const trim = M.trim();
  const dark = M.dark();
  const kick = 0.04;
  block(g, s.w - 0.06, kick + 0.004, s.d - 0.06, dark, [0, 0, 0], { name: "tubes.kick" });
  block(g, s.w - 0.004, PLINTH_H - kick, s.d - 0.004, shell, [0, kick, 0], { name: "tubes.plinth" });
  block(g, s.w - 0.12, 0.006, 0.004, M.glow(C.glow, 1.0), [0, PLINTH_H - 0.032, (s.d - 0.004) / 2 + 0.0015], { name: "glow.edge", sharp: true });
  const glass = mat(C.glass, { rough: 0.05, opacity: 0.3, side: THREE.DoubleSide });
  const carriers = [M.glow(C.glow, 0.55), mat(TONE.carrier, { rough: 0.35, glow: 0.6 })];
  const chrome = M.chrome();
  const base = PLINTH_H + 0.1;
  const glassH = TUBE_TOP - base;
  const oct: [number, number, number] = [0, Math.PI / 8, 0];
  const heights = [
    [0.62, 1.38],
    [1.0, 1.86],
  ];
  [-1, 1].forEach((sx, k) => {
    const x = sx * 0.44;
    put(g, G.cyl(0.36, 0.36, 0.1, 8), trim, [x, PLINTH_H + 0.05, 0], { rot: oct, name: "tubes.collar" });
    put(g, G.ring(TUBE_R - 0.004, TUBE_R + 0.03, 24), dark, [x, base + 0.0015, 0], { rot: FLAT, name: "tubes.seat", shadow: false });
    put(g, G.circle(TUBE_R - 0.02, 24), M.glow(C.glowSoft, 0.6), [x, base + 0.002, 0], { rot: FLAT, name: "glow.base" });
    put(g, G.cyl(TUBE_R, TUBE_R, glassH, 24, true), glass, [x, base + glassH / 2, 0], { name: "tubes.glass" });
    for (let q = 0; q < 4; q++) {
      const a = Math.PI / 4 + (q * Math.PI) / 2;
      put(g, G.bev(0.03, glassH, 0.03, 0.004), shell, [x + Math.cos(a) * 0.312, base + glassH / 2, Math.sin(a) * 0.312], { rot: [0, Math.PI / 4, 0], name: "tubes.rail" });
    }
    put(g, G.cyl(0.362, 0.362, 0.012, 8), M.glow(C.glow, 1.0), [x, TUBE_TOP - 0.004, 0], { rot: oct, name: "glow.cap" });
    put(g, G.cyl(0.38, 0.38, 0.14, 8), shell, [x, TUBE_TOP + 0.072, 0], { rot: oct, name: "tubes.cap" });
    put(g, G.cyl(0.384, 0.384, 0.012, 8), dark, [x, TUBE_TOP + 0.1, 0], { rot: oct, name: "tubes.capSeam" });
    put(g, G.cyl(TUBE_R + 0.003, TUBE_R + 0.003, 0.012, 24, true), M.glow(C.glow, 0.9), [x, 1.3, 0], { name: "glow.ring" });
    for (const y of heights[k]) {
      put(g, G.cyl(0.068, 0.068, 0.17, 16), carriers[k], [x, y, 0], { name: "tubes.carrier" });
      for (const e of [-1, 1]) put(g, G.cyl(0.074, 0.074, 0.03, 16), chrome, [x, y + e * 0.085, 0], { name: "tubes.carrierEnd" });
    }
  });
  block(g, 0.5, 0.1, 0.2, shell, [0, TUBE_TOP + 0.02, 0], { name: "tubes.manifold" });
  block(g, 0.16, 0.5, 0.16, shell, [0, TUBE_TOP + 0.12, 0], { name: "tubes.riser" });
  block(g, 0.2, 0.05, 0.2, trim, [0, TUBE_TOP + 0.6, 0], { name: "tubes.riserCap" });
  block(g, 0.008, 0.36, 0.004, M.glow(C.glow, 1.0), [0, TUBE_TOP + 0.18, 0.0815], { name: "glow.riser", sharp: true });
  const cz = s.d / 2 - 0.1;
  const cf = cz + 0.08;
  block(g, 0.3, 0.74, 0.16, shell, [0, PLINTH_H, cz], { name: "tubes.console" });
  block(g, 0.24, 0.16, 0.01, dark, [0, PLINTH_H + 0.48, cf + 0.003], { name: "tubes.bezel" });
  plane(g, 0.21, 0.13, screenMat(false), [0, PLINTH_H + 0.56, cf + 0.0095], "tubes.display");
  plane(g, 0.14, 0.014, faceMat(C.glow, false, 1.1), [-0.025, PLINTH_H + 0.6, cf + 0.0105], "tubes.readout");
  plane(g, 0.09, 0.014, faceMat(TONE.accentSoft, false, 0.9), [-0.05, PLINTH_H + 0.565, cf + 0.0105], "tubes.readout");
  plane(g, 0.12, 0.014, faceMat(C.glowSoft, false, 0.8), [-0.035, PLINTH_H + 0.53, cf + 0.0105], "tubes.readout");
  block(g, 0.22, 0.22, 0.012, M.shade(), [0, PLINTH_H + 0.12, cf + 0.004], { name: "tubes.hatch" });
  block(g, 0.1, 0.014, 0.014, dark, [0, PLINTH_H + 0.3, cf + 0.017], { name: "tubes.handle" });
  block(g, 0.06, 0.01, 0.004, M.glow(C.green, 1.3), [0, PLINTH_H + 0.68, cf + 0.0015], { name: "glow.ready" });
  return g;
}

export const BOARD_NAME = "durum panosu";
export const LAMP = { size: 0.026, lift: 0.0035 };

export function statusLamps(s: Size): [number, number, number][] {
  const h = BOARD_HIGH - BOARD_LOW;
  const sw = s.w - 0.1;
  const sh = h - 0.1;
  const cols = 5;
  const gap = 0.04;
  const cardW = (sw - 0.12 - (cols - 1) * gap) / cols;
  const cardH = (sh - 0.18 - gap) / 2;
  return Array.from({ length: 10 }, (_, k) => {
    const x = -sw / 2 + 0.06 + cardW / 2 + (k % cols) * (cardW + gap);
    const y = sh / 2 - 0.14 - cardH / 2 - Math.floor(k / cols) * (cardH + gap);
    return [x + cardW / 2 - 0.04, BOARD_LOW + h / 2 + y + cardH / 2 - 0.04, 0.0115 + 0.0055];
  });
}

function statusBoard(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "durum panosu";
  const dark = M.dark();
  for (const sx of [-1, 1]) {
    const x = sx * (s.w / 2 - 0.3);
    block(g, 0.12, 0.035, s.d - 0.004, dark, [x, 0, 0], { name: "board.foot" });
    block(g, 0.06, BOARD_LOW - 0.015, 0.05, M.trim(), [x, 0.035, -0.02], { name: "board.post" });
  }
  const h = BOARD_HIGH - BOARD_LOW;
  put(g, G.bev(s.w - 0.004, h, 0.06, 0.01), panelMat(s.glass), [0, BOARD_LOW + h / 2, -0.02], { name: "panel.board", shadow: !s.glass });
  put(g, G.bev(s.w - 0.3, h - 0.3, 0.02, 0.006), panelMat(s.glass), [0, BOARD_LOW + h / 2, -0.059], { name: "panel.spine", shadow: !s.glass });
  block(g, s.w - 0.02, 0.026, 0.07, dark, [0, BOARD_HIGH - 0.004, -0.02], { name: "board.cap" });
  block(g, s.w - 0.2, 0.006, 0.004, M.glow(C.glow, 1.1), [0, BOARD_HIGH + 0.006, 0.0165], { name: "glow.cap", sharp: true });
  const sw = s.w - 0.1;
  const sh = h - 0.1;
  const face = group(g, [0, BOARD_LOW + h / 2, 0.0115], 0, "board.face");
  plane(face, sw, sh, screenMat(s.glass), [0, 0, 0], "screen.board");
  plane(face, sw * 0.42, 0.04, faceMat(C.glow, s.glass, 1.1), [-sw / 2 + 0.06 + sw * 0.21, sh / 2 - 0.07, 0.002], "face.header");
  plane(face, 0.18, 0.04, faceMat(TONE.accentSoft, s.glass, 0.9), [sw / 2 - 0.06 - 0.09, sh / 2 - 0.07, 0.002], "face.tag");
  const cols = 5;
  const gap = 0.04;
  const cardW = (sw - 0.12 - (cols - 1) * gap) / cols;
  const cardH = (sh - 0.18 - gap) / 2;
  const card = cardMat(s.glass);
  const label = faceMat(TONE.label, s.glass, 0.6);
  const eye = faceMat(C.glowSoft, s.glass, 1.4);
  const head = faceMat(TONES.robots.face, s.glass, 0.5);
  const dimBar = faceMat(TONE.dim, s.glass, 0.4);
  for (let k = 0; k < 10; k++) {
    const col = k % cols;
    const row = Math.floor(k / cols);
    const x = -sw / 2 + 0.06 + cardW / 2 + col * (cardW + gap);
    const y = sh / 2 - 0.14 - cardH / 2 - row * (cardH + gap);
    put(face, G.bev(cardW, cardH, 0.004, 0.0015), card, [x, y, 0.003], { name: "face.card", shadow: false });
    const hy = y + cardH * 0.17;
    put(face, G.bev(0.15, 0.11, 0.004, 0.0015), head, [x, hy, 0.007], { name: "face.head", shadow: false });
    for (const ex of [-1, 1]) plane(face, 0.03, 0.022, eye, [x + ex * 0.034, hy + 0.004, 0.0095], "face.eye");
    plane(face, 0.026, 0.026, faceMat(STATUS[k], s.glass, 1.2), [x + cardW / 2 - 0.04, y + cardH / 2 - 0.04, 0.0055], "face.status");
    plane(face, cardW * 0.62, 0.022, label, [x, y - cardH * 0.12, 0.0055], "face.label");
    plane(face, cardW * 0.7, 0.02, dimBar, [x, y - cardH * 0.3, 0.0055], "face.track");
    const p = 0.25 + ((k * 37) % 70) / 100;
    put(face, G.bev(cardW * 0.7 * p, 0.02, 0.002, 0.0005), faceMat(STATUS[k], s.glass, 1.1), [x - cardW * 0.35 + (cardW * 0.7 * p) / 2, y - cardH * 0.3, 0.0065], { name: "face.progress", shadow: false });
  }
  return g;
}

function bench(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "bakim";
  const shell = M.shell();
  const shade = M.shade();
  const dark = M.dark();
  const topY = BENCH_H - 0.05;
  block(g, s.w - 0.004, 0.05, s.d - 0.004, shell, [0, topY, 0], { name: "bench.top" });
  block(g, s.w - 0.1, 0.006, 0.004, M.glow(C.glow, 1.0), [0, topY + 0.016, (s.d - 0.004) / 2 + 0.0015], { name: "glow.edge", sharp: true });
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) block(g, 0.05, topY, 0.05, shade, [sx * (s.w / 2 - 0.06), 0, sz * (s.d / 2 - 0.06)], { name: "bench.leg" });
  block(g, s.w - 0.16, 0.025, s.d - 0.16, shade, [0, 0.16, 0], { name: "bench.shelf" });
  const cabX = s.w / 2 - 0.42;
  const cd = s.d - 0.12;
  block(g, 0.62, topY - 0.2, cd, shade, [cabX, 0.2, 0], { name: "bench.cabinet" });
  for (let k = 0; k < 3; k++) {
    const y = 0.215 + k * 0.206;
    block(g, 0.6, 0.198, 0.012, shell, [cabX, y, cd / 2 + 0.004], { name: "bench.drawer" });
    block(g, 0.18, 0.012, 0.014, dark, [cabX, y + 0.16, cd / 2 + 0.017], { name: "bench.pull" });
  }
  for (let k = 0; k < 2; k++) block(g, 0.5, 0.08, 0.36, k ? M.trim() : mat(C.coral, { rough: 0.6 }), [-0.75 + k * 0.6, 0.185, -0.05], { name: "bench.bin" });
  block(g, s.w - 0.004, 0.07, 0.035, shade, [0, BENCH_H, -s.d / 2 + 0.0195], { name: "bench.lip" });
  const tray = group(g, [-0.18, BENCH_H, -0.22], 0, "bench.tray");
  block(tray, 0.56, 0.03, 0.2, M.trim(), [0, 0, 0], { name: "tray.base" });
  const tool = M.dark();
  for (let k = 0; k < 4; k++) block(tray, 0.022, 0.012, 0.16 - (k % 2) * 0.03, tool, [-0.22 + k * 0.05, 0.03, 0], { name: "tray.wrench" });
  for (let k = 0; k < 3; k++) put(tray, G.cyl(0.011, 0.011, 0.15, 10), k === 1 ? mat(C.sky, { rough: 0.5 }) : mat(C.coral, { rough: 0.5 }), [0.04 + k * 0.06, 0.042, 0], { rot: [Math.PI / 2, 0, 0], name: "tray.driver" });
  const bins = group(g, [-1.12, BENCH_H, -0.1], -Math.PI / 2, "bench.parts");
  block(bins, 0.3, 0.3, 0.26, shell, [0, 0, 0], { name: "parts.case" });
  const binTone = [mat(C.sky, { rough: 0.5 }), M.trim(), mat(C.coral, { rough: 0.5 })];
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 3; c++) block(bins, 0.08, 0.07, 0.012, binTone[(r + c) % 3], [-0.09 + c * 0.09, 0.03 + r * 0.09, 0.134], { name: "parts.drawer" });
  const arm = group(g, [-0.68, BENCH_H, 0.12], Math.PI / 2, "bench.arm");
  block(arm, 0.2, 0.02, 0.2, dark, [0, 0, 0], { name: "arm.plate" });
  put(arm, G.cyl(0.075, 0.08, 0.04, 20), M.trim(), [0, 0.04, 0], { name: "arm.base" });
  block(arm, 0.1, 0.1, 0.11, shell, [0, 0.06, 0], { name: "arm.shoulder" });
  put(arm, G.cyl(0.045, 0.045, 0.13, 16), dark, [0, 0.13, 0], { rot: [Math.PI / 2, 0, 0], name: "arm.joint" });
  const upper = group(arm, [0, 0.13, 0], 0, "arm.upper");
  upper.rotation.z = -0.55;
  block(upper, 0.07, 0.3, 0.06, shell, [0, 0, 0], { name: "arm.segment" });
  for (const sz of [-1, 1]) block(upper, 0.012, 0.18, 0.004, M.glow(C.glow, 1.0), [0, 0.07, sz * 0.0315], { name: "glow.arm", sharp: true });
  put(upper, G.cyl(0.038, 0.038, 0.09, 16), dark, [0, 0.3, 0], { rot: [Math.PI / 2, 0, 0], name: "arm.elbow" });
  const fore = group(upper, [0, 0.3, 0], 0, "arm.fore");
  fore.rotation.z = 1.45;
  block(fore, 0.055, 0.22, 0.05, shell, [0, 0, 0], { name: "arm.segment" });
  block(fore, 0.07, 0.035, 0.06, dark, [0, 0.215, 0], { name: "arm.wrist" });
  for (const sx of [-1, 1]) block(fore, 0.016, 0.06, 0.03, dark, [sx * 0.022, 0.248, 0], { name: "arm.claw" });
  const head = group(g, [0.32, BENCH_H, 0.08], -Math.PI / 2, "bench.head");
  block(head, 0.12, 0.03, 0.12, M.trim(), [0, 0, 0], { name: "head.stand" });
  block(head, 0.05, 0.04, 0.05, dark, [0, 0.028, 0], { name: "head.neck" });
  block(head, 0.22, 0.18, 0.2, shell, [0, 0.06, 0], { name: "head.shell" });
  block(head, 0.17, 0.07, 0.012, M.ink(), [0, 0.115, 0.104], { name: "head.visor" });
  for (const ex of [-1, 1]) {
    put(head, G.plane(0.034, 0.026), M.glow(C.glow, 1.4), [ex * 0.045, 0.15, 0.1115], { name: "glow.eye" });
    block(head, 0.016, 0.07, 0.07, M.trim(), [ex * 0.118, 0.115, 0], { name: "head.ear" });
  }
  const box = group(g, [0.82, BENCH_H, -0.05], 0, "bench.toolbox");
  const coral = mat(C.coral, { rough: 0.55 });
  block(box, 0.42, 0.11, 0.22, coral, [0, 0, 0], { name: "toolbox.body" });
  block(box, 0.424, 0.012, 0.224, dark, [0, 0.11, 0], { name: "toolbox.seam" });
  block(box, 0.42, 0.06, 0.22, coral, [0, 0.122, 0], { name: "toolbox.lid" });
  for (const sx of [-1, 1]) {
    block(box, 0.02, 0.06, 0.02, dark, [sx * 0.12, 0.18, 0], { name: "toolbox.post" });
    block(box, 0.04, 0.03, 0.006, M.trim(), [sx * 0.13, 0.1, 0.113], { name: "toolbox.latch" });
  }
  block(box, 0.26, 0.02, 0.03, dark, [0, 0.24, 0], { name: "toolbox.handle" });
  return g;
}

export const ITEMS: Record<string, ModelSpec> = {
  robot_station: { build: robotStation, board: true },
  robot_bay: { build: robotBay },
};

export const DECOR: Record<string, ModelSpec> = {
  istasyon: { build: wing, front: "stand", board: true },
  "kapsul borulari": { build: capsuleTubes, front: "south" },
  "durum panosu": { build: statusBoard, front: "east", board: true },
  bakim: { build: bench, front: "north" },
  "yuva bolmesi": { build: fin, front: "wall" },
  sarj: { build: charger, front: "wall" },
};
