import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { DESK_HEIGHT, officeChair, seatExtra, tuckedZ } from "./furniture";
import { C, G, M, group, mat, put, shared, type V3 } from "./kit";
import type { Extra, ModelSpec, Placement, Size } from "./spec";
import { TONES as THEME } from "../scene/theme";

export const CABINET_HEIGHT = 2.0;
export const CABINET_ROWS = 5;
export const CABINET_COLS = 8;
export const ORB_RADIUS = 0.105;
export const BENCH_HEIGHT = 0.89;
export const PEDESTAL_HEIGHT = 0.72;
export const LIGHT_TABLE_HEIGHT = 0.86;
export const LIGHT_TABLE = { lens: [-0.55, 0.22] as [number, number] };
export const TUBE_TOP = 2.38;
export const TUBE_CABINET = 0.92;
export const BOARD_BOTTOM = 0.8;
export const BOARD_TOP = 1.9;
export const SORT_TABLE_HEIGHT = 0.88;
export const DESK_TOP = 0.035;

const TONES = THEME.library.covers;

const P = {
  tone: (k: number) => mat(TONES[k % TONES.length], { rough: 0.3, glow: 0.6 }),
  paper: (): THREE.MeshStandardMaterial => mat(THEME.library.paper, { rough: 0.7 }),
  red: () => mat(C.red, { rough: 0.4 }),
  screen: () => mat(C.screen, { rough: 0.25, glow: 0.25, emissive: THEME.library.screenGlow }),
  screenGlass: () => mat(C.screen, { rough: 0.25, opacity: 0.45 }),
  reader: () => mat(THEME.library.reader, { rough: 0.35, glow: 0.55, emissive: THEME.library.readerGlow }),
  readerGlass: () => mat(THEME.library.reader, { rough: 0.35, opacity: 0.5 }),
  lightbox: (): THREE.MeshStandardMaterial => mat(THEME.library.lightbox, { rough: 0.25, glow: 0.85, emissive: THEME.library.lightboxGlow }),
  holo: () => mat(C.glow, { glow: 1.4, opacity: 0.42, rough: 0.3, side: THREE.DoubleSide, depthWrite: false }),
  beam: () => mat(C.glowSoft, { glow: 0.9, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false }),
  boardGlass: () => mat(THEME.library.boardGlass, { opacity: 0.35, rough: 0.3 }),
};

const SEGMENTS: Record<string, string> = { "0": "abcdef", "1": "bc", "2": "abged", "3": "abgcd", "4": "fgbc", "5": "afgcd", "6": "afgedc", "7": "abc", "8": "abcdefg", "9": "abcdfg" };

type Xf = { p: V3; r?: V3; s?: V3 };

function inst(parent: THREE.Object3D, geo: THREE.BufferGeometry, material: THREE.Material, list: Xf[], name: string): THREE.InstancedMesh {
  const m = new THREE.InstancedMesh(geo, material, list.length);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  list.forEach((x, i) => {
    q.setFromEuler(new THREE.Euler(...(x.r ?? [0, 0, 0])));
    m4.compose(new THREE.Vector3(...x.p), q, new THREE.Vector3(...(x.s ?? [1, 1, 1])));
    m.setMatrixAt(i, m4);
  });
  m.name = name;
  m.castShadow = !name.startsWith("glow.");
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function glassPanel(): THREE.MeshStandardMaterial {
  return mat(C.glass, { opacity: 0.28, rough: 0.08 });
}

function digits(parent: THREE.Object3D, text: string, at: V3, w: number, h: number, material: THREE.Material): void {
  const t = Math.max(w * 0.16, 0.004);
  const list: Xf[] = [];
  [...text].forEach((ch, k) => {
    const x0 = at[0] + (k - (text.length - 1) / 2) * w * 1.45;
    for (const seg of SEGMENTS[ch] ?? "") {
      const horiz = seg === "a" || seg === "g" || seg === "d";
      const y = seg === "a" ? h / 2 : seg === "d" ? -h / 2 : seg === "g" ? 0 : seg === "b" || seg === "f" ? h / 4 : -h / 4;
      const x = horiz ? 0 : seg === "b" || seg === "c" ? w / 2 : -w / 2;
      list.push({ p: [x0 + x, at[1] + y, at[2]], s: horiz ? [w * 0.82, t, 0.003] : [t, h * 0.42, 0.003] });
    }
  });
  inst(parent, G.box(1, 1, 1), material, list, "glow.digits");
}

function desk(g: THREE.Object3D, w: number, d: number): number {
  const top = M.shell();
  const leg = M.shade();
  put(g, G.rbox(w, DESK_TOP, d, 0.03), top, [0, DESK_HEIGHT - DESK_TOP / 2, 0], { name: "desk.top" });
  const legH = DESK_HEIGHT - DESK_TOP;
  for (const sx of [-1, 1]) {
    put(g, G.rbox(0.04, legH, d - 0.04, 0.012), leg, [sx * (w / 2 - 0.035), legH / 2, 0], { name: "desk.side" });
    put(g, G.box(0.006, 0.012, d - 0.1), M.glow(), [sx * (w / 2 - 0.012), 0.05, 0], { name: "glow.foot" });
  }
  put(g, G.box(w - 0.12, 0.3, 0.02), leg, [0, legH - 0.2, -d / 2 + 0.05], { name: "desk.modesty" });
  put(g, G.box(w - 0.08, 0.006, 0.006), M.glow(), [0, DESK_HEIGHT - 0.024, d / 2 + 0.001], { name: "glow.edge" });
  return DESK_HEIGHT;
}

function deskChair(p: Placement): Extra[] {
  return [seatExtra(p, "library.office", 0, tuckedZ(p), Math.PI, () => officeChair(C.cushion))];
}

function orbCabinet(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "orb_cabinet";
  const W = s.w;
  const D = s.d;
  const H = CABINET_HEIGHT;
  const T = 0.04;
  const shell = M.shell();
  const shade = M.shade();
  put(g, G.rbox(T, H - 0.04, D, 0.012), shell, [-W / 2 + T / 2, (H - 0.04) / 2, 0], { name: "cabinet.side" });
  put(g, G.rbox(T, H - 0.04, D, 0.012), shell, [W / 2 - T / 2, (H - 0.04) / 2, 0], { name: "cabinet.side" });
  put(g, G.rbox(W, 0.045, D, 0.02), shell, [0, H - 0.0225, 0], { name: "cabinet.top" });
  put(g, G.box(W - 2 * T, 0.08, D - 0.06), M.trim(), [0, 0.04, -0.02], { name: "cabinet.plinth" });
  put(g, G.box(W - 2 * T, H - 0.13, 0.02), s.glass ? glassPanel() : shade, [0, 0.08 + (H - 0.13) / 2, -D / 2 + 0.012], { name: "panel.back" });
  const inner = W - 2 * T;
  const pitch = (H - 0.045 - 0.08) / CABINET_ROWS;
  const shelfD = D - 0.03;
  const shelfY = (k: number) => 0.08 + k * pitch;
  for (let k = 0; k < CABINET_ROWS; k++) {
    put(g, G.box(inner, 0.025, shelfD), shell, [0, shelfY(k) + 0.0125, 0.015], { name: "cabinet.shelf" });
    if (k > 0) put(g, G.box(inner - 0.02, 0.008, 0.01), M.glow(C.glowSoft), [0, shelfY(k) - 0.006, D / 2 - 0.03], { name: "glow.shelf" });
  }
  put(g, G.box(inner - 0.02, 0.008, 0.01), M.glow(C.glowSoft), [0, H - 0.05, D / 2 - 0.03], { name: "glow.shelf" });
  const colW = inner / CABINET_COLS;
  const dividers: Xf[] = [];
  for (let c = 1; c < CABINET_COLS; c++) dividers.push({ p: [-inner / 2 + c * colW, 0.08 + (H - 0.125) / 2, 0.015], s: [0.018, H - 0.125, shelfD] });
  inst(g, G.box(1, 1, 1), shell, dividers, "cabinet.divider");
  const orbs: Xf[][] = TONES.map(() => []);
  const cradles: Xf[] = [];
  const tags: Xf[] = [];
  for (let r = 0; r < CABINET_ROWS; r++)
    for (let c = 0; c < CABINET_COLS; c++) {
      const x = -inner / 2 + (c + 0.5) * colW;
      const y = shelfY(r) + 0.025;
      const oz = (s.glass ? -1 : 1) * (D / 2 - 0.135);
      if ((r * 5 + c * 3) % 11 !== 4) orbs[(r * 2 + c) % TONES.length].push({ p: [x, y + 0.014 + ORB_RADIUS * 0.94, oz] });
      cradles.push({ p: [x, y + 0.009, oz], r: [Math.PI / 2, 0, 0] });
      tags.push({ p: [x, y - 0.012, D / 2 - 0.004], s: [0.07, 0.014, 0.004] });
    }
  TONES.forEach((_, k) => inst(g, G.sphere(ORB_RADIUS, 18, 12), P.tone(k), orbs[k], "cabinet.orb"));
  inst(g, G.torus(0.065, 0.011, 20), M.chrome(), cradles, "cabinet.cradle");
  inst(g, G.box(1, 1, 1), P.paper(), tags, "cabinet.tag");
  const disp = group(g, [0, H, 0.02], 0, "cabinet.counter");
  put(disp, G.rbox(0.46, 0.16, 0.1, 0.03), shell, [0, 0.08, 0], { name: "counter.housing" });
  put(disp, G.plane(0.4, 0.11), P.screen(), [0, 0.08, 0.051], { name: "screen.counter" });
  digits(disp, "1284", [0, 0.08, 0.054], 0.05, 0.075, M.glow());
  return g;
}

function orbBench(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "orb_bench";
  const W = s.w;
  const D = s.d;
  const shell = M.shell();
  const shade = M.shade();
  const bodyH = BENCH_HEIGHT - 0.05;
  put(g, G.box(W - 0.08, 0.07, D - 0.1), M.trim(), [0, 0.035, -0.03], { name: "bench.plinth" });
  put(g, G.rbox(W - 0.02, bodyH - 0.07, D - 0.04, 0.02), shell, [0, 0.07 + (bodyH - 0.07) / 2, -0.02], { name: "bench.body" });
  put(g, G.rbox(W, 0.05, D, 0.02), M.panel(), [0, BENCH_HEIGHT - 0.025, 0], { name: "bench.top" });
  const front = D / 2 - 0.04;
  const dw = (W - 0.1) / 3;
  for (let k = 0; k < 3; k++) {
    const x = -W / 2 + 0.05 + dw * (k + 0.5);
    put(g, G.rbox(dw - 0.02, 0.17, 0.016, 0.01), shade, [x, bodyH - 0.11, front + 0.008], { name: "bench.drawer" });
    put(g, G.box(0.12, 0.012, 0.012), M.chrome(), [x, bodyH - 0.08, front + 0.022], { name: "bench.pull" });
  }
  for (const sx of [-1, 1]) {
    const x = sx * (W / 4 - 0.01);
    put(g, G.rbox(W / 2 - 0.07, 0.5, 0.016, 0.01), shade, [x, 0.36, front + 0.008], { name: "bench.door" });
    put(g, G.box(0.012, 0.14, 0.012), M.chrome(), [x - sx * (W / 4 - 0.08), 0.44, front + 0.022], { name: "bench.pull" });
  }
  put(g, G.box(W - 0.06, 0.006, 0.006), M.glow(), [0, BENCH_HEIGHT - 0.056, D / 2 - 0.035], { name: "glow.edge" });
  put(g, G.rbox(W - 0.04, 0.3, 0.03, 0.012), shell, [0, BENCH_HEIGHT + 0.15, -D / 2 + 0.017], { name: "bench.splash" });
  put(g, G.box(W - 0.12, 0.006, 0.006), M.glow(C.glowSoft), [0, BENCH_HEIGHT + 0.27, -D / 2 + 0.035], { name: "glow.splash" });
  put(g, G.cyl(0.008, 0.008, W - 0.3, 10), M.chrome(), [0.1, BENCH_HEIGHT + 0.2, -D / 2 + 0.05], { rot: [0, 0, Math.PI / 2], name: "bench.rail" });
  for (const [x, len] of [[0.25, 0.12], [0.38, 0.16], [0.5, 0.1]] as const) {
    put(g, G.cyl(0.006, 0.006, len, 8), M.dark(), [x, BENCH_HEIGHT + 0.2 - len / 2, -D / 2 + 0.058], { name: "bench.tool" });
  }
  const top = BENCH_HEIGHT;
  const bx = -W / 2 + 0.3;
  put(
    g,
    G.lathe("basin", [
      [0, 0],
      [0.17, 0],
      [0.205, 0.02],
      [0.205, 0.11],
      [0.19, 0.12],
      [0.175, 0.04],
      [0, 0.04],
    ]),
    shell,
    [bx, top, 0.02],
    { name: "bench.basin" },
  );
  put(g, G.cyl(0.176, 0.176, 0.01, 32), M.glow(), [bx, top + 0.085, 0.02], { name: "glow.liquid" });
  put(g, G.torus(0.198, 0.008, 32), M.chrome(), [bx, top + 0.118, 0.02], { rot: [Math.PI / 2, 0, 0], name: "bench.rim" });
  const px = 0.08;
  put(g, G.cyl(0.13, 0.135, 0.025, 32), M.panel(), [px, top + 0.0125, 0.03], { name: "bench.pad" });
  put(g, G.torus(0.11, 0.006, 32), M.glow(C.coral), [px, top + 0.026, 0.03], { rot: [Math.PI / 2, 0, 0], name: "glow.warm" });
  put(g, G.torus(0.05, 0.008, 20), M.chrome(), [px, top + 0.04, 0.03], { rot: [Math.PI / 2, 0, 0], name: "bench.cradle" });
  put(g, G.sphere(0.075, 20, 14), P.tone(1), [px, top + 0.11, 0.03], { name: "bench.orb" });
  const cx = W / 2 - 0.2;
  put(g, G.rbox(0.2, 0.07, 0.14, 0.02), M.shade(), [cx, top + 0.035, -0.02], { name: "bench.caddy" });
  put(g, G.torus(0.035, 0.007, 16), M.chrome(), [cx - 0.04, top + 0.075, -0.02], { rot: [Math.PI / 2, 0, 0], name: "bench.cradle" });
  put(g, G.sphere(0.045, 16, 12), P.tone(0), [cx - 0.04, top + 0.115, -0.02], { name: "bench.orb" });
  put(g, G.cyl(0.006, 0.006, 0.14, 8), M.dark(), [cx + 0.05, top + 0.12, -0.04], { name: "bench.tool" });
  put(g, G.cyl(0.006, 0.006, 0.11, 8), M.steel(), [cx + 0.07, top + 0.1, -0.0], { name: "bench.tool" });
  return g;
}

function faceRing(): THREE.BufferGeometry {
  return shared("library.facering", () => {
    const parts: THREE.BufferGeometry[] = [];
    const n = 7;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const p = new THREE.PlaneGeometry(0.1, 0.13);
      p.rotateY(a);
      p.translate(Math.sin(a) * 0.3, 0, Math.cos(a) * 0.3);
      parts.push(p);
    }
    return mergeGeometries(parts, false)!;
  });
}

function hologram(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "hologram";
  const R = Math.min(s.w, s.d) / 2;
  const shell = M.shell();
  put(g, G.cyl(R, R, 0.05, 32), M.trim(), [0, 0.025, 0], { name: "holo.plinth" });
  put(g, G.torus(R - 0.02, 0.005, 32), M.glow(), [0, 0.052, 0], { rot: [Math.PI / 2, 0, 0], name: "glow.base" });
  put(
    g,
    G.lathe("pedestal", [
      [0, 0.05],
      [0.35, 0.05],
      [0.35, 0.11],
      [0.28, 0.3],
      [0.26, 0.52],
      [0.32, 0.64],
      [0.345, PEDESTAL_HEIGHT],
      [0, PEDESTAL_HEIGHT],
    ], 32),
    shell,
    [0, 0, 0],
    { name: "holo.pedestal" },
  );
  put(g, G.torus(0.268, 0.006, 32), M.glow(), [0, 0.42, 0], { rot: [Math.PI / 2, 0, 0], name: "glow.waist" });
  put(g, G.cyl(0.25, 0.25, 0.02, 32), M.ink(), [0, PEDESTAL_HEIGHT + 0.01, 0], { name: "holo.lens" });
  put(g, G.torus(0.285, 0.012, 32), M.chrome(), [0, PEDESTAL_HEIGHT + 0.006, 0], { rot: [Math.PI / 2, 0, 0], name: "holo.ring" });
  put(g, G.circle(0.2, 32), M.glow(), [0, PEDESTAL_HEIGHT + 0.021, 0], { rot: [-Math.PI / 2, 0, 0], name: "glow.emitter" });
  const pad = group(g, [0, PEDESTAL_HEIGHT - 0.02, 0.3], 0, "holo.palm");
  pad.rotation.x = 0.35;
  put(pad, G.rbox(0.2, 0.025, 0.13, 0.03), shell, [0, 0, 0], { name: "holo.pad" });
  put(pad, G.circle(0.045, 24), M.glow(), [0, 0.0135, 0.005], { rot: [-Math.PI / 2, 0, 0], name: "glow.palm" });
  for (const [x, z] of [[-0.03, -0.05], [-0.01, -0.058], [0.012, -0.056], [0.032, -0.046]] as const)
    put(pad, G.box(0.012, 0.003, 0.03), M.glow(), [x, 0.0135, z + 0.04], { name: "glow.finger" });
  const holo = P.holo();
  const beam = P.beam();
  put(g, G.cyl(0.25, 0.2, 0.92, 32, true), beam, [0, PEDESTAL_HEIGHT + 0.48, 0], { name: "fx.beam" });
  put(g, G.cyl(0.15, 0.1, 0.24, 24), holo, [0, 1.06, 0], { name: "fx.torso" });
  put(g, G.capsule(0.07, 0.2), holo, [0, 1.2, 0], { rot: [0, 0, Math.PI / 2], name: "fx.shoulders" });
  put(g, G.cyl(0.035, 0.04, 0.08, 16), holo, [0, 1.29, 0], { name: "fx.neck" });
  put(g, G.sphere(0.095, 20, 14), holo, [0, 1.41, 0], { name: "fx.head" });
  for (const y of [0.98, 1.55]) put(g, G.torus(0.2, 0.004, 32), M.glow(), [0, y, 0], { rot: [Math.PI / 2, 0, 0], name: "glow.scan" });
  const ring = put(g, faceRing(), holo, [0, 1.3, 0], { name: "fx.faces" });
  ring.userData.spin = 0.5;
  return g;
}

function lightTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "light_table";
  const W = s.w;
  const D = s.d;
  const H = LIGHT_TABLE_HEIGHT;
  const shell = M.shell();
  const shade = M.shade();
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) put(g, G.rbox(0.05, H - 0.06, 0.05, 0.012), shade, [sx * (W / 2 - 0.045), (H - 0.06) / 2, sz * (D / 2 - 0.045)], { name: "table.leg" });
  put(g, G.rbox(W, 0.07, D, 0.03), shell, [0, H - 0.035, 0], { name: "table.frame" });
  put(g, G.box(W - 0.14, 0.012, D - 0.14), P.lightbox(), [0, H + 0.001, 0], { name: "table.lightbox" });
  put(g, G.box(W - 0.06, 0.006, 0.006), M.glow(), [0, H - 0.045, D / 2 + 0.0], { name: "glow.edge" });
  put(g, G.box(W - 0.12, 0.022, D - 0.12), shade, [0, 0.22, 0], { name: "table.shelf" });
  const boxMat = M.shade();
  for (const [x, h, w2] of [[-0.45, 0.12, 0.34], [-0.45, 0.09, 0.3], [0.2, 0.14, 0.36]] as const) {
    const y = x === -0.45 && h === 0.09 ? 0.23 + 0.12 : 0.231;
    put(g, G.rbox(w2, h, 0.26, 0.01), boxMat, [x, y + h / 2, -0.05], { name: "table.box" });
  }
  const top = H + 0.008;
  const frameMat = P.paper();
  const photos: [number, number, number][] = [
    [-0.6, -0.17, 0],
    [-0.4, -0.17, 1],
    [-0.2, -0.17, 2],
    [-0.6, 0.02, 3],
    [-0.4, 0.02, 4],
    [-0.2, 0.02, 5],
  ];
  for (const [x, z, k] of photos) {
    put(g, G.box(0.16, 0.003, 0.125), frameMat, [x, top + 0.0015, z], { name: "table.photo" });
    put(g, G.plane(0.136, 0.1), P.tone(k), [x, top + 0.0035, z - 0.004], { rot: [-Math.PI / 2, 0, 0], name: "table.image" });
    put(g, G.circle(0.016, 16), M.white(), [x + 0.035, top + 0.004, z - 0.03], { rot: [-Math.PI / 2, 0, 0], name: "table.sun" });
  }
  put(g, G.box(0.86, 0.002, 0.075), M.ink(), [0.2, top + 0.001, 0.25], { name: "table.film" });
  const frames: Xf[] = [];
  for (let k = 0; k < 8; k++) frames.push({ p: [0.2 - 0.375 + k * 0.107, top + 0.0025, 0.25], s: [0.085, 0.001, 0.05] });
  inst(g, G.box(1, 1, 1), M.glow(C.warm), frames, "glow.frames");
  const mag = group(g, [LIGHT_TABLE.lens[0], top, LIGHT_TABLE.lens[1]], -Math.PI / 2, "table.magnifier");
  put(mag, G.torus(0.065, 0.01, 28), M.dark(), [0, 0.011, 0], { rot: [Math.PI / 2, 0, 0], name: "magnifier.rim" });
  put(mag, G.cyl(0.058, 0.058, 0.006, 28), M.glass(), [0, 0.011, 0], { name: "magnifier.lens" });
  put(mag, G.cyl(0.012, 0.012, 0.15, 12), M.dark(), [0.14, 0.011, 0], { rot: [0, 0, Math.PI / 2], name: "magnifier.handle" });
  return g;
}

export const MAIL = { plateX: 0.24, plateLift: 0.13, dialY: 0.43, dialZ: 0.04, slotX: 0.22, slotZ: 0.08, slotPitch: 0.1, slotRow: 0.12, holeY: 0.111, tubeX: -0.24, tubeZ: 0.05, chamberLift: 0.04, chamberH: 0.3, capsuleY: 0.16, pipeR: 0.075 };

export const READER = { shift: 0.08, crankX: 0.24, crankArm: 0.11, crankY: 0.16, gateZ: -0.03, lensY: 0.37, lensZ: -0.07, headY: 0.62, headZ: -0.17, headTilt: -0.12, reelX: 0.24 };

export const EDIT = { deckX: 0.05, deckZ: 0.08, jogX: 0.2, jogZ: -0.02, jogY: 0.087, keyX: 0.06, keyStep: 0.035, keyY: 0.054, keyZ: 0.08, phonesX: -0.4, phonesZ: 0.12, phonesY: 0.24, monitorX: 0.31, monitorY: 0.4, monitorZ: -0.235 };

function mailTube(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "mail_tube";
  const W = s.w;
  const D = s.d;
  const shell = M.shell();
  const shade = M.shade();
  const chrome = M.trim();
  const glass = M.glass();
  const H = TUBE_CABINET;
  const front = D / 2 - 0.03;
  put(g, G.box(W - 0.06, 0.07, D - 0.1), M.trim(), [0, 0.035, -0.03], { name: "tube.plinth" });
  put(g, G.rbox(W, H - 0.07, D - 0.03, 0.025), shell, [0, 0.07 + (H - 0.07) / 2, -0.015], { name: "tube.cabinet" });
  put(g, G.rbox(W, 0.04, D - 0.01, 0.015), M.panel(), [0, H + 0.02, -0.005], { name: "tube.top" });
  put(g, G.rbox(0.44, 0.62, 0.016, 0.012), shade, [-0.24, 0.47, front + 0.008], { name: "tube.door" });
  put(g, G.box(0.012, 0.16, 0.012), chrome, [-0.06, 0.55, front + 0.022], { name: "tube.pull" });
  const plate = group(g, [MAIL.plateX, MAIL.plateLift, front], 0, "tube.controls");
  put(plate, G.rbox(0.4, 0.62, 0.016, 0.012), M.panel(), [0, 0.47, 0.008], { name: "tube.plate" });
  put(plate, G.plane(0.3, 0.09), P.screen(), [0, 0.68, 0.0175], { name: "screen.mail" });
  for (const [x, w] of [[-0.08, 0.1], [0.04, 0.08], [-0.05, 0.14]] as const) put(plate, G.box(w, 0.008, 0.002), M.glow(), [x, 0.68 + (w === 0.14 ? -0.022 : w === 0.08 ? 0.0 : 0.022), 0.019], { name: "glow.text" });
  put(plate, G.cyl(0.085, 0.085, 0.02, 32), M.trim(), [0, 0.43, 0.026], { rot: [Math.PI / 2, 0, 0], name: "tube.dialbase" });
  put(plate, G.cyl(0.06, 0.065, 0.035, 32), shell, [0, 0.43, 0.04], { rot: [Math.PI / 2, 0, 0], name: "tube.dial" });
  put(plate, G.box(0.01, 0.05, 0.006), M.dark(), [0, 0.455, 0.06], { name: "tube.pointer" });
  put(plate, G.torus(0.078, 0.004, 32), M.glow(), [0, 0.43, 0.038], { name: "glow.dial" });
  const tickList: Xf[] = [];
  for (let k = 0; k < 10; k++) {
    const a = -Math.PI * 0.75 + (k / 9) * Math.PI * 1.5;
    tickList.push({ p: [Math.sin(a) * 0.1, 0.43 + Math.cos(a) * 0.1, 0.018], r: [0, 0, -a], s: [0.006, 0.018, 0.003] });
  }
  inst(plate, G.box(1, 1, 1), M.dark(), tickList, "tube.ticks");
  const sx = MAIL.slotX;
  put(g, G.rbox(0.42, 0.07, 0.3, 0.02), shade, [sx, H + 0.04 + 0.035, MAIL.slotZ], { name: "tube.slots" });
  const holes: Xf[] = [];
  const caps: Xf[] = [];
  for (let r = 0; r < 2; r++)
    for (let c = 0; c < 4; c++) {
      const x = sx - 0.15 + c * MAIL.slotPitch;
      const z = MAIL.slotZ - MAIL.slotRow / 2 + r * MAIL.slotRow;
      holes.push({ p: [x, H + 0.111, z], r: [-Math.PI / 2, 0, 0] });
      if ((r * 4 + c) % 3 !== 2) caps.push({ p: [x, H + 0.111 + 0.05, z] });
    }
  inst(g, G.circle(0.032, 20), M.ink(), holes, "tube.hole");
  inst(g, G.capsule(0.028, 0.06), M.glow(C.lime), caps, "tube.capsule");
  const tx = MAIL.tubeX;
  const tz = MAIL.tubeZ;
  const chamberY = H + 0.04;
  put(g, G.cyl(0.14, 0.15, 0.04, 32), chrome, [tx, chamberY + 0.02, tz], { name: "tube.collar" });
  put(g, G.cyl(0.125, 0.125, 0.3, 32), glass, [tx, chamberY + 0.19, tz], { name: "tube.chamber" });
  put(g, G.torus(0.128, 0.012, 32), chrome, [tx, chamberY + 0.34, tz], { rot: [Math.PI / 2, 0, 0], name: "tube.ring" });
  put(g, G.cyl(0.03, 0.03, 0.03, 16), shell, [tx, chamberY + 0.055, tz], { name: "tube.cup" });
  put(g, G.capsule(0.048, 0.12), M.glow(C.lime), [tx, chamberY + 0.16, tz], { name: "tube.capsule" });
  put(g, G.torus(0.05, 0.006, 20), M.steel(), [tx, chamberY + 0.16, tz], { rot: [Math.PI / 2, 0, 0], name: "tube.band" });
  const pipeBottom = chamberY + 0.34;
  const pipeTop = TUBE_TOP - 0.12;
  put(g, G.cyl(0.075, 0.075, pipeTop - pipeBottom, 28), M.glass(), [tx, (pipeTop + pipeBottom) / 2, tz], { name: "tube.pipe" });
  for (const y of [pipeBottom + 0.02, 1.75, pipeTop - 0.02]) put(g, G.cyl(0.085, 0.085, 0.04, 28), chrome, [tx, y, tz], { name: "tube.joint" });
  put(g, G.capsule(0.05, 0.1), P.tone(2), [tx, 1.98, tz], { name: "tube.capsule" });
  const colZ = -D / 2 + 0.06;
  put(g, G.rbox(0.16, TUBE_TOP - 0.1 - (H + 0.04), 0.1, 0.03), shell, [tx, (H + 0.04 + TUBE_TOP - 0.1) / 2, colZ], { name: "tube.column" });
  for (const y of [1.45, 2.05]) put(g, G.box(0.05, 0.04, tz - colZ), shade, [tx, y, (colZ + tz) / 2], { name: "tube.bracket" });
  put(g, G.rbox(0.34, 0.16, 0.4, 0.05), shell, [tx, TUBE_TOP - 0.08, -0.08], { name: "tube.head" });
  put(g, G.box(0.344, 0.012, 0.404), M.glow(), [tx, TUBE_TOP - 0.12, -0.08], { name: "glow.head" });
  put(g, G.box(0.012, 0.32, 0.012), M.glow(), [tx, 1.7, colZ + 0.051], { name: "glow.column" });
  return g;
}

function magnetBoard(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "magnet_board";
  const W = s.w;
  const D = s.d;
  const postX = W / 2 - 0.05;
  for (const sx of [-1, 1]) {
    put(g, G.rbox(0.06, 0.035, D, 0.015), M.shade(), [sx * postX, 0.0175, 0], { name: "board.foot" });
    put(g, G.cyl(0.018, 0.018, BOARD_TOP + 0.04, 14), M.steel(), [sx * postX, (BOARD_TOP + 0.04) / 2, -0.04], { name: "board.post" });
    put(g, G.sphere(0.024, 14, 10), M.shade(), [sx * postX, BOARD_TOP + 0.045, -0.04], { name: "board.cap" });
  }
  const bh = BOARD_TOP - BOARD_BOTTOM;
  put(g, G.rbox(W - 0.06, bh + 0.04, 0.034, 0.02), s.glass ? glassPanel() : M.trim(), [0, BOARD_BOTTOM + bh / 2, 0], { name: "panel.frame" });
  put(g, G.box(W - 0.12, bh - 0.02, 0.003), s.glass ? P.boardGlass() : M.white(), [0, BOARD_BOTTOM + bh / 2, 0.0175], { name: "face.surface" });
  const cards: [number, number, number, number][] = [
    [-0.72, 1.55, 0, 1],
    [-0.42, 1.58, 1, 1],
    [-0.12, 1.53, 2, 1],
    [-0.7, 1.18, 3, 1],
    [-0.4, 1.2, 4, 1],
    [-0.1, 1.16, 5, 1],
    [0.36, 1.45, 1, 3],
    [0.68, 1.5, 3, 1],
    [0.66, 1.14, 0, 1],
  ];
  const magnets: Xf[] = [];
  cards.forEach(([x, y, k, n]) => {
    for (let j = 0; j < n; j++) {
      const ox = x + j * 0.03;
      const oy = y - j * 0.035;
      const z = 0.019 + j * 0.0025;
      put(g, G.box(0.24, 0.18, 0.002), P.paper(), [ox, oy, z + 0.001], { name: "face.card" });
      put(g, G.box(0.21, 0.13, 0.002), P.tone(k + j), [ox, oy + 0.012, z + 0.0016], { name: "face.image" });
      put(g, G.cyl(0.02, 0.02, 0.002, 16), M.white(), [ox + 0.06, oy + 0.04, z + 0.0028], { rot: [Math.PI / 2, 0, 0], name: "face.sun" });
      if (j === n - 1) magnets.push({ p: [ox, oy + 0.085, z + 0.006], r: [Math.PI / 2, 0, 0] });
    }
  });
  inst(g, G.cyl(0.014, 0.014, 0.012, 16), P.red(), magnets.filter((_, i) => i % 2 === 0), "board.magnet");
  inst(g, G.cyl(0.014, 0.014, 0.012, 16), P.tone(0), magnets.filter((_, i) => i % 2 === 1), "board.magnet");
  put(g, G.rbox(W - 0.4, 0.025, 0.06, 0.008), M.shade(), [0, BOARD_BOTTOM - 0.005, 0.045], { name: "board.tray" });
  for (const [x, c] of [[-0.3, P.red()], [-0.22, M.ink()], [-0.14, P.tone(0)]] as const)
    put(g, G.capsule(0.009, 0.1), c, [x, BOARD_BOTTOM + 0.017, 0.045], { rot: [0, 0, Math.PI / 2], name: "board.marker" });
  return g;
}

function microfilm(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "microfilm";
  const W = s.w;
  const D = s.d;
  const top = desk(g, W, D);
  const shell = M.shell();
  const shade = M.shade();
  const R = READER.shift;
  put(g, G.rbox(0.6, 0.12, 0.4, 0.03), shell, [0, top + 0.06, -0.12 + R], { name: "reader.base" });
  put(g, G.box(0.36, 0.012, 0.16), P.lightbox(), [0, top + 0.126, READER.gateZ + R], { name: "reader.gate" });
  for (const sx of [-1, 1]) {
    put(g, G.cyl(0.075, 0.075, 0.03, 32), M.ink(), [sx * READER.reelX, top + 0.135, READER.gateZ + R], { name: "reader.reel" });
    put(g, G.cyl(0.07, 0.07, 0.031, 32), M.dark(), [sx * READER.reelX, top + 0.136, READER.gateZ + R], { name: "reader.film" });
    put(g, G.cyl(0.018, 0.018, 0.04, 16), M.chrome(), [sx * READER.reelX, top + 0.14, READER.gateZ + R], { name: "reader.hub" });
  }
  put(g, G.box(0.17, 0.003, 0.05), M.dark(), [0, top + 0.133, READER.gateZ + R], { name: "reader.strip" });
  const crank = group(g, [READER.crankX, top + READER.crankY, READER.gateZ + R], 0, "reader.crank");
  put(crank, G.box(READER.crankArm, 0.012, 0.018), M.chrome(), [READER.crankArm / 2, 0, 0], { name: "crank.arm" });
  put(crank, G.cyl(0.014, 0.014, 0.05, 12), M.dark(), [READER.crankArm - 0.005, 0.025, 0], { name: "crank.knob" });
  put(g, G.rbox(0.14, 0.34, 0.1, 0.03), shell, [0, top + 0.12 + 0.17, -0.27 + R], { name: "reader.neck" });
  const head = group(g, [0, top + READER.headY, READER.headZ + R], 0, "reader.head");
  head.rotation.x = READER.headTilt;
  put(head, G.rbox(0.6, 0.44, 0.24, 0.05), s.glass ? glassPanel() : shell, [0, 0, 0], { name: "panel.hood" });
  put(head, G.box(0.5, 0.34, 0.004), s.glass ? P.readerGlass() : P.reader(), [0, 0.01, 0.12], { name: "screen.reader" });
  const lines: Xf[] = [];
  for (let k = 0; k < 7; k++) lines.push({ p: [-0.02 + (k % 3) * 0.015, 0.12 - k * 0.04, 0.123], s: [k === 0 ? 0.3 : 0.38 - (k % 3) * 0.05, 0.008, 0.002] });
  inst(head, G.box(1, 1, 1), M.dark(), lines, "glow.lines");
  put(head, G.box(0.5, 0.01, 0.004), M.glow(C.warm), [0, -0.05, 0.124], { name: "glow.cursor" });
  put(g, G.cyl(0.045, 0.05, 0.12, 20), M.dark(), [0, top + READER.lensY, READER.lensZ + R], { name: "reader.lens" });
  for (let k = 0; k < 3; k++) put(g, G.rbox(0.18, 0.04, 0.18, 0.012), k % 2 ? M.trim() : M.shade(), [-W / 2 + 0.2, top + 0.02 + k * 0.042, -0.15], { name: "reader.filmbox" });
  put(g, G.box(0.006, 0.006, 0.12), shade, [W / 2 - 0.2, top + 0.003, 0.1], { name: "reader.pencil" });
  return g;
}

function editingDesk(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "editing_desk";
  const W = s.w;
  const D = s.d;
  const top = desk(g, W, D);
  const shell = M.shell();
  const housing = s.glass ? glassPanel() : M.dark();
  for (const sx of [-1, 1]) {
    put(g, G.rbox(0.22, 0.015, 0.15, 0.02), shell, [sx * 0.31, top + 0.0075, -0.27], { name: "monitor.base" });
    put(g, G.cyl(0.016, 0.016, 0.39, 14), M.steel(), [sx * 0.31, top + 0.2, -0.275], { name: "monitor.pole" });
    put(g, G.box(0.08, 0.06, 0.03), M.steel(), [sx * 0.31, top + 0.4, -0.262], { name: "monitor.mount" });
  }
  const screenMat = s.glass ? P.screenGlass() : P.screen();
  for (const sx of [-1, 1]) {
    const m = group(g, [sx * 0.31, top + 0.4, -0.235], 0, "monitor");
    put(m, G.rbox(0.6, 0.36, 0.03, 0.015), housing, [0, 0, 0], { name: "panel.monitor" });
    put(m, G.box(0.56, 0.32, 0.004), screenMat, [0, 0, 0.017], { name: "screen.video" });
    if (sx < 0) {
      put(m, G.box(0.52, 0.14, 0.002), M.glow(C.sky), [0, 0.07, 0.02], { name: "glow.sky" });
      put(m, G.box(0.52, 0.12, 0.002), M.glow(C.lime), [0, -0.07, 0.02], { name: "glow.ground" });
      put(m, G.cyl(0.035, 0.035, 0.002, 20), M.glow(C.warm), [0.15, 0.09, 0.022], { rot: [Math.PI / 2, 0, 0], name: "glow.sun" });
      put(m, G.box(0.52, 0.012, 0.002), M.glow(), [0, -0.145, 0.021], { name: "glow.timeline" });
    } else {
      const tones = [C.glow, C.coral, C.violet, C.lime];
      tones.forEach((t, k) => {
        const bars: Xf[] = [];
        for (let i = 0; i < 22; i++) {
          const h = 0.012 + 0.05 * Math.abs(Math.sin(i * 0.9 + k * 1.7)) * (0.5 + 0.5 * Math.abs(Math.cos(i * 0.37 + k)));
          bars.push({ p: [-0.24 + i * 0.0228, 0.105 - k * 0.07, 0.021], s: [0.012, h, 0.002] });
        }
        inst(m, G.box(1, 1, 1), M.glow(t), bars, "glow.wave");
      });
    }
  }
  const deck = group(g, [0.05, top, 0.08], 0, "editing.console");
  put(deck, G.rbox(0.66, 0.05, 0.24, 0.02), M.panel(), [0, 0.025, 0], { name: "console.body" });
  const faders: Xf[] = [];
  for (let k = 0; k < 6; k++) faders.push({ p: [-0.27 + k * 0.05, 0.058, -0.03 + ((k * 37) % 5) * 0.012], s: [0.022, 0.016, 0.03] });
  inst(deck, G.box(1, 1, 1), M.ink(), faders, "console.fader");
  const slots: Xf[] = [];
  for (let k = 0; k < 6; k++) slots.push({ p: [-0.27 + k * 0.05, 0.0505, 0], s: [0.006, 0.002, 0.16] });
  inst(deck, G.box(1, 1, 1), M.dark(), slots, "console.slot");
  const keys: Xf[] = [];
  for (let k = 0; k < 4; k++) keys.push({ p: [0.06 + k * 0.035, 0.054, 0.08], s: [0.026, 0.01, 0.026] });
  inst(deck, G.box(1, 1, 1), M.glow(C.glowSoft), keys, "glow.keys");
  put(deck, G.cyl(0.075, 0.078, 0.035, 32), M.ink(), [0.2, 0.068, -0.02], { name: "console.jog" });
  put(deck, G.torus(0.078, 0.004, 32), M.glow(), [0.2, 0.087, -0.02], { rot: [Math.PI / 2, 0, 0], name: "glow.jog" });
  put(deck, G.cyl(0.012, 0.012, 0.012, 12), M.chrome(), [0.24, 0.09, -0.04], { name: "console.dimple" });
  const hp = group(g, [EDIT.phonesX, top, EDIT.phonesZ], 0, "editing.headphones");
  put(hp, G.cyl(0.055, 0.06, 0.012, 24), shell, [0, 0.006, 0], { name: "headphones.base" });
  put(hp, G.cyl(0.008, 0.008, 0.26, 10), M.steel(), [0, 0.14, 0], { name: "headphones.pole" });
  put(hp, G.torus(0.08, 0.012, 24, Math.PI), M.ink(), [0, 0.27, 0], { name: "headphones.band" });
  for (const sx of [-1, 1]) put(hp, G.cyl(0.04, 0.04, 0.035, 20), M.cushion(), [sx * 0.085, 0.24, 0], { rot: [0, 0, Math.PI / 2], name: "headphones.cup" });
  for (const sx of [-1, 1]) {
    put(g, G.rbox(0.11, 0.17, 0.12, 0.02), shell, [sx * (W / 2 - 0.12) + (sx < 0 ? 0 : 0), top + 0.085, -0.29], { name: "editing.speaker" });
    put(g, G.cyl(0.03, 0.03, 0.006, 20), M.ink(), [sx * (W / 2 - 0.12), top + 0.07, -0.229], { rot: [Math.PI / 2, 0, 0], name: "speaker.cone" });
  }
  return g;
}

function sortingTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "ayirma";
  const W = s.w;
  const D = s.d;
  const H = SORT_TABLE_HEIGHT;
  const shell = M.shell();
  const shade = M.shade();
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) put(g, G.rbox(0.05, H - 0.04, 0.05, 0.012), shade, [sx * (W / 2 - 0.045), (H - 0.04) / 2, sz * (D / 2 - 0.045)], { name: "sort.leg" });
  put(g, G.rbox(W, 0.045, D, 0.025), shell, [0, H - 0.0225, 0], { name: "sort.top" });
  put(g, G.box(W - 0.1, 0.02, D - 0.1), shade, [0, 0.2, 0], { name: "sort.shelf" });
  for (const z of [-0.6, 0.0, 0.6]) {
    put(g, G.rbox(0.6, 0.18, 0.44, 0.02), M.panel(), [0, 0.21 + 0.09, z], { name: "sort.bin" });
    put(g, G.box(0.004, 0.04, 0.2), P.tone(0), [0.302, 0.33, z], { name: "sort.label" });
  }
  for (const sx of [-1, 1]) put(g, G.box(0.006, 0.006, D - 0.08), M.glow(), [sx * (W / 2 + 0.0), H - 0.03, 0], { name: "glow.edge" });
  const rackW = 0.3;
  const rackL = D - 0.5;
  const rackH = 0.34;
  put(g, G.box(0.02, rackH, rackL), shell, [0, H + rackH / 2, 0], { name: "rack.spine" });
  put(g, G.rbox(rackW, 0.02, rackL + 0.02, 0.008), shell, [0, H + rackH + 0.01, 0], { name: "rack.top" });
  const cells = 6;
  const pitch = rackL / cells;
  const walls: Xf[] = [];
  for (let k = 0; k <= cells; k++) walls.push({ p: [0, H + rackH / 2, -rackL / 2 + k * pitch], s: [rackW, rackH, 0.016] });
  inst(g, G.box(1, 1, 1), shell, walls, "rack.divider");
  put(g, G.box(rackW, 0.016, rackL), shell, [0, H + rackH / 2, 0], { name: "rack.shelf" });
  const letters: Xf[] = [];
  const tinted: Xf[] = [];
  for (let k = 0; k < cells; k++)
    for (const sx of [-1, 1])
      for (const level of [0, 1]) {
        if ((k * 3 + level + (sx > 0 ? 1 : 0)) % 4 === 3) continue;
        const y = H + level * (rackH / 2) + 0.008 + 0.075;
        const list = (k + level + (sx > 0 ? 1 : 0)) % 3 === 0 ? tinted : letters;
        list.push({ p: [sx * 0.075, y, -rackL / 2 + (k + 0.5) * pitch], s: [0.11, 0.15, 0.14] });
      }
  inst(g, G.box(1, 1, 1), P.paper(), letters, "rack.letters");
  inst(g, G.box(1, 1, 1), P.tone(2), tinted, "rack.parcels");
  const stamps: Xf[] = [];
  const loose: [number, number, number][] = [
    [-0.25, -1.03, 0],
    [0.24, -1.0, 1],
    [-0.24, 0.98, 2],
    [0.25, 1.02, 3],
    [0.25, 1.02, 4],
  ];
  const env: Xf[] = [];
  loose.forEach(([x, z, k]) => {
    env.push({ p: [x, H + 0.002 + (k === 4 ? 0.004 : 0), z + (k === 4 ? 0.02 : 0)], s: [0.16, 0.004, 0.11] });
    stamps.push({ p: [x + 0.055, H + 0.0045 + (k === 4 ? 0.004 : 0), z - 0.03 + (k === 4 ? 0.02 : 0)], s: [0.025, 0.002, 0.025] });
  });
  inst(g, G.box(1, 1, 1), P.paper(), env, "sort.envelope");
  inst(g, G.box(1, 1, 1), P.red(), stamps, "sort.stamp");
  for (const sx of [-1, 1]) {
    put(g, G.rbox(0.24, 0.05, 0.32, 0.012), M.shade(), [sx * 0.27, H + 0.025, sx * 0.55], { name: "sort.tray" });
    put(g, G.box(0.18, 0.02, 0.24), P.paper(), [sx * 0.27, H + 0.04, sx * 0.55], { name: "sort.pile" });
  }
  return g;
}

export const ITEMS: Record<string, ModelSpec> = {
  orb_cabinet: { build: orbCabinet, board: true },
  orb_bench: { build: orbBench },
  hologram: { build: hologram },
  light_table: { build: lightTable },
  mail_tube: { build: mailTube },
  magnet_board: { build: magnetBoard, board: true },
  microfilm: { build: microfilm, board: true, extras: deskChair },
  editing_desk: { build: editingDesk, board: true, extras: deskChair },
};

export const DECOR: Record<string, ModelSpec> = {
  ayirma: { build: sortingTable, front: "none" },
};
