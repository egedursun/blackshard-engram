import * as THREE from "three";
import { DESK_HEIGHT, officeChair, seatExtra, tuckedZ } from "../furniture";
import { C, FLUSH, G, M, block, brandMark, group, mat, put, shared } from "../kit";
import type { ModelSpec, Size } from "../spec";
import { GLASS_PANEL, band, bend, bentPlane, disc, glowMat, hash, many, merged, onArc, screenMat, type Inst } from "./parts";
import { TONES } from "../../scene/theme";

export const HACKER = {
  userX: -0.15,
  towerW: 0.32,
  towerH: 1.12,
  screenW: 1.56,
  screenH: 0.44,
  screenR: 1.5,
  lowerY: 1.13,
  upperY: 1.61,
  screenZ: -0.27,
  top: 0.04,
  leverX: 0.36,
  leverZ: 0.3,
  leverTilt: -0.42,
  leverLen: 0.31,
  visorX: -0.5,
  visorZ: 0.3,
  mouseX: 0.32,
  mouseZ: 0.24,
  buttonZ: 0.3,
};

export const PLASMA = {
  baseR: 0.48,
  baseH: 0.14,
  postR: 0.38,
  postH: 1.62,
  coreY: 1.02,
  ringLow: 0.52,
  ringHigh: 1.52,
  posts: [Math.PI / 2, Math.PI, (3 * Math.PI) / 2],
};

export const BOARD = {
  footH: 0.04,
  bottom: 0.78,
  top: 1.86,
  thick: 0.03,
};

export const SWITCH = {
  bodyD: 0.28,
  bodyZ: -0.045,
  floor: 0.1,
  height: 1.62,
};

const CONTINENTS: [number, number, number, number][] = [
  [-0.58, 0.32, 0.27, 0.42],
  [-0.36, -0.5, 0.12, 0.38],
  [0.0, 0.48, 0.11, 0.22],
  [0.07, -0.12, 0.15, 0.4],
  [0.44, 0.36, 0.33, 0.34],
  [0.7, -0.58, 0.12, 0.14],
];

function land(u: number, v: number): boolean {
  return CONTINENTS.some(([cx, cy, rx, ry]) => ((u - cx) / rx) ** 2 + ((v - cy) / ry) ** 2 < 1);
}

const bentAt = (w: number, h: number, d: number, r: number, z: number, seg = 32) =>
  shared(`bentAt:${w}:${h}:${d}:${r}:${z}:${seg}`, () => bend(new THREE.BoxGeometry(w, h, d, seg, 1, 1).translate(0, 0, z), r));

function hackerStation(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "hacker_station";
  const H = HACKER;
  const halfW = s.w / 2;
  const halfD = s.d / 2;
  const deskL = -halfW;
  const deskR = halfW - H.towerW;
  const deskW = deskR - deskL;
  const deskX = (deskL + deskR) / 2;
  block(g, deskW, H.top, s.d, M.shell(), [deskX, DESK_HEIGHT - H.top, 0], { name: "desk.top" });
  block(g, 0.04, DESK_HEIGHT - H.top, s.d - 0.04, M.shell(), [deskL + 0.02, 0, 0], { name: "desk.leg" });
  block(g, 0.05, 0.012, s.d - 0.1, M.dark(), [deskL + 0.02, 0, 0], { name: "desk.foot" });
  block(g, deskW - 0.06, 0.12, 0.03, M.shade(), [deskX + 0.01, DESK_HEIGHT - H.top - 0.12, -halfD + 0.05], { name: "desk.rail" });
  block(g, deskW - 0.08, 0.006, 0.004, glowMat(C.glow), [deskX, DESK_HEIGHT - 0.03, halfD + 0.0005], { name: "glow.edge" });

  const tx = halfW - H.towerW / 2;
  block(g, H.towerW - 0.03, 0.05, s.d - 0.1, M.dark(), [tx, 0, -0.01], { name: "server.plinth" });
  block(g, H.towerW, H.towerH - 0.05, s.d - 0.04, M.shell(), [tx, 0.05, 0], { name: "server.case" });
  block(g, H.towerW - 0.06, H.towerH - 0.2, 0.016, M.dark(), [tx, 0.1, halfD - 0.012], { name: "server.front" });
  block(g, 0.006, H.towerH - 0.24, 0.004, glowMat(C.glow), [tx - H.towerW / 2 + 0.014, 0.12, halfD - 0.019], { name: "glow.seam" });
  block(g, 0.004, H.towerH - 0.3, s.d - 0.2, M.panel(), [halfW + 0.001, 0.16, 0], { name: "server.side" });
  block(g, 0.004, 0.012, s.d - 0.3, M.shade(), [halfW + 0.003, 0.3, 0], { name: "server.side.seam", sharp: true });
  const vents: Inst[] = [];
  for (let k = 0; k < 4; k++) vents.push({ p: [tx, 0.13 + k * 0.026, halfD - 0.003] });
  many(g, G.box(H.towerW - 0.11, 0.008, 0.003), M.ink(), vents, "server.grille");
  const lights: Inst[] = [];
  for (let r = 0; r < 9; r++)
    for (let c = 0; c < 4; c++) if (hash(r * 7 + c) > 0.3) lights.push({ p: [tx - 0.08 + c * 0.05, 0.26 + r * 0.075, halfD - 0.004] });
  many(g, G.box(0.03, 0.012, 0.005), glowMat(C.glow), lights, "glow.server");
  many(g, G.box(0.03, 0.012, 0.005), glowMat(TONES.komuta.ok), lights.filter((_, k) => k % 5 === 2).map((l) => ({ p: [l.p[0], l.p[1] + 0.025, l.p[2]] as [number, number, number] })), "glow.server.ok");
  many(
    g,
    G.bev(0.21, 0.026, 0.008),
    M.trim(),
    [0, 1, 2].map((k) => ({ p: [tx, 0.96 - k * 0.034, halfD - 0.003] as [number, number, number] })),
    "server.disk",
  );
  block(g, 0.13, 0.025, 0.13, M.dark(), [tx, H.towerH, H.buttonZ], { r: 0.01, name: "server.button.base" });
  put(g, G.cyl(0.04, 0.042, 0.03, 24), mat(C.red, { rough: 0.35, glow: 0.25 }), [tx, H.towerH + 0.04, H.buttonZ], { name: "server.button" });
  block(g, 0.12, 0.06, 0.12, mat(TONES.komuta.alarm, { opacity: 0.38, rough: 0.1 }), [tx, H.towerH + 0.026, H.buttonZ], { name: "server.guard" });
  many(g, G.box(0.22, 0.006, 0.03), M.shade(), [0, 1, 2, 3, 4].map((k) => ({ p: [tx, H.towerH + 0.003, -0.36 + k * 0.07] as [number, number, number] })), "server.vent");

  const glass = s.glass;
  const panelMat = glass ? GLASS_PANEL() : M.shell();
  const scr = glass ? mat(TONES.komuta.screen, { opacity: 0.45, rough: 0.2, emissive: TONES.komuta.screenGlow, glow: 0.5 }) : screenMat();
  const stand = group(g, [H.userX, DESK_HEIGHT, H.screenZ - 0.06]);
  block(stand, 0.34, 0.016, 0.2, M.shade(), [0, 0, -0.02], { name: "stand.base" });
  block(stand, 0.05, H.upperY + 0.12 - DESK_HEIGHT, 0.04, M.steel(), [0, 0.016, -0.05], { name: "stand.pole" });
  for (const y of [H.lowerY, H.upperY]) block(stand, 0.12, 0.05, 0.07, M.steel(), [0, y - DESK_HEIGHT - 0.025, -0.025], { name: "stand.arm" });
  const bezel = glass ? panelMat : mat(TONES.komuta.bezel, { rough: 0.4 });
  const lip = 0.012;

  const code: Inst[] = [];
  const codeHot: Inst[] = [];
  const dots: Inst[] = [];
  const hits: Inst[] = [];
  for (const [y, upper] of [[H.lowerY, false], [H.upperY, true]] as [number, boolean][]) {
    const sg = group(g, [H.userX, y, H.screenZ]);
    put(sg, bentAt(H.screenW + 0.05, H.screenH + 0.036, 0.03, H.screenR, -0.02), panelMat, [0, 0, 0], { name: upper ? "panel.upper" : "panel.lower" });
    put(sg, bentPlane(H.screenW, H.screenH, H.screenR), scr, [0, 0, 0], { name: upper ? "screen.upper" : "screen.lower" });
    for (const sy of [-1, 1]) put(sg, bentAt(H.screenW + lip * 2, lip, 0.01, H.screenR, -0.001, 20), bezel, [0, sy * (H.screenH / 2 + lip / 2), 0], { name: "screen.bezel" });
    for (const sx of [-1, 1]) {
      const e = onArc(sx * (H.screenW / 2 + lip / 2), -0.001, H.screenR);
      put(sg, G.bev(lip, H.screenH + lip * 2, 0.01, 0.002), bezel, [e.x, 0, e.z], { rot: [0, e.yaw, 0], name: "screen.bezel" });
    }
    if (upper) {
      const m = onArc(H.screenW / 2 - 0.07, 0.002, H.screenR);
      brandMark(sg, 0.085, [m.x, -H.screenH / 2 + 0.07, m.z], { rot: [0, m.yaw, 0], glow: 0.9 });
    }
    if (!upper) {
      for (let line = 0; line < 13; line++) {
        const indent = [0, 1, 1, 2, 2, 1, 0, 1, 2, 3, 2, 1, 0][line];
        const len = 0.12 + hash(line + 3) * 0.42;
        const x0 = -H.screenW / 2 + 0.1 + indent * 0.05;
        const a = onArc(x0 + len / 2, 0.004, H.screenR);
        const target = line === 6 || line === 9 ? codeHot : code;
        target.push({ p: [H.userX + a.x, y + H.screenH / 2 - 0.05 - line * 0.026, H.screenZ + a.z], r: [0, a.yaw, 0], s: [len, 1, 1] });
      }
      for (let line = 0; line < 8; line++) {
        const len = 0.1 + hash(line + 40) * 0.18;
        const x0 = H.screenW / 2 - 0.42;
        const a = onArc(x0 + len / 2, 0.004, H.screenR);
        code.push({ p: [H.userX + a.x, y + H.screenH / 2 - 0.07 - line * 0.034, H.screenZ + a.z], r: [0, a.yaw, 0], s: [len, 1, 1] });
      }
    } else {
      const cols = 46;
      const rows = 12;
      for (let j = 0; j < rows; j++)
        for (let i = 0; i < cols; i++) {
          const u = (i / (cols - 1)) * 2 - 1;
          const v = (j / (rows - 1)) * 2 - 1;
          if (!land(u, v)) continue;
          const a = onArc(u * (H.screenW / 2 - 0.08), 0.004, H.screenR);
          const at: Inst = { p: [H.userX + a.x, y + 0.04 + v * 0.15, H.screenZ + a.z], r: [0, a.yaw, 0] };
          if (hash(i * 13 + j * 7) > 0.93) hits.push(at);
          else dots.push(at);
        }
      for (let k = 0; k < 3; k++) {
        const len = 0.5 - k * 0.1;
        const a = onArc(-0.2 + len / 2 - 0.25, 0.004, H.screenR);
        code.push({ p: [H.userX + a.x, y - 0.135 - k * 0.025, H.screenZ + a.z], r: [0, a.yaw, 0], s: [len, 1, 1] });
      }
    }
  }
  many(g, G.box(1, 0.009, 0.002), glowMat(TONES.komuta.code), code, "glow.code");
  many(g, G.box(1, 0.009, 0.002), glowMat(TONES.komuta.hot), codeHot, "glow.code.hot");
  many(g, G.box(0.016, 0.016, 0.002), glowMat(TONES.komuta.map), dots, "glow.map");
  many(g, G.box(0.02, 0.02, 0.003), glowMat(TONES.komuta.hit), hits, "glow.map.hit");

  block(g, 0.5, 0.022, 0.17, M.shell(), [H.userX, DESK_HEIGHT, 0.17], { r: 0.01, name: "keyboard" });
  const keys: Inst[] = [];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 15; c++) keys.push({ p: [H.userX - 0.21 + c * 0.03, DESK_HEIGHT + 0.026, 0.125 + r * 0.03] });
  many(g, G.box(0.025, 0.008, 0.024), M.dark(), keys, "keyboard.keys");
  block(g, 0.06, 0.025, 0.1, M.shell(), [H.userX + H.mouseX, DESK_HEIGHT, H.mouseZ], { r: 0.02, name: "mouse" });

  block(g, 0.12, 0.05, 0.14, M.dark(), [H.leverX, DESK_HEIGHT, H.leverZ], { r: 0.015, name: "lever.base" });
  const lever = group(g, [H.leverX, DESK_HEIGHT + 0.05, H.leverZ], 0, "lever");
  lever.rotation.x = H.leverTilt;
  put(lever, G.cyl(0.013, 0.013, H.leverLen - 0.01, 12), M.chrome(), [0, (H.leverLen - 0.01) / 2, 0], { name: "lever.arm" });
  put(lever, G.sphere(0.032, 16, 12), mat(C.red, { rough: 0.35 }), [0, H.leverLen, 0], { name: "lever.knob" });
  block(g, 0.17, 0.06, 0.09, M.dark(), [H.visorX, DESK_HEIGHT, H.visorZ], { r: 0.025, name: "vr.visor" });
  block(g, 0.14, 0.012, 0.004, glowMat(C.glow), [H.visorX, DESK_HEIGHT + 0.03, H.visorZ + 0.047], { name: "glow.vr" });
  return g;
}

function crystal(r: number): THREE.BufferGeometry {
  return shared(`komuta.crystal:${r}`, () => {
    const g = new THREE.IcosahedronGeometry(r, 0);
    g.computeVertexNormals();
    return g;
  });
}

function cage(r: number): THREE.BufferGeometry {
  return merged(`komuta.cage:${r}`, () => {
    const pos = new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(r, 1)).attributes.position;
    const out: THREE.BufferGeometry[] = [];
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const z = new THREE.Vector3(0, 0, 1);
    const nodes = new Map<string, THREE.Vector3>();
    for (let i = 0; i < pos.count; i += 2) {
      a.fromBufferAttribute(pos, i);
      b.fromBufferAttribute(pos, i + 1);
      const len = a.distanceTo(b);
      q.setFromUnitVectors(z, b.clone().sub(a).normalize());
      out.push(new THREE.BoxGeometry(0.008, 0.008, len).applyQuaternion(q).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2));
      for (const v of [a, b]) nodes.set(v.toArray().map((n) => n.toFixed(4)).join(","), v.clone());
    }
    for (const v of nodes.values()) {
      q.setFromUnitVectors(z, v.clone().normalize());
      out.push(new THREE.BoxGeometry(0.02, 0.02, 0.02).applyQuaternion(q).translate(v.x, v.y, v.z));
    }
    return out;
  });
}

function wireBoxes(list: Inst[]): THREE.BufferGeometry {
  return merged(`komuta.wire:${list.map((b) => [...b.p, ...(b.s ?? [1, 1, 1])].join(",")).join(";")}`, () => {
    const t = 0.006;
    const out: THREE.BufferGeometry[] = [];
    for (const b of list) {
      const [w, h, d] = b.s ?? [1, 1, 1];
      const [x, y, z] = b.p;
      for (const sy of [-1, 1])
        for (const sz of [-1, 1]) {
          out.push(G.bev(w + t, t, t).clone().translate(x, y + (sy * h) / 2, z + (sz * d) / 2));
          out.push(G.bev(t, h + t, t).clone().translate(x + (sy * w) / 2, y, z + (sz * d) / 2));
          out.push(G.bev(t, t, d + t).clone().translate(x + (sy * w) / 2, y + (sz * h) / 2, z));
        }
    }
    return out;
  });
}

function plasmaCore(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "plasma_core";
  const P = PLASMA;
  const r = Math.min(s.w, s.d) / 2 - 0.02;
  put(g, disc(r, P.baseH, 0.022, 40), M.shell(), [0, P.baseH / 2, 0], { name: "core.base" });
  put(g, band(r - 0.004, 0.008, 0.012, 40), M.trim(), [0, P.baseH * 0.42, 0], { name: "core.seam" });
  put(g, disc(r - 0.05, 0.03, 0.008, 40), M.shade(), [0, P.baseH + 0.015, 0], { name: "core.plate" });
  put(g, band(r - 0.09, 0.006, 0.014, 40), glowMat(C.glow), [0, P.baseH + 0.031, 0], { name: "glow.base" });
  put(g, disc(0.2, 0.06, 0.012, 32), M.dark(), [0, P.baseH + 0.06, 0], { name: "core.emitter" });
  put(g, G.circle(0.15, 32), glowMat(C.violet), [0, P.baseH + 0.0905, 0], { rot: [-Math.PI / 2, 0, 0], name: "glow.emitter" });
  const posts: Inst[] = [];
  const caps: Inst[] = [];
  const sockets: Inst[] = [];
  const clamps: Inst[] = [];
  for (const a of PLASMA.posts) {
    const x = Math.sin(a) * P.postR;
    const z = Math.cos(a) * P.postR;
    posts.push({ p: [x, P.baseH + 0.03 + (P.postH - 0.03) / 2, z], r: [0, a, 0] });
    caps.push({ p: [x, P.baseH + P.postH + 0.015, z], r: [0, a, 0] });
    sockets.push({ p: [x, P.baseH + 0.03 + 0.025, z], r: [0, a, 0] });
    for (const y of [P.ringLow, P.ringHigh]) clamps.push({ p: [x, y, z], r: [0, a, 0] });
  }
  many(g, G.bev(0.044, P.postH - 0.03, 0.044, 0.006), M.steel(), posts, "core.post");
  many(g, G.bev(0.064, 0.03, 0.064, 0.008), M.shell(), caps, "core.cap");
  many(g, G.bev(0.07, 0.05, 0.07, 0.008), M.dark(), sockets, "core.socket");
  many(g, G.bev(0.07, 0.066, 0.064, 0.008), M.dark(), clamps, "core.clamp");
  for (const y of [P.ringLow, P.ringHigh]) {
    put(g, band(P.postR, 0.044, 0.028, 48), M.shell(), [0, y, 0], { name: "core.ring" });
    put(g, band(P.postR - 0.0155, 0.01, 0.003, 48), glowMat(C.glowSoft), [0, y, 0], { name: "glow.ring" });
  }
  put(g, G.sphere(0.15, 24, 16), mat(TONES.komuta.core, { glow: 1.6, rough: 0.4 }), [0, P.coreY, 0], { name: "glow.core" });
  const swirl = put(g, crystal(0.2), M.glow(TONES.komuta.swirl, 1.2), [0, P.coreY, 0], { name: "fx.swirl" });
  swirl.userData.spin = -0.9;
  const shell = put(g, cage(0.28), glowMat(TONES.komuta.shell), [0, P.coreY, 0], { name: "fx.shell" });
  shell.userData.spin = 0.45;
  for (const [k, tilt] of [0.55, -0.55].entries()) {
    const arc = put(g, G.torus(0.25, 0.008, 40), mat(TONES.komuta.arc, { glow: 1.2, rough: 0.3 }), [0, P.coreY, 0], { rot: [Math.PI / 2 + tilt, 0, k * 0.8], name: "fx.arc" });
    arc.userData.spin = k ? 1.3 : -1.1;
  }
  put(g, G.cyl(0.11, 0.16, 0.3, 8, true), mat(TONES.komuta.beam, { glow: 1.2, opacity: 0.36, rough: 0.3, depthWrite: false }), [0, P.baseH + 0.25, 0], { rot: [0, Math.PI / 8, 0], name: "fx.field" });
  put(g, band(0.11, 0.008, 0.008, 8), glowMat(TONES.komuta.arc), [0, P.baseH + 0.4, 0], { rot: [0, Math.PI / 8, 0], name: "glow.field" });

  const con = group(g, [0, P.baseH, r - 0.045]);
  block(con, 0.12, 0.6, 0.06, M.shell(), [0, 0.03, 0], { name: "core.console" });
  block(con, 0.16, 0.03 + FLUSH, 0.08, M.dark(), [0, 0.0, 0], { name: "core.console.foot" });
  const head = group(con, [0, 0.66, 0.0]);
  head.rotation.x = 0.6;
  block(head, 0.38, 0.036, 0.22, M.shell(), [0, -0.04, 0], { name: "core.console.head" });
  block(head, 0.35, 0.006, 0.19, mat(TONES.komuta.bezel, { rough: 0.4 }), [0, -0.004, 0], { name: "core.console.bezel" });
  put(head, G.plane(0.32, 0.15), screenMat(), [0, 0.0035, -0.005], { rot: [-Math.PI / 2, 0, 0], name: "core.display" });
  many(
    head,
    G.box(0.06, 0.004, 0.02),
    glowMat(C.violet),
    [-0.09, 0, 0.09].map((x, k) => ({ p: [x, 0.005, 0.025 - k * 0.015] as [number, number, number] })),
    "glow.display",
  );
  return g;
}

function kanban(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "kanban";
  const B = BOARD;
  const halfW = s.w / 2;
  for (const sx of [-1, 1]) {
    block(g, 0.05, B.footH, s.d, M.shade(), [sx * (halfW - 0.025), 0, 0], { name: "board.foot" });
    for (const sz of [-1, 1]) block(g, 0.054, 0.006, 0.05, M.dark(), [sx * (halfW - 0.025), 0, sz * (s.d / 2 - 0.03)], { name: "board.pad" });
    block(g, 0.035, B.top - B.footH + 0.02, 0.035, M.shell(), [sx * (halfW - 0.025), B.footH, 0], { name: "board.post" });
    block(g, 0.05, 0.03, 0.05, M.dark(), [sx * (halfW - 0.025), B.footH, 0], { name: "board.collar" });
  }
  const bw = s.w - 0.1;
  const bh = B.top - B.bottom;
  const panel = s.glass ? GLASS_PANEL() : M.white();
  block(g, bw, bh, B.thick, panel, [0, B.bottom, 0], { name: "panel.board" });
  const rim = M.trim();
  block(g, bw + 0.02, 0.022, B.thick + 0.01, rim, [0, B.top - 0.002, 0], { name: "board.rim" });
  block(g, bw + 0.02, 0.022, B.thick + 0.01, rim, [0, B.bottom - 0.02, 0], { name: "board.rim" });
  for (const sx of [-1, 1]) block(g, 0.012, bh + 0.002, B.thick + 0.01, rim, [sx * (bw / 2 + 0.004), B.bottom - 0.001, 0], { name: "board.rim" });
  const fz = B.thick / 2 + 0.003;
  const cols = 4;
  const cw = (bw - 0.08) / cols;
  const heads = TONES.komuta.heads;
  const notes = TONES.komuta.notes;
  const dividers: Inst[] = [];
  const labels: Inst[] = [];
  const lines: Inst[] = [];
  const byColor: Inst[][] = notes.map(() => []);
  for (let c = 0; c < cols; c++) {
    const x = -bw / 2 + 0.04 + cw * (c + 0.5);
    block(g, cw - 0.04, 0.05, 0.004, mat(heads[c], { rough: 0.5 }), [x, B.top - 0.1, fz - 0.001], { name: "face.header", sharp: true });
    labels.push({ p: [x - (cw - 0.04) / 2 + 0.07, B.top - 0.075, fz + 0.0025], s: [0.08 + hash(c + 1) * 0.05, 1, 1] });
    if (c > 0) dividers.push({ p: [x - cw / 2, B.bottom + bh / 2 - 0.04, fz] });
    const count = [6, 4, 3, 5][c];
    for (let k = 0; k < count; k++) {
      const col = Math.floor(hash(c * 11 + k * 5) * notes.length);
      const cx = x + (k % 2 ? 0.07 : -0.07) * (cw > 0.3 ? 1 : 0.6);
      const cy = B.top - 0.25 - Math.floor(k / 2) * 0.24 - (k % 2) * 0.04;
      byColor[col].push({ p: [cx, cy, fz + 0.001] });
      for (let l = 0; l < 2; l++) {
        const len = 0.055 - l * 0.016 + hash(c * 7 + k + l) * 0.02;
        lines.push({ p: [cx - 0.04 + len / 2, cy + 0.02 - l * 0.022, fz + 0.0055], s: [len, 1, 1] });
      }
    }
  }
  many(g, G.box(1, 0.012, 0.002), M.white(), labels, "face.label");
  many(g, G.box(0.006, bh - 0.18, 0.003), M.trim(), dividers, "face.divider");
  byColor.forEach((list, k) => {
    if (list.length) many(g, G.box(0.11, 0.11, 0.005), mat(notes[k], { rough: 0.7 }), list, "face.note");
  });
  many(g, G.box(1, 0.008, 0.002), mat(TONES.atolye.text, { rough: 0.6 }), lines, "face.text");
  block(g, bw * 0.4, 0.016, 0.06, M.trim(), [bw * 0.2, B.bottom - 0.036, B.thick / 2 + 0.028], { name: "board.tray" });
  for (const [k, c] of [TONES.atolye.blue, TONES.atolye.red].entries())
    block(g, 0.11, 0.013, 0.013, mat(c, { rough: 0.45 }), [bw * 0.08 + k * 0.14, B.bottom - 0.02, B.thick / 2 + 0.03], { name: "board.marker" });
  return g;
}

function switchPanel(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "switch_panel";
  const S = SWITCH;
  const halfW = s.w / 2;
  const opaque = M.shell();
  const panel = s.glass ? GLASS_PANEL() : opaque;
  const side = s.glass ? GLASS_PANEL() : M.shade();
  for (const sx of [-1, 1]) {
    block(g, 0.05, S.floor, s.d, M.dark(), [sx * (halfW - 0.035), 0, 0], { name: "switch.foot" });
    block(g, 0.02, S.height - S.floor - FLUSH, S.bodyD, side, [sx * (halfW - 0.01), S.floor, S.bodyZ], { name: "panel.side" });
  }
  const inner = s.w - 0.04;
  block(g, s.w + 0.01, 0.03, S.bodyD + 0.02, panel, [0, S.height - 0.03, S.bodyZ], { name: "panel.top" });
  block(g, inner, 0.03, S.bodyD, panel, [0, S.floor, S.bodyZ], { name: "panel.bottom" });
  block(g, inner, S.height - S.floor - 0.06, 0.02, panel, [0, S.floor + 0.03, S.bodyZ - S.bodyD / 2 + 0.01], { name: "panel.back" });
  const frontZ = S.bodyZ + S.bodyD / 2 - 0.008;
  block(g, inner, S.height - S.floor - 0.06, 0.016, panel, [0, S.floor + 0.03, frontZ], { name: "panel.front" });
  const f = group(g, [0, 0, S.bodyZ], 0, "switch.face");
  const fz = frontZ + 0.008 - S.bodyZ;
  const dark = M.dark();
  if (s.glass) {
    const backZ = -S.bodyD / 2 + 0.03;
    many(f, G.bev(0.03, S.height - S.floor - 0.24, 0.014, 0.004), M.chrome(), [-1, 1].map((sx) => ({ p: [sx * (inner / 2 - 0.08), S.floor + 0.12 + (S.height - S.floor - 0.24) / 2, backZ + 0.012] as [number, number, number] })), "switch.busbar");
    const looms: [number, string][] = [
      [-0.2, C.glow],
      [-0.07, C.violet],
      [0.07, C.rose],
      [0.2, C.glow],
    ];
    for (const [x, color] of looms) {
      const top = 1.12;
      const z0 = backZ + 0.02;
      put(f, G.tube(`switch.loom:${x}`, [[x, top, z0 + 0.06], [x, top - 0.2, z0 + 0.02], [x, 0.4, z0 + 0.01], [x * 0.6, S.floor + 0.06, z0 + 0.01]], 0.009, 24), mat(color, { rough: 0.55, glow: 0.25 }), [0, 0, 0], { name: "switch.loom" });
    }
    const ties: Inst[] = [];
    for (const y of [0.5, 0.75, 0.95]) for (const [x] of looms) ties.push({ p: [x, y, backZ + 0.031] });
    many(f, G.bev(0.03, 0.012, 0.012, 0.003), M.dark(), ties, "switch.tie");
    block(f, inner - 0.2, 0.012, 0.004, glowMat(C.glow), [0, S.floor + 0.12, backZ - 0.008], { name: "glow.back" });
    for (const z of [-S.bodyD / 2 - 0.013, S.bodyD / 2 + 0.013]) block(f, s.w - 0.02, 0.006, 0.006, glowMat(C.glow), [0, S.height - 0.006, z], { name: "glow.edge" });
  }

  block(f, 0.42, 0.2, 0.02, mat(TONES.komuta.bezel, { rough: 0.4 }), [-0.2, 1.32, fz], { name: "switch.bezel" });
  put(f, G.plane(0.38, 0.164), screenMat(), [-0.2, 1.42, fz + 0.0205], { name: "screen.history" });
  const peaks: Inst[] = [];
  const bad: Inst[] = [];
  for (let k = 0; k < 12; k++) {
    const h = 0.03 + hash(k + 9) * 0.09;
    (hash(k * 3) > 0.78 ? bad : peaks).push({ p: [-0.36 + k * 0.029, 1.36 + h / 2, fz + 0.0225], s: [1, h, 1] });
  }
  many(f, G.box(0.016, 1, 0.003), glowMat(C.glow), peaks, "glow.history");
  many(f, G.box(0.016, 1, 0.003), glowMat(C.rose), bad, "glow.history.fail");
  block(f, 0.2, 0.2, 0.016, dark, [0.22, 1.32, fz], { name: "switch.main.plate" });
  put(f, G.cyl(0.07, 0.072, 0.024, 32), M.shell(), [0.22, 1.42, fz + 0.028], { rot: [Math.PI / 2, 0, 0], name: "switch.main" });
  put(f, band(0.08, 0.004, 0.008, 32), glowMat(C.glow), [0.22, 1.42, fz + 0.018], { rot: [Math.PI / 2, 0, 0], name: "glow.main" });
  put(f, G.cyl(0.05, 0.05, 0.01, 28), dark, [0.22, 1.42, fz + 0.044], { rot: [Math.PI / 2, 0, 0], name: "switch.main.cap" });
  block(f, 0.016, 0.07, 0.012, M.shell(), [0.22, 1.385, fz + 0.049], { name: "switch.main.grip" });

  const modules: Inst[] = [];
  const plates: Inst[] = [];
  const labels: Inst[] = [];
  const levers: Inst[] = [];
  const lights: Record<string, Inst[]> = { [C.glow]: [], [C.violet]: [], [C.rose]: [] };
  const off: Inst[] = [];
  const jacks: Inst[] = [];
  const cols = 4;
  const mw = (inner - 0.12) / cols;
  const rowsY = [1.08, 0.82, 0.56];
  rowsY.forEach((y, r) => {
    for (let c = 0; c < cols; c++) {
      const x = -inner / 2 + 0.06 + mw * (c + 0.5);
      if (r === 2 && c === 3) {
        block(f, mw - 0.05, 0.2, 0.006, M.trim(), [x, y - 0.1, fz], { name: "switch.socket" });
        continue;
      }
      modules.push({ p: [x, y, fz + 0.012] });
      labels.push({ p: [x, y + 0.08, fz + 0.0255] });
      plates.push({ p: [x, y + 0.01, fz + 0.027] });
      levers.push({ p: [x, y + 0.018, fz + 0.05], r: [-0.55, 0, 0] });
      jacks.push({ p: [x + 0.045, y - 0.055, fz + 0.026], r: [Math.PI / 2, 0, 0] });
      const tone = [C.glow, C.violet, C.rose, ""][Math.floor(hash(r * 5 + c) * 4)];
      const at: Inst = { p: [x - 0.045, y - 0.055, fz + 0.026] };
      if (tone) lights[tone].push(at);
      else off.push(at);
    }
  });
  many(f, G.bev(mw - 0.05, 0.2, 0.024, 0.004), dark, modules, "switch.module");
  many(f, G.box(mw - 0.09, 0.016, 0.003), M.trim(), labels, "switch.label");
  many(f, G.bev(0.05, 0.05, 0.006, 0.0015), M.ink(), plates, "switch.toggle.base");
  many(f, G.bev(0.024, 0.08, 0.024, 0.004), M.chrome(), levers, "switch.toggle");
  many(f, G.cyl(0.013, 0.013, 0.004, 16), M.ink(), jacks, "switch.jack");
  for (const [color, list] of Object.entries(lights)) if (list.length) many(f, G.bev(0.032, 0.014, 0.006, 0.0015), glowMat(color), list, "glow.lamp");
  if (off.length) many(f, G.bev(0.032, 0.014, 0.006, 0.0015), M.trim(), off, "switch.lamp.off");
  const a = jacks[0].p;
  const b = jacks[6].p;
  const cable = put(
    f,
    G.tube("switch.cable", [[a[0], a[1], a[2] + 0.004], [a[0] + 0.02, a[1] - 0.12, a[2] + 0.06], [(a[0] + b[0]) / 2, b[1] - 0.16, a[2] + 0.08], [b[0], b[1] - 0.06, b[2] + 0.04], [b[0], b[1], b[2] + 0.004]], 0.008, 40),
    mat(C.rose, { rough: 0.6 }),
    [0, 0, 0],
    { name: "switch.cable" },
  );
  cable.castShadow = true;
  block(f, inner - 0.2, 0.012, 0.004, glowMat(C.glow), [0, S.floor + 0.12, fz + 0.002], { name: "glow.strip" });
  return g;
}

function planTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "plan masasi";
  const r = Math.min(s.w, s.d) / 2 - 0.01;
  const top = 0.92;
  block(g, 0.46, 0.014, 0.46, M.dark(), [0, 0, 0], { name: "plan.toe" });
  block(g, 0.5, 0.036, 0.5, M.shell(), [0, 0.014, 0], { name: "plan.foot" });
  block(g, 0.14, top - 0.124, 0.14, M.shell(), [0, 0.05, 0], { name: "plan.column" });
  for (const sx of [-1, 1]) block(g, 0.006, top - 0.24, 0.004, glowMat(C.glow), [sx * 0.035, 0.12, 0.0715], { name: "glow.column" });
  block(g, 0.22, 0.04, 0.22, M.dark(), [0, top - 0.074, 0], { name: "plan.collar" });
  put(g, disc(r, 0.05, 0.014, 48), M.shell(), [0, top - 0.025, 0], { name: "plan.top" });
  put(g, G.cyl(r - 0.05, r - 0.05, 0.004, 48), screenMat(), [0, top + 0.002, 0], { name: "plan.surface" });
  put(g, band(r - 0.05, 0.004, 0.01, 48), glowMat(C.glow), [0, top + 0.003, 0], { name: "glow.rim" });
  const lines: Inst[] = [
    { p: [-0.08, top + 0.006, -0.1], s: [0.36, 1, 1] },
    { p: [-0.08, top + 0.006, 0.12], s: [0.36, 1, 1] },
    { p: [0.12, top + 0.006, 0.0], r: [0, Math.PI / 2, 0], s: [0.22, 1, 1] },
    { p: [-0.26, top + 0.006, 0.01], r: [0, Math.PI / 2, 0], s: [0.22, 1, 1] },
    { p: [-0.07, top + 0.006, 0.01], r: [0, Math.PI / 2, 0], s: [0.22, 1, 1] },
    { p: [0.05, top + 0.006, -0.22], s: [0.2, 1, 1] },
  ];
  many(g, G.box(1, 0.002, 0.008), glowMat(C.glowSoft), lines, "glow.plan");
  const holo: Inst[] = [
    { p: [-0.16, top + 0.06, -0.04], s: [0.1, 0.1, 0.12] },
    { p: [0.02, top + 0.09, 0.05], s: [0.09, 0.16, 0.09] },
    { p: [0.12, top + 0.05, -0.12], s: [0.08, 0.08, 0.1] },
  ];
  put(g, wireBoxes(holo), glowMat(TONES.komuta.grid), [0, 0, 0], { name: "fx.holo" });
  many(g, G.box(1, 1, 1), mat(TONES.komuta.shell, { glow: 0.8, opacity: 0.3, rough: 0.2, depthWrite: false }), holo, "fx.holo.fill");
  const nubs: Inst[] = [0, 1, 2, 3].map((k) => {
    const a = Math.PI / 4 + (k * Math.PI) / 2;
    return { p: [Math.sin(a) * (r - 0.03), top, Math.cos(a) * (r - 0.03)], r: [0, a, 0] };
  });
  many(g, G.bev(0.05, 0.014, 0.028, 0.004), M.dark(), nubs, "plan.emitter");
  block(g, 0.2, 0.003, 0.28, mat(C.paper, { rough: 0.9 }), [0.13, top + 0.004 + FLUSH, 0.08], { name: "plan.sheet", sharp: true });
  return g;
}

export const KOMUTA_DECOR: Record<string, ModelSpec> = {
  "plan masasi": { build: planTable, front: "none" },
};

export const KOMUTA_ITEMS: Record<string, ModelSpec> = {
  hacker_station: {
    build: hackerStation,
    board: true,
    extras: (p) => [seatExtra(p, "command.chair.office", HACKER.userX, tuckedZ(p), Math.PI, () => officeChair())],
  },
  plasma_core: { build: plasmaCore },
  kanban: { build: kanban, board: true },
  switch_panel: { build: switchPanel, board: true },
};
