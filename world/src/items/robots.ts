import * as THREE from "three";
import { DESK_HEIGHT, OFFICE_BACK, clearOffset, officeChair, seatExtra } from "./furniture";
import { C, G, M, block, group, mat, put } from "./kit";
import type { ModelSpec, Size } from "./spec";
import { TONES } from "../scene/theme";

export const BAY_PLATE = 0.025;
export const BAY_PAD_R = 0.5;
export const BAY_STAND_Z = 0.13;
export const FIN_HEIGHT = 1.3;
export const FIN_LOW = 0.5;
export const FIN_T = 0.1;
export const CHARGER_H = 1.5;
export const CHARGER_W = 0.86;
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
export const CHAIR_TUCK_Z = 0.53;

const TONE = {
  plate: TONES.robots.plate,
  pad: TONES.robots.pad,
  seam: TONES.robots.seam,
  deck: TONES.robots.deck,
  card: TONES.robots.card,
  label: TONES.robots.label,
  dim: TONES.robots.dim,
  hazard: TONES.robots.hazard,
};

const STATUS = [C.green, C.glow, C.amber, C.green, TONE.dim, C.glow, C.green, C.amber, C.glow, C.green];

function panelMat(glass: boolean): THREE.MeshStandardMaterial {
  return glass ? mat(C.glass, { rough: 0.06, opacity: 0.26 }) : M.shell();
}

function screenMat(glass: boolean): THREE.MeshStandardMaterial {
  if (glass) return mat(C.screen, { rough: 0.1, emissive: TONES.robots.screenGlow, glow: 0.8, opacity: 0.34, side: THREE.DoubleSide });
  return mat(C.screen, { rough: 0.25, emissive: TONES.robots.screenGlow, glow: 1 });
}

function faceMat(color: string, glass: boolean, glow = 0.9): THREE.MeshStandardMaterial {
  return mat(color, { rough: 0.4, glow, side: glass ? THREE.DoubleSide : THREE.FrontSide });
}

function topRounded(w: number, h: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  s.lineTo(w / 2, 0);
  s.lineTo(w / 2, h - r);
  s.quadraticCurveTo(w / 2, h, w / 2 - r, h);
  s.lineTo(-w / 2 + r, h);
  s.quadraticCurveTo(-w / 2, h, -w / 2, h - r);
  s.lineTo(-w / 2, 0);
  return s;
}

function plane(parent: THREE.Object3D, w: number, h: number, material: THREE.Material, at: [number, number, number], name: string): THREE.Mesh {
  return put(parent, G.plane(w, h), material, at, { name, shadow: false });
}

function robotBay(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "robot_bay";
  const plate = mat(TONE.plate, { rough: 0.55 });
  block(g, s.w - 0.004, BAY_PLATE, s.d - 0.004, plate, [0, 0, 0], { r: 0.05, name: "bay.plate" });
  put(g, G.cyl(BAY_PAD_R, BAY_PAD_R, 0.006, 32), mat(TONE.pad, { rough: 0.45 }), [0, BAY_PLATE + 0.003, BAY_STAND_Z], { name: "bay.lift" });
  put(g, G.ring(BAY_PAD_R + 0.006, BAY_PAD_R + 0.03, 32), M.glow(C.glow, 1.1), [0, BAY_PLATE + 0.0065, BAY_STAND_Z], { rot: [-Math.PI / 2, 0, 0], name: "glow.ring" });
  put(g, G.ring(BAY_PAD_R - 0.09, BAY_PAD_R - 0.08, 32), mat(TONE.seam, { rough: 0.5 }), [0, BAY_PLATE + 0.0068, BAY_STAND_Z], { rot: [-Math.PI / 2, 0, 0], name: "glow.seam" });
  put(g, G.circle(0.07, 24), M.glow(C.glowSoft, 0.6), [0, BAY_PLATE + 0.0068, BAY_STAND_Z], { rot: [-Math.PI / 2, 0, 0], name: "glow.core" });
  const edge = M.glow(C.glow, 0.8);
  for (const sx of [-1, 1]) block(g, 0.02, 0.008, s.d - 0.2, edge, [sx * (s.w / 2 - 0.05), BAY_PLATE, 0], { name: "glow.side" });
  const hazard = mat(TONE.hazard, { rough: 0.6 });
  for (let k = 0; k < 7; k++) put(g, G.box(0.1, 0.003, 0.03), hazard, [-0.48 + k * 0.16, BAY_PLATE + 0.0015, s.d / 2 - 0.06], { name: "glow.hazard", shadow: false });
  return g;
}

function charger(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "sarj";
  const y0 = BAY_PLATE + 0.001;
  const shell = M.shell();
  const trim = M.trim();
  const dark = M.dark();
  block(g, s.w - 0.004, 0.06, s.d - 0.004, M.shade(), [0, y0, 0], { r: 0.05, name: "charger.foot" });
  const back = put(g, G.extrude(`charger:${CHARGER_W}:${CHARGER_H}`, () => topRounded(CHARGER_W, CHARGER_H, 0.16), 0.08), shell, [0, y0 + 0.06, -s.d / 2 + 0.045], { name: "charger.back" });
  back.castShadow = true;
  put(g, G.extrude(`charger.inner:${CHARGER_W}`, () => topRounded(CHARGER_W - 0.26, CHARGER_H - 0.36, 0.1), 0.012), mat(TONE.pad, { rough: 0.5 }), [0, y0 + 0.2, -s.d / 2 + 0.091], { name: "charger.recess" });
  block(g, 0.2, 0.12, 0.02, dark, [0, y0 + 0.82, -s.d / 2 + 0.104], { r: 0.02, name: "charger.port" });
  put(g, G.circle(0.045, 24), M.glow(C.green, 1.4), [0, y0 + CHARGER_H - 0.1, -s.d / 2 + 0.0861], { name: "glow.charge" });
  block(g, 0.32, 0.018, 0.012, M.glow(C.glow, 1.0), [0, y0 + CHARGER_H - 0.23, -s.d / 2 + 0.104], { name: "glow.bar" });
  const pad = mat(C.cushion, { rough: 0.8 });
  for (const h of ARM_HEIGHTS) {
    for (const sx of [-1, 1]) {
      const hx = sx * (CHARGER_W / 2 - 0.02);
      const hz = -s.d / 2 + 0.06;
      put(g, G.cyl(0.03, 0.03, 0.1, 16), trim, [hx, h, hz], { name: "charger.hinge" });
      const dir = new THREE.Vector3(sx * Math.sin(ARM_OPEN), 0, Math.cos(ARM_OPEN));
      const mid = new THREE.Vector3(hx, h, hz).addScaledVector(dir, ARM_LEN / 2);
      put(g, G.rbox(0.045, 0.05, ARM_LEN, 0.018), shell, [mid.x, mid.y, mid.z], { rot: [0, sx * ARM_OPEN, 0], name: "charger.arm" });
      const tip = new THREE.Vector3(hx, h, hz).addScaledVector(dir, ARM_LEN - 0.01);
      put(g, G.rbox(0.05, 0.075, 0.04, 0.016), pad, [tip.x - sx * 0.02, tip.y, tip.z - 0.005], { rot: [0, sx * (ARM_OPEN - Math.PI / 2), 0], name: "charger.pad" });
    }
  }
  return g;
}

function finShape(len: number, high: number, low: number): THREE.Shape {
  const r = 0.16;
  const s = new THREE.Shape();
  s.moveTo(-len / 2, 0);
  s.lineTo(len / 2, 0);
  s.lineTo(len / 2, high - r);
  s.quadraticCurveTo(len / 2, high, len / 2 - r, high);
  s.lineTo(len / 2 - 0.32, high);
  s.bezierCurveTo(len / 2 - 0.75, high, -len / 2 + 0.35, low, -len / 2 + 0.12, low);
  s.quadraticCurveTo(-len / 2, low, -len / 2, low - 0.12);
  s.lineTo(-len / 2, 0);
  return s;
}

function fin(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "yuva bolmesi";
  const len = s.d - 0.004;
  const body = put(g, G.extrude(`fin:${len}`, () => finShape(len, FIN_HEIGHT, FIN_LOW), FIN_T), M.shell(), [0, 0, 0], { rot: [0, Math.PI / 2, 0], name: "fin.body" });
  body.castShadow = true;
  block(g, FIN_T + 0.012, 0.05, s.d - 0.01, M.trim(), [0, 0, 0], { name: "fin.foot" });
  const strip = M.glow(C.glow, 1.0);
  for (const sx of [-1, 1]) {
    block(g, 0.004, 0.014, s.d - 0.2, strip, [sx * (FIN_T / 2 + 0.002), 0.3, 0], { name: "glow.strip" });
    block(g, 0.004, FIN_HEIGHT - 0.5, 0.014, strip, [sx * (FIN_T / 2 + 0.002), 0.4, -s.d / 2 + 0.16], { name: "glow.post" });
  }
  return g;
}

function monitor(parent: THREE.Object3D, w: number, h: number, glass: boolean, at: [number, number, number], tilt: number, key: string, content: (screen: THREE.Group) => void): THREE.Group {
  const m = group(parent, at, 0, `monitor.${key}`);
  m.rotation.x = tilt;
  put(m, G.rbox(w, h, 0.045, 0.02), panelMat(glass), [0, 0, 0], { name: "panel.housing", shadow: !glass });
  plane(m, w - 0.05, h - 0.05, screenMat(glass), [0, 0, 0.0235], `screen.${key}`);
  const c = group(m, [0, 0, 0.025], 0, `content.${key}`);
  content(c);
  return m;
}

function stationContent(c: THREE.Group, w: number, h: number, glass: boolean): void {
  plane(c, w * 0.86, 0.022, faceMat(C.glow, glass, 1.2), [0, h / 2 - 0.06, 0.001], "face.header");
  const dot = faceMat(C.glowSoft, glass, 1.4);
  const busy = faceMat(C.green, glass, 1.2);
  for (let k = 0; k < 10; k++) {
    const col = k % 5;
    const row = Math.floor(k / 5);
    const x = -w * 0.32 + col * w * 0.16;
    const y = h * 0.12 - row * h * 0.3;
    put(c, G.circle(0.03, 20), k % 3 === 0 ? busy : dot, [x, y, 0.001], { name: "face.robot", shadow: false });
    plane(c, 0.09, 0.012, faceMat(TONE.label, glass, 0.5), [x, y - 0.06, 0.001], "face.label");
  }
}

function robotStation(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "robot_station";
  const shell = M.shell();
  const shade = M.shade();
  const topY = DESK_HEIGHT - CONSOLE_TOP;
  block(g, s.w - 0.004, CONSOLE_TOP, s.d - 0.004, shell, [0, topY, 0], { r: 0.05, name: "console.top" });
  const pedW = 0.27;
  for (const sx of [-1, 1]) {
    block(g, pedW, topY, s.d - 0.04, shade, [sx * (s.w / 2 - pedW / 2 - 0.02), 0, 0], { r: 0.03, name: "console.pedestal" });
    for (let k = 0; k < 2; k++)
      block(g, pedW - 0.06, 0.008, 0.012, M.trim(), [sx * (s.w / 2 - pedW / 2 - 0.02), 0.22 + k * 0.24, s.d / 2 - 0.02], { name: "console.pull" });
  }
  block(g, s.w - 2 * pedW - 0.04, 0.44, 0.03, shade, [0, topY - 0.46, -s.d / 2 + 0.06], { name: "console.modesty" });
  block(g, s.w - 0.1, 0.006, 0.006, M.glow(C.glow, 1.0), [0, DESK_HEIGHT - 0.026, s.d / 2 - 0.001], { name: "glow.edge" });
  put(g, G.rbox(0.62, 0.012, 0.24, 0.02), mat(TONE.deck, { rough: 0.2, emissive: TONES.robots.deckGlow, glow: 1 }), [-0.06, DESK_HEIGHT + 0.006, 0.12], { name: "screen.deck" });
  const keys = faceMat(C.glowSoft, s.glass, 0.9);
  for (let k = 0; k < 10; k++) put(g, G.box(0.034, 0.004, 0.022), keys, [-0.06 - 0.25 + (k % 5) * 0.06, DESK_HEIGHT + 0.0135, 0.075 + Math.floor(k / 5) * 0.05], { name: "glow.key", shadow: false });
  const lx = s.w / 2 - pedW / 2 - 0.02;
  block(g, 0.16, 0.07, 0.26, M.trim(), [lx, DESK_HEIGHT, 0.04], { r: 0.03, name: "lever.housing" });
  block(g, 0.03, 0.006, 0.2, M.ink(), [lx, DESK_HEIGHT + 0.07, 0.04], { name: "lever.slot" });
  const lever = group(g, [lx, DESK_HEIGHT + 0.07, 0.04], 0, "lever");
  lever.rotation.x = LEVER_TILT;
  put(lever, G.cyl(0.014, 0.016, LEVER_LEN, 14), M.chrome(), [0, LEVER_LEN / 2, 0], { name: "lever.handle" });
  put(lever, G.sphere(0.04, 20, 14), mat(C.coral, { rough: 0.35 }), [0, LEVER_LEN + 0.02, 0], { name: "lever.knob" });
  put(g, G.cyl(0.03, 0.04, 0.05, 16), M.dark(), [0, DESK_HEIGHT, -s.d / 2 + 0.12], { name: "console.neck.base" });
  put(g, G.box(0.06, 0.16, 0.03), M.dark(), [0, DESK_HEIGHT + 0.1, -s.d / 2 + 0.12], { name: "console.neck" });
  const mw = 1.1;
  const mh = 0.5;
  monitor(g, mw, mh, s.glass, [0, DESK_HEIGHT + 0.16 + mh / 2, -s.d / 2 + 0.16], -0.08, "main", (c) => stationContent(c, mw - 0.05, mh - 0.05, s.glass));
  block(g, mw - 0.2, 0.014, 0.02, M.glow(C.glow, 1.1), [0, DESK_HEIGHT + 0.2 + mh, -s.d / 2 + 0.17], { name: "glow.bar" });
  return g;
}

function wing(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "istasyon";
  const shell = M.shell();
  const topY = DESK_HEIGHT - CONSOLE_TOP;
  block(g, s.w - 0.004, CONSOLE_TOP, s.d - 0.004, shell, [0, topY, 0], { r: 0.05, name: "wing.top" });
  block(g, s.w - 0.04, topY - 0.08, s.d - 0.1, M.shade(), [0, 0.08, -0.03], { r: 0.03, name: "wing.body" });
  block(g, s.w - 0.08, 0.08, s.d - 0.18, M.dark(), [0, 0, -0.05], { name: "wing.kick" });
  for (const sx of [-1, 1]) block(g, 0.006, topY - 0.2, 0.004, M.trim(), [sx * 0.27, 0.14, s.d / 2 - 0.08], { name: "wing.seam" });
  block(g, s.w - 0.1, 0.006, 0.006, M.glow(C.glow, 1.0), [0, DESK_HEIGHT - 0.026, s.d / 2 - 0.001], { name: "glow.edge" });
  const btn = [M.glow(C.glow, 1.2), M.glow(C.green, 1.1), M.glow(C.amber, 1.0)];
  for (let k = 0; k < 12; k++) put(g, G.cyl(0.014, 0.014, 0.008, 14), btn[k % 3], [-0.33 + (k % 6) * 0.06, DESK_HEIGHT + 0.004, 0.17 + Math.floor(k / 6) * 0.06], { name: "glow.button", shadow: false });
  for (let k = 0; k < 3; k++) {
    block(g, 0.016, 0.006, 0.12, M.ink(), [0.22 + k * 0.08, DESK_HEIGHT, 0.17], { name: "wing.slider" });
    block(g, 0.032, 0.02, 0.022, M.trim(), [0.22 + k * 0.08, DESK_HEIGHT + 0.006, 0.14 + k * 0.03], { name: "wing.knob" });
  }
  const mw = 0.6;
  const mh = 0.38;
  for (const sx of [-1, 1]) {
    const x = sx * 0.4;
    put(g, G.cyl(0.03, 0.04, 0.02, 16), M.dark(), [x, DESK_HEIGHT + 0.01, -s.d / 2 + 0.14], { name: "wing.foot" });
    put(g, G.box(0.04, 0.13, 0.025), M.dark(), [x, DESK_HEIGHT + 0.08, -s.d / 2 + 0.14], { name: "wing.neck" });
    monitor(g, mw, mh, s.glass, [x, DESK_HEIGHT + 0.13 + mh / 2, -s.d / 2 + 0.17], -0.1, sx < 0 ? "left" : "right", (c) => {
      plane(c, mw * 0.8, 0.016, faceMat(C.glow, s.glass, 1.2), [0, mh / 2 - 0.06, 0.001], "face.header");
      const bars = [0.6, 0.35, 0.8, 0.5, 0.7];
      bars.forEach((b, k) => {
        const bw = (mw - 0.16) * b;
        plane(c, bw, 0.02, faceMat(k % 2 ? C.green : C.glowSoft, s.glass, 0.9), [-(mw - 0.16) / 2 + bw / 2, mh / 2 - 0.11 - k * 0.045, 0.001], "face.bar");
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
  block(g, s.w - 0.004, PLINTH_H, s.d - 0.004, shell, [0, 0, 0], { r: 0.08, name: "tubes.plinth" });
  const capsule = mat(C.green, { rough: 0.3, emissive: C.green, glow: 0.7 });
  const band = M.shell();
  const heights = [
    [0.62, 1.38],
    [1.0, 1.86],
  ];
  [-1, 1].forEach((sx, k) => {
    const x = sx * 0.44;
    put(g, G.cyl(TUBE_R + 0.03, TUBE_R + 0.03, 0.1, 32), trim, [x, PLINTH_H + 0.05, 0], { name: "tubes.collar" });
    put(g, G.cyl(TUBE_R, TUBE_R, TUBE_TOP - PLINTH_H - 0.1, 32, true), mat(C.glass, { rough: 0.05, opacity: 0.3, side: THREE.DoubleSide }), [x, (TUBE_TOP + PLINTH_H + 0.1) / 2, 0], { name: "tubes.glass" });
    for (let k = 0; k < 3; k++) {
      const a = Math.PI / 2 + (k * Math.PI * 2) / 3;
      put(g, G.box(0.026, TUBE_TOP - PLINTH_H - 0.1, 0.026), shell, [x + Math.cos(a) * (TUBE_R + 0.016), (TUBE_TOP + PLINTH_H + 0.1) / 2, Math.sin(a) * (TUBE_R + 0.016)], { rot: [0, -a, 0], name: "tubes.rail" });
    }
    put(g, G.cyl(TUBE_R + 0.035, TUBE_R + 0.035, 0.14, 32), shell, [x, TUBE_TOP + 0.07, 0], { name: "tubes.cap" });
    put(g, G.torus(TUBE_R + 0.008, 0.012, 32), M.glow(C.glow, 0.9), [x, 1.3, 0], { rot: [Math.PI / 2, 0, 0], name: "glow.ring" });
    put(g, G.circle(TUBE_R - 0.02, 32), M.glow(C.glowSoft, 0.6), [x, PLINTH_H + 0.101, 0], { rot: [-Math.PI / 2, 0, 0], name: "glow.base" });
    for (const y of heights[k]) {
      put(g, G.capsule(0.075, 0.16), capsule, [x, y, 0], { name: "tubes.capsule" });
      put(g, G.cyl(0.078, 0.078, 0.03, 24), band, [x, y, 0], { name: "tubes.capsuleband" });
    }
  });
  put(g, G.cyl(0.09, 0.09, 0.88, 24), shell, [0, TUBE_TOP + 0.07, 0], { rot: [0, 0, Math.PI / 2], name: "tubes.manifold" });
  put(g, G.cyl(0.08, 0.08, 0.5, 24), shell, [0, TUBE_TOP + 0.32, 0], { name: "tubes.riser" });
  put(g, G.cyl(0.1, 0.1, 0.05, 24), trim, [0, TUBE_TOP + 0.6, 0], { name: "tubes.riserCap" });
  block(g, 0.34, 0.72, 0.2, shell, [0, PLINTH_H, s.d / 2 - 0.14], { r: 0.04, name: "tubes.console" });
  block(g, 0.22, 0.16, 0.012, M.ink(), [0, PLINTH_H + 0.38, s.d / 2 - 0.035], { r: 0.02, name: "tubes.hatch" });
  put(g, G.circle(0.02, 16), M.glow(C.green, 1.4), [0, PLINTH_H + 0.62, s.d / 2 - 0.0395], { name: "glow.ready" });
  return g;
}

function statusBoard(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "durum panosu";
  const feet = M.trim();
  for (const sx of [-1, 1]) {
    const x = sx * (s.w / 2 - 0.3);
    block(g, 0.09, 0.05, s.d - 0.004, feet, [x, 0, 0], { r: 0.02, name: "board.foot" });
    block(g, 0.05, BOARD_LOW - 0.04, 0.05, M.shade(), [x, 0.04, -0.02], { name: "board.post" });
  }
  const h = BOARD_HIGH - BOARD_LOW;
  put(g, G.rbox(s.w - 0.004, h, 0.07, 0.03), panelMat(s.glass), [0, BOARD_LOW + h / 2, -0.02], { name: "panel.board", shadow: !s.glass });
  const sw = s.w - 0.12;
  const sh = h - 0.1;
  const face = group(g, [0, BOARD_LOW + h / 2, 0.0155], 0, "board.face");
  plane(face, sw, sh, screenMat(s.glass), [0, 0, 0], "screen.board");
  plane(face, sw - 0.08, 0.05, faceMat(C.glow, s.glass, 1.1), [0, sh / 2 - 0.07, 0.002], "face.header");
  const cardW = (sw - 0.16) / 5 - 0.04;
  const cardH = (sh - 0.2) / 2 - 0.05;
  const card = faceMat(TONE.card, s.glass, 0.6);
  const label = faceMat(TONE.label, s.glass, 0.6);
  const eye = faceMat(C.glowSoft, s.glass, 1.4);
  const head = faceMat(TONES.robots.face, s.glass, 0.5);
  const dimBar = faceMat(TONE.dim, s.glass, 0.4);
  for (let k = 0; k < 10; k++) {
    const col = k % 5;
    const row = Math.floor(k / 5);
    const x = -sw / 2 + 0.1 + cardW / 2 + col * (cardW + 0.04);
    const y = sh / 2 - 0.16 - cardH / 2 - row * (cardH + 0.05);
    plane(face, cardW, cardH, card, [x, y, 0.002], "face.card");
    put(face, G.circle(0.07, 24), head, [x, y + cardH * 0.18, 0.004], { name: "face.head", shadow: false });
    for (const ex of [-1, 1]) put(face, G.circle(0.014, 12), eye, [x + ex * 0.028, y + cardH * 0.19, 0.006], { name: "face.eye", shadow: false });
    plane(face, cardW * 0.7, 0.022, label, [x, y - cardH * 0.12, 0.004], "face.label");
    plane(face, cardW * 0.7, 0.02, dimBar, [x, y - cardH * 0.3, 0.004], "face.track");
    const p = 0.25 + ((k * 37) % 70) / 100;
    plane(face, cardW * 0.7 * p, 0.02, faceMat(STATUS[k], s.glass, 1.1), [x - cardW * 0.35 + (cardW * 0.7 * p) / 2, y - cardH * 0.3, 0.006], "face.progress");
  }
  return g;
}

function bench(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "bakim";
  const shell = M.shell();
  const shade = M.shade();
  const topY = BENCH_H - 0.05;
  block(g, s.w - 0.004, 0.05, s.d - 0.004, shell, [0, topY, 0], { r: 0.04, name: "bench.top" });
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) block(g, 0.05, topY, 0.05, shade, [sx * (s.w / 2 - 0.06), 0, sz * (s.d / 2 - 0.06)], { name: "bench.leg" });
  block(g, s.w - 0.16, 0.025, s.d - 0.16, shade, [0, 0.16, 0], { name: "bench.shelf" });
  const cabX = s.w / 2 - 0.42;
  block(g, 0.62, topY - 0.2, s.d - 0.12, shade, [cabX, 0.2, 0], { r: 0.02, name: "bench.cabinet" });
  for (let k = 0; k < 3; k++) {
    const y = 0.24 + k * 0.2;
    block(g, 0.58, 0.17, 0.012, shell, [cabX, y, s.d / 2 - 0.06], { name: "bench.drawer" });
    block(g, 0.18, 0.014, 0.016, M.dark(), [cabX, y + 0.13, s.d / 2 - 0.045], { name: "bench.pull" });
  }
  for (let k = 0; k < 2; k++) block(g, 0.5, 0.08, 0.36, k ? M.trim() : mat(C.coral, { rough: 0.6 }), [-0.75 + k * 0.6, 0.185, -0.05], { r: 0.02, name: "bench.bin" });
  block(g, s.w - 0.004, 0.07, 0.035, shade, [0, BENCH_H, -s.d / 2 + 0.0195], { r: 0.012, name: "bench.lip" });
  const tray = group(g, [-0.18, BENCH_H, -0.22], 0, "bench.tray");
  block(tray, 0.56, 0.03, 0.2, M.trim(), [0, 0, 0], { r: 0.015, name: "tray.base" });
  const tool = M.dark();
  for (let k = 0; k < 4; k++) block(tray, 0.022, 0.012, 0.16 - (k % 2) * 0.03, tool, [-0.22 + k * 0.05, 0.03, 0], { name: "tray.wrench" });
  for (let k = 0; k < 3; k++) put(tray, G.cyl(0.011, 0.011, 0.15, 10), k === 1 ? mat(C.sky, { rough: 0.5 }) : mat(C.coral, { rough: 0.5 }), [0.04 + k * 0.06, 0.042, 0], { rot: [Math.PI / 2, 0, 0], name: "tray.driver" });
  const bins = group(g, [-1.12, BENCH_H, -0.1], -Math.PI / 2, "bench.parts");
  block(bins, 0.3, 0.3, 0.26, shell, [0, 0, 0], { r: 0.02, name: "parts.case" });
  const binTone = [mat(C.sky, { rough: 0.5 }), M.trim(), mat(C.coral, { rough: 0.5 })];
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 3; c++) block(bins, 0.08, 0.07, 0.012, binTone[(r + c) % 3], [-0.09 + c * 0.09, 0.03 + r * 0.09, 0.132], { name: "parts.drawer" });
  const arm = group(g, [-0.68, BENCH_H, 0.12], Math.PI / 2, "bench.arm");
  put(arm, G.cyl(0.09, 0.1, 0.05, 24), M.trim(), [0, 0.025, 0], { name: "arm.base" });
  put(arm, G.sphere(0.055, 20, 14), shell, [0, 0.09, 0], { name: "arm.shoulder" });
  const upper = group(arm, [0, 0.09, 0], 0, "arm.upper");
  upper.rotation.z = -0.55;
  put(upper, G.capsule(0.04, 0.22), shell, [0, 0.15, 0], { name: "arm.segment" });
  put(upper, G.sphere(0.045, 20, 14), M.dark(), [0, 0.3, 0], { name: "arm.elbow" });
  const fore = group(upper, [0, 0.3, 0], 0, "arm.fore");
  fore.rotation.z = 1.45;
  put(fore, G.capsule(0.033, 0.18), shell, [0, 0.12, 0], { name: "arm.segment" });
  for (const sx of [-1, 1]) put(fore, G.box(0.016, 0.07, 0.03), M.dark(), [sx * 0.025, 0.27, 0], { name: "arm.claw" });
  const head = group(g, [0.32, BENCH_H, 0.08], -Math.PI / 2, "bench.head");
  put(head, G.cyl(0.05, 0.07, 0.04, 20), M.trim(), [0, 0.02, 0], { name: "head.stand" });
  put(head, G.rbox(0.22, 0.18, 0.2, 0.07), shell, [0, 0.14, 0], { name: "head.shell" });
  put(head, G.rbox(0.17, 0.07, 0.02, 0.03), M.ink(), [0, 0.15, 0.1], { name: "head.visor" });
  for (const ex of [-1, 1]) put(head, G.circle(0.016, 14), M.glow(C.glow, 1.4), [ex * 0.04, 0.15, 0.1105], { name: "glow.eye" });
  const box = group(g, [0.82, BENCH_H, -0.05], 0, "bench.toolbox");
  block(box, 0.42, 0.18, 0.22, mat(C.coral, { rough: 0.55 }), [0, 0, 0], { r: 0.03, name: "toolbox.body" });
  block(box, 0.42, 0.012, 0.22, M.dark(), [0, 0.12, 0], { name: "toolbox.seam" });
  for (const sx of [-1, 1]) block(box, 0.02, 0.06, 0.02, M.dark(), [sx * 0.12, 0.18, 0], { name: "toolbox.post" });
  block(box, 0.26, 0.02, 0.03, M.dark(), [0, 0.24, 0], { name: "toolbox.handle" });
  return g;
}

export const ITEMS: Record<string, ModelSpec> = {
  robot_station: {
    build: robotStation,
    board: true,
    extras: (p) => [seatExtra(p, "robot_station.chair", 0, p.d / 2 + clearOffset(p, CHAIR_TUCK_Z - p.d / 2, OFFICE_BACK), Math.PI, () => officeChair())],
  },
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
