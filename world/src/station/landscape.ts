import * as THREE from "three";
import { G, hash, mat as kitMat, put } from "../items/kit";
import type { ModelSpec, Size } from "../items/spec";
import { BED, STATION } from "./rules";
import { STATION_TONES as T } from "./theme";
import { geoBox } from "../scene/geometry";

// The station's streetscape planting. Trees are few and chosen: five species, each a specimen in its own bed at a focal
// point. Between them the verges are layered beds: tall grasses, clipped shrubs and flower spikes at the back, perennials
// in colour drifts in the middle, ground cover and fine grasses at the front, with seat walls, gravel gardens, water
// rills and pergola seats set into them. Every piece is built from boxes, fills its footprint and faces the road with +z.
// Two surfaces only, matte and lit, both ones the house already draws: the variety adds no draw call.
const P = T.plants;
export const TOP = BED.base + BED.turf;
const L = STATION.landscape;

function mat(color: string, glow = false): THREE.MeshStandardMaterial {
  return glow ? kitMat(color, { rough: 0.4, glow: 1.0 }) : kitMat(color, { rough: 0.6 });
}

export const rnd = (seed: number, k: number) => hash(seed * 7.13 + k * 3.71 + 0.5);
const leaf = (m: THREE.Mesh) => ((m.userData.season = "leaf"), m);
const bloom = (m: THREE.Mesh) => ((m.userData.season = "bloom"), m);

export type Area = { x0: number; x1: number; z0: number; z1: number };

// The bed: soil and a mulch top just under a stone curb along the road and along the back. Beds have no end curbs, so
// neighbouring beds read as one continuous planted verge; the verge's ends are curbed by the station (walls of kind
// "verge"). The curb is the bed's rim and the mulch its soil, so the station's planter gate checks every bed.
export function bed(g: THREE.Group, s: Size, top: string = T.mulch): Area {
  put(g, G.box(s.w - 0.004, BED.base, s.d - 0.04), mat(T.soil), [0, BED.base / 2, 0], { name: "bed.soil" });
  put(g, G.box(s.w, BED.turf, s.d - BED.curb * 2), mat(top), [0, BED.base + BED.turf / 2, 0], { name: "bed.planter.soil" }).userData.season = "ground";
  for (const z of [-1, 1]) put(g, G.box(s.w, BED.rim, BED.curb), mat(T.curb), [0, BED.rim / 2, z * (s.d / 2 - BED.curb / 2)], { name: "bed.planter.rim" });
  const ix = s.w / 2 - 0.04;
  const iz = s.d / 2 - BED.curb - 0.03;
  return { x0: -ix, x1: ix, z0: -iz, z1: iz };
}

// Positions on a grid that fills an area, each nudged a little so the rows do not read as rows.
function grid(a: Area, step: number, seed: number, jitter = 0.25): [number, number, number][] {
  const nx = Math.max(1, Math.round((a.x1 - a.x0) / step));
  const nz = Math.max(1, Math.round((a.z1 - a.z0) / step));
  const sx = (a.x1 - a.x0) / nx;
  const sz = (a.z1 - a.z0) / nz;
  const out: [number, number, number][] = [];
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < nz; j++) {
      const k = i * 17 + j * 5;
      out.push([a.x0 + (i + 0.5 + (rnd(seed, k) - 0.5) * jitter) * sx, a.z0 + (j + 0.5 + (rnd(seed, k + 1) - 0.5) * jitter) * sz, k]);
    }
  return out;
}

// Ground cover: low leafy cushions in two tones.
export function cover(g: THREE.Group, a: Area, tones: string[], seed: number): void {
  const n = Math.max(1, Math.round((a.x1 - a.x0) / 0.26));
  const m = Math.max(1, Math.round((a.z1 - a.z0) / 0.26));
  const sx = (a.x1 - a.x0) / n;
  const sz = (a.z1 - a.z0) / m;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < m; j++) {
      const h = 0.05 + 0.06 * rnd(seed, i * 7 + j);
      leaf(put(g, G.box(sx - 0.03, h, sz - 0.03), mat(tones[(i + j + seed) % tones.length]), [a.x0 + (i + 0.5) * sx, TOP - 0.01 + h / 2, a.z0 + (j + 0.5) * sz], { name: "plant.cover" }));
    }
}

// A grass clump: a fan of thin blades leaning out from one point.
function clump(g: THREE.Group, x: number, z: number, h: number, tones: string[], seed: number, n = 5): void {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + seed;
    const hh = h * (0.7 + 0.3 * rnd(seed, i));
    const tilt = i === 0 ? 0 : 0.16 + 0.14 * rnd(seed, i + 9);
    const b = leaf(put(g, G.box(0.032, hh, 0.014), mat(tones[i % tones.length]), [x + Math.cos(a) * 0.03, TOP + (hh / 2) * Math.cos(tilt), z + Math.sin(a) * 0.03], { name: "plant.grass" }));
    b.rotation.order = "YXZ";
    b.rotation.set(0, Math.PI / 2 - a, 0);
    b.rotateX(tilt);
  }
}

export function grasses(g: THREE.Group, a: Area, h: number, tones: string[], seed: number, step = 0.28): void {
  for (const [x, z, k] of grid(a, step, seed)) clump(g, x, z, h * (0.85 + 0.3 * rnd(seed, k + 3)), tones, seed + k, h > 0.5 ? 5 : 4);
}

// Flowering perennials: a leafy mound with flower heads held above it on short stems, one colour per drift.
export function perennials(g: THREE.Group, a: Area, h: number, color: string, seed: number, step = 0.26): void {
  const leafM = mat(P.stem);
  const head = mat(color);
  for (const [x, z, k] of grid(a, step, seed)) {
    const mh = h * 0.45;
    // The mound stays inside its drift, so it never meets the next band's planting face to face.
    const md = Math.min(0.17, a.z1 - a.z0 - 0.01);
    const mz = Math.min(Math.max(z, a.z0 + md / 2), a.z1 - md / 2);
    leaf(
      put(g, G.box(0.19, mh, md), leafM, [x, TOP - 0.005 + mh / 2, mz], {
        name: "plant.mound",
      }),
    );
    for (let i = 0; i < 3; i++) {
      const ang = seed + k + i * 2.1;
      const hx = x + Math.cos(ang) * 0.06;
      const hz = mz + Math.sin(ang) * Math.min(0.06, md / 2 - 0.025);
      const top = TOP + Math.max(mh + 0.06, h * (0.75 + 0.25 * rnd(seed, k * 3 + i)));
      const s0 = TOP + mh - 0.03;
      const s1 = top - 0.012;
      put(g, G.box(0.012, s1 - s0, 0.012), leafM, [hx, (s0 + s1) / 2, hz], {
        name: "plant.stem",
      });
      bloom(
        put(g, G.box(0.06, 0.035, 0.06), head, [hx, top, hz], {
          name: "plant.flower",
          rot: [0, ang, 0],
        }),
      );
    }
  }
}

// Flower spikes (salvia, lavender, iris): slim stems topped by a long block of colour.
export function spikes(g: THREE.Group, a: Area, h: number, color: string, seed: number, step = 0.2): void {
  const stem = mat(P.stem);
  const head = mat(color);
  for (const [x, z, k] of grid(a, step, seed)) {
    leaf(
      put(g, G.box(0.12, 0.08, 0.1), stem, [x, TOP - 0.005 + 0.04, z], {
        name: "plant.mound",
      }),
    );
    for (let i = 0; i < 3; i++) {
      const ang = seed * 0.3 + k + i * 2.1;
      const sx = x + Math.cos(ang) * 0.035;
      const sz = z + Math.sin(ang) * 0.035;
      const hh = h * (0.75 + 0.3 * rnd(seed, k * 5 + i));
      put(g, G.box(0.012, hh * 0.62, 0.012), stem, [sx, TOP + 0.06 + (hh * 0.62) / 2, sz], { name: "plant.stem" });
      bloom(put(g, G.box(0.03, hh * 0.38, 0.03), head, [sx, TOP + 0.06 + hh * 0.62 + (hh * 0.38) / 2 - 0.01, sz], { name: "plant.spike" }));
    }
  }
}

// Clipped shrubs: chamfered blocks of a few sizes.
export function shrubs(g: THREE.Group, a: Area, size: number, tones: string[], seed: number): void {
  const n = Math.max(1, Math.round((a.x1 - a.x0) / (size * 1.1)));
  const sx = (a.x1 - a.x0) / n;
  for (let i = 0; i < n; i++) {
    const s = Math.min(sx, size * (0.8 + 0.3 * rnd(seed, i)), a.z1 - a.z0);
    const h = size * (0.9 + 0.45 * rnd(seed, i + 4));
    const z = (a.z0 + a.z1) / 2 + (rnd(seed, i * 3) - 0.5) * Math.max(0, a.z1 - a.z0 - s);
    leaf(put(g, G.bev(s - 0.02, h, s - 0.02, 0.03), mat(tones[(i + seed) % tones.length]), [a.x0 + (i + 0.5) * sx, TOP - 0.005 + h / 2, z], { name: "plant.shrub" }));
  }
}

// Splits [x0, x1] into drifts of uneven widths between min and max.
export function drifts(x0: number, x1: number, seed: number, min: number, max: number): [number, number][] {
  const out: [number, number][] = [];
  let at = x0;
  let k = 0;
  while (x1 - at > 1e-6) {
    let w = min + (max - min) * rnd(seed, k++);
    if (x1 - at - w < min) w = x1 - at;
    out.push([at, at + w]);
    at += w;
  }
  return out;
}

// ---- trees ---------------------------------------------------------------------------------------------------

export const SPECIES = ["cinar", "sakura", "servi", "hus", "fistik"] as const;
export type Species = (typeof SPECIES)[number];

function trunk(g: THREE.Group, x: number, z: number, w: number, h: number, tone: string): THREE.Mesh {
  return put(g, G.bev(w, h, w, w * 0.15), mat(tone), [x, TOP - 0.005 + h / 2, z], { name: "plant.trunk" });
}

// A crown of chamfered leaf blocks in tiers: each tier is a ring of `n` blocks at radius `r` (or one block at the
// centre), of side `size`, squashed to `flat` of that in height, at height `y` above the crown's base.
type Tier = { n: number; r: number; size: number; y: number; flat?: number; tone: string };

function crown(g: THREE.Group, at: [number, number, number], tiers: Tier[], seed: number, turn = 0): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  let k = 0;
  for (const t of tiers)
    for (let i = 0; i < t.n; i++) {
      const a = (i / t.n) * Math.PI * 2 + turn + rnd(seed, k) * 0.5;
      const s = t.size * (0.85 + 0.3 * rnd(seed, k + 50));
      const h = s * (t.flat ?? 0.85);
      const r = t.r * (0.85 + 0.3 * rnd(seed, k + 90));
      const m = leaf(
        put(g, G.bev(s, h, s * (0.85 + 0.2 * rnd(seed, k + 7)), Math.min(0.05, s * 0.1)), mat(t.tone), [at[0] + Math.cos(a) * r, at[1] + t.y + h / 2, at[2] + Math.sin(a) * r], {
          name: "plant.crown",
          rot: [0, a + rnd(seed, k + 30) * 0.6, 0],
        }),
      );
      out.push(m);
      k++;
    }
  return out;
}

// A plane tree: a tall clean mottled trunk under a broad domed crown. The avenue's tree.
function cinar(g: THREE.Group, k: number, seed: number): void {
  const H = 2.6 * k;
  trunk(g, 0, 0, 0.17, H + 0.4, P.barkGrey);
  for (let i = 0; i < 3; i++) put(g, G.box(0.18, 0.08, 0.12), mat(P.barkPatch), [0.01, TOP + 0.55 + i * 0.68, 0.01 * i], { name: "plant.trunk.patch" });
  crown(
    g,
    [0, TOP + H, 0],
    [
      { n: 6, r: 0.78 * k, size: 0.72 * k, y: 0, tone: P.planeDeep },
      { n: 1, r: 0, size: 1.15 * k, y: 0.12 * k, tone: P.plane },
      { n: 5, r: 0.52 * k, size: 0.66 * k, y: 0.62 * k, tone: P.plane },
      { n: 2, r: 0.2 * k, size: 0.56 * k, y: 1.08 * k, tone: P.planeLight },
    ],
    seed,
  );
}

// A flowering cherry: a short dark trunk forking into two limbs under a low, wide, flat crown with blossom on top.
function sakura(g: THREE.Group, k: number, seed: number): void {
  const H = 1.35 * k;
  trunk(g, 0, 0, 0.13, H + 0.05, P.barkDark);
  for (const sx of [-1, 1]) {
    const limb = put(g, G.box(0.08, 0.7 * k, 0.08), mat(P.barkDark), [sx * 0.15 * k, TOP + H + 0.28 * k, 0], { name: "plant.limb" });
    limb.rotation.z = -sx * 0.5;
  }
  const blocks = crown(
    g,
    [0, TOP + H + 0.5 * k, 0],
    [
      { n: 7, r: 0.78 * k, size: 0.56 * k, y: 0, flat: 0.55, tone: P.cherryLeaf },
      { n: 3, r: 0.36 * k, size: 0.6 * k, y: 0.16 * k, flat: 0.55, tone: P.cherryLeafLight },
      { n: 1, r: 0, size: 0.5 * k, y: 0.36 * k, flat: 0.6, tone: P.cherryLeafLight },
    ],
    seed,
    0.3,
  );
  const petals = [mat(P.blossom), mat(P.blossomPale)];
  blocks.forEach((b, i) => {
    const geo = b.geometry as THREE.BufferGeometry;
    geo.computeBoundingBox();
    const top = b.position.y + geoBox(geo).max.y;
    for (let j = 0; j < 2; j++)
      bloom(
        put(g, G.box(0.13, 0.07, 0.13), petals[(i + j) % 2], [b.position.x + (rnd(seed, i * 3 + j) - 0.5) * 0.22, top + 0.02 - 0.03 * j, b.position.z + (rnd(seed, i * 5 + j) - 0.5) * 0.22], {
          name: "plant.blossom",
          rot: [0, rnd(seed, i + j) * 1.5, 0],
        }),
      );
  });
}

// An Italian cypress: a slim column of stacked, narrowing blocks.
function servi(g: THREE.Group, k: number, seed: number): void {
  trunk(g, 0, 0, 0.1, 0.36, P.barkDark);
  const steps: [number, number][] = [
    [0.6, 1.05],
    [0.52, 1.0],
    [0.42, 0.9],
    [0.3, 0.7],
    [0.16, 0.36],
  ];
  let y = TOP + 0.3;
  steps.forEach(([w, h], i) => {
    leaf(
      put(g, G.bev(w * k, h * k, w * k, 0.03), mat(i % 2 ? P.cypress : P.cypressDeep), [(rnd(seed, i) - 0.5) * 0.02, y + (h * k) / 2, (rnd(seed, i + 3) - 0.5) * 0.02], {
        name: "plant.crown",
        rot: [0, i * 0.18, 0],
      }),
    );
    y += h * k - 0.07;
  });
}

// A birch clump: three pale stems with dark bands, leaning apart, each carrying a small loose crown.
function hus(g: THREE.Group, k: number, seed: number): void {
  const pale = mat(P.birch);
  const band = mat(P.birchBand);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    const dx = Math.cos(a) * 0.13;
    const dz = Math.sin(a) * 0.13;
    const h = (2.3 + 0.6 * rnd(seed, i + 3) + (i === 0 ? 0.5 : 0)) * k;
    const lean = 0.48;
    const stem = put(g, G.box(0.075, h, 0.075), pale, [dx * 2.2, TOP - 0.01 + h / 2, dz * 2.2], { name: "plant.trunk" });
    stem.rotation.set(dz * lean, 0, -dx * lean);
    for (let m = 0; m < 4; m++) put(stem, G.box(0.083, 0.025, 0.083), band, [0, -h / 2 + 0.35 + m * 0.48, 0], { name: "plant.trunk.band" });
    const top = new THREE.Vector3(0, h / 2, 0).applyEuler(stem.rotation).add(stem.position);
    crown(
      g,
      [top.x, top.y - 0.35 * k, top.z],
      [
        { n: 3, r: 0.22 * k, size: 0.4 * k, y: 0, tone: i % 2 ? P.birchLeaf : P.birchLeafLight },
        { n: 1, r: 0, size: 0.38 * k, y: 0.3 * k, tone: i % 2 ? P.birchLeafLight : P.birchLeaf },
      ],
      seed + i * 13,
      a,
    );
  }
}

// A stone pine: a tall, slightly leaning bare trunk under a broad, flat umbrella.
function fistik(g: THREE.Group, k: number, seed: number): void {
  const H = 3.3 * k;
  const t = trunk(g, 0, 0, 0.18, H + 0.2, P.barkWarm);
  t.rotation.z = 0.05;
  const lean = -Math.sin(0.05) * (H / 2);
  crown(
    g,
    [lean * 2, TOP + H, 0],
    [
      { n: 8, r: 0.98 * k, size: 0.68 * k, y: 0, flat: 0.42, tone: P.pineDeep },
      { n: 4, r: 0.46 * k, size: 0.7 * k, y: 0.12 * k, flat: 0.42, tone: P.pine },
      { n: 1, r: 0, size: 0.8 * k, y: 0.26 * k, flat: 0.38, tone: P.pineLight },
    ],
    seed,
  );
}

const TREES: Record<Species, (g: THREE.Group, k: number, seed: number) => void> = { cinar, sakura, servi, hus, fistik };

// What grows at a specimen's foot, so the tree stands in a planted bed of its own character rather than bare soil.
const FOOT: Record<Species, { cover: string[]; edge: string[]; bloom: string }> = {
  cinar: {
    cover: [P.cover, P.coverDeep],
    edge: [P.grassBlue, P.grass],
    bloom: P.white,
  },
  sakura: {
    cover: [P.coverSilver, P.cover],
    edge: [P.grass, P.grassBlue],
    bloom: P.rose,
  },
  servi: {
    cover: [P.coverDeep, P.cover],
    edge: [P.grassStraw, P.grassTall],
    bloom: P.lavender,
  },
  hus: {
    cover: [P.cover, P.coverSilver],
    edge: [P.grassBlue, P.grassStraw],
    bloom: P.white,
  },
  fistik: {
    cover: [P.coverDeep, P.coverSilver],
    edge: [P.grassStraw, P.grassTall],
    bloom: P.gold,
  },
};

// A specimen tree in its own bed: ground cover and grass at its foot, a drift of flowers to one side and a warm
// uplight in the front curb.
function specimen(kind: Species): (s: Size) => THREE.Group {
  return (s) => {
    const g = new THREE.Group();
    const a = bed(g, s);
    const f = FOOT[kind];
    const w = a.x1 - a.x0;
    const side = s.variant % 2 ? 1 : -1;
    const half = Math.max(0.3, w * 0.32);
    cover(g, { x0: -0.25, x1: 0.25, z0: a.z0, z1: a.z1 }, f.cover, s.variant + 3);
    perennials(g, side > 0 ? { x0: 0.25, x1: 0.25 + half, z0: a.z0, z1: a.z1 } : { x0: -0.25 - half, x1: -0.25, z0: a.z0, z1: a.z1 }, 0.3, f.bloom, s.variant + 5);
    if (side > 0) {
      grasses(g, { x0: a.x0, x1: -0.25, z0: a.z0, z1: a.z1 }, 0.34, f.edge, s.variant + 9);
      if (a.x1 > 0.25 + half + 0.1) cover(g, { x0: 0.25 + half, x1: a.x1, z0: a.z0, z1: a.z1 }, f.cover, s.variant + 11);
    } else {
      grasses(g, { x0: 0.25, x1: a.x1, z0: a.z0, z1: a.z1 }, 0.34, f.edge, s.variant + 9);
      if (a.x0 < -0.25 - half - 0.1) cover(g, { x0: a.x0, x1: -0.25 - half, z0: a.z0, z1: a.z1 }, f.cover, s.variant + 11);
    }
    TREES[kind](g, kind === "servi" ? 1 : 1 + 0.07 * (s.variant % 3), s.variant * 11 + 5);
    put(g, G.box(0.18, 0.04, 0.05), mat(T.lamp, true), [0, BED.rim + 0.02, s.d / 2 - BED.curb / 2], { name: "glow.uplight" });
    return g;
  };
}

// ---- beds ----------------------------------------------------------------------------------------------------

// Colour schemes for the beds, three colours each: back spikes, then two perennials. Named so the plan picks them.
export const SCHEMES: Record<string, [string, string, string]> = {
  gul: [P.violet, P.rose, P.white],
  altin: [P.lavender, P.gold, P.coral],
  deniz: [P.iris, P.sky, P.white],
  mercan: [P.violet, P.coral, P.gold],
  kar: [P.lavender, P.white, P.rose],
  gun: [P.iris, P.gold, P.white],
};

// A layered border: tall back planting (grass, clipped shrubs or spikes by drift), perennials in drifts in the middle,
// ground cover and fine grass at the front. The front steps back in places to a strip of stone, so the bed's planted
// outline is angular rather than a straight band.
function border(scheme: string): (s: Size) => THREE.Group {
  const pal = SCHEMES[scheme];
  return (s) => {
    const g = new THREE.Group();
    const a = bed(g, s);
    const depth = a.z1 - a.z0;
    const z1 = a.z0 + depth * 0.4;
    const z2 = a.z0 + depth * 0.72;
    const v = s.variant;
    drifts(a.x0, a.x1, v * 3 + scheme.length, 0.6, 1.2).forEach(([x0, x1], i) => {
      const kind = (i + v) % 3;
      if (kind === 0) grasses(g, { x0, x1, z0: a.z0, z1 }, 0.85, [P.grassTall, P.grassStraw], v * 5 + i);
      else if (kind === 1) shrubs(g, { x0, x1, z0: a.z0, z1 }, 0.5, [P.box, P.boxLight], v * 7 + i);
      else spikes(g, { x0, x1, z0: a.z0 + 0.03, z1 }, 0.66, pal[0], v * 9 + i);
    });
    drifts(a.x0, a.x1, v * 5 + 2, 0.5, 1.0).forEach(([x0, x1], i) => perennials(g, { x0, x1, z0: z1, z1: z2 }, 0.34 + 0.12 * rnd(v, i + 20), pal[1 + (i % 2)], v * 11 + i));
    drifts(a.x0, a.x1, v * 7 + 3, 0.5, 1.1).forEach(([x0, x1], i) => {
      const k = (i + v) % 3;
      if (k === 0) cover(g, { x0, x1, z0: z2, z1: a.z1 }, [P.cover, P.coverSilver], v * 13 + i);
      else if (k === 1) grasses(g, { x0, x1, z0: z2, z1: a.z1 }, 0.24, [P.grassBlue, P.grass], v * 17 + i, 0.22);
      else put(g, G.box(x1 - x0 - 0.04, 0.03, a.z1 - z2), mat(T.stone), [(x0 + x1) / 2, TOP + 0.005, (z2 + a.z1) / 2], { name: "bed.step" });
    });
    return g;
  };
}

// A two-sided bed for a median or a free-standing run, seen from both long sides: a spine of tall grass, clipped
// shrubs or flower spikes along the middle, perennial drifts either side of it and ground cover or fine grass along
// both curbs.
function islandBorder(scheme: string): (s: Size) => THREE.Group {
  const pal = SCHEMES[scheme];
  return (s) => {
    const g = new THREE.Group();
    const a = bed(g, s);
    const depth = a.z1 - a.z0;
    const mid = (a.z0 + a.z1) / 2;
    const spine = depth * 0.17;
    const edge = depth * 0.22;
    const v = s.variant;
    drifts(a.x0, a.x1, v * 3 + scheme.length + 1, 0.6, 1.2).forEach(([x0, x1], i) => {
      const kind = (i + v) % 3;
      const band = { x0, x1, z0: mid - spine, z1: mid + spine };
      if (kind === 0) grasses(g, band, 0.85, [P.grassTall, P.grassStraw], v * 5 + i, 0.34);
      else if (kind === 1) shrubs(g, band, 0.5, [P.box, P.boxLight], v * 7 + i);
      else spikes(g, band, 0.66, pal[0], v * 9 + i, 0.3);
    });
    for (const side of [-1, 1]) {
      const inner = side < 0 ? [a.z0 + edge, mid - spine] : [mid + spine, a.z1 - edge];
      const outer = side < 0 ? [a.z0, a.z0 + edge] : [a.z1 - edge, a.z1];
      drifts(a.x0, a.x1, v * 5 + 2 + side, 0.5, 1.0).forEach(([x0, x1], i) =>
        perennials(g, { x0, x1, z0: inner[0], z1: inner[1] }, 0.34 + 0.1 * rnd(v, i + 20 + side), pal[1 + ((i + (side > 0 ? 1 : 0)) % 2)], v * 11 + i + side * 7, 0.36),
      );
      drifts(a.x0, a.x1, v * 7 + 3 + side, 0.5, 1.1).forEach(([x0, x1], i) => {
        if ((i + v + side) % 2) cover(g, { x0, x1, z0: outer[0], z1: outer[1] }, [P.cover, P.coverSilver], v * 13 + i + side);
        else grasses(g, { x0, x1, z0: outer[0], z1: outer[1] }, 0.24, [P.grassBlue, P.grass], v * 17 + i + side, 0.3);
      });
    }
    return g;
  };
}

// What a venue still to come shows on its own floor: one raised, stone-walled island planted in layers, with the
// venue's name pylon and one specimen tree of the venue's species. The beds and lamps framing it are separate pieces.
export const SOON: Record<string, { species: Species; scheme: string }> = {
  kafe: { species: "cinar", scheme: "altin" },
  park: { species: "sakura", scheme: "gul" },
  kamp: { species: "hus", scheme: "mercan" },
  plaj: { species: "fistik", scheme: "deniz" },
  galeri: { species: "servi", scheme: "kar" },
};

function soonIsland(venue: string): (s: Size) => THREE.Group {
  const { species, scheme } = SOON[venue] ?? SOON.kafe;
  const pal = SCHEMES[scheme];
  return (s) => {
    const g = new THREE.Group();
    const I = L.island;
    put(g, G.bev(s.w, I.wall, s.d, 0.02), mat(T.stone), [0, I.wall / 2, 0], { name: "island.wall" });
    // The rim: a frame of four bars standing proud of the soil, which fills the opening just below its top.
    const r = I.rim;
    const inset = 0.004;
    for (const z of [-1, 1]) put(g, G.box(s.w - inset * 2, r.h, r.w), mat(T.stoneDeep), [0, I.wall + r.h / 2 - r.sink, z * (s.d / 2 - inset - r.w / 2)], { name: "island.planter.rim" });
    for (const x of [-1, 1]) put(g, G.box(r.w, r.h, s.d - inset * 2 - r.w * 2), mat(T.stoneDeep), [x * (s.w / 2 - inset - r.w / 2), I.wall + r.h / 2 - r.sink, 0], { name: "island.planter.rim" });
    const soilTop = I.wall + r.h - r.sink - 0.012;
    put(g, G.box(s.w - inset * 2 - r.w * 2, soilTop - I.wall + 0.01, s.d - inset * 2 - r.w * 2), mat(T.mulch), [0, (I.wall - 0.01 + soilTop) / 2, 0], { name: "island.planter.soil" }).userData.season =
      "ground";
    // The planting stands on the soil: built at bed level, then lifted as one.
    const p = new THREE.Group();
    p.position.y = soilTop - TOP;
    g.add(p);
    const ix = s.w / 2 - r.w - 0.03;
    const iz = s.d / 2 - r.w - 0.03;
    const ring = Math.min(0.4, ix * 0.16);
    const band = Math.min(0.45, ix * 0.18);
    // Outer ring: ground cover and fine grass, alternating by side.
    const sides: Area[] = [
      { x0: -ix, x1: ix, z0: iz - ring, z1: iz },
      { x0: -ix, x1: ix, z0: -iz, z1: -iz + ring },
      { x0: -ix, x1: -ix + ring, z0: -iz + ring, z1: iz - ring },
      { x0: ix - ring, x1: ix, z0: -iz + ring, z1: iz - ring },
    ];
    sides.forEach((a, k) => (k % 2 ? grasses(p, a, 0.24, [P.grassBlue, P.grass], k + 3, 0.32) : cover(p, a, [P.cover, P.coverSilver], k + 5)));
    // Second ring: perennial drifts in the scheme's colours, spikes on the back side.
    const jx = ix - ring;
    const jz = iz - ring;
    const second: Area[] = [
      { x0: -jx, x1: jx, z0: jz - band, z1: jz },
      { x0: -jx, x1: jx, z0: -jz, z1: -jz + band },
      { x0: -jx, x1: -jx + band, z0: -jz + band, z1: jz - band },
      { x0: jx - band, x1: jx, z0: -jz + band, z1: jz - band },
    ];
    second.forEach((a, k) => (k === 1 ? spikes(p, a, 0.62, pal[0], 41, 0.3) : perennials(p, a, 0.36, pal[1 + (k % 2)], 50 + k, 0.34)));
    // The core: tall grass behind, low cover in front, the tree at the back and the pylon to the front.
    const kx = jx - band;
    const kz = jz - band;
    grasses(p, { x0: -kx, x1: kx, z0: -kz, z1: -0.1 }, 0.8, [P.grassTall, P.grassStraw], 61, 0.42);
    cover(p, { x0: -kx, x1: kx, z0: 0.35, z1: kz }, [P.coverDeep, P.cover], 63);
    const t = new THREE.Group();
    t.position.set(-kx * 0.4, 0, -kz * 0.45);
    p.add(t);
    TREES[species](t, species === "servi" ? 1.15 : 1.1, 77);
    const S = BED.sign;
    const px = kx * 0.35;
    const pz = kz * 0.55;
    const h = S.height + 0.4;
    put(g, G.bev(0.5, h, 0.5, 0.02), mat(T.signFrame), [px, soilTop - 0.01 + h / 2, pz], { name: "pylon.body" });
    for (const [x, z] of [
      [0, 0.251],
      [0.251, 0],
      [0, -0.251],
      [-0.251, 0],
    ])
      put(g, G.box(Math.abs(z) > 0 ? 0.32 : 0.01, S.band * 2, Math.abs(x) > 0 ? 0.32 : 0.01), mat(T.venues[venue] ?? T.hullLight, true), [px + x, soilTop + S.height + 0.05, pz + z], {
        name: "glow.pylon.band",
      });
    put(g, G.box(0.2, 0.04, 0.05), mat(T.lamp, true), [t.position.x, I.wall + r.h - r.sink + 0.02, s.d / 2 - inset - r.w / 2], { name: "glow.uplight" });
    return g;
  };
}

// A meadow for the quieter roads between venues: grasses in two tones swaying over sparse flower spikes.
function meadow(scheme: string): (s: Size) => THREE.Group {
  const pal = SCHEMES[scheme];
  return (s) => {
    const g = new THREE.Group();
    const a = bed(g, s);
    const mid = a.z0 + (a.z1 - a.z0) * 0.55;
    const v = s.variant;
    drifts(a.x0, a.x1, v * 9 + scheme.length, 0.7, 1.4).forEach(([x0, x1], i) => {
      grasses(g, { x0, x1, z0: a.z0, z1: mid }, 0.55 + 0.25 * rnd(v, i), i % 2 ? [P.grassStraw, P.grassTall] : [P.grass, P.grassBlue], v * 3 + i, 0.3);
      if ((i + v) % 3 === 0) spikes(g, { x0: x0 + 0.05, x1: x1 - 0.05, z0: mid, z1: a.z1 }, 0.46, pal[i % 3], v * 5 + i);
      else if ((i + v) % 3 === 1) perennials(g, { x0, x1, z0: mid, z1: a.z1 }, 0.28, pal[(i + 1) % 3], v * 5 + i);
      else cover(g, { x0, x1, z0: mid, z1: a.z1 }, [P.coverDeep, P.cover], v * 7 + i);
    });
    return g;
  };
}

// A gravel garden: pale gravel, angular boulders, a clump of tall grass and a row of low succulents.
function gravel(s: Size): THREE.Group {
  const g = new THREE.Group();
  const a = bed(g, s, T.gravelBed);
  const v = s.variant;
  const n = 2 + (v % 2);
  for (let i = 0; i < n; i++) {
    const w = 0.26 + 0.2 * rnd(v, i);
    const x = a.x0 + 0.5 + ((i + 0.5) * (a.x1 - a.x0 - 1.0)) / n;
    put(g, G.bev(w, w * 0.5, w * 0.7, 0.03), mat(i % 2 ? T.stoneDeep : T.stone), [x, TOP - 0.01 + w * 0.25, a.z0 + 0.1 + (a.z1 - a.z0 - 0.2) * rnd(v, i + 5)], {
      name: "gravel.boulder",
      rot: [0, rnd(v, i + 9) * 1.4, 0],
    });
  }
  grasses(g, { x0: a.x0, x1: a.x0 + 0.45, z0: a.z0, z1: a.z0 + 0.45 }, 0.8, [P.grassStraw, P.grassTall], v + 2, 0.2);
  for (let i = 0; i < 5; i++) {
    const x = a.x1 - 0.12 - i * 0.2;
    leaf(put(g, G.bev(0.13, 0.08, 0.13, 0.02), mat(i % 2 ? P.succulent : P.succulentRose), [x, TOP - 0.005 + 0.04, a.z1 - 0.12 - 0.12 * (i % 2)], { name: "plant.succulent", rot: [0, i * 0.4, 0] }));
  }
  return g;
}

// A seating niche: a bench on a stone pad facing the road, under a light pergola with a climber up its back posts and
// grass behind the bench.
function niche(s: Size): THREE.Group {
  const g = new THREE.Group();
  const a = bed(g, s);
  const B = BED.bench;
  const PG = L.pergola;
  const back = 0.26;
  const pad: Area = { x0: a.x0, x1: a.x1, z0: a.z0 + back, z1: a.z1 };
  put(g, G.box(pad.x1 - pad.x0, 0.03, pad.z1 - pad.z0), mat(T.stone), [0, TOP + 0.005, (pad.z0 + pad.z1) / 2], { name: "niche.pad" });
  const seat = TOP + 0.02;
  const bw = Math.min(B.w, a.x1 - a.x0 - 0.5);
  const bz = pad.z0 + B.d / 2 + 0.02;
  for (const x of [-1, 1]) {
    put(g, G.box(0.06, B.seat, B.d * 0.86), mat(T.steel), [x * (bw / 2 - B.legInset), seat + B.seat / 2, bz], { name: "bench.leg" });
    put(g, G.box(0.06, B.back - B.seat, 0.06), mat(T.steel), [x * (bw / 2 - B.legInset), seat + B.seat + (B.back - B.seat) / 2, bz - B.d / 2 + 0.05], { name: "bench.leg" });
  }
  for (let k = 0; k < 4; k++) put(g, G.box(bw, B.slat, 0.09), mat(T.wood), [0, seat + B.seat + B.slat / 2, bz - B.d / 2 + 0.08 + k * 0.105], { name: "bench.slat" });
  for (let k = 0; k < 3; k++) put(g, G.box(bw, 0.075, B.slat), mat(T.wood), [0, seat + B.seat + 0.15 + k * 0.105, bz - B.d / 2 + 0.03], { name: "bench.back" });
  const px = a.x1 - PG.post / 2 - 0.012;
  const zs = [a.z0 + PG.post / 2 + 0.012, a.z1 - PG.post / 2 - 0.012];
  for (const x of [-px, px]) for (const z of zs) put(g, G.box(PG.post, PG.height, PG.post), mat(T.wood), [x, TOP - 0.01 + PG.height / 2, z], { name: "pergola.post" });
  const top = TOP - 0.01 + PG.height;
  for (const z of zs) put(g, G.box(px * 2 + 0.3, PG.beam, PG.post * 0.7), mat(T.woodDeep), [0, top + PG.beam / 2, z], { name: "pergola.beam" });
  const n = Math.max(4, Math.round((px * 2) / 0.28));
  for (let i = 0; i <= n; i++) put(g, G.box(0.045, 0.06, zs[1] - zs[0] + 0.32), mat(T.wood), [-px + (i * px * 2) / n, top + PG.beam + 0.03, (zs[0] + zs[1]) / 2], { name: "pergola.slat" });
  put(g, G.box(px * 2 - 0.3, 0.02, 0.03), mat(T.lamp, true), [0, top - 0.01, zs[1] - PG.post / 2 - 0.015], { name: "glow.pergola" });
  // The climber: leafy blocks up the back posts and along the back beam.
  for (const x of [-px, px])
    for (let k = 0; k < 5; k++)
      leaf(put(g, G.box(0.15, 0.24, 0.12), mat(k % 2 ? P.climber : P.climberLight), [x + (k % 2 ? 0.04 : -0.04), TOP + 0.25 + k * 0.4, zs[0] + 0.07], { name: "plant.climber" }));
  for (let k = 0; k < 6; k++)
    leaf(put(g, G.box(0.3, 0.12, 0.16), mat(k % 2 ? P.climber : P.climberLight), [-px + 0.3 + (k * (px * 2 - 0.6)) / 5, top + PG.beam + 0.1, zs[0] + 0.02 * (k % 2)], { name: "plant.climber" }));
  grasses(
    g,
    {
      x0: a.x0 + PG.post,
      x1: a.x1 - PG.post,
      z0: a.z0,
      z1: a.z0 + back - 0.03,
    },
    0.4,
    [P.grassBlue, P.grass],
    s.variant + 40,
    0.26,
  );
  return g;
}

// A water rill: a stone channel with water below its lip, low weirs along it, a light under the front lip and iris
// at both ends.
function rill(s: Size): THREE.Group {
  const g = new THREE.Group();
  const a = bed(g, s);
  const R = L.rill;
  const x0 = a.x0 + 0.3;
  const x1 = a.x1 - 0.3;
  const len = x1 - x0;
  const half = R.width / 2;
  const cz = (a.z0 + a.z1) / 2 + 0.04;
  const top = TOP + R.height;
  put(g, G.box(len + R.wall * 2, R.height - 0.05, R.width + R.wall * 2), mat(T.stoneDeep), [(x0 + x1) / 2, TOP - 0.01 + (R.height - 0.04) / 2, cz], { name: "rill.body" });
  for (const z of [-1, 1]) put(g, G.box(len + R.wall * 2 + 0.044, 0.06, R.wall + 0.012), mat(T.stone), [(x0 + x1) / 2, top - 0.03, cz + z * (half + (R.wall + 0.012) / 2)], { name: "rill.lip" });
  for (const x of [-1, 1]) put(g, G.box(R.wall + 0.012, 0.06, R.width - 0.002), mat(T.stone), [(x0 + x1) / 2 + x * (len / 2 + (R.wall + 0.012) / 2), top - 0.03, cz], { name: "rill.lip" });
  put(g, G.box(len, 0.02, R.width - 0.002), mat(T.water), [(x0 + x1) / 2, top - 0.05, cz], { name: "rill.water" });
  for (let i = 1; i < 4; i++) put(g, G.box(0.04, 0.025, R.width - 0.004), mat(T.stone), [x0 + (len * i) / 4, top - 0.035, cz], { name: "rill.weir" });
  put(g, G.box(len - 0.1, 0.015, 0.012), mat(T.hullLight, true), [(x0 + x1) / 2, top - 0.075, cz + half + R.wall + 0.006], { name: "glow.rill" });
  for (const [ex0, ex1] of [
    [a.x0, x0 - R.wall - 0.02],
    [x1 + R.wall + 0.02, a.x1],
  ])
    spikes(g, { x0: ex0, x1: ex1, z0: a.z0, z1: a.z1 }, 0.58, P.iris, Math.round(ex0 * 10) + 30);
  cover(g, { x0, x1, z0: a.z0, z1: cz - half - R.wall - 0.02 }, [P.coverDeep, P.cover], 5);
  if (a.z1 - (cz + half + R.wall + 0.03) > 0.08) cover(g, { x0, x1, z0: cz + half + R.wall + 0.03, z1: a.z1 }, [P.cover, P.coverSilver], 7);
  return g;
}

// A low stone seat wall along the road's edge with planting rising behind it.
function seatWall(scheme: string): (s: Size) => THREE.Group {
  const pal = SCHEMES[scheme];
  return (s) => {
    const g = new THREE.Group();
    const a = bed(g, s);
    const W = L.seatWall;
    const wz = s.d / 2 - 0.012 - W.depth / 2;
    put(g, G.bev(a.x1 - a.x0 + 0.06, W.height, W.depth, 0.01), mat(T.stone), [0, W.height / 2, wz], { name: "wall.body" });
    put(g, G.bev(a.x1 - a.x0 + 0.1, 0.05, W.depth + 0.05, 0.008), mat(T.wood), [0, W.height + 0.025, wz], { name: "wall.seat" });
    put(g, G.box(a.x1 - a.x0 - 0.3, 0.015, 0.012), mat(T.lamp, true), [0, W.height - 0.07, wz + W.depth / 2 + 0.006], { name: "glow.wall" });
    const behind = wz - W.depth / 2 - 0.03;
    const v = s.variant;
    drifts(a.x0, a.x1, v + 60 + scheme.length, 0.45, 0.85).forEach(([x0, x1], i) => {
      const k = (i + v) % 3;
      if (k === 0) spikes(g, { x0, x1, z0: a.z0, z1: behind }, 0.72, pal[0], v + i);
      else if (k === 1) perennials(g, { x0, x1, z0: a.z0, z1: behind }, 0.55, pal[1 + (i % 2)], v + i + 9);
      else grasses(g, { x0, x1, z0: a.z0, z1: behind }, 0.8, [P.grassTall, P.grassStraw], v + i + 3);
    });
    return g;
  };
}

// A lamp standing in a short bed of ground cover.
function lamp(s: Size): THREE.Group {
  const g = new THREE.Group();
  const a = bed(g, s);
  cover(g, { x0: a.x0, x1: a.x1, z0: a.z0, z1: -0.16 }, [P.coverDeep, P.cover], s.variant + 2);
  cover(g, { x0: a.x0, x1: a.x1, z0: 0.16, z1: a.z1 }, [P.cover, P.coverSilver], s.variant + 4);
  const LB = BED.lamp;
  const glow = 0.16;
  put(g, G.bev(0.24, 0.22, 0.24, 0.01), mat(T.steel), [0, TOP - 0.01 + 0.11, 0], { name: "lamp.base" });
  put(g, G.bev(LB.post * 2, LB.height - glow, LB.post * 2, 0.006), mat(T.steel), [0, TOP + (LB.height - glow) / 2, 0], { name: "lamp.post" });
  put(g, G.box(LB.head, glow, LB.head), mat(T.lamp, true), [0, TOP + LB.height - glow / 2, 0], { name: "glow.lamp.diffuser" });
  put(g, G.bev(LB.head + 0.06, 0.05, LB.head + 0.06, 0.008), mat(T.steel), [0, TOP + LB.height + 0.025, 0], { name: "lamp.cap" });
  return g;
}

// Station planting shifts only slightly with the season.
export function soft(build: (s: Size) => THREE.Group): (s: Size) => THREE.Group {
  return (s) => {
    const g = build(s);
    g.traverse((o) => {
      if (o.userData.season) o.userData.soft = STATION.season;
    });
    return g;
  };
}

const SCHEME_NAMES = Object.keys(SCHEMES);
function each<K extends string>(base: string, build: (k: K) => (s: Size) => THREE.Group, keys: readonly K[], variants: number): Record<string, ModelSpec> {
  return Object.fromEntries(keys.map((k) => [`${base}:${k}`, { build: build(k), front: "south", variants } satisfies ModelSpec]));
}

const RAW: Record<string, ModelSpec> = {
  ...each("istasyon tarhi", border, SCHEME_NAMES, 3),
  ...each("istasyon cayiri", meadow, SCHEME_NAMES, 3),
  ...each("istasyon ada tarhi", islandBorder, SCHEME_NAMES, 3),
  ...each("istasyon yakinda adasi", soonIsland, Object.keys(T.venues), 1),
  ...each("istasyon oturma duvari", seatWall, SCHEME_NAMES, 2),
  ...each("istasyon ornek agaci", specimen, SPECIES, 2),
  "istasyon cakil bahcesi": { build: gravel, front: "south", variants: 3 },
  "istasyon pergola banki": { build: niche, front: "south", variants: 2 },
  "istasyon su kanali": { build: rill, front: "south" },
  "istasyon lambasi": { build: lamp, front: "south", variants: 2 },
};

export const DECOR: Record<string, ModelSpec> = Object.fromEntries(Object.entries(RAW).map(([k, v]) => [k, { ...v, build: soft(v.build) }]));
export const ITEMS: Record<string, ModelSpec> = {};
