import * as THREE from "three";
import { G, foliage, mat as kitMat, put } from "../items/kit";
import type { ModelSpec, Size } from "../items/spec";
import { BED, STATION } from "./rules";
import * as kafeModels from "./kafe/models";
import * as parkModels from "./park/models";
import * as restoranModels from "./restoran/models";
import * as barModels from "./barsokak/models";
import * as kampModels from "./kamp/models";
import * as galeriModels from "./galeri/models";
import * as plajModels from "./plaj/models";
import * as plajBuffetModels from "./plaj/buffet-models";
import * as landscape from "./landscape";
import { STATION_TONES as T } from "./theme";

// Street furniture and planting for the station roads. Every model is built from boxes, faces south (+z) and fills its footprint.
// Two surfaces only, one matte and one lit, both ones the house already draws: the station's pieces join the house's batches
// and add no draw call to any view of the house.
const MATTE = 0.6;
const LIT = { rough: 0.4, glow: 1.0 };
function mat(color: string, o: { glow?: number } = {}) {
  return o.glow ? kitMat(color, LIT) : kitMat(color, { rough: MATTE });
}
const curb = () => mat(T.curb);
const soil = () => mat(T.soil);
const mulch = () => mat(T.mulch);
const stone = () => mat(T.stone);
const stoneDeep = () => mat(T.stoneDeep);
const steel = () => mat(T.steel);
const steelLight = () => mat(T.steelLight);
const wood = () => mat(T.wood);
const planterShell = () => mat(T.planter);
const lampGlow = () => mat(T.lamp, { glow: 1 });
const leafTones = () => [mat(T.leafDeep), mat(T.leaf), mat(T.leafLight)];
const hedgeTones = () => [mat(T.hedge), mat(T.hedgeTop)];
const venueGlow = (venue: string) => mat(T.venues[venue] ?? T.hullLight, { glow: 1 });

const TOP = BED.base + BED.turf;

function bed(g: THREE.Group, s: Size): number {
  put(g, G.box(s.w - 0.04, BED.base, s.d - 0.04), soil(), [0, BED.base / 2, 0], { name: "bed.soil" });
  put(g, G.box(s.w - BED.curb * 2, BED.turf, s.d - BED.curb * 2), mulch(), [0, BED.base + BED.turf / 2, 0], { name: "bed.turf" }).userData.season = "ground";
  for (const z of [-1, 1]) put(g, G.bev(s.w, BED.rim, BED.curb, 0.012), curb(), [0, BED.rim / 2, z * (s.d / 2 - BED.curb / 2)], { name: "bed.curb" });
  for (const x of [-1, 1]) put(g, G.bev(BED.curb, BED.rim, s.d - BED.curb * 2, 0.012), curb(), [x * (s.w / 2 - BED.curb / 2), BED.rim / 2, 0], { name: "bed.curb" });
  return TOP;
}

// A venue's name pylon beside its gate, banded in the venue's colour.
function signFor(venue: string): (s: Size) => THREE.Group {
  return (s) => {
    const g = new THREE.Group();
    bed(g, s);
    const S = BED.sign;
    const frame = mat(T.signFrame);
    const face = mat(T.signFace);
    put(g, G.bev(S.w + 0.1, 0.08, S.d + 0.1, 0.01), frame, [0, TOP + 0.04, 0], { name: "sign.foot" });
    put(g, G.bev(S.w, S.height, S.d, 0.02), frame, [0, TOP + S.height / 2, 0], { name: "sign.body" });
    put(g, G.box(S.w - 0.08, S.height - 0.34, 0.012), face, [0, TOP + S.height / 2 + 0.06, S.d / 2 + 0.004], { name: "sign.face" });
    put(g, G.box(S.w - 0.16, S.band, 0.01), venueGlow(venue), [0, TOP + S.height - 0.32, S.d / 2 + 0.012], { name: "glow.sign.band" });
    for (let k = 0; k < 3; k++) put(g, G.box((S.w - 0.2) * (0.8 - k * 0.18), 0.035, 0.01), mat(T.signFrame, { glow: 1 }), [0, TOP + S.height - 0.62 - k * 0.14, S.d / 2 + 0.012], { name: "glow.sign.line" });
    return g;
  };
}

// The directory at the airlock landing: one band per venue in its colour, in walking order.
function directory(s: Size): THREE.Group {
  const g = new THREE.Group();
  bed(g, s);
  const S = BED.sign;
  const frame = mat(T.signFrame);
  const face = mat(T.signFace);
  const w = Math.min(s.w - 0.3, 0.8);
  put(g, G.bev(w + 0.1, 0.08, S.d + 0.1, 0.01), frame, [0, TOP + 0.04, 0], { name: "sign.foot" });
  put(g, G.bev(w, S.height + 0.2, S.d, 0.02), frame, [0, TOP + (S.height + 0.2) / 2, 0], { name: "sign.body" });
  put(g, G.box(w - 0.08, S.height - 0.2, 0.012), face, [0, TOP + (S.height + 0.2) / 2 + 0.05, S.d / 2 + 0.004], { name: "sign.face" });
  Object.keys(T.venues).forEach((v, k) => {
    put(g, G.box(0.08, 0.08, 0.01), venueGlow(v), [-w / 2 + 0.14, TOP + S.height - 0.15 - k * 0.3, S.d / 2 + 0.012], { name: "glow.sign.dot" });
    put(g, G.box(w - 0.4, 0.04, 0.01), mat(T.signFrame, { glow: 1 }), [0.06, TOP + S.height - 0.15 - k * 0.3, S.d / 2 + 0.012], { name: "glow.sign.line" });
  });
  return g;
}

// Hoops for a few bikes on a stone pad, the venue's colour on the end post.
function bikeRack(s: Size): THREE.Group {
  const g = new THREE.Group();
  bed(g, s);
  put(g, G.bev(s.w - 0.3, 0.025, s.d - 0.3, 0.006), stone(), [0, TOP + 0.012, 0], { name: "rack.pad" });
  const n = Math.max(2, Math.floor((s.w - 0.4) / 0.42));
  for (let i = 0; i < n; i++) {
    const x = -s.w / 2 + 0.2 + (i + 0.5) * ((s.w - 0.4) / n);
    for (const z of [-0.18, 0.18]) put(g, G.bev(0.04, 0.7, 0.04, 0.005), steelLight(), [x, TOP + 0.35, z], { name: "rack.post" });
    put(g, G.bev(0.04, 0.04, 0.4, 0.005), steelLight(), [x, TOP + 0.7, 0], { name: "rack.top" });
  }
  return g;
}

// Two of these frame each gate's threshold: a clipped hedge block on a stone plinth, a warm uplight at its road face.
function gateHedge(s: Size): THREE.Group {
  const g = new THREE.Group();
  put(g, G.bev(s.w, 0.22, s.d, 0.015), stone(), [0, 0.11, 0], { name: "plinth" });
  const tones = hedgeTones();
  put(g, G.bev(s.w - 0.06, 0.9, s.d - 0.12, 0.04), tones[0], [0, 0.22 + 0.45, 0], { name: "plant.hedge" }).userData.season = "leaf";
  put(g, G.bev(s.w - 0.1, 0.06, s.d - 0.16, 0.02), tones[1], [0, 0.22 + 0.93, 0], { name: "plant.hedge" }).userData.season = "leaf";
  put(g, G.box(s.w - 0.12, 0.012, 0.03), lampGlow(), [0, 0.06, s.d / 2 + 0.005], { name: "glow.plinth.band" });
  return g;
}

// The crossing's water basin: two stepped stone rims, water, and four square jets.
function basin(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = s.w;
  put(g, G.bev(w, 0.16, w, 0.02), stone(), [0, 0.08, 0], { name: "basin.step" });
  // A solid core to the water line and a rim of four walls above it, so the water sits inside the rim, below its top.
  const iw = w - 0.24;
  const t = 0.1;
  put(g, G.box(iw, 0.3, iw), stoneDeep(), [0, 0.15, 0], { name: "basin.core" });
  for (const z of [-1, 1]) put(g, G.box(iw, 0.12, t), stoneDeep(), [0, 0.36, z * (iw / 2 - t / 2)], { name: "basin.wall" });
  for (const x of [-1, 1]) put(g, G.box(t, 0.12, iw - t * 2), stoneDeep(), [x * (iw / 2 - t / 2), 0.36, 0], { name: "basin.wall" });
  put(g, G.box(iw - t * 2, 0.08, iw - t * 2), mat(T.water), [0, 0.34, 0], { name: "basin.water" });
  put(g, G.bev(0.34, 0.62, 0.34, 0.02), stone(), [0, 0.31, 0], { name: "basin.plinth" });
  for (const [x, z] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ])
    put(g, G.box(0.06, 0.22, 0.06), mat(T.glass), [x * (w / 2 - 0.42), 0.53, z * (w / 2 - 0.42)], { name: "basin.jet" });
  put(g, G.box(0.12, 0.3, 0.12), mat(T.glass), [0, 0.77, 0], { name: "basin.jet" });
  put(g, G.box(w - 0.5, 0.012, 0.03), mat(T.hullLight, { glow: 1 }), [0, 0.09, w / 2 - 0.12], { name: "glow.basin.strip" });
  return g;
}

// The vista at the west tee: a stone plinth with an abstract stack of offset cubes, lit from below.
function sculpture(s: Size): THREE.Group {
  const g = new THREE.Group();
  put(g, G.bev(s.w, 0.5, s.d, 0.02), stone(), [0, 0.25, 0], { name: "plinth" });
  const white = mat(T.sculpture);
  const gold = mat(T.sculptureAccent);
  const stack: [number, number, number, number, THREE.Material][] = [
    [0.62, 0.62, 0, 0, white],
    [0.48, 0.48, 0.12, -0.04, gold],
    [0.4, 0.4, -0.1, 0.06, white],
    [0.26, 0.5, 0.05, 0, gold],
  ];
  let y = 0.5;
  for (const [w, h, dx, dz, m] of stack) {
    put(g, G.bev(w, h, Math.min(w, s.d - 0.2), 0.015), m, [dx, y + h / 2, dz], { name: "sculpture.block" });
    y += h;
  }
  put(g, G.box(s.w - 0.2, 0.012, 0.03), lampGlow(), [0, 0.06, s.d / 2 + 0.005], { name: "glow.plinth.band" });
  return g;
}

// A dead end at the hull: a long bench facing the glass between two tall planters.
function viewpoint(s: Size): THREE.Group {
  const g = new THREE.Group();
  const B = BED.bench;
  const pw = 0.5;
  for (const x of [-1, 1]) {
    const cx = x * (s.w / 2 - pw / 2);
    put(g, G.bev(pw, 0.8, s.d - 0.1, 0.02), planterShell(), [cx, 0.4, 0], { name: "planter.body" });
    put(g, G.box(pw - 0.1, 0.02, s.d - 0.2), soil(), [cx, 0.81, 0], { name: "planter.soil" });
    foliage(g, [cx, 0.82, 0], 0.46, 7 + x, { name: "plant.shrub", tones: leafTones() });
  }
  const bw = s.w - pw * 2 - 0.2;
  const z = 0.1;
  for (const x of [-1, 1]) put(g, G.bev(0.08, B.seat, B.d * 0.9, 0.006), steel(), [x * (bw / 2 - 0.12), B.seat / 2, z], { name: "bench.leg" });
  for (let k = 0; k < 4; k++) put(g, G.bev(bw, B.slat, 0.09, 0.006), wood(), [0, B.seat, z - B.d / 2 + 0.08 + k * 0.105], { name: "bench.slat" });
  put(g, G.box(bw - 0.2, 0.012, 0.03), lampGlow(), [0, 0.06, z + B.d / 2 + 0.01], { name: "glow.bench.band" });
  return g;
}

// Station planting shifts only slightly with the season.
function soft(build: (s: Size) => THREE.Group): (s: Size) => THREE.Group {
  return (s) => {
    const g = build(s);
    g.traverse((o) => {
      if (o.userData.season) o.userData.soft = STATION.season;
    });
    return g;
  };
}

const VENUES = Object.keys(T.venues);

const RAW: Record<string, ModelSpec> = {
  "istasyon yon panosu": { build: directory, front: "south" },
  "istasyon bisiklet parki": { build: bikeRack, front: "south" },
  "istasyon havuzu": { build: basin, front: "south" },
  "istasyon kapi citi": { build: gateHedge, front: "south" },
  "istasyon heykeli": { build: sculpture, front: "south" },
  "istasyon seyir banki": { build: viewpoint, front: "south" },
  ...Object.fromEntries(VENUES.map((v) => [`istasyon tabelasi:${v}`, { build: signFor(v), front: "south" } satisfies ModelSpec])),
};

export const DECOR: Record<string, ModelSpec> = Object.fromEntries(Object.entries(RAW).map(([k, v]) => [k, { ...v, build: soft(v.build) }]));

export const ITEMS: Record<string, ModelSpec> = {};

/// Model groups the station registers on load; a venue adds its own { ITEMS, DECOR } module here.
export const GROUPS: { ITEMS: Record<string, ModelSpec>; DECOR: Record<string, ModelSpec> }[] = [{ ITEMS, DECOR }, landscape, kafeModels, restoranModels, barModels, parkModels, galeriModels, plajModels, plajBuffetModels, kampModels];
