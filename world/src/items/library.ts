import * as THREE from "three";
import { DESK_HEIGHT, officeChair, seatExtra, tuckedZ } from "./furniture";
import { C, FLUSH, G, M, group, mat, put, type V3 } from "./kit";
import type { Extra, ModelSpec, Placement, Size } from "./spec";
import { TONES as THEME } from "../scene/theme";
import { GLASS_PANEL, PROJECTION, band, merged, projectionBack } from "./command/parts";
import { OPEN_FRONT } from "./access-rules";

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
  screen: () => mat(C.screen, { rough: 0.25, glow: 0.25, emissive: THEME.library.screenGlow }),
  screenGlass: () => mat(C.screen, { rough: 0.25, opacity: 0.45 }),
  reader: () => mat(THEME.library.reader, { rough: 0.35, glow: 0.55, emissive: THEME.library.readerGlow }),
  readerGlass: () => mat(THEME.library.reader, { rough: 0.35, opacity: 0.5 }),
  lightbox: (): THREE.MeshStandardMaterial => mat(THEME.library.lightbox, { rough: 0.25, glow: 0.85, emissive: THEME.library.lightboxGlow }),
  boardGlass: () => mat(THEME.library.boardGlass, { opacity: 0.35, rough: 0.3 }),
  cradle: () => mat(C.dark, { rough: 0.35, metal: 0.3 }),
  print: (k: number) => mat(THEME.library.prints[k % THEME.library.prints.length], { rough: 0.55 }),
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
  return GLASS_PANEL();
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
  put(g, G.bev(w, DESK_TOP, d), top, [0, DESK_HEIGHT - DESK_TOP / 2, 0], { name: "desk.top" });
  const legH = DESK_HEIGHT - DESK_TOP;
  put(g, G.box(w - 0.06, 0.012, d - 0.06), M.trim(), [0, legH - 0.006 - FLUSH, 0], { name: "desk.reveal" });
  for (const sx of [-1, 1]) {
    put(g, G.bev(0.04, legH, d - 0.04), leg, [sx * (w / 2 - 0.035), legH / 2, 0], { name: "desk.side" });
    put(g, G.bev(0.05, 0.012, d - 0.03, 0.004), M.trim(), [sx * (w / 2 - 0.035), 0.006, 0], { name: "desk.foot" });
    put(g, G.box(0.006, 0.012, d - 0.1), M.glow(), [sx * (w / 2 - 0.012), 0.05, 0], { name: "glow.foot" });
  }
  put(g, G.bev(w - 0.12, 0.3, 0.02), leg, [0, legH - 0.2, -d / 2 + 0.05], { name: "desk.modesty" });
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
  put(g, G.bev(T, H - 0.04, D), shell, [-W / 2 + T / 2, (H - 0.04) / 2, 0], { name: "cabinet.side" });
  put(g, G.bev(T, H - 0.04, D), shell, [W / 2 - T / 2, (H - 0.04) / 2, 0], { name: "cabinet.side" });
  put(g, G.bev(W, 0.045, D), shell, [0, H - 0.0225, 0], { name: "cabinet.top" });
  put(g, G.box(W - 0.01, 0.006, 0.006), M.trim(), [0, H - 0.046, D / 2 - 0.001], { name: "cabinet.seam" });
  put(g, G.bev(W - 2 * T, 0.08, D - 0.06), M.trim(), [0, 0.04, -0.02], { name: "cabinet.plinth" });
  put(g, G.box(W - 2 * T, H - 0.13, 0.02), s.glass ? glassPanel() : shade, [0, 0.08 + (H - 0.13) / 2, -D / 2 + 0.012], { name: "panel.back" });
  const inner = W - 2 * T;
  const pitch = (H - 0.045 - 0.08) / CABINET_ROWS;
  const shelfD = D - 0.03;
  const shelfY = (k: number) => 0.08 + k * pitch;
  for (let k = 0; k < CABINET_ROWS; k++) {
    put(g, G.bev(inner, 0.025, shelfD), shell, [0, shelfY(k) + 0.0125, 0.015], { name: "cabinet.shelf" });
    if (k > 0) put(g, G.box(inner - 0.02, 0.008, 0.01), M.glow(C.glowSoft), [0, shelfY(k) - 0.006, D / 2 - 0.03], { name: "glow.shelf" });
  }
  put(g, G.box(inner - 0.02, 0.008, 0.01), M.glow(C.glowSoft), [0, H - 0.05, D / 2 - 0.03], { name: "glow.shelf" });
  const colW = inner / CABINET_COLS;
  const dividers: Xf[] = [];
  for (let c = 1; c < CABINET_COLS; c++) dividers.push({ p: [-inner / 2 + c * colW, 0.08 + (H - 0.125) / 2, 0.015] });
  inst(g, G.bev(0.018, H - 0.125, shelfD), shell, dividers, "cabinet.divider");
  const orbs: Xf[][] = TONES.map(() => []);
  const cradles: Xf[] = [];
  const tags: Xf[] = [];
  for (let r = 0; r < CABINET_ROWS; r++)
    for (let c = 0; c < CABINET_COLS; c++) {
      const x = -inner / 2 + (c + 0.5) * colW;
      const y = shelfY(r) + 0.025;
      const oz = (s.glass ? -1 : 1) * (D / 2 - 0.135);
      if ((r * 5 + c * 3) % 11 !== 4) orbs[Math.min(TONES.length - 1, Math.floor((c * TONES.length) / CABINET_COLS))].push({ p: [x, y + 0.014 + ORB_RADIUS * 0.94, oz] });
      cradles.push({ p: [x, y + 0.0075, oz] });
      tags.push({ p: [x, y - 0.0125, D / 2 - 0.0035] });
    }
  TONES.forEach((_, k) => inst(g, G.sphere(ORB_RADIUS, 16, 10), P.tone(k), orbs[k], "cabinet.orb"));
  inst(g, G.bev(0.12, 0.015, 0.12, 0.004), P.cradle(), cradles, "cabinet.cradle");
  inst(g, G.bev(0.07, 0.014, 0.006, 0.002), P.paper(), tags, "cabinet.tag");
  const disp = group(g, [0, H, 0.02], 0, "cabinet.counter");
  put(disp, G.bev(0.46, 0.16, 0.1), shell, [0, 0.08, 0], { name: "counter.housing" });
  put(disp, G.box(0.42, 0.13, 0.004), M.ink(), [0, 0.08, 0.0505], { name: "counter.bezel" });
  put(disp, G.plane(0.4, 0.11), P.screen(), [0, 0.08, 0.0531], { name: "screen.counter" });
  digits(disp, "1284", [0, 0.08, 0.0555], 0.05, 0.075, M.glow());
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
  put(g, G.bev(W - 0.08, 0.07, D - 0.1), M.trim(), [0, 0.035, -0.03], { name: "bench.plinth" });
  put(g, G.bev(W - 0.02, bodyH - 0.07, D - 0.04), shell, [0, 0.07 + (bodyH - 0.07) / 2, -0.02], { name: "bench.body" });
  put(g, G.bev(W, 0.05, D), M.panel(), [0, BENCH_HEIGHT - 0.025, 0], { name: "bench.top" });
  const front = D / 2 - 0.04;
  const dw = (W - 0.1) / 3;
  for (let k = 0; k < 3; k++) {
    const x = -W / 2 + 0.05 + dw * (k + 0.5);
    put(g, G.bev(dw - 0.02, 0.17, 0.016), shade, [x, bodyH - 0.11, front + 0.008], { name: "bench.drawer" });
    put(g, G.bev(0.12, 0.012, 0.014, 0.003), M.chrome(), [x, bodyH - 0.08, front + 0.023], { name: "bench.pull" });
  }
  for (const sx of [-1, 1]) {
    const x = sx * (W / 4 - 0.01);
    put(g, G.bev(W / 2 - 0.07, 0.5, 0.016), shade, [x, 0.36, front + 0.008], { name: "bench.door" });
    put(g, G.bev(0.014, 0.14, 0.014, 0.003), M.chrome(), [x - sx * (W / 4 - 0.08), 0.44, front + 0.023], { name: "bench.pull" });
  }
  put(g, G.box(W - 0.06, 0.006, 0.006), M.glow(), [0, BENCH_HEIGHT - 0.056, D / 2 - 0.035], { name: "glow.edge" });
  const sz = -D / 2 + 0.017;
  put(g, G.bev(W - 0.04 - 2 * FLUSH, 0.05, 0.034), shell, [0, BENCH_HEIGHT + 0.025, sz], { name: "bench.splash" });
  put(g, G.box(W - 0.1, 0.24, 0.012), M.glass(), [0, BENCH_HEIGHT + 0.17, sz], { name: "bench.splash.glass" });
  put(g, G.bev(W - 0.04, 0.022, 0.03, 0.006), M.chrome(), [0, BENCH_HEIGHT + 0.3, sz], { name: "bench.splash.cap" });
  for (const sx of [-1, 1]) put(g, G.bev(0.024, 0.27, 0.03, 0.005), M.chrome(), [sx * (W / 2 - 0.032), BENCH_HEIGHT + 0.165, sz], { name: "bench.splash.post" });
  for (const zz of [sz - 0.018, sz + 0.018]) put(g, G.box(W - 0.12, 0.006, 0.004), M.glow(C.glowSoft), [0, BENCH_HEIGHT + 0.05, zz], { name: "glow.splash" });
  put(g, G.bev(W - 0.3, 0.014, 0.014, 0.003), M.chrome(), [0.1, BENCH_HEIGHT + 0.2, -D / 2 + 0.05], { name: "bench.rail" });
  for (const [x, len] of [[0.25, 0.12], [0.38, 0.16], [0.5, 0.1]] as const) {
    put(g, G.bev(0.012, len, 0.008, 0.002), M.dark(), [x, BENCH_HEIGHT + 0.2 - len / 2, -D / 2 + 0.062], { name: "bench.tool" });
  }
  const top = BENCH_HEIGHT;
  const bx = -W / 2 + 0.3;
  const bs = 0.41;
  put(g, G.bev(bs, 0.08, bs), shell, [bx, top + 0.04, 0.02], { name: "bench.basin" });
  for (const sz of [-1, 1]) put(g, G.bev(bs, 0.04, 0.03, 0.006), M.trim(), [bx, top + 0.1, 0.02 + sz * (bs / 2 - 0.015)], { name: "bench.rim" });
  for (const sx of [-1, 1]) put(g, G.bev(0.03, 0.04, bs - 0.06, 0.006), M.trim(), [bx + sx * (bs / 2 - 0.015), top + 0.1, 0.02], { name: "bench.rim" });
  put(g, G.box(bs - 0.062, 0.01, bs - 0.062), M.glow(), [bx, top + 0.085, 0.02], { name: "glow.liquid" });
  const px = 0.08;
  put(g, G.bev(0.25, 0.025, 0.25), M.panel(), [px, top + 0.0125, 0.03], { name: "bench.pad" });
  put(g, G.torus(0.1, 0.005, 32), M.glow(C.rose), [px, top + 0.026, 0.03], { rot: [Math.PI / 2, 0, 0], name: "glow.warm" });
  put(g, G.torus(0.05, 0.008, 20), M.chrome(), [px, top + 0.04, 0.03], { rot: [Math.PI / 2, 0, 0], name: "bench.cradle" });
  put(g, G.sphere(0.075, 20, 14), P.tone(1), [px, top + 0.11, 0.03], { name: "bench.orb" });
  const cx = W / 2 - 0.2;
  put(g, G.bev(0.2, 0.07, 0.14), M.shade(), [cx, top + 0.035, -0.02], { name: "bench.caddy" });
  put(g, G.bev(0.07, 0.01, 0.07, 0.003), P.cradle(), [cx - 0.04, top + 0.075, -0.02], { name: "bench.cradle" });
  put(g, G.sphere(0.045, 16, 12), P.tone(0), [cx - 0.04, top + 0.125, -0.02], { name: "bench.orb" });
  put(g, G.bev(0.012, 0.14, 0.012, 0.003), M.dark(), [cx + 0.05, top + 0.12, -0.04], { name: "bench.tool" });
  put(g, G.bev(0.01, 0.11, 0.01, 0.003), M.steel(), [cx + 0.07, top + 0.1, -0.0], { name: "bench.tool" });
  return g;
}

export const HOLOGRAM = { lens: PEDESTAL_HEIGHT + 0.022, column: { r: 0.235, from: 0.9, to: 1.62, opacity: PROJECTION.opacity }, slice: 0.016, faces: { y: 1.3, r: 0.3, n: 7, w: 0.1, h: 0.13, spin: 0.5 } };

type Vox = [number, number, number, number, number, number];

function voxels(key: string, list: Vox[]): THREE.BufferGeometry {
  return merged(`holo.${key}`, () => list.map(([x, y, z, w, h, d]) => G.bev(w, h, d, 0.003).clone().translate(x, y + h / 2, z)));
}

function stack(y0: number, rows: [number, number][], z = 0): Vox[] {
  return rows.map(([w, d], i) => [0, y0 + i * 0.03, z, w, HOLOGRAM.slice, d]);
}

const BUST: Record<"torso" | "shoulders" | "neck" | "head", { y: number; vox: Vox[] }> = {
  torso: {
    y: 1.06,
    vox: [
      ...stack(-0.12, [[0.15, 0.1], [0.17, 0.105], [0.19, 0.11], [0.21, 0.115], [0.22, 0.12], [0.24, 0.125], [0.25, 0.13], [0.26, 0.13]]),
      [0, -0.03, 0.066, 0.05, HOLOGRAM.slice, 0.016],
      [0, 0.0, 0.068, 0.07, HOLOGRAM.slice, 0.02],
    ],
  },
  shoulders: {
    y: 1.2,
    vox: [...stack(-0.02, [[0.33, 0.14], [0.29, 0.12]]), ...[-1, 1].map((sx): Vox => [sx * 0.15, -0.05, 0, 0.05, HOLOGRAM.slice, 0.12])],
  },
  neck: { y: 1.27, vox: stack(-0.03, [[0.08, 0.08], [0.07, 0.07]]) },
  head: {
    y: 1.4,
    vox: [
      ...stack(-0.1, [[0.12, 0.13], [0.15, 0.15], [0.165, 0.16], [0.165, 0.16], [0.155, 0.15], [0.12, 0.12]], 0.004),
      [0, -0.04, 0.088, 0.03, HOLOGRAM.slice, 0.02],
      ...[-1, 1].flatMap((sx): Vox[] => [[sx * 0.09, -0.04, 0, 0.02, HOLOGRAM.slice, 0.04], [sx * 0.09, -0.01, 0, 0.02, HOLOGRAM.slice, 0.04]]),
    ],
  },
};

function faceCards(): { cards: THREE.BufferGeometry; frames: THREE.BufferGeometry; pick: THREE.BufferGeometry; avatars: THREE.BufferGeometry; sweep: THREE.BufferGeometry } {
  const F = HOLOGRAM.faces;
  const PICK = 3;
  const at = (k: number, g: THREE.BufferGeometry, x: number, y: number, out = 0) => {
    const a = (k / F.n) * Math.PI * 2;
    return g.clone().translate(x, y, out).rotateY(a).translate(Math.sin(a) * F.r, 0, Math.cos(a) * F.r);
  };
  const bars = (k: number) => {
    const t = 0.008;
    return [
      at(k, G.bev(F.w, t, t), 0, F.h / 2 - t / 2, 0.004),
      at(k, G.bev(F.w, t, t), 0, -F.h / 2 + t / 2, 0.004),
      at(k, G.bev(t, F.h, t), F.w / 2 - t / 2, 0, 0.004),
      at(k, G.bev(t, F.h, t), -F.w / 2 + t / 2, 0, 0.004),
    ];
  };
  const ks = Array.from({ length: F.n }, (_, k) => k);
  return {
    cards: merged("holo.cards", () => ks.map((k) => at(k, G.bev(F.w - 0.004, F.h - 0.004, 0.006), 0, 0))),
    frames: merged("holo.frames", () => ks.filter((k) => k !== PICK).flatMap(bars)),
    pick: merged("holo.pick", () => bars(PICK)),
    avatars: merged("holo.avatars", () => ks.flatMap((k) => [at(k, G.bev(0.034, 0.034, 0.006), 0, 0.022, 0.006), at(k, G.bev(0.064, 0.026, 0.006), 0, -0.024, 0.006), at(k, G.bev(0.06, 0.006, 0.006), 0, -0.05, 0.006)])),
    sweep: merged("holo.sweep", () => [G.bev(0.008, HOLOGRAM.column.to - HOLOGRAM.column.from - 0.06, 0.008).clone().translate(0, (HOLOGRAM.column.from + HOLOGRAM.column.to) / 2 - F.y, 0).translate(Math.sin(Math.PI * 0.8) * HOLOGRAM.column.r, 0, Math.cos(Math.PI * 0.8) * HOLOGRAM.column.r)]),
  };
}

function hologram(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "hologram";
  const R = Math.min(s.w, s.d) / 2;
  const shell = M.shell();
  const H = THEME.holo;
  const edge = M.glow(H.slice, 1.2);
  const P0 = 2 * R - 0.02;
  put(g, G.bev(P0, 0.05, P0), M.trim(), [0, 0.025, 0], { name: "holo.plinth" });
  put(g, G.bev(P0 - 0.05, 0.004, P0 - 0.05), M.glow(), [0, 0.052, 0], { name: "glow.base" });
  put(g, G.bev(0.72, 0.08, 0.72), shell, [0, 0.09, 0], { name: "holo.pedestal" });
  put(g, G.bev(0.54, 0.38, 0.54), shell, [0, 0.32, 0], { name: "holo.pedestal" });
  put(g, G.bev(0.548 + 2 * FLUSH, 0.012, 0.548 + 2 * FLUSH), M.glow(), [0, 0.42, 0], { name: "glow.waist" });
  for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) put(g, G.bev(0.012, 0.3, 0.012), M.trim(), [x * 0.268, 0.29, z * 0.268], { name: "holo.seam" });
  put(g, G.bev(0.64, 0.09, 0.64), shell, [0, 0.555, 0], { name: "holo.pedestal" });
  put(g, G.bev(0.7, 0.12, 0.7), shell, [0, PEDESTAL_HEIGHT - 0.06, 0], { name: "holo.pedestal" });
  put(g, G.bev(0.704, 0.006, 0.704), M.trim(), [0, PEDESTAL_HEIGHT - 0.06, 0], { name: "holo.seam" });
  put(g, G.cyl(0.25, 0.25, 0.02, 32), M.ink(), [0, PEDESTAL_HEIGHT + 0.01, 0], { name: "holo.lens" });
  put(g, G.torus(0.268, 0.012, 32), M.chrome(), [0, PEDESTAL_HEIGHT + 0.006, 0], { rot: [Math.PI / 2, 0, 0], name: "holo.ring" });
  put(g, G.cyl(0.21, 0.21, 0.004, 32), mat(H.lens, { rough: 0.2 }), [0, HOLOGRAM.lens - 0.0005, 0], { name: "holo.lens" });
  put(g, band(0.2, 0.008, 0.014, 40), edge, [0, HOLOGRAM.lens + 0.002, 0], { name: "glow.emitter" });
  put(g, band(0.12, 0.006, 0.008, 32), M.glow(H.accent, 1.2), [0, HOLOGRAM.lens + 0.001, 0], { name: "glow.emitter" });
  put(g, G.cyl(0.05, 0.05, 0.008, 24), M.glow(H.edge, 1.2), [0, HOLOGRAM.lens + 0.002, 0], { name: "glow.emitter" });
  const pad = group(g, [0, PEDESTAL_HEIGHT - 0.02, 0.3], 0, "holo.palm");
  pad.rotation.x = 0.35;
  put(pad, G.bev(0.2, 0.025, 0.13), shell, [0, 0, 0], { name: "holo.pad" });
  put(pad, G.circle(0.045, 24), M.glow(), [0, 0.0135, 0.005], { rot: [-Math.PI / 2, 0, 0], name: "glow.palm" });
  for (const [x, z] of [[-0.03, -0.05], [-0.01, -0.058], [0.012, -0.056], [0.032, -0.046]] as const)
    put(pad, G.bev(0.012, 0.003, 0.03), M.glow(), [x, 0.0135, z + 0.04], { name: "glow.finger" });
  const K = HOLOGRAM.column;
  const turn: V3 = [0, Math.PI / 8, 0];
  const beamH = K.from - HOLOGRAM.lens;
  put(g, G.cyl(K.r - 0.03, 0.06, beamH, 8, true), mat(H.beam, { glow: 1.2, opacity: 0.34, rough: 0.3, depthWrite: false }), [0, HOLOGRAM.lens + beamH / 2, 0], { rot: turn, name: "fx.beam" });
  put(g, G.cyl(K.r, K.r, K.to - K.from, 8, true), projectionBack(), [0, (K.from + K.to) / 2, 0], { rot: turn, name: "fx.column" });
  for (const y of [K.from, K.to]) put(g, band(K.r, 0.01, 0.01, 8), edge, [0, y, 0], { rot: turn, name: "glow.scan" });
  const body = mat(H.beam, { rough: 0.35, glow: 0.6 });
  for (const [name, b] of Object.entries(BUST)) put(g, voxels(name, b.vox), name === "shoulders" ? M.glow(H.accent, 0.6) : body, [0, b.y, 0], { name: `fx.${name}` });
  const F = HOLOGRAM.faces;
  const faces = group(g, [0, F.y, 0], 0, "fx.faces");
  const parts = faceCards();
  for (const [geo, material, name] of [
    [parts.cards, mat(H.card, { rough: 0.3 }), "fx.faces.card"],
    [parts.frames, edge, "fx.faces.frame"],
    [parts.pick, M.glow(H.pick, 1.2), "fx.faces.pick"],
    [parts.avatars, M.glow(H.edge, 1.2), "fx.faces.avatar"],
    [parts.sweep, M.glow(H.accent, 1.2), "fx.sweep"],
  ] as const)
    put(faces, geo, material, [0, 0, 0], { name }).userData.spin = F.spin;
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
    for (const sz of [-1, 1]) put(g, G.bev(0.05, H - 0.06, 0.05), shade, [sx * (W / 2 - 0.045), (H - 0.06) / 2, sz * (D / 2 - 0.045)], { name: "table.leg" });
  put(g, G.bev(W, 0.07, D), shell, [0, H - 0.035, 0], { name: "table.frame" });
  put(g, G.box(W - 0.14, 0.012, D - 0.14), P.lightbox(), [0, H + 0.001, 0], { name: "table.lightbox" });
  put(g, G.box(W - 0.06, 0.006, 0.006), M.glow(), [0, H - 0.045, D / 2 + 0.0], { name: "glow.edge" });
  put(g, G.bev(W - 0.12, 0.022, D - 0.12), shade, [0, 0.22, 0], { name: "table.shelf" });
  const boxMat = M.shade();
  for (const [x, h, w2] of [[-0.45, 0.12, 0.34], [-0.45, 0.09, 0.3], [0.2, 0.14, 0.36]] as const) {
    const y = x === -0.45 && h === 0.09 ? 0.23 + 0.12 : 0.231;
    put(g, G.bev(w2, h, 0.26), boxMat, [x, y + h / 2, -0.05], { name: "table.box" });
    put(g, G.box(0.09, 0.035, 0.004), P.paper(), [x, y + h / 2, 0.0825], { name: "table.label" });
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
    put(g, G.bev(0.16, 0.003, 0.125), frameMat, [x, top + 0.0015, z], { name: "table.photo" });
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

export const MAIL = { plateX: 0.4, plateLift: TUBE_CABINET + 0.04, plateW: 0.18, plateH: 0.2, tilt: Math.PI / 4, dialX: 0, dialY: 0.1, dialZ: 0.036, screenX: 0.2, screenY: 0.8, slotX: 0.12, slotW: 0.38, slotZ: 0.08, slotPitch: 0.1, slotRow: 0.12, holeY: 0.111, tubeX: -0.24, tubeZ: 0.05, chamberLift: 0.04, chamberH: 0.3, capsuleY: 0.16, pipeR: 0.075, bend: 0.13, bend2: 0.1, ceiling: 2.92 };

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
  put(g, G.bev(W - 0.06, 0.07, D - 0.1), M.trim(), [0, 0.035, -0.03], { name: "tube.plinth" });
  put(g, G.rbox(W, H - 0.07, D - 0.03, 0.025), shell, [0, 0.07 + (H - 0.07) / 2, -0.015], { name: "tube.cabinet" });
  put(g, G.rbox(W, 0.04, D - 0.01, 0.015), M.panel(), [0, H + 0.02, -0.005], { name: "tube.top" });
  put(g, G.rbox(0.44, 0.62, 0.016, 0.012), shade, [-0.24, 0.47, front + 0.008], { name: "tube.door" });
  put(g, G.bev(0.014, 0.16, 0.014, 0.003), M.chrome(), [-0.06, 0.55, front + 0.023], { name: "tube.pull" });
  put(g, G.rbox(0.44, 0.5, 0.016, 0.012), shade, [0.24, 0.41, front + 0.008], { name: "tube.door" });
  put(g, G.bev(0.014, 0.12, 0.014, 0.003), M.chrome(), [0.06, 0.5, front + 0.023], { name: "tube.pull" });
  put(g, G.bev(0.16, 0.04, 0.006, 0.002), M.trim(), [-0.24, 0.84, front + 0.003], { name: "tube.badge" });
  put(g, G.box(0.1, 0.006, 0.002), M.glow(C.glowSoft), [-0.24, 0.84, front + 0.0065], { name: "glow.badge" });
  const plate = group(g, [MAIL.plateX, MAIL.plateLift, front], 0, "tube.controls");
  plate.rotation.x = -MAIL.tilt;
  const pw = MAIL.plateW;
  const ph = MAIL.plateH;
  const dx = MAIL.dialX;
  const dy = MAIL.dialY;
  put(plate, G.rbox(pw, ph - 0.02, 0.06, 0.012), shell, [0, (ph - 0.02) / 2, -0.03], { name: "tube.console" });
  put(plate, G.rbox(pw, ph, 0.016, 0.012), M.panel(), [0, ph / 2, 0.008], { name: "tube.plate" });
  const sp = group(g, [MAIL.screenX, MAIL.screenY, front], 0, "tube.screenplate");
  put(sp, G.rbox(0.36, 0.16, 0.016, 0.012), M.panel(), [0, 0, 0.008], { name: "tube.screenpanel" });
  put(sp, G.plane(0.3, 0.09), P.screen(), [0, 0, 0.0175], { name: "screen.mail" });
  for (const [x, w] of [[-0.08, 0.1], [0.04, 0.08], [-0.05, 0.14]] as const) put(sp, G.box(w, 0.008, 0.002), M.glow(), [x, w === 0.14 ? -0.022 : w === 0.08 ? 0.0 : 0.022, 0.019], { name: "glow.text" });
  put(plate, G.cyl(0.07, 0.07, 0.02, 32), M.trim(), [dx, dy, 0.026], { rot: [Math.PI / 2, 0, 0], name: "tube.dialbase" });
  put(plate, G.cyl(0.05, 0.055, 0.032, 32), shell, [dx, dy, MAIL.dialZ], { rot: [Math.PI / 2, 0, 0], name: "tube.dial" });
  put(plate, G.bev(0.011, 0.042, 0.006, 0.002), M.dark(), [dx, dy + 0.021, MAIL.dialZ + 0.019], { name: "tube.pointer" });
  put(plate, G.torus(0.064, 0.004, 32), M.glow(), [dx, dy, 0.037], { name: "glow.dial" });
  const tickList: Xf[] = [];
  for (let k = 0; k < 10; k++) {
    const a = -Math.PI * 0.75 + (k / 9) * Math.PI * 1.5;
    tickList.push({ p: [dx + Math.sin(a) * 0.08, dy + Math.cos(a) * 0.08, 0.018], r: [0, 0, -a], s: [0.005, 0.014, 0.003] });
  }
  inst(plate, G.box(1, 1, 1), M.dark(), tickList, "tube.ticks");
  const sx = MAIL.slotX;
  put(g, G.rbox(MAIL.slotW, 0.07, 0.3, 0.02), shade, [sx, H + 0.04 + 0.035, MAIL.slotZ], { name: "tube.slots" });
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
  inst(g, G.cyl(0.028, 0.028, 0.09, 16), M.glow(C.glowSoft, 0.9), caps, "tube.capsule");
  const tx = MAIL.tubeX;
  const tz = MAIL.tubeZ;
  const chamberY = H + 0.04;
  put(g, G.cyl(0.14, 0.15, 0.04, 32), chrome, [tx, chamberY + 0.02, tz], { name: "tube.collar" });
  put(g, G.cyl(0.125, 0.125, 0.3, 32), glass, [tx, chamberY + 0.19, tz], { name: "tube.chamber" });
  put(g, G.torus(0.128, 0.012, 32), chrome, [tx, chamberY + 0.34, tz], { rot: [Math.PI / 2, 0, 0], name: "tube.ring" });
  put(g, G.bev(0.07, 0.03, 0.07, 0.006), shell, [tx, chamberY + 0.055, tz], { name: "tube.cup" });
  put(g, G.cyl(0.048, 0.048, 0.17, 20), M.glow(C.glowSoft, 0.9), [tx, chamberY + 0.155, tz], { name: "tube.capsule" });
  put(g, G.torus(0.05, 0.006, 20), M.steel(), [tx, chamberY + 0.16, tz], { rot: [Math.PI / 2, 0, 0], name: "tube.band" });
  const pipeBottom = chamberY + 0.34;
  const pipeTop = TUBE_TOP - 0.12;
  put(g, G.cyl(0.075, 0.075, pipeTop - pipeBottom, 28), M.glass(), [tx, (pipeTop + pipeBottom) / 2, tz], { name: "tube.pipe" });
  // The end joints sleeve the pipe's ends, standing a little past them, so a joint's end never lies on the pipe's.
  for (const y of [pipeBottom + 0.02 - FLUSH, 1.75, pipeTop - 0.02 + FLUSH]) put(g, G.cyl(0.085, 0.085, 0.04, 28), chrome, [tx, y, tz], { name: "tube.joint" });
  put(g, G.cyl(0.05, 0.05, 0.16, 20), P.tone(2), [tx, 1.98, tz], { name: "tube.capsule" });
  const colZ = -D / 2 + 0.06;
  put(g, G.rbox(0.16, 1.62 - (H + 0.04), 0.1, 0.03), shell, [tx, (H + 0.04 + 1.62) / 2, colZ], { name: "tube.column" });
  for (const y of [1.45]) put(g, G.bev(0.05, 0.04, tz - colZ, 0.006), shade, [tx, y, (colZ + tz) / 2], { name: "tube.bracket" });
  put(g, G.box(0.012, 0.32, 0.012), M.glow(), [tx, 1.3, colZ + 0.051], { name: "glow.column" });
  const bend = MAIL.bend;
  const elbow = put(g, G.torus(bend, MAIL.pipeR, 32, Math.PI / 2), M.glass(), [tx, pipeTop, tz - bend], { rot: [0, -Math.PI / 2, 0], name: "tube.elbow" });
  elbow.castShadow = false;
  const runY = pipeTop + bend;
  const runFrom = tz - bend;
  const bend2 = MAIL.bend2;
  const rise = new THREE.Euler().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(1, 0, 0)));
  const elbow2 = put(g, G.torus(bend2, MAIL.pipeR, 32, Math.PI / 2), M.glass(), [tx, runY + bend2, runFrom], { rot: [rise.x, rise.y, rise.z], name: "tube.elbow" });
  elbow2.castShadow = false;
  const riseZ = runFrom - bend2;
  const riseFrom = runY + bend2;
  const ceiling = MAIL.ceiling;
  put(g, G.cyl(MAIL.pipeR, MAIL.pipeR, ceiling - riseFrom, 28), M.glass(), [tx, (riseFrom + ceiling) / 2, riseZ], { name: "tube.run" });
  put(g, G.cyl(0.085, 0.085, 0.04, 28), chrome, [tx, runY, runFrom], { rot: [Math.PI / 2, 0, 0], name: "tube.joint" });
  put(g, G.cyl(0.085, 0.085, 0.04, 28), chrome, [tx, riseFrom + 0.02 - FLUSH, riseZ], { name: "tube.joint" });
  put(g, G.cyl(0.12, 0.12, 0.03, 32), shell, [tx, ceiling, riseZ], { name: "tube.flange" });
  put(g, G.torus(0.1, 0.006, 32), M.glow(), [tx, ceiling - 0.016, riseZ], { rot: [Math.PI / 2, 0, 0], name: "glow.flange" });
  for (const y of [1.2, 1.62, 2.0]) put(g, G.torus(MAIL.pipeR + 0.004, 0.004, 28), M.glow(C.glowSoft, 1.1), [tx, y + 0.04, tz], { rot: [Math.PI / 2, 0, 0], name: "glow.pipe" });
  return g;
}

function magnetBoard(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "magnet_board";
  const W = s.w;
  const D = s.d;
  const postX = W / 2 - 0.05;
  const steel = M.steel();
  for (const sx of [-1, 1]) {
    put(g, G.bev(0.06, 0.035, D), M.shade(), [sx * postX, 0.0175, 0], { name: "board.foot" });
    for (const sz of [-1, 1]) put(g, G.bev(0.05, 0.012, 0.03, 0.004), M.dark(), [sx * postX, 0.006, sz * (D / 2 - 0.02)], { name: "board.pad" });
    put(g, G.bev(0.036, BOARD_TOP + 0.04, 0.036, 0.006), steel, [sx * postX, (BOARD_TOP + 0.04) / 2, -0.04], { name: "board.post" });
    put(g, G.bev(0.046, 0.02, 0.046, 0.006), M.shade(), [sx * postX, BOARD_TOP + 0.05, -0.04], { name: "board.cap" });
    for (const y of [BOARD_BOTTOM + 0.08, BOARD_TOP - 0.08]) put(g, G.bev(0.07, 0.05, 0.03, 0.006), M.shade(), [sx * (postX - 0.02), y, -0.024], { name: "board.clamp" });
  }
  put(g, G.bev(2 * postX - 0.036, 0.03, 0.026, 0.006), steel, [0, 0.2, -0.04], { name: "board.stretcher" });
  const bh = BOARD_TOP - BOARD_BOTTOM;
  put(g, G.bev(W - 0.06, bh + 0.04, 0.034), s.glass ? glassPanel() : M.trim(), [0, BOARD_BOTTOM + bh / 2, 0], { name: "panel.frame" });
  put(g, G.box(W - 0.12, bh - 0.02, 0.003), s.glass ? P.boardGlass() : M.white(), [0, BOARD_BOTTOM + bh / 2, 0.0175], { name: "face.surface" });
  const cards: [number, number, number, number][] = [
    [-0.72, 1.55, 0, 1],
    [-0.42, 1.58, 1, 1],
    [-0.12, 1.53, 2, 1],
    [-0.7, 1.18, 3, 1],
    [-0.4, 1.2, 0, 1],
    [-0.1, 1.16, 1, 1],
    [0.36, 1.45, 2, 3],
    [0.68, 1.5, 3, 1],
    [0.66, 1.14, 2, 1],
  ];
  const magnets: Xf[] = [];
  const text: Xf[] = [];
  cards.forEach(([x, y, k, n]) => {
    for (let j = 0; j < n; j++) {
      const ox = x + j * 0.03;
      const oy = y - j * 0.035;
      const z = 0.019 + j * 0.0025;
      put(g, G.bev(0.24, 0.18, 0.002, 0.0006), P.paper(), [ox, oy, z + 0.001], { name: "face.card" });
      put(g, G.box(0.21, 0.13, 0.002), P.print(k + j), [ox, oy + 0.012, z + 0.0016], { name: "face.image" });
      if (j === n - 1) text.push({ p: [ox - 0.03, oy - 0.07, z + 0.0026], s: [0.15, 0.008, 0.001] });
      // The band's underside stands FLUSH over the image's, which it overlaps.
      put(g, G.box(0.21 - 2 * FLUSH, 0.04 - FLUSH, 0.002), mat(THEME.library.printShade, { rough: 0.6 }), [ox, oy - 0.033 + FLUSH / 2, z + 0.0026], { name: "face.band" });
      put(g, G.cyl(0.016, 0.016, 0.002, 16), M.white(), [ox + 0.06, oy + 0.04, z + 0.0028], { rot: [Math.PI / 2, 0, 0], name: "face.sun" });
      if (j === n - 1) magnets.push({ p: [ox, oy + 0.085, z + 0.006 + 2 * FLUSH], r: [Math.PI / 2, 0, 0] });
    }
  });
  inst(g, G.box(1, 1, 1), M.trim(), text, "face.text");
  inst(g, G.cyl(0.014, 0.014, 0.012, 16), M.ink(), magnets.filter((_, i) => i % 2 === 0), "board.magnet");
  inst(g, G.cyl(0.014, 0.014, 0.012, 16), mat(C.violet, { rough: 0.4 }), magnets.filter((_, i) => i % 2 === 1), "board.magnet");
  const trayY = BOARD_BOTTOM - 0.036;
  put(g, G.bev(W - 0.4, 0.012, 0.07, 0.004), M.trim(), [0, trayY + 0.006, 0.045], { name: "board.tray" });
  put(g, G.bev(W - 0.4, 0.03, 0.008, 0.003), M.trim(), [0, trayY + 0.015, 0.0765], { name: "board.tray" });
  for (const sx of [-1, 1]) put(g, G.bev(0.008, 0.03, 0.07, 0.003), M.trim(), [sx * ((W - 0.4) / 2 - 0.004), trayY + 0.015, 0.045], { name: "board.tray" });
  const markers: [number, THREE.Material][] = [[-0.46, M.ink()], [-0.31, mat(C.violet, { rough: 0.4 })], [-0.16, mat(C.glow, { rough: 0.4 })]];
  for (const [x, c] of markers) {
    put(g, G.bev(0.1, 0.018, 0.018, 0.004), M.white(), [x, trayY + 0.021, 0.045], { name: "board.marker" });
    put(g, G.bev(0.032, 0.02, 0.02, 0.004), c, [x - 0.06, trayY + 0.022, 0.045], { name: "board.marker" });
  }
  put(g, G.bev(0.12, 0.03, 0.045, 0.006), M.dark(), [0.25, trayY + 0.027, 0.045], { name: "board.eraser" });
  put(g, G.box(0.11, 0.008, 0.04), M.cushion(), [0.25, trayY + 0.016, 0.045], { name: "board.felt" });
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
  inst(head, G.box(1, 1, 1), M.glow(C.glowSoft, 0.8), lines, "glow.lines");
  put(head, G.box(0.5, 0.01, 0.004), M.glow(C.glow, 1.1), [0, -0.05, 0.124], { name: "glow.cursor" });
  const holes: Xf[] = [];
  for (const sy of [-1, 1]) {
    put(head, G.box(0.5 - 2 * FLUSH, 0.03, 0.003), M.ink(), [0, 0.01 + sy * (0.155 - FLUSH), 0.1225], { name: "reader.sprocket" });
    for (let k = 0; k < 11; k++) holes.push({ p: [-0.225 + k * 0.045, 0.01 + sy * 0.155, 0.1243], s: [0.016, 0.012, 0.002] });
  }
  inst(head, G.box(1, 1, 1), M.glow(C.glowSoft, 0.6), holes, "glow.sprocket");
  put(g, G.cyl(0.045, 0.05, 0.12, 20), M.dark(), [0, top + READER.lensY, READER.lensZ + R], { name: "reader.lens" });
  for (let k = 0; k < 3; k++) put(g, G.rbox(0.18, 0.04, 0.18, 0.012), k % 2 ? M.trim() : M.shade(), [-W / 2 + 0.2, top + 0.02 + k * 0.042, -0.15], { name: "reader.filmbox" });
  put(g, G.bev(0.008, 0.008, 0.13, 0.002), shade, [W / 2 - 0.2, top + 0.004, 0.1], { name: "reader.pencil" });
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
  put(g, G.bev(0.3, 0.016, 0.16), shell, [0, top + 0.008, -0.27], { name: "monitor.base" });
  put(g, G.bev(0.045, 0.4, 0.035, 0.006), M.steel(), [0, top + 0.216, -0.285], { name: "monitor.pole" });
  put(g, G.bev(0.76, 0.035, 0.025, 0.006), M.steel(), [0, top + 0.4, -0.278], { name: "monitor.arm" });
  for (const sx of [-1, 1]) put(g, G.bev(0.1, 0.08, 0.02, 0.005), M.dark(), [sx * 0.31, top + 0.4, -0.259], { name: "monitor.mount" });
  const screenMat = s.glass ? P.screenGlass() : P.screen();
  const [vDeep, vMid, vSun] = THEME.library.video;
  for (const sx of [-1, 1]) {
    const m = group(g, [sx * 0.31, top + 0.4, -0.235], 0, "monitor");
    put(m, G.bev(0.6, 0.36, 0.03, 0.008), housing, [0, 0, 0], { name: "panel.monitor" });
    put(m, G.box(0.572, 0.326, 0.004), screenMat, [0, 0.008, 0.0155], { name: "screen.video" });
    put(m, G.box(0.04, 0.006, 0.002), M.glow(C.glowSoft, 0.8), [0, -0.167, 0.0155], { name: "glow.power" });
    if (sx < 0) {
      put(m, G.box(0.54, 0.15, 0.002), mat(vDeep, { rough: 0.4, glow: 0.7 }), [0, 0.077, 0.0185], { name: "glow.sky" });
      put(m, G.cyl(0.045, 0.045, 0.002, 28), mat(vSun, { rough: 0.4, glow: 1.3 }), [0.12, 0.03, 0.0192], { rot: [Math.PI / 2, 0, 0], name: "glow.sun" });
      const hills: Xf[] = [
        { p: [-0.14, -0.01, 0.0195], r: [0, 0, Math.PI / 4], s: [0.13, 0.13, 0.002] },
        { p: [0.04, -0.03, 0.0195], r: [0, 0, Math.PI / 4], s: [0.1, 0.1, 0.002] },
        { p: [0.2, -0.02, 0.0195], r: [0, 0, Math.PI / 4], s: [0.09, 0.09, 0.002] },
      ];
      inst(m, G.box(1, 1, 1), mat(vMid, { rough: 0.4, glow: 1.0 }), hills, "glow.hills");
      put(m, G.box(0.54, 0.06, 0.002), mat(vDeep, { rough: 0.4, glow: 0.5 }), [0, -0.073, 0.0199], { name: "glow.ground" });
      const corners: Xf[] = [];
      for (const sx of [-1, 1])
        for (const sy of [-1, 1]) {
          corners.push({ p: [sx * 0.235, sy * 0.115 + 0.01, 0.0203], s: [0.04, 0.005, 0.002] });
          corners.push({ p: [sx * 0.253, sy * 0.097 + 0.01, 0.0203], s: [0.005, 0.04, 0.002] });
        }
      inst(m, G.box(1, 1, 1), M.glow(C.white, 1.0), corners, "glow.frame");
      put(m, G.box(0.54, 0.024, 0.002), M.ink(), [0, -0.123, 0.0185], { name: "monitor.track" });
      const clips: Xf[] = [];
      for (const [x, w] of [[-0.2, 0.12], [-0.06, 0.14], [0.1, 0.1], [0.215, 0.09]] as const) clips.push({ p: [x, -0.123, 0.0198], s: [w, 0.014, 0.002] });
      inst(m, G.box(1, 1, 1), M.glow(C.violet, 0.9), clips, "glow.timeline");
      put(m, G.box(0.004, 0.05, 0.002), M.glow(C.rose, 1.2), [0.04, -0.11, 0.0205], { name: "glow.playhead" });
    } else {
      THEME.library.waves.forEach((t, k) => {
        const bars: Xf[] = [];
        for (let i = 0; i < 22; i++) {
          const h = 0.012 + 0.05 * Math.abs(Math.sin(i * 0.9 + k * 1.7)) * (0.5 + 0.5 * Math.abs(Math.cos(i * 0.37 + k)));
          bars.push({ p: [-0.24 + i * 0.0228, 0.113 - k * 0.07, 0.0185], s: [0.012, h, 0.002] });
        }
        inst(m, G.box(1, 1, 1), M.glow(t, 0.9), bars, "glow.wave");
      });
    }
  }
  const deck = group(g, [0.05, top, 0.08], 0, "editing.console");
  put(deck, G.bev(0.66, 0.05, 0.24), M.panel(), [0, 0.025, 0], { name: "console.body" });
  put(deck, G.box(0.3, 0.003, 0.022), P.screen(), [-0.145, 0.0515, -0.095], { name: "screen.mixer" });
  const faders: Xf[] = [];
  for (let k = 0; k < 6; k++) faders.push({ p: [-0.27 + k * 0.05, 0.058, -0.03 + ((k * 37) % 5) * 0.012] });
  inst(deck, G.bev(0.024, 0.016, 0.032, 0.004), M.chrome(), faders, "console.fader");
  const slots: Xf[] = [];
  for (let k = 0; k < 6; k++) slots.push({ p: [-0.27 + k * 0.05, 0.051, 0], s: [0.006, 0.002, 0.16] });
  inst(deck, G.box(1, 1, 1), M.ink(), slots, "console.slot");
  const keys: Xf[] = [];
  for (let k = 0; k < 4; k++) keys.push({ p: [0.06 + k * 0.035, 0.055, 0.08] });
  inst(deck, G.bev(0.026, 0.01, 0.026, 0.003), M.glow(C.glowSoft), keys, "glow.keys");
  put(deck, G.cyl(0.075, 0.078, 0.035, 32), M.ink(), [0.2, 0.068, -0.02], { name: "console.jog" });
  put(deck, G.torus(0.078, 0.004, 32), M.glow(), [0.2, 0.087, -0.02], { rot: [Math.PI / 2, 0, 0], name: "glow.jog" });
  put(deck, G.cyl(0.012, 0.012, 0.012, 12), M.chrome(), [0.24, 0.09, -0.04], { name: "console.dimple" });
  const hp = group(g, [EDIT.phonesX, top, EDIT.phonesZ], 0, "editing.headphones");
  put(hp, G.bev(0.11, 0.012, 0.11, 0.004), shell, [0, 0.006, 0], { name: "headphones.base" });
  put(hp, G.bev(0.014, 0.26, 0.014, 0.003), M.steel(), [0, 0.14, 0], { name: "headphones.pole" });
  put(hp, G.torus(0.08, 0.012, 24, Math.PI), M.ink(), [0, 0.27, 0], { name: "headphones.band" });
  for (const sx of [-1, 1]) put(hp, G.cyl(0.04, 0.04, 0.035, 20), M.cushion(), [sx * 0.085, 0.24, 0], { rot: [0, 0, Math.PI / 2], name: "headphones.cup" });
  for (const sx of [-1, 1]) {
    put(g, G.bev(0.11, 0.17, 0.12), shell, [sx * (W / 2 - 0.12), top + 0.085, -0.29], { name: "editing.speaker" });
    put(g, G.bev(0.09, 0.15, 0.004, 0.002), M.dark(), [sx * (W / 2 - 0.12), top + 0.085, -0.229], { name: "speaker.grille" });
    put(g, G.cyl(0.032, 0.032, 0.006, 20), M.ink(), [sx * (W / 2 - 0.12), top + 0.06, -0.226], { rot: [Math.PI / 2, 0, 0], name: "speaker.cone" });
    put(g, G.cyl(0.012, 0.012, 0.006, 16), M.chrome(), [sx * (W / 2 - 0.12), top + 0.128, -0.226], { rot: [Math.PI / 2, 0, 0], name: "speaker.tweeter" });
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
  put(g, G.bev(W - 0.1, 0.02, D - 0.1), shade, [0, 0.2, 0], { name: "sort.shelf" });
  for (const z of [-0.6, 0.0, 0.6]) {
    put(g, G.bev(0.6, 0.18, 0.44), M.panel(), [0, 0.21 + 0.09, z], { name: "sort.bin" });
    put(g, G.bev(0.006, 0.05, 0.16, 0.002), M.trim(), [0.302, 0.34, z], { name: "sort.label" });
    put(g, G.box(0.002, 0.02, 0.1), M.glow(C.glowSoft, 0.9), [0.3055, 0.34, z], { name: "glow.label" });
    put(g, G.bev(0.014, 0.014, 0.12, 0.003), M.chrome(), [0.307, 0.26, z], { name: "sort.pull" });
  }
  for (const sx of [-1, 1]) put(g, G.box(0.006, 0.006, D - 0.08), M.glow(), [sx * (W / 2 + 0.0), H - 0.03, 0], { name: "glow.edge" });
  const rackW = 0.3;
  const rackL = D - 0.5;
  const rackH = 0.34;
  put(g, G.bev(0.02, rackH, rackL), shell, [0, H + rackH / 2, 0], { name: "rack.spine" });
  put(g, G.bev(rackW, 0.02, rackL + 0.02), shell, [0, H + rackH + 0.01, 0], { name: "rack.top" });
  const cells = 6;
  const pitch = rackL / cells;
  const walls: Xf[] = [];
  for (let k = 0; k <= cells; k++) walls.push({ p: [0, H + rackH / 2, -rackL / 2 + k * pitch] });
  inst(g, G.bev(rackW, rackH, 0.016, 0.004), shell, walls, "rack.divider");
  put(g, G.bev(rackW, 0.016, rackL, 0.004), shell, [0, H + rackH / 2, 0], { name: "rack.shelf" });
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
  inst(g, G.box(1, 1, 1), mat(C.wood, { rough: 0.8 }), tinted, "rack.parcels");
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
  inst(g, G.box(1, 1, 1), mat(C.violet, { rough: 0.5 }), stamps, "sort.stamp");
  for (const sx of [-1, 1]) {
    put(g, G.bev(0.24, 0.05, 0.32), M.shade(), [sx * 0.27, H + 0.025, sx * 0.55], { name: "sort.tray" });
    put(g, G.box(0.18, 0.02, 0.24), P.paper(), [sx * 0.27, H + 0.04 + FLUSH, sx * 0.55], { name: "sort.pile" });
  }
  return g;
}

export const ITEMS: Record<string, ModelSpec> = {
  orb_cabinet: { build: orbCabinet, board: true, access: OPEN_FRONT },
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
