import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Box } from "../house";
import { G } from "../items/kit";
import { TERRACE_FLOOR } from "../scene/exterior";
import { station, type StationWall, type Venue } from "./layout";
import { BED, STATION } from "./rules";
import { STATION_TONES as T } from "./theme";

type P = { x: number; y: number };

const std = (color: string, roughness = 0.6, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, ...extra });
const glowing = (color: string, intensity: number) => std(color, 0.4, { emissive: new THREE.Color(color), emissiveIntensity: intensity });
const glassMat = (opacity: number) => new THREE.MeshPhysicalMaterial({ color: T.glass, roughness: 0.05, metalness: 0, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });

// Two materials draw the whole station per arm: one opaque, coloured per vertex, whose lamps and light strips glow through
// a per-vertex glow value, and one glass. Two draws an arm keep the house's views inside their draw-call budgets.
const SOLID = std("#ffffff", 0.62, { vertexColors: true });
SOLID.onBeforeCompile = (shader) => {
  shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nattribute float glow;\nvarying float vGlow;").replace("#include <begin_vertex>", "#include <begin_vertex>\n\tvGlow = glow;");
  shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vGlow;").replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += vColor.rgb * vGlow;");
};
SOLID.customProgramCacheKey = () => "station-solid";
const GLASS = new THREE.MeshPhysicalMaterial({ color: T.glass, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide });

const GLASS_CLEAR = 0.003;

function paint(g: THREE.BufferGeometry, c: THREE.Color, glow: number): void {
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.setAttribute("glow", new THREE.BufferAttribute(new Float32Array(n).fill(glow), 1));
}

// Geometry merged per material, one kit per arm of the station so the camera culls the arm it does not see.
class Kit {
  private solid: THREE.BufferGeometry[] = [];
  private glass: THREE.BufferGeometry[] = [];
  add(material: THREE.Material, geo: THREE.BufferGeometry, x = 0, y = 0, z = 0): void {
    const g = (geo.index ? geo.toNonIndexed() : geo.clone()) as THREE.BufferGeometry;
    for (const name of Object.keys(g.attributes)) if (name !== "position" && name !== "normal") g.deleteAttribute(name);
    if (!g.attributes.normal) g.computeVertexNormals();
    g.translate(x, y, z);
    if (material.transparent) {
      // Glass stands a few millimetres clear of the frames, rails and roofs it meets, so no pane shares a face with them.
      g.computeBoundingBox();
      const b = g.boundingBox!;
      const c = b.getCenter(new THREE.Vector3());
      const size = b.getSize(new THREE.Vector3());
      const k = (v: number) => (v > GLASS_CLEAR * 4 ? (v - GLASS_CLEAR * 2) / v : 1);
      g.translate(-c.x, -c.y, -c.z).scale(k(size.x), k(size.y), k(size.z)).translate(c.x, c.y, c.z);
      this.glass.push(g);
      return;
    }
    const m = material as THREE.MeshStandardMaterial;
    paint(g, m.color, m.emissive.getHex() !== 0 ? m.emissiveIntensity : 0);
    this.solid.push(g);
  }
  quad(b: Box, y: number, color: THREE.Color): void {
    const g = new THREE.PlaneGeometry(b[2] - b[0], b[3] - b[1]).rotateX(-Math.PI / 2).toNonIndexed();
    g.deleteAttribute("uv");
    g.translate((b[0] + b[2]) / 2, y, (b[1] + b[3]) / 2);
    paint(g, color, 0);
    this.solid.push(g);
  }
  box(material: THREE.Material, b: Box, y0: number, y1: number): void {
    this.add(material, G.box(b[2] - b[0], y1 - y0, b[3] - b[1]), (b[0] + b[2]) / 2, (y0 + y1) / 2, (b[1] + b[3]) / 2);
  }
  bevel(material: THREE.Material, b: Box, y0: number, y1: number, r?: number): void {
    this.add(material, G.bev(b[2] - b[0], y1 - y0, b[3] - b[1], r), (b[0] + b[2]) / 2, (y0 + y1) / 2, (b[1] + b[3]) / 2);
  }
  meshes(name: string): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    if (this.solid.length) {
      const mesh = new THREE.Mesh(mergeGeometries(this.solid, false)!, SOLID);
      mesh.name = name;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      out.push(mesh);
    }
    if (this.glass.length) {
      const mesh = new THREE.Mesh(mergeGeometries(this.glass, false)!, GLASS);
      mesh.name = `${name}.glass`;
      out.push(mesh);
    }
    for (const m of out) m.geometry.computeBoundingSphere();
    return out;
  }
}

// The station's two arms: the strip north of the house and the strip west of it, airlock included in the north one.
export function armOf(x: number, y: number): "north" | "west" {
  return y < station.house_block[1] - 1e-6 || x >= station.house_block[0] ? "north" : "west";
}

class Chunks {
  private kits = new Map<string, Kit>();
  at(b: Box): Kit {
    const key = armOf((b[0] + b[2]) / 2, (b[1] + b[3]) / 2);
    let k = this.kits.get(key);
    if (!k) this.kits.set(key, (k = new Kit()));
    return k;
  }
  box(material: THREE.Material, b: Box, y0: number, y1: number): void {
    this.at(b).box(material, b, y0, y1);
  }
  bevel(material: THREE.Material, b: Box, y0: number, y1: number, r?: number): void {
    this.at(b).bevel(material, b, y0, y1, r);
  }
  quad(b: Box, y: number, color: THREE.Color): void {
    this.at(b).quad(b, y, color);
  }
  meshes(name: string): THREE.Mesh[] {
    return [...this.kits.values()].flatMap((k) => k.meshes(name));
  }
}

type Tile = { box: Box; color: THREE.Color; lift?: number; top?: number; gap?: number };

function hashed(i: number, j: number): number {
  const x = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function shade(hex: string, amount: number): THREE.Color {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  return c.setHSL(hsl.h, hsl.s, Math.min(1, Math.max(0, hsl.l + amount)));
}

function split(r: Box, along: number, across: number, horizontal: boolean): Box[] {
  const len = horizontal ? r[2] - r[0] : r[3] - r[1];
  const wid = horizontal ? r[3] - r[1] : r[2] - r[0];
  const cols = Math.max(1, Math.round(len / along));
  const rows = Math.max(1, Math.round(wid / across));
  const out: Box[] = [];
  for (let i = 0; i < cols; i++)
    for (let j = 0; j < rows; j++) {
      const a0 = (len * i) / cols;
      const a1 = (len * (i + 1)) / cols;
      const c0 = (wid * j) / rows;
      const c1 = (wid * (j + 1)) / rows;
      out.push(horizontal ? [r[0] + a0, r[1] + c0, r[0] + a1, r[1] + c1] : [r[0] + c0, r[1] + a0, r[0] + c1, r[1] + a1]);
    }
  return out;
}

// A rectangle less the parts another covers, as up to four rectangles.
function minus(r: Box, o: Box): Box[] {
  if (o[0] >= r[2] || o[2] <= r[0] || o[1] >= r[3] || o[3] <= r[1]) return [r];
  const out: Box[] = [];
  if (o[1] > r[1]) out.push([r[0], r[1], r[2], o[1]]);
  if (o[3] < r[3]) out.push([r[0], o[3], r[2], r[3]]);
  const y0 = Math.max(r[1], o[1]);
  const y1 = Math.min(r[3], o[3]);
  if (o[0] > r[0]) out.push([r[0], y0, o[0], y1]);
  if (o[2] < r[2]) out.push([o[2], y0, r[2], y1]);
  return out.filter((b) => b[2] - b[0] > 1e-6 && b[3] - b[1] > 1e-6);
}

// The same floor area as the list, with no two rectangles overlapping: overlapping beds of one stone would z-fight.
function disjoint(list: Box[]): Box[] {
  const out: Box[] = [];
  for (const r of list) {
    let parts = [r];
    for (const o of out) parts = parts.flatMap((p) => minus(p, o));
    out.push(...parts);
  }
  return out;
}

// Paving: running-bond stone along the roads with darker edge courses, a finer square grid on the crossing.
function pavingTiles(): Tile[] {
  const P = STATION.paving;
  const out: Tile[] = [];
  const done: Box[] = [];
  // A stone is cut back to the part no earlier strip or plaza has paved, so no two stones lie on top of each other.
  const free = (b: Box): Box[] => {
    let parts = [b];
    for (const d of done) parts = parts.flatMap((p) => minus(p, d));
    return parts.filter((p) => p[2] - p[0] > 0.02 && p[3] - p[1] > 0.02);
  };
  for (const r of station.plazas) {
    for (const b of split(r, STATION.plaza.cell, STATION.plaza.cell, true)) out.push({ box: b, color: shade((Math.round(b[0] / STATION.plaza.cell) + Math.round(b[1] / STATION.plaza.cell)) % 2 ? T.plaza : T.pavingAlt, (hashed(b[0] * 7, b[1] * 7) - 0.5) * P.vary) });
    done.push(r);
  }
  const strips = [...station.paving].sort((p, q) => Math.max(q[2] - q[0], q[3] - q[1]) - Math.max(p[2] - p[0], p[3] - p[1]));
  for (const r of strips) {
    const horizontal = r[2] - r[0] >= r[3] - r[1];
    const wid = horizontal ? r[3] - r[1] : r[2] - r[0];
    const edge = Math.min(P.edge, wid / 4);
    const inner: Box = horizontal ? [r[0], r[1] + edge, r[2], r[3] - edge] : [r[0] + edge, r[1], r[2] - edge, r[3]];
    const edges: Box[] = horizontal
      ? [
          [r[0], r[1], r[2], r[1] + edge],
          [r[0], r[3] - edge, r[2], r[3]],
        ]
      : [
          [r[0], r[1], r[0] + edge, r[3]],
          [r[2] - edge, r[1], r[2], r[3]],
        ];
    for (const e of edges) for (const b of split(e, P.row, edge, horizontal)) for (const c of free(b)) out.push({ box: c, color: shade(T.pavingEdge, (hashed(b[0] * 3, b[1] * 3) - 0.5) * P.vary) });
    const rows = Math.max(1, Math.round((wid - edge * 2) / P.row));
    const across = (wid - edge * 2) / rows;
    for (let j = 0; j < rows; j++) {
      const c0 = (horizontal ? inner[1] : inner[0]) + j * across;
      const lane: Box = horizontal ? [inner[0], c0, inner[2], c0 + across] : [c0, inner[1], c0 + across, inner[3]];
      const len = horizontal ? lane[2] - lane[0] : lane[3] - lane[1];
      const start = horizontal ? lane[0] : lane[1];
      const offset = j % 2 ? P.tile / 2 : 0;
      for (let a = start - offset; a < start + len - 1e-6; a += P.tile) {
        const a0 = Math.max(a, start);
        const a1 = Math.min(a + P.tile, start + len);
        if (a1 - a0 < 0.05) continue;
        const b: Box = horizontal ? [a0, lane[1], a1, lane[3]] : [lane[0], a0, lane[2], a1];
        for (const c of free(b)) out.push({ box: c, color: shade((j + Math.round(a / P.tile)) % 3 ? T.paving : T.pavingAlt, (hashed(b[0] * 5, b[1] * 5) - 0.5) * P.vary) });
      }
    }
    done.push(r);
  }
  return out;
}

const GROUND: Record<Venue["kind"], { tile: number; a: string; b: string; vary: number }> = {
  street: { tile: 0.6, a: T.cobble, b: T.cobbleDeep, vary: 0.02 },
  pavilion: { tile: 1.5, a: T.turf, b: T.turfDeep, vary: 0.015 },
  beach: { tile: 1.8, a: T.sand, b: T.sandDeep, vary: 0.012 },
  garden: { tile: 0.9, a: T.gravel, b: T.gravelDeep, vary: 0.015 },
};

// A venue's own floor plan beyond its ground: open water sunk into the deck (kind "hole", the shell's outer box, which
// the venue scene lines) and decks it lays itself (kind "deck"). The station deck is cut back to every hole's edge and
// the ground is left off both, so no floor is drawn twice and none covers the water.
type Feature = { kind: string; name: string; box: Box; venue?: string };
const FEATURES = ((station as unknown as { features?: Feature[] }).features ?? []) as Feature[];
export const HOLES: Box[] = FEATURES.filter((f) => f.kind === "hole").map((f) => f.box);
const BARE: Box[] = FEATURES.filter((f) => f.kind === "hole" || f.kind === "deck").map((f) => f.box);

function cut(list: Box[], by: Box[]): Box[] {
  let out = list;
  for (const o of by) out = out.flatMap((r) => minus(r, o));
  return out;
}

function groundTiles(): Tile[] {
  const out: Tile[] = [];
  for (const v of station.venues) {
    const g = v.id === "kamp" ? { ...GROUND.pavilion, a: T.forest, b: T.forestDeep } : GROUND[v.kind];
    for (const t of split(v.box, g.tile, g.tile, true)) {
      const color = shade(hashed(Math.round(t[0] / g.tile) * 3, Math.round(t[1] / g.tile) * 7) < 0.5 ? g.a : g.b, (hashed(t[0], t[1]) - 0.5) * g.vary);
      for (const b of cut([t], BARE)) out.push({ box: b, color });
    }
  }
  return out;
}

function detailTiles(): Tile[] {
  const out: Tile[] = [];
  for (const d of station.details) {
    if (d.name === "istasyon mozaigi") {
      const cells = split(d.box, STATION.plaza.cell, STATION.plaza.cell, true);
      const n = Math.round((d.box[2] - d.box[0]) / STATION.plaza.cell);
      cells.forEach((b, k) => {
        const i = Math.floor(k / n);
        const j = k % n;
        const ring = Math.min(i, j, n - 1 - i, n - 1 - j);
        const venues = Object.values(T.venues);
        const tone = ring === 0 ? T.inlayRim : ring === 1 ? venues[(i + j) % venues.length] : T.inlayStone;
        out.push({ box: b, color: new THREE.Color(tone), lift: 0.002 });
      });
    } else {
      const horizontal = d.box[2] - d.box[0] >= d.box[3] - d.box[1];
      split(d.box, 0.3, d.box[2] - d.box[0], !horizontal).forEach((b, k) => out.push({ box: b, color: new THREE.Color(k % 2 ? T.welcome : T.welcomeLine), lift: 0.002 }));
    }
  }
  return out;
}

type Mats = Record<"post" | "rail" | "base" | "glow" | "glass" | "cut" | "strip" | "frame" | "wall" | "kerb" | "kerbTop" | "hedge" | "hedgeTop" | "rib" | "ribDeep" | "roof", THREE.Material>;

function run(w: StationWall): { horizontal: boolean; a0: number; a1: number; s0: number; s1: number; span: (p: number, q: number, u0: number, u1: number) => Box } {
  const b = w.box;
  const horizontal = b[2] - b[0] >= b[3] - b[1];
  return {
    horizontal,
    a0: horizontal ? b[0] : b[1],
    a1: horizontal ? b[2] : b[3],
    s0: horizontal ? b[1] : b[0],
    s1: horizontal ? b[3] : b[2],
    span: (p, q, u0, u1) => (horizontal ? [p, u0, q, u1] : [u0, p, u1, q]),
  };
}

// The tall glazed hull on the far sides: base, posts on a 3.2 m rhythm, transom, top rail and a cyan strip at the foot.
function far(k: Chunks, w: StationWall, m: Mats): void {
  const F = STATION.far;
  const { a0, a1, s0, s1, span } = run(w);
  const n = Math.max(1, Math.round((a1 - a0) / F.step));
  const step = (a1 - a0) / n;
  for (let i = 0; i < n; i++) {
    const p = a0 + i * step;
    const q = p + step;
    k.bevel(m.base, span(p, q, s0, s1), 0, F.base, 0.02);
    k.box(m.glow, span(p + 0.1, q - 0.1, s1 + 0.002, s1 + 0.014), F.base - 0.09, F.base - 0.06);
    k.bevel(m.post, span(p - F.post / 2, p + F.post / 2, s0 - 0.02, s1 + 0.02), F.base, F.height, 0.02);
    k.bevel(m.rail, span(p, q, s0 - 0.03, s1 + 0.03), F.height - F.rail, F.height, 0.02);
    k.bevel(m.rail, span(p, q, s0, s1), F.transom - 0.03, F.transom + 0.03, 0.01);
    const mid = (s0 + s1) / 2;
    k.box(m.glass, span(p, q, mid - 0.01, mid + 0.01), F.base, F.height - F.rail);
  }
  k.bevel(m.post, span(a1 - F.post / 2, a1 + F.post / 2, s0 - 0.02, s1 + 0.02), F.base, F.height, 0.02);
}

// A low glass rail on posts: the near hull sides and the parapets over the house deck.
function rail(k: Chunks, w: StationWall, m: Mats, height: number, base: number, postStep: number): void {
  const { a0, a1, s0, s1, span } = run(w);
  const n = Math.max(1, Math.round((a1 - a0) / postStep));
  const step = (a1 - a0) / n;
  for (let i = 0; i < n; i++) {
    const p = a0 + i * step;
    const q = p + step;
    k.bevel(m.cut, span(p, q, s0, s1), 0, base, 0.012);
    k.box(m.strip, span(p + 0.04, q - 0.04, (s0 + s1) / 2 - 0.012, (s0 + s1) / 2 + 0.012), base, base + 0.006);
    k.bevel(m.post, span(p, p + 0.06, s0, s1), base, height, 0.01);
    k.box(m.glass, span(p + 0.06, q, (s0 + s1) / 2 - 0.01, (s0 + s1) / 2 + 0.01), base, height - 0.05);
    k.bevel(m.rail, span(p, q, s0 - 0.01, s1 + 0.01), height - 0.05, height, 0.01);
  }
  k.bevel(m.post, span(a1 - 0.06, a1, s0, s1), base, height, 0.01);
}

// A venue's road edge: a stone kerb carrying a low clipped hedge in lobes, with taller clipped piers on the station's
// 7.2 m rhythm, halfway between the road lamps, so the edge reads as a designed hedge rather than one long run.
function kerb(k: Chunks, w: StationWall, m: Mats): void {
  const K = STATION.kerb;
  const { a0, a1, s0, s1, span, horizontal } = run(w);
  k.bevel(m.kerb, w.box, 0, K.height, 0.015);
  k.box(m.kerbTop, span(a0 + 0.02, a1 - 0.02, s0 + 0.02, s1 - 0.02), K.height, K.height + 0.01);
  const origin = horizontal ? station.hull[0] : station.hull[1];
  const half = K.pier.len / 2;
  const piers: number[] = [];
  for (let p = origin + Math.ceil((a0 - origin) / K.pier.step) * K.pier.step; p < a1; p += K.pier.step) if (p - half > a0 + K.pier.clear && p + half < a1 - K.pier.clear) piers.push(p);
  for (const p of piers) k.bevel(m.hedge, span(p - half, p + half, s0 + 0.01, s1 - 0.01), K.height, K.height + K.pier.height, 0.04);
  const cuts = [a0, ...piers.flatMap((p) => [p - half, p + half]), a1];
  for (let c = 0; c < cuts.length; c += 2) {
    const [p, q] = [cuts[c], cuts[c + 1]];
    const n = Math.max(1, Math.round((q - p) / K.lobe));
    const step = (q - p) / n;
    for (let i = 0; i < n; i++) k.bevel(i % 2 ? m.hedge : m.hedgeTop, span(p + i * step + 0.01, p + (i + 1) * step - 0.01, s0 + 0.03, s1 - 0.03), K.height, K.height + K.hedge, 0.04);
  }
}

// A gate: two square posts and a beam, the venue's colour lit along the beam's road face.
function gate(k: Chunks, v: Venue, g: Venue["gates"][number], m: Mats): void {
  const Gt = STATION.gate;
  const horizontal = g.side === "south" || g.side === "north";
  const b = g.box;
  const [a0, a1] = horizontal ? [b[0], b[2]] : [b[1], b[3]];
  const [s0, s1] = horizontal ? [b[1], b[3]] : [b[0], b[2]];
  const span = (p: number, q: number, u0: number, u1: number): Box => (horizontal ? [p, u0, q, u1] : [u0, p, u1, q]);
  const mid = (s0 + s1) / 2;
  // The posts straddle the kerb ends rather than stopping flush with them.
  for (const p of [a0 - Gt.post + Gt.lap, a1 - Gt.lap]) k.bevel(m.frame, span(p, p + Gt.post, mid - Gt.post / 2, mid + Gt.post / 2), 0, Gt.height, 0.02);
  k.bevel(m.frame, span(a0 - Gt.post, a1 + Gt.post, mid - Gt.beam / 2, mid + Gt.beam / 2), Gt.height - Gt.beam, Gt.height, 0.02);
  const out = g.side === "south" || g.side === "east" ? 1 : -1;
  const face = mid + out * (Gt.beam / 2 + 0.006);
  k.box(glowing(T.venues[v.id] ?? T.hullLight, 1.3), span(a0, a1, Math.min(face, face + out * 0.01), Math.max(face, face + out * 0.01)), Gt.height - Gt.beam + 0.05, Gt.height - 0.05);
}

// An angular glass pavilion over a venue: posts on a bay grid, glazed walls (low on the camera side), a stepped glass roof.
function pavilion(k: Chunks, v: Venue, m: Mats): void {
  const Pv = STATION.pavilion;
  const [x0, z0, x1, z1] = [v.box[0] + Pv.inset, v.box[1] + Pv.inset, v.box[2] - Pv.inset, v.box[3] - Pv.inset];
  const H = Pv.height;
  const post = (x: number, z: number, h: number) => k.bevel(m.rib, [x - Pv.post / 2, z - Pv.post / 2, x + Pv.post / 2, z + Pv.post / 2], 0, h, 0.01);
  const beamX = (a: number, b: number, z: number, y: number, t = Pv.beam) => k.bevel(m.rib, [a, z - t / 2, b, z + t / 2], y - t, y, 0.01);
  const beamZ = (a: number, b: number, x: number, y: number, t = Pv.beam) => k.bevel(m.rib, [x - t / 2, a, x + t / 2, b], y - t, y, 0.01);
  const nx = Math.max(2, Math.round((x1 - x0) / Pv.bay));
  const nz = Math.max(2, Math.round((z1 - z0) / Pv.bay));
  const gaps = v.gates.map((g) => g.box);
  const inGate = (x: number, z: number) => gaps.some((b) => x > b[0] - 0.4 && x < b[2] + 0.4 && z > b[1] - 0.8 && z < b[3] + 0.8);
  // Slim posts on a bay grid all round; the frame stays whole, the camera-side glass stops at rail height.
  for (let i = 0; i <= nx; i++)
    for (const z of [z0, z1]) {
      const x = x0 + ((x1 - x0) * i) / nx;
      if (!inGate(x, z)) post(x, z, H);
    }
  for (let j = 1; j < nz; j++)
    for (const x of [x0, x1]) {
      const z = z0 + ((z1 - z0) * j) / nz;
      if (!inGate(x, z)) post(x, z, H);
    }
  k.box(m.glass, [x0, z0 - 0.01, x1, z0 + 0.01], Pv.sill, H - Pv.beam);
  k.box(m.glass, [x0 - 0.01, z0, x0 + 0.01, z1], Pv.sill, H - Pv.beam);
  for (const y of [Pv.sill, Pv.transom]) {
    beamX(x0, x1, z0, y, Pv.mullion);
    beamZ(z0, z1, x0, y, Pv.mullion);
  }
  beamX(x0, x1, z0, H);
  beamZ(z0, z1, x0, H);
  beamX(x0, x1, z1, H);
  beamZ(z0, z1, x1, H);
  const plinth = Pv.sill - Pv.mullion - 0.004;
  k.box(m.ribDeep, [x0 + 0.01, z0, x1 - 0.01, z0 + 0.04], 0, plinth);
  k.box(m.ribDeep, [x0, z0 + 0.04, x0 + 0.04, z1 - 0.01], 0, plinth);
  // Camera side: a low glazed rail, open above so the venue stays visible, broken at the gate.
  const lowX = (z: number) => {
    const cuts = gaps.filter((b) => b[1] <= z + 1 && b[3] >= z - 1).map((b) => [b[0] - 0.3, b[2] + 0.3] as const);
    let at = x0;
    for (const [c0, c1] of [...cuts].sort((a, b) => a[0] - b[0])) {
      if (c0 > at) {
        k.box(m.glass, [at, z - 0.01, c0, z + 0.01], Pv.sill, Pv.rail);
        beamX(at, c0, z, Pv.rail, Pv.mullion);
      }
      at = Math.max(at, c1);
    }
    if (at < x1) {
      k.box(m.glass, [at, z - 0.01, x1, z + 0.01], Pv.sill, Pv.rail);
      beamX(at, x1, z, Pv.rail, Pv.mullion);
    }
  };
  lowX(z1);
  k.box(m.glass, [x1 - 0.01, z0, x1 + 0.01, z1], Pv.sill, Pv.rail);
  beamZ(z0, z1, x1, Pv.rail, Pv.mullion);
  // Roof: a clerestory step of glass, ribs over the bays, no curve anywhere.
  const ix = (x1 - x0) * Pv.step;
  const iz = (z1 - z0) * Pv.step;
  const [u0, w0, u1, w1] = [x0 + ix, z0 + iz, x1 - ix, z1 - iz];
  const top = H + Pv.rise;
  for (const [x, z] of [
    [u0, w0],
    [u1, w0],
    [u0, w1],
    [u1, w1],
  ] as const)
    k.bevel(m.rib, [x - Pv.mullion, z - Pv.mullion, x + Pv.mullion, z + Pv.mullion], H, top, 0.008);
  k.box(m.glass, [u0, w0 - 0.01, u1, w0 + 0.01], H, top);
  k.box(m.glass, [u0 - 0.01, w0, u0 + 0.01, w1], H, top);
  beamX(u0, u1, w0, top);
  beamX(u0, u1, w1, top);
  beamZ(w0, w1, u0, top);
  beamZ(w0, w1, u1, top);
  for (let i = 1; i < nx; i++) beamZ(z0, w0, x0 + ((x1 - x0) * i) / nx, H, Pv.mullion);
  k.box(m.roof, [x0, z0, x1, w0], H - 0.02, H);
  k.box(m.roof, [x0, w0, u0, z1], H - 0.02, H);
  k.box(m.roof, [u0, w0, u1, w1], top - 0.02, top);
}

export type StationScene = {
  group: THREE.Group;
  update(time: number, dt: number, actors: P[]): void;
  setNight(amount: number): void;
  doorOpen(): number[];
  doorCentres(): P[];
  moving(seen: (s: THREE.Sphere) => boolean): boolean;
};

function poolTexture(size = 64): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const d = Math.min(1, Math.max(Math.abs((i + 0.5) / size - 0.5), Math.abs((j + 0.5) / size - 0.5)) * 2);
      const o = (j * size + i) * 4;
      data[o] = data[o + 1] = data[o + 2] = 255;
      data[o + 3] = Math.round(Math.pow(1 - d, 1.8) * 255);
    }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.needsUpdate = true;
  return t;
}

export function buildStationScene(options: { reducedMotion?: boolean } = {}): StationScene {
  const still = options.reducedMotion ?? false;
  const group = new THREE.Group();
  group.name = "station";
  const S = STATION;
  const k = new Chunks();

  const deckTop = std(T.deck, 0.7);
  const deckSide = std(T.deckSide, 0.55);
  const hullGlow = glowing(T.hullLight, 1.4);
  for (const d of cut(station.deck, HOLES)) {
    k.box(deckSide, d, TERRACE_FLOOR, S.deck.top - 0.012);
    k.box(deckTop, d, S.deck.top - 0.012, S.deck.top - 0.004);
  }
  const hb = station.house_block;
  // The station floor's edge over the house deck: a light rim and a cyan line, like the house's own deck edge.
  const [xW, yN] = [hb[0], hb[1]];
  // The rim stands just outside the station floor and a couple of millimetres below its top.
  k.box(std(T.deckEdge, 0.6), [xW, yN, xW + 0.03, hb[3]], -0.3, -0.006);
  for (const [a, b] of [
    [xW + 0.03, station.airlock.bridge[0] - 0.1],
    [station.airlock.bridge[2] + 0.1, hb[2]],
  ])
    k.box(std(T.deckEdge, 0.6), [a, yN, b, yN + 0.03], -0.3, -0.006);
  k.box(hullGlow, [xW - 0.012, yN + 0.2, xW + 0.004, hb[3] - 0.2], -0.62, -0.58);
  k.box(hullGlow, [xW + 0.2, yN - 0.012, hb[2] - 0.2, yN + 0.004], -0.62, -0.58);

  const m: Mats = {
    post: std(T.rib, 0.35, { metalness: 0.2 }),
    rail: std(T.rib, 0.35, { metalness: 0.2 }),
    base: std(T.deckSide, 0.5),
    glow: glowing(T.hullLight, 1.2),
    glass: glassMat(0.14),
    cut: std(T.cut, 0.9),
    strip: glowing(T.strip, 1.1),
    frame: std(T.frame, 0.35, { metalness: 0.2 }),
    wall: std(T.wall, 0.82),
    kerb: std(T.curb, 0.7),
    kerbTop: std(T.curbDeep, 0.75),
    hedge: std(T.hedge, 0.8),
    hedgeTop: std(T.hedgeTop, 0.8),
    rib: std(T.rib, 0.3, { metalness: 0.25 }),
    ribDeep: std(T.ribDeep, 0.45, { metalness: 0.2 }),
    roof: glassMat(0.06),
  };
  for (const w of station.walls) {
    if (w.kind === "far") far(k, w, m);
    else if (w.kind === "near") rail(k, w, m, S.near.height, S.near.base, S.near.post);
    else if (w.kind === "parapet") rail(k, w, m, S.parapet.height, S.parapet.base, S.parapet.post);
    else if (w.kind === "venue") kerb(k, w, m);
    else if (w.kind === "verge") k.bevel(m.kerb, w.box, 0, BED.rim, 0.012);
  }
  for (const v of station.venues) {
    for (const g of v.gates) gate(k, v, g, m);
    if (v.kind === "pavilion") pavilion(k, v, m);
  }

  // The airlock: a glazed tube over the house deck, ribbed, with a door at each end.
  const br = station.airlock.bridge;
  const B = S.bridge;
  const door = station.airlock.door;
  const outer = station.airlock.outer;
  k.box(deckSide, [br[0] - 0.1, br[1], br[2] + 0.1, br[3]], -0.5, -B.deck);
  k.box(std(T.paving, 0.6), br, -B.deck, -0.004);
  k.box(hullGlow, [br[0] + 0.05, br[1], br[0] + 0.08, br[3]], 0.004, 0.012);
  k.box(hullGlow, [br[2] - 0.08, br[1], br[2] - 0.05, br[3]], 0.004, 0.012);
  const ribs = Math.max(2, Math.round((br[3] - br[1]) / B.ribs));
  for (let i = 0; i <= ribs; i++) {
    const z = br[1] + ((br[3] - br[1]) * i) / ribs;
    for (const x of [br[0] - 0.05, br[2] + 0.05]) k.bevel(m.post, [x - B.rib / 2, z - B.rib / 2, x + B.rib / 2, z + B.rib / 2], 0, B.head, 0.012);
    k.bevel(m.post, [br[0] - 0.09, z - B.rib / 2, br[2] + 0.09, z + B.rib / 2], B.head - B.rib, B.head, 0.012);
  }
  k.box(m.glass, [br[0] - 0.06, br[1], br[0] - 0.04, br[3]], 0, B.head);
  k.box(m.glass, [br[2] + 0.04, br[1], br[2] + 0.06, br[3]], 0, B.head);
  k.box(m.roof, [br[0] - 0.06, br[1], br[2] + 0.06, br[3]], B.head - 0.02, B.head);
  const A = S.airlock;
  for (const [x0, x1, z] of [
    [door[0], door[2], door[3]],
    [br[0], br[2], outer[1]],
  ] as const) {
    // The jambs stand a little into the opening, clear of the house wall's own reveal.
    const j = A.reveal;
    k.bevel(m.frame, [x0 - A.frame + j, z - 0.08, x0 + j, z + 0.08], 0, A.head, 0.01);
    k.bevel(m.frame, [x1 - j, z - 0.08, x1 + A.frame - j, z + 0.08], 0, A.head, 0.01);
    k.bevel(m.frame, [x0 - A.frame + j, z - 0.09, x1 + A.frame - j, z + 0.09], A.head - 0.1, A.head, 0.01);
    k.box(glowing(T.hullLight, 1.1), [x0, z + 0.09, x1, z + 0.1], A.head - 0.07, A.head - 0.04);
  }
  // Floors: the joint bed under the paving, the stones with a hairline gap, the inlays above them, the venue floors.
  const P = S.paving;
  const joint = new THREE.Color(T.joint);
  const tile = (t: Tile, y: number, gap: number) => k.quad([t.box[0] + gap / 2, t.box[1] + gap / 2, t.box[2] - gap / 2, t.box[3] - gap / 2], y, t.color);
  for (const b of disjoint([...station.plazas, ...station.paving])) k.quad(b, 0.004, joint);
  for (const t of pavingTiles()) tile(t, P.top, P.gap);
  for (const t of detailTiles()) tile(t, P.top * 2, 0.01);
  for (const t of groundTiles()) tile(t, S.ground.top, 0.004);
  for (const mesh of k.meshes("station")) group.add(mesh);

  // Airlock door leaves: two glass leaves per door, sliding into the frame when someone is near.
  const leafMat = new THREE.MeshPhysicalMaterial({ color: T.glass, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.38, depthWrite: false });
  const leafFrame = std(T.frame, 0.35, { metalness: 0.25 });
  const specs: { a: number; b: number; z: number; dir: 1 | -1 }[] = [];
  for (const [x0, x1, z] of [
    [door[0], door[2], door[3] - 0.08],
    [br[0], br[2], outer[1] + 0.1],
  ] as const) {
    const mid = (x0 + x1) / 2;
    specs.push({ a: x0, b: mid, z, dir: -1 }, { a: mid, b: x1, z, dir: 1 });
  }
  const unitFrame = mergeGeometries(
    [
      [1, 0.05, 0, 0.975],
      [1, 0.05, 0, 0.025],
      [0.04, 1, -0.48, 0.5],
      [0.04, 1, 0.48, 0.5],
    ].map(([fw, fh, fx, fy]) => new THREE.BoxGeometry(fw, fh, A.leaf).translate(fx, fy, 0)),
    false,
  )!;
  const panes = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, A.leaf * 0.5).translate(0, 0.5, 0), leafMat, specs.length);
  const frames = new THREE.InstancedMesh(unitFrame, leafFrame, specs.length);
  panes.name = "station.door.glass";
  frames.name = "station.door.frame";
  frames.castShadow = false;
  group.add(panes, frames);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const head = A.head - 0.1;
  const place = (i: number, x: number) => {
    const sp = specs[i];
    const w = sp.b - sp.a;
    frames.setMatrixAt(i, m4.compose(new THREE.Vector3(x, 0, sp.z), q, new THREE.Vector3(w, head, 1)));
    panes.setMatrixAt(i, m4.compose(new THREE.Vector3(x, 0.03, sp.z), q, new THREE.Vector3(w - 0.04, head - 0.06, 1)));
  };
  specs.forEach((sp, i) => place(i, (sp.a + sp.b) / 2));
  const settle = () => {
    frames.instanceMatrix.needsUpdate = true;
    panes.instanceMatrix.needsUpdate = true;
    frames.computeBoundingSphere();
    panes.computeBoundingSphere();
  };
  settle();
  const doors = [
    { center: { x: (door[0] + door[2]) / 2, y: door[3] }, leaves: [0, 1] },
    { center: { x: (br[0] + br[2]) / 2, y: outer[1] }, leaves: [2, 3] },
  ];
  const open = doors.map(() => 0);
  const moving = doors.map(() => false);

  // Night: square pools of warm light under every lamp and feature, faded in with the house's own lamp pools.
  const lights = station.lights;
  const poolMat = new THREE.MeshBasicMaterial({ color: T.pool, map: poolTexture(), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  const poolGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const byChunk = new Map<string, typeof lights>();
  for (const l of lights) {
    const key = armOf(l.at[0], l.at[1]);
    byChunk.set(key, [...(byChunk.get(key) ?? []), l]);
  }
  const pools: THREE.InstancedMesh[] = [];
  for (const list of byChunk.values()) {
    const mesh = new THREE.InstancedMesh(poolGeo, poolMat, list.length);
    mesh.name = "station.pools";
    list.forEach((l, i) => {
      const size = Math.min(S.pool.size, 1.2 + l.height * 1.1);
      mesh.setMatrixAt(i, m4.compose(new THREE.Vector3(l.at[0], S.pool.lift, l.at[1]), q, new THREE.Vector3(size, 1, size)));
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.visible = false;
    mesh.renderOrder = 2;
    pools.push(mesh);
    group.add(mesh);
  }

  return {
    group,
    update(_time, dt, actors) {
      doors.forEach((d, i) => {
        const want = actors.some((p) => Math.hypot(p.x - d.center.x, p.y - d.center.y) < A.trigger) ? 1 : 0;
        moving[i] = want !== open[i];
        const step = 1 - Math.exp(-A.rate * Math.max(0, dt));
        open[i] = still ? want : open[i] + (want - open[i]) * step;
        if (Math.abs(want - open[i]) < 1e-3) open[i] = want;
        const e = open[i] * open[i] * (3 - 2 * open[i]);
        for (const leaf of d.leaves) {
          const sp = specs[leaf];
          place(leaf, (sp.a + sp.b) / 2 + sp.dir * (sp.b - sp.a) * 0.92 * e);
        }
      });
      settle();
    },
    setNight(amount) {
      poolMat.opacity = S.pool.opacity * Math.max(0, Math.min(1, amount));
      for (const p of pools) p.visible = amount > 0.01;
    },
    doorOpen: () => [...open],
    doorCentres: () => doors.map((d) => ({ ...d.center })),
    moving: (seen) => doors.some((d, i) => moving[i] && seen(new THREE.Sphere(new THREE.Vector3(d.center.x, 1.2, d.center.y), 1.6))),
  };
}
