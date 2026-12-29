import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Box } from "../../house";
import type { AudioEngine } from "../../audio/engine";
import type { SoundBank } from "../../sfx/bank";
import { doorwayActors } from "../../scene/doorway";
import { GLYPHS, cube, merged, type Paint, type Parts, type Surface } from "../kafe/scene";
import { buildDrawings, type Drawings, type DrawingsOptions } from "./drawings";
import { GaleriSound } from "./sound";
import { GALERI_TONES as T } from "./theme";

// The gallery's building and grounds, drawn from scripts/venues/galeri.mjs: the hall's plaster walls (a dark skirting,
// a lit cove under a stone cornice) on the road and hull sides, its glass curtain walls on the terrace and the gate
// road with a sliding glass door into each room and the lit GALERİ letters over the east door, the low wall between
// the rooms, pale oak floors, the terrace's honed limestone, the stone pads the sculptures stand on, the gravel axis,
// and the engram's drawings hung on their wall (drawings.ts). Static parts are merged per house material class (a
// handful of draws); the door leaves are two instanced meshes.

export type GaleriWall = { box: Box; height: "full" | "cut" | "glass"; side: string };
export type GaleriFeature = { kind: string; name: string; box: Box; at?: number; w?: number; h?: number; wall?: string; label?: [number, number] };
export type GaleriData = { walls: GaleriWall[]; features: GaleriFeature[]; zone: Box };

export const GALERI_SHELL = {
  full: 3.6,
  cut: 1.1,
  skirting: 0.1,
  cove: 3.28,
  sill: 0.1,
  head: 3.25,
  mullion: 1.4,
  // Floors: the station's gravel ground lies at 8 mm (station/scene.ts); every gallery floor stands clear above it.
  floor: { oak: 0.014, sill: 0.017, stone: 0.012, axis: 0.011, pad: 0.015 },
  plank: 0.18,
  slab: { w: 0.9, d: 0.6 },
  border: 0.24,
  inset: 0.001,
  letter: { h: 0.3, gap: 0.07, depth: 0.03 },
  door: { head: 2.6, leaf: 0.04, trigger: 2.0, rate: 6, travel: 0.92 },
};

const S = GALERI_SHELL;
const paint = (surface: Surface, color: string): Paint => ({ surface, color });
const tone = {
  plaster: () => paint("matte", T.plaster),
  shade: () => paint("matte", T.plasterShade),
  skirting: () => paint("matte", T.skirting),
  oak: () => paint("matte", T.oak),
  oakDeep: () => paint("matte", T.oakDeep),
  oakEdge: () => paint("matte", T.oakEdge),
  stone: () => paint("matte", T.limestone),
  stoneDeep: () => paint("matte", T.limestoneDeep),
  stoneEdge: () => paint("matte", T.limestoneEdge),
  gravel: () => paint("matte", T.gravel),
  gravelDeep: () => paint("matte", T.gravelDeep),
  pad: () => paint("matte", T.pad),
  padEdge: () => paint("matte", T.padEdge),
  steel: () => paint("metal", T.steel),
  glass: () => paint("glass", T.glassTint),
  cove: () => paint("lit", T.lamp),
  sign: () => paint("lit", T.venue),
  dark: () => paint("matte", T.sign),
};

// Letters the shared sign alphabet lacks, on the same unit grid (x right, y up, letter height 1).
const MORE: Record<string, [number, number, number, number][]> = {
  G: [
    [0, 0, 0.2, 1],
    [0, 0.82, 0.66, 1],
    [0, 0, 0.66, 0.18],
    [0.46, 0.18, 0.66, 0.5],
    [0.32, 0.4, 0.66, 0.56],
  ],
  L: [
    [0, 0, 0.2, 1],
    [0, 0, 0.62, 0.18],
  ],
  İ: [
    [0, 0, 0.2, 1],
    [0, 1.12, 0.2, 1.3],
  ],
};
const ALPHABET = { ...GLYPHS, ...MORE };

function letters(parts: Parts, text: string, cx: number, y: number, z: number, m: Paint): void {
  const h = S.letter.h;
  const chars = [...text];
  const widths = chars.map((c) => Math.max(...ALPHABET[c].map((s) => s[2])) * h);
  const total = widths.reduce((a, b) => a + b, 0) + S.letter.gap * (chars.length - 1);
  let x = cx - total / 2;
  chars.forEach((c, i) => {
    for (const [a, b, d, e] of ALPHABET[c]) cube(parts, m, x + a * h, y + b * h, z, x + d * h, y + e * h, z + S.letter.depth);
    x += widths[i] + S.letter.gap;
  });
}

type Run = { a: number; b: number; c0: number; c1: number; x: boolean };
function along(w: GaleriWall): Run {
  const [x0, z0, x1, z1] = w.box;
  return x1 - x0 >= z1 - z0 ? { a: x0, b: x1, c0: z0, c1: z1, x: true } : { a: z0, b: z1, c0: x0, c1: x1, x: false };
}

// A slab along a wall: `a..b` along it, `y0..y1` high, grown `grow` either side across it and shifted by `shift`.
function slab(parts: Parts, m: Paint, w: GaleriWall, a: number, b: number, y0: number, y1: number, grow = 0, shift = 0): void {
  const L = along(w);
  if (L.x) cube(parts, m, a, y0, L.c0 - grow + shift, b, y1, L.c1 + grow + shift);
  else cube(parts, m, L.c0 - grow + shift, y0, a, L.c1 + grow + shift, y1, b);
}

function walls(parts: Parts, list: GaleriWall[]): void {
  for (const w of list) {
    const L = along(w);
    const t = 0.002;
    // A wall running north-south starts its trims past the trims of the wall it meets, so no two share a corner.
    const k = L.x ? 0 : 0.015;
    if (w.height === "full") {
      // Plaster, a dark skirting and a lit cove under a stone cornice, both proud of the room face only.
      slab(parts, tone.plaster(), w, L.a, L.b, 0, S.full);
      slab(parts, tone.skirting(), w, L.a + t + k * 2.6, L.b - t - k, 0, S.skirting, 0.012);
      slab(parts, tone.cove(), w, L.a + t * 2 + k * 2.6, L.b - t * 2 - k, S.cove, S.cove + 0.03, 0.02);
      slab(parts, tone.shade(), w, L.a + t + k * 2.6, L.b - t - k, S.cove + 0.03, S.full - 0.04, 0.035);
      slab(parts, tone.stoneDeep(), w, L.a, L.b, S.full, S.full + 0.05, 0.03);
      continue;
    }
    if (w.height === "cut") {
      // The low wall between the rooms: plaster with a skirting and a stone cap the camera looks over.
      slab(parts, tone.plaster(), w, L.a, L.b, 0, S.cut);
      slab(parts, tone.skirting(), w, L.a + t + k, L.b - t - k, 0, S.skirting, 0.012);
      slab(parts, tone.stone(), w, L.a - 0.01, L.b + 0.01, S.cut, S.cut + 0.05, 0.03);
      continue;
    }
    // Glass: a stone sill, tall panes between slim dark mullions, a dark head band with a stone coping.
    slab(parts, tone.stoneEdge(), w, L.a + k, L.b, 0, S.sill);
    const n = Math.max(1, Math.round((L.b - L.a) / S.mullion));
    for (let k = 0; k < n; k++) {
      const s0 = L.a + ((L.b - L.a) / n) * k;
      const s1 = L.a + ((L.b - L.a) / n) * (k + 1);
      slab(parts, tone.glass(), w, s0 + 0.02, s1 - 0.02, S.sill, S.head + 0.01, -0.045);
      slab(parts, tone.steel(), w, s0 - 0.02, s0 + 0.02, S.sill, S.head, -0.025);
    }
    slab(parts, tone.steel(), w, L.b - 0.02, L.b + 0.02, S.sill, S.head, -0.025);
    slab(parts, tone.dark(), w, L.a, L.b, S.head, S.full, 0);
    slab(parts, tone.stoneDeep(), w, L.a - 0.01, L.b + 0.01, S.full, S.full + 0.05, 0.03);
  }
}

function inset(b: Box): Box {
  return [b[0] + S.inset, b[1] + S.inset, b[2] - S.inset, b[3] - S.inset];
}

function floors(parts: Parts, f: GaleriFeature): void {
  const [x0, z0, x1, z1] = inset(f.box);
  const F = S.floor;
  if (f.name === "galeri salon") {
    // Wide pale oak boards running north-south, in staggered lengths, inside a darker oak border.
    const b = S.border;
    cube(parts, tone.oakEdge(), x0, 0, z0, x1, F.oak, z0 + b);
    cube(parts, tone.oakEdge(), x0, 0, z1 - b, x1, F.oak, z1);
    cube(parts, tone.oakEdge(), x0, 0, z0 + b, x0 + b, F.oak, z1 - b);
    cube(parts, tone.oakEdge(), x1 - b, 0, z0 + b, x1, F.oak, z1 - b);
    let k = 0;
    for (let x = x0 + b; x < x1 - b - 1e-6; x += S.plank, k++) {
      const xe = Math.min(x1 - b, x + S.plank - 0.004);
      const cut = z0 + b + ((k * 1.37) % 1) * 2.4 + 0.8;
      const m = k % 3 === 1 ? tone.oakDeep() : tone.oak();
      if (cut < z1 - b - 0.4) {
        cube(parts, m, x, 0, z0 + b, xe, F.oak, cut - 0.002);
        cube(parts, k % 3 === 2 ? tone.oakDeep() : tone.oak(), x, 0, cut + 0.002, xe, F.oak, z1 - b);
      } else cube(parts, m, x, 0, z0 + b, xe, F.oak, z1 - b);
    }
    return;
  }
  if (f.name === "galeri esik" || f.name === "galeri gecit") {
    cube(parts, tone.stoneEdge(), x0, 0, z0, x1, F.sill, z1);
    return;
  }
  if (f.name === "galeri teras") {
    // Honed limestone in large slabs, rows staggered, with a darker border along the hall and the garden.
    const b = S.border;
    cube(parts, tone.stoneEdge(), x0, 0, z0, x1, F.stone, z0 + b);
    cube(parts, tone.stoneEdge(), x0, 0, z1 - b, x1, F.stone, z1);
    let row = 0;
    for (let z = z0 + b; z < z1 - b - 1e-6; z += S.slab.d, row++) {
      const ze = Math.min(z1 - b, z + S.slab.d);
      const off = row % 2 ? S.slab.w / 2 : 0;
      let i = 0;
      for (let x = x0 - off; x < x1 - 1e-6; x += S.slab.w, i++) {
        const xa = Math.max(x0, x);
        const xb = Math.min(x1, x + S.slab.w);
        if (xb - xa < 0.05) continue;
        cube(parts, (i + row) % 3 ? tone.stone() : tone.stoneDeep(), xa + 0.003, 0, z + 0.003, xb - 0.003, F.stone, ze - 0.003);
      }
    }
    return;
  }
  if (f.name === "galeri aks") {
    // The axis: fine pale gravel edged in stone, laid over the garden's own gravel.
    cube(parts, tone.stoneEdge(), x0, 0, z0, x0 + 0.12, F.axis, z1);
    cube(parts, tone.stoneEdge(), x1 - 0.12, 0, z0, x1, F.axis, z1);
    cube(parts, tone.gravelDeep(), x0 + 0.12, 0, z0, x1 - 0.12, F.axis - 0.001, z1);
    return;
  }
  // The garden is the station's own gravel ground (station/scene.ts): nothing more to lay.
}

// The stone pad a sculpture stands on: a square of slabs inside a darker edge, the walk round it on stone.
function pad(parts: Parts, f: GaleriFeature): void {
  const [x0, z0, x1, z1] = inset(f.box);
  const y = S.floor.pad;
  const e = 0.16;
  cube(parts, tone.padEdge(), x0, 0, z0, x1, y, z0 + e);
  cube(parts, tone.padEdge(), x0, 0, z1 - e, x1, y, z1);
  cube(parts, tone.padEdge(), x0, 0, z0 + e, x0 + e, y, z1 - e);
  cube(parts, tone.padEdge(), x1 - e, 0, z0 + e, x1, y, z1 - e);
  const n = 4;
  const cw = (x1 - x0 - e * 2) / n;
  const cd = (z1 - z0 - e * 2) / n;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) cube(parts, (i + j) % 2 ? tone.pad() : tone.stone(), x0 + e + i * cw + 0.003, 0, z0 + e + j * cd + 0.003, x0 + e + (i + 1) * cw - 0.003, y, z0 + e + (j + 1) * cd - 0.003);
}

function sign(parts: Parts, f: GaleriFeature): void {
  const cx = (f.box[0] + f.box[2]) / 2;
  // Over the east door on the glass head band, standing proud of it toward the terrace.
  letters(parts, "GALERİ", cx, S.head + 0.02, f.box[3] + 0.004, tone.sign());
}

type Leaf = { a: number; b: number; z: number; dir: 1 | -1 };
export type GaleriDoor = { center: { x: number; y: number }; leaves: number[] };

export type GaleriScene = {
  group: THREE.Group;
  drawings: Drawings;
  doors: GaleriDoor[];
  doorOpen(): number[];
  update(time: number, dt: number, actors: { x: number; y: number }[]): void;
  moving(seen?: (s: THREE.Sphere) => boolean): boolean;
  listen(audio: AudioEngine, bank: SoundBank): void;
};

export function buildGaleri(data: GaleriData, options: { reducedMotion?: boolean } & DrawingsOptions = {}): GaleriScene {
  const still = options.reducedMotion ?? false;
  const group = new THREE.Group();
  group.name = "galeri";
  const parts: Parts = new Map();
  for (const f of data.features.filter((x) => x.kind === "floor")) floors(parts, f);
  for (const f of data.features.filter((x) => x.kind === "pad")) pad(parts, f);
  walls(parts, data.walls);
  for (const f of data.features.filter((x) => x.kind === "fascia")) sign(parts, f);
  // Door frames: steel jambs and a head over each opening, a stone threshold is the floor feature.
  const doorFeatures = data.features.filter((x) => x.kind === "door");
  for (const f of doorFeatures) {
    const [x0, z0, x1, z1] = f.box;
    for (const x of [x0, x1]) cube(parts, tone.steel(), x - 0.04, 0, z0 - 0.02, x + 0.04, S.head, z1 + 0.02);
    cube(parts, tone.steel(), x0 - 0.04, S.door.head, z0 - 0.02, x1 + 0.04, S.door.head + 0.08, z1 + 0.02);
    cube(parts, tone.glass(), x0 + 0.04, S.door.head + 0.08, (z0 + z1) / 2 - 0.006, x1 - 0.04, S.head, (z0 + z1) / 2 + 0.006);
  }
  for (const m of merged(parts, "galeri.shell")) group.add(m);

  // Sliding door leaves: two glass leaves per door, each parting toward its jamb when someone comes near
  // (scene/doorway.ts: the engram and every robot that passes through doors).
  const specs: Leaf[] = [];
  const doors: GaleriDoor[] = doorFeatures.map((f) => {
    const [x0, z0, x1, z1] = f.box;
    const mid = (x0 + x1) / 2;
    // The leaves run just inside the glass, so they slide in front of the fixed panes, never through them.
    const z = z0 - 0.05;
    const k = specs.length;
    specs.push({ a: x0 + 0.04, b: mid, z, dir: -1 }, { a: mid, b: x1 - 0.04, z, dir: 1 });
    return { center: { x: mid, y: (z0 + z1) / 2 }, leaves: [k, k + 1] };
  });
  const leafMat = new THREE.MeshPhysicalMaterial({ color: T.glassTint, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.32, depthWrite: false });
  const leafFrame = new THREE.MeshStandardMaterial({ color: T.steel, roughness: 0.35, metalness: 0.3 });
  const unitFrame = mergeGeometries(
    [
      [1, 0.05, 0, 0.975],
      [1, 0.05, 0, 0.025],
      [0.04, 1, -0.48, 0.5],
      [0.04, 1, 0.48, 0.5],
    ].map(([fw, fh, fx, fy]) => new THREE.BoxGeometry(fw, fh, S.door.leaf).translate(fx, fy, 0)),
    false,
  )!;
  const panes = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, S.door.leaf * 0.5).translate(0, 0.5, 0), leafMat, Math.max(1, specs.length));
  const frames = new THREE.InstancedMesh(unitFrame, leafFrame, Math.max(1, specs.length));
  panes.count = frames.count = specs.length;
  panes.name = "galeri.door.glass";
  frames.name = "galeri.door.frame";
  frames.castShadow = false;
  group.add(panes, frames);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const head = S.door.head - 0.02;
  const place = (i: number, x: number) => {
    const sp = specs[i];
    const w = sp.b - sp.a;
    frames.setMatrixAt(i, m4.compose(new THREE.Vector3(x, S.floor.sill + 0.004, sp.z), q, new THREE.Vector3(w, head - S.floor.sill - 0.004, 1)));
    panes.setMatrixAt(i, m4.compose(new THREE.Vector3(x, S.floor.sill + 0.034, sp.z), q, new THREE.Vector3(w - 0.04, head - S.floor.sill - 0.064, 1)));
  };
  const settle = () => {
    frames.instanceMatrix.needsUpdate = true;
    panes.instanceMatrix.needsUpdate = true;
    frames.computeBoundingSphere();
    panes.computeBoundingSphere();
  };
  specs.forEach((sp, i) => place(i, (sp.a + sp.b) / 2));
  settle();
  const open = doors.map(() => 0);
  const swinging = doors.map(() => false);

  const drawings = buildDrawings(data.features, options);
  group.add(drawings.group);
  let sound: GaleriSound | null = null;

  return {
    group,
    drawings,
    doors,
    doorOpen: () => [...open],
    update(time, dt, actors) {
      const passing = doorwayActors(actors);
      doors.forEach((d, i) => {
        const want = passing.some((p) => Math.hypot(p.x - d.center.x, p.y - d.center.y) < S.door.trigger) ? 1 : 0;
        swinging[i] = want !== open[i];
        const step = 1 - Math.exp(-S.door.rate * Math.max(0, dt));
        open[i] = still || dt >= 1 ? want : open[i] + (want - open[i]) * step;
        if (Math.abs(want - open[i]) < 1e-3) open[i] = want;
        const e = open[i] * open[i] * (3 - 2 * open[i]);
        for (const leaf of d.leaves) {
          const sp = specs[leaf];
          place(leaf, (sp.a + sp.b) / 2 + sp.dir * (sp.b - sp.a) * S.door.travel * e);
        }
      });
      settle();
      drawings.update(time);
      sound?.update(time, open);
    },
    moving: (seen) => swinging.some((s) => s) || drawings.moving(seen),
    listen(audio, bank) {
      sound ??= new GaleriSound(audio, bank, data, doors);
    },
  };
}
