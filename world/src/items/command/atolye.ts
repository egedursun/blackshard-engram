import * as THREE from "three";
import { BAR_SEAT_HEIGHT, STOOL_REACH, clearOffset, seatExtra, stool } from "../furniture";
import { C, FLUSH, G, M, block, group, mat, put } from "../kit";
import type { ModelSpec, Size } from "../spec";
import { GLASS_PANEL, disc, glowMat, hash, many, screenMat, type Inst } from "./parts";
import { TONES } from "../../scene/theme";

export const WHITEBOARD = { bottom: 0.84, top: 1.86, thick: 0.024, footH: 0.07 };
export const DRAFTING = { tilt: 0.38, frontY: 0.84, frontZ: 0.46, length: 0.98, width: 1.66, thick: 0.03, postX: 0.87, postZ: -0.05, stoolGap: 0.3 };
export const SYNTH = { top: 0.8, bodyW: 1.32, bodyD: 0.42, bodyH: 0.09, bodyX: -0.14, micX: 0.68, micTop: 1.32 };

type Seg = [number, number, number, number];

function bars(parent: THREE.Object3D, segs: Seg[], y: number, thick: number, material: THREE.Material, name: string, plane: "xy" | "xz"): void {
  const list: Inst[] = segs.map(([x0, a0, x1, a1]) => {
    const dx = x1 - x0;
    const da = a1 - a0;
    const len = Math.hypot(dx, da);
    if (plane === "xy") return { p: [(x0 + x1) / 2, (a0 + a1) / 2, y], r: [0, 0, Math.atan2(da, dx)], s: [len + thick, 1, 1] };
    return { p: [(x0 + x1) / 2, y, (a0 + a1) / 2], r: [0, Math.atan2(-da, dx), 0], s: [len + thick, 1, 1] };
  });
  many(parent, plane === "xy" ? G.box(1, thick, 0.003) : G.box(1, 0.003, thick), material, list, name);
}

function rect(x: number, y: number, w: number, h: number): Seg[] {
  return [
    [x - w / 2, y - h / 2, x + w / 2, y - h / 2],
    [x - w / 2, y + h / 2, x + w / 2, y + h / 2],
    [x - w / 2, y - h / 2, x - w / 2, y + h / 2],
    [x + w / 2, y - h / 2, x + w / 2, y + h / 2],
  ];
}

function arrow(x0: number, y0: number, x1: number, y1: number): Seg[] {
  const a = Math.atan2(y1 - y0, x1 - x0);
  const h = 0.045;
  return [
    [x0, y0, x1, y1],
    [x1, y1, x1 - Math.cos(a - 0.5) * h, y1 - Math.sin(a - 0.5) * h],
    [x1, y1, x1 - Math.cos(a + 0.5) * h, y1 - Math.sin(a + 0.5) * h],
  ];
}

function whiteboard(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "whiteboard";
  const W = WHITEBOARD;
  const halfW = s.w / 2;
  const halfD = s.d / 2;
  for (const sx of [-1, 1]) {
    const x = sx * (halfW - 0.025);
    block(g, 0.05, 0.035, s.d, M.shade(), [x, W.footH - 0.035, 0], { name: "board.foot" });
    const ends = [-1, 1].map((sz) => sz * (halfD - 0.035));
    many(g, G.bev(0.04, 0.012, 0.05, 0.003), M.dark(), ends.map((z) => ({ p: [x, W.footH - 0.047, z] as [number, number, number] })), "board.castor");
    many(g, G.cyl(0.016, 0.016, 0.022, 16), M.ink(), ends.map((z) => ({ p: [x, 0.016, z], r: [0, 0, Math.PI / 2] }) as Inst), "board.castor.wheel");
    block(g, 0.036, W.top - W.footH + 0.03, 0.036, M.shell(), [x, W.footH, 0], { name: "board.post" });
    put(g, G.cyl(0.028, 0.028, 0.05, 20), M.dark(), [x, (W.bottom + W.top) / 2, 0], { rot: [0, 0, Math.PI / 2], name: "board.pivot" });
  }
  const bw = s.w - 0.13;
  const bh = W.top - W.bottom;
  block(g, bw, bh, W.thick, s.glass ? GLASS_PANEL() : M.white(), [0, W.bottom, 0], { name: "panel.board" });
  const rim = M.chrome();
  block(g, bw + 0.02, 0.02, W.thick + 0.012, rim, [0, W.top - 0.005, 0], { name: "board.rim" });
  block(g, bw + 0.02, 0.02, W.thick + 0.012, rim, [0, W.bottom - 0.015, 0], { name: "board.rim" });
  for (const sx of [-1, 1]) block(g, 0.02, bh + 0.02, W.thick + 0.012, rim, [sx * (bw / 2 + 0.01), W.bottom - 0.01, 0], { name: "board.rim" });
  const fz = W.thick / 2 + 0.003;
  const cy = (W.bottom + W.top) / 2;
  const blue: Seg[] = [
    ...rect(-0.5, cy + 0.24, 0.34, 0.2),
    ...rect(0.02, cy + 0.24, 0.34, 0.2),
    ...rect(0.02, cy - 0.18, 0.34, 0.2),
    ...rect(0.52, cy - 0.18, 0.3, 0.2),
    ...arrow(-0.33, cy + 0.24, -0.15, cy + 0.24),
    ...arrow(0.02, cy + 0.14, 0.02, cy - 0.08),
    ...arrow(0.19, cy - 0.18, 0.37, cy - 0.18),
  ];
  bars(g, blue, fz, 0.012, mat(TONES.atolye.blue, { rough: 0.5 }), "face.ink", "xy");
  const red: Seg[] = [...arrow(-0.5, cy + 0.14, -0.5, cy - 0.12), ...rect(-0.5, cy - 0.22, 0.26, 0.16)];
  bars(g, red, fz + FLUSH, 0.01, mat(TONES.atolye.red, { rough: 0.5 }), "face.ink.red", "xy");
  const text: Inst[] = [];
  for (const [x, y] of [[-0.5, cy + 0.24], [0.02, cy + 0.24], [0.02, cy - 0.18], [0.52, cy - 0.18], [-0.5, cy - 0.22]] as [number, number][])
    for (let k = 0; k < 2; k++) text.push({ p: [x - 0.02 + (k ? -0.02 : 0), y + 0.03 - k * 0.05, fz], s: [0.18 - k * 0.06 + hash(x * 9 + k) * 0.04, 1, 1] });
  many(g, G.box(1, 0.012, 0.003), mat(TONES.atolye.text, { rough: 0.6 }), text, "face.text");
  block(g, 0.62, 0.016, 0.07, M.chrome(), [0.25, W.bottom - 0.04, W.thick / 2 + 0.03], { name: "board.tray" });
  block(g, 0.62, 0.02, 0.006, M.chrome(), [0.25, W.bottom - 0.04, W.thick / 2 + 0.062], { name: "board.tray.lip" });
  const pens: [string, number][] = [[TONES.atolye.blue, 0.08], [TONES.atolye.red, 0.2], [TONES.atolye.graphite, 0.32]];
  for (const [c, x] of pens) {
    block(g, 0.09, 0.014, 0.014, M.white(), [x - 0.01, W.bottom - 0.024, W.thick / 2 + 0.035], { name: "board.pen" });
    block(g, 0.03, 0.016, 0.016, mat(c, { rough: 0.45 }), [x + 0.05, W.bottom - 0.025, W.thick / 2 + 0.035], { name: "board.pen.cap" });
  }
  return g;
}

function drawingTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "drawing_table";
  const D = DRAFTING;
  const tan = Math.tan(D.tilt);
  const topAt = (z: number) => D.frontY + (D.frontZ - z) * tan;
  const postH = topAt(D.postZ) - 0.035 - 0.04;
  for (const sx of [-1, 1]) {
    const x = sx * (s.w / 2 - 0.025);
    block(g, 0.05, 0.04, s.d, M.shade(), [x, 0, 0], { name: "drafting.foot" });
    block(g, 0.05, postH, 0.05, M.shell(), [sx * D.postX, 0.04, D.postZ], { name: "drafting.post" });
    put(g, G.cyl(0.03, 0.03, 0.04, 18), M.dark(), [sx * (D.width / 2 + 0.02), 0.04 + postH - 0.01, D.postZ], { rot: [0, 0, Math.PI / 2], name: "drafting.knob" });
    block(g, 0.095, 0.03, 0.5, M.shade(), [sx * 0.8, 0.64, D.postZ], { name: "drafting.rail" });
  }
  block(g, D.postX * 2, 0.035, 0.04, M.shade(), [0, 0.16, D.postZ], { name: "drafting.brace" });
  block(g, 1.5, 0.1, 0.62, M.shell(), [0, 0.6, D.postZ], { name: "drafting.drawer" });
  block(g, 0.5, 0.016, 0.02, M.chrome(), [0, 0.63, D.postZ + 0.315], { name: "drafting.pull" });
  block(g, 1.4, 0.006, 0.006, glowMat(C.glow), [0, 0.687, D.postZ + 0.312], { name: "glow.drawer" });

  const surf = group(g, [0, D.frontY, D.frontZ]);
  surf.rotation.x = D.tilt;
  block(surf, D.width, D.thick, D.length, M.shell(), [0, -D.thick, -D.length / 2], { name: "drafting.top" });
  block(surf, D.width, 0.05, 0.025, M.chrome(), [0, -D.thick, 0.0125], { name: "drafting.ledge" });
  for (const [x, c] of [[-0.31, TONES.atolye.graphite], [-0.13, C.coral]] as [number, string][])
    put(surf, G.cyl(0.006, 0.006, 0.16, 10), mat(c, { rough: 0.5 }), [x, 0.012, 0.012], { rot: [0, 0, Math.PI / 2], name: "drafting.pencil" });
  block(surf, 0.86, 0.002, 0.6, mat(C.paper, { rough: 0.9 }), [-0.12, 0, -0.42], { name: "drawing.sheet" });
  block(surf, 0.42, 0.002, 0.3, mat(TONES.atolye.sheet, { rough: 0.9 }), [0.52, 0, -0.62], { name: "drawing.sheet" });
  const tri: Seg[] = [
    [-0.38, -0.28, 0.12, -0.28],
    [0.12, -0.28, -0.13, -0.62],
    [-0.13, -0.62, -0.38, -0.28],
    [-0.46, -0.2, 0.2, -0.2],
    [0.42, -0.55, 0.62, -0.55],
    [0.42, -0.62, 0.58, -0.62],
    [0.42, -0.69, 0.6, -0.69],
  ];
  bars(surf, tri, 0.004, 0.006, mat(TONES.atolye.drawing, { rough: 0.6 }), "drawing.line", "xz");
  block(surf, D.width - 0.1, 0.012, 0.045, mat(TONES.atolye.ruler, { opacity: 0.75, rough: 0.2 }), [0, 0.002, -0.16], { name: "drafting.rule" });
  for (const sx of [-1, 1]) block(surf, 0.03, 0.02, 0.06, M.dark(), [sx * (D.width / 2 - 0.05), 0.002 + FLUSH, -0.16], { name: "drafting.rule.clamp" });

  const lamp = group(g, [-D.postX, 0.04 + postH + 0.02, D.postZ]);
  block(lamp, 0.05, 0.02, 0.05, M.dark(), [0, -0.01, 0], { name: "lamp.clamp" });
  block(lamp, 0.022, 0.5, 0.022, M.steel(), [0, 0, 0], { name: "lamp.pole" });
  block(lamp, 0.04, 0.04, 0.04, M.dark(), [0, 0.5, 0], { name: "lamp.joint" });
  block(lamp, 0.4, 0.018, 0.018, M.steel(), [0.22, 0.511, 0], { name: "lamp.arm" });
  block(lamp, 0.034, 0.03, 0.034, M.dark(), [0.42, 0.5, 0], { name: "lamp.joint" });
  put(lamp, G.cyl(0.035, 0.075, 0.09, 24, true), mat(C.shell, { rough: 0.3, side: THREE.DoubleSide }), [0.42, 0.455, 0], { name: "lamp.shade" });
  put(lamp, G.cyl(0.036, 0.036, 0.014, 24), M.shell(), [0.42, 0.507, 0], { name: "lamp.cap" });
  put(lamp, G.circle(0.068, 24), glowMat(C.warm), [0.42, 0.411, 0], { rot: [Math.PI / 2, 0, 0], name: "glow.lamp" });
  return g;
}

function synthesizer(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "synthesizer";
  const S = SYNTH;
  const halfW = s.w / 2;
  const left = -halfW + 0.02;
  const right = S.bodyX + S.bodyW / 2 - 0.04;
  for (const x of [left, right]) {
    block(g, 0.04, S.top, s.d - 0.06, M.shell(), [x, 0, 0], { name: "synth.stand" });
    block(g, 0.044, 0.012, s.d - 0.1, M.dark(), [x, 0, 0], { name: "synth.stand.pad" });
  }
  block(g, right - left, 0.06, 0.03, M.shade(), [(left + right) / 2, 0.3, -s.d / 2 + 0.08], { name: "synth.brace" });
  block(g, S.bodyW, S.bodyH, S.bodyD, M.shell(), [S.bodyX, S.top, 0], { name: "synth.body" });
  block(g, S.bodyW - 0.04, 0.008, 0.004, glowMat(C.violet), [S.bodyX, S.top + 0.03, S.bodyD / 2 + 0.0005], { name: "glow.synth" });
  const topY = S.top + S.bodyH;
  block(g, S.bodyW - 0.1, 0.004, 0.17, M.dark(), [S.bodyX, topY, -0.11], { name: "synth.panel" });
  const knobs: Inst[] = [];
  const leds: Inst[] = [];
  const ledsWarm: Inst[] = [];
  for (let k = 0; k < 16; k++) {
    const x = S.bodyX - S.bodyW / 2 + 0.1 + k * 0.035 + (k > 7 ? 0.36 : 0);
    knobs.push({ p: [x, topY + 0.014, -0.15] });
    (k % 3 === 0 ? ledsWarm : leds).push({ p: [x, topY + 0.006, -0.065] });
  }
  many(g, G.cyl(0.013, 0.015, 0.022, 16), M.chrome(), knobs, "synth.knob");
  many(g, G.box(0.018, 0.004, 0.01), glowMat(C.glow), leds, "glow.led");
  many(g, G.box(0.018, 0.004, 0.01), glowMat(C.violet), ledsWarm, "glow.led.warm");
  const scr = group(g, [S.bodyX + 0.03, topY + 0.004, -0.13]);
  scr.rotation.x = -0.75;
  block(scr, 0.26, 0.11, 0.02, M.dark(), [0, 0, 0], { name: "synth.bezel" });
  put(scr, G.plane(0.22, 0.08), screenMat(), [0, 0.055, 0.011], { name: "screen.synth" });
  put(g, G.cyl(0.055, 0.055, 0.025, 24), M.chrome(), [S.bodyX + 0.03 + 0.2, topY + 0.012, -0.12], { name: "synth.dial" });
  const whites: Inst[] = [];
  const blacks: Inst[] = [];
  const keyW = 0.0235;
  const n = 41;
  const x0 = S.bodyX - S.bodyW / 2 + 0.17;
  for (let i = 0; i < n; i++) {
    const x = x0 + i * keyW;
    whites.push({ p: [x, topY + 0.009, 0.1] });
    if ([0, 1, 3, 4, 5].includes(i % 7) && i < n - 1) blacks.push({ p: [x + keyW / 2, topY + 0.021, 0.065] });
  }
  many(g, G.box(keyW - 0.002, 0.018, 0.15), M.white(), whites, "synth.key");
  many(g, G.bev(0.013, 0.014, 0.085, 0.002), M.ink(), blacks, "synth.key.black");
  for (const dx of [0, 0.035]) put(g, G.cyl(0.022, 0.022, 0.014, 18), M.dark(), [S.bodyX - S.bodyW / 2 + 0.06 + dx, topY + 0.012, 0.08], { rot: [0, 0, Math.PI / 2], name: "synth.wheel" });

  const mx = S.micX;
  const micMat = mat(TONES.atolye.mic, { rough: 0.45 });
  put(g, disc(0.11, 0.026, 0.008, 32), M.dark(), [mx, 0.013, -0.04], { name: "mic.base" });
  block(g, 0.022, S.micTop - 0.026, 0.022, M.steel(), [mx, 0.026, -0.04], { name: "mic.pole" });
  const from = new THREE.Vector3(mx, S.micTop, -0.04);
  const to = new THREE.Vector3(mx - 0.16, S.micTop + 0.12, 0.1);
  const dir = to.clone().sub(from);
  const boom = put(g, G.bev(0.016, dir.length(), 0.016, 0.003), M.steel(), [(from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2], { name: "mic.boom" });
  boom.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  block(g, 0.036, 0.04, 0.036, M.dark(), [from.x, from.y - 0.02, from.z], { name: "mic.clutch" });
  const mic = group(g, [to.x, to.y, to.z]);
  mic.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0.25, 1).normalize());
  put(mic, G.bev(0.05, 0.05, 0.1, 0.007), micMat, [0, 0, 0.01], { name: "mic.body" });
  put(mic, G.bev(0.054, 0.054, 0.012, 0.003), M.chrome(), [0, 0, 0.066], { name: "mic.grille" });
  put(mic, G.bev(0.044, 0.044, 0.003, 0.001), M.ink(), [0, 0, 0.0735], { name: "mic.grille.mesh" });
  put(mic, G.bev(0.034, 0.006, 0.003, 0.001), glowMat(C.violet), [0, 0.0255, 0.03], { rot: [Math.PI / 2, 0, 0], name: "glow.mic" });
  for (const sx of [-1, 1]) put(mic, G.bev(0.008, 0.012, 0.05, 0.002), M.dark(), [sx * 0.03, 0, -0.012], { name: "mic.mount" });
  put(mic, G.bev(0.068, 0.012, 0.012, 0.002), M.dark(), [0, 0, -0.04], { name: "mic.mount" });
  return g;
}

function supplyRack(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "malzeme";
  const halfW = s.w / 2;
  const halfD = s.d / 2;
  const posts: Inst[] = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) posts.push({ p: [sx * (halfW - 0.02), (1.5 + FLUSH) / 2, sz * (halfD - 0.02)] });
  many(g, G.bev(0.04, 1.5 + FLUSH, 0.04, 0.006), M.steel(), posts, "rack.post");
  const shelves = [0.08, 0.56, 1.04, 1.47];
  for (const y of shelves) block(g, s.w - 0.02, 0.03, s.d - 0.02, M.shell(), [0, y, 0], { name: "rack.shelf" });
  const tones = TONES.atolye.bins;
  const bins = [0, 1, 2, 1, 0, 3].map((k) => tones[k]);
  bins.forEach((c, k) => {
    const x = -halfW + 0.24 + (k % 3) * 0.41;
    const z = k < 3 ? halfD - 0.23 : -halfD + 0.23;
    block(g, 0.36, 0.22, 0.38, mat(c, { rough: 0.55 }), [x, 0.11, z], { name: "rack.bin" });
    block(g, 0.12, 0.05, 0.004, M.white(), [x, 0.2, z + (k < 3 ? 0.191 : -0.191)], { name: "rack.label", sharp: true });
    block(g, 0.1, 0.014, 0.012, M.dark(), [x, 0.27, z + (k < 3 ? 0.19 : -0.19)], { name: "rack.grip" });
  });
  const rolls: Inst[] = [];
  const rollR = 0.05;
  for (let k = 0; k < 3; k++) rolls.push({ p: [-0.25, 0.59 + rollR, -0.2 + k * 0.105], r: [0, 0, Math.PI / 2] });
  for (let k = 0; k < 2; k++) rolls.push({ p: [-0.25, 0.59 + rollR * 2.7, -0.15 + k * 0.105], r: [0, 0, Math.PI / 2] });
  many(g, G.cyl(rollR, rollR, 0.62, 20), mat(C.paper, { rough: 0.85 }), rolls, "rack.roll");
  const pots: Inst[] = [];
  const lids: Record<string, Inst[]> = {};
  const lidColors = [0, 1, 2, 3, 1, 0].map((k) => TONES.atolye.lids[k]);
  for (let k = 0; k < 6; k++) {
    const x = 0.22 + (k % 3) * 0.14;
    const z = k < 3 ? 0.18 : -0.05;
    pots.push({ p: [x, 0.59 + 0.06, z] });
    const c = lidColors[k];
    (lids[c] ??= []).push({ p: [x, 0.59 + 0.125, z] });
  }
  many(g, G.cyl(0.055, 0.055, 0.12, 20), M.shade(), pots, "rack.pot");
  for (const [c, list] of Object.entries(lids)) many(g, G.cyl(0.058, 0.058, 0.014, 20), mat(c, { rough: 0.5 }), list, "rack.lid");
  for (let k = 0; k < 5; k++) block(g, 0.42, 0.012, 0.3, mat(k % 2 ? C.paper : TONES.atolye.page, { rough: 0.9 }), [-0.3, 1.07 + k * 0.012, 0.12], { name: "rack.paper" });
  block(g, 0.38, 0.16, 0.22, mat(TONES.atolye.toolbox, { rough: 0.5 }), [0.3, 1.07, -0.12], { name: "rack.toolbox" });
  block(g, 0.382, 0.008, 0.222, M.dark(), [0.3, 1.18, -0.12], { name: "rack.toolbox.seam", sharp: true });
  block(g, 0.2, 0.025, 0.03, M.dark(), [0.3, 1.24, -0.12], { name: "rack.handle" });
  block(g, 0.3, 0.2, 0.24, M.shade(), [0.25, 1.5, 0.15], { name: "rack.box" });
  block(g, 0.26, 0.14, 0.2, M.white(), [-0.25, 1.5, -0.12], { name: "rack.box" });
  return g;
}

export const ATOLYE_ITEMS: Record<string, ModelSpec> = {
  whiteboard: { build: whiteboard, board: true },
  drawing_table: {
    build: drawingTable,
    extras: (p) => [seatExtra(p, "command.stool.bar", 0, p.d / 2 + clearOffset(p, DRAFTING.stoolGap, STOOL_REACH), Math.PI, () => stool(BAR_SEAT_HEIGHT))],
  },
  synthesizer: { build: synthesizer },
};

export const ATOLYE_DECOR: Record<string, ModelSpec> = {
  malzeme: { build: supplyRack, front: "none" },
};
