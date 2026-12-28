import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { G, group, mat, put, shared, type V3 } from "../kit";
import type { Size } from "../spec";
import { BATTERY, CONSOLE, DIAL, LEAF_GAP, LEAF_HANDLE, PANEL, PLANT_TONES as T, RECYCLER, SCRUBBER } from "./dims";

export const P = {
  shell: () => mat(T.shell, { rough: 0.4 }),
  shellDeep: () => mat(T.shellDeep, { rough: 0.45 }),
  steel: () => mat(T.steel, { rough: 0.3, metal: 0.55 }),
  steelDeep: () => mat(T.steelDeep, { rough: 0.4, metal: 0.3 }),
  graphite: () => mat(T.graphite, { rough: 0.5 }),
  graphiteDeep: () => mat(T.graphiteDeep, { rough: 0.5 }),
  face: () => mat(T.face, { rough: 0.4 }),
  tick: () => mat(T.tick, { rough: 0.5 }),
  safety: () => mat(T.safety, { rough: 0.5 }),
  safetyDeep: () => mat(T.safetyDeep, { rough: 0.5 }),
  water: () => mat(T.water, { rough: 0.3, metal: 0.3 }),
  waterDeep: () => mat(T.waterDeep, { rough: 0.4 }),
  oxygen: () => mat(T.oxygen, { rough: 0.4 }),
  power: () => mat(T.power, { rough: 0.4 }),
  solar: () => mat(T.solar, { rough: 0.4 }),
  cable: () => mat(T.cable, { rough: 0.8 }),
  cableRed: () => mat(T.cableRed, { rough: 0.8 }),
  rubber: () => mat(T.rubber, { rough: 0.9 }),
  filter: () => mat(T.filter, { rough: 0.9 }),
  pleat: () => mat(T.filterPleat, { rough: 0.9 }),
  screen: () => mat(T.screenGlow, { rough: 0.4, glow: 1.2 }),
  ledOff: () => mat(T.ledOff, { rough: 0.4 }),
  fire: () => mat(T.fire, { rough: 0.5 }),
  fireDeep: () => mat(T.fireDeep, { rough: 0.5 }),
};

export function dial(parent: THREE.Object3D, at: V3, name: string, accent: THREE.Material, rotY = 0): THREE.Group {
  const g = group(parent, at, rotY, `${name}.dial`);
  put(g, G.bev(DIAL.box, DIAL.box, DIAL.housing, 0.006), P.graphite(), [0, 0, DIAL.housing / 2 + 0.001], { name: `${name}.dial.housing` });
  put(g, G.bev(DIAL.face, DIAL.face, DIAL.faceT), P.face(), [0, 0, DIAL.housing + DIAL.faceT / 2 + 0.002], { name: `${name}.dial.face`, shadow: false });
  const front = DIAL.housing + DIAL.faceT + 0.002;
  for (let k = 0; k < DIAL.ticks; k++) {
    const a = -DIAL.sweep + (2 * DIAL.sweep * k) / (DIAL.ticks - 1);
    const t = put(g, G.bev(...DIAL.tick), k === DIAL.ticks - 1 ? accent : P.tick(), [Math.sin(a) * DIAL.reach, Math.cos(a) * DIAL.reach, front + DIAL.tick[2] / 2 + 0.001], { name: `${name}.dial.tick`, shadow: false });
    t.rotation.z = -a;
  }
  put(g, G.bev(DIAL.box * 0.6, 0.018, 0.006), accent, [0, -DIAL.box / 2 + 0.03, front + 0.004], { name: `${name}.dial.band`, shadow: false });
  return g;
}

export function dialFront(): number {
  return DIAL.housing + DIAL.faceT + 0.002 + DIAL.tick[2] + 0.002;
}

function socket(parent: THREE.Object3D, at: V3, size: number, name: string): void {
  put(parent, G.bev(size + 0.03, size + 0.03, 0.02, 0.004), P.graphiteDeep(), [at[0], at[1], at[2] + 0.011], { name: `${name}.socket` });
}

export function consoleModel(s: Size): THREE.Group {
  const root = new THREE.Group();
  root.name = "control_console";
  const D = CONSOLE.desk;
  put(root, G.bev(D.w - 0.08, D.plinth, D.d - 0.08), P.graphiteDeep(), [0, D.plinth / 2, D.z - 0.02], { name: "console.plinth" });
  put(root, G.bev(D.w, D.h - D.plinth + 0.002, D.d), P.shell(), [0, D.plinth - 0.002 + (D.h - D.plinth + 0.002) / 2, D.z], { name: "console.desk" });
  for (const x of [-0.62, 0.62]) put(root, G.bev(1.1, 0.5, 0.006), P.shellDeep(), [x, 0.42, D.z + D.d / 2 + 0.004], { name: "console.door" });
  for (const x of [-0.62, 0.62]) put(root, G.bev(0.16, 0.022, 0.02), P.steel(), [x, 0.6, D.z + D.d / 2 + 0.017], { name: "console.handle" });
  const K = CONSOLE.deck;
  const len = Math.hypot(K.front - K.back, K.high - K.low);
  const tilt = Math.atan2(K.high - K.low, K.front - K.back);
  const deck = group(root, [0, (K.low + K.high) / 2, (K.front + K.back) / 2], 0, "console.deckframe");
  deck.rotation.x = tilt;
  put(deck, G.bev(K.w, K.t, len, 0.008), P.graphite(), [0, K.t / 2, 0], { name: "console.deck" });
  const top = K.t + 0.001;
  for (const x of CONSOLE.screens) put(deck, G.bev(0.42, 0.004, 0.22), P.screen(), [x, top + 0.002, 0], { name: "console.screen" });
  const Y = CONSOLE.keys;
  const keyMats = [P.shell(), P.safety(), P.shell(), P.oxygen(), P.shell(), P.water(), P.shell(), P.power()];
  for (let r = 0; r < Y.rows; r++)
    for (let c = 0; c < Y.cols; c++) put(deck, G.bev(Y.w, Y.h, Y.d, 0.003), keyMats[(c + r * 3) % keyMats.length], [Y.x0 + c * Y.pitch, top + Y.h / 2, Y.z[r]], { name: "console.key" });
  for (const [k, m] of [P.oxygen(), P.safety()].entries()) put(deck, G.bev(0.07, Y.h, 0.05, 0.004), m, [CONSOLE.knob.x - 0.18 + k * 0.08, top + Y.h / 2, CONSOLE.keys.z[0] + 0.12], { name: "console.key" });
  const N = CONSOLE.knob;
  put(deck, G.bev(N.size, N.h, N.size, 0.006), P.steel(), [N.x, top + N.h / 2, N.z], { name: "console.knob" });
  put(deck, G.bev(0.008, 0.004, N.size * 0.6), P.safety(), [N.x, top + N.h + 0.002, N.z], { name: "console.knob.mark", shadow: false });
  const B = CONSOLE.board;
  const board = group(root, [0, 0, B.z], 0, "console.boardframe");
  for (const x of [-B.w / 2 + 0.03, B.w / 2 - 0.03]) put(board, G.bev(0.06, B.y + B.h, 0.06), P.steelDeep(), [x, (B.y + B.h) / 2, 0], { name: "console.post" });
  put(board, G.bev(B.w - 0.12, B.h, B.t, 0.006), P.graphiteDeep(), [0, B.y + B.h / 2, 0], { name: "console.board" });
  put(board, G.bev(B.w, 0.05, 0.06), P.steel(), [0, B.y + B.h + 0.026, 0], { name: "console.crown" });
  const face = B.t / 2;
  const accents = [P.water(), P.oxygen(), P.oxygen(), P.solar(), P.power()];
  CONSOLE.slots.forEach((x, k) => {
    if (k === 2) {
      put(board, G.bev(DIAL.box, DIAL.box, DIAL.housing, 0.006), P.graphite(), [x, CONSOLE.row, face + DIAL.housing / 2 + 0.001], { name: "console.bar.housing" });
      put(board, G.bev(DIAL.face * 0.5, DIAL.face, DIAL.faceT), P.face(), [x, CONSOLE.row, face + DIAL.housing + DIAL.faceT / 2 + 0.002], { name: "console.bar.face", shadow: false });
    } else dial(board, [x, CONSOLE.row, face], "console", accents[k]);
    put(board, G.bev(CONSOLE.tab.w, CONSOLE.tab.h, 0.006), accents[k], [x, CONSOLE.tab.y, face + 0.004], { name: "console.tab", shadow: false });
  });
  const F = CONSOLE.flow;
  put(board, G.bev(F.w + 0.04, F.h + 0.04, 0.01), P.graphite(), [0, F.y, face + 0.006], { name: "console.flow.frame" });
  put(board, G.bev(F.w, F.h, 0.004), P.face(), [0, F.y, face + 0.012], { name: "console.flow.face", shadow: false });
  put(board, G.bev(0.1, 0.06, 0.006), P.solar(), [-F.w / 2 - 0.12, F.y, face + 0.004], { name: "console.flow.sun", shadow: false });
  put(board, G.bev(0.1, 0.06, 0.006), P.oxygen(), [F.w / 2 + 0.12, F.y, face + 0.004], { name: "console.flow.cell", shadow: false });
  for (const x of CONSOLE.lamps.xs) socket(board, [x, CONSOLE.lamps.y, face], CONSOLE.lamps.size, "console.lamp");
  void s;
  return root;
}

export function recyclerModel(s: Size): THREE.Group {
  const root = new THREE.Group();
  root.name = "water_recycler";
  const S = RECYCLER.skid;
  const K = RECYCLER.tank;
  put(root, G.bev(S.w, S.h, S.d), P.graphiteDeep(), [0, S.h / 2, 0], { name: "tank.skid" });
  put(root, G.bev(S.w + 0.02, 0.02, 0.05), P.safety(), [0, S.h - 0.009, S.d / 2 - 0.02], { name: "tank.skid.edge", shadow: false });
  const front = K.z + K.d / 2;
  RECYCLER.tanks.forEach((x, k) => {
    put(root, G.bev(K.w, K.h, K.d, 0.05), P.shell(), [x, S.h + K.h / 2 - 0.002, K.z], { name: "tank.body" });
    put(root, G.bev(...K.cap, 0.03), P.shellDeep(), [x, S.h + K.h - 0.004 + K.cap[1] / 2, K.z], { name: "tank.cap" });
    for (const y of K.straps) put(root, G.bev(K.w + 0.016, K.strap, K.d + 0.016), P.steel(), [x, S.h + y, K.z], { name: "tank.strap" });
    const L = RECYCLER.glass;
    const gx = x + L.x;
    put(root, G.bev(L.w, L.h, 0.012), P.graphite(), [gx, S.h + L.y0 + L.h / 2, front + 0.007], { name: "tank.glass.back" });
    put(root, G.bev(L.fill, L.h - 0.04, 0.003), mat(T.waterGlass, { rough: 0.3 }), [gx, S.h + L.y0 + L.h / 2, front + 0.0145], { name: "tank.glass.pane", shadow: false });
    for (const sx of [-1, 1]) put(root, G.bev(L.rail, L.h + 0.04, L.rail), P.steel(), [gx + sx * (L.w / 2 + L.rail / 2 - 0.004), S.h + L.y0 + L.h / 2, front + L.rail / 2 + 0.002], { name: "tank.glass.rail" });
    for (let m = 0; m <= 4; m++) put(root, G.bev(0.03, 0.006, 0.004), P.tick(), [gx + L.w / 2 + 0.03, S.h + L.y0 + 0.05 + (m * (L.h - 0.1)) / 4, front + 0.003], { name: "tank.glass.mark", shadow: false });
    put(root, G.bev(0.26, 0.09, 0.006), P.water(), [x + 0.22, S.h + 1.42, front + 0.004], { name: "tank.plate", shadow: false });
    for (let n = 0; n <= k; n++) put(root, G.bev(0.03, 0.05, 0.004), P.shell(), [x + 0.14 + n * 0.05, S.h + 1.42, front + 0.009], { name: "tank.plate.mark", shadow: false });
    put(root, G.bev(RECYCLER.pipe.s, 0.18, RECYCLER.pipe.s), P.water(), [x - 0.32, RECYCLER.pipe.y + 0.12, front + 0.03], { name: "tank.pipe.drop" });
    put(root, G.bev(RECYCLER.pipe.s, 0.14, RECYCLER.pipe.s), P.water(), [x, S.h + K.h + K.cap[1] + 0.05, K.z], { name: "tank.pipe.rise" });
  });
  const pipe = RECYCLER.pipe;
  put(root, G.bev(S.w - 0.1, pipe.s, pipe.s), P.water(), [0, pipe.y, pipe.z], { name: "tank.pipe.low" });
  put(root, G.bev(S.w - 0.4, pipe.s, pipe.s), P.water(), [0, pipe.top, K.z], { name: "tank.pipe.top" });
  for (const x of [-2.0, 2.0]) put(root, G.bev(pipe.s + 0.03, 0.05, pipe.s + 0.03), P.steelDeep(), [x * 0.98, pipe.y, pipe.z], { name: "tank.pipe.flange" });
  const C = RECYCLER.control;
  put(root, G.bev(C.w, C.h, C.d, 0.008), P.graphite(), [C.x, C.y, front + C.d / 2 + 0.001], { name: "tank.control" });
  put(root, G.bev(0.16, 0.08, 0.004), P.screen(), [C.x - 0.06, C.y + 0.04, front + C.d + 0.003], { name: "tank.control.screen" });
  socket(root, [C.x + 0.1, C.y - 0.05, front + C.d + 0.001], RECYCLER.lamp, "tank.lamp");
  const V = RECYCLER.valve;
  put(root, G.bev(0.05, 0.05, V.stem), P.steelDeep(), [V.x, V.y, front + V.stem / 2], { name: "tank.valve.stem" });
  const valve = group(root, [V.x, V.y, front + V.stem + V.bar[2] / 2], 0, "recycler.valve");
  put(valve, G.bev(...V.bar), P.cableRed(), [0, 0, 0], { name: "recycler.valve.bar" });
  put(valve, G.bev(V.bar[1], V.bar[0] * 0.5, V.bar[2]), P.cableRed(), [0, 0, 0.001], { name: "recycler.valve.cross" });
  void s;
  return root;
}

function rotorGeometry(): THREE.BufferGeometry {
  const N = SCRUBBER.fan;
  return shared("makine:rotor", () => {
    const a = new THREE.BoxGeometry(...N.blade).toNonIndexed();
    const b = new THREE.BoxGeometry(N.blade[2], N.blade[1] + 0.002, N.blade[0]).toNonIndexed();
    return mergeGeometries([a, b], false)!;
  });
}

export function filterCartridge(parent: THREE.Object3D, name: string, used: boolean): THREE.Group {
  const F = SCRUBBER.filter;
  const g = group(parent, [0, 0, 0], 0, name);
  const shell = used ? mat(T.filterUsed, { rough: 0.9 }) : P.filter();
  const pleat = used ? mat(T.filterUsedPleat, { rough: 0.9 }) : P.pleat();
  put(g, G.bev(F.w, F.h, F.d, 0.01), P.graphite(), [0, 0, -F.d / 2], { name: `${name}.frame` });
  put(g, G.bev(F.w - 0.06, F.h - 0.06, 0.006), shell, [0, 0, 0.004], { name: `${name}.mesh`, shadow: false });
  for (let k = 0; k < F.pleats; k++) put(g, G.bev(0.014, F.h - 0.1, 0.01), pleat, [-F.w / 2 + 0.06 + (k * (F.w - 0.12)) / (F.pleats - 1), 0, 0.012], { name: `${name}.pleat`, shadow: false });
  put(g, G.bev(F.handle[0], F.handle[1], 0.026), P.safety(), [0, F.h / 2 - 0.08, 0.028], { name: `${name}.handle` });
  for (const sx of [-1, 1]) put(g, G.bev(0.03, 0.03, 0.02), P.safetyDeep(), [sx * (F.handle[0] / 2 - 0.022), F.h / 2 - 0.08, 0.016], { name: `${name}.handle.foot` });
  return g;
}

export function leaves(root: THREE.Object3D, name: string, x0: number, w: number, y0: number, h: number, t: number, z: number, skin: THREE.Material, vents: number): void {
  const half = w / 2 - LEAF_GAP / 2;
  const y = y0 + h / 2;
  for (const side of ["L", "R"] as const) {
    const sign = side === "L" ? 1 : -1;
    const leaf = group(root, [side === "L" ? x0 : x0 + w, 0, z], 0, `${name}.${side}`);
    const mid = sign * (half / 2);
    put(leaf, G.bev(half, h, t, 0.006), skin, [mid, y, t / 2], { name: `${name}.leaf` });
    for (let k = 0; k < vents; k++) put(leaf, G.bev(half * 0.6, 0.016, 0.004), P.graphiteDeep(), [mid, y0 + 0.16 + k * 0.07, t + 0.002], { name: `${name}.vent`, shadow: false });
    put(leaf, G.bev(0.03, 0.18, 0.03), P.safety(), [sign * (half - 0.05), y0 + h * LEAF_HANDLE, t + 0.015], { name: `${name}.handle` });
    for (const hy of [y0 + 0.15, y0 + h - 0.15]) put(leaf, G.bev(0.025, 0.12, 0.012), P.steel(), [sign * 0.014, hy, -0.006], { name: `${name}.hinge` });
  }
}

export function scrubberModel(s: Size): THREE.Group {
  const root = new THREE.Group();
  root.name = "oxygen_scrubber";
  const B = SCRUBBER.body;
  const y0 = SCRUBBER.plinth;
  put(root, G.bev(B.w + 0.1, y0, B.d + 0.1), P.graphiteDeep(), [0, y0 / 2, 0], { name: "scrubber.plinth" });
  put(root, G.bev(B.w, B.h, B.d, 0.03), P.shell(), [0, y0 + B.h / 2, 0], { name: "scrubber.body" });
  put(root, G.bev(B.w + 0.012, 0.06, B.d + 0.012), P.oxygen(), [0, y0 + B.h - 0.12, 0], { name: "scrubber.band" });
  const front = B.d / 2;
  const H = SCRUBBER.hatch;
  const hx = H.x0 + H.w / 2;
  const hy = H.y0 + H.h / 2;
  put(root, G.bev(H.w - 0.04, H.h - 0.04, 0.003), P.graphiteDeep(), [hx, hy, front + 0.0025], { name: "scrubber.cavity", shadow: false });
  for (const [w, h, x, y] of [
    [H.w + 0.06, 0.03, hx, H.y0 + H.h + 0.015],
    [H.w + 0.06, 0.03, hx, H.y0 - 0.015],
    [0.03, H.h, H.x0 - 0.015, hy],
    [0.03, H.h, H.x0 + H.w + 0.015, hy],
  ] as [number, number, number, number][])
    put(root, G.bev(w, h, H.depth), P.steelDeep(), [x, y, front + H.depth / 2], { name: "scrubber.frame" });
  const F = SCRUBBER.filter;
  const home = filterCartridge(root, "scrubber.filter", false);
  home.position.set(hx, F.y, front + 0.006 + 0.0005);
  const used = filterCartridge(root, "scrubber.filter.used", true);
  used.position.copy(home.position);
  used.visible = false;
  leaves(root, "scrubber.hatch", H.x0, H.w, H.y0, H.h, H.t, front + H.depth + 0.001, P.shellDeep(), 4);
  const R = SCRUBBER.port;
  const px = R.x;
  const py = R.y0 + R.h / 2;
  put(root, G.bev(R.w - 0.03, R.h - 0.03, 0.003), P.graphiteDeep(), [px, py, front + 0.0025], { name: "scrubber.port.cavity", shadow: false });
  for (const [w, h, x, y] of [
    [R.w + 0.06, 0.03, px, R.y0 + R.h + 0.015],
    [R.w + 0.06, 0.03, px, R.y0 - 0.015],
    [0.03, R.h, px - R.w / 2 - 0.015, py],
    [0.03, R.h, px + R.w / 2 + 0.015, py],
  ] as [number, number, number, number][])
    put(root, G.bev(w, h, R.depth), P.steelDeep(), [x, y, front + R.depth / 2 + 0.001], { name: "scrubber.port.frame" });
  for (let k = 0; k < 4; k++) put(root, G.bev(R.w - 0.06, 0.022, 0.022), P.steel(), [px, R.y0 + 0.025, front + 0.008 + k * 0.009], { name: "scrubber.port.roller" });
  put(root, G.bev(R.w + 0.1, 0.03, 0.004), P.safety(), [px, R.y0 - 0.06, front + 0.003], { name: "scrubber.port.mark", shadow: false });
  const fresh = filterCartridge(root, "scrubber.port.fresh", false);
  fresh.position.set(px, R.y0 + 0.04 + F.h / 2, front + 0.0065);
  fresh.visible = false;
  const M = SCRUBBER.module;
  put(root, G.bev(M.w, M.h, M.d, 0.006), P.graphite(), [M.x, M.y, front + M.d / 2 + 0.001], { name: "scrubber.module" });
  const mf = front + M.d + 0.001;
  put(root, G.bev(SCRUBBER.screen.w, SCRUBBER.screen.h, 0.004), P.screen(), [SCRUBBER.screen.x, SCRUBBER.screen.y, mf + 0.002], { name: "scrubber.screen" });
  const dg = dial(root, [SCRUBBER.dial.x, SCRUBBER.dial.y, mf], "scrubber", P.oxygen());
  dg.scale.setScalar(0.7);
  const E = SCRUBBER.leds;
  for (let k = 0; k < E.n; k++) put(root, G.bev(E.size + 0.02, E.size + 0.02, 0.006), P.graphiteDeep(), [E.x + k * E.pitch, E.y, mf + 0.004], { name: "scrubber.led.socket" });
  socket(root, [SCRUBBER.lamp.x, SCRUBBER.lamp.y, mf], 0.06, "scrubber.lamp");
  const top = y0 + B.h;
  const U = SCRUBBER.uv;
  put(root, G.bev(U.w, U.h, U.d, 0.01), P.graphite(), [U.x, top + U.h / 2, U.z], { name: "scrubber.uv" });
  put(root, G.bev(U.w - 0.08, 0.02, 0.004), P.screen(), [U.x, top + U.h * 0.6, U.z + U.d / 2 + 0.003], { name: "scrubber.uv.glow" });
  for (let k = 0; k < 3; k++) put(root, G.bev(0.04, 0.03, U.d - 0.1), P.steelDeep(), [U.x - U.w / 2 + 0.12 + k * 0.18, top + U.h + 0.014, U.z], { name: "scrubber.uv.rib" });
  const N = SCRUBBER.fan;
  const fy = top + 0.002;
  for (const [w, d, x, z] of [
    [N.size, N.bar, N.x, N.z - N.size / 2 + N.bar / 2],
    [N.size, N.bar, N.x, N.z + N.size / 2 - N.bar / 2],
    [N.bar, N.size - 2 * N.bar, N.x - N.size / 2 + N.bar / 2, N.z],
    [N.bar, N.size - 2 * N.bar, N.x + N.size / 2 - N.bar / 2, N.z],
  ] as [number, number, number, number][])
    put(root, G.bev(w, 0.1, d), P.steelDeep(), [x, fy + 0.05, z], { name: "scrubber.fan.frame" });
  put(root, G.bev(N.size - 2 * N.bar, 0.004, N.size - 2 * N.bar), P.graphiteDeep(), [N.x, fy + 0.002, N.z], { name: "scrubber.fan.well", shadow: false });
  const blades = new THREE.Group();
  blades.position.set(N.x, fy + 0.04, N.z);
  blades.name = "scrubber.fan.rotor";
  root.add(blades);
  const rotor = put(blades, rotorGeometry(), P.steel(), [0, 0, 0], { name: "scrubber.fan.blade" });
  rotor.userData.spin = N.spin;
  put(root, G.bev(0.1, 0.03, 0.1), P.graphite(), [N.x, fy + 0.065, N.z], { name: "scrubber.fan.hub" });
  for (let k = 0; k < N.grille; k++) put(root, G.bev(0.012, 0.012, N.size - 2 * N.bar), P.steel(), [N.x - N.size / 2 + N.bar + ((k + 1) * (N.size - 2 * N.bar)) / (N.grille + 1), fy + 0.094, N.z], { name: "scrubber.fan.grille" });
  for (let k = 0; k < SCRUBBER.vents; k++) put(root, G.bev(0.006, 0.035, B.d - 0.36), P.graphite(), [B.w / 2 + 0.003, y0 + 0.4 + k * 0.12, 0], { name: "scrubber.vent", shadow: false });
  put(root, G.bev(0.14, 0.22, 0.14), P.oxygen(), [1.0, top + 0.11, -0.42], { name: "scrubber.outlet" });
  put(root, G.bev(0.2, 0.06, 0.2), P.steelDeep(), [1.0, top + 0.25, -0.42], { name: "scrubber.outlet.cap" });
  void s;
  return root;
}

export function panelModel(s: Size): THREE.Group {
  const root = new THREE.Group();
  root.name = "power_panel";
  const B = PANEL.body;
  put(root, G.bev(B.w, B.h, B.d, 0.012), P.graphite(), [0, B.h / 2, B.z], { name: "panel.body" });
  const front = B.z + B.d / 2;
  const D = PANEL.door;
  const dx = D.x0 + D.w / 2;
  const dy = D.y0 + D.h / 2;
  put(root, G.bev(D.w - 0.04, D.h - 0.04, 0.002), P.graphiteDeep(), [dx, dy, front + 0.002], { name: "panel.cavity", shadow: false });
  for (const [w, h, x, y] of [
    [D.w + 0.06, 0.03, dx, D.y0 + D.h + 0.015],
    [D.w + 0.06, 0.03, dx, D.y0 - 0.015],
    [0.03, D.h, D.x0 - 0.015, dy],
    [0.03, D.h, D.x0 + D.w + 0.015, dy],
  ] as [number, number, number, number][])
    put(root, G.bev(w, h, D.frame), P.steelDeep(), [x, y, front + D.frame / 2], { name: "panel.frame" });
  const R = PANEL.breakers;
  R.rows.forEach((y, r) => {
    put(root, G.bev(D.w - 0.12, 0.03, 0.01), P.steel(), [dx, y - R.h / 2 - 0.02, front + 0.008], { name: "panel.rail" });
    for (let c = 0; c < R.cols; c++) {
      const x = dx - ((R.cols - 1) * (R.w + 0.03)) / 2 + c * (R.w + 0.03);
      put(root, G.bev(R.w, R.h, R.d, 0.004), c === 0 ? P.power() : P.shell(), [x, y, front + 0.003 + R.d / 2], { name: "panel.breaker" });
      const lever = group(root, [x, y, front + 0.003 + R.d], 0, `panel.lever${r}${c}`);
      put(lever, G.bev(...R.lever), P.graphite(), [0, R.lever[1] / 2 - 0.01, R.lever[2] / 2], { name: "panel.lever.tip" });
    }
  });
  leaves(root, "panel.door", D.x0, D.w, D.y0, D.h, D.t, front + D.frame + 0.001, P.graphite(), 5);
  const H = PANEL.header;
  put(root, G.bev(B.w - 0.08, 0.38, 0.02, 0.004), P.graphiteDeep(), [0, H.y, front + 0.011], { name: "panel.header" });
  H.meters.forEach((x, k) => {
    const g = dial(root, [x, H.y - 0.02, front + 0.021], "panel", k === 0 ? P.solar() : P.power());
    g.scale.setScalar(0.72);
  });
  socket(root, [H.lamp[0], H.lamp[1], front + 0.021], 0.06, "panel.lamp");
  const C = PANEL.conduit;
  put(root, G.bev(C.s, C.top - B.h, C.s), P.steelDeep(), [C.x, B.h + (C.top - B.h) / 2, B.z - 0.06], { name: "panel.conduit" });
  put(root, G.bev(C.s + 0.03, 0.06, C.s + 0.03), P.solar(), [C.x, B.h + 0.2, B.z - 0.06], { name: "panel.conduit.band" });
  void s;
  return root;
}

export function batteryModel(s: Size): THREE.Group {
  const root = new THREE.Group();
  root.name = "battery_bank";
  const C = BATTERY.cabinet;
  const front = C.z + C.d / 2;
  for (const x of BATTERY.cabinets) {
    put(root, G.bev(C.w, C.h, C.d, 0.02), P.shell(), [x, C.h / 2, C.z], { name: "battery.cabinet" });
    const D = BATTERY.door;
    put(root, G.bev(D.w, D.h, D.t, 0.006), P.shellDeep(), [x, 0.9, front + D.t / 2 + 0.001], { name: "battery.door" });
    const df = front + D.t + 0.001;
    for (let k = 0; k < 7; k++) put(root, G.bev(0.5, 0.016, 0.004), P.graphite(), [x - 0.18, 0.28 + k * 0.06, df + 0.002], { name: "battery.vent", shadow: false });
    const L = BATTERY.leds;
    put(root, G.bev(L.size + 0.04, L.n * L.pitch + 0.03, 0.006), P.graphiteDeep(), [x + L.x, L.y0 + ((L.n - 1) * L.pitch) / 2, df + 0.003], { name: "battery.leds.strip" });
    const Y = BATTERY.display;
    put(root, G.bev(Y.w + 0.03, Y.h + 0.03, 0.006), P.graphite(), [x + Y.x, Y.y, df + 0.003], { name: "battery.display.frame" });
    put(root, G.bev(Y.w, Y.h, 0.004), P.face(), [x + Y.x, Y.y, df + 0.008], { name: "battery.display", shadow: false });
    put(root, G.bev(0.03, 0.4, 0.03), P.steel(), [x - 0.4, 1.0, df + 0.015], { name: "battery.handle" });
    put(root, G.bev(0.14, 0.12, 0.004), P.safety(), [x - 0.22, 1.28, df + 0.002], { name: "battery.sign", shadow: false });
    put(root, G.bev(C.w - 0.1, 0.05, C.d - 0.06), P.graphiteDeep(), [x, 0.025, C.z], { name: "battery.foot" });
  }
  const Y = BATTERY.tray;
  const span = BATTERY.cabinets[3] - BATTERY.cabinets[0] + C.w;
  put(root, G.bev(span - 0.04, Y.h, Y.d), P.steelDeep(), [0, C.h + Y.h / 2 + 0.001, C.z - 0.1], { name: "battery.tray" });
  put(root, G.bev(span - 0.1, 0.035, 0.035), P.cableRed(), [0, C.h + Y.h + 0.019, C.z - 0.04], { name: "battery.cable" });
  put(root, G.bev(span - 0.1, 0.035, 0.035), P.cable(), [0, C.h + Y.h + 0.019, C.z - 0.16], { name: "battery.cable" });
  void s;
  return root;
}
