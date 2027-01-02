import * as THREE from "three";
import { PLANTS, plantInfo, type PlantInfo } from "../garden/catalog";
import { TONES } from "../scene/theme";
import { G, blades, block, foliage, mat, put, type V3 } from "./kit";
import { FACET, prism, ring, rod, squareLathe, squarePot, stepHandle, voxel } from "./facets";
import type { ModelSpec, Size } from "./spec";
import { buildProp } from "../fx/props";
import { GH_PROPS } from "../fx/props/greenhouse";

export const GREENHOUSE_TONES = TONES.greenhouse;

export const GH_SOIL = "gh_soil";

const T = GREENHOUSE_TONES;

export const GH = {
  margin: 0.01,
  gap: 0.06,
  bed: { h: 0.62, cap: 0.03, capW: 0.07, post: 0.07, board: 4, inset: 0.03, soilDrop: 0.035, depthPad: 0.06 },
  rack: { w: 0.5, d: 0.34, h: 0.862, post: 0.024, shelves: [0.3, 0.834], slat: 0.022, z: 0.24 },
  crock: { x: 0.15, z: 0.1, r: 0.045, h: 0.11, gap: 0.03 },
  tool: {
    can: { x: 0.18, z: -0.08, r: 0.068, h: 0.15, spout: 0.19 },
    seeds: { x: 0.0, z: 0.12 },
    trug: { x: -0.105, z: -0.065 },
    pot: { x: -0.15, z: 0.09 },
  },
  label: { inset: 0.14, z: 0.36, h: 0.12, w: 0.07, stake: 0.18 },
  pots: {
    limon: { kind: "floor", r: 0.3, base: 0.22, h: 0.5, lift: 0.06 },
    gul: { kind: "plinth", plinth: 0.22, side: 0.38, r: 0.2, base: 0.15, h: 0.34 },
    orkide: { kind: "plinth", plinth: 0.62, side: 0.3, r: 0.115, base: 0.09, h: 0.17 },
    kaktus: { kind: "plinth", plinth: 0.52, side: 0.44, r: 0.21, base: 0.17, h: 0.12 },
  } as Record<string, { kind: "floor" | "plinth"; r: number; base: number; h: number; lift?: number; plinth?: number; side?: number }>,
  soilBelow: 0.03,
  tank: { plinth: 0.05, h: 0.92, d: 0.45, bands: [0.18, 0.6], tap: 0.24, pipe: 2.3 },
  bistro: { top: 0.72, side: 0.62, chair: { w: 0.4, seat: 0.45, back: 0.42 } },
  potStation: 1.6,
  deck: { h: 0.04, slats: 7, inset: 0.08, lip: 0.012 },
  decor: {
    can: { r: 0.068, h: 0.15, spout: 0.19 },
    shears: { len: 0.17 },
    trug: { w: 0.17, d: 0.13, h: 0.07 },
    pot: { r: 0.07, h: 0.1 },
  },
};

export type ToolName = "can" | "shears" | "trowel" | "trug" | "pot" | "seeds";

export type StationGeo = {
  plant: PlantInfo;
  bedX: number;
  bedLen: number;
  depth: number;
  rackX: number;
  soil: { x: number; y: number; z: number; rx: number; rz: number };
  tools: Record<ToolName, V3>;
};

const P = {
  cedar: () => mat(T.cedar, { rough: 0.62 }),
  cedarDeep: () => mat(T.cedarDeep, { rough: 0.66 }),
  cedarLight: () => mat(T.cedarLight, { rough: 0.58 }),
  soil: () => mat(T.soil, { rough: 0.97 }),
  soilDeep: () => mat(T.soilDeep, { rough: 0.98 }),
  terracotta: () => mat(T.terracotta, { rough: 0.78 }),
  terracottaDeep: () => mat(T.terracottaDeep, { rough: 0.8 }),
  glaze: () => mat(T.glaze, { rough: 0.28 }),
  sage: () => mat(T.glazeSage, { rough: 0.3 }),
  ink: () => mat(T.glazeInk, { rough: 0.3 }),
  brass: () => mat(T.brass, { rough: 0.3, metal: 0.75 }),
  copper: () => mat(T.copper, { rough: 0.32, metal: 0.7 }),
  copperDeep: () => mat(T.copperDeep, { rough: 0.38, metal: 0.65 }),
  steel: () => mat(T.steel, { rough: 0.3, metal: 0.8 }),
  steelDeep: () => mat(T.steelDeep, { rough: 0.4, metal: 0.6 }),
  iron: () => mat(T.iron, { rough: 0.5, metal: 0.4 }),
  wicker: () => mat(T.wicker, { rough: 0.85 }),
  wickerDeep: () => mat(T.wickerDeep, { rough: 0.88 }),
  burlap: () => mat(T.burlap, { rough: 0.95 }),
  burlapDeep: () => mat(T.burlapDeep, { rough: 0.95 }),
  hose: () => mat(T.hose, { rough: 0.5 }),
  slate: () => mat(T.slate, { rough: 0.7 }),
  chalk: () => mat(T.chalk, { rough: 0.8 }),
};

export function stationPlant(id: string): PlantInfo {
  return plantInfo(id) ?? PLANTS[0];
}

export function stationSpan(w: number): { bedX: number; bedLen: number; rackX: number } {
  const bedLen = w - GH.rack.w - GH.gap - 2 * GH.margin;
  return { bedLen, bedX: -(w / 2 - GH.margin - bedLen / 2), rackX: w / 2 - GH.margin - GH.rack.w / 2 };
}

export function potTop(id: string): number {
  const p = GH.pots[id];
  if (!p) return GH.bed.h - GH.bed.soilDrop;
  return (p.kind === "floor" ? (p.lift ?? 0) : (p.plinth ?? 0)) + p.h - GH.soilBelow;
}

export function stationGeo(id: string, w: number, d: number): StationGeo {
  const plant = stationPlant(id);
  const span = stationSpan(w);
  const bedX = span.bedX;
  const rackX = span.rackX;
  const depth = d - GH.bed.depthPad;
  const pot = GH.pots[plant.id];
  const R = GH.rack;
  const top = R.shelves[R.shelves.length - 1] + R.slat;
  const crock = (dx: number): V3 => [rackX + GH.crock.x + dx, top + GH.crock.h, R.z + GH.crock.z];
  const soil = pot
    ? { x: bedX, y: potTop(plant.id), z: 0, rx: pot.r * 0.86, rz: pot.r * 0.86 }
    : { x: bedX, y: GH.bed.h - GH.bed.soilDrop, z: 0, rx: span.bedLen / 2 - GH.bed.capW - 0.02, rz: depth / 2 - GH.bed.capW - 0.02 };
  return {
    plant,
    bedX,
    bedLen: span.bedLen,
    depth,
    rackX,
    soil,
    tools: {
      can: [rackX + GH.tool.can.x, top, R.z + GH.tool.can.z],
      seeds: [rackX + GH.tool.seeds.x, top, R.z + GH.tool.seeds.z],
      shears: crock(-GH.crock.gap / 2),
      trowel: crock(GH.crock.gap / 2),
      trug: [rackX + GH.tool.trug.x, top, R.z + GH.tool.trug.z],
      pot: [rackX + GH.tool.pot.x, top, R.z + GH.tool.pot.z],
    },
  };
}

export const TOOLS: ToolName[] = ["can", "seeds", "shears", "trowel", "trug", "pot"];

export const TOOL_PROP: Record<ToolName, string> = { can: "gh_can", seeds: "gh_seeds", shears: "gh_shears", trowel: "gh_trowel", trug: "gh_trug", pot: "gh_pot" };

export function toolRest(geo: StationGeo, t: ToolName): { grip: V3; rot: V3 } {
  const at = geo.tools[t];
  const C = GH_PROPS;
  const out = (x: number, y: number, z: number, rot: V3): { grip: V3; rot: V3 } => ({ grip: [at[0] + x, at[1] + y, at[2] + z], rot });
  if (t === "can") return out(0, C.can.grip + C.can.h, 0.01, [0, Math.PI, 0]);
  if (t === "seeds") return out(0, C.seeds.h * 0.72, 0, [0, 0, 0]);
  if (t === "shears" || t === "trowel") return out(0, t === "shears" ? 0.05 : 0.12, 0, [Math.PI / 2, 0, 0]);
  if (t === "trug") return out(0, C.trug.hang + C.trug.h, 0, [0, Math.PI / 2, 0]);
  return out(0, C.pot.h + 0.01, -0.06, [0, 0, 0]);
}

export function staticCan(name: string, spoutDir: number): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  const C = GH.decor.can;
  const body = P.copper();
  block(g, C.r * 1.9, C.h, C.r * 1.5, body, [0, 0, 0], { name });
  block(g, C.r * 1.9 + 0.01, 0.014, C.r * 1.5 + 0.01, P.copperDeep(), [0, 0, 0], { name });
  block(g, C.r * 1.8, 0.012, C.r * 1.4, P.brass(), [0, C.h - 0.006, 0], { name });
  stepHandle(g, 0.05, 0.055, 0.012, P.brass(), [-spoutDir * 0.02, C.h, 0], name);
  const len = C.spout;
  put(g, prism(0.008, 0.012, len), body, [spoutDir * (C.r + len * 0.38), C.h * 0.62, 0], { rot: [0, 0, -spoutDir * 0.95], name });
  put(g, prism(0.02, 0.015, 0.032), P.brass(), [spoutDir * (C.r + len * 0.78), C.h * 0.86, 0], { rot: [0, 0, -spoutDir * 0.95], name });
  return g;
}

export function staticShears(name: string): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  const S = GH.decor.shears;
  for (const sx of [-1, 1]) ring(g, 0.016, 0.008, 0.008, P.cedarDeep(), [sx * 0.016, -0.02, 0], name, [Math.PI / 2, 0, 0]);
  block(g, 0.012, S.len * 0.45, 0.006, P.steel(), [-0.006, -0.04 - S.len * 0.45, 0], { rot: [0, 0, -0.08], name });
  block(g, 0.012, S.len * 0.45, 0.006, P.steel(), [0.006, -0.04 - S.len * 0.45, 0.004], { rot: [0, 0, 0.08], name });
  return g;
}

export function staticTrowel(name: string): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  block(g, 0.026, 0.11, 0.026, P.cedarDeep(), [0, -0.13, 0], { name });
  block(g, 0.01, 0.03, 0.01, P.steelDeep(), [0, -0.16, 0], { name });
  block(g, 0.08, 0.07, 0.012, P.steel(), [0, -0.23, 0.006], { name });
  voxel(g, [0.057, 0.057, 0.012], P.steel(), [0, -0.235, 0.006], name, [0, 0, Math.PI / 4]);
  ring(g, 0.013, 0.006, 0.008, P.brass(), [0, -0.016, 0], name);
  return g;
}

export function staticTrug(name: string, fill?: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  const R = GH.decor.trug;
  block(g, R.w, R.h, R.d, P.wicker(), [0, 0, 0], { name });
  block(g, R.w * 0.86, 0.006, R.d * 0.8, P.wickerDeep(), [0, R.h - 0.012, 0], { sharp: true, name });
  stepHandle(g, R.w * 0.42, R.w * 0.42, 0.012, P.cedarDeep(), [0, R.h, 0], name);
  if (fill) for (let k = 0; k < 3; k++) voxel(g, [0.044, 0.04, 0.044], fill, [(k - 1) * 0.045, R.h + 0.012, (k % 2) * 0.02 - 0.01], name, [0, k * 0.4, 0]);
  return g;
}

export function staticPot(name: string, r = GH.decor.pot.r, h = GH.decor.pot.h): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  squarePot(g, r, r * 0.74, h, P.terracotta(), [0, 0, 0], name, true);
  block(g, r * 1.48, 0.008, r * 1.48, P.terracottaDeep(), [0, 0, 0], { sharp: true, name });
  ring(g, r, 0.016, 0.016, P.terracottaDeep(), [0, h + 0.004, 0], name);
  return g;
}

function plankBed(g: THREE.Group, x: number, len: number, depth: number): void {
  const B = GH.bed;
  const wood = [P.cedar(), P.cedarLight(), P.cedar(), P.cedarDeep()];
  const bh = (B.h - 0.02) / B.board;
  for (let k = 0; k < B.board; k++) {
    const y = 0.01 + k * bh;
    const m = wood[k % wood.length];
    block(g, len - 0.02, bh - 0.008, 0.035, m, [x, y, depth / 2 - 0.0175], { name: "gh_bed.board" });
    block(g, len - 0.02, bh - 0.008, 0.035, m, [x, y, -depth / 2 + 0.0175], { name: "gh_bed.board" });
    block(g, 0.035, bh - 0.008, depth - 0.07, m, [x - len / 2 + 0.0175, y, 0], { name: "gh_bed.board" });
    block(g, 0.035, bh - 0.008, depth - 0.07, m, [x + len / 2 - 0.0175, y, 0], { name: "gh_bed.board" });
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) block(g, B.post, B.h + B.cap / 2, B.post, P.cedarDeep(), [x + sx * (len / 2 - B.post / 2 + 0.005), 0, sz * (depth / 2 - B.post / 2 + 0.005)], { name: "gh_bed.post" });
  const capY = B.h;
  block(g, len + 0.02, B.cap, B.capW, P.cedarLight(), [x, capY, depth / 2 - B.capW / 2 + 0.01], { name: "gh_bed.rim" });
  block(g, len + 0.02, B.cap, B.capW, P.cedarLight(), [x, capY, -depth / 2 + B.capW / 2 - 0.01], { name: "gh_bed.rim" });
  block(g, B.capW, B.cap, depth - 2 * B.capW + 0.04, P.cedarLight(), [x - len / 2 + B.capW / 2 - 0.01, capY, 0], { name: "gh_bed.rim" });
  block(g, B.capW, B.cap, depth - 2 * B.capW + 0.04, P.cedarLight(), [x + len / 2 - B.capW / 2 + 0.01, capY, 0], { name: "gh_bed.rim" });
  block(g, len - 0.07, B.h - B.soilDrop - 0.02, depth - 0.07, P.soil(), [x, 0.02, 0], { sharp: true, name: GH_SOIL });
  for (let k = 0; k < 7; k++) {
    const u = ((k * 0.37) % 1) - 0.5;
    const v = ((k * 0.61) % 1) - 0.5;
    put(g, G.bev(0.05, 0.012, 0.035, 0.004), P.soilDeep(), [x + u * (len - 0.2), B.h - B.soilDrop + 0.004, v * (depth - 0.2)], { rot: [0, k, 0], name: "gh_bed.mulch" });
  }
}

function label(g: THREE.Group, x: number, z: number): void {
  const L = GH.label;
  put(g, G.box(0.012, L.stake, 0.008), P.cedarDeep(), [x, GH.bed.h - GH.bed.soilDrop + L.stake / 2 - 0.04, z], { name: "gh_bed.label" });
  block(g, L.w, L.h * 0.55, 0.012, P.slate(), [x, GH.bed.h - GH.bed.soilDrop + L.stake - 0.05, z + 0.004], { rot: [-0.25, 0, 0], name: "gh_bed.label" });
  const stripe = block(g, L.w * 0.7, 0.012, 0.004, mat(T.chalk, { rough: 0.6 }), [x, GH.bed.h - GH.bed.soilDrop + L.stake - 0.035, z + 0.012], { sharp: true, rot: [-0.25, 0, 0], name: "gh_bed.label" });
  stripe.userData.tints = PLANTS.map((p) => LABEL_TONE[p.id] ?? T.leaf);
}

const LABEL_TONE: Record<string, string> = {
  domates: T.tomato,
  cilek: T.strawberry,
  biber: T.pepper,
  marul: T.lettuce,
  nane: T.mintFlower,
  feslegen: T.basil,
  lale: T.tulipRed,
  aycicegi: T.sunPetal,
  limon: T.lemon,
  gul: T.rose,
  orkide: T.orchidLip,
  kaktus: T.cactusFlower,
};

export function potModel(id: string): THREE.Group {
  const g = new THREE.Group();
  const x = 0;
  const p = GH.pots[id];
  if (!p) return g;
  if (p.kind === "floor") {
    const lift = p.lift ?? 0;
    const side = 2 * (p.base + 0.03);
    block(g, side, 0.025, side, P.iron(), [x, lift - 0.035, 0], { name: "gh_pot.trolley" });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) voxel(g, [0.034, 0.034, 0.034], P.iron(), [x + sx * p.base * 0.64, 0.018, sz * p.base * 0.64], "gh_pot.caster");
    squareLathe(g, `gh.pot.${id}`, [[0, 0], [p.base, 0], [p.base + 0.01, 0.02], [p.r - 0.02, p.h - 0.05], [p.r, p.h - 0.05], [p.r, p.h], [p.r - 0.025, p.h], [p.r - 0.03, p.h - 0.04], [0, p.h - 0.04]], P.terracotta(), [x, lift, 0], "gh_pot.body");
    ring(g, p.r - 0.012, 0.024, 0.024, P.terracottaDeep(), [x, lift + p.h - 0.06 + 0.012, 0], "gh_pot.band");
    block(g, 2 * (p.r - 0.03), 0.01, 2 * (p.r - 0.03), P.soil(), [x, lift + p.h - GH.soilBelow - 0.01, 0], { sharp: true, name: GH_SOIL });
    return g;
  }
  const plinth = p.plinth ?? 0;
  const side = p.side ?? 0.36;
  block(g, side, plinth - 0.03, side, P.cedar(), [x, 0.03, 0], { name: "gh_pot.plinth" });
  block(g, side + 0.03, 0.03, side + 0.03, P.cedarDeep(), [x, 0, 0], { name: "gh_pot.plinth" });
  block(g, side + 0.03, 0.025, side + 0.03, P.cedarLight(), [x, plinth - 0.025, 0], { name: "gh_pot.plinth" });
  const glaze = id === "gul" ? P.glaze() : id === "orkide" ? P.ink() : P.sage();
  squareLathe(g, `gh.pot.${id}`, [[0, 0], [p.base, 0], [p.base + 0.008, 0.012], [p.r - 0.01, p.h - 0.02], [p.r, p.h], [p.r - 0.018, p.h], [p.r - 0.022, p.h - 0.02], [0, p.h - 0.02]], glaze, [x, plinth, 0], "gh_pot.body");
  block(g, 2 * (p.r - 0.022), 0.01, 2 * (p.r - 0.022), P.soil(), [x, plinth + p.h - GH.soilBelow - 0.01, 0], { sharp: true, name: GH_SOIL });
  return g;
}

function rack(g: THREE.Group, geo: StationGeo): void {
  const R = GH.rack;
  const x = geo.rackX;
  const z = R.z;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) block(g, R.post, R.h, R.post, P.cedarDeep(), [x + sx * (R.w / 2 - R.post / 2), 0, z + sz * (R.d / 2 - R.post / 2)], { name: "gh_rack.post" });
  for (const y of R.shelves) {
    for (let k = 0; k < 4; k++) block(g, R.w - 0.01, R.slat, (R.d - 0.02) / 4 - 0.006, P.cedarLight(), [x, y, z - R.d / 2 + 0.01 + ((R.d - 0.02) / 4) * (k + 0.5)], { name: "gh_rack.shelf" });
  }
  for (const sx of [-1, 1]) voxel(g, [0.028, 0.028, 0.028], P.brass(), [x + sx * (R.w / 2 - R.post / 2), R.h + 0.016, z - R.d / 2 + R.post / 2], "gh_rack.finial");
  block(g, R.w - 0.03, 0.05, 0.015, P.cedar(), [x, R.h, z - R.d / 2 + 0.008], { name: "gh_rack.gallery" });
  const cx = x + GH.crock.x;
  const cz = z + GH.crock.z;
  const mid = R.shelves[R.shelves.length - 1] + R.slat;
  squarePot(g, GH.crock.r, GH.crock.r * 0.9, GH.crock.h, P.terracotta(), [cx, mid, cz], "gh_rack.crock", true);
  block(g, GH.crock.r * 1.8, 0.006, GH.crock.r * 1.8, P.terracottaDeep(), [cx, mid, cz], { sharp: true, name: "gh_rack.crock" });
  ring(g, GH.crock.r, 0.012, 0.012, P.terracottaDeep(), [cx, mid + GH.crock.h + 0.006, cz], "gh_rack.crock");
  for (const t of TOOLS) {
    const r = toolRest(geo, t);
    const o = buildProp(TOOL_PROP[t]);
    o.name = `gh_tool.${t}`;
    o.traverse((c) => {
      if (c !== o) c.name = `gh_tool.${t}`;
    });
    o.position.set(...r.grip);
    o.rotation.set(r.rot[0], r.rot[1], r.rot[2], "YXZ");
    g.add(o);
  }
  block(g, 0.12, 0.02, 0.09, mat(T.hose, { rough: 0.8 }), [x + 0.1, R.shelves[0] + R.slat, z], { name: "gh_rack.gloves" });
  block(g, 0.1, 0.018, 0.08, mat(T.chalk, { rough: 0.8 }), [x + 0.02, R.shelves[0] + R.slat, z + 0.03], { rot: [0, 0.3, 0], name: "gh_rack.gloves" });
  const spare = staticPot("gh_rack.spare", 0.07, 0.1);
  spare.position.set(x - 0.12, R.shelves[0] + R.slat, z);
  g.add(spare);

}

function deck(g: THREE.Group, x: number, len: number, depth: number): void {
  const D = GH.deck;
  const slat = depth / D.slats;
  for (let k = 0; k < D.slats; k++) block(g, len, D.h, slat - 0.012, k % 2 ? P.cedar() : P.cedarLight(), [x, 0, -depth / 2 + slat * (k + 0.5)], { name: "gh_pot.deck" });
  for (const sz of [-1, 1]) block(g, len + D.lip, D.h * 0.5, 0.03, P.cedarDeep(), [x, 0, sz * (depth / 2 - 0.015)], { name: "gh_pot.deck" });
}

function plantBed(s: Size): THREE.Group {
  const g = new THREE.Group();
  const pot = s.w <= GH.potStation;
  const geo = stationGeo(pot ? "limon" : "domates", s.w, s.d);
  if (!pot) {
    plankBed(g, geo.bedX, geo.bedLen, geo.depth);
    label(g, geo.bedX - (geo.bedLen / 2 - GH.label.inset), GH.label.z * (geo.depth / 0.89));
  } else deck(g, geo.bedX, geo.bedLen, s.d - GH.deck.inset);
  rack(g, geo);
  return g;
}

function pottingBench(s: Size): THREE.Group {
  const g = new THREE.Group();
  const top = 0.86;
  const w = s.w - 0.04;
  const d = s.d - 0.1;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) block(g, 0.06, top - 0.02, 0.06, P.cedarDeep(), [sx * (w / 2 - 0.05), 0, sz * (d / 2 - 0.05)], { name: "gh_bench.leg" });
  block(g, w, 0.04, d, P.cedarLight(), [0, top - 0.04, 0], { name: "gh_bench.top" });
  block(g, w - 0.1, 0.025, d - 0.1, P.cedar(), [0, 0.18, 0], { name: "gh_bench.shelf" });
  block(g, w, 0.16, 0.03, P.cedar(), [0, top, -d / 2 + 0.015], { name: "gh_bench.back" });
  block(g, 0.03, 0.12, d, P.cedar(), [-w / 2 + 0.015, top, 0], { name: "gh_bench.side" });
  block(g, w * 0.32, 0.09, d * 0.62, P.cedarDeep(), [-w * 0.26, top, -0.02], { name: "gh_bench.bin" });
  block(g, w * 0.3, 0.02, d * 0.56, P.soil(), [-w * 0.26, top + 0.075, -0.02], { sharp: true, name: "gh_bench.soil" });
  for (let k = 0; k < 3; k++) {
    const pot = staticPot("gh_bench.pot", 0.055 + k * 0.012, 0.08 + k * 0.012);
    pot.position.set(w * 0.05 + k * 0.15, top, 0.08 - k * 0.05);
    g.add(pot);
  }
  for (let k = 0; k < 2; k++) {
    const tray = new THREE.Group();
    tray.position.set(w * 0.3, top, -0.12 + k * 0.24);
    block(tray, 0.3, 0.04, 0.2, P.ink(), [0, 0, 0], { name: "gh_bench.tray" });
    for (let i = 0; i < 6; i++) blades(tray, [-0.1 + (i % 3) * 0.1, 0.04, -0.05 + Math.floor(i / 3) * 0.1], 0.05, 0.03, i + k * 7, { name: "gh_bench.sprout" });
    g.add(tray);
  }
  const sack = new THREE.Group();
  sack.position.set(-w * 0.25, 0.205, 0.02);
  block(sack, 0.4, 0.2, 0.28, P.burlap(), [0, 0, 0], { name: "gh_bench.sack" });
  block(sack, 0.3, 0.05, 0.22, P.burlapDeep(), [0.03, 0.2, 0], { rot: [0, 0.12, 0], name: "gh_bench.sack" });
  g.add(sack);
  for (let k = 0; k < 3; k++) {
    const pot = staticPot("gh_bench.pot", 0.07, 0.1);
    pot.position.set(w * 0.12 + k * 0.17, 0.205, 0.04);
    g.add(pot);
  }
  return g;
}

function stagingShelf(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = s.w - 0.04;
  const d = s.d - 0.06;
  const steps = [0.42, 0.66, 0.9];
  for (const sx of [-1, 0, 1]) {
    block(g, 0.04, steps[2] - 0.012, 0.04, P.iron(), [sx * (w / 2 - 0.03), 0, -d / 2 + 0.035], { name: "gh_shelf.post" });
    block(g, 0.04, steps[0] - 0.012, 0.04, P.iron(), [sx * (w / 2 - 0.03), 0, d / 2 - 0.035], { name: "gh_shelf.post" });
  }
  steps.forEach((y, k) => {
    const z = d / 2 - 0.12 - k * ((d - 0.24) / 2);
    block(g, w, 0.025, 0.22, P.cedarLight(), [0, y - 0.025, z], { name: "gh_shelf.step" });
    const n = 5;
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + 0.17 + i * ((w - 0.34) / (n - 1));
      const pot = staticPot("gh_shelf.pot", 0.06, 0.085);
      pot.position.set(x, y, z);
      g.add(pot);
      // The plant grows from the pot's top, clear of the underside of its lip.
      foliage(g, [x, y + 0.085, z], 0.11 + 0.03 * (((i + k) * 7) % 3), i + k * 5, { name: "gh_shelf.plant" });
    }
  });
  return g;
}

function toolCabinet(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = s.w - 0.04;
  const d = s.d - 0.08;
  const h = 0.92;
  block(g, w, 0.06, d - 0.02, P.cedarDeep(), [0, 0, 0], { name: "gh_cabinet.plinth" });
  block(g, w, h - 0.06, d, P.sage(), [0, 0.06, 0], { name: "gh_cabinet.body" });
  block(g, w + 0.03, 0.035, d + 0.03, P.cedarLight(), [0, h, 0], { name: "gh_cabinet.top" });
  for (const sx of [-1, 1]) {
    block(g, w / 2 - 0.03, h - 0.18, 0.014, P.sage(), [sx * (w / 4), 0.11, d / 2], { name: "gh_cabinet.door" });
    block(g, 0.016, 0.1, 0.016, P.brass(), [sx * 0.05, h * 0.55 - 0.05, d / 2 + 0.02], { name: "gh_cabinet.pull" });
  }
  const can = staticCan("gh_cabinet.can", 1);
  can.position.set(-w * 0.3, h + 0.035, 0);
  g.add(can);
  const trug = staticTrug("gh_cabinet.trug", mat(T.lemon, { rough: 0.5 }));
  trug.position.set(w * 0.05, h + 0.035, 0.02);
  g.add(trug);
  for (let k = 0; k < 2; k++) {
    const pot = staticPot("gh_cabinet.pot", 0.075, 0.11);
    pot.position.set(w * 0.3 + k * 0.03, h + 0.035 + k * 0.08, -0.02);
    g.add(pot);
  }
  return g;
}

function gardenTap(s: Size): THREE.Group {
  const g = new THREE.Group();
  block(g, s.w - 0.02, 0.02, s.d - 0.03, mat(T.slate, { rough: 0.8 }), [0, 0, 0.005], { name: "gh_tap.mat" });
  const back = -s.d / 2 + 0.05;
  const tx = s.w * 0.25;
  block(g, 0.08, 1.05, 0.08, P.cedarDeep(), [tx, 0, back], { sharp: true, name: "gh_tap.post" });
  block(g, 0.03, 0.03, 0.12, P.brass(), [tx, 0.845, back + 0.09], { name: "gh_tap.pipe" });
  block(g, 0.036, 0.05, 0.036, P.brass(), [tx, 0.805, back + 0.15], { name: "gh_tap.spout" });
  block(g, 0.07, 0.012, 0.014, P.brass(), [tx, 0.9, back + 0.13], { name: "gh_tap.handle" });
  block(g, 0.014, 0.012, 0.07, P.brass(), [tx, 0.9, back + 0.13], { name: "gh_tap.handle" });
  block(g, 0.014, 0.03, 0.014, P.brass(), [tx, 0.87, back + 0.13], { name: "gh_tap.handle" });
  const reel = new THREE.Group();
  reel.position.set(-s.w * 0.12, 0, 0);
  for (const sx of [-1, 1]) block(reel, 0.03, 0.5, 0.26, P.iron(), [sx * 0.14, 0, 0], { name: "gh_tap.reel" });
  put(reel, prism(0.105, 0.105, 0.25), P.hose(), [0, 0.32, 0], { rot: [0, 0, Math.PI / 2], name: "gh_tap.hose" });
  for (let k = 0; k < 5; k++) ring(reel, 0.11, 0.022, 0.022, P.hose(), [-0.1 + k * 0.05, 0.32, 0], "gh_tap.hose", [0, 0, Math.PI / 2]);
  ring(reel, 0.035, 0.01, 0.01, P.brass(), [0.162, 0.32, 0], "gh_tap.crank", [0, 0, Math.PI / 2]);
  g.add(reel);
  const run: V3[] = [[-s.w * 0.12, 0.22, 0.12], [-s.w * 0.12, 0.012, 0.16], [tx, 0.012, 0.16], [tx, 0.012, back + 0.06], [tx, 0.78, back + 0.06], [tx, 0.78, back + 0.15]];
  for (let k = 1; k < run.length; k++) rod(g, run[k - 1], run[k], 0.024, P.hose(), "gh_tap.hose");
  block(g, 0.17, 0.04, 0.17, P.steelDeep(), [tx, 0, back + 0.15], { name: "gh_tap.drain" });
  return g;
}

function soilSacks(s: Size): THREE.Group {
  const g = new THREE.Group();
  const pallet = 0.08;
  for (let k = 0; k < 3; k++) block(g, s.w - 0.02, 0.025, (s.d - 0.06) / 3, P.cedarLight(), [0, pallet - 0.025, -s.d / 2 + 0.01 + ((s.d - 0.02) / 3) * (k + 0.5)], { name: "gh_sack.pallet" });
  for (const sx of [-1, 0, 1]) block(g, 0.08, pallet - 0.025, s.d - 0.02, P.cedarDeep(), [sx * (s.w / 2 - 0.05), 0, 0], { name: "gh_sack.pallet" });
  for (let k = 0; k < 2; k++) {
    const x = (k - 0.5) * s.w * 0.45;
    block(g, 0.34, 0.3, 0.28, k ? P.burlapDeep() : P.burlap(), [x, pallet, 0], { rot: [0, (k - 0.5) * 0.2, 0], name: "gh_sack.body" });
    block(g, 0.2, 0.07, 0.16, k ? P.burlap() : P.burlapDeep(), [x, pallet + 0.3, 0], { rot: [0, (k - 0.5) * 0.2, 0], name: "gh_sack.neck" });
    ring(g, 0.07, 0.014, 0.016, mat(T.twine, { rough: 0.9 }), [x, pallet + 0.335, 0], "gh_sack.tie", [0, (k - 0.5) * 0.2, 0]);
  }
  const scoop = staticTrowel("gh_sack.trowel");
  scoop.position.set(0.02, pallet + 0.43, 0.05);
  scoop.rotation.set(0.9, 0, 0.3);
  g.add(scoop);
  return g;
}

function wallRack(s: Size): THREE.Group {
  const g = new THREE.Group();
  const back = -s.d / 2 + 0.03;
  block(g, s.w - 0.02, 0.06, s.d - 0.02, P.cedarDeep(), [0, 0, 0], { name: "gh_wallrack.tray" });
  block(g, s.w, 0.9, 0.025, P.cedarLight(), [0, 0.5, back], { name: "gh_wallrack.board" });
  for (const y of [0.62, 1.22]) block(g, s.w - 0.06, 0.016, 0.016, P.brass(), [0, y - 0.008, back + 0.03], { name: "gh_wallrack.rail" });
  const tool = (x: number, len: number, head: (h: THREE.Group) => void) => {
    const h = new THREE.Group();
    h.position.set(x, 1.3, back + 0.06);
    block(h, 0.026, len, 0.026, P.cedarDeep(), [0, -len, 0], { name: "gh_wallrack.handle" });
    head(h);
    g.add(h);
    return h;
  };
  tool(-s.w * 0.32, 1.0, (h) => {
    block(h, 0.2, 0.025, 0.02, P.steelDeep(), [0, -1.02, 0], { name: "gh_wallrack.rake" });
    for (let k = 0; k < 7; k++) block(h, 0.008, 0.05, 0.008, P.steelDeep(), [-0.09 + k * 0.03, -1.07, 0], { sharp: true, name: "gh_wallrack.rake" });
  });
  tool(-s.w * 0.06, 0.92, (h) => block(h, 0.15, 0.2, 0.02, P.steel(), [0, -1.12, 0], { name: "gh_wallrack.spade" }));
  tool(s.w * 0.2, 0.96, (h) => block(h, 0.13, 0.08, 0.02, P.steelDeep(), [0, -1.04, 0.02], { rot: [0.6, 0, 0], name: "gh_wallrack.hoe" }));
  const sh = staticShears("gh_wallrack.shears");
  sh.position.set(s.w * 0.38, 1.2, back + 0.05);
  g.add(sh);
  const tr = staticTrowel("gh_wallrack.trowel");
  tr.position.set(s.w * 0.42, 0.6, back + 0.05);
  g.add(tr);
  return g;
}

function potStack(s: Size): THREE.Group {
  const g = new THREE.Group();
  block(g, s.w - 0.02, 0.03, s.d - 0.02, mat(T.gravel, { rough: 0.9 }), [0, 0, 0], { name: "gh_stack.tray" });
  const spots: [number, number, number, number][] = [
    [-0.13, 0, 0.11, 0.15],
    [-0.13, 0.045, 0.11, 0.15],
    [-0.13, 0.09, 0.11, 0.15],
    [0.13, 0, 0.1, 0.13],
    [0.13, 0.04, 0.1, 0.13],
    [0.0, 0.0, 0.06, 0.09],
  ];
  for (const [x, y, r, h] of spots) {
    const p = staticPot("gh_stack.pot", r, h);
    p.position.set(x * (s.w / 0.6), y + 0.03, x === 0 ? s.d * 0.2 : 0);
    g.add(p);
  }
  return g;
}

function pond(s: Size): THREE.Group {
  const g = new THREE.Group();
  const half = Math.min(s.w, s.d) / 2 - 0.02;
  const stone = mat(T.gravel, { rough: 0.85 });
  const chalk = mat(T.chalk, { rough: 0.7 });
  const water = mat(T.water, { rough: 0.08, metal: 0.1, opacity: 0.85 });
  block(g, 2 * half, 0.1, 2 * half, stone, [0, 0, 0], { name: "gh_pond.wall" });
  ring(g, half - 0.05, 0.1, 0.24, stone, [0, 0.34, 0], "gh_pond.wall");
  ring(g, half - 0.05, 0.14, 0.035, chalk, [0, 0.375, 0], "gh_pond.rim");
  block(g, 2 * (half - 0.1), 0.2, 2 * (half - 0.1), mat(T.soilDeep, { rough: 0.9 }), [0, 0.1, 0], { name: "gh_pond.wall" });
  block(g, 2 * (half - 0.1), 0.01, 2 * (half - 0.1), water, [0, 0.31, 0], { sharp: true, name: "gh_pond.water" });
  block(g, 0.24, 0.1, 0.24, chalk, [0, 0.3, 0], { name: "gh_pond.column" });
  block(g, 0.15, 0.24, 0.15, chalk, [0, 0.4, 0], { name: "gh_pond.column" });
  block(g, 0.22, 0.04, 0.22, chalk, [0, 0.64, 0], { name: "gh_pond.urn" });
  block(g, 0.32, 0.04, 0.32, chalk, [0, 0.68, 0], { name: "gh_pond.urn" });
  ring(g, 0.145, 0.03, 0.06, chalk, [0, 0.78, 0], "gh_pond.urn");
  block(g, 0.26, 0.008, 0.26, water, [0, 0.764, 0], { sharp: true, name: "gh_pond.water" });
  for (let k = 0; k < 5; k++) {
    const a = k * 1.3 + 0.4;
    const d = (half - 0.1) * (0.45 + 0.25 * ((k * 0.37) % 1));
    const at: V3 = [Math.cos(a) * d, 0.32, Math.sin(a) * d];
    block(g, 0.1, 0.006, 0.1, mat(T.leafDeep, { rough: 0.6 }), at, { sharp: true, rot: [0, a, 0], name: "gh_pond.pad" });
    if (k % 2 === 0) voxel(g, [0.04, 0.026, 0.04], mat(k ? T.tulipPink : T.blossom, { rough: 0.5 }), [at[0], at[1] + 0.02, at[2]], "gh_pond.lily", [0, a + FACET.turn, 0]);
  }
  return g;
}

function waterTank(s: Size): THREE.Group {
  const g = new THREE.Group();
  const W = GH.tank;
  const w = s.w - 0.08;
  const d = W.d;
  const z = -s.d / 2 + 0.03 + d / 2;
  block(g, w + 0.04, W.plinth, d + 0.04, P.slate(), [0, 0, z], { name: "gh_tank.plinth" });
  block(g, w, W.h, d, P.sage(), [0, W.plinth, z], { name: "gh_tank.body" });
  for (const y of W.bands) block(g, w + 0.03, 0.06, d + 0.03, P.cedarDeep(), [0, W.plinth + y, z], { name: "gh_tank.band" });
  block(g, w + 0.05, 0.04, d + 0.05, P.cedarLight(), [0, W.plinth + W.h, z], { name: "gh_tank.lid" });
  block(g, w * 0.4, 0.03, d * 0.5, P.cedar(), [0, W.plinth + W.h + 0.04, z], { name: "gh_tank.hatch" });
  const back = z - d / 2 + 0.05;
  block(g, 0.05, W.pipe - W.plinth - W.h - 0.04, 0.05, P.steelDeep(), [w * 0.3, W.plinth + W.h + 0.04, back], { name: "gh_tank.pipe" });
  const front = z + d / 2;
  block(g, 0.03, 0.03, 0.08, P.brass(), [0, W.plinth + W.tap, front], { name: "gh_tank.tap" });
  block(g, 0.034, 0.05, 0.034, P.brass(), [0, W.plinth + W.tap - 0.05, front + 0.06], { name: "gh_tank.tap" });
  block(g, 0.07, 0.012, 0.014, P.brass(), [0, W.plinth + W.tap + 0.03, front + 0.04], { name: "gh_tank.tap" });
  const tile = s.d / 2 - front - 0.01;
  block(g, 0.24, 0.012, tile, P.slate(), [0, 0, front + tile / 2], { sharp: true, name: "gh_tank.tile" });
  const can = staticCan("gh_tank.can", 1);
  can.position.set(0.04, 0.012, front + tile / 2);
  g.add(can);
  return g;
}

function bistroChair(g: THREE.Group, x: number, dir: number): void {
  const c = GH.bistro.chair;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) block(g, 0.03, c.seat, 0.03, P.iron(), [x + sx * (c.w / 2 - 0.03), 0, sz * (c.w / 2 - 0.03)], { name: "gh_bistro.leg" });
  block(g, c.w, 0.04, c.w, P.cedarLight(), [x, c.seat, 0], { name: "gh_bistro.seat" });
  const back = x + dir * (c.w / 2 - 0.02);
  for (const sz of [-1, 1]) block(g, 0.03, c.back, 0.03, P.iron(), [back, c.seat + 0.04, sz * (c.w / 2 - 0.03)], { name: "gh_bistro.post" });
  for (const y of [0.16, 0.3]) block(g, 0.025, 0.05, c.w - 0.02, P.cedar(), [back, c.seat + 0.04 + y, 0], { name: "gh_bistro.slat" });
}

function bistro(s: Size): THREE.Group {
  const g = new THREE.Group();
  const B = GH.bistro;
  const side = Math.min(B.side, s.d - 0.04);
  block(g, 0.34, 0.03, 0.34, P.iron(), [0, 0, 0], { name: "gh_bistro.foot" });
  block(g, 0.06, B.top - 0.03, 0.06, P.iron(), [0, 0.03, 0], { name: "gh_bistro.column" });
  block(g, side, 0.035, side, P.cedarLight(), [0, B.top, 0], { name: "gh_bistro.top" });
  block(g, side - 0.06, 0.012, side - 0.06, P.iron(), [0, B.top - 0.012, 0], { sharp: true, name: "gh_bistro.apron" });
  const reach = s.w / 2 - B.chair.w / 2 - 0.02;
  bistroChair(g, -reach, -1);
  bistroChair(g, reach, 1);
  const pot = staticPot("gh_bistro.pot", 0.06, 0.085);
  pot.position.set(-0.08, B.top + 0.035, -0.06);
  g.add(pot);
  foliage(g, [-0.08, B.top + 0.035 + 0.08, -0.06], 0.1, 3, { name: "gh_bistro.herb" });
  block(g, 0.07, 0.06, 0.07, P.chalk(), [0.1, B.top + 0.035, 0.08], { name: "gh_bistro.cup" });
  block(g, 0.12, 0.008, 0.12, P.chalk(), [0.1, B.top + 0.035, 0.08], { sharp: true, name: "gh_bistro.saucer" });
  return g;
}

export const ITEMS: Record<string, ModelSpec> = {
  plant_bed: { build: plantBed },
};

export const DECOR: Record<string, ModelSpec> = {
  "saksi tezgahi": { build: pottingBench, front: "north" },
  "fide rafi": { build: stagingShelf, front: "north" },
  "alet dolabi": { build: toolCabinet, front: "north" },
  "bahce muslugu": { build: gardenTap, front: "wall" },
  "toprak cuvali": { build: soilSacks, front: "wall" },
  "alet askisi": { build: wallRack, front: "wall" },
  "saksi yigini": { build: potStack, front: "wall" },
  "sera havuzu": { build: pond, front: "none" },
  "yagmur deposu": { build: waterTank, front: "wall" },
  "sera bistro": { build: bistro, front: "none" },
};
