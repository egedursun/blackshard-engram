import * as THREE from "three";
import { C, G, M, block, mat, put } from "../kit";
import type { ModelSpec, Size } from "../spec";
import { strut } from "./common";
import { TONES } from "../../scene/theme";

export const BAR_HEIGHT = 2.22;
export const BAR_Z = -0.18;
export const BENCH_PAD_Y = 0.42;
export const RACK_HEIGHT = 1.18;
export const BAG_TOP = 1.86;
export const BAG_LENGTH = 0.62;
export const BAG_R = 0.17;
export const TREAD_DECK = 0.14;
export const MAT_R = 0.68;
export const BENCH_BAR = { half: 0.84 };

const T = {
  pad: TONES.gym.pad,
  rubber: TONES.gym.rubber,
  bag: TONES.gym.bag,
  bagBand: TONES.gym.bagBand,
  mat: TONES.gym.mat,
  belt: TONES.gym.belt,
  weights: [C.coral, C.yellow, C.lime, C.sky, C.violet],
};

function pullUpBar(s: Size): THREE.Group {
  const g = new THREE.Group();
  const frame = M.shell();
  const rubber = mat(T.rubber, { rough: 0.8 });
  const px = s.w / 2 - 0.045;
  for (const sx of [-1, 1]) {
    block(g, 0.08, 0.05, s.d, rubber, [sx * px, 0, 0], { r: 0.015, name: "pullup.foot" });
    block(g, 0.07, BAR_HEIGHT + 0.08 - 0.05, 0.07, frame, [sx * px, 0.05, BAR_Z], { r: 0.012, name: "pullup.upright" });
    strut(g, [sx * px, 0.95, BAR_Z], [sx * px, 0.06, s.d / 2 - 0.06], 0.018, frame, "pullup.brace");
    strut(g, [sx * px, 0.95, BAR_Z], [sx * px, 0.06, -s.d / 2 + 0.06], 0.018, frame, "pullup.brace");
    block(g, 0.075, 0.012, 0.075, M.glow(C.glow, 1.0), [sx * px, BAR_HEIGHT + 0.08, BAR_Z], { name: "glow.pullup.cap" });
  }
  put(g, G.cyl(0.018, 0.018, 2 * px, 16), M.chrome(), [0, BAR_HEIGHT, BAR_Z], { rot: [0, 0, Math.PI / 2], name: "pullup.bar" });
  for (const sx of [-1, 1]) put(g, G.cyl(0.025, 0.025, 0.28, 16), rubber, [sx * 0.32, BAR_HEIGHT, BAR_Z], { rot: [0, 0, Math.PI / 2], name: "pullup.grip" });
  block(g, 2 * px, 0.05, 0.05, frame, [0, 0.35, BAR_Z - 0.0], { r: 0.012, name: "pullup.rail" });
  return g;
}

function weightBench(s: Size): THREE.Group {
  const g = new THREE.Group();
  const frame = M.shell();
  const steel = M.steel();
  const rubber = mat(T.rubber, { rough: 0.8 });
  const pad = mat(T.pad, { rough: 0.75 });
  block(g, 0.32, 0.08, 1.1, pad, [0, BENCH_PAD_Y, 0.0], { r: 0.035, name: "bench.pad" });
  block(g, 0.26, 0.03, 1.04, frame, [0, BENCH_PAD_Y - 0.03, 0], { r: 0.01, name: "bench.board" });
  block(g, 0.08, 0.06, 1.24, frame, [0, BENCH_PAD_Y - 0.09, 0.07], { r: 0.015, name: "bench.spine" });
  for (const z of [-0.42, s.d / 2 - 0.07]) block(g, 0.06, BENCH_PAD_Y - 0.09 - 0.04, 0.06, frame, [0, 0.04, z], { r: 0.01, name: "bench.leg" });
  block(g, 0.5, 0.04, 0.1, rubber, [0, 0, s.d / 2 - 0.06], { r: 0.012, name: "bench.foot" });
  block(g, 0.44, 0.04, 0.1, rubber, [0, 0, -0.42], { r: 0.012, name: "bench.foot" });
  const rz = -s.d / 2 + 0.16;
  const rx = 0.5;
  for (const sx of [-1, 1]) {
    block(g, 0.08, 0.05, 0.32, rubber, [sx * rx, 0, -s.d / 2 + 0.16], { r: 0.012, name: "rack.foot" });
    block(g, 0.06, RACK_HEIGHT - 0.05, 0.06, frame, [sx * rx, 0.05, rz], { r: 0.012, name: "rack.upright" });
    block(g, 0.06, 0.1, 0.05, steel, [sx * rx, RACK_HEIGHT - 0.1, rz + 0.055], { r: 0.008, name: "rack.hook" });
    block(g, 0.06, 0.012, 0.06, M.glow(C.glow, 1.0), [sx * rx, RACK_HEIGHT, rz], { name: "glow.rack.cap" });
  }
  block(g, 2 * rx, 0.05, 0.05, frame, [0, 0.32, rz], { r: 0.012, name: "rack.rail" });
  const by = RACK_HEIGHT - 0.03;
  const bz = rz + 0.055;
  const half = Math.min(s.w / 2 - 0.01, BENCH_BAR.half);
  put(g, G.cyl(0.014, 0.014, 2 * half, 14), M.chrome(), [0, by, bz], { rot: [0, 0, Math.PI / 2], name: "barbell.bar" });
  for (const sx of [-1, 1]) {
    put(g, G.cyl(0.2, 0.2, 0.045, 32), rubber, [sx * (half - 0.2), by, bz], { rot: [0, 0, Math.PI / 2], name: "barbell.plate" });
    put(g, G.cyl(0.15, 0.15, 0.04, 32), mat(C.coral, { rough: 0.6 }), [sx * (half - 0.155), by, bz], { rot: [0, 0, Math.PI / 2], name: "barbell.plate" });
    put(g, G.cyl(0.03, 0.03, 0.03, 16), M.chrome(), [sx * (half - 0.235), by, bz], { rot: [0, 0, Math.PI / 2], name: "barbell.collar" });
  }
  return g;
}

function jumpRope(): THREE.Group {
  const g = new THREE.Group();
  put(g, G.cyl(0.048, 0.05, 0.014, 24), M.shell(), [0, 0.007, 0], { name: "jump.marker" });
  put(g, G.circle(0.03, 20), M.glow(C.glow, 1.2), [0, 0.0145, 0], { rot: [-Math.PI / 2, 0, 0], name: "glow.jump.marker" });
  put(g, G.cyl(MAT_R, MAT_R, 0.006, 32), mat(T.mat, { rough: 0.95 }), [0, 0.003, 0], { name: "rug.jump.mat" });
  put(g, G.torus(MAT_R - 0.08, 0.008, 32), M.glow(C.glow, 0.8), [0, 0.006, 0], { rot: [Math.PI / 2, 0, 0], scale: [1, 1, 0.3], name: "rug.jump.ring" });
  put(
    g,
    G.tube("jump.rope", [
      [-0.42, 0.012, 0.3],
      [-0.5, 0.012, 0.05],
      [-0.36, 0.012, -0.22],
      [-0.05, 0.012, -0.32],
      [0.18, 0.012, -0.18],
      [0.05, 0.012, 0.02],
      [-0.2, 0.012, 0.14],
      [-0.2, 0.012, 0.36],
    ], 0.007, 64),
    mat(C.sky, { rough: 0.6 }),
    [0, 0, 0],
    { name: "rug.jump.rope" },
  );
  for (const [x, z, a] of [
    [-0.47, 0.4, 0.5],
    [-0.26, 0.46, -0.3],
  ] as [number, number, number][]) {
    const h = put(g, G.capsule(0.017, 0.11), mat(C.coral, { rough: 0.5 }), [x, 0.018, z], { rot: [Math.PI / 2, 0, a], name: "rug.jump.handle" });
    h.castShadow = true;
  }
  return g;
}

function punchBag(s: Size): THREE.Group {
  const g = new THREE.Group();
  const frame = M.shell();
  const rubber = mat(T.rubber, { rough: 0.8 });
  block(g, s.w, 0.08, s.d, rubber, [0, 0, 0], { r: 0.05, name: "bag.base" });
  block(g, s.w - 0.08, 0.012, s.d - 0.08, frame, [0, 0.08, 0], { r: 0.04, name: "bag.basetop" });
  const cz = -s.d / 2 + 0.06;
  put(g, G.cyl(0.035, 0.04, 2.2 - 0.09, 16), frame, [0, 0.09 + (2.2 - 0.09) / 2, cz], { name: "bag.column" });
  block(g, 0.05, 0.05, -cz + 0.05, frame, [0, 2.13, (cz + 0.05) / 2], { r: 0.012, name: "bag.arm" });
  put(g, G.cyl(0.025, 0.025, 0.05, 12), M.chrome(), [0, 2.1, 0.02], { name: "bag.swivel" });
  for (const a of [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3]) strut(g, [0, 2.08, 0.02], [Math.sin(a) * 0.12, BAG_TOP + 0.02, 0.02 + Math.cos(a) * 0.12], 0.004, M.dark(), "bag.chain");
  const bagCenter = BAG_TOP - BAG_LENGTH / 2 - BAG_R;
  put(g, G.capsule(BAG_R, BAG_LENGTH), mat(T.bag, { rough: 0.6 }), [0, bagCenter, 0.02], { name: "bag.body" });
  for (const dy of [BAG_LENGTH / 2 - 0.02, -BAG_LENGTH / 2 + 0.02]) put(g, G.torus(BAG_R + 0.002, 0.012, 32), mat(T.bagBand, { rough: 0.6 }), [0, bagCenter + dy, 0.02], { rot: [Math.PI / 2, 0, 0], name: "bag.band" });
  put(g, G.cyl(0.13, 0.13, 0.02, 24), mat(T.bagBand, { rough: 0.6 }), [0, BAG_TOP + 0.01, 0.02], { name: "bag.cap" });
  return g;
}

function treadmill(s: Size): THREE.Group {
  const g = new THREE.Group();
  const frame = M.shell();
  const rubber = mat(T.rubber, { rough: 0.8 });
  const deckD = s.d - 0.22;
  const deckZ = -s.d / 2 + deckD / 2;
  block(g, s.w - 0.04, 0.03, deckD - 0.04, rubber, [0, 0, deckZ], { name: "tread.foot" });
  block(g, s.w, TREAD_DECK - 0.03, deckD, frame, [0, 0.03, deckZ], { r: 0.03, name: "tread.deck" });
  block(g, s.w - 0.22, 0.012, deckD - 0.08, mat(T.belt, { rough: 0.9 }), [0, TREAD_DECK, deckZ], { name: "tread.belt" });
  for (const sx of [-1, 1]) block(g, 0.1, 0.018, deckD - 0.04, M.panel(), [sx * (s.w / 2 - 0.055), TREAD_DECK, deckZ], { r: 0.008, name: "tread.rail" });
  for (const sx of [-1, 1]) block(g, 0.008, 0.012, deckD - 0.1, M.glow(C.glow, 1.0), [sx * (s.w / 2 - 0.002), 0.08, deckZ], { name: "glow.tread" });
  block(g, s.w, 0.22, 0.24, frame, [0, 0, s.d / 2 - 0.12], { r: 0.06, name: "tread.hood" });
  const topY = 1.16;
  const topZ = s.d / 2 - 0.16;
  for (const sx of [-1, 1]) {
    strut(g, [sx * (s.w / 2 - 0.05), 0.2, s.d / 2 - 0.1], [sx * (s.w / 2 - 0.06), topY - 0.04, topZ], 0.022, frame, "tread.upright");
    strut(g, [sx * (s.w / 2 - 0.035), 1.0, topZ - 0.02], [sx * (s.w / 2 - 0.035), 0.98, topZ - 0.42], 0.016, M.steel(), "tread.handrail");
    strut(g, [sx * (s.w / 2 - 0.035), 0.98, topZ - 0.42], [sx * (s.w / 2 - 0.06), TREAD_DECK + 0.02, topZ - 0.46], 0.014, M.steel(), "tread.handpost");
  }
  const console = new THREE.Group();
  console.position.set(0, topY, topZ);
  console.rotation.x = -0.55;
  g.add(console);
  put(console, G.rbox(s.w - 0.08, 0.07, 0.22, 0.03), frame, [0, 0, 0], { name: "tread.console" });
  const screen = put(console, G.plane(0.3, 0.13), M.glow(C.glow, 0.8), [0, 0.036, 0], { rot: [-Math.PI / 2, 0, 0], name: "screen.treadmill" });
  screen.castShadow = false;
  for (const sx of [-1, 1]) put(console, G.cyl(0.018, 0.018, 0.012, 14), mat(sx < 0 ? C.green : C.red, { rough: 0.4, glow: 0.4 }), [sx * 0.24, 0.036, 0.02], { name: "tread.button" });
  return g;
}

function dumbbellRack(s: Size): THREE.Group {
  const g = new THREE.Group();
  const frame = M.shell();
  const rubber = mat(T.rubber, { rough: 0.8 });
  const steel = M.steel();
  const fx = s.w / 2 - 0.03;
  for (const sx of [-1, 1]) {
    block(g, 0.06, 0.04, s.d, rubber, [sx * fx, 0, 0], { r: 0.012, name: "dumbbell.foot" });
    strut(g, [sx * fx, 0.04, s.d / 2 - 0.05], [sx * fx, 0.36, 0.06], 0.02, frame, "dumbbell.leg");
    strut(g, [sx * fx, 0.04, -s.d / 2 + 0.05], [sx * fx, 0.68, -0.055], 0.02, frame, "dumbbell.leg");
    strut(g, [sx * fx, 0.36, 0.06], [sx * fx, 0.68, -0.055], 0.016, frame, "dumbbell.tie");
  }
  const tiers: { y: number; z: number; n: number; r0: number }[] = [
    { y: 0.36, z: 0.06, n: 5, r0: 0.075 },
    { y: 0.68, z: -0.055, n: 6, r0: 0.055 },
  ];
  let k = 0;
  for (const t of tiers) {
    put(g, G.box(s.w - 0.06, 0.03, 0.18), steel, [0, t.y - 0.015, t.z], { rot: [0.2, 0, 0], name: "dumbbell.tray" });
    for (const sz of [-1, 1]) put(g, G.cyl(0.012, 0.012, s.w - 0.06, 10), frame, [0, t.y + 0.005, t.z + sz * 0.08], { rot: [0, 0, Math.PI / 2], name: "dumbbell.lip" });
    const span = s.w - 0.2;
    for (let i = 0; i < t.n; i++) {
      const r = t.r0 - i * 0.006;
      const head = 0.05 + (t.n - i) * 0.004;
      const x = -span / 2 + ((i + 0.5) * span) / t.n;
      const y = t.y + r + 0.004;
      const col = mat(T.weights[k++ % T.weights.length], { rough: 0.55 });
      put(g, G.cyl(0.014, 0.014, 0.14, 10), M.chrome(), [x, y, t.z], { rot: [Math.PI / 2, 0, 0], name: "dumbbell.handle" });
      for (const sz of [-1, 1]) {
        put(g, G.cyl(r, r, head, 6), rubber, [x, y, t.z + sz * (0.07 + head / 2)], { rot: [Math.PI / 2, 0, 0], name: "dumbbell.head" });
        put(g, G.cyl(r * 0.55, r * 0.55, 0.006, 16), col, [x, y, t.z + sz * (0.07 + head + 0.003)], { rot: [Math.PI / 2, 0, 0], name: "dumbbell.cap" });
      }
    }
  }
  return g;
}

export const ITEMS: Record<string, ModelSpec> = {
  pull_up_bar: { build: pullUpBar },
  weight_bench: { build: weightBench },
  jump_rope: { build: jumpRope, flat: true },
  punch_bag: { build: punchBag },
  treadmill: { build: treadmill },
};

export const DECOR: Record<string, ModelSpec> = {
  dambil: { build: dumbbellRack, front: "wall" },
};
