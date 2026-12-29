import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Box } from "../../house";
import { M, mat } from "../../items/kit";
import { materialClass } from "../../scene/instancer";
import type { AudioEngine } from "../../audio/engine";
import type { SoundBank } from "../../sfx/bank";
import { buildService, type Service, type ServiceEntry } from "./service";
import { KafeSound } from "./sound";
import { KAFE_TONES as T } from "./theme";

// The café building and its frontage, drawn from the same recipe data the walkers use (walls and features of
// scripts/venues/kafe.mjs): plaster back walls, cut-height partitions with the kitchen pass, a glazed shopfront
// with a lit fascia sign on the camera side, wood and tile floors, stone terrace paving, cantilevered striped
// awnings (no posts or beams on the floor) that fade while someone sits under them, and the service robots. The
// tables carry their own lanterns (models.ts), so nothing hangs across the hall. Static parts are merged per material, so the whole shell costs
// one draw per material.

export type KafeWall = { box: Box; height: "full" | "cut"; side: string };
export type KafeFeature = { kind: string; name: string; box: Box };
export type KafeData = { walls: KafeWall[]; features: KafeFeature[]; service: ServiceEntry[]; zone: Box };

export const SHELL = {
  full: 3.0,
  partition: 1.05,
  sill: 0.45,
  head: 2.45,
  fascia: 2.85,
  mullion: 1.2,
  floor: 0.012,
  plank: 0.16,
  tile: 0.4,
  paver: 0.6,
  border: 0.3,
  awning: { high: 2.75, low: 2.3, stripe: 0.5, valance: 0.22, fade: 0.18, rate: 6, behind: 3.6, gap: 0.003, tuck: 0.01, proud: 0.045 },
  letter: { h: 0.26, t: 0.045, gap: 0.08, depth: 0.03 },
};

// A surface of the shell: which house material class it is drawn with, and its colour. The shell is merged into
// one mesh per class, coloured per vertex, with the house's own class materials (no new shader, a handful of draws).
export type Surface = "matte" | "lit" | "metal" | "glass" | "frosted";
export type Paint = { surface: Surface; color: string };
export type Parts = Map<Surface, { geos: THREE.BufferGeometry[] }>;

const MATTE = 0.6;
const CLASS: Record<Exclude<Surface, "glass" | "frosted">, () => THREE.Material> = {
  matte: () => materialClass(mat(T.plaster, { rough: MATTE }))!,
  lit: () => materialClass(mat(T.lamp, { rough: 0.4, glow: 1.0 }))!,
  metal: () => materialClass(mat(T.brass, { rough: 0.3, metal: 0.55 }))!,
};
const SHEER: Record<"glass" | "frosted", () => THREE.Material> = {
  glass: () => M.glass(),
  frosted: () => M.frosted(),
};

export function add(parts: Parts, p: Paint, g: THREE.BufferGeometry): void {
  const c = new THREE.Color(p.color);
  const n = g.getAttribute("position").count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(arr, 3));
  for (const k of Object.keys(g.attributes)) if (!["position", "normal", "color"].includes(k)) g.deleteAttribute(k);
  const e = parts.get(p.surface) ?? { geos: [] };
  e.geos.push(g);
  parts.set(p.surface, e);
}

export function cube(parts: Parts, p: Paint, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
  const g = new THREE.BoxGeometry(Math.max(1e-3, x1 - x0), Math.max(1e-3, y1 - y0), Math.max(1e-3, z1 - z0));
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  add(parts, p, g.toNonIndexed());
}

// A leaf runs just clear of the floors and thresholds under it.
const LEAF_FOOT = 0.03;

// One block of a door leaf: its paint and its box (x0, y0, z0, x1, y1, z1) in the leaf's own frame.
export type LeafPart = { paint: Paint; box: [number, number, number, number, number, number] };

// A sliding door leaf, centred on x = 0 and z = 0 and standing on the floor, as the blocks it is built of: the
// station draws every venue's leaves together, one instanced block per material (station/venues/doors.ts). A glazed
// leaf in a slim frame with a long pull, or a solid panel leaf with a pull.
export function glassLeaf(frame: Paint, pull: Paint, glass: Paint): (w: number, h: number) => LeafPart[] {
  return (w, h) => {
    const t = 0.02;
    const side = 0.05;
    return [
      { paint: frame, box: [-w / 2, LEAF_FOOT, -t, -w / 2 + side, h, t] },
      { paint: frame, box: [w / 2 - side, LEAF_FOOT, -t, w / 2, h, t] },
      { paint: frame, box: [-w / 2 + side, LEAF_FOOT, -t, w / 2 - side, 0.11, t] },
      { paint: frame, box: [-w / 2 + side, h - 0.07, -t, w / 2 - side, h, t] },
      { paint: glass, box: [-w / 2 + side, 0.11, -0.006, w / 2 - side, h - 0.07, 0.006] },
      { paint: pull, box: [-0.015, 0.75, -t - 0.035, 0.015, 1.55, t + 0.035] },
    ];
  };
}

export function solidLeaf(panel: Paint, edge: Paint, pull: Paint): (w: number, h: number) => LeafPart[] {
  return (w, h) => {
    const t = 0.02;
    return [
      { paint: edge, box: [-w / 2, LEAF_FOOT, -t, w / 2, h, t] },
      { paint: panel, box: [-w / 2 + 0.06, 0.12, -t - 0.004, w / 2 - 0.06, h - 0.1, t + 0.004] },
      { paint: pull, box: [-w / 2 + 0.08, 0.85, -t - 0.035, -w / 2 + 0.11, 1.35, t + 0.035] },
    ];
  };
}

// The house material a shell surface is drawn with (the same instance the merged shell parts use).
export function surfaceMaterial(surface: Surface): THREE.Material {
  return surface === "glass" || surface === "frosted" ? SHEER[surface]() : CLASS[surface]();
}

export function merged(parts: Parts, name: string): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  for (const [surface, { geos }] of parts) {
    const sheer = surface === "glass" || surface === "frosted";
    const m = sheer ? SHEER[surface]() : CLASS[surface]();
    const geometry = mergeGeometries(geos, false)!;
    if (sheer) geometry.deleteAttribute("color");
    const mesh = new THREE.Mesh(geometry, m);
    mesh.name = `${name}.${surface}`;
    // Lamps, light strips and glowing signs cast no shadow worth a second pass (they are the light, not what blocks it).
    mesh.castShadow = !sheer && surface !== "lit";
    mesh.receiveShadow = true;
    out.push(mesh);
    for (const g of geos) g.dispose();
  }
  return out;
}

const paint = (surface: Surface, color: string): Paint => ({ surface, color });
const tone = {
  plaster: () => paint("matte", T.plaster),
  walnut: () => paint("matte", T.walnut),
  walnutDeep: () => paint("matte", T.walnutDeep),
  stone: () => paint("matte", T.stone),
  iron: () => paint("matte", T.iron),
  brass: () => paint("metal", T.brass),
  green: () => paint("matte", T.green),
  glass: () => paint("glass", T.glass),
  frosted: () => paint("frosted", T.cream),
  wood: () => paint("matte", T.floorWood),
  woodDeep: () => paint("matte", T.floorWoodDeep),
  tile: () => paint("matte", T.tile),
  tileDeep: () => paint("matte", T.steelDeep),
  paver: () => paint("matte", T.paving),
  paverDeep: () => paint("matte", T.pavingDeep),
  lamp: () => paint("lit", T.lamp),
  sign: () => paint("lit", T.sign),
  screen: () => paint("lit", T.screen),
  cream: () => paint("matte", T.cream),
  art: (k: number) => paint("matte", [T.bloomA, T.green, T.bloomB, T.terracotta][k % 4]),
};

// The café's door leaves: glass in iron frames with a brass pull at the shopfront, a walnut panel at the WC.
export const KAFE_LEAVES = {
  front: glassLeaf(tone.iron(), tone.brass(), tone.glass()),
  wc: solidLeaf(tone.walnut(), tone.walnutDeep(), tone.brass()),
};

function floors(parts: Parts, f: KafeFeature): void {
  // Floors stop a millimetre short of the feature's edges, so their edges never share a plane with a wall face.
  const [x0, z0, x1, z1] = [f.box[0] + FLOOR_INSET, f.box[1] + FLOOR_INSET, f.box[2] - FLOOR_INSET, f.box[3] - FLOOR_INSET];
  const y = SHELL.floor;
  if (f.name === "kafe salon") {
    let k = 0;
    for (let x = x0; x < x1 - 1e-6; x += SHELL.plank, k++) cube(parts, k % 3 === 1 ? tone.woodDeep() : tone.wood(), x, 0, z0, Math.min(x1, x + SHELL.plank - 0.004), y, z1);
    return;
  }
  if (f.name === "kafe mutfak" || f.name === "kafe wc") {
    let i = 0;
    for (let x = x0; x < x1 - 1e-6; x += SHELL.tile, i++) {
      let j = 0;
      for (let z = z0; z < z1 - 1e-6; z += SHELL.tile, j++) cube(parts, (i + j) % 2 ? tone.tileDeep() : tone.tile(), x, 0, z, Math.min(x1, x + SHELL.tile), y, Math.min(z1, z + SHELL.tile));
    }
    return;
  }
  // Terrace and walk: stone pavers in a running bond, framed by a darker border that meets the street kerb.
  const b = SHELL.border;
  cube(parts, tone.paverDeep(), x0, 0, z0, x1, y, z0 + b);
  cube(parts, tone.paverDeep(), x0, 0, z1 - b, x1, y, z1);
  cube(parts, tone.paverDeep(), x0, 0, z0 + b, x0 + b, y, z1 - b);
  cube(parts, tone.paverDeep(), x1 - b, 0, z0 + b, x1, y, z1 - b);
  const p = SHELL.paver;
  let row = 0;
  for (let z = z0 + b; z < z1 - b - 1e-6; z += p / 2, row++) {
    const shift = row % 2 ? p / 2 : 0;
    for (let x = x0 + b - shift; x < x1 - b - 1e-6; x += p) {
      const a = Math.max(x0 + b, x);
      const c = Math.min(x1 - b, x + p - 0.01);
      if (c - a > 0.02) cube(parts, tone.paver(), a, 0, z, c, y + 0.002, Math.min(z1 - b, z + p / 2 - 0.01));
    }
  }
}

const FLOOR_INSET = 0.001;
const TRIM_END = 0.002;

function along(w: KafeWall): { a: number; b: number; c0: number; c1: number; x: boolean } {
  const [x0, z0, x1, z1] = w.box;
  return x1 - x0 >= z1 - z0 ? { a: x0, b: x1, c0: z0, c1: z1, x: true } : { a: z0, b: z1, c0: x0, c1: x1, x: false };
}

function slab(parts: Parts, m: Paint, w: KafeWall, a: number, b: number, y0: number, y1: number, grow = 0): void {
  const L = along(w);
  if (L.x) cube(parts, m, a, y0, L.c0 - grow, b, y1, L.c1 + grow);
  else cube(parts, m, L.c0 - grow, y0, a, L.c1 + grow, y1, b);
}

function walls(parts: Parts, list: KafeWall[], features: KafeFeature[]): void {
  const passes = features.filter((f) => f.kind === "pass");
  for (const w of list) {
    const L = along(w);
    if (w.height === "full") {
      // Skirting and cap stop a hair short of the plaster's ends, so no end face is shared with the wall's own.
      slab(parts, tone.plaster(), w, L.a, L.b, 0, SHELL.full);
      slab(parts, tone.walnut(), w, L.a + TRIM_END, L.b - TRIM_END, 0, 0.12, 0.012);
      slab(parts, tone.stone(), w, L.a + TRIM_END, L.b - TRIM_END, SHELL.full, SHELL.full + 0.04, 0.01);
      continue;
    }
    if (w.side === "partition") {
      slab(parts, tone.plaster(), w, L.a, L.b, 0, SHELL.partition);
      slab(parts, tone.walnut(), w, L.a + TRIM_END, L.b - TRIM_END, 0, 0.12, 0.012);
      slab(parts, tone.stone(), w, L.a + TRIM_END, L.b - TRIM_END, SHELL.partition, SHELL.partition + 0.04, 0.03);
      for (const p of passes) {
        if (!L.x || p.box[2] < L.a || p.box[0] > L.b || Math.abs(p.box[1] - L.c0) > 0.01) continue;
        cube(parts, tone.stone(), p.box[0], SHELL.partition, L.c0 - 0.12, p.box[2], SHELL.partition + 0.06, L.c1 + 0.12);
        for (const x of [p.box[0] + 0.05, p.box[2] - 0.05]) cube(parts, tone.brass(), x - 0.02, SHELL.partition + 0.06, L.c0 - 0.02, x + 0.02, SHELL.partition + 0.62, L.c1 + 0.02);
        cube(parts, tone.brass(), p.box[0], SHELL.partition + 0.62, L.c0 - 0.03, p.box[2], SHELL.partition + 0.67, L.c1 + 0.03);
        cube(parts, tone.lamp(), p.box[0] + 0.1, SHELL.partition + 0.58, L.c0 - 0.02, p.box[2] - 0.1, SHELL.partition + 0.62, L.c1 + 0.02);
      }
      continue;
    }
    // Shopfront: a plaster sill, glass between slim iron mullions, a transom and a green fascia band.
    const privateRun = (s: number) => !L.x && s < features.find((f) => f.name === "kafe salon")!.box[1];
    slab(parts, tone.plaster(), w, L.a, L.b, 0, SHELL.sill);
    slab(parts, tone.walnut(), w, L.a, L.b, SHELL.sill, SHELL.sill + 0.04, 0.03);
    const n = Math.max(1, Math.round((L.b - L.a) / SHELL.mullion));
    for (let k = 0; k < n; k++) {
      const s0 = L.a + ((L.b - L.a) / n) * k;
      const s1 = L.a + ((L.b - L.a) / n) * (k + 1);
      // The pane runs up into the iron head so its top edge is hidden in the head rather than flush with it.
      slab(parts, privateRun((s0 + s1) / 2) ? tone.frosted() : tone.glass(), w, s0 + 0.02, s1 - 0.02, SHELL.sill + 0.04, SHELL.head + 0.02, -0.05);
      slab(parts, tone.iron(), w, s0 - 0.02, s0 + 0.02, SHELL.sill, SHELL.head, -0.03);
    }
    slab(parts, tone.iron(), w, L.b - 0.02, L.b + 0.02, SHELL.sill, SHELL.head, -0.03);
    slab(parts, tone.iron(), w, L.a, L.b, SHELL.head, SHELL.head + 0.05, 0.0);
    slab(parts, tone.green(), w, L.a, L.b, SHELL.head + 0.05, SHELL.fascia, 0.02);
    slab(parts, tone.brass(), w, L.a, L.b, SHELL.fascia, SHELL.fascia + 0.03, 0.04);
  }
}

function doors(parts: Parts, f: KafeFeature): void {
  const [x0, z0, x1, z1] = f.box;
  const horizontal = x1 - x0 >= z1 - z0;
  const head = f.name === "kafe kapi" ? SHELL.head : 2.1;
  const post = (a: number) => (horizontal ? cube(parts, tone.iron(), a - 0.03, 0, z0 - 0.02, a + 0.03, head, z1 + 0.02) : cube(parts, tone.iron(), x0 - 0.02, 0, a - 0.03, x1 + 0.02, head, a + 0.03));
  if (horizontal) {
    post(x0);
    post(x1);
    cube(parts, tone.iron(), x0, head - 0.05, z0 - 0.02, x1, head, z1 + 0.02);
    if (f.name === "kafe kapi") {
      cube(parts, tone.green(), x0, head, z0 - 0.02, x1, SHELL.fascia, z1 + 0.04);
      cube(parts, tone.brass(), x0, SHELL.fascia, z0 - 0.04, x1, SHELL.fascia + 0.03, z1 + 0.06);
      cube(parts, tone.stone(), x0, 0, z0 - 0.2, x1, SHELL.floor + 0.004, z1 + 0.2);
    }
  }
}

// Block letters for the fascias of Kafe sokak: every stroke is a straight box.
export const GLYPHS: Record<string, [number, number, number, number][]> = {
  K: [
    [0, 0, 0.2, 1],
    [0.2, 0.4, 0.45, 0.6],
    [0.45, 0.6, 0.65, 1],
    [0.45, 0, 0.65, 0.4],
  ],
  A: [
    [0, 0, 0.2, 1],
    [0.5, 0, 0.7, 1],
    [0, 0.8, 0.7, 1],
    [0, 0.4, 0.7, 0.58],
  ],
  F: [
    [0, 0, 0.2, 1],
    [0, 0.8, 0.65, 1],
    [0, 0.42, 0.5, 0.6],
  ],
  E: [
    [0, 0, 0.2, 1],
    [0, 0.82, 0.65, 1],
    [0, 0.41, 0.5, 0.59],
    [0, 0, 0.65, 0.18],
  ],
  R: [
    [0, 0, 0.2, 1],
    [0, 0.82, 0.62, 1],
    [0.5, 0.5, 0.68, 0.84],
    [0, 0.42, 0.62, 0.58],
    [0.42, 0, 0.62, 0.42],
  ],
  S: [
    [0, 0.82, 0.66, 1],
    [0, 0.5, 0.2, 0.84],
    [0, 0.41, 0.66, 0.59],
    [0.46, 0.16, 0.66, 0.5],
    [0, 0, 0.66, 0.18],
  ],
  T: [
    [0, 0.82, 0.7, 1],
    [0.25, 0, 0.45, 0.82],
  ],
  O: [
    [0, 0, 0.2, 1],
    [0.5, 0, 0.7, 1],
    [0.2, 0.82, 0.5, 1],
    [0.2, 0, 0.5, 0.18],
  ],
  N: [
    [0, 0, 0.18, 1],
    [0.52, 0, 0.7, 1],
    [0.18, 0.7, 0.3, 0.9],
    [0.28, 0.5, 0.4, 0.72],
    [0.38, 0.3, 0.52, 0.52],
  ],
  B: [
    [0, 0, 0.2, 1],
    [0.2, 0.82, 0.54, 1],
    [0.2, 0.41, 0.54, 0.59],
    [0.2, 0, 0.54, 0.18],
    [0.52, 0.59, 0.72, 0.82],
    [0.52, 0.18, 0.72, 0.41],
  ],
};

export function word(parts: Parts, text: string, cx: number, y: number, z: number, h: number, m: Paint): void {
  const widths = [...text].map((c) => Math.max(...GLYPHS[c].map((s) => s[2])) * h);
  const gap = SHELL.letter.gap;
  const total = widths.reduce((a, b) => a + b, 0) + gap * (text.length - 1);
  let x = cx - total / 2;
  [...text].forEach((c, i) => {
    for (const [a, b, d, e] of GLYPHS[c]) cube(parts, m, x + a * h, y + b * h, z, x + d * h, y + e * h, z + SHELL.letter.depth);
    x += widths[i] + gap;
  });
}

function signs(parts: Parts, features: KafeFeature[]): void {
  for (const f of features.filter((x) => x.kind === "fascia")) {
    const cx = (f.box[0] + f.box[2]) / 2;
    word(parts, "KAFE", cx, SHELL.head + 0.07, f.box[3] + 0.02, SHELL.letter.h, tone.sign());
  }
  for (const f of features.filter((x) => x.kind === "blade")) {
    const [x0, z0, , z1] = f.box;
    cube(parts, tone.iron(), x0, 2.62, (z0 + z1) / 2 - 0.02, x0 + 0.6, 2.66, (z0 + z1) / 2 + 0.02);
    cube(parts, tone.green(), x0 + 0.08, 1.9, z0 + 0.12, x0 + 0.58, 2.6, z1 - 0.12);
    cube(parts, tone.brass(), x0 + 0.06, 1.88, z0 + 0.1, x0 + 0.6, 1.9, z1 - 0.1);
    for (const sx of [-1, 1]) {
      const z = sx < 0 ? z0 + 0.115 : z1 - 0.115;
      const zo = sx < 0 ? z - 0.012 : z + 0.012;
      cube(parts, tone.sign(), x0 + 0.2, 2.08, Math.min(z, zo), x0 + 0.42, 2.32, Math.max(z, zo));
      cube(parts, tone.sign(), x0 + 0.42, 2.16, Math.min(z, zo), x0 + 0.48, 2.26, Math.max(z, zo));
      cube(parts, tone.sign(), x0 + 0.17, 2.04, Math.min(z, zo), x0 + 0.45, 2.07, Math.max(z, zo));
    }
  }
  for (const f of features.filter((x) => x.kind === "screen")) {
    const [x0, z0, x1] = f.box;
    for (const x of [x0 + 0.03, x1 - 0.03]) cube(parts, tone.iron(), x - 0.02, SHELL.partition, z0 - 0.025, x + 0.02, 2.25, z0 + 0.025);
    cube(parts, tone.iron(), x0, 1.62, z0 - 0.03, x1, 2.2, z0 + 0.01);
    cube(parts, tone.screen(), x0 + 0.04, 1.66, z0 + 0.01, x1 - 0.04, 2.16, z0 + 0.015);
    for (let k = 0; k < 5; k++) cube(parts, tone.cream(), x0 + 0.1, 2.05 - k * 0.08, z0 + 0.015, x0 + 0.1 + (x1 - x0 - 0.2) * (k % 2 ? 0.55 : 0.8), 2.07 - k * 0.08, z0 + 0.019);
  }
}

function interior(parts: Parts, list: KafeWall[]): void {
  // Art and floating shelves on the inside of the plaster walls, flush and well above the service lanes.
  for (const w of list.filter((x) => x.height === "full" && x.side === "west")) {
    const [, z0, x1, z1] = w.box;
    for (let z = z0 + 3.4, k = 0; z < z1 - 1.0; z += 1.8, k++) {
      if (k % 2 === 0) {
        cube(parts, tone.walnutDeep(), x1, 1.45, z - 0.45, x1 + 0.03, 2.25, z + 0.45);
        cube(parts, tone.art(k), x1 + 0.03, 1.5, z - 0.4, x1 + 0.035, 2.2, z + 0.4);
      } else {
        cube(parts, tone.walnut(), x1, 1.7, z - 0.6, x1 + 0.18, 1.74, z + 0.6);
        for (let i = 0; i < 3; i++) cube(parts, i % 2 ? tone.cream() : tone.art(k + i), x1 + 0.03, 1.74, z - 0.45 + i * 0.4, x1 + 0.14, 1.92, z - 0.33 + i * 0.4);
      }
    }
  }
}

// One awning bay: striped fabric sloping from the fascia to a front bar, a valance, folding arms in the air and
// a warm strip light under the front bar. Its own material, so it can fade while someone sits beneath it.
function awning(f: KafeFeature, facadeZ: number): { mesh: THREE.Mesh; frame: THREE.BufferGeometry[]; glow: THREE.BufferGeometry[]; box: Box } {
  const [x0, z0, x1, z1] = f.box;
  const A = SHELL.awning;
  const deep = Math.abs(z1 - z0);
  const outZ = Math.abs(z0 - facadeZ) < Math.abs(z1 - facadeZ) ? z1 : z0;
  const fromZ = outZ === z1 ? z0 : z1;
  const slope = Math.atan2(A.high - A.low, deep);
  const geos: THREE.BufferGeometry[] = [];
  const colors: number[] = [];
  const stripe = new THREE.Color(T.awningStripe);
  const base = new THREE.Color(T.awning);
  const n = Math.max(2, Math.round((x1 - x0) / A.stripe));
  // One slab of fabric and one valance per bay, split into stripes along x: no inner faces between stripes, and the
  // bay stops a few millimetres short of its neighbours and runs a centimetre into the fascia it hangs from.
  const a0 = x0 + A.gap;
  const a1 = x1 - A.gap;
  const toward = Math.sign(outZ - fromZ);
  const len = Math.hypot(deep, A.high - A.low) + A.tuck;
  const paintStripes = (g: THREE.BufferGeometry) => {
    const pos = g.getAttribute("position");
    for (let t = 0; t < pos.count; t += 3) {
      const cx = (pos.getX(t) + pos.getX(t + 1) + pos.getX(t + 2)) / 3;
      const k = Math.min(n - 1, Math.max(0, Math.floor(((cx - a0) / (a1 - a0)) * n)));
      const c = k % 2 ? stripe : base;
      for (let i = 0; i < 3; i++) colors.push(c.r, c.g, c.b);
    }
  };
  const fabric = new THREE.BoxGeometry(a1 - a0, 0.025, len, n, 1, 1).toNonIndexed();
  fabric.translate((a0 + a1) / 2, 0, -toward * (A.tuck / 2));
  fabric.rotateX(outZ > fromZ ? slope : -slope);
  fabric.translate(0, (A.high + A.low) / 2, (fromZ + outZ) / 2);
  paintStripes(fabric);
  geos.push(fabric);
  const v = new THREE.BoxGeometry(a1 - a0, A.valance, 0.02, n, 1, 1).toNonIndexed();
  v.translate((a0 + a1) / 2, A.low - A.valance / 2, outZ);
  paintStripes(v);
  geos.push(v);
  const geo = mergeGeometries(geos, false)!;
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, transparent: true, opacity: 1, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, m);
  mesh.name = `kafe.awning.${f.name}`;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const frame: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];
  const bar = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, t: number, into: THREE.BufferGeometry[]) => {
    const len = Math.hypot(bx - ax, by - ay, bz - az);
    const g = new THREE.BoxGeometry(t, t, len).toNonIndexed();
    g.lookAt(new THREE.Vector3(bx - ax, by - ay, bz - az));
    g.translate((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
    into.push(g);
  };
  bar(x0, A.low - 0.02, outZ, x1, A.low - 0.02, outZ, 0.05, frame);
  // The folding arms stand just proud of the fascia and its green band, not flush with their faces.
  const wall = fromZ + toward * A.proud;
  for (const x of [x0 + 0.15, (x0 + x1) / 2, x1 - 0.15]) {
    bar(x, A.low - 0.55, wall, x, A.low - 0.02, outZ, 0.035, frame);
    bar(x, A.high, wall, x, A.low - 0.55, wall, 0.04, frame);
  }
  bar(x0 + 0.1, A.low - 0.07, outZ - Math.sign(outZ - fromZ) * 0.03, x1 - 0.1, A.low - 0.07, outZ - Math.sign(outZ - fromZ) * 0.03, 0.025, glow);
  return { mesh, frame, glow, box: [Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1)] };
}

export type KafeScene = {
  group: THREE.Group;
  service: Service;
  update(time: number, dt: number, actors: { x: number; y: number }[], clock?: number): void;
  moving(): boolean;
  listen(audio: AudioEngine, bank: SoundBank): void;
};

export function buildKafe(data: KafeData, options: { reducedMotion?: boolean } = {}): KafeScene {
  const group = new THREE.Group();
  group.name = "kafe";
  const parts: Parts = new Map();
  for (const f of data.features.filter((x) => x.kind === "floor")) floors(parts, f);
  walls(parts, data.walls, data.features);
  for (const f of data.features.filter((x) => x.kind === "door")) doors(parts, f);
  signs(parts, data.features);
  interior(parts, data.walls);
  const south = data.walls.find((w) => w.side === "south");
  const facadeZ = south ? (south.box[1] + south.box[3]) / 2 : 0;
  const bays = data.features.filter((f) => f.kind === "awning" || f.kind === "canopy").map((f) => awning(f, facadeZ));
  for (const b of bays) {
    for (const g of b.frame) add(parts, tone.iron(), g.toNonIndexed());
    for (const g of b.glow) add(parts, tone.lamp(), g.toNonIndexed());
    group.add(b.mesh);
  }
  for (const m of merged(parts, "kafe.shell")) group.add(m);
  const service = buildService(data.service, { ...options, zone: data.zone });
  group.add(service.group);
  const shade = bays.map(() => 1);
  let fading = false;
  let sound: KafeSound | null = null;
  return {
    group,
    service,
    update(time, dt, actors, clock) {
      fading = false;
      bays.forEach((b, i) => {
        // Under the awning, or in the hall's south rows behind it: from the camera's side the awning covers both.
        const under = actors.some((a) => a.x > b.box[0] - 0.3 && a.x < b.box[2] + 0.3 && a.y > b.box[1] - SHELL.awning.behind && a.y < b.box[3] + 0.6);
        const want = under ? SHELL.awning.fade : 1;
        const k = options.reducedMotion ? 1 : 1 - Math.exp(-SHELL.awning.rate * Math.max(0, dt));
        shade[i] += (want - shade[i]) * k;
        if (Math.abs(want - shade[i]) > 0.005) fading = true;
        else shade[i] = want;
        const m = b.mesh.material as THREE.MeshStandardMaterial;
        m.opacity = shade[i];
        m.depthWrite = shade[i] > 0.99;
      });
      service.update(time, actors, clock);
      const heard = service.heard();
      sound?.update(heard, time);
    },
    moving: () => fading || service.moving(),
    listen(audio, bank) {
      sound ??= new KafeSound(audio, bank);
    },
  };
}
