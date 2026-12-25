import * as THREE from "three";
import { PLANTS, type PlantInfo } from "../garden/catalog";
import { TONES } from "../scene/theme";
import { G, blades, block, foliage, mat, put, type V3 } from "./kit";
import type { ModelSpec, Size } from "./spec";
import { buildProp } from "../fx/props";
import { GH_PROPS } from "../fx/props/greenhouse";

export const GREENHOUSE_TONES = TONES.greenhouse;

const T = GREENHOUSE_TONES;

export const GH = {
  margin: 0.01,
  gap: 0.06,
  bed: { h: 0.62, cap: 0.03, capW: 0.07, post: 0.07, board: 4, inset: 0.03, soilDrop: 0.035, depthPad: 0.06 },
  rack: { w: 0.5, d: 0.34, h: 0.862, post: 0.024, shelves: [0.3, 0.84], slat: 0.022, z: 0.24 },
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

export function stationPlant(variant: number): PlantInfo {
  return PLANTS[((variant % PLANTS.length) + PLANTS.length) % PLANTS.length];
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

export function stationGeo(variant: number, w: number, d: number): StationGeo {
  const plant = stationPlant(variant);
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
  put(g, G.cyl(C.r * 0.92, C.r, C.h, 24), body, [0, C.h / 2, 0], { name });
  put(g, G.cyl(C.r * 0.94, C.r * 0.94, 0.012, 24), P.brass(), [0, C.h - 0.006, 0], { name });
  put(g, G.cyl(C.r * 1.01, C.r * 1.01, 0.014, 24), P.copperDeep(), [0, 0.02, 0], { name });
  put(g, G.torus(0.06, 0.008, 16, Math.PI), P.brass(), [-spoutDir * 0.02, C.h, 0], { rot: [0, 0, 0], name });
  const len = C.spout;
  put(g, G.cyl(0.008, 0.013, len, 10), body, [spoutDir * (C.r + len * 0.38), C.h * 0.62, 0], { rot: [0, 0, -spoutDir * 0.95], name });
  put(g, G.cyl(0.022, 0.011, 0.024, 12), P.brass(), [spoutDir * (C.r + len * 0.78), C.h * 0.86, 0], { rot: [0, 0, -spoutDir * 0.95], name });
  return g;
}

export function staticShears(name: string): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  const S = GH.decor.shears;
  put(g, G.torus(0.018, 0.005, 10), P.cedarDeep(), [-0.014, -0.02, 0], { name });
  put(g, G.torus(0.018, 0.005, 10), P.cedarDeep(), [0.014, -0.02, 0], { name });
  block(g, 0.012, S.len * 0.45, 0.006, P.steel(), [-0.006, -0.04 - S.len * 0.45, 0], { rot: [0, 0, -0.08], name });
  block(g, 0.012, S.len * 0.45, 0.006, P.steel(), [0.006, -0.04 - S.len * 0.45, 0.004], { rot: [0, 0, 0.08], name });
  return g;
}

export function staticTrowel(name: string): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  put(g, G.cyl(0.013, 0.015, 0.11, 12), P.cedarDeep(), [0, -0.075, 0], { name });
  put(g, G.cyl(0.005, 0.005, 0.03, 8), P.steelDeep(), [0, -0.145, 0], { name });
  put(g, G.sphere(0.05, 16, 10), P.steel(), [0, -0.19, 0.006], { scale: [0.9, 1.25, 0.22], name });
  put(g, G.torus(0.01, 0.003, 8), P.brass(), [0, -0.012, 0], { name });
  return g;
}

export function staticTrug(name: string, fill?: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  const R = GH.decor.trug;
  block(g, R.w, R.h, R.d, P.wicker(), [0, 0, 0], { r: 0.02, name });
  block(g, R.w * 0.86, 0.006, R.d * 0.8, P.wickerDeep(), [0, R.h - 0.012, 0], { sharp: true, name });
  put(g, G.torus(R.w * 0.42, 0.006, 20, Math.PI), P.cedarDeep(), [0, R.h, 0], { name });
  if (fill) for (let k = 0; k < 3; k++) put(g, G.sphere(0.024, 12, 8), fill, [(k - 1) * 0.045, R.h - 0.002, (k % 2) * 0.02 - 0.01], { name });
  return g;
}

export function staticPot(name: string, r = GH.decor.pot.r, h = GH.decor.pot.h): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  put(g, G.cyl(r, r * 0.74, h, 22, true), P.terracotta(), [0, h / 2, 0], { name });
  put(g, G.cyl(r * 0.74, r * 0.74, 0.008, 18), P.terracottaDeep(), [0, 0.004, 0], { name });
  put(g, G.torus(r, 0.008, 22), P.terracottaDeep(), [0, h, 0], { rot: [Math.PI / 2, 0, 0], name });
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
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) block(g, B.post, B.h + B.cap, B.post, P.cedarDeep(), [x + sx * (len / 2 - B.post / 2 + 0.005), 0, sz * (depth / 2 - B.post / 2 + 0.005)], { name: "gh_bed.post" });
  const capY = B.h;
  block(g, len + 0.02, B.cap, B.capW, P.cedarLight(), [x, capY, depth / 2 - B.capW / 2 + 0.01], { name: "gh_bed.rim" });
  block(g, len + 0.02, B.cap, B.capW, P.cedarLight(), [x, capY, -depth / 2 + B.capW / 2 - 0.01], { name: "gh_bed.rim" });
  block(g, B.capW, B.cap, depth - 2 * B.capW + 0.04, P.cedarLight(), [x - len / 2 + B.capW / 2 - 0.01, capY, 0], { name: "gh_bed.rim" });
  block(g, B.capW, B.cap, depth - 2 * B.capW + 0.04, P.cedarLight(), [x + len / 2 - B.capW / 2 + 0.01, capY, 0], { name: "gh_bed.rim" });
  block(g, len - 0.07, B.h - B.soilDrop - 0.02, depth - 0.07, P.soil(), [x, 0.02, 0], { sharp: true, name: "gh_bed.soil" });
  for (let k = 0; k < 7; k++) {
    const u = ((k * 0.37) % 1) - 0.5;
    const v = ((k * 0.61) % 1) - 0.5;
    put(g, G.bev(0.05, 0.012, 0.035, 0.004), P.soilDeep(), [x + u * (len - 0.2), B.h - B.soilDrop + 0.004, v * (depth - 0.2)], { rot: [0, k, 0], name: "gh_bed.mulch" });
  }
}

function label(g: THREE.Group, x: number, z: number, tone: string): void {
  const L = GH.label;
  put(g, G.box(0.012, L.stake, 0.008), P.cedarDeep(), [x, GH.bed.h - GH.bed.soilDrop + L.stake / 2 - 0.04, z], { name: "gh_bed.label" });
  block(g, L.w, L.h * 0.55, 0.012, P.slate(), [x, GH.bed.h - GH.bed.soilDrop + L.stake - 0.05, z + 0.004], { rot: [-0.25, 0, 0], name: "gh_bed.label" });
  block(g, L.w * 0.7, 0.012, 0.004, mat(tone, { rough: 0.6 }), [x, GH.bed.h - GH.bed.soilDrop + L.stake - 0.035, z + 0.012], { sharp: true, rot: [-0.25, 0, 0], name: "gh_bed.label" });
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

function potStation(g: THREE.Group, id: string, x: number): void {
  const p = GH.pots[id];
  if (!p) return;
  if (p.kind === "floor") {
    const lift = p.lift ?? 0;
    put(g, G.cyl(p.base + 0.03, p.base + 0.03, 0.025, 28), P.iron(), [x, lift - 0.0125 - 0.01, 0], { name: "gh_pot.trolley" });
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
      put(g, G.sphere(0.018, 10, 8), P.iron(), [x + Math.cos(a) * p.base * 0.9, 0.018, Math.sin(a) * p.base * 0.9], { name: "gh_pot.caster" });
    }
    put(g, G.lathe(`gh.pot.${id}`, [[0, 0], [p.base, 0], [p.base + 0.01, 0.02], [p.r - 0.02, p.h - 0.05], [p.r, p.h - 0.05], [p.r, p.h], [p.r - 0.025, p.h], [p.r - 0.03, p.h - 0.04], [0, p.h - 0.04]], 36), P.terracotta(), [x, lift, 0], { name: "gh_pot.body" });
    put(g, G.torus(p.r - 0.005, 0.012, 36), P.terracottaDeep(), [x, lift + p.h - 0.06, 0], { rot: [Math.PI / 2, 0, 0], name: "gh_pot.band" });
    put(g, G.cyl(p.r - 0.03, p.r - 0.03, 0.01, 30), P.soil(), [x, lift + p.h - GH.soilBelow - 0.005, 0], { name: "gh_pot.soil" });
    return;
  }
  const plinth = p.plinth ?? 0;
  const side = p.side ?? 0.36;
  block(g, side, plinth - 0.03, side, P.cedar(), [x, 0.03, 0], { name: "gh_pot.plinth" });
  block(g, side + 0.03, 0.03, side + 0.03, P.cedarDeep(), [x, 0, 0], { name: "gh_pot.plinth" });
  block(g, side + 0.03, 0.025, side + 0.03, P.cedarLight(), [x, plinth - 0.025, 0], { name: "gh_pot.plinth" });
  const glaze = id === "gul" ? P.glaze() : id === "orkide" ? P.ink() : P.sage();
  put(g, G.lathe(`gh.pot.${id}`, [[0, 0], [p.base, 0], [p.base + 0.008, 0.012], [p.r - 0.01, p.h - 0.02], [p.r, p.h], [p.r - 0.018, p.h], [p.r - 0.022, p.h - 0.02], [0, p.h - 0.02]], 32), glaze, [x, plinth, 0], { name: "gh_pot.body" });
  put(g, G.cyl(p.r - 0.022, p.r - 0.022, 0.01, 28), P.soil(), [x, plinth + p.h - GH.soilBelow - 0.005, 0], { name: "gh_pot.soil" });
}

function rack(g: THREE.Group, geo: StationGeo): void {
  const R = GH.rack;
  const x = geo.rackX;
  const z = R.z;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) block(g, R.post, R.h, R.post, P.cedarDeep(), [x + sx * (R.w / 2 - R.post / 2), 0, z + sz * (R.d / 2 - R.post / 2)], { name: "gh_rack.post" });
  for (const y of R.shelves) {
    for (let k = 0; k < 4; k++) block(g, R.w - 0.01, R.slat, (R.d - 0.02) / 4 - 0.006, P.cedarLight(), [x, y, z - R.d / 2 + 0.01 + ((R.d - 0.02) / 4) * (k + 0.5)], { name: "gh_rack.shelf" });
  }
  for (const sx of [-1, 1]) put(g, G.sphere(0.016, 10, 8), P.brass(), [x + sx * (R.w / 2 - R.post / 2), R.h + 0.008, z - R.d / 2 + R.post / 2], { name: "gh_rack.finial" });
  block(g, R.w - 0.03, 0.05, 0.015, P.cedar(), [x, R.h, z - R.d / 2 + 0.008], { name: "gh_rack.gallery" });
  const cx = x + GH.crock.x;
  const cz = z + GH.crock.z;
  const mid = R.shelves[R.shelves.length - 1] + R.slat;
  put(g, G.cyl(GH.crock.r, GH.crock.r * 0.9, GH.crock.h, 20, true), P.terracotta(), [cx, mid + GH.crock.h / 2, cz], { name: "gh_rack.crock" });
  put(g, G.cyl(GH.crock.r * 0.9, GH.crock.r * 0.9, 0.006, 16), P.terracottaDeep(), [cx, mid + 0.003, cz], { name: "gh_rack.crock" });
  put(g, G.torus(GH.crock.r, 0.006, 20), P.terracottaDeep(), [cx, mid + GH.crock.h, cz], { rot: [Math.PI / 2, 0, 0], name: "gh_rack.crock" });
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

function plantBed(s: Size): THREE.Group {
  const g = new THREE.Group();
  const geo = stationGeo(s.variant, s.w, s.d);
  if (geo.plant.station === "bed") {
    plankBed(g, geo.bedX, geo.bedLen, geo.depth);
    label(g, geo.bedX - (geo.bedLen / 2 - GH.label.inset), GH.label.z * (geo.depth / 0.89), LABEL_TONE[geo.plant.id] ?? T.leaf);
  } else potStation(g, geo.plant.id, geo.bedX);
  rack(g, geo);
  return g;
}

function pottingBench(s: Size): THREE.Group {
  const g = new THREE.Group();
  const top = 0.86;
  const w = s.w - 0.04;
  const d = s.d - 0.1;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) block(g, 0.06, top, 0.06, P.cedarDeep(), [sx * (w / 2 - 0.05), 0, sz * (d / 2 - 0.05)], { name: "gh_bench.leg" });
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
  put(sack, G.sphere(0.16, 18, 12), P.burlap(), [0, 0.1, 0], { scale: [1.3, 0.75, 0.9], name: "gh_bench.sack" });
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
    block(g, 0.04, steps[2], 0.04, P.iron(), [sx * (w / 2 - 0.03), 0, -d / 2 + 0.03], { name: "gh_shelf.post" });
    block(g, 0.04, steps[0], 0.04, P.iron(), [sx * (w / 2 - 0.03), 0, d / 2 - 0.03], { name: "gh_shelf.post" });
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
      foliage(g, [x, y + 0.08, z], 0.11 + 0.03 * (((i + k) * 7) % 3), i + k * 5, { name: "gh_shelf.plant" });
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
    put(g, G.cyl(0.008, 0.008, 0.1, 8), P.brass(), [sx * 0.05, h * 0.55, d / 2 + 0.02], { name: "gh_cabinet.pull" });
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
  const back = -s.d / 2 + 0.05;
  block(g, 0.08, 1.05, 0.08, P.cedarDeep(), [s.w * 0.25, 0, back], { name: "gh_tap.post" });
  put(g, G.cyl(0.015, 0.015, 0.12, 10), P.brass(), [s.w * 0.25, 0.86, back + 0.09], { rot: [Math.PI / 2, 0, 0], name: "gh_tap.pipe" });
  put(g, G.cyl(0.02, 0.02, 0.05, 10), P.brass(), [s.w * 0.25, 0.83, back + 0.15], { name: "gh_tap.spout" });
  put(g, G.torus(0.03, 0.006, 12), P.brass(), [s.w * 0.25, 0.92, back + 0.13], { rot: [Math.PI / 2, 0, 0], name: "gh_tap.handle" });
  const reel = new THREE.Group();
  reel.position.set(-s.w * 0.12, 0, 0);
  for (const sx of [-1, 1]) block(reel, 0.03, 0.5, 0.26, P.iron(), [sx * 0.14, 0, 0], { name: "gh_tap.reel" });
  put(reel, G.cyl(0.11, 0.11, 0.25, 24), P.hose(), [0, 0.32, 0], { rot: [0, 0, Math.PI / 2], name: "gh_tap.hose" });
  for (let k = 0; k < 5; k++) put(reel, G.torus(0.115, 0.012, 24), P.hose(), [-0.1 + k * 0.05, 0.32, 0], { rot: [0, Math.PI / 2, 0], name: "gh_tap.hose" });
  put(reel, G.torus(0.04, 0.005, 10), P.brass(), [0.15, 0.32, 0], { rot: [0, Math.PI / 2, 0], name: "gh_tap.crank" });
  g.add(reel);
  put(g, G.tube("gh.tap.hose", [[-s.w * 0.12, 0.25, 0.08], [-s.w * 0.02, 0.06, 0.14], [s.w * 0.12, 0.03, 0.1], [s.w * 0.25, 0.4, back + 0.06], [s.w * 0.25, 0.8, back + 0.15]], 0.012, 36), P.hose(), [0, 0, 0], { name: "gh_tap.hose" });
  put(g, G.cyl(0.09, 0.08, 0.04, 20), P.steelDeep(), [s.w * 0.25, 0.02, back + 0.15], { name: "gh_tap.drain" });
  return g;
}

function soilSacks(s: Size): THREE.Group {
  const g = new THREE.Group();
  for (let k = 0; k < 2; k++) {
    const x = (k - 0.5) * s.w * 0.45;
    put(g, G.sphere(0.2, 18, 12), k ? P.burlapDeep() : P.burlap(), [x, 0.16, 0], { scale: [0.85, 0.85, 0.75], name: "gh_sack.body" });
    put(g, G.cyl(0.05, 0.08, 0.08, 14), k ? P.burlap() : P.burlapDeep(), [x, 0.34, 0], { name: "gh_sack.neck" });
    put(g, G.torus(0.052, 0.008, 12), mat(T.twine, { rough: 0.9 }), [x, 0.33, 0], { rot: [Math.PI / 2, 0, 0], name: "gh_sack.tie" });
  }
  const scoop = staticTrowel("gh_sack.trowel");
  scoop.position.set(0.02, 0.42, 0.05);
  scoop.rotation.set(0.9, 0, 0.3);
  g.add(scoop);
  return g;
}

function wallRack(s: Size): THREE.Group {
  const g = new THREE.Group();
  const back = -s.d / 2 + 0.03;
  block(g, s.w, 0.9, 0.025, P.cedarLight(), [0, 0.5, back], { name: "gh_wallrack.board" });
  for (const y of [0.62, 1.22]) put(g, G.cyl(0.008, 0.008, s.w - 0.06, 8), P.brass(), [0, y, back + 0.03], { rot: [0, 0, Math.PI / 2], name: "gh_wallrack.rail" });
  const tool = (x: number, len: number, head: (h: THREE.Group) => void) => {
    const h = new THREE.Group();
    h.position.set(x, 1.3, back + 0.06);
    put(h, G.cyl(0.013, 0.013, len, 10), P.cedarDeep(), [0, -len / 2, 0], { name: "gh_wallrack.handle" });
    head(h);
    g.add(h);
    return h;
  };
  tool(-s.w * 0.32, 1.0, (h) => {
    block(h, 0.2, 0.025, 0.02, P.steelDeep(), [0, -1.02, 0], { name: "gh_wallrack.rake" });
    for (let k = 0; k < 7; k++) block(h, 0.008, 0.05, 0.008, P.steelDeep(), [-0.09 + k * 0.03, -1.07, 0], { sharp: true, name: "gh_wallrack.rake" });
  });
  tool(-s.w * 0.06, 0.92, (h) => block(h, 0.15, 0.2, 0.02, P.steel(), [0, -1.12, 0], { r: 0.02, name: "gh_wallrack.spade" }));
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
  const spots: [number, number, number, number][] = [
    [-0.12, 0, 0.12, 0.17],
    [-0.12, 0.05, 0.12, 0.17],
    [-0.12, 0.1, 0.12, 0.17],
    [0.14, 0, 0.1, 0.14],
    [0.14, 0.04, 0.1, 0.14],
    [0.02, 0.0, 0.07, 0.1],
  ];
  for (const [x, y, r, h] of spots) {
    const p = staticPot("gh_stack.pot", r, h);
    p.position.set(x * (s.w / 0.6), y, (y * 2 - 0.02) * (s.d / 0.4));
    g.add(p);
  }
  return g;
}

function pond(s: Size): THREE.Group {
  const g = new THREE.Group();
  const r = Math.min(s.w, s.d) / 2 - 0.02;
  put(g, G.cyl(r, r + 0.02, 0.36, 40), mat(T.gravel, { rough: 0.85 }), [0, 0.18, 0], { name: "gh_pond.wall" });
  put(g, G.torus(r - 0.035, 0.045, 40), mat(T.chalk, { rough: 0.7 }), [0, 0.37, 0], { rot: [Math.PI / 2, 0, 0], name: "gh_pond.rim" });
  put(g, G.cyl(r - 0.06, r - 0.06, 0.01, 40), mat(T.water, { rough: 0.08, metal: 0.1, opacity: 0.85 }), [0, 0.33, 0], { name: "gh_pond.water" });
  put(g, G.cyl(0.07, 0.1, 0.32, 20), mat(T.chalk, { rough: 0.6 }), [0, 0.5, 0], { name: "gh_pond.column" });
  put(g, G.lathe("gh.pond.urn", [[0, 0], [0.06, 0], [0.13, 0.06], [0.15, 0.12], [0.14, 0.13], [0, 0.11]], 28), mat(T.chalk, { rough: 0.6 }), [0, 0.66, 0], { name: "gh_pond.urn" });
  put(g, G.cyl(0.12, 0.12, 0.008, 24), mat(T.water, { rough: 0.08, opacity: 0.85 }), [0, 0.775, 0], { name: "gh_pond.water" });
  for (let k = 0; k < 5; k++) {
    const a = k * 1.3 + 0.4;
    const d = r * (0.45 + 0.25 * ((k * 0.37) % 1));
    put(g, G.cyl(0.06, 0.06, 0.006, 16), mat(T.leafDeep, { rough: 0.6 }), [Math.cos(a) * d, 0.34, Math.sin(a) * d], { name: "gh_pond.pad" });
    if (k % 2 === 0) put(g, G.sphere(0.025, 10, 8), mat(k ? T.tulipPink : T.blossom, { rough: 0.5 }), [Math.cos(a) * d, 0.355, Math.sin(a) * d], { scale: [1, 0.6, 1], name: "gh_pond.lily" });
  }
  return g;
}

export const ITEMS: Record<string, ModelSpec> = {
  plant_bed: { build: plantBed, variants: PLANTS.length },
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
};
