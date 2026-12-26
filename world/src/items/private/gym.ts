import * as THREE from "three";
import { C, FLUSH, G, M, block, mat, put } from "../kit";
import type { ModelSpec, Size } from "../spec";
import { beam, strut } from "./common";
import { TONES } from "../../scene/theme";

export const BAR_HEIGHT = 2.22;
export const BAR_Z = -0.18;
export const BENCH_PAD_Y = 0.42;
export const RACK_HEIGHT = 1.18;
export const BAG_TOP = 1.86;
export const BAG_LENGTH = 0.62;
export const BAG_R = 0.17;
export const BAG_Z = 0.09;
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
  plate: TONES.gym.plate,
  weights: TONES.gym.weights,
};

function pullUpBar(s: Size): THREE.Group {
  const g = new THREE.Group();
  const frame = M.shell();
  const rubber = mat(T.rubber, { rough: 0.8 });
  const px = s.w / 2 - 0.045;
  for (const sx of [-1, 1]) {
    block(g, 0.08, 0.04, s.d, rubber, [sx * px, 0, 0], { name: "pullup.foot" });
    block(g, 0.07, BAR_HEIGHT + 0.08 - 0.04, 0.07, frame, [sx * px, 0.04, BAR_Z], { name: "pullup.upright" });
    for (const sz of [-1, 1]) {
      beam(g, [sx * px, 0.95, BAR_Z], [sx * px, 0.06, sz * (s.d / 2 - 0.07)], 0.045, 0.045, frame, "pullup.brace", [1, 0, 0]);
      block(g, 0.09, 0.02, 0.1, M.dark(), [sx * px, 0.04, sz * (s.d / 2 - 0.07)], { name: "pullup.plate" });
    }
    block(g, 0.075, 0.012, 0.075, M.glow(C.glow, 1.0), [sx * px, BAR_HEIGHT + 0.08, BAR_Z], { name: "glow.pullup.cap" });
    block(g, 0.02, 0.08, 0.08, M.dark(), [sx * (px - 0.045), BAR_HEIGHT - 0.04, BAR_Z], { name: "pullup.bracket" });
  }
  put(g, G.cyl(0.018, 0.018, 2 * px, 16), M.chrome(), [0, BAR_HEIGHT, BAR_Z], { rot: [0, 0, Math.PI / 2], name: "pullup.bar" });
  for (const sx of [-1, 1]) put(g, G.cyl(0.025, 0.025, 0.28, 16), rubber, [sx * 0.32, BAR_HEIGHT, BAR_Z], { rot: [0, 0, Math.PI / 2], name: "pullup.grip" });
  block(g, 2 * px, 0.05, 0.05, frame, [0, 0.35, BAR_Z], { name: "pullup.rail" });
  return g;
}

function weightBench(s: Size): THREE.Group {
  const g = new THREE.Group();
  const frame = M.shell();
  const steel = M.steel();
  const dark = M.dark();
  const rubber = mat(T.rubber, { rough: 0.8 });
  const pad = mat(T.pad, { rough: 0.75 });
  block(g, 0.3, 0.075, 0.7, pad, [0, BENCH_PAD_Y + 0.005, -0.2], { name: "bench.pad" });
  block(g, 0.3, 0.075, 0.37, pad, [0, BENCH_PAD_Y + 0.005, 0.365], { name: "bench.pad" });
  block(g, 0.26, 0.03, 1.08, dark, [0, BENCH_PAD_Y - 0.025, 0], { name: "bench.board" });
  block(g, 0.07, 0.07, 1.24, frame, [0, BENCH_PAD_Y - 0.095, 0.07], { name: "bench.spine" });
  for (const z of [-0.42, s.d / 2 - 0.07]) block(g, 0.06, BENCH_PAD_Y - 0.095 - 0.04, 0.06, frame, [0, 0.04, z], { name: "bench.leg" });
  block(g, 0.5, 0.04, 0.1, rubber, [0, 0, s.d / 2 - 0.07], { name: "bench.foot" });
  block(g, 0.44, 0.04, 0.1, rubber, [0, 0, -0.42], { name: "bench.foot" });
  block(g, 0.004, 0.012, 1.0, M.glow(C.glow, 0.8), [0.036, BENCH_PAD_Y - 0.07, 0.07], { name: "glow.bench" });
  const rz = -s.d / 2 + 0.16;
  const rx = 0.5;
  for (const sx of [-1, 1]) {
    block(g, 0.08, 0.04, 0.34, rubber, [sx * rx, 0, rz], { name: "rack.foot" });
    block(g, 0.064, RACK_HEIGHT - 0.04, 0.064, frame, [sx * rx, 0.04, rz], { name: "rack.upright" });
    for (let k = 0; k < 6; k++) block(g, 0.018, 0.018, 0.004, dark, [sx * rx, 0.62 + k * 0.08, rz + 0.0335], { sharp: true, name: "rack.hole" });
    block(g, 0.06, 0.028, 0.085, steel, [sx * rx, RACK_HEIGHT - 0.074, rz + 0.07], { name: "rack.hook" });
    block(g, 0.06, 0.055, 0.016, steel, [sx * rx, RACK_HEIGHT - 0.074, rz + 0.105], { name: "rack.hook" });
    block(g, 0.064, 0.012, 0.064, M.glow(C.glow, 1.0), [sx * rx, RACK_HEIGHT, rz], { name: "glow.rack.cap" });
  }
  block(g, 2 * rx, 0.05, 0.05, frame, [0, 0.32, rz], { name: "rack.rail" });
  const by = RACK_HEIGHT - 0.03;
  const bz = rz + 0.055;
  const half = Math.min(s.w / 2 - 0.01, BENCH_BAR.half);
  put(g, G.cyl(0.014, 0.014, 2 * half, 14), M.chrome(), [0, by, bz], { rot: [0, 0, Math.PI / 2], name: "barbell.bar" });
  for (const sx of [-1, 1]) {
    put(g, G.cyl(0.2, 0.2, 0.045, 32), rubber, [sx * (half - 0.2), by, bz], { rot: [0, 0, Math.PI / 2], name: "barbell.plate" });
    put(g, G.cyl(0.15, 0.15, 0.04, 32), mat(T.plate, { rough: 0.55 }), [sx * (half - 0.155), by, bz], { rot: [0, 0, Math.PI / 2], name: "barbell.plate" });
    put(g, G.cyl(0.03, 0.03, 0.03, 16), M.chrome(), [sx * (half - 0.235), by, bz], { rot: [0, 0, Math.PI / 2], name: "barbell.collar" });
  }
  return g;
}

function jumpRope(): THREE.Group {
  const g = new THREE.Group();
  const side = 2 * MAT_R - 0.1;
  block(g, side, 0.008, side, mat(T.mat, { rough: 0.95 }), [0, 0, 0], { name: "rug.jump.mat" });
  const glow = M.glow(C.glow, 0.8);
  const inset = side / 2 - 0.07;
  for (const sz of [-1, 1]) block(g, 2 * inset + 0.012, 0.003, 0.012, glow, [0, 0.008, sz * inset], { sharp: true, name: "rug.jump.ring" });
  for (const sx of [-1, 1]) block(g, 0.012, 0.003, 2 * inset - 0.012, glow, [sx * inset, 0.008, 0], { sharp: true, name: "rug.jump.ring" });
  block(g, 0.1, 0.012, 0.1, M.shell(), [0, 0.008, 0], { name: "jump.marker" });
  block(g, 0.05, 0.003, 0.05, M.glow(C.glow, 1.2), [0, 0.02, 0], { name: "glow.jump.marker" });
  const handles: [number, number, number][] = [
    [-0.47, 0.4, 0.5],
    [-0.26, 0.46, -0.3],
  ];
  const ends = handles.map(([x, z, a]) => [x - Math.sin(a) * 0.082, z - Math.cos(a) * 0.082, a] as [number, number, number]);
  const lead = ([x, z, a]: [number, number, number], k: number): [number, number, number] => [x - Math.sin(a) * k, 0.015, z - Math.cos(a) * k];
  put(
    g,
    G.tube("jump.rope.ends", [
      [ends[0][0], 0.024, ends[0][1]],
      lead(ends[0], 0.05),
      [-0.5, 0.015, 0.05],
      [-0.36, 0.015, -0.22],
      [-0.05, 0.015, -0.32],
      [0.18, 0.015, -0.18],
      [0.12, 0.015, 0.1],
      [-0.12, 0.015, 0.2],
      lead(ends[1], 0.05),
      [ends[1][0], 0.024, ends[1][1]],
    ], 0.007, 72),
    mat(C.sky, { rough: 0.6 }),
    [0, 0, 0],
    { name: "rug.jump.rope" },
  );
  for (const [x, z, a] of handles) {
    const h = put(g, G.bev(0.032, 0.032, 0.13, 0.007), mat(C.rose, { rough: 0.5 }), [x, 0.024, z], { rot: [0, a, 0], name: "rug.jump.handle" });
    h.castShadow = true;
    put(g, G.bev(0.036, 0.036, 0.02, 0.006), M.dark(), [x - Math.sin(a) * 0.072, 0.026, z - Math.cos(a) * 0.072], { rot: [0, a, 0], name: "rug.jump.handle" });
  }
  return g;
}

function punchBag(s: Size): THREE.Group {
  const g = new THREE.Group();
  const frame = M.shell();
  const rubber = mat(T.rubber, { rough: 0.8 });
  block(g, s.w, 0.06, s.d, rubber, [0, 0, 0], { name: "bag.base" });
  block(g, s.w - 0.08, 0.02, s.d - 0.08, frame, [0, 0.06, 0], { name: "bag.basetop" });
  const cz = -s.d / 2 + 0.03;
  block(g, 0.055, 2.2 - 0.08, 0.055, frame, [0, 0.08, cz], { name: "bag.column" });
  beam(g, [0, 0.4, cz + 0.03], [0, 0.08, cz + 0.24], 0.05, 0.03, frame, "bag.gusset", [1, 0, 0]);
  block(g, 0.06, 0.06, BAG_Z - cz + 0.06, frame, [0, 2.14, (cz + BAG_Z + 0.06) / 2], { name: "bag.arm" });
  beam(g, [0, 1.94, cz + 0.03], [0, 2.14, cz + 0.24], 0.04, 0.04, frame, "bag.arm", [1, 0, 0]);
  block(g, 0.052, 0.012, 0.052, M.glow(C.glow, 1.0), [0, 2.2, cz], { name: "glow.bag.cap" });
  put(g, G.cyl(0.025, 0.025, 0.05, 12), M.chrome(), [0, 2.1, BAG_Z], { name: "bag.swivel" });
  for (const a of [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3]) strut(g, [0, 2.08, BAG_Z], [Math.sin(a) * 0.12, BAG_TOP + 0.02, BAG_Z + Math.cos(a) * 0.12], 0.004, M.dark(), "bag.chain");
  const len = BAG_LENGTH + 2 * BAG_R;
  const R = BAG_R;
  const ch = 0.03;
  put(
    g,
    G.lathe(`bag.body:${R}:${len}`, [
      [0, 0],
      [R - ch, 0],
      [R, ch],
      [R, len - ch],
      [R - ch, len],
      [0, len],
    ], 24),
    mat(T.bag, { rough: 0.55 }),
    [0, BAG_TOP - len, BAG_Z],
    { name: "bag.body" },
  );
  const band = mat(T.bagBand, { rough: 0.6 });
  for (const y of [BAG_TOP - 0.13, BAG_TOP - len + 0.08]) put(g, G.cyl(R + 0.003, R + 0.003, 0.05, 24), band, [0, y, BAG_Z], { name: "bag.band" });
  put(g, G.cyl(0.13, 0.13, 0.02, 24), band, [0, BAG_TOP + 0.01, BAG_Z], { name: "bag.cap" });
  return g;
}

function treadmill(s: Size): THREE.Group {
  const g = new THREE.Group();
  const frame = M.shell();
  const dark = M.dark();
  const steel = M.steel();
  const rubber = mat(T.rubber, { rough: 0.8 });
  const deckD = s.d - 0.22;
  const deckZ = -s.d / 2 + deckD / 2;
  block(g, s.w - 0.04, 0.03, deckD - 0.04, rubber, [0, 0, deckZ], { name: "tread.foot" });
  block(g, s.w, TREAD_DECK - 0.03, deckD, frame, [0, 0.03, deckZ], { name: "tread.deck" });
  block(g, s.w - 0.22, 0.012, deckD - 0.08, mat(T.belt, { rough: 0.9 }), [0, TREAD_DECK, deckZ], { name: "tread.belt" });
  for (const sx of [-1, 1]) {
    block(g, 0.1, 0.018, deckD - 0.04, M.panel(), [sx * (s.w / 2 - 0.055), TREAD_DECK, deckZ], { name: "tread.rail" });
    block(g, 0.05, 0.003, deckD - 0.12, dark, [sx * (s.w / 2 - 0.055), TREAD_DECK + 0.018, deckZ], { sharp: true, name: "tread.grip" });
    block(g, 0.008, 0.012, deckD - 0.1, M.glow(C.glow, 1.0), [sx * (s.w / 2 - 0.002), 0.08, deckZ], { name: "glow.tread" });
  }
  block(g, s.w - 0.24, 0.05, 0.03, dark, [0, TREAD_DECK - 0.04, -s.d / 2 + 0.012], { name: "tread.roller" });
  const hz = s.d / 2 - 0.12;
  block(g, s.w, 0.22, 0.24, frame, [0, 0, hz], { name: "tread.hood" });
  for (let k = 0; k < 3; k++) block(g, s.w - 0.2, 0.004, 0.012, dark, [0, 0.22, hz - 0.06 + k * 0.03], { sharp: true, name: "tread.vent" });
  const topY = 1.16;
  const topZ = s.d / 2 - 0.16;
  for (const sx of [-1, 1]) {
    beam(g, [sx * (s.w / 2 - 0.05), 0.2, s.d / 2 - 0.1], [sx * (s.w / 2 - 0.06), topY - 0.04, topZ], 0.05, 0.04, frame, "tread.upright", [1, 0, 0]);
    beam(g, [sx * (s.w / 2 - 0.035), 1.0, topZ - 0.02], [sx * (s.w / 2 - 0.035), 0.98, topZ - 0.42], 0.03, 0.03, steel, "tread.handrail");
    beam(g, [sx * (s.w / 2 - 0.035), 0.98, topZ - 0.42], [sx * (s.w / 2 - 0.06), TREAD_DECK + 0.02, topZ - 0.46], 0.026, 0.026, steel, "tread.handpost");
    block(g, 0.036, 0.012, 0.16, mat(T.rubber, { rough: 0.8 }), [sx * (s.w / 2 - 0.035), 1.003, topZ - 0.2], { rot: [0.05, 0, 0], name: "tread.pulse" });
  }
  const console = new THREE.Group();
  console.position.set(0, topY, topZ);
  console.rotation.x = -0.55;
  g.add(console);
  put(console, G.bev(s.w - 0.08, 0.06, 0.22, 0.012), frame, [0, 0, 0], { name: "tread.console" });
  put(console, G.bev(0.34, 0.006, 0.16, 0.002), M.screen(), [0, 0.032, -0.005], { name: "tread.bezel" });
  const screen = put(console, G.plane(0.3, 0.13), M.glow(C.glow, 0.8), [0, 0.0362, -0.005], { rot: [-Math.PI / 2, 0, 0], name: "screen.treadmill" });
  screen.castShadow = false;
  for (const sx of [-1, 1]) put(console, G.cyl(0.018, 0.018, 0.012, 14), mat(sx < 0 ? C.green : C.rose, { rough: 0.4, glow: 0.4 }), [sx * 0.25, 0.034, 0.02], { name: "tread.button" });
  return g;
}

function dumbbellRack(s: Size): THREE.Group {
  const g = new THREE.Group();
  const frame = M.shell();
  const rubber = mat(T.rubber, { rough: 0.8 });
  const steel = M.steel();
  const fx = s.w / 2 - 0.03;
  for (const sx of [-1, 1]) {
    block(g, 0.06, 0.04, s.d, rubber, [sx * fx, 0, 0], { name: "dumbbell.foot" });
    beam(g, [sx * fx, 0.04, s.d / 2 - 0.05], [sx * fx, 0.36, 0.06], 0.04, 0.04, frame, "dumbbell.leg", [1, 0, 0]);
    beam(g, [sx * fx, 0.04, -s.d / 2 + 0.05], [sx * fx, 0.68, -0.055], 0.04, 0.04, frame, "dumbbell.leg", [1, 0, 0]);
    beam(g, [sx * fx, 0.36, 0.06], [sx * fx, 0.68, -0.055], 0.032, 0.032, frame, "dumbbell.tie", [1, 0, 0]);
  }
  const tiers: { y: number; z: number; n: number; r0: number }[] = [
    { y: 0.36, z: 0.06, n: 5, r0: 0.075 },
    { y: 0.68, z: -0.055, n: 6, r0: 0.055 },
  ];
  let k = 0;
  for (const t of tiers) {
    put(g, G.bev(s.w - 0.06, 0.03, 0.18), steel, [0, t.y - 0.015, t.z], { rot: [0.2, 0, 0], name: "dumbbell.tray" });
    for (const sz of [-1, 1]) put(g, G.bev(s.w - 0.06 - 2 * FLUSH, 0.022, 0.022), frame, [0, t.y + 0.005, t.z + sz * 0.08], { name: "dumbbell.lip" });
    const span = s.w - 0.2;
    for (let i = 0; i < t.n; i++) {
      const r = t.r0 - i * 0.006;
      const head = 0.05 + (t.n - i) * 0.004;
      const x = -span / 2 + ((i + 0.5) * span) / t.n;
      const y = t.y + r + 0.004;
      const col = mat(T.weights[k++ % T.weights.length], { rough: 0.5 });
      put(g, G.cyl(0.014, 0.014, 0.14, 10), M.chrome(), [x, y, t.z], { rot: [Math.PI / 2, 0, 0], name: "dumbbell.handle" });
      for (const sz of [-1, 1]) {
        put(g, G.bev(2 * r * 0.9, 2 * r * 0.9, head, 0.008), rubber, [x, y, t.z + sz * (0.07 + head / 2)], { name: "dumbbell.head" });
        put(g, G.bev(r * 0.9, r * 0.9, 0.006, 0.002), col, [x, y, t.z + sz * (0.07 + head + 0.003)], { name: "dumbbell.cap" });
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
